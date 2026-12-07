/* The AI assistant's link to Anthropic. Main process only: the page never sees the key and never touches the network; it hands over a
 * request (system prompt, history, tools) through the preload and gets text deltas and the final message back.
 * Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 *
 * The key is kept with Electron safeStorage (Windows: DPAPI, tied to this Windows user) in userData/shotref-ai.json. Where safeStorage
 * can't encrypt, the key is not stored at all (the page says so).
 *
 * IPC (preload.cjs):
 *   shotref:ai-status          -> { hasKey, canStore }
 *   shotref:ai-set-key (key)   -> { ok, error? }      checks the key with one tiny request before keeping it
 *   shotref:ai-clear-key       -> { ok }               also stops any request still running (they answer code 'nokey')
 *   shotref:ai-send (id, req)  -> { ok, message? , error?, code? }   events 'shotref:ai-event' { id, type: 'text', text } and
 *                              { id, type: 'status', status: 'thinking' | 'tool' | 'writing', name? } while it streams; req.model one of MODELS;
 *                              { id, type: 'status', status: 'thought', name } the thinking's latest heading or sentence (see thoughtOf)
 *   shotref:ai-cancel (id)
 *   shotref:ai-open (name)     opens one of Anthropic's own pages in the system browser ('keys', 'billing'; never a URL from the page)
 * Tests replace the API client with global.__shotrefAiClient (an object with beta.messages.stream and models.retrieve like the SDK's).
 */
const { app, ipcMain, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const MODEL = 'claude-opus-5-5'; /* the default, and the one a key is checked against */
/* the models the page may ask for (src/ai/models.js lists the same ids): request settings per model */
/* display summarized: these models hide their thinking by default (display omitted), and the stream then stays silent for as long as
   the model thinks, so a long think (a big scene at high effort, 3 minutes and more) looked like a stall to the watchdog below and was
   stopped (the 2026-12-07 paid test, twice). A summary streams while it thinks; the thinking costs the same either way */
const THINK = { type: 'adaptive', display: 'summarized' };
const MODELS = {
  'claude-opus-5-5': { thinking: THINK },
  'claude-sonnet-5-5': { thinking: THINK },
  'claude-fable-5-2': { thinking: THINK }, /* thinking is always on; adaptive is the only setting it takes */
};
const MAX_TOKENS = 64000;
const LIMITS = { system: 200000, messages: 400, json: 24 * 1024 * 1024, tools: 40 };

/* the only pages the assistant's links open */
const PAGES = { keys: 'https://platform.claude.com/settings/keys', billing: 'https://platform.claude.com/settings/billing' };

const keyFile = () => path.join(app.getPath('userData'), 'shotref-ai.json');
let cachedKey; /* undefined: not read yet; null: none */
function readKey() {
  if (cachedKey !== undefined) return cachedKey;
  cachedKey = null;
  try {
    const j = JSON.parse(fs.readFileSync(keyFile(), 'utf8'));
    if (j && typeof j.key === 'string' && safeStorage.isEncryptionAvailable()) cachedKey = safeStorage.decryptString(Buffer.from(j.key, 'base64')) || null;
  } catch (e) { /* no key yet, or unreadable: none */ }
  return cachedKey;
}
function writeKey(key) {
  const file = keyFile(), tmp = file + '.tmp-' + process.pid;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ key: safeStorage.encryptString(key).toString('base64') }));
  fs.renameSync(tmp, file);
  cachedKey = key;
}
/* true when no key is left on disk (a file that can't be deleted keeps the key, and the cache stays as it is).
   Removing the key also stops every request still running with it, and a key check still under way is not kept afterwards (keyGen). */
let keyGen = 0;
function clearKey() {
  keyGen++;
  abortWhere(() => true, 'nokey');
  try { fs.unlinkSync(keyFile()); } catch (e) { if (!e || e.code !== 'ENOENT') { console.error('ShotRef AI: could not remove the key', e && e.code); return false; } }
  cachedKey = null; return true;
}

let SDK = null;
function sdk() { if (!SDK) { const m = require('@anthropic-ai/sdk'); SDK = m.default || m; } return SDK; }
/* pinned to Anthropic: an explicit baseURL (ANTHROPIC_BASE_URL is never read) and the key as the only credential (authToken null, so an
   ANTHROPIC_AUTH_TOKEN in the environment can't add a second one) */
const BASE_URL = 'https://api.anthropic.com';
function client(key, opts) {
  if (global.__shotrefAiClient) return global.__shotrefAiClient;
  const Anthropic = sdk();
  return new Anthropic({ apiKey: key, authToken: null, baseURL: BASE_URL, maxRetries: 2, timeout: 10 * 60 * 1000, ...(opts || {}) });
}
const CHECK = { timeout: 15 * 1000, maxRetries: 0 }; /* a key check never hangs: one try, 15 s */

/* plain words for what went wrong (never the key) */
function plain(e) {
  const A = SDK || {}, st = e && e.status;
  if ((A.AuthenticationError && e instanceof A.AuthenticationError) || st === 401) return { code: 'key', error: 'Anthropic did not accept the API key. Check it in Settings, AI assistant.' };
  if ((A.PermissionDeniedError && e instanceof A.PermissionDeniedError) || st === 403) return { code: 'key', error: 'This API key is not allowed to use the assistant\'s model.' };
  if ((A.RateLimitError && e instanceof A.RateLimitError) || st === 429) return { code: 'busy', error: 'Too many requests for this API key just now. Wait a minute and try again.' };
  if (st === 402 || /credit balance/i.test(String(e && e.message))) return { code: 'credit', error: 'The API account is out of credit. Add credit at platform.claude.com.' };
  if (st === 529 || st === 503) return { code: 'busy', error: 'Anthropic is very busy right now. Try again in a moment.' };
  if ((A.APIUserAbortError && e instanceof A.APIUserAbortError) || (e && e.name === 'AbortError')) return { code: 'cancelled', error: 'Stopped.' };
  if ((A.APIConnectionTimeoutError && e instanceof A.APIConnectionTimeoutError) || (e && !st && /timed? ?out/i.test(String(e.message)))) return { code: 'offline', error: 'Anthropic did not answer in time. Check the internet connection and try again.' };
  /* a connection that failed, or dropped in the middle of a reply */
  const NET = /ENOTFOUND|ECONNREFUSED|ECONNRESET|ECONNABORTED|ETIMEDOUT|EPIPE|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR|socket hang up|terminated|fetch failed|network/i;
  const cause = e && e.cause, causeCode = cause && (cause.code || (cause.cause && cause.cause.code));
  if ((A.APIConnectionError && e instanceof A.APIConnectionError) || (e && !st && (NET.test(String(e.message)) || NET.test(String(causeCode || '')) || NET.test(String(cause && cause.message || ''))))) return { code: 'offline', error: 'Could not reach Anthropic, or the connection dropped. Check the internet connection and try again.' };
  /* the conversation or its pictures are over the API's size limits */
  if (st === 413 || ((st === 400 || !st) && /prompt is too long|too many tokens|context (window|length)|request_too_large|too large|exceeds? the maximum|maximum (context|size|number)|too long/i.test(String(e && e.message)))) return { code: 'long', error: 'This chat is too long for the assistant now. Start a new chat.' };
  if (st === 400) return { code: 'request', error: 'The request was refused (' + String(e && e.message || '').slice(0, 200) + ').' };
  return { code: 'other', error: 'The assistant ran into a problem (' + String(e && e.message || e || 'unknown').slice(0, 200) + ').' };
}

/* the page's request, checked: only these fields go out, the model and limits are ours */
function cleanRequest(req) {
  if (!req || typeof req !== 'object') throw new Error('bad request');
  const system = typeof req.system === 'string' ? req.system.slice(0, LIMITS.system) : '';
  let messages = Array.isArray(req.messages) ? req.messages : [];
  if (messages.length > LIMITS.messages) {
    /* drop the oldest turns, starting again at a user message the person wrote (never at tool results, whose calls would be gone) */
    const fresh = m => m && m.role === 'user' && !(Array.isArray(m.content) && m.content.some(b => b && b.type === 'tool_result'));
    let i = messages.length - LIMITS.messages; while (i < messages.length && !fresh(messages[i])) i++;
    messages = messages.slice(i);
  }
  if (!messages.length || messages[0].role !== 'user') throw new Error('the conversation must start with the user');
  const tools = (Array.isArray(req.tools) ? req.tools : []).slice(0, LIMITS.tools)
    .filter(t => t && typeof t.name === 'string' && t.input_schema && typeof t.input_schema === 'object')
    .map(t => ({ name: t.name, description: String(t.description || ''), input_schema: t.input_schema, eager_input_streaming: true }));
  if (JSON.stringify({ system, messages, tools }).length > LIMITS.json) throw new Error('the conversation is too long');
  const model = Object.prototype.hasOwnProperty.call(MODELS, req.model) ? req.model : MODEL;
  const effort = ['low', 'medium', 'high'].includes(req.effort) ? req.effort : 'high'; /* high unless asked (scripts/ai-effort.cjs compares) */
  return { system, messages, tools, model, effort };
}

const running = new Map(); /* id -> { stream, sender, why } (for cancel) */
/* stop the running requests that match; why (a code) is what they answer instead of 'cancelled'. They leave the map at once, so the
   window's next message isn't refused as one still in flight. */
function abortWhere(match, why) {
  for (const [id, r] of [...running]) {
    if (!match(r)) continue;
    r.why = r.why || why; running.delete(id);
    try { r.stream.abort(); } catch (e) { /* already over */ }
  }
}
/* a page that crashes, reloads or navigates, or a window that closes, stops its own requests (nothing keeps billing for a page that is gone) */
const watched = new WeakSet();
function watchSender(sender) {
  if (watched.has(sender)) return; watched.add(sender);
  const drop = () => abortWhere(r => r.sender === sender, 'cancelled');
  sender.on('render-process-gone', drop);
  sender.on('destroyed', drop);
  /* Electron 45 passes an event with isMainFrame / isSameDocument first (the older loose arguments follow) */
  sender.on('did-start-navigation', (ev, url, inPlace, mainFrame) => {
    const main = ev && typeof ev.isMainFrame === 'boolean' ? ev.isMainFrame : !!mainFrame;
    const same = ev && typeof ev.isSameDocument === 'boolean' ? ev.isSameDocument : !!inPlace;
    if (main && !same) drop();
  });
}
/* the watchdog: a reply that goes quiet (no stream events but pings) gets a "still waiting" status after QUIET.warn and is stopped
   after QUIET.stop, so nobody waits on the SDK's 10-minute timeout. A request that has sent nothing at all (not even its start) is
   stopped sooner, after QUIET.first, and sent once more by itself (status 'retrying'): nothing reached the chat, so the second try
   can't repeat anything. A reply that went quiet after it started is not retried. Tests shorten it with global.__shotrefAiQuiet. */
const QUIET = { warn: 60 * 1000, first: 90 * 1000, stop: 3 * 60 * 1000, total: 12 * 60 * 1000 }; /* total: no single reply runs longer, even while events keep coming */
const STALL_TRIES = 2; /* a request that never started is sent at most this many times */
async function send(sender, id, req) {
  if (running.has(id)) return { ok: false, code: 'inflight', error: 'That request is already running.' };
  if ([...running.values()].some(r => r.sender === sender)) return { ok: false, code: 'inflight', error: 'The assistant is still answering the last message.' }; /* one at a time per window */
  const key = readKey();
  if (!key && !global.__shotrefAiClient) return { ok: false, code: 'nokey', error: 'Add your Anthropic API key in Settings, AI assistant.' };
  let body;
  try { body = cleanRequest(req); } catch (e) { return /too long/.test(e.message) ? { ok: false, code: 'long', error: 'This chat is too long for the assistant now. Start a new chat.' } : { ok: false, code: 'request', error: 'The request was not valid (' + e.message + ').' }; }
  const params = {
    model: body.model, max_tokens: MAX_TOKENS,
    ...MODELS[body.model], output_config: { effort: body.effort },
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    /* one fixed breakpoint after the system prompt (tools come before it, so both are cached and shared by every chat), plus the automatic one for the conversation's tail */
    ...(body.system ? { system: [{ type: 'text', text: body.system, cache_control: { type: 'ephemeral' } }] } : {}), messages: body.messages, tools: body.tools,
  };
  let dog = null, stalled = false, entry = null, waited = 0;
  try {
    watchSender(sender);
    const tell = ev => { if (!sender.isDestroyed()) sender.send('shotref:ai-event', { id, ...ev }); };
    const Q = global.__shotrefAiQuiet || QUIET;
    entry = { stream: null, sender, why: null };
    running.set(id, entry);
    for (let tries = 1; ; tries++) {
      stalled = false;
      const stream = client(key).beta.messages.stream(params);
      entry.stream = stream;
      const began = Date.now(); let last = began, warned = false, beat = last, got = false; /* got: any event but a ping yet */
      let thinking = '', said = null, saidAt = 0; /* the thinking block so far, and the thought line last sent (at most one a second) */
      dog = setInterval(() => {
        const q = Date.now() - last, limit = got ? Q.stop : (Q.first || Q.stop);
        if (q >= limit || (Q.total && Date.now() - began >= Q.total)) { stalled = q >= limit ? 'quiet' : 'long'; waited = q; clearInterval(dog); try { stream.abort(); } catch (e) { /* already over */ } }
        else if (q >= Q.warn && !warned) { warned = true; tell({ type: 'status', status: 'quiet' }); }
      }, Math.max(50, Math.min(1000, Q.warn / 4)));
      stream.on('text', delta => { got = true; tell({ type: 'text', text: String(delta) }); });
      /* what it is doing, for the chat's working line: thinking, or which tool it is writing a call for */
      stream.on('streamEvent', ev => {
        if (ev && ev.type !== 'ping') { got = true; last = Date.now(); if (warned) { warned = false; tell({ type: 'status', status: 'resumed' }); } else if (last - beat > 20000) { beat = last; tell({ type: 'beat' }); } } /* the page's own guard hears it is alive through long thinking or a big tool input */
        if (ev && ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'thinking_delta' && typeof ev.delta.thinking === 'string') {
          thinking = (thinking + ev.delta.thinking).slice(-40000); /* a whole block in practice: a cut would start mid-sentence */
          const line = Date.now() - saidAt >= 1000 ? thoughtOf(thinking) : null;
          if (line && line !== said) { said = line; saidAt = Date.now(); tell({ type: 'status', status: 'thought', name: line }); }
          return;
        }
        if (ev && ev.type === 'content_block_stop' && thinking) { /* the block's last heading, even inside the one-a-second limit */
          const line = thoughtOf(thinking, true); thinking = '';
          if (line && line !== said) { said = line; saidAt = Date.now(); tell({ type: 'status', status: 'thought', name: line }); }
          return;
        }
        if (!ev || ev.type !== 'content_block_start' || !ev.content_block) return;
        const b = ev.content_block;
        if (b.type === 'thinking' || b.type === 'redacted_thinking') { thinking = ''; tell({ type: 'status', status: 'thinking' }); }
        else if (b.type === 'tool_use' && typeof b.name === 'string') tell({ type: 'status', status: 'tool', name: b.name.slice(0, 40) });
        else if (b.type === 'text') tell({ type: 'status', status: 'writing' });
      });
      try {
        const m = await stream.finalMessage();
        return { ok: true, message: { id: m.id, model: typeof m.model === 'string' ? m.model : null, content: m.content, stop_reason: m.stop_reason, stop_details: m.stop_details || null, usage: m.usage || null } }; /* model: the one that answered (a fallback after a refusal may differ from the one asked for) */
      } catch (e) {
        clearInterval(dog);
        /* never started, not stopped by the person or a closing window meanwhile: send it once more */
        if (stalled === 'quiet' && !got && tries < STALL_TRIES && running.get(id) === entry && !entry.why) {
          console.error('ShotRef AI: no answer at all for', Math.round(waited / 1000), 's, sending it again');
          tell({ type: 'status', status: 'retrying' });
          continue;
        }
        throw e;
      }
    }
  } catch (e) {
    if (stalled) { console.error('ShotRef AI: no answer for', Math.round(waited / 1000), 's, stopped'); return stalled === 'long' ? { ok: false, code: 'toolong', error: 'One reply ran for over 12 minutes, so the assistant stopped it.' } : { ok: false, code: 'stalled', error: 'Anthropic stopped answering, so the assistant stopped waiting.' }; }
    if (entry && entry.why === 'nokey') return { ok: false, code: 'nokey', error: 'The API key was removed, so the assistant stopped.' };
    console.error('ShotRef AI: request failed', e && e.status, e && e.message);
    return { ok: false, ...plain(e) };
  } finally { clearInterval(dog); if (entry && running.get(id) === entry) running.delete(id); }
}

/* the thinking summary's latest step, in a line for the chat's working line: its last bold heading, else the first whole sentence of its
   latest paragraph (never a half-written one: a full stop at the very end counts only once the block is done, as "2." may become "2.5"),
   plain text, about 90 characters at most. A heading is bold on a line of its own; bold inside a sentence is not one. null when there is none yet */
function thoughtOf(buf, done = false) {
  const heads = [...String(buf).matchAll(/^[ \t]*\*\*([^*\n]{3,120})\*\*[ \t]*$/gm)];
  let line = heads.length ? heads[heads.length - 1][1] : null;
  if (!line) { const para = String(buf).trim().split(/\n\s*\n/).pop() || '', m = para.match(done ? /^[\s\S]*?[.!?](?=\s|$)/ : /^[\s\S]*?[.!?](?=\s)/); line = m ? m[0] : null; }
  if (!line) return null;
  line = line.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  if (line.length < 3) return null;
  return line.length > 90 ? line.slice(0, 89).replace(/\s+\S*$/, '') + '…' : line;
}

/* a key is checked with the smallest possible request before it is kept */
async function setKey(key) {
  key = typeof key === 'string' ? key.trim() : '';
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) return { ok: false, error: 'That does not look like an Anthropic API key (it starts with sk-ant-).' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'This computer cannot store the key safely, so ShotRef will not keep it.' };
  const gen = keyGen;
  try {
    /* free: proves the key works and may use one of the models (the default first); one try each, 15 s at most (CHECK) */
    let ok = false, lastErr = null;
    const c = client(key, CHECK);
    for (const id of [MODEL, ...Object.keys(MODELS).filter(m => m !== MODEL)]) {
      try { await c.models.retrieve(id, {}, CHECK); ok = true; break; } catch (e) { lastErr = e; if (!(e && e.status === 404)) break; }
    }
    if (!ok) throw lastErr;
  } catch (e) {
    const p = plain(e), st = e && e.status;
    if (st === 404) return { ok: false, error: 'This key can\'t use any of the assistant\'s models.' };
    const A = SDK || {};
    if ((A.APIConnectionTimeoutError && e instanceof A.APIConnectionTimeoutError) || (e && !st && /timed? ?out/i.test(String(e.message)))) return { ok: false, error: 'Couldn\'t reach Anthropic to check the key (no answer in 15 seconds). Check the internet connection and try again.' };
    /* only "too many requests" shows the key itself was accepted; anything else leaves it unchecked, so it isn't kept */
    if (st !== 429) return { ok: false, error: p.code === 'key' || p.code === 'offline' || p.code === 'credit' ? p.error : 'Couldn\'t check the key with Anthropic just now. Try again in a moment.' };
  }
  if (gen !== keyGen) return { ok: false, error: 'The key was removed while it was being checked, so it was not kept.' };
  try { writeKey(key); return { ok: true }; }
  catch (e) { console.error('ShotRef AI: could not store the key', e); return { ok: false, error: 'Could not store the key on this computer.' }; }
}

/* only ShotRef's own page, in its main frame, may use the key (never a frame inside it) */
function trusted(e) {
  try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^file:/i.test(e.senderFrame.url); } catch (err) { return false; }
}

function register() {
  ipcMain.handle('shotref:ai-status', () => ({ hasKey: !!readKey(), canStore: safeStorage.isEncryptionAvailable() }));
  ipcMain.handle('shotref:ai-set-key', (e, key) => trusted(e) ? setKey(key) : { ok: false, error: 'Not allowed.' });
  ipcMain.handle('shotref:ai-clear-key', e => trusted(e) && clearKey() ? { ok: true } : { ok: false, error: 'Couldn\'t remove the key file. Close ShotRef and delete shotref-ai.json in its settings folder.' });
  ipcMain.handle('shotref:ai-send', (e, id, req) => trusted(e) ? send(e.sender, String(id), req) : { ok: false, code: 'request', error: 'Not allowed.' });
  ipcMain.handle('shotref:ai-open', async (e, name) => { const url = Object.prototype.hasOwnProperty.call(PAGES, name) ? PAGES[name] : null; if (!url) return false; if (global.__shotrefOpened) { global.__shotrefOpened.push(url); return true; } await shell.openExternal(url); return true; });
  ipcMain.on('shotref:ai-cancel', (e, id) => { const r = running.get(String(id)); if (r && r.sender === e.sender) try { r.stream.abort(); } catch (err) { /* already over */ } });
}

module.exports = { register, MODEL, MODELS, PAGES, _cleanRequest: cleanRequest, _plain: plain, _thoughtOf: thoughtOf };

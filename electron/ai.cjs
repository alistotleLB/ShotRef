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
 *   shotref:ai-clear-key       -> { ok }
 *   shotref:ai-send (id, req)  -> { ok, message? , error?, code? }   events 'shotref:ai-event' { id, type: 'text', text } and
 *                              { id, type: 'status', status: 'thinking' | 'tool' | 'writing', name? } while it streams; req.model one of MODELS
 *   shotref:ai-cancel (id)
 *   shotref:ai-open (name)     opens one of Anthropic's own pages in the system browser ('keys', 'billing'; never a URL from the page)
 * Tests replace the API client with global.__shotrefAiClient (an object with beta.messages.stream and models.retrieve like the SDK's).
 */
const { app, ipcMain, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const MODEL = 'claude-opus-5-5'; /* the default, and the one a key is checked against */
/* the models the page may ask for (src/ai/models.js lists the same ids): request settings per model */
const MODELS = {
  'claude-opus-5-5': { thinking: { type: 'adaptive' } },
  'claude-sonnet-5-5': { thinking: { type: 'adaptive' } },
  'claude-fable-5-2': {}, /* thinking is always on */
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
/* true when no key is left on disk (a file that can't be deleted keeps the key, and the cache stays as it is) */
function clearKey() {
  try { fs.unlinkSync(keyFile()); } catch (e) { if (!e || e.code !== 'ENOENT') { console.error('ShotRef AI: could not remove the key', e && e.code); return false; } }
  cachedKey = null; return true;
}

let SDK = null;
function sdk() { if (!SDK) { const m = require('@anthropic-ai/sdk'); SDK = m.default || m; } return SDK; }
function client(key) {
  if (global.__shotrefAiClient) return global.__shotrefAiClient;
  const Anthropic = sdk();
  return new Anthropic({ apiKey: key, maxRetries: 2, timeout: 10 * 60 * 1000 });
}

/* plain words for what went wrong (never the key) */
function plain(e) {
  const A = SDK || {}, st = e && e.status;
  if ((A.AuthenticationError && e instanceof A.AuthenticationError) || st === 401) return { code: 'key', error: 'Anthropic did not accept the API key. Check it in Settings, AI assistant.' };
  if ((A.PermissionDeniedError && e instanceof A.PermissionDeniedError) || st === 403) return { code: 'key', error: 'This API key is not allowed to use the assistant\'s model.' };
  if ((A.RateLimitError && e instanceof A.RateLimitError) || st === 429) return { code: 'busy', error: 'Too many requests for this API key just now. Wait a minute and try again.' };
  if (st === 402 || /credit balance/i.test(String(e && e.message))) return { code: 'credit', error: 'The API account is out of credit. Add credit at platform.claude.com.' };
  if (st === 529 || st === 503) return { code: 'busy', error: 'Anthropic is very busy right now. Try again in a moment.' };
  if ((A.APIUserAbortError && e instanceof A.APIUserAbortError) || (e && e.name === 'AbortError')) return { code: 'cancelled', error: 'Stopped.' };
  if ((A.APIConnectionError && e instanceof A.APIConnectionError) || (e && /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(String(e.message)))) return { code: 'offline', error: 'Could not reach Anthropic. Check the internet connection.' };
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

const running = new Map(); /* id -> stream (for cancel) */
/* the watchdog: a reply that goes quiet (no stream events but pings) gets a "still waiting" status after QUIET.warn and is stopped
   after QUIET.stop, so nobody waits on the SDK's 10-minute timeout. Tests shorten it with global.__shotrefAiQuiet. */
const QUIET = { warn: 60 * 1000, stop: 3 * 60 * 1000, total: 12 * 60 * 1000 }; /* total: no single reply runs longer, even while events keep coming */
async function send(sender, id, req) {
  if (running.has(id)) return { ok: false, code: 'busy', error: 'That request is already running.' };
  if ([...running.values()].some(r => r.sender === sender)) return { ok: false, code: 'busy', error: 'The assistant is still answering the last message.' }; /* one at a time per window */
  const key = readKey();
  if (!key && !global.__shotrefAiClient) return { ok: false, code: 'nokey', error: 'Add your Anthropic API key in Settings, AI assistant.' };
  let body;
  try { body = cleanRequest(req); } catch (e) { return { ok: false, code: 'request', error: 'The request was not valid (' + e.message + ').' }; }
  const params = {
    model: body.model, max_tokens: MAX_TOKENS,
    ...MODELS[body.model], output_config: { effort: body.effort },
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    /* one fixed breakpoint after the system prompt (tools come before it, so both are cached and shared by every chat), plus the automatic one for the conversation's tail */
    ...(body.system ? { system: [{ type: 'text', text: body.system, cache_control: { type: 'ephemeral' } }] } : {}), messages: body.messages, tools: body.tools,
  };
  let dog = null, stalled = false;
  try {
    const stream = client(key).beta.messages.stream(params);
    running.set(id, { stream, sender });
    const tell = ev => { if (!sender.isDestroyed()) sender.send('shotref:ai-event', { id, ...ev }); };
    const Q = global.__shotrefAiQuiet || QUIET;
    const began = Date.now(); let last = began, warned = false, beat = last;
    dog = setInterval(() => {
      const q = Date.now() - last;
      if (q >= Q.stop || (Q.total && Date.now() - began >= Q.total)) { stalled = q >= Q.stop ? 'quiet' : 'long'; clearInterval(dog); try { stream.abort(); } catch (e) { /* already over */ } }
      else if (q >= Q.warn && !warned) { warned = true; tell({ type: 'status', status: 'quiet' }); }
    }, Math.max(50, Math.min(1000, Q.warn / 4)));
    stream.on('text', delta => tell({ type: 'text', text: String(delta) }));
    /* what it is doing, for the chat's working line: thinking, or which tool it is writing a call for */
    stream.on('streamEvent', ev => {
      if (ev && ev.type !== 'ping') { last = Date.now(); if (warned) { warned = false; tell({ type: 'status', status: 'resumed' }); } else if (last - beat > 20000) { beat = last; tell({ type: 'beat' }); } } /* the page's own guard hears it is alive through long thinking or a big tool input */
      if (!ev || ev.type !== 'content_block_start' || !ev.content_block) return;
      const b = ev.content_block;
      if (b.type === 'thinking' || b.type === 'redacted_thinking') tell({ type: 'status', status: 'thinking' });
      else if (b.type === 'tool_use' && typeof b.name === 'string') tell({ type: 'status', status: 'tool', name: b.name.slice(0, 40) });
      else if (b.type === 'text') tell({ type: 'status', status: 'writing' });
    });
    const m = await stream.finalMessage();
    return { ok: true, message: { id: m.id, content: m.content, stop_reason: m.stop_reason, stop_details: m.stop_details || null, usage: m.usage || null } };
  } catch (e) {
    if (stalled) { console.error('ShotRef AI: no answer for', Math.round((global.__shotrefAiQuiet || QUIET).stop / 1000), 's, stopped'); return stalled === 'long' ? { ok: false, code: 'toolong', error: 'One reply ran for over 12 minutes, so the assistant stopped it.' } : { ok: false, code: 'stalled', error: 'Anthropic stopped answering, so the assistant stopped waiting.' }; }
    console.error('ShotRef AI: request failed', e && e.status, e && e.message);
    return { ok: false, ...plain(e) };
  } finally { clearInterval(dog); const r = running.get(id); if (r && r.sender === sender) running.delete(id); }
}

/* a key is checked with the smallest possible request before it is kept */
async function setKey(key) {
  key = typeof key === 'string' ? key.trim() : '';
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) return { ok: false, error: 'That does not look like an Anthropic API key (it starts with sk-ant-).' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'This computer cannot store the key safely, so ShotRef will not keep it.' };
  try {
    /* free: proves the key works and may use one of the models (the default first) */
    let ok = false, lastErr = null;
    for (const id of [MODEL, ...Object.keys(MODELS).filter(m => m !== MODEL)]) {
      try { await client(key).models.retrieve(id); ok = true; break; } catch (e) { lastErr = e; if (!(e && e.status === 404)) break; }
    }
    if (!ok) throw lastErr;
  } catch (e) {
    const p = plain(e), st = e && e.status;
    if (st === 404) return { ok: false, error: 'This key can\'t use any of the assistant\'s models.' };
    /* only "too many requests" shows the key itself was accepted; anything else leaves it unchecked, so it isn't kept */
    if (st !== 429) return { ok: false, error: p.code === 'key' || p.code === 'offline' || p.code === 'credit' ? p.error : 'Couldn\'t check the key with Anthropic just now. Try again in a moment.' };
  }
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

module.exports = { register, MODEL, MODELS, PAGES, _cleanRequest: cleanRequest, _plain: plain };

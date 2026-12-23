/* The AI assistant's link to Anthropic. Main process only: the page never sees the key and never touches the network; it hands over a
 * request (system prompt, history, tools) through the preload and gets text deltas and the final message back.
 * Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 * What the web page shares (models, limits, sending, retries, error texts, the key check) is electron/ai-core.cjs; this file keeps what
 * only the desktop has: the key file, IPC, the usage log and the memory file.
 *
 * The key is kept with Electron safeStorage (Windows: DPAPI, tied to this Windows user) in userData/shotref-ai.json. Where safeStorage
 * can't encrypt, the key is not stored at all (the page says so).
 *
 * IPC (preload.cjs):
 *   shotref:ai-status          -> { hasKey, canStore }
 *   shotref:ai-set-key (key)   -> { ok, error? }      checks the key with one tiny request before keeping it
 *   shotref:ai-clear-key       -> { ok }               also stops any request still running (they answer code 'nokey')
 *   shotref:ai-send (id, req)  -> { ok, message? , error?, code? }   req.timing { tools: [{ n, ms, pic }], gap } (the agent's tool timing) goes
 *                              to the usage log only, checked to numbers and tool names, never to Anthropic;   events 'shotref:ai-event' { id, type: 'text', text } and
 *                              { id, type: 'status', status: 'thinking' | 'tool' | 'writing', name? } while it streams; req.model one of MODELS;
 *                              { id, type: 'status', status: 'thought', name } the thinking's latest heading or sentence (see thoughtOf)
 *   shotref:ai-cancel (id)
 *   shotref:ai-open (name)     opens one of Anthropic's own pages in the system browser ('account', 'keys', 'billing'; never a URL from the page)
 * Tests replace the API client with global.__shotrefAiClient (an object with beta.messages.stream and models.retrieve like the SDK's).
 */
const { app, ipcMain, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const core = require('./ai-core.cjs');
const { MODEL, MODELS, PAGES, BASE_URL, cleanRequest, cleanMem, useNumbers } = core;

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
   Removing the key also stops every request still running with it, and a key check still under way is not kept afterwards (link.keyRemoved). */
function clearKey() {
  link.keyRemoved();
  try { fs.unlinkSync(keyFile()); } catch (e) { if (!e || e.code !== 'ENOENT') { console.error('ShotRef AI: could not remove the key', e && e.code); return false; } }
  cachedKey = null; return true;
}

let SDK = null;
function sdk() { if (!SDK) { const m = require('@anthropic-ai/sdk'); SDK = m.default || m; } return SDK; }
/* pinned to Anthropic: an explicit baseURL (ANTHROPIC_BASE_URL is never read) and the key as the only credential (authToken null, so an
   ANTHROPIC_AUTH_TOKEN in the environment can't add a second one) */
function client(key, opts) {
  if (global.__shotrefAiClient) return global.__shotrefAiClient;
  const Anthropic = sdk();
  return new Anthropic({ apiKey: key, authToken: null, baseURL: BASE_URL, maxRetries: 2, timeout: 10 * 60 * 1000, ...(opts || {}) });
}

const link = core.createLink({
  readKey, writeKey, client, sdk: () => SDK, log: r => logUse(r),
  cannotStore: () => (safeStorage.isEncryptionAvailable() ? null : 'This computer cannot store the key safely, so ShotRef will not keep it.'),
  storeFailed: 'Could not store the key on this computer.',
  keyless: () => !!global.__shotrefAiClient, /* tests */
  quiet: () => global.__shotrefAiQuiet || null, /* tests shorten the watchdog */
});
const plain = e => core.plain(e, SDK);

/* a page that crashes, reloads or navigates, or a window that closes, stops its own requests (nothing keeps billing for a page that is gone) */
const watched = new WeakSet();
function watchSender(sender) {
  if (watched.has(sender)) return; watched.add(sender);
  const drop = () => link.abortWhere(r => r.who === sender, 'cancelled');
  sender.on('render-process-gone', drop);
  sender.on('destroyed', drop);
  /* Electron 45 passes an event with isMainFrame / isSameDocument first (the older loose arguments follow) */
  sender.on('did-start-navigation', (ev, url, inPlace, mainFrame) => {
    const main = ev && typeof ev.isMainFrame === 'boolean' ? ev.isMainFrame : !!mainFrame;
    const same = ev && typeof ev.isSameDocument === 'boolean' ? ev.isSameDocument : !!inPlace;
    if (main && !same) drop();
  });
}
const send = (sender, id, req) => { watchSender(sender); return link.send({ who: sender, tell: ev => { if (!sender.isDestroyed()) sender.send('shotref:ai-event', ev); } }, id, req); };

/* the usage log (audit X6): one line per request in userData/shotref-ai-usage.jsonl, numbers only (never a word of the chat, a
   name or the key), so cost, cache use, speed and errors can be checked later. Kept under about 1 MB (the older half goes). */
const LOG_MAX = 1024 * 1024;
const logFile = () => path.join(app.getPath('userData'), 'shotref-ai-usage.jsonl');
let logChain = Promise.resolve();
function logUse(r) {
  const line = JSON.stringify({ at: new Date().toISOString(), id: String(r.id || '').slice(0, 40), model: r.model || null, served: r.served && r.served !== r.model ? r.served : undefined,
    effort: r.effort || null, level: r.level && r.level !== r.effort ? r.level : undefined, ms: r.ms, first: r.first, delta: r.delta != null ? r.delta : undefined, tries: r.tries > 1 ? r.tries : undefined, stop: r.stop || undefined, code: r.code || undefined,
    usage: useNumbers(r.usage), est: r.est && r.usage ? true : undefined,
    cleared: Array.isArray(r.cleared) && r.cleared.length ? r.cleared.map(x => ({ type: String(x && x.type || ''), tokens: +(x && x.cleared_input_tokens) || 0 })) : undefined,
    req: typeof r.req === 'string' ? r.req.slice(0, 80) : undefined,
    tools: r.timing && r.timing.tools.length ? r.timing.tools : undefined, gap: r.timing && r.timing.gap != null ? r.timing.gap : undefined, more: r.timing && r.timing.more ? r.timing.more : undefined }) + '\n';
  logChain = logChain.then(async () => {
    const f = logFile();
    try { const st = await fs.promises.stat(f); if (st.size > LOG_MAX) { const lines = (await fs.promises.readFile(f, 'utf8')).split('\n').filter(Boolean); await fs.promises.writeFile(f, lines.slice(Math.floor(lines.length / 2)).join('\n') + '\n'); } } catch (e) { /* none yet */ }
    await fs.promises.appendFile(f, line);
  }).catch(e => console.error('ShotRef AI: could not write the usage log', e && e.code));
  return logChain;
}

/* Memory between chats (step 4, 2026-12-08; spec docs/superpowers/specs/2026-12-08-ai-memory-design.md): "About you" notes and the
   on/off switch, kept on this computer in userData/shotref-ai-memory.json (the project's own notes live in the project file). At most
   MEM_MAX notes of MEM_LEN characters; whatever the page sends is checked and repaired here before it is written. */
const memFile = () => path.join(app.getPath('userData'), 'shotref-ai-memory.json');
/* no file yet: memory on, no notes. A file that can't be read is set aside (kept as .damaged.json, never written over) and memory is
   off until the person turns it on again, so nothing they turned off is sent by accident */
let memLocked = false; /* the file is there but couldn't be read (locked by another program): never written over until a read works */
function readMem() {
  let text;
  try { text = fs.readFileSync(memFile(), 'utf8'); memLocked = false; } catch (e) {
    if (e && e.code === 'ENOENT') { memLocked = false; return cleanMem(null); }
    memLocked = true; console.error('ShotRef AI: could not read the memory', e && e.code);
    return { ...cleanMem({ on: false }), damaged: 'locked' };
  }
  try { return cleanMem(JSON.parse(text)); } catch (e) {
    const bad = memFile().replace(/\.json$/, '.damaged.json');
    try { if (!fs.existsSync(bad)) fs.copyFileSync(memFile(), bad); writeMem({ on: false, notes: [] }); } catch (err) { console.error('ShotRef AI: could not set the damaged memory aside', err && err.code); }
    return { ...cleanMem({ on: false }), damaged: 'kept' };
  }
}
function writeMem(j) {
  if (memLocked) throw Object.assign(new Error('the memory file could not be read'), { code: 'LOCKED' });
  const c = cleanMem(j), f = memFile(), tmp = f + '.tmp-' + process.pid;
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(c)); fs.renameSync(tmp, f);
  return c;
}

/* only ShotRef's own page, in its main frame, may use the key (never a frame inside it) */
function trusted(e) {
  try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^file:/i.test(e.senderFrame.url); } catch (err) { return false; }
}

function register() {
  ipcMain.handle('shotref:ai-status', () => ({ hasKey: !!readKey(), canStore: safeStorage.isEncryptionAvailable() }));
  ipcMain.handle('shotref:ai-set-key', (e, key) => trusted(e) ? link.setKey(key) : { ok: false, error: 'Not allowed.' });
  ipcMain.handle('shotref:ai-clear-key', e => trusted(e) && clearKey() ? { ok: true } : { ok: false, error: 'Couldn\'t remove the key file. Close ShotRef and delete shotref-ai.json in its settings folder.' });
  ipcMain.handle('shotref:ai-send', (e, id, req) => trusted(e) ? send(e.sender, String(id), req) : { ok: false, code: 'request', error: 'Not allowed.' });
  ipcMain.handle('shotref:ai-open', async (e, name) => { const url = Object.prototype.hasOwnProperty.call(PAGES, name) ? PAGES[name] : null; if (!url) return false; if (global.__shotrefOpened) { global.__shotrefOpened.push(url); return true; } await shell.openExternal(url); return true; });
  ipcMain.handle('shotref:ai-memory', e => (trusted(e) ? readMem() : null));
  ipcMain.handle('shotref:ai-memory-set', (e, j) => { if (!trusted(e)) return null; try { return writeMem(j); } catch (err) { console.error('ShotRef AI: could not keep the memory', err && err.code); return null; } });
  ipcMain.on('shotref:ai-cancel', (e, id) => link.cancel(e.sender, id));
}

module.exports = { register, MODEL, MODELS, PAGES, _cleanRequest: cleanRequest, _plain: plain, _logFile: logFile, _logChain: () => logChain };

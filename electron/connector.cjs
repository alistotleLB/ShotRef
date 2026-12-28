/* The connector's desktop side: lets another AI app on this computer (the Claude desktop app) use ShotRef's building tools, so a person
 * with a Claude plan needs no API key. Main process only. Design: docs/plans/2026-12-10-mcp-connector.md; docs/ARCHITECTURE.md, Connector.
 *
 *   the other app  <- MCP over stdio ->  the bridge (connector/bridge.mjs, packed as ShotRef.mcpb, run by that app)
 *                                           |  a named pipe, one JSON object a line
 *                                        this file  <- IPC ->  the page (src/ai/connector.js runs the calls on the scene)
 *
 * Off until the person turns it on (the setup screen's "Add ShotRef to Claude", or Settings). While on, ShotRef listens on
 * \\.\pipe\shotref-connector-<a fingerprint of the Windows user name>: Windows lets only that user write to it. Nothing here touches
 * the network.
 *
 * userData/shotref-connector.json { v, on, key, exe, lastUsed, client }: the switch, the link's key, and what the bridge reads to open
 * ShotRef when it is closed (exe: the installed program; null for a run from source). The bridge only ever reads it: an app packaged
 * by Windows (the Claude app is) keeps its own private copy of what it writes under AppData.
 *
 * Who is on the other end: `key` is a random secret only this Windows user's programs can read (the file is in their AppData).
 * Each side proves to the other that it has it, over two random numbers of this connection (an HMAC), so the key itself is not on the
 * pipe: the bridge then knows this pipe is ShotRef and not another account's program that took the name, and only after the bridge's own
 * proof (auth) are its calls run. Bridges up to 1.19.0 (an installed one never updates) wait to be shown the key itself and show it back:
 * they still get it, only as the answer to their own hello. Windows gives other accounts at most read access to the pipe, so whoever can
 * say hello runs as this user and can read the key file anyway. Nothing is ever sent to a connection that has said nothing, and one that
 * has not signed in after SIGN_IN is ended.
 *
 * The pipe (version 1; only ever add fields, an installed bridge is older than the app):
 *   bridge -> { op: 'hello', v, client: { name, version }, nonce }   <- { op: 'hello', v, app, version, nonce, proof, tools }   (tools: null while the page
 *                                                               loads: sent again when it is ready; no nonce: an old bridge, answered with key
 *                                                               in place of nonce and proof; once signed in a hello carries neither)
 *                                                               (each tool: { name, description, input_schema, readOnly, destructive, openWorld? })
 *   bridge -> { op: 'auth', proof } or, an old one, { op: 'auth', key }   (no answer; calls before it are refused)
 *   bridge -> { op: 'call', id, name, input }                   <- { op: 'result', id, ok, content }
 *   bridge -> { op: 'cancel', id }                              (the other app cancelled that call: it is not run if it has not started; its
 *                                                               result says which. An old bridge never sends it, an old ShotRef ignores it)
 *
 * IPC (preload.cjs, window.shotrefDesktop.link):
 *   shotref:link-status          -> { on, listening, error, connected, client, lastUsed, claude, file, other }
 *   shotref:link-set (on)        -> status
 *   shotref:link-install         -> { ok, how: 'opened' | 'noclaude' | 'failed', file, downloads, error? }   turns the link on, puts ShotRef.mcpb in
 *                                   Downloads (downloads false: it had to go to ShotRef's own folder) and hands it to the Claude app when
 *                                   one is found ('failed': that app would not start)
 *   shotref:link-show-file       shows that file in its folder
 *   shotref:link-open (name)     opens one of a fixed list of pages in the system browser ('claude': the Claude app's download page)
 *   shotref:link-ready (info)    the page is ready to run calls: { tools } for the bridge (its own built-in list may be older)
 *   shotref:link-result (id, r)  the page's answer to a call
 *   events to the page: 'shotref:link-call' { id, name, input, client, from } (from: which connection), 'shotref:link-drop' [id] (calls
 *   nobody waits for any more: the page runs none that has not started) and 'shotref:link-state' (status, only when it changes)
 * Tests: global.__shotrefLinkSpawn (in place of starting the Claude app), global.__shotrefLinkClaude (where the Claude app is, or null)
 * and global.__shotrefOpened (in place of the browser); SHOTREF_CONNECTOR_PIPE names another pipe (ignored in a packaged build).
 */
const { app, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PROTOCOL = 1;
const MAX_LINE = 1024 * 1024; /* one message from the bridge (a call's input is a few KB; this stops a runaway sender) */
const MAX_SOCKS = 8, MAX_WAITING = 32; /* connections at once, and calls one connection may have waiting */
const SIGN_IN = 10 * 1000; /* a connection that has not shown it has the key by then is ended (the bridge does it at once), so it takes up no place */
const CALL_LIMIT = 5 * 60 * 1000; /* a call the page never answers */
const PAGE_WAIT = 30 * 1000; /* a call that arrives while the page is still loading waits this long for it */
const PAGES = { claude: 'https://claude.com/download' };

const stateFile = () => path.join(app.getPath('userData'), 'shotref-connector.json');
/* the same name the bridge works out (connector/bridge.mjs): a fingerprint of the user name, so any alphabet gives its own name */
const pipeName = () => (!app.isPackaged && process.env.SHOTREF_CONNECTOR_PIPE) || '\\\\.\\pipe\\shotref-connector-' + crypto.createHash('sha256').update(String(os.userInfo().username || 'user').toLowerCase()).digest('hex').slice(0, 16);
/* the files that ship beside the app (package.json extraResources), or the build's own when run from source */
const shipped = name => (app.isPackaged ? path.join(process.resourcesPath, 'connector', name) : path.join(__dirname, '..', 'dist', 'connector', name));
/* the program the bridge starts when ShotRef is closed: the installed one (the portable build's own file, not where it unpacked itself) */
const ownExe = () => (app.isPackaged ? process.env.PORTABLE_EXECUTABLE_FILE || process.execPath : null);

let getWin = () => null;
let st = { on: false, key: null, lastUsed: null, client: null };
let server = null, listenError = null, saveError = null, info = null, lastFile = null, seq = 0, socketSeq = 0, told = '';
const socks = new Set(), pending = new Map(), waiting = [];

function load() {
  try { const j = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); if (j && typeof j === 'object') st = { on: j.on === true, key: typeof j.key === 'string' && /^[0-9a-f]{32,128}$/.test(j.key) ? j.key : null, lastUsed: typeof j.lastUsed === 'number' ? j.lastUsed : null, client: friendly(j.client) }; }
  catch (e) { /* none yet */ }
  if (!st.key) st.key = crypto.randomBytes(32).toString('hex');
}
/* false when the file could not be written (the switch then may not hold at the next start: the status says so) */
function save() {
  try {
    const f = stateFile(), tmp = f + '.tmp-' + process.pid;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ v: PROTOCOL, on: st.on, key: st.key, exe: ownExe(), lastUsed: st.lastUsed, client: st.client }));
    fs.renameSync(tmp, f);
    saveError = null; return true;
  } catch (e) { console.error('ShotRef connector: could not keep its settings', e && e.code); saveError = 'ShotRef couldn\'t save this setting, so it may not hold the next time ShotRef starts.'; return false; }
}

/* the Claude desktop app, when it is installed: the Store kind's own command, or the classic installer's program */
function claudeExe() {
  if (global.__shotrefLinkClaude !== undefined) return global.__shotrefLinkClaude; /* tests: a path, or null for a computer without it */
  const local = process.env.LOCALAPPDATA || '';
  for (const f of [path.join(local, 'Microsoft', 'WindowsApps', 'claude-desktop.exe'), path.join(local, 'AnthropicClaude', 'claude.exe')]) {
    try { if (local && fs.lstatSync(f)) return f; } catch (e) { /* not this one */ }
  }
  return null;
}
/* how another app starts the bridge with ShotRef's own program as its Node (installed copies only: a portable copy moves) */
function otherApp() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return null;
  return { command: process.execPath, args: [shipped('bridge.cjs')], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

/* a connection counts once the bridge has shown the key */
const linked = () => [...socks].filter(s => s.authed);
const status = () => ({ on: st.on, listening: !!server && !listenError, error: listenError || saveError, connected: linked().length > 0, client: st.client, lastUsed: st.lastUsed, claude: !!claudeExe(), file: lastFile, other: otherApp() });
/* the page hears only real changes (lastUsed moves with every call: it alone is no news) */
const tell = () => { const s = status(), k = JSON.stringify({ ...s, lastUsed: null }); if (k === told) return; told = k; const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('shotref:link-state', s); };
const toPage = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };

const write = (sock, obj) => { try { if (!sock.destroyed) sock.write(JSON.stringify(obj) + '\n'); } catch (e) { /* gone */ } };
/* the app on the other end, in the words the person knows (its own name for itself is a program's, like "claude-ai"); null when it gave none */
/* the name people know the other app by: the Claude desktop app may call itself 'local-agent-mode-ShotRef', and an internal
   name like that (lower case, joined with - or _) is never shown: the page then says Claude */
const friendly = n => {
  const s = String(n == null ? '' : n).trim();
  if (/claude|local[-_ ]?agent/i.test(s)) return 'Claude';
  if (/chatgpt|openai|codex/i.test(s)) return 'ChatGPT';
  const t = s.replace(/[^\w .-]/g, '').trim().slice(0, 40);
  return !t || /^[a-z0-9]+([-_.][a-z0-9]+)+$/.test(t) ? null : t;
};
/* a result as the page gave it, kept to text and pictures */
function cleanResult(r) {
  const content = [];
  for (const b of Array.isArray(r && r.content) ? r.content.slice(0, 40) : []) {
    if (b && b.type === 'text' && typeof b.text === 'string') content.push({ type: 'text', text: b.text });
    else if (b && b.type === 'image' && typeof b.data === 'string' && /^image\/(jpeg|png|webp)$/.test(b.mimeType)) content.push({ type: 'image', data: b.data, mimeType: b.mimeType });
  }
  if (!content.length) content.push({ type: 'text', text: 'ShotRef gave no answer to that step.' });
  return { ok: !!(r && r.ok), content };
}
const refuse = (sock, id, msg) => write(sock, { op: 'result', id, ok: false, content: [{ type: 'text', text: msg }] });
/* the proof of having the key: side 'app' or 'bridge' (so one side's can't be sent back as the other's), and both random numbers (connector/bridge.mjs makes the same) */
const proofOf = (side, [bridge, mine]) => crypto.createHmac('sha256', st.key).update('shotref-link:' + side + ':' + bridge + ':' + mine).digest('hex');
const same = (k, want) => { try { const a = Buffer.from(String(k || ''), 'utf8'), b = Buffer.from(String(want || ''), 'utf8'); return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b); } catch (e) { return false; } };

/* the page, once it has said it is ready (a call that arrives while ShotRef is still starting waits for it) */
function pageReady() {
  if (info) return Promise.resolve(true);
  return new Promise(res => {
    const w = { res, t: setTimeout(() => { const i = waiting.indexOf(w); if (i >= 0) waiting.splice(i, 1); res(false); }, PAGE_WAIT) };
    waiting.push(w);
  });
}
/* a call that is over: the one it was, or nothing when it is forgotten already */
function settled(rid) {
  const p = pending.get(rid); if (!p) return null;
  clearTimeout(p.t); pending.delete(rid); p.sock.waiting = Math.max(0, (p.sock.waiting || 0) - 1);
  if (p.sock.calls.get(p.id) === p.call) p.sock.calls.delete(p.id);
  return p;
}
/* calls nobody waits for any more: forgotten here, and the page is told so it runs none that has not started */
function drop(rids) {
  const ids = rids.filter(settled);
  if (ids.length) toPage('shotref:link-drop', ids);
}
/* the other app cancelled a call: the page runs it no more if it has not started, and its answer still comes (what happened, either way) */
function cancel(sock, id) {
  const c = sock.calls.get(id); if (!c) return;
  c.off = true; if (c.rid != null) toPage('shotref:link-drop', [c.rid]);
}

async function onCall(sock, m) {
  const id = m.id;
  if (typeof id !== 'string' && typeof id !== 'number') return;
  if (!sock.authed) return refuse(sock, id, 'ShotRef did not accept this connection. Install ShotRef\'s connector again from ShotRef (Settings, Assistant and models, Set up with Claude).');
  if (typeof m.name !== 'string' || m.name.length > 64) return refuse(sock, id, 'That is not a ShotRef tool.');
  if ((sock.waiting || 0) >= MAX_WAITING) return refuse(sock, id, 'Too many steps are waiting in ShotRef. Wait for their answers, then carry on.');
  sock.waiting = (sock.waiting || 0) + 1; /* counted from here: a page that is still loading holds calls too */
  let rid = null;
  const call = { rid: null, off: false }; sock.calls.set(id, call);
  try {
    if (!(await pageReady()) || sock.destroyed) return refuse(sock, id, 'ShotRef is still starting. Try again in a moment.');
    if (call.off) return refuse(sock, id, 'Not run: it was cancelled before it started.');
    const w = getWin();
    if (!w || w.isDestroyed()) return refuse(sock, id, 'ShotRef has no window open. Ask the person to open ShotRef, then try again.');
    if (w.isMinimized()) w.restore(); /* a minimised window draws nothing, and the person is meant to watch */
    rid = call.rid = ++seq;
    const mine = rid;
    const t = setTimeout(() => { if (pending.has(mine)) { drop([mine]); refuse(sock, id, 'ShotRef did not answer that step in time, and it was given up. Call look_at_scene to see what was done.'); } }, CALL_LIMIT);
    pending.set(rid, { sock, id, t, call });
    st.lastUsed = Date.now();
    w.webContents.send('shotref:link-call', { id: rid, name: m.name, input: m.input && typeof m.input === 'object' && !Array.isArray(m.input) ? m.input : {}, client: sock.client || null, from: sock.n });
  } finally { if (rid == null) { sock.waiting = Math.max(0, sock.waiting - 1); if (sock.calls.get(id) === call) sock.calls.delete(id); } } /* refused before it reached the page */
}

const sayHello = (sock, who = {}) => write(sock, { op: 'hello', v: PROTOCOL, app: 'ShotRef', version: app.getVersion(), ...who, tools: info ? info.tools : null });
function onSock(sock) {
  if (socks.size >= MAX_SOCKS) { sock.destroy(); return; }
  socks.add(sock); sock.setEncoding('utf8'); sock.n = ++socketSeq; sock.authed = false; sock.waiting = 0; sock.calls = new Map();
  let buf = '', nonces = null, told = true; /* told: its hello had the tools (or it had none yet) */
  const signIn = setTimeout(() => { if (!sock.authed) sock.destroy(); }, SIGN_IN);
  sock.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let m = null; try { m = JSON.parse(line); } catch (e) { continue; }
      if (!m || typeof m !== 'object') continue;
      if (m.op === 'hello') {
        const name = friendly(m.client && m.client.name);
        if (name) { sock.client = name; if (sock.authed) { st.client = name; save(); } }
        let who = {};
        if (!sock.authed && typeof m.nonce === 'string' && /^[0-9a-f]{64}$/.test(m.nonce)) { nonces = [m.nonce, crypto.randomBytes(32).toString('hex')]; who = { nonce: nonces[1], proof: proofOf('app', nonces) }; }
        else if (!sock.authed) who = { key: st.key }; /* an old bridge */
        sayHello(sock, who); told = !!info;
        tell();
      } else if (m.op === 'auth') {
        if (!(typeof m.proof === 'string' ? nonces && same(m.proof, proofOf('bridge', nonces)) : same(m.key, st.key))) { sock.destroy(); return; }
        sock.authed = true; clearTimeout(signIn);
        if (info && !told) { told = true; sayHello(sock); } /* the page got ready between its hello and this */
        if (sock.client) st.client = sock.client;
        st.lastUsed = Date.now(); save(); tell();
      } else if (m.op === 'call') onCall(sock, m).catch(e => console.error('ShotRef connector: a call failed', e));
      else if (m.op === 'cancel') cancel(sock, m.id);
    }
    if (buf.length > MAX_LINE) sock.destroy(); /* a line that never ends */
  });
  const gone = () => {
    clearTimeout(signIn);
    if (!socks.delete(sock)) return;
    drop([...pending].filter(([, p]) => p.sock === sock).map(([rid]) => rid)); /* its answers have nowhere to go */
    if (sock.authed) save();
    tell();
  };
  sock.on('close', gone); sock.on('error', gone);
}

function start() {
  if (server) return;
  listenError = null;
  const s = net.createServer(onSock);
  s.on('error', e => {
    console.error('ShotRef connector: the pipe', e && e.code);
    listenError = e && e.code === 'EADDRINUSE' ? 'Another copy of ShotRef is already linked. Close it, then turn this on again.' : 'ShotRef couldn\'t open its link on this computer.';
    if (server === s) server = null;
    tell();
  });
  s.listen(pipeName(), () => tell());
  server = s;
}
function stop() {
  for (const s of [...socks]) s.destroy();
  if (server) { try { server.close(); } catch (e) { /* closed */ } server = null; }
  listenError = null;
}
function setOn(on) {
  st.on = !!on; save();
  if (st.on) start(); else stop();
  tell();
  return status();
}

/* puts the connector file where the person can find it, and hands it to the Claude app when there is one */
async function install() {
  const src = shipped('ShotRef.mcpb');
  if (!fs.existsSync(src)) return { ok: false, error: 'This copy of ShotRef has no connector file. Install ShotRef again.' };
  let dest = null, downloads = true;
  for (const dir of [() => app.getPath('downloads'), () => app.getPath('userData')]) {
    try { const f = path.join(dir(), 'ShotRef.mcpb'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(src, f); dest = f; break; } catch (e) { console.error('ShotRef connector: could not write the connector file', e && e.code); downloads = false; }
  }
  if (!dest) return { ok: false, error: 'ShotRef couldn\'t save the connector file. Check that your Downloads folder can be written to.' };
  lastFile = dest;
  setOn(true);
  const exe = claudeExe();
  if (!exe) return { ok: true, how: 'noclaude', file: dest, downloads };
  if (global.__shotrefLinkSpawn) { global.__shotrefLinkSpawn.push([exe, dest]); return { ok: true, how: 'opened', file: dest, downloads }; }
  /* started, unless Windows says within a moment that it could not be */
  const started = await new Promise(res => {
    let done = false; const end = v => { if (!done) { done = true; res(v); } };
    try { const c = spawn(exe, [dest], { detached: true, stdio: 'ignore' }); c.once('error', e => { console.error('ShotRef connector: could not start the Claude app', e && e.code); end(false); }); c.once('spawn', () => { c.unref(); end(true); }); }
    catch (e) { console.error('ShotRef connector: could not start the Claude app', e && e.code); end(false); }
    setTimeout(() => end(true), 1500);
  });
  return { ok: true, how: started ? 'opened' : 'failed', file: dest, downloads };
}

/* only ShotRef's own page, in its main frame */
function trusted(e) {
  try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^file:/i.test(e.senderFrame.url); } catch (err) { return false; }
}

function register(opts) {
  getWin = (opts && opts.getWin) || getWin;
  ipcMain.handle('shotref:link-status', e => (trusted(e) ? status() : null));
  ipcMain.handle('shotref:link-set', (e, on) => (trusted(e) ? setOn(on === true) : null));
  ipcMain.handle('shotref:link-install', e => (trusted(e) ? install() : { ok: false, error: 'Not allowed.' }));
  ipcMain.handle('shotref:link-show-file', e => { if (!trusted(e) || !lastFile || !fs.existsSync(lastFile)) return false; if (global.__shotrefOpened) { global.__shotrefOpened.push('show:' + lastFile); return true; } shell.showItemInFolder(lastFile); return true; });
  ipcMain.handle('shotref:link-open', async (e, name) => { const url = Object.prototype.hasOwnProperty.call(PAGES, name) ? PAGES[name] : null; if (!url || !trusted(e)) return false; if (global.__shotrefOpened) { global.__shotrefOpened.push(url); return true; } await shell.openExternal(url); return true; });
  ipcMain.on('shotref:link-ready', (e, i) => {
    if (!trusted(e)) return;
    const tools = Array.isArray(i && i.tools) ? i.tools.filter(t => t && typeof t.name === 'string' && typeof t.description === 'string' && t.input_schema && typeof t.input_schema === 'object').slice(0, 80).map(t => ({ name: t.name.slice(0, 64), description: t.description, input_schema: t.input_schema, readOnly: t.readOnly === true, destructive: t.destructive !== false, ...(t.openWorld === true ? { openWorld: true } : {}) })) : [];
    info = { tools };
    for (const w of waiting.splice(0)) { clearTimeout(w.t); w.res(true); }
    for (const s of linked()) sayHello(s); /* a bridge that came first learns the list now (one still signing in: when it has) */
  });
  ipcMain.on('shotref:link-result', (e, rid, r) => {
    if (!trusted(e)) return;
    const p = settled(rid); if (!p) return;
    write(p.sock, { op: 'result', id: p.id, ...cleanResult(r) });
  });
}
/* at startup: the switch and the key are read (and the file written, so the bridge can find this program and check the key) */
function init() { load(); save(); if (st.on) start(); }
/* the page went (a reload, a crash, the window closed): calls it had not answered are refused now, and new ones wait for the next page */
function pageGone() {
  info = null;
  for (const rid of [...pending.keys()]) { const p = settled(rid); refuse(p.sock, p.id, 'ShotRef was restarting. Call look_at_scene and carry on.'); }
}

module.exports = { register, init, pageGone, stop, status, _pipeName: pipeName, _stateFile: stateFile };

/* Platform layer: the only place that knows where ShotRef is running.
 *   kind 'desktop'  inside the Windows app (Electron). The preload exposes window.shotrefDesktop.
 *   kind 'claude'   published artifact on claude.ai (downloads capability, no blob: URLs)
 *   kind 'web'      plain HTML file opened from disk or a website
 *
 * window.shotrefDesktop contract (the Electron preload must provide exactly this; data crosses as string / ArrayBuffer):
 *   version                                  app version string
 *   saveBlob(name, arrayBuffer, filters)     native Save dialog for exports. filters: [{ name, extensions }]
 *                                            -> Promise<{ ok, name?, folder?, path?, canceled?, error? }> (folder, path: where it was written; desktop)
 *   saveProject(text, { saveAs, path, name })  writes the project text. With a path and no saveAs it writes straight to that
 *                                            file, else it shows the Save dialog (name = suggested file name)
 *                                            -> Promise<{ ok, name, path, mtime, canceled?, error? }> (mtime: the file's last-modified time;
 *                                            opts.mtime lets a project restored after a restart write to its recent file only while unchanged)
 *   openProject()                            native Open dialog -> Promise<{ text, name, path, mtime, asked } | null> (asked: see onOpenFile)
 *   renameProject(path, name, mtime)         renames that file in its folder (never over another) -> Promise<{ ok, name, path, mtime } | { ok:false, exists? }>
 *   openPath(path, n)                        opens a file from the recent list again (as onOpenFile, with the page's own number n) -> Promise<boolean>
 *   projectFile(path, withText)              a recent project's file, without opening it -> Promise<{ ok, mtime, text? } | { ok:false, gone? }>
 *   deleteProject(path, mtime)               a recent project's file goes to the Recycle Bin, if it is still as projectFile read it -> Promise<{ ok, gone? } | { ok:false, changed?, error }>
 *   fileMenu()                               opens the window's File menu (Help, How do I... Save and reopen my work)
 *   setRecentMenu([{ id, name }])            File > Open recent: the page's recent projects; a click sends the menu command 'recent:<id>'
 *   pickFile(kind, filters)                  native Open dialog for imports ('import' has its own remembered folder) -> Promise<{ name, type, data: ArrayBuffer } | { tooBig, name, size } | null>
 *   setTitle(str)                            window title
 *   onMenu(cb)                               cb(cmd) for menu clicks: 'new' | 'open' | 'save' | 'save-as' | 'save-template' | 'recent' | 'recent:<id>' | 'export' | 'help' | 'about' | 'slides' | 'tour-basic' | 'tour-hands' | 'demo' | 'close-request'
 *   whatsNew(), checkUpdates()               the main process shows What's new (the web page has its own window) / runs a manual update check
 *   updates: { onState(fn), act(name) } | null   the update status in About (electron/updater.cjs; the hosted web page: src/web-updates.js)
 *   ai.status() -> { hasKey, canStore }; ai.setKey(key) -> { ok, error? }; ai.clearKey(); ai.send(id, { system, messages, tools })
 *                                            -> { ok, message?: { content, stop_reason, stop_details }, error?, code? }; ai.cancel(id);
 *                                            ai.onEvent(cb): cb({ id, type: 'text', text }) while a request streams (electron/ai.cjs; both sit on
 *                                            electron/ai-core.cjs)
 *                                            The web page's own link (src/ai/web-link.js) has the same shape, and more: setKey(key, { remember }),
 *                                            status() adds { remember, kept: 'browser' | 'tab' | null, file }, and onEvent also gets
 *                                            { type: 'changed', what: 'key' | 'memory' } when another tab changed it (platform.ai.onChange)
 *   link.status() / set(on) / install() / showFile() / open(name) / ready({ tools }) / result(id, answer) /
 *                                            onCall(cb) / onDrop(cb) / onState(cb): the connector, another AI app's way in (electron/connector.cjs)
 *   models.status() / search(q, opts) / thumb(url) / get(id) / setKey(key) / clearKey() / open(what, id) / onProgress(cb):
 *                                            Find a model, Poly Pizza searches and downloads (electron/models.cjs)
 *   sketchfab.status() -> { signedIn, name } / signIn() / cancel() / signOut() / search(q, { cat, next }) / thumb(url) / get(id) /
 *                                            open(what, id) / onProgress(cb): Find a model's other library (electron/sketchfab.cjs)
 *   On the web a document may carry a FileSystemFileHandle where the desktop has a path (Chrome and Edge, kind 'web'): saveProject and
 *   openProject below do the browser's side, and name, mtime and handle move together (docs, cur)
 *   onOpenFile(cb)                           cb({ text, name, path, asked | n }): a file passed on launch, double-clicked or picked from Recent.
 *                                            Before it reads one a person asked for in Windows or picked in the Open dialog: cb({ asked }), so the
 *                                            page knows the order they were asked for in (main.js askOpen); cb({ asked, failed: true }) when it could not be read
 *   Notes for the main process: do not give menu items the page's own shortcuts (Ctrl+S, Ctrl+Shift+S, Ctrl+O, Ctrl+N), or they fire twice
 *   (registerAccelerator:false keeps the label). Send 'close-request' on every close attempt; do not latch a "closing" flag.
 *   Queue onOpenFile / menu events that arrive before the page registers its callbacks. Cancel the window's page-title-updated
 *   event so document.title does not overwrite setTitle.
 *   closeOk()                                the page calls this once closing is allowed. After 'close-request' the main
 *                                            process waits for it (Cancel in the page simply never calls it)
 *   closeAsked()                             the page calls this for each new close request (not a repeat while its question is open)
 */
import { createWebAiLink, AI_HOST } from './ai/web-link.js';
import { createWebUpdates } from './web-updates.js';

const desk = typeof window !== 'undefined' && window.shotrefDesktop && typeof window.shotrefDesktop === 'object' ? window.shotrefDesktop : null;
const kind = desk ? 'desktop' : (typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function') ? 'claude' : 'web';

/* hosted: a web page with an address of its own (https; localhost is this computer's test server), not a file opened from disk */
const hosted = kind === 'web' && typeof location !== 'undefined' && (location.protocol === 'https:' || (location.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)));
/* The web page holds the assistant's key, so nothing a project file or a photo smuggles in may ever run or phone home: once ShotRef's own
   script is running (this line), a content security policy blocks every further script, inline handlers included, and lets the page
   talk only to Anthropic, its own site (the version check) and the data: and blob: URLs it makes itself. The desktop has its own
   guards, and claude.ai sets a policy itself. */
if (kind === 'web' && typeof document !== 'undefined') {
  const m = document.createElement('meta');
  m.httpEquiv = 'Content-Security-Policy';
  m.content = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src data: blob: " + AI_HOST + (hosted ? " 'self'" : '') + "; base-uri 'none'; form-action 'none'";
  document.head.append(m);
}

/* downloads capability on claude.ai; plain <a download> elsewhere. undefined: claude.ai has not answered yet; null: it refused (a
   visitor with only the link), and a plain download link does nothing inside its frame, so nothing can be saved there */
let dlApi;
const dlReady = (async () => {
  try { if (kind === 'claude') dlApi = (await window.claude.use('downloads')) || null; } catch (e) { dlApi = null; }
})();

/* where the open project lives (desktop: a path; web: a FileSystemFileHandle, where the browser gives one) and whether it has unsaved changes */
/* history steps carry a document id; docs maps it to its file. Save / Save as update the current document's entry. */
const docs = { 1: { name: null, path: null, mtime: null, handle: null } };
let docSeq = 1;
const cur = { doc: 1, name: null, path: null, mtime: null, handle: null, dirty: false, rev: 0 };
let fileRev = 0; /* counts every time a document gets a file: a start still looking up the old one must not replace it */
let held = false; /* the practice stage is showing: the unsaved mark and the window title stay as the real project had them */
const setFile = (name, path, mtime, handle) => { fileRev++; cur.name = name || null; cur.path = path || null; cur.mtime = typeof mtime === 'number' ? mtime : null; cur.handle = handle || null; docs[cur.doc] = { name: cur.name, path: cur.path, mtime: cur.mtime, handle: cur.handle }; }; /* rev counts edits, so a save only clears the mark if nothing changed while it ran */
function updateTitle() {
  if (!desk || held) return; /* the page title stays "ShotRef" on the web */
  try { desk.setTitle((cur.dirty ? '• ' : '') + (cur.name ? cur.name + ' - ' : '') + 'ShotRef'); } catch (e) { console.error('ShotRef: could not set the window title', e); }
}
const errText = e => (e && (e.message || e.error)) || String(e || 'unknown error');

/* Save a file. Returns { ok, name, folder?, path? (desktop only), sent? (a plain browser download: asked for, but the page never learns whether it arrived) } | { ok:false, canceled } | { ok:false, error, blocked? (claude.ai lets nothing be saved) } */
async function saveBlob(filename, blob, opts = {}) {
  try {
    if (desk) return (await desk.saveBlob(filename, await blob.arrayBuffer(), opts.filters || [])) || { ok: false, error: 'no answer' };
    if (kind === 'claude') {
      await Promise.race([dlReady, new Promise(r => setTimeout(r, 10000))]);
      if (!dlApi) return { ok: false, blocked: dlApi === null, error: dlApi === null ? 'downloads refused' : 'no answer from claude.ai' };
      try { await dlApi.save({ filename, data: blob }); return { ok: true, name: filename }; }
      catch (e) { if (e && e.code === 'declined') return { ok: false, canceled: true }; throw e; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true, name: filename, sent: true };
  } catch (e) { console.error('ShotRef: could not save', e); return { ok: false, error: errText(e) }; }
}

/* ---- the web's own files (File System Access API: Chrome and Edge, on the web page only; looked up at each call). Elsewhere (Firefox,
   Safari, claude.ai) Save downloads a file and Open is the page's file input, as it always was. ---- */
const canPick = name => kind === 'web' && typeof window[name] === 'function';
const PROJECT_TYPES = [{ description: 'ShotRef project', accept: { 'application/x-shotref': ['.shotref'] } }];
const PICK_ID = 'shotref-project'; /* the browser remembers the folder under this name */
/* thrown when the file isn't the one ShotRef last read or wrote ('changed'), is gone, or may not be written: Save then asks where */
const askWhere = why => Object.assign(new Error(why), { askWhere: why });
/* writes the text to the handle if the file is still as it was at mtime (null: whatever is there, a file just picked), looked at again
   just before the new text takes the old one's place: the browser writes beside the file and swaps at close(). -> the new last-modified time */
const writeHandle = (handle, text, mtime) => oneAtATime(() => writeNow(handle, text, mtime));
/* one save at a time in all of this browser's ShotRef tabs: two tabs on the same file would both find it unchanged, and the last to finish
   would win without a word. (A lock's name can't say which file, so it is one for all.) Never held while a permission question or a box is open.
   Where the browser has no locks, or refuses them here, the save goes ahead without */
async function oneAtATime(fn) {
  const L = typeof navigator !== 'undefined' && navigator.locks; let ran = false;
  if (!L || typeof L.request !== 'function') return fn();
  try { return await L.request('shotref.save', () => { ran = true; return fn(); }); } catch (e) { if (ran) throw e; return fn(); }
}
async function writeNow(handle, text, mtime) {
  const same = async () => {
    if (mtime === undefined) return;
    let now; try { now = (await handle.getFile()).lastModified; } catch (e) { throw e && e.name === 'NotFoundError' ? askWhere('gone') : e; }
    if (now !== mtime) throw askWhere('changed');
  };
  await same();
  const w = await handle.createWritable();
  try { await w.write(text); await same(); } catch (e) { try { await w.abort(); } catch (e2) { /* nothing was written */ } throw e; }
  await w.close();
  return (await handle.getFile()).lastModified;
}
/* may this file be written? The browser asks the person the first time; an answer it already holds as "no" sends Save to the Save box */
async function mayWrite(handle) {
  if (typeof handle.queryPermission !== 'function') return true;
  const how = { mode: 'readwrite' }, now = await handle.queryPermission(how);
  if (now === 'granted') return true;
  if (now === 'denied') throw askWhere('blocked');
  return (await handle.requestPermission(how)) === 'granted';
}
/* "Cafe.shotref" -> "Cafe (2).shotref": what Save suggests when the file itself must be left alone */
const secondName = n => { const m = /^(.*?)(?: \((\d+)\))?(\.[^.]*)?$/.exec(n) || [n, n]; return m[1] + ' (' + ((+m[2] || 1) + 1) + ')' + (m[3] || '.shotref'); };
/* Save on the web page, straight to the open file or through the browser's Save box. Answers like saveBlob, plus { why, was } when the
   open file was left alone, or null when the browser refuses the box (no click behind this Save, a page inside another site): download then */
async function saveToFile(text, opts, name) {
  const rev = cur.rev, doc = cur.doc, linked = opts.saveAs ? null : cur.handle, was = linked ? linked.name : null;
  let handle = linked, mtime = null, why = null;
  if (linked) {
    try {
      if (!(await mayWrite(linked))) return { ok: false, canceled: true };
      mtime = await writeHandle(linked, text, cur.doc === doc ? cur.mtime : (docs[doc] || {}).mtime);
    } catch (e) {
      if (!e || !e.askWhere) { if (e && (e.name === 'SecurityError')) return null; throw e; }
      why = e.askWhere; handle = null;
      if (opts.onWhy) opts.onWhy(why, was);
    }
  }
  if (!handle) {
    try { handle = await window.showSaveFilePicker({ id: PICK_ID, suggestedName: why === 'changed' || why === 'blocked' ? secondName(was) : name, types: PROJECT_TYPES }); }
    catch (e) { if (e && e.name === 'AbortError') return { ok: false, canceled: true, why, was }; console.error('ShotRef: the browser\'s Save box is not available', e && e.name); return null; }
    mtime = await writeHandle(handle, text);
  }
  const file = handle.name || name;
  if (cur.doc === doc) { setFile(file, null, mtime, handle); if (cur.rev === rev) cur.dirty = false; }
  else { fileRev++; docs[doc] = { name: file, path: null, mtime, handle }; }
  return { ok: true, name: file, handle, mtime, why, was };
}

/* Save the project text. opts: { saveAs, name (suggested file name), onWhy(why, name) (web: the open file is being left alone, before the
   Save box shows: 'changed', 'gone' or 'blocked') }. A known file (desktop: a path, web: a handle) is written to directly.
   The save belongs to the document that was on screen when it started (doc): if another project was opened, or undo stepped into another
   file's history, while it was writing, only that document's entry learns the file, never the one on screen now (finding 5). */
async function saveProject(text, opts = {}) {
  const name = opts.name || 'shotref.shotref', rev = cur.rev, doc = cur.doc;
  if (!desk) {
    if (canPick('showSaveFilePicker')) {
      try { const f = await saveToFile(text, opts, name); if (f) return f; }
      catch (e) { console.error('ShotRef: could not save the project', e); return { ok: false, error: errText(e) }; }
    }
    const r = await saveBlob(name, new Blob([text], { type: 'application/json' }), { filters: [{ name: 'ShotRef project', extensions: ['shotref'] }] });
    if (r.ok && cur.doc === doc) { setFile(r.name || name); if (cur.rev === rev) cur.dirty = false; } /* the recent list marks it "Saved file"; the download is the saved file now, so no older one stays linked */
    return r;
  }
  try {
    const r = await desk.saveProject(text, { saveAs: !!opts.saveAs, path: opts.saveAs ? null : cur.path, name, mtime: opts.saveAs ? null : cur.mtime });
    if (r && r.ok) {
      const was = docs[doc] || {}, mt = typeof r.mtime === 'number' ? r.mtime : null;
      if (cur.doc === doc) { setFile(r.name || cur.name, r.path || cur.path, mt); if (cur.rev === rev) cur.dirty = false; updateTitle(); }
      else fileRev++, docs[doc] = { name: r.name || was.name || null, path: r.path || was.path || null, mtime: mt };
    }
    return r || { ok: false, error: 'no answer' };
  } catch (e) { console.error('ShotRef: could not save the project', e); return { ok: false, error: errText(e) }; }
}

/* Desktop: rename the open project's file in its folder (the top bar's name). -> { ok, name, path } | { ok:false, exists?, error? }
   Like a save, it belongs to the document on screen when it started. */
async function renameProject(newName) {
  if (!desk || typeof desk.renameProject !== 'function' || !cur.path) return { ok: false, error: 'no file' };
  const doc = cur.doc;
  try {
    const r = await desk.renameProject(cur.path, newName, cur.mtime);
    if (r && r.ok) {
      const mt = typeof r.mtime === 'number' ? r.mtime : null;
      if (cur.doc === doc) { cur.name = r.name; cur.path = r.path; cur.mtime = mt; docs[doc] = { name: r.name, path: r.path, mtime: mt }; updateTitle(); }
      else docs[doc] = { name: r.name, path: r.path, mtime: mt };
    }
    return r || { ok: false, error: 'no answer' };
  } catch (e) { console.error('ShotRef: could not rename the file', e); return { ok: false, error: errText(e) }; }
}

/* Desktop: the native Open dialog. Web: the browser's own, which gives a file Save can write back to ({ text, name, mtime, handle });
   without one it opens the page's file input (its change handler loads the file) and answers null. { failed }: the file can't be read;
   { tooBig, name, size }: it was not read. ask: called once the file is chosen, before it is read; its answer comes back as n. */
async function openProject(webInput, ask) {
  if (canPick('showOpenFilePicker')) {
    let handle = null;
    try { [handle] = await window.showOpenFilePicker({ id: PICK_ID, multiple: false, types: [{ description: 'ShotRef project', accept: { 'application/x-shotref': ['.shotref'], 'application/json': ['.json'] } }] }); }
    catch (e) { if (e && e.name === 'AbortError') return null; console.error('ShotRef: the browser\'s Open box is not available', e && e.name); }
    const n = handle && ask ? ask() : undefined; if (handle) try { const f = await handle.getFile(); if (f.size > 600e6) return { tooBig: true, name: f.name, size: f.size }; /* (main.js, FILE_MAX) */ return { text: await f.text(), name: f.name, mtime: f.lastModified, handle, n }; } catch (e) { console.error('ShotRef: could not read the file', e); return { failed: true }; }
  }
  if (!desk) { if (webInput) webInput.click(); return null; }
  try { return (await desk.openProject()) || null; }
  catch (e) { console.error('ShotRef: could not open', e); return null; }
}

/* files dropped on the page: for each, a promise of its handle (or null), so Save can write back to a dropped project. Call it before
   anything is awaited: the browser forgets the drop after that */
function dropHandles(dt) {
  const items = [...((dt && dt.items) || [])].filter(i => i.kind === 'file');
  return [...((dt && dt.files) || [])].map((f, i) => {
    const it = items[i];
    if (kind !== 'web' || !it || typeof it.getAsFileSystemHandle !== 'function') return Promise.resolve(null);
    try { return it.getAsFileSystemHandle().then(x => (x && x.kind === 'file' && x.name === f.name ? x : null), () => null); } catch (e) { return Promise.resolve(null); }
  });
}

/* Desktop: pick a file to import (native dialog, remembers the folder) as a File ({ tooBig, name, size } for one too big to read). null = cancelled. undefined = not desktop: use the page's own file input. */
async function pickFile(filters) {
  if (!desk || typeof desk.pickFile !== 'function') return undefined;
  try { const r = await desk.pickFile('import', filters || []); if (r && r.tooBig) return r; return r && r.data ? new File([r.data], r.name, { type: r.type || '' }) : null; }
  catch (e) { console.error('ShotRef: could not pick a file', e); return null; }
}

/* the AI assistant's link. Desktop: the main process holds the key and talks to Anthropic (electron/ai.cjs). Web: the page does both
   (src/ai/web-link.js, the same calls). claude.ai: none, its page may not use the network */
const aiLink = desk ? (desk.ai && typeof desk.ai.send === 'function' ? desk.ai : null) : kind === 'web' ? createWebAiLink({ hosted }) : null;
const NO_AI = 'The assistant doesn\'t work in this copy of ShotRef.';
const aiListeners = new Set();
if (aiLink) try { aiLink.onEvent(ev => { for (const f of aiListeners) try { f(ev); } catch (e) { console.error(e); } }); } catch (e) { console.error('ShotRef: AI events', e); }
let aiSeq = 0;
const ai = {
  available: () => !!aiLink,
  /* web adds { remember, kept, file } (src/ai/web-link.js) */
  async status() { if (!aiLink) return { hasKey: false, canStore: false }; try { return await aiLink.status(); } catch (e) { return { hasKey: false, canStore: false }; } },
  /* opts (web): { remember: false } keeps it for this tab only */
  async setKey(k, opts) { if (!aiLink) return { ok: false, error: NO_AI }; try { return await aiLink.setKey(k, opts); } catch (e) { return { ok: false, error: errText(e) }; } },
  async clearKey() { if (!aiLink) return { ok: false }; for (const f of [...aiListeners]) try { f({ type: 'changed', what: 'gone' }); } catch (e) { console.error(e); } /* an answer between two requests stops too, on every kind */ try { return await aiLink.clearKey(); } catch (e) { return { ok: false, error: errText(e) }; } },
  /* one request; onText(delta) gets the streamed words, onStatus({ status, name }) what it is doing. Returns the main process's answer. */
  async send(req, onText, onStatus) {
    if (!aiLink) return { ok: false, code: 'unavailable', error: NO_AI };
    const id = 'r' + (++aiSeq) + '-' + Date.now().toString(36);
    const f = ev => {
      if (!ev || ev.id !== id) return;
      if (ev.type === 'text' && onText) onText(String(ev.text));
      else if (ev.type === 'status' && onStatus) onStatus({ status: String(ev.status), name: ev.name ? String(ev.name) : null });
    };
    /* a last guard on this side: if the main process never answers (it hung or lost the request), give up after AI_IDLE with no event */
    let idle = null, last = Date.now();
    const g = ev => { if (ev && ev.id === id) last = Date.now(); };
    aiListeners.add(g); aiListeners.add(f); ai.current = id;
    const giveUp = new Promise(res => { idle = setInterval(() => { if (Date.now() - last > ai.idleLimit) { try { aiLink.cancel(id); } catch (e) { /* gone */ } res({ ok: false, code: 'nolink', error: 'No answer from the assistant\'s connection.' }); } }, 1000); });
    try { return (await Promise.race([aiLink.send(id, req), giveUp])) || { ok: false, code: 'other', error: 'no answer' }; }
    catch (e) { return { ok: false, code: 'other', error: errText(e) }; }
    finally { clearInterval(idle); aiListeners.delete(g); aiListeners.delete(f); if (ai.current === id) ai.current = null; }
  },
  /* the key was removed, here or in another tab ('gone'); web: another tab changed it ('key'), or wrote a note about the person ('memory') */
  onChange(fn) { aiListeners.add(ev => { if (ev && ev.type === 'changed') fn(ev.what); }); },
  /* opens one of Anthropic's pages ('account', 'keys', 'billing') in the system browser, or a new tab */
  async open(name) { if (!aiLink || typeof aiLink.open !== 'function') return false; try { return await aiLink.open(String(name)); } catch (e) { return false; } },
  cancel() { if (aiLink && ai.current) try { aiLink.cancel(ai.current); } catch (e) { /* over */ } },
  /* "About you" notes between chats and the on/off switch (desktop: userData/shotref-ai-memory.json; web: this browser's storage) -> { on, notes: [{ id, text }] } or null */
  async memory() { if (!aiLink || typeof aiLink.memory !== 'function') return null; try { return await aiLink.memory(); } catch (e) { return null; } },
  async setMemory(m) { if (!aiLink || typeof aiLink.setMemory !== 'function') return null; try { return await aiLink.setMemory({ on: m.on !== false, notes: (m.notes || []).map(n => ({ id: String(n.id), text: String(n.text) })) }); } catch (e) { return null; } },
  current: null,
  idleLimit: 4 * 60 * 1000, /* longer than the main process's own watchdog (3 min), which normally answers first */
};

/* Find a model (desktop only: the main process searches Poly Pizza and keeps the key; see electron/models.cjs). Every call answers,
   never throws: a failure comes back as { ok: false, code, error } (search, get), null (thumb) or a "not ready" status. */
const pizza = desk && desk.models && typeof desk.models.search === 'function' ? desk.models : null;
const NO_MODELS = { ready: false, own: false, builtIn: false, canStore: false };
const models = {
  available: () => !!pizza,
  async status() { if (!pizza) return NO_MODELS; try { return (await pizza.status()) || NO_MODELS; } catch (e) { return NO_MODELS; } },
  async search(q, opts) { if (!pizza) return { ok: false, code: 'other', error: 'Only the desktop app can search for models.' }; try { return (await pizza.search(q, opts)) || { ok: false, code: 'other', error: 'No answer.' }; } catch (e) { return { ok: false, code: 'other', error: errText(e) }; } },
  async thumb(url) { if (!pizza) return null; try { return await pizza.thumb(url); } catch (e) { return null; } },
  async get(id) { if (!pizza) return { ok: false, code: 'other', error: 'Only the desktop app can add models from Poly Pizza.' }; try { return (await pizza.get(id)) || { ok: false, code: 'other', error: 'No answer.' }; } catch (e) { return { ok: false, code: 'other', error: errText(e) }; } },
  async setKey(k) { if (!pizza) return { ok: false, error: 'Only the desktop app has Find a model.' }; try { return await pizza.setKey(k); } catch (e) { return { ok: false, error: errText(e) }; } },
  async clearKey() { if (!pizza) return { ok: false }; try { return await pizza.clearKey(); } catch (e) { return { ok: false, error: errText(e) }; } },
  open(what, id) { if (pizza) pizza.open(what, id).catch(() => {}); },
  onProgress(fn) { if (pizza) try { pizza.onProgress(fn); } catch (e) { console.error('ShotRef: model progress', e); } },
};

/* Find a model's other library, Sketchfab (desktop only: the main process keeps the person's sign-in; see electron/sketchfab.cjs). Like
   models above, every call answers and never throws. */
const skfb = desk && desk.sketchfab && typeof desk.sketchfab.search === 'function' ? desk.sketchfab : null;
const ask = async (fn, none) => { if (!skfb) return none; try { return (await fn()) || none; } catch (e) { return none && none.error ? { ...none, error: errText(e) } : none; } };
const NO_SKFB = { ok: false, code: 'other', error: 'Only the desktop app can use Sketchfab.' };
const sketchfab = {
  available: () => !!skfb,
  status: () => ask(() => skfb.status(), { signedIn: false, name: '' }),
  signIn: () => ask(() => skfb.signIn(), NO_SKFB),
  cancel() { if (skfb) skfb.cancel(); },
  signOut: () => ask(() => skfb.signOut(), NO_SKFB),
  search: (q, opts) => ask(() => skfb.search(q, opts), NO_SKFB),
  thumb: url => ask(() => skfb.thumb(url), null),
  get: (id, sure) => ask(() => skfb.get(id, sure), NO_SKFB),
  open(what, id) { if (skfb) skfb.open(what, id).catch(() => {}); },
  onProgress(fn) { if (skfb) try { skfb.onProgress(fn); } catch (e) { console.error('ShotRef: Sketchfab progress', e); } },
};

/* the connector's link (desktop only: another AI app on this computer uses the building tools through the main process; see
   electron/connector.cjs). serve({ tools }, run): the page is ready; run({ name, input, client, from, gone() }) -> a Promise of the call's
   answer (from: which connection sent it; gone(): the main process no longer waits for this answer). */
const linkApi = desk && desk.link && typeof desk.link.ready === 'function' ? desk.link : null;
const LINK_OFF = { on: false, listening: false, error: null, connected: false, client: null, lastUsed: null, claude: false, file: null, other: null };
const connector = {
  available: () => !!linkApi,
  async status() { if (!linkApi) return LINK_OFF; try { return (await linkApi.status()) || LINK_OFF; } catch (e) { return LINK_OFF; } },
  async set(on) { if (!linkApi) return LINK_OFF; try { return (await linkApi.set(on === true)) || LINK_OFF; } catch (e) { return LINK_OFF; } },
  async install() { if (!linkApi) return { ok: false, error: 'Only the desktop app can link to another app.' }; try { return (await linkApi.install()) || { ok: false, error: 'no answer' }; } catch (e) { return { ok: false, error: errText(e) }; } },
  showFile() { if (linkApi) linkApi.showFile().catch(() => {}); },
  open(name) { if (linkApi) linkApi.open(name).catch(() => {}); },
  onState(fn) { if (linkApi) try { linkApi.onState(fn); } catch (e) { console.error('ShotRef: connector state', e); } },
  serve(info, run) {
    if (!linkApi) return;
    try {
      /* calls the main process gave up on (the app disconnected, the link was turned off, the time limit): one still waiting in line runs nothing */
      const dropped = new Set();
      if (typeof linkApi.onDrop === 'function') linkApi.onDrop(ids => { for (const id of Array.isArray(ids) ? ids : []) dropped.add(id); });
      linkApi.onCall(c => {
        if (!c || typeof c.name !== 'string') return;
        Promise.resolve().then(() => run({ name: c.name, input: c.input, client: c.client || null, from: c.from == null ? null : c.from, gone: () => dropped.has(c.id) }))
          .catch(e => { console.error('ShotRef: a connector call failed', e); return { ok: false, content: [{ type: 'text', text: 'ShotRef ran into a problem with that step.' }] }; })
          .then(r => { dropped.delete(c.id); try { linkApi.result(c.id, r); } catch (e) { console.error('ShotRef: connector answer', e); } });
      });
      linkApi.ready(info);
    } catch (e) { console.error('ShotRef: connector', e); }
  },
};

/* new versions: the desktop's updater, or the hosted page's own check (https only; tests on this computer's server set __shotrefHosted, the wait before the first check in ms).
   A file from disk and claude.ai have none: nothing there can fetch a newer page */
const updates = desk ? (desk.updates && typeof desk.updates.act === 'function' ? desk.updates : null)
  : hosted && (location.protocol === 'https:' || typeof window.__shotrefHosted === 'number') ? createWebUpdates({ version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '', wait: location.protocol === 'https:' ? undefined : window.__shotrefHosted }) : null;

export const platform = {
  connector,
  ai,
  models, sketchfab,
  kind, hosted, version: desk ? desk.version : null,
  saveBlob, saveProject, openProject, pickFile, renameProject,
  /* desktop: open a file from the recent list again (the crash box's Discard); resolves false when it can't */
  async openPath(p, n) { if (!desk || typeof desk.openPath !== 'function') return false; try { return !!(await desk.openPath(p, n)); } catch (e) { return false; } },
  /* desktop, for a project in the recent list that isn't the open one (its Rename and Delete). Never throw */
  async projectFile(p, withText = false) { if (!desk || typeof desk.projectFile !== 'function') return { ok: false }; try { return (await desk.projectFile(p, withText)) || { ok: false }; } catch (e) { return { ok: false }; } },
  async renameFile(p, name, mtime) { if (!desk || typeof desk.renameProject !== 'function') return { ok: false }; try { return (await desk.renameProject(p, name, mtime)) || { ok: false }; } catch (e) { return { ok: false, error: errText(e) }; } },
  async deleteProject(p, mtime) { if (!desk || typeof desk.deleteProject !== 'function') return { ok: false }; try { return (await desk.deleteProject(p, mtime)) || { ok: false }; } catch (e) { return { ok: false, error: errText(e) }; } },
  /* desktop: Show in folder for a file saveBlob just wrote (its result's path); false on the web and claude.ai, where the button is hidden */
  canShowFolder: !!(desk && typeof desk.showInFolder === 'function'),
  async showInFolder(p) { if (!desk || typeof desk.showInFolder !== 'function' || !p) return false; try { return !!(await desk.showInFolder(p)); } catch (e) { return false; } },
  /* desktop: opens the window's own File menu under its title (Help, How do I... Save and reopen my work) */
  fileMenu() { if (desk && typeof desk.fileMenu === 'function') try { desk.fileMenu(); } catch (e) { console.error('ShotRef: file menu', e); } },
  /* desktop: File > Open recent shows these ([{ id, name }], newest first) */
  setRecentMenu(list) { if (desk && typeof desk.setRecentMenu === 'function') try { desk.setRecentMenu(list); } catch (e) { console.error('ShotRef: recent menu', e); } },
  currentName: () => cur.name,
  fileRev: () => fileRev,
  currentPath: () => cur.path,
  currentMtime: () => cur.mtime,
  currentHandle: () => cur.handle, /* web: the file Save writes back to (null: none, or a browser without the API) */
  dropHandles,
  /* Save writes back to the open file: always on the desktop; on the web where the browser has the file boxes (Chrome, Edge) */
  canSaveInPlace: () => !!desk || canPick('showSaveFilePicker'),
  getDoc: () => cur.doc,
  /* Open / New / starters: a new document with no file yet */
  startDoc() { cur.doc = ++docSeq; setFile(null, null); },
  /* undo/redo moved to a step that belongs to another file (or none) */
  restoreDoc(id) { const d = docs[id]; if (!d || held) return; cur.doc = id; cur.name = d.name; cur.path = d.path; cur.mtime = d.mtime == null ? null : d.mtime; cur.handle = d.handle || null; updateTitle(); },
  isDirty: () => cur.dirty,
  dirtyRev: () => cur.rev, /* rises with every change that marks the project unsaved */
  /* while the practice stage shows, edits must not change the unsaved mark or the title (main.js enterPractice / leavePractice) */
  hold(on) { held = !!on; },
  setDirty(d) { if (held) return; d = !!d; if (d) cur.rev++; if (cur.dirty !== d) { cur.dirty = d; updateTitle(); } },
  /* a project was opened from a file (name, path and handle may be missing) */
  setCurrent(name, path, mtime, handle) { setFile(name, path, mtime, handle); cur.dirty = false; updateTitle(); },
  /* a new, unsaved project: forget the file */
  newProject() { cur.dirty = true; updateTitle(); },
  onMenu(cb) { if (desk && typeof desk.onMenu === 'function') desk.onMenu(cb); },
  onOpenFile(cb) { if (desk && typeof desk.onOpenFile === 'function') desk.onOpenFile(cb); },
  closeOk() { if (desk && typeof desk.closeOk === 'function') desk.closeOk(); },
  /* a new close request reached the page (not a repeat while it is still asking): Restart to update counts closes with it */
  closeAsked() { if (desk && typeof desk.closeAsked === 'function') desk.closeAsked(); },
  whatsNew() { if (desk && typeof desk.whatsNew === 'function') desk.whatsNew(); },
  checkUpdates() { if (desk && typeof desk.checkUpdates === 'function') desk.checkUpdates(); else if (updates) updates.act('check'); },
  updates,
};

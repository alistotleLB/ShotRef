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
 *   openProject()                            native Open dialog -> Promise<{ text, name, path, mtime } | null>
 *   renameProject(path, name, mtime)         renames that file in its folder (never over another) -> Promise<{ ok, name, path, mtime } | { ok:false, exists? }>
 *   openPath(path)                           opens a file from the recent list again (as onOpenFile) -> Promise<boolean>
 *   projectFile(path, withText)              a recent project's file, without opening it -> Promise<{ ok, mtime, text? } | { ok:false, gone? }>
 *   deleteProject(path, mtime)               a recent project's file goes to the Recycle Bin, if it is still as projectFile read it -> Promise<{ ok, gone? } | { ok:false, changed?, error }>
 *   fileMenu()                               opens the window's File menu (Help, How do I... Save and reopen my work)
 *   setRecentMenu([{ id, name }])            File > Open recent: the page's recent projects; a click sends the menu command 'recent:<id>'
 *   pickFile(kind, filters)                  native Open dialog for imports ('import' has its own remembered folder) -> Promise<{ name, type, data: ArrayBuffer } | null>
 *   setTitle(str)                            window title
 *   onMenu(cb)                               cb(cmd) for menu clicks: 'new' | 'open' | 'save' | 'save-as' | 'save-template' | 'recent' | 'recent:<id>' | 'export' | 'help' | 'about' | 'tour-basic' | 'tour-hands' | 'close-request'
 *   whatsNew(), checkUpdates()               desktop only: the main process shows What's new / runs a manual update check
 *   updates: { onState(fn), act(name) } | null   desktop only: the update status in About (electron/updater.cjs)
 *   ai.status() -> { hasKey, canStore }; ai.setKey(key) -> { ok, error? }; ai.clearKey(); ai.send(id, { system, messages, tools })
 *                                            -> { ok, message?: { content, stop_reason, stop_details }, error?, code? }; ai.cancel(id);
 *                                            ai.onEvent(cb): cb({ id, type: 'text', text }) while a request streams (electron/ai.cjs)
 *   link.status() / set(on) / install() / showFile() / open(name) / ready({ tools }) / result(id, answer) /
 *                                            onCall(cb) / onDrop(cb) / onState(cb): the connector, another AI app's way in (electron/connector.cjs)
 *   models.status() / search(q, opts) / thumb(url) / get(id) / setKey(key) / clearKey() / open(what, id) / onProgress(cb):
 *                                            Find a model, Poly Pizza searches and downloads (electron/models.cjs)
 *   sketchfab.status() -> { signedIn, name } / signIn() / cancel() / signOut() / search(q, { cat, next }) / thumb(url) / get(id) /
 *                                            open(what, id) / onProgress(cb): Find a model's other library (electron/sketchfab.cjs)
 *   onOpenFile(cb)                           cb({ text, name, path }): a file passed on launch, double-clicked or picked from Recent
 *   Notes for the main process: do not give menu items the page's own shortcuts (Ctrl+S, Ctrl+Shift+S, Ctrl+O, Ctrl+N), or they fire twice
 *   (registerAccelerator:false keeps the label). Send 'close-request' on every close attempt; do not latch a "closing" flag.
 *   Queue onOpenFile / menu events that arrive before the page registers its callbacks. Cancel the window's page-title-updated
 *   event so document.title does not overwrite setTitle.
 *   closeOk()                                the page calls this once closing is allowed. After 'close-request' the main
 *                                            process waits for it (Cancel in the page simply never calls it)
 *   closeAsked()                             the page calls this for each new close request (not a repeat while its question is open)
 */
const desk = typeof window !== 'undefined' && window.shotrefDesktop && typeof window.shotrefDesktop === 'object' ? window.shotrefDesktop : null;
const kind = desk ? 'desktop' : (typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function') ? 'claude' : 'web';

/* downloads capability on claude.ai; plain <a download> elsewhere. undefined: claude.ai has not answered yet; null: it refused (a
   visitor with only the link), and a plain download link does nothing inside its frame, so nothing can be saved there */
let dlApi;
const dlReady = (async () => {
  try { if (kind === 'claude') dlApi = (await window.claude.use('downloads')) || null; } catch (e) { dlApi = null; }
})();

/* where the open project lives (desktop only knows a path) and whether it has unsaved changes */
/* history steps carry a document id; docs maps it to its file. Save / Save as update the current document's entry. */
const docs = { 1: { name: null, path: null, mtime: null } };
let docSeq = 1;
const cur = { doc: 1, name: null, path: null, mtime: null, dirty: false, rev: 0 };
let held = false; /* the practice stage is showing: the unsaved mark and the window title stay as the real project had them */
const setFile = (name, path, mtime) => { cur.name = name || null; cur.path = path || null; cur.mtime = typeof mtime === 'number' ? mtime : null; docs[cur.doc] = { name: cur.name, path: cur.path, mtime: cur.mtime }; }; /* rev counts edits, so a save only clears the mark if nothing changed while it ran */
function updateTitle() {
  if (!desk || held) return; /* the page title stays "ShotRef" on the web */
  try { desk.setTitle((cur.dirty ? '• ' : '') + (cur.name ? cur.name + ' - ' : '') + 'ShotRef'); } catch (e) { console.error('ShotRef: could not set the window title', e); }
}
const errText = e => (e && (e.message || e.error)) || String(e || 'unknown error');

/* Save a file. Returns { ok, name, folder?, path? (desktop only) } | { ok:false, canceled } | { ok:false, error, blocked? (claude.ai lets nothing be saved) } */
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
    return { ok: true, name: filename };
  } catch (e) { console.error('ShotRef: could not save', e); return { ok: false, error: errText(e) }; }
}

/* Save the project text. opts: { saveAs, name (suggested file name) }. On desktop a known path is written to directly.
   The save belongs to the document that was on screen when it started (doc): if another project was opened, or undo stepped into another
   file's history, while it was writing, only that document's entry learns the file, never the one on screen now (finding 5). */
async function saveProject(text, opts = {}) {
  const name = opts.name || 'shotref.shotref', rev = cur.rev, doc = cur.doc;
  if (!desk) {
    const r = await saveBlob(name, new Blob([text], { type: 'application/json' }), { filters: [{ name: 'ShotRef project', extensions: ['shotref'] }] });
    if (r.ok && cur.doc === doc) { cur.name = r.name || name; docs[doc] = { ...docs[doc], name: cur.name }; if (cur.rev === rev) cur.dirty = false; } /* the recent list marks it "Saved file" */
    return r;
  }
  try {
    const r = await desk.saveProject(text, { saveAs: !!opts.saveAs, path: opts.saveAs ? null : cur.path, name, mtime: opts.saveAs ? null : cur.mtime });
    if (r && r.ok) {
      const was = docs[doc] || {}, mt = typeof r.mtime === 'number' ? r.mtime : null;
      if (cur.doc === doc) { setFile(r.name || cur.name, r.path || cur.path, mt); if (cur.rev === rev) cur.dirty = false; updateTitle(); }
      else docs[doc] = { name: r.name || was.name || null, path: r.path || was.path || null, mtime: mt };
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

/* Desktop: the native Open dialog. Web: opens the page's file picker (its change handler loads the file), so it answers null. */
async function openProject(webInput) {
  if (!desk) { if (webInput) webInput.click(); return null; }
  try { return (await desk.openProject()) || null; }
  catch (e) { console.error('ShotRef: could not open', e); return null; }
}

/* Desktop: pick a file to import (native dialog, remembers the folder) as a File. null = cancelled. undefined = not desktop: use the page's own file input. */
async function pickFile(filters) {
  if (!desk || typeof desk.pickFile !== 'function') return undefined;
  try { const r = await desk.pickFile('import', filters || []); return r && r.data ? new File([r.data], r.name, { type: r.type || '' }) : null; }
  catch (e) { console.error('ShotRef: could not pick a file', e); return null; }
}

/* the AI assistant's link (desktop only: the main process holds the key and talks to Anthropic; see electron/ai.cjs) */
const aiLink = desk && desk.ai && typeof desk.ai.send === 'function' ? desk.ai : null;
const aiListeners = new Set();
if (aiLink) try { aiLink.onEvent(ev => { for (const f of aiListeners) try { f(ev); } catch (e) { console.error(e); } }); } catch (e) { console.error('ShotRef: AI events', e); }
let aiSeq = 0;
const ai = {
  available: () => !!aiLink,
  async status() { if (!aiLink) return { hasKey: false, canStore: false }; try { return await aiLink.status(); } catch (e) { return { hasKey: false, canStore: false }; } },
  async setKey(k) { if (!aiLink) return { ok: false, error: 'Only the desktop app has the assistant.' }; try { return await aiLink.setKey(k); } catch (e) { return { ok: false, error: errText(e) }; } },
  async clearKey() { if (!aiLink) return { ok: false }; try { return await aiLink.clearKey(); } catch (e) { return { ok: false, error: errText(e) }; } },
  /* one request; onText(delta) gets the streamed words, onStatus({ status, name }) what it is doing. Returns the main process's answer. */
  async send(req, onText, onStatus) {
    if (!aiLink) return { ok: false, code: 'unavailable', error: 'Only the desktop app has the assistant.' };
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
  /* opens one of Anthropic's pages ('account', 'keys', 'billing') in the system browser */
  async open(name) { if (!aiLink || typeof aiLink.open !== 'function') return false; try { return await aiLink.open(String(name)); } catch (e) { return false; } },
  cancel() { if (aiLink && ai.current) try { aiLink.cancel(ai.current); } catch (e) { /* over */ } },
  /* "About you" notes between chats and the on/off switch (desktop: userData/shotref-ai-memory.json) -> { on, notes: [{ id, text }] } or null */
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
  get: id => ask(() => skfb.get(id), NO_SKFB),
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

export const platform = {
  connector,
  ai,
  models, sketchfab,
  kind, version: desk ? desk.version : null,
  saveBlob, saveProject, openProject, pickFile, renameProject,
  /* desktop: open a file from the recent list again (the crash box's Discard); resolves false when it can't */
  async openPath(p) { if (!desk || typeof desk.openPath !== 'function') return false; try { return !!(await desk.openPath(p)); } catch (e) { return false; } },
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
  currentPath: () => cur.path,
  currentMtime: () => cur.mtime,
  getDoc: () => cur.doc,
  /* Open / New / starters: a new document with no file yet */
  startDoc() { cur.doc = ++docSeq; setFile(null, null); },
  /* undo/redo moved to a step that belongs to another file (or none) */
  restoreDoc(id) { const d = docs[id]; if (!d || held) return; cur.doc = id; cur.name = d.name; cur.path = d.path; cur.mtime = d.mtime == null ? null : d.mtime; updateTitle(); },
  isDirty: () => cur.dirty,
  /* while the practice stage shows, edits must not change the unsaved mark or the title (main.js enterPractice / leavePractice) */
  hold(on) { held = !!on; },
  setDirty(d) { if (held) return; d = !!d; if (d) cur.rev++; if (cur.dirty !== d) { cur.dirty = d; updateTitle(); } },
  /* a project was opened from a file (name/path may be missing, e.g. drag-drop has no path) */
  setCurrent(name, path, mtime) { setFile(name, path, mtime); cur.dirty = false; updateTitle(); },
  /* a new, unsaved project: forget the file */
  newProject() { cur.dirty = true; updateTitle(); },
  onMenu(cb) { if (desk && typeof desk.onMenu === 'function') desk.onMenu(cb); },
  onOpenFile(cb) { if (desk && typeof desk.onOpenFile === 'function') desk.onOpenFile(cb); },
  closeOk() { if (desk && typeof desk.closeOk === 'function') desk.closeOk(); },
  /* a new close request reached the page (not a repeat while it is still asking): Restart to update counts closes with it */
  closeAsked() { if (desk && typeof desk.closeAsked === 'function') desk.closeAsked(); },
  whatsNew() { if (desk && typeof desk.whatsNew === 'function') desk.whatsNew(); },
  checkUpdates() { if (desk && typeof desk.checkUpdates === 'function') desk.checkUpdates(); },
  updates: desk && desk.updates && typeof desk.updates.act === 'function' ? desk.updates : null,
};

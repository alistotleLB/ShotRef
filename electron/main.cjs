/* ShotRef desktop shell. Loads the same dist/ShotRef.html as the web build; the page only talks to this file through preload.cjs.
 * See the contract at the top of src/platform.js. */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, screen, nativeTheme, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const quiet = require('./quiet.cjs'); /* test runs only: windows open behind the owner's and never take focus (see quiet.cjs) */
const updater = require('./updater.cjs');
const popup = require('./popup.cjs'); /* ShotRef's own message boxes, in place of dialog.showMessageBox (no Windows look, no alert sound) */
const connector = require('./connector.cjs'); /* another AI app's way in to the building tools (off until the person turns it on) */
const models = require('./models.cjs'); /* Find a model: Poly Pizza searches and downloads, with the key kept here (the page stays offline) */
const sketchfab = require('./sketchfab.cjs'); /* Find a model, Sketchfab: searches, the person's sign-in and downloads */
const { verCmp, cleanNotes, foldGeneral, GENERAL_LINE } = require('./notes.cjs'); /* What's new's rules, shared with the web page */
const ai = require('./ai.cjs'); /* the AI assistant's key and its requests to Anthropic (the page itself stays offline) */

const PAGE = path.join(__dirname, '..', 'dist', 'ShotRef.html');
const ICON = path.join(__dirname, '..', 'branding', 'shotref.ico');
const PROJECT_FILTERS = [{ name: 'ShotRef project', extensions: ['shotref', 'json'] }];
const isProjectFile = p => /\.(shotref|json)$/i.test(p);

let win = null;
/* files ShotRef opened or saved lately (newest first): Save and rename write straight to one only while it is unchanged on disk, and the
   page's recent list opens one again (shotref:open-path). More than the page keeps (Settings: up to 50), so its saved files stay openable. */
const RECENT_FILES = 60;
const WHATS_NEW_DELAY_MS = 700; /* let the window paint first */
let closeAllowed = false;
let pageReady = false; /* the page registered its menu callback, so it can answer a close request */
let pendingFiles = []; /* files asked for before the page listens, in the order they were asked for: opened in it then, so the last one stays, or the one before it when that can't be opened */
const allowedPaths = new Map(); /* paths the page may write to (only ones that came from a dialog, argv or the recent list) -> the file's last-modified time after ShotRef last wrote it (null: only read) */

/* ---------- small settings file: last folder per kind + recent list ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'shotref-settings.json');
let settings = { folders: {}, recent: [], autoUpdate: true, lastVersion: null, window: null };
let hadSettings = false; /* a settings file existed before this launch: ShotRef ran here before (so this may be an update) */
function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    settings = {
      folders: s && typeof s.folders === 'object' && s.folders ? s.folders : {},
      recent: Array.isArray(s && s.recent) ? s.recent.filter(p => typeof p === 'string').slice(0, RECENT_FILES) : [],
      autoUpdate: !(s && s.autoUpdate === false), /* on unless the user turned it off in Help */
      lastVersion: s && typeof s.lastVersion === 'string' ? s.lastVersion : null, /* the version that last ran: drives What's new */
      window: cleanWindow(s && s.window), /* where the window was last: {x, y, width, height, maximized} */
    };
    hadSettings = true;
  } catch (e) { /* first run or unreadable: start fresh */ }
}
const finite = v => typeof v === 'number' && isFinite(v);
function cleanWindow(w) {
  if (!w || typeof w !== 'object' || ![w.x, w.y, w.width, w.height].every(finite) || w.width < 200 || w.height < 200) return null;
  return { x: Math.round(w.x), y: Math.round(w.y), width: Math.round(w.width), height: Math.round(w.height), maximized: !!w.maximized };
}
/* written to a temp file and renamed over the old one, so a crash mid-write never loses the recent list and window place */
function saveSettings() {
  const file = settingsFile(), tmp = file + '.tmp-' + process.pid;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(settings));
    for (let i = 0; ; i++) { try { fs.renameSync(tmp, file); break; } catch (e) { if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code)) throw e; } }
  }
  catch (e) { console.error('ShotRef: could not save settings', e); try { fs.unlinkSync(tmp); } catch (e2) { } }
}
function folderFor(kind) {
  const d = settings.folders[kind];
  try { if (d && fs.statSync(d).isDirectory()) return d; } catch (e) { /* folder is gone */ }
  return app.getPath('documents');
}
function rememberFolder(kind, file) { settings.folders[kind] = path.dirname(file); saveSettings(); }
function addRecent(file) {
  settings.recent = [file, ...settings.recent.filter(p => p !== file)].slice(0, RECENT_FILES);
  saveSettings();
  try { app.addRecentDocument(file); } catch (e) { /* not fatal */ }
  buildMenu();
}

/* ---------- helpers ---------- */
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
function plainError(e) {
  const c = e && e.code;
  if (c === 'ENOSPC') return 'The disk is full.';
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return 'ShotRef is not allowed to write to that folder.';
  if (c === 'ENOENT') return 'That folder or file is gone.';
  return 'Could not write the file (' + ((e && e.message) || 'unknown error') + ').';
}
/* the first n characters of a name, never half an emoji */
const cutText = (s, n) => { let o = ''; for (const { segment } of new Intl.Segmenter().segment(s.slice(0, n + 40))) { if (o.length + segment.length > n) break; o += segment; } return o; };
const cleanName = (n, fallback) => cutText((typeof n === 'string' && n.trim() ? n.trim() : fallback).replace(/[\\/:*?"<>|]/g, '_'), 120);
/* an export's name, cleaned and fitted to 120 characters: the scene and shot names ("Park meeting - Shot 1 - …") are shortened, the
   longest first, so the ending ("2.74s", "Picture 12", a date stamp) and the extension always stay */
function keepExt(n, fallback) {
  const raw = typeof n === 'string' ? n.slice(0, 400) : '', ext = path.extname(raw).replace(/[^\w.]/g, '').slice(0, 12);
  const whole = (raw.trim() ? raw.trim() : fallback).replace(/[\\/:*?"<>|]/g, '_');
  const stem = ext && whole.endsWith(ext) ? whole.slice(0, -ext.length) : whole;
  const parts = stem.split(' - ');
  /* the ending: the short parts at the end (moment, picture number, date stamp), at most 48 characters, kept whole */
  let k = parts.length - 1, end = '';
  while (k > 0 && (' - ' + parts[k] + end).length <= 48) end = ' - ' + parts[k--] + end;
  const head = parts.slice(0, k + 1), len = () => head.join(' - ').length + end.length + ext.length;
  while (len() > 120) {
    let i = -1; /* the longest name part that may shrink, down to 8 characters */
    for (let j = 0; j < head.length; j++) if (head[j].length > 8 && (i < 0 || head[j].length > head[i].length)) i = j;
    if (i < 0) break;
    head[i] = head[i].slice(0, Math.max(8, head[i].length - (len() - 120))).trim();
  }
  /* still too long (names made of many short parts): cut the names, never the ending */
  return head.join(' - ').slice(0, 120 - end.length - ext.length).replace(/[\s-]+$/, '').trim() + end + ext;
}
/* the Save dialog suggests "Park meeting - Shot 1 (2).mp4" when that name is taken in the folder, as a browser download does */
function freeName(dir, name) {
  const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 100; i++) { const f = path.join(dir, i === 1 ? name : `${stem} (${i})${ext}`); try { if (!fs.existsSync(f)) return f; } catch (e) { return f; } }
  return path.join(dir, name);
}
const cleanFilters = f => (Array.isArray(f) ? f : [])
  .filter(x => x && typeof x.name === 'string' && Array.isArray(x.extensions)).slice(0, 6)
  .map(x => ({ name: x.name.slice(0, 60), extensions: x.extensions.filter(e => typeof e === 'string' && /^[\w.]{1,12}$/.test(e)).slice(0, 8) }))
  .filter(x => x.extensions.length);

/* I2: write to a temp file next to the target, then rename over it, so a failed write never damages the existing file */
/* same: asked just before the file is replaced; false stops with the code ECHANGED */
async function writeAtomic(file, data, enc, same) {
  const tmp = file + '.tmp-' + process.pid;
  try {
    await fs.promises.writeFile(tmp, data, enc);
    for (let i = 0; ; i++) { /* sync tools and antivirus can hold the target for a moment */
      if (same && !(await same())) throw Object.assign(new Error('The file changed.'), { code: 'ECHANGED' });
      try { await fs.promises.rename(tmp, file); break; }
      catch (e) { if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code)) throw e; await new Promise(r => setTimeout(r, 100)); }
    }
  }
  catch (e) { await fs.promises.unlink(tmp).catch(() => {}); throw e; }
}

/* a file's last-modified time (ms), or null: a project restored after a restart writes straight to its file only while the file is unchanged */
const mtimeOf = file => fs.promises.stat(file).then(s => s.mtimeMs, () => null);
/* the biggest files worth reading (the page's FILE_MAX in src/main.js): looked at before a byte is read */
const PROJECT_MAX = 600e6, IMPORT_MAX = { glb: 315e6, gltf: 315e6, shotref: PROJECT_MAX, json: PROJECT_MAX }, PHOTO_MAX = 300e6;
const overMax = async (file, max) => { const n = (await fs.promises.stat(file)).size; return n > max ? n : 0; };
async function readProject(file) {
  const big = await overMax(file, PROJECT_MAX); if (big) throw new Error('This file is too big for ShotRef (' + Math.round(big / 1048576) + ' MB).');
  const mtime = await mtimeOf(file); /* before reading: a change while it is read counts as one ShotRef has not seen */
  const text = await fs.promises.readFile(file, 'utf8');
  if (!allowedPaths.has(file)) allowedPaths.set(file, null);
  rememberFolder('project', file); addRecent(file);
  return { text, name: path.basename(file), path: file, mtime };
}
/* a file somebody asked for is about to be read: the page is told first, so a slow one never opens over one asked for later (askOpen in src/main.js) */
let openAsked = 0;
const sayAsked = () => { send('shotref:open-file', { asked: ++openAsked }); return openAsked; };
async function openPath(file) { /* argv, second launch */
  if (!win || !pageReady) { pendingFiles = [...pendingFiles.filter(f => f !== file), file]; return; } /* the page is not listening yet: open it once it is */
  const asked = sayAsked();
  try { send('shotref:open-file', { ...(await readProject(file)), asked }); }
  catch (e) {
    send('shotref:open-file', { asked, failed: true }); /* (a first start waits for the answer before it shows anything) */
    if (e && e.code === 'ENOENT') { settings.recent = settings.recent.filter(p => p !== file); saveSettings(); buildMenu(); }
    popup.show(win, { type: 'error', title: 'Open', message: 'Could not open that file.', detail: String((e && e.message) || e) });
  }
}
const fileFromArgs = args => args.slice(1).find(a => typeof a === 'string' && !a.startsWith('-') && isProjectFile(a) && fs.existsSync(a));

/* ---------- IPC (every input is checked here; the page is not trusted) ---------- */
ipcMain.handle('shotref:save-blob', async (e, name, data, filters) => {
  try {
    if (typeof name !== 'string' || !(data instanceof ArrayBuffer || ArrayBuffer.isView(data))) return { ok: false, error: 'Bad request.' };
    const r = await dialog.showSaveDialog(win, { defaultPath: freeName(folderFor('export'), keepExt(name, 'shotref-export')), filters: cleanFilters(filters) });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const buf = data instanceof ArrayBuffer ? Buffer.from(data) : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    await writeAtomic(r.filePath, buf);
    rememberFolder('export', r.filePath);
    savedFiles.add(r.filePath);
    return { ok: true, name: path.basename(r.filePath), folder: path.dirname(r.filePath), path: r.filePath }; /* the folder: the Export window says where the video went; the path: Show in folder */
  } catch (err) { console.error('ShotRef: save failed', err); return { ok: false, error: plainError(err) }; }
});
/* Show in folder (the "Video saved" window and the saved-file message): only a file this session saved through save-blob */
const savedFiles = new Set();
ipcMain.handle('shotref:show-in-folder', async (e, file) => {
  if (typeof file !== 'string' || !savedFiles.has(file)) return false;
  try { if (!fs.existsSync(file)) return false; shell.showItemInFolder(file); return true; } catch (err) { console.error('ShotRef: show in folder', err); return false; }
});

ipcMain.handle('shotref:save-project', async (e, text, opts) => {
  try {
    if (typeof text !== 'string') return { ok: false, error: 'Bad request.' };
    opts = opts && typeof opts === 'object' ? opts : {};
    /* write straight to a path only if we handed it out ourselves; anything else gets the Save dialog */
    let file = null, changed = false;
    if (!opts.saveAs && typeof opts.path === 'string') {
      /* and only while nobody changed it since: its last-modified time is the one the page's project was read or saved at (if the page has none,
         the one of ShotRef's own last write; a page that has an older one holds an older version), looked at again just before the file is
         replaced. Otherwise the Save dialog, which says why. A project restored after a restart is still linked to its file through the recent
         list. A file that is gone is written again if it was handed out this session. */
      const ours = allowedPaths.has(opts.path), wrote = ours ? allowedPaths.get(opts.path) : null;
      const same = async () => {
        let now; try { now = (await fs.promises.stat(opts.path)).mtimeMs; } catch (err) { if (err && err.code === 'ENOENT') return ours; throw err; }
        return typeof opts.mtime === 'number' ? now === opts.mtime : wrote !== null && now === wrote;
      };
      if (ours || settings.recent.includes(opts.path)) {
        if (await same()) { try { await writeAtomic(opts.path, text, 'utf8', same); file = opts.path; } catch (err) { if (!err || err.code !== 'ECHANGED') throw err; } }
        changed = !file && (await mtimeOf(opts.path)) !== null;
      }
    }
    if (!file) {
      const r = await dialog.showSaveDialog(win, {
        ...(changed ? { title: 'Something else changed "' + path.basename(opts.path) + '". Save under a new name to keep both.' } : {}),
        defaultPath: changed ? freeName(path.dirname(opts.path), path.basename(opts.path)) : path.join(folderFor('project'), cleanName(opts.name, 'shotref.shotref')),
        filters: [{ name: 'ShotRef project', extensions: ['shotref'] }],
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      file = r.filePath; await writeAtomic(file, text, 'utf8');
    }
    const mtime = await mtimeOf(file);
    allowedPaths.set(file, mtime); rememberFolder('project', file); addRecent(file);
    return { ok: true, name: path.basename(file), path: file, mtime };
  } catch (err) { console.error('ShotRef: project save failed', err); return { ok: false, error: plainError(err) }; }
});

/* rename the open project's file in its folder (the name in the top bar). Only a file ShotRef handed out, or one in the recent list that
   nobody changed since (same last-modified time, as Save checks). Never over another file. -> { ok, name, path, mtime } | { ok:false, exists? } */
ipcMain.handle('shotref:rename-project', async (e, file, name, mtime) => {
  try {
    if (typeof file !== 'string' || typeof name !== 'string' || !name.trim() || !isProjectFile(file)) return { ok: false, error: 'Bad request.' };
    const known = (allowedPaths.has(file) || settings.recent.includes(file)) && (typeof mtime !== 'number' ? allowedPaths.has(file) : (await mtimeOf(file)) === mtime); /* (the file as ShotRef last saw it, not one another program put there since) */
    if (!known) return { ok: false, error: 'Not a file ShotRef opened.' };
    const to = path.join(path.dirname(file), cleanName(name.replace(/\.shotref$/i, ''), 'Untitled scene') + '.shotref');
    if (to !== file) {
      /* only the case changes: the same file, unless the folder tells names apart by case (then another file may have that name) */
      const same = to.toLowerCase() === file.toLowerCase() && !(await fs.promises.readdir(path.dirname(file)).catch(() => [])).includes(path.basename(to));
      if (!same) { /* claim the new name first ('wx' fails if any file has it), so a rename never replaces another file */
        try { await (await fs.promises.open(to, 'wx')).close(); }
        catch (err) { if (err && err.code === 'EEXIST') return { ok: false, exists: true, name: path.basename(to) }; throw err; }
      }
      try { await fs.promises.rename(file, to); }
      catch (err) { if (!same) await fs.promises.unlink(to).catch(() => {}); throw err; }
      if (allowedPaths.has(file)) { allowedPaths.set(to, allowedPaths.get(file)); allowedPaths.delete(file); } /* (one renamed from the recent list only: Save still checks that nobody changed it) */
      settings.recent = settings.recent.map(p => (p === file ? to : p)); addRecent(to);
    }
    return { ok: true, name: path.basename(to), path: to, mtime: await mtimeOf(to) };
  } catch (err) { console.error('ShotRef: rename failed', err); return { ok: false, error: plainError(err) }; }
});
/* a project in the recent list, for its Rename and Delete: is its file still there, and what is in it (withText: the delete window lists its
   models)? Only a project file ShotRef opened or saved lately. -> { ok, mtime, text? } | { ok:false, gone? } */
const knownProject = file => typeof file === 'string' && isProjectFile(file) && (settings.recent.includes(file) || allowedPaths.has(file));
ipcMain.handle('shotref:project-file', async (e, file, withText) => {
  if (!knownProject(file)) return { ok: false };
  try { const st = await fs.promises.stat(file); if (!st.isFile() || (withText === true && st.size > PROJECT_MAX)) return { ok: false }; return { ok: true, mtime: st.mtimeMs, ...(withText === true ? { text: await fs.promises.readFile(file, 'utf8') } : {}) }; }
  catch (err) { return { ok: false, gone: !!err && err.code === 'ENOENT' }; }
});
/* delete a project from the recent list: its file goes to the Recycle Bin, never away for good (trashItem fails where there is no bin).
   mtime: the file as the delete window read it; one changed since is left alone. -> { ok, gone? (it was not there any more) } | { ok:false, changed? } */
ipcMain.handle('shotref:delete-project', async (e, file, mtime) => {
  if (!knownProject(file)) return { ok: false, error: 'Not a file ShotRef opened.' };
  let gone = false;
  try { const st = await fs.promises.stat(file); if (!st.isFile() || st.mtimeMs !== mtime) return { ok: false, changed: true, error: 'The file changed.' }; } catch (err) { if (!err || err.code !== 'ENOENT') return { ok: false, error: plainError(err) }; gone = true; }
  try { if (!gone) await shell.trashItem(path.normalize(file)); }
  catch (err) { console.error('ShotRef: could not delete the project file', err); return { ok: false, error: 'It could not be moved to the Recycle Bin.' }; }
  allowedPaths.delete(file); settings.recent = settings.recent.filter(p => p !== file); saveSettings(); buildMenu();
  return { ok: true, gone };
});
/* open a saved file again (the crash box's Discard, a saved file in the recent list): only a project file ShotRef opened or saved lately */
ipcMain.handle('shotref:open-path', async (e, file, n) => { /* n: the page's own number for it, sent back with the text */
  if (typeof file !== 'string' || !isProjectFile(file) || !(settings.recent.includes(file) || allowedPaths.has(file))) return false;
  try {
    const f = await readProject(file);
    /* the loader's own test (normalizeProject): an older file may have no app marker; a file with no scene in it is not one */
    const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    try { const j = JSON.parse(f.text); if (!isObj(j) || (j.app !== undefined && j.app !== 'ShotRef') || !isObj(j.state) || !isObj(j.state.camera)) return false; } catch (e) { return false; } /* damaged: the caller keeps what it has */
    send('shotref:open-file', { ...f, ...(Number.isInteger(n) ? { n } : {}) }); return true;
  }
  catch (err) { console.error('ShotRef: could not open the saved file again', err); return false; }
});
/* File > Open recent lists the page's own recent projects (one list, with the Recent projects window): [{ id, name }], newest first */
let pageRecent = [];
/* Help, How do I... "Save and reopen my work": the File menu opens under its own title, the control the answer is in */
ipcMain.on('shotref:file-menu', e => {
  const m = Menu.getApplicationMenu(), f = m && m.items.find(i => i.label === 'File');
  if (f && f.submenu && win && !win.isDestroyed() && e.sender === win.webContents) f.submenu.popup({ window: win, x: 0, y: 0 });
});
ipcMain.on('shotref:recent-menu', (e, list) => {
  pageRecent = Array.isArray(list) ? list.filter(r => r && typeof r.id === 'string' && typeof r.name === 'string').slice(0, 50).map(r => ({ id: r.id.slice(0, 80), name: cutText(r.name, 80) })) : [];
  buildMenu();
});

ipcMain.handle('shotref:open-project', async () => {
  let asked = 0;
  try {
    const r = await dialog.showOpenDialog(win, { defaultPath: folderFor('project'), properties: ['openFile'], filters: PROJECT_FILTERS });
    if (r.canceled || !r.filePaths[0]) return null;
    asked = sayAsked(); return { ...(await readProject(r.filePaths[0])), asked };
  } catch (err) {
    if (asked) send('shotref:open-file', { asked, failed: true });
    console.error('ShotRef: open failed', err);
    popup.show(win, { type: 'error', title: 'Open', message: 'Could not open that file.', detail: String((err && err.message) || err) });
    return null;
  }
});

const IMPORT_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', glb: 'model/gltf-binary', gltf: 'model/gltf+json' };
ipcMain.handle('shotref:pick-file', async (e, kind, filters) => {
  try {
    const r = await dialog.showOpenDialog(win, { defaultPath: folderFor('import'), properties: ['openFile'], filters: cleanFilters(filters) });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0], big = await overMax(file, IMPORT_MAX[path.extname(file).slice(1).toLowerCase()] || PHOTO_MAX);
    if (big) return { tooBig: true, name: path.basename(file), size: big };
    const data = await fs.promises.readFile(file);
    rememberFolder('import', file);
    return { name: path.basename(file), type: IMPORT_TYPES[path.extname(file).slice(1).toLowerCase()] || '', data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
  } catch (err) { console.error('ShotRef: pick failed', err); return null; }
});

ipcMain.on('shotref:page-ready', () => { pageReady = true; send('shotref:update', updater.state()); /* a reloaded page starts from idle: give it what is known */ for (const f of pendingFiles.splice(0)) openPath(f); });
ipcMain.on('shotref:set-title', (e, t) => { if (typeof t === 'string' && win && !win.isDestroyed()) win.setTitle(t.slice(0, 200)); });
/* the page says a close request is a new one (a second click while it is still asking is not): Restart to update counts it */
ipcMain.on('shotref:close-asked', e => { if (win && !win.isDestroyed() && e.sender === win.webContents) updater.closeAsked(); });
ipcMain.on('shotref:close-ok', () => { closeAllowed = true; if (win && !win.isDestroyed()) win.close(); });
ipcMain.on('shotref:version-sync', e => { e.returnValue = app.getVersion(); });
/* buttons in the page's About window */
ipcMain.on('shotref:whats-new', () => { showWhatsNew(null, false).catch(e => console.error("ShotRef: What's new", e)); });
ipcMain.on('shotref:check-updates', () => updater.act('check'));
/* the update status and buttons in About (electron/updater.cjs); See what's new is here, beside the other What's new box */
ipcMain.on('shotref:update-act', (e, name) => { if (name === 'news') showUpdateNews().catch(err => console.error("ShotRef: What's new", err)); else updater.act(String(name)); });
ai.register();
models.register();
sketchfab.register({ getWin: () => win });
connector.register({ getWin: () => win });

/* ---------- What's new ----------
   After an update, list every change between the version that last ran here and this one: all of them, newest first.
   The notes are in whats-new.json, shipped with the app, so this works offline; the web page shows the same ones (src/main.js).
   A fresh install shows nothing (the page welcomes the user). A settings file without lastVersion comes from 1.4.0 or older,
   before the version was remembered: there is no way to know which one, so every listed version up to this one is shown. */
function readNotes() {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'whats-new.json'), 'utf8'));
    return cleanNotes(list);
  } catch (e) { console.error("ShotRef: could not read What's new", e); return []; }
}
/* fromUpdate: every version after `since` (null = unknown: all) up to this one. From the Help menu: this version's notes only. */
function showWhatsNew(since, fromUpdate) {
  const cur = app.getVersion();
  const upTo = readNotes().filter(n => verCmp(n.version, cur) <= 0);
  const notes = fromUpdate ? foldGeneral(upTo.filter(n => since === null || verCmp(n.version, since) > 0)) : upTo.slice(0, 1);
  if (!notes.length) return Promise.resolve(null);
  return popup.show(win, {
    type: 'info', title: "What's new", width: 520,
    message: fromUpdate ? 'ShotRef is updated to ' + cur + '.' : "What's new in ShotRef " + notes[0].version,
    detail: !fromUpdate ? '' : since ? 'Everything that changed since ' + since + ':' : 'Here is what changed in recent versions:',
    notes, buttons: ['Start working'], defaultId: 0, cancelId: 0,
  });
}
/* See what's new, before updating: every version newer than this one, newest first, from the release notes the update check
   downloaded (GitHub's release text: its list items, and the general line); none: the GitHub releases page instead */
const decodeHtml = t => t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
  .replace(/&#(\d+);|&#x([0-9a-f]+);/gi, (m, d, x) => { try { return String.fromCodePoint(d ? +d : parseInt(x, 16)); } catch (e) { return ''; } }).replace(/&amp;/g, '&');
const plainText = t => decodeHtml(String(t).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
function noteItems(note) {
  if (typeof note !== 'string' || !note.trim()) return [];
  const lis = [...note.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(m => plainText(m[1])).filter(Boolean);
  const lines = note.replace(/<br\s*\/?>|<\/p>|<\/h\d>|<\/li>/gi, '\n').split('\n').map(l => plainText(l).replace(/^[-*\u2022]\s+/, ''));
  const general = lines.some(l => l.toLowerCase() === GENERAL_LINE.toLowerCase()) ? [GENERAL_LINE] : [];
  if (!lis.length && !/<[a-z]/i.test(note)) { const md = note.split('\n').map(l => l.trim()).filter(l => /^[-*\u2022]\s/.test(l)); if (md.length) return [...md.map(l => plainText(l.replace(/^[-*\u2022]\s+/, ''))), ...general]; } /* plain Markdown: its bullet lines */
  return [...lis, ...general]; /* headings, the intro, the download table and footer are not changes: a fix-only release is just the general line */
}
function updateNotes(i) {
  const cur = app.getVersion(), rn = i && i.releaseNotes;
  const list = Array.isArray(rn) ? rn.map(n => ({ version: String((n && n.version) || ''), note: n && n.note })) : rn ? [{ version: String(i.version || ''), note: rn }] : [];
  return foldGeneral(list.filter(n => verCmp(n.version, cur) > 0).map(n => ({ version: n.version, items: noteItems(n.note) })).filter(n => n.items.length)
    .sort((a, b) => verCmp(b.version, a.version)));
}
async function showUpdateNews() {
  const notes = updateNotes(updater.info()), since = app.getVersion();
  if (notes.length) return popup.show(win, { type: 'info', title: "What's new", width: 520, message: "What's new since " + since, notes, buttons: ['Close'], defaultId: 0, cancelId: 0 });
  const r = await popup.show(win, { type: 'info', title: "What's new", message: "What's new since " + since, buttons: ['Open download page', 'Close'], defaultId: 0, cancelId: 1 });
  if (r.response === 0) updater.act('page');
  return r;
}
/* once per launch, after the window is up: remember this version, and show the notes if it went up */
function whatsNewOnLaunch() {
  const cur = app.getVersion(), prev = settings.lastVersion;
  if (prev === cur) return;
  settings.lastVersion = cur; saveSettings();
  if (!hadSettings) return; /* first run on this computer */
  if (prev && verCmp(prev, cur) >= 0) return; /* same or an older build: nothing new to say */
  showWhatsNew(prev, true).catch(e => console.error("ShotRef: What's new", e));
}

/* ---------- menu ---------- */
const HANDS_TOUR = false; /* mirrors HANDS_TOUR_DEFAULT in src/main.js: the hands-on tour is switched off for now */
function buildMenu() {
  /* the page's recent projects (newest first), then More… for the Recent projects window with pictures; & is doubled so it shows */
  const recent = pageRecent.map(r => ({ label: (r.name || 'Untitled scene').replace(/&/g, '&&'), click: () => send('shotref:menu', 'recent:' + r.id) }));
  /* Ctrl+N, Ctrl+S, Ctrl+Shift+S and Ctrl+O are handled by the page itself; registerAccelerator:false only shows the label */
  const tpl = [
    { label: 'File', submenu: [
      { label: 'New', accelerator: 'CmdOrCtrl+N', registerAccelerator: false, click: () => send('shotref:menu', 'new') },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', registerAccelerator: false, click: () => send('shotref:menu', 'open') },
      { label: 'Open recent', submenu: [...(recent.length ? recent : [{ label: 'No recent projects', enabled: false }]), { type: 'separator' }, { label: 'More…', click: () => send('shotref:menu', 'recent') }] },
      { type: 'separator' },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', registerAccelerator: false, click: () => send('shotref:menu', 'save') },
      { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', registerAccelerator: false, click: () => send('shotref:menu', 'save-as') },
      { label: 'Save as template…', click: () => send('shotref:menu', 'save-template') },
      { type: 'separator' },
      { label: 'Export…', click: () => send('shotref:menu', 'export') },
      { type: 'separator' },
      { label: 'Exit', click: () => { if (win && !win.isDestroyed()) win.close(); else app.quit(); } },
    ] },
    { label: 'Help', submenu: [
      { label: 'How do I…', click: () => send('shotref:menu', 'help') }, /* the Help window, on its How do I... tab (TOUR_COPY.howTo.tab) */
      /* the same labels as TOUR_COPY.menu in src/tour-copy.js (this file cannot import the page's ES module) */
      { label: 'What ShotRef does', click: () => send('shotref:menu', 'slides') }, /* the first-start slides again */
      { label: 'Take the quick tour', click: () => send('shotref:menu', 'tour-basic') },
      /* the hands-on tour is switched off for now (see handsTourOn in src/main.js): set HANDS_TOUR to true here as well to bring it back */
      { label: 'Try it hands-on', visible: HANDS_TOUR, click: () => send('shotref:menu', 'tour-hands') },
      { label: 'Car chase demo', click: () => send('shotref:menu', 'demo') },
      { type: 'separator' },
      { label: 'Check for updates…', click: () => send('shotref:menu', 'check-updates') }, /* the page opens About and checks; the result shows there (queued until the page listens) */
      { label: 'Check for updates automatically', type: 'checkbox', checked: settings.autoUpdate, click: i => { settings.autoUpdate = i.checked; saveSettings(); } },
      { type: 'separator' },
      { label: "What's new", click: () => showWhatsNew(null, false) },
      { label: 'About ShotRef', click: () => send('shotref:menu', 'about') }, /* the page's About window: version, privacy, copyright, licences */
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

/* ---------- window ---------- */
const DEFAULT_W = 1440, DEFAULT_H = 900, MIN_W = 1100, MIN_H = 600;
/* the saved rectangle counts only if most of its title bar is still on a connected display (a monitor may have been unplugged) */
function visibleOnADisplay(r) {
  return screen.getAllDisplays().some(d => {
    const a = d.workArea, w = Math.min(r.x + r.width, a.x + a.width) - Math.max(r.x, a.x);
    return w >= 200 && r.y >= a.y - 20 && r.y <= a.y + a.height - 100;
  });
}
/* the first window: the saved one if it still fits a display, else the default; a small screen opens maximized */
function startBounds() {
  const w = settings.window;
  if (w && visibleOnADisplay(w)) return { opts: { x: w.x, y: w.y, width: Math.max(MIN_W, w.width), height: Math.max(MIN_H, w.height) }, maximized: w.maximized };
  const a = screen.getPrimaryDisplay().workArea;
  if (a.width < DEFAULT_W || a.height < DEFAULT_H) return { opts: { width: Math.min(DEFAULT_W, Math.max(MIN_W, a.width)), height: Math.min(DEFAULT_H, Math.max(MIN_H, a.height)) }, maximized: true };
  return { opts: { width: DEFAULT_W, height: DEFAULT_H }, maximized: false };
}
/* remember the window: its normal (un-maximized) rectangle, and whether it is maximized */
let saveWinTimer = null;
function rememberWindow() {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  const b = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
  const w = cleanWindow({ ...b, maximized: win.isMaximized() });
  if (!w) return;
  settings.window = w; saveSettings();
}
function rememberWindowSoon() { clearTimeout(saveWinTimer); saveWinTimer = setTimeout(rememberWindow, 500); }
function hardenSession(ses) {
  /* no network for the page. (The updater has a session of its own, with its own rule: updater.cjs, init) */
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|devtools|chrome-extension):/i.test(d.url) && !updater.allowsRequest(d) }));
  /* the only thing the page may ask for is writing a copied frame to the clipboard */
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  ses.setPermissionCheckHandler((wc, perm) => perm === 'clipboard-sanitized-write');
}
function contextMenuTemplate(params, wc) {
  const f = params.editFlags || {}, tpl = [];
  const sep = () => { if (tpl.length && tpl[tpl.length - 1].type !== 'separator') tpl.push({ type: 'separator' }); };
  if (params.isEditable) {
    tpl.push({ label: 'Undo', role: 'undo', enabled: !!f.canUndo }, { label: 'Redo', role: 'redo', enabled: !!f.canRedo });
    sep();
    tpl.push({ label: 'Cut', role: 'cut', enabled: !!f.canCut }, { label: 'Copy', role: 'copy', enabled: !!f.canCopy },
      { label: 'Paste', role: 'paste', enabled: !!f.canPaste }, { label: 'Delete', role: 'delete', enabled: !!f.canDelete });
    sep();
    tpl.push({ label: 'Select all', role: 'selectAll', enabled: !!f.canSelectAll });
  } else if (params.selectionText && params.selectionText.trim()) {
    tpl.push({ label: 'Copy', role: 'copy' });
  }
  if (params.mediaType === 'image') {
    sep();
    tpl.push({ label: 'Copy image', click: () => wc && wc.copyImageAt(params.x, params.y) });
  }
  if (tpl.length && tpl[tpl.length - 1].type === 'separator') tpl.pop();
  return tpl;
}
global.__shotrefContextMenu = p => contextMenuTemplate(p, null).map(i => i.type === 'separator' ? '-' : i.label + (i.enabled === false ? ' (off)' : '')); /* for test/desktop.cjs */
function createWindow() {
  const start = startBounds();
  win = new BrowserWindow({
    ...start.opts, minWidth: MIN_W, minHeight: MIN_H, backgroundColor: '#0e0f12', icon: ICON, title: 'ShotRef', show: false, ...quiet.opts(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, ...quiet.web() },
  });
  const wc = win.webContents;
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, rememberWindowSoon);
  win.once('ready-to-show', () => { if (start.maximized) quiet.maximize(win); /* here, not earlier: maximize() would show the still empty window */ quiet.show(win); setTimeout(whatsNewOnLaunch, WHATS_NEW_DELAY_MS); });
  win.on('page-title-updated', e => e.preventDefault()); /* the page's setTitle decides */
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  /* Electron has no right-click menu of its own: give the same one a browser shows (text boxes, selected text, images).
     The page still blocks it where it uses right-click itself (3D view, keyframes), as in the browser. */
  wc.on('context-menu', (e, params) => {
    const tpl = contextMenuTemplate(params, wc);
    if (tpl.length) Menu.buildFromTemplate(tpl).popup({ window: win });
  });
  win.on('close', e => {
    clearTimeout(saveWinTimer); rememberWindow(); /* keep the last place even if a quick close follows a move */
    if (closeAllowed || !pageReady || wc.isCrashed()) return; /* a page that never started cannot ask, so do not trap the window */
    e.preventDefault(); send('shotref:menu', 'close-request'); /* the page asks about unsaved work and calls closeOk() (and closeAsked() when it is a new close) */
  });
  /* the page crashed (graphics or memory failure): say so in ShotRef's own box and reload it, which restores the autosave (finding 8) */
  wc.on('render-process-gone', (e, d) => {
    if (!d || d.reason === 'clean-exit' || !win || win.isDestroyed()) return;
    pageReady = false; /* a crashed page can't answer a close request */
    connector.pageGone();
    const me = win;
    popup.show(me, { type: 'error', title: 'ShotRef', message: 'ShotRef stopped unexpectedly.', detail: 'Reopen it to carry on. Your work comes back from the last autosave.', buttons: ['Reopen', 'Close'], defaultId: 0, cancelId: 1 })
      .then(r => { if (me.isDestroyed()) return; if (r.response === 0) me.webContents.reload(); else { closeAllowed = true; me.close(); } });
  });
  win.on('closed', () => { clearTimeout(saveWinTimer); win = null; pageReady = false; connector.pageGone(); });
  wc.on('did-start-navigation', (d, url, inPlace, isMain) => { /* a reload: calls wait for the new page. Electron's current form (the event's own fields), else its older arguments */
    const main = d && typeof d.isMainFrame === 'boolean' ? d.isMainFrame : isMain, same = d && typeof d.isSameDocument === 'boolean' ? d.isSameDocument : inPlace;
    if (main && !same) connector.pageGone();
  });
  win.loadFile(PAGE);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (e, argv, cwd) => {
    const f = fileFromArgs(argv.map((a, i) => i && typeof a === 'string' && !path.isAbsolute(a) && !a.startsWith('-') ? path.resolve(cwd, a) : a));
    if (win) { if (win.isMinimized()) win.restore(); quiet.focus(win); }
    if (f) openPath(f);
  });
  app.whenReady().then(() => {
    app.setAppUserModelId('app.shotref.desktop');
    nativeTheme.themeSource = 'dark'; /* a dark title bar and menu whatever Windows is set to: the page is dark */
    loadSettings(); hardenSession(session.defaultSession);
    updater.init({ getWin: () => win, getSettings: () => settings, send: s => send('shotref:update', s) });
    buildMenu();
    connector.init();
    const first = fileFromArgs(process.argv); if (first) pendingFiles.unshift(first); /* (before any double click since) */
    createWindow();
    updater.scheduleAutoCheck();
  });
  app.on('window-all-closed', () => { if (updater.installRequested()) updater.install(); else app.quit(); });
}

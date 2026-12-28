/* Exposes window.shotrefDesktop (contract: top of src/platform.js). Only plain data crosses: strings and ArrayBuffers. */
const { contextBridge, ipcRenderer } = require('electron');

/* events can arrive before the page has registered its callback: queue them, then replay in order */
function channel(name) {
  let cb = null; const queue = [];
  ipcRenderer.on(name, (e, v) => { if (cb) cb(v); else queue.push(v); });
  return fn => { if (typeof fn !== 'function') return; cb = fn; while (queue.length) fn(queue.shift()); };
}
const menuChannel = channel('shotref:menu');
const onMenu = fn => { menuChannel(fn); if (typeof fn === 'function') ipcRenderer.send('shotref:page-ready'); };
const onOpenFile = channel('shotref:open-file');
const onUpdate = channel('shotref:update');
/* streamed text of AI requests: one listener (the page's), set once */
let aiCb = null;
ipcRenderer.on('shotref:ai-event', (e, v) => { if (aiCb) aiCb(v); });
/* the connector (electron/connector.cjs): calls from another AI app, and the link's status */
let linkCall = null, linkState = null, linkDrop = null;
ipcRenderer.on('shotref:link-call', (e, v) => { if (linkCall) linkCall(v); });
ipcRenderer.on('shotref:link-state', (e, v) => { if (linkState) linkState(v); });
ipcRenderer.on('shotref:link-drop', (e, v) => { if (linkDrop) linkDrop(v); });
/* download progress of Find a model (electron/models.cjs): one listener, the page's */
let modelsCb = null;
ipcRenderer.on('shotref:models-progress', (e, v) => { if (modelsCb) modelsCb(v); });
let skfbCb = null;
ipcRenderer.on('shotref:skfb-progress', (e, v) => { if (skfbCb) skfbCb(v); });
const aiEvents = fn => { if (typeof fn === 'function') aiCb = fn; };

contextBridge.exposeInMainWorld('shotrefDesktop', {
  version: String(ipcRenderer.sendSync('shotref:version-sync')),
  saveBlob: (name, data, filters) => ipcRenderer.invoke('shotref:save-blob', String(name), data, filters),
  saveProject: (text, opts) => ipcRenderer.invoke('shotref:save-project', String(text), {
    saveAs: !!(opts && opts.saveAs),
    path: opts && typeof opts.path === 'string' ? opts.path : null,
    name: opts && typeof opts.name === 'string' ? opts.name : null,
    mtime: opts && typeof opts.mtime === 'number' ? opts.mtime : null,
  }),
  openProject: () => ipcRenderer.invoke('shotref:open-project'),
  renameProject: (file, name, mtime) => ipcRenderer.invoke('shotref:rename-project', String(file), String(name), typeof mtime === 'number' ? mtime : null),
  openPath: (file, n) => ipcRenderer.invoke('shotref:open-path', String(file), Number.isInteger(n) ? n : null),
  projectFile: (file, withText) => ipcRenderer.invoke('shotref:project-file', String(file), withText === true),
  deleteProject: (file, mtime) => ipcRenderer.invoke('shotref:delete-project', String(file), typeof mtime === 'number' ? mtime : null),
  showInFolder: file => ipcRenderer.invoke('shotref:show-in-folder', String(file)),
  setRecentMenu: list => ipcRenderer.send('shotref:recent-menu', Array.isArray(list) ? list.map(r => ({ id: String(r && r.id), name: String(r && r.name) })) : []),
  fileMenu: () => ipcRenderer.send('shotref:file-menu'),
  pickFile: (kind, filters) => ipcRenderer.invoke('shotref:pick-file', String(kind), filters),
  setTitle: t => ipcRenderer.send('shotref:set-title', String(t)),
  onMenu, onOpenFile,
  closeOk: () => ipcRenderer.send('shotref:close-ok'),
  closeAsked: () => ipcRenderer.send('shotref:close-asked'),
  whatsNew: () => ipcRenderer.send('shotref:whats-new'),
  checkUpdates: () => ipcRenderer.send('shotref:check-updates'),
  /* the update status in About (electron/updater.cjs): every change (queued until the page listens), and About's buttons */
  updates: {
    onState: onUpdate,
    act: name => ipcRenderer.send('shotref:update-act', String(name)),
  },
  /* the AI assistant (electron/ai.cjs): the key stays in the main process; requests go out from there */
  ai: {
    status: () => ipcRenderer.invoke('shotref:ai-status'),
    setKey: key => ipcRenderer.invoke('shotref:ai-set-key', String(key)),
    clearKey: () => ipcRenderer.invoke('shotref:ai-clear-key'),
    send: (id, req) => ipcRenderer.invoke('shotref:ai-send', String(id), req),
    cancel: id => ipcRenderer.send('shotref:ai-cancel', String(id)),
    memory: () => ipcRenderer.invoke('shotref:ai-memory'),
    setMemory: m => ipcRenderer.invoke('shotref:ai-memory-set', m),
    open: name => ipcRenderer.invoke('shotref:ai-open', String(name)),
    onEvent: aiEvents,
  },
  /* Find a model (electron/models.cjs): Poly Pizza searches and downloads run in the main process, which keeps the key */
  models: {
    status: () => ipcRenderer.invoke('shotref:models-status'),
    search: (q, opts) => ipcRenderer.invoke('shotref:models-search', String(q || ''), {
      cat: opts && typeof opts.cat === 'string' ? opts.cat : null,
      free: !!(opts && opts.free),
      page: opts && Number.isInteger(opts.page) ? opts.page : 0,
    }),
    thumb: url => ipcRenderer.invoke('shotref:models-thumb', String(url)),
    get: id => ipcRenderer.invoke('shotref:models-get', String(id)),
    setKey: key => ipcRenderer.invoke('shotref:models-set-key', String(key)),
    clearKey: () => ipcRenderer.invoke('shotref:models-clear-key'),
    open: (what, id) => ipcRenderer.invoke('shotref:models-open', String(what), id == null ? null : String(id)),
    onProgress: fn => { if (typeof fn === 'function') modelsCb = fn; },
  },
  /* Find a model, Sketchfab (electron/sketchfab.cjs): the sign-in stays in the main process; the page only learns the name */
  sketchfab: {
    status: () => ipcRenderer.invoke('shotref:skfb-status'),
    signIn: () => ipcRenderer.invoke('shotref:skfb-sign-in'),
    cancel: () => ipcRenderer.send('shotref:skfb-cancel'),
    signOut: () => ipcRenderer.invoke('shotref:skfb-sign-out'),
    search: (q, opts) => ipcRenderer.invoke('shotref:skfb-search', String(q || ''), {
      cat: opts && typeof opts.cat === 'string' ? opts.cat : null,
      next: opts && typeof opts.next === 'string' ? opts.next : null,
    }),
    thumb: url => ipcRenderer.invoke('shotref:skfb-thumb', String(url)),
    get: (id, sure) => ipcRenderer.invoke('shotref:skfb-get', String(id), sure === true),
    open: (what, id) => ipcRenderer.invoke('shotref:skfb-open', String(what), id == null ? null : String(id)),
    onProgress: fn => { if (typeof fn === 'function') skfbCb = fn; },
  },
  /* the connector (electron/connector.cjs): another AI app on this computer uses the building tools through the main process */
  link: {
    status: () => ipcRenderer.invoke('shotref:link-status'),
    set: on => ipcRenderer.invoke('shotref:link-set', on === true),
    install: () => ipcRenderer.invoke('shotref:link-install'),
    showFile: () => ipcRenderer.invoke('shotref:link-show-file'),
    open: name => ipcRenderer.invoke('shotref:link-open', String(name)),
    ready: info => ipcRenderer.send('shotref:link-ready', info),
    result: (id, r) => ipcRenderer.send('shotref:link-result', id, r),
    onCall: fn => { if (typeof fn === 'function') linkCall = fn; },
    onDrop: fn => { if (typeof fn === 'function') linkDrop = fn; },
    onState: fn => { if (typeof fn === 'function') linkState = fn; },
  },
});

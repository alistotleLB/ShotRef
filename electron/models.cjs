/* Find a model: search Poly Pizza's free library of low-poly models and download one (desktop only). Main process only: the page
 * never touches the network and never sees a key; it asks through the preload and gets plain data back (thumbnails as data: URLs, the
 * model as bytes), then imports the .glb like a file the person picked.
 *
 * Keys: ShotRef ships with its own key (DEFAULT_KEY_FILE, kept out of git: electron/polypizza-key.txt, or SHOTREF_POLYPIZZA_KEY from
 * source). A person may use their own key instead (Settings): kept with safeStorage (DPAPI) in userData/shotref-models.json, checked
 * with one small search before it is kept. Their own key, when set, is always the one used.
 * Poly Pizza's terms (checked 2026-12-15): no bulk downloading or scraping, no overloading, nothing for AI training. So ShotRef only
 * searches when the person asks, caches results and thumbnails for this session, and downloads a model once per click.
 *
 * IPC (preload.cjs, window.shotrefDesktop.models):
 *   shotref:models-status            -> { ready, own, builtIn, canStore, refused }   ready: some key is there to search with; refused:
 *                                       Poly Pizza turned the key in use down on its last answer (Settings then shows the key box)
 *   shotref:models-search (q, opts)  -> { ok, total, page, results: [model], more, error?, code? }   more: a full page came, so there may be another; opts { cat, free, page }
 *   shotref:models-thumb (url)       -> data: URL or null   (static.poly.pizza images only)
 *   shotref:models-get (id)          -> { ok, bytes: ArrayBuffer, model, error?, code? }   events 'shotref:models-progress' { id, percent }
 *   shotref:models-set-key (key)     -> { ok, error? }
 *   shotref:models-clear-key         -> { ok, error? }
 *   shotref:models-open (what, id?)  opens poly.pizza in the system browser: 'site', 'keys' (the API settings page) or 'model' (its page)
 * model: { id, title, creator, tris, licence, free (true: CC0, no credit needed), credit (the line to credit it with), page, thumb, animated, cat }
 * Error codes: 'nokey', 'key' (Poly Pizza refused the key), 'busy' (429), 'offline', 'notfound', 'big', 'other'.
 * Tests (unpackaged only, like the updater's switches): SHOTREF_POLYPIZZA_URL points the API and file requests at a local server (its
 * /static/ path stands for static.poly.pizza); SHOTREF_POLYPIZZA_KEY stands in for the built-in key ('none': as a build without one).
 * The key goes only to the API (never to static files), and a redirect is followed only to an address the first one could have had.
 */
const { app, ipcMain, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const TEST_URL = !app.isPackaged ? (process.env.SHOTREF_POLYPIZZA_URL || '').replace(/\/+$/, '') : '';
const API = TEST_URL ? TEST_URL + '/v1.1' : 'https://api.poly.pizza/v1.1';
const STATIC = TEST_URL ? /^http:\/\/127\.0\.0\.1:\d+\/static\/[\w%.-]+$/ : /^https:\/\/static\.poly\.pizza\/[\w%.-]+$/;
const PAGES = { site: 'https://poly.pizza/', keys: 'https://poly.pizza/settings/api' };
const DEFAULT_KEY_FILE = path.join(__dirname, 'polypizza-key.txt');
/* Poly Pizza's category numbers (API docs v1.1) under ShotRef's names */
const CATS = { food: 0, clutter: 1, weapons: 2, vehicles: 3, furniture: 4, objects: 5, nature: 6, animals: 7, buildings: 8, people: 9, scenes: 10, other: 11 };
const MAX_GLB = 40 * 1024 * 1024; /* a low-poly model is usually well under 1 MB; anything this big would bloat the project file */
const MAX_THUMB = 2 * 1024 * 1024;
const MAX_JSON = 4 * 1024 * 1024; /* a search of 32 results is a few tens of KB */
const MAX_RESULTS = 32;
const TIMEOUT = 20 * 1000;

/* ---------- keys ---------- */
let builtIn; /* undefined: not read yet */
function builtInKey() {
  if (builtIn !== undefined) return builtIn;
  builtIn = null;
  const env = !app.isPackaged ? (process.env.SHOTREF_POLYPIZZA_KEY || '').trim() : '';
  if (env === 'none') return builtIn; /* tests: as a build shipped without a key */
  if (env) builtIn = env;
  else { try { builtIn = fs.readFileSync(DEFAULT_KEY_FILE, 'utf8').trim() || null; } catch (e) { /* not shipped in this build */ } }
  return builtIn;
}
const keyFile = () => path.join(app.getPath('userData'), 'shotref-models.json');
let ownKey; /* undefined: not read yet; null: none */
function readOwn() {
  if (ownKey !== undefined) return ownKey;
  ownKey = null;
  try {
    const j = JSON.parse(fs.readFileSync(keyFile(), 'utf8'));
    if (j && typeof j.key === 'string' && safeStorage.isEncryptionAvailable()) ownKey = safeStorage.decryptString(Buffer.from(j.key, 'base64')) || null;
  } catch (e) { /* none yet, or unreadable: none */ }
  return ownKey;
}
function writeOwn(key) {
  const file = keyFile(), tmp = file + '.tmp-' + process.pid;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, key: safeStorage.encryptString(key).toString('base64') }));
  fs.renameSync(tmp, file);
  ownKey = key;
}
let keyGen = 0;
function clearOwn() {
  keyGen++;
  try { fs.unlinkSync(keyFile()); } catch (e) { if (!e || e.code !== 'ENOENT') return false; }
  ownKey = null; cache.clear(); return true;
}
const activeKey = () => readOwn() || builtInKey();
let refusedKey = null; /* the key Poly Pizza last refused (401/403), until it accepts it again */

/* ---------- requests ---------- */
const agent = () => 'ShotRef/' + app.getVersion() + ' (desktop; https://github.com/alistotleLB/ShotRef)';
class Fail extends Error { constructor(code, error, extra) { super(error); this.code = code; this.error = error; Object.assign(this, extra || {}); } }
const offline = () => new Fail('offline', 'Couldn\'t reach Poly Pizza. Check the internet connection and try again.');
/* the key is sent only to the API; a file address (static.poly.pizza) never gets it. Redirects are followed by hand, at most 3, and each
 * hop must be an address of the same kind as the first, so neither the key nor a download can be steered to another server. */
const isApi = url => typeof url === 'string' && url.startsWith(API + '/');
const allowed = url => isApi(url) || (typeof url === 'string' && STATIC.test(url.split('?')[0]));
async function request(url, key, opts = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), opts.timeout || TIMEOUT);
  const stop = () => { clearTimeout(timer); ctl.abort(); }; /* every early exit cancels the request, so nothing keeps downloading */
  const api = isApi(url);
  let res;
  for (let hop = 0; ; hop++) {
    if (!allowed(url) || isApi(url) !== api) { stop(); throw new Fail('other', 'Poly Pizza sent ShotRef somewhere it doesn\'t go.'); }
    const headers = { 'User-Agent': agent(), Accept: opts.accept || 'application/json' };
    if (api) headers['x-auth-token'] = key;
    try { res = await fetch(url, { headers, signal: ctl.signal, redirect: 'manual' }); }
    catch (e) { stop(); throw offline(); }
    if (res.status < 300 || res.status > 399) break;
    const next = res.headers.get('location');
    try { if (res.body) res.body.cancel().catch(() => {}); } catch (e) { /* nothing to cancel */ }
    if (!next || hop >= 3) { stop(); throw new Fail('other', 'Poly Pizza had a problem on its side (' + res.status + '). Try again in a moment.'); }
    try { url = new URL(next, url).href; } catch (e) { stop(); throw new Fail('other', 'Poly Pizza sent ShotRef somewhere it doesn\'t go.'); }
  }
  if (api && key === activeKey()) { if (res.status === 401 || res.status === 403) refusedKey = key; else if (res.ok && refusedKey === key) refusedKey = null; } /* only the key in use: checking a new one (setKey) changes nothing */
  if (res.status === 401 || res.status === 403) { stop(); throw new Fail('key', readOwn() ? 'Poly Pizza didn\'t accept your key. Check it in Settings, Assistant and models.' : 'Poly Pizza didn\'t accept ShotRef\'s key. You can use your own key in Settings, Assistant and models.'); }
  if (res.status === 429) { stop(); const s = parseFloat(res.headers.get('retry-after')); throw new Fail('busy', 'Poly Pizza is getting too many searches just now. Try again in a minute.', Number.isFinite(s) && s > 0 ? { wait: Math.min(600, Math.ceil(s)) } : {}); }
  if (res.status === 404) { stop(); throw new Fail('notfound', 'That model isn\'t on Poly Pizza any more.'); }
  if (!res.ok) { stop(); throw new Fail('other', 'Poly Pizza had a problem on its side (' + res.status + '). Try again in a moment.'); }
  return { res, done: () => clearTimeout(timer), ctl };
}
/* JSON answers are read with a size cap too */
async function getJSON(url, key) {
  const { buf } = await getBytes(url, key, MAX_JSON, null, 'application/json', TIMEOUT);
  try { return JSON.parse(buf.toString('utf8')); } catch (e) { throw new Fail('other', 'Poly Pizza sent an answer ShotRef couldn\'t read.'); }
}
/* the body, at most max bytes; onPart(received, total) while it arrives */
async function getBytes(url, key, max, onPart, accept, timeout) {
  const { res, done, ctl } = await request(url, key, { accept: accept || '*/*', timeout: timeout || 120 * 1000 });
  let ended = false;
  try {
    const total = parseInt(res.headers.get('content-length'), 10) || 0;
    if (total > max) throw new Fail('big', 'This model is too big to add (' + Math.round(total / 1048576) + ' MB).');
    const parts = []; let got = 0;
    const reader = res.body.getReader();
    for (;;) {
      let r; try { r = await reader.read(); } catch (e) { throw offline(); }
      if (r.done) { ended = true; break; }
      got += r.value.byteLength;
      if (got > max) throw new Fail('big', 'This model is too big to add.');
      parts.push(r.value); if (onPart) onPart(got, total);
    }
    return { buf: Buffer.concat(parts, got), type: res.headers.get('content-type') || '' };
  } finally { done(); if (!ended) ctl.abort(); }
}

/* one model as the page sees it: only plain strings and numbers, every field checked */
const str = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '';
function shape(m) {
  if (!m || typeof m !== 'object') return null;
  const id = str(m.ID, 40); if (!/^[\w-]{4,40}$/.test(id)) return null;
  const licence = str(m.Licence, 40), free = /^CC0/i.test(licence);
  const thumb = str(m.Thumbnail, 300);
  return {
    id, title: str(m.Title, 120) || 'Untitled model', creator: str(m.Creator && m.Creator.Username, 60),
    tris: Number.isFinite(m['Tri Count']) ? Math.max(0, Math.round(m['Tri Count'])) : null,
    licence: licence || 'Unknown licence', free,
    credit: free ? '' : str(m.Attribution, 400) || (str(m.Title, 120) + ' by ' + str(m.Creator && m.Creator.Username, 60) + ', https://poly.pizza/m/' + id + ' (' + licence + ')'),
    page: 'https://poly.pizza/m/' + id,
    thumb: STATIC.test(thumb) ? thumb : null,
    animated: m.Animated === true, cat: str(m.Category, 40),
  };
}

/* results are kept for this session (10 minutes), so going back and forth costs Poly Pizza nothing */
const cache = new Map(), CACHE_MS = 10 * 60 * 1000, CACHE_MAX = 60;
const remember = (k, v) => { cache.delete(k); cache.set(k, { at: Date.now(), v }); while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); return v; };
const recall = k => { const e = cache.get(k); if (!e || Date.now() - e.at > CACHE_MS) { cache.delete(k); return null; } return e.v; };

async function search(q, opts) {
  const key = activeKey();
  if (!key) return { ok: false, code: 'nokey', error: 'Find a model needs a Poly Pizza key. Add yours in Settings, Assistant and models.' };
  q = str(q, 80); opts = opts && typeof opts === 'object' ? opts : {};
  const cat = Object.prototype.hasOwnProperty.call(CATS, opts.cat) ? CATS[opts.cat] : null;
  const page = Number.isInteger(opts.page) && opts.page >= 0 && opts.page < 50 ? opts.page : 0;
  const p = new URLSearchParams({ Limit: '32', Page: String(page) });
  if (cat !== null) p.set('Category', String(cat));
  if (opts.free) p.set('License', '1');
  if (!q && cat === null && !opts.free) return { ok: true, total: 0, page, results: [] }; /* the filters-only search needs at least one filter */
  const url = API + (q ? '/search/' + encodeURIComponent(q) : '/search') + '?' + p;
  const hit = recall(url); if (hit) return hit;
  try {
    const j = await getJSON(url, key);
    const raw = Array.isArray(j && j.results) ? j.results.slice(0, MAX_RESULTS) : [], results = raw.map(shape).filter(Boolean);
    return remember(url, { ok: true, total: Number.isFinite(j && j.total) ? j.total : results.length, page, results, more: raw.length >= MAX_RESULTS });
  } catch (e) { return fail(e); }
}

const thumbs = new Map(), THUMB_MAX = 400;
async function thumb(url) {
  if (typeof url !== 'string' || !STATIC.test(url)) return null;
  if (thumbs.has(url)) return thumbs.get(url);
  const key = activeKey(); if (!key) return null;
  try {
    const { buf, type } = await getBytes(url, key, MAX_THUMB, null, 'image/*');
    const mime = /^image\/(webp|png|jpeg|gif)/i.test(type) ? type.split(';')[0] : /\.png$/i.test(url) ? 'image/png' : /\.jpe?g$/i.test(url) ? 'image/jpeg' : 'image/webp';
    const data = 'data:' + mime + ';base64,' + buf.toString('base64');
    thumbs.set(url, data); while (thumbs.size > THUMB_MAX) thumbs.delete(thumbs.keys().next().value);
    return data;
  } catch (e) { return null; }
}

/* the model's details come from Poly Pizza again (never a download address from the page), then its .glb */
async function get(sender, id) {
  const key = activeKey();
  if (!key) return { ok: false, code: 'nokey', error: 'Find a model needs a Poly Pizza key. Add yours in Settings, Assistant and models.' };
  id = str(id, 40); if (!/^[\w-]{4,40}$/.test(id)) return { ok: false, code: 'other', error: 'That isn\'t a Poly Pizza model.' };
  try {
    const raw = await getJSON(API + '/model/' + encodeURIComponent(id), key);
    const model = shape(raw), url = str(raw && raw.Download, 300);
    if (!model || !STATIC.test(url) || !/\.glb$/i.test(url)) return { ok: false, code: 'other', error: 'This model has no .glb file ShotRef can use.' };
    let last = -1;
    const { buf } = await getBytes(url, key, MAX_GLB, (got, total) => {
      const pc = total ? Math.floor(got / total * 100) : -1;
      if (pc !== last && !sender.isDestroyed()) { last = pc; sender.send('shotref:models-progress', { id, percent: pc }); }
    });
    if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return { ok: false, code: 'other', error: 'The file Poly Pizza sent isn\'t a .glb model.' };
    return { ok: true, model, bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  } catch (e) { return fail(e); }
}

async function setKey(key) {
  key = typeof key === 'string' ? key.trim() : '';
  if (!/^[\w-]{16,128}$/.test(key)) return { ok: false, error: 'That doesn\'t look like a Poly Pizza key. Copy it from the API page of your Poly Pizza account.' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'This computer can\'t store the key safely, so ShotRef won\'t keep it.' };
  const gen = keyGen;
  try { await getJSON(API + '/search/chair?Limit=1', key); }
  catch (e) {
    if (e && e.code === 'key') return { ok: false, error: 'Poly Pizza didn\'t accept this key.' };
    if (e && e.code === 'busy') return { ok: false, error: 'Poly Pizza is busy just now, so ShotRef couldn\'t check the key. Try again in a minute.' }; /* never keep a key nobody checked */
    return { ok: false, error: e && e.error ? e.error : 'Couldn\'t check the key with Poly Pizza just now.' };
  }
  if (gen !== keyGen) return { ok: false, error: 'The key was removed while it was being checked, so it wasn\'t kept.' };
  try { writeOwn(key); cache.clear(); return { ok: true }; }
  catch (e) { return { ok: false, error: 'Couldn\'t store the key on this computer.' }; }
}

function fail(e) {
  if (e instanceof Fail) return { ok: false, code: e.code, error: e.error, ...(e.wait ? { wait: e.wait } : {}) };
  console.error('ShotRef models:', e);
  return { ok: false, code: 'other', error: 'Something went wrong talking to Poly Pizza. Try again.' };
}

/* only ShotRef's own page, in its main frame (as in ai.cjs) */
function trusted(e) {
  try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^file:/i.test(e.senderFrame.url); } catch (err) { return false; }
}
async function open(what, id) {
  let url = Object.prototype.hasOwnProperty.call(PAGES, what) ? PAGES[what] : null;
  if (what === 'model' && typeof id === 'string' && /^[\w-]{4,40}$/.test(id)) url = 'https://poly.pizza/m/' + id;
  if (!url) return false;
  if (global.__shotrefOpened) { global.__shotrefOpened.push(url); return true; }
  await shell.openExternal(url); return true;
}

function register() {
  const no = { ok: false, code: 'other', error: 'Not allowed.' };
  ipcMain.handle('shotref:models-status', e => trusted(e) ? { ready: !!activeKey(), own: !!readOwn(), builtIn: !!builtInKey(), canStore: safeStorage.isEncryptionAvailable(), refused: !!refusedKey && refusedKey === activeKey() } : null);
  ipcMain.handle('shotref:models-search', (e, q, opts) => trusted(e) ? search(q, opts) : no);
  ipcMain.handle('shotref:models-thumb', (e, url) => trusted(e) ? thumb(url) : null);
  ipcMain.handle('shotref:models-get', (e, id) => trusted(e) ? get(e.sender, id) : no);
  ipcMain.handle('shotref:models-set-key', (e, key) => trusted(e) ? setKey(key) : no);
  ipcMain.handle('shotref:models-clear-key', e => trusted(e) && clearOwn() ? { ok: true } : { ok: false, error: 'Couldn\'t remove the key file. Close ShotRef and delete shotref-models.json in its settings folder.' });
  ipcMain.handle('shotref:models-open', (e, what, id) => trusted(e) ? open(String(what), id) : false);
}

module.exports = { register, CATS, _shape: shape };

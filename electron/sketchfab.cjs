/* Find a model, Sketchfab: search Sketchfab's free downloadable models and add one (desktop only). Main process only, like models.cjs
 * (Poly Pizza): the page never touches the network and never sees the sign-in; it gets plain data back through the preload.
 *
 * Signing in (OAuth 2, authorization code with PKCE). Searching needs no account; downloading needs the person's own. signIn() listens on
 * 127.0.0.1 at one of the two addresses Sketchfab registered for ShotRef (PORTS: never change them), opens sketchfab.com in the
 * person's browser, and takes the one-time code that comes back there (only with the state it sent), then swaps it for a token. ShotRef is
 * registered as a public client: no client secret is needed, so none ships and none belongs in this repository. The client id is not
 * a secret (it is in the address the browser opens). The token is kept with safeStorage (DPAPI) in userData/shotref-sketchfab.json; where that can't
 * encrypt it lasts until ShotRef closes. It is renewed in its last days, and signing out deletes it.
 *
 * Sketchfab's rules (read 2026-12-18): the app shows the author, the licence, a link to the model and that it is from Sketchfab (the page
 * does, in the item's panel); models tagged NoAI may not be an input to generative AI, which is what ShotRef's videos are for, so they
 * are left out of every search and refused in get(). An author can also say NoAI for the whole account; the API doesn't tell (checked
 * 2026-12-28), only the model's public page does. So get() reads that page once, after the person pressed Add (never for search results):
 * mayUse(). A page that can't be read or judged is never guessed: code 'unsure', and the person looks for themselves. Age-restricted, too detailed and too big models are left out too.
 *
 * IPC (preload.cjs, window.shotrefDesktop.sketchfab):
 *   shotref:skfb-status              -> { signedIn, name }
 *   shotref:skfb-sign-in             -> { ok, name?, error?, code? }   answers when the person has finished in the browser (code 'cancelled', 'timeout'…)
 *   shotref:skfb-cancel              stops waiting for the browser
 *   shotref:skfb-sign-out            -> { ok, error? }
 *   shotref:skfb-search (q, opts)    -> { ok, results: [model], next, error?, code? }   opts { cat, next }: next is the last answer's
 *   shotref:skfb-thumb (url)         -> data: URL or null   (media.sketchfab.com pictures only)
 *   shotref:skfb-get (id, sure)      -> { ok, bytes: ArrayBuffer, model, error?, code? }   events 'shotref:skfb-progress' { id, percent }
 *   shotref:skfb-open (what, id?)    opens sketchfab.com in the system browser: 'site' or 'model' (its page)
 * model: { site: 'sketchfab', id, title, creator, tris, licence ('CC BY 4.0'), free (no credit needed), credit, page, thumb, cat }
 * Error codes: 'signin' (not signed in, or the sign-in ended), 'busy' (429), 'offline', 'notfound', 'big', 'noai', 'unsure' (its page couldn't be
 * checked for NoAI; sure: true adds it all the same, the person having looked), 'other'.
 * Tests (unpackaged only): SHOTREF_SKETCHFAB_URL points every request and the sign-in page at a local server.
 * The token goes only to the API, never to a picture or a download address, and redirects are never followed with it.
 */
const { app, ipcMain, safeStorage, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const quiet = require('./quiet.cjs');

const TEST_URL = !app.isPackaged ? (process.env.SHOTREF_SKETCHFAB_URL || '').replace(/\/+$/, '') : '';
const WEB = TEST_URL || 'https://sketchfab.com';
const API = TEST_URL ? TEST_URL + '/v3' : 'https://api.sketchfab.com/v3';
const MEDIA = TEST_URL ? /^http:\/\/127\.0\.0\.1:\d+\/media\/[\w/.-]+$/ : /^https:\/\/media\.sketchfab\.com\/[\w/.-]+$/;
/* a download is a short-lived signed address on Sketchfab's storage, given by the API (never by the page) */
const FILES = TEST_URL ? /^http:\/\/127\.0\.0\.1:\d+\/files\// : /^https:\/\/(?:[\w-]+\.)+(?:sketchfab\.com|amazonaws\.com|cloudfront\.net)\//;
const CLIENT_ID = 'O6cO5MLz1YChejPufHVoQZlLQ4G5IP12Y35Rn8DB';
const PORTS = [47615, 47616]; /* registered with Sketchfab as http://127.0.0.1:<port>/callback */
const SIGN_IN_MS = 5 * 60 * 1000;
const RENEW_MS = 5 * 24 * 60 * 60 * 1000; /* a token lasts a month: renewed in its last 5 days */
const MAX_GLB = 40 * 1024 * 1024; /* the project file holds the model, as for Poly Pizza */
const MAX_FACES = 200000;
const MAX_THUMB = 2 * 1024 * 1024;
const MAX_JSON = 8 * 1024 * 1024;
const PER_PAGE = 24, MAX_PAGES = 3; /* one search reads at most 3 of Sketchfab's pages when many results are left out */
const TIMEOUT = 20 * 1000;
/* the drawer's kinds -> Sketchfab's categories (at most 5 a search), and back to Poly Pizza's names, which the page guesses a size from */
const CATS = {
  people: ['people', 'characters-creatures'], vehicles: ['cars-vehicles'], furniture: ['furniture-home'], buildings: ['architecture', 'places-travel'],
  objects: ['electronics-gadgets', 'fashion-style', 'food-drink', 'music', 'sports-fitness'], nature: ['nature-plants'], animals: ['animals-pets'],
};
const CAT_NAMES = { 'furniture-home': 'Furniture & Decor', 'cars-vehicles': 'Transport', people: 'People & Characters', 'characters-creatures': 'People & Characters', 'animals-pets': 'Animals', 'nature-plants': 'Nature', architecture: 'Buildings', 'food-drink': 'Food & Drink', 'electronics-gadgets': 'Objects' };
/* Sketchfab's licence labels -> [short name, its page, no credit needed] */
const LICENCES = {
  'CC Attribution': ['CC BY 4.0', 'by/4.0'], 'CC Attribution-ShareAlike': ['CC BY-SA 4.0', 'by-sa/4.0'], 'CC Attribution-NoDerivs': ['CC BY-ND 4.0', 'by-nd/4.0'],
  'CC Attribution-NonCommercial': ['CC BY-NC 4.0', 'by-nc/4.0'], 'CC Attribution-NonCommercial-ShareAlike': ['CC BY-NC-SA 4.0', 'by-nc-sa/4.0'], 'CC Attribution-NonCommercial-NoDerivs': ['CC BY-NC-ND 4.0', 'by-nc-nd/4.0'],
  'CC0 Public Domain': ['CC0', null, true], 'Free Standard': ['Sketchfab Standard licence', null, true],
};

class Fail extends Error { constructor(code, error) { super(error); this.code = code; this.error = error; } }
const agent = () => 'ShotRef/' + app.getVersion() + ' (desktop; https://github.com/alistotleLB/ShotRef)';
const str = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '';
const isId = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const AGAIN = 'Sign in to Sketchfab to add this model.';

/* ---------- requests ---------- */
/* kind 'api', 'media' or 'file', or a RegExp: where the address may be. The body is read up to max bytes; onPart(received, total) while it arrives. */
async function request(url, kind, { token, form, max = MAX_JSON, onPart, timeout = TIMEOUT } = {}) {
  const fits = u => kind instanceof RegExp ? kind.test(u) : kind === 'api' ? u.startsWith(API + '/') || u === WEB + '/oauth2/token/' : (kind === 'media' ? MEDIA : FILES).test(u);
  const ctl = new AbortController(); let timer = setTimeout(() => ctl.abort(), timeout), ended = false;
  const more = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), timeout); }; /* a slow download goes on while it moves */
  try {
    let res;
    for (let hop = 0; ; hop++) {
      if (!fits(url)) throw new Fail('other', 'Sketchfab sent ShotRef somewhere it doesn\'t go.');
      const headers = { 'User-Agent': agent(), Accept: kind === 'api' ? 'application/json' : '*/*' };
      if (token && kind === 'api') headers.Authorization = 'Bearer ' + token;
      try { res = await fetch(url, { method: form ? 'POST' : 'GET', headers, body: form ? new URLSearchParams(form) : undefined, signal: ctl.signal, redirect: 'manual' }); }
      catch (e) { throw new Fail('offline', 'Couldn\'t reach Sketchfab. Check the internet connection and try again.'); }
      if (res.status < 300 || res.status > 399) break;
      const next = res.headers.get('location');
      if (!next || hop >= 3 || token || form) throw new Fail('other', 'Sketchfab had a problem on its side (' + res.status + '). Try again in a moment.');
      try { if (res.body) res.body.cancel().catch(() => {}); } catch (e) { /* nothing to cancel */ }
      try { url = new URL(next, url).href; } catch (e) { throw new Fail('other', 'Sketchfab sent ShotRef somewhere it doesn\'t go.'); }
    }
    if (res.status === 429) throw new Fail('busy', 'Sketchfab is getting too many requests just now. Try again in a minute.');
    if (!form) {
      if (res.status === 401) throw new Fail('signin', AGAIN);
      if (res.status === 403) throw new Fail('other', 'Sketchfab didn\'t allow this download.');
      if (res.status === 404) throw new Fail('notfound', 'That model isn\'t on Sketchfab any more.');
    } else if (res.status === 400 || res.status === 401) throw new Fail('signin', 'Sketchfab didn\'t accept the sign-in. Try again.');
    if (!res.ok) throw new Fail('other', 'Sketchfab had a problem on its side (' + res.status + '). Try again in a moment.');
    const total = parseInt(res.headers.get('content-length'), 10) || 0, parts = []; let got = 0;
    if (total > max) throw new Fail('big', 'This model is too big to add (' + Math.round(total / 1048576) + ' MB).');
    const reader = res.body.getReader();
    for (;;) {
      let r; try { r = await reader.read(); } catch (e) { throw new Fail('offline', 'The connection to Sketchfab was lost. Try again.'); }
      if (r.done) { ended = true; break; }
      got += r.value.byteLength; more();
      if (got > max) throw new Fail('big', 'This model is too big to add.');
      parts.push(r.value); if (onPart) onPart(got, total);
    }
    return { buf: Buffer.concat(parts, got), type: res.headers.get('content-type') || '', status: res.status };
  } finally { clearTimeout(timer); if (!ended) ctl.abort(); }
}
async function getJSON(url, opts) {
  const { buf } = await request(url, 'api', opts);
  let j; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { /* told below */ }
  if (!j || typeof j !== 'object') throw new Fail('other', 'Sketchfab sent an answer ShotRef couldn\'t read.');
  return j;
}
function fail(e) {
  if (e instanceof Fail) return { ok: false, code: e.code, error: e.error };
  console.error('ShotRef Sketchfab:', e);
  return { ok: false, code: 'other', error: 'Something went wrong talking to Sketchfab. Try again.' };
}

/* ---------- the sign-in ---------- */
const tokenFile = () => path.join(app.getPath('userData'), 'shotref-sketchfab.json');
let auth; /* undefined: not read yet; null: signed out; { access, refresh, until (ms), name } */
let authGen = 0; /* raised by every sign-in and sign-out, so an answer that comes late changes nothing */
function readAuth() {
  if (auth !== undefined) return auth;
  auth = null;
  try {
    const j = JSON.parse(fs.readFileSync(tokenFile(), 'utf8'));
    const a = j && typeof j.auth === 'string' && safeStorage.isEncryptionAvailable() ? JSON.parse(safeStorage.decryptString(Buffer.from(j.auth, 'base64'))) : null;
    if (a && typeof a.access === 'string' && a.access) auth = { access: a.access, refresh: str(a.refresh, 400), until: Number(a.until) || 0, name: str(a.name, 80) };
  } catch (e) { /* none yet, or unreadable: signed out */ }
  return auth;
}
function keepAuth(a) {
  auth = a;
  if (!safeStorage.isEncryptionAvailable()) return; /* lasts until ShotRef closes */
  try {
    const file = tokenFile(), tmp = file + '.tmp-' + process.pid;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, auth: safeStorage.encryptString(JSON.stringify(a)).toString('base64') }));
    fs.renameSync(tmp, file);
  } catch (e) { console.error('ShotRef Sketchfab: could not keep the sign-in', e); }
}
function forget() {
  authGen++; auth = null;
  try { fs.unlinkSync(tokenFile()); } catch (e) { if (!e || e.code !== 'ENOENT') return false; }
  return true;
}
async function swap(form) {
  const j = await getJSON(WEB + '/oauth2/token/', { form: { client_id: CLIENT_ID, ...form } });
  const access = str(j.access_token, 400); if (!access) throw new Fail('signin', 'Sketchfab didn\'t accept the sign-in. Try again.');
  return { access, refresh: str(j.refresh_token, 400) || form.refresh_token || '', until: Date.now() + (Number(j.expires_in) > 0 ? Number(j.expires_in) : 30 * 24 * 3600) * 1000 };
}
/* a token to use now, renewed when it is near its end, or when it is the one Sketchfab just refused (refused); throws 'signin' when there is none.
   A renewal belongs to the sign-in it began with (a): once that one is signed out or replaced, its answer changes nothing */
let renewing = null; /* { a, p } */
async function token(refused) {
  const a = readAuth(); if (!a) throw new Fail('signin', AGAIN);
  const renew = !!refused && a.access === refused; /* another download may have renewed it already */
  if (!renew && a.until - Date.now() > RENEW_MS) return a.access;
  if (!a.refresh) { if (!renew && a.until > Date.now()) return a.access; forget(); throw new Fail('signin', 'Your Sketchfab sign-in has ended. Sign in again to add this model.'); }
  if (!renewing || renewing.a !== a) {
    const mine = { a }; renewing = mine;
    mine.p = swap({ grant_type: 'refresh_token', refresh_token: a.refresh }).then(t => {
      if (auth !== a) throw new Fail('signin', AGAIN);
      keepAuth({ ...t, name: a.name }); return t.access;
    }, e => {
      if (auth !== a) throw new Fail('signin', AGAIN);
      if (e.code !== 'signin' && !renew && a.until > Date.now()) return a.access; /* offline or busy, and the old one still works */
      if (e.code === 'signin') { forget(); throw new Fail('signin', 'Your Sketchfab sign-in has ended. Sign in again to add this model.'); }
      throw e;
    }).finally(() => { if (renewing === mine) renewing = null; });
  }
  return renewing.p;
}
/* an API request with the person's token; a refused one is renewed and tried once more. same(): throws once another account is in use */
async function asPerson(url, same) {
  const t = await token(); same();
  try { return await getJSON(url, { token: t }); }
  catch (e) { same(); if (!e || e.code !== 'signin') throw e; const t2 = await token(t); same(); return getJSON(url, { token: t2 }); }
}

/* what the browser shows at the end; no text from the request goes into it */
const PAGE = (title, text) => '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + title + '</title>'
  + '<style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0f12;color:#eceef1;font:16px/1.5 "Segoe UI",system-ui,sans-serif}main{max-width:26em;padding:24px}b{font-size:17px}b span{color:#ff9a3c}h1{font-size:24px;font-weight:600;margin:18px 0 6px}p{margin:0;color:#c3c8cf}</style>'
  + '<main><b>Shot<span>Ref</span></b><h1>' + title + '</h1><p>' + text + '</p></main></html>';
function listen(port, onRequest) {
  return new Promise((res, rej) => {
    const srv = http.createServer(onRequest);
    srv.once('error', rej);
    srv.listen(port, '127.0.0.1', () => { srv.removeListener('error', rej); srv.on('error', () => {}); res(srv); });
  });
}
let pending = null; /* the sign-in under way: { done: Promise, cancel() } */
function signIn(getWin) {
  if (pending) pending.cancel(); /* asked again (the browser tab was closed): a fresh page opens */
  let end; const me = { cancel: () => { if (pending === me) pending = null; end(new Fail('cancelled', 'Signing in was cancelled.')); } }; /* not pending any more: an answer already on its way is dropped too */
  const code = new Promise((res, rej) => { end = v => (v instanceof Error ? rej(v) : res(v)); });
  code.catch(() => {}); /* cancelled before anyone waits for it */
  const b64 = n => crypto.randomBytes(n).toString('base64url'), state = b64(24), verifier = b64(48);
  me.done = (async () => {
    let srv = null, timer = null;
    const gen = ++authGen;
    try {
      const onRequest = (req, res) => {
        let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { res.writeHead(400, { Connection: 'close' }); res.end(); return; }
        const say = (status, title, text) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' }); res.end(PAGE(title, text)); };
        if (req.method !== 'GET' || u.pathname !== '/callback' || u.searchParams.get('state') !== state) { say(404, 'Nothing here', 'Go back to ShotRef and sign in from there.'); return; }
        const c = u.searchParams.get('code');
        if (c && c.length <= 2000) { say(200, 'You can go back to ShotRef', 'Sketchfab has handed you back. You can close this tab.'); end(c); }
        else { say(200, 'You\'re not signed in', 'ShotRef wasn\'t allowed to use your Sketchfab account. Go back to ShotRef to try again.'); end(new Fail('denied', 'ShotRef wasn\'t allowed to use your Sketchfab account.')); }
      };
      for (const p of PORTS) { try { srv = await listen(p, onRequest); break; } catch (e) { /* in use: the other one */ } }
      if (!srv) throw new Fail('other', 'Couldn\'t start signing in: another program is using the connection ShotRef needs. Restart the computer and try again.');
      if (pending !== me) throw new Fail('cancelled', 'Signing in was cancelled.');
      const redirect = 'http://127.0.0.1:' + srv.address().port + '/callback';
      timer = setTimeout(() => end(new Fail('timeout', 'Signing in took too long, so ShotRef stopped waiting. Try again.')), SIGN_IN_MS);
      await openPage(WEB + '/oauth2/authorize/?' + new URLSearchParams({ response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirect, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }));
      const got = await code;
      const t = await swap({ grant_type: 'authorization_code', code: got, redirect_uri: redirect, code_verifier: verifier });
      const who = await getJSON(API + '/me', { token: t.access }).catch(() => ({})); /* only the name shown in the drawer */
      if (gen !== authGen || pending !== me) throw new Fail('cancelled', 'Signing in was cancelled.');
      const name = str(who.username, 80) || str(who.displayName, 80);
      keepAuth({ ...t, name });
      const win = getWin && getWin(); if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); quiet.focus(win); }
      return { ok: true, name };
    } catch (e) { return fail(e); }
    finally { clearTimeout(timer); if (srv) { srv.close(); setTimeout(() => srv.closeAllConnections(), 1000); } if (pending === me) pending = null; }
  })();
  pending = me;
  return me.done;
}

/* ---------- searching and adding ---------- */
const noAI = m => (Array.isArray(m.tags) ? m.tags : []).some(t => t && /^no-?ai$/i.test(String(t.slug || t.name || '').trim()));
/* a page's own tags in order, [name, { attribute: value }] (a closing one: '/name'), read as a browser does: what stands in a comment, a script, the
   title or a template is no tag, and &#65; is an A. whole: false when the page breaks off inside one of them, or has something this doesn't follow */
const RAW = /^(?:script|style|title|textarea|noscript|iframe|xmp|noembed|noframes)$/;
const small = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
const plain = s => s.replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (m, x, d) => { const n = x ? parseInt(x, 16) : +d; return n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd'; });
function pageTags(html) {
  const tags = [], cut = () => ({ tags, whole: false }); let deep = 0, art = 0; /* templates open around this place (one can hold another); drawings and formulas (svg, math) */
  const name = /<(\/?[a-z][^ \t\n\f\r\/>]*)/iy, attr = /[ \t\n\f\r\/]*(?:(>)|([^ \t\n\f\r\/>][^ \t\n\f\r\/>=]*)(?:[ \t\n\f\r]*=[ \t\n\f\r]*(?:"([^"]*)"|'([^']*)'|(["'])|([^ \t\n\f\r>]*)))?)/y; /* 5: a quote that never ends */
  for (let i = 0; (i = html.indexOf('<', i)) >= 0;) {
    if (html.startsWith('<!--', i)) { const e = /--!?>/g; e.lastIndex = i + 2; const m = e.exec(html); if (!m || (m[0] === '--!>' && m.index < i + 4)) return cut(); i = e.lastIndex; continue; }
    name.lastIndex = i; const m = name.exec(html);
    if (!m) { if (/^<(?:[!?]|\/[^>])/.test(html.slice(i, i + 3))) { if (html.startsWith('<![CDATA[', i) || (i = html.indexOf('>', i)) < 0) return cut(); } i++; continue; } /* <!doctype>, or a comment up to its > */
    const n = small(m[1]), at = {}; let a, bare = ''; attr.lastIndex = name.lastIndex;
    while ((a = attr.exec(html)) && !a[1]) { if (a[5]) return cut(); bare = a[6] || ''; const k = small(a[2]); if (!(k in at)) at[k] = plain(a[3] ?? a[4] ?? a[6] ?? ''); }
    if (!a || n === 'plaintext') return cut();
    i = attr.lastIndex; const shut = html[i - 2] === '/';
    if (/^(?:svg|math)$/.test(n)) { if (!shut || bare.endsWith('/')) art++; } else if (/^\/(?:svg|math)$/.test(n)) art = Math.max(0, art - 1);
    if (n === 'template') deep++; else if (n === '/template') deep = Math.max(0, deep - 1); else if (!deep) tags.push([n, at]);
    if (!RAW.test(n)) continue;
    const e = new RegExp('</' + n + '[ \\t\\n\\f\\r/>]', 'gi'); e.lastIndex = i; const end = e.exec(html); if (!end || (art && (shut || html.slice(i, end.index).includes('<')))) return cut(); /* (in a drawing these can end at once, and hold tags) */
    if (n === 'script') { const t = html.slice(i, end.index), c = t.indexOf('<!--'); if (c >= 0 && /<script[ \t\n\f\r\/>]/i.test(t.slice(c))) return cut(); } /* (a browser may read on past this </script>) */
    i = end.index;
  }
  return { tags, whole: !deep };
}
/* what a model's public page says about AI: 'no' (its robots tag or its details say NoAI), 'yes' (it is this model's whole page, to its end, by its
   canonical address, with its details, and has no robots tag and no word of NoAI anywhere, as the real ones, seen 2026-12-28) or null (can't tell:
   anything odd, as then the person is asked) */
const NO_AI = /(?:^|[^a-z0-9])no-?(?:image-?)?ai(?![a-z0-9])/i;
function pageSays(html, id) {
  const { tags: all, whole } = pageTags(html), words = v => String(v || '').trim().split(/\s+/), rows = all.filter(([n]) => n[0] !== '/').map(([, a]) => words(a.class)).filter(c => c.includes('model-meta-row')), names = all.filter(([n]) => n === 'meta').map(([, a]) => String(a.name || '').trim().toLowerCase());
  if (all.some(([n, a]) => n === 'meta' && String(a.name).trim().toLowerCase() === 'robots' && NO_AI.test(a.content)) || rows.some(c => c.some(w => NO_AI.test(w)))) return 'no';
  const own = all.filter(([n, a]) => n === 'link' && words(a.rel).some(w => w.toLowerCase() === 'canonical')).map(([, a]) => a.href), at = new RegExp('^https://sketchfab\\.com/3d-models/(?:[\\w%.~-]+-)?' + id + '$');
  const odd = names.some(n => n === 'robots' || n.includes('&')) || all.some(([n, a]) => n === 'link' && String(a.rel || '').includes('&')) || rows.some(c => c.some(w => w.includes('&'))); /* (&: a letter written by its name, which isn't looked up here) */
  return whole && !odd && all.some(([n]) => n === '/html') && own.length && own.every(u => at.test(u)) && rows.length && !NO_AI.test(plain(html)) ? 'yes' : null;
}
/* the page is read at most once a press, sent no sign-in, and its answer kept for this session. Sketchfab may answer with a check that it
   is a person (202, "challenge"): that is not worked around, and no page is asked for again for a while */
const PAGE_MAX = 1024 * 1024, PAGE_REST = 15 * 60 * 1000;
const said = new Map(), asked = new Set(); /* id -> 'yes' | 'no'; the ones the person was told couldn't be checked */
let restUntil = 0;
async function mayUse(id) {
  if (said.has(id)) return said.get(id);
  if (Date.now() < restUntil) return null;
  const at = new RegExp('^' + WEB.replace(/[.]/g, '\\.') + '/3d-models/(?:[\\w%.~-]+-)?' + id + '(?:[?#]|$)');
  try {
    const { buf, status } = await request(WEB + '/3d-models/' + id, at, { max: PAGE_MAX, timeout: 10000 });
    if (status !== 200) { restUntil = Date.now() + PAGE_REST; return null; }
    const v = pageSays(buf.toString('utf8'), id); if (v) said.set(id, v);
    return v;
  } catch (e) { if (e && e.code === 'busy') restUntil = Date.now() + PAGE_REST; return null; }
}

/* one model as the page sees it: only plain strings and numbers, every field checked; null when ShotRef can't offer it */
function shape(m) {
  if (!m || typeof m !== 'object' || !isId(m.uid) || m.isDownloadable !== true || m.isAgeRestricted === true || noAI(m)) return null;
  const l = LICENCES[str(m.license && m.license.label, 80)]; if (!l) return null; /* paid, editorial-only or unknown: ShotRef couldn't say what it allows */
  const user = m.user && typeof m.user === 'object' ? m.user : {}, creator = str(user.displayName, 60) || str(user.username, 60) || 'an unnamed author';
  const title = str(m.name, 120) || 'Untitled model', page = 'https://sketchfab.com/3d-models/' + m.uid;
  const pics = (m.thumbnails && Array.isArray(m.thumbnails.images) ? m.thumbnails.images : []).filter(i => i && typeof i.url === 'string' && MEDIA.test(i.url) && Number(i.width) > 0).sort((a, b) => a.width - b.width);
  const pic = pics.find(i => i.width >= 240) || pics[pics.length - 1], cats = (Array.isArray(m.categories) ? m.categories : []).map(c => c && (c.slug || c.name));
  const licence = l[0], free = !!l[2];
  return {
    site: 'sketchfab', id: m.uid, title, creator, tris: Number.isFinite(m.faceCount) ? Math.max(0, Math.round(m.faceCount)) : null, licence, free,
    credit: free ? '' : '"' + title + '" (' + page + ') by ' + creator + ' on Sketchfab, licensed under ' + licence + ' (https://creativecommons.org/licenses/' + l[1] + '/)',
    page, thumb: pic ? pic.url : null, cat: CAT_NAMES[cats.find(c => CAT_NAMES[c])] || '',
  };
}
const glbSize = m => { const g = m && m.archives && m.archives.glb; return g && Number(g.size) > 0 ? Number(g.size) : 0; };

/* results are kept for this session (10 minutes), so going back and forth costs Sketchfab nothing */
const cache = new Map(), CACHE_MS = 10 * 60 * 1000, CACHE_MAX = 60;
async function search(q, opts) {
  q = str(q, 80); opts = opts && typeof opts === 'object' ? opts : {};
  const cats = Object.prototype.hasOwnProperty.call(CATS, opts.cat) ? CATS[opts.cat] : null;
  let next = typeof opts.next === 'string' && /^[\w=+/%.-]{1,400}$/.test(opts.next) ? opts.next : '';
  if (!q && !cats) return { ok: true, results: [], next: null };
  const key = JSON.stringify([q, cats, next]), hit = cache.get(key);
  const offer = v => ({ ...v, results: v.results.filter(m => said.get(m.id) !== 'no') }); /* one whose page said NoAI isn't offered again */
  if (hit && Date.now() - hit.at < CACHE_MS) return offer(hit.v);
  const results = [];
  try {
    for (let i = 0; i < MAX_PAGES; i++) {
      const p = new URLSearchParams({ type: 'models', downloadable: 'true', count: String(PER_PAGE), available_archive_type: 'glb', archives_max_size: String(MAX_GLB), max_face_count: String(MAX_FACES) });
      if (q) p.set('q', q); else p.set('sort_by', '-likeCount');
      if (cats) p.set('categories', cats.join(','));
      if (next) p.set('cursor', next);
      let j;
      try { j = await getJSON(API + '/search?' + p); } catch (e) { if (results.length) break; throw e; } /* what was found so far still shows */
      for (const m of Array.isArray(j.results) ? j.results.slice(0, PER_PAGE) : []) {
        const size = glbSize(m); if (!size || size > MAX_GLB || m.faceCount > MAX_FACES || m.faceCount === 0) continue; /* (no faces: a point cloud) */ /* Sketchfab's own size filter counts any file kind, so it lets big ones through */
        const s = shape(m); if (s && !results.some(r => r.id === s.id)) results.push(s);
      }
      next = j.cursors && typeof j.cursors.next === 'string' ? j.cursors.next : '';
      if (!next || results.length >= PER_PAGE / 2) break;
    }
    const v = { ok: true, results, next: next || null };
    cache.delete(key); cache.set(key, { at: Date.now(), v }); while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return offer(v);
  } catch (e) { return fail(e); }
}

const thumbs = new Map(), THUMB_MAX = 400;
async function thumb(url) {
  if (typeof url !== 'string' || !MEDIA.test(url)) return null;
  if (thumbs.has(url)) return thumbs.get(url);
  try {
    const { buf, type } = await request(url, 'media', { max: MAX_THUMB });
    const mime = (/^image\/(webp|png|jpeg|gif)/i.exec(type) || ['image/jpeg'])[0].toLowerCase();
    const data = 'data:' + mime + ';base64,' + buf.toString('base64');
    thumbs.set(url, data); while (thumbs.size > THUMB_MAX) thumbs.delete(thumbs.keys().next().value);
    return data;
  } catch (e) { return null; }
}

/* the model's details come from Sketchfab again (its licence as it is now; never a download address from the page), then its .glb */
async function get(sender, id, sure) {
  if (!isId(id)) return { ok: false, code: 'other', error: 'That isn\'t a Sketchfab model.' };
  try {
    await token(); /* signed out: said before anything is fetched */
    const gen = authGen, same = () => { if (gen !== authGen) throw new Fail('other', 'You signed out while this model was being added, so it wasn\'t added.'); };
    const raw = await getJSON(API + '/models/' + id);
    if (noAI(raw)) said.set(id, 'no');
    const no = () => new Fail('noai', 'Its author doesn\'t allow this model to be used with AI, so ShotRef can\'t add it. Pick another one.');
    if (said.get(id) === 'no') throw no();
    const model = shape(raw); if (!model) throw new Fail('other', 'This model can\'t be downloaded any more.');
    if (raw.faceCount > MAX_FACES) throw new Fail('big', 'This model is too detailed for ShotRef. Try a simpler one.'); /* (changed since the search) */
    if (!(sure === true && asked.has(id))) { /* sure counts only for a model the person was asked about */
      const may = await mayUse(id); same();
      if (may === 'no') throw no();
      if (!may) { asked.add(id); throw new Fail('unsure', 'ShotRef couldn\'t check whether the author allows this model to be used with AI, so it wasn\'t added.'); }
    }
    const file = (await asPerson(API + '/models/' + id + '/download', same)).glb, url = file && typeof file.url === 'string' ? file.url : '';
    if (!url) throw new Fail('other', 'Sketchfab has no .glb file of this model that ShotRef can use. Try another one.');
    if (Number(file.size) > MAX_GLB) throw new Fail('big', 'This model is too big to add (' + Math.round(file.size / 1048576) + ' MB).');
    let last = -1;
    const { buf } = await request(url, 'file', { max: MAX_GLB, onPart: (got, total) => {
      const all = total || Number(file.size) || 0, pc = all ? Math.min(100, Math.floor(got / all * 100)) : -1;
      if (pc !== last && !sender.isDestroyed()) { last = pc; sender.send('shotref:skfb-progress', { id, percent: pc }); }
    } });
    same();
    if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') throw new Fail('other', 'The file Sketchfab sent isn\'t a .glb model.');
    return { ok: true, model, bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  } catch (e) { return fail(e); }
}

async function openPage(url) {
  if (global.__shotrefOpened) { global.__shotrefOpened.push(url); return true; }
  await shell.openExternal(url); return true;
}
/* only ShotRef's own page, in its main frame (as in models.cjs) */
function trusted(e) {
  try { return !!e.senderFrame && e.senderFrame === e.sender.mainFrame && /^file:/i.test(e.senderFrame.url); } catch (err) { return false; }
}

function register({ getWin } = {}) {
  const no = { ok: false, code: 'other', error: 'Not allowed.' };
  ipcMain.handle('shotref:skfb-status', e => { if (!trusted(e)) return null; const a = readAuth(); return { signedIn: !!a, name: a ? a.name : '' }; });
  ipcMain.handle('shotref:skfb-sign-in', e => trusted(e) ? signIn(getWin) : no);
  ipcMain.on('shotref:skfb-cancel', e => { if (trusted(e) && pending) pending.cancel(); });
  ipcMain.handle('shotref:skfb-sign-out', e => trusted(e) ? (forget() ? { ok: true } : { ok: false, error: 'Couldn\'t remove the sign-in from this computer. Close ShotRef and delete shotref-sketchfab.json in its settings folder.' }) : no);
  ipcMain.handle('shotref:skfb-search', (e, q, opts) => trusted(e) ? search(q, opts) : no);
  ipcMain.handle('shotref:skfb-thumb', (e, url) => trusted(e) ? thumb(url) : null);
  ipcMain.handle('shotref:skfb-get', (e, id, sure) => trusted(e) ? get(e.sender, id, sure) : no);
  ipcMain.handle('shotref:skfb-open', (e, what, id) => {
    if (!trusted(e)) return false;
    return what === 'site' ? openPage('https://sketchfab.com/') : what === 'model' && isId(id) ? openPage('https://sketchfab.com/3d-models/' + id) : false;
  });
}

module.exports = { register, _shape: shape };

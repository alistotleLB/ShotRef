/* Find a model: a drawer beside the Add panel that searches two libraries, one at a time: Poly Pizza (simple low-poly models) and
 * Sketchfab (detailed ones, which a person downloads with their own Sketchfab account). Desktop only; the main process does every request,
 * see electron/models.cjs and electron/sketchfab.cjs. Chosen by Ali: the drawer on 2026-12-15 (docs/mockups/find-model/direction-c.png), the
 * switch between the libraries on 2026-12-18 (docs/mockups/sketchfab/direction-a.png).
 *
 *   const fm = createFindModel(host)  ->  { el, open(), close(), toggle(), isOpen() }
 *   host: models (platform.models: status, search, thumb, get, open, onProgress), sketchfab (platform.sketchfab: the same, plus signIn, cancel,
 *         signOut), confirm(title, text, cb, okLabel, alt) (the app's own question box; alt { label, cb }: a middle button), h, toast(msg, ms, kind), getPref(k, d), setPref(k, v),
 *         placing() (the id of the item following the pointer, waiting for its click, or null),
 *         add(bytes, model, at?, stamp?) -> true once the model is in the scene (being placed; or put down at at = [x, 0, z]; stamp: what
 *         was open when the download began (stamp()), so a download that ends after another project or take was opened adds nothing), dragTile(el, act)
 *         (a tile that can be dragged onto the view: act() places it or answers 'wait', act.late(at) a drop that came first),
 *         openSettings(), onToggle(open) (the Add panel's button shows the state), stamp() (what is open now, for add), check(bytes) -> a
 *         Promise of true when the file parses as a model (a download that doesn't is never offered)
 *
 * Words from the libraries (titles, names) go in as text only. A search runs as the person types (after a pause) or on Enter, and never
 * on its own: their terms ask apps not to bulk-download, so nothing is fetched until someone asks.
 */
const CATS = [['', 'All'], ['people', 'People'], ['vehicles', 'Vehicles'], ['furniture', 'Furniture'], ['buildings', 'Buildings'], ['objects', 'Props'], ['nature', 'Nature'], ['animals', 'Animals']];
const IDEAS = ['office chair', 'police car', 'tree', 'dog', 'sofa', 'bus stop'];
const PAUSE = 450; /* ms after the last key before a search goes out */
const SVG = (d, cls) => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><path d="' + d + '"/></svg>';
const ICON = { search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20', x: 'M6 6l12 12M18 6L6 18' };
const tris = n => n == null ? '' : n >= 1000 ? (Math.round(n / 100) / 10) + 'k triangles' : n + ' triangles';

export function createFindModel(host) {
  const { h, models, sketchfab } = host;
  /* what differs between the libraries */
  const LIBS = {
    polypizza: { name: 'Poly Pizza', api: models, intro: 'Search thousands of free low-poly models: people, cars, furniture, buildings and props.',
      search: () => models.search(asked.q, { cat: asked.cat || null, page }) },
    sketchfab: { name: 'Sketchfab', api: sketchfab, intro: 'Search Sketchfab for detailed, realistic models. You sign in with a free Sketchfab account when you add your first one.',
      search: () => sketchfab.search(asked.q, { cat: asked.cat || null, next }) },
  };
  const two = !!(sketchfab && sketchfab.available());
  let lib = two && host.getPref('fmLib', 'polypizza') === 'sketchfab' ? 'sketchfab' : 'polypizza';
  let open = false, seq = 0, cat = '', asked = { lib: '', q: '', cat: '' }, /* asked: the search the grid shows; Show more goes on with that one, whatever is typed by then */
    page = 0, next = null, total = 0, shown = [], busyId = null, typing = null, lastKey = '';
  let me = { signedIn: false, name: '' }, waiting = false; /* the Sketchfab account; waiting: the browser is open for signing in */

  const input = h('input', { type: 'search', id: 'fmQ', placeholder: 'Search free models, like "office chair"', 'aria-label': 'Search free 3D models', autocomplete: 'off', spellcheck: 'false' });
  const clearQ = h('button', { class: 'fmClear', type: 'button', hidden: '', 'aria-label': 'Clear the search', title: 'Clear', html: SVG(ICON.x) });
  const chips = h('div', { class: 'chips fmCats', role: 'group', 'aria-label': 'Kind of model' });
  const grid = h('div', { class: 'fmGrid', role: 'list' });
  const status = h('div', { class: 'fmStatus', role: 'status', 'aria-live': 'polite' });
  const more = h('button', { class: 'fmMore', type: 'button', hidden: '' }, 'Show more');
  const libSeg = h('div', { class: 'seg fmLibs', role: 'group', 'aria-label': 'Library to search' }, ...Object.keys(LIBS).map(k => h('button', { type: 'button', 'data-lib': k, onclick: () => setLib(k) }, LIBS[k].name)));
  const foot = h('div', { class: 'fmFoot' });
  const el = h('div', { id: 'findModel', role: 'dialog', 'aria-label': 'Find a model', hidden: '' },
    h('div', { class: 'fmHead' },
      h('h2', null, 'Find a model'),
      h('button', { class: 'icon fmClose', type: 'button', 'aria-label': 'Close Find a model', title: 'Close (Esc)', html: SVG(ICON.x), onclick: () => close() })),
    two ? libSeg : null,
    h('div', { class: 'fmSearch' }, h('span', { class: 'fmGlass', html: SVG(ICON.search) }), input, clearQ),
    chips,
    h('div', { class: 'fmBody' }, status, grid, more),
    foot);

  for (const [k, label] of CATS) chips.append(h('button', { type: 'button', 'data-cat': k, 'aria-pressed': String(k === cat), onclick: () => { cat = k; paintChips(); run(true); } }, label));
  /* the foot: where the models come from, and for Sketchfab the account */
  function paintLib() {
    for (const b of libSeg.children) { const on = b.dataset.lib === lib; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    el.dataset.lib = lib;
    const btn = (text, act, title) => h('button', { class: 'fmBy', type: 'button', title: title || null, onclick: act }, text), had = foot.contains(document.activeElement);
    foot.replaceChildren(...(lib === 'polypizza' ? [btn('Powered by Poly Pizza', () => models.open('site'), 'Open poly.pizza in your browser')]
      : waiting ? [h('span', { class: 'fmWho', role: 'status' }, 'Finish signing in, in your web browser'), btn('Cancel', () => sketchfab.cancel())]
      : me.signedIn ? [h('span', { class: 'fmWho', title: me.name || null }, 'Signed in to Sketchfab' + (me.name ? ' as ' + me.name : '')), btn('Sign out', signOut)]
      : [btn('Models from Sketchfab', () => sketchfab.open('site'), 'Open sketchfab.com in your browser'), btn('Sign in', () => signIn())]));
    if (had && foot.lastElementChild) foot.lastElementChild.focus(); /* the button pressed was replaced: the keyboard stays here */
  }
  function setLib(k) {
    if (k === lib) return;
    lib = k; host.setPref('fmLib', k); paintLib(); lastKey = ''; clearTimeout(typing); run(true);
  }
  const syncMe = async () => { if (two) { me = await sketchfab.status(); paintLib(); } };
  /* the browser opens on sketchfab.com; resolves true once the person is signed in */
  async function signIn() {
    waiting = true; paintLib();
    const r = await sketchfab.signIn();
    if (!r || (!r.ok && r.code !== 'cancelled')) host.toast((r && r.error) || 'Signing in to Sketchfab didn\'t work. Try again.', 6000, 'bad');
    waiting = false; await syncMe();
    if (r && r.ok) host.toast('Signed in to Sketchfab' + (r.name ? ' as ' + r.name : ''), 3500, 'ok');
    return !!(r && r.ok);
  }
  async function signOut() {
    const r = await sketchfab.signOut();
    await syncMe();
    if (r && r.ok) host.toast('Signed out of Sketchfab. Models already in your projects stay.', 4000); else host.toast((r && r.error) || 'Couldn\'t sign out.', 6000, 'bad');
  }
  /* a model was picked with nobody signed in: say why, then go on with that model once they are */
  function askSignIn(m, stamp) { /* stamp: what was open when the model was picked; after that changed it isn't added */
    if (stamp !== host.stamp()) return;
    if (waiting) { host.toast('Finish signing in to Sketchfab in your web browser first.', 4000); return; }
    host.confirm('Sign in to add this model', 'Sketchfab asks everyone to sign in with a free Sketchfab account before downloading. Your web browser opens: sign in there, then come back here. ShotRef never sees your password.',
      async () => { if (await signIn() && stamp === host.stamp()) pick(m, stamp); }, 'Sign in with Sketchfab');
  }
  const paintChips = () => { for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.cat === cat)); };
  /* the page's own keys (Delete, W, E, R…) never fire while typing here; Esc closes */
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape' && host.placing()) return; /* a model being placed: Esc cancels that first (the app's own key) */
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (input.value && document.activeElement === input) { input.value = ''; onType(); } else close(); return; }
    if (e.target === input || e.target.tagName === 'INPUT') e.stopPropagation();
  });
  input.addEventListener('input', onType);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(typing); run(true); } });
  clearQ.addEventListener('click', () => { input.value = ''; onType(); input.focus(); });
  more.addEventListener('click', () => { page++; run(false); });
  for (const k of Object.keys(LIBS)) if (LIBS[k].api) LIBS[k].api.onProgress(p => { if (p && p.id === busyId) setBusy(busyId, p.percent); });
  paintLib();

  function onType() {
    clearQ.hidden = !input.value; clearTimeout(typing);
    typing = setTimeout(() => run(true), input.value.trim().length >= 2 || !input.value.trim() ? PAUSE : PAUSE * 2);
  }
  function say(kind, text, actions) {
    status.innerHTML = ''; status.className = 'fmStatus' + (kind ? ' ' + kind : '');
    if (!text) return;
    status.append(h('p', null, text));
    if (actions && actions.length) status.append(h('div', { class: 'fmActs' }, ...actions));
  }
  function ideas() {
    return h('div', { class: 'fmIdeas' }, ...IDEAS.map(w => h('button', { type: 'button', onclick: () => { input.value = w; clearQ.hidden = false; run(true); } }, w)));
  }

  const LOOKS = 2; /* searches sent for one press while they bring nothing new; after that Show more offers to go on */
  async function run(fresh) {
    if (fresh) {
      const q = input.value.trim(), key = [lib, q, cat].join('|');
      if (key === lastKey && grid.children.length) return;
      asked = { lib, q, cat }; page = 0; next = null; shown = []; grid.innerHTML = ''; lastKey = key;
    }
    const { q } = asked, my = ++seq;
    more.hidden = true;
    if (!q && !asked.cat) { /* nothing asked yet: say what this is, with a few ideas */
      grid.innerHTML = ''; shown = []; lastKey = '';
      say('', LIBS[lib].intro, [ideas()]);
      return;
    }
    if (fresh) { say('loading', 'Searching…'); grid.append(...Array.from({ length: 6 }, () => h('div', { class: 'fmTile ghost', 'aria-hidden': 'true' }))); }
    /* a page can hold nothing ShotRef offers (all too big, NoAI, seen before) and still have more after it */
    let r, add = [], on = false;
    for (let i = 1; ; i++) {
      r = await LIBS[asked.lib].search();
      if (my !== seq) return; /* a newer search took over */
      if (!r || !r.ok) break;
      add = r.results.filter(m => !shown.some(s => s.id === m.id)); shown.push(...add); total = r.total || 0;
      if (asked.lib === 'sketchfab') { on = !!r.next && r.next !== next; next = on ? r.next : null; } else on = !!r.more && shown.length < total && page < 20;
      if (add.length || !on || i >= LOOKS) break;
      if (asked.lib !== 'sketchfab') page++;
    }
    if (fresh) grid.innerHTML = '';
    if (!r || !r.ok) {
      lastKey = '';
      const code = r && r.code;
      const retry = h('button', { type: 'button', onclick: () => run(fresh) }, 'Try again');
      if (code === 'nokey' || code === 'key') say('bad', r.error, [h('button', { type: 'button', onclick: () => { close(); host.openSettings(); } }, 'Open Settings')]);
      else say('bad', (r && r.error) || 'The search didn\'t work.', [retry]);
      return;
    }
    more.hidden = !on;
    if (!add.length && on) say('', 'Nothing ' + (shown.length ? 'new' : 'ShotRef can add') + ' so far. Show more looks further.');
    else if (!shown.length) say('', 'No models found' + (q ? ' for "' + q + '"' : '') + '. Try a simpler word' + (asked.cat ? ' or All kinds' : '') + '.');
    else say('', '');
    for (const m of add) grid.append(tile(m));
  }

  /* what a Sketchfab licence rules out, said before the model is added (the fine print says it again after) */
  const limits = m => (m.site !== 'sketchfab' ? '' : (/-NC\b/.test(m.licence) ? 'Not for commercial projects. ' : '') + (/-ND\b/.test(m.licence) ? 'Its colours can\'t be changed. ' : ''));
  function tile(m) {
    const img = h('img', { alt: '', draggable: 'false' });
    const name = m.title;
    const btn = h('button', { class: 'fmTile', type: 'button', role: 'listitem', 'data-id': m.id,
      title: name + (m.creator ? ' by ' + m.creator : '') + '. ' + limits(m) + 'Click, then click where it goes, or drag it onto the view.',
      onclick: () => pick(m) },
      h('span', { class: 'fmPic' }, img, h('span', { class: 'fmBar', hidden: '' }, h('span', { class: 'fmBarTxt' }), h('span', { class: 'fmBarFill' }))),
      h('span', { class: 'fmName' }, name),
      m.tris != null ? h('span', { class: 'fmMeta adv' }, tris(m.tris)) : null); /* (.adv: Simple mode hides it) */
    if (m.thumb) apiOf(m).thumb(m.thumb).then(d => { if (d) { img.src = d; img.classList.add('in'); } });
    const act = dragAct(m);
    btn.addEventListener('pointerdown', act.reset); /* each drag starts afresh */
    host.dragTile(btn, act);
    return btn;
  }
  const apiOf = m => LIBS[m.site === 'sketchfab' ? 'sketchfab' : 'polypizza'].api, locked = m => m.site === 'sketchfab' && !me.signedIn;
  function tileOf(id) { return grid.querySelector('.fmTile[data-id="' + CSS.escape(id) + '"]'); }
  /* a model that turned out not to be allowed: its tile goes, once the pointer has let go of it (a drag holds on to it) */
  function dropTile(id) {
    const t = tileOf(id); if (!t) return;
    if (t.matches(':active')) { window.addEventListener('pointerup', () => setTimeout(() => dropTile(id)), { once: true, capture: true }); return; }
    const to = t === document.activeElement ? t.nextElementSibling || t.previousElementSibling || input : null; t.remove(); if (to) to.focus();
    if (!grid.children.length) say('', more.hidden ? 'No other models here. Try another word.' : 'No other models so far. Show more looks further.');
  }
  /* ShotRef couldn't read whether the author allows AI use: the person looks at the page and decides (never guessed) */
  function askUnsure(m, stamp) {
    if (stamp !== host.stamp()) return;
    host.confirm('Check this model\'s page first', 'ShotRef couldn\'t check whether the author of "' + m.title + '" allows AI use. Look at the model\'s page: if it says NoAI, don\'t use it.',
      () => { apiOf(m).open('model', m.id); askUnsure(m, stamp); }, 'Open its page', { label: 'Add it', cb: () => { if (stamp === host.stamp()) pick(m, stamp, true); } });
  }
  function setBusy(id, pc) {
    const t = tileOf(id); if (!t) return;
    const bar = t.querySelector('.fmBar');
    if (pc === null) { bar.hidden = true; t.classList.remove('busy'); t.removeAttribute('aria-busy'); return; }
    t.classList.add('busy'); t.setAttribute('aria-busy', 'true'); bar.hidden = false;
    bar.querySelector('.fmBarTxt').textContent = pc >= 0 ? 'Adding… ' + pc + '%' : 'Adding…';
    bar.querySelector('.fmBarFill').style.width = (pc >= 0 ? pc : 30) + '%';
  }
  /* the last few downloads, so a drag that waited, or the same model picked again, needs no second download */
  const got = new Map();
  let fetching = null; /* { id, p }: one download at a time */
  function fetchModel(m, stamp, sure) { /* sure: the person looked at the model's page and says yes */
    if (got.has(m.id)) return Promise.resolve(got.get(m.id));
    if (fetching) return fetching.id === m.id ? fetching.p : null;
    busyId = m.id; setBusy(m.id, 0);
    const p = apiOf(m).get(m.id, !!sure).catch(() => null).then(async r => {
      const fine = !!(r && r.ok) && await host.check(r.bytes).catch(() => false); /* a file that doesn't parse is never offered */
      fetching = null; busyId = null; setBusy(m.id, null);
      if (r && r.code === 'signin') { await syncMe(); if (!me.signedIn) { askSignIn(m, stamp); return null; } } /* the sign-in ended meanwhile */
      if (r && r.code === 'unsure') { askUnsure(m, stamp); return null; }
      if (r && r.code === 'noai') dropTile(m.id);
      if (!r || !r.ok) { host.toast((r && r.error) || 'Couldn\'t add that model.', 5000, 'bad'); return null; }
      if (!fine) { host.toast('ShotRef couldn\'t read the file ' + (m.site === 'sketchfab' ? 'Sketchfab' : 'Poly Pizza') + ' sent for this model, so it wasn\'t added. Try another one.', 5000, 'bad'); return null; }
      const v = { bytes: r.bytes, model: r.model };
      got.set(m.id, v); while (got.size > 3) got.delete(got.keys().next().value);
      return v;
    });
    fetching = { id: m.id, p };
    return p;
  }
  const oneAtATime = () => host.toast('One model at a time: ' + ((shown.find(s => s.id === busyId) || {}).title || 'another one') + ' is still being added.');
  async function pick(m, stamp = host.stamp(), sure = false) {
    if (!got.has(m.id) && locked(m)) { askSignIn(m, stamp); return; }
    if (fetching && fetching.id === m.id) return; /* already on its way: one click, one model */
    /* stamp: a download that ends after another project or take was opened adds nothing */
    const p = fetchModel(m, stamp, sure); if (!p) { oneAtATime(); return; }
    const here = got.has(m.id), was = host.placing(), v = await p; if (!v) return;
    /* something else was picked to place meanwhile: it isn't put down by a download that ends */
    if (!here && host.placing() && host.placing() !== was) { host.toast('"' + v.model.title + '" is ready. Click it again to add it.', 4500, 'ok'); return; }
    host.add(v.bytes, v.model, null, stamp);
  }
  /* dragged onto the view: placed as soon as the model is here ('wait' until then); let go on the floor before that, and it lands there.
   * One download per drag: if it fails, the drag ends (false) rather than asking again on every move. */
  function dragAct(m) {
    let told = false, mine = null, failed = false, stamp = null; /* stamp: what was open when this drag's download began */
    const act = () => {
      const v = got.get(m.id); if (v) return host.add(v.bytes, v.model, undefined, stamp);
      if (failed) return false;
      if (locked(m)) { failed = true; askSignIn(m, host.stamp()); return false; }
      if (!mine) {
        stamp = host.stamp(); mine = fetchModel(m, stamp);
        if (mine) mine.then(v => { if (!v) failed = true; });
        else if (!told) { told = true; oneAtATime(); }
      }
      return 'wait';
    };
    act.reset = () => { told = false; mine = null; failed = false; stamp = null; };
    act.late = at => {
      if (failed) return;
      const st = mine ? stamp : host.stamp(), p = mine || fetchModel(m, st);
      if (p) p.then(v => { if (v) host.add(v.bytes, v.model, at, st); });
    };
    return act;
  }

  function show() {
    open = true; el.hidden = false; host.onToggle(true); syncMe();
    if (!grid.children.length && !status.textContent) run(true);
    setTimeout(() => input.focus(), 0);
  }
  function close() {
    if (!open) return;
    open = false; el.hidden = true; host.onToggle(false);
  }
  /* Keep the tiles, pagination, typed query and scroll offset while the floor is in use. */
  return { el, open: show, close, fold: close, toggle: () => (open ? close() : show()), isOpen: () => open };
}

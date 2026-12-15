/* Find a model: a drawer beside the Add panel that searches Poly Pizza's free low-poly library (desktop only; the main process does
 * every request, see electron/models.cjs). Direction C, chosen by Ali on 2026-12-15 (docs/mockups/find-model/direction-c.png).
 *
 *   const fm = createFindModel(host)  ->  { el, open(), close(), toggle(), isOpen() }
 *   host: models (platform.models: status, search, thumb, get, open, onProgress), h, toast(msg, ms, kind), getPref(k, d), setPref(k, v),
 *         advanced() (Advanced mode is on), placing() (an item is following the pointer, waiting for its click),
 *         add(bytes, model, at?, stamp?) -> true once the model is in the scene (being placed; or put down at at = [x, 0, z]; stamp: what
 *         was open when the download began (stamp()), so a download that ends after another project or take was opened adds nothing), dragTile(el, act)
 *         (a tile that can be dragged onto the view: act() places it or answers 'wait', act.late(at) a drop that came first),
 *         openSettings(), onToggle(open) (the Add panel's button shows the state), stamp() (what is open now, for add), check(bytes) -> a
 *         Promise of true when the file parses as a model (a download that doesn't is never offered)
 *
 * Words from Poly Pizza (titles, names) go in as text only. A search runs as the person types (after a pause) or on Enter, and never
 * on its own: Poly Pizza's terms ask apps not to bulk-download, so nothing is fetched until someone asks.
 */
const CATS = [['', 'All'], ['people', 'People'], ['vehicles', 'Vehicles'], ['furniture', 'Furniture'], ['buildings', 'Buildings'], ['objects', 'Props'], ['nature', 'Nature'], ['animals', 'Animals']];
const IDEAS = ['office chair', 'police car', 'tree', 'dog', 'sofa', 'bus stop'];
const PAUSE = 450; /* ms after the last key before a search goes out */
const SVG = (d, cls) => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><path d="' + d + '"/></svg>';
const ICON = { search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20', x: 'M6 6l12 12M18 6L6 18' };
const tris = n => n == null ? '' : n >= 1000 ? (Math.round(n / 100) / 10) + 'k triangles' : n + ' triangles';

export function createFindModel(host) {
  const { h, models } = host;
  let open = false, seq = 0, q = '', cat = '', page = 0, total = 0, shown = [], busyId = null, typing = null, lastKey = '';

  const input = h('input', { type: 'search', id: 'fmQ', placeholder: 'Search free models, like "office chair"', 'aria-label': 'Search free 3D models', autocomplete: 'off', spellcheck: 'false' });
  const clearQ = h('button', { class: 'fmClear', type: 'button', hidden: '', 'aria-label': 'Clear the search', title: 'Clear', html: SVG(ICON.x) });
  const chips = h('div', { class: 'chips fmCats', role: 'group', 'aria-label': 'Kind of model' });
  const grid = h('div', { class: 'fmGrid', role: 'list' });
  const status = h('div', { class: 'fmStatus', role: 'status', 'aria-live': 'polite' });
  const more = h('button', { class: 'fmMore', type: 'button', hidden: '' }, 'Show more');
  const el = h('div', { id: 'findModel', role: 'dialog', 'aria-label': 'Find a model', hidden: '' },
    h('div', { class: 'fmHead' },
      h('h2', null, 'Find a model'),
      h('button', { class: 'icon fmClose', type: 'button', 'aria-label': 'Close Find a model', title: 'Close (Esc)', html: SVG(ICON.x), onclick: () => close() })),
    h('div', { class: 'fmSearch' }, h('span', { class: 'fmGlass', html: SVG(ICON.search) }), input, clearQ),
    chips,
    h('div', { class: 'fmBody' }, status, grid, more),
    h('div', { class: 'fmFoot' },
      h('button', { class: 'fmBy', type: 'button', title: 'Open poly.pizza in your browser', onclick: () => models.open('site') }, 'Powered by Poly Pizza')));

  for (const [k, label] of CATS) chips.append(h('button', { type: 'button', 'data-cat': k, 'aria-pressed': String(k === cat), onclick: () => { cat = k; paintChips(); run(true); } }, label));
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
  models.onProgress(p => { if (p && p.id === busyId) setBusy(busyId, p.percent); });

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

  async function run(fresh) {
    q = input.value.trim();
    if (fresh) { page = 0; shown = []; grid.innerHTML = ''; }
    const key = [q, cat, page].join('|');
    if (fresh && key === lastKey && grid.children.length) return;
    lastKey = key;
    more.hidden = true;
    if (!q && !cat) { /* nothing asked yet: say what this is, with a few ideas */
      seq++; grid.innerHTML = ''; shown = []; lastKey = '';
      say('', 'Search thousands of free low-poly models: people, cars, furniture, buildings and props.', [ideas()]);
      return;
    }
    const my = ++seq;
    if (fresh) { say('loading', 'Searching…'); grid.append(...Array.from({ length: 6 }, () => h('div', { class: 'fmTile ghost', 'aria-hidden': 'true' }))); }
    else more.hidden = true;
    const r = await models.search(q, { cat: cat || null, page });
    if (my !== seq) return; /* a newer search took over */
    if (fresh) grid.innerHTML = '';
    if (!r || !r.ok) {
      lastKey = '';
      const code = r && r.code;
      const retry = h('button', { type: 'button', onclick: () => run(true) }, 'Try again');
      if (code === 'nokey' || code === 'key') say('bad', r.error, [h('button', { type: 'button', onclick: () => { close(); host.openSettings(); } }, 'Open Settings')]);
      else say('bad', (r && r.error) || 'The search didn\'t work.', [retry]);
      return;
    }
    total = r.total || 0;
    const fresh2 = r.results.filter(m => !shown.some(s => s.id === m.id));
    shown.push(...fresh2);
    if (!shown.length) {
      say('', 'No models found' + (q ? ' for "' + q + '"' : '') + '. Try a simpler word' + (cat ? ' or All kinds' : '') + '.');
      return;
    }
    say('', '');
    for (const m of fresh2) grid.append(tile(m));
    more.hidden = !(shown.length < total && r.results.length >= 32 && page < 20);
  }

  function tile(m) {
    const img = h('img', { alt: '', draggable: 'false' });
    const name = m.title;
    const btn = h('button', { class: 'fmTile', type: 'button', role: 'listitem', 'data-id': m.id,
      title: name + (m.creator ? ' by ' + m.creator : '') + '\nClick, then click where it goes, or drag it onto the view.',
      onclick: () => pick(m) },
      h('span', { class: 'fmPic' }, img, h('span', { class: 'fmBar', hidden: '' }, h('span', { class: 'fmBarTxt' }), h('span', { class: 'fmBarFill' }))),
      h('span', { class: 'fmName' }, name),
      host.advanced() && m.tris != null ? h('span', { class: 'fmMeta' }, tris(m.tris)) : null);
    if (m.thumb) models.thumb(m.thumb).then(d => { if (d) { img.src = d; img.classList.add('in'); } });
    const act = dragAct(m);
    btn.addEventListener('pointerdown', act.reset); /* each drag starts afresh */
    host.dragTile(btn, act);
    return btn;
  }
  function tileOf(id) { return grid.querySelector('.fmTile[data-id="' + CSS.escape(id) + '"]'); }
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
  function fetchModel(m) {
    if (got.has(m.id)) return Promise.resolve(got.get(m.id));
    if (fetching) return fetching.id === m.id ? fetching.p : null;
    busyId = m.id; setBusy(m.id, 0);
    const p = models.get(m.id).catch(() => null).then(async r => {
      const fine = !!(r && r.ok) && await host.check(r.bytes).catch(() => false); /* a file that doesn't parse is never offered */
      fetching = null; busyId = null; setBusy(m.id, null);
      if (!r || !r.ok) { host.toast((r && r.error) || 'Couldn\'t add that model.', 5000, 'bad'); return null; }
      if (!fine) { host.toast('ShotRef couldn\'t read the file Poly Pizza sent for this model, so it wasn\'t added. Try another one.', 5000, 'bad'); return null; }
      const v = { bytes: r.bytes, model: r.model };
      got.set(m.id, v); while (got.size > 3) got.delete(got.keys().next().value);
      return v;
    });
    fetching = { id: m.id, p };
    return p;
  }
  const oneAtATime = () => host.toast('One model at a time: ' + ((shown.find(s => s.id === busyId) || {}).title || 'another one') + ' is still being added.');
  async function pick(m) {
    const stamp = host.stamp(); /* a download that ends after another project or take was opened adds nothing */
    const p = fetchModel(m); if (!p) { oneAtATime(); return; }
    const v = await p; if (v) host.add(v.bytes, v.model, null, stamp);
  }
  /* dragged onto the view: placed as soon as the model is here ('wait' until then); let go on the floor before that, and it lands there.
   * One download per drag: if it fails, the drag ends (false) rather than asking again on every move. */
  function dragAct(m) {
    let told = false, mine = null, failed = false, stamp = null; /* stamp: what was open when this drag's download began */
    const act = () => {
      const v = got.get(m.id); if (v) return host.add(v.bytes, v.model, undefined, stamp);
      if (failed) return false;
      if (!mine) {
        stamp = host.stamp(); mine = fetchModel(m);
        if (mine) mine.then(v => { if (!v) failed = true; });
        else if (!told) { told = true; oneAtATime(); }
      }
      return 'wait';
    };
    act.reset = () => { told = false; mine = null; failed = false; stamp = null; };
    act.late = at => {
      if (failed) return;
      const st = mine ? stamp : host.stamp(), p = mine || fetchModel(m);
      if (p) p.then(v => { if (v) host.add(v.bytes, v.model, at, st); });
    };
    return act;
  }

  function show() {
    open = true; el.hidden = false; host.onToggle(true);
    if (!grid.children.length && !status.textContent) run(true);
    setTimeout(() => input.focus(), 0);
  }
  function close() {
    if (!open) return;
    open = false; el.hidden = true; host.onToggle(false);
  }
  return { el, open: show, close, toggle: () => (open ? close() : show()), isOpen: () => open };
}

/* The "What do you want to do?" box under the picture and the Words tab on the right (Ali chose this layout 2026-12-18:
 * docs/mockups/ask-box/merge-2.png). The page side only: src/ask.js has the choices, main.js runs them on the scene.
 *
 *   const ui = createAskUI(host)  ->  { box, tabs, words, tick(), focus(), setTab(k), typed(), said(), film(t, on), asks(), offer(id), point(id), take(id) }
 *   asks, offer, point, take: a click in the scene as a second way to pick who or what (main.js, askAim)
 *   The box holds a sentence built one choice at a time (src/ask.js has the choices; direction C, docs/mockups/ask-box/round-2): the words so
 *   far, each a button back to that choice; a search field; the next choices as picture tiles. Once the sentence is complete the preview
 *   plays it, and a time strip (for what has a time), Cancel and Do it come up. Nothing changes before Do it.
 *   host: boxOn() (the feature is on and the box has room: not placing, recording, exporting...), tabsOn() (the Words | Settings tabs show),
 *         tab() / setTab(k) ('words' | 'settings', remembered), key() (changes when the scene, the selection or the shot changes),
 *         ctx() (what ask.js needs), at(ctx, picks), find(ctx, picks, text), subject() (the first pick: what is selected), pick(id) selects,
 *         lines() (the shot in words, below), doc() -> which project and take, names(ids, hot) shows names in the picture, preview(done | null) -> { lines, why, film, note } (what the shot would read like; plays it with
 *         the orange figure or in the camera picture; null clears it), play() pauses or plays it, icon(key) -> svg, pics(ids) -> { got: Map(id -> picture URL), wait (ms until the rest can be asked for, or 0) }, run(done) -> true when done, select(id, t), menu(el, items),
 *         lineMenu(line, part) -> items, retime(line, t0, t1), remove(line), escFree() (Escape belongs to something on top: a dialog, a menu, a drag), longer(seconds) -> true when the shot was made that long (at its end; nothing in it moves);
 *         preview's answer may carry longer (the length to offer beside a "no time" message) and boards [{ id, t0, t1, text }] (getting in and out, its own block on the strip)
 *   a line: { key, id, t0, t1, parts: [text | { text, menu }], times: { start, end } (which can be typed), del }
 *
 * Names come from the project: everything goes in as text (textContent), never as markup.
 */
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.filter(x => x != null && x !== false)); return e;
};
const t1 = t => String(Math.round(t * 10) / 10);

/* a row of tabs is one stop for Tab: the arrow keys, Home and End go from one to the next, and never on to the shot's frames. go(tab) opens it and puts the keyboard on it; list: up and down too */
export function tabKeys(bar, go, list = false) {
  bar.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return; const l = [...bar.querySelectorAll('[role=tab]')].filter(b => !b.hidden), i = l.indexOf(document.activeElement), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: l.length - 1, ...(list ? { ArrowDown: i + 1, ArrowUp: i - 1 } : {}) }[e.key];
    if (i < 0 || n === undefined) return; e.preventDefault(); e.stopPropagation(); go(l[(n + l.length) % l.length]);
  });
}

export function createAskUI(host) {
  let exact = true, picks = [], now = null, opts = [], shown = null, timer = null, hoverT = null, lastKey = '', readKey = '', subject = null, at = 0, all = false, drag = null, editing = null, wordsKey = '', doc = '', over = null, down = [-99, -99], looked = 0, cost = 0, sees = '', filmT = null, hold = null, held = null, rest = ''; /* rest: "... and waves", typed with the sentence that is being done now: the next one; hold: the sentence that waits for a click on the floor */
  const svg = (inner, cls) => { const s = el('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = '<svg viewBox="0 0 24 24">' + inner + '</svg>'; return s; }; /* (only ever our own drawings) */
  const input = el('input', { id: 'askIn', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Search', 'aria-label': 'Search what you can do', role: 'combobox', 'aria-expanded': 'true', 'aria-autocomplete': 'list', 'aria-controls': 'askOpts' });
  const find = el('label', { id: 'askFind' }, svg('<path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20"/>', 'ic'), input, el('kbd', { class: 'key', 'aria-hidden': 'true' }, '/'));
  const back = el('button', { type: 'button', id: 'askBack', class: 'icon', 'aria-label': 'Back', title: 'Back (Backspace)', onclick: e => { stepBack(); keep(e); } }, svg('<path d="M19 12H5M11 6l-6 6 6 6"/>', 'ic'));
  const badge = el('button', { type: 'button', id: 'askPlay', onclick: () => { host.play(); } });
  const doIt = el('button', { type: 'button', class: 'primary', 'data-role': 'ask-do', title: 'Do it (Enter)', onpointerenter: () => { if (shown === 'hover') look(); }, onclick: e => { go(); if (!e.detail) (moreActions.hidden ? input : moreActions).focus(); } }, 'Do it');
  const cancel = el('button', { type: 'button', class: 'ghost', 'data-role': 'ask-cancel', title: 'Nothing changes (Esc)', onclick: e => { restart(); if (!e.detail) (moreActions.hidden ? input : moreActions).focus(); } }, 'Cancel');
  const said = el('div', { id: 'askSaid' }), list = el('div', { id: 'askOpts', role: 'listbox', 'aria-label': 'What you can pick' }), lead = el('span', { class: 'lead', id: 'askSay', role: 'status' });
  const quick = el('div', { id: 'askQuick', role: 'group', 'aria-label': 'General' }); /* a narrow box: the general tools as small buttons by the search */
  const strip = el('div', { id: 'askStrip' }), left = el('div', { class: 'left' }), foot = el('div', { id: 'askFoot' }, left, cancel, doIt);
  /* when there is no time for the sentence: the shot gets longer at its end (what is in it keeps its times), and the sentence takes the time it then has room for */
  const longer = el('button', { type: 'button', class: 'pre longer', 'data-c': 'longer', 'data-role': 'ask-longer', title: 'The shot gets longer at its end. What is in it keeps its times.', onclick: e => { if (host.longer(+longer.dataset.s)) { if (now && now.when) set(now.when.base); else draw(false); } keep(e); } });
  let expanded = false, editingNumber = false, lastPair = '';
  const bar = el('div', { id: 'askSlim' });
  const moreActions = el('button', { type: 'button', id: 'askAll', 'aria-expanded': 'false', onclick: e => { expand(); if (!e.detail) input.focus(); } }, 'All actions');
  const editPath = el('button', { type: 'button', id: 'askEdit' }, 'Edit its path');
  const rows = el('div', { id: 'askRows' });
  const box = el('div', { id: 'askBox', class: 'ov', role: 'search', 'aria-label': 'What do you want to do?' }, el('div', { id: 'askRow' }, back, badge, said, bar, moreActions, editPath, quick, find), list, rows, strip, foot);
  const tabW = el('button', { type: 'button', role: 'tab', 'data-rt': 'words', onclick: () => setTab('words') }, 'Words'), tabS = el('button', { type: 'button', role: 'tab', 'data-rt': 'settings', onclick: () => setTab('settings') }, ''), tabScene = el('button', { type: 'button', role: 'tab', 'data-rt': 'scene', onclick: () => setTab('scene') }, 'Scene');
  const tabs = el('div', { id: 'rightTabs', class: 'tabs', role: 'tablist', 'aria-label': 'Right panel' }, tabW, tabS, tabScene), words = el('div', { id: 'words', role: 'tabpanel', 'aria-labelledby': 'rtWords' });
  for (const [b, id, panel] of [[tabW, 'rtWords', 'words'], [tabS, 'rtSettings', 'props'], [tabScene, 'rtScene', 'props']]) { b.id = id; b.setAttribute('aria-controls', panel); }
  host.props.setAttribute('role', 'tabpanel');
  tabKeys(tabs, b => { setTab(b.dataset.rt); b.focus(); });

  function setTab(k) { host.setTab(k); lastKey = ''; tick(); }
  const typed = () => input.value.trim(), keep = e => { if (!e || !e.detail) (find.hidden ? doIt : input).focus(); }; /* the keyboard stays in the box; after a click the keys go back to the scene (Space plays) */

  /* ---- the box: the sentence so far, and what can come next ---- */
  function expand() { if (!expanded) { expanded = true; draw(false); } }
  function set(p, then = '', open = true) { expanded = open; if (drag) drag(); rest = then; picks = p; input.value = ''; all = false; at = 0; draw(false); }
  function restart() { set(subject || [], '', false); host.finish(); }
  function fold() { if (expanded && !now?.done && !hold && !drag && !aims?.asks) restart(); }
  function slim(ctx) {
    const closed = !expanded && !typed() && !now.done && ctx.items.length && !now.none;
    box.classList.toggle('folded', !!closed);
    bar.hidden = moreActions.hidden = !closed;
    input.setAttribute('aria-expanded', String(!closed));
    if (!closed) return;
    const name = now.tokens[0]?.text, fav = ['walk', 'sit', 'talk', 'face', 'wave'];
    let actions = name && picks[0][0] === '#' && ctx.items.find(x => '#' + x.id === picks[0])?.person
      ? fav.map(k => opts.find(o => o.picks[1] === (k === 'sit' && opts[0].picks[1] === 'stand' ? 'stand' : k))).filter(Boolean) /* (somebody who sits: Stand up, not Sit) */
      : opts.filter(o => !o.off && !o.del && !o.tool).slice(0, name ? 5 : 3);
    if (!name) actions.push(...opts.filter(o => o.tool));
    bar.classList.toggle('root', !name);
    bar.classList.toggle('person', !!(name && picks[0][0] === '#' && ctx.items.find(x => '#' + x.id === picks[0])?.person));
    const short = { 'Frame someone…': 'Frame', 'Point of view…': 'POV', 'Talk to each other': 'Talk', 'Someone walks here…': 'Walk here' };
    bar.replaceChildren(...(name ? [el('button', { type: 'button', class: 'who', 'data-c': 'bar', title: name, onclick: () => set([]) }, name)] : []),
      ...actions.map(o => el('button', { type: 'button', 'data-c': 'bar:' + o.picks.join('|'), title: o.label, 'aria-label': o.label, class: o.tool ? 'tool' : '', onclick: e => choose(o, e) },
        svg(host.icon(o.icon), 'ic'), el('span', {}, short[o.label] || o.label.replace(/…$/, '')))));
    fitSlim();
  }
  /* every action shown has its word: without the icons when only that makes them all fit, else as many as fit, without the icons when that shows more of them (the rest is behind All actions) */
  function fitSlim() {
    if (bar.hidden || !bar.clientWidth) return;
    const l = [...bar.children].filter(b => !b.classList.contains('who')), over = () => bar.scrollWidth > bar.clientWidth;
    for (const b of l) b.hidden = false; bar.classList.remove('words'); if (!over()) return;
    bar.classList.add('words'); if (!over()) return; bar.classList.remove('words');
    if (bar.classList.contains('root')) { const tools = l.filter(b => b.classList.contains('tool')), things = l.filter(b => !b.classList.contains('tool')); l.length = 0; l.push(...[things[0], tools[0], things[1], tools[1], things[2], ...tools.slice(2)].filter(Boolean)); } /* (nothing selected: Camera and Add stay longer than the third thing) */
    const some = words => { bar.classList.toggle('words', words); for (const b of l) b.hidden = false; let n = l.length; while (n > 1 && over()) l[--n].hidden = true; return n; }, n = some(false);
    if (some(true) <= n) some(false);
  }
  new ResizeObserver(fitSlim).observe(bar);
  input.addEventListener('focus', expand);
  function stepBack() { if (now && now.when && now.when.back) { set(now.when.back, rest); return; } /* the seat and its time go with the vehicle */ set((now && now.when && picks.length > now.when.base.length ? now.when.base : picks).slice(0, -1), rest); } /* a time that was set goes with the thing it belongs to */
  /* reads the scene again and shows the sentence, its preview and the choices that exist now */
  let more = '', hint = ''; /* more: what is left of the words being typed, hint: how the box says so */
  function draw(soon = true) {
    clearTimeout(hoverT); over = null; const back2 = hold2();
    const ctx = host.ctx(), q = typed(); readKey = host.key();
    now = host.at(ctx, picks); picks = now.picks; aims = targets(ctx);
    const f = q ? host.find(ctx, picks, q) : null; opts = f && f.options.length ? f.options : now.options;
    if (!q && now.done) { const is = JSON.stringify(now.done.steps); if (!opts.some(o => o.sel)) opts = opts.map(o => { const d2 = o.off || o.now ? null : host.at(ctx, o.picks).done; return d2 && JSON.stringify(d2.steps) === is ? { ...o, sel: true } : o; }); } /* what happens if nothing more is picked is marked as picked */
    const quote = s => '\u201c' + (s.length > 24 ? s.slice(0, 24) + '\u2026' : s) + '\u201d', d = !q && now.done;
    more = f && f.rest ? f.rest : ''; hint = more ? 'First this. Then: ' + quote(more) : rest && !q ? 'Then: ' + quote(rest) : '';
    say(f && !f.exact ? 'Nothing here matches ' + quote(f.miss.length ? f.miss.join(' ') : q) + (f.options.length ? '. The closest:' : '') : f ? hint : now.none || [d && now.when ? '' : asked(), hint].filter(Boolean).join(' '), !!(f && !f.exact) || (!!now.none && !f));
    exact = !f || f.exact; if (!exact) at = Math.min(at, opts.length - 1); else at = Math.max(0, Math.min(at, opts.length - 1)); /* not what was typed: Enter takes nothing until the arrows pick one */
    const edit = !q && picks.length === 1 && picks[0] === 'camera' && opts.find(o => o.picks[1] === 'editpath');
    editPath.hidden = !edit;
    if (edit) { opts = opts.filter(o => o !== edit); editPath.onclick = e => choose(edit, e); }
    slim(ctx);
    paint(!!f && f.options.length > 0); back2();
    clearTimeout(timer); if (drag) timer = setTimeout(look, Math.max(0, looked + Math.max(50, cost * 3) - performance.now())); else if (soon) timer = setTimeout(look, 130); else look(); /* the preview waits for a pause in the typing, and follows a drag as fast as the scene allows */
  }
  const asked = () => now.lead + (now.lead && aims && aims.asks && aims.things ? ' Or click it in the scene.' : '');
  /* ---- the scene is a second way to pick: while the sentence asks who or what, a click on that very thing does what its tile does, also when the
     tile waits behind More. Once one is picked, a click on another changes it, until Do it ---- */
  let aims = null, aimed = null; /* aims: { asks (the sentence waits for it), things (there is more to click than the camera), of: Map(id or 'camera' -> its choice) } or null; aimed: the one under the pointer there */
  const aimOf = o => { const k = o.picks[o.picks.length - 1]; return k === 'camera' ? k : k[0] === '#' ? k.slice(1) : null; };
  function targets(ctx) {
    if (!picks.length) return null; const of = l => new Map(l.filter(o => o.picks.length > 1 && aimOf(o)).map(o => [aimOf(o), o])); /* (a locked one's choices are the first row again: a click there selects, as ever) */
    let m = of(now.options); if (!m.size && now.done) { let i = picks.length - 1; while (i > 0 && picks[i] !== 'camera' && picks[i][0] !== '#') i--; if (i > 0) m = of(host.at(ctx, picks.slice(0, i)).options); }
    return m.size ? { asks: !now.done, things: [...m.keys()].some(k => k !== 'camera'), of: m } : null;
  }
  function point(id) { if (id === aimed) return; aimed = id; const o = id && aims ? aims.of.get(id) : null; btns().forEach((b, i) => b.classList.toggle('aim', !!o && opts[i] && String(opts[i].picks) === String(o.picks))); names(o); if (list.hidden) host.names([], o ? id : null); }
  function take(id) {
    if (host.key() !== readKey) draw(false); const o = aims && aims.of.get(id); if (!o || o.off || drag) return false;
    const q = typed() ? opts.find(x => !x.off && x.picks && o.picks.every((k, i) => k === x.picks[i])) : null; /* typed "table from 1 to 3 s and wave", then clicked: what was typed about it counts */
    if (typed() || !o.picks.every((k, i) => k === picks[i])) set((q || o).picks, typed() ? more : rest); return true; /* (a second click on the same one changes nothing: a time that was set stays) */
  }
  function say(s, strong) { lead.textContent = s; lead.classList.toggle('strong', !!strong); }
  const real = d => d && d.steps && !d.steps.some(x => x.op === 'app' || x.op === 'path');
  function look(play) {
    clearTimeout(timer); clearTimeout(hoverT); if (!now || !host.boxOn()) return; if (host.key() !== readKey) { draw(false); return; } /* the scene moved on while this waited */
    const from = performance.now(); shown = !typed() && real(now.done) ? host.preview(now.done, drag && now.when ? { at: times()[drag.which] } : { play: play === true }) : host.preview(null); looked = performance.now(); cost = looked - from; sees = shown && !shown.later ? JSON.stringify(now.done.steps) : '';
    if (shown && shown.later) { shown = null; timer = setTimeout(look, 150); } /* something in the scene is being moved */
    doIt.disabled = !!(shown && shown.why); if (shown && shown.why) say(shown.why, true); else if (lead.classList.contains('strong') && !typed() && !now.none) say([now.when ? '' : asked(), hint].filter(Boolean).join(' ')); if (shown && shown.note && !shown.why) say(shown.note, true);
    if (shown && shown.longer && !drag) { longer.dataset.s = shown.longer; longer.textContent = 'Make the shot ' + shown.longer + ' s'; if (left.firstChild !== longer) left.prepend(longer); } else longer.remove();
    playing(!!(shown && shown.film), !!(shown && shown.on) || !!drag); paintStrip(); paintWords(true);
  }
  /* pointing at a choice that would finish the sentence shows it before it is picked */
  function hover(o) {
    clearTimeout(hoverT); if (drag) return;
    hoverT = setTimeout(() => {
      if (!host.boxOn()) return; names(o); if (!o && aimed) { const k = aimed; aimed = null; point(k); } /* (the pointer went from a tile to a thing in the scene) */
      const d = o && !o.now && !o.off && o.picks && host.key() === readKey ? host.at(host.ctx(), o.picks).done : null;
      if (real(d)) { host.preview(d, { hover: true }); shown = 'hover'; } else if (shown === 'hover') look(); /* a choice with nothing to show yet: back to the sentence's own */
    }, o ? 140 : 60);
  }
  /* the things on offer carry their name in the picture (which chair is Chair 1?), the one pointed at a brighter one */
  const idOf = o => { const k = o && o.picks && o.picks[o.picks.length - 1]; return k && k[0] === '#' ? k.slice(1) : null; };
  function names(hot) { const on = !list.hidden && host.boxOn() && picks.length > 0; host.names(on ? btns().map((b, i) => (b.hidden ? null : idOf(opts[i]))).filter(Boolean) : [], list.hidden ? null : idOf(hot)); }
  function choose(o, e) {
    if (!o || o.off) return;
    if (host.key() !== readKey) { draw(false); return; } /* the scene changed since these were listed: show what there is now first */
    if (o.now) { picks = o.picks; input.value = ''; now = host.at(host.ctx(), picks); go(); return; }
    const who = o.picks[0]; if (o.picks.length === 1 && who[0] === '#' && who !== (subject || [])[0]) { host.pick(who.slice(1)); subject = host.subject(); readKey = host.key(); } /* picking somebody here selects them, like a click on them; a longer sentence about them leaves the selection alone */
    set(o.picks, typed() ? more : rest); keep(e);
  }
  function go() {
    if (!now || !now.done || doIt.disabled) return;
    if (host.key() !== readKey) { draw(false); return; }
    const d = now.done; if (shown === 'hover' || (real(d) && sees !== JSON.stringify(d.steps))) { look(); return; } /* something else is on the screen, or a time typed this moment: first show what this would do */
    shown = null; clearTimeout(timer); clearTimeout(hoverT); hold = d.steps[0].op === 'path' ? picks.slice(0, -1) : null; held = null;
    const who = picks[0], then = hold ? '' : rest;
    if (host.run(d)) { /* the next sentence starts with the one this was about, and with what was typed after it (which waits while a spot is clicked) */
      if (!hold && who && who[0] === '#' && !d.steps.some(x => x.op === 'remove' || x.op === 'set' || x.op === 'add')) host.pick(who.slice(1)); subject = null; picks = []; if (!hold) rest = ''; expanded = !!then; input.value = then; if (!then && !hold) host.finish(); lastKey = ''; tick(); if (then) input.focus();
    } else draw(false);
  }

  function paint(search) {
    const d = now.done && !typed(), when = d && now.when;
    said.replaceChildren(...now.tokens.map((k, i) => el('button', { type: 'button', class: 'tok', 'data-c': 'tok:' + i, title: k.text.length > 18 ? 'Change ' + k.text : 'Change this', onclick: e => { set(k.to || picks.slice(0, k.i), rest); keep(e); } }, k.text)), lead);
    box.classList.toggle('typing', !!typed()); list.classList.toggle('found', search); back.hidden = !picks.length && !typed(); find.hidden = !!d; if (when) { quick.hidden = true; box.classList.remove('slim'); } badge.hidden = !d; if (!d) playing(false); foot.hidden = !d; doIt.disabled = false;
    const form = !typed() && now.rows;
    rows.hidden = !form; rows.replaceChildren();
    if (form) for (const [label, choices] of form) {
      rows.append(el('div', { role: 'group', 'aria-label': label }, el('span', {}, label), ...choices.map(([text, to, on, spot, id]) =>
        el('button', { type: 'button', title: text, 'data-c': label + '|' + id, 'aria-pressed': String(!!on), onclick: () => {
          if (spot) { hold = to; held = picks; host.run({ steps: [{ op: 'path', id: spot, t0: 0, enter: true }] }); return; }
          set(to);
        } }, text))));
    }
    list.hidden = !!when || !!form; strip.hidden = !when;
    if (box.classList.contains('folded')) { if (list.firstChild) list.replaceChildren(); tools = null; grid = list; } /* (nobody sees the tiles: they are made when it opens) */
    else if (!when && !form) paintTiles(search); else if (form) { list.replaceChildren(); quick.hidden = true; }
    paintLeft(when ? whenRow() : d && now.num ? [numField(now.num.t, 'seconds long', v => set([...now.num.base, 's:' + v]))] : d && !form ? [el('span', { class: 'still' }, 'Nothing changes until you click Do it.')] : []);
    if (when) paintStrip(); aimed = null; names(null);
  }
  /* what is painted again: every button made again has a name of its own (data-c: a choice's is its id, two can have the same words). Afterwards the same one has the keyboard again, and the same
     list is where it was scrolled. (A number that is being typed is never made again: paintLeft. The strip's handles: paintStrip) */
  let painted = '';
  function hold2() {
    const e = document.activeElement, id = e && e.dataset && e.dataset.c && box.contains(e) && e.matches(':focus-visible') ? e.dataset.c : null, y = [rows.scrollTop, list.scrollTop, grid.scrollTop];
    return () => {
      const form = !typed() && now.rows, sig = [form ? 'rows' : '', form ? picks.slice(0, 2) : picks, typed(), all].join('|'), same = sig === painted; painted = sig;
      const b = id && document.activeElement !== e && [...box.querySelectorAll('[data-c]')].find(b => b.dataset.c === id && !b.hidden && b.offsetParent); if (b) b.focus({ preventScroll: same });
      if (same) { rows.scrollTop = y[0]; list.scrollTop = y[1]; if (grid !== list) grid.scrollTop = y[2]; }
    };
  }
  /* the times and what stands before them. The number that has the keyboard stays the very same field, whatever is painted again round it (a digit was typed, the playhead moved), so what is half typed in it stays */
  const timesOf = () => String((now.when || now.num || {}).base);
  function paintLeft(row) {
    const i = document.activeElement, last = row[row.length - 1], kept = longer.parentNode === left && now.when ? [longer] : [];
    if (!i || !i.sync || !left.contains(i) || i.of !== timesOf() || !last || !last.querySelector('input')) { left.replaceChildren(...kept, ...row); return; }
    const prev = i.closest('.span') || i.closest('.num'), a = [...prev.querySelectorAll('input')], b = [...last.querySelectorAll('input')];
    i.reconcile = a.length !== b.length; if (i.reconcile) return; /* (a time can turn a walk into sitting from the start, or back: the other field comes or goes once the whole number is typed) */
    a.forEach((x, j) => { if (x === i) i.sync(b[j]); else x.replaceWith(b[j]); });
    for (const x of [...left.children]) if (x !== prev && !kept.includes(x)) x.remove(); prev.before(...row.slice(0, -1));
  }
  /* the badge says it is only a preview; while something moves in it, it is also its pause and play button */
  function playing(film, on = true) {
    const fast = film && shown && shown.fast > 1.05 ? ' ' + t1(shown.fast) + '\u00d7' : ''; badge.disabled = !film; const s = 'Preview' + (film ? (on ? ' on' : ' off') : '') + fast; if (badge.dataset.s === s) return; badge.dataset.s = s;
    badge.replaceChildren(...(film ? [svg(on ? '<path d="M8.5 5v14M15.5 5v14"/>' : '<path class="fl" d="M7 4.5l12 7.5-12 7.5z"/>', 'ic')] : []), 'Preview' + fast); /* (a long move is shown faster than it is) */
    if (film) { badge.title = on ? 'Pause the preview' : 'Play the preview'; badge.setAttribute('aria-label', badge.title); } else { badge.removeAttribute('title'); badge.removeAttribute('aria-label'); }
  }
  function tile(o, i, search) {
    const b = el('button', { type: 'button', role: 'option', id: 'askO' + i, 'data-c': (o.picks || []).join('|'), class: 'opt' + (o.sel ? ' sel' : '') + (o.off ? ' off' : '') + (o.del ? ' del' : ''), 'aria-selected': String(search ? i === at : !!o.sel), 'aria-disabled': o.off ? 'true' : null, title: o.label.length > (o.pic ? 12 : 18) || (o.off && o.label.length > 9) ? o.label : null, onclick: e => choose(o, e) },
      o.hex ? el('i', { class: 'dot', style: 'background:' + o.hex }) : o.big ? el('b', { class: 'big' }, o.big) : svg(host.icon(o.icon), 'pic'), el('span', { class: 'cap' }, o.label), o.off ? el('span', { class: 'why' }, o.off) : null);
    return pointed(b, o);
  }
  function pointed(b, o) {
    b.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && over !== b && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) { over = b; hover(o); } }); /* (a tile that lands under a still pointer is not being pointed at) */ b.addEventListener('pointerleave', () => { if (over === b) { over = null; hover(null); } }); return b;
  }
  /* the first choice of all comes in two groups: what is in the scene, and the general tools, which keep their place at the end of the row however full the scene is */
  let grid = list, tools = null;
  function paintTiles(search) {
    const t = opts.map((o, i) => tile(o, i, search)), n = typed() ? -1 : opts.findIndex(o => o.tool); tools = null; grid = list; quick.replaceChildren();
    if (n > 0) {
      grid = el('div', { class: 'things', role: 'group', 'aria-label': 'In the scene' }, ...t.slice(0, n)); tools = el('div', { class: 'tools', role: 'group', 'aria-label': 'General' }, ...t.slice(n));
      quick.replaceChildren(...opts.slice(n).map(o => pointed(el('button', { type: 'button', class: 'icon', 'data-c': 'quick:' + o.picks.join('|'), title: o.label, 'aria-label': o.label, onclick: e => choose(o, e) }, svg(host.icon(o.icon), 'ic')), o)));
    }
    list.classList.toggle('two', n > 0); list.replaceChildren(...(n > 0 ? [grid, tools] : t)); list.scrollTop = 0; mark(search); fit(); pics();
  }
  /* a tile that stands for a thing in the scene shows that very thing, in its own shape and colours; its drawing stays until the picture is there (a
     model still being read), or where none can be made. Only for the tiles that show, a few at a time */
  let picTimer = null;
  function pics() {
    clearTimeout(picTimer); if (list.hidden || !list.offsetParent) return;
    const own = (b, url) => { const old = b.querySelector('.pic'); if (!url || !old) return; const i = el('img', { alt: '', draggable: 'false' }); i.decoding = 'sync'; i.src = url; old.replaceChildren(i); old.classList.add('own'); };
    const sets = btns().map((b, i) => [b, opts[i].pic]).filter(([b, k]) => k && !b.hidden && !b.querySelector('img')); /* a ready-made scene: through its own shot camera, one picture at a time */
    if (sets.length) { const { got, wait } = host.scenePics(sets.map(x => x[1])); for (const [b, k] of sets) own(b, got.get(k)); if (wait) picTimer = setTimeout(pics, wait); if (wait) return; }
    const want = btns().map((b, i) => [b, idOf(opts[i])]).filter(([b, id]) => id && !b.hidden && !b.querySelector('img')); if (!want.length) return;
    const y0 = grid.scrollTop, y1 = y0 + grid.clientHeight, off = b => { const y = b.offsetTop - grid.offsetTop; return y + b.offsetHeight < y0 || y > y1 ? 1 : 0; }; want.sort((a, b) => off(a[0]) - off(b[0])); /* what is scrolled into view first */
    const { got, wait } = host.pics([...new Set(want.map(w => w[1]))]);
    for (const [b, id] of want) own(b, got.get(id));
    if (wait) picTimer = setTimeout(pics, wait);
  }
  const btns = () => [...list.querySelectorAll('.opt')];
  function mark(on = !!typed()) { btns().forEach((b, i) => { b.classList.toggle('at', on && i === at); if (on) b.setAttribute('aria-selected', String(i === at)); }); if (on && at >= 0 && opts.length) input.setAttribute('aria-activedescendant', 'askO' + at); else input.removeAttribute('aria-activedescendant'); }
  const SLIM = 560, columns = () => getComputedStyle(grid).gridTemplateColumns.split(' ').length; /* narrower than this, the tools would leave room for three things or fewer */
  /* one row of tiles; the rest wait behind More */
  function fit() {
    for (const x of list.querySelectorAll('.more')) x.remove(); const b = [...grid.querySelectorAll('.opt')]; b.forEach(x => { x.hidden = false; }); const scenes = !typed() && opts.length > 0 && opts.every(o => o.pic); list.classList.toggle('scenes', scenes); list.classList.toggle('all', all || scenes);
    const slim = !!tools && !!list.offsetParent && list.clientWidth < SLIM; quick.hidden = !slim; if (tools) tools.hidden = slim; box.classList.toggle('slim', slim);
    if (all || scenes || !b.length || !list.offsetParent) return;
    const cols = columns(); if (b.length <= cols) return;
    b.slice(cols - 1).forEach(x => { x.hidden = true; });
    grid.append(el('button', { type: 'button', class: 'more', 'data-c': 'more', onclick: e => { all = true; fit(); pics(); names(null); const x = b[cols - 1]; if (x && !e.detail) x.focus(); } }, svg(host.icon('more'), 'pic'), el('span', { class: 'cap' }, b.length - cols + 1 + ' more')));
  }

  /* ---- when: the shot as a strip, with what they do in it; the new part is orange and its start (and a walk's end) can be dragged ---- */
  const times = () => { const s = now.done.steps.find(x => ['walk', 'sit', 'pose'].includes(x.op)), go = s.go != null ? s.go : s.leave; return s.op === 'sit' && go != null ? { id: s.id, a: go, b: s.t, sit: (/ gets (in|on) /.exec(now.done.say) || [])[1] ? 'gets ' + / gets (in|on) /.exec(now.done.say)[1] : 'sits' } : { id: s.id, a: s.t0 != null ? s.t0 : s.t || 0, b: s.t1 != null ? s.t1 : null }; }; /* sit: they walk there first, a is when they leave and b when they sit */
  function setWhen(a, b, soon) { const c = v => Math.round(Math.max(0, Math.min(now.when.end, v)) * 100) / 100; picks = [...now.when.base, 't:' + c(a) + (b != null ? '-' + c(b) : '')]; draw(editingNumber ? false : soon); }
  function numField(v, unit, fn, label = unit, before = '') {
    const i = el('input', { type: 'number', min: 0, step: 0.5, value: t1(v), 'aria-label': label }); let was = i.value, typing = false; i.of = timesOf(); i.setTime = fn; /* (worked out from the other time as it was before the typing: "1" on the way to "12" moves nothing for good) */
    /* painted again while it has the keyboard: o is the field that would have come in its place. Not typed in: it says what o says */
    i.sync = o => { if (!typing) { if (i.value !== o.value) i.value = o.value; was = i.value; } if (!typing || (now.when && picks.length === now.when.base.length)) i.setTime = o.setTime; };
    i.addEventListener('focus', () => { typing = false; /* typing starts here: from the times as they are now */
      const row = now && now.when && i.closest('#askFoot') ? whenRow() : [], l = row.length ? [...row[row.length - 1].querySelectorAll('input')] : [], own = [...(i.closest('.span') || i.closest('.num')).querySelectorAll('input')]; if (l.length && l.length === own.length) i.setTime = l[own.indexOf(i)].setTime;
    });
    const done = () => { if (i.value !== '' && i.value !== was && isFinite(+i.value)) { was = i.value; i.setTime(+i.value); } };
    i.addEventListener('input', () => { typing = true; if (!now.when || !i.value || !Number.isFinite(+i.value)) return; editingNumber = true; try { done(); } finally { editingNumber = false; } });
    i.addEventListener('blur', () => { typing = false; if (i.isConnected && now.when && i.reconcile) left.replaceChildren(...whenRow()); });
    i.addEventListener('change', done); i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(); doIt.focus(); } else if (e.key === 'Escape') { e.preventDefault(); doIt.focus(); } }); return el('label', { class: 'num' }, before || null, i, unit);
  }
  const cap = s => s[0].toUpperCase() + s.slice(1); let crewAll = null; /* the vehicle whose drivers are all shown */
  function whenRow() {
    const w = times(), own = picks.length > now.when.base.length && w.b != null, at0 = o => { const m = /^t:([\d.]+)/.exec(o.picks[o.picks.length - 1]); return m ? +m[1] : null; }, on = opts.some(o => o.sel) ? null : opts.find(o => at0(o) != null && Math.abs(at0(o) - w.a) < 0.03);
    const start = o => { const t = at0(o); if (!own || t == null || t + 0.3 > now.when.end) set(o.picks, rest); else setWhen(t, Math.min(now.when.end, t + w.b - w.a)); }; /* another start keeps the length they gave it */
    const base = now.when.base.slice(0, 2).join(); if (crewAll !== base) crewAll = null; /* (all the drivers stay open for this vehicle's sentence only) */
    const row = (l, name, group, off) => {
      if (!l) return []; const few = l.length > 6 && !crewAll ? l.filter((o, i) => i < 4 || o.sel || i === l.length - 1) : l, one = o => el('button', { type: 'button', class: 'pre' + (o.sel ? ' sel' : ''), disabled: !!o.off, title: o.off ? off || o.off : null, 'aria-pressed': String(!!o.sel), onclick: e => { set(o.picks, rest); if (!e.detail) doIt.focus(); } }, o.label), n = l.length - few.length;
      const more = n ? el('button', { type: 'button', class: 'pre', 'aria-expanded': 'false', onclick: () => { crewAll = base; left.replaceChildren(...whenRow()); const b = left.querySelectorAll('.seats .pre')[4]; if (b) b.focus(); } }, n + ' more') : null;
      return [el('span', { class: 'seats', role: 'group', 'aria-label': group }, el('span', { class: 'num' }, name), ...few.map(one), more), el('i', { class: 'brk' })];
    };
    const seats = [...row(now.seats, 'Seat', 'Which seat', 'Somebody sits there'), ...row(now.crew, 'Driver', 'Who drives')];
    return [...seats, ...opts.map(o => { const is = o.sel || o === on; return el('button', { type: 'button', class: 'pre' + (is ? ' sel' : ''), 'data-c': 'start:' + o.label.split(',')[0], 'aria-pressed': String(!!is), onclick: e => { start(o); if (!e.detail) doIt.focus(); } }, o.label); }),
      w.b != null ? el('span', { class: 'span' }, numField(w.a, w.sit ? w.sit + ' at' : 'to', v => setWhen(v, w.sit && (!own || v > w.b - 0.5) ? v + w.b - w.a : Math.max(v + 0.2, w.b)), w.sit ? 'Leaves at, seconds' : 'Starts at, seconds', w.sit ? 'Leaves at' : ''), numField(w.b, 's', v => setWhen(w.sit && !own ? v : Math.min(w.a, v - 0.2), w.sit && !own ? null : v), w.sit ? cap(w.sit) + ' at, seconds' : 'Ends at, seconds')) : numField(w.a, 's', v => setWhen(v, null), 'Starts at, seconds')];
  }
  /* a line's words; in a seat without who they look at, so taking up a talk there never reads as if they got up and sat down again */
  const wordsOf = l => { const s = l.parts.map(p => p.text || p).join(''); return l.hold ? s.replace(/, looking at .*$/, '') : s; };
  function paintStrip() {
    if (strip.hidden || !now || !now.when || !now.done) return;
    const w = times(), end = now.when.end, pct = t => Math.max(0, Math.min(100, t / end * 100)) + '%', key = l => l.id + '|' + l.t0 + '|' + l.t1 + '|' + wordsOf(l);
    const lines = shown && shown.lines, txt = wordsOf, old = host.lines(), was = new Set(old.map(key)), had = new Set(old.map(l => l.id + txt(l))), fresh = l => !was.has(key(l)) && (Math.abs(l.t0 - w.a) < 0.05 || !had.has(l.id + txt(l))), /* something she did already, only cut short, is not new */ mineOf = id => (lines ? lines.filter(l => l.id === id) : []);
    const ids = [...new Set(now.done.steps.filter(x => ['walk', 'sit', 'pose'].includes(x.op)).map(x => x.id))], two = ids.length > 1; /* two people at once: a row each, with their names */
    /* getting into or out of a vehicle takes its own time: its own block, cut out of the start of the line it belongs to */
    const steps = ((shown && shown.boards) || []).filter(b => b.t1 - b.t0 > 0.05), stepOf = l => steps.find(b => b.id === l.id && Math.abs(b.t0 - l.t0) < 0.07 && b.t1 < l.t1 - 0.05), blk = (t0, t1, s, on) => el('span', { class: 'blk' + (on ? ' new' : ''), style: `left:${pct(t0)};width:calc(${pct(t1)} - ${pct(t0)} - 1px)`, title: s }, el('span', {}, s[0] ? cap(fits(s, t0, t1)) : ''));
    const fits = (s, t0, t1) => ((t1 - t0) / end * strip.clientWidth < s.length * 7 + 16 ? (/^(?:sits at the wheel of|drives) /.test(s) ? 'driver' : now.seats && /^(?:sits|rides) in /.test(s) ? 'passenger' : s) : s); /* a short stretch says only which seat; pointing at it says it all */
    /* what they do in a seat lies over the seat's own time: the seat ends where that starts; from the same moment on, one block says both ("sits on Chair 1, waves") */
    const said = l => l.parts.slice(1).map(p => p.text || p).join('').trim(), over = (mine, l) => (l.hold ? mine.filter(q => q !== l && !q.hold && q.t0 > l.t0 - 0.07 && q.t0 < l.t1 - 0.05) : []), same = (a, b) => Math.abs(a.t0 - b.t0) < 0.07;
    const lane = (mine, row) => mine.flatMap(l => {
      const on = over(mine, l), seat = l.hold ? null : mine.find(q => q !== l && over(mine, q).includes(l) && same(q, l)); if (on.some(q => same(q, l))) return []; const s = seat ? said(seat) + ', ' + said(l).replace(/, still [^,]*$/, '') : said(l), b = stepOf(l), isNew = fresh(l) || (!!seat && fresh(seat));
      return [...(b ? [blk(b.t0, b.t1, b.text, isNew)] : []), blk(b ? b.t1 : l.t0, on.length ? Math.min(...on.map(q => q.t0)) : !isNew && l.t0 < w.a && mine.some(q => q.t0 === w.a && fresh(q)) ? Math.min(l.t1, w.a) : l.t1, s, isNew)];
    }).map((b, i) => { if (two) { const n = wordsOf({ parts: mine[0].parts.slice(0, 1) }); b.classList.add('row' + row); b.title = n + ' ' + b.title; if (!i) { const x = b.firstChild.textContent; b.firstChild.textContent = n + ' ' + x.slice(0, 1).toLowerCase() + x.slice(1); } } return b; }), blocks = ids.slice(0, 2).flatMap((id, i) => lane(mineOf(id), i));
    const grip = (t, which, label) => { const g = el('button', { type: 'button', class: 'grip', role: 'slider', 'data-g': which, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': end, 'aria-valuenow': t1(t), 'aria-valuetext': t1(t) + ' seconds', style: 'left:' + pct(t) }, el('span', {}, t1(t) + ' s')); g.addEventListener('pointerdown', e => grab(e, which)); g.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); nudge(which, d * (e.shiftKey ? 1 : 0.1)); }); return g; };
    const grips = [...(w.b != null ? [grip(w.b, 'b', w.sit ? cap(w.sit) + ' at' : 'Ends at')] : []), grip(w.a, 'a', w.sit ? 'Leaves at' : 'Starts at')], foc = document.activeElement && document.activeElement.dataset && strip.contains(document.activeElement) && document.activeElement.dataset.g;
    const wide = Math.max(1, strip.clientWidth - 16), gap = w.b != null ? (w.b - w.a) / end * wide : 999, one = gap < 64; /* close together: one label for both, and each handle beside its own time instead of over the other */
    if (gap < 24) grips.forEach(g => g.classList.add(g.dataset.g === 'a' ? 'lt' : 'rt'));
    if (one) grips.forEach(g => g.classList.add('mute'));
    const both = one ? el('span', { class: 'both', style: 'left:clamp(48px,' + pct((w.a + w.b) / 2) + ',calc(100% - 48px))' }, t1(w.a) + ' to ' + t1(w.b) + ' s') : null;
    const near = t => [w.a, w.b].some(x => x != null && Math.abs(x - t) / end * wide < (one ? 100 : 52)); /* a handle's own label takes the place of the end's */
    strip.replaceChildren(el('span', { class: 'lim', hidden: near(0) || null }, '0 s'), el('span', { class: 'lim end', hidden: near(end) || null }, t1(end) + ' s'), el('div', { class: 'askbar' + (two ? ' two' : '') }, ...blocks, el('i', { class: 'now' }), both, ...grips));
    if (foc) { const g = strip.querySelector(`[data-g=${foc}]`); if (g) g.focus(); }
    if (shown && shown.film && filmT != null) cursor(filmT);
  }
  function nudge(which, d) { const w = times(); move(which, (which === 'a' ? w.a : w.b) + d, w, false); }
  function move(which, t, w, soon) {
    const end = now.when.end; t = Math.round(t * 10) / 10;
    if (w.b == null) setWhen(Math.max(0, Math.min(end - 0.2, t)), null, soon); else if (which === 'a') setWhen(Math.max(0, Math.min(w.b - 0.3, t)), w.b, soon); else setWhen(w.a, Math.max(w.a + 0.3, Math.min(end, t)), soon);
  }
  function grab(e, which) {
    if (e.button) return; e.preventDefault(); const r = strip.querySelector('.askbar').getBoundingClientRect(), w = times(), end = now.when.end, stops = now.when.stops;
    const mine = now.when.base.join();
    const go2 = ev => { if (ev.pointerId !== e.pointerId) return; if (!now || !now.when || now.when.base.join() !== mine) { stop(); return; } let t = (ev.clientX - r.left) / r.width * end; const s = stops.find(x => Math.abs(x - t) / end * r.width < 7); if (s != null) t = s; move(which, t, w, true); }; /* it catches on the end of the walk, the middle and the playhead */
    const stop = () => { removeEventListener('pointermove', go2); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('blur', up); drag = null; box.classList.remove('drag'); }, up = ev => { if (ev.pointerId != null && ev.pointerId !== e.pointerId) return; stop(); clearTimeout(timer); draw(true); look(true); };
    stop.which = which; drag = stop; box.classList.add('drag'); addEventListener('pointermove', go2); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('blur', up); /* cancelled, another selection or a lost window: the drag ends with its sentence */
  }
  /* the preview plays: the line on the strip goes along with it */
  function film(t, on) { filmT = t; if (shown && shown.film) playing(true, on || !!drag); cursor(t); }
  function cursor(t) { const n = strip.hidden ? null : strip.querySelector('.now'); if (n && now && now.when) { n.style.left = Math.max(0, Math.min(100, t / now.when.end * 100)) + '%'; n.classList.add('on'); } }

  input.addEventListener('input', () => { all = false; at = -1; draw(); });
  input.addEventListener('keydown', e => {
    e.stopPropagation(); const n = opts.length;
    if (e.key === 'Enter') { e.preventDefault(); if (e.isComposing) return; if (typed() && n) { if (host.key() !== readKey) draw(false); else choose(opts[at]); } }
    else if (typed() && n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); at = at < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; if (btns()[at].hidden) { all = true; fit(); } mark(); btns()[at].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowDown' && n) { e.preventDefault(); btns()[0].focus(); }
    else if (e.key === 'Backspace' && !input.value && picks.length) { e.preventDefault(); stepBack(); keep(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (input.value) { input.value = ''; set(subject || []); } else if (picks.join() !== (subject || []).join()) { restart(); input.focus(); } else input.blur(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !input.value) { e.preventDefault(); host.undo(); }
  });
  list.addEventListener('keydown', e => { /* the arrows walk through the choices */
    const b = [...list.querySelectorAll('button')].filter(x => x.offsetParent), i = b.indexOf(document.activeElement), cols = all && grid.contains(document.activeElement) ? columns() : 1, d = { ArrowRight: 1, ArrowDown: cols, ArrowLeft: -1, ArrowUp: -cols }[e.key];
    if (d && i >= 0) { e.preventDefault(); const x = b[i + d]; if (i + d < 0) keep(); else if (x && (Math.abs(d) < 2 || x.parentNode === b[i].parentNode)) x.focus(); }
  });
  box.addEventListener('keydown', e => { /* Delete, Space and the letters are the scene's shortcuts: not from in here */
    if (box.hidden || e.ctrlKey || e.metaKey || e.altKey) return; /* (hidden while a spot is clicked, with the focus still on its last button: Esc is the click's then) */ e.stopPropagation(); if (e.target.tagName === 'INPUT') return;
    if (e.key === '/' && !find.hidden) { e.preventDefault(); expand(); input.focus(); return; }
    if (e.key === 'Backspace') { e.preventDefault(); if (picks.length) stepBack(); keep(); } else if (e.key === 'Escape') { e.preventDefault(); restart(); if (!moreActions.hidden) moreActions.focus(); }
  });
  /* a tile goes away as it is clicked and the keys go back to the scene: Escape still drops the sentence and its preview first, wherever the focus is */
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || box.hidden || !host.boxOn() || host.escFree() || drag) return; const field = e.target !== input && /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') && !box.contains(e.target);
    if ((!expanded && !typed() && picks.join() === (subject || []).join()) || (typed() && !field && e.target === input)) return;
    if (field) { restart(); return; } /* a field elsewhere (the shot length) does its own Escape as well */
    e.preventDefault(); e.stopImmediatePropagation(); const inside = box.contains(document.activeElement); restart(); if (inside) (moreActions.hidden ? input : moreActions).focus();
  }, true);
  box.addEventListener('pointerenter', () => host.over(true)); box.addEventListener('pointerleave', () => host.over(false));
  box.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; }, true);
  if (typeof ResizeObserver === 'function') { let w = 0; new ResizeObserver(r => { const n = Math.round(r[0].contentRect.width); if (n !== w) { w = n; if (n) { fit(); pics(); paintStrip(); } } }).observe(box); }

  /* ---- the shot in words ---- */
  function paintWords(force = false) {
    if (editing && !force) return;
    if (!tabs.isConnected || !host.tabsOn() || host.tab() !== 'words') { wordsKey = ''; return; }
    const now = host.lines(), next = shown && shown !== 'hover' && shown.lines, sel = host.selected(), said = l => l.id + '|' + l.t0 + '|' + l.t1 + '|' + wordsOf(l);
    let rows = now.map(l => ({ l, cls: '' }));
    if (next) { /* what would change: new lines in a dashed outline, lines that would go crossed out */
      const was = new Set(now.map(said)), will = new Set(next.map(said));
      const same = l => l.id + '|' + l.t0 + '|' + wordsOf(l), cut = new Set(next.map(same)); /* only its end moved: one line, with the new time */
      rows = [...now.filter(l => will.has(said(l)) || !cut.has(same(l))).map(l => ({ l, cls: will.has(said(l)) ? '' : 'gone' })), ...next.filter(l => !was.has(said(l))).map(l => ({ l, cls: 'new' }))];
      const order = r => (r.l.id === 'camera' ? 1e6 : 0) + r.l.t0 * 1000; rows = rows.map((r, i) => [r, i]).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).map(x => x[0]);
    }
    if (next && shown.retimed) rows = next.map(l => ({ l, cls: now.some(x => said(x) === said(l)) ? '' : 'new' })); /* a new length moves every time: the list as it will read, nothing crossed out */
    const key = JSON.stringify([rows.map(r => [said(r.l), r.l.parts.map(p => p.text || p).join(''), r.cls]), sel]); if (key === wordsKey && !force) return; wordsKey = key; editing = null;
    words.replaceChildren(
      rows.length ? el('div', { class: 'wlist', role: 'list', 'aria-label': 'The shot in words' }, ...rows.map(r => line(r.l, r.cls, sel.includes(r.l.id)))) : el('p', { class: 'hint' }, 'Nobody is on the stage yet. Pick what you want in the box under the picture, like "add a man".'),
      rows.length ? el('p', { class: 'note' }, 'Click a dotted word to change it.') : '');
  }
  function line(l, cls, on) {
    const still = cls !== '', when = t1(l.t0) + ' to ' + t1(l.t1) + ' s';
    const time = !still && l.times ? el('button', { type: 'button', class: 'wt ed', title: 'Change the time', onclick: () => editTime(l, row) }, when) : el('span', { class: 'wt' }, when);
    const parts = l.parts.map(p => {
      if (typeof p === 'string') return document.createTextNode(p);
      if (p === l.parts[0]) return el('b', {}, p.text); /* who, or Camera */
      if (still || !p.menu) return document.createTextNode(p.text);
      const b = el('button', { type: 'button', class: 'ed', 'aria-haspopup': 'menu', title: 'Change', onclick: () => host.menu(b, host.lineMenu(l, p.menu)) }, p.text); return b;
    });
    const row = el('div', { class: 'wl ' + cls + (on ? ' on' : ''), role: 'listitem', 'data-line': l.key, onclick: e => { if (!still && !e.target.closest('button,input')) host.select(l.id, l.t0); } },
      time, el('span', { class: 'ws' }, ...parts), !still && l.del ? el('button', { type: 'button', class: 'wx', 'aria-label': 'Remove this line', title: 'Remove this line', onclick: () => host.remove(l) }, '\u00d7') : null);
    return row;
  }
  function editTime(l, row) {
    editing = l.key;
    const a = el('input', { type: 'number', min: 0, step: 0.5, value: t1(l.t0), 'aria-label': 'Starts at, seconds' }), b = l.times.end ? el('input', { type: 'number', min: 0, step: 0.5, value: t1(l.t1), 'aria-label': 'Ends at, seconds' }) : null;
    let done = false; const end = ok => { if (done) return; done = true; editing = null; wordsKey = ''; if (ok) host.retime(l, +a.value, b ? +b.value : null); paintWords(true); };
    const wrap = el('span', { class: 'wt in' }, a, b ? ' to ' : '', b || '', ' s');
    for (const i of [a, b].filter(Boolean)) i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
    wrap.addEventListener('focusout', e => { if (!wrap.contains(e.relatedTarget)) end(true); });
    row.querySelector('.wt').replaceWith(wrap); a.focus(); a.select();
  }

  function tick() {
    const on = host.boxOn(), tabOn = host.tabsOn(), k = host.tab();
    if (box.hidden === on) box.hidden = !on;
    if (!on) { clearTimeout(timer); clearTimeout(hoverT); if (drag) drag(); if (shown) { host.preview(null); shown = null; } aimed = null; host.names([], null); }
    const d = host.doc(); if (d !== doc) { doc = d; expanded = false; hold = null; subject = null; picks = []; input.value = rest = ''; } /* another project or take: an unfinished sentence stays behind */
    const label = host.panelSubject(), panels = tabOn || !!label;
    if (tabs.hidden === panels) tabs.hidden = !panels;
    if (tabW.hidden === tabOn) tabW.hidden = !tabOn;
    if (tabS.hidden === !!label) tabS.hidden = !label;
    if (tabS.textContent !== label) { tabS.textContent = label; tabS.dataset.tip = label; tabS.setAttribute('aria-label', label); }
    const w = tabOn && k === 'words'; if (words.hidden === w) words.hidden = !w;
    if (host.props.hidden !== w) host.props.hidden = w;
    for (const b of [tabW, tabS, tabScene]) { const s = b.dataset.rt === k; if (b.getAttribute('aria-selected') !== String(s)) { b.classList.toggle('on', s); b.setAttribute('aria-selected', String(s)); b.tabIndex = s ? 0 : -1; if (s && b !== tabW) host.props.setAttribute('aria-labelledby', b.id); } }
    const key = host.key() + '|' + on + tabOn + k; if (key === lastKey) return; const same = key.split('#')[0] === lastKey.split('#')[0]; lastKey = key; /* same: only the playhead or the view moved */
    if (on) { /* another selection starts a new sentence about it; another shot or project, or an edit: the same one, read again */
      const sub = host.subject(), pair = sub[0] === 'pair' ? JSON.stringify(host.selected()) : '';
      const different = pair !== lastPair; lastPair = pair;
      if (!subject || different || sub.join() !== subject.join()) { if (subject) expanded = false; subject = sub; if (drag) drag(); picks = sub; rest = ''; all = false; at = 0; } if (drag) return;
      if (shown && !same) { host.preview(null); shown = null; } draw();
    }
    paintWords();
  }
  return { box, tabs, words, tick, fold, focus: () => { expand(); input.focus(); },
    /* the new thing was dragged in the picture: the sentence now says "here" */
    put: ([x, z, y], step) => { if (now && now.put) set([...now.put, 'at:' + [x, z, y == null ? '' : y].join() + (step.next ? '|' + step.next + '|' + step.side : '')], rest); },
    /* the click on the floor a sentence waited for ([x, z]; null: called off, so it stands where it was) */
    spot: at => { const h = hold, was = held; hold = held = null; if (!h) return; set(at ? [...h, 'at:' + at.join()] : was || h, rest); }, /* (stopped without a click: an entrance keeps the end it had) */
    asks: () => (aims ? aims.asks : null), /* null: nothing in the scene can be picked now */ offer: id => (aims && aims.of.get(id)) || null, point, take,
    open: p => { subject = host.subject(); set(p || subject); }, /* starts the sentence there (Help's Show me), and the tile of a choice in it, if it shows */
    tile: k => { const b = btns()[opts.findIndex(o => o.picks && o.picks[o.picks.length - 1] === k)]; return b && !b.hidden && b.offsetParent ? b : null; },
    setTab, typed: () => input.value, film, said: () => picks.slice() };
}

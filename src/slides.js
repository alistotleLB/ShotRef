/* The four slides a fresh install starts with, before the start window (Ali, 2026-12-30: "I like C .. As for the 3 slides. Add a slide about
 * the AI Assistant."; drawings in docs/mockups/start-window). Shown once; Help > What ShotRef does shows them again.
 *
 *   createSlides(host) -> { open(first), end(why), isOpen(), show(i), index(), ids() }
 *   host: { $, h, copy (TOUR_COPY.slides), assistant() (is there one here? else its slide is left out), openModal(id), closeModal(id),
 *           pic(set, o) -> { cv, at } or null, camAt(set, t), drop(), done(first, why) }
 *     pic draws the set at o.t into a canvas of its own, o.w wide: through the shot camera, or from o.from (a camera base); o.camera: put a film
 *     camera where the shot camera is at that time. at([x, y, z]) says where a point in the scene is in that picture.
 *     drop() lets the sets go; done() runs once the slides are closed (why: 'end' | 'skip').
 * The pictures are ShotRef's own 3D (the sets 'slides' and 'slides-ask' of src/templates.js), drawn when a slide is first shown, one a frame;
 * the lines over them are drawn on the same canvas. The text of the panel and the cards is page text, so it stays sharp.
 */
export const SLIDE_SETS = ['slides', 'slides-ask'];
const FROM = { p: [0.1, 6.3, 10.6], tg: [0.55, 0.3, 0], f: 35, roll: 0, fd: 12 }, BESIDE = 1.4; /* BESIDE: moved right for the Assistant slide, so its panel covers no one */
const ASK = { ...FROM, p: [FROM.p[0] + BESIDE, FROM.p[1], FROM.p[2]], tg: [FROM.tg[0] + BESIDE, FROM.tg[1], FROM.tg[2]] };
const ORANGE = '#ff9a3c';

export function createSlides(host) {
  const { $, h, copy: C } = host;
  let first = false, at = 0, job = 0;
  const made = new Map(); /* slide id -> its picture node */
  const box = () => $('#mSlides'), isOpen = () => !box().classList.contains('hidden');
  const ids = () => ['build', 'move', ...(host.assistant() ? ['ask'] : []), 'export'];

  /* ---- drawing over a picture ---- */
  const line = (g, pts) => { g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); };
  function walkMark(p, pts) { /* a dashed white arrow along the floor */
    const g = p.cv.getContext('2d'), u = p.cv.width / 1000, q = pts.map(x => p.at([x[0], 0.03, x[1]])), n = q.length, end = q.findIndex(z => Math.hypot(z[0] - q[n - 1][0], z[1] - q[n - 1][1]) < 13 * u), a = q[n - 1], b = q[n - 3], d = Math.atan2(a[1] - b[1], a[0] - b[0]);
    g.lineCap = 'butt'; g.lineJoin = 'round';
    for (const [w, c] of [[9, 'rgba(20,22,26,.35)'], [5.5, '#fff']]) { g.lineWidth = w * u; g.strokeStyle = c; g.setLineDash([20 * u, 11 * u]); line(g, q.slice(4, end + 1)); g.stroke(); }
    g.setLineDash([]); g.fillStyle = '#fff'; g.save(); g.translate(a[0], a[1]); g.rotate(d); line(g, [[13 * u, 0], [-14 * u, -12 * u], [-14 * u, 12 * u]]); g.closePath(); g.fill(); g.restore();
  }
  function pathMark(p, set, times, upTo) { /* the camera's way on the floor, with a dot where it stops or turns */
    const g = p.cv.getContext('2d'), u = p.cv.width / 1000, on = t => { const c = host.camAt(set, t); return p.at([c[0], 0.03, c[2]]); };
    const q = Array.from({ length: 49 }, (_, i) => on(upTo * i / 48));
    g.lineCap = g.lineJoin = 'round';
    for (const [w, c] of [[12, 'rgba(20,22,26,.3)'], [8, ORANGE]]) { g.lineWidth = w * u; g.strokeStyle = c; line(g, q); g.stroke(); }
    for (const t of times) { const [x, y] = on(t); g.beginPath(); g.arc(x, y, 11 * u, 0, 7); g.fillStyle = ORANGE; g.fill(); g.lineWidth = 3 * u; g.strokeStyle = '#fff'; g.stroke(); }
  }

  /* ---- the four pictures: each fills its node, and says false when it can't be drawn yet ---- */
  const put = (node, ...kids) => { node.replaceChildren(...kids); return true; };
  const small = (set, t, w, cls = '') => { const p = host.pic(set, { t, w }); if (!p) return null; p.cv.className = cls; return p.cv; };
  const icon = d => { const s = h('span', { class: 'slic' }); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; return s; };
  const PICS = {
    build(node) {
      const p = host.pic('slides', { t: 0, w: 1600, from: FROM }); if (!p) return false;
      walkMark(p, p.path); return put(node, p.cv);
    },
    move(node) {
      const p = host.pic('slides', { t: 8, w: 1600, from: FROM, camera: 0 }), i = p && small('slides', 6.2, 480, 'inset'); if (!i) return false;
      pathMark(p, 'slides', [0, 4, 8], 8); return put(node, p.cv, i);
    },
    ask(node) {
      const p = host.pic('slides-ask', { t: 3, w: 1600, from: ASK, camera: 0 }); if (!p) return false;
      pathMark(p, 'slides-ask', [0, 4, 8], 8); const A = C.panel;
      return put(node, p.cv, h('div', { class: 'slchat' }, h('b', null, icon('M4 5h16v11h-8l-4.500 4v-4H4z'), A.name), h('span', { class: 'said' }, A.said), ...A.did.map(x => h('span', { class: 'did' }, icon('M5 12.500l4.500 4.500L19 7.500'), x)), h('span', { class: 'field' }, A.field)));
    },
    export(node) {
      const cvs = [[6.2, 900], [0, 240], [3, 240], [6.2, 240], [0, 320], [8, 320]].map(([t, w]) => small('slides', t, w)); if (cvs.some(c => !c)) return false;
      const K = C.cards, play = icon('M7 4.500v15l12.500-7.500z'); play.classList.add('play');
      return put(node, h('div', { class: 'slout' }, h('div', { class: 'big' }, cvs[0], play), h('div', { class: 'cards' },
        h('div', null, h('b', null, K.clip), h('div', { class: 'film' }, cvs[1], cvs[2], cvs[3])),
        h('div', null, h('b', null, K.prompt), h('span', null, K.promptText)),
        h('div', null, h('b', null, K.frames), h('div', { class: 'two' }, cvs[4], cvs[5])))));
    },
  };
  /* the slide on screen first, then the others ahead of time; one a frame, asked again while something else is drawing */
  function draw() {
    const me = ++job, order = ids(), todo = [order[at], ...order.slice(at + 1), ...order.slice(0, at)]; let tries = 0;
    const step = () => {
      if (me !== job || !isOpen()) return;
      const id = todo.find(k => !made.get(k).done); if (!id) { host.drop(); return; }
      const m = made.get(id); let ok = false;
      try { ok = PICS[id](m.node); } catch (e) { console.error('ShotRef: could not draw a slide', e); m.done = true; }
      if (ok) m.done = true; else if (!m.done && ++tries > 100) m.done = true; /* the slide says it in words all the same */
      setTimeout(() => requestAnimationFrame(step), ok ? 30 : 100);
    };
    requestAnimationFrame(step);
  }

  function show(i) {
    const list = ids(); at = Math.max(0, Math.min(list.length - 1, i)); const id = list[at], S = C[id], last = at === list.length - 1;
    for (const [k, m] of made) m.node.classList.toggle('hidden', k !== id);
    $('#mSlidesT').textContent = S.title; $('#slText').textContent = S.text; $('#slNote').textContent = S.note || '';
    $('#slDots').replaceChildren(...list.map((k, n) => h('i', { class: n === at ? 'on' : '' }))); $('#slDots').setAttribute('aria-label', C.of(at + 1, list.length));
    const b = $('#slBack'), n = $('#slNext'), k = $('#slSkip'), off = !first && last; if ((!at && document.activeElement === b) || (off && document.activeElement === k)) n.focus(); b.classList.toggle('off', !at); b.disabled = !at;
    n.textContent = !last ? C.next : first ? C.start : C.close; k.textContent = first ? C.skip : C.close; k.classList.toggle('off', off); k.disabled = off;
  }
  function open(isFirst = false) {
    first = !!isFirst; made.clear();
    $('#slPics').replaceChildren(...ids().map(k => { const node = h('div', { class: 'slpic', 'data-slide': k, 'aria-hidden': 'true' }); made.set(k, { node, done: false }); return node; }));
    $('#slSkip').onclick = () => end('skip'); $('#slBack').onclick = () => show(at - 1);
    $('#slNext').onclick = () => { if (at < ids().length - 1) show(at + 1); else end('end'); };
    box().onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d || e.ctrlKey || e.altKey || e.metaKey) return; e.preventDefault(); if (at + d >= 0 && at + d < ids().length) show(at + d); };
    show(0); host.openModal('mSlides'); $('#slNext').focus(); draw();
  }
  /* closes them; host.closed() is called by the window itself however it closes (Escape too) */
  let why = 'skip';
  function end(w = 'skip') { why = w; host.closeModal('mSlides'); }
  function closed() { const w = why, f = first; why = 'skip'; first = false; job++; made.clear(); $('#slPics').replaceChildren(); host.drop(); host.done(f, w); }
  return { open, end, closed, isOpen, show, index: () => at, ids, first: () => first, forget: () => { first = false; } };
}

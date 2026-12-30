/* The four slides a fresh install starts with, before the start window (Ali, 2026-12-30: "I like C .. As for the 3 slides. Add a slide about
 * the AI Assistant."; drawings in docs/mockups/start-window). Shown once; Help > What ShotRef does shows them again.
 *
 *   createSlides(host) -> { open(first), end(why), isOpen(), show(i), index(), ids(), now(), seek(s), finish() }
 *   host: { $, h, copy (TOUR_COPY.slides), assistant() (is there one here? else its slide is left out), openModal(id), closeModal(id),
 *           pics(set, list, o) (slidePics in main.js), camAt(set, t) -> { p, tg, f }, walk (points on the floor), clip { lead, len } (SLIDE_CLIP), calm() (reduced motion), drop(), done(first, why) }
 *     drop() lets the sets go; done() runs once the slides are closed (why: 'end' | 'skip').
 * The pictures are ShotRef's own 3D (the sets 'slides' and 'slides-ask' of src/templates.js), drawn when a slide is first shown; the lines over
 * them are drawn on the same canvas. The text of the panel and the cards is page text, so it stays sharp.
 * Each slide plays what it says once, from its first frame, and then holds the last one; on the last two the rain and the police lights go on until it
 * is left (Ali, the same day: "Keep the rain animated till the user clicks next"), and both show one and the same move (clip): from outside, then through the camera (Ali, 2026-12-30: "can we animate the slides?"); going back
 * to it plays it again. Only the slide on screen plays. While it moves its picture is as wide as it stands on the screen, or less where the computer
 * can't keep up, and the last frame is drawn sharp. With reduced motion only that last frame shows.
 */
export const SLIDE_SETS = ['slides', 'slides-ask'];
const FROM = { p: [0.1, 6.3, 10.6], tg: [0.55, 0.3, 0], f: 35, roll: 0, fd: 12 };
const ASK = { p: [1.7, 4.9, 11.6], tg: [2.35, 1.15, -2.5], f: 31, roll: 0, fd: 14 }; /* lower, so the street stands against the sky, and aimed to the right of it: the panel covers nothing that matters */
const ORANGE = '#ff9a3c';
const SHARP = 1600, INSET = 480, HOLD = 0.45; /* how wide the last frame is; the picture through the camera; how long the first frame stands before it moves (s) */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), part = (s, a, b) => clamp((s - a) / (b - a), 0, 1), ease = k => k * k * (3 - 2 * k);
/* the Assistant's slide, in seconds: the request types itself, things drop in one after the other, the rain starts, the camera goes round */
const ASK_AT = { typed: 2.2, sent: 2.5, fall: 0.38, rain: [4.7, 5.6], path: [5.3, 5.7], move: 5.8 };
const DROPS = { road: () => 0, plane: () => 0.05, building: n => 0.1 + Math.min(n, 12) * 0.05, lamp: n => 0.75 + n * 0.04, tree: n => 0.95 + n * 0.04, car: n => 1.5 + n * 0.26, person: () => 2 }; /* when each starts to fall, after the request was sent */

export function createSlides(host) {
  const { $, h, copy: C } = host;
  let first = false, at = 0, job = 0, drawn = 0, raf = 0, play = null, less = 1; /* play: { id, s: seconds in, wait, last, slow }; less: how much smaller it draws while it moves; over: only the rain is left, gap: the time between its pictures */
  const made = new Map(); /* slide id -> { node, cv: its canvases, done: its picture is there, at: which moment it is, where it is drawn sharp } */
  const costs = []; /* how long the last frames took to ask for, ms */
  const box = () => $('#mSlides'), isOpen = () => !box().classList.contains('hidden');
  const ids = () => ['build', 'move', ...(host.assistant() ? ['ask'] : []), 'export'];

  /* ---- drawing over a picture ---- */
  const line = (g, pts) => { g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); };
  function walkMark(cv, see, pts) { /* a dashed white arrow along the floor */
    const g = cv.getContext('2d'), u = cv.width / 1000, q = pts.map(x => see([x[0], 0.03, x[1]])), n = q.length, end = q.findIndex(z => Math.hypot(z[0] - q[n - 1][0], z[1] - q[n - 1][1]) < 13 * u), a = q[n - 1], b = q[n - 3], d = Math.atan2(a[1] - b[1], a[0] - b[0]);
    g.lineCap = 'butt'; g.lineJoin = 'round';
    for (const [w, c] of [[9, 'rgba(20,22,26,.35)'], [5.5, '#fff']]) { g.lineWidth = w * u; g.strokeStyle = c; g.setLineDash([20 * u, 11 * u]); line(g, q.slice(4, end + 1)); g.stroke(); }
    g.setLineDash([]); g.fillStyle = '#fff'; g.save(); g.translate(a[0], a[1]); g.rotate(d); line(g, [[13 * u, 0], [-14 * u, -12 * u], [-14 * u, 12 * u]]); g.closePath(); g.fill(); g.restore();
  }
  function pathMark(cv, see, cam, upTo) { /* the camera's way on the floor, cam(0 to 1), up to there; a dot at its start, middle and end */
    if (upTo <= 0) return;
    const g = cv.getContext('2d'), u = cv.width / 1000, on = k => { const c = cam(k).p; return see([c[0], 0.03, c[2]]); };
    const q = Array.from({ length: 49 }, (_, i) => on(upTo * i / 48));
    g.lineCap = g.lineJoin = 'round';
    for (const [w, c] of [[12, 'rgba(20,22,26,.3)'], [8, ORANGE]]) { g.lineWidth = w * u; g.strokeStyle = c; line(g, q); g.stroke(); }
    for (const t of [0, 0.5, 1]) if (t <= upTo) { const [x, y] = on(t); g.beginPath(); g.arc(x, y, 11 * u, 0, 7); g.fillStyle = ORANGE; g.fill(); g.lineWidth = 3 * u; g.strokeStyle = '#fff'; g.stroke(); }
  }

  /* ---- the four slides (on: it goes on after its end, s keeps counting): make() puts one's parts in its node, draw(m, s, w) shows it s seconds in, w wide, and says false when it can't be drawn yet; len: how long it plays ---- */
  const onWay = k => host.camAt('slides-ask', host.clip.lead + host.clip.len * k), clip = u => onWay(part(u, 0, host.clip.len)); /* the move of the last two slides: where the camera is u seconds into it */
  const canvas = cls => h('canvas', cls ? { class: cls } : {});
  const icon = d => { const s = h('span', { class: 'slic' }); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; return s; };
  const PLAYS = {
    build: { len: 4.6, /* he walks along the line to the table */
      make(m) { m.node.replaceChildren(m.cv = canvas()); },
      draw(m, s, w) { const p = host.pics('slides', [{ cv: m.cv, t: s, w, from: FROM }]); if (!p) return false; walkMark(m.cv, p[0], host.walk); return true; } },
    move: { len: 4.8, /* the film camera goes along its path; the small picture is what it sees */
      make(m) { m.node.replaceChildren(m.cv = canvas(), m.eye = canvas('inset')); },
      draw(m, s, w) {
        const film = host.camAt('slides', 8 * ease(s / 4.8)), t = 4 + s * 4 / 4.8, p = host.pics('slides', [{ cv: m.cv, t, w, from: FROM, film }, { cv: m.eye, t, w: Math.min(INSET, w), from: film }]); if (!p) return false;
        pathMark(m.cv, p[0], k => host.camAt('slides', 8 * k), 1); return true;
      } },
    ask: { len: ASK_AT.move + host.clip.len, on: true,
      make(m) {
        const A = C.panel, K = m.panel = { said: h('span', { class: 'said' }, A.said), did: A.did.map(x => h('span', { class: 'did' }, icon('M5 12.500l4.500 4.500L19 7.500'), x)), field: h('span', { class: 'field' }), typing: h('span', { class: 'field typing' }) };
        m.node.replaceChildren(m.cv = canvas(), h('div', { class: 'slchat' }, h('b', null, icon('M4 5h16v11h-8l-4.500 4v-4H4z'), A.name), K.said, ...K.did, K.field, K.typing));
      },
      draw(m, s, w) {
        const Q = ASK_AT, A = C.panel, K = m.panel, d = s - Q.sent, end = Q.sent + DROPS.person(0) + Q.fall, u = s - Q.move, film = s >= Q.path[0] ? { ...clip(u), up: 1.6 * (1 - part(s, ...Q.path)) ** 2 } : null;
        const lift = (o, n) => { const k = (d - DROPS[o.type](n)) / Q.fall; return k <= 0 ? null : k >= 1 ? 0 : (o.type === 'road' ? 0.6 : 2.6) * (1 - k * k); };
        const p = host.pics('slides-ask', [{ cv: m.cv, t: Math.max(0, host.clip.lead + u), w, from: ASK, film }], { rain: part(s, ...Q.rain), lift: s < end ? lift : null }); if (!p) return false;
        const dusk = 1 - part(d, 0.35, 0.9); if (dusk) { const g = m.cv.getContext('2d'), H = m.cv.height * 0.24, G = g.createLinearGradient(0, 0, 0, H); G.addColorStop(0, '#0a1020'); G.addColorStop(0.55, '#0a1020'); G.addColorStop(1, '#0a102000'); g.globalAlpha = dusk; g.fillStyle = G; g.fillRect(0, 0, m.cv.width, H); g.globalAlpha = 1; } /* (every sky is pale at the horizon: until the houses stand there, the night covers it) */
        pathMark(m.cv, p[0], onWay, part(s, ...Q.path));
        const sent = s >= Q.sent, on = (e, yes) => e.classList.toggle('wait', !yes); on(K.said, sent); K.typing.hidden = sent; if (!sent) K.typing.textContent = A.said.slice(0, Math.round(A.said.length * part(s, 0, Q.typed))) + '\u258f'; K.field.textContent = A.field; on(K.field, sent);
        [end, Q.rain[1], Q.path[1]].forEach((t, i) => K.did[i] && on(K.did[i], s >= t)); return true;
      } },
    export: { len: host.clip.len, on: true, /* the clip plays, the same move as before through the shot camera; the cards stay */
      make(m) {
        const K = C.cards, play = icon('M7 4.500v15l12.500-7.500z'), L = host.clip.len, at = (u, w) => ({ cv: canvas(), t: host.clip.lead + u, w, from: clip(u) }), film = [0.1, 0.5, 0.9].map(k => at(L * k, 240)), two = [0, L].map(u => at(u, 320)); play.classList.add('play'); m.still = [...film, ...two]; m.icon = play;
        m.node.replaceChildren(h('div', { class: 'slout' }, h('div', { class: 'big' }, m.cv = canvas(), play), h('div', { class: 'cards' },
          h('div', null, h('b', null, K.clip), h('div', { class: 'film' }, film.map(x => x.cv))),
          h('div', null, h('b', null, K.prompt), h('span', null, K.promptText)),
          h('div', null, h('b', null, K.frames), h('div', { class: 'two' }, two.map(x => x.cv))))));
      },
      draw(m, s, w) {
        const big = { cv: m.cv, t: host.clip.lead + s, w: Math.min(900, w), from: clip(s) }; if (!host.pics('slides-ask', m.still ? [big, ...m.still] : [big])) return false;
        m.still = null; m.icon.classList.toggle('off', s > 0 && !host.calm()); return true;
      } },
  };
  const lens = id => PLAYS[id].len;
  /* one frame of a slide; a failure leaves its plain block: the words say it all the same */
  function frame(id, s, w) {
    const m = made.get(id); if (!m || m.bad) return true; const t0 = performance.now();
    try { if (!PLAYS[id].draw(m, s, w)) return false; } catch (e) { console.error('ShotRef: could not draw a slide', e); m.bad = true; m.node.replaceChildren(); return true; }
    drawn++; m.done = true; m.at = w === SHARP ? s : -1; costs.push(performance.now() - t0); if (costs.length > 400) costs.shift(); return true;
  }
  /* as wide as it stands on the screen, in the screen's own dots */
  const moving = () => Math.max(400, Math.round(Math.min(SHARP, ($('#slPics').clientWidth || SHARP) * (window.devicePixelRatio || 1)) * less / 8) * 8);
  function stop() { play = null; cancelAnimationFrame(raf); }
  function start(id) {
    stop(); if (host.calm()) { play = { id, s: lens(id), still: true, fresh: true }; } else play = { id, s: 0, wait: HOLD, last: 0, slow: 0, fresh: true };
    const me = play, tick = now => {
      if (play !== me || !isOpen()) return; const L = lens(id), m = made.get(id); if (!me.still && host.calm()) { start(id); return; } /* (switched on while it plays) */
      if (me.fresh) { me.fresh = !((m.done || frame(id, L, SHARP)) && (me.still ? m.at === L || frame(id, L, SHARP) : frame(id, me.s, moving()))); if (!me.fresh && me.still) { stop(); ahead(); return; } } /* its first frame is there before anything moves */
      else if (document.hidden) me.last = 0;
      else {
        const dt = me.last ? (now - me.last) / 1000 : 0, step = Math.min(dt, 0.07); me.last = now; /* (too slow: it plays slower, it never jumps) */
        const slow = () => { me.slow = clamp(me.slow + (dt > 0.03 ? 1 : -0.5), 0, 9); if (me.slow <= 8) return false; me.slow = 0; return true; }; /* more than eight slow frames */
        if (me.wait > 0) me.wait -= step;
        else if (me.over) { /* 30 pictures a second are enough for rain, and on a slow computer as few as 10: it goes on for as long as somebody reads, so asking for them never takes more than about a third of the time */
          me.s += step; me.due -= dt; if (me.due <= 0) { const t0 = performance.now(); frame(id, me.s, moving()); me.gap += (clamp((performance.now() - t0) * 0.003, 1 / 30, 0.1) - me.gap) * 0.3; me.due = Math.max(0, me.due + me.gap); }
          if (slow() && less > 0.5) less -= 0.2;
        } else {
          const s = Math.min(L, me.s + step), over = s >= L, on = PLAYS[id].on; if (frame(id, s, over && !on ? SHARP : moving())) me.s = s;
          if (over && me.s >= L) { if (!on) stop(); else Object.assign(me, { over: true, gap: 1 / 30, due: 1 / 30, slow: 0 }); ahead(); if (!on) return; }
          else if (slow() && less > 0.5) less -= 0.2; /* smaller from here on */
        }
      }
      raf = requestAnimationFrame(tick);
    };
    tick(performance.now());
  }
  /* the first frames of the slides still to come, one at a time while nothing plays, so that Next shows them at once */
  function ahead() {
    const me = ++job, step = () => {
      if (me !== job || !isOpen() || (play && !play.over)) return;
      const id = ids().find(k => !made.get(k).done && !made.get(k).bad); if (!id) return; const L = lens(id);
      setTimeout(() => requestAnimationFrame(step), frame(id, L, SHARP) && (host.calm() || frame(id, 0, moving())) ? 60 : 150); /* (its last frame first: what is slow the first time it shows, a new kind of light or the rain, is ready before it plays) */
    };
    raf = requestAnimationFrame(step);
  }

  function show(i) {
    const list = ids(); at = Math.max(0, Math.min(list.length - 1, i)); const id = list[at], S = C[id], last = at === list.length - 1;
    for (const [k, m] of made) m.node.classList.toggle('hidden', k !== id);
    $('#mSlidesT').textContent = S.title; $('#slText').textContent = S.text; $('#slNote').textContent = S.note || '';
    $('#slDots').replaceChildren(...list.map((k, n) => h('i', { class: n === at ? 'on' : '' }))); $('#slDots').setAttribute('aria-label', C.of(at + 1, list.length));
    const b = $('#slBack'), n = $('#slNext'), k = $('#slSkip'), off = !first && last; if ((!at && document.activeElement === b) || (off && document.activeElement === k)) n.focus(); b.classList.toggle('off', !at); b.disabled = !at;
    n.textContent = !last ? C.next : first ? C.start : C.close; k.textContent = first ? C.skip : C.close; k.classList.toggle('off', off); k.disabled = off;
    start(id);
  }
  function open(isFirst = false) {
    first = !!isFirst; made.clear(); less = 1; costs.length = 0;
    $('#slPics').replaceChildren(...ids().map(k => { const m = { node: h('div', { class: 'slpic', 'data-slide': k, ...(k === 'ask' ? { role: 'img', 'aria-label': C.panel.name + '. ' + C.panel.said + ' ' + C.panel.did.join('. ') + '.' } : { 'aria-hidden': 'true' }) }), done: false }; /* (the words under it say what the others show) */ made.set(k, m); PLAYS[k].make(m); return m.node; }));
    $('#slSkip').onclick = () => end('skip'); $('#slBack').onclick = () => show(at - 1);
    $('#slNext').onclick = () => { if (at < ids().length - 1) show(at + 1); else end('end'); };
    box().onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d || e.ctrlKey || e.altKey || e.metaKey) return; e.preventDefault(); if (at + d >= 0 && at + d < ids().length) show(at + d); };
    host.openModal('mSlides'); show(0); $('#slNext').focus();
  }
  /* closes them; host.closed() is called by the window itself however it closes (Escape too) */
  let why = 'skip';
  function end(w = 'skip') { why = w; host.closeModal('mSlides'); }
  function closed() { const w = why, f = first; why = 'skip'; first = false; job++; stop(); made.clear(); $('#slPics').replaceChildren(); host.drop(); host.done(f, w); }
  /* for the checks and the pictures: what plays, and any moment of the slide on screen, held */
  const now = () => ({ id: ids()[at], playing: !!play && !play.over, raining: !!play && !!play.over, drawn, s: play ? Math.min(play.s, lens(ids()[at])) : lens(ids()[at]), len: lens(ids()[at]), ready: made.size > 0 && made.get(ids()[at]).done, wide: made.size ? made.get(ids()[at]).cv.width : 0, less });
  const seek = s => { stop(); job++; return frame(ids()[at], PLAYS[ids()[at]].on ? s : Math.min(s, lens(ids()[at])), SHARP); };
  const finish = () => { stop(); const ok = frame(ids()[at], lens(ids()[at]), SHARP); ahead(); return ok; }; /* to its last frame at once, and the others get ready */
  return { open, end, closed, isOpen, show, now, seek, finish, all: () => made.size > 0 && [...made.values()].every(m => m.done || m.bad), costs: () => costs.slice(), index: () => at, ids, first: () => first, forget: () => { first = false; } };
}

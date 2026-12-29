/* The camera path as a line with stops (Ali, 2026-12-25: "draw", "points" and "speed" as one tool; docs/mockups/camera-path/mix-closed.png).
 * Pure: no DOM, no three.js, no app state. It works on plain camera keys { t, p, tg, f, roll, fd, sp?, sec?, ah?, on? }.
 *
 * A path is PACED when one of its keys has `sp`: how fast the camera goes after that stop, next to the path's other stretches
 * (0.5 slow, 1 normal, 2 fast; any number once a stretch was given its seconds or a key was retimed by hand). Keys without `sp` anywhere (ready-made moves, recordings, the
 * assistant's, every older project) are not read here at all: they play exactly as before.
 *
 * Three things that used to hang together are apart in a paced path:
 *   shape  the line through the stops depends only on where they stand, never on their times;
 *   speed  the camera covers the line by length, so it goes evenly; each stretch has its own speed and they blend at the stops;
 *   aim    aim, lens, roll and focus follow how far along the line the camera is, so they start, slow and stop with it.
 * A stop the camera waits at is two (or more) equal keys, as everywhere in ShotRef. `ah`: the aim of this stop was made to look ahead along
 * the line, and is made again when the line changes shape. `on`: a mark, not a stop: the lens, roll or focus was changed on the way. The line, the
 * speeds and the aim don't know it is there; its own p and tg only say where the camera is then (for older builds) and are made again with the line.
 * `sec`: the seconds somebody set for the way after this stop. They stay whatever else changes: the stretches without any share the rest of the shot
 * by their speeds. Only where they don't fit any more do they shrink, all by the same part, and `sec` still says what was asked.
 * The keys' times are the truth (older builds, the timeline and the assistant read them): `retime` works them out from the speeds. When they
 * are what the speeds give, to a frame, the exact times are used, so rounding to frames never shows as a change of speed; when somebody
 * moved a key on the timeline, the speeds are read back from the times.
 */
import { LENS_MIN, LENS_MAX } from './project.js'; /* (used only inside functions: project.js imports this file too) */
import { arcTable, arcAt, paceDist, sampleField, sampleLens, turnRound } from './keys.js';

export const SPEEDS = { crawl: 0.2, slow: 0.5, normal: 1, fast: 2 };
export const SPEED_MIN = 0.001, SPEED_MAX = 1000; /* (wide: a short stretch may be given most of a shot) */
export const MIN_FRAMES = 3; /* a stretch never gets shorter: two keys a frame apart would be a cut */
const STILL = 1e-3; /* metres: stops closer than this are at the same place (the camera turns or zooms there) */
const BACK = Math.cos(150 * Math.PI / 180); /* a line that turns back more sharply than this: the camera comes to rest there */
const BLEND = 0.35, REST_EASE = 0.4; /* seconds: from one speed into the next; into and out of a wait */
export const END_EASE = { constant: 0, gentle: 0.6, strong: 1.4 }; /* the Motion feel: how long the camera takes to get going and to stop */
const FIELDS = ['p', 'tg', 'f', 'roll', 'fd'];
const flat = k => FIELDS.flatMap(f => (k[f] === undefined ? [NaN] : k[f]));
const same = (a, b) => { const x = flat(a), y = flat(b); return x.every((v, i) => (Number.isNaN(v) && Number.isNaN(y[i])) || Math.abs(v - y[i]) < 1e-6); };
const sub = (a, b) => a.map((v, i) => v - b[i]), len = v => Math.hypot(...v), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const clone = o => JSON.parse(JSON.stringify(o));
const r4 = v => Math.round(v * 1e4) / 1e4, clampSp = v => Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));

export const isPaced = keys => keys.length > 1 && keys.some(k => k.sp > 0);
/* 'slow', 'normal' or 'fast': the word nearest to a speed */
export const speedWord = v => (v < Math.SQRT1_2 ? 'slow' : v > Math.SQRT2 ? 'fast' : 'normal');

/* the stops: runs of equal keys. { i0, i1: its first and last key; t0, t1: when the camera gets there and leaves } */
export function stopsOf(keys) {
  const out = [], mark = marksOf(keys);
  keys.forEach((k, i) => { if (mark[i]) return; const s = out[out.length - 1]; if (s && s.i1 === i - 1 && same(keys[s.i1], k)) { s.i1 = i; s.t1 = k.t; } else out.push({ i0: i, i1: i, t0: k.t, t1: k.t }); });
  return out;
}
/* which keys are marks (`on`): only on a path with speeds, and only between two stops */
export function marksOf(keys) {
  if (!keys.some(k => k.on) || !isPaced(keys)) return keys.map(() => false);
  const a = keys.findIndex(k => !k.on); let b = keys.length - 1; while (b > a && keys[b].on) b--; return keys.map((k, i) => !!k.on && a >= 0 && i > a && i < b);
}
/* the stop the camera is at, at time t (within half a frame), or -1 */
export const stopAt = (stops, t, fps) => stops.findIndex(s => t > s.t0 - 0.5 / fps && t < s.t1 + 0.5 / fps);

/* the line: one cubic per stretch, by the stops' places only. rest[j]: the camera is at rest at stop j whatever the speeds (it turns on the
   spot there, or the line turns back) */
function lineOf(P) {
  const n = P.length, d = [], h = [], rest = Array(n).fill(false);
  for (let j = 0; j < n - 1; j++) { const v = sub(P[j + 1], P[j]), l = len(v); h.push(l < STILL ? 0 : Math.sqrt(l)); d.push(h[j] ? v.map(x => x / h[j]) : [0, 0, 0]); if (!h[j]) rest[j] = rest[j + 1] = true; }
  for (let j = 1; j < n - 1; j++) if (h[j - 1] && h[j] && dot(d[j - 1], d[j]) < BACK * len(d[j - 1]) * len(d[j])) rest[j] = true;
  /* slopes: through the two neighbours, weighted by how far they are (centripetal: no loops or overshoots between uneven stops); at the
     ends of a piece the curve runs out the way it was bending */
  const inner = j => d[j].map((v, i) => (d[j - 1][i] * h[j] + v * h[j - 1]) / (h[j - 1] + h[j]));
  const free = j => j <= 0 || j >= n - 1 || rest[j];
  const segs = [];
  for (let j = 0; j < n - 1; j++) {
    const a = P[j], b = P[j + 1];
    if (!h[j]) { segs.push({ L: 0, still: true, A: [0, 0, 0], B: [0, 0, 0], C: sub(b, a), D: a.slice() }); continue; }
    let m0 = free(j) ? null : inner(j), m1 = free(j + 1) ? null : inner(j + 1);
    if (!m0 && !m1) m0 = m1 = d[j]; else if (!m0) m0 = d[j].map((v, i) => 1.5 * v - 0.5 * m1[i]); else if (!m1) m1 = d[j].map((v, i) => 1.5 * v - 0.5 * m0[i]);
    m0 = m0.map(v => v * h[j]); m1 = m1.map(v => v * h[j]);
    const c = { h: 1.6, still: false, C: m0, B: a.map((v, i) => -3 * v - 2 * m0[i] + 3 * b[i] - m1[i]), A: a.map((v, i) => 2 * v + m0[i] - 2 * b[i] + m1[i]), D: a.slice() };
    segs.push(Object.assign(c, arcTable(c)));
  }
  return { segs, rest };
}

/* the eases at stop j: 0 while the camera passes it, else the seconds it takes to get to rest or going */
const easeAt = (j, n, rest, wait, end) => (rest[j] || wait[j] > 0 ? Math.max(end, REST_EASE) : j === 0 || j === n - 1 ? end : 0);
/* what happens at either end of stretch j: [seconds, the speed there next to the stretch's own]: from or to rest (0), or into the next one's speed
   (in between the two, nearer the slower) */
const meet = (a, b) => 2 * b / (a + b);
function endsOf(j, n, sp, ease) {
  const at = (s, o) => (ease[s] ? [ease[s], 0] : s === 0 || s === n - 1 ? [0, 1] : [BLEND, meet(sp[j], sp[o])]);
  return [at(j, j - 1), at(j + 1, j + 1)];
}
/* how long a stretch takes at speed v; an ease or a blend takes at most half of it */
function takes(L, v, [[e0, r0], [e1, r1]]) {
  const b = L / v; let d = b + (e0 * (1 - r0) + e1 * (1 - r1)) / 2;
  for (let i = 0; i < 40; i++) { const x = b + (Math.min(e0, d / 2) * (1 - r0) + Math.min(e1, d / 2) * (1 - r1)) / 2; if (Math.abs(x - d) < 1e-9) break; d = x; }
  return d;
}
/* the speed a stretch of L metres needs to take d seconds: takes(), the other way round */
const cruise = (L, d, [[e0, r0], [e1, r1]]) => L / (d - (Math.min(e0, d / 2) * (1 - r0) + Math.min(e1, d / 2) * (1 - r1)) / 2);
/* the speeds (m/s) at which every stretch takes the time it has: each one's ends depend on the ones beside it, so round and round until they agree */
function speedsFor(segs, ease, d) {
  let x = segs.map((s, j) => (s.still ? 0 : s.L / d[j]));
  for (let r = 0; r < 200; r++) { const y = segs.map((s, j) => (s.still ? 0 : cruise(s.L, d[j], endsOf(j, segs.length + 1, x, ease)))), off = Math.max(...y.map((v, j) => (v ? Math.abs(v / x[j] - 1) : 0))); x = y.map((v, j) => (v ? Math.sqrt(v * x[j]) : 0)); if (off < 1e-9) break; }
  return x;
}
/* the time each stretch takes so that they fill `room` seconds: { d: [seconds], k: the speed (m/s) that counts as normal } */
function share(segs, sp, ease, fixed, room) {
  const mv = segs.map((s, j) => (s.still ? -1 : j)).filter(j => j >= 0), stand = segs.reduce((s, x, j) => s + (x.still ? fixed[j] : 0), 0), ends = segs.map((_, j) => endsOf(j, segs.length + 1, sp, ease));
  const left = Math.max(1e-3, room - stand), at = k => mv.reduce((s, j) => s + takes(segs[j].L, k * sp[j], ends[j]), 0);
  let lo = 1e-6, hi = 1; while (at(hi) > left && hi < 1e9) hi *= 2;
  for (let i = 0; i < 80; i++) { const m = Math.sqrt(lo * hi); if (at(m) > left) lo = m; else hi = m; }
  const k = hi; return { k, d: segs.map((s, j) => (s.still ? fixed[j] : takes(s.L, k * sp[j], ends[j]))) };
}

/* the stops on whole frames, waits left out: each at the frame nearest to its time; turns on the spot keep their frames, and no stretch gets under
   MIN_FRAMES (the longer ones give a little then) */
const leastOf = marks => Math.max(MIN_FRAMES, marks + 1); /* frames: every mark on the way needs one of its own */
function frames(d, segs, moving, fps, least = segs.map(() => MIN_FRAMES)) {
  const go = segs.map((s, j) => (s.still ? -1 : j)).filter(j => j >= 0), len = segs.map((s, j) => (s.still ? Math.round(d[j] * fps) : 0)), room = moving - len.reduce((a, b) => a + b, 0), raw = d.map(v => v * fps), pin = new Set();
  for (let r = 0; r < go.length; r++) { /* (tiny ones get their three frames, the others share the rest as before) */
    const free = go.filter(j => !pin.has(j)), sum = free.reduce((a, j) => a + raw[j], 0), q = (room - [...pin].reduce((a, j) => a + least[j], 0)) / (sum || 1); for (const j of free) raw[j] *= q;
    const tiny = free.filter(j => raw[j] < least[j] - 1e-6); if (!tiny.length || tiny.length === free.length) break; for (const j of tiny) { pin.add(j); raw[j] = least[j]; }
  }
  let acc = 0, done = 0; go.forEach((j, i) => { acc += raw[j]; const v = (i === go.length - 1 ? room : Math.round(acc + 1e-4)) - done; done += v; len[j] = v; });
  const at = [0]; len.forEach((v, j) => at.push(at[j] + v)); return at;
}
/* everything about one uncut path. end: seconds (END_EASE) */
export function pathTable(keys, { fps = 30, end = END_EASE.gentle, rough = false } = {}) { /* rough: a move that isn't paced and shows no speeds: only its stops and line */
  const stops = stopsOf(keys), n = stops.length, K = stops.map(s => keys[s.i0]), { segs, rest } = lineOf(K.map(k => k.p));
  const wait = stops.map(s => s.t1 - s.t0), ease = stops.map((_, j) => easeAt(j, n, rest, wait, end));
  let last = 1; const sp = segs.map((_, j) => { for (let i = j ? stops[j].i0 : 0; i <= stops[j].i1; i++) if (keys[i].sp > 0) last = clampSp(keys[i].sp); return last; });
  const T0 = keys[0].t, T1 = keys[keys.length - 1].t, fixed = segs.map((s, j) => stops[j + 1].t0 - stops[j].t1);
  /* the exact times the speeds give, if the keys stand there (to a frame) */
  const least = segs.map((_, j) => leastOf(stops[j + 1].i0 - stops[j].i1 - 1)), plan = !rough && segs.some(s => !s.still) ? share(segs, sp, ease, fixed, T1 - T0 - wait.reduce((a, b) => a + b, 0)) : null;
  const on = stops.map(s => s.t0), off = stops.map(s => s.t1); let fits = !!plan, k = plan ? plan.k : 1;
  if (plan) {
    const near = (x, y) => Math.abs(x - y) < 0.51 / fps, at = frames(plan.d, segs, Math.round((T1 - T0 - wait.reduce((a, b) => a + b, 0)) * fps), fps, least); let t = T0, held = 0; const a = [], b = [];
    stops.forEach((s, j) => { a.push(t); t += wait[j]; b.push(t); if (j < n - 1) t += plan.d[j]; });
    fits = stops.every((_, j) => { const f = T0 + at[j] / fps + held; held += wait[j]; return Math.abs(f - on[j]) < 0.1 / fps; }); /* (a key nudged by one frame counts as moved) */
    if (fits) stops.forEach((_, j) => { if (near(a[j], on[j])) { on[j] = a[j]; off[j] = b[j]; } }); /* (a stop pushed along to give a tiny stretch its frames stays where it was put) */
  }
  segs.forEach((s, j) => { s.s0 = off[j]; s.d = Math.max(1e-6, on[j + 1] - off[j]); });
  /* each stretch's cruise: what its speed asks, or (keys moved by hand) what its time asks, as if the ones beside it went the same */
  const wide = (j, s) => { const e = ease[j]; return Math.min(e || (j === 0 || j === n - 1 ? 0 : BLEND), s.d / 2); };
  const cr = segs.map((s, j) => (s.still ? 0 : fits && Math.abs(s.d - plan.d[j]) < 0.5 / fps ? k * sp[j] : s.L / (s.d - (ease[j] ? wide(j, s) / 2 : 0) - (ease[j + 1] ? wide(j + 1, s) / 2 : 0))));
  const thru = (j, own) => (ease[j] ? 0 : j === 0 || j === n - 1 ? own : 2 * cr[j - 1] * cr[j] / (cr[j - 1] + cr[j]));
  segs.forEach((s, j) => {
    if (s.still) return;
    s.v0 = thru(j, cr[j]); s.v1 = thru(j + 1, cr[j]); s.e0 = wide(j, s); s.e1 = wide(j + 1, s);
    s.c = (s.L - s.v0 * s.e0 / 2 - s.v1 * s.e1 / 2) / (s.d - s.e0 / 2 - s.e1 / 2);
  });
  if (!fits && plan) {
    /* keys moved by hand: the stretches nobody touched keep their word, the others get the speed they have now. A word stays only where the path laid
       from these speeds puts every key back on its own frame: a time somebody set is never moved by a later change */
    const x = speedsFor(segs, ease, segs.map(s => s.d)), r = segs.map((s, j) => (s.still ? null : [x[j] / sp[j], s.d])).filter(Boolean).sort((a, b) => a[0] - b[0]), half = r.reduce((s, x) => s + x[1], 0) / 2, room = T1 - T0 - wait.reduce((a, b) => a + b, 0);
    let acc = 0; k = r[r.length - 1][0]; for (const [v, w] of r) { acc += w; if (acc >= half) { k = v; break; } }
    const held = stops.map((_, j) => wait.slice(0, j).reduce((a, b) => a + b, 0)), back = v => { const at = frames(share(segs, v, ease, fixed, room).d, segs, Math.round(room * fps), fps, least); return stops.every((s, j) => Math.abs(T0 + at[j] / fps + held[j] - s.t0) < 0.1 / fps); };
    for (const near of [d => 0.1 + 2.5 / (fps * d), d => 0.5 / (fps * d), () => 1e-9]) { const v = segs.map((s, j) => (s.still || Math.abs(x[j] / (k * sp[j]) - 1) <= near(s.d) ? sp[j] : clampSp(x[j] / k))); if (near(1) > 1e-6 && !back(v)) continue; v.forEach((q, j) => { sp[j] = q; }); break; }
  }
  /* how far along: metres, and one unit for a turn on the spot */
  const Q = [0]; segs.forEach((s, j) => Q.push(Q[j] + (s.still ? 1 : s.L)));
  const tab = { keys, stops, segs, sp, k, wait, on, off, fits, along: K.map((q, j) => ({ ...q, t: Q[j] })), T0, T1 }, mark = marksOf(keys);
  /* the lens, roll and focus also follow the marks on the way, each where the camera is at its time */
  tab.glass = mark.some(Boolean) ? [...tab.along, ...keys.filter((_, i) => mark[i]).map(q => { const { j, w } = whereAt(tab, q.t); return { ...q, t: Q[j] + w * (Q[j + 1] - Q[j]) }; })].sort((a, b) => a.t - b.t) : tab.along;
  return tab;
}
/* the stretch and how far into it (0 to 1 by length, d metres) the camera is at time t; at a stop: the stretch before or after it */
function whereAt(tab, t) {
  const { segs, on, off } = tab, n = segs.length;
  if (!n || t <= off[0]) return { j: 0, w: 0, d: 0, rest: true };
  for (let j = 0; j < n; j++) {
    if (t < off[j]) return { j, w: 0, d: 0, rest: true };
    if (t <= on[j + 1]) { const s = segs[j], x = Math.min(1, Math.max(0, (t - s.s0) / s.d)); if (s.still) return { j, w: x * x * (3 - 2 * x), d: 0 }; const d = paceDist(s, t - s.s0); return { j, w: d / s.L, d }; }
  }
  return { j: n - 1, w: 1, d: segs[n - 1].L || 0, rest: true };
}
/* the aim between two stops that look ahead: along the line where the camera is, easing into what each stop itself says */
const headOf = v => [Math.hypot(v[0], v[2]) > 1e-6 ? Math.atan2(v[0], v[2]) : null, Math.asin(Math.max(-1, Math.min(1, v[1] / (len(v) || 1))))];
const turnTo = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
const smooth = u => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
function aheadAt(s, a, b, p, w, d) {
  const way = x => { const h = s.L * 1e-3 + 1e-6, u = Math.max(0, Math.min(s.L, x)), v = sub(arcAt(s, Math.min(s.L, u + h)), arcAt(s, Math.max(0, u - h))); return headOf(v); };
  const [y, e] = way(d), A = headOf(sub(a.tg, a.p)), B = headOf(sub(b.tg, b.p)), W0 = way(0), W1 = way(s.L), in0 = 1 - smooth(w / 0.35), in1 = 1 - smooth((1 - w) / 0.35);
  const off = (k, m, i) => (k[i] === null || m[i] === null ? 0 : i ? k[i] - m[i] : turnTo(m[i], k[i]));
  const yaw = (y === null ? A[0] || 0 : y) + off(A, W0, 0) * in0 + off(B, W1, 0) * in1, up = e + off(A, W0, 1) * in0 + off(B, W1, 1) * in1, far = len(sub(a.tg, a.p)) * (1 - w) + len(sub(b.tg, b.p)) * w;
  return [p[0] + Math.sin(yaw) * Math.cos(up) * far, p[1] + Math.sin(up) * far, p[2] + Math.cos(yaw) * Math.cos(up) * far];
}
export function poseAt(tab, t) {
  const { segs, along } = tab;
  if (!segs.length) { const k = along[0]; return { p: k.p.slice(), tg: k.tg.slice(), f: k.f, roll: k.roll || 0, fd: typeof k.fd === 'number' ? k.fd : len(sub(k.p, k.tg)) }; }
  const { j, w, d } = whereAt(tab, t), s = segs[j], q = along[j].t + w * (along[j + 1].t - along[j].t);
  const p = w <= 0 ? along[j].p.slice() : w >= 1 ? along[j + 1].p.slice() : s.still ? along[j].p.map((v, i) => v + (along[j + 1].p[i] - v) * w) : arcAt(s, d);
  const a = along[j], b = along[j + 1], glass = tab.glass, at = f => sampleField(glass, q, f, 'natural', true);
  const r = { p, tg: (s.still && turnRound(a, b, w)) || sampleField(along, q, 'tg', 'natural', true), f: sampleLens(glass, q, 'natural', true), roll: glass.every(k => typeof k.roll === 'number') ? at('roll')[0] : 0 };
  if ((a.ah || b.ah) && !s.still && w > 0 && w < 1) { const g = aheadAt(s, a, b, p, w, d), u = a.ah && b.ah ? 1 : a.ah ? 1 - smooth(w) : smooth(w); r.tg = r.tg.map((v, i) => v + (g[i] - v) * u); }
  r.fd = glass.every(k => typeof k.fd === 'number') ? Math.max(0.05, at('fd')[0]) : len(sub(r.p, r.tg));
  return r;
}
/* ---- a way of its own ----
   The camera travelled with somebody who was deleted: their run is still in the way between two stops, though nobody is there to give it. The stop before it
   then has `way`: { id, d: [[u, 6 numbers], ...] }, how far the camera (3) and its aim (3) are off the plain line, u of the way there in time (0 to 1; three
   more numbers where the lens, roll and focus are off too), and the stop it leads to has `wayIn`: the same id. So it goes along when either stop is moved or
   gets another time, and counts for nothing once another stop comes between them or one of the two goes. Older builds leave it alone and draw the plain line */
const wayKeys = new WeakMap(), WAY_OFF = [...Array(6).fill(2e-3), 0.02, 0.02, 0.01], WAY_ROWS = 1200;
const wayFor = d => { let k = wayKeys.get(d); if (!k) wayKeys.set(d, k = d.map(([t, ...v]) => ({ t, v }))); return k; };
/* the key a way leads to from key i, or -1 */
export function wayEnd(keys, i) { if (!keys[i].way) return -1; let j = i + 1; while (j < keys.length && keys[j].on) j++; return j < keys.length && keys[j].wayIn === keys[i].way.id ? j : -1; }
/* pose r of the plain line at time t, moved to where the camera's own way goes. u: t as the keys count it, real: the other way round (an older move eases over
   its whole length) */
export function alongWay(keys, r, t, u = t, real = x => x) {
  if (!keys.some(k => k.way)) return r; let i = -1; for (let n = 0; n < keys.length && keys[n].t <= u + 1e-9; n++) if (!keys[n].on) i = n;
  const j = i < 0 ? -1 : wayEnd(keys, i); if (j < 0) return r; const a = real(keys[i].t), z = real(keys[j].t), off = x => sampleField(wayFor(keys[i].way.d), x, 'v', 'natural'), w = (t - a) / (z - a), v = off(w);
  if (v.length > 6 && j > i + 1) { /* a lens mark says the lens the picture has: the way adds nothing there, and less and less towards it */
    let lo = 0, hi = 1, A = null, B = null; for (let n = i + 1; n < j; n++) { const x = (real(keys[n].t) - a) / (z - a); if (x <= w) { lo = x; A = x; } else { hi = B = x; break; } }
    if (A !== null || B !== null) { const p = A === null ? null : off(A), q = B === null ? null : off(B), c = hi > lo ? (w - lo) / (hi - lo) : 0; for (let m = 6; m < 9; m++) v[m] -= (p ? p[m] * (1 - c) : 0) + (q ? q[m] * c : 0); }
  }
  const q = { ...r, p: r.p.map((x, n) => x + v[n]), tg: r.tg.map((x, n) => x + v[3 + n]) }; if (v.length > 6) { q.f = Math.min(LENS_MAX, Math.max(LENS_MIN, r.f + v[6])); q.roll = r.roll + v[7]; q.fd = Math.max(0.05, r.fd + v[8]); } else if (!keys.every(k => typeof k.fd === 'number')) q.fd = len(sub(q.p, q.tg));
  return q;
}
/* what way d is off the plain line at u: 9 numbers */
export const wayOff = (d, u) => { const v = sampleField(wayFor(d), u, 'v', 'natural'); return v.length > 6 ? v : [...v, 0, 0, 0]; };
/* the key the way that key i stands on starts at (i: a mark between two stops), or -1 */
export function wayFrom(keys, i) { let a = i; while (a >= 0 && keys[a].on) a--; return a >= 0 && a < i && wayEnd(keys, a) > i ? a : -1; }
/* two stops with a way of its own between them stay two, also where they have become the very same pose (a lens set, another subject): a fifth of a millimetre */
export function apart(keys) {
  keys.forEach((k, i) => { const j = wayEnd(keys, i); if (j < 0 || !same(k, keys[j])) return; const v = clone(keys[j]); for (let m = j; m < keys.length && (m === j || (!keys[m].wayIn || keys[m].wayIn === v.wayIn)) && same(keys[m], v); m++) keys[m].p[0] = r4(keys[m].p[0] + 2e-4); });
}
/* rows [u, 9 numbers] at many moments -> the few a smooth curve needs to be within WAY_OFF of all of them; null: the plain line is as good */
export function thinWay(rows) {
  const past = (a, b, lim) => { let m = 0; for (let n = 0; n < b.length; n++) m = Math.max(m, Math.abs(a[n] - b[n]) / lim[n]); return m; }, zero = Array(9).fill(0);
  if (rows.every(r => past(zero, r.slice(1), WAY_OFF) <= 1)) return null;
  const all = rows.some(r => past(zero, [0, 0, 0, 0, 0, 0, ...r.slice(7)], WAY_OFF) > 1) ? rows : rows.map(r => r.slice(0, 7)), V = all.map(r => r.slice(1));
  for (let by = 1; ; by *= 2) {
    const lim = WAY_OFF.map(v => v * by); let at = [0, all.length - 1];
    for (;;) {
      const ks = at.map(i => ({ t: all[i][0], v: V[i] })), more = [];
      for (let n = 0; n < at.length - 1; n++) { let w = 1, x = -1; for (let i = at[n] + 1; i < at[n + 1]; i++) { const e = past(sampleField(ks.slice(Math.max(0, n - 1), n + 3), all[i][0], 'v', 'natural'), V[i], lim); if (e > w) { w = e; x = i; } } if (x >= 0) more.push(x); }
      if (!more.length) return at.map(i => [Math.round(all[i][0] * 1e7) / 1e7, ...V[i].map(r4)]);
      at = [...at, ...more].sort((a, b) => a - b); if (at.length > WAY_ROWS) break;
    }
  }
}
/* takes out what belongs to no way any more, and brings a way that lost its neighbour back onto the stop it now begins or ends at */
export function tidyWays(keys) {
  if (!keys.some(k => k.way || 'wayIn' in k)) return; apart(keys); const st = stopsOf(keys), of = st.map(s => ({ ...s, to: wayEnd(keys, s.i1) }));
  of.forEach((s, n) => { const into = n > 0 && of[n - 1].to >= 0; for (let i = s.i0; i <= s.i1; i++) { if (s.to < 0) delete keys[i].way; else if (!keys[i].way || keys[i].way.id !== keys[s.i1].way.id) keys[i].way = clone(keys[s.i1].way); if (!into) delete keys[i].wayIn; } });
  of.forEach((s, n) => {
    if (s.to < 0) return; const d = keys[s.i1].way.d, a = d[0].slice(1), b = d[d.length - 1].slice(1), far = v => v.some(x => Math.abs(x) > 1e-3), e = of[n + 1], loose = [s.i1 > s.i0 || !(n > 0 && of[n - 1].to >= 0) ? a : a.map(() => 0), e.i1 > e.i0 || e.to < 0 ? b : b.map(() => 0)];
    if (!far(loose[0]) && !far(loose[1])) return; const way = { id: keys[s.i1].way.id, d: d.map(([u, ...v]) => [u, ...v.map((x, i) => r4(x - loose[0][i] * (1 - u) - loose[1][i] * u))]) }; for (let i = s.i0; i <= s.i1; i++) keys[i].way = clone(way);
  });
}
/* as a file has it: a damaged one goes */
export const goodWay = w => !!w && typeof w === 'object' && Number.isInteger(w.id) && Array.isArray(w.d) && w.d.length > 1 && w.d.length <= 2 * WAY_ROWS && w.d.every((r, i) => Array.isArray(r) && (r.length === 7 || r.length === 10) && r.length === w.d[0].length && r.every(v => Number.isFinite(v) && Math.abs(v) < 1e6) && (!i || r[0] > w.d[i - 1][0])) && w.d[0][0] === 0 && w.d[w.d.length - 1][0] === 1;
/* metres a second at time t */
export function speedAt(tab, t) {
  const h = 1e-3, at = x => { const w = whereAt(tab, x); let s = 0; for (let j = 0; j < w.j; j++) s += tab.segs[j].L; return s + w.d; };
  const a = Math.max(tab.T0, t - h), b = Math.min(tab.T1, t + h); return b > a ? (at(b) - at(a)) / (b - a) : 0;
}
/* the way the line runs at stop j (a unit vector), or null where it has none */
export function wayAt(tab, j) {
  const { segs } = tab, go = segs[j] && !segs[j].still ? segs[j].C : segs[j - 1] && !segs[j - 1].still ? segs[j - 1].A.map((v, i) => 3 * v + 2 * segs[j - 1].B[i] + segs[j - 1].C[i]) : null;
  const l = go ? len(go) : 0; return l > 1e-9 ? go.map(v => v / l) : null;
}

/* ---- changes. Each gives new keys (the old ones are never written to) that start and end when the path did, or null: no room for them ---- */

/* one entry per stop, to change and put back with retime: { k: its key, wait, sp: the speed after it, dur: how long the way to the next takes now,
   L: how long that way is, marks: [{ w, k }] the marks on it, w: how far along (0 to 1) } */
export function open(keys, o) {
  const tab = pathTable(keys, o), round = v => { const w = SPEEDS[speedWord(v)]; return Math.abs(v / w - 1) < 0.2 ? w : v; }, own = isPaced(keys); /* a path that had no speeds yet gets plain words where they are near */
  const list = tab.stops.map((s, j) => ({ k: clone(keys[s.i0]), wait: tab.wait[j], sp: j < tab.sp.length ? (own ? tab.sp[j] : round(tab.sp[j])) : 1, dur: j < tab.segs.length ? tab.segs[j].d : 0, L: j < tab.segs.length ? tab.segs[j].L : 0, marks: [] }));
  marksOf(keys).forEach((m, i) => { if (m) { const { j, w } = whereAt(tab, keys[i].t); list[j].marks.push({ w, k: clone(keys[i]) }); } }); return list;
}
/* a stop taken in on the way after stop j, w of the way along (0 to 1), or taken out: the marks stay where they are on the line */
export function takeIn(list, j, w, stop, part = w) { /* part: how far along in time: seconds that were set are shared out */
  const a = list[j], sec = a.k.sec; if (sec) { a.k.sec = r4(sec * part); stop.k.sec = r4(sec * (1 - part)); }
  const M = a.marks || []; stop.marks = M.filter(m => m.w > w).map(m => ({ ...m, w: (m.w - w) / (1 - w) })); a.marks = M.filter(m => m.w < w).map(m => ({ ...m, w: m.w / w })); list.splice(j + 1, 0, stop); return list;
}
export function takeOut(list, j) {
  const a = list[j - 1], b = list[j]; if (a) { if (a.k.sec && b.k.sec && j < list.length - 1) a.k.sec = r4(a.k.sec + b.k.sec); else delete a.k.sec; }
  if (a && j < list.length - 1) { const c = a.L + b.L > 0 ? a.L / (a.L + b.L) : 0.5; a.dur += b.dur; a.marks = [...(a.marks || []).map(m => ({ ...m, w: m.w * c })), ...(b.marks || []).map(m => ({ ...m, w: c + m.w * (1 - c) }))]; a.L += b.L; } else if (a) a.marks = [];
  list.splice(j, 1); const c = list[j];
  if (a && c && same(a.k, c.k)) { /* there and back to the very same place: one stop now, and the camera waits there as long as the way took */
    a.wait = (a.wait || 0) + (a.dur || 0) + (c.wait || 0); a.sp = c.sp; a.dur = c.dur; a.L = c.L; a.marks = c.marks; for (const f of ['sec', 'way']) if (c.k[f]) a.k[f] = c.k[f]; else delete a.k[f]; list.splice(j, 1);
  }
  return list;
}
/* how far along its way (0 to 1 by length) the camera is at time t */
export const wayPart = (tab, t, n) => { const q = whereAt(tab, t); return n === undefined || q.j === n ? q.w : q.j < n ? 0 : 1; }; /* n: along stretch n only (it comes to a stop a part of a frame before or after its key) */
/* the turns on the spot, in whole frames (so they are read back as they were laid): what they ask, less where the stretches under way would get under
   LEAST seconds each (in a very short move: under 40% of it together); alone they fill the move */
const LEAST = 0.2;
function turnFrames(ask, segs, moving, fps, least) {
  const at = ask.map((v, j) => (segs[j].still ? j : -1)).filter(j => j >= 0), go = segs.length - at.length, all = at.reduce((a, j) => a + ask[j], 0); if (!at.length) return ask;
  const small = Math.ceil(Math.min(LEAST * fps, 0.4 * moving / go)), most = go ? Math.max(MIN_FRAMES * at.length, moving - segs.reduce((a, s, j) => a + (s.still ? 0 : Math.max(least[j], small)), 0)) : moving; if (go ? all <= most : all === most) return ask;
  const over = most - MIN_FRAMES * at.length, sum = all - MIN_FRAMES * at.length, out = ask.slice(); let acc = 0, done = 0;
  at.forEach((j, i) => { acc += sum > 0 ? (ask[j] - MIN_FRAMES) * over / sum : over / at.length; const v = i === at.length - 1 ? over - done : Math.round(acc) - done; done += v; out[j] = MIN_FRAMES + v; });
  return out;
}
const leasts = list => list.slice(0, -1).map(s => leastOf((s.marks || []).length));
/* how long each stretch of a list takes: { d: seconds, moving: frames under way, wait: frames, sp }, or null: no room */
function planOf(list, t0, t1, { fps = 30, end = END_EASE.gentle } = {}) {
  const n = list.length, F = Math.round((t1 - t0) * fps); if (n < 2) return null;
  const { segs, rest } = lineOf(list.map(s => s.k.p)), wait = list.map(s => Math.max(0, Math.round((s.wait || 0) * fps)));
  const least = leasts(list), moving = F - wait.reduce((a, b) => a + b, 0); if (moving < least.reduce((a, b) => a + b, 0)) return null;
  const ease = list.map((_, j) => easeAt(j, n, rest, wait, end));
  const turn = list.slice(0, -1).map((s, j) => (segs[j].still ? Math.max(least[j], Math.round((s.dur || 0.5) * fps)) : 0)), fixed = turnFrames(turn, segs, moving, fps, least).map(v => v / fps);
  const sp = list.map(s => clampSp(s.sp || 1)), { d, k } = share(segs, sp, ease, fixed, moving / fps);
  return { d, k, moving, wait, sp, segs, ease, least };
}
export function retime(list, t0, t1, o = {}) {
  if (list.some(s => s.k.sec)) { list = list.map((s, j) => { const x = { ...s, k: { ...s.k } }; if (j === list.length - 1) delete x.k.sec; return x; }); keepSecs(list, t0, t1, o); }
  const plan = planOf(list, t0, t1, o); if (!plan) return null;
  const { d, segs, moving, wait, sp, least } = plan, fps = o.fps || 30, f0 = Math.round(t0 * fps), at = frames(d, segs, moving, fps, least);
  const out = []; let held = 0;
  list.forEach((s, j) => {
    const f = f0 + at[j] + held, k = { ...clone(s.k), sp: sp[j] }; out.push({ ...k, t: f / fps });
    if (wait[j]) { held += wait[j]; out.push({ ...clone(k), t: (f + wait[j]) / fps }); }
  });
  for (const k of out) { delete k.on; delete k.cut; }
  return list.some(s => s.marks && s.marks.length) ? withMarks(out, list, o) : out;
}
/* the marks back between the stops, on the frame at which the camera gets to them. One with no frame left for it goes */
function withMarks(keys, list, o) {
  const fps = o.fps || 30, tab = pathTable(keys, o), out = keys.slice(); let j = -1;
  list.forEach((s, i) => {
    if (!i || !same(list[i - 1].k, s.k)) j++; const M = (s.marks || []).slice().sort((x, y) => x.w - y.w); if (!M.length || !tab.stops[j + 1] || (list[i + 1] && same(s.k, list[i + 1].k))) return; /* (two stops at the very same place are one, with no way between them) */
    const a = Math.round(keys[tab.stops[j].i1].t * fps), b = Math.round(keys[tab.stops[j + 1].i0].t * fps); let was = a;
    M.forEach((m, i) => {
      let lo = tab.off[j], hi = tab.on[j + 1]; for (let r = 0; r < 40; r++) { const t = (lo + hi) / 2; if (whereAt(tab, t).w < m.w) lo = t; else hi = t; }
      const f = Math.min(b - (M.length - i), Math.max(was + 1, Math.round(hi * fps))); if (f <= was) return; was = f; const c = poseAt(tab, f / fps); out.push({ ...clone(m.k), p: c.p, tg: c.tg, sp: keys[tab.stops[j].i1].sp, on: true, t: f / fps });
    });
  });
  for (const k of out) if (k.on) delete k.ah; return out.sort((x, y) => x.t - y.t);
}
/* the marks' places made again on the line as it is now (its times stay) */
export function placeMarks(keys, o) { const mark = marksOf(keys); if (!mark.some(Boolean)) return keys; const tab = pathTable(keys, o); keys.forEach((k, i) => { if (mark[i]) { const c = poseAt(tab, k.t); k.p = c.p; k.tg = c.tg; } }); return keys; }
/* all stretches at one speed say Normal: three times Fast would be no faster, the shot is as long as it was */
export function level(list) { const v = list.slice(0, -1).map(s => s.sp), one = v.every(x => Math.abs(x / v[0] - 1) < 1e-6); if (one) for (const s of list) s.sp = 1; return one; }
/* gives stretch j as near to `sec` seconds as there is room for (a turn on the spot too). The others share what is left at the speeds they have next
   to each other; one that would get under LEAST seconds keeps that (or the less it had), and turns on the spot keep their time while the rest has
   room. Returns the seconds it got, or 0: no room at all */
export function lasting(list, j, sec, t0, t1, o = {}) {
  const now = planOf(list, t0, t1, o); if (!now) return 0; const { segs, d, least } = now, fps = o.fps || 30; if (segs.length < 2) return d[j];
  const set = new Map(segs.map((_, i) => [i, list[i].k.sec]).filter(([i, v]) => i !== j && v > 0)), low = lows(d, fps, least), taken = segs.reduce((s, _, i) => s + (i === j ? 0 : set.get(i) || low[i]), 0);
  set.set(j, Math.max(least[j] / fps, Math.min(sec, now.moving / fps - taken))); give(list, set, now, fps);
  return planOf(list, t0, t1, o).d[j];
}
const lows = (d, fps, least) => d.map((v, j) => Math.max(least[j] / fps, v > LEAST - 0.5 / fps ? LEAST : v));
/* the stretches with seconds of their own get them */
export function keepSecs(list, t0, t1, o = {}) {
  const now = planOf(list, t0, t1, o); if (!now || now.segs.length < 2) return; const set = new Map(now.segs.map((_, i) => [i, list[i].k.sec]).filter(x => x[1] > 0)); if (set.size) give(list, set, now, o.fps || 30);
}
/* set: stretch -> seconds. Too many for the room: all of them shrink by the same part; nothing else to take the rest: they share all of it */
function give(list, set, now, fps) {
  const { segs, ease, d, least: few } = now, n = segs.length, room = now.moving / fps, sum = (a, f) => a.reduce((s, i) => s + f(i), 0), at = [...set.keys()], rest = segs.map((_, i) => i).filter(i => !set.has(i));
  const low = lows(d, fps, few), S = rest.filter(i => segs[i].still), M = rest.filter(i => !segs[i].still), most = room - sum(rest, i => low[i]), asked = sum(at, i => set.get(i)); let by1 = !rest.length || asked > most ? most / asked : 1;
  for (let r = 0, held = by1 < 1 ? at.filter(i => set.get(i) * by1 < few[i] / fps) : []; r < n && held.length && held.length < at.length; r++) { /* what a stretch keeps for its lens marks comes off the other set ones, not off the rest */
    by1 = Math.max(0, most - sum(held, i => few[i] / fps)) / sum(at.filter(i => !held.includes(i)), i => set.get(i)); const more = at.filter(i => held.includes(i) || set.get(i) * by1 < few[i] / fps); if (more.length === held.length) break; held = more; }
  const want = new Map(at.map(i => [i, Math.max(few[i] / fps, set.get(i) * by1)])), all = sum(at, i => want.get(i));
  const had = sum(S, i => d[i]), least = sum(S, i => low[i]), turns = !S.length ? 0 : M.length ? Math.min(had, room - all - sum(M, i => low[i])) : room - all;
  for (const i of S) list[i].dur = turns >= had || had - least < 1e-9 ? d[i] * turns / had : low[i] + (d[i] - low[i]) * (turns - least) / (had - least);
  const own = at.filter(i => !segs[i].still); for (const i of at) if (segs[i].still) list[i].dur = want.get(i);
  if (M.length || own.length > 1) {
    const sp = now.sp.slice(), pin = new Map(own.map(i => [i, want.get(i)])), left = room - turns - sum(at.filter(i => segs[i].still), i => want.get(i)); let k = now.k;
    for (let r = 0; r < n; r++) {
      const free = M.filter(i => !pin.has(i)), held = sum([...pin.keys()], i => pin.get(i));
      for (let q = 0; q < 60; q++) {
        const ends = segs.map((_, i) => endsOf(i, n + 1, sp, ease)); let off = 0;
        if (free.length) { let lo = 1e-9, hi = 1e9; for (let i = 0; i < 70; i++) { const m = Math.sqrt(lo * hi); if (sum(free, x => takes(segs[x].L, m * sp[x], ends[x])) > left - held) lo = m; else hi = m; } k = hi; }
        for (const [i, v] of pin) { const x = cruise(segs[i].L, v, ends[i]) / k; off = Math.max(off, Math.abs(x / sp[i] - 1)); sp[i] = x; }
        if (off < 1e-7) break;
      }
      const ends = segs.map((_, i) => endsOf(i, n + 1, sp, ease)), tiny = free.filter(i => takes(segs[i].L, k * sp[i], ends[i]) < low[i] - 1e-6); if (!tiny.length) break; for (const i of tiny) pin.set(i, low[i]);
    }
    const go = sp.slice(0, n).filter((_, i) => !segs[i].still), big = Math.max(...go), small = Math.min(...go), by = small < SPEED_MIN ? SPEED_MIN / small : big > SPEED_MAX ? SPEED_MAX / big : 1; /* (next to each other is what counts) */
    for (let i = 0; i < n; i++) if (!segs[i].still && (pin.has(i) || by !== 1)) list[i].sp = clampSp(Number((sp[i] * by).toPrecision(7)));
  }
}
/* the longest wait stop j can have */
export const waitRoom = (list, j, t0, t1, fps) => Math.max(0, Math.floor(((t1 - t0) - list.reduce((s, x, i) => s + (i === j ? 0 : x.wait || 0), 0) - leasts(list).reduce((s, f) => s + Math.max(f / fps, 0.2), 0)) * fps + 1e-6) / fps);
/* the stops that look ahead look along the line again */
export function lookAhead(list) {
  if (!list.some(s => s.k.ah)) return list;
  const { segs } = lineOf(list.map(s => s.k.p));
  list.forEach((s, j) => { if (!s.k.ah) return; const d = wayAt({ segs }, j); if (!d) return; const far = Math.max(1, len(sub(s.k.tg, s.k.p))); s.k.tg = s.k.p.map((v, i) => Math.round((v + d[i] * far) * 1e4) / 1e4); });
  return list;
}

/* a freehand line as a few stops: the shake of the hand taken out, then only the points that hold the shape (at most `most`) */
export function fewStops(pts, most = 9) {
  let a = pts.filter((p, i) => !i || len(sub(p, pts[i - 1])) > 1e-6); if (a.length < 3) return a;
  let L = 0; const S = a.map((p, i) => (i ? (L += len(sub(p, a[i - 1]))) : 0)), N = 96;
  let q = Array.from({ length: N + 1 }, (_, i) => { const s = L * i / N; let j = 1; while (j < a.length - 1 && S[j] < s) j++; const w = S[j] > S[j - 1] ? (s - S[j - 1]) / (S[j] - S[j - 1]) : 0; return a[j - 1].map((v, m) => v + (a[j][m] - v) * w); });
  for (let r = 0; r < 3; r++) q = q.map((p, i) => (i && i < N ? p.map((v, m) => (q[i - 1][m] + 2 * v + q[i + 1][m]) / 4) : p));
  const off = (p, x, y) => { const v = sub(y, x), l = dot(v, v), u = l ? Math.min(1, Math.max(0, dot(sub(p, x), v) / l)) : 0; return len(sub(p, x.map((c, i) => c + v[i] * u))); };
  /* the next stop goes where the curve through the ones so far is furthest from what was drawn; then each is moved along to where it holds the shape best */
  const near = keep => {
    const C = linePts(keep.map(i => q[i]), 12); let far = 0, at = -1;
    for (let s = 0; s < keep.length - 1; s++) for (let i = keep[s] + 1; i < keep[s + 1]; i++) { let m = Infinity; for (let u = s * 12; u < s * 12 + 12; u++) m = Math.min(m, off(q[i], C[u], C[u + 1])); if (m > far) { far = m; at = i; } }
    return { far, at };
  };
  const keep = [0, N], fine = L * 0.006 + 0.03; let now = near(keep);
  while (keep.length < most && now.far > fine) {
    keep.push(now.at); keep.sort((x, y) => x - y); now = near(keep);
    for (let r = 0, moved = true; moved && r < 4; r++) { moved = false; for (let s = 1; s < keep.length - 1; s++) for (const d of [-6, 6, -2, 2]) { const i = keep[s] + d; if (i <= keep[s - 1] + 1 || i >= keep[s + 1] - 1) continue; const was = keep[s]; keep[s] = i; const x = near(keep); if (x.far < now.far - 1e-6) { now = x; moved = true; } else keep[s] = was; } }
  }
  return keep.map(i => q[i]);
}

/* the curve through these places as points to draw */
export function linePts(P, per = 20) {
  if (P.length < 2) return P.map(p => p.slice());
  const out = []; lineOf(P).segs.forEach(c => { for (let i = 0; i < per; i++) { const u = i / per; out.push(c.D.map((v, m) => ((c.A[m] * u + c.B[m]) * u + c.C[m]) * u + v)); } });
  out.push(P[P.length - 1].slice()); return out;
}
/* labels that want to stand at xs (in order), each `gap` wide, kept apart between lo and hi: every one as near to its place as the others allow */
export function spread(xs, gap, lo, hi) {
  const n = xs.length; if (!n) return []; const g = n > 1 ? Math.min(gap, (hi - lo) / (n - 1)) : gap, runs = [];
  xs.forEach((x, i) => { runs.push([x - i * g, 1]); while (runs.length > 1 && runs.at(-2)[0] > runs.at(-1)[0]) { const [b, m] = runs.pop(), a = runs.at(-1); a[0] = (a[0] * a[1] + b * m) / (a[1] + m); a[1] += m; } });
  return runs.flatMap(([v, m]) => Array(m).fill(Math.min(Math.max(v, lo), hi - (n - 1) * g))).map((v, i) => v + i * g);
}

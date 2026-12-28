/* Keyframe maths. Pure: no DOM, no three.js, no app state (the frame rate is passed in).
 * A key is { t, ...fields }. A field is a number or an array of numbers, e.g. p:[x,y,z] or f:35.
 * Keys are kept sorted by t. Two keys closer than half a frame count as the same key.
 */
const arr = v => Array.isArray(v) ? v : [v];
const clone = o => JSON.parse(JSON.stringify(o));
const halfFrame = fps => 0.5 / fps;

/* angle v as the same direction at most half a turn from ref (turn: 360, or 2 pi for radians). In one step, never a loop: taking 360 from a senseless
   1e20 leaves it as it was, and a damaged file froze the page (audit A8). What is no number gives ref */
export function wrapNear(v, ref, turn = 360) {
  const to = Number.isFinite(ref) ? ref : 0, d = Number.isFinite(v) ? v - to : NaN, half = turn / 2;
  if (!Number.isFinite(d)) return to;
  if (Math.abs(d) <= half) return v;
  const r = d % turn; return to + (r > half ? r - turn : r < -half ? r + turn : r);
}

/* do two values hold still (every number the same, to a millionth)? */
const same = (a, b) => a.length === b.length && a.every((v, j) => Math.abs(v - b[j]) < 1e-6);
/* slope of field f at key i (Catmull-Rom). Ends are flat, unless natural: then they follow the first/last segment. holds: a key beside a hold
   (the key before or after it has the same value, field by field) is flat too, so the hold stays still instead of bulging out and back. The
   app always asks for it: the camera (two equal keys at 0 s and 4.5 s then a move dipped and drifted through the "held" part: MCP test,
   2026-12-10) and every item (somebody waiting 2 s slid 25 cm back before a 5 m walk; Ali, 2026-12-24: everything stands still). A drawn walk
   path has the same rule in pathCubics */
export function tangent(keys, i, f, natural, holds = false) {
  const n = keys.length, a = arr(keys[i][f]);
  if (holds && ((i > 0 && same(a, arr(keys[i - 1][f]))) || (i < n - 1 && same(a, arr(keys[i + 1][f]))))) return a.map(() => 0);
  if (i === 0 || i === n - 1) {
    if (!natural || n < 2) return a.map(() => 0);
    const j0 = i === 0 ? 0 : n - 2, j1 = j0 + 1, p = arr(keys[j0][f]), q = arr(keys[j1][f]), dt = keys[j1].t - keys[j0].t;
    return a.map((_, j) => dt > 0 ? (q[j] - p[j]) / dt : 0);
  }
  const p = arr(keys[i - 1][f]), q = arr(keys[i + 1][f]), dt = keys[i + 1].t - keys[i - 1].t;
  return a.map((_, j) => dt > 0 ? (q[j] - p[j]) / dt : 0);
}

/* value of field f at time t, always as an array. mode: 'linear', 'smooth', 'natural', anything else = ease in/out at every key. holds: see tangent */
export function sampleField(keys, t, f, mode, holds = false) {
  const n = keys.length, g = i => arr(keys[i][f]);
  if (n === 1 || t <= keys[0].t) return g(0).slice();
  if (t >= keys[n - 1].t) return g(n - 1).slice();
  let i = 0; while (i < n - 2 && t >= keys[i + 1].t) i++;
  const t0 = keys[i].t, t1 = keys[i + 1].t, hh = t1 - t0, s = hh > 0 ? (t - t0) / hh : 1;
  const a = g(i), b = g(i + 1);
  if (mode === 'linear') return a.map((v, j) => v + (b[j] - v) * s);
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const sm = mode === 'smooth' || mode === 'natural', nat = mode === 'natural';
  const m0 = sm ? tangent(keys, i, f, nat, holds) : a.map(() => 0);
  const m1 = sm ? tangent(keys, i + 1, f, nat, holds) : a.map(() => 0);
  return a.map((v, j) => h00 * v + h10 * hh * m0[j] + h01 * b[j] + h11 * hh * m1[j]);
}

/* an item's size at time t: like any field, but where a smooth curve would pass through zero between two keys (from 20 times to 1 it
   did, and turned the item inside out) it stops at the smaller of the two. Any other curve plays exactly as before. holds: see tangent */
export function sampleSize(keys, t, mode, holds = false) {
  const v = sampleField(keys, t, 's', mode, holds), n = keys.length; if (n < 2 || t <= keys[0].t || t >= keys[n - 1].t) return v;
  let i = 0; while (i < n - 2 && t >= keys[i + 1].t) i++;
  const lo = keys[i].s.map((x, j) => Math.min(x, keys[i + 1].s[j])); let through = null;
  return v.map((x, j) => {
    if (!(x < lo[j]) || !(lo[j] > 0)) return x;
    if (!through) { through = lo.map(() => false); for (let q = 1; q < 32; q++) sampleField(keys, keys[i].t + (keys[i + 1].t - keys[i].t) * q / 32, 's', mode, holds).forEach((y, n) => { if (y <= lo[n] * 0.02) through[n] = true; }); }
    return through[j] ? lo[j] : x;
  });
}

/* the lens at time t: like any field, but it never goes past the two keys it is between (100, 24 then 28 mm dipped to 19, and 300, 8, 9 went
   through zero, which turned the picture upside down). Where the curve would, the slopes at the keys beside it are held in; every other
   curve plays exactly as before. holds: see tangent */
export function sampleLens(keys, t, mode, holds = false) {
  const v = sampleField(keys, t, 'f', mode, holds)[0], n = keys.length;
  if (n < 3 || t <= keys[0].t || t >= keys[n - 1].t || (mode !== 'natural' && mode !== 'smooth')) return v;
  const nat = mode === 'natural', F = i => keys[i].f, h = i => keys[i + 1].t - keys[i].t, d = i => (h(i) > 0 ? (F(i + 1) - F(i)) / h(i) : 0), m = i => tangent(keys, i, 'f', nat, holds)[0];
  const curve = (i, s, m0, m1) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * F(i) + (s3 - 2 * s2 + s) * h(i) * m0 + (-2 * s3 + 3 * s2) * F(i + 1) + (s3 - s2) * h(i) * m1; };
  const past = i => {
    if (i < 0 || i >= n - 1) return false; const D = d(i), m0 = m(i), m1 = m(i + 1), in3 = x => (D >= 0 ? x >= 0 && x <= 3 * D : x <= 0 && x >= 3 * D); if (in3(m0) && in3(m1)) return false;
    const lo = Math.min(F(i), F(i + 1)) - 1e-6, hi = Math.max(F(i), F(i + 1)) + 1e-6, A = 3 * (m0 + m1 - 2 * D), B = 2 * (3 * D - 2 * m0 - m1), C = m0, q = B * B - 4 * A * C;
    const at = Math.abs(A) < 1e-12 ? (Math.abs(B) < 1e-12 ? [] : [-C / B]) : q < 0 ? [] : [(-B + Math.sqrt(q)) / (2 * A), (-B - Math.sqrt(q)) / (2 * A)];
    return at.some(s => { if (!(s > 0 && s < 1)) return false; const y = curve(i, s, m0, m1); return y < lo || y > hi; });
  };
  let i = 0; while (i < n - 2 && t >= keys[i + 1].t) i++;
  const P = past(i), P0 = P || past(i - 1), P1 = P || past(i + 1); if (!P0 && !P1) return v;
  const held = j => { const x = m(j), D = [j - 1, j].filter(q => q >= 0 && q < n - 1).map(d); return D.some(q => q * x <= 0) ? 0 : Math.sign(x) * Math.min(Math.abs(x), ...D.map(q => 3 * Math.abs(q))); };
  const y = curve(i, (t - keys[i].t) / h(i), P0 ? held(i) : m(i), P1 ? held(i + 1) : m(i + 1)); return Math.min(Math.max(F(i), F(i + 1)), Math.max(Math.min(F(i), F(i + 1)), y));
}

/* two keys at one place that look opposite ways (more than 120 degrees apart): between them the camera turns, the shorter way round, in place of
   an aim that travels in a straight line through the lens and snaps to the other side. w: 0 to 1, how far. null: not such a pair */
const headOf = v => [Math.hypot(v[0], v[2]) > 1e-6 ? Math.atan2(v[0], v[2]) : null, Math.asin(Math.max(-1, Math.min(1, v[1] / (Math.hypot(...v) || 1))))];
export function turnRound(a, b, w) {
  if (Math.hypot(...a.p.map((v, i) => v - b.p[i])) > 1e-3) return null; const u = a.tg.map((v, i) => v - a.p[i]), v = b.tg.map((x, i) => x - b.p[i]), lu = Math.hypot(...u), lv = Math.hypot(...v);
  if (lu < 1e-6 || lv < 1e-6 || (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv) > -0.5) return null;
  const A = headOf(u), B = headOf(v), y0 = A[0] ?? B[0] ?? 0, y1 = B[0] ?? y0; let d = (y1 - y0) % (2 * Math.PI); if (d > Math.PI + 1e-9) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
  const yaw = y0 + d * w, up = A[1] + (B[1] - A[1]) * w, far = lu + (lv - lu) * w; return [a.p[0] + Math.sin(yaw) * Math.cos(up) * far, a.p[1] + Math.sin(up) * far, a.p[2] + Math.cos(yaw) * Math.cos(up) * far];
}
/* the camera's aim at time t (field tg), turning on the spot where turnRound says so */
export function sampleAim(keys, t, mode, holds = false) {
  const n = keys.length; if (n > 1 && t > keys[0].t && t < keys[n - 1].t) { let i = 0; while (i < n - 2 && t >= keys[i + 1].t) i++; const a = keys[i], b = keys[i + 1], x = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1, r = turnRound(a, b, x * x * (3 - 2 * x)); if (r) return r; }
  return sampleField(keys, t, 'tg', mode, holds);
}

/* index of the key at time t (within half a frame), or -1 */
export function keyIndexAt(keys, t, fps) { const eps = halfFrame(fps); return keys.findIndex(k => Math.abs(k.t - t) < eps); }

/* add a key at t (snapped to a frame), or update the fields of the key already there */
export function setKey(keys, t, vals, fps) {
  t = Math.round(t * fps) / fps;
  const i = keyIndexAt(keys, t, fps);
  if (i >= 0) Object.assign(keys[i], clone(vals));
  else { keys.push({ t, ...clone(vals) }); keys.sort((a, b) => a.t - b.t); }
}

/* the nearest key that is not at time t, or null */
export function neighborKey(keys, t, fps) {
  let best = null;
  for (const k of keys) { if (Math.abs(k.t - t) < halfFrame(fps)) continue; if (!best || Math.abs(k.t - t) < Math.abs(best.t - t)) best = k; }
  return best;
}

/* ---- a steady pace along the position curve (a person's drawn walk path: opts.evenPace) ----
   The curve is the one sampleField draws for 'p' (Hermite with the mode's slopes; straight lines for linear), except that a key beside
   a hold (two keys at one place) gets no slope, so the walker stops on the mark instead of looping past it and back. It is walked by
   arc length: each segment at one cruising speed, arriving at every key at its time. The speed blends into the next segment's over
   PACE_BLEND either side of a key (to the harmonic mean of the two cruises: never more than twice the slower, so no segment has to run
   backwards to make up for it), and eases from and to a standstill over PACE_EASE at the first and last key and either side of a hold.
   Both have no acceleration at their ends (1 - smoothstep), so the speed is smooth everywhere. Rotation and scale are not touched. */
export const PACE_TURNBACK = 120 * Math.PI / 180; /* a key turning the path back more than this is a stop */
export const PACE_DWELL = 0.3; /* seconds a walker stands at a turn-back key while turning round (a quarter of either segment at most) */
export const PACE_EASE = 0.4, PACE_BLEND = 0.25, PACE_HOLD = 1e-3;
const PACE_CELLS = 40; /* arc-length table cells per second of a segment */
const len3 = v => Math.hypot(v[0], v[1], v[2]);
/* the position curve per segment: { t0, h, hold, A, B, C, D } with p(u) = A u^3 + B u^2 + C u + D, u in 0..1 */
export function pathCubics(keys, mode) {
  const n = keys.length, P = keys.map(k => arr(k.p)), out = [];
  const hold = i => i >= 0 && i < n - 1 && len3(P[i + 1].map((v, j) => v - P[i][j])) < PACE_HOLD;
  const sm = mode === 'smooth' || mode === 'natural', nat = mode === 'natural';
  /* a key where the path turns back (more than PACE_TURNBACK between the way in and the way out) is a stop too: no slope, and the walker
     comes to a standstill there and sets off again, as at a hold (a there-and-back passed at full speed reversed in one sample) */
  const back = i => { if (i <= 0 || i >= n - 1) return false; const a = P[i].map((v, j) => v - P[i - 1][j]), b = P[i + 1].map((v, j) => v - P[i][j]), la = len3(a), lb = len3(b); return la > PACE_HOLD && lb > PACE_HOLD && (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) < Math.cos(PACE_TURNBACK) * la * lb; };
  const slope = i => (!sm || hold(i - 1) || hold(i) || back(i) ? [0, 0, 0] : tangent(keys, i, 'p', nat));
  for (let i = 0; i < n - 1; i++) {
    const a = P[i], b = P[i + 1], hh = keys[i + 1].t - keys[i].t, D = a.slice();
    let A, B, C;
    if (mode === 'linear' || hold(i)) { A = [0, 0, 0]; B = [0, 0, 0]; C = b.map((v, j) => v - a[j]); }
    else {
      const m0 = slope(i).map(v => v * hh), m1 = slope(i + 1).map(v => v * hh);
      C = m0; B = a.map((v, j) => -3 * v - 2 * m0[j] + 3 * b[j] - m1[j]); A = a.map((v, j) => 2 * v + m0[j] - 2 * b[j] + m1[j]);
    }
    out.push({ t0: keys[i].t, h: hh, hold: hold(i), back0: back(i), A, B, C, D });
  }
  return out;
}
const cubAt = (c, u) => [0, 1, 2].map(j => ((c.A[j] * u + c.B[j]) * u + c.C[j]) * u + c.D[j]);
const cubSpeed = (c, u) => Math.hypot(...[0, 1, 2].map(j => (3 * c.A[j] * u + 2 * c.B[j]) * u + c.C[j])); /* |dp/du| */
/* arc length along each segment: nodes every 1/M of u with the length so far (S) and |dp/du| (V), 3-point Gauss per cell */
export function arcTable(c) {
  const M = Math.max(8, Math.min(400, Math.ceil(c.h * PACE_CELLS))), S = new Float64Array(M + 1), V = new Float64Array(M + 1), du = 1 / M;
  const g = [0.5 - Math.sqrt(0.15), 0.5, 0.5 + Math.sqrt(0.15)], w = [5 / 18, 8 / 18, 5 / 18];
  V[0] = cubSpeed(c, 0);
  for (let j = 0; j < M; j++) { let s = 0; for (let q = 0; q < 3; q++) s += w[q] * cubSpeed(c, (j + g[q]) * du); S[j + 1] = S[j] + s * du; V[j + 1] = cubSpeed(c, (j + 1) * du); }
  return { M, S, V, L: S[M] };
}
/* each segment's total turn of direction over the floor (radians): Draw walk path walks a segment that turns fast more slowly */
export const pathTurns = (keys, mode) => pathCubics(keys, mode).map(c => {
  if (c.hold) return 0; let th = 0, prev = null;
  for (let j = 0; j <= 96; j++) { const u = j / 96, d = [0, 2].map(k => (3 * c.A[k] * u + 2 * c.B[k]) * u + c.C[k]); if (Math.hypot(d[0], d[1]) < 1e-9) continue; const a = Math.atan2(d[0], d[1]); if (prev != null) { let x = a - prev; x -= 2 * Math.PI * Math.round(x / (2 * Math.PI)); th += Math.abs(x); } prev = a; }
  return th;
});
export const PACE_TURN = 6; /* rad/s: the fastest a drawn segment turns on average (a tight turn is walked or run slower, as people do) */
/* each segment's length (m): what Draw walk path times its keys by */
export const pathLengths = (keys, mode) => pathCubics(keys, mode).map(c => (c.hold ? 0 : arcTable(c).L));
const easeInt = x => x - x * x * x + x * x * x * x / 2; /* the integral of 1 - smoothstep from 0 to x (x in 0..1; 0.5 at 1) */
/* the table pacePoint walks. Per segment: the curve, its arc table and its speed plan (from s0 for d seconds; v0, v1: the speed at its two
   keys; e0, e1: how long the blend or ease at each takes; c: the cruise that makes it arrive on time). tol (s, under a frame): how far
   the walker may pass a key before or after its time so the segments of one walk (between two keys they stand still at) keep one
   speed: key times are snapped to frames, which alone would make a short segment a few percent faster or slower than the next. Each
   key is passed at the time a single steady speed over the whole walk would pass it, kept within tol of its own time; the keys they
   stand still at (the first, the last, either side of a hold) are kept exactly */
export function paceTable(keys, mode, tol = 0) {
  const segs = pathCubics(keys, mode), n = keys.length;
  for (const c of segs) { if (c.hold || !(c.h > 0)) { c.L = 0; continue; } Object.assign(c, arcTable(c)); if (c.L < PACE_HOLD) c.L = 0; }
  const still = k => k <= 0 || k >= n - 1 || !segs[k - 1].L || !segs[k].L || segs[k].back0; /* a key the walker stands still at (or turns back at) */
  const tau = keys.map(k => k.t);
  for (let a = 0; a < n - 1; ) {
    let b = a + 1; while (!still(b)) b++;
    if (b - a > 1 && segs[a].L) {
      const wa = Math.min(PACE_EASE, segs[a].h / 2), wb = Math.min(PACE_EASE, segs[b - 1].h / 2);
      let R = 0; for (let i = a; i < b; i++) R += segs[i].L;
      const v = R / (keys[b].t - keys[a].t - wa / 2 - wb / 2);
      for (let k = a + 1, S = 0; k < b; k++) { S += segs[k - 1].L; const ideal = keys[a].t + wa / 2 + S / v; tau[k] = Math.min(Math.max(ideal, keys[k].t - tol), keys[k].t + tol); }
    }
    a = b;
  }
  /* at a turn-back key they stand still a moment (PACE_DWELL, centred on its time), turning round: set off again while still turning, a
     foot in the air went into the floor */
  const dw = keys.map((k, i) => (i > 0 && i < n - 1 && segs[i].back0 && segs[i - 1].L && segs[i].L ? Math.min(PACE_DWELL, segs[i - 1].h / 4, segs[i].h / 4) / 2 : 0));
  segs.forEach((c, i) => { c.s0 = tau[i] + dw[i]; c.d = tau[i + 1] - dw[i + 1] - c.s0; });
  const width = (k, c) => Math.min(still(k) ? PACE_EASE : PACE_BLEND, c.d / 2);
  /* each segment's cruise as if its moving neighbours went at the same speed: its length over its time less half of each ease */
  const cr = segs.map((c, i) => (c.L ? c.L / (c.d - (still(i) ? width(i, c) / 2 : 0) - (still(i + 1) ? width(i + 1, c) / 2 : 0)) : 0));
  const vk = k => (still(k) ? 0 : 2 * cr[k - 1] * cr[k] / (cr[k - 1] + cr[k]));
  segs.forEach((c, i) => {
    if (!c.L) return;
    c.v0 = vk(i); c.v1 = vk(i + 1); c.e0 = width(i, c); c.e1 = width(i + 1, c);
    c.c = (c.L - c.v0 * c.e0 / 2 - c.v1 * c.e1 / 2) / (c.d - c.e0 / 2 - c.e1 / 2);
  });
  return { keys: keys.map(k => ({ t: k.t, p: arr(k.p).slice() })), tau: segs.map(c => c.s0).concat([tau[n - 1]]), segs };
}
/* the distance along segment c at time tau into it */
export function paceDist(c, tau) {
  let s = c.c * tau;
  if (c.e0 > 0) s += (c.v0 - c.c) * c.e0 * easeInt(Math.min(tau / c.e0, 1));
  if (c.e1 > 0) s += (c.v1 - c.c) * c.e1 * (0.5 - easeInt(Math.min(Math.max(c.d - tau, 0) / c.e1, 1)));
  return Math.min(Math.max(s, 0), c.L);
}
/* where the walker is at time t (the position, as an array) */
export function pacePoint(tab, t) {
  const ks = tab.keys, n = ks.length;
  if (n === 1 || t <= ks[0].t) return ks[0].p.slice();
  if (t >= ks[n - 1].t) return ks[n - 1].p.slice();
  const T = tab.tau; let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t >= T[m]) lo = m; else hi = m; }
  const c = tab.segs[lo], tau = t - c.s0;
  if (!c.L) { const x = c.d > 0 ? Math.min(Math.max(tau / c.d, 0), 1) : 1; return cubAt(c, x * x * (3 - 2 * x)); } /* a hold (or under a millimetre) */
  return arcAt(c, paceDist(c, tau));
}
/* the point s metres along segment c (a curve with its arc table) */
export function arcAt(c, s) {
  const S = c.S, V = c.V, M = c.M, du = 1 / M;
  let a = 0, b = M; while (b - a > 1) { const m = (a + b) >> 1; if (S[m] <= s) a = m; else b = m; }
  /* within the cell the length is a cubic in u (its two ends and their slopes): solve it for s, Newton kept inside the cell */
  const s0 = S[a], s1 = S[a + 1], d0 = V[a] * du, d1 = V[a + 1] * du;
  const H = w => { const w2 = w * w, w3 = w2 * w; return (2 * w3 - 3 * w2 + 1) * s0 + (w3 - 2 * w2 + w) * d0 + (-2 * w3 + 3 * w2) * s1 + (w3 - w2) * d1; };
  const dH = w => { const w2 = w * w; return (6 * w2 - 6 * w) * s0 + (3 * w2 - 4 * w + 1) * d0 + (-6 * w2 + 6 * w) * s1 + (3 * w2 - 2 * w) * d1; };
  let wl = 0, wh = 1, w = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
  for (let it = 0; it < 8; it++) {
    const f = H(w) - s; if (Math.abs(f) < 1e-10) break;
    if (f > 0) wh = w; else wl = w;
    const d = dH(w); let nw = d > 1e-12 ? w - f / d : (wl + wh) / 2; if (!(nw > wl && nw < wh)) nw = (wl + wh) / 2; w = nw;
  }
  return cubAt(c, (a + w) * du);
}

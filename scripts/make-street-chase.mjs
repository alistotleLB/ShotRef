#!/usr/bin/env node
/* Street chase: the generator for samples/street-chase.shotref.
 *   node scripts/make-street-chase.mjs [--out file] [--debug file]
 * Works out a street, a cast, three chase cars and one 30-second FPV-style camera take, and writes an ordinary
 * ShotRef project (format 2). No randomness from the clock: the same script always writes the same bytes.
 * `node scripts/check-street-chase.cjs --bake` then opens the file in the built page and saves it back the way the app
 * itself writes it (items settled on the road and pavement), and that is the file that ships.
 *
 * Map: +Z is north (the main avenue runs south to north), -X is east. The chase comes out of a side street on the
 * west side, runs north up the avenue, and turns right (east) at the junction. Heading 0 = +Z, +90 = +X (west).
 * Design: docs/superpowers/specs/2026-11-27-street-chase-sample-design.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const D2R = Math.PI / 180, R2D = 180 / Math.PI, DUR = 30, FPS = 24;
const r3 = v => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, u) => a + (b - a) * u;
const sstep = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const ramp = (t, a, b) => sstep((t - a) / (b - a)); /* 0 before a, 1 after b, eased between */
const v3 = (a, b, u) => a.map((v, i) => lerp(v, b[i], u));
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

/* a repeatable random number source (mulberry32) */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* a smooth curve through [t, value] keys that never overshoots them (monotone cubic) */
function curve(keys) {
  const n = keys.length, x = keys.map(k => k[0]), y = keys.map(k => k[1]), d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return t => {
    if (t <= x[0]) return y[0]; if (t >= x[n - 1]) return y[n - 1];
    let i = 0; while (i < n - 2 && t >= x[i + 1]) i++;
    const h = x[i + 1] - x[i], s = (t - x[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * y[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

/* the app's own key interpolation (src/keys.js sampleField), so this script places things where the app will draw them */
const arr = v => Array.isArray(v) ? v : [v];
function tangent(keys, i, f, natural) {
  const n = keys.length, a = arr(keys[i][f]), same = j => j >= 0 && j < n && arr(keys[j][f]).every((v, k) => Math.abs(v - a[k]) < 1e-6);
  if (same(i - 1) || same(i + 1)) return a.map(() => 0); /* (two equal keys: it stands still between them) */
  if (i === 0 || i === n - 1) {
    if (!natural || n < 2) return a.map(() => 0);
    const j0 = i === 0 ? 0 : n - 2, p = arr(keys[j0][f]), q = arr(keys[j0 + 1][f]), dt = keys[j0 + 1].t - keys[j0].t;
    return a.map((_, j) => dt > 0 ? (q[j] - p[j]) / dt : 0);
  }
  const p = arr(keys[i - 1][f]), q = arr(keys[i + 1][f]), dt = keys[i + 1].t - keys[i - 1].t;
  return a.map((_, j) => dt > 0 ? (q[j] - p[j]) / dt : 0);
}
export function sampleField(keys, t, f, mode) {
  const n = keys.length, g = i => arr(keys[i][f]);
  if (n === 1 || t <= keys[0].t) return g(0).slice();
  if (t >= keys[n - 1].t) return g(n - 1).slice();
  let i = 0; while (i < n - 2 && t >= keys[i + 1].t) i++;
  const t0 = keys[i].t, hh = keys[i + 1].t - t0, s = hh > 0 ? (t - t0) / hh : 1, a = g(i), b = g(i + 1);
  const s2 = s * s, s3 = s2 * s, nat = mode === 'natural';
  const m0 = tangent(keys, i, f, nat), m1 = tangent(keys, i + 1, f, nat);
  return a.map((v, j) => (2 * s3 - 3 * s2 + 1) * v + (s3 - 2 * s2 + s) * hh * m0[j] + (-2 * s3 + 3 * s2) * b[j] + (s3 - s2) * hh * m1[j]);
}

/* ---------------- paths: a smooth line through [x, z, speed] points, walked at that speed ---------------- */
function crPoint(p0, p1, p2, p3, u) { /* centripetal Catmull-Rom: no loops or overshoot at uneven spacing */
  const d = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-6;
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), t = lerp(t1, t2, u);
  const L = (a, b, ta, tb) => [((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta), ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3), B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}
const DS = 0.2;
function makePath(ctrl) {
  const P = ctrl.map(c => [c[0], c[1]]), n = P.length, raw = [], ctrlAt = [];
  const ext = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  for (let i = 0; i < n - 1; i++) {
    const p0 = i ? P[i - 1] : ext(P[0], P[1]), p3 = i < n - 2 ? P[i + 2] : ext(P[n - 1], P[n - 2]);
    ctrlAt.push(raw.length);
    for (let k = 0; k < 32; k++) raw.push(crPoint(p0, P[i], P[i + 1], p3, k / 32));
  }
  ctrlAt.push(raw.length); raw.push(P[n - 1]);
  const cum = [0]; for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const len = cum[cum.length - 1], N = Math.floor(len / DS) + 1, X = [], Z = [];
  for (let i = 0, j = 0; i < N; i++) {
    const s = Math.min(len, i * DS); while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const u = cum[j + 1] > cum[j] ? (s - cum[j]) / (cum[j + 1] - cum[j]) : 0;
    X.push(lerp(raw[j][0], raw[j + 1][0], u)); Z.push(lerp(raw[j][1], raw[j + 1][1], u));
  }
  const idx = s => clamp(s / DS, 0, N - 1.0001);
  const pos = s => { const f = idx(s), i = Math.floor(f), u = f - i; return [lerp(X[i], X[i + 1], u), lerp(Z[i], Z[i + 1], u)]; };
  /* heading (radians, continuous along the path) and how fast it turns per metre */
  const H = []; let prev = 0;
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 3), b = Math.min(N - 1, i + 3); let h = Math.atan2(X[b] - X[a], Z[b] - Z[a]);
    if (i) { while (h - prev > Math.PI) h -= 2 * Math.PI; while (h - prev < -Math.PI) h += 2 * Math.PI; }
    H.push(h); prev = h;
  }
  const hdg = s => { const f = idx(s), i = Math.floor(f), u = f - i; return lerp(H[i], H[i + 1], u); };
  const kappa = s => (hdg(s + 1.2) - hdg(s - 1.2)) / (Math.min(len, s + 1.2) - Math.max(0, s - 1.2) || 1);
  /* speed along the path: the points' speeds, straight between them, then smoothed over a few metres */
  const cs = ctrlAt.map(i => cum[i]), cv = ctrl.map(c => c[2] == null ? 10 : c[2]);
  const vRaw = s => { let i = 0; while (i < n - 2 && s >= cs[i + 1]) i++; return lerp(cv[i], cv[i + 1], clamp((s - cs[i]) / (cs[i + 1] - cs[i] || 1), 0, 1)); };
  const V = []; for (let i = 0; i < N; i++) { let a = 0, w = 0; for (let k = -12; k <= 12; k++) { a += vRaw(clamp((i + k) * DS, 0, len)); w++; } V.push(Math.max(0.05, a / w)); }
  /* time to reach each sample from the start */
  const TT = [0]; for (let i = 1; i < N; i++) TT.push(TT[i - 1] + DS / ((V[i] + V[i - 1]) / 2));
  const timeAt = s => { const f = idx(s), i = Math.floor(f), u = f - i; return lerp(TT[i], TT[i + 1], u); };
  const sAtTime = tt => { if (tt <= 0) return 0; if (tt >= TT[N - 1]) return len; let lo = 0, hi = N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (TT[m] <= tt) lo = m; else hi = m; } return (lo + (tt - TT[lo]) / (TT[hi] - TT[lo])) * DS; };
  /* the distance along the path nearest to a point */
  const project = (x, z) => { let best = 0, bd = 1e18; for (let i = 0; i < N; i++) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } const i0 = Math.max(0, best - 1), i1 = Math.min(N - 1, best + 1), ax = X[i1] - X[i0], az = Z[i1] - Z[i0], u = ((x - X[i0]) * ax + (z - Z[i0]) * az) / (ax * ax + az * az || 1); return clamp((i0 + clamp(u, 0, 1) * (i1 - i0)) * DS, 0, len); };
  return { len, pos, hdg, kappa, timeAt, sAtTime, project, endTime: TT[N - 1] };
}
/* something that travels a path, passing the point nearest (ax, az) at time at */
function mover(pth, ax, az, at) {
  const off = at - pth.timeAt(pth.project(ax, az));
  const sAt = t => pth.sAtTime(t - off);
  const state = t => { const s = sAt(t), p = pth.pos(s), v = (sAt(t + 0.05) - sAt(t - 0.05)) / 0.1; return { s, x: p[0], z: p[1], hdg: pth.hdg(s), k: pth.kappa(s), v }; };
  return { pth, sAt, state, timeAtPoint: (x, z) => pth.timeAt(pth.project(x, z)) + off };
}

/* ================================ the cars' lines ================================ */
/* the getaway car: out of the side street, up the avenue, round the road works, right at the junction, away east */
const WORKS_IN = [-2, 76, 16.5], WORKS_OUT = [0.9, 98, 14.2], JCT_IN = [0.3, 220.5, 10.5], SWERVE = [-8.5, 231.9, 10.8], HEADON = [-15.5, 232.1, 11.5]; /* into the junction; where police 1 leaves this line; nose to nose with the van */
const HERO_PTS = [[118, -71.4, 17], [60, -71.4, 17.5], [34, -71.4, 16], [17, -71, 12.5], [8, -68.5, 11.5], [1.5, -62.5, 11.5], [-1.8, -53, 13], [-2.4, -40, 15.5], [-2.4, -20, 17.5],
  [-2.6, -5, 17.5], [-2.6, 8, 17.5], [-2.2, 25, 17.5], [-2.2, 66, 17.5], WORKS_IN, [-0.9, 88, 15], WORKS_OUT, [2.2, 107, 14], [2.4, 112, 14], [2.4, 126, 14.3], [2, 134, 14.8], [0.7, 143, 15.4], [-1.1, 152, 16.2], [-2.2, 160, 17], [-2.2, 172, 17.5],
  [-2.2, 198, 17.5], [-1.4, 207, 14.5], [0.4, 214, 12], JCT_IN, [-2.6, 227.4, 10.5], SWERVE, HEADON, [-22, 229.3, 13.5], [-30, 227.6, 15.5], [-45, 227.4, 19], [-80, 227.4, 21.5], [-260, 227.4, 22]];
const WOMAN_STOP = [-6.4, 2.3], T_PASS = 7.5; /* the getaway car passes the woman at 7.5 s; everything else is timed from the car */
const heroPath = makePath(HERO_PTS), hero = mover(heroPath, -2.6, WOMAN_STOP[1], T_PASS);
/* police car 1 follows the same line 0.7 s behind, then swerves round the stopped van into the crates and spins */
const P1_BACK = [[2.4, 140, 14.6], [2, 147, 15], [0.7, 155, 15.6], [-1.1, 163, 16.4], [-2.2, 170, 17], [-2.2, 180, 17.5]]; /* police car 1 holds the oncoming lane 14 m longer than the car it chases */
const P1_PTS = [...HERO_PTS.slice(0, HERO_PTS.indexOf(SWERVE) + 1).map(p => p).flatMap((p, i, A) => p[0] === 2.4 && p[1] === 126 ? P1_BACK : (p[1] > 126 && p[1] <= 172 ? [] : [p])), [-14.5, 230.3, 11], [-19.5, 226.4, 10.5], [-24.5, 223.75, 9], [-29.5, 223.6, 4.5], [-32.6, 224, 1.2], [-33.5, 224.2, 0.05]];
const p1Path = makePath(P1_PTS), police1 = mover(p1Path, -2.6, WOMAN_STOP[1], T_PASS + 0.7);
/* police car 2: the other lane at first, 1.4 s behind, a careful line through the junction, then after the getaway car */
const P2_PTS = [[124, -70.6, 17], [60, -70.6, 17.5], [34, -70.6, 16], [19, -70, 12.5], [10.5, -66.5, 11.5], [4.8, -59.5, 11.5], [2, -50, 13], [1.3, -38, 15.5], [1.3, -10, 17.5], [1.3, 36, 17.5], [1, 52, 17.5], [-0.8, 64, 17],
  WORKS_IN, [-0.9, 88, 15], WORKS_OUT, [2.2, 107, 14], [2.4, 112, 14], [2.4, 126, 14.3], [2, 134, 14.8], [0.7, 143, 15.4], [-1.1, 152, 16.2], [-2.2, 160, 17], [-2.2, 172, 17.5], [-2.2, 198, 17.5], [-1.6, 208, 13], [-0.6, 216, 9.5],
  [-1.6, 222.5, 8.5], [-5, 226.8, 8.5], [-11, 228.6, 9.5], [-20, 228.8, 12], [-35, 228.6, 15], [-50, 227.8, 19], [-80, 227.6, 22.5], [-260, 227.6, 23]];
const p2Path = makePath(P2_PTS), police2 = mover(p2Path, 1.3, WOMAN_STOP[1], T_PASS + 1.5);
/* the delivery van: westbound across the junction, brakes for the car coming at it and stops against the kerb */
const VAN_PTS = [[-215, 232.5, 8], [-60, 232.5, 8], [-32, 232.5, 8], [-28.5, 232.7, 6], [-25.5, 233.2, 3.5], [-23.4, 233.7, 1.2], [-22.6, 233.95, 0.05]];
const T_JCT = hero.timeAtPoint(JCT_IN[0], JCT_IN[1]); /* the getaway car enters the junction */
const vanPath = makePath(VAN_PTS), van = mover(vanPath, -32, 232.5, T_JCT);
/* an oncoming car in the lane the getaway car borrows to get round the road works: brakes and pulls to the kerb */
const ONC_PTS = [[2.5, 224, 6], [2.5, 183, 6.3], [2.5, 163, 6.3], [2.9, 157, 4.5], [3.7, 152, 2.5], [4.05, 149, 1], [4.1, 148, 0.05]];
const T_WORKS = hero.timeAtPoint(WORKS_OUT[0], WORKS_OUT[1]); /* the getaway car crosses into the oncoming lane */
const oncPath = makePath(ONC_PTS), oncoming = mover(oncPath, 2.5, 163, T_WORKS);
const T_CRATES = police1.timeAtPoint(-24.5, 223.75); /* police car 1 hits the crates */
const T_HEADON = hero.timeAtPoint(HEADON[0], HEADON[1]); /* nose to nose with the van */

/* keys for a car on its line: where it is, which way it points (with a slide where `slide` says so), lean and dive */
function carKeys(m, { step = 0.25, y = 0.012, slide = () => 0, extraYaw = () => 0 } = {}) {
  const fine = 1 / 60, n = Math.round(DUR / fine) + 1, lat = [], lon = [];
  for (let i = 0; i < n; i++) { const t = i * fine, a = m.state(t), b = m.state(t + 0.1), c = m.state(t - 0.1); lat.push(a.v * a.v * a.k); lon.push((b.v - c.v) / 0.2); }
  const smooth = (A, w) => A.map((_, i) => { let s = 0, c = 0; for (let k = -w; k <= w; k++) { const j = clamp(i + k, 0, n - 1); s += A[j]; c++; } return s / c; });
  const latS = smooth(lat, 10), lonS = smooth(lon, 12), keys = [];
  for (let t = 0; t <= DUR + 1e-9; t += step) {
    const i = Math.round(t / fine), a = m.state(t);
    const roll = clamp(0.5 * latS[i], -4.5, 4.5), pitch = clamp(-0.45 * lonS[i], -2, 3);
    const yaw = a.hdg * R2D + slide(t) * clamp(2.4 * latS[i], -26, 26) + extraYaw(t);
    keys.push({ t: r3(t), p: [r3(a.x), y, r3(a.z)], r: [r3(pitch), r3(yaw), r3(roll)], s: [1, 1, 1] });
  }
  return keys;
}

/* ================================ the scene ================================ */
const objects = [], groups = {};
const grp = (id, name) => { groups[id] = { name }; return id; };
const G = { bld: grp('g-bld', 'Buildings'), road: grp('g-road', 'Road'), lamp: grp('g-lamp', 'Street lamps'), tree: grp('g-tree', 'Trees'), parked: grp('g-parked', 'Parked cars'), works: grp('g-works', 'Road works'), crates: grp('g-crates', 'Crates'), cafe: grp('g-cafe', 'Café table') };
function add(id, type, name, color, p, o = {}) {
  const obj = { id, type, name, color, opts: type === 'car' ? { cockpit: 1, ...(o.opts || {}) } : o.opts || {}, base: { p: p.map(r3), r: (o.r || [0, 0, 0]).map(r3), s: (o.s || [1, 1, 1]).map(r3) }, keys: o.keys || [], visible: true };
  if (o.grp) obj.grp = o.grp; if (o.locked) obj.locked = true; if (o.parent) obj.parent = o.parent; if (o.acts) obj.acts = o.acts;
  objects.push(obj); return obj;
}
const ASPHALT = '#4a4d53', PAVE = '#8f8c85';

/* roads (8 x 20 m strips with a dashed centre line, stretched), the junction square and the pavements */
function roadRun(prefix, along, fixed, a, b, pieces) { /* along 'z': a strip from z = a to b at x = fixed; along 'x': from x = a to b at z = fixed */
  const L = Math.abs(b - a) / pieces;
  for (let i = 0; i < pieces; i++) { const c = Math.min(a, b) + L * (i + 0.5); add(`${prefix}${i + 1}`, 'road', 'Road', ASPHALT, along === 'z' ? [fixed, 0, c] : [c, 0, fixed], { r: [0, along === 'z' ? 0 : 90, 0], s: [1.25, 1, L / 20], grp: G.road, locked: true }); }
}
roadRun('road-av', 'z', 0, -122, 225, 6); roadRun('road-n', 'z', 0, 235, 292, 1); roadRun('road-side', 'x', -70, 5, 125, 2); roadRun('road-e', 'x', 230, -245, -5, 4); roadRun('road-w', 'x', 230, 5, 95, 2);
const tile = (id, name, color, x0, x1, z0, z1) => add(id, 'plane', name, color, [(x0 + x1) / 2, 0, (z0 + z1) / 2], { s: [Math.abs(x1 - x0) / 4, 1, Math.abs(z1 - z0) / 4], grp: G.road, locked: true });
tile('junction', 'Junction', ASPHALT, -5, 5, 225, 235);
tile('pave-e', 'Pavement', PAVE, -9.3, -5, -122, 220.8); tile('pave-w1', 'Pavement', PAVE, 5, 9.3, -122, -75); tile('pave-w2', 'Pavement', PAVE, 5, 9.3, -65, 220.8);
tile('pave-side-n', 'Pavement', PAVE, 9.3, 125, -65, -60.7); tile('pave-side-s', 'Pavement', PAVE, 9.3, 125, -79.3, -75);
tile('pave-se', 'Pavement', PAVE, -245, -5, 220.8, 225); tile('pave-ne', 'Pavement', PAVE, -245, -5, 235, 239.2); tile('pave-sw', 'Pavement', PAVE, 5, 95, 220.8, 225); tile('pave-nw', 'Pavement', PAVE, 5, 95, 235, 239.2);
tile('pave-n-w', 'Pavement', PAVE, 5, 9.3, 239.2, 292); tile('pave-n-e', 'Pavement', PAVE, -9.3, -5, 239.2, 292);

/* buildings in rows: frontage 18 to 30 m, different heights and colours, a narrow gap between them */
const BLD = ['#9aa3ad', '#b9a98f', '#8f9a96', '#a8958f', '#c2b9aa', '#7f8894', '#b08f7a', '#9c9588'];
let bldN = 0;
function row(rnd, along, from, to, face, sign, tall = 1.25) { /* `face` is the wall on the street side; `sign` is which way the building goes back from it; `tall` caps the height */
  const dir = to > from ? 1 : -1; let c = from;
  while ((to - c) * dir > 12) {
    let L = 24 + rnd() * 14; if ((to - (c + dir * L)) * dir < 18) L = Math.abs(to - c);
    const D = 10 + rnd() * 4, H = 0.6 + rnd() * rnd() * tall, mid = c + dir * L / 2, back = face + sign * D / 2;
    add(`bld${++bldN}`, 'building', `Building ${bldN}`, BLD[Math.floor(rnd() * BLD.length)], along === 'z' ? [back, 0, mid] : [mid, 0, back], { s: along === 'z' ? [D / 10, H, (L - 1.2) / 10] : [(L - 1.2) / 10, H, D / 10], grp: G.bld, locked: true });
    c += dir * L;
  }
}
const R = rng(20261127);
row(R, 'z', -122, 220.8, -9.3, -1); /* east side of the avenue */
row(R, 'z', -122, -79.3, 9.3, 1, 0.45); row(R, 'z', -60.7, 220.8, 9.3, 1, 0.45); /* west side, with the gap for the side street: kept low, so the low sun (just west of north) still reaches the road */
row(R, 'x', 24, 125, -60.7, 1); row(R, 'x', 24, 125, -79.3, -1); /* the side street */
row(R, 'x', -24, -200, 220.8, -1); row(R, 'x', 24, 95, 220.8, -1); row(R, 'x', 9.3, 95, 239.2, 1); /* the cross avenue: its north-east side is a park */
row(R, 'z', 254, 292, 9.3, 1);
/* a second row of big blocks behind, so the opening view over the roofs has a city in it and not open ground */
{ const rb = rng(404); for (const [x, zs] of [[-46, [-100, -35, 30, 95, 160]], [46, [-25, 40, 105, 170]]]) for (const z of zs) add(`bld${++bldN}`, 'building', `Building ${bldN}`, BLD[Math.floor(rb() * BLD.length)], [x + (rb() - 0.5) * 6, 0, z], { s: [2.6 + rb() * 0.6, 1.25 + rb() * 0.95, 2.6 + rb() * 0.8], grp: G.bld, locked: true }); }

/* street lamps (the arm points at the road), trees, traffic lights */
let lampN = 0; const lamp = (x, z, yaw) => add(`lamp${++lampN}`, 'lamp', `Street lamp ${lampN}`, '#2f3237', [x, 0, z], { r: [0, yaw, 0], grp: G.lamp, locked: true });
for (const z of [-104, -64, -24, 36, 96, 156, 206]) lamp(-5.5, z, 90);
for (const z of [-84, -4, 56, 136, 212]) lamp(5.5, z, -90);
for (const x of [-44, -104, -164]) lamp(x, 224.5, 0);
for (const x of [-34, -124, -184]) lamp(x, 235.5, 180);
let treeN = 0; const tree = (x, z, s = 1) => add(`tree${++treeN}`, 'tree', `Tree ${treeN}`, ['#4c8a3f', '#447a3a', '#5b9147'][treeN % 3], [x, 0, z], { s: [s, s, s], grp: G.tree, locked: true });
tree(7.4, 62, 1.1); tree(7.4, 150, 1.2);
for (const [x, z, s] of [[-16, 245, 1.5], [-31, 251, 1.9], [-49, 244, 1.4], [-68, 253, 2], [-88, 246, 1.6], [-112, 250, 1.8], [-137, 244, 1.5], [-162, 252, 2.1], [-40, 270, 1.6]]) tree(x, z, s);
const tl = (id, x, z, yaw, light) => add(id, 'trafficlight', 'Traffic light', '#2f3237', [x, 0, z], { r: [0, yaw, 0], opts: { light }, locked: true });
tl('tl-se', -6.6, 223.4, 180, 'red'); tl('tl-nw', 5.7, 235.7, 0, 'red'); tl('tl-ne', -6.6, 237.6, -90, 'green'); tl('tl-sw', 5.7, 224.3, 90, 'green');

/* parked cars, where no one in the chase needs the kerb */
const PARK = [[4.05, -30, 180, '#2f5d8a'], [4.05, -19, 180, '#d9d4c8'], [4.05, -8, 180, '#3c4a3f'], [4.05, 22, 180, '#7a2f2f'], [4.05, 44, 180, '#c9a23a'], [-4.05, -93, 0, '#8a8f98'], [4.05, -97, 180, '#2b2f36'], [40, -65.95, 90, '#b8b2a6'], [72, -65.95, 90, '#31506e']];
PARK.forEach(([x, z, yaw, col], i) => add(`parked${i + 1}`, 'car', `Parked car ${i + 1}`, col, [x, 0, z], { r: [0, yaw, 0], grp: G.parked, locked: true }));

/* road works: the east lane is shut from z = 108 to 139 */
for (let i = 0; i < 5; i++) add(`cone${i + 1}`, 'tcone', `Cone ${i + 1}`, '#f26a1b', [lerp(-4.5, -0.5, i / 4), 0, lerp(93, 106, i / 4)], { grp: G.works });
for (let i = 0; i < 7; i++) add(`cone${i + 6}`, 'tcone', `Cone ${i + 6}`, '#f26a1b', [-0.45, 0, 110 + i * 4.5], { grp: G.works });
add('barrier1', 'barrier', 'Road barrier 1', '#d8362f', [-3.7, 0, 108], { grp: G.works }); add('barrier2', 'barrier', 'Road barrier 2', '#d8362f', [-1.6, 0, 108], { grp: G.works });
add('works-pile', 'box', 'Sand pile', '#b9a57e', [-2.9, 0, 120], { s: [2.6, 0.7, 6], grp: G.works });

/* ---------------- people ---------------- */
const SEAT_TOP = 0.7; /* the height of a convertible's seat in the app (CAR_SEATS in src/main.js): a rider's origin is this minus 0.21 of their height */
const CLOSED = { seatTop: 0.48, seatX: 0.4, seatZ: -0.28, rearGlassZ: -1.217, screenZ: 0.358 }; /* the closed car's cabin as the app builds it (car space, front +Z): the front seats, and where the centre line meets the rear glass and the windscreen */
const BODY = { man: { height: 1.78, pants: '#2d3340', hair: '#2a1d14', skin: '#c98e6b' }, woman: { height: 1.66, pants: '#3e5f8f', hair: '#3a2418', skin: '#d2a07c' }, child: { height: 1.2, pants: '#3b6ea5', hair: '#5a3a22', skin: '#d8a882' } };
function person(id, name, body, shirt, p, o = {}) {
  return add(id, 'person', name, shirt, p, { ...o, r: [0, o.yaw || 0, 0], opts: { pose: o.pose || 'stand', speed: 1, faceTravel: o.faceTravel !== false, body, ...BODY[body], ...(o.opts || {}) } });
}
const pk = (t, x, z, yaw = 0) => ({ t: r3(t), p: [r3(x), 0, r3(z)], r: [0, r3(yaw), 0], s: [1, 1, 1] });

/* the woman on the phone: walks north up the east pavement, stops, turns to the noise, flinches as the car goes by */
const W_X = WOMAN_STOP[0], W_V = 1.35, W_T_STOP = T_PASS - 2.8;
const womanZ = t => t < W_T_STOP - 0.5 ? WOMAN_STOP[1] - 0.17 - (W_T_STOP - 0.5 - t) * W_V : WOMAN_STOP[1] - 0.17 * (1 - ramp(t, W_T_STOP - 0.5, W_T_STOP)) ** 2;
const womanYaw = t => 158 * ramp(t, T_PASS - 2.7, T_PASS - 1.7); /* turns toward the road and looks back down it */
const womanKeys = []; for (const t of [0, 1.5, 3, W_T_STOP - 0.5, W_T_STOP - 0.25, W_T_STOP, T_PASS - 2.5, T_PASS - 2.2, T_PASS - 1.95, T_PASS - 1.7, 30]) womanKeys.push(pk(t, W_X, womanZ(t), womanYaw(t)));
person('woman', 'Woman on the phone', 'woman', '#c4566c', [W_X, 0, womanZ(0)], { faceTravel: false, pose: 'walkphone', keys: womanKeys,
  acts: [{ t: r3(W_T_STOP), pose: 'phone' }, { t: r3(T_PASS - 2.1), pose: 'stand' }, { t: r3(T_PASS - 0.45), pose: 'duck' }, { t: r3(T_PASS + 1.0), pose: 'stand' }] });

/* the two in the getaway car (the wheel is on the -X seat) */
person('driver', 'Driver', 'man', '#2f3a4a', [-0.4, r3(SEAT_TOP - 0.21 * 1.78), -0.28], { parent: 'hero', faceTravel: false, pose: 'drive', opts: { seated: 'hero' } });
person('passenger', 'Passenger', 'woman', '#e0c14a', [0.4, r3(SEAT_TOP - 0.21 * 1.66), -0.28], { parent: 'hero', faceTravel: false, pose: 'sit', opts: { seated: 'hero', lookAt: 'driver' } }); /* she looks at the driver: the app only turns a head about 85 degrees, so she cannot look back at the police */
/* the police: two in the first car (the camera flies between them), one in the second */
const officer = (id, name, car, side, pose) => person(id, name, 'man', '#1f2c4d', [side * CLOSED.seatX, r3(CLOSED.seatTop - 0.21 * 1.78), CLOSED.seatZ], { parent: car, faceTravel: false, pose, opts: { seated: car, pants: '#1a2233' } });
officer('officer1', 'Police driver 1', 'police1', -1, 'drive'); officer('officer2', 'Police officer', 'police1', 1, 'sit'); officer('officer3', 'Police driver 2', 'police2', -1, 'drive');

/* a man who starts to cross, sees the car and runs back */
const T_SEE = T_PASS - 1.35;
person('crosser', 'Man crossing', 'man', '#3d6fd8', [5.6, 0, -13.5], { pose: 'walk', keys: [pk(T_SEE - 2.1, 5.6, -13.5), pk(T_SEE - 1, 4.1, -13.5), pk(T_SEE, 2.7, -13.6), pk(T_SEE + 0.45, 3.3, -13.9), pk(T_SEE + 1.25, 6.7, -14.2)], acts: [{ t: r3(T_SEE + 0.1), pose: 'run' }, { t: r3(T_SEE + 1.3), pose: 'stand' }] });

/* a café table on the west pavement: two seated, both turn to watch */
add('cafe-table', 'table', 'Café table', '#6b4a32', [7.3, 0, -22], { s: [0.6, 1, 1], grp: G.cafe });
add('cafe-chair1', 'chair', 'Chair 1', '#6f4b31', [7.3, 0, -22.62], { grp: G.cafe }); add('cafe-chair2', 'chair', 'Chair 2', '#6f4b31', [7.3, 0, -21.38], { r: [0, 180, 0], grp: G.cafe });
person('cafe1', 'Man at the café', 'man', '#5a7d4f', [7.3, 0, -22.6], { faceTravel: false, pose: 'sit', opts: { seated: 'cafe-chair1', lookAt: 'hero' } });
person('cafe2', 'Woman at the café', 'woman', '#8a5fb0', [7.3, 0, -21.4], { yaw: 180, faceTravel: false, pose: 'sit', opts: { seated: 'cafe-chair2', lookAt: 'hero' } });

/* a bystander further up who films the cars going by */
person('bystander', 'Bystander filming', 'man', '#b5683c', [6.6, 0, 41], { yaw: -100, faceTravel: false, pose: 'phone', opts: { lookAt: 'hero' }, acts: [{ t: r3(T_PASS + 0.4), pose: 'film' }] });

/* a parent and child by the road works: the oncoming car pulls in right beside them and they step back */
const T_STEP = oncoming.timeAtPoint(2.9, 157) - 0.2;
person('parent', 'Parent', 'woman', '#3f8f8a', [5.9, 0, 146.3], { yaw: -90, faceTravel: false, opts: { lookAt: 'hero' }, keys: [pk(T_STEP, 5.9, 146.3, -90), pk(T_STEP + 1.1, 7.7, 146, -90)], acts: [{ t: r3(T_STEP + 2.2), pose: 'point' }] });
person('child', 'Child', 'child', '#e0a030', [5.7, 0, 147.2], { yaw: -90, faceTravel: false, opts: { lookAt: 'hero' }, keys: [pk(T_STEP + 0.15, 5.7, 147.2, -90), pk(T_STEP + 1.2, 7.5, 147.1, -90)], acts: [{ t: r3(T_STEP + 2.6), pose: 'cheer' }] });

/* a delivery worker in a doorway by the crates */
person('worker', 'Delivery worker', 'man', '#c9c2b0', [-26.6, 0, 221.6], { yaw: 20, faceTravel: false, pose: 'stand', opts: { lookAt: 'police1' }, acts: [{ t: r3(T_CRATES - 0.55), pose: 'duck' }, { t: r3(T_CRATES + 2.4), pose: 'stand' }] });

/* ---------------- the chase cars ---------------- */
const window01 = (t, a, b, e = 0.5) => ramp(t, a - e, a) * (1 - ramp(t, b, b + e));
const T_C1A = hero.timeAtPoint(17, -71), T_C1B = hero.timeAtPoint(-1.8, -53), T_C2B = hero.timeAtPoint(-30, 227.6);
const heroKeys = carKeys(hero, { slide: t => Math.max(window01(t, T_C1A, T_C1B, 0.35), window01(t, T_JCT - 0.2, T_C2B, 0.35)) });
add('hero', 'car', 'Getaway car', '#b3262b', heroKeys[0].p, { opts: { convertible: true, faceTravel: false, free: true }, keys: heroKeys });
/* police 1: slides the first corner like the car it chases; after the crates it spins most of the way round and stops */
const spin = t => -205 * ramp(t, T_CRATES - 0.15, T_CRATES + 1.7) ** 1 * 1;
const p1Keys = carKeys(police1, { slide: t => window01(t, T_C1A + 0.7, T_C1B + 0.7, 0.35), extraYaw: spin });
add('police1', 'car', 'Police car 1', '#3a5a94', p1Keys[0].p, { opts: { police: true, faceTravel: false, free: true }, keys: p1Keys });
const p2Keys = carKeys(police2);
add('police2', 'car', 'Police car 2', '#3a5a94', p2Keys[0].p, { opts: { police: true, faceTravel: true, free: true }, keys: p2Keys });
const vanKeys = carKeys(van, { step: 0.5 });
add('van', 'van', 'Delivery van', '#e9e6df', vanKeys[0].p, { opts: { faceTravel: true, free: true }, keys: vanKeys });
const oncKeys = carKeys(oncoming, { step: 0.5 });
add('oncoming', 'car', 'Oncoming car', '#31506e', oncKeys[0].p, { opts: { faceTravel: true, free: true }, keys: oncKeys });

/* ---------------- the crates police car 1 ploughs through ---------------- */
{
  const rc = rng(77), base = [[-24.3, 223.5], [-25.1, 223.6], [-25.9, 223.55], [-24.6, 224.3], [-25.5, 224.35]], top = [[-24.7, 223.6], [-25.5, 223.6], [-25.05, 224.3]];
  const all = [...base.map(p => [...p, 0]), ...top.map(p => [...p, 1])], S = 0.72, FLOOR = 0.01;
  all.forEach(([x, z, lvl], i) => {
    const y0 = FLOOR + lvl * S, yaw0 = (rc() - 0.5) * 24, t0 = T_CRATES + (-24.5 - x) / 9 * -1 * 0 + rc() * 0.12; /* all go within a tenth of a second of the hit */
    const vx = -(5 + rc() * 5.5), vz = -0.4 + rc() * 1.8, vy = 3.2 + rc() * 3.6 + lvl * 1.2, g = 9.81, air = (vy + Math.sqrt(vy * vy + 2 * g * (y0 - FLOOR))) / g;
    const spinX = (rc() - 0.5) * 900, spinZ = (rc() - 0.5) * 700, spinY = (rc() - 0.5) * 500, keys = [];
    const K = (t, p, r) => keys.push({ t: r3(t), p: p.map(r3), r: r.map(r3), s: [S, S, S] });
    K(0, [x, y0, z], [0, yaw0, 0]); K(t0, [x, y0, z], [0, yaw0, 0]);
    const steps = 5; for (let k = 1; k <= steps; k++) { const u = air * k / steps; K(t0 + u, [x + vx * u, Math.max(FLOOR, y0 + vy * u - 0.5 * g * u * u), z + vz * u], [spinX * u, yaw0 + spinY * u, spinZ * u]); }
    /* a short tumble along the ground, ending flat on a face */
    const lx = x + vx * air, lz = z + vz * air, flat = v => Math.round(v / 90) * 90, rx = spinX * air, rz = spinZ * air, ry = yaw0 + spinY * air;
    K(t0 + air + 0.35, [lx + vx * 0.16, FLOOR, lz + vz * 0.16], [flat(rx + spinX * 0.12), ry + spinY * 0.2, flat(rz + spinZ * 0.12)]);
    add(`crate${i + 1}`, 'box', `Crate ${i + 1}`, ['#b88a4f', '#a97c44', '#c2955a'][i % 3], [x, y0, z], { r: [0, yaw0, 0], s: [S, S, S], opts: { free: true }, keys, grp: G.crates });
  });
}

/* ================================ the camera: one FPV-style flight ================================ */
const womanAt = t => [W_X, 0, womanZ(t)];
const heroAt = t => { const a = hero.state(t); return { p: [a.x, 0, a.z], hdg: a.hdg, v: a.v }; };
/* the camera's own line once it leaves the woman: along the kerb while the police pass, out into the road, beside the car, round
   the inside of the junction ahead of it, then out over the north side of the cross avenue as it climbs */
const CAM_PTS = [[-7.5, 5.5], [-6.6, 8.5], [-5.4, 14], [-5, 24], [-4.2, 33], [-2.8, 42], [-2.2, 50], [-2.2, 66], [-2, 76], [-0.9, 88], [0.9, 98], [2.2, 107], [2.4, 112], [2.4, 140], [2.2, 147], [1.7, 155], [1.3, 164], [1.3, 176], [2.1, 186], [2.7, 197], [3, 210],
  [3, 223.5], [2.2, 227.52], [-0.08, 230.92], [-3.48, 233.5], [-7.5, 234.6], [-12, 234.2], [-18, 233], [-26, 231.6], [-36, 230.5], [-50, 229.6], [-90, 229.2], [-260, 229.2]];
const camPath = makePath(CAM_PTS);
const camPathStart = t => { const w = womanAt(t), turn = ramp(t, T_PASS - 2.6, T_PASS - 0.9); return [w[0] - lerp(1.15, 1.05, turn), lerp(1.58, 1.64, turn), w[2] + lerp(3.3, 2.9, turn)]; }; /* the same place as womanRig below */
const T_LAUNCH = T_PASS - 0.1; { const q = camPathStart(T_LAUNCH); CAM_PTS[0][0] = q[0]; CAM_PTS[0][1] = q[2]; } /* the camera lets go of the woman and goes after the car */
/* how far ahead of the car (along the camera's line) the camera wants to be */
/* ---- through police car 1: in at the rear window, a look out over the dashboard, out through the windscreen ----
   CABIN is the closed car as the app builds it (car space, front +Z). The camera's place inside is given along the car's centre line. */
const CABIN = CLOSED;
const FINE = 1 / 120, NS = Math.round(DUR / FINE) + 1, AMAX = 5.7, VMAX = 27;
const p1Lead = t => { const a = police1.state(t), h = hero.state(t); return camPath.project(a.x, a.z) - camPath.project(h.x, h.z); };
/* the chase along the camera's line: one step of "make for a place lead metres from the getaway car" */
function chaseStep(t, s, v, want, wantV) {
  const h = heroAt(t), h2 = heroAt(t + 0.05), sh = camPath.project(h.p[0], h.p[2]), vh = (camPath.project(h2.p[0], h2.p[2]) - sh) / 0.05, err = sh + want - s;
  const vDes = clamp(vh + wantV + Math.sign(err) * Math.min(1.5 * Math.abs(err), Math.sqrt(2 * AMAX * 0.7 * Math.abs(err))), 0.5, VMAX);
  v = clamp(v + clamp((vDes - v) / 0.25, -AMAX, AMAX) * FINE, 0.5, VMAX); return [s + v * FINE, v];
}
/* first, the chase with nothing in its way: when does it get to JOIN_Z metres behind police car 1, and how fast is it closing? */
const JOIN_Z = -9.6;
const join = (() => { let s = 0, v = 0.6, behind = false; for (let i = 0; i < NS; i++) { const t = i * FINE; if (t < T_LAUNCH) continue; const q = police1.state(t), z = s - camPath.project(q.x, q.z); if (z < JOIN_Z - 0.2) behind = true; if (behind && z >= JOIN_Z) { const q2 = police1.state(t + 0.05); return { t, v: v - (camPath.project(q2.x, q2.z) - camPath.project(q.x, q.z)) / 0.05 }; } [s, v] = chaseStep(t, s, v, -6.5, 0); } throw new Error('the camera never reaches police car 1'); })();
/* then its way through the car, given as how fast it closes at each place (metres along the car's centre line, 0 = the car's middle):
   it comes over the second police car, slows, drops in through the rear glass, drifts forward between the two officers, and leaves
   through the windscreen, picking up speed again */
const Z_PEAK = JOIN_Z + 1.2, Z_SLOW = -1.9, V_PEAK = join.v + 0.5, V_SLOW = 2.3; /* it is still gaining a little when it joins; from Z_PEAK it sheds speed evenly down to V_SLOW just behind the glass */
const CLOSING = [[JOIN_Z, join.v], ...[0, 0.2, 0.4, 0.6, 0.8, 1].map(u => [lerp(Z_PEAK, Z_SLOW, u), Math.sqrt(lerp(V_PEAK * V_PEAK, V_SLOW * V_SLOW, u))]), [CABIN.rearGlassZ, 2], [-0.85, 1.1], [-0.6, 0.5], [-0.45, 0.28], [-0.3, 0.3], [-0.12, 0.8], [CABIN.screenZ, 2], [1, 3.1], [2.2, 4.3], [3.9, 5.3], [6.3, 6.2], [12, 7]];
const closing = curve(CLOSING), carTrack = [[join.t, JOIN_Z]];
for (let z = JOIN_Z, t = join.t; z < 11.5;) { const v = Math.max(0.15, closing(z)); t += FINE; z += v * FINE; carTrack.push([t, z]); }
const carZ = t => { if (t <= join.t) return JOIN_Z - (join.t - t) * join.v; const i = Math.min(carTrack.length - 2, Math.floor((t - join.t) / FINE)), u = (t - join.t) / FINE - i; return lerp(carTrack[i][1], carTrack[i + 1][1], clamp(u, 0, 1)); };
const timeAtZ = z => carTrack.find(k => k[1] >= z)[0];
const T_IN = timeAtZ(CABIN.rearGlassZ), T_OUT = timeAtZ(CABIN.screenZ), T_OFF = timeAtZ(3.9), T_BRAKE = T_JCT - 2.85, T_SIDE = T_BRAKE; /* through the rear glass, through the windscreen, clear of the car; where it starts braking for the junction, which is also about where it is level with the getaway car */
const T_FREE = T_OFF; /* from here the camera stops pacing a car and flies its own speed: up beside the getaway car, a long even braking run into the junction on the outside, then it lets the cars turn across in front of it and follows */
const T_LOCK_A = timeAtZ(-8), T_LOCK_D = timeAtZ(3.3); /* between these the camera goes with the police car */
const lockW = t => ramp(t, T_LOCK_A, timeAtZ(-3.4)) * (1 - ramp(t, timeAtZ(0.9), T_LOCK_D));
const withP1 = t => p1Lead(t) + carZ(t); /* the wanted lead while the camera goes with police car 1 */
const leadWant = t => t < join.t ? -6.5 : withP1(t);
const freeSpeed = v0 => curve([[T_FREE, v0], [T_FREE + 0.6, 22], [T_BRAKE, 22], [T_JCT + 0.3, 7.2], [T_HEADON + 0.3, 7], [T_HEADON + 1.2, 4.6], [T_CRATES + 0.3, 4.6], [T_CRATES + 1.8, 8.5], [28.5, 10.5], [30, 10.8]]);
const camHeight = curve([[T_LAUNCH, 1.6], [T_PASS + 0.7, 0.8], [T_PASS + 2.1, 0.85], [join.t - 0.3, 2.45], [timeAtZ(-7.9), 2.42], [timeAtZ(-5.7), 2.2], [timeAtZ(-3.8), 1.75], [timeAtZ(-2.4), 1.42], [T_IN, 1.3], [T_IN + 0.4, 1.28], [T_OUT - 0.1, 1.27], [timeAtZ(1.6), 1.42], [timeAtZ(6.3), 1.55], [T_SIDE, 1.45], [T_JCT - 1, 1.5], [T_JCT, 1.45], [T_HEADON, 1.7], [T_HEADON + 1.1, 3.2], [T_CRATES, 4.6], [T_CRATES + 0.9, 6.5], [T_CRATES + 1.9, 9.5], [28.5, 14], [30, 18.5]]);
const lens = curve([[0, 22], [4.3, 35], [T_PASS - 0.7, 35], [T_PASS + 0.7, 28], [T_PASS + 2.2, 24], [T_IN - 0.8, 23], [T_IN + 0.4, 19], [T_OUT - 0.2, 19], [T_OFF + 0.3, 26], [T_SIDE, 32], [T_SIDE + 1.5, 30], [T_JCT - 0.3, 25], [T_JCT + 0.6, 21], [T_CRATES + 0.5, 22], [27.5, 28], [30, 26]]);

/* 1. the camera's distance along its own line: chase the wanted lead, with a limit on how hard it can speed up or slow down */
const sCam = new Array(NS).fill(0);
{
  let s = 0, v = 0.6, free = null;
  for (let i = 0; i < NS; i++) {
    const t = i * FINE; sCam[i] = s;
    if (t < T_LAUNCH) continue;
    if (t >= T_FREE) { free = free || freeSpeed(v); v = free(t); s += v * FINE; continue; }
    if (t >= join.t && t < T_OFF) { /* with police car 1: its place along the line IS the car's place plus the wanted distance */
      const q = police1.state(t + FINE), next = camPath.project(q.x, q.z) + carZ(t + FINE); v = (next - s) / FINE; s = next; continue;
    }
    [s, v] = chaseStep(t, s, v, leadWant(t), (leadWant(t + 0.05) - leadWant(t - 0.05)) / 0.1);
  }
}
/* the camera's exact place while it goes with police car 1: along the car's own line when a few metres off, fixed to the cabin
   (the car exactly as the app will draw it: the same curve through the car's own keys, with its lean and dive) when inside */
function withCar(t) {
  const z = carZ(t), y = camHeight(t), a = police1.state(t), q = p1Path.pos(a.s + z);
  return v3([q[0], y, q[1]], inCar(p1Keys, t, [0, y - 0.012, z]), 1 - ramp(Math.abs(z), 1.2, 2.4));
}
/* 2. where the camera would like to be and where it would like to look, at any time */
const P0 = [0.5, 19, 35], A0 = [-3, 11, -60], T_DOWN = 4.4, T_GLIDE = 0.7;
/* how far down the opening glide the camera is (0 to 1): a steady glide for the first moments, then it eases to a stop in front of her */
const glide = t => { const D = T_DOWN - T_GLIDE, E = T_GLIDE + D / 2; if (t <= T_GLIDE) return t / E; if (t >= T_DOWN) return 1; return (T_GLIDE + 0.5 * ((t - T_GLIDE) + D / Math.PI * Math.sin(Math.PI * (t - T_GLIDE) / D))) / E; };
function womanRig(t) { /* in front of her, backing away at her pace; over her shoulder once she turns to look down the road */
  const w = womanAt(t), turn = ramp(t, T_PASS - 2.6, T_PASS - 0.9);
  return [w[0] - lerp(1.15, 1.05, turn), lerp(1.58, 1.64, turn), w[2] + lerp(3.3, 2.9, turn)];
}
function idealPos(t) {
  if (t < T_LAUNCH + 0.9) {
    const e = glide(t), rig = womanRig(t), down = v3(P0, rig, e);
    if (t < T_LAUNCH) return down;
  }
  const i = clamp(t / FINE, 0, NS - 1.001), i0 = Math.floor(i), s = lerp(sCam[i0], sCam[i0 + 1], i - i0), q = camPath.pos(s);
  return [q[0], camHeight(t), q[1]];
}
function idealAim(t) {
  const w = womanAt(t), wHead = [w[0] + 0.55, 1.45, w[2]], h = heroAt(t), hp = [h.p[0], lerp(0.95, 1.15, ramp(t, T_SIDE - 2, T_SIDE - 0.5)), h.p[2]];
  hp[1] -= 1.5 * ramp(t, T_IN - 0.2, T_IN + 0.5) * (1 - ramp(t, T_OUT - 0.3, T_OUT + 0.4)); /* inside police car 1: look down a little, over the dashboard */
  if (t < T_DOWN) return v3(A0, wHead, sstep(glide(t) ** 1.4));
  /* she turns and looks; the camera eases off her toward the car coming up the road, then goes with it as it passes */
  const toCar = 0.5 * ramp(t, T_PASS - 1.8, T_PASS - 0.75) + 0.5 * ramp(t, T_PASS - 0.75, T_PASS - 0.15);
  let aim = v3(wHead, hp, toCar);
  /* the crash: the aim leans off the getaway car toward police car 1 while it goes through the crates */
  const crash = 0.55 * ramp(t, T_CRATES - 1.1, T_CRATES + 0.1) * (1 - ramp(t, T_CRATES + 0.9, T_CRATES + 2.3));
  if (crash > 0) { const q = police1.state(t); aim = v3(aim, [q.x, 0.8, q.z], crash); }
  /* at the very end the aim lifts off the cars toward the road ahead of them, so the sky comes into the picture */
  const lift = ramp(t, 26.4, 29.4); if (lift > 0) aim = v3(aim, [hp[0] - 40, 15, hp[2] + 1], lift * 0.85);
  return aim;
}
/* a point given inside a keyed car, in the world, at time t: the car's pose is the app's curve through its keys (turn order Y, X, Z) */
function inCar(keys, t, l) {
  const p = sampleField(keys, t, 'p', 'smooth'), r = sampleField(keys, t, 'r', 'smooth').map(v => v * D2R);
  const cz = Math.cos(r[2]), sz = Math.sin(r[2]), cx = Math.cos(r[0]), sx = Math.sin(r[0]), cy = Math.cos(r[1]), sy = Math.sin(r[1]);
  let [x, y, z] = l; [x, y] = [x * cz - y * sz, x * sz + y * cz]; [y, z] = [y * cx - z * sx, y * sx + z * cx]; [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  return [p[0] + x, p[1] + y, p[2] + z];
}
/* 3. fly it: the camera chases the ideal with a spring that knows the ideal's speed (so it does not trail a steady move),
      its acceleration is capped, and it leans into its turns */
const cam = [];
{
  const WP = 6, WA = 11, ACC = 7.2;
  let p = idealPos(0), a = idealAim(0), vp = v3(idealPos(0), idealPos(FINE), 1).map((v, i) => (v - p[i]) / FINE), va = [0, 0, 0], roll = 0;
  const d = (f, t) => { const x = f(Math.max(0, t - FINE)), y = f(t + FINE); return y.map((v, i) => (v - x[i]) / (t > 0 ? 2 * FINE : FINE)); };
  for (let i = 0; i < NS; i++) {
    const t = i * FINE, ip = idealPos(t), ia = idealAim(t), ivp = d(idealPos, t), iva = d(idealAim, t);
    let acc = ip.map((v, k) => WP * WP * (v - p[k]) + 2 * WP * (ivp[k] - vp[k])); const am = Math.hypot(...acc); if (am > ACC) acc = acc.map(v => v * ACC / am);
    const aa = ia.map((v, k) => WA * WA * (v - a[k]) + 2 * WA * (iva[k] - va[k]));
    /* lean: the sideways part of the acceleration, seen from the camera */
    const fx = a[0] - p[0], fz = a[2] - p[2], fl = Math.hypot(fx, fz) || 1, leftX = fz / fl, leftZ = -fx / fl; /* camera-left on the ground */
    const wantRoll = clamp(1.15 * (acc[0] * leftX + acc[2] * leftZ), -9, 9); roll += (wantRoll - roll) * FINE / 0.4;
    cam.push({ t, p: p.slice(), tg: a.slice(), roll, f: lens(t) });
    vp = vp.map((v, k) => v + acc[k] * FINE); p = p.map((v, k) => v + vp[k] * FINE);
    va = va.map((v, k) => v + aa[k] * FINE); a = a.map((v, k) => v + va[k] * FINE);
  }
  /* take out anything quicker than the keys can carry (two keys a second): a bell-shaped average over about half a second, the same
     before and after each moment, so nothing is delayed. This is also what makes the flight feel heavy instead of twitchy. */
  const SIG = 0.27 / FINE, W = Math.round(3 * SIG), G = []; for (let k = -W; k <= W; k++) G.push(Math.exp(-0.5 * (k / SIG) ** 2));
  /* past either end the flight is carried on in a straight line (mirrored through the end point), so the ends are not pulled inward */
  const blur = get => { const X = cam.map(get), at = j => j < 0 ? 2 * X[0] - X[Math.min(NS - 1, -j)] : j >= NS ? 2 * X[NS - 1] - X[Math.max(0, 2 * (NS - 1) - j)] : X[j]; return X.map((_, i) => { let s = 0, w = 0; for (let k = -W; k <= W; k++) { s += G[k + W] * at(i + k); w += G[k + W]; } return s / w; }); };
  const cols = [0, 1, 2].map(k => blur(c => c.p[k])), colsA = [0, 1, 2].map(k => blur(c => c.tg[k])), rl = blur(c => c.roll);
  cam.forEach((c, i) => { c.p = cols.map(col => col[i]); c.tg = colsA.map(col => col[i]); c.roll = rl[i]; });
  /* through the police car: here the camera's place is given inside the car, and the car is taken exactly as the app will draw it
     (the same curve through the car's own keys), so the camera cannot drift into a seat or a pillar */
  cam.forEach(c => { const w = lockW(c.t); if (w > 0) { c.pre = c.p; c.p = v3(c.p, withCar(c.t), w); } });
}
/* 4. write it as keys: one every half second, then more wherever the app's curve through the keys would leave the flight */
const camSample = t => { const i = clamp(t / FINE, 0, NS - 1.001), i0 = Math.floor(i), u = i - i0, A = cam[i0], B = cam[i0 + 1]; return { t, p: v3(A.p, B.p, u), tg: v3(A.tg, B.tg, u), roll: lerp(A.roll, B.roll, u), f: lerp(A.f, B.f, u) }; };
const keyOf = t => { const c = camSample(t); return { t: r3(t), p: c.p.map(r3), tg: c.tg.map(r3), f: r3(c.f), roll: r3(c.roll), fd: r3(dist(c.p, c.tg)) }; };
/* Key times, on whole frames. Two a second is enough for most of the flight; four a second where it has to be exact (the whip as the
   car passes, and the way through the police car). The app draws its curve through each key from the keys either side, so a sudden
   change of spacing while the camera is speeding up shows as a jolt: the spacing changes by two frames at a time. */
const TIGHT = [[T_LAUNCH - 0.4, T_LOCK_D + 0.2]].map(r => r.map(t => Math.round(t * FPS)));
const stepAt = fr => { let d = 1e9; for (const [x, y] of TIGHT) d = Math.min(d, fr < x ? x - fr : fr > y ? fr - y : 0); return Math.min(12, 6 + 2 * Math.floor(d / 12)); };
let camKeys = []; {
  const end = DUR * FPS, frames = [0]; let fr = 0, prev = 12;
  while (fr < TIGHT[TIGHT.length - 1][1]) { const st = clamp(stepAt(fr), prev - 2, prev + 2); prev = st; fr += st; frames.push(fr); }
  /* after the last tight stretch: 8, 10, then twelves that land exactly on the last frame (any odd frames are shared out one each) */
  const rest = end - fr - 18, n = Math.floor(rest / 12), odd = rest - 12 * n;
  for (const st of [8, 10, ...Array.from({ length: n }, (_, k) => 12 + (k < odd ? 1 : 0))]) { fr += st; frames.push(fr); }
  camKeys = frames.map(x => keyOf(x / FPS));
}
let bakeErr = 0, bakeAng = 0, carErr = 0;
function worst() {
  bakeErr = 0; bakeAng = 0; carErr = 0;
  for (let i = 0; i < NS; i += 5) {
    const c = cam[i], bp = sampleField(camKeys, c.t, 'p', 'natural'), bt = sampleField(camKeys, c.t, 'tg', 'natural'), e = dist(bp, c.p);
    const d1 = c.tg.map((v, k) => v - c.p[k]), d2 = bt.map((v, k) => v - bp[k]), ang = Math.acos(clamp((d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]) / (Math.hypot(...d1) * Math.hypot(...d2)), -1, 1)) * R2D;
    bakeErr = Math.max(bakeErr, e); bakeAng = Math.max(bakeAng, ang); if (lockW(c.t) > 0.5) carErr = Math.max(carErr, e);
  }
}
worst();
/* the flight's numbers as the app will play it (the curve through the keys, 48 samples a second): the design's targets S2 to S4 */
function flightNumbers() {
  const dt = 1 / 48, N = Math.round(DUR / dt), P = [], D = [], F = [], Rl = [];
  for (let i = 0; i <= N; i++) { const t = i * dt, p = sampleField(camKeys, t, 'p', 'natural'), g = sampleField(camKeys, t, 'tg', 'natural'), d = g.map((v, k) => v - p[k]), l = Math.hypot(...d); P.push(p); D.push(d.map(v => v / l)); F.push(sampleField(camKeys, t, 'f', 'natural')[0]); Rl.push(sampleField(camKeys, t, 'roll', 'natural')[0]); }
  const o = { speed: 0, accel: 0, accelAt: 0, turn: 0, turnAt: 0, whip: 0, whipFor: 0, roll: 0, lens: 0, low: 99, accBy: new Array(Math.ceil(DUR * 2)).fill(0), turnBy: new Array(Math.ceil(DUR * 2)).fill(0) };
  for (let i = 1; i < N; i++) {
    const t = i * dt, v = dist(P[i + 1], P[i - 1]) / (2 * dt), a = Math.hypot(...P[i].map((_, k) => (P[i + 1][k] - 2 * P[i][k] + P[i - 1][k]) / (dt * dt)));
    const turn = Math.acos(clamp(D[i + 1][0] * D[i - 1][0] + D[i + 1][1] * D[i - 1][1] + D[i + 1][2] * D[i - 1][2], -1, 1)) * R2D / (2 * dt), whip = Math.abs(t - T_PASS) < 1.2;
    const b = Math.min(o.accBy.length - 1, Math.floor(t * 2)); o.accBy[b] = Math.max(o.accBy[b], a); o.turnBy[b] = Math.max(o.turnBy[b], turn);
    o.speed = Math.max(o.speed, v); if (a > o.accel) { o.accel = a; o.accelAt = t; } o.roll = Math.max(o.roll, Math.abs(Rl[i])); o.lens = Math.max(o.lens, Math.abs(F[i + 1] - F[i - 1]) / (2 * dt)); o.low = Math.min(o.low, P[i][1]);
    if (whip) { o.whip = Math.max(o.whip, turn); if (turn > 90) o.whipFor += dt; } else if (turn > o.turn) { o.turn = turn; o.turnAt = t; }
  }
  return o;
}

/* ================================ the project ================================ */
export function buildProject() {
  const settings = {
    duration: DUR, fps: FPS, aspect: '16:9', size: 1920, interp: 'smooth', loop: true,
    env: 'custom', sky: '#4c5a7a', groundColor: '#5c5a55', sunColor: '#ffa55e', sunInt: 4.4, sunEl: 20, sunAz: 8, ambInt: 0.95, fog: true, fogDensity: 0.0055,
    groundOn: true, gridOn: false, style: 'shaded', exportGrid: false, guides: 'none', depthAuto: true, depthNear: 0.5, depthFar: 25, shadows: true, shadowSoft: 0.25,
    clouds: { cover: 0.66, look: 'storm', drift: 'fast', dir: 200, soft: 0.2, seed: 7 },
  };
  /* everything above is worked out with the woman near the origin. The scene is written shifted, so the whole street sits in the
     middle of the app's 600 m ground and its edges stay out of sight in the haze. Riders keep their place inside the car. */
  const SHIFT = [80, -110], mv = p => [r3(p[0] + SHIFT[0]), p[1], r3(p[2] + SHIFT[1])];
  const placed = objects.map(o => o.parent ? o : { ...o, base: { ...o.base, p: mv(o.base.p) }, keys: o.keys.map(k => ({ ...k, p: mv(k.p) })) });
  const keys = camKeys.map(k => ({ ...k, p: mv(k.p), tg: mv(k.tg) })), base = { ...keys[0] }; delete base.t;
  const camera = { base, keys, shake: 0.25, natural: 1, lookAtId: null, follow: false, feel: 'constant', dof: { on: true, fstop: 2.8, auto: true, strength: 2 } };
  return { app: 'ShotRef', version: 2, state: { meta: { id: 'sample-street-chase', name: 'Street chase' }, settings, camera, objects: placed, groups }, assets: {} };
}
/* where a keyed item is at time t, as this script worked it out */
export function objPose(id, t) { const o = objects.find(q => q.id === id); if (!o) return null; const p = o.keys.length ? sampleField(o.keys, t, 'p', 'smooth') : o.base.p, r = o.keys.length ? sampleField(o.keys, t, 'r', 'smooth') : o.base.r; return { p, yaw: r[1] }; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = arg('--out') || path.join(root, 'samples', 'street-chase.shotref');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(buildProject()));
  const ev = { T_PASS, T_WORKS, T_JCT, T_HEADON, T_CRATES, T_LAUNCH, T_JOIN: join.t, T_IN, T_OUT, T_OFF, T_SIDE, T_FREE };
  console.log(`wrote ${path.relative(root, out)}: ${objects.length} items, ${camKeys.length} camera keys, bake error ${bakeErr.toFixed(3)} m / ${bakeAng.toFixed(2)} deg, inside the police car ${carErr.toFixed(3)} m`);
  console.log('events: ' + Object.entries(ev).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', '));
  const n = flightNumbers();
  console.log(`flight: speed ${n.speed.toFixed(1)} m/s (28), accel ${n.accel.toFixed(1)} m/s2 at ${n.accelAt.toFixed(1)} s (9), turn ${n.turn.toFixed(0)} deg/s at ${n.turnAt.toFixed(1)} s (90), whip ${n.whip.toFixed(0)} deg/s for ${n.whipFor.toFixed(2)} s (240, 0.8), roll ${n.roll.toFixed(1)} deg (12), lens ${n.lens.toFixed(1)} mm/s (12), lowest ${n.low.toFixed(2)} m (0.4)`);
  const dbg = arg('--debug');
  if (process.argv.includes('--car')) for (let i = Math.round((join.t - 0.4) / FINE); i < (T_OFF + 0.8) / FINE; i += 12) { const c = cam[i], a = cam[i - 12], b = cam[i + 12], e = withCar(c.t), acc = Math.hypot(...c.p.map((v, k) => (a.p[k] - 2 * v + b.p[k]) / 0.01)), accE = Math.hypot(...e.map((v, k) => (withCar(c.t - 0.1)[k] - 2 * v + withCar(c.t + 0.1)[k]) / 0.01)); console.log(c.t.toFixed(2), 'carZ', carZ(c.t).toFixed(2), 'w', lockW(c.t).toFixed(2), 'flown-to-exact', c.pre ? dist(c.pre, e).toFixed(2) : '-', 'accel', acc.toFixed(1), 'exact accel', accE.toFixed(1)); }
  if (process.argv.includes('--verbose')) { console.log('accel by half second: ' + n.accBy.map((v, i) => (i % 2 ? '' : i / 2 + ':') + v.toFixed(0)).join(' ')); console.log('turn  by half second: ' + n.turnBy.map((v, i) => (i % 2 ? '' : i / 2 + ':') + v.toFixed(0)).join(' ')); console.log('key times: ' + camKeys.map(k => k.t.toFixed(2)).join(' ')); }
  if (dbg) {
    const tracks = {}; for (const [id, m] of Object.entries({ hero, police1, police2, van, oncoming })) tracks[id] = Array.from({ length: 301 }, (_, i) => { const a = m.state(i / 10); return [r3(a.x), r3(a.z), r3(a.hdg * R2D), r3(a.v)]; });
    const lead = Array.from({ length: 301 }, (_, i) => { const h = heroAt(i / 10); return r3(sCam[Math.round(i / 10 / FINE)] - camPath.project(h.p[0], h.p[2])); });
    fs.mkdirSync(path.dirname(dbg), { recursive: true });
    fs.writeFileSync(dbg, JSON.stringify({ ev, tracks, lead, cam: Array.from({ length: 301 }, (_, i) => { const c = camSample(i / 10); return { p: c.p.map(r3), tg: c.tg.map(r3), roll: r3(c.roll), f: r3(c.f) }; }), camKeyTimes: camKeys.map(k => k.t), objects: objects.map(o => ({ id: o.id, type: o.type, p: o.base.p, r: o.base.r, s: o.base.s, keys: o.keys.length })) }));
  }
}

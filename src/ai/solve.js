/* Camera solvers for the assistant (pure, no imports): the geometry the model used to do in its head.
 *
 * A camera here is { p: [x, y, z], yaw, pitch, f } with no roll (world +Y up): yaw 0 looks down -Z, pitch > 0 tilts up (radians), f the
 * lens in mm. The frame is the shot's: ar its aspect (width / height), the sensor 36 mm across its long side (ShotRef's filmGauge).
 * Frame points are fractions: u 0 left to 1 right, v 0 top to 1 bottom.
 *
 *   tans(f, ar)                    -> { h, v } half-angle tangents of the frame
 *   basis(yaw, pitch)              -> { r, u, f } the camera's right, up and forward
 *   project(cam, P, ar)            -> { u, v, z } where world point P lands (z: its depth in front of the lens; <= 0 behind)
 *   horizonV(cam, ar)              -> v of the horizon (eye level far away) in the frame's middle
 *   aimFor(p, E, f, ar, u, v)      -> { yaw, pitch, tg } | null: the camera at p aims so E lands at (u, v); tg is a point it looks at
 *   poseOf(p, tg)                  -> { yaw, pitch } of a camera at p looking at tg
 *   fit(marks, start, opts)        -> { cam, err, worst, iters } the camera that puts marked world points on their frame marks (photo match)
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = a => Math.hypot(a[0], a[1], a[2]);

export function tans(f, ar) {
  const sv = ar >= 1 ? 36 / ar : 36, v = sv / (2 * f);
  return { h: v * ar, v };
}

export function basis(yaw, pitch) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return { r: [cy, 0, -sy], u: [sy * sp, cp, cy * sp], f: [-sy * cp, sp, -cy * cp] };
}

export function project(cam, P, ar) {
  const B = basis(cam.yaw, cam.pitch), d = sub(P, cam.p), z = dot(d, B.f), T = tans(cam.f, ar);
  if (z <= 1e-6) return { u: NaN, v: NaN, z };
  return { u: 0.5 + 0.5 * (dot(d, B.r) / z) / T.h, v: 0.5 - 0.5 * (dot(d, B.u) / z) / T.v, z };
}

export function horizonV(cam, ar) { return 0.5 + 0.5 * Math.tan(cam.pitch) / tans(cam.f, ar).v; }

export function poseOf(p, tg) {
  const d = sub(tg, p), h = Math.hypot(d[0], d[2]);
  return { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], h) };
}

/* the aim that puts world point E at (u, v) of the frame for a level camera at p: solved exactly (no roll), null when no tilt can */
export function aimFor(p, E, f, ar, u, v) {
  const w = sub(E, p), wl = len(w); if (wl < 1e-6) return null;
  const T = tans(f, ar), X = (2 * u - 1) * T.h, Y = (1 - 2 * v) * T.v, n = Math.hypot(X, Y, 1);
  const s = n * w[1] / wl, R = Math.hypot(1, Y);
  if (Math.abs(s) > R) return null;
  const pitch = Math.asin(s / R) - Math.atan2(Y, 1);
  if (Math.abs(pitch) > 1.55) return null; /* straight up or down: no level camera does it */
  const A = Y * Math.sin(pitch) - Math.cos(pitch), yaw = Math.atan2(w[0], w[2]) - Math.atan2(X, A);
  const B = basis(yaw, pitch);
  return { yaw, pitch, tg: [p[0] + B.f[0] * wl, p[1] + B.f[1] * wl, p[2] + B.f[2] * wl] };
}

/* photo match: the camera (position, yaw, pitch and lens) that puts each marked world point P on its mark (u, v), and the horizon on
   its mark. A damped least-squares fit (Levenberg-Marquardt, numeric derivatives) from each start, keeping the best; soft priors hold
   the lens near opts.f0 and the camera near its start, strongly when the marks alone can't decide (one person: distance and lens trade).
   marks: { points: [{ P, u, v }], horizon: v | null }; starts: [{ p, yaw, pitch, f }]; opts: { ar, lens: [min, max], fixLens, f0, prior, floor } */
export function fit(marks, starts, opts) {
  const { ar, lens = [10, 600], fixLens = false, floor = 0.05 } = opts;
  const pts = marks.points || [], hz = marks.horizon;
  const f0 = opts.f0 || 35, prior = opts.prior != null ? opts.prior : pts.length >= 3 ? 0.0005 : 0.02;
  const camOf = (x, s) => ({ p: [x[0], Math.max(floor, x[1]), x[2]], yaw: x[3], pitch: clamp(x[4], -1.5, 1.5), f: fixLens ? f0 : clamp(Math.exp(x[5]), lens[0], lens[1]), s });
  const resid = (x, s) => {
    const cam = camOf(x, s), out = [];
    for (const m of pts) { const q = project(cam, m.P, ar); if (!Number.isFinite(q.u)) { out.push(3, 3); continue; } out.push(q.u - m.u, q.v - m.v); } /* behind or at the lens */
    if (hz != null) out.push(horizonV(cam, ar) - hz);
    /* the priors: the lens (in stops of focal length) and the distance from the start. With 3 marks or more a stop of lens weighs under a 1%
       miss, so the marks decide; with 2 (one person's head and feet) they can't tell distance from lens, and the prior holds both near the start */
    out.push(fixLens ? 0 : prior * Math.log(cam.f / f0) * 4);
    out.push(prior * (x[0] - s.p[0]) * 0.5, prior * (x[1] - s.p[1]) * 0.5, prior * (x[2] - s.p[2]) * 0.5);
    return out;
  };
  const cost = r => r.reduce((a, v) => a + v * v, 0);
  let best = null;
  for (const s of starts) {
    let x = [s.p[0], s.p[1], s.p[2], s.yaw, s.pitch, Math.log(fixLens ? f0 : s.f)], r = resid(x, s), c = cost(r), lam = 1e-2, it = 0, done = false;
    const nVar = fixLens ? 5 : 6;
    for (; it < 80 && !done; it++) {
      const J = [];
      for (let k = 0; k < nVar; k++) { const h = k < 3 ? 1e-4 : 1e-5, y = x.slice(); y[k] += h; const r2 = resid(y, s); J.push(r2.map((v, i) => (v - r[i]) / h)); }
      /* (JtJ + lam diag) dx = -Jt r */
      const A = [], g = [];
      for (let a = 0; a < nVar; a++) { A.push([]); g.push(-J[a].reduce((t, v, i) => t + v * r[i], 0)); for (let b = 0; b < nVar; b++) A[a].push(J[a].reduce((t, v, i) => t + v * J[b][i], 0)); }
      let stepped = false;
      for (let tries = 0; tries < 8 && !stepped; tries++) {
        const M = A.map((row, a) => row.map((v, b) => a === b ? v + lam * (v || 1e-9) + 1e-12 : v));
        const dx = solveLin(M, g); if (!dx) { lam *= 10; continue; }
        const y = x.slice(); for (let k = 0; k < nVar; k++) y[k] += dx[k];
        const r2 = resid(y, s), c2 = cost(r2);
        if (c2 < c) { const gain = c - c2; x = y; r = r2; c = c2; lam = Math.max(lam / 3, 1e-7); stepped = true; if (gain < 1e-14) done = true; }
        else lam *= 4;
      }
      if (!stepped) break;
    }
    if (Number.isFinite(c) && (!best || c < best.c)) best = { c, x, s, it };
  }
  if (!best) best = { c: Infinity, x: [starts[0].p[0], starts[0].p[1], starts[0].p[2], starts[0].yaw, starts[0].pitch, Math.log(fixLens ? f0 : starts[0].f)], s: starts[0], it: 0 };
  const cam = camOf(best.x, best.s); delete cam.s;
  /* how far each mark misses, in % of the frame (the priors left out) */
  const miss = pts.map(m => { const q = project(cam, m.P, ar); return Number.isFinite(q.u) ? Math.hypot((q.u - m.u) * ar, q.v - m.v) * 100 / Math.max(1, ar) : 100; });
  const hzMiss = hz != null ? Math.abs(horizonV(cam, ar) - hz) * 100 : null;
  return { cam, miss, hzMiss, worst: Math.max(0, ...miss, hzMiss || 0), iters: best.it };
}

/* Gaussian elimination with partial pivoting; null when singular */
function solveLin(A, b) {
  const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let p = c; for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let i = c + 1; i < n; i++) { const k = M[i][c] / M[c][c]; for (let j = c; j <= n; j++) M[i][j] -= k * M[c][j]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}

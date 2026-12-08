/* Walking routes round still items for the assistant (pure, no imports): the corner points the model used to work out in its head.
 * Design: docs/superpowers/specs/2026-12-08-ai-paths-round-furniture-design.md.
 *
 * On the floor only (x, z), in the terms of arrange.js: a footprint R is a turned rectangle { c: [x, z], yaw, hw, hd } (yaw in degrees,
 * 0 faces +Z; hw half width across its heading, hd half depth along it).
 *
 *   grow(R, r)                  the rectangle grown by r on every side (the walker's half width plus a clearance)
 *   inside(p, R)                p is strictly inside R
 *   crosses(a, b, R)            the straight leg a -> b runs through R's inside (touching an edge or a corner is not crossing)
 *   nearestAround(R, from)      the nearest point on R's edge from a point (outside it, or pushed out the shortest way from inside)
 *   route(a, b, obstacles)      the shortest way from a to b round the obstacles (grown rectangles):
 *                               -> { pts: [[x, z], ...] a first and b last, around: [obstacle indices it turns round], blocked, skipped: [indices] }
 *                               skipped: obstacles a or b stand inside (left out, so the walk still arrives); blocked: no way round (pts is a, b)
 */

const D2R = Math.PI / 180;
const E = 1e-6;
const axes = R => { const s = Math.sin(R.yaw * D2R), c = Math.cos(R.yaw * D2R); return { f: [s, c], x: [c, -s] }; };
const toLocal = (p, R, A) => { const dx = p[0] - R.c[0], dz = p[1] - R.c[1]; return [dx * A.x[0] + dz * A.x[1], dx * A.f[0] + dz * A.f[1]]; };
const toWorld = (l, R, A) => [R.c[0] + l[0] * A.x[0] + l[1] * A.f[0], R.c[1] + l[0] * A.x[1] + l[1] * A.f[1]];
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export const grow = (R, r) => ({ c: R.c.slice(), yaw: R.yaw, hw: R.hw + r, hd: R.hd + r });

export function inside(p, R) {
  const l = toLocal(p, R, axes(R));
  return Math.abs(l[0]) < R.hw - E && Math.abs(l[1]) < R.hd - E;
}

/* Liang-Barsky against the rectangle shrunk by a hair: a leg along an edge or through a corner doesn't cross */
export function crosses(a, b, R) {
  const A = axes(R), p = toLocal(a, R, A), q = toLocal(b, R, A), d = [q[0] - p[0], q[1] - p[1]];
  const hw = R.hw - 1e-4, hd = R.hd - 1e-4;
  if (hw <= 0 || hd <= 0) return false;
  let t0 = 0, t1 = 1;
  const clip = (den, num) => { /* den * t <= num */
    if (Math.abs(den) < 1e-12) return num >= 0;
    const t = num / den;
    if (den > 0) { if (t < t1) t1 = t; } else if (t > t0) t0 = t;
    return t0 <= t1;
  };
  if (!clip(d[0], hw - p[0]) || !clip(-d[0], hw + p[0]) || !clip(d[1], hd - p[1]) || !clip(-d[1], hd + p[1])) return false;
  return (t1 - t0) * Math.hypot(d[0], d[1]) > 1e-4;
}

export function nearestAround(R, from) {
  const A = axes(R), l = toLocal(from, R, A);
  let x = Math.max(-R.hw, Math.min(R.hw, l[0])), z = Math.max(-R.hd, Math.min(R.hd, l[1]));
  if (Math.abs(l[0]) < R.hw && Math.abs(l[1]) < R.hd) { /* inside: out the shortest way */
    if (R.hw - Math.abs(l[0]) < R.hd - Math.abs(l[1])) x = l[0] < 0 ? -R.hw : R.hw; else z = l[1] < 0 ? -R.hd : R.hd;
  }
  return toWorld([x, z], R, A);
}

/* the corners a walk may turn at: just outside each grown rectangle (so a leg from one corner to the next runs along its edge) */
function corners(R) {
  const A = axes(R), w = R.hw + 0.01, d = R.hd + 0.01;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(l => toWorld(l, R, A));
}

/* A* over the visibility graph of a, b and the corners of the obstacles in use */
function search(a, b, obs, use) {
  const nodes = [a, b], owner = [-1, -1];
  for (const i of use) for (const p of corners(obs[i])) if (!use.some(j => j !== i && inside(p, obs[j]))) { nodes.push(p); owner.push(i); }
  const N = nodes.length, g = new Array(N).fill(Infinity), from = new Array(N).fill(-1), done = new Array(N).fill(false);
  const clear = (i, j) => { const p = nodes[i], q = nodes[j]; for (const k of use) if (crosses(p, q, obs[k])) return false; return true; };
  g[0] = 0;
  for (;;) {
    let cur = -1, best = Infinity;
    for (let i = 0; i < N; i++) if (!done[i] && g[i] < Infinity) { const f = g[i] + dist(nodes[i], b); if (f < best) { best = f; cur = i; } }
    if (cur < 0) return null;
    if (cur === 1) break;
    done[cur] = true;
    for (let j = 0; j < N; j++) {
      if (done[j] || j === cur) continue;
      const ng = g[cur] + dist(nodes[cur], nodes[j]);
      if (ng >= g[j] - 1e-9) continue;
      if (!clear(cur, j)) continue;
      g[j] = ng; from[j] = cur;
    }
  }
  const idx = []; for (let i = 1; i !== -1; i = from[i]) idx.unshift(i);
  return { pts: idx.map(i => nodes[i]), around: [...new Set(idx.map(i => owner[i]).filter(i => i >= 0))] };
}

const MAX_OBS = 120; /* the nearest this many are searched at most (a big street set) */
export function route(a, b, obstacles) {
  const skipped = [], live = [];
  obstacles.forEach((R, i) => { if (inside(a, R) || inside(b, R)) skipped.push(i); else live.push(i); });
  const blocks = (p, q, list) => list.some(i => crosses(p, q, obstacles[i]));
  if (!blocks(a, b, live)) return { pts: [a, b], around: [], blocked: false, skipped };
  /* near the leg first (its box grown by 3 m or three quarters of its length), then everything */
  const L = dist(a, b), M = Math.max(3, 0.75 * L), lo = [Math.min(a[0], b[0]) - M, Math.min(a[1], b[1]) - M], hi = [Math.max(a[0], b[0]) + M, Math.max(a[1], b[1]) + M];
  const reach = R => R.hw + R.hd;
  const near = live.filter(i => { const R = obstacles[i], r = reach(R); return R.c[0] + r >= lo[0] && R.c[0] - r <= hi[0] && R.c[1] + r >= lo[1] && R.c[1] - r <= hi[1]; });
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], byNear = list => list.slice().sort((i, j) => dist(mid, obstacles[i].c) - dist(mid, obstacles[j].c)).slice(0, MAX_OBS);
  const ok = r => r && r.pts.every((p, k) => !k || !blocks(r.pts[k - 1], p, live));
  /* the nearest first; then whatever a found way still runs through is added to the search, and it is run again (a long wall outside
     the nearest ones); then everything near the way, a few times at most */
  let use = byNear(near), r = search(a, b, obstacles, use);
  for (let k = 0; k < 8 && !ok(r); k++) {
    const way = r ? r.pts : [a, b], hit = live.filter(i => !use.includes(i) && way.some((p, j) => j && crosses(way[j - 1], p, obstacles[i])));
    const more = hit.length ? hit : near.length < live.length && k === 0 ? byNear(live).filter(i => !use.includes(i)) : [];
    if (!more.length) break;
    use = use.concat(more); r = search(a, b, obstacles, use);
  }
  if (!ok(r)) return { pts: [a, b], around: [], blocked: true, skipped };
  return { pts: r.pts, around: r.around, blocked: false, skipped };
}

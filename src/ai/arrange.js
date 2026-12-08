/* Placing by relationship and arrangement for the assistant (pure, no imports): the floor sums the model used to do in its head.
 * Design: docs/superpowers/specs/2026-12-08-ai-placing-design.md.
 *
 * On the floor only (x, z). A heading ("yaw") is in degrees like the scene's turn: 0 faces +Z, 90 faces +X; dirOf(yaw) = [sin, cos].
 * An item's own left is its heading + 90 (a person facing +Z has their left at +X), its right heading - 90.
 * A footprint F is a turned rectangle: { c: [x, z] its middle, yaw, hw, hd } (half width across, half depth along its heading).
 * An item still to be placed gives { hw, hd, ox, oz }: its half sizes and the middle of its box from its origin, in its own terms
 * (ox along its local +X, oz along its local +Z, both before its turn).
 * cam: the camera at 0 s in the world, { p: [x, y, z], tg: [x, y, z] }, or null.
 *
 *   dirOf(yaw), headingOf([x, z]), faceYaw(from, to)    directions and headings
 *   support(F, n)                                       how far F reaches from its middle along the unit direction n
 *   sideDir(side, F, cam) -> [x, z] | string           the way out from F for a side word (a string is the reason it can't)
 *   alongDir(n, F, cam) -> [x, z]                       the way along that side: towards screen right, or farther when the side runs away from the camera
 *   originOf(it, yaw, mid) -> [x, z]                    the origin that puts the item's middle at mid
 *   placeBy(o)                                          one item by another (side, gap, offset), between two, or on top
 *   row(o), around(o), scatter(o)                       arrangements: [{ p: [x, z] (origin), yaw }] in list order
 *   loosen(list, loose, step, rnd)                      a natural irregularity (in place)
 *   overlap(A, B) -> metres                             how deep two footprints overlap (0 when apart)
 *   seedOf(text), rng(seed)                             a fixed random for the same input
 */

export const OWN_SIDES = { front: 0, 'front-left': 45, left: 90, 'back-left': 135, back: 180, 'back-right': -135, right: -90, 'front-right': -45 };
export const VIEW_SIDES = ['screen-left', 'screen-right', 'nearer', 'farther'];

const D2R = Math.PI / 180;
const hyp = (x, z) => Math.hypot(x, z);
const unit = v => { const l = hyp(v[0], v[1]); return l < 1e-9 ? null : [v[0] / l, v[1] / l]; };
const wrap = a => ((a % 360) + 540) % 360 - 180;

export const dirOf = yaw => [Math.sin(yaw * D2R), Math.cos(yaw * D2R)];
export const headingOf = v => wrap(Math.atan2(v[0], v[1]) / D2R);
export const faceYaw = (from, to) => hyp(to[0] - from[0], to[1] - from[1]) < 1e-6 ? null : headingOf([to[0] - from[0], to[1] - from[1]]);

/* the rectangle's reach along n: half width times how much n runs across it, plus half depth times how much it runs along it */
export function support(F, n) {
  const f = dirOf(F.yaw), x = [f[1], -f[0]];
  return F.hw * Math.abs(n[0] * x[0] + n[1] * x[1]) + F.hd * Math.abs(n[0] * f[0] + n[1] * f[1]);
}

/* how the camera sees a point on the floor: right (screen right) and far (away from the lens); null when it looks straight down at it */
export function viewAt(pt, cam) {
  if (!cam) return null;
  const far = unit([pt[0] - cam.p[0], pt[1] - cam.p[2]]) || unit([cam.tg[0] - cam.p[0], cam.tg[2] - cam.p[2]]);
  return far ? { far, right: [-far[1], far[0]] } : null;
}

export function sideDir(side, F, cam) {
  if (Object.prototype.hasOwnProperty.call(OWN_SIDES, side)) return dirOf(F.yaw + OWN_SIDES[side]);
  if (!VIEW_SIDES.includes(side)) return 'side is one of ' + Object.keys(OWN_SIDES).join(', ') + ' (its own sides), ' + VIEW_SIDES.join(', ') + ' (as the camera sees it) or on';
  const v = viewAt(F.c, cam);
  if (!v) return 'the camera looks straight down, so it has no screen left or right here: use the item\'s own sides (front, back, left, right)';
  return side === 'screen-right' ? v.right : side === 'screen-left' ? [-v.right[0], -v.right[1]] : side === 'farther' ? v.far : [-v.far[0], -v.far[1]];
}

/* along a side whose way out is n: + is towards screen right, or farther when the side runs away from the camera (its own left then) */
export function alongDir(n, F, cam) {
  const t = [n[1], -n[0]], v = viewAt(F.c, cam);
  if (!v) return t;
  const r = t[0] * v.right[0] + t[1] * v.right[1];
  if (Math.abs(r) >= 0.3) return r >= 0 ? t : [-t[0], -t[1]];
  const f = t[0] * v.far[0] + t[1] * v.far[1];
  return f >= 0 ? t : [-t[0], -t[1]];
}

/* the box's middle from the origin, turned with the item */
const offOf = (it, yaw) => { const s = Math.sin(yaw * D2R), c = Math.cos(yaw * D2R); return [it.ox * c + it.oz * s, -it.ox * s + it.oz * c]; };
export function originOf(it, yaw, mid) { const o = offOf(it, yaw); return [mid[0] - o[0], mid[1] - o[1]]; }
const fp = (it, yaw, mid) => ({ c: mid, yaw, hw: it.hw, hd: it.hd });

/* the facing is worked out from the place and the place from the facing (a turned box reaches further one way): settled in three passes.
   face(mid) -> yaw | null (null keeps yaw0) */
function settle(yaw0, face, at) {
  let yaw = yaw0, mid = at(yaw);
  for (let k = 0; k < 3; k++) { const y = face ? face(mid) : null; if (y == null || Math.abs(wrap(y - yaw)) < 0.05) { if (y != null) yaw = y; break; } yaw = y; mid = at(yaw); }
  return { mid, yaw };
}

/* one item. o: { item, yaw0, face, cam } and one of
     { ref: F, side, gap, offset }   by another item's side (gap: clear metres edge to edge; offset: along that side)
     { ref: F, side: 'on', offset }  over its middle (the caller puts it on the top)
     { between: [Fa, Fb] }           the middle point between two
   -> { p: origin [x, z], yaw, mid, n } or { err } */
export function placeBy(o) {
  const { item, yaw0, face, cam } = o;
  if (o.between) {
    const [a, b] = o.between, mid = [(a.c[0] + b.c[0]) / 2, (a.c[1] + b.c[1]) / 2];
    const r = settle(yaw0, face, () => mid);
    return { p: originOf(item, r.yaw, mid), yaw: r.yaw, mid };
  }
  const F = o.ref, off = o.offset || 0;
  if (o.side === 'on') {
    const v = viewAt(F.c, cam), t = v ? v.right : dirOf(F.yaw - 90), mid = [F.c[0] + t[0] * off, F.c[1] + t[1] * off];
    const r = settle(yaw0, face, () => mid);
    return { p: originOf(item, r.yaw, mid), yaw: r.yaw, mid };
  }
  const n = sideDir(o.side, F, cam);
  if (typeof n === 'string') return { err: n };
  const t = alongDir(n, F, cam), base = support(F, n) + (o.gap || 0);
  const at = yaw => { const d = base + support(fp(item, yaw, F.c), n); return [F.c[0] + n[0] * d + t[0] * off, F.c[1] + n[1] * d + t[1] * off]; };
  const r = settle(yaw0, face, at);
  return { p: originOf(item, r.yaw, r.mid), yaw: r.yaw, mid: r.mid, n };
}

/* a row, or a grid of rows. o: { items, ref?, side, gap, offset, at?, dir? (heading the row runs along), spacing: [across, between rows],
   rows, cam, yaw0s, face(i, mid, ctx) -> yaw | null } with ctx { u: along the row, n: out from what it lines (or towards the camera) }.
   Each row runs left to right as the camera sees it, centred; the first row is the nearest to the item it lines (or to the camera).
   -> [{ p, yaw, mid }] | { err } */
export function row(o) {
  const N = o.items.length, R = Math.max(1, Math.min(N, o.rows || 1)), C = Math.ceil(N / R), [sx, sz] = o.spacing;
  let n, u, base, C0;
  if (o.ref) {
    n = sideDir(o.side, o.ref, o.cam); if (typeof n === 'string') return { err: n };
    u = alongDir(n, o.ref, o.cam); base = support(o.ref, n) + (o.gap || 0); C0 = o.ref.c;
  } else {
    C0 = o.at; const v = viewAt(C0, o.cam);
    u = o.dir != null ? dirOf(o.dir) : v ? v.right : [1, 0];
    const tc = v ? [-v.far[0], -v.far[1]] : [0, 1], perp = [-u[1], u[0]];
    n = perp[0] * tc[0] + perp[1] * tc[1] >= 0 ? perp : [u[1], -u[0]]; /* the side of the line that faces the camera */
    base = 0;
  }
  const off = o.offset || 0, ctx = { u, n };
  let yaws = o.items.map((_, i) => o.yaw0s[i]), out = null;
  for (let pass = 0; pass < 3; pass++) {
    out = [];
    let depth = o.ref ? base : 0; /* the near edge of this row along n */
    for (let r = 0; r < R; r++) {
      const ids = []; for (let k = r * C; k < Math.min(N, (r + 1) * C); k++) ids.push(k);
      const F = ids.map(i => fp(o.items[i], yaws[i], [0, 0]));
      const wide = F.map(f => support(f, u)), deep = F.map(f => support(f, n)), half = Math.max(...deep);
      const L = wide.reduce((a, w) => a + 2 * w, 0) + sx * (ids.length - 1);
      /* lining an item, the rows stack out from it; round a point, the first row runs through it and the rest stack away from the camera */
      if (!o.ref && r === 0) depth = -half;
      const lat = o.ref ? depth + half : -(depth + half);
      let cur = -L / 2;
      ids.forEach((i, k) => {
        const a = cur + wide[k]; cur += 2 * wide[k] + sx;
        const mid = [C0[0] + u[0] * (a + off) + n[0] * lat, C0[1] + u[1] * (a + off) + n[1] * lat];
        out[i] = { mid };
      });
      depth += 2 * half + sz;
    }
    const next = out.map((x, i) => { const y = o.face(i, x.mid, ctx); return y == null ? yaws[i] : y; });
    const moved = next.some((y, i) => Math.abs(wrap(y - yaws[i])) > 0.05); yaws = next;
    if (!moved) break;
  }
  return out.map((x, i) => ({ p: originOf(o.items[i], yaws[i], x.mid), yaw: yaws[i], mid: x.mid }));
}

/* round an item's outline (ref, gap: each side gets people in proportion to its length, spread evenly along it), or a circle of radius
   round ref's middle or at. arc: degrees of the way round; toward: the heading from the middle to the arc's middle.
   o: { items, ref?, at?, radius?, gap, arc, toward, yaw0s, face(i, mid, ctx) } with ctx { n: out from the middle (or the edge), C }
   -> [{ p, yaw, mid }] | { err } */
export function around(o) {
  const N = o.items.length, arc = o.arc, C = o.ref ? o.ref.c : o.at, tw = o.toward;
  let yaws = o.items.map((_, i) => o.yaw0s[i]), spots;
  if (o.radius != null || !o.ref) {
    /* a circle: full, from toward round; part, from one end to the other */
    spots = o.items.map((_, i) => {
      const a = arc >= 359.99 ? tw + i * 360 / N : N === 1 ? tw : tw - arc / 2 + i * arc / (N - 1);
      const n = dirOf(a); return { n, base: o.radius, edge: false };
    });
  } else {
    /* the outline: the sides whose way out lies within the arc, each with a share of the items by its length */
    const F = o.ref, sides = [[0, F.hw], [180, F.hw], [90, F.hd], [-90, F.hd]].map(([s, half]) => ({ n: dirOf(F.yaw + s), half, dep: s === 0 || s === 180 ? F.hd : F.hw, yaw: F.yaw + s }));
    const use = sides.filter(s => Math.abs(wrap(headingOf(s.n) - tw)) <= arc / 2 + 1e-6);
    if (!use.length) return { err: 'no side of ' + 'that item lies within the arc: make arc wider or turn toward' };
    const total = use.reduce((a, s) => a + s.half, 0);
    use.forEach(s => { s.k = Math.floor(N * s.half / total); s.rem = N * s.half / total - s.k; });
    let left = N - use.reduce((a, s) => a + s.k, 0);
    [...use].sort((a, b) => b.rem - a.rem || Math.abs(wrap(headingOf(a.n) - tw)) - Math.abs(wrap(headingOf(b.n) - tw))).forEach(s => { if (left > 0) { s.k++; left--; } });
    /* the side nearest toward first, then round in turn, so the list fills the arc in order */
    use.sort((a, b) => wrap(headingOf(a.n) - tw) - wrap(headingOf(b.n) - tw));
    spots = [];
    for (const s of use) {
      const t = [s.n[1], -s.n[0]];
      for (let j = 0; j < s.k; j++) {
        const a = -s.half + (j + 0.5) * 2 * s.half / s.k;
        spots.push({ n: s.n, base: s.dep + (o.gap || 0), along: [t[0] * a, t[1] * a], edge: true });
      }
    }
  }
  let out = null;
  for (let pass = 0; pass < 3; pass++) {
    out = spots.map((s, i) => {
      const reach = s.edge || o.radius == null ? support(fp(o.items[i], yaws[i], [0, 0]), s.n) : 0; /* a circle's radius goes to the items' middles */
      const d = s.base + reach, al = s.along || [0, 0];
      return { mid: [C[0] + al[0] + s.n[0] * d, C[1] + al[1] + s.n[1] * d] };
    });
    const next = out.map((x, i) => { const y = o.face(i, x.mid, { n: spots[i].n, C }); return y == null ? yaws[i] : y; });
    const moved = next.some((y, i) => Math.abs(wrap(y - yaws[i])) > 0.05); yaws = next;
    if (!moved) break;
  }
  return out.map((x, i) => ({ p: originOf(o.items[i], yaws[i], x.mid), yaw: yaws[i], mid: x.mid }));
}

/* a loose crowd in a round area: each item takes the best of 24 random spots (the one farthest from those already placed, edge to edge),
   so they spread evenly without a pattern. o: { items, at, radius, spacing, rnd, yaw0s, face(i, mid, ctx) } with ctx { n: out from the middle, C } */
export function scatter(o) {
  const N = o.items.length, C = o.at, R = o.radius, rad = o.items.map(it => Math.max(it.hw, it.hd)), mids = [];
  for (let i = 0; i < N; i++) {
    let best = null, bestGap = -Infinity;
    for (let k = 0; k < (i ? 24 : 1); k++) {
      const a = o.rnd() * 2 * Math.PI, r = i ? R * Math.sqrt(o.rnd()) : R * 0.3 * Math.sqrt(o.rnd());
      const q = [C[0] + Math.sin(a) * r, C[1] + Math.cos(a) * r];
      const g = mids.length ? Math.min(...mids.map((m, j) => hyp(q[0] - m[0], q[1] - m[1]) - rad[i] - rad[j])) : Infinity;
      const score = Math.min(g, o.spacing * 3) - 0.15 * r / R; /* past a good gap, nearer the middle is better: a crowd, not a ring */
      if (score > bestGap) { bestGap = score; best = q; }
    }
    mids.push(best);
  }
  return mids.map((mid, i) => {
    const n = unit([mid[0] - C[0], mid[1] - C[1]]) || [0, 1], y = o.face(i, mid, { n, C }), yaw = y == null ? o.yaw0s[i] : y;
    return { p: originOf(o.items[i], yaw, mid), yaw, mid };
  });
}

/* a natural irregularity: each place moves up to a third of step and each turn up to 25 degrees, both times loose (0 to 1) */
export function loosen(list, items, loose, step, rnd) {
  if (!(loose > 0)) return list;
  return list.map((x, i) => {
    const a = rnd() * 2 * Math.PI, r = Math.sqrt(rnd()) * loose * step / 3, dy = (rnd() * 2 - 1) * 25 * loose;
    const mid = [x.mid[0] + Math.sin(a) * r, x.mid[1] + Math.cos(a) * r], yaw = wrap(x.yaw + dy);
    return { p: originOf(items[i], yaw, mid), yaw, mid };
  });
}

/* two turned rectangles on the floor: the least they would have to move apart (separating axes), 0 when apart */
export function overlap(A, B) {
  const corners = F => { const f = dirOf(F.yaw), x = [f[1], -f[0]]; return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [F.c[0] + x[0] * F.hw * a + f[0] * F.hd * b, F.c[1] + x[1] * F.hw * a + f[1] * F.hd * b]); };
  const ca = corners(A), cb = corners(B);
  let least = Infinity;
  for (const F of [A, B]) for (const n of [dirOf(F.yaw), dirOf(F.yaw + 90)]) {
    const pa = ca.map(p => p[0] * n[0] + p[1] * n[1]), pb = cb.map(p => p[0] * n[0] + p[1] * n[1]);
    const d = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (d <= 0) return 0;
    least = Math.min(least, d);
  }
  return least;
}

/* the same input gives the same random places (a retried call lands the same) */
export function seedOf(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

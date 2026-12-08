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
 *   loosen(list, items, loose, step, rnd, keep)        a natural irregularity (a given turn kept)
 *   overlap(A, B) -> metres                             how far apart two footprints must move to stop overlapping (0 when apart)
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

/* the facing is worked out from the places and the places from the facing (a turned box reaches further one way): up to four passes,
   then the places are laid out once more for the turns they end with, so every place matches its turn */
function relax(n, yaw0s, layout, face) {
  let yaws = yaw0s.slice(), mids = layout(yaws);
  for (let pass = 0; pass < 4; pass++) {
    const next = mids.map((m, i) => { const y = face(i, m.mid, m.ctx); return y == null ? yaws[i] : y; });
    const moved = next.some((y, i) => Math.abs(wrap(y - yaws[i])) > 0.05); yaws = next;
    mids = layout(yaws);
    if (!moved) break;
  }
  return mids.map((m, i) => ({ yaw: yaws[i], mid: m.mid }));
}

/* a row, or a grid of rows. o: { items, ref?, side, gap, offset, at?, dir? (heading the row runs along), spacing: [across, between rows],
   rows, cam, yaw0s, face(i, mid, ctx) -> yaw | null } with ctx { u: along the row, n: out from what it lines (or towards the camera) }.
   Each row runs left to right as the camera sees it, centred; the front rows take one more when the count doesn't divide. Lining an item,
   every item's near edge is gap from it and the rows stack out from it; round a point the first row runs through it and the rest stack
   away from the camera. -> [{ p, yaw, mid }] | { err } */
export function row(o) {
  const N = o.items.length, R = Math.max(1, Math.min(N, o.rows || 1)), [sx, sz] = o.spacing;
  const sizes = []; for (let r = 0; r < R; r++) sizes.push(Math.floor(N / R) + (r < N % R ? 1 : 0));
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
  const layout = yaws => {
    const out = [];
    let depth = base, k0 = 0;
    for (let r = 0; r < R; r++) {
      const ids = []; for (let k = k0; k < k0 + sizes[r]; k++) ids.push(k); k0 += sizes[r];
      const F = ids.map(i => fp(o.items[i], yaws[i], [0, 0]));
      const wide = F.map(f => support(f, u)), deep = F.map(f => support(f, n)), half = Math.max(...deep);
      const L = wide.reduce((a, w) => a + 2 * w, 0) + sx * (ids.length - 1);
      if (!o.ref && r === 0) depth = -half;
      let cur = -L / 2;
      ids.forEach((i, k) => {
        const a = cur + wide[k]; cur += 2 * wide[k] + sx;
        const lat = o.ref ? depth + deep[k] : -(depth + half);
        out[i] = { mid: [C0[0] + u[0] * (a + off) + n[0] * lat, C0[1] + u[1] * (a + off) + n[1] * lat], ctx };
      });
      depth += 2 * half + sz;
    }
    return out;
  };
  return relax(N, o.yaw0s, layout, o.face).map((x, i) => ({ p: originOf(o.items[i], x.yaw, x.mid), yaw: x.yaw, mid: x.mid }));
}

/* the part of a straight edge (points c + t * a, a from -half to half) whose direction from the middle C lies within arc of tw */
function clipEdge(C, c, t, half, tw, arc) {
  if (arc >= 359.99) return [-half, half];
  let a0 = null, a1 = null;
  for (let k = 0; k <= 200; k++) {
    const a = -half + 2 * half * k / 200, q = [c[0] + t[0] * a - C[0], c[1] + t[1] * a - C[1]];
    if (Math.abs(wrap(headingOf(q) - tw)) <= arc / 2 + 1e-6) { if (a0 == null) a0 = a; a1 = a; }
  }
  return a0 == null ? null : [a0, a1];
}

/* round an item's outline (ref, gap) or a circle of radius round ref's middle or at. arc: degrees of the way round; toward: the heading
   from the middle to the arc's middle. On the outline, the sides whose middle lies within the arc are used (a narrow arc that holds no
   side's middle uses the parts of the sides it does hold), each clipped to the arc and given items in proportion to its length, spread
   evenly along it, facing straight in. On a circle, an open arc runs end to end (never closer than a full ring would put them).
   An open arc fills left to right as the camera sees it. o: { items, ref?, at?, radius?, gap, arc, toward, cam, yaw0s, face(i, mid, ctx) }
   with ctx { n: out from the middle (or the edge), C } -> [{ p, yaw, mid }] | { err } */
export function around(o) {
  const N = o.items.length, arc = o.arc, C = o.ref ? o.ref.c : o.at, tw = o.toward;
  let spots;
  if (o.radius != null || !o.ref) {
    const step = N === 1 ? 0 : arc >= 359.99 ? 360 / N : Math.min(arc / (N - 1), 360 / N);
    spots = o.items.map((_, i) => ({ n: dirOf(arc >= 359.99 ? tw + i * step : tw + (i - (N - 1) / 2) * step), base: o.radius, edge: false }));
  } else {
    const F = o.ref, sides = [[0, F.hw, F.hd], [180, F.hw, F.hd], [90, F.hd, F.hw], [-90, F.hd, F.hw]].map(([s, half, dep]) => {
      const n = dirOf(F.yaw + s), t = [n[1], -n[0]], c = [C[0] + n[0] * dep, C[1] + n[1] * dep];
      return { n, t, dep, half, range: clipEdge(C, c, t, half, tw, arc), mid: Math.abs(wrap(headingOf(n) - tw)) <= arc / 2 + 1e-6 };
    });
    let use = sides.filter(s => s.mid && s.range);
    if (!use.length) use = sides.filter(s => s.range);
    if (!use.length) return { err: 'no part of that item lies within the arc: make arc wider or change toward' };
    use.forEach(s => { s.len = Math.max(1e-6, s.range[1] - s.range[0]); });
    const total = use.reduce((a, s) => a + s.len, 0);
    use.forEach(s => { s.k = Math.floor(N * s.len / total); s.rem = N * s.len / total - s.k; });
    let left = N - use.reduce((a, s) => a + s.k, 0);
    [...use].sort((a, b) => b.rem - a.rem || Math.abs(wrap(headingOf(a.n) - tw)) - Math.abs(wrap(headingOf(b.n) - tw))).forEach(s => { if (left > 0) { s.k++; left--; } });
    spots = [];
    for (const s of use) for (let j = 0; j < s.k; j++) {
      const a = s.range[0] + (j + 0.5) * s.len / s.k;
      spots.push({ n: s.n, base: s.dep + (o.gap || 0), along: [s.t[0] * a, s.t[1] * a], edge: true });
    }
  }
  /* list order: an open arc left to right as the camera sees it; a full ring from toward round */
  const v = viewAt(C, o.cam), at0 = s => { const al = s.along || [0, 0]; return [al[0] + s.n[0] * (s.base || 0), al[1] + s.n[1] * (s.base || 0)]; };
  if (arc < 359.99 && v) spots.sort((a, b) => { const p = at0(a), q = at0(b); return (p[0] * v.right[0] + p[1] * v.right[1]) - (q[0] * v.right[0] + q[1] * v.right[1]); });
  const layout = yaws => spots.map((s, i) => {
    const reach = s.edge ? support(fp(o.items[i], yaws[i], [0, 0]), s.n) : 0; /* a circle's radius goes to the items' middles */
    const d = s.base + reach, al = s.along || [0, 0];
    return { mid: [C[0] + al[0] + s.n[0] * d, C[1] + al[1] + s.n[1] * d], ctx: { n: s.n, C } };
  });
  return relax(N, o.yaw0s, layout, o.face).map((x, i) => ({ p: originOf(o.items[i], x.yaw, x.mid), yaw: x.yaw, mid: x.mid }));
}

/* a loose crowd in a round area: each item takes the best of 40 random spots (the one farthest from those already placed, edge to edge,
   with a slight pull to the middle), bodies kept inside the area. When the closest two end nearer than spacing and the area is not fixed
   (grow), the area grows and it tries again. o: { items, at, radius, grow, spacing, seed, rngOf(seed), yaw0s, face(i, mid, ctx) }
   -> { list: [{ p, yaw, mid }], radius, clear (the least gap between two, edge to edge) } */
export function scatter(o) {
  const N = o.items.length, C = o.at, rad = o.items.map(it => Math.max(it.hw, it.hd));
  let R = o.radius, best = null;
  for (let tries = 0; tries < (o.grow ? 10 : 1); tries++) {
    const rnd = o.rngOf(o.seed), mids = [];
    let clear = Infinity;
    for (let i = 0; i < N; i++) {
      const room = Math.max(0, R - rad[i]);
      let pick = null, score = -Infinity, gapOf = Infinity;
      for (let k = 0; k < (i ? 40 : 1); k++) {
        const a = rnd() * 2 * Math.PI, r = room * Math.sqrt(rnd()) * (i ? 1 : 0.3);
        const q = [C[0] + Math.sin(a) * r, C[1] + Math.cos(a) * r];
        const g = mids.length ? Math.min(...mids.map((m, j) => hyp(q[0] - m[0], q[1] - m[1]) - rad[i] - rad[j])) : Infinity;
        const sc = Math.min(g, o.spacing * 2) - 0.15 * r / Math.max(R, 1e-6); /* past a good gap, nearer the middle is better: a crowd, not a ring */
        if (sc > score) { score = sc; pick = q; gapOf = g; }
      }
      mids.push(pick); clear = Math.min(clear, gapOf);
    }
    best = { mids, R, clear };
    if (clear >= o.spacing - 1e-6) break;
    R *= 1.12;
  }
  const list = best.mids.map((mid, i) => {
    const n = unit([mid[0] - C[0], mid[1] - C[1]]) || [0, 1], y = o.face(i, mid, { n, C }), yaw = y == null ? o.yaw0s[i] : y;
    return { p: originOf(o.items[i], yaw, mid), yaw, mid };
  });
  return { list, radius: best.R, clear: best.clear };
}

/* a natural irregularity: each place moves up to a third of step and each turn up to 25 degrees, both times loose (0 to 1); an item
   whose turn was given (keep[i]) keeps it */
export function loosen(list, items, loose, step, rnd, keep = []) {
  if (!(loose > 0)) return list;
  return list.map((x, i) => {
    const a = rnd() * 2 * Math.PI, r = Math.sqrt(rnd()) * loose * step / 3, dy = (rnd() * 2 - 1) * 25 * loose;
    const mid = [x.mid[0] + Math.sin(a) * r, x.mid[1] + Math.cos(a) * r], yaw = keep[i] ? x.yaw : wrap(x.yaw + dy);
    return { p: originOf(items[i], yaw, mid), yaw, mid };
  });
}

/* two turned rectangles on the floor: the least either would have to move to come apart (separating axes), 0 when apart */
export function overlap(A, B) {
  const corners = F => { const f = dirOf(F.yaw), x = [f[1], -f[0]]; return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [F.c[0] + x[0] * F.hw * a + f[0] * F.hd * b, F.c[1] + x[1] * F.hw * a + f[1] * F.hd * b]); };
  const ca = corners(A), cb = corners(B);
  let least = Infinity;
  for (const F of [A, B]) for (const n of [dirOf(F.yaw), dirOf(F.yaw + 90)]) {
    const pa = ca.map(p => p[0] * n[0] + p[1] * n[1]), pb = cb.map(p => p[0] * n[0] + p[1] * n[1]);
    const d1 = Math.max(...pa) - Math.min(...pb), d2 = Math.max(...pb) - Math.min(...pa);
    if (d1 <= 0 || d2 <= 0) return 0;
    least = Math.min(least, d1, d2);
  }
  return least;
}

/* the same input gives the same random places (a retried call lands the same) */
export function seedOf(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

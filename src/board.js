/* Getting into and out of a vehicle part way through a shot (a Sit action on a car, truck, bus or bike): beside the door, the door opens, a foot in,
 * the hips lower sideways onto the seat with the head under the roof, the other foot in, the door closes. Getting out is the same, backwards.
 * A bus is planned with its door on its left (+X) and mirrored when it is on its right (v.side: -1).
 * Pure and import-free: everything is a function of time, worked out in the vehicle's own frame (metres, +Z its front, +X its left side), so it
 * rides along with a vehicle that moves. main.js (boardNow, posePerson, swingDoors) says who, when and where, and draws it.
 *
 *   boardPlan(v, seat, H, B) -> { D (seconds), spot: { x, z } (where they stand by the door), side, at(s, free) -> sample }
 *     v: { kind: 'car' | 'cab' | 'bus' | 'bike', W (half its width), floor, sill, roof (its underside, or null), door: { x, z, len, max } | null,
 *          step (a lorry: where its step is along it), pegs, grip (bikes: where the feet and hands go) }; seat: { x, y (the sitter's root), z }; H their height; B their hip and shoulder half widths over H
 *     sample: { x, z, y (the root's height), yaw (degrees), hip (the pelvis height), feet: { l, r }, hands: { l, r } ([x, y, z, how much]), lean, side,
 *               free (how much of the pose they had), seat (how much of the seated pose), open (the door, 0 to 1) }
 *   boardPose(sample, H, B) -> the joint angles (POSES' terms), feet and hands placed by two-bone reaching
 */
const R2D = 180 / Math.PI, D2R = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, u) => a + (b - a) * u;
const ease = (t, a, b) => { const u = clamp((t - a) / Math.max(1e-6, b - a), 0, 1); return u * u * (3 - 2 * u); };
const bell = (t, a, b, c, d) => ease(t, a, b) * (1 - ease(t, c, d));
/* a smooth line through [t, v] points that never overshoots them, at rest at both ends (monotone cubic) */
function curve(P, t) {
  const n = P.length; if (t <= P[0][0]) return P[0][1]; if (t >= P[n - 1][0]) return P[n - 1][1];
  let i = 0; while (t > P[i + 1][0]) i++;
  const d = k => (P[k + 1][1] - P[k][1]) / (P[k + 1][0] - P[k][0]), m = k => { if (k <= 0 || k >= n - 1) return 0; const a = d(k - 1), b = d(k); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  const h = P[i + 1][0] - P[i][0], u = (t - P[i][0]) / h, u2 = u * u, u3 = u2 * u;
  return P[i][1] * (2 * u3 - 3 * u2 + 1) + m(i) * h * (u3 - 2 * u2 + u) + P[i + 1][1] * (3 * u2 - 2 * u3) + m(i + 1) * h * (u3 - u2);
}
const track = (keys, t, j) => curve(keys.map(k => [k[0], k[j]]), t);
/* a foot: where it stands, then its steps [from, to (seconds), [x, y, z], how high it is carried, how far back (-z) it swings] */
function footAt(f, t) {
  let p = f.at; for (const [a, b, q, up, back = 0] of f.steps) { if (t <= a) break; if (t >= b) { p = q; continue; } const u = ease(t, a, b), k = Math.sin(Math.PI * u); return [lerp(p[0], q[0], u), Math.max(lerp(p[1], q[1], u), 0) + Math.max(0, up - Math.max(p[1], q[1])) * k, lerp(p[2], q[2], u) - back * k]; }
  return p;
}
const near = (a, ref) => ref + ((((a - ref + 180) % 360) + 360) % 360) - 180;
/* a point beside the hips at x, z, sideways (+ left) along a body turned by yaw */
const beside = (x, z, yaw, d, y = 0) => [x + d * Math.cos(yaw * D2R), y, z - d * Math.sin(yaw * D2R)];
/* a point of the open door, r along it from its hinge */
export function doorPoint(d, side, open, r, y) { const a = open * d.max; return [side * (d.x + r * Math.sin(a)), y, d.z - r * Math.cos(a)]; }

/* a plan seen in a mirror: the vehicle's left is its right, and their left foot and hand are their right ones */
function mirrored(P) {
  const m = v => v && [-v[0], ...v.slice(1)], two = o => { const q = {}; if (o.r) q.l = m(o.r); if (o.l) q.r = m(o.l); return q; };
  return { D: P.D, spot: { x: -P.spot.x, z: P.spot.z }, side: -P.side, at(t, f) { const q = P.at(t, { ...f, x: -f.x, yaw: -f.yaw }); return { ...q, x: -q.x, yaw: -q.yaw, feet: two(q.feet), hands: two(q.hands), side: -q.side }; } };
}
/* the way from a to b ([x, z]) round a box of half width W and half length L about the origin, for somebody on foot: the corners to pass (two at most), the
   shortest way; none when the straight line is clear of it, or when they start or end inside it */
export function aroundBox(a, b, W, L, off = 0.6) {
  const out = q => Math.max(Math.abs(q[0]) - W, Math.abs(q[1]) - L), near = Math.min(out(a), out(b)), r = Math.max(0, Math.min(0.3, near - 0.02)); if (near < 0) return [];
  const hits = (p, q) => { let u = 0, v = 1; for (const [i, h] of [[0, W + r], [1, L + r]]) { const d = q[i] - p[i]; if (Math.abs(d) < 1e-9) { if (Math.abs(p[i]) >= h) return false; continue; } const s = (-h - p[i]) / d, e = (h - p[i]) / d; u = Math.max(u, Math.min(s, e)); v = Math.min(v, Math.max(s, e)); } return u < v - 1e-6; };
  if (!hits(a, b)) return []; const C = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, z]) => [x * (W + off), z * (L + off)]), ways = [...C.map(c => [c]), ...C.flatMap(c => C.filter(d => d !== c).map(d => [c, d]))];
  let best = [], len = Infinity; for (const w of ways) { const l = [a, ...w, b]; let n = 0; for (let i = 1; i < l.length; i++) { if (hits(l[i - 1], l[i])) { n = Infinity; break; } n += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); } if (n < len) { len = n; best = w; } }
  return best;
}
export function boardPlan(v, seat, H, B) {
  if (v.kind === 'bus' && v.side < 0) return mirrored(boardPlan({ ...v, side: 1 }, { ...seat, x: -seat.x }, H, B));
  const side = v.kind === 'bus' || v.kind === 'bike' ? 1 : seat.x < 0 ? -1 : 1, X = x => side * x, sx = side * seat.x, hs = 0.515 * H, pel = seat.y + (v.kind === 'bike' ? 0.27 : 0.284) * H, zs = seat.z, inner = side > 0 ? 'r' : 'l', outer = side > 0 ? 'l' : 'r';
  const hipX = B.hip * H, fin = k => v.kind === 'bike' ? [(k === 'l' ? 1 : -1) * v.pegs[0], v.pegs[1], v.pegs[2]] : [seat.x + (k === 'l' ? 1 : -1) * (hipX + 0.03 * H), seat.y, zs + 0.245 * H]; /* where the seated pose has the feet */
  let D, spot, hips, yaw, feet, open = () => 0, hands = () => ({}), mid = [1.45, 1.8], roof = v.roof, duck = [0.5, 0.85], tilt = 12, lean = null;
  const stand = (z, y0) => { const f = {}; for (const k of ['l', 'r']) f[k] = { at: beside(X(spot.x), z, y0, (k === 'l' ? 1 : -1) * hipX), steps: [] }; return f; };
  if (v.kind === 'car') {
    const W = v.W, up = v.sill + 0.1, under = roof == null ? lerp(hs, pel, 0.2) : Math.max(pel, Math.min(lerp(hs, pel, 0.2), roof - 0.05 - 0.36 * H)); /* (the taller they are, the lower they crouch to get their head in) */ D = 1.9; duck = [0.35, 0.72]; spot = { x: W + 0.42, z: zs - 0.35 };
    hips = [[0, spot.x, hs, spot.z], [0.4, spot.x, hs, spot.z], [0.82, W + 0.24, under, zs - 0.16], [1.15, lerp(W, sx, 0.4), lerp(under, pel, 0.6), zs - 0.06], [1.5, sx, pel, zs], [D, sx, pel, zs]];
    yaw = [[0, -82], [0.35, -76], [0.8, -38], [1.15, -20], [1.5, 0]];
    feet = stand(spot.z, side * yaw[0][1]);
    feet[outer].steps = [[0.42, 0.66, [X(W + 0.3), 0, zs - 0.12], 0.07], [1.12, 1.5, fin(outer), up]];
    feet[inner].steps = [[0.55, 0.9, [X(W - 0.28), v.floor, zs + 0.22], up], [1.15, 1.5, fin(inner), v.floor + 0.04]];
    open = t => bell(t, 0.1, 0.5, 1.48, 1.84);
    const y = Math.min(v.belt - 0.04, 0.64 * H), d = v.door; hands = t => ({ [outer]: t < 1 ? [...doorPoint(d, side, open(t), d.len * 0.94, y), bell(t, 0.02, 0.14, 0.5, 0.72)] : [...doorPoint(d, side, open(t), d.len * 0.5, y - 0.08), bell(t, 1.3, 1.5, 1.76, 1.9)] });
  } else if (v.kind === 'cab') { /* a lorry: up by a step under the door */
    const W = v.W, F = v.floor, st = F * 0.5, up = F + 0.08; D = 2.7; mid = [2.2, 2.6]; spot = { x: W + 0.5, z: zs - 0.75 }; duck = [1, 1.4];
    hips = [[0, spot.x, hs, spot.z], [0.4, spot.x, hs, spot.z], [0.95, W + 0.36, hs + 0.02, zs - 0.5], [1.45, W + 0.12, st + 0.47 * H, zs - 0.38], [1.85, lerp(W, sx, 0.45), lerp(st + 0.47 * H, pel + 0.12, 0.85), zs - 0.06], [2.25, sx, pel, zs], [D, sx, pel, zs]];
    yaw = [[0, -82], [0.4, -78], [1, -60], [1.6, -40], [2.2, 0]];
    feet = stand(spot.z, side * yaw[0][1]);
    feet[outer].steps = [[0.45, 0.75, [X(W + 0.32), 0, zs - 0.62], 0.07], [1.25, 1.65, [X(W - 0.14), F, zs - 0.18], up], [1.9, 2.25, fin(outer), seat.y + 0.05]];
    feet[inner].steps = [[0.7, 1.05, [X(W + 0.03), st, v.step], st + 0.08], [1.55, 1.95, [X(sx + 0.06), F, zs + 0.2], up], [1.95, 2.25, fin(inner), seat.y + 0.03]];
    open = t => bell(t, 0.1, 0.55, 2.2, 2.6);
    const d = v.door; hands = t => ({ [outer]: t < 1.5 ? [...doorPoint(d, side, open(t), d.len * 0.94, v.sill - 0.08), bell(t, 0.02, 0.16, 0.5, 0.75)] : [...doorPoint(d, side, open(t), d.len * 0.5, v.sill + 0.5), bell(t, 2.0, 2.2, 2.5, 2.7)], [inner]: [X(W - 0.05), F + 0.22, zs - 0.2, bell(t, 0.7, 0.95, 1.1, 1.4)] });
  } else if (v.kind === 'bus') { /* in by the front door, along the aisle and into the seat */
    const W = v.W, F = v.floor, dz = v.door.z, seatWay = [seat.x * 0.35, zs + 0.06]; spot = { x: W + 0.55, z: dz }; tilt = 0; roof = null;
    const way = zs > dz - 0.5 ? [[spot.x, dz], [seat.x + 0.5, dz], [seat.x + 0.28, zs + 0.1]] : [[spot.x, dz], [0, dz], [0, zs + 0.15], seatWay], acc = [0];
    for (let i = 1; i < way.length; i++) acc.push(acc[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
    const S = acc[acc.length - 1], v0 = 0.72 * H, T0 = 0.5, T1 = T0 + S / v0 + 0.25, raw = s => { s = clamp(s, 0, S); let i = 0; while (i < way.length - 2 && s > acc[i + 1]) i++; const u = (s - acc[i]) / Math.max(1e-6, acc[i + 1] - acc[i]); return [lerp(way[i][0], way[i + 1][0], u), lerp(way[i][1], way[i + 1][1], u)]; };
    const soft = s => { let x = 0, z = 0; for (let k = -3; k <= 3; k++) { const w = Math.max(-s, Math.min(S - s, k * 0.09)), q = raw(s + w); x += q[0] / 7; z += q[1] / 7; } return [x, z]; }, gone = t => S * curve([[T0, 0], [T0 + 0.25, 0.125 * v0 / S], [T1 - 0.25, 1 - 0.125 * v0 / S], [T1, 1]], t);
    const turnEnd = zs > dz - 0.5 ? 0 : seat.x > 0 ? 0 : -360, floorAt = x => F * ease(-x, -W - 0.12, -W + 0.3); D = T1 + 0.85; mid = [T1 + 0.4, T1 + 0.75];
    const go = s => { const a = soft(Math.max(0, s - 0.12)), b = soft(Math.min(S, s + 0.12)), y = Math.atan2(b[0] - a[0], b[1] - a[1]) * R2D; return near(y, s < acc[1] ? -90 : -180); };
    const END = T1 + 0.55, hipsAt = t => { const p = soft(gone(t)), u = ease(t, T1 - 0.15, END); return [lerp(p[0], seat.x, u), lerp(floorAt(p[0]) + hs, pel, u), lerp(p[1], zs, u)]; }, yawAt = t => lerp(go(gone(t)), turnEnd, ease(t, T1 - 0.3, T1 + 0.3));
    const L = 0.4 * H, land = k => { const s = (k + 0.5) * L, p = soft(s), h = go(s), q = beside(p[0], p[1], h, (k % 2 ? 1 : -1) * hipX); q[1] = q[0] > W - 0.06 ? 0 : F; return q; }, when = s => { let a = T0, b = T1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (gone(m) < s) a = m; else b = m; } return (a + b) / 2; };
    feet = { l: { at: beside(spot.x, dz, -90, hipX), steps: [] }, r: { at: beside(spot.x, dz, -90, -hipX), steps: [] } };
    for (let k = 0; k < 200 && (k + 0.5) * L < S - 0.1; k++) { const b = when(Math.max(0.1, k * L)); feet[k % 2 ? 'l' : 'r'].steps.push([k ? Math.min(when((k - 1) * L), b - 0.25) : 0.28, b, land(k), F + 0.08]); }
    for (const [k, a] of [[outer, T1 - 0.12], [inner, T1 + 0.14]]) { const l = feet[k].steps, from = l.length ? Math.max(a, l[l.length - 1][1]) : a; l.push([from, Math.max(from + 0.3, END), fin(k), F + 0.1]); }
    open = t => bell(t, 0.08, 0.45, Math.min(T1, T0 + 2.2 / v0), Math.min(T1, T0 + 2.2 / v0) + 0.4);
    hips = { fn: hipsAt }; yaw = { fn: yawAt }; hands = () => ({});
  } else { /* a bike: from its left side, the right leg over the back */
    const top = seat.y + 0.21 * H; D = 1.6; mid = [1.2, 1.55]; spot = { x: 0.55, z: zs + 0.02 }; tilt = 16; roof = null;
    hips = [[0, spot.x, hs, spot.z], [0.3, spot.x, hs, spot.z], [0.62, 0.3, hs, zs], [0.95, 0.1, Math.max(hs, pel) + 0.015 * H, zs], [1.25, 0, pel, zs], [D, 0, pel, zs]];
    yaw = [[0, -30], [0.35, -12], [0.7, 0]];
    feet = stand(spot.z, yaw[0][1]);
    feet.l.steps = [[0.2, 0.42, [0.26, 0, zs + 0.08], 0.06], [1.02, 1.35, fin('l'), v.pegs[1] + 0.08]];
    feet.r.steps = [[0.36, 1.05, fin('r'), top + 0.16, 0.62]];
    const g = v.grip; hands = t => ({ l: [g[0], g[1], g[2], ease(t, 0.12, 0.36)], r: [-g[0], g[1], g[2], ease(t, 0.75, 1.05)] }); lean = t => [26 * bell(t, 0.15, 0.6, 1.0, 1.4), -10 * bell(t, 0.3, 0.6, 0.8, 1.15)];
  }
  const hipsAt = hips.fn || (t => [X(track(hips, t, 1)), track(hips, t, 2), track(hips, t, 3)]), yawAt = yaw.fn || (t => side * track(yaw, t, 1)), start = { p: hipsAt(0), yaw: yawAt(0) };
  return {
    D, spot: { x: X(spot.x), z: spot.z }, side,
    /* free: where they are outside this ({ x, y, z, yaw }): taken over from in the first moments, or given back to in the last when they get out */
    at(t, free) {
      const h = hipsAt(t), FREE = 0.42, w = 1 - ease(t, 0, FREE), yw = yawAt(t), y0 = near(free.yaw, start.yaw), dx = free.x - start.p[0], dz = free.z - start.p[2], far = Math.hypot(dx, dz) > 0.08;
      const ground = v.kind === 'bus' ? t > mid[0] - 0.4 ? ease(t, mid[0] - 0.4, mid[1]) : 0 : ease(t, mid[0] - 0.55, mid[0]), y = free.y + (seat.y - free.y) * ground;
      const foot = k => { const p = footAt(feet[k], t), q = beside(free.x, free.z, free.yaw, (k === 'l' ? 1 : -1) * hipX), a = k === outer ? 0 : FREE * 0.45, u = 1 - ease(t, a, a + FREE * 0.55), off = [q[0] - feet[k].at[0], q[2] - feet[k].at[2]]; return [p[0] + off[0] * u, p[1] + free.y * (1 - ground) * (p[1] < 0.02 ? 1 : 0) + (Math.hypot(...off) > 0.05 ? 0.05 * Math.sin(Math.PI * u) : 0), p[2] + off[1] * u]; };
      /* the head goes under the roof: the body leans just as far as the height it has left asks for, half to the front, half in through the door, whichever way they face */
      const room = roof == null ? 1 : clamp((roof - 0.04 - h[1] - 0.04 * H) / (0.445 * H), 0.4, 1), tip = lean ? null : Math.max(Math.acos(room) * R2D * ease(t, ...duck), tilt * bell(t, 0.4, 0.8, mid[0] - 0.35, mid[0] + 0.1)), ya = -side * yw * D2R, le = lean ? lean(t) : [tip * (0.72 * Math.sin(ya) + 0.7 * Math.cos(ya)), tip * (0.72 * Math.cos(ya) - 0.7 * Math.sin(ya))];
      const hd = hands(t);
      return { x: h[0] + dx * w, z: h[2] + dz * w, y, yaw: yw + (y0 - start.yaw) * w, hip: h[1] + free.y * (1 - ground), feet: { l: foot('l'), r: foot('r') }, hands: hd, lean: le[0], side: side * le[1], free: 1 - ease(t, 0, far ? 0.2 : 0.3), seat: ease(t, ...mid), open: open(t) };
    },
  };
}

/* an arm reaching a point d = [outward, up, forward] from its shoulder, in the frame of the chest it hangs from (upper arm a, forearm to the
   hand's middle b): the shoulder's lift forward and out and the elbow's bend, in degrees, as posePerson sets them (the shoulder turned
   about x by -lift, then out about z; the elbow bending the forearm forward). A point out of reach is pointed at with the arm straight */
export function armReach(d, a, b) {
  const L0 = Math.hypot(d[0], d[1], d[2]), k = Math.min(1, (a + b) * 0.9995 / Math.max(L0, 1e-4)), L = Math.max(L0 * k, 1e-4);
  const el = Math.acos(clamp((L * L - a * a - b * b) / (2 * a * b), -1, 1)), P = a + b * Math.cos(el), Q = b * Math.sin(el);
  const out = Math.asin(clamp(d[0] * k / P, -1, 1));
  let lift = Math.atan2(Q, -P * Math.cos(out)) - Math.atan2(d[2] * k, d[1] * k);
  lift -= 2 * Math.PI * Math.ceil((lift - Math.PI) / (2 * Math.PI)); /* (to above -pi, at most pi) */
  return [lift * R2D, out * R2D, el * R2D];
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
/* an arm or a leg reaching d = [outward, up, forward] from its shoulder or hip, its elbow or knee kept square to the reach in the
   body's own front-to-back plane (a knee ahead of a foot below it, above one in front, below one behind; an elbow the other way) and a little outward,
   so it never flips over (armReach's does when a foot or a hand comes up close beside the body): the joint's [lift, out, turn] and the bend, in degrees, as posePerson sets
   them. leg: the knee bends the shin backwards; an elbow bends the forearm forwards */
function limb(d, a, b, leg) {
  const L0 = Math.hypot(...d), L = clamp(L0, Math.abs(a - b) + 0.1 * a, (a + b) * 0.9995), u = unit(d), pole = leg ? [0.15, u[2] + 0.04, 0.12 - u[1]] : [0.5, -u[2] - 0.3, u[1] - 0.18], dot = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2], p = unit(pole.map((x, i) => x - dot * u[i]));
  const A = Math.acos(clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1)), bend = Math.PI - Math.acos(clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1)), c = Math.cos(A), n = Math.sin(A);
  const y = u.map((x, i) => -(x * c + p[i] * n)), z = u.map((x, i) => leg ? p[i] * c - x * n : x * n - p[i] * c), x = cross(y, z); /* the upper half's own axes: down it, its front, its side */
  let lift = Math.atan2(z[1], z[2]) * R2D; if (lift < -120) lift += 360; /* (an arm can point up and back; the same turn, never a jump through half a circle) */
  return [lift, Math.atan2(-y[0], x[0]) * R2D, Math.asin(clamp(z[0], -1, 1)) * R2D, bend * R2D];
}
/* turns v back out of a spine turned by x, then z (radians): into the chest's own frame */
function intoChest(v, rx, rz) {
  const c = Math.cos(-rx), s = Math.sin(-rx), y = v[1] * c - v[2] * s, z = v[1] * s + v[2] * c, cz = Math.cos(-rz), sz = Math.sin(-rz);
  return [v[0] * cz - y * sz, v[0] * sz + y * cz, z];
}
export function boardPose(q, H, B) {
  const a = q.yaw * D2R, own = p => { const dx = p[0] - q.x, dz = p[2] - q.z; return [dx * Math.cos(a) - dz * Math.sin(a), p[1] - q.y, dx * Math.sin(a) + dz * Math.cos(a)]; }, pel = q.hip - q.y;
  const out = { body: [0, pel, 0], gait: 1, pelvis: [0, 0, 0], spine: [q.lean + 2, 0, q.side], neck: [-q.lean * 0.35, 0, -q.side * 0.35], lSh: [14 + q.lean * 0.3, 9, 0], rSh: [14 + q.lean * 0.3, 9, 0], lEl: [26, 0], rEl: [26, 0] };
  for (const [k, sd] of [['l', 1], ['r', -1]]) {
    const f = own(q.feet[k]), d = [sd * f[0] - B.hip * H, f[1] + 0.02 * H - (pel - 0.01 * H), f[2]], [lift, abd, turn, kn] = limb(d, 0.245 * H, 0.245 * H, true);
    out[k + 'Hip'] = [lift, abd, turn]; out[k + 'Knee'] = kn;
    const h = q.hands[k]; if (!h || !(h[3] > 0)) continue;
    const p = own(h), c = intoChest([p[0], p[1] - pel - 0.03 * H, p[2]], out.spine[0] * D2R, out.spine[2] * D2R), r = limb([sd * c[0] - B.sh * H, c[1] - 0.255 * H, c[2]], 0.165 * H, 0.18 * H);
    out[k + 'Sh'] = out[k + 'Sh'].map((x, i) => lerp(x, r[i], h[3])); out[k + 'El'] = [lerp(out[k + 'El'][0], r[3], h[3]), 0];
  }
  return out;
}

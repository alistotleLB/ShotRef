/* The built-in four-legged animals: their shape and their movement. Pure (no three.js, no page): main.js makes the mesh (buildAnimal) and
 * moves its bones (poseView).
 *
 * One skeleton for every kind (BONES). A kind is a row in SPECS: where its joints are when it stands, how thick it is there, and a few
 * numbers for how it moves. A new kind (a lion, a cow) is a new row, with no new movement code.
 *
 * Space: metres, +Z is forward, +Y up, the floor at 0, +X the animal's left. Points in a SPEC are [z, y] on the middle line, or
 * [x, z, y] with x for a pair (the left one is given, the right one mirrored).
 *
 * Shape: every part is a round cone (two points, two radii) on a bone. They are melted into one soft body (a smooth minimum of their
 * distances) and the surface is taken from a grid (surface nets), so there are no seams. Each corner follows the bones it is nearest to.
 *
 * Movement: animalPose() is a pure function of the stride (phase, 0..1), the speed, how far it sits and the time. A foot on the floor
 * goes back exactly as fast as the body goes forward, so it does not slide; the legs are then worked out from the feet up. */

const TAU = Math.PI * 2, HALF = Math.PI / 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, w) => a + (b - a) * w;
const smooth = (v, a, b) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const wrap = x => x - Math.floor(x);
/* turn about the X axis: + tips what points up towards the front. Vectors are [z, y] */
const rot = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[1] * s, v[1] * c - v[0] * s]; };
const ang = v => Math.atan2(v[0], v[1]); /* from straight up towards the front */
const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = v => Math.hypot(v[0], v[1]);

/* bones: the trunk in three, neck, head, five of the tail, and four in each leg (LF, RF, LH, RH: upper, lower, cannon, paw) */
const TRUNK = { belly: 0, pelvis: 1, chest: 2, neck: 3, head: 4 }, TAIL = 5, TAIL_N = 5, LEG = 10, LEG_N = 4;
export const BONE_COUNT = LEG + 4 * LEG_N;

/* front, hind: x (half the width between the feet), the five joints as [z, y] (shoulder or hip, elbow or knee, wrist or hock, ankle, toe) and
   the radius at each. height: at the shoulder. walk, run: the usual speeds (m/s). stride: metres a stride = a * speed^b.
   gaits: the speeds where the walk ends, the trot starts and ends, the gallop starts. flex: how much the back bends in a gallop.
   sit: how far the trunk tips up (radians), the hip's height, and how far in front of the hip the hind paws rest; lie: it lies on its
   chest with its legs folded instead (a horse). land: its own order of feet in a gallop. */
export const SPECS = {
  cat: {
    label: 'Cat', word: 'cat', color: '#d9822b', height: 0.26, walk: 0.8, run: 6, stride: [0.577, 0.643], gaits: [1.1, 1.5, 2.6, 3.4], flex: 0.34, cell: 0.0062,
    mid: [0, 0.205],
    front: { x: 0.036, at: [[0.118, 0.185], [0.082, 0.134], [0.096, 0.066], [0.102, 0.02], [0.126, 0.011]], r: [0.03, 0.02, 0.0145, 0.0135, 0.0145] },
    hind: { x: 0.036, at: [[-0.128, 0.188], [-0.1, 0.129], [-0.165, 0.078], [-0.155, 0.02], [-0.127, 0.011]], r: [0.051, 0.029, 0.0135, 0.013, 0.0135] },
    neck: [[0.135, 0.212], [0.184, 0.264]], tail: [[-0.178, 0.22], [-0.238, 0.206], [-0.3, 0.198], [-0.362, 0.202], [-0.42, 0.218], [-0.47, 0.242]], tailR: [0.017, 0.0135, 0.0125, 0.012, 0.011, 0.009],
    parts: [
      ['pelvis', [-0.145, 0.202], [-0.05, 0.197], 0.049, 0.05, { sx: 0.92, k: 0.012 }], ['belly', [-0.05, 0.197], [0.05, 0.193], 0.048, 0.047, { sx: 0.9, k: 0.012 }],
      ['chest', [0.05, 0.193], [0.122, 0.195], 0.047, 0.043, { sx: 0.9, k: 0.012 }], ['neck', [0.13, 0.212], [0.184, 0.264], 0.038, 0.032, { k: 0.03 }],
      ['head', [0.195, 0.286], [0.206, 0.283], 0.0445, 0.04, { sx: 1.1, k: 0.02 }], ['head', [0.226, 0.27], [0.241, 0.267], 0.024, 0.0185, { sx: 1.3, k: 0.016 }],
      ['head', [0.016, 0.212, 0.27], [0.02, 0.218, 0.27], 0.021, 0.019, { k: 0.014 }],
      ['head', [0.0265, 0.195, 0.308], [0.0385, 0.188, 0.349], 0.021, 0.0045, { flat: 0.5, k: 0.008 }],
    ],
    eye: [0.0215, 0.2355, 0.2915, 0.0068], nose: [0.258, 0.2725, 0.005], sit: { tip: 0.68, hip: 0.058, paw: 0.08 }, look: 0.1,
  },
  dog: {
    label: 'Dog', word: 'dog', color: '#9a7048', height: 0.6, walk: 1.3, run: 7, stride: [0.83, 0.52], gaits: [1.7, 2.2, 3.6, 4.6], flex: 0.26, cell: 0.0125,
    mid: [0, 0.49],
    front: { x: 0.082, at: [[0.245, 0.45], [0.17, 0.335], [0.19, 0.155], [0.2, 0.046], [0.252, 0.026]], r: [0.074, 0.048, 0.034, 0.031, 0.033] },
    hind: { x: 0.078, at: [[-0.24, 0.47], [-0.185, 0.335], [-0.31, 0.17], [-0.292, 0.046], [-0.239, 0.026]], r: [0.122, 0.066, 0.03, 0.029, 0.032] },
    neck: [[0.255, 0.535], [0.375, 0.675]], tail: [[-0.32, 0.545], [-0.385, 0.51], [-0.455, 0.49], [-0.525, 0.49], [-0.59, 0.505], [-0.645, 0.53]], tailR: [0.036, 0.029, 0.024, 0.02, 0.016, 0.011],
    parts: [
      ['pelvis', [-0.265, 0.505], [-0.1, 0.495], 0.097, 0.098, { sx: 0.9, k: 0.025 }], ['belly', [-0.1, 0.495], [0.08, 0.472], 0.098, 0.12, { sx: 0.9, k: 0.025 }],
      ['chest', [0.08, 0.472], [0.235, 0.47], 0.12, 0.11, { sx: 0.9, k: 0.025 }], ['neck', [0.25, 0.535], [0.375, 0.675], 0.09, 0.068, { sx: 0.92, k: 0.06 }],
      ['head', [0.392, 0.706], [0.43, 0.698], 0.075, 0.066, { sx: 1, k: 0.035 }], ['head', [0.465, 0.68], [0.563, 0.664], 0.047, 0.0365, { sx: 0.98, k: 0.04 }],
      ['head', [0.066, 0.383, 0.735], [0.084, 0.395, 0.625], 0.025, 0.036, { flat: 0.42, axis: 'x', k: 0.014 }],
    ],
    eye: [0.0375, 0.4765, 0.722, 0.0095], nose: [0.594, 0.678, 0.0125], sit: { tip: 0.78, hip: 0.15, paw: 0.17 }, look: 0.08,
  },
  horse: {
    label: 'Horse', word: 'horse', color: '#6f4a34', height: 1.6, walk: 1.6, run: 11, stride: [1.374, 0.575], gaits: [2, 2.8, 5, 6.5], flex: 0.05, cell: 0.03,
    mid: [0, 1.24],
    front: { x: 0.165, at: [[0.52, 1.12], [0.36, 0.93], [0.4, 0.5], [0.395, 0.17], [0.47, 0.055]], r: [0.165, 0.1, 0.065, 0.054, 0.068] },
    hind: { x: 0.165, at: [[-0.57, 1.18], [-0.48, 0.9], [-0.72, 0.55], [-0.69, 0.18], [-0.6, 0.055]], r: [0.29, 0.145, 0.066, 0.056, 0.068] },
    neck: [[0.5, 1.33], [0.94, 1.76]], tail: [[-0.83, 1.35], [-0.95, 1.22], [-1.01, 1.05], [-1.03, 0.88], [-1.03, 0.72], [-1.02, 0.58]], tailR: [0.036, 0.05, 0.07, 0.076, 0.06, 0.02], tailTone: 0.55,
    parts: [
      ['pelvis', [-0.58, 1.29], [-0.22, 1.24], 0.255, 0.265, { sx: 0.95, k: 0.06 }], ['belly', [-0.22, 1.24], [0.2, 1.22], 0.265, 0.28, { sx: 0.95, k: 0.06 }],
      ['chest', [0.2, 1.22], [0.47, 1.24], 0.28, 0.235, { sx: 0.95, k: 0.06 }], ['chest', [0.22, 1.42], [0.42, 1.46], 0.09, 0.1, { sx: 0.7, k: 0.16 }],
      ['neck', [0.48, 1.32], [0.92, 1.74], 0.27, 0.15, { sx: 0.66, k: 0.16 }], ['neck', [0.44, 1.56], [0.86, 1.905], 0.05, 0.045, { sx: 0.55, k: 0.03, tone: 0.5 }],
      ['head', [0.97, 1.8], [1.07, 1.72], 0.125, 0.135, { sx: 0.76, k: 0.07 }], ['head', [1.08, 1.71], [1.315, 1.46], 0.128, 0.078, { sx: 0.82, k: 0.09 }],
      ['head', [0.06, 0.93, 1.88], [0.078, 0.95, 2.07], 0.05, 0.01, { flat: 0.6, k: 0.025 }],
    ],
    eye: [0.094, 1.13, 1.765, 0.019], nose: null, hoof: 0.095, sit: { lie: true, tip: 0, hip: 0.34, paw: 0.27 }, land: [0.3, 0.44, 0, 0.13], look: 0.06,
  },
};
export const isAnimalKind = k => typeof k === 'string' && Object.hasOwn(SPECS, k);
export const specOf = k => SPECS[isAnimalKind(k) ? k : 'dog'];

/* ---------------------------------- the shape ---------------------------------- */
const side3 = p => (p.length === 3 ? [p[0], p[2], p[1]] : [0, p[1], p[0]]); /* a SPEC point as x, y, z */
/* every part: { a, b: x y z, ra, rb, sx (thinner or wider from side to side), flat (thinner front to back, or side to side: axis x), k (how
   softly it melts in), bone, side (0 middle, 1 a pair: given on the left), tone (darker) } */
function partsOf(S) {
  const out = [], put = (bone, a, b, ra, rb, o = {}) => out.push({ bone, a: side3(a), b: side3(b), ra, rb, sx: o.sx || 1, flat: o.flat || 1, axis: o.axis || 'z', k: o.k, side: a.length === 3 ? 1 : 0, tone: o.tone || 1, leg: !!o.leg, chain: o.chain || 0, join: o.join || 0 });
  for (const [b, p, q, ra, rb, o] of S.parts) put(TRUNK[b], p, q, ra, rb, o);
  /* the tail: a smooth curve through its joints, in short pieces, so it has no corners */
  const at = (l, i) => l[clamp(i, 0, l.length - 1)], curve = (l, i, f) => { const [a, b, c, d] = [at(l, i - 1), l[i], l[i + 1], at(l, i + 2)], g = (a, b, c, d) => 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f); return Array.isArray(b) ? [0, 1].map(q => g(a[q], b[q], c[q], d[q])) : g(a, b, c, d); };
  for (let i = 0; i < TAIL_N; i++) for (let j = 0; j < 3; j++) put(TAIL + i, curve(S.tail, i, j / 3), curve(S.tail, i, (j + 1) / 3), curve(S.tailR, i, j / 3), curve(S.tailR, i, (j + 1) / 3), { k: S.tailR[1] * 0.08, tone: S.tailTone, chain: 1, join: S.tailR[1] * 0.9 });
  for (const [L, n] of [[S.front, 0], [S.hind, 2]]) for (let i = 0; i < LEG_N; i++) {
    const p = L.at[i], q = L.at[i + 1], r = L.r[i], w = i === 0 ? 0.9 : 1;
    put(LEG + n * LEG_N + i, [L.x * w, ...p], [L.x, ...q], r, L.r[i + 1], { sx: i === 0 ? 0.62 : i === 1 ? 0.85 : 1, k: r * (i === 3 ? 0.5 : 0.18), leg: true, chain: 2 + n, join: L.r[0] * 0.85 });
  }
  return out;
}
/* distance to a round cone (Inigo Quilez), squashed where the part is flat */
function dist(P, x, y, z) {
  const ax = P.a[0], ay = P.a[1], az = P.a[2]; let px = x - ax, py = y - ay, pz = z - az, bx = P.b[0] - ax; const by = P.b[1] - ay, bz = P.b[2] - az;
  let f = 1; if (P.sx !== 1) { px /= P.sx; bx /= P.sx; f = Math.min(1, P.sx); } if (P.flat !== 1) { if (P.axis === 'x') { px /= P.flat; bx /= P.flat; } else pz /= P.flat; f = Math.min(f, P.flat); }
  const l2 = bx * bx + by * by + bz * bz, rr = P.ra - P.rb, a2 = l2 - rr * rr, il2 = 1 / l2, yy = px * bx + py * by + pz * bz, zz = yy - l2;
  const cx = px * l2 - bx * yy, cy = py * l2 - by * yy, cz = pz * l2 - bz * yy, x2 = cx * cx + cy * cy + cz * cz, y2 = yy * yy * l2, z2 = zz * zz * l2, k = Math.sign(rr) * rr * rr * x2;
  let d; if (Math.sign(zz) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - P.rb; else if (Math.sign(yy) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - P.ra; else d = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - P.ra;
  return d * (0.5 + 0.5 * f); /* (squashed: a little less than the real distance, never more) */
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const geoCache = new Map();
/* { pos, normal, color, index, skinIndex, skinWeight }: typed arrays, made once per kind */
export function animalGeometry(kind) {
  const S = specOf(kind), had = geoCache.get(S); if (had) return had;
  const parts = partsOf(S), field = (x, y, z) => { const X = Math.abs(x); let d = 1e9, i = 0; /* a limb is joined up first (nearly hard: its parts share their joints, and a soft join would bulge there), then melted into the body */
    while (i < parts.length) { const P = parts[i]; let q = dist(P, X, y, z); i++; if (P.chain) while (i < parts.length && parts[i].chain === P.chain) { q = smin(q, dist(parts[i], X, y, z), parts[i].k); i++; } d = d > 1e8 ? q : smin(d, q, P.chain ? P.join : P.k); } return d; };
  /* the box around it, in cells; x runs over both sides and is measured on one */
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const P of parts) for (const [p, r] of [[P.a, P.ra], [P.b, P.rb]]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i] - r); hi[i] = Math.max(hi[i], p[i] + r); }
  const c = S.cell, nx = Math.ceil(hi[0] / c) + 2, ny0 = Math.floor(lo[1] / c) - 2, ny = Math.ceil(hi[1] / c) + 2 - ny0, nz0 = Math.floor(lo[2] / c) - 2, nz = Math.ceil(hi[2] / c) + 2 - nz0;
  const W = 2 * nx, val = new Float32Array(W * (ny + 1) * (nz + 1)), at = (i, j, k) => i + W * (j + (ny + 1) * k), X = i => (i - nx + 0.5) * c, Y = j => (j + ny0) * c, Z = k => (k + nz0) * c;
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = nx; i < W; i++) {
    const d = field(X(i), Y(j), Z(k)); val[at(i, j, k)] = d; val[at(W - 1 - i, j, k)] = d;
    /* far from it: the next cells are outside too */
    const skip = Math.floor(d / c * 0.8) - 1; for (let s = 1; s <= skip && i + 1 < W; s++) { i++; val[at(i, j, k)] = d; val[at(W - 1 - i, j, k)] = d; }
  }
  /* surface nets: one corner in every cell the surface passes through */
  const id = new Int32Array(val.length).fill(-1), pos = [], index = [], E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < W - 1; i++) {
    const v = []; let neg = 0; for (let q = 0; q < 8; q++) { const w = val[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; v.push(w); if (w < 0) neg++; }
    if (!neg || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0; for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]), A = [a & 1, (a >> 1) & 1, a >> 2], B = [b & 1, (b >> 1) & 1, b >> 2]; sx += mix(A[0], B[0], t); sy += mix(A[1], B[1], t); sz += mix(A[2], B[2], t); n++; }
    id[at(i, j, k)] = pos.length / 3; pos.push(X(i) + sx / n * c, Y(j) + sy / n * c, Z(k) + sz / n * c);
  }
  const quad = (a, b, d, e, flip) => { if (a < 0 || b < 0 || d < 0 || e < 0) return; if (flip) index.push(a, d, b, a, e, d); else index.push(a, b, d, a, d, e); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < W - 1; i++) {
    const s = val[at(i, j, k)] < 0;
    if (s !== val[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== val[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== val[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  /* each corner pulled onto the true surface, its direction from the slope there, its bones by nearness and its tone */
  const N = pos.length / 3, normal = new Float32Array(N * 3), color = new Float32Array(N * 3), skinIndex = new Uint16Array(N * 4), skinWeight = new Float32Array(N * 4), h = c * 0.25;
  const grad = (x, y, z) => { const g = [field(x + h, y, z) - field(x - h, y, z), field(x, y + h, z) - field(x, y - h, z), field(x, y, z + h) - field(x, y, z - h)], l = Math.hypot(...g) || 1; return [g[0] / l, g[1] / l, g[2] / l, l / (2 * h)]; };
  for (let i = 0; i < N; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], g = null;
    for (let s = 0; s < 2; s++) { g = grad(x, y, z); const d = clamp(field(x, y, z) / Math.max(0.3, g[3]), -c * 0.5, c * 0.5); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
    g = grad(x, y, z); pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; normal.set([g[0], g[1], g[2]], i * 3);
    const near = new Map(), aX = Math.abs(x), ds = parts.map(P => dist(P, aX, y, z)), dm = Math.min(...ds); let tone = 1, tw = 0, tn = 0;
    parts.forEach((P, n) => { const r = Math.min(P.ra, P.rb) * 0.4 + 0.1 * Math.max(P.ra, P.rb), w = Math.exp(-(ds[n] - dm) / r * 1.6); if (w < 0.02) return; const right = P.leg && x < 0 ? LEG_N : 0, b = P.bone + right; near.set(b, Math.max(near.get(b) || 0, w)); const q = Math.exp(-(ds[n] - dm) / (c * 0.5)); tw += q * P.tone; tn += q; });
    tone = tn ? tw / tn : 1; if (S.hoof && y < S.hoof) tone = 0.22;
    color.set([tone, tone, tone], i * 3);
    const top = [...near].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, q) => s + q[1], 0); top.forEach(([b, w], n) => { skinIndex[i * 4 + n] = b; skinWeight[i * 4 + n] = w / sum; });
  }
  /* the eyes and the nose: small dark beads set in the head */
  const more = { pos: [...pos], normal: [...normal], color: [...color], index, skinIndex: [...skinIndex], skinWeight: [...skinWeight] };
  const bead = (x, z, y, r, wide = 1) => { const at = more.pos.length / 3, U = 14, V = 9; for (let j = 0; j <= V; j++) for (let i = 0; i < U; i++) { const a = i / U * TAU, b = j / V * Math.PI, n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]; more.pos.push(x + n[0] * r * wide, y + n[1] * r, z + n[2] * r); more.normal.push(...n); more.color.push(0.07, 0.07, 0.07); more.skinIndex.push(TRUNK.head, 0, 0, 0); more.skinWeight.push(1, 0, 0, 0); if (j < V) { const p = at + j * U + i, q = at + j * U + (i + 1) % U; more.index.push(p, q, p + U, q, q + U, p + U); } } };
  const [ex, ez, ey, er] = S.eye; bead(ex, ez, ey, er); bead(-ex, ez, ey, er); if (S.nose) bead(0, ...S.nose, 1.35);
  const out = { pos: new Float32Array(more.pos), normal: new Float32Array(more.normal), color: new Float32Array(more.color), index: new Uint32Array(more.index), skinIndex: new Uint16Array(more.skinIndex), skinWeight: new Float32Array(more.skinWeight) }; geoCache.set(S, out); return out;
}
/* where each bone turns about when it stands: x, y, z (also the way back from the pose to the shape) */
export function bindPivots(kind) {
  const S = specOf(kind), out = []; const m = S.mid; for (let i = 0; i < 3; i++) out.push([0, m[1], m[0]]);
  out.push([0, S.neck[0][1], S.neck[0][0]], [0, S.neck[1][1], S.neck[1][0]]);
  for (let i = 0; i < TAIL_N; i++) out.push([0, S.tail[i][1], S.tail[i][0]]);
  for (const [L, s] of [[S.front, 1], [S.front, -1], [S.hind, 1], [S.hind, -1]]) for (let i = 0; i < LEG_N; i++) out.push([L.x * s, L.at[i][1], L.at[i][0]]);
  return out;
}

/* ---------------------------------- the movement ---------------------------------- */
export const strideOf = (kind, v) => { const [a, b] = specOf(kind).stride; return a * Math.pow(Math.max(v, 1e-4), b); };
/* strides a second at a speed */
export const cadenceOf = (kind, v) => (v < 1e-3 ? 0 : v / strideOf(kind, v));
/* 'stand', 'walk', 'trot' or 'run' at a speed (the words use it: a trot reads as a run) */
export const gaitAt = (kind, v) => { const g = specOf(kind).gaits; return v < 0.05 ? 'stand' : v < (g[0] + g[1]) / 2 ? 'walk' : v < (g[2] + g[3]) / 2 ? 'trot' : 'run'; };
const SIT_BEND = 0.1; /* how much the back curves when it sits (radians, each half) */
/* when each foot lands, in strides: left front, right front, left hind, right hind */
const LAND = { walk: [0.25, 0.75, 0, 0.5], trot: [0.5, 1, 0, 0.5], run: [0.5, 0.6, 0, 0.1] };
const DUTY = { walk: 0.63, trot: 0.45, run: 0.32 }, LIFT = { walk: 0.09, trot: 0.15, run: 0.24 };

/* what a speed means for the legs: how much it trots (wt) and runs (wr), how long a paw stays down (duty, of a stride), how far the body goes over it
   meanwhile (reach), when each paw lands (off, in strides), how close together they land (w) and how far forward (lean) */
function gaitOf(kind, v) {
  const S = specOf(kind), H = S.height, g = S.gaits, wt = smooth(v, g[0], g[1]), wr = smooth(v, g[2], g[3]), mixG = o => mix(mix(o.walk, o.trot, wt), o.run, wr);
  const L = strideOf(kind, v), amp = v < 1e-3 ? 0 : clamp(L / strideOf(kind, S.walk * 0.7), 0, 1), duty = Math.min(mixG(DUTY), 1.12 * H / L), Tr = wt * (1 - wr);
  return { S, H, wt, wr, mixG, L, amp, duty, reach: v < 1e-3 ? 0 : L * duty, Tr, w: mix(1, 0.62, Math.max(Tr * 0.6, wr)), lean: 0.06 * H * wr, off: [0, 1, 2, 3].map(n => mix(mix(LAND.walk[n], LAND.trot[n], wt), (S.land || LAND.run)[n], wr)) };
}
/* a paw between two footprints: z0, z1 are where they lie from the body as it lifts and as it lands, go how far the body goes meanwhile */
const swingZ = (q, z0, z1, go) => { const m = -0.42 * go, q2 = q * q, q3 = q2 * q; return (2 * q3 - 3 * q2 + 1) * z0 + (q3 - 2 * q2 + q) * m + (3 * q2 - 2 * q3) * z1 + (q3 - q2) * m; };
/* the footprints along a path. d: how far it has gone (in its own size) at every dt seconds. A paw comes down once and stays exactly there while the
   body goes over it, also while it sets off, speeds up or slows down; when the body stops, a paw left behind takes one more step. d goes on for
   0.75 s or more after the last moment asked for (standing still, or running on out of the shot). Gives { at(t) }: { speed, phase, feet }, feet for animalPose, t from the start of d */
export function footPlan(kind, d, dt) {
  const n = d.length, W = 7, v = new Float64Array(n), ph = new Float64Array(n), STILL = 0.03, H = specOf(kind).height, go = i => (i < 1 || i >= n ? 0 : (d[i] - d[i - 1]) / dt);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -W; j <= W; j++) { const w = W + 1 - Math.abs(j); s += w * (go(i + j) + go(i + j + 1)) / 2; c += w; } v[i] = s / c; if (i) ph[i] = ph[i - 1] + cadenceOf(kind, (v[i] + v[i - 1]) / 2) * dt; }
  const G = Array.from(v, x => gaitOf(kind, x));
  /* one leg's footprints from step a to step b, standing at a */
  const own = [0, 1, 2, 3].map(() => new Float64Array(n)); /* how far each leg is ahead of the shared rhythm, in strides */
  const leg = (f, a, b) => {
    const p = new Float64Array(n), l = [{ on: -Infinity, off: Infinity, s: d[a], w: 1 }]; for (let i = a; i < n && i <= b + 2 / dt; i++) p[i] = Math.max(i > a ? p[i - 1] : -Infinity, ph[i] + own[f][i] - G[i].off[f]);
    let c = l[0], quiet = 0; const late = 2 + 5 * [0, 2, 1, 3][f];
    for (let i = a + 1; i < b; i++) {
      const moving = v[i] > STILL, g = G[i], fr = p[i] - Math.floor(p[i]); quiet = moving ? 0 : quiet + 1; let j = 0;
      if (moving && (fr >= g.duty || d[i] + g.lean - c.s > 0.75 * g.reach + 0.05 * H)) { const next = Math.floor(p[i]) + 1, least = i + Math.max(3, Math.round(0.45 * (1 - g.duty) / Math.max(0.2, cadenceOf(kind, v[i])) / dt)); j = i + 1; while (j < n - 1 && p[j] < next && v[j] > STILL) j++; j = Math.min(n - 1, Math.max(j, least)); }
      else if (quiet >= late && Math.abs(d[i] - c.s) > 0.015 * H) j = Math.min(n - 1, i + Math.round(0.2 / dt));
      if (!j) continue;
      let m = j; const k = Math.floor(p[j]); while (m < n - 1 && v[m] > STILL && p[m] < k + G[m].duty / 2) m++; /* the middle of its time on the floor: the body is right over it then */
      const q = { on: j * dt, off: Infinity, s: Math.min(d[m], d[j] + 0.75 * Math.max(G[j].reach, G[m].reach) + 0.02 * H) + G[m].lean, w: G[m].w }; c.off = i * dt; q.a = clamp((q.s - c.s) / strideOf(kind, specOf(kind).walk * 0.7), 0.25, 1); l.push(q); c = q; i = j; quiet = 0;
    }
    return l;
  };
  /* setting off: the body leaves all four paws behind at once, so with one rhythm for all some leg would miss a whole step and hang in the air like a
     limp one. Each leg starts at the point of the stride where its first steps last as long as they should, and falls into the shared rhythm over
     the next strides */
  for (let i = 1; i < n; i++) if (v[i] > STILL && v[i - 1] <= STILL) {
    let end = i; while (end < n && end < i + 1.6 / dt && v[end] > STILL) end++;
    const was = own.map(o => o[i - 1]), set = (f, q) => { const B = Math.ceil(was[f] - q - 1e-9), o = own[f]; for (let j = i; j < n; j++) { o[j] = B + q * (1 - smooth(ph[j] - ph[i], 0, 2.5)); if (j > end && ph[j] - ph[i] > 2.5) { o.fill(B, j); break; } } };
    const bad = f => { const l = leg(f, i - 1, end); let b = 0; for (let m = 1; m < l.length; m++) { const j = Math.min(n - 1, Math.round(l[m].on / dt)); if (j >= end) break; const r = (l[m].on - l[m - 1].off) * cadenceOf(kind, v[j]) / (1 - G[j].duty); b = Math.max(b, r, 0.7 / Math.max(0.1, r)); } return b; };
    for (let f = 0; f < 4; f++) { let best = 0, low = Infinity; for (let k = -9; k <= 9; k++) { const q = k / 20; set(f, q); const b = bad(f) + 0.2 * Math.abs(q); if (b < low - 1e-6) { low = b; best = q; } } set(f, best); }
  }
  const feet = [0, 1, 2, 3].map(f => leg(f, 0, n));
  const lerp = (a, x) => { const i = Math.min(n - 1, Math.floor(x)), j = Math.min(n - 1, i + 1); return a[i] + (a[j] - a[i]) * (x - i); };
  return { feet, dist: t => lerp(d, clamp(t / dt, 0, n - 1)), at: t => {
    const x = clamp(t / dt, 0, n - 1), D = lerp(d, x);
    return { speed: lerp(v, x), phase: lerp(ph, x), feet: feet.map(l => {
      let a = 0, b = l.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (l[m].on <= t) a = m; else b = m - 1; }
      const c = l[a], e = l[a + 1]; if (t <= c.off || !e) { const heel = Math.min(0.12, 0.28 * (c.off - Math.max(0, c.on))); return { z: c.s - D, q: null, heel: e ? smooth(t, c.off - heel, c.off) : 0, a: e ? e.a : 0, w: c.w }; }
      const q = (t - c.off) / (e.on - c.off), D0 = lerp(d, c.off / dt), D1 = lerp(d, e.on / dt); return { z: swingZ(q, c.s - D0, e.s - D1, D1 - D0), q, heel: 0, a: e.a, w: mix(c.w, e.w, smooth(q, 0, 1)) };
    }) };
  } };
}

/* { phase, speed, feet (from footPlan; without: a steady gait on the spot), sit (0..1), t, seed, look (radians, the head to its left) } -> for each bone { p: [x, y, z], rx, ry }, in the animal's own space */
export function animalPose(kind, { phase = 0, speed = 0, feet = null, sit = 0, t = 0, seed = 0, look = 0 } = {}) {
  const Q = gaitOf(kind, speed), { S, H, wt, wr, mixG, L, amp, duty, reach } = Q, lift = mixG(LIFT) * H, out = [];
  const ph = wrap(phase), W = (1 - wt) * (1 - wr) * amp, Tr = wt * (1 - wr), R = wr, still = 1 - amp, e = smooth(sit, 0, 1), lie = !!S.sit.lie, sb = lie ? 0 : SIT_BEND;
  /* the trunk: up and down, its tip, and the back's bend */
  const cos = (k, o) => Math.cos(TAU * k * (ph - o)), twice = S.flex > 0.1;
  const breath = Math.sin(t * (kind === 'horse' ? 1.4 : 2.4) + seed) * 0.004 * H * still;
  let up = breath + H * (0.008 * W * cos(2, 0.12) + 0.022 * Tr * cos(2, 0.36) + R * (twice ? 0.05 * cos(2, 0.87) + 0.02 * cos(1, 0.87) : 0.05 * cos(1, 0.88)) - 0.03 * Tr - 0.05 * R);
  let tip = 0.012 * W * cos(2, 0.3) + R * (twice ? 0.07 : 0.1) * cos(1, twice ? 0.66 : 0.52), fwd = 0;
  const bend = S.flex * R * cos(1, 0.9), roll = 0.02 * W * cos(1, 0.05);
  const mid0 = S.mid, hip0 = S.hind.at[0], sh0 = S.front.at[0];
  if (e > 0) { /* sitting: the hip goes down to its height and the front stays over the front paws */
    const tp = -S.sit.tip, d = rot(sub(mid0, hip0), tp + sb), s = add(d, rot(sub(sh0, mid0), tp - sb)), hz = S.front.at[3][0] + 0.02 * H - s[0];
    fwd = lie ? 0 : e * (hz + d[0] - mid0[0]); up = mix(up, S.sit.hip + d[1] - mid0[1] + breath, e); tip = mix(tip, tp, e);
  }
  const mid = [mid0[0] + fwd, mid0[1] + up], aP = tip - bend + sb * e, aC = tip + bend * 0.6 - sb * e, on = (p, a) => add(mid, rot(sub(p, mid0), a));
  const put = (i, x, p, rx, ry = 0, rz = 0) => { out[i] = { p: [x, p[1], p[0]], rx, ry, rz }; };
  put(TRUNK.belly, 0, mid, tip, 0, roll); put(TRUNK.pelvis, 0, mid, aP, 0, roll); put(TRUNK.chest, 0, mid, aC, 0, roll);
  /* neck and head: the head stays nearly level; it nods with a walk and reaches forward in a run */
  const nb = on(S.neck[0], aC), nod = 0.05 * W * cos(2, 0.4) + 0.05 * R * cos(1, 0.4), idle = still * (0.03 * Math.sin(t * 0.7 + seed * 2) + 0.02 * Math.sin(t * 1.3 + seed));
  const aN = aC * mix(1, 0.12, e) + nod + idle + (twice ? 0.3 : 0.3) * R + 0.08 * Tr, turn = look + still * S.look * (Math.sin(t * 0.45 + seed * 3) + 0.4 * Math.sin(t * 1.07 + seed));
  put(TRUNK.neck, 0, nb, aN, turn * 0.4);
  const off = rot(sub(S.neck[1], S.neck[0]), aN), hd = [nb[0] + off[0] * Math.cos(turn * 0.4), nb[1] + off[1]]; put(TRUNK.head, off[0] * Math.sin(turn * 0.4), hd, aN * 0.25 + nod * 0.5 + 0.05 * R, turn);
  /* the tail: from the pelvis, swaying, straighter back in a run, resting on the floor when it sits */
  let tb = on(S.tail[0], aP), tx = 0; const sway = kind === 'dog' ? [5.2, 0.24] : kind === 'cat' ? [1.5, 0.2] : [1.7, 0.09];
  for (let i = 0; i < TAIL_N; i++) {
    const v0 = sub(S.tail[i + 1], S.tail[i]), l = len(v0), a0 = ang(v0) > 0 ? ang(v0) - TAU : ang(v0), f = (i + 1) / TAIL_N, r = S.tailR[i + 1] * 1.05;
    let a = a0 + aP * mix(1, 0.6, f) * (1 - e); const back = -HALF + (twice ? 0.12 : 0.25 - 1.15 * f * f); a = mix(a, back + (twice ? 0.12 : 0.17) * R * cos(1, 0.3 + 0.12 * i), 0.75 * R); a += 0.06 * (W + Tr) * cos(2, 0.1 * i);
    a = mix(a, S.tailTone ? a0 - 0.1 : -HALF - 0.35 * (1 - f), e);
    let q = add(tb, [Math.sin(a) * l, Math.cos(a) * l]); if (q[1] < r) { const y = clamp((r - tb[1]) / l, -1, 1); a = -Math.acos(y); q = add(tb, [Math.sin(a) * l, Math.cos(a) * l]); }
    const ry = sway[1] * mix(1, 0.35, R) * f * 1.6 * Math.sin(t * sway[0] + seed - i * 0.55) + (e && kind === 'cat' ? e * 0.9 * f * f : 0);
    put(TAIL + i, tx, tb, a - a0, ry); const flat = Math.sin(a) * l; tx += flat * Math.sin(ry); tb = [tb[0] + flat * Math.cos(ry), q[1]];
  }
  /* the legs, from the feet up */
  for (let n = 0; n < 4; n++) {
    const hind = n > 1, G = hind ? S.hind : S.front, s = n % 2 ? -1 : 1, B = LEG + n * LEG_N, at = G.at, F0 = at[3];
    let F = feet && feet[n]; if (!F) { const p = wrap(ph - Q.off[n]), q = p < duty ? null : (p - duty) / (1 - duty); F = { z: Q.lean + (q == null ? reach * (0.5 - p / duty) : swingZ(q, -reach / 2, reach / 2, L * (1 - duty))), q, heel: q == null ? smooth(p / duty, 0.72, 1) : 0, a: amp, w: Q.w }; }
    /* in the air: it carries on back a little, folds, and reaches forward again */
    const z = F.z, sw = F.q == null ? 0 : Math.sin(Math.PI * Math.pow(F.q, hind ? 0.8 : 0.85)), y = lift * F.a * sw * (hind ? 0.85 : 1), fold = sw * F.a * mixG(hind ? { walk: 0.4, trot: 0.6, run: 0.75 } : { walk: 0.65, trot: 1, run: 1.15 });
    let foot = [F0[0] + z, F0[1] + y], x = G.x * F.w, cannon0 = sub(at[2], F0), root = on(at[0], hind ? aP : aC);
    if (!hind) root = add(root, [z * 0.16 * (1 - e), 0]); /* the shoulder blade glides */
    if (!hind && e > 0 && !lie) { const short = root[1] - F0[1] - 0.985 * (len(sub(at[1], at[0])) + len(sub(at[2], at[1])) + len(sub(at[2], F0))); if (short > 0) root = add(root, [0, -Math.min(short, 0.12 * H) * e]); } /* and drops, so the paws reach the floor when it sits */
    if (e > 0) { if (hind) { foot = [mix(foot[0], root[0] + S.sit.paw, e), mix(foot[1], F0[1], e)]; x = mix(x, G.x * 1.45, e); } else foot = lie ? [mix(foot[0], root[0] - 0.03 * H, e), mix(foot[1], 0.055 * H, e)] : [mix(foot[0], F0[0], e), mix(foot[1], F0[1], e)]; }
    const lc = len(cannon0), l1 = len(sub(at[1], at[0])), l2 = len(sub(at[2], at[1])), a0 = ang(sub(at[0], F0)), swing = ang(sub(root, foot)) - a0;
    let ca = ang(cannon0) + (hind ? 0.75 : 0.9) * swing + fold; if (hind && e > 0) ca = mix(ca, -HALF + 0.12, e); else if (e > 0) ca = mix(ca, lie ? HALF : ang(cannon0), e); /* (lying: the shin folds back under it) */
    const max = (l1 + l2) * 0.995; let up2 = add(foot, [Math.sin(ca) * lc, Math.cos(ca) * lc]), d = sub(up2, root), dl = len(d);
    if (dl > max) { d = [d[0] / dl * max, d[1] / dl * max]; const np = add(root, d); foot = add(foot, sub(np, up2)); up2 = np; dl = max; } /* out of reach: the paw comes off the floor */
    const least = Math.abs(l1 - l2) * 1.02 + 1e-4; dl = Math.max(dl, least);
    const cosA = clamp((l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl), -1, 1), aD = ang(d), a1 = aD + (hind ? -1 : 1) * Math.acos(cosA), knee = add(root, [Math.sin(a1) * l1, Math.cos(a1) * l1]); /* (d points down: less turn is more forward) */
    const xr = G.x, flat = clamp(fold * 1.1 + 0.45 * F.a * (F.q == null ? F.heel : 1 - smooth(F.q, 0, 0.3)), 0, 1.6);
    const segs = [[root, a1 - ang(sub(at[1], at[0])), xr], [knee, ang(sub(up2, knee)) - ang(sub(at[2], at[1])), mix(xr, x, 0.4)], [up2, ang(sub(foot, up2)) - ang(sub(F0, at[2])), mix(xr, x, 0.75)], [foot, flat * (1 - e) + (lie && !hind ? e * (HALF + 0.5) : 0), x]];
    segs.forEach(([q, a, xx], i) => put(B + i, xx * s, q, a, i === 3 && hind ? 0.25 * e * s : 0));
  }
  return out;
}
/* for each bone the box of every corner that follows it, from the bone: where all of them stand in a pose lies inside these */
const boxCache = new Map();
export function boneBoxes(kind) {
  const S = specOf(kind); if (boxCache.has(S)) return boxCache.get(S);
  const G = animalGeometry(kind), P = bindPivots(kind), out = P.map(() => null);
  for (let i = 0; i < G.pos.length / 3; i++) for (let k = 0; k < 4; k++) if (G.skinWeight[i * 4 + k] > 0.02) { const b = G.skinIndex[i * 4 + k], q = out[b] || (out[b] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]); for (let a = 0; a < 3; a++) { const x = G.pos[i * 3 + a] - P[b][a]; q[a] = Math.min(q[a], x); q[a + 3] = Math.max(q[a + 3], x); } }
  boxCache.set(S, out); return out;
}

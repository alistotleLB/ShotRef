/* Walking and running for the mannequins. Pure: no imports, no DOM, no three.js, no app state; nothing kept between calls but a memo of
   the last walk-to-run mix's constants (kindOf: a function of the mix alone, so it never changes a result).

   The gait is a function of the cycle phase (radians: the left heel lands at 0 and every 2 pi, the right heel at pi), the speed (metres
   a second, in the person's own size) and the rig's proportions (shape: numbers read from the rig being posed, see shapeOf).
   gaitPose() returns joint values in main.js's pose format (degrees), plus
     lHip/rHip[2]  the leg's twist     lAnk/rAnk  the ankle as an offset from the flat-foot rule
     pelvis [pitch, turn, tilt] (deg)  body [x, y, z]  where the pelvis is (metres, the person's own space)
     gait: 1  posePerson takes the body height from here instead of putting the lowest sole on the floor
     rise  how high the lowest sole is (0 with a foot down, above 0 in a run's flight), for blending with other poses.

   Per foot, u is the foot's own share of the cycle (0 at its heel strike), duty the share it is down:
   - stance: the foot stays where it landed. It lands heel first with the toes up and turns down onto the heel, lies flat, then the heel
     rises just enough for the knee to follow its curve (bending toward toe-off) while the foot turns on its toes. Where it landed is
     fixed in the world (main.js works it out from the path, so a curve keeps it planted) or, on the spot, slides back under the body
     at a steady pace, like a treadmill.
   - swing: the knee follows a smooth curve (folds, then opens to the knee the landing needs); the leg points along one smooth arch from
     where the ankle left the floor to where it will land, leaving and arriving at the speed the turning foot gives it.
   The pelvis rides one smooth height curve (walk: highest over the planted foot, lowest as the weight changes feet; run: lowest in the
   middle of the stance, highest in the flight), shifts over the planted foot and turns with the stride; the chest turns the other way
   and the arms swing opposite the legs. Hip angles are solved from the hip to the ankle (two-bone IK, softened just short of a straight
   knee); the ankle is set so the foot has its pitch. The neck keeps the head level and looking ahead.
   At low speed the steps shorten and every amplitude fades (act, 0..1) into the standing pose passed in as rest. */

const TAU = Math.PI * 2, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const frac = x => x - Math.floor(x);
/* cubic Hermite from (0, a, slope sa) to (1, b, slope sb), at t */
const herm = (a, sa, b, sb, t) => { const t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * sa + (-2 * t3 + 3 * t2) * b + (t3 - t2) * sb; };

/* the constants of each gait, for a 1.75 m adult (lengths scale with height, speeds with the square root of height: Froude scaling) */
const GAIT = {
  walk: {
    s0: 0.88, s1: 0.54, s2: -0.089, vc: 0.2, /* stride (m per full cycle) = (s0 + s1 v + s2 v^2) v / hypot(v, vc): 1.17 m at 0.7 m/s, 1.45 at 1.4, 1.60 at 2 */
    tread: 1.3, treadMax: 1.8, full: 0.5, vSat: 2.4, settle: 1.1, settleFrom: 0.8, rateMax: 2.2, /* on the spot it walks at 1.3 m/s (Action speed: up to 1.8, then quicker); under 0.5 m/s the walk fades into standing; strides stop growing past 2.4 m/s; the last steps after a stop (once slower than 0.8 m/s's cadence) are taken at 1.1 m/s's; on the spot it turns over at most about 2.2 times a second */
    duty: v => clamp(0.635 - 0.025 * v, 0.56, 0.64), /* share of the cycle a foot is down: 0.6 at 1.4 m/s (both down 10% twice) */
    kneeStrike: 21, kneeMid: 11, kneeMin: 6, kneeHold: 4, cop: 0, stop: 0.3, /* kneeHold: the pelvis drops before a knee gets straighter; under stop m/s the steps stop turning over */ /* knee (deg) as the heel lands and over the planted foot; the top comes as the ankle is cop (m) behind the hip */
    knee: { from: 0.5, to: 38, toV: 300, peak: 58, peakV: 0, peakAt: 0.3, minAt: 0.88 }, /* the knee from half the stance to toe-off (deg, slope per cycle); its top in the swing and where; where it is straightest before the heel lands */
    bob: 0.035, /* pelvis rise and fall (m) at the 1.45 m stride, growing with the square of the stride */
    width: 0.72, /* feet land this share of the hip width from the middle */
    foot: { st: [[0, 16], [0.15, 0]], sw: [[0.12, -28], [0.5, -2], [0.8, 12]] }, clear: 0.015, rise: 85, leave: 72, /* foot pitch keys (deg, toes up): heel strike, flat; in the swing. The toes clear the floor by 1.5 cm mid-swing; the heel rises at most rise (deg), and once it has risen leave the foot leaves the floor (main.js) */
    lift: 0.06, liftV: 0.02, liftQ: 4, land: 0.03, /* the ankle's arch (m): lift + liftV v, its top 2/(2+liftQ) of the way; the heel's late descent */
    swSlow: 1, /* the swing's pitch keys at 1 m/s and under, as a share (back to full by 3 m/s) */
    sway: 0.018, yaw: 4, roll: 2.5, pitch: 1, /* pelvis: shift over the planted foot (m), turn, tilt and tip (deg). (Less turn makes the legs reach further: at 2 deg the leg solver snapped in rare cases) */
    lean: 4, twist: 3, arm: 12, armV: 9, arm0: 3, armOut: 7, el0: 14, el1: 14, head: 2, armLag: 0.03,
  },
  run: {
    s0: 0.78, s1: 0.49, s2: 0, vc: 0.5, /* 2.0 m at 2.5 m/s, 2.5 at 3.5, 3.2 at 5 */
    tread: 3.5, treadMax: 5, rateMax: 1.83, full: 1.6, vSat: 4, settle: 1.2, settleFrom: 1.2, /* (on the spot: up to the 5 m/s run, turning over no faster than it, about: quicker, the toes would pass 11 m/s) */
    duty: v => clamp(0.56 - 0.06 * v, 0.2, 0.6), /* 0.35 at 3.5 m/s: each foot is down 35% of the cycle, both are off 30% of a step (a sprint at 6 m/s: 0.2, so its feet swing no faster than 11 m/s) */
    kneeStrike: 23, kneeMid: 42, kneeMin: 12, kneeHold: 4, cop: 0, stop: 0.3,
    knee: { from: 0.55, to: 22, toV: 100, peak: 80, peakV: 6, peakAt: 0.42, minAt: 0.85 },
    dip: 1.18, /* the stance dip, as a share of what a flight under gravity asks for */
    width: 0.58, /* (narrower, the feet land on one line and cross over) */
    foot: { st: [[0, 6], [0.15, 0]], sw: [[0.08, -45], [0.5, -15], [0.85, 4]] }, clear: 0.03, rise: 72, leave: 58, /* (leave: where the cap starts to bite, so the knee is still bending as the foot goes) */
    lift: 0.16, liftV: 0.01, liftQ: 3, land: 0.03, /* (the folding knee lifts the foot; a high arch on top whipped the ankle round at over 13 m/s) */
    swSlow: 0.15, /* (a jog's toes point down less after toe-off: at full pitch, slower than 2.5 m/s, they turned down through the floor) */
    sway: 0.003, yaw: 7, roll: 2, pitch: 4,
    lean: 10, twist: 5, arm: 10, armV: 2.5, arm0: -5, armOut: 12, el0: 88, /* (the arms swing about 14 deg forward and 24 back at 3.5 m/s: further forward they reached out in front; higher el0, the hands reach the chin and cross the middle) */ el1: 14, head: 5, armLag: 0.04,
  },
};
/* a gait's constants: 'walk', 'run', or a number m between them (0 walk, 1 run: a pose change from one to the other, so the two blend
   inside one gait, with one set of feet, rather than as two sets of legs) */
const mixG = (a, b, m) => {
  if (typeof a === 'function') return v => lerp(a(v), b(v), m);
  if (Array.isArray(a)) return a.map((x, i) => mixG(x, b[i], m));
  if (a && typeof a === 'object') { const o = {}; for (const k in a) o[k] = k in b ? mixG(a[k], b[k], m) : a[k]; for (const k in b) if (!(k in a)) o[k] = b[k]; return o; }
  return lerp(a, b, m);
};
let mixMemo = null;
const kindOf = kind => {
  if (typeof kind !== 'number') return GAIT[kind] || GAIT.walk;
  const m = clamp(kind, 0, 1); if (m === 0) return GAIT.walk; if (m === 1) return GAIT.run;
  if (!mixMemo || mixMemo.m !== m) mixMemo = { m, g: mixG(GAIT.walk, GAIT.run, m) };
  return mixMemo.g;
};
/* how much of a run a kind is (0 walk, 1 run) */
const runShare = kind => typeof kind === 'number' ? clamp(kind, 0, 1) : kind === 'run' ? 1 : 0;
/* faster than a sprint the speed counts for less and less, up to 14 m/s: the walk's stride law turns back and would go below nothing at 22 m/s, and the
   legs would run backwards (audit A30). Every speed up to SPRINT is itself, to the digit */
const SPRINT = 12.5, OVER = 1.5;
const refSpeed = (speed, H) => { const v = Math.max(0, speed || 0) / Math.sqrt(H / 1.75); return v <= SPRINT ? v : SPRINT + OVER * (1 - Math.exp((SPRINT - v) / OVER)); };

/* metres per full cycle (two steps) at this speed (m/s) for a person H metres tall */
/* the stride's own law, (s0 + s1 v + s2 v^2), of a speed that grows only a quarter as fast past vSat: faster than that the extra speed comes
   from quicker steps, not longer ones, so the legs stay within their reach */
const strideLaw = (g, v) => { const vs = v - 0.75 * hinge(v - g.vSat, 0.5); return g.s0 + g.s1 * vs + g.s2 * vs * vs; };
export function strideFor(kind, speed, H) {
  const g = kindOf(kind), k = H / 1.75, v = refSpeed(speed, H);
  return strideLaw(g, v) * v / Math.hypot(v, g.vc) * k;
}
/* cycles a second (speed / stride; the steps shorten rather than slow down, until under `stop` m/s they come to rest, where the feet are) */
export function cadenceFor(kind, speed, H) {
  const g = kindOf(kind), v = refSpeed(speed, H);
  return Math.hypot(v, g.vc) / strideLaw(g, v) / Math.sqrt(H / 1.75) * sstep(0, g.stop, v);
}
/* the cadence the steps settle at after a stop (the last step brings the trailing foot beside the other) */
export function settleCadence(kind, H) { const g = kindOf(kind); return cadenceFor(kind, g.settle * Math.sqrt(H / 1.75), H); }
/* the cadence under which the steps start to settle (a walk slowing through it still walks; under it the last steps take over) */
export function settleGate(kind, H) { const g = kindOf(kind); return cadenceFor(kind, g.settleFrom * Math.sqrt(H / 1.75), H); }
/* the phase (share of a cycle) a gait rests at: one foot just landed beside the other, both down */
export const restU = 0.05;
/* on the spot, with the Action speed multiplier: the speed the legs show (kept within what the gait was made for: 0.8 to tread x lim)
   and the cycles a second (the rest of the multiplier makes the same steps quicker or slower, up to about rateMax cycles a second:
   no walk turns over faster than the walk's, and quicker than either the toes would flick round at over 11 m/s) */
export function treadPlay(kind, H, mul = 1) {
  const g = kindOf(kind), r = Math.sqrt(H / 1.75), want = g.tread * r * clamp(mul || 1, 0.2, 3), speed = clamp(want, 0.8 * g.tread * r, g.treadMax * r);
  const rate = cadenceFor(kind, speed, H) * want / speed, top = (g.rateMax || Infinity) / r;
  return { speed, rate: rate / Math.pow(1 + Math.pow(rate / top, 8), 1 / 8) };
}
/* how much of the gait shows (0 = standing, 1 = walking or running) */
export function dutyFor(kind, speed, H) { return kindOf(kind).duty(refSpeed(speed, H)); }

/* ---- the rig ---- */
/* the numbers gaitPose needs, from the rig as built (metres): the hip joint from the pelvis, thigh and shin, heel and toe from the ankle */
export function shapeOf(rig) {
  return { H: rig.H, hipX: Math.abs(rig.hip[0]), hipY: rig.hip[1], thigh: rig.thigh, shin: rig.shin, ankleH: -rig.heel[1], heelZ: rig.heel[2], toeZ: rig.toe[2] };
}
/* the ankle when a foot, flat with its ankle over (x, z) and pointing along yaw (radians), is turned a degrees: toes up (a > 0) on the
   heel, toes down (a < 0) on the toes. [x, y, z] */
function rolled(sh, x, z, yaw, a) {
  const ah = sh.ankleH, r = a * D2R, c = Math.cos(r), s = Math.sin(r);
  const pz = a >= 0 ? sh.heelZ : sh.toeZ, oz = -pz; /* the pivot, and the ankle from it while flat */
  const dz = pz + oz * c - ah * s, dy = oz * s + ah * c;
  return [x + Math.sin(yaw) * dz, dy, z + Math.cos(yaw) * dz];
}
/* how the ankle moves as the foot turns (per radian), at pitch a (deg) */
function rolledSlope(sh, yaw, a) {
  const ah = sh.ankleH, r = a * D2R, c = Math.cos(r), s = Math.sin(r), oz = -(a >= 0 ? sh.heelZ : sh.toeZ);
  const dz = -oz * s - ah * c, dy = oz * c - ah * s;
  return [Math.sin(yaw) * dz, dy, Math.cos(yaw) * dz];
}
const legLen = (sh, kneeDeg) => Math.sqrt(sh.thigh * sh.thigh + sh.shin * sh.shin + 2 * sh.thigh * sh.shin * Math.cos(kneeDeg * D2R));
const kneeOf = (sh, d) => Math.acos(clamp((d * d - sh.thigh * sh.thigh - sh.shin * sh.shin) / (2 * sh.thigh * sh.shin), -1, 1)) * R2D;
/* the knee legIK gives for an ankle d from the hip, with its softening near a straight knee (soft as in legIK) */
function kneeAt(sh, d, soft) {
  const L = sh.thigh + sh.shin, d0 = lerp(1, SOFT0, soft) * L, d1 = lerp(1, SOFT1, soft) * L;
  if (soft > 0 && d > d0) d = d0 + (d1 - d0) * (1 - Math.exp(-(d - d0) / (d1 - d0)));
  return kneeOf(sh, d);
}
/* 3 x 3 rotations (row-major arrays), three.js order XYZ: R = Rx Ry Rz */
function rotXYZ(x, y, z) {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c];
}
function mul(A, B) {
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return o;
}
const tmul = (A, v) => [A[0] * v[0] + A[3] * v[1] + A[6] * v[2], A[1] * v[0] + A[4] * v[1] + A[7] * v[2], A[2] * v[0] + A[5] * v[1] + A[8] * v[2]]; /* A transposed times v */
const transpose = A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
/* Euler XYZ angles (radians) of a rotation, as three.js reads them */
function eulerXYZ(m) {
  const y = Math.asin(clamp(m[2], -1, 1));
  if (Math.abs(m[2]) < 0.9999999) return [Math.atan2(-m[5], m[8]), y, Math.atan2(-m[1], m[0])];
  return [Math.atan2(m[7], m[4]), y, 0];
}
const SOFT0 = 0.998, SOFT1 = 0.99985; /* walking or running, the leg stretches freely to 0.998 of its length (knee 7 deg), then ever more slowly toward 0.99985 (2 deg) */
/* a left leg: hip (forward, out, twist) and knee bend (radians) that put the ankle at v (the pelvis's space, from the hip joint); tw is
   the twist. Also the ankle angle that gives the foot pitch alpha (radians, toes up) when the pelvis is turned by Rp, the foot pointing
   along head (radians, in the same space). soft (0..1): how much of the softening near a straight knee applies (none when standing, so the
   rest pose comes back exactly) */
function legIK(sh, v, tw, Rp, alpha, soft, head = 0) {
  const Lt = sh.thigh, Ls = sh.shin, L = Lt + Ls, d0 = lerp(1, SOFT0, soft) * L, d1 = lerp(1, SOFT1, soft) * L;
  let d = Math.hypot(v[0], v[1], v[2]) || 1e-6, sc = 1;
  if (soft > 0 && d > d0) { const e = d0 + (d1 - d0) * (1 - Math.exp(-(d - d0) / (d1 - d0))); sc = e / d; d = e; }
  const x = v[0] * sc, y = v[1] * sc, z = v[2] * sc;
  const ck = clamp((d * d - Lt * Lt - Ls * Ls) / (2 * Lt * Ls), -1, 1), k = Math.acos(ck);
  const ly = -(Lt + Ls * ck), lz = -Ls * Math.sin(k), ct = Math.cos(tw), st = Math.sin(tw);
  const qb = (lz * st - x) / (ly * ct), sb = qb / Math.pow(1 + Math.pow(Math.abs(qb) / 0.995, 16), 1 / 16), b = Math.asin(sb), cb = Math.cos(b); /* (an ankle too far to the side to reach saturates smoothly: a hard clamp is a corner in the hip) */
  const Vy = ly * cb, Vz = ly * sb * st + lz * ct;
  const p = Math.atan2(z, -y) - Math.atan2(Vz, -Vy);
  /* the shin's turn in the person's space, then the ankle angle a with foot pitch alpha: A cos a + B sin a = sin alpha */
  const M = mul(Rp, mul(rotXYZ(-p, tw, b), rotXYZ(k, 0, 0)));
  /* (a pitch past what the shin allows saturates smoothly: a hard clamp here would be a corner in the ankle. Sharp: exact to 0.2% up to
     0.8 of the way, so a planted foot gets the pitch it asks for and its toes stay on the floor; softer, a run's toe-off lost 7 degrees) */
  const A = M[5], B = -M[4], R = Math.hypot(A, B) || 1e-9, f0 = Math.atan2(B, A), qr = Math.sin(alpha) / R, w = Math.acos(qr / Math.pow(1 + Math.pow(Math.abs(qr) / 0.99, 16), 1 / 16));
  /* of the two roots, the one whose foot points along its heading (the other points back the way it came); the gait keeps the foot's
     pitch away from vertical, where the two would meet */
  const ahead = x => { const sx = Math.sin(x), cx = Math.cos(x); return (-sx * M[1] + cx * M[2]) * Math.sin(head) + (-sx * M[7] + cx * M[8]) * Math.cos(head); };
  const a1 = f0 - w, a2 = f0 + w, a0 = ahead(a1) >= ahead(a2) ? a1 : a2, a = a0 - TAU * Math.round(a0 / TAU); /* (within half a turn) */
  /* where the foot then points (its heading, radians): its forward axis seen from above (exact while it is not near vertical), steadied
     by its sideways axis (which stays well defined when the foot points down) */
  const sa = Math.sin(a), ca = Math.cos(a), zx = -sa * M[1] + ca * M[2], zz = -sa * M[7] + ca * M[8];
  return { p, b, k, a, stretch: d / L, yaw: Math.atan2(zx - 0.3 * M[6], zz + 0.3 * M[0]) };
}

/* the standing legs of the rest pose (hip [forward, out], knee in degrees, flat feet): where the ankle is and how high the pelvis */
function standing(sh, rest) {
  const hp = (rest.lHip && rest.lHip[0] || 0) * D2R, hb = (rest.lHip && rest.lHip[1] || 0) * D2R, k = (rest.lKnee || 0) * D2R;
  const ly = -(sh.thigh + sh.shin * Math.cos(k)), lz = -sh.shin * Math.sin(k);
  const X = -ly * Math.sin(hb), Y = ly * Math.cos(hb), Z = lz; /* Rx(-hp) Rz(hb) (0, ly, lz) */
  const y2 = Y * Math.cos(hp) + Z * Math.sin(hp), z2 = -Y * Math.sin(hp) + Z * Math.cos(hp);
  return { x: sh.hipX + X, z: z2, y: sh.ankleH - sh.hipY - y2, knee: rest.lKnee || 0 };
}

/* the foot's pitch (deg, toes up) from the keys: shares of the stance (st) and of the swing (sw), joined by a monotone cubic (it never
   overshoots a key, so the flat part stays flat). Returns [value, slope per unit of u] */
function footCurve(keys, duty, u) {
  const pts = [];
  for (const [f, v] of keys.st) pts.push([f * duty, v]);
  pts.push([duty, 0]); /* the stance's own end: its heel rise is solved, not keyed */
  for (const [f, v] of keys.sw) pts.push([duty + f * (1 - duty), v]);
  const n = pts.length, X = i => pts[((i % n) + n) % n][0] + Math.floor(i / n), Y = i => pts[((i % n) + n) % n][1];
  let i = 0; while (i < n - 1 && u >= X(i + 1)) i++;
  const slope = j => { /* Fritsch-Butland: zero at a peak or a plateau */
    const h0 = X(j) - X(j - 1), h1 = X(j + 1) - X(j), d0 = (Y(j) - Y(j - 1)) / h0, d1 = (Y(j + 1) - Y(j)) / h1;
    return d0 * d1 <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
  };
  const x0 = X(i), h = X(i + 1) - x0, t = (u - x0) / h, y0 = Y(i), y1 = Y(i + 1), m0 = slope(i) * h, m1 = slope(i + 1) * h, t2 = t * t;
  return [herm(y0, m0, y1, m1, t), ((6 * t2 - 6 * t) * y0 + (3 * t2 - 4 * t + 1) * m0 + (-6 * t2 + 6 * t) * y1 + (3 * t2 - 2 * t) * m1) / h];
}
/* the heel rise (deg, below 0) that makes the leg D long, the foot turning on its toes: hip is the hip joint from the flat placement in
   the foot's own frame [across, up, along]. Above 0 when the flat foot is already close enough */
function heelRise(sh, hip, D) {
  const r2 = D * D - hip[0] * hip[0]; if (r2 <= 0) return -90;
  const r = Math.sqrt(r2), hz = hip[2] - sh.toeZ, hy = hip[1], c = Math.hypot(hz, hy), rho = Math.hypot(sh.toeZ, sh.ankleH);
  const cq = (c * c + rho * rho - r * r) / (2 * c * rho), cg = cq / Math.pow(1 + Math.pow(Math.abs(cq) / 0.99995, 64), 1 / 64), gam = Math.acos(cg); /* (softly short of 1: acos turns infinitely fast there, a snap of the heel where the two circles stop meeting. The softening also moves the heel angle a little before that: about 1 deg at cos 0.98, 2.3 at 0.99, 8.4 at 1) */
  return (Math.atan2(hy, hz) + gam - Math.atan2(sh.ankleH, -sh.toeZ)) * R2D;
}
const softMin = (a, b, w) => (a + b - Math.sqrt((a - b) * (a - b) + w * w)) / 2;
const softMax = (a, b, w) => (a + b + Math.sqrt((a - b) * (a - b) + w * w)) / 2; /* (the gait's choices follow the speed smoothly: no corner when it crosses) */
/* 0 up to -h, x from h on, a smooth bend between: how far x is over 0, softened */
const hinge = (x, h) => (x <= -h ? 0 : x >= h ? x : (x + h) * (x + h) / (4 * h));

/* the pelvis at u (the left foot's share of the cycle): sideways shift (m), turn, tilt and tip (deg) */
function pelvisAt(P, u) {
  const g = P.g, act = P.act, c = Math.cos(TAU * (u - P.uOver));
  return { x: act * g.sway * P.k * c, yaw: -act * g.yaw * Math.cos(TAU * u), roll: act * g.roll * c, pitch: act * g.pitch };
}
/* the pelvis height at u. Walk: highest at uOver, lowest a quarter cycle either side. Run, per step: in the stance it dips on a half
   sine (lowest mid-stance), then flies on a ballistic arc that leaves and lands at the stance's own vertical speed */
function heightAt(P, u) {
  const walkH = () => { const s = Math.sin(TAU * (u - P.uOver)); return P.yOver - P.Rw * s * s; };
  const runH = () => {
    const v = frac(2 * u) / 2, d = P.dStep; /* this step's share of the cycle: stance for d, flight for the rest of the half cycle */
    if (v < d) return P.yOver + P.Rr * (1 - Math.sin(Math.PI * v / d));
    const tau = v - d, sl = P.Rr * Math.PI / d; /* the take-off speed (m per unit of u); gravity brings it back down at the next landing */
    return P.yOver + P.Rr + sl * tau - sl / P.fly * tau * tau;
  };
  return P.run <= 0 ? walkH() : P.run >= 1 ? runH() : lerp(walkH(), runH(), P.run); /* (between the two: a walk becoming a run) */
}
/* a hip joint (side 1 left, -1 right) from the pelvis's place on the floor, in the person's space, at the left foot's u */
function hipAt(P, sh, ul, side) {
  const pv = pelvisAt(P, ul), Rp = rotXYZ(pv.pitch * D2R, pv.yaw * D2R, pv.roll * D2R), o = [side * sh.hipX, sh.hipY, 0];
  return [pv.x + Rp[0] * o[0] + Rp[1] * o[1], heightAt(P, ul) + Rp[3] * o[0] + Rp[4] * o[1], Rp[6] * o[0] + Rp[7] * o[1]];
}
/* the planted foot's pitch at u: heel and flat from the keys, then the heel rise that keeps the knee on its curve. a: the flat
   placement [x, z, yaw] in the person's space at that same moment; hip: that leg's hip joint then */
function stancePitch(P, sh, u, a, hip) {
  const flat = Math.max(0, footCurve(P.keys, P.duty, u)[0]) * P.act;
  const dx = hip[0] - a[0], dz = hip[2] - a[1], c = Math.cos(a[2]), s = Math.sin(a[2]), hp = [dx * c - dz * s, hip[1], dx * s + dz * c];
  /* never straighter than kneeMin: the heel rises sooner when the hips get ahead of the foot (speeding up, or on the first step) */
  /* (faded through dMin, which goes to the standing leg as the gait fades: a foot left behind by a stop keeps its heel up only until the
     settling steps bring it in) */
  const fa = P.keys.st[P.keys.st.length - 1][0] * P.duty, w1 = sstep(fa, fa + 0.04, u); /* from foot-flat on */
  let alpha = w1 > 0 ? flat - w1 * hinge(flat - heelRise(sh, hp, P.dMin), Math.max(P.act, 0.01)) : flat; /* sharp at rest, where the margin is a few hundredths of a degree */
  const w = P.act * sstep(P.uKnee - 0.12 * P.duty, P.uKnee, u);
  if (w > 0) alpha = lerp(alpha, softMin(alpha, heelRise(sh, hp, legLen(sh, stanceKnee(P, u))), 3), w);
  return alpha + hinge(-P.g.rise - alpha, 12 * P.act); /* never further up on the toes than rise (deg): past that the knee opens instead (eased in over 12 deg either side: a fast run's foot turns through it in a few milliseconds) */
}
/* the knee the late stance follows: from where the flat foot has it at uKnee (and as fast), to kTo at toe-off with slope kToV */
function stanceKnee(P, u) {
  const h = P.duty - P.uKnee;
  return u < P.uKnee ? P.kSolve + P.kSolveV * (u - P.uKnee) : herm(P.kSolve, P.kSolveV * h, P.kTo, P.kToV * h, clamp((u - P.uKnee) / h, 0, 1));
}

/* everything about a gait at one speed that does not depend on the phase */
function params(kind, speed, sh, rest) {
  const g = kindOf(kind), H = sh.H, k = H / 1.75, v = refSpeed(speed, H), run = runShare(kind);
  const act = sstep(0, g.full, v), stride = strideFor(kind, speed, H), duty = g.duty(v), st = standing(sh, rest);
  const sws = lerp(g.swSlow, 1, sstep(1, 3, v)), keys = sws === 1 ? g.foot : { st: g.foot.st, sw: g.foot.sw.map(([f, a]) => [f, a * sws]) };
  const P = { g, k, v, act, stride, duty, st, run, keys, xf: lerp(st.x, g.width * sh.hipX, act) };
  if (run > 0) { /* the dip that matches a flight under gravity: take-off speed g T/2 for a flight T seconds long, at f steps a cycle */
    const f = v > 0 ? stride > 1e-9 ? speed / stride : 1 : 1, d = duty - hinge(duty - 0.47, 0.03); P.dStep = d; P.fly = 0.5 - d; /* (d: the duty, eased to at most 0.5 - 0.03 smoothly; a corner where a slow run's duty passes a half would be one in the pelvis) */
    P.Rr = g.dip * 9.81 * hinge(0.5 - duty, 0.03) * d / (TAU * f * f) * act; /* (the flight's share fades to none, smoothly, as the duty reaches a half: a slow run has no flight, and no dip) */
  }
  if (run < 1) P.Rw = g.bob * k * Math.pow(stride / (1.45 * k), 2) * act;
  P.lift = (g.lift + g.liftV * v) * k; P.land = g.land * k * act; /* (the lift itself is scaled below by how far the step goes) */
  P.even = run * sstep(3.5, 5, v); /* (how evenly a fast run's foot goes forward in its swing: see evenStep) */
  const kn = g.knee;
  P.uKnee = kn.from * duty; P.kMid = lerp(st.knee, g.kneeMid, act); P.kTo = lerp(st.knee, kn.to, act); P.kToV = kn.toV * act;
  P.kPeak = lerp(st.knee, kn.peak + kn.peakV * v, act);
  const aHs = footCurve(keys, duty, 0)[0] * act, an = rolled(sh, 0, 0, 0, aHs);
  /* the height over the planted foot (walk: its top as the ankle passes just behind the hip; run: its bottom mid-stance) and the
     reach of the landing foot (its knee bent kneeStrike), worked out together: a few rounds settle them */
  let reach = 0.25 * stride;
  P.uOver = 0.3; P.yOver = st.y;
  const D = legLen(sh, P.kMid), Ds = legLen(sh, lerp(st.knee, g.kneeStrike, act));
  for (let i = 0; i < 4; i++) {
    P.uOver = lerp(clamp((reach + g.cop * k) / Math.max(stride, 1e-6), 0.05, 0.45), duty / 2, run);
    P.yOver = 0; const ho = hipAt(P, sh, P.uOver, 1), hy = ho[1] - heightAt(P, P.uOver);
    const dz = ho[2] - (reach - P.uOver * stride), dx = ho[0] - P.xf;
    P.yOver = sh.ankleH - hy + Math.sqrt(Math.max(1e-6, D * D - dx * dx - dz * dz)); /* run: the bottom, mid-stance */
    const h0 = hipAt(P, sh, 0, 1), ex = h0[0] - P.xf, ey = h0[1] - an[1];
    reach = h0[2] - an[2] + Math.sqrt(Math.max(0, Ds * Ds - ex * ex - ey * ey));
  }
  P.reach = lerp(st.z, reach, act);
  P.yOver = lerp(st.y, P.yOver, act);
  /* the knee as the heel lands and how fast it then bends: the swing's knee curve ends there */
  const kAt = e => { const h = hipAt(P, sh, e, 1), f = rolled(sh, P.xf, P.reach - e * stride, 0, footCurve(keys, duty, e)[0] * act); return kneeOf(sh, Math.hypot(h[0] - f[0], h[1] - f[1], h[2] - f[2])); };
  P.kHs = kAt(0); P.kHsV = (kAt(2e-4) - P.kHs) / 2e-4; /* (the slope at the join itself: the swing must arrive at the same rate) */
  const kU = kAt(P.uKnee), sel = sstep(-2, 2, kU - P.kMid);
  P.kSolve = softMax(P.kMid, kU, 2); P.kSolveV = sel * (kU - kAt(P.uKnee - 2e-4)) / 2e-4;
  P.dMin = legLen(sh, lerp(st.knee, g.kneeMin, act)); /* standing: the rest knee (the guard's softening fades with act, so it never moves a foot) */
  return P;
}
/* 0 to 1 over 0..1 with zero slope at both ends, its slope rising over the first share a and falling over the last, steady between: the
   swing's way forward in a fast run, whose feet would otherwise peak at 1.5 times their mean speed (past 11 m/s, in a 6 m/s sprint); this
   peaks at 1 / (1 - a) times it */
function evenStep(w, a) {
  const I = x => { if (x >= a) return x - a / 2; const t = x / a; return a * (t * t * t - t * t * t * t / 2); }; /* (the area under a smoothstep that rises over a) */
  return w <= 0.5 ? I(w) / (1 - a) : 1 - I(1 - w) / (1 - a);
}
/* the arch of a swing: 0 at both ends with zero slope, 1 at its top, 2 / (2 + q) of the way */
function arch(w, q) { const t = 2 / (2 + q), n = t * t * Math.pow(1 - t, q); return w * w * Math.pow(1 - w, q) / n; }
/* the end of a swing: the heel still a little above the floor nine tenths of the way, settling onto it with zero speed */
const landing = w => Math.pow(w, 16) * (1 - w) * (1 - w) / 0.00187532; /* (late and steep: a heel that sinks slowly would skim the floor for its last 2 cm) */

/* the shares of the swing over which the leg hands over from the floor to its knee curve, and back at the landing */
const SW_IN = 0.25, SW_OUT = 0.06, AIR_LET = 0.05;

/* one foot at one moment as its stance has it, with the hips on their curve (before any drop): its pitch (deg) and the knee whose leg
   is exactly as long as the hip to that ankle (unsoftened: the swing's leg starts that long, and legIK softens it as it did the stance's); the swing's own pitch rule there (base); its share of the cycle and the duty then (u, duty); the gait's highest heel rise (rise,
   deg); and need: how far the hips would
   have to come down for the leg to reach it with the knee bent kneeHold (the guard's drop for this leg alone; 0 or less when it reaches).
   main.js reads it over a step's late stance to find its toe-off, and at the toe-off (and just before and after) to fix what the swing
   starts from. place: the flat placement [x, z, yaw] in the person's space at that moment */
export function footStance(kind, phase, speed, sh, rest, side, place) {
  const P = params(kind, speed, sh, rest || {}), ul = frac(phase / TAU), u = side > 0 ? ul : frac(phase / TAU - 0.5);
  const hip = hipAt(P, sh, ul, side), alpha = stancePitch(P, sh, u, place, hip), A = rolled(sh, place[0], place[1], place[2], alpha);
  const D = legLen(sh, lerp(P.st.knee - 0.3, P.g.kneeHold, P.act)), dx = hip[0] - A[0], dz = hip[2] - A[2]; /* (as the guard in gaitPose) */
  return { alpha, knee: kneeOf(sh, Math.hypot(dx, hip[1] - A[1], dz)), base: footCurve(P.keys, P.duty, u)[0] * P.act, u, duty: P.duty, leave: P.g.leave - 0.6 * Math.max(0, Math.abs(place[2]) * R2D - 20) - (place.length > 5 ? 0.9 * Math.max(0, Math.abs(place[5]) * R2D - 20) : 0), /* (a foot the body has turned more than 20 deg from, or one stepping sideways to the way it points (main.js place[5], a heading set by hand), leaves at a lower heel rise: its twisted or slanted leg gives the ankle less pitch, and the toes lifted off while planted) */
    need: hip[1] - A[1] - Math.sqrt(Math.max(0, D * D - dx * dx - dz * dz)) };
}
/* what a swing starts from (as main.js's toe-off records have it): u, the foot's share of the cycle at toe-off (the swing's own share w
   runs from there to the next landing); the foot's pitch a and the leg's knee k then, and, per unit of w, how fast they were changing
   (aw, kw); c0 and cw: the pitch and its rate less the swing's own pitch rule's (the swing's pitch eases from one into the other). On the
   spot the speed never changes, so the same steady gait's toe-off serves (rates per u at the same speed) */
function treadToeOff(P, sh, side, at) {
  const e = 2e-4, ofs = side > 0 ? 0 : 0.5, duty = P.duty, sp = 1 - duty, act = P.act;
  const st = (u, pl) => { const h = hipAt(P, sh, frac(u + ofs), side), a = stancePitch(P, sh, u, pl, h), A = rolled(sh, pl[0], pl[1], pl[2], a); return [a, kneeOf(sh, Math.hypot(h[0] - A[0], h[1] - A[1], h[2] - A[2]))]; };
  const back = [at[0] + Math.sin(at[2]) * e * P.stride, at[1] + Math.cos(at[2]) * e * P.stride, at[2]];
  const [a, k] = st(duty, at), [ab, kb] = st(duty - e, back), [dk, dkV] = footCurve(P.keys, duty, duty + 1e-6);
  const aw = (a - ab) / e * sp;
  return { u: duty, a, k, aw, kw: (k - kb) / e * sp, c0: a - dk * act, cw: aw - dkV * act * sp };
}

/* where each foot is in the person's space, if main.js did not say (on the spot: a straight line at a steady pace). Flat placements
   [x, z, yaw]: a the stance it is in (or just left), now; at the same placement as it was at toe-off; b the next landing, now */
function treadFeet(P, u, side) {
  const x = side * P.xf, a = [x, P.reach - u * P.stride, 0];
  return u < P.duty ? { a } : { a, at: [x, P.reach - P.duty * P.stride, 0], b: [x, P.reach + (1 - u) * P.stride, 0] };
}

/* a leg's twist, the short way round and softly kept within TW_MAX: legIK's hip comes apart at a quarter turn (the thigh's own sideways
   axis lines up with the hip's), and no leg turns so far. Exactly itself up to TW_SAFE, then easing toward TW_MAX (matching in value,
   slope and bend at TW_SAFE); a planted foot hardly asks for more (main.js lifts a foot the body has turned 60 degrees away from); a foot
   in the air between two headings far apart (a hairpin) can */
const TW_MAX = 75 * D2R, TW_SAFE = 45 * D2R, TW_FIX = 20 * D2R;
function twistCap(x) { x -= TAU * Math.round(x / TAU); const a = Math.abs(x); return a <= TW_SAFE ? x : Math.sign(x) * (TW_SAFE + (TW_MAX - TW_SAFE) * Math.tanh((a - TW_SAFE) / (TW_MAX - TW_SAFE))); }
/* the legs from what gaitPose worked out: the pelvis (pv), the body's place, act, and for each leg the ankle's target T, the foot's
   pitch and heading, whether it is planted (down) and how much of the planted foot's twist refinement applies (keep). Fills pose (hips,
   knees, ankles, rise) and info (planted, stretch) */
/* an ankle target worked out as a walk straight ahead, turned back by rel about its hip's line (see solveLegs) */
function turnBack(T, side, rel, sh) { const c = Math.cos(rel), s = Math.sin(rel), px = side * sh.hipX, x = T[0] - px, z = T[2]; return [px + x * c + z * s, T[1], -x * s + z * c]; }
function solveLegs(sh, R, pose, info) {
  const pv = R.pv, [bx, by, bz] = R.body, act = R.act;
  const Rp = rotXYZ(pv.pitch * D2R, pv.yaw * D2R, pv.roll * D2R);
  const Rpm = rotXYZ(pv.pitch * D2R, -pv.yaw * D2R, -pv.roll * D2R); /* mirrored, for the right leg */
  for (const [side, name] of [[1, 'l'], [-1, 'r']]) {
    const { fyaw, alpha, down, keep } = R.legs[name];
    let T = R.legs[name].T;
    /* steps that go another way than the body faces (main.js gaitFeet: rel) were worked out as a walk straight ahead: each ankle turned
       back by rel about its own hip's line, as main.js turned the placements (so a planted foot is where it was put) */
    if (R.rel) T = turnBack(T, side, R.rel, sh);
    /* into the pelvis's space, from this hip joint; the right leg is solved as a mirrored left one */
    const q = tmul(Rp, [T[0] - bx, T[1] - by, T[2] - bz]);
    const v = [side * (q[0] - side * sh.hipX), q[1] - sh.hipY, q[2]];
    /* the leg's twist: what turns the foot to its heading (a planted foot keeps the heading it landed with); a twist about the thigh
       is not quite a turn of the foot when the leg slants, so for a planted foot it is refined (a few rounds; usually one) */
    const Rs_ = side > 0 ? Rp : Rpm, head = side * fyaw, tw0 = twistCap(side * (fyaw - pv.yaw * D2R));
    let tw = tw0, s = legIK(sh, v, tw, Rs_, alpha * D2R, act, head);
    const kp = keep * (1 - sstep(35 * D2R, TW_SAFE, Math.abs(tw0))); /* (not for a leg turned far: there the rounds need not settle) */
    if (kp > 0) { /* (planted; in the air the refinement fades out early in the swing and back in over its last fifth) */
      for (let it = 0; it < 4; it++) { let e = head - s.yaw; e -= TAU * Math.round(e / TAU); if (Math.abs(e) < 1e-5) break; tw += e; s = legIK(sh, v, tw, Rs_, alpha * D2R, act, head); }
      let d = tw - tw0; d -= TAU * Math.round(d / TAU); /* (the refined twist as the turn nearest the plain one: one a whole turn round is the same leg, but not when only part of it applies) */
      const dc = TW_FIX * Math.tanh(d / TW_FIX); /* (a refinement is a few degrees; one that would turn the leg further than TW_FIX is not trusted that far: a steep foot on a slanted leg mid-turn asked for 40) */
      if (kp < 1 || dc !== d) { tw = tw0 + dc * kp; s = legIK(sh, v, tw, Rs_, alpha * D2R, act, head); }
    }
    if (Math.abs(tw) > TW_SAFE) { const tc = twistCap(tw); if (tc !== tw) { tw = tc; s = legIK(sh, v, tw, Rs_, alpha * D2R, act, head); } }
    const hip = s.p * R2D, knee = s.k * R2D, ank = s.a * R2D;
    pose[name + 'Hip'] = [hip, s.b * R2D, tw * R2D]; pose[name + 'Knee'] = knee; pose[name + 'Ank'] = hip - knee - ank;
    info.planted[name] = down > 0.5 && act > 0.05; info.stretch[name] = s.stretch;
    const ca = Math.cos(alpha * D2R), sa = Math.sin(alpha * D2R); /* how high this foot's heel and toes are */
    pose.rise = Math.min(pose.rise, T[1] - sh.ankleH * ca + Math.min(sh.heelZ * sa, sh.toeZ * sa));
  }
}

/* the pose. kind 'walk' | 'run' (or a number between, 0 walk to 1 run); phase radians; speed m/s (the person's own size); sh from shapeOf; o: { rest (the standing pose to fade
   into, full pose values), feet: { l: {a, at, b}, r } (placements from main.js, optional) }. Returns { pose, info } */
export function gaitPose(kind, phase, speed, sh, o = {}) {
  const rest = o.rest || {}, P = params(kind, speed, sh, rest), g = P.g, act = P.act, duty = P.duty;
  const ul = frac(phase / TAU), ur = frac(phase / TAU - 0.5), steer = !!(o.feet && o.feet.rel); /* (steer: the steps go another way than the body faces, main.js gaitFeet) */
  /* the pelvis */
  const pv = pelvisAt(P, ul), bx = pv.x, bz = 0;
  let by = heightAt(P, ul);
  const Rp = rotXYZ(pv.pitch * D2R, pv.yaw * D2R, pv.roll * D2R);
  const pose = { flat: 1, gait: 1, body: [bx, by, bz], pelvis: [pv.pitch, pv.yaw, pv.roll], rise: Infinity };
  const info = { act, stride: P.stride, duty, planted: {}, u: { l: ul, r: ur }, stretch: {} };
  /* where one leg's ankle goes (and the foot's pitch and heading), with the hips dy higher than their curve */
  const target = (side, u, name, dy, pa) => { /* (pa: a planted foot's pitch, when already settled) */
    /* (main.js decides each step's toe-off from the path: a foot it gives a toe-off to is in the air; on the spot, by the duty) */
    const f = (o.feet && o.feet[name]) || treadFeet(P, u, side), down = o.feet && o.feet[name] ? !f.to : u < duty;
    const hj = hipAt(P, sh, ul, side); hj[1] += dy;
    let T, fyaw, alpha, ryaw;
    if (down) {
      fyaw = f.a[2]; ryaw = steer ? f.a[3] : fyaw; alpha = pa != null ? pa : stancePitch(P, sh, u, f.a, hj);
      T = rolled(sh, f.a[0], f.a[1], fyaw, alpha);
    } else {
      /* the step's toe-off as it was (f.to, fixed at that moment: main.js works it out from the path's table), or, on the spot, the toe-off
         of this same steady gait; the swing's share w runs from that toe-off (sp: u per unit of w) to the next landing */
      const to = f.to || treadToeOff(P, sh, side, f.at || f.a), sp = 1 - to.u;
      const w = clamp((u - to.u) / sp, 0, 1), w2 = w * w, w3 = w2 * w;
      const aTo = to.a;
      const [aHs, dHs] = footCurve(P.keys, duty, 0);
      const A0 = rolled(sh, f.a[0], f.a[1], f.a[2], aTo), A1 = rolled(sh, f.b[0], f.b[1], f.b[2], aHs * act);
      const s0 = rolledSlope(sh, f.a[2], aTo), s1 = rolledSlope(sh, f.b[2], aHs * act), k0 = to.aw * D2R, k1 = dHs * act * D2R * sp; /* (the ankle leaves the floor as fast as the turning foot moved it) */
      const gap = Math.hypot(A1[0] - A0[0], A1[2] - A0[2]), reachF = sstep(0, 1, gap / (0.5 * P.stride + 1e-6)); /* (smooth: the stride shrinks as they slow) */
      /* the ankle's path at a share ww of the swing, and (bump) the heel's late descent in it: the arch (a step with ground to cover lifts
         the foot even after the gait has faded), and the heel coming down onto the floor from above */
      const pathAt = ww => { const v2 = ww * ww, v3 = v2 * ww, h10 = v3 - 2 * v2 + ww, h11 = v3 - v2, h01 = lerp(-2 * v3 + 3 * v2, evenStep(ww, 0.15), P.even), h00 = 1 - h01;
        const bump = reachF * P.land * landing(ww), lift = reachF * P.lift * (act + (1 - act) * 0.5 * sstep(0, 0.1 * P.k, gap)) * arch(ww, g.liftQ) + bump;
        return { p: [0, 1, 2].map(j => h00 * A0[j] + h10 * s0[j] * k0 + h01 * A1[j] + h11 * s1[j] * k1 + (j === 1 ? lift : 0)), bump }; };
      /* the knee at ww: up from toe-off to its top, then open to the knee the landing needs; the leg points along the path. The knee the
         landing will have: the hips as they will be then (as planned) over the landing spot, moved back by the ground still to cover
         before it (at a stride a cycle), so the leg arrives about as long as the landing needs; the last share of the swing then hands it
         over to the exact leg (below). Never so straight that the leg is in legIK's softening, where a millimetre of reach is degrees of
         knee (a hard start swung it 14 degrees in 20 ms) */
      const hL = hipAt(P, sh, side > 0 ? 0 : 0.5, side); hL[1] += dy;
      const kHsV = P.kHsV; /* (the rate it bends at as the heel lands, per unit of u, in the steady gait) */
      const wp = g.knee.peakAt, wm = g.knee.minAt, sHs = softMax(0, kHsV, 20) * sp * (1 - wm), kPk = softMax(P.kPeak, to.k + 2, 4);
      const kneeAt_ = ww => {
        const aL = rolled(sh, f.b[0], f.b[1] - (1 - ww) * sp * P.stride, f.b[2], aHs * act);
        const kp = kneeAt(sh, Math.hypot(hL[0] - aL[0], hL[1] - aL[1], hL[2] - aL[2]), act), kHs = kp + hinge(lerp(P.st.knee, 10, act) - kp, 3 * act); /* (exact from 13 degrees up) */
        const kMin = softMax(kHs - sHs / 3, softMin(kHs, 8, 2), 2);
        return { kn: ww < wp ? herm(to.k, to.kw * wp, kPk, 0, ww / wp) : ww < wm ? herm(kPk, 0, kMin, 0, (ww - wp) / (wm - wp)) : herm(kMin, 0, kHs, sHs, (ww - wm) / (1 - wm)), kHs, kMin };
      };
      const { p: path, bump } = pathAt(w), { kn } = kneeAt_(w);
      const dir = [path[0] - hj[0], path[1] - hj[1], path[2] - hj[2]], dl = Math.hypot(...dir) || 1e-6;
      const clr = g.clear * P.k * act * sstep(0, 0.12, w) * (1 - sstep(0.75, 1, w)); /* toe clearance: none at either end, full in between */
      let L = legLen(sh, kn);
      /* at both ends the ankle is exactly on the path (the leg as long as the hip to the path), handing over to the knee's curve with no
         change of speed: the leg leaves the floor just as the stance had it moving, and lands where and as fast as the next stance starts.
         Toward the landing the leg goes to the hip's distance from the path without the heel's late descent (a walk's and a slow run's knee
         runs under that descent) or with it (a run from 3 m/s rides it: without, the path lies beyond its reach), mixed between: the two meet
         at the landing in value and in rate, so the leg lands exactly, and each is close to what the knee's curve already gives, so the
         hand-over hardly moves it */
      const lk = 1 - P.run * sstep(1.5, 3, P.v);
      const dlo = Math.hypot(dir[0], dir[1] - bump * lk, dir[2]);
      /* (and from toe-off, the drop of the hips, if any: the knee's curve starts from the leg the stance had before the hips came down,
         so the leg starts as long as the stance had it after, fading out over the first SW_IN of the swing: exact at toe-off in value and
         in rate, and nothing else of the path's) */
      L += (dl - Math.min(Math.hypot(dir[0], dir[1] + dy, dir[2]), sh.thigh + sh.shin)) * (1 - sstep(0, SW_IN, w)); /* (the record's knee is straight at most: a leg that could not reach without the drop starts from its full length) */
      if (dir[1] < -1e-6) { /* never so long that the ankle sinks below the arch (less 1 cm) or the floor's clearance: a knee that opens early stops there (after the toe-off correction above, which can lengthen the leg) */
        const yMin = softMin(path[1] - 0.01 * P.k, sh.ankleH + clr + 0.01 * P.k * act, 0.01 * P.k), cap = (hj[1] - yMin) * dl / -dir[1], sp = 0.003 * P.k, x = (L - cap) / sp;
        L -= sp * (x > 30 ? x : Math.log1p(Math.exp(x))) * sstep(0, 0.05, w) * (1 - sstep(0.85, 1, w)); /* (not at the ends, where the leg reaches the floor exactly) */
      }
      L = lerp(L, dlo, sstep(1 - SW_OUT - 0.2 * (1 - act), 1, w)); /* (longer as the gait fades: a near-straight leg turns millimetres into degrees) */
      T = dir.map((c, j) => hj[j] + c * L / dl);
      /* the foot's heading in the air (against the body's): from the placement it left to the one it will land on, each weighing less as
         the body turns away from it (fading from 90 to 178 degrees off, none beyond: a placement behind the body is no guide for a foot in the air; a narrower fade let the foot whip round at a hold, task-1-review-4.md) and the
         rest going to straight ahead. So a placement's heading crossing a half turn as the body turns round (a hold, a hairpin, there and
         back) never shows; at toe-off and at the landing the foot is near its placement, so the joins are as they were */
      { const g = x => 1 - sstep(90 * D2R, 178 * D2R, Math.abs(x)), sw = sstep(0, 1, w), ga = (1 - sw) * g(f.a[2]), gb = sw * g(f.b[2]); fyaw = ga * f.a[2] + gb * f.b[2];
        ryaw = steer ? ga * f.a[3] + gb * f.b[3] + (1 - ga - gb) * o.feet.straight : fyaw; } /* (its real heading, when the steps go another way than the body faces: from each placement's by the same weights, the rest from a foot pointing the way they go) */
      /* the foot's pitch: from toe-off as it was, turning as fast as it was (so the toes leave the floor without sliding), into the keys */
      /* (from the toe-off's pitch, carried on at its rate and easing off, into the swing's own keys by wc: a blend, not a sum, or the keys'
         toes-down dip after toe-off came on top of the toe-off's own and drove the toes into the floor) */
      const wc = 0.4, cont = aTo + (w < wc ? to.aw * w * (1 - w / wc) * (1 - w / wc) : 0);
      alpha = lerp(cont, footCurve(P.keys, duty, u)[0] * act, sstep(0, wc, w));
      alpha = lerp(alpha, alpha + hinge(-66 - alpha, 4), sstep(0, 0.06, w)); /* never past 66 deg toes-down in the air (a real foot stops near 60 to 70; further, a knee turned in by the twist cannot follow) */
      /* the toes clear the floor: tip them up if the ankle is low (toe height = ankle y + toeZ sin a - ankleH cos a) */
      /* (the clearance asked of the toes and the heel is never more than the ankle has room for above a standing ankle: lower, the two
         pulls fought, and the heel's drove the toes 3 cm into the floor; with no room the foot goes flat along the floor) */
      const clrE = softMin(clr, T[1] - sh.ankleH, 0.003 * P.k * act + 1e-6);
      const Rt = Math.hypot(sh.toeZ, sh.ankleH), q = (clrE - T[1]) / Rt;
      const sw3 = 3 * act; /* (no softening at rest, where the feet stand flat and exactly) */
      const wOut = 1 - sstep(0.9, 1, w);
      /* (the pull takes hold over sw3 degrees, starting that far before the toes reach their mark; at toe-off, where they are on it exactly,
         it starts at the mark instead, so there is no pull at all there and it acts from the first moment of the swing, moving to its
         usual start over the first tenth of the swing) */
      const tx = Math.atan2(sh.ankleH, sh.toeZ) * R2D + Math.asin(clamp(q, -1, 1)) * R2D - alpha;
      alpha += hinge(tx - sw3 * (1 - sstep(0, 0.1, w)), sw3);
      /* and the heel: heel height = ankle y + heelZ sin a - ankleH cos a, which falls as the toes go up */
      const Rh = Math.hypot(sh.heelZ, sh.ankleH), qh = (T[1] - softMin(clrE, 0.5 * T[1], 0.005 * P.k)) / Rh; /* (softly: a corner where the two cross showed in a slow run's foot) */
      alpha = lerp(alpha, alpha - hinge(alpha - (Math.atan2(-sh.heelZ, sh.ankleH) - Math.acos(clamp(qh, -1, 1))) * R2D, sw3), wOut);
      return { T, fyaw, ryaw, alpha, down, hj, f, w };
    }
    return { T, fyaw, ryaw, alpha, down, hj, f, w: -1 };
  };
  /* the pelvis is kept low enough for both legs to reach their ankles with the knee bent at least kneeHold: on the first step, when
     stopping mid-stride, or speeding up and slowing down; walking and running steadily it never comes into play */
  const dw = 0.003 * P.k * Math.max(act, 0.01), drops = [], pitch = {}; /* (sharp at rest, where the margin is a fraction of a millimetre) */
  for (const [side, u, name] of [[1, ul, 'l'], [-1, ur, 'r']]) {
    const { T, hj, down, f, w, alpha } = target(side, u, name, 0), D = legLen(sh, lerp(P.st.knee - 0.3, g.kneeHold, act)), up = hj[1] - by; /* (at rest a leg 0.3 deg straighter than standing: a person standing is just inside the limit, not on it, so the guard never stirs) */
    const reach = (p, r) => { const dx = hj[0] - p[0], dz = hj[2] - p[2]; return p[1] + Math.sqrt(Math.max(0, r * r - dx * dx - dz * dz)) - up; };
    /* every leg by the same rule, from its ankle: a planted foot's as the stance has it (flat, or with the heel up as far as it rises; that
       pitch is kept once the pelvis drops, or the heel would come down and the knee lock); a foot in the air from its ankle on the swing,
       which leaves and meets the floor exactly where and as fast as the stance has it, so the limit is as smooth across toe-off and
       landing as within either. In the air the leg is let off, by up to AIR_LET, in from toe-off and back out toward the landing (a run's
       leg reaches nearly straight late in its swing, and must not pull the hips down for it); smoothly, so at both ends the limit is the
       stance's own */
    let lim = reach(steer ? turnBack(T, side, o.feet.rel, sh) : T, D); /* (steered: the leg as it will be, turned back) */
    if (down) pitch[name] = alpha; else lim += AIR_LET * P.k * act * sstep(0, 0.3, w) * (1 - sstep(0.85, 1, w));
    drops.push(hinge(by - lim, dw));
  }
  /* the greater of the two, smoothly: exact when one leg is not in play, 6% more than either when both ask for the same (a soft minimum
     of the limits would sink a person standing on two equal legs by half its width) */
  const drop = Math.pow(Math.pow(drops[0], 12) + Math.pow(drops[1], 12), 1 / 12);
  by -= drop; pose.body[1] = by;
  /* what the legs are solved from */
  const legs = { pv, body: [bx, by, bz], act, legs: {}, rel: steer ? o.feet.rel : 0 };
  for (const [side, u, name] of [[1, ul, 'l'], [-1, ur, 'r']]) {
    const { T, ryaw, alpha, down, w } = target(side, u, name, -drop, pitch[name]);
    legs.legs[name] = { T, fyaw: ryaw, alpha, down: down ? 1 : 0, keep: steer ? 0 : down ? 1 : 1 - sstep(0, 0.12, w) + sstep(0.8, 1, w) }; /* (steered, a leg reaching sideways needs more of it, so it goes and comes back over longer) */ /* (the twist's refinement gone by an eighth of the swing: further on, a foot pitched steeply down with its leg turned in has no well-defined heading, and the refinement could land on another twist) */
  }
  solveLegs(sh, legs, pose, info);
  /* the upper body: chest turned against the pelvis and kept upright against its tilt (only the hips tilt: a chest that tilted with
     them rocked the shoulders and read as dancing), arms swinging opposite the legs, the head kept level */
  const rs = rest.spine || [0, 0, 0], rn = rest.neck || [0, 0, 0];
  const spine = [lerp(rs[0], g.lean, act), lerp(rs[1] || 0, -pv.yaw + g.twist * Math.cos(TAU * ul), act), lerp(rs[2] || 0, -pv.roll, act)];
  const Rs = mul(Rp, rotXYZ(spine[0] * D2R, spine[1] * D2R, spine[2] * D2R));
  const want = rotXYZ(lerp(rs[0] + (rn[0] || 0), g.head, act) * D2R, 0, 0);
  const nk = eulerXYZ(mul(transpose(Rs), want)).map(x => x * R2D);
  pose.spine = spine;
  pose.neck = [lerp(rn[0] || 0, nk[0], act), lerp(rn[1] || 0, nk[1], act), lerp(rn[2] || 0, nk[2], act)];
  const amp = g.arm + g.armV * P.v;
  for (const [name, u] of [['l', ul], ['r', ur]]) {
    const c = Math.cos(TAU * (u - 0.5 - g.armLag)); /* 1 when this arm is furthest forward: the other leg's heel strike */
    const rSh = rest[name + 'Sh'] || [0, 0, 0], rEl = rest[name + 'El'] || [0, 0];
    pose[name + 'Sh'] = [lerp(rSh[0], g.arm0 + amp * c, act), lerp(rSh[1] || 0, g.armOut, act), lerp(rSh[2] || 0, 0, act)];
    pose[name + 'El'] = [lerp(rEl[0], g.el0 + g.el1 * (1 + c) / 2, act), lerp(rEl[1] || 0, 0, act)];
  }
  return { pose, info };
}

/* where a foot lands at this speed, as a flat placement in the person's space at the moment it lands: [x of the left foot, z] */
export function footPlace(kind, speed, sh, rest = {}) { const P = params(kind, speed, sh, rest); return [P.xf, P.reach]; }

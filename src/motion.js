/* Natural motion: the float and the weight of a real camera rig, laid over the picture only (never written into keys).
   Pure and import-free. Every value is a function of shot time and of the clean camera's recent movement (which main.js reads
   from the keys at that time), so a frame always looks the same and exports repeat.
   Float: value noise on an integer lattice with quintic easing, a different seed per axis and layer: no sines, so nothing repeats within a shot.
   Weight and operator lag: the recent accelerations passed through a damped spring. */

export const NATURAL_MAX = 2;

const D2R = Math.PI / 180;

/* a lattice value in -1..1 for the integer i and a seed: a 32-bit multiply-xorshift hash */
function lattice(i, seed) {
  let h = (Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul((seed | 0) + 0x9e3779b9, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return (h / 4294967295) * 2 - 1;
}

/* smooth noise in -1..1; at an integer x it is exactly the lattice value */
export function smoothNoise(x, seed) {
  const i = Math.floor(x), u = x - i, e = u * u * u * (u * (u * 6 - 15) + 10);
  const a = lattice(i, seed), b = lattice(i + 1, seed);
  return a + (b - a) * e;
}

/* ---- float: five layers whose lattice rates double (about 0.35 to 5.5 Hz, under the 12 Hz a 24 fps export can show) ---- */
const RATES = [0.7, 1.4, 2.8, 5.6, 11];
/* The base is what a camera at rest shows: the two slow layers, and next to nothing above about 2 Hz, because in a quiet picture nothing hides
   a tremor (Ali, 2026-11-28: "the jitters are too noticable and distracting, especially when there is not much other movement going on").
   The faster layers come with the work: base + load part is what the first tables gave at load 1, so a camera working hard looks as it did. */
const YAW_BASE = [0.10, 0.07, 0.022, 0.004, 0.002]; /* degrees at slider 1 (a band-limited layer can reach twice its size) */
const YAW_LOAD = [0.02, 0.03, 0.083, 0.086, 0.043]; /* degrees added when the work is 1 */
const SIDE_MM = [5, 3, 1, 0.1, 0.05];               /* sideways, millimetres; up-down is 0.8 of it */
const SIDE_LOAD = [0, 0, 0.5, 0.7, 0.35];           /* millimetres added when the work is 1 */
/* how much of the load's part shows: next to nothing while the load is small (0.06 at 0.2, 0.39 at 0.5), all of it at 1, in step with the load above that */
export const tremor = load => { const L = Math.max(0, +load || 0); return 1.1 * L * L * L / (L * L + 0.1); };
const AXES = { x: [1, 0], y: [0.8, 0], yaw: [1, 1], pitch: [0.8, 1], roll: [0.5, 1] }; /* [share, 1 = angle] */
const SEED = { x: 31, y: 37, yaw: 41, pitch: 43, roll: 47 };
/* plain value noise holds as much power far below its rate as at it, so a faster layer would also swell the slow float when the load
   grows; above the slowest layer each one is taken less its own average half a lattice step either side, which keeps it in its octave */
const layerNoise = (x, seed, i) => i ? smoothNoise(x, seed) - 0.5 * (smoothNoise(x - 0.5, seed) + smoothNoise(x + 0.5, seed)) : smoothNoise(x, seed);

/* metres and radians, to apply in the camera's own space (sideways, up, yaw, pitch, roll); load is the spec's L (0 to 1.6) */
export function floatOffsets(t, amount, load) {
  const out = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0 };
  if (!(amount > 0)) return out;
  const g = tremor(load);
  for (const k in AXES) {
    const [share, ang] = AXES[k];
    let s = 0;
    for (let i = 0; i < 5; i++) {
      const size = ang ? (YAW_BASE[i] + YAW_LOAD[i] * g) * D2R : (SIDE_MM[i] + SIDE_LOAD[i] * g) / 1000;
      s += size * layerNoise(t * RATES[i], SEED[k] * 16 + i, i);
    }
    out[k] = amount * share * s;
  }
  return out;
}

/* ---- the ride: a camera bolted to a vehicle's dashboard (main.js uses it only while the camera sits on the 'dash' spot) ----
   Road shake: small, fast noise on the float's lattice (rates 3, 9 and 17 a second: a faint body bounce under a fine buzz, mostly in the
   tilt and up-down), growing with speed as speed / (speed + RIDE_HALF): about half its full size at 12 m/s, 70% at 30 m/s. Parked
   (speed 0, no change of speed) everything is exactly zero.
   Nod: the body tips forward under braking and back when pulling away, from the forward acceleration (main.js passes it as the body
   feels it, through a spring); the lens dips and rises with it, as the dashboard sits ahead of where the body pitches.
   At a steady 15 m/s: at most about 0.1° of tilt and 6 mm up-down (a pixel or two of buzz); a 10 m/s² stop nods 0.35°. The
   whole stays inside 1.4 cm and 0.55° of the clean dashcam at any speed (the caps at the end only ever trim a very fast, hard stop). */
const RIDE_HALF = 12; /* m/s */
const RIDE_RATES = [3, 9, 17];
const RIDE_SIZE = { x: [0, 4, 3], y: [8, 9, 5], yaw: [0, 0.1, 0.08], pitch: [0.08, 0.28, 0.18], roll: [0.06, 0.18, 0.12] }; /* mm, or degrees for the angles */
const RIDE_ANG = { x: 0, y: 0, yaw: 1, pitch: 1, roll: 1 };
const RIDE_SEED = { x: 53, y: 59, yaw: 61, pitch: 67, roll: 71 };
const RIDE_NOD_PER = 0.035 * D2R, RIDE_NOD_CAP = 0.35 * D2R; /* per m/s² of forward acceleration */
const RIDE_NOD_DROP = 0.65; /* metres the lens moves down (or up) per radian of nod */
const RIDE_ROT_CAP = 0.55 * D2R, RIDE_POS_CAP = 0.014;

/* metres and radians in the camera's own space (sideways, up, yaw, pitch + up, roll); speed in m/s, fwdAcc in m/s² (+ speeding up) */
export function rideOffsets(t, speed, fwdAcc) {
  const out = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0 };
  const v = Math.max(0, +speed || 0), a = +fwdAcc || 0;
  if (v > 0) {
    const g = v / (v + RIDE_HALF);
    for (const k in RIDE_SIZE) {
      let s = 0;
      for (let i = 0; i < RIDE_RATES.length; i++) {
        const size = RIDE_SIZE[k][i]; if (!size) continue;
        /* a faster layer less its half-step average reaches 2 at most, so it is halved: every layer stays within -1..1 of its size */
        s += (RIDE_ANG[k] ? size * D2R : size / 1000) * (i ? 0.5 : 1) * layerNoise(t * RIDE_RATES[i], RIDE_SEED[k] * 16 + i, i);
      }
      out[k] = g * s;
    }
  }
  if (a) { const nod = capped(RIDE_NOD_PER * a, RIDE_NOD_CAP); out.pitch += nod; out.y += nod * RIDE_NOD_DROP; }
  const ang = Math.hypot(out.yaw, out.pitch, out.roll), len = Math.hypot(out.x, out.y);
  if (ang > RIDE_ROT_CAP) { const k = RIDE_ROT_CAP / ang; out.yaw *= k; out.pitch *= k; out.roll *= k; }
  if (len > RIDE_POS_CAP) { const k = RIDE_POS_CAP / len; out.x *= k; out.y *= k; }
  return out;
}

/* ---- the damped spring: h(τ) = e^(−ζωτ) sin(ω_d τ) / ω_d, sampled as h(k dt) dt for k = 0..n-1 (index k is k dt ago) ---- */
export function springKernel(freqHz, damping, dt, n) {
  const w = 2 * Math.PI * freqHz, wd = w * Math.sqrt(1 - damping * damping), out = new Float64Array(Math.max(0, n | 0));
  for (let k = 0; k < out.length; k++) { const tau = k * dt; out[k] = Math.exp(-damping * w * tau) * Math.sin(wd * tau) / wd * dt; }
  return out;
}
const conv = (K, a) => { let s = 0; const n = Math.min(K.length, a.length); for (let k = 0; k < n; k++) s += K[k] * (a[k] || 0); return s; };
const capped = (v, c) => Math.max(-c, Math.min(c, v));

/* ---- weight: the camera answers its own movement like a mass on a soft mount (rotation only) ---- */
const WEIGHT_HZ = 1.6, WEIGHT_DAMP = 0.5;
const AIM_GAIN = 0.10, AIM_CAP = 2.5 * D2R;          /* of the spring's answer to the heading's and the tilt's angular acceleration */
const BANK_PER = 0.25 * D2R, BANK_CAP = 3 * D2R;     /* per m/s² of sideways acceleration */
const NOD_PER = 0.12 * D2R, NOD_CAP = 1.5 * D2R;     /* per m/s² of forward acceleration */

/* radians in the camera's own space: yaw (+ turns left), pitch (+ tips up; the aim's part plus the nod), roll (+ tips the top left);
   also nod, the nod's part of pitch. hist: index 0 is now, index k is k dt ago; yawAcc and pitchAcc in rad/s² (heading and tilt),
   latAcc and fwdAcc in m/s² (along the camera's right and its level forward) */
export function weightOffsets(amount, hist) {
  const out = { yaw: 0, pitch: 0, roll: 0, nod: 0 };
  if (!(amount > 0) || !hist) return out;
  const K = springKernel(WEIGHT_HZ, WEIGHT_DAMP, hist.dt, hist.yawAcc.length), w = 2 * Math.PI * WEIGHT_HZ, unit = w * w; /* unit gain: the spring's answer to a steady input is input / ω² */
  let ay = -AIM_GAIN * amount * conv(K, hist.yawAcc), ap = -AIM_GAIN * amount * conv(K, hist.pitchAcc); /* the picture hangs back, then carries on */
  const am = Math.hypot(ay, ap), ac = AIM_CAP * amount;
  if (am > ac) { ay *= ac / am; ap *= ac / am; }
  out.roll = capped(-BANK_PER * amount * unit * conv(K, hist.latAcc), BANK_CAP * amount); /* the top tips toward the inside of the turn */
  out.nod = capped(NOD_PER * amount * unit * conv(K, hist.fwdAcc), NOD_CAP * amount);     /* braking tips the view down */
  out.yaw = ay; out.pitch = ap + out.nod;
  return out;
}

/* ---- operator lag: where the aim trails a subject that changes speed or direction ---- */
const LAG_HZ = 4 / (2 * Math.PI), LAG_DAMP = 0.55, LAG_CAP = 1.5; /* ω = 4 (0.64 Hz); metres */

/* metres in world space to add to the aim point (opposite the subject's recent acceleration). hist.acc: [x, y, z] m/s², index 0 now, k is k dt ago */
export function lagOffset(amount, hist) {
  if (!(amount > 0) || !hist || !hist.acc || !hist.acc.length) return [0, 0, 0];
  const K = springKernel(LAG_HZ, LAG_DAMP, hist.dt, hist.acc.length), e = [0, 0, 0];
  for (let k = 0; k < K.length; k++) { const a = hist.acc[k]; if (a) for (let j = 0; j < 3; j++) e[j] += K[k] * (a[j] || 0); }
  const m = Math.hypot(e[0], e[1], e[2]) * amount, c = LAG_CAP * amount, s = m > c ? c / m : 1;
  return e.map(v => -v * amount * s);
}

/* Natural motion: the faint tremor and drift of a real camera rig, laid over the picture only (never written into keys).
   Pure and import-free. Every value is a function of shot time alone, so a frame always looks the same and exports repeat.
   Value noise on an integer lattice with quintic easing, a different seed per axis and layer: no sines, so nothing repeats within a shot. */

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

/* one layer: a base frequency plus half as much at a second one */
const layer = (t, f1, f2, seed) => smoothNoise(t * f1, seed) + 0.5 * smoothNoise(t * f2, seed + 100);

/* at amount 1: drift (0.35 Hz and 0.9 Hz) and micro-jitter (7 Hz and 9 Hz, kept under 9 Hz so it survives a 24 frames a second export) */
const DRIFT = { x: 0.006, y: 0.005, yaw: 0.18 * D2R, pitch: 0.14 * D2R, roll: 0.10 * D2R };
const JITTER = { x: 0.0015, y: 0.0015, yaw: 0.045 * D2R, pitch: 0.040 * D2R, roll: 0.030 * D2R };
const SEED = { x: 11, y: 12, yaw: 13, pitch: 14, roll: 15 };

/* how much of the tremor the camera's own movement asks for: speed in m/s, accel in m/s², turn in degrees a second */
const loadOf = m => 0.25 + 0.75 * Math.min(1, m.speed / 15) + 0.5 * Math.min(1, m.accel / 8) + 0.35 * Math.min(1, m.turn / 90);

/* metres and radians, to apply in the camera's own space (sideways, up, yaw, pitch, roll) */
export function naturalOffsets(t, amount, m) {
  if (!(amount > 0)) return { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0 };
  const g = loadOf(m), out = {};
  for (const k of ['x', 'y', 'yaw', 'pitch', 'roll']) {
    out[k] = amount * (DRIFT[k] * layer(t, 0.35, 0.9, SEED[k]) + JITTER[k] * g * layer(t, 7, 9, SEED[k] + 20));
  }
  return out;
}

/* The editor and top views follow the shot camera during play: pure maths, no imports (main.js measures the icon and moves the view).
   The picture is measured in half-pictures: -1..1 from the middle to each edge. While the icon is inside `inner` the view stays still;
   past it the view glides after the icon, firmer the deeper the icon goes towards `outer`, the firm limit it never passes.
   inner, outer       the still middle and the firm limit, in half-pictures
   soft, stiff        the glide's smooth time (seconds) just past the inner limit, and the shortest it gets near the outer limit
   grip               seconds for the firmness to build up after play starts, a release, a loop in the top view or a view change
   coast              how fast leftover speed fades once the icon is back in the middle (seconds)
   nearIn, nearOut    metres: closer than nearIn the view starts backing away; nearOut is the firm limit
   farIn, farOut      multiples of the starting distance (main.js measures it as depth0): past farIn the view starts to move forward after a
                      camera driving away, farOut is the firm limit
   floor              metres above y = 0: following never takes the view lower than this (a view already lower is never lifted)
   levelIn, levelOut  degrees of pitch: backing away and moving forward go level (the view keeps its height, like a drone) while the view
                      looks down (or up) by levelIn or less, along the view's own line of sight from levelOut on, and blend between
   fetchShare,        a camera that got behind the view counts as fetched back once it is within this share of the starting distance (the
   fetched            swoop back visibly ends there; the depth axis then coasts out the rest), and never closer than `fetched` metres (the
                      spring stops a hair short of the distance, under `rest`, so that must be clearly more than that)
   rest               speeds and distances below this count as stopped
   settleMax          the longest the view may keep gliding after play stops (seconds)
   ease               seconds for the pull to build up from nothing after a fresh start (the same moments the grip restarts), so
                      even a camera far outside the picture is fetched with a gentle start
   jump               the smooth time (seconds) of the glide that pays a jump of the camera (a loop, Play again): see payStep */
export const FOLLOW = { inner: 0.55, outer: 0.9, soft: 0.35, stiff: 0.03, grip: 0.5, coast: 0.12, nearIn: 3, nearOut: 1, farIn: 1.6, farOut: 2.6, floor: 0.3, levelIn: 45, levelOut: 65, fetchShare: 0.05, fetched: 1e-3, rest: 1e-4, settleMax: 3, ease: 0.3, jump: 0.35 };

/* the pull after a fresh start: 0 -> 1 over FOLLOW.ease seconds, smoothstep shaped (no sudden start, no sudden end) */
export function easeIn(t) { const r = Math.min(1, Math.max(0, t / FOLLOW.ease)); return r * r * (3 - 2 * r); }

/* how far past the inner limit, signed; 0 inside. x and the limits are in half-pictures (-1..1) */
export function excess(x, inner = FOLLOW.inner) {
  return x > inner ? x - inner : x < -inner ? x + inner : 0;
}

/* one eased step for one axis. e: signed excess still to close; vel: view speed on this axis (units/s);
   u: 0..1 how deep in the band (|e| / (outer - inner), clamped); grip: 0..1; pull: 0..1 (optional, default 1), easeIn() after a
   fresh start. Returns { shift, vel }.
   A critically damped spring ("SmoothDamp") whose time shortens as the icon goes deeper into the band. With nothing to close,
   the leftover speed coasts to rest. `pull` scales only the distance the spring aims to close (its target), never its time or
   its damping, so the spring stays critically damped while the pull builds: it gives no overshoot and no wobble, it just starts
   from aiming at nothing (which brakes any kept speed) and smoothly aims at the whole excess. */
export function springStep(e, vel, u, grip, dt, pull = 1) {
  if (e === 0) {
    vel *= Math.exp(-dt / FOLLOW.coast);
    if (Math.abs(vel) < FOLLOW.rest) return { shift: 0, vel: 0 };
    return { shift: vel * dt, vel };
  }
  const st = FOLLOW.soft + (Math.max(FOLLOW.stiff, FOLLOW.soft * (1 - u) * (1 - u)) - FOLLOW.soft) * grip; // smooth time
  const w = 2 / st, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), aim = e * pull;
  const temp = (vel - w * aim) * dt; // the position error is -aim
  const newVel = (vel - w * temp) * k;
  const shift = aim - (aim - temp) * k; // how far the view moves this step, the same sign as e when closing
  return { shift, vel: newVel };
}

/* The direction of a depth move (backing away or moving forward) for a view pitched `pitch` degrees below level (above: negative). It is
   the view's line of sight flattened onto the floor (level) up to levelIn degrees, the line of sight itself from levelOut, and the
   normalised blend between (smoothstep). It is scaled so the icon's depth along the line of sight changes by exactly the metres asked.
   In the view's own space (x right, y up, z back) a move of `back` metres of depth is (0, up x back, back). Returns { up, rise }: up, the
   view's own y per metre of depth (the icon moves the other way in the picture); rise, the world height per metre of depth (0 when level) */
export function levelMove(pitch) {
  const r = Math.min(1, Math.max(0, (Math.abs(pitch) - FOLLOW.levelIn) / (FOLLOW.levelOut - FOLLOW.levelIn))), f = r * r * (3 - 2 * r);
  const p = pitch * Math.PI / 180, s = Math.sin(p), c = Math.cos(p);
  const dz = (1 - f) * c + f, up = -(1 - f) * s / dz; /* the blend of (0, -sin, cos) (level, backwards) and (0, 0, 1) (the line of sight); its dot with the line of sight is never below 0.7 */
  return { up, rise: up * c + s };
}

/* ---- the jump debt. When the camera jumps (the shot loops, or Play starts again where following left the view), the editor view owes the way
   back to the framing the lap started with (main.js followJump; without one, the camera's own jump). main.js runs every step of following on the view as it will be once the debt is paid (the real view moved by `owe`), and pays
   the debt off with one straight, eased glide: the real view keeps whatever speed it had, speeds up gently and ends exactly there.
   A debt d: owe, the part still unpaid (metres, world x y z); vel, how fast owe changes (m/s); from, where the glide aimed when the last jump
   came; t, seconds since that jump; end, the part that is left unpaid (0 unless a settle has too little time, see payLand) ---- */
export const payNone = () => ({ owe: [0, 0, 0], vel: [0, 0, 0], from: [0, 0, 0], end: [0, 0, 0], t: 0 });
export const payOwed = d => d.owe.some(v => v !== 0) || d.vel.some(v => v !== 0);
/* where the glide aims now, per axis: from the debt at the last jump to `end`, smoothstep shaped over FOLLOW.ease (easeIn), so it starts by
   aiming at no more than the debt itself: no kick */
const payGoal = (d, i) => d.end[i] + (d.from[i] - d.end[i]) * (1 - easeIn(d.t));
/* a jump J (world metres): it adds to the debt, and the aim moves by the same J and eases in again, so a jump in mid-glide bends the glide
   instead of kicking it */
export function payJump(d, J) {
  const g = [0, 1, 2].map(i => payGoal(d, i));
  return { owe: d.owe.map((v, i) => v + J[i]), vel: d.vel.slice(), from: g.map((v, i) => v + J[i]), end: d.end.slice(), t: 0 };
}
/* one step: per axis the same critically damped spring as springStep (smooth time FOLLOW.jump) takes owe towards the aim. Returns { d, left }:
   left, how far the real view stays from the paid one after this step (owe; at the end, once owe is within FOLLOW.rest of `end` and at rest:
   `end`, normally 0, and d is then payNone()) */
export function payStep(d, dt) {
  if (!payOwed(d) || !(dt > 0)) return { d, left: d.owe.slice() };
  const n = { owe: [0, 0, 0], vel: [0, 0, 0], from: d.from.slice(), end: d.end.slice(), t: d.t + dt };
  const w = 2 / FOLLOW.jump, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  for (let i = 0; i < 3; i++) {
    const g = payGoal(n, i), ch = d.owe[i] - g, temp = (d.vel[i] + w * ch) * dt; /* ch: how far owe is from the aim */
    n.vel[i] = (d.vel[i] - w * temp) * k; n.owe[i] = g + (ch + temp) * k;
  }
  if (n.t >= FOLLOW.ease && n.owe.every((v, i) => Math.abs(v - n.end[i]) < FOLLOW.rest) && n.vel.every(v => Math.abs(v) < FOLLOW.rest)) return { d: payNone(), left: n.end.slice() };
  return { d: n, left: n.owe.slice() };
}
/* seconds the debt needs to be paid, stepped 60 times a second (Infinity past max) */
export function payNeed(d, max) {
  let s = 0;
  for (; payOwed(d); s += 1 / 60) { if (s > max) return Infinity; d = payStep(d, 1 / 60).d; }
  return s;
}
/* after play stops the glide has `left` seconds to end at rest. Returns the `end` to aim for: d.end when there is time, otherwise the nearest one
   to it that still ends in time, on the way to where the glide would stop from its present speed (1.2 x vel / w, as tiltLand: it never turns back) */
export function payLand(d, left) {
  if (payNeed(d, left) <= left) return d.end;
  const stop = d.owe.map((v, i) => v + d.vel[i] * 1.2 * FOLLOW.jump / 2), at = s => d.end.map((v, i) => v + (stop[i] - v) * s);
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (payNeed({ ...d, end: at(m) }, left) <= left) hi = m; else lo = m; }
  return at(hi);
}

/* The camera preview covers the bottom right corner of the picture, and the icon must never go behind it. A soft zone reaches
   hard + soft outside the preview's edge (the view starts to slide the icon out of it); the firm limit is hard outside the edge.
   hard, soft         half-pictures */
export const CORNER = { hard: 0.06, soft: 0.25 };

/* The preview covers x > x0 and y < y1 (half-pictures, +y up). Returns the signed excess { ex, ey } that pushes the icon out of
   the corner by the nearer way (left: ex > 0, the view must go right; or up: ey < 0, the view must go down), and u, 0..1, how
   deep into the soft zone the icon is. Both 0 when it is clear of the zone. */
export function cornerExcess(nx, ny, x0, y1) {
  const reach = CORNER.hard + CORNER.soft, dx = nx - (x0 - reach), dy = y1 + reach - ny; /* how far into the zone, going right and going down */
  if (!(dx > 0 && dy > 0)) return { ex: 0, ey: 0, u: 0 };
  const left = dx <= dy, d = left ? dx : dy;
  return { ex: left ? d : 0, ey: left ? 0 : -d, u: Math.min(1, d / CORNER.soft) };
}

/* The climb: when something hides the camera icon (or will in a moment), the editor view swings up in an arc around the icon, like a
   drone gaining height while it keeps looking at its subject. It only goes up while the shot plays, never turns or zooms.
   every              seconds between two sight checks (counted from the steps' dt, so a test is repeatable)
   ahead              seconds of shot time ahead that are checked as well, so the climb starts before the icon is hidden
   ring               metres from the icon to the four sight lines around the middle one
   step               degrees between two heights tried by the search for a clear one
   margin             degrees of clearance added to the lowest clear height found
   max                the steepest the view gets, in degrees below level (just short of straight down)
   time               the tilt's smooth time (seconds): the same soft spring as the sideways glide
   speed              the tilt's top speed, degrees a second: smooth wins over never hidden
   settleMax          the longest a climb under way may go on after play stops (seconds)
   aim                seconds for a new or raised height to reach the spring's aim: the aim glides there, so a taller building
                      appearing in mid-climb bends the motion instead of kicking it */
export const CLIMB = { every: 0.1, ahead: [0.5, 1], ring: 0.25, step: 3, margin: 3, max: 85, time: 0.6, speed: 35, settleMax: 6, aim: 0.15 };

/* blocked: 5 booleans for the 5 sight lines, the middle one first. Hidden when the middle one and most of them are blocked, so a
   lamp post or a thin trunk crossing the line does nothing */
export function hiddenBy(blocked) {
  return !!blocked[0] && blocked.filter(Boolean).length >= 3;
}

/* one eased step of the tilt, in degrees below level. to: the height asked for; vel: the tilt speed (degrees a second, never below 0);
   pull: 0..1, scales the distance the spring aims to close (easeIn after a fresh start). The same critically damped spring as
   springStep with smooth time CLIMB.time; the distance it aims at is capped at speed x time, which caps the speed at CLIMB.speed
   (the spring then cruises just under it, with no step). Never moves down, never passes `to`, ends exactly at `to` with speed 0. */
export function tiltStep(pitch, to, vel, dt, pull = 1) {
  const d = to - pitch;
  if (!(d > 0)) return { pitch: Math.max(pitch, to), vel: 0 }; /* there, or already steeper: it never comes down */
  if (!(dt > 0)) return { pitch, vel: Math.max(0, vel) };
  const w = 2 / CLIMB.time, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const aim = Math.min(d, CLIMB.speed * CLIMB.time) * Math.min(1, Math.max(0, pull));
  const temp = (vel - w * aim) * dt;
  const nv = Math.min(CLIMB.speed, Math.max(0, (vel - w * temp) * k)), np = pitch + Math.max(0, aim - (aim - temp) * k);
  if (np >= to || (to - np < FOLLOW.rest && nv < FOLLOW.rest)) return { pitch: to, vel: 0 };
  return { pitch: np, vel: nv };
}

/* seconds the tilt needs to come to rest from d degrees still to climb at vel degrees a second (an upper bound: a cruise at top
   speed, then the spring's tail down to FOLLOW.rest) */
export function tiltNeed(d, vel) {
  const w = 2 / CLIMB.time, cap = CLIMB.speed * CLIMB.time;
  return Math.max(0, d - cap) / CLIMB.speed + (Math.log(Math.max(Math.min(Math.max(d, 0), cap) * w, vel, FOLLOW.rest) / FOLLOW.rest) + 4) / w;
}

/* after play stops the climb has `left` seconds to finish. Returns the distance to aim for: d when there is time, otherwise the
   longest one that still ends at rest in time, but never shorter than the spring can stop in at this speed without passing it
   (1.2 x vel / w), so it is never cut off in motion */
export function tiltLand(d, vel, left) {
  if (!(d > 0) || tiltNeed(d, vel) <= left) return d;
  let lo = 0, hi = d;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (tiltNeed(m, vel) <= left) lo = m; else hi = m; }
  return Math.min(d, Math.max(1.2 * vel * CLIMB.time / 2, lo));
}

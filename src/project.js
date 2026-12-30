/* ShotRef project files: load, check and fill in missing fields.
 * Pure: no DOM, no three.js. main.js passes in its defaults.
 *
 *   normalizeProject(raw, { settings, camera, uid, enums }) -> { state, assets }
 *   enums: { settingKey: [allowed values] }, e.g. { style: ['shaded', ...] }; other values fall back to the default.
 *
 * raw is the parsed .shotref.json ({app, version, state, assets}) or an autosave ({state, assets}).
 * Throws Error('NOT_SHOTREF') when raw is not a ShotRef project at all.
 * Only ever adds or repairs fields, so files stay readable by older ShotRef builds.
 */
import { cleanClouds } from './sky.js';
import { cleanGround, cleanWeather, cleanWind, driftOfWind } from './weather.js';
import { NATURAL_MAX } from './motion.js';
import { normalizeKitList } from './kits.js';
import { cleanReal, cleanOwn } from './look.js';
import { goodWay } from './campath.js';
import { cleanFocus, timedFocus } from './focus.js';
export const LAG_MAX = 2; /* operator lag, per shot camera */

export const FORMAT_VERSION = 2;
/* metres the convertible's seats went down when it got a cockpit; older riders are moved down by this once (see normalizeProject) */
export const COCKPIT_DROP = 0.4;

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clampN = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
/* a place of the camera: a damaged one far outside any set (1000 km) counts as missing */
const place = (v, d) => (Array.isArray(v) && v.some(x => typeof x === 'number' && Math.abs(x) >= 1e6) ? d.slice() : vec3(v, d));
/* an angle of millions of turns is damage too, and counts as missing (it froze the page: audit A8). Whole turns an animation makes are far below it: 27,000 of them */
export const ANGLE_MAX = 1e7; /* degrees */
const angle = (v, d) => (Math.abs(num(v, Infinity)) <= ANGLE_MAX ? v : d);
const turns = (v, d) => { const r = vec3(v, d); return r.every(x => Math.abs(x) <= ANGLE_MAX) ? r : d.slice(); };
const vec3 = (v, d) => (Array.isArray(v) && v.length === 3 && v.every(x => typeof x === 'number' && Number.isFinite(x)) ? v.slice() : d.slice());
const copy = v => JSON.parse(JSON.stringify(v));
const FEELS = ['constant', 'gentle', 'strong'];
export const MOUNT_SPOT_NAMES = ['eyes', 'dash', 'top']; /* camera.mountSpot: a person's eyes, a vehicle's dashboard, on top of anything else */
let n = 0;
const fallbackUid = () => 'o' + Date.now().toString(36) + (n++).toString(36);

/* sensible ranges: a file with a value outside them is pulled back in, so a damaged or hand-edited file can't freeze the app
   (a key at 10 million seconds stopped the 3D view; a 10-million-second shot drew millions of timeline ticks) */
export const DURATION_MAX = 120; /* seconds, the longest shot the Length field allows */
export const TIME_MAX = 600; /* seconds: a key or an action further than this from the start is dropped */
export const LENS_MIN = 8, LENS_MAX = 300; /* mm, the widest and longest the scroll wheel and moves reach */
export const ROAD_MIN = 4, ROAD_MAX = 400, ROAD_LEN = 20; /* metres, a road's length as built (opts.length; none = 20, what older builds draw) */
export const HEIGHT_MIN = 0.5, HEIGHT_MAX = 2.6; /* metres, a person's height (the walk is worked out for this range) */
const SETTING_RANGES = { duration: [1, DURATION_MAX], fps: [1, 120], size: [320, 3840] };
const inTime = t => typeof t === 'number' && Number.isFinite(t) && Math.abs(t) <= TIME_MAX;
const lens = (v, d) => clampN(v, LENS_MIN, LENS_MAX, d);
/* a saved photo or model: its bytes are a base64 string (anything else can't be decoded and counts as missing) */
const goodAsset = a => isObj(a) && typeof a.b64 === 'string' && a.b64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(a.b64);
/* where a downloaded model came from (Find a model): only its known fields, each a plain string, number or true/false; anything else goes,
   so a hand-edited file with an odd title can't stop the project opening */
const SOURCE_KEYS = ['site', 'id', 'title', 'creator', 'licence', 'free', 'credit', 'page', 'height', 'cat'];
export function cleanAsset(a) {
  if (!('source' in a)) return a;
  const out = { ...a }, s = a.source;
  if (!isObj(s)) { delete out.source; return out; }
  out.source = {};
  for (const k of SOURCE_KEYS) { const v = s[k]; if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && isFinite(v))) out.source[k] = v; }
  return out;
}

/* keys: objects with a usable t, sorted by time; missing fields come from fill(key) */
function cleanKeys(keys, fill) {
  if (!Array.isArray(keys)) return [];
  return keys.filter(k => isObj(k) && inTime(k.t)).map(fill).sort((a, b) => a.t - b.t);
}

/* depth of field: on/auto booleans, fstop a positive number */
function cleanDof(v, d) {
  const x = isObj(v) ? v : {};
  const bool = (a, b) => (typeof a === 'boolean' ? a : b);
  const out = { ...copy(d), ...x, on: bool(x.on, bool(d.on, false)), auto: bool(x.auto, bool(d.auto, true)), fstop: num(x.fstop, 0) > 0 ? x.fstop : (num(d.fstop, 0) > 0 ? d.fstop : 2.8) };
  /* blur strength: a new scene gets 3. A file with depth of field settings but no strength: if blur was on, it was made before strength existed and keeps its old look (1 = the old blur); if blur was off, nothing shows yet, so it gets 3 like the web app. */
  if (isObj(v)) out.strength = num(x.strength, 0) > 0 ? x.strength : (x.on === true ? 1 : 3);
  else if ('strength' in out) out.strength = num(out.strength, 0) > 0 ? out.strength : 3;
  if ('anamorphic' in out) out.anamorphic = out.anamorphic === true; /* the oval blur (Advanced mode); only true counts */
  return out;
}

const BODIES = ['man', 'woman', 'child'];
const has = (ids, v) => (typeof v === 'number' || (typeof v === 'string' && v !== '')) && ids.has(String(v)); /* (anything else in a damaged file is no id: String() of it can even throw) */
const str = (v, d) => (typeof v === 'string' && v ? v : d);

/* the shot camera (also used for each shot's saved camera): fills and repairs everything, drops references to objects that are gone */
function cleanCamera(c, defaults, ids, fps = 30) {
  const dc = defaults.camera || {};
  const dcb = dc.base || { p: [3.4, 1.6, 6.2], tg: [0, 1.15, 0], f: 35, roll: 0, fd: 7.2 };
  const cb = isObj(c.base) ? c.base : {};
  const base = { ...cb, p: place(cb.p, dcb.p), tg: place(cb.tg, dcb.tg), f: lens(cb.f, dcb.f), roll: angle(cb.roll, dcb.roll) };
  base.fd = num(cb.fd, 0) > 0 ? cb.fd : Math.hypot(base.p[0] - base.tg[0], base.p[1] - base.tg[1], base.p[2] - base.tg[2]);
  /* a mount or aim target that is not in the file is let go with the stored values kept as they are: its pose is not in the file, so there is nothing to convert from */
  const lineKeys = ks => { if (!ks.some(k => k.sp)) for (const k of ks) delete k.on; else if (ks.length) { delete ks[0].on; delete ks[ks.length - 1].on; } ks.forEach((k, i) => { if (k.on) delete k.cut; if (k.cut && i) delete ks[i - 1].on; }); return ks; }; /* a lens change on the way stands between two stops of a path with speeds, never at a cut */
  const out = {
    ...c,
    base,
    keys: lineKeys(cleanKeys(c.keys, k => {
      const o = { ...k, p: place(k.p, base.p), tg: place(k.tg, base.tg), f: lens(k.f, base.f), roll: angle(k.roll, base.roll) };
      if (k.fd !== undefined && !(num(k.fd, 0) > 0)) delete o.fd;
      if ('sp' in o) { if (num(k.sp, 0) > 0) o.sp = Math.min(1000, Math.max(0.001, k.sp)); else delete o.sp; } /* the speed after this stop (campath.js); any key with one makes it a paced path */
      if ('sec' in o && !(o.sp && num(k.sec, 0) > 0 && k.sec <= 1000)) delete o.sec; /* the seconds set for the way after this stop */
      if ('way' in o && !goodWay(k.way)) delete o.way; if ('wayIn' in o && !Number.isInteger(k.wayIn)) delete o.wayIn; /* the camera's own way to the next stop (campath.js) */
      for (const f of ['ah', 'cut', 'on']) if (f in o && k[f] !== true) delete o[f]; /* ah: looks straight ahead; cut: the picture cuts to this key; on: a lens change on the way, not a stop */
      return o;
    })),
    feel: FEELS.includes(c.feel) ? c.feel : (dc.feel || 'gentle'),
    dof: cleanDof(c.dof, isObj(dc.dof) ? dc.dof : {}),
    shake: clampN(c.shake, 0, 2, 0),
    natural: clampN(c.natural, 0, NATURAL_MAX, 0),
    lag: clampN(c.lag, 0, LAG_MAX, 0),
    lookAtId: has(ids, c.lookAtId) ? String(c.lookAtId) : null,
    follow: c.follow === true,
  };
  cleanFocus(out, v => has(ids, v), inTime, fps, TIME_MAX); /* who is sharp: focusOn, pulls, fds (focus.js) */
  if ('over' in out) { /* whose shoulder the framing is over, and how it was then (main.js, angleOf) */
    const A = c.over, is = (v, max) => typeof v === 'number' && Math.abs(v) <= max, v3 = v => Array.isArray(v) && v.length === 3 && v.every(x => is(x, 1e4)), roll = A && A.roll == null ? 0 : A && A.roll; /* (no angle a camera can have: gone) */
    if (isObj(A) && [A.face, A.near].every(v => has(ids, v) && ids.get(String(v)) === 'person') && String(A.face) !== String(A.near) && is(A.f, LENS_MAX) && A.f >= LENS_MIN && is(roll, ANGLE_MAX) && [A.eye, A.to, A.dir].every(v3) && Math.abs(Math.hypot(...A.dir) - 1) < 0.01) out.over = { face: String(A.face), near: String(A.near), f: A.f, eye: A.eye, to: A.to, dir: A.dir, roll }; else delete out.over;
  }
  if ('cutEnd' in out && (out.cutEnd !== true)) delete out.cutEnd; /* the shot's end was cut off on purpose: also a key one frame past it is hidden, not rounding */
  if ('mount' in c) out.mount = has(ids, c.mount) ? String(c.mount) : null; /* camera rides on this object */
  /* where on it: kept only with a kept mount and one of the known spots; null is the older free ride (a file from before spots) */
  if ('mount' in c || 'mountSpot' in c) out.mountSpot = out.mount && MOUNT_SPOT_NAMES.includes(c.mountSpot) ? c.mountSpot : null;
  return out;
}

/* Still mode's own framing on a shot whose camera has a move (stillCams[shot id, or '_' without a shots list]): one pose with what it rides on, looks at and
   keeps sharp (focusOn), and its own blur (dof). Kept only for shots that are there and have keys (or focus changes over time), and only with those fields: focus changes over time (pulls, fds) are never a picture's */
function cleanStillCams(l, st, defaults, ids) {
  const cams = new Map(st.shots && st.shots.length ? st.shots.map(s => [s.id, s.camera]) : [['_', st.camera]]), out = [];
  if (st.shotId && cams.has(st.shotId)) cams.set(st.shotId, st.camera);
  for (const [k, v] of isObj(l) ? Object.entries(l) : []) {
    if (!isObj(v) || !Array.isArray(v.p) || !Array.isArray(v.tg) || !cams.has(k) || !(cams.get(k).keys.length || timedFocus(cams.get(k)))) continue;
    const shot = cams.get(k).dof, dof = { ...(isObj(v.dof) ? v.dof : shot), ...(!isObj(v.dof) && typeof v.auto === 'boolean' ? { auto: v.auto } : {}) };
    const c = cleanCamera({ base: { p: v.p, tg: v.tg, f: v.f, roll: v.roll, fd: v.fd }, lookAtId: v.lookAtId, follow: v.follow, mount: v.mount, mountSpot: v.mountSpot, focusOn: v.focusOn, dof, ...(v.over ? { over: v.over } : {}) }, defaults, ids), b = c.base;
    out.push([k, { p: b.p, tg: b.tg, f: b.f, roll: b.roll, fd: b.fd, lookAtId: c.lookAtId, follow: c.follow && !!c.lookAtId, mount: c.mount, mountSpot: c.mountSpot, dof: c.dof, ...(typeof c.focusOn === 'string' ? { focusOn: c.focusOn } : {}), ...(c.over ? { over: c.over } : {}) }]);
  }
  return out.length ? Object.fromEntries(out) : null; /* (own entries only, whatever a shot's id is) */
}

/* a location photo { asset, overlay, export, ground }, or null */
const cleanPlate = p => {
  if (!isObj(p) || typeof p.asset !== 'string') return null;
  if ('wall' in p && !(Number.isFinite(p.wall) && p.wall > 0)) delete p.wall; /* the photo wall's distance (Build view): a positive number or none (auto) */
  if ('build' in p && typeof p.build !== 'boolean') delete p.build;
  if ('parallax' in p && typeof p.parallax !== 'boolean') delete p.parallax; /* the shot camera films the photo as a set */
  if ('from' in p) { /* where the photo was taken: {p, tg, f, roll} in the world */
    const v3 = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite), f = p.from;
    if (!(isObj(f) && v3(f.p) && v3(f.tg) && Number.isFinite(f.f) && f.f > 0)) delete p.from;
    else p.from = { p: f.p.slice(), tg: f.tg.slice(), f: f.f, roll: Number.isFinite(f.roll) ? f.roll : 0 };
  }
  return { ...p }; /* its own object: shots from an older file that share the project's photo never share one object */
};

export function normalizeProject(raw, defaults = {}) {
  if (!isObj(raw) || (raw.app !== undefined && raw.app !== 'ShotRef') || !isObj(raw.state) || !isObj(raw.state.camera)) throw new Error('NOT_SHOTREF');
  const uid = defaults.uid || fallbackUid;
  const src = copy(raw.state);
  const st = { ...src };

  /* settings */
  const ds = defaults.settings || {};
  st.settings = { ...copy(ds), ...(isObj(src.settings) ? src.settings : {}) };
  /* a known setting with the wrong type, or a value not in its list, takes the default (a bad style crashed the camera view) */
  const enums = isObj(defaults.enums) ? defaults.enums : {};
  for (const k of Object.keys(ds)) {
    const v = st.settings[k];
    if (typeof v !== typeof ds[k] || (typeof v === 'number' && !Number.isFinite(v)) || (Array.isArray(enums[k]) && !enums[k].includes(v))) st.settings[k] = copy(ds[k]);
  }
  /* a length, frame rate or size that is not a positive number takes the default; one out of range is pulled back in */
  for (const [k, [lo, hi]] of Object.entries(SETTING_RANGES)) if (k in ds) st.settings[k] = num(st.settings[k], 0) > 0 ? Math.min(hi, Math.max(lo, st.settings[k])) : ds[k];

  /* objects */
  const objects = Array.isArray(src.objects) ? src.objects : [];
  const seen = new Set(); /* a repeated id gets a fresh one; the first keeps it (and any lookAtId that points at it) */
  st.objects = objects.filter(o => isObj(o) && typeof o.type === 'string' && o.type).map(o => {
    const b = isObj(o.base) ? o.base : {};
    const base = { p: vec3(b.p, [0, 0, 0]), r: turns(b.r, [0, 0, 0]), s: vec3(b.s, [1, 1, 1]) };
    let id = o.id != null && o.id !== '' ? String(o.id) : uid();
    while (seen.has(id)) id = uid();
    seen.add(id);
    return {
      ...o,
      id,
      name: typeof o.name === 'string' ? o.name : o.type,
      opts: isObj(o.opts) ? o.opts : {},
      base,
      keys: cleanKeys(o.keys, k => ({ ...k, p: vec3(k.p, base.p), r: turns(k.r, base.r), s: vec3(k.s, base.s) })),
      visible: o.visible !== false,
    };
  });
  const ids = new Map(st.objects.map(o => [o.id, o.type]));

  /* new-feature fields on objects: only repaired when present, so files from older builds are not changed */
  const groups = isObj(src.groups) ? Object.fromEntries(Object.entries(src.groups).filter(([, g]) => isObj(g)).map(([k, g]) => [k, { ...g, name: str(g.name, 'Group') }])) : {};
  for (const o of st.objects) {
    if ('grp' in o) o.grp = typeof o.grp === 'string' && groups[o.grp] ? o.grp : null;
    if ('locked' in o) o.locked = o.locked === true;
    if ('real' in o) { const r = cleanReal(o.real); if (r) o.real = r; else delete o.real; } /* who or what it really is (src/look.js) */
    if ('parent' in o) o.parent = has(ids, o.parent) && String(o.parent) !== o.id ? String(o.parent) : null;
    if ('acts' in o) {
      const acts = (Array.isArray(o.acts) ? o.acts : []).filter(a => isObj(a) && typeof a.pose === 'string' && a.pose && inTime(a.t)).map(a => {
        const out = { ...a };
        if ('at' in a) { if (isObj(a.at) && Array.isArray(a.at.p) && a.at.p.length === 3 && a.at.p.every(x => typeof x === 'number' && Number.isFinite(x))) out.at = { ...a.at, p: a.at.p.slice(), yaw: angle(a.at.yaw, 0) }; else delete out.at; if (out.at && 'size' in out.at && !(Array.isArray(out.at.size) && out.at.size.length === 3 && out.at.size.every(x => typeof x === 'number' && Number.isFinite(x) && x > 0))) delete out.at.size; /* (the vehicle's size the seat was kept at) */ if (out.at && !(has(ids, out.at.on) && Array.isArray(out.at.seat) && out.at.seat.length === 4 && out.at.seat.every(x => typeof x === 'number' && Number.isFinite(x)))) { delete out.at.on; delete out.at.seat; } else if (out.at) out.at.seat = [...out.at.seat.slice(0, 3), angle(out.at.seat[3], 0)]; } /* on, seat: the moving thing the seat is on, and the place on it */
        if ('look' in out && !(out.look === '' || out.look === 'camera' || (has(ids, out.look) && String(out.look) !== o.id))) delete out.look; /* look: who they look at during this action (else opts.lookAt); '': straight ahead */
        return out;
      }).sort((a, b) => a.t - b.t);
      if (o.type === 'animal') acts.splice(0, acts.length, ...acts.filter(a => a.pose === 'stand' || a.pose === 'sit').map(a => ({ t: a.t, pose: a.pose })));
      if (acts.length) o.acts = acts; else delete o.acts; /* deleted when empty */
    }
    const op = o.opts;
    if ('body' in op && !BODIES.includes(op.body)) delete op.body;
    if ('height' in op) { if (typeof op.height === 'number' && Number.isFinite(op.height) && op.height > 0) op.height = Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, op.height)); else delete op.height; } /* text here hung the app */
    if ('goals' in op) { const g = (Array.isArray(op.goals) ? op.goals : []).filter(x => isObj(x) && (has(ids, x.on) || ['left', 'right', 'camera', 'away', 'ahead', 'spot'].includes(x.dir)) && Array.isArray(x.p) && x.p.length === 2 && x.p.every(Number.isFinite)).map(x => ({ ...(has(ids, x.on) ? { on: String(x.on) } : { dir: x.dir }), ...(x.go === 'walk' || x.go === 'run' ? { go: x.go } : {}), p: x.p.slice() })); if (g.length) op.goals = g; else delete op.goals; } /* where a walk was sent (the Words list) */
    if ('seated' in op) op.seated = has(ids, op.seated) && String(op.seated) !== o.id ? String(op.seated) : null;
    if ('lookAt' in op) { if (op.lookAt === 'camera') { /* keep */ } else if (has(ids, op.lookAt) && String(op.lookAt) !== o.id) op.lookAt = String(op.lookAt); else delete op.lookAt; }
    if ('length' in op) { if (o.type === 'road' && typeof op.length === 'number' && Number.isFinite(op.length)) op.length = Math.min(ROAD_MAX, Math.max(ROAD_MIN, op.length)); else delete op.length; }
    for (const k of ['free', 'convertible', 'police']) if (k in op && typeof op[k] !== 'boolean') delete op[k];
    if ('kind' in op && (typeof op.kind !== 'string' || !op.kind)) delete op.kind; /* a vehicle's kind (coupe, suv, bus, truck): one this build doesn't know is kept, and drawn as its type's plain kind */
    if ('wheel' in op && (op.wheel !== 'right' || (o.type !== 'car' && o.type !== 'van'))) delete op.wheel; /* a vehicle's steering wheel on the right; none: on the left */
    if ('front' in op) { const f = o.type === 'model' && typeof op.front === 'number' && Number.isFinite(op.front) ? Math.round(((op.front % 360) + 360) % 360) % 360 : 0; if (f) op.front = f; else delete op.front; } /* an imported model whose own front isn't +Z: the way it faces in its file, in degrees */
    if ('evenPace' in op && op.evenPace !== true) delete op.evenPace; /* a steady pace on a drawn walk path: kept only when exactly true */
    if ('paint' in op) { /* an imported model's part colours: { part key ('m:' or 't:' + material name + ':' + its own colour): '#rrggbb' } (src/paint.js) */
      const out = {};
      if (o.type === 'model' && isObj(op.paint)) for (const [k, v] of Object.entries(op.paint).slice(0, 256)) if (k.length <= 160 && /^[mt]:.*:#[0-9a-f]{6}$/i.test(k) && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toLowerCase();
      if (Object.keys(out).length) op.paint = out; else delete op.paint;
    }
  }
  /* a ride-with parent chain must not loop: cut the link that closes a loop */
  const byId = new Map(st.objects.map(o => [o.id, o]));
  for (const o of st.objects) {
    const walk = new Set([o.id]);
    let prev = o;
    for (let q = o.parent ? byId.get(o.parent) : null; q; prev = q, q = q.parent ? byId.get(q.parent) : null) {
      if (walk.has(q.id)) { prev.parent = null; break; } /* cut only the link that closes the loop */
      walk.add(q.id);
    }
  }
  if ('groups' in src) st.groups = groups;
  /* the convertible's seats went down into a cockpit (the seat top from 1.1 to 0.7): a car from before that gets the cockpit flag,
     and if it is a convertible, the people sitting in it and riding on it come down by the same drop. Runs once: the flag stays. */
  for (const car of st.objects) {
    if (car.type !== 'car' || car.opts.cockpit === 1) continue;
    if (car.opts.convertible === true) for (const o of st.objects) {
      if (o.type !== 'person' || o.opts.seated !== car.id || o.parent !== car.id) continue;
      const down = p => { p[1] = Math.round((p[1] - COCKPIT_DROP) * 1e4) / 1e4; };
      down(o.base.p);
      for (const k of o.keys) down(k.p);
      if (o.acts) for (const a of o.acts) if (a.at) down(a.at.p); /* a seat taken through a pose change, stored like the keys */
    }
    car.opts.cockpit = 1;
  }

  /* camera */
  st.camera = cleanCamera(src.camera, defaults, ids, st.settings.fps);

  /* project name */
  if ('meta' in src) st.meta = isObj(src.meta) ? { ...src.meta, id: str(src.meta.id, uid()), name: typeof src.meta.name === 'string' ? src.meta.name : '' } : { id: uid(), name: '' };

  /* shots: each carries its own camera */
  if ('shots' in src) {
    const sid = new Set();
    st.shots = (Array.isArray(src.shots) ? src.shots : []).filter(x => isObj(x) && isObj(x.camera)).map(x => {
      let id = str(x.id, uid()); while (sid.has(id)) id = uid(); sid.add(id);
      return { ...cleanOwn(x), id, name: str(x.name, 'Shot'), camera: cleanCamera(x.camera, defaults, ids, st.settings.fps), duration: num(x.duration, 0) > 0 ? Math.min(DURATION_MAX, Math.max(1, x.duration)) : num(st.settings.duration, 5),
        plate: cleanPlate('plate' in x ? x.plate : src.plate) }; /* its own location photo (a file from before shots had their own: the project's) */
    });
  }
  cleanOwn(st); /* the one shot's own prompt and findings marked fine, in a project without a shots list */
  if ('shotId' in src || st.shots) st.shotId = st.shots && st.shots.length ? (st.shots.some(x => x.id === src.shotId) ? src.shotId : st.shots[0].id) : null;

  if ('stillCams' in src) { const l = cleanStillCams(src.stillCams, st, defaults, ids); if (l) st.stillCams = l; else delete st.stillCams; }

  /* takes: snap is a JSON string of the scene (null for the active take) */
  if ('takes' in src) {
    const tid = new Set();
    st.takes = (Array.isArray(src.takes) ? src.takes : []).filter(isObj).map(x => {
      let id = str(x.id, uid()); while (tid.has(id)) id = uid(); tid.add(id);
      /* the copy of a take's scene is kept exactly as written, even when it can't be read: the app shows that take as unavailable and saves it back untouched */
      const snap = typeof x.snap === 'string' ? x.snap : null;
      /* an option to try (the assistant's make_options): a mark that can't be read is dropped, so the take stays an ordinary one */
      const o = x.opt, opt = isObj(o) && typeof o.letter === 'string' && /^[ABC]$/.test(o.letter) && typeof o.idea === 'string' && o.idea.trim()
        ? { set: str(o.set, ''), from: str(o.from, ''), letter: o.letter, idea: o.idea.trim().slice(0, 60) } : null;
      const t = { ...x, id, name: str(x.name, 'Take'), snap };
      if (opt) t.opt = opt; else delete t.opt;
      return t;
    });
  }
  /* one set of options at a time (the assistant makes a new set only when none is open): marks of any other set are dropped */
  if (st.takes) { const first = st.takes.find(t => t.opt); if (first) for (const t of st.takes) if (t.opt && t.opt.set !== first.opt.set) delete t.opt; }
  if ('takeId' in src || st.takes) st.takeId = st.takes && st.takes.length ? (st.takes.some(x => x.id === src.takeId) ? src.takeId : st.takes[0].id) : null;
  /* the active take is the live scene: a copy kept in its snap (the artifact leaves a stale one) is dropped */
  if (st.takes) for (const x of st.takes) if (x.id === st.takeId) x.snap = null;

  /* the assistant's notes for this project (memory between chats): at most 30, each at most 300 characters; never an undo step */
  if ('aiNotes' in src) {
    const nid = new Set(), notes = [];
    for (const n of Array.isArray(src.aiNotes) ? src.aiNotes : []) {
      if (notes.length >= 30 || !isObj(n) || typeof n.text !== 'string' || !n.text.trim()) continue;
      let id = typeof n.id === 'string' && /^j[\w-]{1,23}$/.test(n.id) ? n.id : 'j' + uid(); while (nid.has(id)) id = 'j' + uid(); nid.add(id); /* j: a project note's id never matches a note about the person (p) */
      notes.push({ id, text: n.text.trim().replace(/\s+/g, ' ').slice(0, 300) });
    }
    if (notes.length) st.aiNotes = notes; else delete st.aiNotes;
  }

  /* Still mode and the film strip: only repaired when present. still is true or absent; frames[] = { id, snap, t } with snap a JSON
     string of the scene (kept exactly as written, even when it can't be read, like a take's copy); fromFrame names a frame or is absent */
  if ('still' in src && src.still !== true) delete st.still;
  if ('frames' in src) {
    const fid = new Set();
    const frames = (Array.isArray(src.frames) ? src.frames : []).filter(x => isObj(x) && typeof x.snap === 'string').map(x => {
      let id = str(x.id, uid()); while (fid.has(id)) id = uid(); fid.add(id);
      return { ...x, id, t: num(x.t, 0) };
    });
    if (frames.length) st.frames = frames; else delete st.frames;
  }
  if ('fromFrame' in src && !(st.frames && st.frames.some(x => x.id === src.fromFrame))) delete st.fromFrame;

  /* sun and shadows */
  const ss = st.settings;
  if ('shadows' in ss && typeof ss.shadows !== 'boolean') delete ss.shadows;
  /* a file without softness keeps the old shadow edge (radius 2 = 1/6); a new scene uses 0.3 */
  ss.shadowSoft = clampN(isObj(src.settings) ? src.settings.shadowSoft : undefined, 0, 1, 1 / 6); /* read from the raw file: the defaults would fill in 0.3 */
  if ('tod' in ss) ss.tod = clampN(ss.tod, 5, 20, 14);
  /* motion blur in video exports: only true turns it on (a file without it exports sharp, as before) */
  ss.motionBlur = ss.motionBlur === true;
  /* clouds: read from the raw file, so an old file opens clear instead of taking the new-scene Few */
  ss.clouds = cleanClouds(isObj(src.settings) ? src.settings.clouds : undefined);

  /* rain or snow, and the wind: absent when dry, and until someone sets a wind */
  const wet = cleanWeather(ss.weather), wind = cleanWind(ss.wind);
  if (wet) ss.weather = wet; else delete ss.weather;
  if (ss.greySky !== true) delete ss.greySky; /* absent: the person's own sky stays while it rains or snows */
  { const g = cleanGround(ss.wetGround); if (g != null) ss.wetGround = g; else delete ss.wetGround; } /* absent: the ground follows the weather */
  if (wind != null) { ss.wind = wind; ss.clouds.drift = driftOfWind(wind); } else delete ss.wind; /* one wind: the clouds' word for it follows */

  /* custom models (kits.js): the project's own recipes; an item that names a recipe that is gone keeps its id and draws a stand-in */
  if ('kits' in src) st.kits = normalizeKitList(src.kits);

  /* location photo */
  if ('plate' in src) st.plate = cleanPlate(src.plate);

  st.v = FORMAT_VERSION;
  /* photos and models: one whose data can't be decoded is left out, so the app reports it missing instead of failing on it later */
  const assets = isObj(raw.assets) ? Object.fromEntries(Object.entries(raw.assets).filter(([, a]) => goodAsset(a)).map(([id, a]) => [id, cleanAsset(a)])) : {};
  return { state: st, assets };
}

/* Short plain-English name for the change between two state snapshots (JSON strings),
   for the undo/redo toast: "move Person 1", "delete Box 1", "add Car 1", "camera change".
   Returns '' when it can't tell. */
export function describeChange(beforeJSON, afterJSON, otherDoc = false) {
  let a, b;
  try { a = JSON.parse(beforeJSON); b = JSON.parse(afterJSON); } catch (e) { return ''; }
  if (!a || !b) return '';
  /* pictures on the film strip: taken, deleted, reordered, replaced, or one's setup loaded (a picture's copy is a reference in the step, so this comes first).
     Two different projects (an Open or a starter set between them) are not a picture edit, whatever their strips hold. */
  const otherProject = otherDoc || !!(a.meta && b.meta && a.meta.id && b.meta.id && a.meta.id !== b.meta.id);
  if (!otherProject) {
    const FR = s => (Array.isArray(s.frames) ? s.frames : []).filter(x => x && typeof x === 'object');
    const fa = FR(a), fb = FR(b);
    if (fa.length !== fb.length) return fb.length > fa.length ? 'take picture' : 'delete picture';
    const ida = fa.map(x => x.id), idb = fb.map(x => x.id);
    if (ida.join() !== idb.join()) return ida.slice().sort().join() === idb.slice().sort().join() ? 'reorder pictures' : 'scene change';
    const ri = fb.findIndex((x, i) => x.snap !== fa[i].snap || x.t !== fa[i].t);
    if (ri >= 0) return 'replace picture ' + (ri + 1);
    const gi = a.fromFrame !== b.fromFrame ? idb.indexOf(b.fromFrame) : -1;
    if (gi >= 0) return 'go back to picture ' + (gi + 1) + "'s setup";
  }
  /* takes: made, deleted, switched to or renamed (a take's scene is not in the step, so this comes before the scene is compared) */
  const TK = s => (Array.isArray(s.takes) ? s.takes : []).filter(x => x && typeof x === 'object');
  const ta = TK(a), tb = TK(b);
  /* options to try (the bar under the stage): made, one kept, all kept, or discarded */
  const OP = l => l.filter(x => x.opt && typeof x.opt === 'object');
  if (OP(ta).length && !OP(tb).length) {
    if (tb.length === ta.length) return 'keep the options as takes';
    const kept = OP(ta).find(y => tb.some(x => x.id === y.id));
    return kept ? 'keep option ' + kept.opt.letter : 'discard the options';
  }
  if (!OP(ta).length && OP(tb).length) return 'make options';
  if (ta.length !== tb.length) return tb.length > ta.length ? 'new take' : 'delete take';
  if (a.takeId !== b.takeId) return 'switch to ' + ((tb.find(x => x.id === b.takeId) || {}).name || 'another take');
  if (ta.some((x, i) => x.name !== tb[i].name)) return 'rename take';
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const list = s => (Array.isArray(s.objects) ? s.objects : []).filter(o => o && typeof o === 'object');
  const A = list(a), B = list(b);
  const inA = new Map(A.map(o => [o.id, o])), inB = new Map(B.map(o => [o.id, o]));
  const added = B.filter(o => !inA.has(o.id)), removed = A.filter(o => !inB.has(o.id));
  const nm = (l, verb) => verb + ' ' + (l[0].name || 'item') + (l.length > 1 ? ' and ' + (l.length - 1) + ' more' : '');
  if (added.length && removed.length) return 'scene change';
  if (added.length) return nm(added, 'add');
  if (removed.length) return nm(removed, 'delete');
  const many = (l, w) => w + ' ' + (l.length === 1 ? (l[0].name || 'item') : l.length + ' items');
  const lockedNow = B.filter(o => !!o.locked !== !!inA.get(o.id).locked);
  if (lockedNow.length) return many(lockedNow, lockedNow.every(o => o.locked) ? 'lock' : 'unlock');
  const grouped = B.filter(o => (o.grp || null) !== (inA.get(o.id).grp || null));
  if (grouped.length) return grouped.every(o => !o.grp) ? 'ungroup ' + (grouped.length === 1 ? (grouped[0].name || 'item') : grouped.length + ' items') : many(grouped, 'group');
  /* the shot's length: what is in the shot may have been stretched along, and is not what was done (UX review 1.21, finding 40) */
  if (a.settings && b.settings && a.settings.duration !== b.settings.duration && a.shotId === b.shotId && (a.shots || []).length === (b.shots || []).length && B.every(o => { const q = inA.get(o.id); return o.name === q.name && same(o.base, q.base) && same(o.opts, q.opts); })) return 'shot length';
  /* sitting down or standing up also moves them: name it as what it is */
  const seatOf = o => (o.opts && o.opts.seated) || null;
  const seatChanged = B.filter(o => seatOf(o) !== seatOf(inA.get(o.id)));
  if (seatChanged.length) return many(seatChanged, seatChanged.every(o => seatOf(o)) ? 'sit' : 'stand up');
  /* several keys taken off the timeline at once (the objects and the shot are the same ones) */
  const keyTotal = s => (Array.isArray(s.camera && s.camera.keys) ? s.camera.keys.length : 0) + list(s).reduce((n, o) => n + (Array.isArray(o.keys) ? o.keys.length : 0), 0);
  const lost = keyTotal(a) - keyTotal(b);
  /* only when the keys that are left are exactly some of the old ones: a move applied over a longer one, a new walk path or a recording also end with fewer keys, but those keys are new */
  const onlyTaken = (xa, xb) => { const ka = Array.isArray(xa && xa.keys) ? xa.keys : [], kb = Array.isArray(xb && xb.keys) ? xb.keys : []; return kb.every(k => ka.some(q => same(q, k))); };
  /* Clear move: the shot's camera keys all gone, nothing else changed on the stage ("Undo: clear camera move") */
  const camKeys = s => Array.isArray(s.camera && s.camera.keys) ? s.camera.keys.length : 0;
  const camRest = s => { const { keys, base, follow, ...r } = s.camera || {}; return r; }; /* a mount or a lens change is not a clear */
  if (camKeys(a) > 0 && !camKeys(b) && a.shotId === b.shotId && same(camRest(a), camRest(b)) && B.every(o => same(inA.get(o.id), o))) return 'clear camera move';
  if (lost >= 2 && a.shotId === b.shotId && onlyTaken(a.camera, b.camera) && B.every(o => onlyTaken(inA.get(o.id), o))) return 'remove ' + lost + ' keys';
  /* turning only changes the angles (alone, or around the middle of several); moving anything else is a move */
  const turnedObj = (p, o) => {
    if (!same(p.base && p.base.r, o.base && o.base.r)) return true;
    const at = new Map((Array.isArray(p.keys) ? p.keys : []).map(k => [k.t, k.r]));
    return (Array.isArray(o.keys) ? o.keys : []).some(k => at.has(k.t) && !same(at.get(k.t), k.r));
  };
  /* a car whose settings changed (its top), or a bike that became another kind, moves the people sitting in it along: that is the car's change, not a move */
  const carted = o => { const c = inB.get(seatOf(o)); return !!c && !(same(inA.get(c.id).opts, c.opts) && inA.get(c.id).type === c.type); };
  const moved = B.filter(o => { const p = inA.get(o.id); return (!same(p.base, o.base) || !same(p.keys, o.keys)) && !carted(o); });
  if (moved.length) return many(moved, moved.every(o => turnedObj(inA.get(o.id), o)) ? 'turn' : 'move');
  for (const o of B) {
    const p = inA.get(o.id); if (same(p, o) || carted(o)) continue;
    if (!same(p.acts, o.acts)) return 'pose change for ' + (o.name || 'item');
    if (!same(p.real, o.real)) return 'real look of ' + (o.name || 'item');
    if (!same(p.opts && p.opts.lookAt, o.opts && o.opts.lookAt)) return 'eyeline for ' + (o.name || 'item');
    return 'change ' + (o.name || 'item');
  }
  /* shots: made, deleted, switched to, renamed or moved (their cameras change with the camera, so those are not compared here) */
  const SH = s => (Array.isArray(s.shots) ? s.shots : []).filter(x => x && typeof x === 'object');
  const sa = SH(a), sb = SH(b);
  if (sa.length !== sb.length) return sb.length > sa.length ? 'new shot' : 'delete shot';
  if (sa.map(x => x.id).join() !== sb.map(x => x.id).join()) return 'reorder shots';
  if (a.shotId !== b.shotId) return 'switch to ' + ((sb.find(x => x.id === b.shotId) || {}).name || 'another shot');
  if (sa.some((x, i) => x.name !== sb[i].name)) return 'rename shot';
  if (sa.some((x, i) => x.id !== b.shotId && !same(x.plate, sb[i].plate))) return 'location photo change'; /* the active shot's copy may be stale: its live photo is state.plate */
  const own = (s, k) => [s[k], ...SH(s).map(x => x[k])];
  if (!same(own(a, 'ownPrompt'), own(b, 'ownPrompt'))) return 'edit prompt';
  if (!same(own(a, 'fine'), own(b, 'fine'))) return 'It\u2019s fine';
  if (!same(a.groups, b.groups)) return 'rename group';
  if (!same(a.meta, b.meta)) return 'rename project';
  if (same(a.camera, b.camera) && !same(a.stillCams, b.stillCams)) {
    const one = l => Object.fromEntries(Object.entries(l || {}).map(([k, { fd, focusOn, dof, ...x }]) => [k, x])); /* (without its focus and blur) */
    return a.stillCams && b.stillCams && same(one(a.stillCams), one(b.stillCams)) ? 'blur or focus of the picture' : 'framing of the picture';
  }
  if (!same(a.camera, b.camera)) {
    /* only who is sharp, or when, or the fixed distance: the camera itself stays */
    const bare = c => { if (!c) return c; const { focusOn, pulls, fds, dof, ...x } = c, cut = k => { if (!k) return k; const { fd, ...y } = k; return y; }; return { ...x, base: cut(x.base), keys: (x.keys || []).map(cut) }; };
    if (same(bare(a.camera), bare(b.camera))) return 'blur or focus change';
    if (!same(a.camera && a.camera.dof, b.camera && b.camera.dof)) return 'blur or focus change';
    if (same(a.camera && a.camera.base, b.camera && b.camera.base) && !same(a.camera && a.camera.keys, b.camera && b.camera.keys)) return 'camera move';
    return 'camera change';
  }
  if (!same(a.settings, b.settings)) {
    const sa = a.settings || {}, sb = b.settings || {}, diff = k => !same(sa[k], sb[k]);
    const only = (...ks) => ks.some(diff) && !Object.keys({ ...sa, ...sb }).some(k => !ks.includes(k) && diff(k));
    if (only('weather')) return 'weather';
    if (only('wetGround')) return 'ground';
    if (only('greySky')) return 'grey sky';
    if (only('wind', 'clouds') && (diff('wind') || same({ ...sa.clouds, dir: 0 }, { ...sb.clouds, dir: 0 }))) return 'wind';
    if (diff('tod')) return 'time of day';
    if (diff('clouds') && only('clouds', 'greySky')) return 'clouds'; /* (clouds picked by hand switch the grey sky off) */
    if (diff('shadows') || diff('shadowSoft')) return 'shadows';
    const sun = ['sunAz', 'sunEl', 'sunInt', 'sunColor'].some(diff), rest = Object.keys({ ...sa, ...sb }).some(k => !['sunAz', 'sunEl', 'sunInt', 'sunColor', 'ambInt', 'tod', 'shadows', 'shadowSoft', 'clouds'].includes(k) && diff(k));
    if (sun && !rest) return 'sun';
    return 'settings change';
  }
  if (!same(a.plate, b.plate)) return 'location photo change';
  return '';
}

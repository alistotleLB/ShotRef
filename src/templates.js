/* Templates (2026-12-19, Ali): finished, generic shots to start from in the "What do you want to do?" box. One plain action and one clean
 * camera move each; people then swap who, the car, the product, the light. Pure and import-free: fillTemplate writes into the state it is
 * given, through the helpers main.js passes in (k), and touches nothing else.
 *   TEMPLATES: [key, name, what is in it, a short name for its tile, the moment (s) its picture shows]
 *   k: { state, fps, uid(), make(type, pos), body(o, key) (a person's build), env(key), seat(item, i, person) (its i-th seat in the item's own frame:
 *        [x, y, z, turn], as acts[].at.seat), beside(person, vehicle, seat) ([x, z] on the floor by that seat's door, and the seconds it takes to get out) }
 * Rules that keep a template working after a swap:
 *   - a moving subject is followed (camera.follow with lookAtId): the camera keys are offsets from where the subject starts, so another
 *     path, speed or body keeps the framing;
 *   - a seat taken or left is stored as the app stores it (acts[].at with on and seat).
 * Units are metres and degrees; people and cars face +Z.
 */
export const TEMPLATES = [
  ['t-walk', 'Walk to camera', 'Someone walks towards us and stops. The camera moves back with them.', null, 3.2],
  ['t-behind', 'Follow behind', 'Someone walks away from us. The camera follows at shoulder height.', null, 4],
  ['t-side', 'Side by side', 'Someone runs across the frame. The camera tracks alongside.', null, 2.5],
  ['t-push', 'Slow push in', 'Someone turns to us as the camera moves in to a close-up.', null, 5.5],
  ['t-orbit', 'Orbit', 'The camera circles someone who stands in the middle.', null, 2.6],
  ['t-talk', 'Conversation', 'Two people talk: a two-shot, and over the shoulder each way.', null, 3],
  ['t-sit', 'Enter and sit', 'Someone walks into a room and sits down. The camera slides with them.', null, 3],
  ['t-car', 'Car drive', 'A car drives along a road. The camera runs beside it, then pulls ahead.', null, 6],
  ['t-product', 'Product', 'A slow, close orbit round an object on a stand.', null, 4],
  ['t-reveal', 'Rise and reveal', 'Someone looks out over a city. The camera rises behind them.', null, 2.4],
  ['t-out', 'Get out of the car', 'A car door opens, and someone gets out and walks off.', 'Get out of the car', 2.1],
];
export const isTemplate = kind => TEMPLATES.some(t => t[0] === kind);
/* the moment a template's picture shows (a starter set: its first frame) */
export const templatePicTime = kind => (TEMPLATES.find(t => t[0] === kind) || [])[4] || 0;

/* the way the man in the first-start slides walks: [x, z] */
export const SLIDE_WALK = [[-2.7, 2.5], [-1.9, 2.1], [-1.1, 1.1], [-0.4, 0.25], [0.35, 0.05]];
/* the clip of the last two slides, one move for both: it begins `lead` seconds into the set's own time (the rain falls before that) and takes `len` (whole seconds) */
export const SLIDE_CLIP = { lead: 4, len: 5 };
const D2R = Math.PI / 180, r3 = v => Math.round(v * 1000) / 1000;
const ROAD = 0.012, TILE = 0.01; /* how high a road and a floor tile stand: what is on them rests there (else it opens as "Can float") */
const HOUSES = ['#b9b2a6', '#a7adb3', '#c2b49c', '#9aa5a0', '#b7a7a0', '#cbc4b6'];
const GREENS = ['#5d8a4a', '#4c7d42', '#6e9650', '#547f4d'];

export function fillTemplate(kind, k) {
  const { state } = k, S = state.settings;
  const snap = t => Math.round(t * k.fps) / k.fps;
  const add = (type, p, m = {}) => {
    const o = k.make(type, p);
    if (m.yaw) o.base.r = [0, m.yaw, 0];
    if (m.s) o.base.s = m.s;
    if (m.color) o.color = m.color;
    if (m.name) o.name = m.name;
    if (m.opts) Object.assign(o.opts, m.opts);
    state.objects.push(o); return o;
  };
  const person = (body, p, m = {}) => { const o = k.make('person', p); k.body(o, body); if (m.yaw) o.base.r = [0, m.yaw, 0]; if (m.color) o.color = m.color; Object.assign(o.opts, m.opts || {}); state.objects.push(o); return o; };
  /* a path at an even pace through [x, z] points at the given speed from t0; hold: they wait at the start. Returns when they arrive */
  const go = (o, pts, speed, t0 = 0, gait = 'walk') => {
    let t = t0; const y = o.base.p[1], key = (t, [x, z]) => ({ t: snap(t), p: [x, y, z], r: [0, 0, 0], s: o.base.s.slice() });
    o.keys = pts.map((q, i) => { if (i) t += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) / speed; return key(t, q); });
    o.base.p = [pts[0][0], y, pts[0][1]]; o.opts.faceTravel = true;
    if (o.type === 'person') { o.opts.evenPace = true; if (gait) o.opts.pose = gait; }
    return snap(t);
  };
  /* camera: poses [t, position, aim, lens]; with a subject the aim is the subject's own, whoever it is */
  const view = (poses, o = {}) => {
    const at = ([t, p, tg, f = 35]) => ({ t: snap(t), p: p.map(r3), tg: tg.map(r3), f, roll: 0, fd: r3(Math.hypot(p[0] - tg[0], p[1] - tg[1], p[2] - tg[2])) });
    const ks = poses.map(at), { t: _, ...base } = ks[0];
    return { ...state.camera, base, keys: ks.length > 1 ? ks : [], lookAtId: o.on ? o.on.id : null, follow: !!o.follow, feel: o.feel || 'gentle', natural: o.natural || 0, lag: o.lag || 0, shake: 0,
      dof: { on: !!o.blur, fstop: o.blur || 2.8, auto: true, strength: 3 } };
  };
  const shot = (length, poses, o) => { S.duration = length; state.camera = view(poses, o); };
  const light = (key, az, el) => { k.env(key); if (az != null) S.sunAz = az; if (el != null) S.sunEl = el; };
  const tree = (x, z, s = 1, i = 0) => add('tree', [x, 0, z], { s: [s, s * 1.08, s], yaw: (i * 67) % 360, color: GREENS[i % GREENS.length] });
  const block = (x, z, w, h, d, i) => add('building', [x, 0, z], { s: [w, h, d], color: HOUSES[i % HOUSES.length] });

  switch (kind) {
    case 't-walk': { /* a pavement: shopfronts on one side, the road on the other */
      light('day', 318, 46); S.groundColor = '#8f9088';
      add('road', [-5.2, 0, -14], { opts: { length: 80 } });
      for (let i = 0; i < 5; i++) block(9.4, -38 + i * 10.6, 1, 0.62 + ((i * 3) % 4) * 0.14, 1.02, i);
      for (let i = 0; i < 4; i++) block(-15.5, -36 + i * 12.5, 1.1, 0.7 + ((i * 2) % 3) * 0.16, 1.1, i + 3);
      for (let i = 0; i < 5; i++) { tree(-0.5, -35 + i * 9, 0.85, i); add('lamp', [-0.6, 0, -30.5 + i * 9], { yaw: -90 }); }
      add('car', [-2.5, ROAD, -20], { yaw: 180, color: '#39627f' }); add('car', [-2.5, ROAD, -12.5], { yaw: 180, color: '#c9ccd0' });
      const p = person('woman', [2, 0, -9.5], { opts: { lookAt: 'camera' } });
      const end = go(p, [[2, -9.5], [2, -2.5]], 1.4);
      shot(6, [[0, [1.45, 1.3, -3.6], [2, 1.36, -9.5]], [end, [1.75, 1.45, -7.05], [2, 1.36, -9.5]]], { on: p, follow: true, natural: 0.6, feel: 'gentle' });
      break;
    }
    case 't-behind': { /* an avenue of trees towards a skyline */
      light('day', 52, 34); S.groundColor = '#7d9163';
      add('plane', [0, 0, -16], { s: [1.05, 1, 17], color: '#b9ad97', name: 'Path' });
      for (let i = 0; i < 9; i++) { const z = 14 - i * 7.4; tree(-4.6 - (i % 3) * 0.3, z, 1.1 + (i % 2) * 0.15, i); tree(4.8 + (i % 2) * 0.35, z - 2.4, 1.05 + (i % 3) * 0.12, i + 2); }
      [[-30, -74, 1.1], [-17, -82, 1.7], [-3, -88, 1.25], [12, -80, 2], [26, -76, 1.35]].forEach(([x, z, h], i) => block(x, z, 1.1, h, 1, i));
      const p = person('man', [0.2, TILE, 8], { yaw: 180 });
      go(p, [[0.2, 8], [-0.25, 2], [0.1, -4], [0, -7]], 1.4, 0);
      shot(8, [[0, [1.0, 1.75, 11.6], [0.2, 1.46, 8]], [8, [0.75, 1.68, 10.1], [0.2, 1.46, 8]]], { on: p, follow: true, natural: 0.8 });
      break;
    }
    case 't-side': { /* a run through a park, near and far things sliding past at different speeds */
      light('day', 310, 38); S.groundColor = '#7d9163';
      add('plane', [0, 0, 0], { s: [18, 1, 0.8], color: '#b9ad97', name: 'Path' });
      for (let i = 0; i < 11; i++) tree(-27 + i * 5.4 + ((i * 7) % 3) * 0.6, -4.6 - ((i * 5) % 4) * 1.5, 1.1 + ((i * 3) % 4) * 0.14, i);
      for (let i = 0; i < 7; i++) block(-54 + i * 18, -52, 1.25, 0.7 + ((i * 5) % 4) * 0.4, 1, i);
      for (let i = 0; i < 6; i++) add('lamp', [-24 + i * 9, 0, -1.9]);
      const p = person('man', [-11, TILE, 0], { color: '#e0662a', yaw: 90 });
      go(p, [[-11, 0], [11.4, 0]], 3.5, 0, 'run'); /* (the path ends after the shot does: still running at the last frame) */
      shot(6, [[0, [-11.6, 1.15, 6.6], [-11, 1.46, 0], 36], [6, [-9.6, 1.15, 6.1], [-11, 1.46, 0], 36]], { on: p, follow: true, natural: 0.6 });
      break;
    }
    case 't-push': { /* one person, a soft street far behind */
      light('overcast'); S.groundColor = '#868a88';
      for (let i = 0; i < 6; i++) block(-30 + i * 12, -26 - (i % 2) * 5, 1.05, 0.7 + ((i * 3) % 4) * 0.2, 1, i);
      [[-5.5, -9], [-2.4, -13], [3.4, -10.5], [6.5, -8], [9.5, -13], [-9.5, -12]].forEach(([x, z], i) => tree(x, z, 1.05 + (i % 3) * 0.15, i));
      for (const x of [-7.2, 1.2, 8.2]) add('lamp', [x, 0, -7.5]);
      const p = person('woman', [0, 0, 0], { opts: { faceTravel: false } });
      p.base.r = [0, 48, 0]; p.keys = [[0, 48], [1.8, 48], [3, 6], [7, 6]].map(([t, y]) => ({ t: snap(t), p: [0, 0, 0], r: [0, y, 0], s: [1, 1, 1] }));
      shot(7, [[0, [0.25, 1.42, 4.3], [0, 1.28, 0], 42], [6.4, [0.1, 1.55, 1.62], [0, 1.53, 0], 50]], { blur: 2.8, feel: 'gentle', natural: 0.3 });
      break;
    }
    case 't-orbit': { /* an open square, with something different behind them all the way round */
      light('sunset', 28, 36); S.ambInt = 0.8; S.sunColor = '#ffd2a3'; S.fogDensity = 0.008; S.groundColor = '#8b7f72';
      add('plane', [0, 0, 0], { s: [3.4, 1, 3.4], color: '#b8ab98', name: 'Square' });
      for (let i = 0; i < 12; i++) { const a = i * 30 * D2R; block(Math.sin(a) * 31, Math.cos(a) * 31, 1.05, 0.65 + ((i * 5) % 4) * 0.28, 1.05, i); }
      for (let i = 0; i < 8; i++) { const a = (i * 34 + 242) * D2R; /* (none behind the face) */ tree(Math.sin(a) * 13, Math.cos(a) * 13, 1.05 + (i % 3) * 0.14, i); }
      for (let i = 0; i < 5; i++) { const a = (i * 72 + 40) * D2R; add('lamp', [Math.sin(a) * 10, 0, Math.cos(a) * 10], { yaw: i * 72 + 220 }); }
      const p = person('man', [0, TILE, 0], { opts: { pose: 'pockets' } }), n = 8, poses = [];
      for (let i = 0; i <= n; i++) { const a = (-65 + i * 25) * D2R; poses.push([i, [Math.sin(a) * 3, 1.5 - i * 0.03, Math.cos(a) * 3], [0, 1.46, 0]]); }
      shot(8, poses, { on: p, follow: true, natural: 0.4 });
      break;
    }
    case 't-talk': {
      light('overcast', 320, 48); S.groundColor = '#7f8a76';
      add('plane', [0, 0, 0], { s: [6, 1, 0.9], color: '#b1a893', name: 'Path' });
      [[-7, -6], [-4, -9], [-0.6, -7.5], [3.2, -9.5], [6.4, -6.5], [9.6, -9], [-10.5, -9], [-9, 3.2], [-12, -2.6], [9, 3], [12, -2.6]].forEach(([x, z], i) => tree(x, z, 1.1 + (i % 3) * 0.14, i));
      for (let i = 0; i < 5; i++) block(-28 + i * 14, -30, 1.1, 0.7 + ((i * 3) % 4) * 0.2, 1, i);
      block(-30, 2, 1, 0.9, 1.2, 1); block(30, 0, 1, 1.05, 1.2, 4);
      add('lamp', [-3.2, 0, -2.6]); add('lamp', [4.6, 0, -2.6]);
      const a = person('man', [-0.6, TILE, 0], { yaw: 90, opts: { pose: 'talk' } }), b = person('woman', [0.6, TILE, 0], { yaw: -90 });
      a.opts.lookAt = b.id; b.opts.lookAt = a.id;
      a.acts = [{ t: snap(4), pose: 'stand' }]; b.acts = [{ t: snap(4), pose: 'talk' }, { t: snap(7.4), pose: 'stand' }];
      shot(8, [[0, [0.15, 1.36, 4.5], [0, 1.02, 0], 35], [8, [0, 1.46, 2.75], [0, 1.36, 0], 35]], { blur: 2.8, natural: 0.3 });
      const two = state.camera, over = (s, h, aim) => view([[0, [-1.42 * s, h, 0.62], [0.6 * s, aim, -0.02], 45], [8, [-1.3 * s, h - 0.02, 0.56], [0.6 * s, aim, -0.02], 45]], { blur: 2.8, natural: 0.3 });
      state.shots = [['Two-shot', two], ['Over his shoulder', over(1, 1.68, 1.47)], ['Over her shoulder', over(-1, 1.6, 1.58)]].map(([name, camera]) => ({ id: k.uid(), name, camera: JSON.parse(JSON.stringify(camera)), duration: 8, plate: null }));
      state.shotId = state.shots[0].id;
      break;
    }
    case 't-sit': { /* a living room with a doorway in the back wall */
      light('studio', 40, 50); S.groundColor = '#77716a';
      const wall = '#d9d1c3', W = (x, z, w, yaw = 0, h = 2.7, y = 0) => add('wall', [x, y || TILE, z], { s: [w / 4, h / 3, 1], yaw, color: wall, ...(y ? { opts: { free: true } } : {}) });
      add('plane', [0.2, 0, -1], { s: [2.1, 1, 2.1], color: '#a07f60', name: 'Floor' });
      W(-3.55, -3, 0.9); W(1.05, -3, 6.3); W(-2.6, -3, 1, 0, 0.6, 2.1); W(-4, -0.9, 4.4, 90); W(4.2, -0.9, 4.4, 90); add('wall', [-2.6, TILE, -5], { s: [0.8, 0.9, 1], color: '#8d9a94' });
      add('plane', [0.75, 0.006, -0.75], { s: [0.8, 1, 0.62], color: '#c7b9a2', name: 'Rug', opts: { free: true } });
      const sofa = add('sofa', [0.75, TILE, -2.2], { color: '#4f6a78' });
      add('table', [0.75, TILE + 0.006, -0.35], { s: [0.75, 0.55, 0.75], color: '#6b4a32', name: 'Coffee table' });
      add('chair', [3, TILE, -0.9], { yaw: -70 }); add('tree', [3.75, TILE, -2.5], { s: [0.36, 0.42, 0.36], name: 'Plant' });
      add('box', [0.75, 1.38, -2.88], { s: [1.2, 0.7, 0.04], color: '#3c5560', name: 'Picture', opts: { free: true } });
      add('cylinder', [-0.75, TILE, -2.45], { s: [0.5, 0.5, 0.5], color: '#6b4a32', name: 'Side table' }); add('cone', [-0.75, 0.5, -2.45], { s: [0.34, 0.42, 0.34], color: '#f1dfb4', name: 'Table lamp', opts: { free: true } });
      const p = person('woman', [-2.6, TILE, -4.2]);
      const there = go(p, [[-2.6, -4.2], [-2.55, -2.3], [-1.5, -1.25], [0.2, -1.25]], 1.25);
      const sit = snap(there + 0.15), seat = [0, 0, 0.06, 0];
      p.acts = [{ t: sit, pose: 'sit', at: { p: [0.75, TILE, -2.14], yaw: 0, on: sofa.id, seat } }];
      shot(8, [[0, [-1.5, 1.5, 3.1], [-2.1, 1.15, -2.6], 28], [there, [0.1, 1.4, 2.2], [0.15, 1.1, -1.7], 30], [8, [0.6, 1.2, 1.25], [0.72, 0.95, -2.1], 35]], { natural: 0.4 });
      break;
    }
    case 't-car': { /* a straight country road at the end of the day */
      light('sunset', 70, 22); S.fogDensity = 0.011; S.ambInt = 0.9; S.groundColor = '#8b7a58';
      add('road', [0, 0, 60], { opts: { length: 300 } });
      for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1; tree(-(8.5 + ((i * 7) % 5) * 2.6) * s + (s < 0 ? 5 : 0), -45 + i * 8.6, 1.1 + ((i * 3) % 4) * 0.2, i); }
      for (let i = 0; i < 12; i++) add('rock', [(i % 2 ? 1 : -1) * (9.6 + (i % 3) * 2.2), 0, -34 + i * 17], { s: [1.4 + (i % 3) * 0.6, 1.2 + (i % 2) * 0.5, 1.5], yaw: i * 50 });
      [[-28, 30], [-34, 110], [31, 75], [36, 165]].forEach(([x, z], i) => add('house', [x, 0, z], { yaw: x < 0 ? 90 : -90, color: HOUSES[i] }));
      const car = add('car', [-1.9, ROAD, -40], { color: '#b3262b' });
      const d = person('man', [0.4, 0, -0.28]); seatIn(d, car, 0, 'drive');
      go(car, [[-1.9, -40], [-1.9, 88]], 14.5);
      shot(8, [[0, [4.6, 1.05, -42.6], [-1.9, 0.75, -40], 35], [4, [4.4, 0.9, -38.6], [-1.9, 0.75, -40], 35], [8, [1.5, 0.85, -32.2], [-1.9, 0.75, -40], 35]], { on: car, follow: true, natural: 0.5 });
      break;
    }
    case 't-product': { /* a small studio set; the bottle is three shapes in one group, to swap for a model of their own */
      light('studio', 50, 46); S.sky = '#c9b8a6'; S.groundColor = '#c9b8a6'; S.gridOn = false;
      for (const [x, z, w, yaw] of [[0, -5, 3.5, 0], [-5, 0, 3.5, 90], [5, 0, 3.5, 90]]) add('wall', [x, 0, z], { s: [w, 1.6, 1], yaw, color: '#d3c4b3', name: 'Backdrop' });
      add('cylinder', [0, 0, 0], { s: [0.62, 0.8, 0.62], color: '#e9dfd2', name: 'Stand' });
      add('cylinder', [-0.62, 0, -0.5], { s: [0.5, 1.12, 0.5], color: '#b98f78', name: 'Column' });
      add('box', [0.86, 0, -0.5], { s: [0.5, 0.82, 0.5], color: '#a9b3a2', yaw: 22, name: 'Block' }); add('sphere', [0.86, 0.82, -0.5], { s: [0.2, 0.2, 0.2], color: '#d9a441', opts: { free: true } });
      const gid = 'g' + k.uid(), part = (type, y, s, color, name) => { const o = add(type, [0, y, 0], { s, color, name, opts: { free: true } }); o.grp = gid; return o; };
      const b = part('cylinder', 0.8, [0.17, 0.24, 0.17], '#1f5a63', 'Bottle'); part('cylinder', 1.04, [0.07, 0.05, 0.07], '#d8c7a3', 'Neck'); part('cylinder', 1.09, [0.1, 0.08, 0.1], '#2a2320', 'Cap');
      state.groups = { ...(state.groups || {}), [gid]: { name: 'Product' } };
      const poses = []; for (let i = 0; i <= 6; i++) { const a = (-48 + i * 16) * D2R, r = 1.3 - i * 0.025; poses.push([i, [Math.sin(a) * r, 1.2 - i * 0.015, Math.cos(a) * r], [0, 0.975, 0], 50]); }
      shot(6, poses, { blur: 4 });
      break;
    }
    case 't-reveal': { /* a rooftop over a city */
      light('sunset', 200, 5.5); S.groundColor = '#6d655c'; S.fogDensity = 0.009;
      add('building', [0, 0, 5], { s: [1.3, 1, 1.3], color: '#9d958a', name: 'Rooftop' });
      add('plane', [0, 18, 5], { s: [3.25, 1, 3.25], color: '#a59c90', name: 'Roof', opts: { free: true } });
      for (const [x, z, sx, sz] of [[0, -1.35, 13, 0.25], [-6.4, 5, 0.25, 12.8], [6.4, 5, 0.25, 12.8]]) add('box', [x, 18, z], { s: [sx, 0.45, sz], color: '#8b8378', name: 'Ledge', opts: { free: true } });
      let i = 0; for (let row = 0; row < 6; row++) for (let c = -4; c <= 4; c++) { const x = c * 17 + (row % 2) * 8, z = -22 - row * 19; block(x, z, 1.05, 0.35 + ((i * 7 + row * 3) % 9) * 0.1 + (Math.abs(x) < 12 && row > 2 ? 0.35 : 0), 1.05, i++); }
      const p = person('woman', [0, 18.01, -0.45], { yaw: 180, opts: { pose: 'pockets', free: true } });
      shot(8, [[0, [0.55, 19.75, 1.5], [0.05, 19.55, -0.45], 35], [2, [0.5, 19.95, 2.3], [0.02, 19.45, -1.5], 32], [8, [0, 26.5, 13], [0, 19.6, -20], 24]], { feel: 'gentle', natural: 0.4 });
      break;
    }
    case 'slides': { /* not a template: the scene in the first-start slides (src/slides.js) */
      light('day', 322, 44); S.groundColor = '#bdb3a4'; S.ambInt = 1.15;
      for (let i = 0; i < 6; i++) block(-27 + i * 11.5, -19 - (i % 2) * 2, 1.05, 0.5 + ((i * 3) % 4) * 0.08, 0.9, i + 2);
      [[-8.6, -3.4], [-5.8, -7.2], [-3.1, -7.8], [-0.2, -7], [2.6, -7.6], [5.2, -5.6], [7.8, -3.4], [-10.5, 0.5], [9.6, 0.6]].forEach(([x, z], i) => tree(x, z, 1 + (i % 3) * 0.12, i));
      add('car', [-3.7, 0, -3.6], { yaw: 68, color: '#b3262b' }); add('table', [1.35, 0, 0], { s: [0.8, 1, 0.9], color: '#a8713f' });
      const p = person('man', [-2.7, 0, 2.5]), q = person('woman', [2.5, 0, 0], { yaw: -90, opts: { faceTravel: false } });
      const end = go(p, SLIDE_WALK, 1.05); p.acts = [{ t: end, pose: 'talk' }]; p.opts.lookAt = q.id; q.opts.lookAt = p.id;
      shot(8, [[0, [-1.5, 1.5, 4], [0.6, 1.05, 0], 26], [4, [1.5, 1.5, 3.5], [1.35, 1.1, 0], 30], [8, [3.9, 1.5, 1.9], [1.4, 1.15, 0], 30]]);
      break;
    }
    case 'slides-ask': { /* the Assistant's slide (Ali, 2026-12-30: "use a cooler example"): what its request asks for */
      light('night'); S.ambInt = 0.75; S.groundColor = '#3a4048'; S.sky = '#070c18'; S.fog = false; S.weather = { fall: 'rain', amount: 0.6 };
      add('road', [0, 0, -70], { opts: { length: 220 } }); add('road', [0, 0, -184], { yaw: 90, opts: { length: 160 } }); /* the street runs on until it meets another, far off; nothing stands on either */
      for (const x of [-5.25, 5.25]) add('plane', [x, 0, -70], { s: [0.625, 1, 55], color: '#6b7078', name: 'Pavement' });
      /* near the camera one by one, far off three times as deep; behind the camera outside (z over 12, seen through the shot camera only) last */
      for (const [i, [z, deep]] of [[10.4, 1], [-0.2, 1], [-10.8, 1], [-21.4, 1], [-42, 3], [-73, 3], [-104, 3], [-137, 3.3], [21, 1], [42, 3]].entries()) for (const x of [-11.6, 11.6]) block(x, z, 1, 0.6 + ((i * 5 + (x > 0 ? 2 : 0)) % 4) * 0.17, deep, i + (x > 0 ? 3 : 0));
      for (let i = 0; i < 5; i++) add('building', [-52 + i * 26, 0, -198 - (i % 2) * 6], { s: [2.6, 0.9 + ((i * 5) % 4) * 0.25, 1], color: '#151b28' }); /* (dark roofs beyond it: every sky is pale at the horizon, and shone at the end of the street like a wall) */
      for (const z of [8.5, 1, -6.5, -14, -21.5, 16, 23.5]) for (const x of [-4.6, 4.6]) add('lamp', [x, 0, z], { yaw: x < 0 ? 90 : -90 });
      for (const [i, z] of [4.75, -2.75, -10.25, -17.75, -25.25, 12.25, 19.75].entries()) for (const x of [-5.5, 5.5]) tree(x, z, 0.8 + ((i + (x > 0 ? 1 : 0)) % 3) * 0.07, i + (x > 0 ? 2 : 0));
      const police = { color: '#e9ecef', opts: { police: true } }; /* a road block: each across its own lane, one behind the other */
      add('car', [-1.5, ROAD, -6.6], { yaw: 72, ...police }); add('car', [1.5, ROAD, -11], { yaw: -72, ...police });
      /* the camera stays level with him while it goes round, from behind him to his face: a key each half second, with its slow start and stop in them */
      const { lead, len } = SLIDE_CLIP, z0 = 1.6, z1 = -1.2, p = person('man', [0, ROAD, z0], { yaw: 180, color: '#d9a441' }), end = go(p, [[0, z0], [0, z1]], 1, lead); p.acts = [{ t: end, pose: 'stand' }];
      shot(lead + len, Array.from({ length: len * 2 + 1 }, (_, i) => { const u = snap(i / 2), k = u / len, a = (52 - k * k * (3 - 2 * k) * 186) * D2R, q = Math.min(1, u / (z0 - z1)), z = z0 + (z1 - z0) * q * q * (3 - 2 * q); return [lead + u, [Math.sin(a) * 2.9, 1.5, z + Math.cos(a) * 2.9], [0, 1.25, z], 30]; }));
      break;
    }
    case 't-out': { /* parked at the kerb; the near door is the passenger's */
      light('day', -60, 44); S.groundColor = '#8f9088';
      add('road', [1.2, 0, 0], { opts: { length: 70 } });
      for (let i = 0; i < 5; i++) block(13, -26 + i * 12, 1.1, 0.75 + ((i * 3) % 4) * 0.18, 1.1, i);
      for (let i = 0; i < 3; i++) block(-13.5, -34 + i * 11, 1, 0.8 + (i % 2) * 0.25, 1, i + 2);
      for (let i = 0; i < 4; i++) tree(-4.1, -25 + i * 7, 0.95, i);
      add('lamp', [-3.6, 0, -7.4], { yaw: 90 }); add('car', [-1.5, ROAD, -11], { color: '#c9ccd0' });
      const car = add('car', [-1.5, ROAD, 0], { color: '#34424d', opts: { kind: 'suv' } });
      const d = person('man', [0, 0, 0]); seatIn(d, car, 0, 'drive');
      const p = person('woman', [0, 0, 0], { color: '#d8cdbd' }), seat = k.seat(car, 1, p);
      const f = r3(1 / k.fps), out = snap(1), wp = [r3(-1.5 + seat[0]), seat[1], seat[2]], spot = k.beside(p, car, seat);
      p.acts = [{ t: f, pose: 'sit', start: true, at: { p: wp, yaw: 0, on: car.id, seat } }, { t: out, pose: 'walk' }];
      p.opts.pose = 'stand'; p.opts.faceTravel = true; p.opts.evenPace = true; p.base.p = [spot[0], 0, spot[1]];
      const clear = snap(out + spot[2]), path = [[out, spot[0], spot[1]], [clear, spot[0], spot[1]], [clear + 1.5, spot[0] - 1.5, spot[1] + 1.1], [clear + 3.9, spot[0] - 2.1, spot[1] + 4.2]];
      p.keys = [{ t: 0, p: p.base.p.slice(), r: [0, 0, 0], s: [1, 1, 1] }, { t: snap(out - 1 / k.fps), p: p.base.p.slice(), r: [0, 0, 0], s: [1, 1, 1] }, ...path.map(([t, x, z], i) => ({ t: snap(t), p: [r3(x), 0, r3(z)], r: [0, 0, 0], s: [1, 1, 1], ...(i ? {} : { out: true }) }))];
      shot(8, [[0, [-7.5, 1, 4.1], [-1.9, 0.95, 0.2], 35], [clear, [-7.2, 1.15, 4.6], [-2.5, 1.1, 0.1], 35], [7.4, [-6.2, 1.45, 7.6], [spot[0] - 2.1, 1.3, spot[1] + 4.2], 35]], { natural: 0.6 });
      break;
    }
  }
  /* somebody in a vehicle for the whole shot: they ride with it */
  function seatIn(o, car, i, pose) { const s = k.seat(car, i, o); o.parent = car.id; o.base = { p: [s[0], s[1], s[2]], r: [0, 0, 0], s: [1, 1, 1] }; Object.assign(o.opts, { pose, seated: car.id, faceTravel: false }); }
}

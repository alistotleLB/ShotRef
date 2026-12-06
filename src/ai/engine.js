/* Runs the AI assistant's building actions (tools.js) against the scene. Import-free apart from kits.js: main.js hands in `host`.
 * Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 *
 *   const eng = createEngine(host)
 *   eng.run(name, input) -> { ok, text, say, changed, content? } (a Promise for look_through_camera)   one tool call; text is what the model reads back, say the chat's build-list
 *                                                   line in plain words (null for look_at_scene); never put into the page as markup
 *   eng.finish()         -> bool                     after all the calls of one answer: one undo step if anything changed
 *   eng.finish(true)                                 the same at the very end of an answer: also drops recipes this answer made that nothing uses
 *
 * The engine edits `state` directly (plain JSON), never through the UI functions: no toasts, no placing mode. host.commit() then
 * rebuilds the views and makes the undo step, so Ctrl+Z takes a whole answer back.
 *
 * host: { state (getter), CATALOG, BODIES, POSES: {key: {label, seat?, loco?}}, ENVS: [keys], ASPECTS: [keys], SHIRTS,
 *         makeObject(type, p), nextName(label), uid(), clone, sitPose(p), fps(), duration(),
 *         setEnv(k), setSky({ clouds, look, tod, sunFrom }) (the sky and sun over the preset, see set_scene), SKY: { covers, looks, sides } (the words set_scene takes), isVehicle(o),
 *         projectKit(kit), seat(person, item, pose) -> string|null, poseAt(person, pose, t),
 *         aimPoint(o) -> [x,y,z], ensureShots(), syncShot(), loadShot(s), activeShot(), evalCamRaw(),
 *         sceneText() -> string, busy() -> string|null, show() (draw the scene as it is now, no undo step), commit(), historyAt(),
 *         worldPose(o, t) / localPose(o, worldPose, t)  (an item riding on another stores its pose in the parent's frame),
 *         detach(o) (optional: attachTo(o, null), stop riding and keep the place in the world), removeObjects(idSet), snapshot() / restore(snap) (the editable parts of state, for all-or-nothing calls),
 *         lookThrough(t, mode) / lookStrip(thorough) (the camera's picture, see look below),
 *         angleShots([pose + name]) -> [{ jpeg, people }] (each proposed angle's picture at the playhead, see suggest below), time() }
 */
import { normalizeKit, kitSize } from '../kits.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fin = v => typeof v === 'number' && Number.isFinite(v);
const r4 = v => Math.round(v * 1e4) / 1e4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HEX = /^#[0-9a-f]{6}$/i;
const REACH = 500; /* metres from the middle: anything further is a mistake */
/* own keys only: a name such as "constructor" from the model never matches a built-in */
const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
const okColor = c => typeof c === 'string' && HEX.test(c.trim());
const vec3 = v => Array.isArray(v) && v.length === 3 && v.every(fin);
const fmt = v => String(r4(v));
const where = p => fmt(p[0]) + ', ' + fmt(p[1]) + ', ' + fmt(p[2]);

class InputError extends Error {}
/* "A", "A and B", "A, B and C", "6 items" (for the chat's build list) */
const listNames = l => l.length > 4 ? l.length + ' items' : l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || '';
/* how a camera sits, in an operator's words */
const camWords = b => { const y = b.p[1], dy = b.tg[1] - y, d = Math.hypot(b.tg[0] - b.p[0], b.tg[2] - b.p[2]) || 1, tilt = Math.atan2(dy, d) * 180 / Math.PI; return y < 0.9 ? 'low' : y > 3 || tilt < -30 ? 'high' : 'eye level'; };
/* what a failed call was trying to do, for the build list */
const FAIL_SAY = { add_items: "Couldn't add items", change_items: "Couldn't change items", remove_items: "Couldn't remove items", seat_person: "Couldn't seat them", set_path: "Couldn't set the path", add_action: "Couldn't add the action", make_model: "Couldn't make the model", set_camera: "Couldn't place the camera", set_camera_move: "Couldn't set the camera move", set_scene: "Couldn't change the scene", add_shot: "Couldn't add the shot", suggest_angles: "Couldn't suggest angles" };
const bad = msg => { throw new InputError(msg); };

export function createEngine(host) {
  let dirty = false, say = null;
  const madeKits = new Set(); /* recipes make_model added during this answer (ids), for dropping the unused ones when it ends */ /* say: this call's line for the chat's build list (plain words, no ids) */
  const S = () => host.state;
  /* an item by id, or by exact name (case-insensitive) when no id matches */
  function find(ref, what = 'item') {
    if (typeof ref !== 'string' || !ref.trim()) bad('Give the ' + what + "'s id or name.");
    const objs = S().objects, r = ref.trim(), byId = objs.find(x => x.id === r);
    if (byId) return byId;
    const named = objs.filter(x => x.name.toLowerCase() === r.toLowerCase());
    if (named.length > 1) bad(named.length + ' items are named "' + r + '": use the id (' + named.slice(0, 12).map(x => x.id).join(', ') + ').');
    if (!named.length) bad('There is no ' + what + ' "' + r + '". Call look_at_scene for the ids.');
    return named[0];
  }
  /* another item already has this name (case-insensitive) */
  const nameTaken = (nm, o) => S().objects.some(x => x !== o && x.name.toLowerCase() === nm.toLowerCase());
  /* what the app's own Stand up does (main.js standPerson), without its toast or undo step: out of the car they sit in (keeping their
     place in the world), feet on the floor, no seat, a standing pose. False when they were not seated. host.detach(o) is attachTo(o, null). */
  function standUp(o) {
    if (o.type !== 'person' || !o.opts.seated) return false;
    const par = o.parent && S().objects.find(x => x.id === o.parent);
    if (par && (par.type === 'car' || host.isVehicle(par) || par.id === o.opts.seated)) {
      if (host.detach) host.detach(o);
      else { /* the same as attachTo(o, null): every key keeps its world pose, the base becomes the world pose at 0 s */
        const ks = o.keys.map(k => ({ k, w: host.worldPose(o, k.t) })), b = host.worldPose(o, 0);
        delete o.parent;
        o.base = { p: b.p.map(r4), r: b.r.map(r4), s: b.s.map(r4) };
        for (const { k, w } of ks) { k.p = w.p.map(r4); k.r = w.r.map(r4); }
      }
    }
    o.opts.seated = null;
    if (host.sitPose(o.opts.pose)) o.opts.pose = 'stand';
    if (!o.parent) { o.base.p[1] = 0; for (const k of o.keys) k.p[1] = 0; } /* on the floor (the ground rule then settles them on what is under them) */
    return true;
  }
  const yawOf = v => r4(((v % 360) + 540) % 360 - 180);
  function place(x, z, y) {
    if (!fin(x) || !fin(z)) bad('x and z must be numbers (metres).');
    if (Math.abs(x) > REACH || Math.abs(z) > REACH) bad('That place is more than ' + REACH + ' m from the middle.');
    return [r4(x), fin(y) ? r4(clamp(y, -50, 200)) : 0, r4(z)];
  }
  function scaleOf(s) {
    if (fin(s)) s = [s, s, s];
    if (!vec3(s)) bad('scale must be a number or [x, y, z].');
    return s.map(v => r4(clamp(Math.abs(v), 0.01, 100)));
  }
  /* the look and pose fields shared by add_items and change_items */
  function applyLook(o, it, fresh = false) { /* fresh: a new item (add_items), whose name is made free instead of refused */
    const person = o.type === 'person';
    if (it.name != null) {
      if (typeof it.name !== 'string' || !it.name.trim()) bad('name must be text.');
      const nm = it.name.trim().slice(0, 60);
      if (nm !== o.name && nameTaken(nm, o)) {
        if (!fresh) bad('Another item is already named "' + nm + '": choose a different name.');
        let n = 2; while (nameTaken(nm.slice(0, 56) + ' ' + n, o)) n++; /* a new item gets a free name instead: "Chair 2" */
        o.name = nm.slice(0, 56) + ' ' + n;
      } else o.name = nm;
    }
    if (it.color != null) { if (!okColor(it.color)) bad('color must be #rrggbb.'); o.color = it.color.trim().toLowerCase(); }
    if (it.scale != null) { o.base.s = scaleOf(it.scale); for (const k of o.keys) k.s = o.base.s.slice(); }
    if (person) {
      if (it.body != null) {
        const b = own(host.BODIES, it.body); if (!b) bad('body must be man, woman or child.');
        Object.assign(o.opts, { body: it.body, height: b.height, pants: b.pants, hair: b.hair, skin: b.skin });
        if (it.shirt == null && it.color == null) o.color = b.color;
      }
      if (it.height != null) { if (!fin(it.height)) bad('height must be metres.'); o.opts.height = r4(clamp(it.height, 0.8, 2.2)); }
      for (const [k, f] of [['shirt', null], ['trousers', 'pants'], ['hair', 'hair'], ['skin', 'skin']]) {
        if (it[k] == null) continue;
        if (!okColor(it[k])) bad(k + ' must be #rrggbb.');
        if (f) o.opts[f] = it[k].trim().toLowerCase(); else o.color = it[k].trim().toLowerCase();
      }
      if (it.pose != null) {
        const p = own(host.POSES, it.pose); if (!p) bad('Unknown pose "' + it.pose + '". Poses: ' + Object.keys(host.POSES).join(', ') + '.');
        const seated = host.sitPose(it.pose);
        if (seated && !o.opts.seated) bad('"' + it.pose + '" needs a seat: use seat_person.');
        if (!seated) standUp(o); /* a standing pose gets them up out of the seat, as Stand up does */
        o.opts.pose = it.pose;
      }
      if (it.looks_at != null) {
        if (it.looks_at === '' ) delete o.opts.lookAt;
        else if (it.looks_at === 'camera') o.opts.lookAt = 'camera';
        else { const t = find(it.looks_at, 'thing to look at'); if (t.id === o.id) bad('A person cannot look at themselves.'); o.opts.lookAt = t.id; }
      }
    } else for (const k of ['body', 'height', 'pose', 'shirt', 'trousers', 'hair', 'skin', 'looks_at']) if (it[k] != null) bad(k + ' is for people only.');
    if (it.convertible != null || it.police != null) {
      if (o.type !== 'car') bad('convertible and police are for cars only.');
      if (it.convertible != null) { o.opts.convertible = !!it.convertible; o.opts.cockpit = 1; }
      if (it.police != null) o.opts.police = !!it.police;
    }
    if (it.light != null) { if (o.type !== 'trafficlight' || !['red', 'amber', 'green'].includes(it.light)) bad('light is red, amber or green, for traffic lights.'); o.opts.light = it.light; }
  }

  const tools = {
    look_at_scene: () => host.sceneText(),

    add_items({ items }) {
      if (!Array.isArray(items) || !items.length) bad('items must be a list.');
      const made = [];
      for (const it of items.slice(0, 60)) {
        if (!isObj(it)) bad('Each item must be an object.');
        let type = it.type, kit = null;
        if (type === 'custom' || type === 'kit') {
          kit = (S().kits || []).find(k => k.id === it.model_id);
          if (!kit) bad('No custom model "' + it.model_id + '". make_model returns the model_id.');
          type = 'kit';
        } else if (!own(host.CATALOG, type) || ['kit', 'model', 'image'].includes(type)) bad('Unknown type "' + type + '". For anything not in the list, make it with make_model first. Types: ' + Object.keys(host.CATALOG).filter(k => !['kit', 'model', 'image'].includes(k)).join(', ') + ', or custom.');
        const o = host.makeObject(type, place(it.x, it.z, it.y));
        if (fin(it.turn)) o.base.r = [0, yawOf(it.turn), 0];
        if (type === 'person') {
          const b = own(host.BODIES, it.body) || host.BODIES.man, n = S().objects.filter(q => q.type === 'person' && (q.opts.body || 'man') === (it.body || 'man')).length;
          Object.assign(o.opts, { body: own(host.BODIES, it.body) ? it.body : 'man', height: b.height, pants: b.pants, hair: b.hair, skin: b.skin });
          o.color = n ? host.SHIRTS[(n + 2) % host.SHIRTS.length] : b.color; o.name = host.nextName(b.label);
          if (it.y == null) o.base.p[1] = 0;
        }
        if (kit) { o.opts.kit = kit.id; o.name = host.nextName(kit.name); }
        if (type === 'mark') { o.opts.letter = String.fromCharCode(65 + (S().objects.filter(q => q.type === 'mark').length % 26)); o.name = 'Mark ' + o.opts.letter; }
        if (it.y != null) o.opts.free = true;
        const { body, ...rest } = it; void body;
        S().objects.push(o); dirty = true;
        try { applyLook(o, rest, true); } catch (e) { S().objects.splice(S().objects.indexOf(o), 1); throw e; }
        made.push(o);
      }
      say = 'Added ' + listNames(made.map(o => o.name));
      return 'Added ' + made.map(o => o.name + ' (id ' + o.id + ') at ' + where(o.base.p)).join('; ') + '.';
    },

    change_items({ items }) {
      if (!Array.isArray(items) || !items.length) bad('items must be a list.');
      const out = [];
      for (const it of items.slice(0, 60)) {
        if (!isObj(it)) bad('Each item must be an object.');
        const o = find(it.id);
        if (o.locked) bad(o.name + ' is locked by the user: ask before changing it.');
        if (it.x != null || it.z != null) standUp(o); /* moved somewhere else: they get up first (a seated person can only sit where the seat is) */
        if (it.x != null || it.z != null || it.y != null || fin(it.turn)) {
          /* the scene text gives places in the world: an item riding on another stores them in its parent's frame */
          const w = host.worldPose(o, 0), p = place(it.x != null ? it.x : w.p[0], it.z != null ? it.z : w.p[2], it.y != null ? it.y : w.p[1]);
          if (it.y == null) p[1] = w.p[1];
          const l = host.localPose(o, { p, r: [w.r[0], fin(it.turn) ? yawOf(it.turn) : w.r[1], w.r[2]], s: w.s }, 0), cur = host.localPose(o, w, 0);
          const d = [0, 1, 2].map(i => l.p[i] - cur.p[i]), dy = l.r[1] - cur.r[1];
          o.base = { p: o.base.p.map((v, i) => r4(v + d[i])), r: [o.base.r[0], r4(o.base.r[1] + dy), o.base.r[2]], s: o.base.s.slice() };
          for (const k of o.keys) { k.p = k.p.map((v, i) => r4(v + d[i])); k.r = [k.r[0], r4(k.r[1] + dy), k.r[2]]; } /* the whole path moves with it */
          if (it.y != null) o.opts.free = true;
        }
        if (it.visible != null) o.visible = !!it.visible;
        applyLook(o, it);
        dirty = true; out.push(o.name);
      }
      say = 'Changed ' + listNames(out);
      return 'Changed ' + out.join(', ') + '.';
    },

    remove_items({ ids }) {
      if (!Array.isArray(ids) || !ids.length) bad('ids must be a list.');
      const gone = ids.map(r => find(r));
      for (const o of gone) if (o.locked) bad(o.name + ' is locked by the user: ask before deleting it.');
      host.removeObjects(new Set(gone.map(o => o.id))); /* as Delete does: riders and cameras keep their place, references go */
      dirty = true;
      say = 'Removed ' + listNames(gone.map(o => o.name));
      return 'Removed ' + gone.map(o => o.name).join(', ') + '.';
    },

    seat_person({ person, on, pose }) {
      const p = find(person, 'person'), item = find(on, 'seat');
      if (p.type !== 'person') bad(p.name + ' is not a person.');
      if (p.locked) bad(p.name + ' is locked by the user.');
      if (pose != null && pose !== 'sit' && pose !== 'drive') bad('pose is sit or drive.');
      host.commitViews(); /* seats are read from the drawn items */
      const msg = host.seat(p, item, pose || 'sit');
      if (msg) bad(msg);
      dirty = true;
      say = p.name + (pose === 'drive' ? ' drives ' : ' sits on ') + item.name;
      return p.name + ' sits on ' + item.name + (p.parent === item.id ? ' and rides along with it' : '') + '.';
    },

    set_path({ id, points, pose, even_pace }) {
      const o = find(id);
      if (o.locked) bad(o.name + ' is locked by the user.');
      if (!Array.isArray(points)) bad('points must be a list.');
      if (points.length) standUp(o); /* a path gets a seated person up first */
      const end = host.duration(), fps = host.fps(), w0 = host.worldPose(o, 0);
      if (!points.length) { o.keys = []; delete o.opts.evenPace; dirty = true; say = o.name + ' stays in place'; return o.name + ' stays still now.'; }
      const pts = points.slice(0, 40).map(q => {
        if (!isObj(q) || !fin(q.t)) bad('Each point needs t (seconds), x and z.');
        if (q.t < 0 || q.t > end + 1e-6) bad('t must be between 0 and the shot length (' + fmt(end) + ' s). Use set_scene to make the shot longer.');
        return { t: Math.round(q.t * fps) / fps, p: place(q.x, q.z, fin(q.y) ? q.y : w0.p[1]), turn: q.turn };
      }).sort((a, b) => a.t - b.t);
      for (let i = 1; i < pts.length; i++) if (pts[i].t - pts[i - 1].t < 0.5 / fps) bad('Two points share the time ' + fmt(pts[i].t) + ' s.');
      const r0 = w0.r;
      o.keys = pts.map(q => { const l = host.localPose(o, { p: q.p, r: [r0[0], fin(q.turn) ? yawOf(q.turn) : r0[1], r0[2]], s: o.base.s.slice() }, q.t); return { t: q.t, p: l.p.map(r4), r: l.r.map(r4), s: o.base.s.slice() }; });
      o.base = { p: o.keys[0].p.slice(), r: o.keys[0].r.slice(), s: o.base.s.slice() };
      if (o.type !== 'person' && points.some(q => isObj(q) && fin(q.y))) o.opts.free = true; /* given heights: it floats there, as add_items does (people stay on the floor) */
      if (o.type === 'person') {
        if (pose != null) { const P = own(host.POSES, pose); if (!P || host.sitPose(pose)) bad('pose must be a standing pose such as walk or run.'); o.opts.pose = pose; }
        if (even_pace === false) delete o.opts.evenPace; else o.opts.evenPace = true;
        o.opts.faceTravel = true;
      } else {
        if (pose != null) bad('pose is for people only.');
        /* a car drives nose first along its path; given turns, it keeps them (a slide, a reverse) */
        if (host.isVehicle(o) && points.length > 1) o.opts.faceTravel = !points.some(q => isObj(q) && fin(q.turn)); /* one point only parks it: a hand-set heading stays */
      }
      dirty = true;
      say = o.name + ' ' + (o.type === 'person' ? ({ walk: 'walks', run: 'runs', walkphone: 'walks' }[o.opts.pose] || 'moves') : 'moves') + ', ' + fmt(pts[0].t) + ' to ' + fmt(pts[pts.length - 1].t) + ' s';
      return o.name + ' moves through ' + pts.length + ' points from ' + fmt(pts[0].t) + ' s to ' + fmt(pts[pts.length - 1].t) + ' s.';
    },

    add_action({ id, t, pose }) {
      const o = find(id, 'person');
      if (o.type !== 'person') bad(o.name + ' is not a person.');
      if (o.locked) bad(o.name + ' is locked by the user.');
      if (!own(host.POSES, pose)) bad('Unknown pose "' + pose + '".');
      if (!fin(t) || t < 0 || t > host.duration()) bad('t must be between 0 and the shot length.');
      if (Math.round(t * host.fps()) / host.fps() < 0.5 / host.fps() && !host.sitPose(pose)) standUp(o); /* a standing starting pose gets them up */
      host.poseAt(o, pose, t); dirty = true;
      say = o.name + ': ' + (own(host.POSES, pose).label || pose).toLowerCase() + (t ? ' at ' + fmt(t) + ' s' : '');
      return o.name + ' ' + (t < 0.5 / host.fps() ? 'starts in pose ' : 'changes to ') + pose + (t ? ' at ' + fmt(t) + ' s' : '') + '.';
    },

    make_model({ name, category, parts }) {
      if (!Array.isArray(parts) || !parts.length) bad('parts must be a list.');
      const raw = { name, cat: category, parts: parts.map(q => isObj(q) ? { shape: q.shape, size: q.size, p: q.position, r: q.turn, color: q.color, glass: q.glass } : null) };
      const kit = normalizeKit(raw, { id: 'k' + host.uid() });
      if (!kit) bad('None of the parts could be used: each needs shape, size [x, y, z] and position [x, y, z].');
      kit.id = 'k' + host.uid(); /* never the model's own id */
      const had = new Set((S().kits || []).map(x => x.id)), k = host.projectKit(kit);
      if (!had.has(k.id)) madeKits.add(k.id); /* new in this answer: dropped at its end if nothing uses it */
      const z = kitSize(k), dropped = parts.length - k.parts.length;
      dirty = true;
      say = 'Made a model: ' + k.name;
      return 'Made "' + k.name + '" (model_id ' + k.id + '): ' + k.parts.length + ' parts' + (dropped > 0 ? ' (' + dropped + ' left out: bad shape or size)' : '') + ', ' + fmt(z.w) + ' m wide, ' + fmt(z.d) + ' m deep, ' + fmt(z.h) + ' m tall. Add it with add_items type "custom".';
    },

    set_camera({ position, aim, aim_item, lens, roll }) {
      const c = S().camera, b = camPose({ position, aim, aim_item, lens, roll }, (host.evalCam || host.evalCamRaw)());
      c.keys = []; c.base = b; c.lookAtId = null; c.follow = false; c.mount = null; c.mountSpot = null;
      dirty = true;
      say = 'Camera ' + camWords(b) + ', ' + fmt(Math.round(b.f)) + ' mm';
      return 'Camera at ' + where(b.p) + ', aiming at ' + where(b.tg) + ', ' + fmt(b.f) + ' mm.';
    },

    set_camera_move({ keys, feel }) {
      if (!Array.isArray(keys) || keys.length < 2) bad('A move needs at least 2 keys.');
      const end = host.duration(), fps = host.fps(), c = S().camera;
      let prev = (host.evalCam || host.evalCamRaw)();
      for (const k of keys) if (!isObj(k) || !fin(k.t) || k.t < 0 || k.t > end + 1e-6) bad('Each key needs t between 0 and ' + fmt(end) + ' s.');
      /* in time order first, so a key leaves out lens, aim or roll and takes them from the key before it in time */
      const list = keys.slice(0, 12).slice().sort((a, b) => a.t - b.t).map(k => {
        const pose = camPose(k, prev, k.t); prev = pose;
        return { t: Math.round(k.t * fps) / fps, ...pose };
      });
      for (let i = 1; i < list.length; i++) if (list[i].t - list[i - 1].t < 0.5 / fps) bad('Two keys share the time ' + fmt(list[i].t) + ' s.');
      for (const k of list) delete k.fd;
      if (feel != null && !['constant', 'gentle', 'strong'].includes(feel)) bad('feel is constant, gentle or strong.');
      c.keys = list; c.base = { ...list[0] }; delete c.base.t; c.lookAtId = null; c.follow = false; c.mount = null; c.mountSpot = null;
      if (feel) c.feel = feel;
      dirty = true;
      say = 'Camera move, ' + camWords(list[0]) + ', ' + fmt(list[0].t) + ' to ' + fmt(list[list.length - 1].t) + ' s';
      return 'Camera move with ' + list.length + ' keys from ' + fmt(list[0].t) + ' s to ' + fmt(list[list.length - 1].t) + ' s.';
    },

    set_scene({ duration, light, aspect, clouds, cloud_look, time_of_day, sun_from }) {
      const st = S(), out = [], K = host.SKY;
      /* every field is checked before anything changes; the run() snapshot covers the rest */
      if (clouds != null && !K.covers.includes(clouds)) bad('clouds is one of ' + K.covers.join(', ') + '.');
      if (cloud_look != null && !K.looks.includes(cloud_look)) bad('cloud_look is one of ' + K.looks.join(', ') + '.');
      if (time_of_day != null && (!fin(time_of_day) || time_of_day < 5 || time_of_day > 20)) bad('time_of_day is the hour from 5 to 20 (17.5 is half past five in the afternoon). For night use light "night".');
      if (sun_from != null && !K.sides.includes(sun_from)) bad('sun_from is one of ' + K.sides.join(', ') + ' (where the main light stands, as the camera sees it).');
      if (duration != null) {
        if (!fin(duration)) bad('duration is seconds.');
        st.settings.duration = r4(clamp(duration, 1, 120)); out.push('length ' + fmt(st.settings.duration) + ' s');
      }
      if (light != null) { if (!host.ENVS.includes(light)) bad('light is one of ' + host.ENVS.join(', ') + '.'); host.setEnv(light); out.push(light + ' light'); }
      if (aspect != null) { if (!host.ASPECTS.includes(aspect)) bad('aspect is one of ' + host.ASPECTS.join(', ') + '.'); st.settings.aspect = aspect; out.push(aspect + ' frame'); }
      /* after the preset, which brings its own sun and clouds */
      if (clouds != null || cloud_look != null || time_of_day != null || sun_from != null) {
        const lit = light != null ? light : st.settings.env;
        if (time_of_day != null && (lit === 'studio' || lit === 'night')) bad('time_of_day needs daylight: use it with light day, overcast or sunset, not ' + lit + '.');
        host.setSky({ clouds, look: cloud_look, tod: time_of_day, sunFrom: sun_from });
        if (clouds != null || cloud_look != null) out.push('sky ' + [clouds, cloud_look].filter(Boolean).join(', '));
        if (time_of_day != null) out.push('time of day ' + fmt(time_of_day) + ' h');
        if (sun_from != null) out.push({ front: 'front light', left: 'side light from the left', right: 'side light from the right', back: 'backlight', top: 'top light' }[sun_from]);
      }
      if (!out.length) bad('Give duration, light, aspect, clouds, cloud_look, time_of_day or sun_from.');
      dirty = true;
      say = out.map(x => x[0].toUpperCase() + x.slice(1)).join(', ');
      return 'Scene: ' + out.join(', ') + '.';
    },

    add_shot({ name, copy }) {
      const st = S();
      host.ensureShots(); host.syncShot();
      const cur = host.activeShot(), cam = host.clone(st.camera);
      if (!copy) { const b = host.evalCamRaw(); cam.base = { p: b.p.slice(), tg: b.tg.slice(), f: b.f, roll: b.roll, fd: b.fd }; cam.keys = []; }
      const used = new Set(st.shots.map(s => s.name));
      let nm = typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : '';
      if (!nm) { let n = st.shots.length + 1; while (used.has('Shot ' + n)) n++; nm = 'Shot ' + n; }
      const s = { id: host.uid(), name: nm, camera: cam, duration: st.settings.duration };
      st.shots.splice(st.shots.indexOf(cur) + 1, 0, s);
      host.loadShot(s); dirty = true;
      say = 'Added ' + nm;
      return 'Added "' + nm + '" (now the current shot, ' + st.shots.length + ' shots in all).';
    },
  };

  /* the shot over time in one picture: start, end, the worst moment of each thing the scan found and the camera keys (thorough: 16 even moments with those in), numbered, with where each person lands in each */
  async function lookStrip(thorough) {
    let s;
    try { if (dirty) host.show(); s = await host.lookStrip(thorough); }
    catch (e) { console.error('ShotRef AI: look_through_camera strip failed', e); return { ok: false, text: 'Could not render the strip (' + (e && e.message || 'unknown') + ').', say: null, changed: false }; }
    const pc = v => Math.round(v) + '%';
    const per = f => f.people.map(q => '  ' + q.name + ': ' + (q.inFrame ? 'top ' + pc(q.top) + ', feet ' + pc(q.bottom) + ', left ' + pc(q.left) + ', right ' + pc(q.right) + (q.facing ? ', ' + q.facing : '') + (q.hidden ? ' (mostly hidden)' : '') : 'out of frame')).join('\n');
    const t1 = v => (Math.round(v * 10) / 10).toFixed(1), iss = (s.issues || []).map(f => '- ' + t1(f.t) + (f.t1 - f.t >= 0.1 ? ' to ' + t1(f.t1) : '') + ' s' + (f.peak != null && f.t1 - f.t >= 1 && Math.abs(f.peak - (f.t + f.t1) / 2) > 0.1 ? ' (worst at ' + t1(f.peak) + ')' : '') + ': ' + f.text);
    /* what was checked, in true numbers: every frame when the scan could afford it, else how many moments and how far apart */
    const sc = s.scan || {}, how = sc.every === false ? 'The shot was also checked without pictures at ' + sc.samples + ' moments, ' + (+sc.step.toFixed(2)) + ' s apart (not every frame: something that happens between two of them can be missed)' : 'Every frame was also checked without pictures';
    const more = sc.left ? '\n(' + sc.left + ' more left out, the least serious' + (sc.leftNotes === sc.left ? ', all notes about the frame' : sc.leftNotes ? ', ' + sc.leftNotes + ' of them notes about the frame' : '') + ': fix these and look again.)' : '';
    const checked = how + ': ' + (iss.length ? iss.length + ' thing' + (iss.length > 1 ? 's' : '') + ' to look at, the most serious first (the strip shows the worst moment of each, as far as it has room; fix each one unless it is clearly intended; entering and leaving the frame often is):\n' + iss.join('\n') + more : 'nothing found (framing, eyelines, how people and vehicles move, the camera move: all within the measured limits; judge the look of it yourself).');
    const text = checked + '\nThe shot over time, ' + s.frames.length + ' frames numbered in reading order (' + s.w + ' x ' + s.h + ' in all). Positions are % of each frame from its top-left; top is the head, or the hands when raised.\n' + s.frames.map((f, i) => (i + 1) + ' at ' + fmt(f.t) + ' s' + (f.people.length ? ':\n' + per(f) : '')).join('\n');
    return { ok: true, text, say: null, changed: false, content: [{ type: 'text', text }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.jpeg } }] };
  }

  /* the camera's picture (and where each person lands in it) for the model to judge: read-only, so outside the all-or-nothing calls.
     host.lookThrough(t, withPhoto) -> Promise<{ jpeg (base64), w, h, t, people: [{ name, top, bottom, left, right, inFrame, hidden, facing }], notes: [text], photo: bool }> */
  async function look({ t, with_photo, strip, thorough }) {
    if (strip === true) return lookStrip(thorough === true);
    if (t != null && (!fin(t) || t < 0 || t > host.duration() + 1e-6)) return { ok: false, text: 't must be between 0 and the shot length (' + fmt(host.duration()) + ' s).', changed: false };
    const mode = with_photo === 'overlay' || with_photo === 'side' ? with_photo : 'none';
    let shot;
    try { if (dirty) host.show(); shot = await host.lookThrough(t == null ? null : t, mode); }
    catch (e) { console.error('ShotRef AI: look_through_camera failed', e); return { ok: false, text: 'Could not render the picture (' + (e && e.message || 'unknown') + ').', say: null, changed: false }; }
    const pc = v => Math.round(v) + '%';
    const lines = shot.people.map(q => q.name + ': ' + (q.inFrame ? 'top ' + pc(q.top) + ', feet ' + pc(q.bottom) + ', left ' + pc(q.left) + ', right ' + pc(q.right) + (q.facing ? ', ' + q.facing : '') + (q.hidden ? ' (mostly hidden behind something nearer)' : '') : 'out of frame'));
    const note = mode !== 'none' && !shot.photo ? ' There is no photo from the person in this chat, so it is the frame alone.' : mode === 'overlay' ? ' The person\'s photo is laid over it at half strength.' : mode === 'side' ? ' Left: the person\'s photo. Right: your frame (the positions below are % of your frame alone).' : '';
    const text = 'The camera\'s picture at ' + fmt(shot.t) + ' s (' + shot.w + ' x ' + shot.h + ').' + note + (lines.length ? '\nPeople in frame (% from the top-left; top is the head, or the hands when raised):\n' + lines.join('\n') : '') + (shot.notes && shot.notes.length ? '\nMeasured problems in this frame (fix each unless it is clearly intended):\n' + shot.notes.map(x => '- ' + x).join('\n') : '');
    return { ok: true, text, say: null, changed: false, content: [{ type: 'text', text }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: shot.jpeg } }] };
  }

  /* other ways to cover the shot: 2 to 4 still camera angles at the playhead, each pictured, shown to the person as choices (nothing in the
     scene changes; the popup previews one in the camera picture while pointed at, and its own button adds it as a new shot) */
  function suggest({ angles }) {
    if (!Array.isArray(angles) || angles.length < 2 || angles.length > 4) return { ok: false, text: 'Give 2 to 4 angles. Nothing was changed.', why: 'It needs 2 to 4 angles.', changed: false };
    const now = (host.evalCam || host.evalCamRaw)(), t = host.time ? host.time() : 0, list = [];
    try {
      for (const a of angles) {
        if (!isObj(a) || typeof a.name !== 'string' || !a.name.trim()) bad('Each angle needs a name.');
        const pose = camPose(a, now, t);
        const input = { position: pose.p, aim: pose.tg, lens: pose.f, roll: pose.roll || 0 }; /* roll always: set_camera would keep the current shot's */
        list.push({ name: a.name.trim().replace(/\s+/g, ' ').slice(0, 40), why: typeof a.why === 'string' ? a.why.trim().replace(/\s+/g, ' ').slice(0, 160) : '', pose, input });
      }
    } catch (e) { if (e instanceof InputError) return { ok: false, text: e.message + ' Nothing was changed.', why: e.message.split(/(?<=\.)\s/)[0].slice(0, 120), changed: false }; throw e; }
    let shots;
    try { if (dirty) host.show(); shots = host.angleShots(list.map(a => ({ ...a.pose, name: a.name }))); }
    catch (e) { console.error('ShotRef AI: suggest_angles failed', e); return { ok: false, text: 'Could not render the angles (' + (e && e.message || 'unknown') + ').', changed: false }; }
    const pc = v => Math.round(v) + '%';
    const content = [{ type: 'text', text: 'Shown to the person as ' + list.length + ' choices, each with its picture (in this order). Nothing in the scene changed: they point at one to preview it, and add the one they want as a new shot themselves. Say in a line or two how they differ; don\'t list them again.' }];
    list.forEach((a, i) => {
      const ppl = (shots[i].people || []).map(q => q.name + ': ' + (q.inFrame ? 'top ' + pc(q.top) + ', feet ' + pc(q.bottom) + ', left ' + pc(q.left) + ', right ' + pc(q.right) : 'out of frame')).join('; ');
      a.img = 'data:image/jpeg;base64,' + shots[i].jpeg;
      content.push({ type: 'text', text: (i + 1) + '. ' + a.name + ' (' + fmt(Math.round(a.pose.f)) + ' mm)' + (ppl ? ' - ' + ppl : '') }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: shots[i].jpeg } });
    });
    return { ok: true, text: content.map(b => b.text || '').join('\n'), content, angles: list, changed: false };
  }

  /* a camera pose from a tool's position / aim / aim_item / lens / roll; prev fills what is left out */
  function camPose(k, prev, t = 0) {
    if (!vec3(k.position)) bad('position must be [x, y, z].');
    const p = k.position.map(v => r4(clamp(v, -REACH, REACH)));
    let tg;
    if (k.aim_item != null) tg = host.aimPoint(find(k.aim_item, 'item to aim at'), t); /* where it is at that key's time */
    else if (vec3(k.aim)) tg = k.aim.slice();
    else tg = prev.tg.slice();
    tg = tg.map(v => r4(clamp(v, -REACH, REACH)));
    if (Math.hypot(tg[0] - p[0], tg[1] - p[1], tg[2] - p[2]) < 0.05) bad('The camera cannot aim at its own position.');
    const f = k.lens != null ? (fin(k.lens) ? r4(clamp(k.lens, 8, 600)) : bad('lens is in mm.')) : prev.f;
    const roll = k.roll != null ? (fin(k.roll) ? r4(clamp(k.roll, -90, 90)) : bad('roll is degrees.')) : (prev.roll || 0);
    return { p, tg, f, roll, fd: r4(Math.hypot(tg[0] - p[0], tg[1] - p[1], tg[2] - p[2])) };
  }

  return {
    run(name, input) {
      const why = host.busy();
      if (why) return { ok: false, text: why, changed: false };
      if (name === 'look_through_camera') return look(isObj(input) ? input : {});
      if (name === 'suggest_angles') return suggest(isObj(input) ? input : {});
      const fn = own(tools, name);
      if (typeof fn !== 'function') return { ok: false, text: 'There is no tool "' + name + '".', changed: false };
      /* all or nothing: a call that fails part way leaves the scene as it was, so the model can simply fix and repeat it */
      const before = host.snapshot(), wasDirty = dirty;
      say = null; dirty = false; /* dirty now tells whether this call changed anything; the answer's own flag is put back below */
      try {
        const text = fn.call(tools, isObj(input) ? input : {});
        const mine = dirty; dirty = wasDirty || mine;
        if (mine) host.show(); /* on the stage now, before the chat ticks it (the undo step still waits for finish) */
        return { ok: true, text, say, changed: mine };
      }
      catch (e) {
        host.restore(before); dirty = wasDirty;
        const failSay = FAIL_SAY[name] || null;
        /* why: the reason in a few words for the chat's build list (the first sentence of what the model reads) */
        const why = String(e && e.message || 'unknown error').split(/(?<=\.)\s/)[0].slice(0, 120);
        if (e instanceof InputError) return { ok: false, text: e.message + ' Nothing from this call was changed.', say: failSay, why, changed: false };
        console.error('ShotRef AI: ' + name + ' failed', e);
        return { ok: false, text: 'That did not work (' + (e && e.message || 'unknown error') + '). Nothing from this call was changed.', say: failSay, why: 'Something went wrong in ShotRef: ' + why, changed: false };
      }
    },
    /* after a round of calls (and at the end of an answer): an undo step if anything changed. The agent commits between rounds, so a
       hand edit made while the next request is out never takes the assistant's changes into its own step, then squash() makes the
       answer's steps one again when nothing came between them. */
    /* last: the end of the answer (the agent's final commit). Recipes made during this answer that no item uses go then, so models the
       assistant tried and dropped don't pile up; recipes from before this answer, or that any item uses, always stay. Not between
       rounds: a model made in one round is usually placed in the next. */
    finish(last = false) {
      if (last && madeKits.size) {
        const st = S(), used = new Set(st.objects.filter(o => o.opts && o.opts.kit).map(o => o.opts.kit));
        /* a take's or a picture's copy that has an item of it keeps it too (the copies hold no recipes of their own: they use the project's) */
        const copies = [...(st.takes || []), ...(st.frames || [])].map(x => x && x.snap).filter(x => typeof x === 'string');
        for (const id of madeKits) if (copies.some(x => x.includes('"kit":' + JSON.stringify(id)))) used.add(id);
        const keep = (st.kits || []).filter(k => !madeKits.has(k.id) || used.has(k.id));
        if (st.kits && keep.length !== st.kits.length) { st.kits = keep; dirty = true; }
        madeKits.clear();
      }
      const d = dirty; dirty = false; if (d) host.commit(); return d;
    },
    /* steps: the history ids this answer made, oldest first; true when they are now one step (the newest) */
    squash: steps => host.squash(steps),
    /* the undo step the last finish() made (the history position), for "Undo this" on an answer */
    step: () => host.historyAt(),
    /* a step the agent gave up on (a look still waiting): it must not draw over later work */
    cancelSlow: () => { if (host.cancelLook) host.cancelLook(); },
    get dirty() { return dirty; },
  };
}

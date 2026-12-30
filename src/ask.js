/* "What do you want to do?": the choices behind the box. Pure and import-free: no page, no network, no AI, and no guessing.
 * A sentence is built one choice at a time (who, does what, to what, when) from a tree made of what is really in the scene. Typing only
 * searches that tree; it never makes up an action, so nothing that shows can be misunderstood.
 *   askAt(ctx, picks)        -> { picks (the part that still exists), tokens: [{ text, i }], lead, options: [option], done | null, timed, none, when, num }
 *     (with nothing further to pick, options are the last step's again, the picked one marked sel; none: why there is nothing;
 *      when { base, range, end, stops }: the sentence has a time, base is it without one; num { base, t }: it takes a number of seconds)
 *   askFind(ctx, picks, q)   -> { options: [option], exact (one of them has everything that was typed), miss: [words nothing here has],
 *                              rest (two things were typed, "... and waves": the options are the first one's, rest is what is left for after it) }
 *     option { label, picks (what choosing it makes the sentence), now (one click does it), more (it leads to further choices), icon (its drawing:
 *              ask-icons.js, or 'i:' + a type of the app's own), hex | big (a colour or a word in its place), off (why it can't be picked now) }
 *     done   { say, steps, when (the time when it was not chosen) }; the steps are main.js askStep's:
 *            walk { id, to | dir, m, t0, t1, run } · sit { id, on, t, go, seat ('driver' or 'passenger', in a vehicle with a wheel) } (t null: the whole shot; go: when they set off, if it was chosen; leave: the same worked out, for the strip only) · body { id, body } · pose { id, pose, t } · face { id, at }
 *            add { type, kind, n, body, color, next, side } · remove { id } · place { id, next, side } · color { id, color }
 *            cam { preset, strength } · still · size { size, id, over (whose shoulder), where ('end', 'start', 'whole': on a shot with a move) } · follow { id } · keep { id } · pov { id } · blur { id } · shake
 *            env { env } · weather { fall, amount } · wind { wind } · length { s } · app { cmd } · animal { id, pose } (an animal sits or stands) · path { id, run, t0 } (the person clicks the floor: the walk step then has spot [x, z])
 *            a done with full { last, need, walk } has no room after the last thing they do (need: the seconds it wants): the box says so instead of starting at 0
 *   ctx: { items: [{ id, name, type, kind, person, body, vehicle, wheel (it has a driver's seat), vk (its kind), tk (a tree's or an animal's kind), animal: { walk, run (its paces), gallops, sits } | null, seat, seated, inside: { id, t } | null (the vehicle they end up in, and
 *          from when they sit in it), locked, path: { t0, t1 } | null, acts: [seconds], last (when the last thing they do is done: sitting down counted),
 *          boards: [{ name, t, on }] (a vehicle: who gets into it part way, and when they are in; on: a bike) }], kinds: [{ k, label, type }] (of vehicle), fps,
 *          pic (the camera view is up: sides are the picture's), sel (id, 'camera' or null),
 *          end, T, types: [type], dist(id, otherId, t, seat), reach(id, x, z, t) (metres to a spot on the floor), gets(id, seatId, t) and rises(id, t) (seconds to get into, or out of, a vehicle), free(id, seatId, t), can(id, pose, t) (a pose the gait can carry, when
 *          they are on the move then), sits(id, t) (null, or { base, still, does, now }: sitting then, and the poses that can be done without getting up), low(id, t) (sitting, crouching or ducking then) }
 */
export const secs = t => String(Math.round(t * 10) / 10);
const snap = (ctx, t) => (ctx.fps ? Math.round(t * ctx.fps) / ctx.fps : t); /* every time is a whole frame before it is said, so the same one reads the same everywhere */
/* "his hands" for a man, "her hands" for a woman */
export const theirs = (s, body) => (body === 'man' || body === 'woman' ? s.replace(/\btheir\b/g, body === 'man' ? 'his' : 'her') : s);
const at = t => (t == null ? 'for the whole shot' : t < 0.05 ? 'from the start' : 'at ' + secs(t) + ' s');

/* every pose: [key, label (the one name it has everywhere: here, in Settings and in the Words tab), what the sentence says, other words people may type] */
const POSES = [
  ['wave', 'Wave', 'waves', 'hello hi goodbye'], ['phone', 'Talk on the phone', 'talks on the phone', 'call phoning mobile telephone'], ['look', 'Look around', 'looks around', 'search'],
  ['crouch', 'Crouch', 'crouches', 'kneel squat down low'], ['cheer', 'Cheer', 'cheers', 'celebrate happy jump win'], ['arms', 'Arms out', 'holds their arms out', 'hold open wide spread hug'],
  ['folded', 'Arms folded', 'folds their arms', 'cross crossed angry wait'], ['pockets', 'Hands in pockets', 'puts their hands in their pockets', 'casual wait'], ['behind', 'Hands behind back', 'holds their hands behind their back', ''],
  ['clasp', 'Hands in front', 'joins their hands in front', 'clasp wait'], ['film', 'Film with a phone', 'films with a phone', 'record selfie video'], ['carry', 'Carry something', 'carries', 'hold tray box'], ['duck', 'Duck', 'ducks', 'hide dodge down cover'],
];
export const POSE_NAMES = Object.fromEntries(POSES.map(p => [p[0], p[1]]));
export const SAYS = { stand: 'stands', walk: 'walks', run: 'runs', sit: 'sits', drive: 'drives', ride: 'rides', talk: 'talks', point: 'points', ...Object.fromEntries(POSES.map(p => [p[0], p[2]])) };

/* every camera move: [key, label, what the sentence says, other words] */
const MOVES = [['dollyIn', 'Dolly in', 'dollies in', 'push closer forward move in approach'], ['dollyOut', 'Dolly out', 'dollies out', 'pull back away move out'], ['orbitL', 'Orbit left', 'orbits left', 'circle around round arc'], ['orbitR', 'Orbit right', 'orbits right', 'circle around round arc'],
  ['truckL', 'Truck left', 'trucks left', 'slide sideways move'], ['truckR', 'Truck right', 'trucks right', 'slide sideways move'], ['craneUp', 'Crane up', 'cranes up', 'rise raise move higher'], ['craneDown', 'Crane down', 'cranes down', 'lower move'], ['panL', 'Pan left', 'pans left', 'turn'], ['panR', 'Pan right', 'pans right', 'turn'],
  ['tiltUp', 'Tilt up', 'tilts up', ''], ['tiltDown', 'Tilt down', 'tilts down', ''], ['zoomIn', 'Zoom in', 'zooms in', 'closer'], ['dollyZoom', 'Dolly zoom', 'does a dolly zoom', 'vertigo hitchcock'], ['arcPush', 'Arc and push in', 'arcs and pushes in', 'orbit closer'], ['droneRise', 'Drone rise', 'rises like a drone', 'aerial fly up'], ['reveal', 'Reveal', 'pulls back to a reveal', '']];
export const MOVE_NAMES = Object.fromEntries(MOVES.map(m => [m[0], m[1]]));
/* a move's name (what detectMove in main.js calls it) as the Words tab says it */
export const CAM_SAYS = { ...Object.fromEntries(MOVES.map(m => [m[1].toLowerCase(), m[2]])), 'zoom out': 'zooms out', 'free / recorded move': 'moves freely', 'custom move': 'moves along its own path', 'subtle move': 'drifts a little' };
const SIZES = [['cu', 'Close-up', 'face closeup head tight'], ['mcu', 'Medium close-up', 'closeup chest'], ['medium', 'Medium shot', 'waist'], ['full', 'Full shot', 'body head toe whole'], ['wide', 'Wide shot', 'far whole scene'], ['ecu', 'Extreme close-up', 'eyes closeup tight'],
  ['ots', 'Over the shoulder', 'ots behind'], ['two', 'Two-shot', 'both together'], ['low', 'Low angle', 'below'], ['high', 'High angle', 'above'], ['top', 'Overhead', 'above top down bird']];
const WHERE = { end: 'at the end of the move', start: 'at the start of the move', whole: 'for the whole shot' }; /* a framing on a shot with a move */
const LIGHT = [['day', 'Daylight', 'day daytime sunny noon morning bright'], ['sunset', 'Sunset', 'sunrise golden hour evening dusk warm'], ['night', 'Night', 'dark moon'], ['overcast', 'Overcast', 'cloudy grey gray clouds'], ['studio', 'Studio', 'plain']];
const WEATHER = [['rain', 0.3, 'Light rain', 'drizzle raining wet'], ['rain', 0.55, 'Steady rain', 'raining wet'], ['rain', 1, 'Downpour', 'heavy rain raining pouring storm wet'], ['snow', 0.3, 'Light snow', 'snowing flakes winter'], ['snow', 0.55, 'Steady snow', 'snowing winter'], ['snow', 1, 'Blizzard', 'heavy snow snowing storm winter']];
const COLOURS = { red: '#c0392b', blue: '#2a63b8', green: '#2e8b57', yellow: '#e3b92f', orange: '#e67e22', black: '#1d1d1f', white: '#f2f2f2', grey: '#8a8e94', brown: '#7a4a2a', pink: '#e08bb0', purple: '#7a4fb0' };
/* what can be added: [key, type, label, more than one, body, other words, kind] */
const THINGS = [
  ['man', 'person', 'man', 'men', 'man', 'person people guy actor someone somebody'], ['woman', 'person', 'woman', 'women', 'woman', 'person people lady girl actor someone somebody'], ['child', 'person', 'child', 'children', 'child', 'person people kid boy girl'],
  ['cat', 'animal', 'cat', 'cats', null, 'animal pet kitten', 'cat'], ['dog', 'animal', 'dog', 'dogs', null, 'animal pet puppy hound', 'dog'], ['horse', 'animal', 'horse', 'horses', null, 'animal pony ride', 'horse'],
  ['chair', 'chair', 'chair', 'chairs', null, 'seat'], ['table', 'table', 'table', 'tables', null, 'desk'], ['sofa', 'sofa', 'sofa', 'sofas', null, 'couch seat'], ['bed', 'bed', 'bed', 'beds', null, ''],
  ['car', 'car', 'car', 'cars', null, 'vehicle'], /* (every kind of vehicle takes this row's place: things()) */ ['bicycle', 'bicycle', 'bicycle', 'bicycles', null, 'bike cycle'], ['scooter', 'scooter', 'scooter', 'scooters', null, 'bike'], ['motorbike', 'motorbike', 'motorbike', 'motorbikes', null, 'motorcycle bike'],
  ['road', 'road', 'road', 'roads', null, 'street'], ['tree', 'tree', 'tree', 'trees', null, 'plant leafy oak'], ['pine', 'tree', 'pine tree', 'pine trees', null, 'plant evergreen fir spruce conifer christmas', 'pine'], ['palm', 'tree', 'palm tree', 'palm trees', null, 'plant tropical coconut', 'palm'], ['bare', 'tree', 'bare tree', 'bare trees', null, 'plant dead winter leafless', 'bare'], ['house', 'house', 'house', 'houses', null, 'home'], ['building', 'building', 'building', 'buildings', null, 'tower office'], ['lamp', 'lamp', 'street lamp', 'street lamps', null, 'light post'],
  ['tl', 'trafficlight', 'traffic light', 'traffic lights', null, 'signal'], ['cone', 'tcone', 'traffic cone', 'traffic cones', null, ''], ['barrier', 'barrier', 'road barrier', 'road barriers', null, ''], ['rock', 'rock', 'rock', 'rocks', null, 'stone'], ['cactus', 'cactus', 'cactus', 'cacti', null, 'plant'],
  ['wall', 'wall', 'wall', 'walls', null, ''], ['stairs', 'stairs', 'set of stairs', 'sets of stairs', null, 'steps'], ['box', 'box', 'box', 'boxes', null, 'cube crate'], ['ball', 'ball', 'ball', 'balls', null, 'football'],
];
const KIND_WORDS = { sedan: 'taxi', convertible: 'cabriolet open', coupe: 'sports', suv: 'jeep 4x4', van: 'minibus delivery', bus: 'coach', police: 'cop', truck: 'lorry' };
const rowOf = o => { const l = THINGS.filter(t => t[1] === o.type); return l.find(t => t[6] === o.tk) || l[0]; }; /* an item's own row (tk: a tree's or an animal's kind) */
const things = ctx => THINGS.flatMap(t => (t[0] !== 'car' || !ctx.kinds ? [t] : ctx.kinds.map(v => { const one = v.k === 'sedan' ? 'car' : /^[A-Z]+$/.test(v.label) ? v.label : v.label.toLowerCase(); return [v.k === 'sedan' ? 'car' : v.k, v.type, one, one + (/s$/.test(one) ? 'es' : 's'), null, 'vehicle ' + (KIND_WORDS[v.k] || ''), v.k]; })));
const a1 = w => (/^(?:[aeiou]|SUV)/.test(w) ? 'an ' : 'a ') + w;
/* the sides of a thing: [key, its tile, how the sentence says it (n: the thing's name), other words, the side for the engine (else the key)].
   In the camera view left, right and behind are the picture's, as the shot camera sees it; elsewhere they are the thing's own, and say so */
const SIDES = [['front', n => 'Next to ' + n, n => 'next to ' + n, ''], ['left', () => 'On its own left', n => "on " + n + "'s own left side", 'beside'], ['right', () => 'On its own right', n => "on " + n + "'s own right side", 'beside'], ['back', n => 'Behind ' + n, n => 'behind ' + n, ''],
  ['pleft', () => 'Left in the picture', n => 'left of ' + n + ' in the picture', 'beside', 'screen-left'], ['pright', () => 'Right in the picture', n => 'right of ' + n + ' in the picture', 'beside', 'screen-right'], ['pback', () => 'Behind in the picture', n => 'behind ' + n + ' in the picture', '', 'farther'],
  ['on', n => 'On top of ' + n, n => 'on top of ' + n, 'above']];
const sideOf = s => s[4] || s[0], isBike = x => ['bicycle', 'scooter', 'motorbike'].includes(x.type);
/* one choice. tok: how it reads inside the sentence ('' adds no word); kids: what can be chosen next (made only when asked for); done: the
   sentence is complete here; dyn: a choice typed as a number; timed: its next choices are times; typed: found by typing only; short: its name in the search; quiet: a group, left out of search labels */
const node = (k, label, o = {}) => ({ k, label, tok: label.replace(/…$/, '').toLowerCase(), words: '', lead: '', kids: null, dyn: null, done: null, ...o });
const kidsOf = n => (n.list || (n.list = n.kids ? n.kids().filter(Boolean) : []));
const itemWords = o => (o.person ? (o.body === 'woman' ? 'woman lady girl person' : o.body === 'child' ? 'child kid boy girl person' : 'man guy person') : o.kind + ' ' + o.type + ' ' + ((o.vk && o.vk + ' vehicle ' + KIND_WORDS[o.vk]) || (rowOf(o) || [])[5] || ''));
const item = (o, more) => node('#' + o.id, o.name, { tok: o.name, words: itemWords(o), icon: 'i:' + (o.person ? o.body : o.animal ? o.tk : o.type), sub: true, ...more });
const flat = o => ['road', 'plane', 'building', 'wall'].includes(o.type);

/* "when": make(t0, t1) gives the finished sentence; t null means no time was chosen. make.from(t): the same, setting off at t (a seat they walk to).
   first { t, label }: when it happens if no time is chosen, where that is not simply after the last thing they do */
function timed(ctx, o, make, whole, can = () => true, first = null) {
  const r3 = t => Math.round(t * 1000) / 1000, key = t => 't:' + r3(t), after = first ? first.t : afterOf(ctx, o);
  return {
    timed: true, range: make.length > 1, lead: 'When?', /* range: it has an end too (a walk); a pose only starts */ done: () => make(null),
    kids: () => {
      const seen = new Set(), list = [], add = (t, label, k = null) => { /* (two choices that read as the same time are one) */
        const id = k || secs(t); if (seen.has(id)) return; const d = k ? make('all') : make.from ? make.from(t) : make(t), go = d.steps[0].go; if (!can(t, k || key(t), d)) return;
        seen.add(id); list.push(node(k || (go != null ? 't:' + r3(go) + '-' + r3(d.steps[0].t) : key(t)), label, { tok: d.when, done: () => d }));
      };
      if (whole) add(0, 'For the whole shot', 't:all'); if (!whole || (make.from && make.from(0).steps[0].go != null)) add(0, make.length > 1 && o.path && fullOf(ctx, o) ? (o.vehicle ? 'Replace the drive' : 'Replace the walk') : 'From the start');
      const rider = (o.boards || []).find(b => Math.abs(b.t - after) < 0.02); /* a vehicle sets off once its rider is in */
      if (after > 0.05) add(after, (first ? first.label : rider ? 'After ' + rider.name + ' gets ' + (rider.on ? 'on' : 'in') : o.path && Math.abs(o.path.t1 - after) < 0.02 ? (o.vehicle ? 'After the drive' : 'After the walk') : Math.abs(after - ctx.T) < 0.02 && !o.acts.some(t => Math.abs(t + 1 - after) < 0.02) ? 'At the playhead' : 'After the last action') + ', ' + secs(after) + ' s');
      if (ctx.T > 0.05 && ctx.T < ctx.end - 0.2 && !(after > 0.05 && Math.abs(ctx.T - after) < 0.15)) add(ctx.T, 'At the playhead, ' + secs(ctx.T) + ' s'); /* (not beside the last action's end when the two are the same moment) */
      add(Math.round(ctx.end * 5) / 10, 'Halfway, ' + secs(ctx.end / 2) + ' s');
      return list;
    },
    dyn: k => { const m = /^t:(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/.exec(k); if (!m) return null; const a = Math.min(+m[1], ctx.end), d = make(a, m[2] != null && make.length > 1 ? Math.min(+m[2], ctx.end) : null); return node(k, d.when[0].toUpperCase() + d.when.slice(1), { tok: d.when, done: () => d }); },
  };
}
/* when the last thing they do is done (a vehicle: when whoever gets into it is in) */
const lastOf = o => Math.max(o.last != null ? o.last : Math.max(o.path ? o.path.t1 : 0, ...o.acts.map(t => t + 1)), ...(o.boards || []).map(b => b.t));
/* when the next thing happens if no time is chosen: after the last thing they do; with no room left for it, at the playhead */
function afterOf(ctx, o) { const last = lastOf(o); return last < ctx.end - 0.3 ? last : ctx.T < ctx.end - 0.3 ? ctx.T : 0; }
/* no room after the last thing they do: with no time chosen, a move that needs some says the shot is full (done.full) instead of quietly replacing what is there */
const fullOf = (ctx, o) => lastOf(o) >= ctx.end - 0.3, fullFor = (ctx, o, need) => ({ full: { last: lastOf(o), need, walk: !!o.path && o.path.t1 >= ctx.end - 0.3 } });

/* what they do first when they are sitting at time t */
const upAt = (ctx, o) => { const x = o.inside && ctx.items.find(y => y.id === o.inside.id); return t => (x && t >= o.inside.t - 0.05 ? (isBike(x) ? ' gets off and' : ' gets out and') : (ctx.sits ? ctx.sits(o.id, t) : o.seated) ? ' gets up and' : ''); };
/* the seats of a vehicle with a steering wheel: [its tile, how the sentence says it, other words, its drawing] */
const IN_SEAT = { driver: ['Driver\u2019s seat', 'at the wheel', 'drive drives driving driver steer behind steering wheel', 'drive'], passenger: ['Passenger seat', 'as a passenger', 'passenger beside', 'sit'] };
function personNode(ctx, o) {
  const car = o.inside && ctx.items.find(x => x.id === o.inside.id), up = upAt(ctx, o), others = t => ctx.items.filter(x => x !== o).map(x => [x, ctx.dist(o.id, x.id, t)]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const pose = (key, what, extra) => (t => { const says = theirs(what, o.body), s = snap(ctx, t == null ? (o.path || o.acts.length ? afterOf(ctx, o) : 0) : t); const st = ctx.sits && ctx.sits(o.id, s), on = st && (st.does.includes(key) || st.base === key); return { say: o.name + (on ? '' : up(s)) + ' ' + says + (on && st.base !== key ? ', still ' + st.still + ',' : '') + ' ' + at(s), when: at(s), steps: [{ op: 'pose', id: o.id, pose: key, t: s }, ...(extra || []).map(x => ({ ...x, t: s }))] }; /* (who they talk to or point at belongs to that moment: t) */ });
  /* t: when they sit (null: after the last thing they do; 'all': the whole shot), or with b: t is when they set off and b when they sit */
  const sit = (x, seat) => { /* seat: 'driver' or 'passenger', in a vehicle with a steering wheel */
    const prep = (x.vehicle && !isBike(x) ? 'in ' : 'on ') + x.name, does = x.vehicle ? 'gets ' : 'sits ', role = seat ? ' ' + IN_SEAT[seat][1] : '', on = { op: 'sit', id: o.id, on: x.id, ...(seat ? { seat } : {}) }, dist = s => ctx.dist(o.id, x.id, s, seat), gets = s => (ctx.gets ? ctx.gets(o.id, x.id, s, seat) : 0), rise = s => (ctx.rises ? ctx.rises(o.id, s) : 0), /* out of what they sit in first, then over, then in */ late = s => Math.min(ctx.end - 0.5 - gets(s), s + rise(s) + dist(s) / 1.3);
    const make = (t, b) => {
      const full = t == null && fullOf(ctx, o), t0 = t === 'all' ? null : t != null ? t : afterOf(ctx, o), far = t0 != null && dist(full ? Math.max(0, ctx.end - 0.05) : t0), walk = far > 1;
      if (t0 == null || (t0 < 0.05 && !walk && !full && b == null)) return { say: o.name + ' sits ' + prep + role + ' for the whole shot', when: 'for the whole shot', steps: [{ ...on, t: null }] };
      if (full || (t == null && walk && ctx.end - 0.5 - gets(t0) < t0 + rise(t0) + far / 4.5)) { /* no room after the last thing they do (or too little room after it to get there even at a run) */
        const s = snap(ctx, Math.max(0.5, ctx.end - 0.5)); return { say: o.name + (walk ? up(t0) + ' walks to ' + x.name + ' and ' + (x.vehicle ? does + prep.split(' ')[0] : 'sits') : ' ' + does + prep) + role + ' ' + at(s), when: at(s), steps: [{ ...on, t: s }], ...fullFor(ctx, o, rise(t0) + (walk ? far / 1.3 : 0.5) + gets(t0)) };
      }
      if (t == null && walk && (t0 > 0.05 || late(t0) > t0 + rise(t0) + far / 2.4)) return make(t0, late(t0)); /* they set off when the last thing is done, and run when there is too little time to walk */
      const s = snap(ctx, b != null && walk ? Math.max(b, t0 + 0.3) : t == null && walk ? Math.max(Math.min(1, ctx.end / 2), late(t0)) : Math.max(b != null ? b : t0, 0.5)), go = b != null && walk ? { go: snap(ctx, t0) } : walk ? { leave: s - rise(t0) - far / 1.4 < 0.4 ? 0 : snap(ctx, s - rise(t0) - far / 1.4) } : {};
      return { say: o.name + (walk ? up(t0) + (far / Math.max(0.2, s - rise(t0) - (go.go != null ? go.go : go.leave)) > 2.4 ? ' runs to ' : ' walks to ') + x.name + ' and ' + (x.vehicle ? does + prep.split(' ')[0] : 'sits') : ' ' + does + prep) + role + ' ' + at(s), when: go.go != null ? secs(go.go) + ' to ' + secs(s) + ' s' : at(s), steps: [{ ...on, t: s, ...go }] };
    };
    make.from = t => (dist(t) > 1 ? make(t, Math.max(late(t), t + 0.3)) : make(t)); return make;
  };
  const empty = (x, d) => ctx.free(o.id, x.id, d.steps[0].t, d.steps[0].seat); /* free from when they would sit down (not when they set off) for as long as they sit: t null is the whole shot */
  const seats = ok => others(afterOf(ctx, o)).filter(x => x.seat && ok(x) && x !== car).map(x => ((x.wheel ? !cab(x).off : empty(x, sit(x)(null))) ? x : { ...x, off: 'taken' })).sort((a, b) => !!a.off - !!b.off);
  const mates = ctx.items.filter(x => x.person && x !== o), any = ok => ctx.items.some(x => x.seat && ok(x) && x !== car);
  /* a vehicle with a steering wheel: at the wheel or as a passenger. Not chosen: whoever gets in first drives (nobody takes a bus's wheel by themselves) */
  const cab = x => {
    const kids = (x.vk === 'bus' ? ['passenger', 'driver'] : ['driver', 'passenger']).map(k => { const [name, tok, words, icon] = IN_SEAT[k], raw = sit(x, k); let make = raw;
      if (!empty(x, raw(null))) { let t = null; for (let u = 0.5; u < ctx.end - 0.4 && t == null; u += 0.5) if (ctx.free(o.id, x.id, u, k)) t = u; if (t == null) make = null; else { make = (a, b) => raw(a == null ? t : a, b); make.from = raw.from; } } /* taken when they would get in, free at another time: that time */
      return make ? node('seat:' + k, name, { tok, words, icon, ...timed(ctx, o, make, true, (t, key, d) => empty(x, d || make(key === 't:all' ? 'all' : t))) }) : node('seat:' + k, name, { tok, icon, off: 'taken', none: 'Somebody sits there.' }); }), first = kids.find(n => !n.off);
    return first ? { lead: 'Which seat?', kids: () => kids, first, done: () => first.done() } : { off: 'taken', none: 'Somebody sits there.' };
  };
  const seatNode = (k, label, tok, words, lead, ok) => any(ok) && node(k, label, { tok, words, lead, none: 'Every seat is taken.', kids: () => seats(ok).map(x => x.off ? item(x, { off: x.off, none: 'Somebody sits there.' }) : item(x, { words: itemWords(x) + (x.vehicle ? ' sit seat down' : ''), tok: (x.vehicle ? '' : 'on ') + x.name, ...(x.wheel ? cab(x) : timed(ctx, o, sit(x), true, (t, key, d) => empty(x, d || sit(x)(key === 't:all' ? 'all' : t)))) })) });
  const outNode = () => { /* out of the vehicle they are in, once they sit in it */
    const from = Math.max(0.3, o.inside.t), t1 = Math.min(Math.max(from + 0.3, o.inside.t ? 0 : Math.min(1, ctx.end / 2)), ctx.end - 0.3), says = isBike(car) ? ' gets off ' : ' gets out of ';
    return node('out', isBike(car) ? 'Get off' : 'Get out', { icon: 'getout', tok: says.trim() + ' ' + car.name, words: 'getout exit leave dismount ' + itemWords(car), ...timed(ctx, o, t => { const s = snap(ctx, Math.max(t == null ? t1 : t, Math.min(from, ctx.end - 0.3))); return { say: o.name + says + car.name + ' ' + at(s), when: at(s), steps: [{ op: 'pose', id: o.id, pose: 'stand', t: s }], ...(from > ctx.end - 0.3 ? { full: { last: from, need: 0.3 + (ctx.rises ? ctx.rises(o.id, ctx.end) : 0), walk: false } } : {}) }; /* (they are not in before the shot ends: no time to get out again) */ }, false, t => t >= from - 0.02, { t: t1, label: o.inside.t ? 'Once seated' : 'Soon after the start' }) });
  };
  const doing = ctx.sits && ctx.sits(o.id, afterOf(ctx, o)), rest = doing && doing.now ? doing : null; /* (talking in a seat: they can stop and just sit there) */
  const face = (x, name) => ({ say: o.name + ' looks at ' + name, steps: [{ op: 'face', id: o.id, at: x }] });
  return item(o, {
    lead: 'What should ' + (o.body === 'woman' ? 'she' : o.body === 'man' ? 'he' : 'they') + ' do?', kids: () => [
      car ? outNode() : o.seated ? standNode(ctx, o) : null, rest && node('rest', 'Just ' + { sit: 'sit', drive: 'drive', ride: 'ride' }[rest.base], { icon: rest.base === 'sit' ? 'sit' : 'drive', tok: 'just ' + SAYS[rest.base], words: 'stop quiet still end talking waving', ...timed(ctx, o, pose(rest.base, 'just ' + SAYS[rest.base]), false) }), goNode(ctx, o, false, others),
      seatNode('getin', 'Get in…', 'gets in', 'getin ride board enter', 'In which one?', x => x.vehicle && !isBike(x)), seatNode('geton', 'Get on…', 'gets on', 'getin ride mount', 'On which one?', x => x.vehicle && isBike(x)),
      seatNode('sit', 'Sit…', 'sits', 'seat down in getin', 'On what?', x => !x.vehicle),
      mates.length ? node('talk', 'Talk to…', { tok: 'talks to', words: 'speak chat say argue', lead: 'To who?', kids: () => [...others(0).filter(x => x.person).map(x => item(x, timed(ctx, o, pose('talk', 'talks to ' + x.name, [{ op: 'face', id: o.id, at: x.id, eyes: true }]), false, t => ctx.can(o.id, 'talk', t)))), node('nobody', 'Nobody in the scene', { tok: 'someone we can\'t see', words: 'alone self', ...timed(ctx, o, pose('talk', 'talks'), false, t => ctx.can(o.id, 'talk', t)) })] })
        : node('talk', 'Talk', { tok: 'talks', words: 'speak chat say', ...timed(ctx, o, pose('talk', 'talks'), false, t => ctx.can(o.id, 'talk', t)) }),
      node('face', 'Look at…', { tok: 'looks at', words: 'turn face watch see stare', lead: 'At who or what?', kids: () => [node('camera', 'The camera', { icon: 'i:camera', words: 'us', done: () => face('camera', 'the camera') }), ...others(0).sort((a, b) => b.person - a.person).map(x => item(x, { done: () => face(x.id, x.name) }))] }),
      goNode(ctx, o, true, others),
      node('point', 'Point…', { tok: 'points', words: 'show finger at', lead: 'At what?', kids: () => [node('ahead', 'Straight ahead', timed(ctx, o, pose('point', 'points'), false, t => ctx.can(o.id, 'point', t))), ...others(0).map(x => item(x, { tok: 'at ' + x.name, ...timed(ctx, o, pose('point', 'points at ' + x.name, [{ op: 'face', id: o.id, at: x.id, eyes: true }]), false, t => ctx.can(o.id, 'point', t)) }))] }),
      ...POSES.map(([k, label, says, words]) => node(k, label, { tok: theirs(says, o.body), words, ...timed(ctx, o, pose(k, says), false, t => ctx.can(o.id, k, t)) })),
      o.path && !o.seated ? standNode(ctx, o) : null, node('enter', 'Enter…', { icon: 'walk', tok: 'enters', words: 'entrance arrive', off: o.busy || null }), colourNode(o), bodyNode(o), deleteNode(o),
    ],
  });
}
const standNode = (ctx, o) => node('stand', o.seated ? 'Stand up' : 'Stop and stand', { tok: o.seated ? 'stands up' : 'stops and stands', words: 'stop wait still get up', ...timed(ctx, o, t => { const s = snap(ctx, t == null ? (o.seated ? 0 : Math.max(0.5, (o.path.t0 + o.path.t1) / 2)) : t); return { say: o.name + (o.seated ? ' stands ' : ' stops and stands ') + at(s), when: at(s), steps: [{ op: 'pose', id: o.id, pose: 'stand', t: s }] }; }) });
const bodyNode = o => node('body', 'Change to…', { tok: 'becomes', words: 'swap body', lead: 'Who should it be?', kids: () => THINGS.filter(t => t[1] === 'person' && t[4] !== o.body).map(t => node(t[0], t[2][0].toUpperCase() + t[2].slice(1), { icon: 'i:' + t[4], tok: 'a ' + t[2], words: t[5], done: () => ({ say: 'Make ' + o.name + ' a ' + t[2], steps: [{ op: 'body', id: o.id, body: t[4] }] }) })) });
/* driver: who gets behind the wheel for it, null: nobody, undefined: whoever is there at the time. Who that is, is asked for the seconds of the drive itself (ctx.wheelAt), so it changes with
   its times: somebody who drives then does, whoever was picked; and with nobody there and nobody picked the sentence isn't finished (done.who says why, crew: the people to pick from) */
function goNode(ctx, o, run, others, driver) {
  const wheel = o.vehicle && o.wheel, atWheel = (t0, t1) => (wheel && ctx.wheelAt ? ctx.wheelAt(o.id, t0, t1) : null), t9 = wheel ? snap(ctx, afterOf(ctx, o)) : 0, there = atWheel(t9, Math.min(ctx.end, t9 + 1.5)), sits = w => !!w && w.to == null && w.still == null, asks = wheel && !sits(there); /* (at the time it would go if none is chosen) */
  const no = x => (x.locked ? 'locked' : x.aboard === o.id ? null : x.busy), folk = wheel ? ctx.items.filter(x => x.person) : [], pick = p => {
    const n = goNode(ctx, o, false, others, p);
    return p ? item(p, { ...n, k: '#' + p.id, label: p.name, tok: 'with ' + p.name + ' driving', icon: 'i:' + p.body, words: itemWords(p), crew: true })
      : { ...n, k: 'nobody', label: 'Nobody', tok: 'without a driver', icon: 'drive', words: 'alone empty', crew: true };
  }, crewDyn = k => (driver !== undefined || !wheel ? null : k === 'nobody' ? pick(null) : k[0] === '#' ? (p => (p ? pick(p) : null))(folk.find(x => '#' + x.id === k && !no(x))) : null);
  if (asks && driver === undefined) {
    let plain = null; const way = k => { plain = plain || goNode(ctx, { ...o, asked: true }, run, others); return step(kidsOf(plain), plain, k); }; /* (a direction picked while somebody was still at the wheel) */
    if (!o.asked) return node('walk', 'Drive…', { tok: 'drives', icon: 'drive', words: 'go move drives', lead: 'Who is at the wheel?', dyn: way,
      kids: () => [...folk.filter(x => !no(x)).map(pick), pick(null), ...folk.filter(no).map(x => item(x, { off: no(x) }))] }); /* (a passenger can take the wheel; whoever can't is shown with the reason) */
  }
  const crewOf = (t0, t1) => { /* what the driver adds to a drive from t0 to t1 */
    if (!wheel) return {}; const w = atWheel(t0, t1); if (sits(w)) return { driven: true };
    const off = !w ? null : w.still != null ? w.name + ' gets in then' : w.name + ' is at the wheel until ' + secs(w.to) + ' s', crew = [...folk.filter(x => !no(x)).map(x => ({ k: '#' + x.id, label: x.name, off })), { k: 'nobody', label: 'Nobody', off: null }];
    return { crew, ...(driver === null || (driver && !w) ? {} : { who: !w ? 'Nobody is at the wheel then. Pick a driver.' : w.still != null ? w.name + ' is still getting in. Start the drive at ' + Math.ceil(w.still * 10 - 1e-6) / 10 + ' s or later, or choose Nobody.' : w.name + ' is at the wheel only until ' + secs(w.to) + ' s. End the drive by then, or choose Nobody.' }) };
  };
  const verb = o.vehicle ? 'drives' : run ? (o.animal && o.animal.gallops ? 'gallops' : 'runs') : 'walks', speed = o.vehicle ? 8 : o.animal ? (run ? o.animal.run : o.animal.walk) : run ? 3.6 : 1.4, up = upAt(ctx, o);
  const go = (more, to, dist) => ((a, b) => {
    const next = afterOf(ctx, o), full = a == null && fullOf(ctx, o), t0 = snap(ctx, a == null ? (full ? Math.max(0, ctx.end - 0.5) : more.spot || dist(next) > 0.7 ? next : 0) : a), d = dist(t0), /* (full: shown where it would go, at the end, and not done) */ t1 = snap(ctx, Math.max(Math.min(t0 + 0.5, ctx.end), Math.min(b != null ? b : t0 + Math.max(o.animal ? 0.5 : 0.8, d / speed) + (ctx.rises ? ctx.rises(o.id, t0) : 0), ctx.end))), when = secs(t0) + ' to ' + secs(t1) + ' s', c = crewOf(t0, t1), who = driver && !c.driven ? driver : null;
    return { say: o.name + (who ? ' with ' + who.name + ' driving' : '') + up(t0) + ' ' + verb + ' ' + to + ', ' + when, when, steps: [{ op: 'walk', id: o.id, t0, t1, run, ...(who ? { driver: who.id } : {}), ...(c.who ? { who: true } : {}), ...more }], ...c, ...(full ? fullFor(ctx, o, Math.max(0.8, d / speed) + (ctx.rises ? ctx.rises(o.id, t0) : 0)) : {}) };
  });
  const far = o.vehicle ? 12 : o.animal && run ? Math.max(5, Math.round(speed * 1.5)) : run ? 5 : 3, dirs = [['camera', 'Towards the camera', 'closer'], ['away', 'Away from the camera', 'back'], ['left', 'To the left', ''], ['right', 'To the right', ''], ['ahead', 'Straight ahead', 'forward off']];
  return node(run ? 'run' : 'walk', o.vehicle ? 'Drive…' : run ? (o.animal && o.animal.gallops ? 'Gallop…' : 'Run…') : 'Walk…', {
    tok: verb, icon: o.vehicle ? 'drive' : o.animal ? (run ? 'arun' : 'awalk') : null, dyn: k => { const m = /^at:(-?[\d.]+),(-?[\d.]+)$/.exec(k); return !m ? crewDyn(k) : node(k, 'The spot you clicked', { icon: 'spot', tok: 'to the spot you clicked', ...timed(ctx, o, go({ spot: [+m[1], +m[2]] }, 'to the spot you clicked', t => Math.max(0.5, ctx.reach(o.id, +m[1], +m[2], t))), false) }); }, words: o.vehicle ? 'go move drives' : run ? 'running jog sprint hurry rush go' : 'go move come cross enter approach step storm stroll' + (o.inside ? '' : ' leave'), lead: 'Where to?',
    kids: () => [node('spot', 'A spot I click', { tok: 'where I click', words: 'place floor there here', now: true, done: () => ({ say: o.name + ' ' + verb + ' where you click', steps: [{ op: 'path', id: o.id, run, t0: afterOf(ctx, o) }] }) }),
      ...others(afterOf(ctx, o)).filter(x => !flat(x) && (!o.vehicle || !x.person) && [0, afterOf(ctx, o)].some(t => ctx.dist(o.id, x.id, t) > 1.3)).map(x => item(x, { tok: 'to ' + x.name, ...timed(ctx, o, go({ to: x.id }, 'to ' + x.name, t => Math.max(0.5, ctx.dist(o.id, x.id, t) - 0.6)), false, t => ctx.dist(o.id, x.id, t) > 1.3) })), /* (not to what they are already beside) */
      ...dirs.map(([k, label, words]) => node(k, label, { words, icon: k === 'camera' ? 'towards' : null, ...timed(ctx, o, go({ dir: k, m: far }, label.toLowerCase(), () => far)) }))],
  });
}
const colourNode = o => node('colour', o.person ? 'Wear…' : 'Paint it…', { icon: o.person ? 'wear' : 'paint', tok: o.person ? 'wears' : 'is', words: 'colour color shirt top make turn', lead: 'Which colour?', kids: () => Object.entries(COLOURS).map(([c, hex]) => node(c, c[0].toUpperCase() + c.slice(1), { words: c === 'grey' ? 'gray' : '', hex, done: () => ({ say: o.name + (o.person ? ' wears ' : ' is ') + c, steps: [{ op: 'color', id: o.id, color: hex }] }) })) });
const deleteNode = o => node('delete', 'Delete ' + o.name, { icon: 'trash', tok: 'is deleted', words: 'remove erase clear', del: true, done: () => ({ say: 'Delete ' + o.name, steps: [{ op: 'remove', id: o.id }] }) });
/* "next to what", then which side of it (next to, unless one is chosen) */
const SIDE_ICONS = { pleft: 's_left', pright: 's_right', pback: 's_back' };
/* a side picked in one view stays picked in another (dyn), where it is not on offer itself */
function sidesOf(ctx, x, make, noTop) {
  const one = s => node(s[0], s[1](x.name), { icon: SIDE_ICONS[s[0]] || 's_' + s[0], sub: true, tok: s[0] === 'front' ? '' : '(' + s[1]('it').replace(/^[A-Z]/, c => c.toLowerCase()) + ')', words: s[3], done: () => make(x, s) });
  const ok = s => s[0] !== 'on' || !(noTop || x.person);
  return { kids: () => SIDES.filter(s => ok(s) && (ctx.pic ? !['left', 'right', 'back'].includes(s[0]) : s[0][0] !== 'p')).map(one), dyn: k => { const s = SIDES.find(y => y[0] === k && ok(y)); return s ? one(s) : null; } };
}
const beside = (ctx, not, make, noTop) => ctx.items.filter(x => x.id !== not && x.type !== 'road' && x.type !== 'plane').map(x => item(x, { label: 'Next to ' + x.name, tok: 'next to ' + x.name, words: itemWords(x) + ' beside by near', lead: 'Which side?', done: () => make(x, SIDES[0]), ...sidesOf(ctx, x, make, noTop) }));
function thingNode(ctx, o) {
  const people = ctx.items.filter(x => x.person && !x.locked), others = t => ctx.items.filter(x => x !== o).map(x => [x, ctx.dist(o.id, x.id, t)]).sort((a, b) => a[1] - b[1]).map(x => x[0]), t = o.vk && ctx.kinds ? things(ctx).find(x => x[6] === o.vk) : rowOf(o);
  const far = p => kidsOf(goNode(ctx, p, false, () => [o])).find(x => x.k === '#' + o.id);
  const rest = (pose, says) => (t => { const s = snap(ctx, t == null ? (o.path || o.acts.length ? afterOf(ctx, o) : 0) : t); return { say: o.name + ' ' + says + ' ' + at(s), when: at(s), steps: [{ op: 'pose', id: o.id, pose, t: s }] }; }); /* an animal sits or stands from a moment on, as a person does (UX review 43) */
  return item(o, {
    lead: 'What about it?', kids: () => { const helpers = flat(o) ? [] : people.map(p => [p, far(p)]).filter(x => x[1]); /* (not who is beside it already) */ return [
      (o.vehicle || o.animal) && goNode(ctx, o, false, others), o.animal && goNode(ctx, o, true, others),
      o.animal && (o.animal.sits ? node('stand', 'Stand', { icon: 'i:' + (o.tk || 'dog'), tok: 'stands', words: 'up get', ...timed(ctx, o, rest('stand', 'stands'), false) })
        : node('sit', o.animal.gallops ? 'Lie down' : 'Sit', { icon: o.animal.gallops ? 'alie' : 'asit', tok: o.animal.gallops ? 'lies down' : 'sits', words: 'sit lie down rest', ...timed(ctx, o, rest('sit', o.animal.gallops ? 'lies down' : 'sits'), false) })),
      helpers.length ? node('send', 'Someone walks here…', { tok: '', shallow: true, words: 'send walk go person', lead: 'Who walks here?', kids: () => helpers.map(([p, x]) => ({ ...x, k: '#' + p.id, label: p.name, tok: p.name + ' walks to', words: itemWords(p) })) }) : null,
      (o.vehicle || o.animal) && node('follow', 'Camera follows it', { tok: 'is followed by the camera', words: 'track chase', done: () => ({ say: 'Camera: follows ' + o.name, steps: [{ op: 'follow', id: o.id }] }) }),
      ctx.items.length > 1 && node('place', 'Move it…', { tok: 'goes', words: 'put place beside behind', lead: 'Next to what?', kids: () => beside(ctx, o.id, (x, s) => ({ say: o.name + ' goes ' + s[2](x.name), steps: [{ op: 'place', id: o.id, next: x.id, side: sideOf(s) }] })) }),
      o.type === 'model' ? null : colourNode(o), t ? node('again', 'Add another ' + t[2], { tok: 'gets another one', words: 'copy duplicate more', put: ['add', t[0]], done: () => ({ say: 'Add another ' + t[2], steps: [{ op: 'add', type: t[1], ...(t[6] ? { kind: t[6] } : {}), body: null, n: 1, color: null, next: o.id, side: 'right' }] }) }) : null, deleteNode(o),
    ]; },
  });
}
function cameraNode(ctx) {
  const people = ctx.items.filter(x => x.person), goers = ctx.items.filter(x => x.person || x.animal || x.vehicle), cam = (say, steps) => () => ({ say: 'Camera: ' + say, steps });
  return node('camera', 'Camera…', { icon: 'i:camera',
    tok: 'Camera', words: 'shot view', lead: 'What should it do?', kids: () => [
      ctx.path && node('editpath', 'Edit its path', { icon: 'i:editpath', words: 'change line curve route stops speed slow fast wait move', now: true, done: () => ({ say: 'Edit the camera path', steps: [{ op: 'app', cmd: 'editpath' }] }) }), /* (a move exists: changing it comes before starting over) */
      node('move', 'Move…', { tok: '', words: 'movement dolly', quiet: true, lead: 'How should it move?', kids: () => MOVES.map(([k, label, says, words]) => { const say = (p, s) => cam(says + p, [{ op: 'cam', preset: k, strength: s }]); return node(k, label, { tok: says, words, lead: 'How fast?', done: say('', 1), dyn: s => { const m = /^x:(\d+(?:\.\d+)?)$/.exec(s); return m && node(s, m[1] + '\u00d7 strength', { sub: true, tok: 'at ' + m[1] + '\u00d7 strength', done: say(' at ' + m[1] + '\u00d7 strength', +m[1]) }); }, kids: () => [['slow', 'Slow', 'slowly gentle gently', 0.6], ['normal', 'Normal', 'medium', 1], ['fast', 'Fast', 'quick quickly', 1.7]].map(p => node(p[0], p[1], { sub: true, tok: p[0] === 'normal' ? 'at normal speed' : p[0] === 'slow' ? 'slowly' : 'fast', words: p[2], done: say(p[0] === 'normal' ? '' : p[0] === 'slow' ? ' slowly' : ' fast', p[3]) })) }); }) }),
      people.length && node('frame', 'Frame someone…', { icon: 'size', tok: '', words: 'size framing', quiet: true, lead: 'How close?', kids: () => [ ...(people.length === 2 ? [frameBoth(ctx, people)] : []), ...SIZES.filter(s => s[0] !== 'two' && s[0] !== 'ots' || people.length > 1).map(([k, label, words]) => {
        /* on a shot with a move: where in it (the end or the start, or the whole shot instead of the move); the half the playhead is in is picked */
        const where = make => (!ctx.path ? { done: make('') } : { done: make(ctx.half || 'end'), lead: 'Where does it belong?', kids: () => [['end', 'At the end of the move', 'finish arrive last'], ['start', 'At the start', 'beginning first'], ['whole', 'The whole shot', 'replace static']].map(([w, l, words]) => node('at:' + w, l, { icon: 'size', sub: true, tok: WHERE[w], words, done: make(w) })) });
        const steps = (p, x, w) => [{ op: 'size', size: k, id: p.id, ...(x ? { over: x.id } : {}), ...(w ? { where: w } : {}) }], at = w => (w ? ' ' + WHERE[w] : '');
        if (k === 'ots') { const over = (p, x) => where(w => () => ({ say: p.name + ' over ' + x.name + "'s shoulder" + at(w), steps: steps(p, x, w) })), others = p => people.filter(x => x !== p).sort((a, b) => ctx.dist(p.id, a.id, ctx.T) - ctx.dist(p.id, b.id, ctx.T));
          return node(k, label, { tok: 'shows the face of', words, lead: 'Whose face?', kids: () => people.map(p => { const l = others(p); return l.length === 1 ? item(p, { tok: p.name + ' over ' + l[0].name + "'s shoulder", ...over(p, l[0]) }) : item(p, { lead: 'Over whose shoulder?', kids: () => l.map(x => item(x, { tok: 'over ' + x.name + "'s shoulder", ...over(p, x) })) }); }) }); }
        const who = p => where(w => () => ({ say: label + ' of ' + p.name + at(w), steps: steps(p, null, w) }));
        return node(k, label, { tok: label.toLowerCase() + ' of', words, lead: 'Of who?', done: people.length === 1 ? who(people[0]).done : null, kids: () => people.map(p => item(p, who(p))) }); })] }),
      goers.length && node('follow', 'Follow…', { tok: 'follows', words: 'track chase', lead: 'Who?', kids: () => goers.map(p => item(p, { done: cam('follows ' + p.name, [{ op: 'follow', id: p.id }]) })) }),
      ctx.items.length && node('keep', 'Keep in view…', { tok: 'keeps in view', words: 'look aim point', lead: 'Who or what?', kids: () => ctx.items.map(p => item(p, { done: cam('keeps ' + p.name + ' in view', [{ op: 'keep', id: p.id }]) })) }),
      people.length && node('pov', 'Point of view…', { tok: 'sees through the eyes of', words: 'pov see through eyes', lead: 'Whose?', kids: () => people.map(p => item(p, { done: cam('through ' + p.name + "'s eyes", [{ op: 'pov', id: p.id }]) })) }),
      node('draw', 'Draw its path', { icon: 'i:path', words: 'line curve route stops speed slow fast wait', now: true, done: () => ({ say: ctx.path ? 'Draw a new camera path' : 'Draw the camera path', steps: [{ op: 'app', cmd: 'campath' }] }) }),
      node('still', 'Stay still', { tok: 'stays still', words: 'static locked stop no move', done: cam('stays still', [{ op: 'still' }]) }), node('shake', 'Handheld', { words: 'shake shaky hand', done: cam('handheld', [{ op: 'shake' }]) }),
      node('blur', 'Blur background', { tok: 'blurs the background', words: 'bokeh focus depth field shallow', lead: 'Who stays sharp?', done: () => ({ say: 'Blur the background' + (people[0] ? ', ' + people[0].name + ' sharp' : ''), steps: [{ op: 'blur', id: people[0] ? people[0].id : null }] }), kids: () => (people.length > 1 ? people.map(p => item(p, { tok: 'with ' + p.name + ' sharp', done: () => ({ say: 'Blur the background, ' + p.name + ' sharp', steps: [{ op: 'blur', id: p.id }] }) })) : []) }),
    ],
  });
}
/* where the new thing was dragged to in the picture: 'at:x,z,height', and what it stood beside until then (so it keeps its turn) */
function dragged(ctx, k, make) {
  const m = /^at:([-\d.]+),([-\d.]+),([-\d.]*)(?:\|(.+)\|([\w-]+))?$/.exec(k), x = m && m[4] && ctx.items.find(o => o.id === m[4]), side = x && SIDES.find(s => sideOf(s) === m[5]); if (!m) return null;
  return node(k, 'Here', { tok: 'here', done: () => { const d = make(null), by = side ? make(x, side) : d; return { say: d.say, steps: [{ ...by.steps[0], spot: [+m[1], +m[2], m[3] === '' ? null : +m[3]] }] }; } });
}
function addNode(ctx) {
  const thing = ([k, type, one, many, body, words, kind], n = 1) => {
    const what = n > 1 ? n + ' ' + many : a1(one), make = (x, s) => ({ say: 'Add ' + what + (x ? ' ' + s[2](x.name) : ''), steps: [{ op: 'add', type, ...(kind ? { kind } : {}), body, n, color: null, next: x ? x.id : null, side: x ? sideOf(s) : null }] }), key = n > 1 ? k + '*' + n : k;
    return node(n > 1 ? k + '*' + n : k, n > 1 ? n + ' ' + many : one[0].toUpperCase() + one.slice(1), { icon: ['bus', 'truck', 'convertible', 'coupe', 'suv', 'police'].includes(kind) ? kind : 'i:' + (kind && (type === 'tree' || type === 'animal') ? kind : body || type), tok: what, words: words + ' ' + many, lead: 'Where? Drag it into place, or pick a spot.', put: ['add', key], dyn: q => dragged(ctx, q, make), done: () => make(null), kids: () => [node('open', 'An open spot', { tok: '', words: 'anywhere', done: () => make(null) }), ...beside(ctx, null, make, type === 'person' || n > 1)] });
  };
  const can = t => ctx.types.includes(t[1]) || ctx.items.some(o => o.type === t[1]); /* a type no longer offered (a traffic cone) is still found by typing, and copied, where the scene has one */
  return node('add', 'Add…', { icon: 'adds', tok: 'Add', words: 'something new create put place bring insert', lead: 'What?', kids: () => things(ctx).filter(can).map(t => ({ ...thing(t), typed: !ctx.types.includes(t[1]) })), dyn: k => { const m = /^(\w+)\*(\d+)$/.exec(k), t = m && things(ctx).find(x => x[0] === m[1]); return t && can(t) ? thing(t, Math.max(2, Math.min(12, +m[2]))) : null; } });
}
/* finished shots to start from (TEMPLATES in templates.js: [key, name, what is in it, a short name for its tile]) */
const setsNode = ctx => node('sets', 'Templates…', { tok: ctx.items.length ? 'Replace this scene with' : 'Start with', words: 'ready made premade starter set scene example sample', lead: 'Which one?', kids: () => ctx.sets.map(([k, name, , short]) => {
  const n = short || name; return node('set:' + k, n, { icon: 'sets', pic: k, tok: n, words: name, done: () => ({ say: (ctx.items.length ? 'Replace this scene with ' : 'Start with ') + name, steps: [{ op: 'set', kind: k }] }) });
}) });
function sceneNode(ctx) {
  /* with something moving in the shot: does it keep its time (what happens when nothing more is picked) or does it stretch along? */
  const lenDone = (s, fit) => () => ({ say: 'The shot is ' + secs(s) + ' seconds long', steps: [{ op: 'length', s, ...(fit ? { fit } : {}) }] }), more = s => s > ctx.end;
  const len = s => node('s:' + s, 'seconds', { big: secs(s), tok: secs(s) + ' seconds', done: lenDone(s), ...(ctx.times ? { lead: 'And what is in it?', kids: () => [
    node('keep', more(s) ? 'Add time at the end' : 'Cut the end off', { icon: 'length', tok: more(s) ? 'with time added at the end' : 'with the end cut off', words: 'keep timing', done: lenDone(s) }),
    node('fit', (more(s) ? 'Stretch ' : 'Squeeze ') + (ctx.shots > 1 ? 'the camera move' : 'everything'), { icon: 'length', tok: (more(s) ? 'stretching ' : 'squeezing ') + (ctx.shots > 1 ? 'the camera move' : 'everything'), words: 'fit slower faster', done: lenDone(s, true) })] } : {}) });
  const app = (cmd, label, words, typed) => node(cmd, label, { words, typed, now: true, done: () => ({ say: label, steps: [{ op: 'app', cmd }] }) });
  return node('scene', 'Length and size…', { tok: 'The shot', words: 'scene video project light length more settings', lead: 'What do you want to change?', kids: () => [
    node('light', 'Light…', { tok: 'is lit like', words: 'sky sun weather time look mood', quiet: true, lead: 'Like what?', kids: () => LIGHT.map(([k, label, words]) => node(k, label, { icon: k === 'day' ? 'light' : null, tok: label.toLowerCase(), short: k === 'day' ? label : label + ' light', words, done: () => ({ say: 'Light: ' + label.toLowerCase(), steps: [{ op: 'env', env: k }] }) })) }),
    node('weather', 'Weather…', { tok: 'has', words: 'sky storm', quiet: true, lead: 'What is it like?', kids: () => [
      ...WEATHER.map(([fall, amount, label, words]) => node(fall + Math.round(amount * 100), label, { icon: fall + (amount < 0.5 ? 1 : amount < 1 ? 2 : 3), tok: label.toLowerCase(), words, done: () => ({ say: 'Weather: ' + label.toLowerCase(), steps: [{ op: 'weather', fall, amount }] }) })),
      node('dry', 'Dry', { tok: 'no rain or snow', words: 'stop rain snow clear none', done: () => ({ say: 'No rain or snow', steps: [{ op: 'weather', fall: 'dry' }] }) }),
      ...[['breeze', 'Breeze', 'a breeze', 0.35, 'light wind windy'], ['wind', 'Strong wind', 'a strong wind', 0.65, 'windy'], ['gale', 'Gale', 'a gale', 1, 'strong wind windy storm'], ['calm', 'No wind', 'no wind', 0, 'stop calm still windless']].map(([k, label, tok, wind, words]) => node(k, label, { icon: k === 'calm' ? k : 'wind', tok, words, done: () => ({ say: wind ? 'Weather: ' + tok : label, steps: [{ op: 'wind', wind }] }) })),
    ] }),
    node('length', 'Length…', { tok: 'lasts', words: 'duration long longer shorter shot seconds', length: true, lead: 'How long?', kids: () => [5, 8, 10, 15].map(len), dyn: k => { const m = /^s:(\d+(?:\.\d+)?)$/.exec(k); return m ? len(Math.max(1, Math.min(120, +m[1]))) : null; } }),
    ctx.sizes && node('resolution', 'Size…', { icon: 'size', tok: 'exports at', words: 'resolution dimensions', lead: 'How large?', kids: () =>
      ctx.sizes.map(([px, label]) => node('px' + px, label.split(' ')[0], { icon: 'size', words: label, done: () => ({ say: 'Export at ' + label, steps: [{ op: 'resolution', px }] }) })) }),
    app('newshot', 'New shot', 'another second angle'), /* what has a button of its own on the screen is found by typing only */ app('newtake', 'New take', 'another try version alternative duplicate', true), app('play', 'Play', 'watch preview start', true), app('undo', 'Undo', 'back wrong mistake', true), app('redo', 'Redo', '', true), app('save', 'Save', 'project file', true), app('export', 'Export', 'render download mp4 video finish export for ai zip frame pack contact sheet', true),
  ] });
}
const subjectNode = (ctx, o) => (o.locked ? item(o, { none: o.name + ' is locked. Unlock it first (Ctrl+L).' }) : o.person ? personNode(ctx, o) : thingNode(ctx, o));
/* Paired actions share the ordinary preview/commit transaction. The ids always come from
   the selection, except for Frame both when there are just two people in the scene. */
const pairOf = ctx => (ctx.pair || []).map(id => ctx.items.find(o => o.id === id && o.person)).filter(Boolean);
function pairNode(ctx, ps) {
  const [a, b] = ps, ids = ps.map(x => x.id);
  const both = (say, steps) => () => ({ say: a.name + ' and ' + b.name + ' ' + say, steps });
  const face = x => ps.map((p, j) => ({ op: 'face', eyes: true, id: p.id, at: x || ps[1 - j].id }));
  /* a pose has a time, as for one person; not chosen: the playhead, for that is what is on the screen */
  const now = ctx.T > 0.05 ? Math.min(ctx.T, Math.max(0, ctx.end - 0.3)) : 0;
  const pose = (k, say) => timed(ctx, { acts: [], path: null }, t => { const s = snap(ctx, t == null ? now : t); return { say: a.name + ' and ' + b.name + ' ' + say + ' ' + at(s), when: at(s), steps: ps.map(p => ({ op: 'pose', id: p.id, pose: k, t: s })) }; }, false, t => ps.every(p => ctx.can(p.id, k, t)), { t: now, label: 'At the playhead' });
  return node('pair', '2 people', { tok: '2 people', lead: 'What should they do?', typed: true, kids: () => [
    node('dialogue', 'Talk to each other', { icon: 'talk', words: 'conversation dialogue' }),
    node('together', 'Walk together…', { icon: 'walk', tok: 'walk together', lead: 'Where to?', kids: () =>
      [['left', 'To the left'], ['right', 'To the right'], ['camera', 'Towards the camera'], ['away', 'Away from the camera']].map(([dir, label]) =>
        node(dir, label, { icon: 'walk', done: both('walk together ' + label.toLowerCase(), [{ op: 'together', ids, dir }]) })) }),
    node('each', 'Look at each other', { icon: 'face', done: both('look at each other', face()) }),
    node('face', 'Look at…', { lead: 'At who or what?', kids: () => [node('camera', 'The camera', { icon: 'i:camera', done: both('look at the camera', face('camera')) }),
      ...ctx.items.filter(o => !ids.includes(o.id)).map(o => item(o, { done: both('look at ' + o.name, face(o.id)) }))] }),
    frameBoth(ctx, ps),
    node('stand', 'Stand up', timed(ctx, { acts: [], path: null }, t => { /* only who sits or is down then: somebody else's walk goes on */
      const s = snap(ctx, t == null ? now : t), low = ps.filter(p => ctx.low(p.id, s)), who = low.length ? low : ps;
      return { say: who.map(p => p.name).join(' and ') + (who.length > 1 ? ' stand up ' : ' stands up ') + at(s), when: at(s), steps: who.map(p => ({ op: 'pose', id: p.id, pose: 'stand', t: s, up: true })) };
    }, false, () => true, { t: now, label: 'At the playhead' })),
    node('same', 'Same pose…', { icon: 'stand', lead: 'Which pose?', kids: () => [['wave', 'Wave'], ['talk', 'Talk'], ['point', 'Point'], ...POSES.slice(1)].map(([k, label]) => node(k, label, pose(k, label.toLowerCase()))) })
  ] });
}
function frameBoth(ctx, ps) {
  const [a, b] = ps;
  return node('both', 'Frame both', { icon: 'size', who: 'Camera', tok: 'frames ' + a.name + ' and ' + b.name, lead: 'How close?', kids: () =>
    ['Wide', 'Medium', 'Close'].map(label => {
      const size = label.toLowerCase(), done = where => () => ({ say: label + ' two-shot of ' + a.name + ' and ' + b.name,
        steps: [{ op: 'size', size: 'two', id: a.id, over: b.id, pairSize: size, where }] });
      return node(size, label, { icon: ['wide', 'medium', 'cu'][['Wide', 'Medium', 'Close'].indexOf(label)], lead: ctx.path ? 'Where does it belong?' : '', done: done(ctx.path ? ctx.half : 'whole'),
        kids: !ctx.path ? null : () => [['start', 'At the start'], ['end', 'At the end of the move'], ['whole', 'The whole shot']].map(([k, l]) => node(k, l, { icon: 'size', done: done(k) })) });
    }) });
}
/* The rows are a single choice. Changing one keeps the others, including a spot clicked in the scene. */
function actionRows(ctx, picks) {
  const [root, action, one, two, three] = picks, pair = pairOf(ctx), people = ctx.items.filter(o => o.person);
  const form = (who, verb, rows, say, steps) => ({ picks, tokens: [{ text: who, i: 0 }, { text: verb, i: 1 }], lead: '', options: [], rows, done: { say, steps } });
  const row = (title, values, key, make) => [title, values.map(([v, text, spot]) => [text, make(v), key === v, spot, v])];
  if (root === 'pair' && action === 'dialogue' && pair.length === 2) {
    const [a, b] = pair, from = pair.some(p => p.timed) ? snap(ctx, ctx.T) : 0, mode = one || (pair.every(p => ctx.sits(p.id, from)) ? 'sit' : 'stand'), camera = two || 'two', where = ctx.path ? three || ctx.half : 'whole', t = mode !== 'walk' ? from : 0; /* (with something of their own in the shot: from the playhead on; else all through) */
    const who = a.name + ' and ' + b.name, verb = 'talk to each other, ' + ({ stand: 'standing', sit: 'sitting', walk: 'walking' })[mode] + (t > 0.05 ? ', ' + at(t) : '') + (camera === 'all' ? ', as 3 shots' : '');
    const to = (m, c, w) => [root, action, m, c, w];
    return form(who, verb, [
      row('They', [['stand', 'stand'], ['sit', 'sit'], ['walk', 'walk side by side']], mode, k => to(k, camera, where)),
      row('Camera', [['two', 'Two-shot'], ['first', 'Over ' + a.name + "'s shoulder"], ['second', 'Over ' + b.name + "'s shoulder"], ['all', 'All three, as shots']], camera, k => to(mode, k, where)),
      ...(ctx.path ? [row('Frame', [['start', 'At the start'], ['end', 'At the end'], ['whole', 'Replace the move']], where, k => to(mode, camera, k))] : [])
    ], who + ' ' + verb, [{ op: 'dialogue', ids: [a.id, b.id], mode, camera, where, t }]);
  }
  const o = people.find(x => '#' + x.id === root);
  if (o && action === 'enter' && !o.locked && !o.busy) {
    const side = one || 'left', mates = people.filter(x => x !== o), seat = ctx.items.find(x => x.seat && !x.vehicle && ctx.free(o.id, x.id, ctx.end));
    const ends = [...mates.map(x => ['#' + x.id, 'beside ' + x.name]), ...(seat ? [['seat:' + seat.id, 'on ' + seat.name]] : []),
      ...(!mates.length && !seat ? [['here', 'here']] : []), ['spot', 'at a spot I click', o.id]];
    const end = two && (/^at:/.test(two) || ends.some(x => x[0] === two)) ? two : ends[0][0];
    return form(o.name, 'enters', [
      row('From', [['left', '← left of the picture'], ['right', 'right of the picture →'], ['behind', 'behind the camera']], side, k => [root, action, k, end]),
      row('Ends', ends, end.startsWith('at:') ? 'spot' : end, k => [root, action, side, k].slice(0, k === 'spot' ? 3 : 4))
    ], o.name + ' enters', [{ op: 'enter', id: o.id, side, end }]);
  }
}
function roots(ctx) {
  const rank = o => o.animal ? 0 : o.vehicle ? 1 : flat(o) || o.type === 'floor' ? 3 : 2;
  const p = ctx.items.filter(o => o.person), rest = ctx.items.filter(o => !o.person).sort((a, b) => rank(a) - rank(b)), sets = ctx.sets.length ? [setsNode(ctx)] : [], big = ctx.items.length ? [cameraNode(ctx), addNode(ctx), ...sets, sceneNode(ctx)] : [...sets, addNode(ctx), cameraNode(ctx), sceneNode(ctx)]; /* an empty stage: a template or the first thing in it come first */
  for (const n of big) n.tool = ctx.items.length > 0; /* what is in the scene (people, vehicles, the rest), then the general tools: the box keeps these apart */
  const pair = pairOf(ctx);
  return [...p, ...rest].map(o => subjectNode(ctx, o)).concat(big, pair.length === 2 ? [pairNode(ctx, pair)] : []);
}
/* the sentence starts with what is selected */
export const askSubject = ctx => ctx.pair?.length === 2 ? ['pair'] : ctx.multi ? [] : (ctx.sel === 'camera' ? ['camera'] : ctx.items.some(o => o.id === ctx.sel) ? ['#' + ctx.sel] : []);

const step = (list, n, k) => list.find(x => x.k === k && !x.off) || (n && n.dyn ? n.dyn(k) : null);
function follow(ctx, picks) {
  const all = roots(ctx), trail = [], keys = []; let n = null;
  const go = x => { n = x; trail.push(x); keys.push(x.k); };
  for (const k of picks) { let x = step(n ? kidsOf(n) : all, n, k); if (!x && n && n.first) { const y = step(kidsOf(n.first), n.first, k); if (y) { go(n.first); x = y; } } if (!x) break; go(x); keys[keys.length - 1] = k; }
  if (n && n.first) go(n.first); /* a vehicle: the seat they would take is picked already, and shown beside the other one (seats, askAt) */
  return { all, trail, n, keys };
}
const option = (n, picks, label = n.label, icon = n.icon || n.k) => ({ label, picks, now: !!n.now, more: !n.done, hex: n.hex || null, del: !!n.del, tool: !!n.tool, pic: n.pic || null, icon, big: n.big || null, off: n.off || null });
export function askAt(ctx, picks) {
  if (picks[1] === 'dialogue' || picks[1] === 'enter') { const form = actionRows(ctx, picks); if (form) return form; }
  const { all, trail, n, keys: good } = follow(ctx, picks), list = n ? kidsOf(n) : all;
  const d = n && n.done ? n.done() : null;
  const ci = trail.findIndex(x => x.first), cab = ci >= 0 ? trail[ci] : null, seats = cab ? kidsOf(cab).map(x => ({ ...option(x, [...good.slice(0, ci + 1), x.k, ...good.slice(ci + 2)]), sel: x === trail[ci + 1] || x.k === good[ci + 1] })) : null, swap = seats && seats.find(x => !x.sel && !x.off); /* another seat keeps the time they picked */
  const di = trail.findIndex(x => x.crew), rest = good.slice(di >= 0 ? 3 : 2), crew = d && d.crew ? d.crew.map(x => ({ label: x.label, off: x.off, sel: di >= 0 && trail[di].k === x.k, picks: [...good.slice(0, 2), x.k, ...rest] })) : null; /* another driver keeps the way and the time too */
  const tokens = trail.map((x, i) => (d && d.driven && x.crew ? { text: '' } : { text: x.tok, i, ...(cab && i === ci + 1 ? (swap ? { to: swap.picks } : { i: ci }) : {}) })).filter(x => x.text); { const w = trail.find(x => x.who); if (w && tokens[0]) tokens[0].text = w.who; } /* (picked with two people selected, but it is the camera that does it) */ if (trail[2] && trail[1].k === 'send') tokens.splice(0, 2, tokens[1], tokens[0]); /* "Man 1 walks to" "Car 1", picked the other way round */
  const up = trail[trail.length - 2], back = n && !list.length, from = back ? (up ? kidsOf(up) : all) : list, base = back ? good.slice(0, -1) : good, asks = back ? up : n, tn = n && n.timed ? n : back && up && up.timed ? up : null, len = (n && n.length) || (back && up && up.length);
  return { picks: good, tokens, lead: back && d ? '' : asks ? asks.lead : 'What do you want to do?', options: from.filter(x => !x.typed || (back && x.k === n.k)).map(x => ({ ...option(x, [...base, x.k]), sel: !!back && x.k === n.k })), done: d, timed: !!(n && n.timed), put: (trail.findLast(x => x.put) || {}).put || null, none: n && !n.done && n.none && !list.some(x => !x.off) ? n.none : null, seats, crew, when: tn ? { base: n.timed ? good : good.slice(0, -1), back: cab ? good.slice(0, ci) : null, range: !!tn.range, end: ctx.end, stops: kidsOf(tn).filter(x => /^t:[\d.]/.test(x.k)).map(x => parseFloat(x.k.slice(2))) } : null, num: len ? { base: n.length ? good : good.slice(0, -1), t: +(/^s:([\d.]+)/.exec(good[good.length - 1]) || [0, ctx.end])[1] } : null };
}

/* ---- typing: a search through the same choices ---- */
const SKIP = new Set(('the a an to at on of and then please i want make makes can you how do does with for she he they it its her him them his their is are be that this let lets get have into towards toward from so now my me would like just should could'
  + ' second seconds sec secs s m').split(' '));
/* what people say for getting into and out of things, as one word of its own: "get out" is not "arms out" */
const GO = '\\b(?:get|gets|getting|got|climbs?|hops?|jumps?|steps?) (?:back )?';
const BOARD = [[new RegExp(GO + '(?:in|into|inside|on|onto|aboard)\\b(?: to\\b)?(?! (?:the |a |his |her |their )?phone)', 'gi'), 'getin', 'get in'], [new RegExp(GO + '(?:out|off)\\b(?: of\\b)?', 'gi'), 'getout', 'get out']];
const WIPE = { label: 'delete', tok: '', words: 'remove erase clear' }; /* only these words offer to delete anything */
const SOFT = new Set('in out up down off around some very there here new by go goes going slowly quickly bit long one'.split(' ')); /* these help when they match, and are never reported as unknown */
const NUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const split = s => s.toLowerCase().split(/[^a-z0-9:\u00c0-\uffff]+/).filter(Boolean);
const stem = w => (w.length > 4 ? w.replace(/(?:ning|ting|ping|ing|ies|es|ed|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w);
/* one letter wrong, missing, extra or swapped */
function close(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
function hits(w, n, loose) {
  const ts = n.toks || (n.toks = split(n.label + ' ' + n.tok + ' ' + n.words)); if (/^\d/.test(w)) return ts.includes(w);
  const r = stem(w); return ts.some(t => t.startsWith(w) || (r.length > 2 && (t.startsWith(r) || stem(t) === r)) || (loose && w[0] === t[0] && (w.length > 4 ? close(w, t) : w.length === 4 && t.length === 4 && [...w].sort().join('') === [...t].sort().join(''))));
}
/* times typed in the search: "at 3 s", "2.5 seconds", "from 1 to 4 s" -> the key of a time choice, and the words without it */
function takeTime(q) {
  const S = '(?:s|secs?|seconds?)', N = '(\\d+(?:[.,]\\d+)?)', num = x => +x.replace(',', '.');
  for (const [re, fn] of [['\\b(?:from |between )?' + N + ' ?' + S + '? ?(?:to|and|-|until) ?' + N + ' ?' + S + '(?= |$)', m => [num(m[1]), num(m[2])]], ['\\b(?:from|between) ' + N + ' (?:to|and|until) ' + N + '(?= |$)', m => [num(m[1]), num(m[2])]], ['\\b(?:(?:at|after|from|in|for) )?' + N + ' ?' + S + '(?= |$)', m => [num(m[1])]], ['\\b(?:at|after) ' + N + '(?= |$)', m => [num(m[1])]]]) {
    const m = new RegExp(re, 'i').exec(q); if (m) { const t = fn(m); return { t: t.length > 1 && t[1] > t[0] ? t : [t[0]], text: q.slice(0, m.index) + ' ' + q.slice(m.index + m[0].length) }; }
  }
  return { t: null, text: q };
}
/* "walks to the table and waves": the first thing now, the rest is kept for after it. Only when no one choice has every word, and never a word dropped */
export function askFind(ctx, picks, q) {
  if (ctx.near) ctx = { ...ctx, dist: ctx.near }; /* (only finds the choices; the one picked is worked out exactly by askAt) */
  const r = findOne(ctx, picks, q), m = /^(.*?\S),?\s+(?:and then|then|and)\s+(\S.*)$/i.exec(q.trim()); if (!m || r.whole) return r;
  const a = findOne(ctx, picks, m[1]), options = a.exact ? a.options.filter(o => !o.now && !o.more && o.picks.length > 1) : [];
  return options.length ? { ...a, options, rest: m[2] } : r;
}
function findOne(ctx, picks, q) {
  for (const [re, w] of BOARD) q = q.replace(re, w);
  const { all, trail, n } = follow(ctx, picks), here = picks.slice(0, trail.length), time = takeTime(q.trim()), LIMIT = 24;
  if (n && n.timed) { const m = /^(?:at |from |after )?(\d+(?:[.,]\d+)?)(?: ?(?:to|-|until) ?(\d+(?:[.,]\d+)?))?/i.exec(q.trim()), t = time.t || (m && [+m[1].replace(',', '.'), ...(m[2] ? [+m[2].replace(',', '.')] : [])]); if (t) { const k = 't:' + t.join('-'), x = n.dyn(k); if (x) return { options: [option(x, [...here, k])], miss: [], exact: true, whole: true }; } }
  if (n && n.length) { const m = /\d+(?:[.,]\d+)?/.exec(q); if (m) { const k = 's:' + m[0].replace(',', '.'), x = n.dyn(k); return { options: [option(x, [...here, k])], miss: [], exact: true, whole: true }; } }
  let words = split(time.text).filter(w => !SKIP.has(w) && !SKIP.has(stem(w)) && (w.length > 1 || /\d/.test(w))); if (words.includes('getin')) words = words.filter(w => !/^(?:walks?|walking|goes|go|over|up)$/.test(w)); /* (getting in takes the walk there with it) */
  const becomes = /\b(?:make|turn|change|swap)/i.test(q), side = /^\s*(?:add|put|place|insert)\b(.*?)\b(?:next to|close to|beside|near|by|behind|in front of|on top of|on|left of|right of)\b/i.exec(q), first = side ? split(side[1]) : null, /* "add a tree next to Pine tree 2": the words for the new thing, before those for where it goes */
    count = words.filter(w => !first || first.includes(w)).map(w => NUM[w] || (/^\d+$/.test(w) && +w > 1 && +w < 13 ? +w : 0)).find(Boolean) || 0, hard = words.filter(w => !SOFT.has(w));
  if (!words.length) { if (!time.t) return { options: [], miss: [], exact: false }; const s = Math.max(1, Math.min(120, time.t[0])); return { options: [{ label: 'Make the shot ' + secs(s) + ' seconds long', picks: ['scene', 'length', 's:' + s], now: false, more: false, hex: null, del: false, icon: 'length', big: null, off: null }], miss: [], exact: true }; }
  const cur = here[0] || null;
  /* in a big scene: the one the sentence is about, the camera, adding, the shot, whoever is named best, and the first few others */
  const near = loose => {
    if (all.length < 30) return all; const own = new Map(all.map(x => [x, words.filter(w => hits(w, x, loose)).length])), named = all.filter(x => x.k[0] === '#' && own.get(x)).sort((a, b) => own.get(b) - own.get(a)).slice(0, 12);
    const keep = new Set([...all.filter(x => x.k[0] !== '#' || x.k === cur), ...named]); for (const x of all) { if (keep.size >= 22) break; keep.add(x); } return all.filter(x => keep.has(x));
  };
  const run = loose => {
    const out = []; let seq = 0;
    const visit = (nodes, path, got, depth, home) => {
      for (const x of nodes) { if (x.off || (x.del && !words.some(w => w.length > 2 && hits(w, WIPE, loose)))) continue;
        const own = words.filter(w => hits(w, x, loose)); let p = [...path, x], g = own.length ? new Set([...got, ...own]) : got, node2 = x;
        if (count && path.length && path[path.length - 1].k === 'add' && own.length) { const k = x.k + '*' + count; node2 = path[path.length - 1].dyn(k); if (node2) { p = [...path, node2]; g = new Set([...g, ...words.filter(w => NUM[w] === count || +w === count)]); } else node2 = x; }
        if (own.length) out.push({ p, g, exact: own.filter(w => (x.toks || []).includes(w)).length, home, depth, seq: seq++, n: node2 });
        const left = words.some(w => !g.has(w));
        if (x.kids && !x.timed && !x.shallow && (left || (time.t && !x.length)) && (depth === 0 || home || g.size || x.quiet)) visit(kidsOf(node2), p, g, depth + 1, home);
      }
    };
    if (here.length > 1) visit(kidsOf(n), [], new Set(), 0, 2);
    if (!out.some(o => hard.every(w => o.g.has(w)))) for (const r of near(loose)) visit([r], [], new Set(), 0, r.k === cur ? 1 : 0);
    return out;
  };
  const worth = o => o.g.size - [...o.g].filter(w => SOFT.has(w)).length * 0.6;
  const best = l => l.reduce((m, o) => Math.max(m, worth(o)), 0);
  let found = run(false); if (hard.some(w => !found.some(o => o.g.has(w))) || !found.length) { const more = run(true); if (best(more) > best(found)) found = more; }
  if (time.t) { const fit = found.filter(o => o.n.timed || o.n.length || o.n.first); if (fit.length) found = fit; }
  const top = best(found), full = found.filter(o => worth(o) >= top - 0.01);
  /* exact: one choice has everything that was typed; miss: the words nothing here has */
  const exact = full.some(o => hard.every(w => o.g.has(w))), miss = exact ? [] : hard.filter(w => !full.some(o => o.g.has(w))).map(w => (BOARD.find(b => b[1] === w) || [])[2] || w);
  const label = o => { const base = o.home === 2 ? o.p : o.p.slice(1), subj = o.home === 2 ? null : o.p[0]; if (!base.length) return subj.label; if (o.n.done && !o.n.timed && !o.n.length && !(o.n.first && time.t) && (subj ? subj.k !== cur || /^(?:camera|add|scene)$/.test(subj.k) : here[0] === 'camera')) return o.n.short || o.n.done().say;
    const said = base.filter((x, i) => !(x.quiet && i < base.length - 1)); let s = said.map((x, i) => (i ? x.tok : x.label.replace(/…$/, said.length > 1 ? '' : '…'))).filter(Boolean).join(' ');
    if (subj && subj.k === 'add') s = 'Add ' + said.map(x => x.tok).join(' '); else if (subj && subj.k !== cur && subj.k !== 'scene' && !s.includes(subj.label)) s = subj.k[0] === '#' && subj.label.length > 14 ? s + ' (' + subj.label + ')' : subj.label.replace(/^Camera…$/, 'Camera') + ': ' + s; return s; }; /* (a long name comes last: what differs is read first) */
  const last = words.filter(w => /^(?:m[ae]n|wom[ae]n|child|boy|girl|kid|lady|guy)$/.test(w)).pop(), turns = o => becomes && o.p.some(x => x.k === 'body') && (!last || hits(last, o.n)); /* "make the woman a man" */
  const plain = /^\s*(?:add|put|place|insert)\b(?!.*\b(?:another|more)\b)/i.test(q), fresh = o => plain && o.p[0].k === 'add' && o.p.length > 1; /* "add a bus" with a bus there: a bus of its own */
  const what = first && first.filter(w => words.includes(w) && !NUM[w] && !/^\d+$/.test(w) && !SOFT.has(w)), where = first && split(q.slice(side[0].length)).filter(w => words.includes(w));
  const sides = o => { if (!first || o.p[0].k !== 'add' || !o.p[1]) return 0; const x = o.p.find(y => y.k[0] === '#'); return what.reduce((n, w) => n + (hits(w, o.p[1]) ? 1 : -1), 0) + (x ? where.filter(w => hits(w, x)).length : 0); };
  const names = new Map(ctx.items.map(x => ['#' + x.id, split(x.name)])), called = o => o.p.filter(x => names.has(x.k) && names.get(x.k).every(t => (where || words).includes(t))).length; /* "delete tree 1": Tree 1 before Pine tree 1 */
  const over = o => ctx.items.length > 0 && o.p[0].k === 'sets'; /* a template would replace what is there: never the first answer to a word it shares */
  full.sort((a, b) => turns(b) - turns(a) || fresh(b) - fresh(a) || sides(b) - sides(a) || over(a) - over(b) || (b.p.length === 1 && b.n.k === 'camera') - (a.p.length === 1 && a.n.k === 'camera') || b.home - a.home || called(b) - called(a) || b.exact - a.exact || a.depth - b.depth || a.seq - b.seq);
  const pic = o => { const x = [...o.p].reverse().find(y => !y.sub) || o.p[0]; return x.icon || x.k; };
  const seen = new Set(), options = [];
  for (const o of full) {
    if (options.length >= LIMIT) break; if (!exact && o.n.del) continue; /* "delete the lamp" with no lamp never offers to delete something else */
    const p = [...(o.home === 2 ? here : []), ...o.p.map(x => x.k)]; let l = label(o); if (time.t && o.n.first) { p.push(o.n.first.k); l += ' ' + o.n.first.tok; } const tn = o.n.first || o.n; /* (a vehicle: the seat they would take, and its time) */
    if (time.t && tn.timed) { const t = tn.range ? time.t : time.t.slice(0, 1); p.push('t:' + t.join('-')); l += t.length > 1 ? ', ' + t.map(secs).join(' to ') + ' s' : (time.t.length > 1 ? ', starting at ' : ' at ') + secs(t[0]) + ' s'; } else if (time.t && o.n.length) { p.push('s:' + time.t[0]); l = 'Make the shot ' + secs(time.t[0]) + ' seconds long'; }
    if (!seen.has(l)) { seen.add(l); options.push(option(time.t && (tn.timed || tn.length) ? tn.dyn(p[p.length - 1]) : o.n, p, l, pic(o))); }
  }
  return { options, miss, exact, whole: exact && full.some(o => words.every(w => o.g.has(w))) };
}

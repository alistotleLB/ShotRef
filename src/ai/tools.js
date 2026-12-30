/* The building actions the AI assistant may call (Claude tool definitions). Pure data, import-free.
 * engine.js runs them; design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 * Units: metres, degrees, seconds. +Y is up, the floor is y 0. "turn" is the heading in degrees: 0 faces +Z, 90 faces +X.
 * Every input is checked again in engine.js (the model's JSON is never trusted).
 */
const V3 = d => ({ type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: d });
const V2 = d => ({ type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: d });
const COLOR = { type: 'string', description: 'Colour as #rrggbb' };
const PATH_POINTS = { type: 'array', maxItems: 40, items: { type: 'object', properties: { t: { type: 'number', description: 'Seconds from the start of the shot. With speed, on the first point only.' }, x: { type: 'number' }, z: { type: 'number' }, y: { type: 'number' }, turn: { type: 'number' },
  to: { type: 'string', description: 'Instead of x and z: an item (id or name) it walks to; it stops gap clear of it, on the side given or the nearest side. A to point with side mid-path is a waypoint (round the back of the table).' },
  side: { type: 'string', description: 'With to: which side of that item, as next_to takes it (front, back, left, right, the diagonals, screen-left, screen-right, nearer, farther).' },
  gap: { type: 'number', description: 'With to: clear metres from its edge (default 0.3).' }, offset: { type: 'number', description: 'With to and side: metres along that side.' } } } };
const PATH_AVOID = { type: 'boolean', description: 'Route each leg round the items that stay still (furniture, parked cars, people standing), adding corner points. Default true for people, false for vehicles and other items.' };
const PATH_FACE = { type: 'boolean', description: 'true: it turns to face where its path goes, whatever turn its points have (people, vehicles and built-in animals do by themselves; give it for a model of an animal). false: it keeps its turn (a sliding door, a box on a belt, walking backwards).' };
const PATH_SPEED = { type: 'number', description: 'Metres a second: one steady speed, and ShotRef works out every time from the distances (a walk 1.4, a stroll 0.8, a run 3 to 6, a car 8 to 14, a chase up to 30; a cat or dog trots at 2 to 3 and runs at 6 to 9, a horse gallops at 12 to 15). Give t on the first point only.' };

/* the fields an item can be given when it is added or changed */
const ITEM_FIELDS = {
  name: { type: 'string', description: 'A short name people will see in the Items list, e.g. "Detective" or "Red car".' },
  x: { type: 'number', description: 'Metres, left/right.' },
  z: { type: 'number', description: 'Metres, towards/away (+Z is the default camera side).' },
  y: { type: 'number', description: 'Metres above the floor. Leave out: things stand on the floor or on what is under them.' },
  turn: { type: 'number', description: 'Heading in degrees. 0 faces +Z, 90 faces +X, 180 faces -Z.' },
  scale: { anyOf: [{ type: 'number' }, V3('x, y, z scale')], description: 'Size factor (1 = normal). A number scales evenly.' },
  color: COLOR,
  body: { type: 'string', enum: ['man', 'woman', 'child'], description: 'People only.' },
  height: { type: 'number', description: 'People only: height in metres (0.8 to 2.2).' },
  pose: { type: 'string', description: 'People: one of the poses in the catalogue at the end of your instructions (stand, walk, run, sit, drive, talk, point, ...); seated poses need seat_person. Animals: stand, sit, walk or run (sit needs no seat, and a horse lies down instead; on a path it sits before it sets off and after it arrives).' },
  shirt: { ...COLOR, description: 'People only: top colour.' },
  trousers: { ...COLOR, description: 'People only: trousers colour.' },
  hair: { ...COLOR, description: 'People only: hair colour.' },
  skin: { ...COLOR, description: 'People only: skin colour.' },
  looks_at: { type: 'string', description: 'People only: id or name of what they look at, "camera", or "" to look ahead.' },
  kind: { type: 'string', enum: ['sedan', 'convertible', 'coupe', 'suv', 'van', 'bus', 'police', 'truck', 'leafy', 'pine', 'palm', 'bare', 'cat', 'dog', 'horse'], description: 'Vehicles (type car or van), trees and animals only: what kind it is. Trees: leafy (the usual one), pine, palm, bare (no leaves; its colour is the bark). Vehicles: truck is a box lorry, police a police car; convertible, coupe and police are sedan-sized. Riders keep their seats where the new kind has them.' },
  wheel: { type: 'string', enum: ['left', 'right'], description: 'Vehicles only: which side the steering wheel is on, seen by the driver: left (the usual one) or right (as in Britain or Japan). The driver goes along with it.' },
  convertible: { type: 'boolean', description: 'Cars only: open top (the same as kind convertible).' },
  police: { type: 'boolean', description: 'Cars only: flashing police lights on the roof (kind police is the police car).' },
  light: { type: 'string', enum: ['red', 'amber', 'green'], description: 'Traffic lights only.' },
  front: { type: 'number', description: '3D model items (downloaded or imported) only, when one goes sideways or backwards: the way its head or nose points in its own file (find_model\'s picture), in degrees: 0 towards +Z (the usual), 90 +X, 180 -Z, 270 -X. ShotRef turns it so that end is its front. Always measured on the file, not on how it stands now.' },
  motion_words: { type: 'string', description: 'A movement ShotRef cannot show, for the AI-video prompt: the words after its name, in the present tense ("gallops flat out, ears back", "flaps its wings slowly", "climbs the ladder"), at most 160 characters. ShotRef adds who it is and which way it goes. The picture does not change. "" takes it away.' },
  length: { type: 'number', description: 'Roads only: length in metres (4 to 400, new roads are 20). One long road instead of several placed end to end; it grows from its middle, both ways.' },
};

/* placing by another item instead of x and z (add_items and change_items); ShotRef measures both footprints */
const PLACE_FIELDS = {
  next_to: { type: 'string', description: 'id or name of the item it is placed by, instead of x and z.' },
  side: { type: 'string', enum: ['front', 'back', 'left', 'right', 'front-left', 'front-right', 'back-left', 'back-right', 'screen-left', 'screen-right', 'nearer', 'farther', 'on'], description: 'With next_to (default front): that item\'s own sides (a sofa\'s front is where you sit; a person\'s left is their own), or as the camera sees it (nearer: towards the camera), or on (on top of it).' },
  gap: { type: 'number', description: 'With next_to: clear metres between the two, edge to edge (default 0.3; negative tucks it in, a chair under a desk).' },
  offset: { type: 'number', description: 'With next_to: metres along that side from its middle, + towards screen right (or farther when the side runs away from the camera).' },
  between: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2, description: 'Two items (ids or names): it goes midway between them, instead of x and z.' },
  facing: { anyOf: [{ type: 'string' }, { type: 'number' }], description: 'Instead of turn: an item it turns to face (id or name), "camera", or with next_to "same" (its heading) or "away" (its back to it).' },
};

/* arranging all the items of one call (add_items and change_items) */
const SIDE_WORD = { type: 'string', description: 'front, back, left, right, front-left, front-right, back-left, back-right (that item\'s own sides), or screen-left, screen-right, nearer, farther (as the camera sees it)' };
const ARRANGE = {
  type: 'object', description: 'Places all the items of this call (leave their x and z out; an item\'s own turn or facing wins). ShotRef measures every footprint and answers with where each landed. row: in a line, left to right as the camera sees it. grid: rows of them. around: round an item, following its outline (people round a table), or on a circle with radius. scatter: a loose crowd in a round area.',
  properties: {
    shape: { type: 'string', enum: ['row', 'grid', 'around', 'scatter'] },
    next_to: { type: 'string', description: 'id or name: row and grid run along its side; around goes round it; scatter is by its side. Or give at.' },
    at: V2('[x, z]: the middle of the row, the circle (with radius) or the scatter, instead of next_to'),
    side: { ...SIDE_WORD, description: 'row, grid, scatter with next_to: which side of it (default front): ' + SIDE_WORD.description },
    gap: { type: 'number', description: 'Clear metres from next_to\'s edge (default 0.3).' },
    offset: { type: 'number', description: 'row, grid: metres along the side from its middle, + towards screen right.' },
    direction: { type: 'number', description: 'row, grid at a point: the heading the row runs along (default across the camera\'s view).' },
    spacing: { anyOf: [{ type: 'number' }, V2('grid: [across, between rows]')], description: 'Clear metres between neighbours (default people 0.5, vehicles 1.5, else 0.4).' },
    rows: { type: 'integer', description: 'grid: how many rows; the first is nearest next_to (or the camera).' },
    radius: { type: 'number', description: 'around: a circle, metres from the middle to the items (needed with at). scatter: the area\'s radius (default from the count).' },
    arc: { type: 'number', description: 'around: degrees of the way round (default 360; 180 a semicircle).' },
    toward: { anyOf: [SIDE_WORD, { type: 'number' }], description: 'around: where the middle of the arc lies from the middle (default farther: open to the camera), a side word or a heading.' },
    facing: { anyOf: [{ type: 'string' }, { type: 'number' }], description: 'in (to the middle or the edge: default for around), out, along (down the row: the default for vehicles in a row), camera (the default for the rest), or a heading. Not an item this call places.' },
    loose: { type: 'number', description: '0 (exact) to 1: people off the line and turned a little, natural.' },
  },
  required: ['shape'],
};

/* the fields only change_items takes: riding, the floor, how it turns and how fast it goes */
const MOVE_FIELDS = {
  rides_with: { type: 'string', description: 'id or name of the item it rides with: it moves and turns with it from now on (a cup on a tray, someone standing in a truck, a sign on a car), keeping its place at 0 s and its own path on top. "" stops riding (it stays where it is). Seated people go with seat_person.' },
  free: { type: 'boolean', description: 'false: back on the floor (or on what is under it). true: it may float at its height (a drone, a hanging lamp); giving y does that too.' },
  face_travel: { type: 'boolean', description: 'true: it turns to face where its path goes. false: it keeps the turn it is given (walking backwards, a car sliding).' },
  path_speed: { type: 'number', description: 'Retimes its path to one steady speed in metres a second, from its first point (a walk 1.4, a run 3 to 6, a car 8 to 14, a chase up to 30). Holds keep their length.' },
  action_speed: { type: 'number', description: 'People only: how fast an animated pose plays (talk, wave, phone, ...), 0.2 to 3 (1 normal).' },
};

export const AI_TOOLS = [
  {
    name: 'look_at_scene',
    description: 'Read the whole scene as text: settings, every item with its id, place, heading, size, pose and path, the camera and its move, the shots and this project\'s custom models (the catalogue of item types, sizes and poses is at the end of your instructions). Each message from the person already starts with the scene (whole the first time, then only the lines that changed), so call this only when you need the whole text again.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'look_through_camera',
    description: 'See the shot: renders the camera\'s picture at time t (seconds, default the current time) and returns it, with where each person lands in the frame (top (the head, or the hands when raised), feet, left and right edges, as % of the frame from the top-left, and which way they face: the camera, away, screen left or right; "out of frame" or "hidden behind" when so), and any measured framing problem (a subject\'s head cut off or lost under empty space, the frame\'s bottom edge at their ankles, knees or neck, a slightly tilted horizon). Use it after building or moving the camera to check the framing, and when matching a photo: with_photo "overlay" lays one of the person\'s photos over your frame at half strength, "side" puts the two side by side; photo_number picks which photo (Photo 1, Photo 2…; default the latest), for example the one that shows where the people stand. Compare, then fix the camera (height, aim, lens) and people (place, turn, pose) and look again. With strip true (t and with_photo are ignored) it returns the shot over time instead: numbered frames at the start, each camera key and the end in one picture (9 at most; thorough true gives 16, evenly spread), with where each person lands in each. Every frame of the shot is also measured without pictures, and the problems are listed with their times: framing (heads cut off, too much headroom, the frame cutting a joint, no room ahead of a moving person, people entering or leaving the frame), eyelines (someone talking who faces away from their partner, a subject with their back to the camera all shot), people (walking into each other or into things, jumps, a walk or run at the wrong speed, sliding without steps, impossible turns), vehicles (far too fast, moving sideways or backwards) and the camera (inside something, under the floor, lurching, snapping round a corner, panning faster than an operator, a slightly tilted horizon); the strip includes those moments; use it after building anything that moves (a path, an action, a camera move) to check the motion and framing all the way through. Look at most 4 times per answer.',
    input_schema: { type: 'object', properties: { t: { type: 'number' }, with_photo: { type: 'string', enum: ['none', 'overlay', 'side'] }, photo_number: { type: 'integer', minimum: 1 }, strip: { type: 'boolean' }, thorough: { type: 'boolean' } }, additionalProperties: false },
  },
  {
    name: 'look_from_above',
    description: 'See the set from straight above as a plan: a metre grid with numbers, every item\'s footprint with its name (people as circles with a tick where they face), the camera and the floor it sees, and the paths of everything that moves, with times. Quick and cheap, and not one of your looks: use it to check a layout, spacing, who stands where, and paths round furniture before you look through the camera. t: the moment (default 0 s). area: [x0, z0, x1, z1] in metres to zoom in (default: everything). paths false leaves the paths out. At most 6 per answer.',
    input_schema: { type: 'object', properties: { t: { type: 'number' }, area: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 }, paths: { type: 'boolean' } }, additionalProperties: false },
  },
  {
    name: 'make_options',
    description: 'When the person asks for options, alternatives or a few ways to do something (or their message says Show me options): make 2 or 3 versions to try, one take each, named by its idea in a few words ("Through the door", "Over her shoulder", "Low push-in"). Each starts as a copy of the current take; you start on Option A, build it, then switch to the next with manage_take and build that. Make them really different (blocking, camera, lens or move), not small variations. The person plays each on the stage and keeps one, all, or none. Not while options from before are still open.',
    input_schema: { type: 'object', properties: { ideas: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 3 } }, required: ['ideas'], additionalProperties: false },
  },
  {
    name: 'remember',
    description: 'Keep a note between chats, or forget one. add: a lasting preference or fact the person states or confirms, in one short sentence: about person for their habits in every project (frame shape, lens choices, how they like moves, how they want you to work), about project for this project only (who the characters are, the look of the location, a rule for every shot). Never details of the scene as it stands (the scene text has those), never guesses. forget: id is the id in brackets of a note from the notes you were shown, when the person says it no longer holds. The person sees each note in the chat and in the Memory page, and can undo or edit it.',
    input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['add', 'forget'] }, about: { type: 'string', enum: ['person', 'project'] }, note: { type: 'string' }, id: { type: 'string' } }, required: ['action'], additionalProperties: false },
  },
  {
    name: 'checkpoint',
    description: 'Keep the scene as it is now and go back to it later in this answer. save with a name (a short word; the same name replaces it; 8 at most) once something works, before a risky change; restore with that name puts the whole scene back exactly (items, camera, shots, takes) and lists the lines of the scene that changed back; list names them. Checkpoints last for this answer only, and one saved before the person edited the scene by hand can\'t be restored.',
    input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['save', 'restore', 'list'] }, name: { type: 'string' } }, required: ['action'], additionalProperties: false },
  },
  {
    name: 'add_items',
    description: 'Add people and objects to the scene. type is a catalogue type (listed at the end of your instructions) (person, car, table, wall, tree, ...) or "custom" with model_id from make_model, or one of the person\'s My models (model_id my:..., listed in the scene text). People face +Z at turn 0. Place each by x and z, or by another item (next_to with side, gap and facing, or between): ShotRef measures both and answers with where it landed. Or give arrange to place them all as a row, grid, ring or crowd. Returns the new ids, and any footprints that overlap.',
    input_schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array', minItems: 1, maxItems: 60,
          items: { type: 'object', properties: { type: { type: 'string' }, model_id: { type: 'string', description: 'For type "custom": the id make_model returned (or find_model\'s pp:...), a custom model\'s in this project, or my:... from My models.' }, ...ITEM_FIELDS, ...PLACE_FIELDS }, required: ['type'] },
        },
        arrange: ARRANGE,
      },
      required: ['items'],
    },
  },
  {
    name: 'change_items',
    description: 'Change items that are already in the scene (by id or exact name). Only the fields given change. Moving an item that has a path moves its whole path. Places are where it is at 0 s, in the world, also for an item that rides with another. next_to, between and facing place and turn it by other items, as in add_items.',
    input_schema: {
      type: 'object',
      properties: {
        items: { type: 'array', minItems: 1, maxItems: 60, items: { type: 'object', properties: { id: { type: 'string' }, visible: { type: 'boolean' }, ...ITEM_FIELDS, ...PLACE_FIELDS, ...MOVE_FIELDS }, required: ['id'] } },
        arrange: ARRANGE,
      },
      required: ['items'],
    },
  },
  {
    name: 'remove_items',
    description: 'Delete items (by id or exact name).',
    input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1 } }, required: ['ids'] },
  },
  {
    name: 'group_items',
    description: 'Group items so the person can select and move them as one with a click (a table and its chairs, a market stall and its goods). items (ids or names) become one group called name; when a group already has that name they join it. An item is in one group at a time, and a group left with one item goes. ungroup true instead takes items out of their groups, or with name alone dissolves that group. Groups change nothing in the shot, and the tools still change items one by one.',
    input_schema: { type: 'object', properties: { items: { type: 'array', maxItems: 60, items: { type: 'string' } }, name: { type: 'string' }, ungroup: { type: 'boolean' } } },
  },
  {
    name: 'seat_person',
    description: 'Sit a person on a chair, sofa, bed, in a vehicle\'s seat (a car, bus or truck; the van has none) or on a bike (bicycle, scooter, motorbike) (custom models have no seats). A vehicle\'s or a bike\'s riders ride along with it. pose "drive" puts them at the wheel; on a bike the pose is always "ride" (pedalling on a bicycle). This replaces any path they had.',
    input_schema: {
      type: 'object',
      properties: { person: { type: 'string', description: 'id or name' }, on: { type: 'string', description: 'id or name of the seat item' }, pose: { type: 'string', enum: ['sit', 'drive', 'ride'] } },
      required: ['person', 'on'],
    },
  },
  {
    name: 'set_path',
    description: 'Move an item over time through points (it passes each point at its time t, in seconds from the start of the shot). People walking or running should get pose "walk" or "run"; they face where they go. Vehicles and bikes drive nose first along the path (leave turn out; with turn values a car keeps them, for a slide or a reverse); a bike\'s rider rides along. A built-in animal (cat, dog, horse) faces where it goes and its legs follow its speed; give pose "walk" or "run" without speed or times for its own natural pace. Any other thing with a front needs face_travel true. Give speed instead of times when it moves at one steady speed (ShotRef measures the path); give t on every point when the timing matters (a stop, a wait, speeding up). A point may be an item instead of x and z (to: "walk to the door", with side for a waypoint: "round the back of the table"). People\'s paths go round still furniture and people by themselves (avoid), and the answer says what each path goes round, what it still touches and who moving it passes close to. Give one point to just hold a place; an empty list removes the path. For a crowd, give paths instead: a list of { id, points, pose, even_pace, speed, avoid, face_travel }, one per person or item, all in one call.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        points: PATH_POINTS,
        pose: { type: 'string', description: 'People: the pose while moving, usually walk or run. Animals: walk or run (with no speed and no times it moves at its own pace), or sit (it sits before and after).' },
        even_pace: { type: 'boolean', description: 'People only: one steady speed between points (default true).' },
        speed: PATH_SPEED, avoid: PATH_AVOID, face_travel: PATH_FACE,
        paths: { type: 'array', maxItems: 60, items: { type: 'object', properties: { id: { type: 'string' }, points: PATH_POINTS, pose: { type: 'string' }, even_pace: { type: 'boolean' }, speed: PATH_SPEED, avoid: PATH_AVOID, face_travel: PATH_FACE }, required: ['id', 'points'] }, description: 'Many paths at once (instead of id and points).' },
      },
    },
  },
  {
    name: 'add_action',
    description: 'A person changes pose at a moment in the shot (e.g. stands, then starts talking at 2 s). At t 0 it sets their starting pose. Somebody who sits stays in the seat for talk, wave, point and phone (two people talking at a table); any other pose gets them up. A built-in animal takes stand or sit (a horse lies down) from t on; on a path it sits once it has arrived. remove true takes their action at t away instead (with no t, all their actions; the starting pose stays). For a crowd, give actions: a list of { id, t, pose, remove }, all in one call.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' }, t: { type: 'number' }, pose: { type: 'string' }, remove: { type: 'boolean' },
        actions: { type: 'array', maxItems: 120, items: { type: 'object', properties: { id: { type: 'string' }, t: { type: 'number' }, pose: { type: 'string' }, remove: { type: 'boolean' } }, required: ['id'] }, description: 'Many actions at once (instead of id, t and pose).' },
      },
    },
  },
  {
    name: 'make_model',
    description: 'Make a new custom model for something the catalogue does not have (a bench, a kiosk, a boat, a microphone stand, ...) out of simple parts. Item space: metres, +Y up, the front faces +Z, the model is centred on x 0, z 0; it is stood on the floor for you. Each part: shape, size [x, y, z] (its full width, height and depth before turning; a cylinder\'s height is size y; a torus lies flat), position [x, y, z] of its centre, optional turn [x, y, z] in degrees and colour. Use real-world sizes and enough parts to read clearly in silhouette (usually 4 to 30). Every part is solid: leave a doorway, an arch or any gap people walk through empty (no dark box filling it in). The model belongs to this project only. Returns model_id for add_items with type "custom".',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        category: { type: 'string', enum: ['Props', 'Furniture', 'Vehicles', 'Nature', 'Buildings', 'Shapes'] },
        parts: {
          type: 'array', minItems: 1, maxItems: 80,
          items: {
            type: 'object',
            properties: {
              shape: { type: 'string', enum: ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'torus', 'wedge'], description: 'wedge: a ramp, full height at the back (-Z), sloping down to the front (+Z).' },
              size: V3('width, height, depth in metres'), position: V3('centre in metres'), turn: V3('degrees about x, y, z'), color: COLOR,
              glass: { type: 'boolean', description: 'See-through glass (windows).' },
            },
            required: ['shape', 'size', 'position'],
          },
        },
      },
      required: ['name', 'parts'],
    },
  },
  {
    name: 'find_model',
    description: 'Free 3D models from Poly Pizza (desktop app only), for a real thing the catalogue lacks: an animal other than a cat, dog or horse, a helicopter, a boat, a statue, a piano. First search (a word or two in English, optional category): you get up to 8 models with their ids. Then pick one by id: ShotRef downloads it into the project (no item yet) and answers with model_id "pp:<id>"; add it with add_items type "custom" and that model_id, as often as needed. Give height (its real height in metres: a horse 1.6, a dog 0.6, a cat 0.3, a helicopter 3.5) with pick; the answer has a picture that shows which end is its front. No model\'s own animation plays: it moves in one piece. Search only for what the scene needs, at most a few searches and picks per answer. If it says it cannot search, or nothing fits, make the model with make_model.',
    input_schema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'What to look for, e.g. "horse" or "police helicopter".' },
        category: { type: 'string', enum: ['people', 'vehicles', 'furniture', 'buildings', 'objects', 'nature', 'animals', 'food', 'other'] },
        pick: { type: 'string', description: 'A model id from a search: download it into the project.' },
        height: { type: 'number', description: 'With pick: its real-world height in metres (0.05 to 200).' },
      },
    },
  },
  {
    name: 'set_camera',
    description: 'A still camera: where it stands, what it aims at (a point, or an item: its middle) and the lens in mm (full frame: 14 very wide, 24 wide, 35 natural, 50 normal, 85 portrait, 135 to 300 long). Removes any camera move and takes the camera off a mount. Eye level is about 1.6 m. Or give shot_size (and person) instead of position and aim: the app frames that person where they are at 0 s (in Still mode: at the playhead, the picture\'s moment), from a three-quarter front angle, on the lens given or the current one. To frame by goal, add any of side (where the camera stands round them), height, distance, place and eyes_at (where their eyes land in the frame) and with (others to keep in it): ShotRef places and aims the camera exactly and answers with where everyone lands, so a look is often not needed until the end. To match a photo, give match instead: the marked heads, feet and horizon; ShotRef solves the camera and lens. look_at keeps the camera aimed at an item all shot (lock-on; then leave aim out); follow true also carries it along with that item at the same distance (the position is then where it is at 0 s); lag 0 to 2 makes it react a moment late when the subject speeds up, stops or turns (only with look_at). Give only look_at, follow or lag (no position) to change just those: the camera, its move included, stays where it is.',
    input_schema: {
      type: 'object',
      properties: {
        position: V3('x, y, z in metres'), aim: V3('the point it looks at'), aim_item: { type: 'string', description: 'id or name: aim at this item instead of a point' }, lens: { type: 'number' }, roll: { type: 'number', description: 'Dutch angle in degrees' },
        shot_size: { type: 'string', enum: ['wide', 'full', 'medium', 'mcu', 'cu', 'ecu', 'low', 'high', 'top', 'ots', 'two'], description: 'wide, full (whole body), medium (waist up), mcu (chest up), cu (close-up), ecu (extreme close-up), low or high angle, top (straight down), ots (over the shoulder of the nearest other person), two (two-shot with the nearest other person)' },
        person: { type: 'string', description: 'id or name of the person a shot_size frames (may be left out when there is only one)' },
        over: { type: 'string', description: 'with shot_size "ots": id or name of the person whose shoulder it looks over (left out: the nearest one)' },
        side: { type: ['string', 'number'], description: 'framing by goal: where the camera stands round the person, by the way they face: front, front-left, left, back-left, back, back-right, right, front-right (their own left and right), or degrees from their front (90: their left)' },
        height: { type: ['string', 'number'], description: 'framing by goal: the camera height in metres (y), or "eye" (their eye line), "low" (about knee height, looking up) or "high" (well above the head, looking down)' },
        distance: { type: 'number', description: 'framing by goal: metres from the person, instead of the shot size distance' },
        place: { type: 'number', description: 'framing by goal: where their face sits across the frame, % from the left (33 left third, 50 centre, 67 right third; left out: room in front of the face)' },
        eyes_at: { type: 'number', description: 'framing by goal: where their eyes sit, % from the top (left out: where the shot size puts them)' },
        with: { type: 'array', items: { type: 'string' }, description: 'framing by goal: other people (ids or names) to keep in the frame; the camera steps back until all fit' },
        match: { type: 'object', description: 'photo match (alone; lens to keep one): the points read off the photo the person shared, in % of the photo (x from the left, y from the top; ShotRef moves them into the frame, which shows the photo cropped to its shape). ShotRef solves position, aim and lens so the people placed in the scene land on them, and says how far each misses', properties: { photo_number: { type: 'integer', description: 'the photo the marks are read on (the latest if left out)' }, horizon: { type: 'number', description: '% from the top where the horizon (eye level far away) sits' }, people: { type: 'array', items: { type: 'object', properties: { person: { type: 'string' }, head: V2('[x, y] of the top of their head'), feet: V2('[x, y] of their feet (where they touch the ground)') }, required: ['person'] }, maxItems: 8 } }, required: ['people'] },
        look_at: { type: 'string', description: 'id or name of the item to keep aimed at, or "" for none' }, follow: { type: 'boolean' }, lag: { type: 'number' },
      },
    },
  },
  {
    name: 'set_camera_move',
    description: 'A camera move: the camera passes through each key at its time (dolly, truck, crane, orbit, push in, pull out, ...). 2 to 12 keys; the first at 0 s, the last at or before the shot\'s end. A cut inside the shot (one clip that cuts between angles, such as a drone follow and then the driver\'s view): put the next angle\'s first key exactly one frame after the last key of the move before (1/fps s: 0.0417 at 24 fps). Each side then moves on its own, so add no keys around the cut. Each shot exports as its own clip: a cut makes one clip, add_shot separate ones. Keys take the camera off a mount. feel: constant (steady speed), gentle (eases in and out, the default) or strong. A key may give focus_on (an item) or focus (metres): the focus passes through each key\'s value for a rack focus, later keys keep the last one, and depth of field turns on. Or give preset instead of keys: one of the app\'s own moves, from the camera as it is now over the whole shot, strength 0.25 to 2.5 (1 normal); a mounted camera stays mounted (a move that travels takes it off a spot, so it rides along from there; pans, tilts and zooms stay on). look_at, follow and lag work as in set_camera; with look_at the keys give no aim.',
    input_schema: {
      type: 'object',
      properties: {
        keys: {
          type: 'array', minItems: 2, maxItems: 12,
          items: { type: 'object', properties: { t: { type: 'number' }, position: V3('x, y, z'), aim: V3('point it looks at'), aim_item: { type: 'string' }, lens: { type: 'number' }, roll: { type: 'number' }, focus_on: { type: 'string', description: 'id or name of the item in focus at this key' }, focus: { type: 'number', description: 'focus distance in metres at this key' } }, required: ['t', 'position'] },
        },
        feel: { type: 'string', enum: ['constant', 'gentle', 'strong'] },
        preset: { type: 'string', enum: ['dollyIn', 'dollyOut', 'orbitL', 'orbitR', 'truckL', 'truckR', 'craneUp', 'craneDown', 'panL', 'panR', 'tiltUp', 'tiltDown', 'zoomIn', 'dollyZoom', 'arcPush', 'droneRise', 'reveal'] },
        strength: { type: 'number' },
        look_at: { type: 'string', description: 'id or name of the item to keep aimed at, or "" for none' }, follow: { type: 'boolean' }, lag: { type: 'number' },
      },
    },
  },
  {
    name: 'mount_camera',
    description: 'Put the camera on a person or a vehicle so it rides with them: a person\'s eyes (their point of view, moving with their head), a car\'s or van\'s dashboard (a dashcam that shakes with the road and nods when it brakes), or the top of anything else that can carry it. It sits on that spot level and looking ahead, on the spot\'s lens (24 mm eyes, 22 mm dashboard) unless lens is given; any move and look_at are cleared. spot "ride" instead keeps the camera where it is now (place it with set_camera first) and carries it along, move and all: a rig on a car\'s side or bonnet. on "none" takes it off where it is. Natural motion and lag are not used on a spot; handheld is.',
    input_schema: { type: 'object', properties: { on: { type: 'string', description: 'id or name, or "none"' }, spot: { type: 'string', enum: ['eyes', 'dashboard', 'top', 'ride'] }, lens: { type: 'number' } }, required: ['on'] },
  },
  {
    name: 'camera_feel',
    description: 'How the camera is held, as layers on the picture (keys and path stay as they are). handheld: the slow sway of a camera on the shoulder. natural: the faint tremor and drift of a real rig, growing as the camera works harder. Each 0 (off) to 2; about 0.5 is subtle, 1 clear.',
    input_schema: { type: 'object', properties: { handheld: { type: 'number' }, natural: { type: 'number' } } },
  },
  {
    name: 'set_focus',
    description: 'Depth of field: what is nearer or farther than the focus blurs. fstop 1 to 22 (lower blurs more; 1.4 to 2.8 for a soft background), strength 1 (a real lens) to 4.5 (dreamy), 3 cinematic. focus_on: an item (id or name) that stays sharp the whole shot, also when it or the camera moves (Follow Focus), or "aim" for whatever the camera aims at (the default). pulls: focus changes during the shot, each to an item, starting at t and taking over seconds (0.5 if left out); the first goes from focus_on, the next from the one before; they replace the ones there, [] removes them; in Still mode only the focus of the picture is set and pulls are refused. A new camera move keeps the focus. Giving any of these turns it on unless on is false. Shown in the shaded and clay render styles only.',
    input_schema: { type: 'object', properties: { on: { type: 'boolean' }, fstop: { type: 'number' }, strength: { type: 'number' }, focus_on: { type: 'string' }, pulls: { type: 'array', items: { type: 'object', properties: { to: { type: 'string' }, t: { type: 'number' }, over: { type: 'number' } }, required: ['to', 't'] } } } },
  },
  {
    name: 'set_scene',
    description: 'Shot length, light, sky, frame shape, the look and the output. light is the preset: studio, day, overcast, sunset or night; it brings its own sun, colours and clouds, and the other light fields then change those (in one call, or later). clouds: how much of the sky they cover. cloud_look: fluffy (fair weather), wispy (high, thin), flat (a grey layer) or storm (heavy, dark); cloud_drift: how fast they move during the shot (it sets the wind). weather: rain or snow falls in the picture (not under roofs or in cars); the sky and sun stay as set, so give clouds overcast too unless the sun should shine through it; weather_strength from 0.05 (drizzle, a few flakes) through 0.55 (steady) to 1 (downpour, blizzard); dry stops it. wet_ground: how wet (rain) or white with snow the ground and roads are, 0 to 1. It follows the strength until this sets it; -1 lets it follow again. wind: 0 still, 0.35 breeze, 0.65 strong, 1 gale: slants the rain or snow, moves the clouds, leans the trees; wind_toward: the heading it blows to, degrees like turn. time_of_day: the hour, 5 to 20, sets the sun\'s height, colour and strength (7 or 18.5 for a low golden sun, 12 for high noon); not for studio or night. sun_from: where the main light stands as the camera sees it at 0 s: front (flat, clear), left or right (side light, shape), back (backlight: rims and silhouettes), top (raises a low sun); it keeps the sun\'s height (time_of_day or the preset sets that); set it after the camera is placed. Exact sun: sun_heading (where it stands, degrees like turn: 0 is +Z, 90 is +X; not with sun_from), sun_height (2 to 90 degrees), sun_strength (0 to 5), sun_color. sky_color, ground_color, fog (a haze in the sky\'s colour) and fog_amount (0.002 to 0.08). aspect: 16:9, 9:16, 1:1, 4:5, 4:3, 2.39:1 or 21:9. render_style: shaded (colours and light), clay (all grey), depth (white near, black far) or normal (surface directions). interpolation: how things move between keys: smooth (eases in at the first key and out at the last), natural (already moving at both ends), linear (straight, steady) or ease (stops at every key). fps, export_size (the long side in pixels: 1280 is 720p, 3840 is 4K), motion_blur (MP4 exports only), loop (playback repeats), shadows.',
    input_schema: {
      type: 'object',
      properties: {
        duration: { type: 'number', description: 'Seconds (1 to 120)' }, light: { type: 'string', enum: ['studio', 'day', 'overcast', 'sunset', 'night'] }, aspect: { type: 'string' },
        clouds: { type: 'string', enum: ['clear', 'few', 'scattered', 'mostly', 'overcast'] }, cloud_look: { type: 'string', enum: ['fluffy', 'wispy', 'flat', 'storm'] }, cloud_drift: { type: 'string', enum: ['still', 'slow', 'breezy', 'fast'] },
        weather: { type: 'string', enum: ['dry', 'rain', 'snow'] }, weather_strength: { type: 'number' }, wet_ground: { type: 'number' }, wind: { type: 'number' }, wind_toward: { type: 'number' },
        time_of_day: { type: 'number', description: 'Hour of the day, 5 to 20' }, sun_from: { type: 'string', enum: ['front', 'left', 'right', 'back', 'top'] },
        sun_heading: { type: 'number' }, sun_height: { type: 'number' }, sun_strength: { type: 'number' }, sun_color: COLOR,
        sky_color: COLOR, ground_color: COLOR, fog: { type: 'boolean' }, fog_amount: { type: 'number' },
        render_style: { type: 'string', enum: ['shaded', 'clay', 'depth', 'normal'] }, interpolation: { type: 'string', enum: ['smooth', 'natural', 'linear', 'ease'] },
        fps: { type: 'integer', enum: [24, 25, 30, 50, 60] }, export_size: { type: 'integer', enum: [1280, 1920, 2560, 3840] }, motion_blur: { type: 'boolean' }, loop: { type: 'boolean' }, shadows: { type: 'boolean' },
      },
    },
  },
  {
    name: 'suggest_angles',
    description: 'Offer the person other ways to cover the shot: 2 to 4 still camera angles at the current moment, each with a short name (a few words, such as "Low from behind the car") and why (one line: what it gives the shot). Each is placed like set_camera (position, aim or aim_item, lens, roll). They are shown as pictures the person can preview in the camera picture and add as a new shot themselves; nothing in the scene changes. Use it when they ask for angles or other ways to shoot it. Make the angles really different (height, side, lens, distance), each well composed by the rules in your instructions, and keep the action readable. You get the pictures back; if one is poorly framed, call it again with that one fixed.',
    input_schema: {
      type: 'object',
      properties: {
        angles: { type: 'array', minItems: 2, maxItems: 4, items: { type: 'object', properties: { name: { type: 'string' }, why: { type: 'string' }, position: V3('x, y, z in metres'), aim: V3('the point it looks at'), aim_item: { type: 'string', description: 'id or name: aim at this item instead of a point' }, lens: { type: 'number' }, roll: { type: 'number', description: 'Dutch angle in degrees' } }, required: ['name', 'position'] } },
      },
      required: ['angles'],
    },
  },
  {
    name: 'add_shot',
    description: 'Start another shot of the same action (another camera on the same scene), made the current one. copy true keeps the current camera move; otherwise it starts from the current framing with no move. Then use set_camera or set_camera_move for it.',
    input_schema: { type: 'object', properties: { name: { type: 'string' }, copy: { type: 'boolean' } } },
  },
  {
    name: 'manage_shot',
    description: 'The shots of this scene (each is another camera on the same action; the scene text lists them with ids, the current one marked). shot is a shot\'s id, exact name or number in the list (1 is the first). switch: make it the current shot, so later camera, length and shot calls work on it. rename: give it new_name. delete: remove it (never the current shot or the last one; switch away first). move: put it at position (1 is the first).',
    input_schema: {
      type: 'object',
      properties: { action: { type: 'string', enum: ['switch', 'rename', 'delete', 'move'] }, shot: { type: 'string' }, new_name: { type: 'string' }, position: { type: 'integer' } },
      required: ['action', 'shot'],
    },
  },
  {
    name: 'set_plate',
    description: 'The location photo: a still of the real or AI-made location standing behind the 3D scene in the camera picture (shaded and clay styles), so people and the camera are blocked on top of it. It belongs to the current shot only: each shot keeps its own (add_shot or manage_shot switch first to give another shot its photo). photo "chat" uses a photo shared in this chat: photo_number picks which (the photos are numbered Photo 1, Photo 2… in the order they were shared; default the latest); use it when the person wants to stage on that place, not only rebuild it. The frame takes its shape when one is very close, else it is cropped to fill the frame. Then match the camera to it: lens, height, aim. "none" removes it. see_through 0 to 1 lays the 3D scene over it to line things up (0 for the finished shot). ground: shadow (only the 3D shadows fall on the photo, the default), hide or solid. in_exports false leaves it out of exports.',
    input_schema: { type: 'object', properties: { photo: { type: 'string', enum: ['chat', 'none'] }, photo_number: { type: 'integer', minimum: 1 }, see_through: { type: 'number' }, ground: { type: 'string', enum: ['shadow', 'hide', 'solid'] }, in_exports: { type: 'boolean' } } },
  },
  {
    name: 'manage_take',
    description: 'Takes are whole other versions of the scene (people, props, camera, shots, light) to compare, such as a day and a night version or another blocking; the scene text lists them, the current one marked. new: a copy of the current take becomes the current one (name optional), so the calls after it change only the copy. switch: take (id, exact name or number, 1 is the first) becomes the current one, with its whole scene. rename: take (default the current one) gets name. Only the person deletes takes.',
    input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['new', 'switch', 'rename'] }, take: { type: 'string' }, name: { type: 'string' } }, required: ['action'] },
  },
  {
    name: 'take_picture',
    description: 'Add a picture to Still mode\'s film strip, a storyboard: it keeps a copy of the whole scene as it is now at moment t (seconds, default the current time), so build or change the scene for each panel, then take its picture, in story order. replace n puts the scene as it is now in picture n instead (at its own moment unless t is given). The scene text lists the pictures; the person switches Still mode on to see them.',
    input_schema: { type: 'object', properties: { t: { type: 'number' }, replace: { type: 'integer', description: 'the picture\'s number in the strip (1 is the first)' } } },
  },
  {
    name: 'check_shot',
    description: 'Measure the whole shot without a picture: the same scan as a strip look (framing, eyelines, how people and vehicles move, the camera move), as a list with times. It is cheap and does not count as a look: use it to confirm a fix, and take a picture only when you need to see the frame.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'try_cameras',
    description: 'Try up to 6 still cameras without pictures: each takes the fields of set_camera for a still camera (position and aim, a shot size, a framing goal or a match), with an optional name. Nothing in the scene changes; for each, ShotRef answers with where every person lands in the frame and the measured framing problems. Cheap, not a look: compare a few options, then set the best with set_camera and look once.',
    input_schema: { type: 'object', properties: { cameras: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'object', description: 'the fields of set_camera for a still camera (position, aim, aim_item, lens, roll, shot_size, person, side, height, distance, place, eyes_at, with, match), plus name; not look_at, follow or lag' } }, t: { type: 'number', description: 'the moment to measure, in seconds (the playhead if left out)' } }, required: ['cameras'] },
  },
  {
    name: 'get_prompt',
    description: 'Read the prompt ShotRef writes from this shot for AI video generators (shot size, lens, angle, move, who does what, light, frame and length), to quote it or see how the scene reads in words. When it reads wrong, change the scene; ShotRef rewrites it.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

export const AI_TOOL_NAMES = AI_TOOLS.map(t => t.name);

/* the tools as this copy of ShotRef can carry them out: without Find a model (web, claude.ai) the model never hears of find_model,
   rather than calling it and being refused. With it, the list is AI_TOOLS itself */
const PP_WORDS = ' (or find_model\'s pp:...)', PP_PIC = ' (find_model\'s picture)';
export const toolsFor = ({ models }) => (models ? AI_TOOLS : JSON.parse(JSON.stringify(AI_TOOLS.filter(t => t.name !== 'find_model')).split(PP_WORDS).join('').split(PP_PIC).join('')));

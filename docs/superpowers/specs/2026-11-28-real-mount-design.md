# A real camera mount: design

Approved by Ali on 2026-11-28 ("Yes build it", with one addition, quoted below). Branch `feature/real-mount`, cut from `feature/street-chase` (309f890).

## Ali's words

"I want to adjust that "Mount On" Camera feature:
1 - I noticed that the camera doesnt actually mount the object, instead, it simply copies its motion. I want the camera to actually mount the object. For instance, if its a car, I want the camera to have a dashcam view, if its a lamp post, I want the camera on top of it. If its a person, I want the camera to become a POV angle.
2 - Not all objects are mountable. So remove such items from the "Mount On" list. For now, only offer mounting on "People and vehicles" when the camera mounts a person, or a car, I want the camera movement to be realistic to the mounting situation."

"Yes build it, also, architecture wise, add a backend "mountable" Yes/No variable to objects. this way when we add new objects in the future we can decide if we want them to be mountable."

## Why

Today "Mount on" leaves the camera where it is and only makes it travel and turn with the item (`setMount()` keeps the world pose). Ali expects what a crew means by mounting: the camera goes onto the thing. A person gives their point of view, a car gives a dashcam view, and the picture moves the way that rig really moves.

## Goals

1. Mounting puts the camera on the item's own spot: a person's eyes, a car's or van's dashboard.
2. The picture moves like that rig: a head for a person, a car body for a vehicle.
3. Only mountable items are offered. Today that is people, cars and vans.
4. Every item type carries an explicit `mountable` yes or no, so a new type forces the decision.

## Not goals

- A choice of spots per item (bonnet, roof, body cam). One spot each for now; the camera can still be moved by hand after mounting.
- Lamp posts and other props in the list. The flag and a generic "on top" spot make that a one-word change later.
- Car body suspension (the car model itself leaning or dipping).

## Would make it a failure

- An old project with a mounted camera looks different after opening.
- The first-time user sees new controls. The Mount section stays one dropdown and one note.
- A POV that makes the viewer seasick, or a dashcam with nothing but sky or dashboard in it.
- Playback or export getting clearly slower with a mounted camera.

## Why this branch

The 1.8.0 car is a solid block. `feature/street-chase` has the cabin, dashboard, steering wheel, see-through glass, the van, the Drive pose, `isVehicle()` and `src/motion.js`. This work can only be released with or after that branch.

## Approaches

- **A. Snap only.** Keep today's frame (the item's position and rotation) and just start the camera at a spot. Cheap, and right for a car. For a person it gives a camera on a stick at eye height: no step bob, no head turn, no drop when they sit. Fails goal 2.
- **B. A real frame per spot (picked).** The mount frame is the item's frame times a spot delta. For a vehicle the delta is nothing (the body is rigid). For a person it is how the head has moved from its standing rest. A small picture-only layer adds road shake for vehicles. One code path, old files unchanged, old builds still read new files.
- **C. Parent the render camera to the three.js head joint.** Simple to write, but `evalCam(t)` is used at any time `t` (camera path, start and end thumbnails, history for Natural motion, motion blur), while the drawn mannequin is posed only at the playhead. Rejected.

Ali handed over the how; B is Claude's pick.

## Design

### Data (only added fields)

- `CATALOG[type].mountable`: `true` or `false`, written on **every** entry. `true` today on `person`, `car`, `van`. `isMountable(o)` reads it. A check fails when an entry has no explicit boolean.
- `MOUNT_SPOTS`: per type, a function of the object giving `{ spot, p, aim, f }` in the item's own space (metres, +Z forward, before the item's scale): `person` gives `eyes`, `car` and `van` give `dash`. A mountable type with no entry gets the generic `top` spot: the top centre of its bounds, a little above, looking along +Z. (So turning on `lamp` later needs only the flag.)
- `camera.mountSpot`: `'eyes' | 'dash' | 'top' | null`. `null` with a `mount` is the old free ride and behaves exactly as before. `cleanCamera()` in `src/project.js` keeps it only when `mount` is kept and the value is one of the three strings; otherwise `null`. Per shot, like `mount`.

### Mounting

`mountCamera(id)` is the only user path (panel and right-click menu). One undo step:

- clears the camera's own move (`keys`), `lookAtId` and `follow`;
- sets `mount`, `mountSpot`, and the base pose to the spot: position `p`, aim `aim` (straight ahead), roll 0, lens `f` (eyes 24 mm, dash 22 mm; tuned by eye in the build);
- refuses an item that is not mountable.

`mountCamera(null)` frees the camera where it is at the playhead, keys converted to world as today, `mountSpot` cleared. Deleting the item frees every shot's camera in place (`keepCamerasPut`), clearing `mountSpot` too.

After mounting, everything the camera could do still works on top, stored relative to the mount frame: turning it, Set start and Set end, the lens, dragging it to another place on the item.

### The mount frame

`mountFrame(t)` returns a position and rotation: the item's frame (`shownObj`) times the spot delta.

- `dash`, `top`, and old free rides: no delta. Rigid with the item, as today.
- `eyes`: delta = head(t) × head(rest)⁻¹ in the person's own space, where rest is the standing pose looking straight ahead. Because the stored base is the standing eye point, an older build shows the same POV without head motion.
  - The head at time `t` comes from a hidden mannequin posed with `posePerson()` for that time (never the drawn one), cached per edit and time. It must be a pure function of the state and `t`.
  - Position follows the eyes (step bob, sitting, ducking). Rotation follows the head, softened so stride wobble does not shake the picture: Claude's targets are a vertical bob of 1.5 to 4 cm at a walk and under 1° of side-to-side wobble on a straight walk, while a deliberate head turn (their Look at) still arrives in full.
  - A person told to look at the camera, when the camera is their own eyes, looks straight ahead.
- The mounted person's head (head, hair, nose, neck) is left out of shot renders so it never blocks the lens; the rest of the body stays, and their shadow keeps its head. The editor and top view show the whole person.

### Movement that fits the rig (picture only, like Handheld)

- Vehicle (`dash`): `rideOffsets()` in `src/motion.js`, pure: a fine road shake that grows with the vehicle's speed and is zero when parked, and a small nod from braking and pulling away. Targets: under 1.5 cm and under 0.6° at any speed.
- Person: the head motion above is the movement; no extra layer.
- While the camera sits on a spot, Natural motion and operator lag are not applied (a bolted camera does not float). The Steadiness section says so in one line in place of the Natural motion slider. Handheld stays the user's.

### What the user sees

- Shot tab, Mount section: `Mount on [None ▾]` lists only mountable items. No mountable item on the stage: the dropdown gives way to one line saying what to add.
- The note under it names the rig in plain words (eyes or dashboard) and that the camera can still be turned.
- An old free ride keeps working. Its item stays in the list even when it is not mountable, marked as riding along, and where the item is mountable one button moves the camera onto the spot.
- Right-click: "Mount camera on this" only on mountable items.
- Messages and the prompt writer say point of view or dashcam instead of "mounted on".

## Constraints

- Offline single file, both environments (CLAUDE.md). No new dependency, no new test framework.
- Starter sets, the demo sample and every existing project stay as they are.
- Smoke checks for each behaviour above; existing mount checks are updated where "mounting does not move the camera" was the old rule.

## Left to the builder

Exact spot coordinates, lens values, shake amounts and the softening method, tuned by looking at real frames against the targets above; cache shape; how the head is left out of the shot while keeping its shadow.

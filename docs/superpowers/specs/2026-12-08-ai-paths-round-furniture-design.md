# The assistant's paths go round furniture (design)

Date: 2026-12-08. Step 1 of the seven assistant improvements Ali picked (PROJECT.md NEXT: "movement verbs with paths round furniture").
Builds on placing by relationship (`2026-12-08-ai-placing-design.md`) and follows the rules for new tools in `2026-12-06-ai-tools-reach-plan.md`.

## Why

The model lays a walk as a list of x, z points it works out in its head. A straight line from the sofa to the door goes through the
coffee table, and the model only finds out from a strip look (one of its four) or the final check, then spends rounds adding corner
points by hand. ShotRef knows every footprint; it can route the walk exactly, the way placing already measures sides and gaps.

Nothing changes in what the person sees in ShotRef: no new panel or wording. Walks just stop going through tables.

## 1. Points by item (`to` on a set_path point)

A path point may give `to` (an item's id or name) instead of x and z: the walker goes to that item and stops clear of it.

- With `side` (the same words as next_to: its own sides or the camera's), `gap` (default 0.3 m, clear space edge to edge) and
  `offset`, the point is placed exactly as `next_to` places an item (`ARR.placeBy`, the walker's own footprint).
- Without `side`, it is the nearest spot round the item from the point before (the walker's 0 s place for the first point), `gap`
  clear of its edge: "walk to the table" stops at the near side of the table.
- A point with `to` and `side` in the middle of a path is a waypoint: "to the door, round the back of the table" is
  `[{ to: 'Table', side: 'back' }, { to: 'Door' }]`.
- `to` with x or z is refused; `to` a missing item, itself, or something it rides with is refused.

## 2. Routing round still items (`avoid`, on by default for people)

Each leg between two points is routed round the footprints of the items that stand still, inserting corner points. `avoid: false` on the
path (or on one entry of `paths`) keeps the straight legs. Default: on for people, off for vehicles and other items (a car's corners need a
turning circle the router doesn't model; the model can still ask for `avoid: true`).

- Obstacles: every visible item whose place doesn't change over the shot (no path, or a path that only holds), that is at least 0.25 m tall,
  whose bottom is below the walker's head, and that isn't the walker, something riding with it, what it rides on or sits in. Footprints come
  from the drawn shapes at 0 s (`aiFootprint`). A custom model (made from parts) counts part by part, so a doorway's opening and an arch
  stay walkable; parts above the walker's head (a lintel) don't block.
- Each footprint is grown by the walker's half width plus 0.15 m clearance. A leg that crosses one is replaced by the shortest way round
  (a visibility graph over the grown corners, A*), first among the obstacles near the leg, then all of them.
- A point that is inside a grown footprint (a person told to stand at the table's edge, or sitting down at it next) keeps that item out
  of its legs' obstacles, so the walk still arrives.
- No way round (walled in): that leg stays straight and the answer says so.
- Times: with `speed`, the new corners are timed by the speed like any point. With a `t` on every point, a detoured leg keeps its two given
  times and the corners are timed by distance along it (the walk is faster); the answer says when a leg became more than 25% longer.
- Points: up to 40 given, up to 80 after routing.

## 3. What the answer says

`set_path` adds, per path: what it went round ("goes round Coffee table and Sofa"), legs it couldn't route, and two measurements of the
finished path (sampled every frame through the real curve, so smoothing is included):

- still touching: the walker's body within its half width of a still item's footprint ("brushes Table at 1.2 s");
- passing close to anyone else who moves: within both half widths plus 0.1 m of another moving person or vehicle at the same moment
  ("passes within 0.2 m of Bob at 2.4 s: change a time, or route one round the other"). Moving items are not routed round: timing is the
  model's choice (wait, go first), and this tells it.

## 4. Pure code and tests

- `src/ai/route.js` (pure, no imports but arrange.js's direction helpers): `grow(F, r)`, `crosses(a, b, R)`, `inside(p, R)`,
  `route(a, b, obstacles)` -> `{ pts, around: [indices], blocked }`, `nearestAround(F, from, gap)`.
- `main.js` host: `obstacles(o, below)` -> footprints (part by part for custom models) at 0 s.
- `engine.js` `onePath`: `to` points, `avoid`, the corners, and the two measurements.
- Checks: `AI paths round furniture` (a walk across a room goes round the table and stays clear of it all the way, through a doorway made
  from parts, `to` with and without side, waypoints, a detoured timed leg, `avoid: false`, walled in, the close-pass report, refusals).

## Not in this step

Routing round moving people in time; turning circles for vehicles; routing in a camera move (the camera's own keys are left as they are).

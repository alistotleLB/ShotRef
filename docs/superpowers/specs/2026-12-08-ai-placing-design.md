# The assistant places by relationship and arrangement (design)

Date: 2026-12-08. Step 1 of the ten next steps in PROJECT.md's Handoff. Builds on the camera solvers
(`2026-12-08-ai-camera-solvers-design.md`) and follows the "Rules for every new tool" in `2026-12-06-ai-tools-reach-plan.md`.

## Why

The model places every item by working out x, z and turn in its head from the catalogue sizes ("the sofa is 2.1 m wide and turned
180, so its back edge is at z = ..."). It gets this wrong often enough that it spends rounds and looks fixing lamps inside sofas,
chairs that face the wrong way and crowds in a ruler-straight line. ShotRef knows every item's real footprint and turn; it can do
the sums exactly. The model should say what it means ("behind the sofa, half a metre back", "five cars in a row along the kerb"),
and ShotRef should place it and answer with where everything landed and what it bumps into.

Nothing here changes what the person sees in ShotRef: no new panel, button or wording. The assistant just gets it right sooner.

## 1. One item, placed by another (fields on add_items and change_items)

Instead of `x` and `z`, an item may give:

- `next_to`: the id or name of the item it is placed by.
- `side`: where, seen from that item: `front`, `back`, `left`, `right`, `front-left`, `front-right`, `back-left`, `back-right`
  (the item's own sides, as set_camera's `side`: a sofa's front is where you sit, a person's left is their own left), or as the
  camera sees it: `screen-left`, `screen-right`, `nearer` (towards the camera), `farther`; or `on` (on top of it: a lamp on a desk).
  Default `front`.
- `gap`: the clear space in metres between the two, edge to edge (default 0.3; a negative gap tucks it in: a chair under a desk).
- `offset`: metres along that side from its middle, + towards screen right (or farther from the camera when the side runs away from
  it). For "behind the sofa, at its left end".
- `between`: two items (ids or names) instead of `next_to`: the middle point between them.
- `facing` (also with plain x and z): an item (it turns to face that item's middle), `"camera"` (the camera at 0 s), or with
  `next_to`: `"same"` (the same heading as that item) or `"away"` (its back to it). Not with `turn`.

The edges are the items' real footprints, measured from the drawn shapes with their turn taken out: the same bounds as the app's
selection outline (`placeFootprint`, factored into one shared `localBounds(group)`), so a rotated sofa, a scaled table or a custom
model all measure right. `on` puts it over the other item's middle (plus `offset`) and the ground rule settles it on the top, as an
item dropped there by hand.

Moving an item this way in `change_items` goes through the same code as `x`, `z` and `turn`: its whole path moves with it, a seated
person stands up first, a rider's place is in the world.

## 2. Several items, arranged (field `arrange` on add_items and change_items)

`arrange` places all the items of that call, in list order (their own `x`, `z` are then left out; an item's own `turn` or `facing`
still wins over the arrangement's). Shapes:

- `row`: in a line, left to right as the camera sees it. Either along a side of an item (`next_to`, `side`, `gap`: the row runs
  along that edge, centred on it, each item's near edge `gap` from it) or round a point `at: [x, z]` (the row's middle) running
  along `direction` (a heading; default across the camera's view). `spacing`: clear metres between neighbours (default: people 0.5,
  vehicles 1.5, the rest 0.4).
- `grid`: a row of rows: `rows` (how many), `spacing` a number or `[across, between rows]`. The first row is nearest to what they face.
- `around`: round an item (`next_to`), evenly spread, `gap` clear of its edge and following its outline (a rectangular table gets
  people along its sides, not on a circle past its corners); or round a point (`at`) or an item on a circle of `radius` (centre to
  items). `arc`: how much of the way round, in degrees (default 360); `toward`: where the middle of that arc lies (the side words
  above, or a heading). Examples: people round a table with the camera side open (`arc` 270, `toward` `farther`); a crowd in a
  semicircle facing a stage (`next_to` the stage, `radius` 6, `arc` 140, `toward` `front`); two armchairs angled towards each other,
  open to the camera (`at` a point, `radius` 1.2, `arc` 110, `toward` `farther`).
- `scatter`: a loose crowd in a round area (`at` or `next_to` + `side`; `radius` default from the count), no closer than `spacing`.

Every shape takes `facing`: `"in"` (the default for around: towards the middle), `"out"`, `"camera"` (the default for row, grid and
scatter), `"along"` (down the row: parked cars), an item, or a heading. `loose` 0 to 1 makes it natural: up to about a third of the
spacing off the line and up to 25 degrees of turn at 1. It is the same every time for the same call (a fixed seed from the input),
so a retried call lands the same.

## 3. The answer: where it landed, and what it bumps

Each placed item is reported with where it landed and how it turned, and the relation in words: `Lamp (id o12) at -1.2, 0, 3.4,
turn 180: behind Sofa, 0.5 m clear of it.` An arrangement lists every item the same way after one line saying what it made.

Then every item the call placed (by relation, by arrangement, or plain x and z) is checked against everything else at 0 s, footprint
against footprint (turned boxes): `Overlaps: Chair 2 overlaps Desk by 0.25 m (fine if it is meant to be under or inside it).`
Flat things (rugs, roads, kerbs, marks: under 0.25 m high), an item and what it rides on or sits in, things one above the other, and
overlaps under 5 cm are left out. Nothing is moved to fix an overlap: the model decides (a chair tucked under a desk is meant).

## 4. Code

- `src/ai/arrange.js`, pure and import-free like `solve.js`: footprints as `{ c: [x, z], yaw, hw, hd }`; `sideDir`, `placeBy`
  (the support distance of both turned boxes along the side's direction, solved twice when the facing depends on the place),
  `row`, `grid`, `around` (a rounded-rectangle outline walked by length, or a circle), `scatter` (best-candidate darts with a seeded
  random), `loosen`, `faceYaw`, `overlap` (separating axes on two turned rectangles: the depth, or 0).
- `engine.js`: checks every field (an unknown side, both `next_to` and `between`, `facing` with `turn`, `arrange` with an item's own
  x/z, an arrangement of one item, a locked item), resolves each relation or arrangement into x, z and turn, then runs the existing
  place code. New host hooks: `footprint(o)` -> `{ c, yaw, hw, hd, y0, y1 }` at 0 s in the world (after `commitViews()`, so items added
  earlier in the same call measure), `camAt(0)` -> `{ p, tg }` in the world.
- `tools.js`: the fields on add_items and change_items (x and z no longer required), in a few words each.
- `prompt.js`: one line, in place of words that cost the same, so the prompt stays under its limit: "Let ShotRef do the placing:
  next_to, side, gap and facing, or arrange (row, grid, around, scatter), rather than working out x, z and turn yourself; the answer
  says where things landed and what they overlap."

## 5. Tests

- Smoke checks with the stand-in API (no cost): each side word on a turned item (the clear gap measured from the drawn shapes),
  `on` settles on top, `between`, `facing` an item and the camera, a row along a turned kerb, a grid, people round a rectangular table
  (each the gap from its nearest edge and facing it), a semicircle, two chairs angled open to the camera, scatter spacing, `loose`
  repeating exactly, the overlap report (and the things it leaves out), the errors, one undo step, change_items moving a path along.
- The pure maths of `arrange.js` checked directly in the page through the test hooks, as the solvers are.
- Paid, with Ali's yes and a cap: `scripts/ai-bench.cjs --compare` before (5c2523a) and after on the test-set requests that place
  furniture and people, for cost, time, rounds, looks and problems.

## Not in this step

Paths round furniture (step 2), a top-down plan picture (step 3), placing on surfaces in arrangements (plates round a table top),
and moving items to fix an overlap automatically.

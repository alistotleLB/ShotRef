# The assistant's camera solvers (design)

Date: 2026-12-08. Milestone 4 of the assistant work (test set, tool timing, lower effort on routine rounds, camera solvers).

## Why

The model works out every camera position, aim and lens in its head from raw coordinates, then renders a picture to check, then
fixes and renders again. Most looks and rounds in the usage log are this loop. ShotRef already knows where every person is, how tall
they are and where their eyes are; it can do the geometry exactly. The model should say what it wants (who, where in the frame,
from which side, how high, which lens), and ShotRef should place the camera.

Nothing here changes what the person sees in ShotRef: no new panel, button or wording. The assistant just gets it right sooner.

## 1. Frame by goal (fields on set_camera)

`set_camera` already takes `shot_size` + `person` (planShot: a three-quarter front angle, the app's own sizes). New fields, all optional,
used with `person` (and `shot_size` or `distance`):

- `side`: where the camera stands around the person, relative to the way they face: `front`, `front-left`, `left`, `back-left`, `back`,
  `back-right`, `right`, `front-right` (the person's own left and right), or a number of degrees (0 front, 90 their left).
  Default: planShot's three-quarter front, which already steps round other people blocking the view.
- `height`: the camera's height in metres (y), or `eye` (their eye line), `low` (about knee height, tilts up), `high` (well above the head, tilts down).
- `distance`: metres from the person instead of a shot size (the lens then decides the size).
- `place`: where across the frame their face sits, % from the left (33 left third, 50 centre, 67 right third). Default: the third that
  leaves room in front of where they look.
- `eyes_at`: where their eyes sit, % from the top (default: where the shot size puts them, as `shot_size` alone does).
- `with`: other people (ids or names) to keep in the frame too. The distance grows until everyone fits (a two-shot or group shot by
  goal); the main person still gets `place` and `eyes_at`.

The engine: picks the side, height and distance (shot size from planShot's table, or `distance`), then solves the aim exactly so the
person's eye point lands at (`place`, `eyes_at`) with no roll (two small iterations of the projection; no picture). It answers with
where every person lands in the frame (the same numbers a look gives, measured without rendering) and the measured problems, so the
model often needs no look at all before the final check.

## 2. Photo match from marked points (set_camera `match`)

`match: { photo_number, horizon: % from the top, people: [{ person, head: [x%, y%], feet: [x%, y%] }] }`, plus an optional `lens` to keep. Marks are % of the photo; ShotRef moves them into the frame the way the overlay crops the photo to the frame's shape. Goals and matches refuse `look_at` and `roll` (both solve a level aim of their own); a match whose worst mark misses by over 15% changes nothing.
The model reads these off the person's photo (it is good at "where is the head in this picture"; it is bad at turning them into a
camera). The people are already placed in the scene. ShotRef solves the camera's position, heading, tilt and lens so each person's
head and feet land on the marked points and the horizon sits at its mark: a damped least-squares fit over 6 numbers (x, y, z, heading,
tilt, lens), started from the current camera and the horizon's height rule (camera height = where the horizon crosses a standing
person). With one person the fit is held near the current lens and distance (soft priors), so it never runs away. The answer gives
each point's error in % of the frame, the camera it chose, and the measured problems. A fit that misses by more than a few % says so
and suggests moving the people instead.

## 3. Number-only camera tries (new tool try_cameras)

`try_cameras { cameras: [ ... up to 6 ], t }`: each camera is anything set_camera takes for a still camera (position and aim, a goal
as in 1, or a match as in 2), with an optional name. Nothing in the scene changes and nothing is drawn: for each, ShotRef answers with
where every person lands (top, feet, left, right %, facing, hidden or out of frame) and the measured framing problems. The model then
sets the best one with set_camera and looks once. A new tool (not a field) because it never changes the scene, like check_shot.

## How it is built

- One measure without a picture, `aiMeasureCam(pose, t)` in main.js: the scene posed at t (as a look poses it), a camera made from the pose
  (the shot's aspect, filmGauge 36), and each person's box projected as `aiShotFrame` does (top, feet, left, right, facing, hidden by a ray),
  plus `aiLookNotes`' framing problems for that camera. `aiShotFrame` keeps rendering for looks; the projection part is shared, so a try and
  a look give the same numbers for the same camera.
- The solvers are pure maths in a new `src/ai/solve.js` (no imports): `aimFor(eye, p, f, ar, place, eyesAt)` returns the aim point that puts
  a world point at a place in the frame, and `fitCamera(points, start, opts)` is the damped least-squares fit for a match. main.js hands them
  the people's geometry (`aiRig`: eyes, top of the head, feet) through the host.
- Errors are plain sentences that say what to change, and nothing is changed when an input is bad (set_camera's all-or-nothing rule).

## Rules kept (from the reach plan)

- Every input is checked in engine.js; the solvers use ShotRef's own person geometry (personGeom, the rig's eye point, the frame
  measure aiShotFrame uses) and its camera maths (arOf, filmGauge 36), never a copy.
- No new state: set_camera still writes the same camera, so undo, the scene text and the final check are unchanged.
- Prompt: one short line each in "How the scene works" and "Matching a photo"; the photo-match steps 2 and 3 become "mark the points,
  let ShotRef solve, then look with overlay".
- Smoke checks with the stand-in API for each solver: frame by goal lands the eyes within 1% of the asked place; a match recovers a
  known camera from its own projected points within a few cm and 1 mm of lens; try_cameras changes nothing and matches a real look's numbers.

## Proof

The test set (scripts/ai-bench.cjs), against the run before: fewer rounds and looks, the same or fewer problems left, the photo
matches closer (their side-by-side pictures).

# AI assistant: reaching (almost) the whole app

2026-12-06. Ali: "I want the AI to be able to use as much of the app" (as much of the app's features as possible).
Builds on `2026-12-05-ai-assistant-design.md`. Status: approved by Ali; Batches 0 and 1 next, in a fresh session.

## Where we are

The AI edits the scene only through 14 tools (`src/ai/tools.js`), run by `src/ai/engine.js` through the host `aiEngineCore` in
`src/main.js`. It sees the scene through `aiSceneText`. An inventory of every feature against those tools (2026-12-06) found:

- **Reached in full:** adding, changing and removing items (all catalogue types but image cards and imported models), people's
  poses, actions, looks and seats, paths, custom models, light preset, clouds (cover and look), aspect, shot length, a still
  camera, a keyed camera move with one feel, adding a shot, angle suggestions.
- **Not reached, most missed by a producer:** camera mounts (POV, dashcam), lock-on and follow, operator lag, Handheld,
  Natural motion, depth of field and rack focus, managing shots, the location photo, takes, the app's own preset moves and
  shot sizes, render style and output settings, attach and groups, Still pictures, reading the AI-video prompt.
- **Invisible to the AI:** `aiSceneText` never mentions Handheld, Natural motion, lag, depth of field, follow, mount,
  groups, the location photo, render style, takes, pictures or interpolation. So the AI can't see leftover settings, and
  its own new moves inherit them silently.
- **Bugs found on the AI path:**
  1. `change_items` convertible doesn't call `reseatRiders` or `reseatSpot`, so riders aren't moved with the seats.
  2. Body and height changes skip `reseatSpot`, so a camera at that person's eyes falls to a free ride.
  3. The engine clamps the lens to 600 mm, but `normalizeProject` clamps it to 300 (`LENS_MAX`), so the lens changes on reopen.
  4. `set_camera_move` deletes each key's focus distance (`fd`).

## Rules for every new tool

- Every input is checked in `engine.js`, as now. Each tool reuses the app's own function, never a copy of its maths
  (`mountCamera`, `frameShot`, `planMove`, `attachTo`, `groupSel`, `writeCam`…), without that function's own `changed()`
  or toast, so one answer stays one undo step.
- Anything a tool can set is reported in `aiSceneText`: the whole value the first time, then only what changed.
- If a tool touches state outside the engine snapshot (`objects, kits, settings, camera, shots, shotId, groups`), widen the
  snapshot or give the tool its own undo step. This applies to `takes`, `frames`, `plate`, `still` and assets.
- The answer stays pinned to its shot (`aiOnShot`). A tool that switches shots moves the pin; deleting the pinned shot is refused.
- Every tool gets a smoke check with the stand-in API, and `docs/ARCHITECTURE.md` is updated in the same commit.
- Prompt (`src/ai/prompt.js`): one short line per new ability, in the operator's words. The fixed prompt stays cached, so
  adding to it costs once per chat, not per round.

## Batches (each one round: build, review, tests, then Ali's paid test)

**Batch 0: fixes and visibility (small, do first)**
- The 4 bugs above. Use 300 mm everywhere, or raise `LENS_MAX`: decide with Ali.
- `aiSceneText` reports camera feel (Handheld, Natural motion, lag), focus, follow and look-at, mount, groups, location
  photo, render style and interpolation.

**Batch 1: the camera rig (most value)**
- `mount_camera {on, spot?}`: POV, dashcam (with its ride shake), on top. Uses `mountCamera`, sets `spotSeen`. `off` unmounts.
  `set_camera` and `set_camera_move` stop clearing a mount without saying so.
- `set_camera` / `set_camera_move` gain `look_at` (lock-on), `follow` and `lag`, through `aimStored()`.
- `camera_feel {handheld, natural}`: values 0 to 2.
- `set_focus {on, fstop, strength, focus_on}`, and focus per key (`fd`) in `set_camera_move` for rack focus. Only works in
  shaded and clay; the tool says so.
- `set_camera_move` gains `preset` (the app's `MOVES`: dolly, orbit, crane…), and `set_camera` gains `shot_size` + `person`
  (`frameShot`: wide, medium, close-up, OTS, two-shot).

**Batch 2: shots, look and efficiency**
- `manage_shot {switch | rename | delete | move}`.
- `set_scene` gains render style, motion blur, export size, fps, interpolation, loop, shadows, sun strength, colour and
  exact direction, sky, ground and fog colours, and cloud drift.
- Many at once: `set_path` and `add_action` take a list of people (a crowd becomes one call). Add a way to remove an action.
- `check_shot`: the shot scan in words, no picture, so a fix is verified cheaply and pictures are taken only when needed.
- `get_prompt`: read the AI-video prompt ShotRef writes, to quote or tune it.
- Try `strict: true` on the tools (schema-valid inputs, fewer error rounds). Keep it only if it works with the live
  streaming of tool inputs (`eager_input_streaming`).

**Batch 3: items and people**
- `attach {item, to}` (`attachTo`), `group_items` / `ungroup`.
- `change_items` gains `free: false` (back to the floor), action speed, path speed and face-travel.
- Models from My models (the library): list them, and add one with `addKitItem`. Saving to the library stays the user's.

**Batch 4: outside the undo snapshot (riskier, needs care)**
Built 2026-12-07 (not committed yet) as `set_plate`, `manage_take {new | switch | rename}` and `take_picture {t, replace}`; how undo and the
answer's pin work: docs/ARCHITECTURE.md, "AI assistant, location photo, takes and pictures".
- `set_plate`: use the photo from the chat as the location photo, with see-through, ground and export settings. The asset
  and `plate` need their own undo step, and the aspect may change.
- Takes: make and switch takes. Today these interrupt the answer, so they need their own design for the answer's pin.
- `take_picture` for Still mode storyboards (`takePicture` via `takeSceneJSON`).

## Left to the person, by design

- Opening a starter set or the demo: it replaces the whole project. The AI offers it as a button in the chat
  ("Start from the Street set"), and the person clicks.
- Exports, copy frame, imports (files, models, images), locking, Still mode on or off, recording, practice, writing to
  My models or My sets.

## Ali's decisions (2026-12-06)

1. Order: Batches 0 and 1 first, as above. ("yes, good order")
2. The longest lens is 300 mm everywhere (the engine's 600 becomes 300). ("300")
3. Starter sets: a button the AI offers in the chat; the AI never opens one itself. ("As a button")

## Keeping the drawbacks small

- Add fields to existing tools where that reads naturally (look_at, follow, lag, focus per key, preset, shot_size) rather than
  a new tool for each; a few clearly named tools beat many look-alikes.
- The prompt says to use Handheld, Natural motion, depth of field and render style only when asked or when the shot clearly
  calls for it, and the answer says in words what it set, so nothing changes the look unnoticed.
- After Batch 1, Ali runs his paid tests again (tokens per answer, quality); the later batches go ahead only if those hold.

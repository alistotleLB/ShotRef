# A real camera mount: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Mount on" puts the shot camera on the item (a person's eyes, a car's or van's dashboard), moves like that rig, and offers only mountable items.

**Architecture:** `camera.mount` keeps its meaning (an object id; base and keys stored in the mount frame). A new `camera.mountSpot` says the camera sits on the item's spot; `null` is the old free ride, unchanged. `mountFrame(t)` becomes the item's frame times a spot delta (identity for vehicles, the head's movement from its standing rest for people, taken from a hidden mannequin posed for time `t`). A picture-only ride layer in `prepRenderCam()` adds road shake for vehicles. `CATALOG[type].mountable` decides what can be mounted.

**Tech stack:** plain JS modules, three.js, esbuild single-file build, smoke checks in `test/smoke.cjs` (playwright-core, headless Edge).

**Spec:** `docs/superpowers/specs/2026-11-28-real-mount-design.md` (read it first; it carries Ali's words and the targets).

**Working copy:** `C:\Users\USER\Desktop\My Software - Workspace\Shotref\.claude\worktrees\real-mount`, branch `feature/real-mount`. Never edit any other folder.

## Global constraints

- Read `CLAUDE.md` in the working copy first; its rules hold (single offline file, no blob URLs, no network, `localStorage` in try/catch, units metres and degrees, +Z forward, plain sentence-case UI text, three text sizes).
- **Do not commit, push, stash or switch branch.** Leave the changes in the working tree.
- Only added fields in the project file. A file with `mount` and no `mountSpot` must behave exactly as before this work.
- Design and behaviour only for the mount. Starter sets, `samples/street-chase.shotref`, the demo, the tours and every unrelated control stay untouched. Do not "improve" anything outside the task.
- No new dependency, no new test framework. `test/smoke.cjs` stays LF only (`tr -cd '\r' < test/smoke.cjs | wc -c` prints 0).
- While working: `npm run build` then `node test/smoke.cjs --only <part of a name>` for the checks you touched or could have broken (always `--only mount`). Do not run the whole suite: the coordinator runs it once at the end. Other sessions run their own test browsers on this machine: never kill a process you did not start.
- New checks go at the **end** of `test/smoke.cjs`, names starting with `real mount:`.
- Report honestly: what you ran, the exact pass and fail counts, anything you could not check.

## Review focus

1. A POV person who has `opts.lookAt: 'camera'` (the camera is their own eyes): must look straight ahead, no feedback loop, no NaN. Task 1.
2. A mounted item that is scaled, rides on another item (driver in a car, `parent`), or sits (`opts.seated`): the spot must follow in world space. Task 1.
3. Undo and redo across mounting, shot switches and take switches with different mounts per shot: `mountSpot` travels with its camera, the hidden mannequin follows the right person. Task 1.
4. Speed: `camHistory()` asks `evalCam` 39 times a frame and the camera path 141 times an edit; the head cache must make a POV shot play and export at about the old speed. Task 1 measures, Task 3 re-measures.
5. Export styles and the location photo: the left-out head must also be left out in clay, depth and normal, and come back after an export, a failed export and a lost graphics context. Task 1.

---

### Task 1: the mount core (Opus helper)

**Files:** modify `src/main.js`, `src/project.js`, `test/smoke.cjs`.

**Produces (later tasks rely on these exact names):**

- `CATALOG[type].mountable: boolean` on every entry; `isMountable(o): boolean`.
- `MOUNT_SPOTS: { [type]: (o) => { spot: 'eyes'|'dash'|'top', p: [x,y,z], aim: [x,y,z], f: number } }` in the item's own unscaled space; `mountSpotFor(o)` returns the entry's result, or the generic `top` spot for a mountable type without one, or `null` when not mountable.
- `state.camera.mountSpot: 'eyes'|'dash'|'top'|null`.
- `setMount(id, spot?)`: low level. Without `spot` it is today's behaviour exactly (world pose kept, `mountSpot` null). `setMount(null)` frees in place and clears `mountSpot`.
- `mountCamera(id)`: the user path, one undo step: refuses a non-mountable item (returns false, changes nothing); clears `keys`, `lookAtId`, `follow`; sets `mount`, `mountSpot` and the base pose from `mountSpotFor(o)` (scaled by the item's scale at the playhead), roll 0, lens `f`. `mountCamera(null)` frees in place. Toast wording is Task 2's.
- `mountFrame(t)`: `{ p: Vector3, q: Quaternion }` = `shownObj` frame times the spot delta (see spec). `headDelta(o, t)` for `eyes`, cached per `editRev` and time.
- Test hooks on `window.__shotref`: `mountCamera`, `isMountable`, `mountSpotFor`, `setMountable(type, bool)` (tests only: flips a catalog flag), and `shotHidden()` returning the ids or names of meshes left out of the last shot render.

- [ ] **Step 1: write the failing checks** (end of `test/smoke.cjs`), each asserting what its name says:
  - `real mount: every item type says whether the camera can be mounted on it`: every `CATALOG` key has a boolean `mountable`; exactly `person`, `car`, `van` are true (expose the catalog flags through a hook).
  - `real mount: mounting on a person puts the camera at their eyes, looking where they face`: man at `[2,0,1]` turned 90°; after `mountCamera(id)`, `evalCam(0).p` is within 0.12 m of the drawn head's world position plus the face offset, the aim direction is within 3° of the person's facing, `camera.mountSpot === 'eyes'`, `keys.length === 0`.
  - `real mount: the point of view bobs with the walk, drops when they sit and turns with their look`: walking person over 6 m, camera height varies between 1.5 and 4 cm across 2 s (sampled every 1/30 s); an `acts` change to `sit` lowers the camera by more than 0.3 m; `opts.lookAt` at an item 60° to the side turns the camera's heading by more than 25°.
  - `real mount: someone told to look at the camera looks straight ahead when the camera is their eyes`: heading within 3° of facing, every number finite.
  - `real mount: the mounted person's head is left out of the picture, not of the editor`: `shotHidden()` non-empty after a shot render in shaded and in clay; the head mesh is `visible` again afterwards; with the camera freed it is empty.
  - `real mount: mounting on a car gives a dashcam that rides rigidly`: car driving a curved path; after `mountCamera`, `mountSpot === 'dash'`, the camera's position in car space is inside the cabin (|x| < 0.8, 0.96 < y < 1.5, -1.6 < z < 0.9) and constant to 1 mm at t = 0, 2, 4; the aim is along the car's +Z within 2°. Same for a van (inside its cab) and a convertible.
  - `real mount: a scaled item, a rider in a car and a seated person keep the camera on the spot`: world eye point of a driver (`parent` = car, pose `drive`) moves with the car; a car scaled 1.3 puts the spot at 1.3 times the offsets.
  - `real mount: mounting replaces the camera's own move, and one undo brings it back`: keys, base and lens restored after one undo; redo mounts again.
  - `real mount: freeing or deleting keeps the camera where it is`: `mountCamera(null)` and Delete on the item both leave `evalCam(T).p` within 0.02 m and `mountSpot === null`, in the live shot and in a second shot's saved camera.
  - `real mount: a non-mountable item is refused, and an old free ride is untouched`: `mountCamera(lampId)` changes nothing; `setMount(lampId)` (the old ride) still rides as before; a file with `mount` and no `mountSpot` opens with `mountSpot === null`; junk `mountSpot` values and a `mountSpot` without `mount` normalise to null; a good one survives save and open, per shot.
  - `real mount: a new mountable type without its own spot gets the camera on top`: `setMountable('lamp', true)`, `mountCamera(lamp)`: `mountSpot === 'top'`, camera within 0.3 m above the lamp's top, level, facing the lamp's +Z.
  - `real mount: a point of view shot costs about what a plain shot costs`: 300 `renderCamAt(t)` calls spread over a 10 s walk with `natural` 1 take under 3 times the same loop unmounted (print both).
- [ ] **Step 2:** `npm run build && node test/smoke.cjs --only "real mount"`: they fail for the right reason.
- [ ] **Step 3: implement** in this order: catalog flags and `isMountable`; `MOUNT_SPOTS`, `mountSpotFor` and the generic top; `cleanCamera` (`src/project.js`); `setMount(id, spot)` and `mountCamera`; `mountFrame` with `headDelta` (hidden mannequin built with `buildPerson`, posed with `posePerson` for time `t`, rest = stand pose with no look target; rebuilt when the person's build signature changes; never added to the scene; disposed when the mount ends); the `lookAt: 'camera'` rule in `lookPoint` for the mounted person; leaving the head out in `withShotStyle` (and anything else that renders a shot) while its shadow stays; `freeCamera` / `keepCamerasPut` clearing `mountSpot`; the hooks. Spot values and lenses: start from eyes `[0, 0.93 H, 0.07 H]` aim 6 m ahead, 24 mm; car dash about `[0, 1.2, 0.35]`, 22 mm; van cab about `[0, 1.95, 1.3]`; then **look at real frames** (`__shotref` hooks or `npm run visual`-style screenshots into `dist/`) and adjust until the dashcam shows the bonnet in the bottom fifth to third of the frame with road above it, and the POV shows the world from eye height with no head geometry in view.
- [ ] **Step 4:** make every `real mount` check pass; then `node test/smoke.cjs --only mount`, `--only camera`, `--only shot`, `--only undo`, `--only person`, `--only export video` and fix what broke. An old check that asserts the old rule through the panel or menu is updated to the new rule; one that uses `setMount()` directly must pass unchanged.
- [ ] **Step 5:** report: files changed, final spot values and lenses, the speed numbers, check counts, and two saved frames (POV, dashcam) with their paths.

### Task 2: the list, the words and the states (Sonnet helper)

**Files:** modify `src/main.js` (`propsCamera` Mount section, `ctxItems`, `mountCamera` toasts, `currentPrompt`), `test/smoke.cjs`, `CLAUDE.md`.

**Consumes:** `isMountable`, `mountSpotFor`, `mountCamera`, `camera.mountSpot` from Task 1. Do not change their behaviour.

- [ ] **Step 1: failing checks** (end of the file):
  - `real mount: Mount on lists only people and vehicles`: stage with a man, a car, a van, a lamp, a chair and a floor mark: the `select[data-role="mount"]` options are None, the man, the car, the van, in stage order.
  - `real mount: with nothing to mount on, the section says what to add`: no select; the line reads `Add a person or a car to mount the camera on.`
  - `real mount: the note names the rig`: unmounted `Put the camera on a person for their point of view, or on a car for a dashcam view.`; on a person `The camera sits at Man 1's eyes and sees what they see. You can still turn it to look around.`; on a vehicle `The camera sits on Car 1's dashboard, looking out through the windscreen. You can still turn it to look around.` (names come from the item).
  - `real mount: an old free ride stays in the list and can be moved onto the spot`: after `setMount(lampId)` the list has `Street lamp 1 (rides along)` chosen and no button; after `setMount(carId)` it shows the car chosen, the line `The camera rides along with Car 1 from where it was placed.` and a button `Put it on the dashboard` (`Put it at their eyes` for a person) that calls `mountCamera(id)`.
  - `real mount: the right-click menu offers mounting only on people and vehicles`: present on a man and a car, absent on a lamp; `Unmount camera` on the mounted item.
  - `real mount: messages and the prompt say point of view or dashcam`: toasts `The camera is now Man 1's eyes` / `The camera is now on Car 1's dashboard` / `The camera is free again`; the prompt contains `point-of-view shot through the eyes of` for a person and `dashcam view from inside` for a vehicle, and keeps `mounted on` for an old free ride.
- [ ] **Step 2:** build, run `--only "real mount"`, see them fail.
- [ ] **Step 3: implement.** One dropdown and one `p.note`, built with `selectRow`, `sec`, `h` like the rest of the panel; the button only in the old-ride state. Keep `data-role="mount"` and `msec.dataset.inuse`. The `SECS_FOLDED` entry stays. Update the two older panel and menu mount checks to the new rule.
- [ ] **Step 4:** update `CLAUDE.md`: the `mount` bullet under `state.camera` (add `mountSpot`, `mountCamera` vs `setMount`, the head frame, the left-out head), the `CATALOG` `mountable` flag where item types are described, the Shot tab line, and `rideOffsets` under `src/motion.js` only if Task 3 has landed (otherwise leave a line for it out).
- [ ] **Step 5:** `--only mount`, `--only menu`, `--only prompt`, `--only panel`; `npm run visual` and look at the camera panel picture; report.

### Task 3: movement that fits the rig (Opus helper)

**Files:** modify `src/motion.js`, `src/main.js` (`prepRenderCam`, the Steadiness section of the Lens tab, `headDelta` softening), `test/smoke.cjs`, `CLAUDE.md` (motion.js bullet).

**Consumes:** Task 1's `mountFrame`, `headDelta`, `camera.mountSpot`.

**Produces:** `rideOffsets(t, speed, fwdAcc)` in `src/motion.js`, import-free and pure: `{ x, y, yaw, pitch, roll }` in metres and radians in the camera's own space; all zero at speed 0 and no acceleration.

- [ ] **Step 1: failing checks:**
  - `real mount: a parked dashcam is still, a driving one shakes a little`: parked car, `renderCamAt` at ten times gives the same pose to 1e-6; at 15 m/s the pose differs frame to frame, never by more than 1.5 cm or 0.6° from the clean mount pose; the same `t` twice gives the same pose.
  - `real mount: braking nods the dashcam forward`: a car that stops hard has a pitch below the clean pose during the stop and returns within 1 s after.
  - `real mount: on a spot, Natural motion and operator lag are not applied`: with `natural` 1 and `lag` 1 set, the mounted picture equals the one with both at 0; the Lens tab shows `Mounted: the camera moves with the car.` (or `with them.` for a person) in place of the Natural motion slider; freed, the slider is back and works.
  - `real mount: a straight walk does not wobble the point of view`: heading stays within 1° over 3 s of a straight walk; a `lookAt` turn of 60° still reaches at least 80% of the head's own turn.
- [ ] **Step 2:** see them fail. **Step 3:** implement; tune by exporting two short clips (a POV walk with a head turn, a dashcam drive with a corner and a stop) into `dist/` and looking at frames. **Step 4:** `--only "real mount"`, `--only natural`, `--only lag`, `--only blur`, `--only export video`; re-run the speed check and print its numbers. **Step 5:** report with the clip paths and the measured bob, wobble and shake.

### After the tasks (coordinator)

- A review after each task (spec and code quality together), one whole-branch review at the end, a fix wave for what they find.
- `npm run build && npm test` once on the final code, `npm run test:desktop`, `tasklist | grep -ci electron` = 0, `npm run visual` and the `visual-check` skill.
- `PROJECT.md`: Ali's words as a new note, the targets, results, checklist, handoff, log.

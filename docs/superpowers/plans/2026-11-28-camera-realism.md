# Camera realism: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The camera gets weight (and a "red" float in place of the first tremor), an operator lag when it follows a subject, and motion blur in video exports.

**Architecture:** `src/motion.js` stays the pure, import-free home of the maths (noise, spring, the three weight responses, the lag). `src/main.js` samples the clean camera and the subject over a fixed window of the past and hands the samples to it from `prepRenderCam(t)`. Motion blur lives in the export path only: each video frame is the average of 16 full draws.

**Tech Stack:** Plain JS, three.js, esbuild, playwright-core checks in `test/smoke.cjs`.

**Spec:** `docs/superpowers/specs/2026-11-28-camera-realism-design.md` (every number, formula, cap and UI string is there: use them verbatim).

## Global Constraints

- One offline HTML file: no network, no `blob:` URLs, no new dependency, no new test framework.
- Project format only adds fields. A file without `camera.lag` or `settings.motionBlur` must draw and export exactly as before.
- Every drawn or exported frame is a pure function of shot time and the project: no clock, no `Math.random`, no state carried from one frame to the next, no cache that an un-edited swap of the camera (`withPlan`, `withFeel`) can leave stale.
- The layers are on the picture only: keys, the camera path, the aim line, focus and every measured target read the clean pose. Weight and lag are rotation only.
- No `alert`, `confirm` or `prompt`; `localStorage` always in try/catch.
- `test/smoke.cjs` uses LF only; new checks are appended at the end. An existing check may be edited only where this plan changes the behaviour it asserts; list each in the report.
- UI text: plain English, sentence case, the spec's strings verbatim.
- While working: `npm run build`, then only the matching checks (`node test/smoke.cjs --only "<part of name>"`). Never the full suite (the controller runs it). Shell commands are single plain commands (no `&&`, `;`, heredocs, `cd`, `git -C`).
- Do not touch `samples/`, `scripts/`, `PROJECT.md`. Commit on `feature/street-chase`; never push.
- Update `CLAUDE.md` where it describes what you changed.

## Review Focus

- t = 0 and t = last frame; a camera with no keys; a camera riding a car (`mount`); a camera that follows (`follow`) or aims at (`lookAtId`) a subject that is deleted, hidden or itself parented.
- A shot that starts mid-move must have no start-up kick; a steady straight move must get no weight response anywhere.
- Scrubbing backwards, jumping the playhead, and exporting from the middle give the same frame as playing through.
- Several shots and takes: each camera's own `natural` and `lag`.
- Motion blur: a still scene exports the same picture as with blur off; frame count, duration and file naming unchanged; Cancel mid-export leaves the page usable; the graphics context being lost mid-export; the depth of field pass; the claude.ai-like strict policy page.

---

### Task 1: Natural motion, second version (float and weight)

**Files:**
- Modify: `src/motion.js`, `src/main.js` (`camMotion`, `prepRenderCam`, test hooks), `CLAUDE.md`
- Test: `test/smoke.cjs` (append; the first version's checks that assert the old two-layer numbers are rewritten in place)

**Interfaces:**
- Produces, in `src/motion.js` (no imports, no DOM):
  - `smoothNoise(x, seed)` unchanged.
  - `floatOffsets(t: number, amount: number, load: number): {x, y, yaw, pitch, roll}` : the five-layer float of the spec (metres, radians, camera space).
  - `springKernel(freqHz: number, damping: number, dt: number, n: number): Float64Array` : `h(k x dt) x dt` for k = 0..n-1.
  - `weightOffsets(amount: number, hist: {dt: number, yawAcc: number[], pitchAcc: number[], latAcc: number[], fwdAcc: number[]}): {yaw, pitch, roll}` : radians; index 0 is now, index k is `k x dt` ago; applies the spec's gains, the unit-gain smoothing for bank and nod, and the caps.
  - `lagOffset(amount: number, hist: {dt: number, acc: [number, number, number][]}): [number, number, number]` : metres, world space, the spec's softer spring and cap (used by Task 2; write and unit-check it here).
  - `naturalOffsets` is removed (its hook too).
- Produces, in `src/main.js`:
  - `camHistory(t): {load, dt, yawAcc, pitchAcc, latAcc, fwdAcc}` built from `evalCam` at `t - k/30` for k up to 1.25 s plus what the differences need; times below 0 are extrapolated from the motion at 0 s as the spec says; `load` is the spec's `L` from the half-second averages. No cache.
  - `prepRenderCam(t)` applies float then weight, after Handheld, in the camera's own space.
  - Test hooks: `floatOffsets`, `weightOffsets`, `lagOffset`, `springKernel`, `camHistory`, and `renderCamAt(t)` as before. `camMotion` stays as a hook if `camHistory` uses it, else is removed.

- [ ] **Step 1: Write the failing checks** (names may be reworded; assertions may not be weakened)

  1. `natural motion: the float is red`: over 60 s at 24 samples a second with load 0 and amount 1, the RMS of the yaw offset in the bands 0.3-1, 1-2, 2-4, 4-8 Hz (a plain DFT in the check) falls from each band to the next; with load 1 every band from 1 Hz up is larger than with load 0, and the 0.3-1 Hz band changes by less than 40%.
  2. `natural motion: stays small`: amount 1, load 1.6, 0 to 60 s in steps of 1/120 s: float `hypot(yaw, pitch, roll) <= 1.0 deg`, `hypot(x, y) <= 0.02 m`.
  3. `natural motion: the same time always gives the same camera` (renderCamAt twice; and after scrubbing away and back).
  4. `camera weight: a steady straight move gets none, even at 0 s`: two keys 40 m apart over 4 s, linear, natural 1: `weightOffsets` from `camHistory(t)` is under 1e-6 rad on all three at t = 0, 0.5, 2 and the last frame.
  5. `camera weight: a pan that stops carries on a little and comes back`: a static camera whose aim turns 60 degrees between 1 s and 1.5 s then holds: after 1.5 s the picture's heading (from `renderCamAt`) first goes past the keyed heading in the direction of the pan by between 0.05 and 2.5 degrees, then returns to within 0.02 degrees by 3 s. Float is taken out by comparing with the same camera at natural 0 plus `floatOffsets`, or by subtracting it.
  6. `camera weight: the camera banks into a turn and nods when it brakes`: a camera driving a quarter circle of radius 20 m at 10 m/s (sideways acceleration 5 m/s²) reaches a roll between 0.8 and 1.6 degrees with the top toward the centre of the turn; a camera braking from 16 m/s to 0 in 2 s tips the view down by between 0.6 and 1.2 degrees, and by 2 s after the stop is back within 0.05 degrees.
  7. `camera weight: never more than its caps` (aim 2.5, bank 3, nod 1.5 degrees at amount 1; double at 2) under a violent zig-zag.
  8. `camera weight: the path is never moved`: with natural 2, `renderCamAt(t).p` is within 2.5 cm of `evalCam(t).p` at 50 times of a fast curved move (the float's own few millimetres only).
  9. `natural motion: the tremor no longer jumps at a key`: on a move whose acceleration steps at a key, the load from `camHistory` changes by less than 0.15 between consecutive frames (1/24 s).
  10. `natural motion: a camera-move preview never changes the picture at the same time` (kept), `a camera riding a moving car feels the car's speed` (kept, on `camHistory`'s averaged speed, same bounds), `each shot keeps its own`, `the slider`, `the prompt`, `an exported frame carries it` (all kept as they are).
  11. `lagOffset: a steady 3 m/s² gives about 0.19 m at amount 1, opposite nothing at constant velocity, and never more than 1.5 m` (pure, through the hook).

- [ ] **Step 2: Run and see them fail.** `npm run build`, `node test/smoke.cjs --only "natural motion"`, `--only "camera weight"`, `--only lagOffset`.
- [ ] **Step 3: Implement `src/motion.js`** per the Interfaces block and the spec's tables.
- [ ] **Step 4: Wire `camHistory` and `prepRenderCam`.** Heading and tilt come from the clean camera's forward direction in world space (unwrap the heading across ±180°). Sideways and forward acceleration are the world acceleration of the camera's position projected on its right and forward directions at that time.
- [ ] **Step 5: Run the checks and the neighbours** (`--only "natural motion"`, `"camera weight"`, `lagOffset`, `Handheld`, `"move preview"`, `prompt`, `demo`).
- [ ] **Step 6: Commit** (`feat: Natural motion has weight: a red float, banking, a nod on braking, pans that overshoot`).

---

### Task 2: Operator lag

**Files:**
- Modify: `src/main.js` (`prepRenderCam`, the Subject section of the Shot tab in `propsCamera`, the default camera, test hooks), `src/project.js` (camera normalising beside `natural`), `CLAUDE.md`
- Test: `test/smoke.cjs` (append)

**Interfaces:**
- Consumes: `lagOffset(amount, hist)` and `springKernel` from `src/motion.js` (Task 1).
- Produces:
  - `state.camera.lag` (number 0 to 2, default 0, clamped; not a number gives 0), per shot like `natural`.
  - `subjectHistory(t): {dt, acc}` : the world acceleration of the point the camera aims at (`lookAtId`), sampled over the last 2 s every 1/30 s; before 0 s the subject is extrapolated from its motion at 0 s; null when there is no subject, the subject is gone, or `lag` is 0.
  - In `prepRenderCam(t)`: before Handheld and Natural motion, turn the render camera from "toward the subject" to "toward subject minus lagOffset".
  - Shot tab, Subject section: slider "Operator lag", 0 to 2 in steps of 0.05, shows "off" at 0, present only while a subject is chosen, with the spec's note.
  - Test hook: `subjectHistory`.

- [ ] **Step 1: Write the failing checks**

  1. `operator lag: a file without it opens at 0, a value survives save and load, out of range is clamped`.
  2. `operator lag: off, or with no subject, the picture is exactly the keyed one`.
  3. `operator lag: a subject at a steady speed stays where the camera aims`: a person walking 10 m in a straight line at constant speed (linear keys), camera static and aimed at them, lag 1, natural 0: the angle between the picture's forward direction and the direction to the subject is under 0.05 degrees from 1 s to the end.
  4. `operator lag: when the subject starts, the picture hangs back, then catches up`: the subject stands, then moves off at 3 m/s from 1 s: between 1 s and 2.5 s the picture's aim is behind the subject (on the side it came from) by a peak of between 0.3 and 6 degrees at 6 m, and within 0.1 degrees by 5 s.
  5. `operator lag: the same time always gives the same picture, also after a jump of the playhead`.
  6. `operator lag: the camera itself does not move` (position equal to the clean one to 1e-9, also with `follow` on).
  7. `operator lag: the slider appears only with a subject, and one drag is one undo step`.
  8. `operator lag: deleting or hiding the subject leaves a still, clean picture` (no error, no offset).
  9. `operator lag: each shot keeps its own`.

- [ ] **Step 2: Run and see them fail.** `--only "operator lag"`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the checks and the neighbours** (`--only "operator lag"`, `"natural motion"`, `"camera weight"`, `subject`, `"old files"`, `shots:`).
- [ ] **Step 5: Commit** (`feat: operator lag: the aim trails a subject that speeds up, stops or turns, then catches up`).

---

### Task 3: Motion blur in video exports

**Files:**
- Modify: `src/main.js` (the offline video export loop and `renderExportFrame` / `shotPass`, `propsExport`, default settings, test hooks), `src/project.js` (settings normalising), `CLAUDE.md`
- Test: `test/smoke.cjs` (append)

**Interfaces:**
- Produces:
  - `state.settings.motionBlur` (boolean, default false; anything but `true` reads as false).
  - `renderBlurredFrame(t)` (or the same under the existing export function): 16 draws at `t + ((k + 0.5) / 16 − 0.5) x 0.5 / fps`, each clamped to 0 and the last frame's time, each through the normal shot pass (people, cars, lights, camera layers, depth of field), averaged on the graphics card in a half-float buffer, then shown on the export canvas exactly where an unblurred frame would be.
  - Export panel: checkbox "Motion blur" with the spec's note, in the place the other video settings live (behind Change if that is where Size and Render style are).
  - Used by the offline MP4 export and the every-shot export only.
  - Test hooks: `shotPixels(t, w, {blur: true})` or a sibling that draws one blurred frame to the export canvas.

- [ ] **Step 1: Write the failing checks**

  1. `motion blur: a file without it opens with it off; on survives save and load`.
  2. `motion blur: a still scene exports the same picture`: no keys anywhere, natural 0, shake 0: the blurred frame differs from the sharp one by at most 2 levels in any channel of any pixel.
  3. `motion blur: a fast mover smears`: a bright box crossing the frame at speed: along a row through it, the number of columns whose brightness is strictly between background and box is at least 4 times larger with blur than without, and the summed brightness of the row is within 5% (light is spread, not lost).
  4. `motion blur: the same frame twice is identical`.
  5. `motion blur: the first and the last frame stay inside the shot` (no error, and equal to a blurred frame built from clamped times).
  6. `motion blur: an export with it on has the same number of frames and length, and ends on "Video saved"` (a 1 s shot at a small size).
  7. `motion blur: stills stay sharp` (Copy frame, PNG frame and the frame pack give the sharp picture while the setting is on).
  8. `motion blur: the checkbox is in the Export panel and one click is one undo step`.
  9. `motion blur: Cancel in the middle of an export leaves the page usable and the next export clean`.

- [ ] **Step 2: Run and see them fail.** `--only "motion blur"`.
- [ ] **Step 3: Implement.** Reuse the renderer and passes the export already has; the accumulation buffer is created once per export and disposed at its end (also on cancel, failure and context loss).
- [ ] **Step 4: Run the checks and the neighbours** (`--only "motion blur"`, `export`, `"depth of field"`, `"Video saved"`, `"every shot"`).
- [ ] **Step 5: Commit** (`feat: motion blur in video exports: each frame is the average of 16 moments, like a 180 degree shutter`).

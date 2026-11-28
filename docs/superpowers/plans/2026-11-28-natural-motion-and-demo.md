# Natural motion and the car chase demo: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Natural motion" camera layer (micro-jitter and drift that grow with speed), and the car chase sample offered on first launch and from the gear menu.

**Architecture:** The layer is a pure, import-free module (`src/motion.js`) applied in `prepRenderCam(t)` next to Handheld, driven by the clean camera's speed, acceleration and turn rate. The sample is passed to the bundle at build time and opened through the normal loader by one function, `openDemo()`.

**Tech Stack:** Plain JS, three.js, esbuild (`build.mjs`), playwright-core checks in `test/smoke.cjs` and `test/desktop.cjs`.

**Spec:** `docs/superpowers/specs/2026-11-28-natural-motion-and-demo-design.md`

## Global Constraints

- One offline HTML file: no network, no `blob:` URLs, no new dependency, no new test framework.
- Project format only adds fields. A file without `camera.natural` must draw exactly as before.
- No `alert`, `confirm` or `prompt`; `localStorage` always in try/catch.
- `test/smoke.cjs` uses LF only; new checks are appended at the end. An existing check may be edited only where this plan changes the behaviour or wording it asserts; say which in the report.
- UI text: plain English, sentence case. Exact strings are in the spec and below: use them verbatim.
- Every frame is a pure function of shot time: nothing may read the clock or `Math.random`.
- While working run `npm run build` and only the matching checks (`node test/smoke.cjs --only <part of name>`). Do not run the full suite (the controller does). Shell commands must be single plain commands (no `&&`, no heredocs).
- Do not touch `samples/street-chase.shotref`, `scripts/`, `PROJECT.md`, or anything outside this worktree. Commit on `feature/street-chase`; never push.
- Update `CLAUDE.md` where it describes what you changed (Architecture, Panels, first launch).

## Review Focus

- A camera with no keys, a camera riding a moving car (`mount`), and a camera at t = 0 and t = last frame (the speed sample must clamp, not read outside the shot).
- A project with several shots: each shot's camera keeps its own `natural`; switching shots shows the right one.
- Exports and the depth of field pass show the same offset as the camera view for the same time.
- The demo opened while a tour or the practice stage is running, while a dialog is open, and twice in a row.
- First run on the web page under the strict content security policy (`app.html`), and on the desktop where the gear menu is short.

---

### Task 1: Natural motion

**Files:**
- Create: `src/motion.js`
- Modify: `src/main.js` (`prepRenderCam`, the Lens tab in `propsCamera`, the prompt writer near "handheld with a slight shake", the default camera, test hooks), `src/project.js` (camera normalising beside `shake`, `describeChange` if Handheld is named there), `CLAUDE.md`
- Test: `test/smoke.cjs` (append)

**Interfaces:**
- Produces, in `src/motion.js` (no imports, no DOM):
  - `export const NATURAL_MAX = 2`
  - `export function smoothNoise(x: number, seed: number): number` : value noise, quintic easing, range -1 to 1, the same input always gives the same output, `smoothNoise(n, seed)` for integer `n` is the lattice value.
  - `export function naturalOffsets(t: number, amount: number, m: {speed: number, accel: number, turn: number}): {x: number, y: number, yaw: number, pitch: number, roll: number}` : metres and radians, to be applied in the camera's own space. `amount <= 0` returns all zeros. Constants exactly as in the spec's table and its formula for `g`.
- Produces, in `src/main.js`:
  - `camMotion(t): {speed, accel, turn}` from `evalCam` (world space) at `t - h`, `t`, `t + h`, `h = 1/30`, times clamped to 0 and `lastT()`; cached per `(t, editRev)`.
  - `state.camera.natural` (number, 0 to `NATURAL_MAX`, default 0), per shot like `shake`.
  - Test hooks on `window.__shotref`: `naturalOffsets(t, amount, m)`, `camMotion(t)`, and `renderCamAt(t): {p: [x,y,z], q: [x,y,z,w]}` (the camera the picture is drawn with at shot time `t`, after Handheld and Natural motion, leaving the playhead where it was).

- [ ] **Step 1: Write the failing checks** (append to `test/smoke.cjs`; names may be reworded, the assertions may not be weakened)

  1. `natural motion: a file without it opens at 0, a saved value survives save and load, out of range is clamped`: `normalizeProject` of a camera without `natural` gives 0; 0.8 survives `stateForSave` then load; 9 gives 2; -1 and `'x'` give 0.
  2. `natural motion: off leaves the camera exactly on its key pose`: with `natural = 0` and `shake = 0`, `renderCamAt(t)` equals `evalCam(t)` position to 1e-9 at five times.
  3. `natural motion: the same time always gives the same camera, and it never repeats within the shot`: `renderCamAt(3.21)` twice is identical; the 1,800 samples of `naturalOffsets(i / 60, 1, {speed: 10, accel: 0, turn: 0})` over 30 s hold no two equal yaw values 5 s or more apart.
  4. `natural motion: stays tiny`: over 0 to 60 s in steps of 1/120 s with `m = {speed: 30, accel: 20, turn: 200}` and amount 1: `hypot(yaw, pitch, roll) <= 0.6 deg`, `hypot(x, y) <= 0.02`; at amount 2 at most double.
  5. `natural motion: the tremor grows with the camera's speed`: the RMS of the frame-to-frame change of yaw at 60 samples a second is at least 2.5 times larger for `speed: 15` than for `speed: 0`.
  6. `natural motion: a camera riding a moving car feels the car's speed`: mount the camera on a car with two keys 30 m apart over 2 s; `camMotion(1).speed` is between 13 and 17; at `t = 0` and `t = lastT()` it is finite.
  7. `natural motion: the slider sits above Handheld in the Lens tab and one drag is one undo step`: the Lens tab has a section "Steadiness" with the two sliders in that order; setting the slider changes `state.camera.natural` and adds exactly one undo step; undo restores 0.
  8. `natural motion: each shot keeps its own`: two shots, set 0.6 on the second, switch back and forth: 0 and 0.6.
  9. `natural motion: the prompt says so, and Handheld's words win`: natural 0.5, shake 0: the prompt contains "with the slight natural float and tremor of a real camera"; with shake 0.5 as well it contains "handheld with a slight shake" and not the natural words.
  10. `natural motion: an exported frame carries it`: the export canvas at the same time differs between natural 0 and 1.5 on a scene with a visible object, and two exports at 1.5 are pixel-identical.

- [ ] **Step 2: Run them and see them fail**

Run: `npm run build`, then `node test/smoke.cjs --only "natural motion"`. Expected: 10 FAIL.

- [ ] **Step 3: Implement `src/motion.js`** with the signatures above. Hash: an integer hash of `(floor(x), seed)` to a float in -1 to 1 (for example a 32-bit multiply-xorshift), eased with `6u^5 - 15u^4 + 10u^3`. Each axis and each layer uses its own seed.

- [ ] **Step 4: Wire it in `src/main.js` and `src/project.js`.** In `prepRenderCam(t)`: after the Handheld block, when `natural > 0`, `translateX/translateY` then `rotateY/rotateX` with the offsets, and add `roll` to the `rotateZ` that already carries Dutch roll. Normalise `natural` beside `shake` (clamped 0 to `NATURAL_MAX`, not a number gives 0). Add the "Steadiness" section and the note from the spec; Handheld moves into it unchanged. Add the prompt words.

- [ ] **Step 5: Run the checks and the neighbours**

Run: `npm run build`, then `node test/smoke.cjs --only "natural motion"`, `--only Handheld`, `--only handheld`, `--only "Lens"`, `--only prompt`. Expected: all pass. If a check that clicks or reads the Handheld slider broke because it moved section, fix the check and name it in the report.

- [ ] **Step 6: Commit** (`feat: Natural motion, a camera layer of micro-jitter and drift that grows with speed`).

---

### Task 2: The car chase demo in the app

**Files:**
- Modify: `build.mjs` (define `__DEMO__`), `src/main.js` (`openDemo`, `gearMenuItems`, `wireTourDialogs`, `applyHandsTourSwitch`, the end-of-playback branch in `frame()`, test hooks), `src/index.html` (`#mTour` buttons), `src/tour-copy.js` (`welcome`, `menu`), `CLAUDE.md`
- Test: `test/smoke.cjs` (append; first-run checks whose wording changes are edited in place), `test/desktop.cjs`

**Interfaces:**
- Consumes: `normalizeProject`, `replaceProject(newState, newAssets, label, quiet)`, `platform.newProject()`, `guardUnsaved(go)`, `confirmBox(title, text, go, okLabel)`, `endPracticeFirst(go)`, `navView('camera')`, `setTime`, `setPlaying`, `toast`.
- Produces:
  - `build.mjs`: `__DEMO__` is the parsed content of `samples/street-chase.shotref` (passed as a JSON value, not a string inside a string). Missing or unparsable file: the build stops with `ShotRef build: samples/street-chase.shotref is missing or is not a project file`.
  - `openDemo(opts = {firstRun: false})`: the only entry point. After the questions in the spec it loads a deep copy of `__DEMO__` through the same path a project file takes after parsing (so repairs, assets and migrations behave the same), as a new untitled document whose `meta.name` is "Car chase demo", not marked unsaved; then `navView('camera')`, `setTime(0)`, and starts playing once the scene has been drawn.
  - `demoWatching` (module-level `let`, listed in the comment block at the top of `main.js`): true from that Play until playback reaches the last frame (then stop on the last frame and `toast("That was one 30-second shot. It's a normal project: press Play to watch it again, or go to Build and move anything.", null, 'info')`) or until the user pauses, scrubs, edits, changes view or swaps the scene (then cleared silently).
  - `TOUR_COPY.welcome`: `title: 'Watch what you can do with ShotRef!'`, `demo: 'Watch the demo'`, and the four bodies (`body`, `bodySolo`, `bodyWeb`, `bodySoloWeb`) rewritten from the spec's two texts; the hands-on variants say "tours" where the solo ones say "tour". `TOUR_COPY.menu.demo: 'Car chase demo'`.
  - `#tourDemo` button, first and `class="primary"`; `#tourQuick` is no longer primary.
  - Gear menu: `shared = [advanced, settings, '-', {id: 'demo', label: TOUR_COPY.menu.demo, fn: () => openDemo()}]`; the web items follow after their own divider as today.
  - Test hooks: `openDemo`, `demoWatching: () => demoWatching`.

- [ ] **Step 1: Write the failing checks**

  Smoke (append):
  1. `demo: the gear menu opens the car chase, in the camera view, playing from the start`: gear, "Car chase demo" on a fresh empty stage: at least 150 items, duration 30, view is the camera, the left panel is folded, playing, playhead under 1.5 s, project name "Car chase demo", not marked unsaved, no error toast, no console error.
  2. `demo: it opens with no repairs and its camera is the one in the sample file`: `state.camera.keys.length` and the first and last key equal the file's.
  3. `demo: with a scene on the stage it asks first, Cancel keeps the scene, and undo brings the scene back`: exact strings from the spec.
  4. `demo: at the end it stops on the last frame and says it is a normal project`: jump to 29.6 s while watching, wait: not playing, playhead at the last frame, the toast text verbatim.
  5. `demo: stopping it early says nothing`: pause at 2 s, jump to the end, play to the end: no such toast.
  6. `demo: starting it during the quick tour and on the practice stage ends those first` (turn the hands-on tour on with `__shotref.setHandsTour(true)` for the practice half): afterwards the stage holds the demo, `practicing()` is false, no tour is active.
  7. `first run: the window is headed "Watch what you can do with ShotRef!" and Watch the demo is the main button`: heading verbatim, `#tourDemo` is the only `.primary` and has focus, the body names the gear button on the web page.
  8. `first run: Watch the demo opens the car chase and no starter picker follows`: after 1.5 s `#mStart` is hidden, the demo is playing; a reload does not ask again.
  9. `first run: Take the quick tour and Not now still lead to the starter picker`.
  10. `demo: it works on the claude.ai-like page` (the `app.html` run under the strict policy): open from the gear menu, items present, no policy violation logged.

  Existing first-run checks that assert the old heading or that `#tourQuick` is primary or focused: update the assertion to the new wording and button, nothing else.

  Desktop (`test/desktop.cjs`): the gear menu check becomes three items (Advanced mode, Settings…, Car chase demo); add `desktop: Car chase demo from the gear menu opens the chase as an untitled project` (window title has no file name of a previous project, not dirty) and `desktop: with unsaved work it asks before opening the demo` (stub `global.__shotrefPopup.show`); the first-run body names the gear button for the demo and the Help menu for the tour.

- [ ] **Step 2: Run them and see them fail**

Run: `npm run build`, then `node test/smoke.cjs --only "demo"` and `--only "first run"`. Expected: the new ones FAIL.

- [ ] **Step 3: Implement** per the Interfaces block. Playing must start only after the first draw of the new scene (the build of 160 items takes a moment): use the draw loop, not a timer length guess. Report how playback advances on a slow machine (by the clock, or frame by frame).

- [ ] **Step 4: Run the checks and the neighbours**

Run: `npm run build`, then `node test/smoke.cjs --only "demo"`, `--only "first run"`, `--only "first launch"`, `--only "gear menu"`, `--only "tour"`, `--only "street chase"`, then `npm run test:desktop`. Expected: all pass; after the desktop run `tasklist | grep -ci electron` prints 0.

- [ ] **Step 5: Commit** (`feat: the car chase demo is offered on first launch and lives in the gear menu`).

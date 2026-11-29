# Street Chase Sample Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `samples/street-chase.shotref`, a 30-second one-take car chase with a natural FPV-style camera and a dramatic dusk sky, plus the new built-in props, car option and poses it needs.

**Architecture:** The app gains five prop types, one car option and three poses (all in `src/main.js`, data-driven like the existing ones). A Node generator script works out the street, the cast, the car paths and a spring-simulated camera, and writes an ordinary format-2 project file. A second script opens that file in the built page (playwright-core, headless Edge) and measures the design's targets and saves frames to look at.

**Tech Stack:** Vanilla JS, three.js (bundled), esbuild (`npm run build`), playwright-core 1.65.1 with the system Edge, Node 20+.

**Spec:** `docs/superpowers/specs/2026-11-27-street-chase-sample-design.md` (read it first; targets S1 to S12 are there).

## Global Constraints

- Branch `feature/street-chase`, in its own worktree. Never commit to `main`, never push, never merge, never publish. Commit only inside the worktree branch.
- The app stays one offline HTML file: no network, no `blob:` URLs, no new dependency, no new test framework.
- Project format: only add fields. Existing projects must look the same (S12).
- UI text: plain English, sentence case. New labels exactly: "Van", "Traffic light", "Traffic cone", "Road barrier", "Road", "Police lights", "Drive", "Duck", "Film".
- `test/smoke.cjs` uses LF line endings only. New checks are appended at the end.
- While working: `npm run build`, then `node test/smoke.cjs --only "<part of the check name>"`. The full `npm test` (about 14 minutes) runs once, in Task 8.
- Units: metres, degrees, +Y up, items face +Z. Shot is 30.0 s, 24 fps, 16:9.
- Who does what: Tasks 1 to 3 by Sonnet 5.5 helpers (medium effort), each reviewed by an Opus 5.5 helper (medium effort). Tasks 4 to 8 by the orchestrating session, which looks at the frames itself.

## Review Focus

1. A car with Police lights must show the same flash for the same shot time, however the playhead got there (export frame = editor frame). Test in Task 2.
2. A person in the Drive pose is seated: deleting their car stands them up, exactly as for Sit. Test in Task 3.
3. People walk on a Road at the road's height, not under it, also when the Road is stretched. Test in Task 1.
4. Clay, depth and normal render styles still render with every new prop and with Police lights on (no missing material, no console error). Test in Tasks 1 and 2.
5. Running the generator twice gives byte-identical output (no `Math.random`, no dates). Test in Task 4.

---

### Task 0: Worktree

**Files:** none in the repo.

- [ ] Create the worktree for branch `feature/street-chase` from `main` (superpowers:using-git-worktrees). Give it `node_modules` (a directory junction to the main checkout's `node_modules`, or `npm ci`).
- [ ] Move the spec and this plan into the worktree (they are untracked in the main checkout) and commit them: `docs: street chase sample design and plan`.
- [ ] `npm run build && node test/smoke.cjs --only "starter"`. Expected: all listed checks PASS. This is the baseline.

### Task 1: Five new props

**Files:**
- Modify: `src/main.js` (`IC`, `CATALOG`, `BUILD`, `STILL_TYPES`, every `=== 'car'` site, `surfaceUnder`, the prompt writer near `function` that returns `a ${colorName(o.color)} ...`)
- Test: `test/smoke.cjs` (append)

**Interfaces (produces):** object types usable in a project file:

| type | label, cat | default colour | shape (origin on the floor, centre) |
|---|---|---|---|
| `van` | Van, Props | `#e9e6df` | Delivery van 2.0 wide, 2.5 high, 5.6 long, cab at +Z, four wheels; returns `wheels: { list, r }` like `BUILD.car`, so it rolls and steers. `o.color` is the body |
| `trafficlight` | Traffic light, Props | `#2f3237` | Pole 3.6 high with a three-lamp head facing +Z. `opts.light`: `'red'` (default), `'amber'`, `'green'`; that lamp glows, the others are dark |
| `tcone` | Traffic cone, Props | `#f26a1b` | 0.7 high, square base 0.4, one white band |
| `barrier` | Road barrier, Props | `#d8362f` | Board 2.0 wide, 1.0 high on two feet, red and white stripes; `o.color` is the red |
| `road` | Road, Props | `#3a3d42` | Flat strip 8 wide (X), 20 long (Z), top at y 0.012, white dashed centre line (2 m dash, 2 m gap) and thin solid edge lines at y 0.016. Stretch with scale |

- `const isVehicle = o => o.type === 'car' || o.type === 'van';` replaces the `=== 'car'` tests that are about driving (draw drive path label, speed slider max, Face travel direction, the wheels note, `staticProp`, the default path speed, the prompt's "drives / is parked"). Convertible, seats and Police lights stay car-only. The prompt names a van "a white van" (its colour name).
- `road` joins `plane` wherever `plane` is listed (`STILL_TYPES`, the floors people walk on in `surfaceUnder`, the prompt's skip list). `trafficlight`, `tcone`, `barrier` join `STILL_TYPES`.
- The traffic light's panel gets one `selectRow` "Light" (Red, Amber, Green) that sets `opts.light` and rebuilds.

- [ ] **Step 1: Write the failing checks** (appended to `test/smoke.cjs`):
  - `check('new props: van, traffic light, cone, barrier and road can be added, saved and reopened', ...)`: add each with `__shotref.addObject(type, null, false, [x, 0, 0])`; each has a view whose bounding box height is within 0.05 of 2.5, 3.6 (at least), 0.7, 1.0 and under 0.05 for the road; `project()` round-trips through `normalizeProject` with the five types and names "Van", "Traffic light", "Traffic cone", "Road barrier", "Road"; 0 page errors.
  - `check('a van rolls its wheels and turns along its path', ...)`: key a van from `[0,0,0]` to `[0,0,20]`; at the last time a wheel's `spin.rotation.x` is `20 / r` within 2%; `shownObj` yaw follows a curved path.
  - `check('people walk on a road at its height, stretched or not', ...)`: road with `s: [1.25, 1, 4]`, person keyed across it; after the ground rule settles, the person's y is 0.012 to 0.02 on the road and 0 off it.
  - `check('new props render in clay, depth and normal styles', ...)`: for each style, `_exportCanvas()` returns a non-blank canvas and no page error.
- [ ] **Step 2:** `npm run build && node test/smoke.cjs --only "new props"`. Expected: FAIL (unknown type builds a box).
- [ ] **Step 3: Implement** the five `BUILD` entries, `CATALOG` rows, 24 x 24 line icons in `IC`, `isVehicle`, the `road` and `STILL_TYPES` listings and the traffic light row. Reuse `mk`, `BOX`, `M` and the wheel code of `BUILD.car` (factor the wheel loop into `addWheels(g, xs, zs, r)` used by both).
- [ ] **Step 4:** Run the four checks, then `node test/smoke.cjs --only "car"` and `--only "ground"`. Expected: PASS.
- [ ] **Step 5:** `npm run visual`, read `dist/visual/` pictures that show the Add panel: the five tiles fit the grid, labels not cut.
- [ ] **Step 6: Commit** `feat: van, traffic light, traffic cone, road barrier and road props`.

### Task 2: Police lights on a car

**Files:** Modify `src/main.js` (`BUILD.car`, `updateWheels` caller, `propsObject` next to "Convertible (open top)", prompt writer); Test `test/smoke.cjs`.

**Interfaces (produces):** `car.opts.police === true` adds a roof bar: left lamp red `#ff2a2a`, right lamp blue `#2a5cff`, on a dark base, centred at y 1.52 (closed car) or on the windscreen frame height 1.36 (convertible). The view carries `lights: [leftMesh, rightMesh]`. `policeFlash(t)` is pure: `Math.floor(t * 4) % 2` picks which lamp is lit (emissive intensity 3.0 lit, 0.15 unlit). It is applied wherever wheels are updated, from the shot time passed in, never from the clock. `normalizeProject` drops a non-boolean `police` (add `'police'` to the `['free', 'convertible']` list in `src/project.js`). Prompt: "a police car".

- [ ] **Step 1: Failing checks:**
  - `check('police lights: a roof bar that flashes with shot time, the same at the same time', ...)`: toggle on, view has 2 lights; at t = 0.1 left is lit, at t = 0.3 right is lit; `setT(5); setT(0.1)` gives the t = 0.1 state again; `_exportCanvas()` pixels at t = 0.1 are identical before and after seeking away and back.
  - `check('police lights survive save and reopen, and undo removes the bar', ...)`.
  - `check('police lights render in clay, depth and normal styles', ...)`.
- [ ] **Step 2:** Run with `--only "police lights"`. Expected: FAIL.
- [ ] **Step 3: Implement.** One `check('Police lights', ...)` in the car panel. Clay, depth and normal overrides already replace materials: make sure the flash writes to the shaded material only.
- [ ] **Step 4:** Run the three checks and `--only "convertible"`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: police lights option on cars`.

### Task 3: Poses Drive, Duck and Film

**Files:** Modify `src/main.js` (`POSES`, the eight `'sit'` sites at the lines found by `grep -n "=== 'sit'\|!== 'sit'" src/main.js`); Test `test/smoke.cjs`.

**Interfaces (produces):**
- `POSES.drive = { label: 'Drive', seat: true, f }`: legs as Sit, both hands forward on a wheel (hands about 0.55 m ahead of the hips, 0.15 m above the seat top, 0.3 m apart).
- `POSES.duck = { label: 'Duck', f }`: knees bent about 60, spine forward about 35, both forearms over the head.
- `POSES.film = { label: 'Film', f }`: standing, right hand holding a phone up at eye height about 0.35 m in front of the face, left arm relaxed.
- `const sitPose = p => p === 'sit' || !!(POSES[p] && POSES[p].seat);` replaces each `=== 'sit'` / `!== 'sit'` test that is about being seated (eye height, the preview stool, `isSeated`, `setPoseAt`, the action row, delete clean-up, duplicate). A seated person switching between Sit and Drive stays on the seat and keeps riding.

- [ ] **Step 1: Failing checks:**
  - `check('drive pose: a seated rider stays seated and keeps riding in the car', ...)`: person sat in a convertible via `sitPerson`, set pose `drive` at 0 s: `opts.seated` and `parent` are still the car, hips at the seat height; pose change Sit to Drive at 2 s keeps the seat.
  - `check('drive pose: deleting the car stands the driver up', ...)`: after delete, pose is `stand`, `seated` null, y 0.
  - `check('duck and film poses show in the pose list, save and reopen', ...)`: the pose grid has buttons "Drive", "Duck", "Film"; the feet stay on the floor (lowest point of the person's box within 0.02 of 0) in Duck and Film.
- [ ] **Step 2:** Run with `--only "pose"`. Expected: the three new ones FAIL.
- [ ] **Step 3: Implement.** Check each pose with the pose preview (hover picture) and one screenshot of a driver in the convertible from the side: hands reach the steering wheel (torus at x -0.4, y 1.12, z 0.3 in car space; the driver uses the seat at x -0.4).
- [ ] **Step 4:** Run `--only "pose"`, `--only "sit"`, `--only "seat"`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: drive, duck and film poses`.

### Task 4: Generator, part 1: street, cast and cars

**Files:**
- Create: `scripts/make-street-chase.mjs`, `samples/street-chase.shotref` (output)

**Interfaces (produces):**
- `export function buildProject()` returns `{ app: 'ShotRef', version: 2, state, assets: {} }`; running the file writes `samples/street-chase.shotref` (JSON, 2-space indent off, numbers rounded to 3 decimals, LF).
- `export function objPose(obj, t)` returns the world `{ p, yaw }` of a keyed object at time t, using `sampleField` imported from `../src/keys.js` in `'smooth'` mode and the same finite-difference heading as `travelYaw` in `src/main.js` (t ± 0.05 s). Task 5 uses it to place the camera relative to cars.
- Object ids are stable strings: `hero`, `driver`, `passenger`, `police1`, `police2`, `woman`, `crosser`, `cafe1`, `cafe2`, `bystander`, `parent`, `child`, `van`, `crate1..8`, `cone1..n`, plus `bld*`, `lamp*`, `tree*`, `road*`, `parked*`. Groups: Buildings, Street lamps, Trees, Road, Parked cars, Road works, Crates.
- `state.meta = { id: 'sample-street-chase', name: 'Street chase' }`; `settings.duration = 30`, `fps = 24`, `aspect = '16:9'`.

Layout and action follow the spec's top view and beat sheet. Fixed decisions:
- Main avenue runs along +Z from z = -110 to z = 230 at x = 0, road 10 m wide. Side street joins from -X at z = -80. Cross avenue runs along X at z = 230; the chase turns right (toward +X) and leaves east.
- The convertible (`hero`, `opts.convertible`, red) tops out at 20 m/s. Police cars: dark `#1d2430`, `opts.police`. Cars keep `opts.faceTravel` on except while sliding: for the side-street entry (about 4.5 to 6 s), the corner (about 21 to 23.5 s) and police 1's spin, `faceTravel` is off for that car and yaw is keyed for the whole shot (heading plus a slip angle up to 25 degrees). Body lean is keyed: roll up to 4 degrees out of a turn, pitch up to 2.5 degrees nose-down on braking.
- Riders: `parent: 'hero'`, `opts.seated: 'hero'`, driver pose `drive`, passenger pose `sit` with `opts.lookAt: 'police1'`.
- Every item that is meant to be off the ground (flying crates, anything stacked) has `opts.free: true`, so the ground rule changes nothing on load.
- Item budget 160.

- [ ] **Step 1:** Write the script with `buildProject`, `objPose` and the set (roads, buildings, lamps, trees, traffic lights at the junction, parked cars, road works with cones and barriers, café table and chairs).
- [ ] **Step 2:** Add the cast and the three cars, the van and the crates with their keys and pose changes.
- [ ] **Step 3: Determinism.** `node scripts/make-street-chase.mjs && sha256sum samples/street-chase.shotref`, twice: same hash.
- [ ] **Step 4:** Open it in the built page with the Task 7 script's `--frames top` mode (top view pictures at 0, 5, 10, 15, 20, 25, 30 s) and read them: paths stay on the road, nothing overlaps.
- [ ] **Step 5: Commit** `feat: street chase sample, set and action`.

### Task 5: Generator, part 2: the camera

**Files:** Modify `scripts/make-street-chase.mjs`.

**Interfaces:** consumes `objPose`. Produces `state.camera = { base, keys[{ t, p, tg, f, roll, fd }], feel: 'constant', shake: 0.25, lookAtId: null, follow: false, dof: { on: true, fstop: 2.8, auto: true, strength: 2 } }`.

Method (decided):
1. A list of rig waypoints per beat: for time t, an ideal camera position and aim, each given either in world space or relative to a subject (`{ of: 'hero', back, side, up }` in the subject's heading frame), blended between beats with a smoothstep over 1 to 1.5 s.
2. Simulate at 120 steps a second: position follows the ideal with a critically damped spring (natural frequency 2.2 rad/s in calm beats, up to 4.5 in the chase), acceleration clamped to 8.5 m/s². The aim follows its ideal with a stiffer spring (6 rad/s; 12 during the whip). Roll = clamp(-0.55 x lateral acceleration in m/s², -12, 12) degrees, low-pass filtered (0.4 s).
3. Bake keys: start with one key every 0.5 s, and add a key where the baked path (sampled with `sampleField`, `'natural'`) leaves the simulation by more than 0.15 m or 1.5 degrees of aim; stop at 60 keys.
4. `fd` = distance to the aim. `f` from the beat sheet's lenses (24, 35, 50, 20, 28), eased.

- [ ] **Step 1:** Implement steps 1 to 4. Print the key count and the largest bake error.
- [ ] **Step 2:** Run the Task 7 script. Expected: S2, S3, S4, S5, S7 PASS; fix waypoints or spring values until they do.
- [ ] **Step 3:** Read the contact sheet (30 frames) and six full frames. Fix what looks wrong: subject too small, horizon wrong, a beat that does not read.
- [ ] **Step 4: Commit** `feat: street chase sample, camera`.

### Task 6: Dramatic sky and light

**Files:** Modify `scripts/make-street-chase.mjs` (settings); `src/sky.js` + `src/main.js` only if step 2 says so.

- [ ] **Step 1:** Set a storm-light dusk with existing settings: `env: 'sunset'` fields as the base, sun low in the east (`sunAz: 90`, `sunEl` 10 to 16), `sky` a deep blue-violet, `clouds: { cover: 0.7 to 0.85, look: 'fluffy', drift: 'fast', dir: 90, soft: 0.35 }`, `fog: true`, `fogDensity` 0.005 to 0.008, `shadowSoft` low. Render frames at 2, 12, 22 and 29 s.
- [ ] **Step 2: Decide.** If the clouds cannot look heavy and lit from below, add a look `['storm', 'Stormy']` to `LOOKS` in `src/sky.js` (`LOOK_ID.storm = 3`: taller contrast, dark bases, warm lit edges toward the sun), with `skyWording` saying "Storm clouds", plus `check('stormy cloud look: picks, saves, reopens and reads as fluffy in the wording of older builds', ...)`. Otherwise leave the app alone.
- [ ] **Step 3:** Re-render the four frames, read them, tune. Commit `feat: street chase sample, sky and light`.

### Task 7: Measure and look

**Files:** Create `scripts/check-street-chase.cjs`.

**Interface:** `node scripts/check-street-chase.cjs [--frames top|shot] [--only S2]`. Serves `dist/ShotRef.html` like `test/smoke.cjs` does, opens `samples/street-chase.shotref` through the page's own open path, then:
- S1: deep-compares the page's state after load with the file (no repairs), counts console errors.
- S2 to S4: samples `__shotref.evalCam(t)` at 48 a second; prints max speed, acceleration, turn rate (and the whip window), roll, lens rate.
- S5 and S6: axis-aligned boxes of every visible item from the page (`THREE.Box3` of each view) at 24 a second; camera clearance and overlaps between moving items and anything else, with the crates and police 1 allowed after 21 s.
- S7: projects each beat's subject (table in the script: woman 4 to 8, hero 8 to 24, hero 24 to 30) and reports the share of frames inside the middle 80%.
- S8: item count, file size, and frames per second of 5 s of playback in the camera view.
- `--frames shot`: saves `dist/chase/sheet.png` (30 frames, one per second, 6 x 5 grid at 480 x 270) and six full frames at 2, 9, 12, 16, 22, 29 s. `--frames top`: seven top views.
- Exits 1 if any target fails; prints one `PASS`/`FAIL` line per target with the number.

- [ ] **Step 1:** Write it (reuse the server and browser lookup of `test/smoke.cjs`).
- [ ] **Step 2:** Run it on the sample. Every target PASS or the sample is fixed (not the target).
- [ ] **Step 3:** Export one MP4 from the page under the script (S9) and report its size.
- [ ] **Step 4: Commit** `test: street chase measurements`.

### Task 8: Finish

**Files:** Modify `test/smoke.cjs` (append), `CLAUDE.md`, `docs/GUIDE.md` (the list of props and poses, if it has one), `PROJECT.md`.

- [ ] **Step 1:** Append `check('street chase sample opens cleanly: 30 s, camera keyed, no repairs', ...)`: serve `samples/street-chase.shotref`, open it, duration 30, at least 20 camera keys, at most 160 objects, 0 page errors, state equals the file after load.
- [ ] **Step 2:** `npm run build && npm test`. Expected: every check PASS (S10, S12). `npm run visual` and the visual-check skill: only the Add panel differs.
- [ ] **Step 3:** CLAUDE.md: the new types, `opts.police`, `opts.light`, the three poses, `sitPose`, the two scripts and `samples/`.
- [ ] **Step 4:** PROJECT.md: current state, tests table (S1 to S12 with numbers), Ali's checklist C9, log line, handoff.
- [ ] **Step 5: Commit** `docs: street chase sample`. Do not merge. Report to Ali with the checklist.

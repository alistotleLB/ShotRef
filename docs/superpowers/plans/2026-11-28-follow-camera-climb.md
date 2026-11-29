# Follow camera, part 2: climb over what hides the camera, and keep up: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While the shot plays, the editor view swings up, eased, to see the camera icon over anything that hides it, and moves forward when the camera drives far away.

**Architecture:** Part 1 is built and passing (not committed): `src/follow.js` (pure maths) and `followStep/followTick/followReset/followMeasure/followInfo` in `src/main.js` (search `follow`). Part 2 adds a sight check (raycasts from the view to the icon, now and a little ahead in shot time), a tilt that rotates the view and its orbit pivot rigidly around the shot camera's position, and a far limit on the existing depth axis. Maths and numbers go in `src/follow.js`; three.js work stays in `src/main.js`.

**Tech Stack:** plain ES modules bundled by `build.mjs` (esbuild), three.js (OrbitControls: `edCam`, `edControls`), smoke checks in `test/smoke.cjs` (playwright-core, headless Edge).

**Spec:** `docs/superpowers/specs/2026-11-27-follow-camera-design.md`, the part "Addition, 2026-11-28". Approved by Ali 2026-11-28: "Yes, build it".

## Global Constraints

- Work only inside this working copy (`.claude/worktrees/follow-camera`). Do NOT commit, stage, stash, switch branches or touch `PROJECT.md`. The orchestrator handles git. Do not dispatch subagents.
- The app stays one offline HTML file: no new dependencies, no network, no `alert/confirm/prompt`, `localStorage` only through the existing `pref`/`setPref` helpers.
- Following never calls `changed()`, `pushHistory()`, `quietChange()` or writes `state`: no undo step, no unsaved mark, no autosave. Screen changes outside `changed()` call `requestRender()`.
- With nothing hiding the camera and the camera not far, part 1 behaves exactly as before: all 23 existing `follow: ` checks pass unchanged (if one must change, say which and why in the report), and the offset `edCam.position - edControls.target` is untouched.
- The view never turns left or right and never zooms (`edCam.zoom`, `edCam.fov` untouched). The tilt only goes up (steeper) while the shot plays, never down.
- Every movement is eased: speed starts from zero, changes gradually, ends at zero. No snap, no step change in tilt speed. Smooth wins over never hidden: the tilt has a top speed.
- Climb and keep-up run only where part 1 runs (playing, plus the settle after play stops; editor view, incl. the build half of split view; not while `rec`, `vpDown`, `dragActive`, exporting; pref `followCam` on). The top view never tilts and never keeps up.
- Deterministic under the test hook: `__shotref.follow.step(dt)` drives everything from `dt` and `T`; the sight check cadence counts `dt`, not wall-clock time.
- Cost: the sight check and the search for a clear height together stay under about 6 ms in any one frame (the search resumes on the next check) and under about 5% of the time on average (stretch the interval when a check was slow). `frameEditorView()` in `main.js` shows the house pattern for raycasts with a time budget.
- No new UI and no new words on screen. The existing Settings tick covers everything.
- `test/smoke.cjs` uses LF line endings only. New checks are appended at the end, names start with `follow: `. Drive them like the existing ones: `S.setT(t); S.follow.step(1/60)` inside one `page.evaluate`.
- Run `npm run build` before any check; while working run only `node test/smoke.cjs --only "follow:"`. The orchestrator runs the full suite.

## Review Focus

1. A fast camera behind a tall building near it (the Street set: 18 m buildings 4.5 m from the street middle needs about 75 degrees): the tilt must reach it without a step change and without passing straight down. Test in Task 1.
2. Heavy imported models (`type:'model'`, many triangles): a sight check must not stall playback. Time budget and stretched interval in Task 1; the hook reports the cost.
3. The user steering during play (orbit drag, wheel zoom): the climb and the keep-up never fight the hand; after a release or a wheel turn they start again softly from the view as it now is. Tests in Tasks 1 and 2.
4. The climb target appearing or growing while a tilt is already under way (a taller building right after a low one), and Pause in mid-climb: one continuous eased motion, ending at rest. Test in Task 1.
5. Keep-up moving the view forward into the ground or into a building: never below 0.3 m above the floor; a building then in the way is handled by the climb. Test in Task 2.

---

### Task 1: The climb (helper: Opus)

**Files:**
- Modify: `src/follow.js` (new constants and pure functions)
- Modify: `src/main.js` (follow block near `function followStep`, `followReset`, `followTick`, `followInfo`, the `follow:` test hook)
- Test: `test/smoke.cjs` (append)

**Interfaces:**
- Consumes (exists): `follow` state object, `followStep(dt)`, `followReset()`, `followTick(dt, played)`, `followMeasure()`, `followInfo()`, `evalCam(t).p` (world position of the shot camera at shot time `t`), `lastT()`, `views` (Map of object id to `{group}`; `group.userData.objId`), `state.objects[]` (`type`, `visible`), `edCam`, `edControls`, `D2R`.
- Produces in `src/follow.js`:
  - `export const CLIMB = { every: 0.1, ahead: [0.5, 1], ring: 0.25, step: 3, margin: 3, max: 85, time: 0.6, speed: 35, settleMax: 6 }` (seconds; seconds of shot time ahead; metres around the icon; degrees per search step; degrees of clearance added; steepest pitch in degrees below level; tilt smooth time in seconds; top tilt speed in degrees a second; longest a climb may go on after play stops). Comment each like `FOLLOW`.
  - `export function hiddenBy(blocked)`: `blocked` is 5 booleans, the middle line first; true when the middle is blocked and at least 3 of the 5 are.
  - `export function tiltStep(pitch, to, vel, dt, pull = 1)`: one eased step of the tilt, in degrees. Critically damped (the SmoothDamp form `springStep` uses) with smooth time `CLIMB.time`, speed capped at `CLIMB.speed`, the aim scaled by `pull` (`easeIn`), never past `to`, never negative. Returns `{ pitch, vel }`; at `to` with a speed under `FOLLOW.rest` it returns exactly `{ pitch: to, vel: 0 }`.
- Produces in `src/main.js`:
  - `follow.climbTo` (degrees, or null: no climb asked), `follow.tiltVel`, `follow.sightAcc` (the `dt` counted since the last sight check).
  - `followSight(eye, p)`: true when the icon at world point `p` is hidden from world point `eye` (5 rays: `p` and 4 points `CLIMB.ring` to the left, right, above and below it as seen from `eye`; each blocked when something is hit nearer than its end). What can hide it: the `group` of every visible object except `type:'person'` and `type:'mark'`. Not the camera icon, the sun, helpers or the floor.
  - Hook: `__shotref.follow.info()` also returns `pitch` (degrees below level, from `edControls.target - edCam.position`), `hidden` (a fresh `followSight` from the view to the icon now; false outside the editor view), `climbTo`, `tilt` (`follow.tiltVel`), `sightMs` (cost of the last check).

**Behaviour to build:**
- Every `CLIMB.every` seconds of counted `dt` (first check on the first step after a fresh start): is the icon hidden now, or will it be at `T + a` for `a` in `CLIMB.ahead` (clamped to `lastT()`)? For the look-ahead, the eye is the view's place moved by its present following speed for `a` seconds, and the icon is `evalCam(T + a).p`.
- If any is hidden: search pitches from the present one upwards in `CLIMB.step` steps to `CLIMB.max` for the lowest one where all of them are clear (the candidate eye is the view rotated around the icon, the same rotation for the look-ahead eyes). Found: `follow.climbTo = max(follow.climbTo, found + CLIMB.margin)`, capped at `CLIMB.max`. None clear (indoors, under a roof): leave `climbTo` as it is.
- Each step, when `climbTo` is above the present pitch: `tiltStep`, then rotate `edCam.position` and `edControls.target` rigidly around `evalCam(T).p` about the view's own right axis by the pitch change, `edCam.lookAt(edControls.target)`, `updateMatrixWorld`, `requestRender()`. The icon keeps its place in the picture and its distance. This counts as "the view moved" for `followStep`'s return value and for the settle.
- Fresh starts: `followReset()` clears `climbTo`, `tiltVel`, `sightAcc`; so does the release after `vpDown` (the user may have orbited). A loop (`T < follow.lastT`) keeps them. The tilt's `pull` is part 1's `easeIn(follow.ease)`.
- After play stops, a climb under way goes on to its end, eased, for at most `CLIMB.settleMax`; if it would run out of time, lower the aim so it still ends at rest, never cut it off in motion. Everything that cancels part 1's settle cancels it too.

- [ ] **Step 1: Write the failing checks** (append to `test/smoke.cjs`; build the scenes the way the existing `follow: ` checks do, with `type:'building'` 10 x 18 x 10 m, `type:'lamp'`, `type:'person'`)
  - `follow: a camera going behind a building is climbed over, starting before it is hidden`: the pitch first rises on a step where `info().hidden` is still false; by the end of the move `hidden` is false and stays false; pitch never above `CLIMB.max`.
  - `follow: the climb eases in and out and the icon keeps its place`: a still camera hidden behind a building at play start; between steps the tilt speed never changes by more than 15% of its peak; it never exceeds 35 degrees a second; it ends at exactly 0 with `hidden` false; `info().n` stays within 0.01 of its first value all the way; `edCam.zoom` and the distance from the view to the icon unchanged (within 1e-6).
  - `follow: along a row of buildings the view climbs once and never comes down`: the pitch never decreases during play, and is constant for the last second of the move.
  - `follow: a lamp post or a person in the way starts no climb`: `edCam.position` and `edControls.target` exactly equal before and after.
  - `follow: a camera under a roof starts no climb`: the camera inside a building: exactly equal positions.
  - `follow: a taller building right after a low one, one continuous climb`: no step change in tilt speed (15% of peak) across the second rise; pitch ends above the first target.
  - `follow: a pause in mid-climb lets it finish and rest` (real time, condition-based wait, no fixed sleep): after Pause the pitch still rises, then tilt speed is 0 and stays; the playhead and `history` length untouched.
  - `follow: the tick off, a held pointer and the top view start no climb`.
  - `follow: a fast camera behind a tall street (Street starter set) is found again`: load the `street` starter, view from outside the row, camera moving down the street at 12 m/s: `hidden` false within 3 s of the first hidden step, no step change in tilt speed, pitch at most `CLIMB.max`.
- [ ] **Step 2: Run them, see them fail**: `npm run build && node test/smoke.cjs --only "follow:"`. Expected: the new ones FAIL (no climb, `info().pitch` undefined), the 23 old ones PASS.
- [ ] **Step 3: Implement** `CLIMB`, `hiddenBy`, `tiltStep` in `src/follow.js`; `followSight`, the sight check with look-ahead, the search with its time budget, the tilt, the resets and the hook fields in `src/main.js`.
- [ ] **Step 4: Run** `npm run build && node test/smoke.cjs --only "follow:"`. Expected: every `follow: ` check PASS (32 or more).
- [ ] **Step 5: Do not commit.** Write the report file.

### Task 2: Keep up with a far camera, and the notes (helper: Sonnet)

**Files:**
- Modify: `src/follow.js` (`FOLLOW` gets `farIn`, `farOut`, `floor`)
- Modify: `src/main.js` (`followStep` depth axis, `followReset`, the wheel listener on `canvas`, hook)
- Modify: `CLAUDE.md` (the `src/follow.js` bullet and the Drawing sentence: add the climb and keep-up in the same terse style, 2 to 4 lines in all)
- Test: `test/smoke.cjs` (append)

**Interfaces:**
- Consumes: everything Task 1 produced; part 1's depth axis in `followStep`: `const back = m.flat ? 0 : axis(2, Math.max(0, F.nearIn - m.depth), near)` (positive = the view backs away).
- Produces:
  - `FOLLOW.farIn: 1.6`, `FOLLOW.farOut: 2.6` (multiples of the starting distance: past `farIn` the view starts to move forward, `farOut` is the firm limit), `FOLLOW.floor: 0.3` (metres: keep-up never takes the view lower than this above y = 0).
  - `follow.depth0`: the icon's depth in front of the view at the last fresh start, never less than `2 * FOLLOW.nearIn`; null until measured. Cleared by `followReset()`, by the release after `vpDown`, and by a wheel turn on the 3D view (the user chose a new distance). A loop keeps it.
  - Hook: `info()` also returns `depth0`.

**Behaviour to build:**
- On the depth axis the excess is now signed: closer than `nearIn` it is positive as before; further than `depth0 * farIn` it is negative (`-(depth - depth0 * farIn)`), with the band `depth0 * (farOut - farIn)` as its limit, through the same `axis()` (same spring, grip, ease, firm limit at full grip). The two zones never overlap because of the floor on `depth0`.
- The grip build-up condition and the jump rule in `followStep` get the matching far terms (a camera more than one band past the far firm limit at the start of a step with grip 1: grip and ease restart).
- If moving forward would put `edCam.position.y` under `FOLLOW.floor`, shorten the forward move so it stops there, and zero that axis' speed.
- The top view: unchanged (flat, no depth).

- [ ] **Step 1: Write the failing checks**
  - `follow: a camera driving away is kept up with, eased`: a 40 m move straight away from the view at 8 m/s; the depth never exceeds `depth0 * 2.6` (plus 1e-6) once the grip is full; between steps the forward speed never changes by more than 15% of its peak; the view comes to rest after the camera stops; pitch, `edCam.zoom` and the sideways place of the view unchanged.
  - `follow: a camera that stays within reach is left alone on the depth axis`: a move from `depth0` to `1.5 * depth0`: `edCam.position` exactly equal before and after.
  - `follow: a wheel zoom during play is respected`: mid-play, a real wheel event zooms the view out to more than `farOut` times the old distance: the view does not move forward in the next 2 s of steps; `info().depth0` is the new distance.
  - `follow: keeping up never takes the view under the floor`: a view low and looking down the move: `edCam.position.y >= 0.3` all the way.
  - `follow: a camera driving away behind a building is kept up with and climbed over`: both at once; ends with `hidden` false, at rest, no step change in either speed.
- [ ] **Step 2: Run, see them fail.** `npm run build && node test/smoke.cjs --only "follow:"`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the `follow:` checks and `node test/smoke.cjs --only "settings:"`. Expected: all PASS.
- [ ] **Step 5: Do not commit.** Write the report file.

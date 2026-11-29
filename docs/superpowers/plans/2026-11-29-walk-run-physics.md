# Walking and running that look right: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Walk and Run look like a person moving under their own weight: no jitter, planted feet, a real stance, swing and flight, and a steady pace on drawn paths.

**Architecture:** The walk and run pose functions become a procedural gait: foot paths and a hip curve per cycle phase, hip and knee angles solved by two-bone IK, returned as the same pose values as today so blending, pose changes, seats and the eyeline keep working. The cycle phase comes from `personMotion()` (distance over a stride that grows with speed). A new saved flag `opts.evenPace`, set by Draw walk path, makes a person cover each path segment at constant speed. Everything stays a pure function of the state and the time.

**Tech stack:** plain JS modules, three.js, esbuild single-file build, smoke checks in `test/smoke.cjs` (playwright-core, headless Edge).

**Spec:** `docs/superpowers/specs/2026-11-29-walk-run-physics-design.md` (read it first; its Targets table is binding).

**Working copy:** `C:\Users\USER\Desktop\My Software - Workspace\Shotref\.claude\worktrees\real-mount`. Never edit any other folder.

## Global constraints

- Read `CLAUDE.md` in the working copy first (People section, data flow, testing).
- **Do not commit, push, stash, switch branch or `git add`.** Earlier work is staged; leave yours unstaged.
- No window may open in front of the owner: headless browsers only (`test/smoke.cjs` and `test/visual.cjs` already are); never run `npm run test:desktop`, `npm run desktop` or anything that opens an app or browser window.
- Pure functions of the state and `t`: no value may be carried from one frame to the next. The same `t` twice gives the same pose, and posing times in any order gives the same poses.
- Only added fields in the project file (`opts.evenPace`). A project without the flag keeps where everybody is at every time, exactly. Starter sets, `samples/street-chase.shotref`, the demo and the tours are not edited.
- No new control, slider or setting in the interface.
- No new dependency, no new test framework. `test/smoke.cjs` LF only; new checks at the END, names starting `gait:` (Task 1) or `pace:` (Task 2). A check must not depend on machine speed, except the one cost check, which takes the best of three.
- While working: `npm run build`, then `node test/smoke.cjs --only "<part of a name>"`. Do not run the whole suite (the coordinator does, once, on the final code). `node_modules` is a link: no `npm install` / `npm ci`.
- The measuring script `.superpowers/sdd/2026-11-29-walk-run-physics/walk-measure.cjs` (headless; `node <script> <working copy>`) produced the "Today" numbers; extend it rather than starting over, and record "before" numbers for every "to be measured first" row before changing code.

## Review focus

1. Scrubbing backwards, jumping the playhead, thumbnails and motion-blur sub-frames: the pose at a time must not depend on what was posed before.
2. People who are not on a simple straight walk: a curved path, a path with a pause (two keys at one place), a very short path (under one stride), a path that ends past the shot's end, a person riding on something (`parent`), a scaled person, a child and a 2.0 m adult.
3. Blends: a pose change in the middle of a walk (Walk to Stand, Walk to Run, Walk to Sit on a chair), Walk on phone, an eyeline target while walking.
4. The point-of-view mount on a walker and on a runner: head never in the picture, bob and wobble targets hold.
5. Old projects: with no `opts.evenPace` every person's position at every time is unchanged to 1e-6 m.

---

### Task 1: the gait (Opus helper)

**Files:** modify `src/main.js` (`POSES.walk`, `POSES.run`, walking variants, `poseValues`, `personMotion`, `posePerson`'s body height, the mount's `headDelta` softening), `test/smoke.cjs`, `CLAUDE.md` (People section). A new pure, import-free module `src/gait.js` for the gait maths (foot paths, hip curve, two-bone IK, stride from speed) is expected; `src/main.js` keeps only the wiring.

**Produces:**
- `src/gait.js`: `strideFor(kind, speed, H)` (metres per full cycle; `kind` is `'walk'` or `'run'`), `gaitPose(kind, phase, speed, shape)` returning joint values in the existing pose format plus the body's height and offsets, all smooth in `phase` and `speed`.
- `personMotion(o, t)` additionally returns `phase` (radians, the gait cycle) for a moving person.
- Test hook `window.__shotref.gaitInfo(id)`: for the drawn person at the applied time, `{ phase, stride, speed, planted: { l: boolean, r: boolean } }`.

- [ ] **Step 1:** extend the measuring script: planted-foot drift (world position of a foot's heel and toe while it is planted, from the `soles` hook), flight share for the run, steps per second at 0.7 m/s, cost of 2000 `applyAll` calls on one walker. Record the "before" numbers in the report.
- [ ] **Step 2: failing checks** (end of `test/smoke.cjs`), one per row of the spec's Targets table that concerns the gait, with the table's numbers: `gait: a walk rises and falls 3 to 5 cm with no sudden change of vertical speed`; `gait: the planted foot stays where it landed`; `gait: joints move smoothly in a steady walk and a steady run`; `gait: starting and stopping do not snap`; `gait: a run leaves the ground between steps`; `gait: a slow walk takes shorter steps, not slow-motion ones`; `gait: the head rises and falls gently`; `gait: the same time always gives the same pose, in any order`; `gait: child, tall and scaled people keep their feet on the floor and planted`; `gait: a pose change in the middle of a walk blends smoothly` (Walk to Stand, Walk to Run, Walk on phone); `gait: posing a walker costs about what it did` (best of three, under 1.5 times the "before" cost measured in step 1, written into the check as a number with a comment saying where it came from).
- [ ] **Step 3:** see them fail for the right reason.
- [ ] **Step 4: implement** the gait as the spec describes. Tune against the table with the script, then render frame strips of a walk and a run from the side and from the front (headless, into `dist/gait/`) and look at them: weight on the planted leg, heel first, no knee popping or leg over-stretch, arms opposite the legs, the head steady.
- [ ] **Step 5:** retune or remove the mount's head softening so the two `real mount:` point-of-view checks (bob 1.5 to 4 cm; wobble under 1°, head turn in full, lens within 0.08 × height of the head, including the 4 m/s run case) hold on the new gait.
- [ ] **Step 6:** update existing checks whose numbers describe the old gait (for example `people: feet stay on the floor while walking...` and the stride check inside it); keep what each one proves. Then run and fix: `--only gait`, `--only "real mount"`, `--only people`, `--only person`, `--only pose`, `--only walk`, `--only seat`, `--only eyeline`, `--only chase`, `--only export`, `--only "motion blur"`, `--only starter`.
- [ ] **Step 7:** report: before and after for every table row, the curves and constants chosen and why, frame strip paths, checks changed and why, counts.

### Task 2: a steady pace on drawn paths (Opus helper)

**Files:** modify `src/main.js` (`finishPath`, `evalLocal` and what it needs, `personMotion` where the distance can now be read directly), `src/project.js` (keep `opts.evenPace` only when it is `true`), `test/smoke.cjs`, `CLAUDE.md`.

**Consumes:** Task 1's `personMotion().phase` and stride; do not change the gait.

- [ ] **Step 1: failing checks:** `pace: a drawn walk keeps the speed that was set` (6 points with corners at 1.4 m/s: middle 70% within 1.36 to 1.44 m/s; a run at 3.5 m/s within 3%); `pace: each path point is reached at its key time and the path keeps its shape` (within one frame; 1 mm against the same keys without the flag, compared as a curve); `pace: the walk eases in and out only at the two ends` (under 0.5 s each; no speed step over 0.05 m/s between samples in between); `pace: a project without the flag keeps everybody exactly where they were` (positions at 200 times equal to 1e-6 m before and after the flag code, using the starter sets and the sample); `pace: the flag is saved, survives open and undo, and a path drawn again keeps it`; `pace: moving a key in time or adding a pause keeps the walk smooth and on its points`.
- [ ] **Step 2:** see them fail. **Step 3:** implement: Draw walk path sets `opts.evenPace = true` on people only; for a flagged person, position within a segment follows the same curve by arc length (tables cached per edit), constant speed within the segment, a short ease at the very first and very last segment that still arrives on time; rotation and scale are sampled as today. **Step 4:** `--only pace`, `--only gait`, `--only path`, `--only "real mount"`, `--only people`, `--only chase`, `--only starter`, `--only undo`. **Step 5:** report with the speed profiles before and after.

### After the tasks (coordinator)

A review after each task, one whole-branch review, one fix wave, the full `npm run build && npm test` on the final code, `npm run visual`, clips of a walk and a run for Ali, `PROJECT.md`.

# Follow the camera during play: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While the shot plays, the editor view and the top view slide, with eased motion, so the camera icon never leaves the picture.

**Architecture:** A new import-free module `src/follow.js` holds the maths: where the icon is against a safe box, and one damped-spring step per screen axis. `src/main.js` owns a small state object, calls one `followTick(dt)` from `frame()`, and moves the view by adding the same world offset to the view camera and its orbit target (angle and zoom never change). Nothing touches `state`, undo or autosave.

**Tech Stack:** plain ES modules bundled by `build.mjs` (esbuild), three.js, smoke checks in `test/smoke.cjs` (playwright-core, headless Edge).

**Spec:** `docs/superpowers/specs/2026-11-27-follow-camera-design.md`

## Global Constraints

- Work only inside this working copy (`.claude/worktrees/follow-camera`). Do NOT commit, stage `node_modules`, switch branches or touch `PROJECT.md`. The orchestrator handles git.
- The app stays one offline HTML file: no new dependencies, no network, no `alert/confirm/prompt`, `localStorage` only through the existing `pref`/`setPref` helpers.
- Following never calls `changed()`, `pushHistory()`, `quietChange()` or writes `state`: no undo step, no unsaved mark, no autosave from it. Screen changes outside `changed()` call `requestRender()`.
- The view never turns or zooms by itself: the offset `edCam.position - edControls.target` and `topCam.zoom` are unchanged by following.
- While the icon is inside the inner box and the view is at rest, the view does not move at all (exactly equal positions).
- Every movement is eased: view speed starts from zero, changes gradually, ends at zero. No snap, except the firm outer limit (see Task 1) as a last resort.
- Follows while playing only (plus the short settle after play stops). Not while scrubbing, stepping frames, exporting, recording (`rec`), or while a pointer is held on the 3D view (`vpDown`).
- UI text: plain English, sentence case. The one new label is exactly `Follow the camera during play`.
- `test/smoke.cjs` uses LF line endings only. New checks are appended at the end, names start with `follow: `.
- Run `npm run build` before any check; run only matching checks while working (`node test/smoke.cjs --only "follow:"`). The orchestrator runs the full suite.

## Review Focus

1. Camera mounted on a moving object (no camera keys of its own): the view must follow the camera's world position. Test in Task 1.
2. Degenerate numbers: `dt` 0, a huge `dt`, the camera exactly at the view position, a zero-size view: no `NaN`/`Infinity` ever reaches `edCam.position`, `edControls.target`, `topCam.position`. Test in Task 1.
3. Switching view (editor, top, camera) or shot in mid-play: no stale speed carries over; the first frame in the new view starts from rest. Test in Task 2.
4. The left panel folding or the window resizing during play changes the picture's shape: the safe box is measured from the current work rectangle every tick (`viewRects`), never cached. Reviewer reads the code.
5. An export, the hands-on tour's practice stage, and hover previews must not be moved or slowed by following: `frame()` returns early while `exporting`; following never runs there. Reviewer reads the code.

---

### Task 1: The follow engine, editor view

**Files:**
- Create: `src/follow.js`
- Modify: `src/main.js` (import; `defaults` near line 106 add `followCam: true`; the module-level `let` comment block at the top; `frame()` near line 1950; the `window.__shotref` object near line 6569)
- Test: `test/smoke.cjs` (append checks; add `'followCam'` to `PREF_KEYS` near line 4509)

**Interfaces:**
- Consumes (existing in `main.js`): `edCam`, `edControls`, `evalCam(T).p` (camera world position), `viewRects(w, hh).work`, `vpEl`, `view`, `playing`, `rec`, `vpDown`, `dragActive`, `T`, `pref(key)`, `requestRender()`, `splitOn()`.
- Produces in `src/follow.js` (pure, no imports):

```js
export const FOLLOW = { inner: 0.55, outer: 0.9, soft: 0.35, stiff: 0.03, grip: 0.5, coast: 0.12, nearIn: 3, nearOut: 1, rest: 1e-4, settleMax: 3 };
/* how far past the inner limit, signed; 0 inside. x and the limits are in half-pictures (-1..1) */
export function excess(x, inner = FOLLOW.inner)            // -> number
/* one eased step for one axis. e: signed excess still to close; vel: view speed on this axis (units/s);
   u: 0..1 how deep in the band (|e| / (outer - inner), clamped); grip: 0..1. Returns { shift, vel } */
export function springStep(e, vel, u, grip, dt)            // -> { shift:number, vel:number }
```

- Produces in `src/main.js`: `followTick(dt)` (called from `frame()`), `followStep(dt)` (one step, no play gating), `followReset()`, and the test hook
  `window.__shotref.follow = { step: dt => followStep(dt), reset: followReset, info }` where `info()` returns
  `{ n: [nx, ny], depth, grip, vel: [vx, vy, vz], active }`: `n` = the icon's place in the work picture in half-pictures (+x right, +y up, 0 = centre); `depth` = metres in front of the editor view (`null` in the top view); `active` = true while playing-follow or settling.

**The maths (pins what tests cannot):**

- Editor view: put the camera position into `edCam` space (`v`), `depth = -v.z`, `d = max(depth, 0.5)`, `halfH = d * tan(fov/2)`, `halfW = halfH * aspect` (aspect from the current work rectangle), `n = [v.x / halfW, v.y / halfH]`.
- Three axes: screen x and y use `excess(n)` with band `outer - inner`; the depth axis uses excess `max(0, nearIn - depth)` with band `nearIn - nearOut` (metres).
- `springStep` is a critically damped spring ("SmoothDamp") whose time shortens as the icon goes deeper into the band:

```js
const st = FOLLOW.soft + (Math.max(FOLLOW.stiff, FOLLOW.soft * (1 - u) * (1 - u)) - FOLLOW.soft) * grip; // smooth time
const w = 2 / st, x = w * dt, k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
const temp = (vel - w * e) * dt;              // position error is -e
const newVel = (vel - w * temp) * k;
const shift = e - (e - temp) * k;             // how far the view moves this step, same sign as e when closing
```

  When `e === 0`, the spring is off and the leftover speed coasts to rest: `vel *= exp(-dt / FOLLOW.coast)`, `shift = vel * dt`; below `FOLLOW.rest` units/s set `vel = 0`, `shift = 0`.
- `grip` rises linearly from 0 to 1 over `FOLLOW.grip` seconds, counted only while the icon is inside the outer limit on every axis; it restarts from 0 on: play start, a pointer released from the 3D view, the playhead going backwards (loop), a view change. Speeds are zeroed on play start, pointer release and view change, kept on a loop.
- Firm outer limit: only when `grip === 1`. If after the spring step an axis is still beyond `outer` (or depth below `nearOut`), move the rest of the way to the limit in the same step and set that axis's `vel` to `(total shift) / dt`.
- Apply: view-space offset `(sx * halfW, sy * halfH, back)` turned by `edCam.quaternion`, added to both `edCam.position` and `edControls.target`. Skip the whole step if any number is not finite.
- `followTick(dt)` in `frame()`, right after the `if (playing) {…}` block and before `fly(dt)`: runs `followStep(dt)` when `pref('followCam')`, `view` is `editor` (Task 2 adds `top`), `!rec`, `!vpDown`, `!dragActive`, and (`playing` or settling). Settling starts when `playing` turns false and ends when all speeds are 0 and all excesses are under `FOLLOW.rest`, or after `settleMax` seconds, or when `T` changes, a pointer goes down on the view, or the view changes.

- [ ] **Step 1: Write the failing checks** (append to `test/smoke.cjs`; copy the page-setup pattern of the check at line 3400; set a move with `S.state.camera.keys = [...]`, `S.state.camera.feel = 'constant'`, `S.changed(true, true)`; put the view with `S.setEditCam([0, 9, 16], [0, 1, 0])`; drive with `S.setT(t); S.follow.step(1 / 60)` inside ONE `page.evaluate` loop so no real frame interleaves)

  1. `follow: a short move in the middle does not move the view`: camera 0,1.6,0 to 1.5,1.6,0 over 2 s, 120 steps. `editCamPos()` and `editTarget()` exactly equal before and after.
  2. `follow: a long fast move never leaves the picture, angle and zoom kept`: camera -5,1.6,0 to 55,1.6,0 over 5 s (12 m/s). After `reset()`, at every one of 300 steps `|n.x| <= 0.9 + 1e-6` and `|n.y| <= 0.9 + 1e-6`; the view moved more than 30 m in x; `editCamPos - editTarget` equals its start within 1e-6 on each axis.
  3. `follow: the view eases in, matches the camera, and eases out`: same view, camera 0,1.6,0 to 30,1.6,0 over 5 s (6 m/s). Per-step view movement `d[i]` (metres): the first non-zero `d` is at most 15 % of `max(d)`; `|d[i] - d[i-1]| <= 0.15 * max(d)` for all i; between t = 3 s and t = 4 s `d[i]` is within 10 % of the camera's own per-step movement (measured from `evalCam`, not assumed). Then hold `T` at 5 and step 240 more times: `d` never rises by more than 2 % of `max(d)`, the last `d < 1e-3`, final `|n.x| <= 0.56`, and `info().vel` is `[0, 0, 0]`.
  4. `follow: a camera outside the picture is brought in with a glide`: camera still at 60,1.6,0 (no keys), view as above (icon far right, `n.x > 2`). `reset()`, 90 steps: first step moves less than 10 % of the starting excess; `|d[i] - d[i-1]| <= 0.15 * max(d)`; `|n.x| <= 0.9` by step 75.
  5. `follow: a camera coming at the view makes it back away`: camera 0,5,-30 to 0,9,15.5 over 4 s with the view at 0,9,16 looking at 0,1,0. At every step `info().depth >= 1 - 1e-6`; the offset `editCamPos - editTarget` is unchanged.
  6. `follow: a camera riding on a car is followed`: add a car, key it 0,0,0 to 50,0,0 over 5 s, mount the camera on it (`S.setMount(id)`), no camera keys. 300 steps: `|n.x| <= 0.9 + 1e-6` throughout and the view moved more than 20 m.
  7. `follow: odd numbers never reach the view`: `follow.step(0)`, `follow.step(1e6)`, `setEditCam` exactly onto the camera position then `step(1/60)`: every component of `editCamPos()` and `editTarget()` is finite.
  8. `follow: real play follows, adds no undo step and no unsaved mark, then stays`: 30 m move over 2 s, `loop` off. Record `history.length` and `docInfo().dirty`; click `#bPlay`; wait until `playing` is false, then 3500 ms (longer than `settleMax`). The icon (`S.project(...evalCam(T).p)`) is inside the canvas rectangle; the view moved more than 10 m; history and dirty unchanged; `editCamPos()` equal across a further 500 ms.
  9. `follow: scrubbing and a held pointer do not move the view`: not playing, `setT` to 5 values with 100 ms waits: view unchanged. Then `page.mouse.move` onto the 3D view, `mouse.down()`, start play from the page (`S.follow` must not run while held: use `document.querySelector('#bPlay').click()` via evaluate), wait 600 ms: view unchanged; `mouse.up()`.

- [ ] **Step 2: Run them, see them fail**

Run: `npm run build && node test/smoke.cjs --only "follow:"`
Expected: 9 FAIL, each with "Cannot read properties of undefined (reading 'step')" or similar (the hook does not exist yet).

- [ ] **Step 3: Write `src/follow.js`** with `FOLLOW`, `excess`, `springStep` as specified above.

- [ ] **Step 4: Wire `src/main.js`**: import; `followCam: true` in `defaults`; `let follow = { vel: [0, 0, 0], grip: 0, lastT: 0, wasPlaying: false, wasHeld: false, settle: 0, settleT: 0, view: '' }` with a line in the top comment block; `followReset()`, `followStep(dt)`, `followTick(dt)`; the call in `frame()`; the `follow` hook; `requestRender()` whenever a step moved the view.

- [ ] **Step 5: Run the checks until they pass**

Run: `npm run build && node test/smoke.cjs --only "follow:"` then `node test/smoke.cjs --only "Settings"` and `node test/smoke.cjs --only "pref"`
Expected: all PASS, no console errors. If a threshold in Step 1 cannot be met, do not loosen it: report DONE_WITH_CONCERNS with the measured numbers.

- [ ] **Step 6: Do not commit.** Report the files changed.

---

### Task 2: Top view, split view, the preview corner, the Settings tick

**Files:**
- Modify: `src/follow.js`, `src/main.js` (`followStep`, Settings window near line 5807), `CLAUDE.md`
- Test: `test/smoke.cjs` (append)

**Interfaces:**
- Consumes from Task 1: `FOLLOW`, `excess(x, inner)`, `springStep(e, vel, u, grip, dt)`, `follow` state, `followStep(dt)`, `followReset()`, hook `__shotref.follow.{step, reset, info}`.
- Consumes (existing): `topCam`, `topControls`, `pipOn`, `pipRect(w, hh)`, `splitOn()`, `prefCheck(key, label)`, `setPrefUI(p, key, value)` in the test file.
- Produces in `src/follow.js`:

```js
export const CORNER = { hard: 0.06, soft: 0.25 };
/* the camera preview covers the bottom right corner: x > x0 and y < y1 (half-pictures, +y up).
   Returns the signed excess [ex, ey] that pushes the icon out of that corner by the nearer way
   (left or up), and u (0..1, depth into the soft zone). [0, 0] and u 0 when clear of it. */
export function cornerExcess(nx, ny, x0, y1)               // -> { ex:number, ey:number, u:number }
```

**What to build:**

- Top view: `n = [(cp.x - topCam.position.x) / halfW, (topCam.position.z - cp.z) / halfH]` with `halfH = 5.5 / topCam.zoom`, `halfW = halfH * aspect` (the same extents `draw()` uses). No depth axis. The offset `(sx * halfW, 0, -sy * halfH)` is added to `topCam.position` and `topControls.target`. `info().depth` is `null`.
- `followTick` also runs when `view === 'top'`. Split view needs no special case beyond the work rectangle (already used); the camera view never follows.
- Preview corner: only when `pipOn && !splitOn()` and the view is editor or top. `x0`, `y1` come from `pipRect(w, hh)` turned into half-pictures of the work rectangle. The soft zone starts `CORNER.hard + CORNER.soft` outside the preview's edge; the firm limit is `CORNER.hard` outside it. Its excess is added to the box excess per axis (same sign convention: positive x excess means the icon is too far right), `u` is the larger of the two; the firm limit applies as in Task 1.
- Settings window, Viewport section, right after `prefCheck('pipDefault', 'Camera preview')`: `prefCheck('followCam', 'Follow the camera during play')`. Unticking stops following at once (speeds zeroed, settle cancelled).
- `CLAUDE.md`: one Architecture bullet for `src/follow.js` and one sentence under "Drawing" on `followTick` (when it runs, that it never touches `state`, the `followCam` pref), in the file's existing style.

- [ ] **Step 1: Write the failing checks** (append; same driving pattern as Task 1)

  1. `follow: the top view follows and keeps its zoom`: `setView('top')`, camera -5,1.6,0 to 55,1.6,20 over 5 s. 300 steps after `reset()`: `|n.x|, |n.y| <= 0.9 + 1e-6`; `topTarget()` moved more than 25 m; zoom unchanged; `info().depth === null`.
  2. `follow: the icon never goes behind the camera preview`: editor view placed so the move runs through the bottom right corner (camera path chosen by projecting with `S.project`). At every step the icon's screen point is outside `#pipFrame`'s `getBoundingClientRect()`. With the preview switched off (`#bPip` click) the same move does go through that rectangle's area (proves the test bites).
  3. `follow: split view follows in the build half only`: `setPref('layout', 'split')` + reload or the Settings select, 300 steps of the 12 m/s move: the icon's screen x stays inside the left half; then `setView('camera')`: `follow.step(1/60)` moves nothing and `info().active` is false.
  4. `follow: a view switch in mid-move starts from rest`: 100 steps of the 12 m/s move in the editor (speed is non-zero), `setView('top')`: `info().vel` is `[0, 0, 0]` and `info().grip` is 0; back to `editor`: the same.
  5. `follow: the Settings tick switches it off`: `setPrefUI(p, 'followCam', false)`; real play of a 30 m move: `editCamPos()` unchanged; the label text is exactly `Follow the camera during play`; tick it again: real play moves the view.
  6. `follow: the shot loops and the view glides back`: `loop` on, 300 steps to the end, then `setT(0)` (playhead goes backwards): the next step moves less than 10 % of the excess, `info().grip` is 0, and within 90 steps `|n.x| <= 0.9`.

- [ ] **Step 2: Run them, see them fail**

Run: `npm run build && node test/smoke.cjs --only "follow:"`
Expected: Task 1's 9 PASS; the 6 new ones FAIL (top view does not move, icon under the preview, no Settings row, etc.).

- [ ] **Step 3: Implement** `cornerExcess`, the top-view branch, the corner wiring, the Settings row, the CLAUDE.md lines.

- [ ] **Step 4: Run the checks until they pass**

Run: `npm run build && node test/smoke.cjs --only "follow:"` then `node test/smoke.cjs --only "Settings"` and `node test/smoke.cjs --only "split"`
Expected: all PASS. Thresholds are not loosened; report measured numbers if one cannot be met.

- [ ] **Step 5: Do not commit.** Report the files changed.

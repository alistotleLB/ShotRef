# Still mode and the film strip: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A two-way `Video | Still` switch over the same project. In Still mode nothing about time is on screen; a **Take picture** button puts full copies of the set on a film strip; a frame can be looked at, gone back to, replaced, saved alone or all together.

**Architecture:** Three new optional top-level fields in `state` (`still`, `frames`, `fromFrame`), all handled like `meta`: never part of a take or frame copy. A frame's `snap` is the same text a take's copy is (`takeSceneJSON()`), read back through `takeState()`. Undo steps hold frame copies by reference in the existing `snapPool`. One helper, `withPic(frame, fn)`, puts a frame's scene in front of the export renderer for a moment (the way `renderStarterPic()` and Compare takes do) and everything that draws or describes a frame goes through it: small pictures, the large "looking" picture, Save picture, the zip, the contact sheet, the prompt. Still mode's UI is a class `still` on `#app` plus `isStill()` branches in the panel builders.

**Tech stack:** as today. Plain JS in `src/main.js`, `src/project.js`, `src/index.html` (CSS and markup), three.js, tests in `test/smoke.cjs`, `test/visual.cjs`, `test/desktop.cjs` (playwright-core). No new dependency, no new test framework.

**Spec:** `docs/superpowers/specs/2026-11-27-still-mode-design.md` (approved by Ali, 2026-11-27). Every helper reads it and `CLAUDE.md` first. The spec decides behaviour; this plan decides names, files and the split.

## Global constraints

- Design and behaviour only as the spec says. Do not improve anything else. **Starter sets, existing wording and the Video mode screen stay exactly as they are** (the only thing new on the Video screen is the switch).
- Simplicity is a requirement: Ali's first reaction was "It's a bit too complex and busy .. simplify it." When in doubt leave a control out and say so in the report.
- Switching modes may only hide and show. It never changes or deletes anything in the project besides `state.still`.
- One offline HTML file. No network, no `blob:` URLs (pictures are `data:` URLs or canvases), `localStorage` in try/catch, no `alert/confirm/prompt` (use `confirmBox()`), both environments and the Windows app keep working.
- Project files: only add fields. `normalizeProject()` stays the only loader. A file saved here must open in 1.8.0 and the other way round.
- Orange (`.primary`) is for the main button of a step: **Take picture** is orange; in the Export step the one main button is orange. Nothing else new is orange. The chosen segment of the switch uses the existing grey "chosen" look.
- UI text: plain English, sentence case, the exact wording given in this plan.
- Module-level names: `frames` is already a function in `main.js` (frame count of the timeline). New helpers use `pic…` names. Every new module-level `let` gets a line in the comment block at the top of `main.js`.
- Files stay LF (`tr -cd '\r' < file | wc -c` prints 0). New checks are appended at the end of `test/smoke.cjs`, names starting `still: `.
- Do not bump the version, push, merge, touch `main`, tags, `release/`, the main checkout or GitHub. Commit on this branch only, ending commit messages with `Co-Authored-By:` for the model that did the work.
- Testing per task: targeted checks while working (`npm run build && node test/smoke.cjs --only "still:"`), and the task is not done until the FINAL code has one clean full `npm run build && npm test` (about 15 minutes: run it in the background, output to a file in the scratchpad, wait for it; never report on a targeted re-run). `npm run test:desktop` only where the task says so; before and after it run `tasklist | grep -ci electron` and never kill an Electron process the task did not start (another session is releasing 1.8.0 on this machine).

## Review focus

The conditions most likely to bite a person using this, each pinned to a task's tests:

1. **An animated project with takes and shots used in Still mode** (pictures at different playhead times, go back, undo, switch back to Video): keys, takes, shots, lengths are byte-for-byte what they were. Tasks 1, 2, 4.
2. **Things that happen while looking at a frame**: undo, redo, the mode switch, deleting that frame, opening another project, the Delete key, an export. Nothing edits the hidden live set unseen and the overlay never sticks. Task 4.
3. **A frame whose photo or model the live set no longer uses**: its small picture, the large picture, the saved PNG and the zip show it; save, reopen and autosave keep the file. Tasks 1, 3, 5.
4. **Many pictures** (60 pictures of a 50-object scene): an undo step stays about one scene in size, autosave either writes or says plainly that it can't, the strip scrolls and the page stays responsive. Tasks 1, 3.
5. **Files crossing versions and damaged files**: `frames` that is not a list, entries that are not objects, duplicate ids, an unreadable `snap`, `still: "yes"`, `fromFrame` pointing nowhere; a take or frame copy written by 1.8.0 that carries `frames`, `still`, `fromFrame` inside it. Task 1.

## Files

- `src/project.js`: repair of `still`, `frames`, `fromFrame` in `normalizeProject()`; new step names in `describeChange()`.
- `src/main.js`: a new section `still mode and the film strip` placed right after the takes section; small edits in `snapshot()`, `parseStep()`, `restore()`, `loadScene()`, `takeSceneJSON()`, `usedAssetIds()`, `tickUI()`, `propsCamera()`, `propsObject()`, the sky panel, `propsExport()`, the key handler, `startTour()`, `window.__shotref`.
- `src/index.html`: the switch in `#top`, `#cbTake` and `#cbReplace` in `#camBar`, `#strip` in `#tl`, `#lookView` in `#vp`, CSS under `#app.still`.
- `test/smoke.cjs` (new checks at the end), `test/visual.cjs` (4 new screens), `test/desktop.cjs` (1 new check).
- `CLAUDE.md`: the new fields and functions, in the Architecture section (task 6).

## Shared names (every task uses exactly these)

State (all optional, absent on a project that never used them):

- `state.still`: `true` in Still mode, absent in Video mode.
- `state.frames`: `[{ id, snap, t }]`, absent when there are no pictures. `snap` is `takeSceneJSON()` text; `t` is the playhead time when it was taken.
- `state.fromFrame`: the id of the frame the live set was loaded from ("Live set · from picture 2"), absent otherwise.

Functions in `main.js`:

| Name | Task | What it does |
|---|---|---|
| `isStill()` | 1 | `state.still === true` |
| `setStill(on)` -> boolean | 1 | Switches the mode. Refused (returns false, red toast) while `exporting` ("Wait for the export to finish.") or `rec` ("Finish the recording first."). Stops playback, cancels path drawing, leaves looking. No undo step, no unsaved mark; calls `autosave()`. Toggles class `still` on `#app` through `syncMode()`. |
| `syncMode()` | 1 | Applies `isStill()` to the page (class on `#app`, the switch's pressed state). Called from `setStill` and `syncTopUI()`. |
| `pics()` | 1 | `state.frames \|\| []` |
| `picIndex(id)` | 1 | Position on the strip, -1 if gone |
| `picState(f)` | 1 | The frame's scene read through `takeState()`, with the live output settings (`PIC_OUTPUT`) written over its own; `null` when the copy can't be read |
| `PIC_OUTPUT` | 1 | `['size', 'style', 'exportGrid', 'guides', 'depthAuto', 'depthNear', 'depthFar']`: settings that are output choices, not part of a frame |
| `liveInPicture()` -> index or -1 | 1 | First frame whose content and time equal the live set's (comparison of content, see task 1) |
| `takePicture()` -> frame or null | 1 | Adds a frame at the end. Undo step. Clears `fromFrame`. Toast `Picture N taken` (ok). |
| `replacePicture(id)` | 1 | That frame's `snap` and `t` become the live set's. Undo step. Clears `fromFrame`. Toast `Picture N replaced` (ok). |
| `deletePicture(id)` | 1 | Undo step, asks nothing. Clears `fromFrame` if it was that frame. Toast `Picture N deleted. Ctrl+Z brings it back.` |
| `movePicture(id, toIndex)` | 1 | Reorder. Undo step. |
| `loadPicture(id)` -> boolean | 1 | Makes the frame's copy the live scene without asking: `loadScene(ns, id)`, `setTime(f.t)`, undo step, toast `Back to picture N's setup`. |
| `prepPic(f)` -> Promise<boolean> | 3 | Resolves once the photos and models that frame needs are decoded and parsed |
| `withPic(f, fn)` | 3 | Synchronous: shows the frame's scene to the export renderer, runs `fn()`, puts the live scene back. Returns `fn`'s result, or `null` when it can't run now. |
| `picThumb(f)` -> data URL or null | 3 | The cached small picture; `null` while it is not drawn yet |
| `renderStrip()` | 3 | Rebuilds `#strip` |
| `looking` (let), `lookAt(id)`, `stopLooking()` | 4 | The frame shown large, or null |
| `goBack(id)` | 4 | `loadPicture` with the three-button question first when the live set is in no picture |
| `stillPrompt(id)` | 5 | The written prompt for that frame, or for the live set when `id` is null |
| `savePicture(id)`, `saveAllPictures()`, `copyPicture()`, `makeStillSheet()` | 5 | Export step actions; `id` null means the live set |
| `picOnScreen()` | 5 | `looking` or null: the picture the Export step acts on |

Test hooks: `window.__shotref.still = { on, set, pics, take, replace, del, move, load, inPicture, thumb, thumbsLeft, look, looking, stopLooking, goBack, prompt, save, saveAll, sheet }`, each task adding the ones it builds.

Element ids: `#modeSeg` (`button[data-mode=video]`, `button[data-mode=still]`, `aria-pressed`); `#cbTake`, `#cbReplace`; `#strip` holding `#stripTake`, `#stripTiles` (tiles are `.ftile[data-id]` with `.num`, `img`, `button.more`), `#stripEmpty`, `#stripAll`; `#lookView` holding `#lookImg`, `#lookBar`, `#lookLabel`, `#lookBack`, `#lookSave`, `#lookLive`; Export step `#xsSave`, `#xsAll`, `#xsCopy`, `#xsSheet`, `#xsNote`, `#xsTake`.

---

### Task 1: the data (mode field, frames, undo sharing, used assets)

Model: Opus 5.5, high effort (touches `snapshot()`, `restore()`, `loadScene()`).

**Files:** `src/project.js`, `src/main.js`, `test/smoke.cjs`. No visible UI in this task except the class `still` on `#app`.

**Produces:** every Task 1 row of the table, and the hooks `on, set, pics, take, replace, del, move, load, inPicture`.

- [ ] **Step 1: write the failing checks** (all drive the page through `window.__shotref.still`):
  - `still: the mode is saved with the project and is never an undo step`: `set(true)` leaves `history.at` and `history.length` as they were and `docInfo().dirty` false on a clean project; `stateForSave().still === true`; after an edit and Ctrl+Z the mode is still Still; `set(false)` removes the field (`'still' in state` is false); a starter set or File > New opened from Still mode starts in Video mode; reloading the page in Still mode comes back in Still mode (autosave).
  - `still: switching modes changes nothing in the project besides the mode field`: on the `walktalk` starter with a second take and a second shot, `JSON.stringify` of `stateForSave()` without `still` is identical before `set(true)`, during, and after `set(false)`.
  - `still: the switch is refused during an export and during a recording`.
  - `still: take, replace, delete and reorder are undo steps and undo, redo return each exactly`: frames' ids, `snap` texts and `t` compared after each undo and redo; undo toast names (`describeChange`): `take picture`, `replace picture 2`, `delete picture`, `reorder pictures`, `go back to picture 2's setup`.
  - `still: an undo step holds picture copies by reference (60 pictures of a 50-object scene stay small)`: `history.bytes < 1.5 x` the live scene's JSON length; after undoing all 60 and a new edit, `snapPruned()` grows.
  - `still: loading a picture's setup keeps the strip, the takes, the project name and the mode; nothing moves`: every object's `evalObj` pose after `load(id)` equals the pose recorded when the picture was taken; `state.frames` unchanged; `state.fromFrame === id`.
  - `still: the live set is "in a picture" by content, not by an edit counter`: after `take()` `inPicture()` is that index; after an edit -1; after Ctrl+Z back to the index; after `load(id)` it is that frame's index (proves read-back and compare agree) on every starter set; changing `settings.size`, `style`, `guides` or the mode keeps it; `deletePicture` of that frame gives -1.
  - `still: in Still mode undo also returns the playhead a setup was loaded from`: animated project, picture at t=1, playhead to 3 in Video, Still, `load(id)` moves the playhead to 1, Ctrl+Z returns it to 3; in Video mode undo never moves the playhead (as today).
  - `still: switching takes and undo never change the strip's owner or the mode`: frames survive a take switch; a take copy never contains `frames`, `still` or `fromFrame`.
  - `still: save then open keeps every picture exactly` (ids, texts, times, order, `fromFrame`, mode).
  - `still: a photo or model only a picture uses is saved with the project and kept in the autosave`: take a picture with a location photo and an image object, remove both from the live set, save: the file's `assets` has both ids; reload the page: both are back in memory.
  - `still: damaged or foreign frame data is repaired on load`: via `__shotref.normalize`: `frames: 'x'` -> field dropped; entries that are not objects dropped; an entry whose `snap` is not text dropped; duplicate ids made unique; `snap: 'not json'` kept as written; `t` not a finite number -> 0; `still: 'yes'` -> field dropped; `fromFrame` naming no frame -> dropped; a file without any of the fields gains none of them.
  - `still: a take or picture copy written by 1.8.0 that carries frames inside is read without them`: a take `snap` whose JSON has `frames`, `still: true`, `fromFrame`: after switching to that take the live strip and mode are the project's own.
- [ ] **Step 2: run them, see them fail** (`node test/smoke.cjs --only "still:"`).
- [ ] **Step 3: `src/project.js`.** In `normalizeProject()`, after the takes block: repair `still`, `frames`, `fromFrame` only when present (rules in the last-but-one check). In `describeChange()`, before the takes comparison: pictures added -> `take picture`; removed -> `delete picture`; same ids in another order -> `reorder pictures`; same order and one `snap` or `t` differs -> `replace picture N`; `fromFrame` changed to an existing frame -> `go back to picture N's setup` (N is the 1-based position).
- [ ] **Step 4: `src/main.js`, the copies.** `takeSceneJSON()` also leaves out `frames`, `still`, `fromFrame`. `loadScene(ns, from = null)` carries the live `frames` and `still` over (deleting the field on `ns` when the live state has none) and sets or deletes `ns.fromFrame` from `from`; a take switch therefore clears `fromFrame`. `cleanTakes()` neighbours: `replaceProject()` needs no change beyond what `restore()` does, check it.
- [ ] **Step 5: `src/main.js`, undo.** `snapshot()` writes `frames` with `snap: snapRef(text)` (the regex in `pruneSnapPool()` already finds `"snap":"@n"` anywhere in a step), leaves `still` out, and in Still mode adds `_t: T`. `parseStep()` turns frame references back into text and drops a frame whose reference is gone (never a wrong one). `restore()` keeps the mode the screen has now (read `state.still` before replacing `state`), and when the step has `_t` and the mode is Still calls `setTime(_t)`; `_t` is never left on `state`. Check `enterPractice()`/`leavePractice()` and the rollback in `replaceProject()` still restore exactly, including the mode class (through `syncTopUI()` -> `syncMode()`).
- [ ] **Step 6: `src/main.js`, used assets.** `usedAssetIds(st)` also walks `st.frames` with `takeAssetIds()`; raise the `takeAssetCache` limit so 60 pictures do not empty it on every call (clear above 400 entries).
- [ ] **Step 7: the strip model.** The new section with `isStill`, `setStill`, `syncMode`, `pics`, `picIndex`, `PIC_OUTPUT`, `picState`, `liveInPicture`, `takePicture`, `replacePicture`, `deletePicture`, `movePicture`, `loadPicture`. Content comparison: a key per copy text, made by reading the text through `takeState()`, deleting the `PIC_OUTPUT` settings, and writing it out with object keys sorted; cached per text; the live key is cached per `editRev`. Two sets are the same picture when their keys are equal and their times differ by less than 1e-6. `takePicture`, `replacePicture`, `deletePicture`, `movePicture` end like `takeChanged()` (no settling, one history step); deleting the last picture deletes `state.frames`. All of them return without doing anything while `exporting` or `practicing`.
- [ ] **Step 8: targeted run green, then the full run** (background, about 15 minutes). **Step 9: commit** `still mode: the data (mode field, frames, undo by reference, used assets)`.

### Task 2: the Video | Still switch and what Still mode hides

Model: Sonnet 5.5, high effort.

**Files:** `src/index.html`, `src/main.js`, `test/smoke.cjs`.

**Consumes:** `isStill()`, `setStill()`, `syncMode()` from task 1.

- [ ] **Step 1: failing checks.**
  - `still: the Video | Still switch is in the top bar, shows the mode, and fits at 1100 px`: `#modeSeg` visible in both modes at 1440 x 900 and 1100 x 700, on the web and with `#bFile` hidden as on the Windows app; no element of `#top` overlaps another and none is cut off (compare `getBoundingClientRect()` of `.topL`'s children, `#stepSeg`, `#modeSeg`, `#bMenu`); clicking a segment switches; `aria-pressed` follows.
  - `still: Still mode hides every time control and Video mode shows them again`: in Still, none of these is displayed (`offsetParent === null`): `#tlBar`, `#tlBody`, `#shotBar`, `#shotSide`, `#bTake`, `#cbStart`, `#cbEnd`, `#cbRec`; the camera panel's tabs read exactly `Shot`, `Lens`; with a person selected and with a prop selected the panel shows no path, key or animation control; the sky panel has no Drift row; the Lens tab has no Handheld. Back in Video each is displayed again and the camera tab returns to the one the pref names.
  - `still: no animation word is on screen in Still mode`: for the starter scene with nothing selected, a person, a prop, the camera (both tabs), the sun and the scene panel, `document.body.innerText` of the visible page (dialogs closed) matches none of `/\b(Key|Keys|Length|Loop|Play|Record|Tracks|Motion feel|Set start|Set end|Camera move|Walk path|Draw path|Drift|Handheld|fps|\d+(\.\d+)? s)\b/`. (The Export step is task 5's.)
  - `still: time shortcuts do nothing in Still mode`: Space does not start playback; K sets no key; Home, End and the frame-step keys leave `T` alone; Ctrl+Z, Delete, 1/2/3, C, T still work.
  - `still: an animated project switched to Still shows the playhead's moment and an edit lands as a key there`: `walktalk`, playhead 2 s, Still: the walker's pose equals `evalObj(o, 2)`; dragging it (through `writeObj`) adds a key at 2 and removes none; back in Video the timeline shows it.
- [ ] **Step 2: see them fail.**
- [ ] **Step 3: the switch.** In `#top .topR`, left of `#bMenu`: `<div class="seg" id="modeSeg" role="group" aria-label="Mode">` with two buttons, each a small drawn icon (a film camera for Video, a photo frame for Still; line art like the other icons, no emoji) and the word. Titles: `Video: blocking and camera moves over time`, `Still: single pictures, no timeline`. Wire to `setStill()`; `syncMode()` sets `.on` and `aria-pressed`.
- [ ] **Step 4: hide by CSS where an element is always wrong in Still** (`#app.still #tlBar`, `#tlBody`, `#shotBar`, `#shotSide`, `#bTake`, `#cbStart`, `#cbEnd`, `#cbRec`), and by `isStill()` in the builders where a panel is rebuilt: `propsCamera()` (tabs Shot and Lens; a saved `move` tab reads as Shot without changing the pref; no Handheld), `propsObject()` and the right-click and selection-toolbar items (path drawing and controls whose only job is change over time: find them by reading the panel code; keep pose, sit, eyeline, which act at the playhead), the sky panel (no Drift), `propsScene()` if it names a length. The `#tl` footer keeps `#shotRow` with the View buttons; its height must not jump when the strip arrives in task 3 (reserve the strip's row: an empty `<div id="strip">` placeholder is fine).
- [ ] **Step 5: the step pills' tooltips** in Still mode: `Frame the shot (2)`, `Pictures to save (3)`. The `#hud` pill shows no move word in Still mode.
- [ ] **Step 6: keys.** In the main key handler, the time keys (play, key, remove key, start, end, previous and next key, frame steps, loop) return early when `isStill()`.
- [ ] **Step 7: look at it.** `npm run visual` and read every picture: the 13 existing screens must be unchanged except for the switch in the top bar. Then screenshot Still mode at 1440 x 900 and 1100 x 700 by hand and check it against the anti-goals in the spec.
- [ ] **Step 8: targeted green, full run, commit** `still mode: the Video | Still switch and what Still hides`.

### Task 3: drawing a frame, the film strip, Take picture

Model: Opus 5.5, high effort.

**Files:** `src/main.js`, `src/index.html`, `test/smoke.cjs`.

**Consumes:** task 1's model. **Produces:** `prepPic`, `withPic`, `picThumb`, `renderStrip`, hooks `thumb`, `thumbsLeft`.

- [ ] **Step 1: failing checks.**
  - `still: Take picture sits above the picture when a pane shows the camera, else at the left end of the strip, never both`: camera view, split view, editor view, top view, at 1440 x 900 and 1100 x 700; exactly one of `#cbTake`, `#stripTake` is visible in Still mode and neither in Video mode; both carry `.primary` and no other element this task adds does.
  - `still: taking a picture adds a numbered tile with its small picture, highlighted for a moment, and says "Picture 3 taken"`: tile count, `.num` texts `1 2 3`, the new tile has class `new` and loses it within 2 s, the toast is the ok kind, the tile's `img.src` starts with `data:image/` within 3 s and no `blob:` URL exists in the page; passes on `app.html` (the strict policy).
  - `still: an empty strip says "Pictures you take appear here." and nothing else`.
  - `still: small pictures show their own frame, not the live set`: two pictures with the person's shirt red then blue; the two `img` data differ and each one's centre pixel is its own colour (draw the `img` to a canvas); changing the live set afterwards changes neither; changing the render style redraws both.
  - `still: a picture's small picture shows a photo and a model only that picture uses`: location photo plus a `.glb` fixture taken, then both removed from the live set and the page reloaded: the thumbnail still differs from one of the same set without them, and `__shotref.urlCacheIds()`/the live scene are as before.
  - `still: drawing small pictures never touches the live scene, undo or autosave`: `history.at/length`, `docInfo().dirty`, `rebuilds`, the autosave text and every live object's pose are the same before and after 8 thumbnails are drawn.
  - `still: twenty pictures scroll sideways and the page stays responsive`: `#stripTiles.scrollWidth > clientWidth`, the newest tile is scrolled into view, at most 2 thumbnails are drawn per animation frame (`thumbsLeft()` falls by no more than 2 between two frames).
  - `still: dragging a tile reorders the strip (an undo step); the tile's menu and right-click give Go back to this setup, Save picture, Delete`: real mouse drag; menu item texts exact; Delete works and asks nothing. (The other two items call `goBack` and `savePicture` when tasks 4 and 5 exist; until then they are present and call `loadPicture` and a no-op that toasts nothing.)
  - `still: a picture whose copy can't be read shows as unavailable and can only be deleted`.
- [ ] **Step 2: see them fail.**
- [ ] **Step 3: `prepPic(f)` and `withPic(f, fn)`.** Model: `renderStarterPic()` (hide the live views, swap `state`, `syncScene(false)`, `applyEnv()`, run, dispose, put everything back, `applyAll(T)`), plus what Compare takes does for photos and models. Contract:
  - `withPic` never yields while the frame's scene is in place, so input can never land on it. It sets `swapping` for its duration, returns `null` while `exporting` (unless called from inside `whileLocked`), `cmpBusy`, `practicing` or another swap is running, and leaves `state`, `views`, `T`, the selection, `editRev`-driven caches, the plate texture of the live scene, undo and autosave exactly as they were (on an exception too).
  - Photos and models load asynchronously today (`ensurePlate()`, `loadModel()`, `v.pending`). `prepPic(f)` does that work ahead, outside the swap, into caches keyed by asset id, so that inside the swap the photo and every model are attached synchronously. The live scene's own plate texture and models must not be disposed or reloaded by this.
  - `fn` typically calls `renderExportFrame(r, f.t, w, h)` and reads the canvas; the frame is drawn at its own time with the live output settings (`picState`).
- [ ] **Step 4: thumbnails.** `picThumb(f)`: cache by copy text + time + style + a counter that rises when assets finish loading; JPEG `data:` URL 240 px wide in the frame's own aspect; a queue drawn at most 2 per animation frame, paused while playing, exporting, dragging or a pointer is down in the 3D view; a thumbnail that failed leaves the plain numbered block.
- [ ] **Step 5: the strip.** `#strip` in `#tl`, shown only under `#app.still`: `#stripTake` (orange, only while no pane shows the camera), `#stripTiles` (horizontal scroll), `#stripEmpty` (`Pictures you take appear here.`). `#stripAll` belongs to task 5. Tiles are buttons: number, picture, a small `more` button that comes forward on hover and focus. Reorder by pointer drag along the strip (a drag under 5 px is a click); `renderStrip()` runs from the same place the outliner and timeline rebuild (`uiDirty`). Clicking a tile calls `lookAt(id)` once task 4 exists; until then it does nothing.
- [ ] **Step 6: the camera bar.** `#cbTake` first in `#camBar` (title `Keep this setup as a picture on the film strip`), visible only in Still mode; `tickUI()` decides `#cbTake` versus `#stripTake` with the same test the move card uses (`view === 'camera' || splitOn()`). In Still mode `#cbCopy` reads `Copy picture`.
- [ ] **Step 7: look at it** (camera view, editor view, split view, 1100 x 700; 0, 4 and 20 pictures). **Step 8: targeted green, full run, commit** `still mode: drawing a frame, the film strip, Take picture`.

### Task 4: looking at a frame, going back to its setup, Replace

Model: Opus 5.5, high effort.

**Files:** `src/main.js`, `src/index.html`, `test/smoke.cjs`.

**Consumes:** tasks 1 and 3. **Produces:** `looking`, `lookAt`, `stopLooking`, `goBack`, hooks `look`, `looking`, `stopLooking`, `goBack`.

- [ ] **Step 1: failing checks.**
  - `still: clicking a tile shows that picture large with "Looking at picture 2" and three buttons; the live set does not change`: `#lookView` visible, `#lookLabel` text exact, buttons `Go back to this setup`, `Save picture`, `Back to live set`; `#lookImg` is a `data:` picture of that frame (colour check as in task 3); live state JSON identical before, during and after; Esc and `#lookLive` both leave; Left and Right move to the neighbours and stop at the ends.
  - `still: while looking, nothing edits the hidden live set`: the left panel and the right panel (unless it is the Export step) are `inert` and dimmed; Delete, arrow nudges, W/E/R, Ctrl+D, Ctrl+V and a click where the 3D view is change nothing; Ctrl+Z works and leaves looking.
  - `still: looking ends cleanly when its picture or the project goes away`: delete that picture, undo past its taking, switch to Video, open a starter set: each time `#lookView` is hidden, `looking()` is null and no panel stays inert.
  - `still: going back with nothing untaken asks nothing`: live set is in a picture -> `goBack(other)` loads at once.
  - `still: going back with an untaken set asks, and each of the three answers does what it says`: dialog title `You changed the set since your last picture.`, buttons `Cancel`, `Don't keep it`, `Take picture first`. Cancel: nothing changed, still looking if it was. Don't keep it: the frame's setup is live, strip unchanged, Ctrl+Z returns the untaken set exactly. Take picture first: strip one longer and its last frame equals the set that was live, then the frame's setup is live; Ctrl+Z once returns the previous set with the new picture still on the strip.
  - `still: after going back the label reads "Live set · from picture 2" and Replace picture 2 sits beside Take picture`: `#cbReplace` text exact and not `.primary`; pressing it swaps that frame's copy for the live set and the button goes; Take picture adds a new frame and the button goes; loading another setup renames it; deleting picture 2 removes it; undoing the go-back removes it and redo brings it back; the label follows a reorder (`from picture 3`).
  - `still: undo and redo through take, go back, edit, replace, delete, reorder return every state exactly` (a 12-step script, state JSON compared at each step both ways).
  - `still: an animated project used in Still and switched back is unchanged`: `walktalk` with a second take and shot: pictures at two playhead times, go back to the first, Don't keep, undo, switch to Video: keys, takes, shots and `settings` equal the original except the strip.
- [ ] **Step 2: see them fail.**
- [ ] **Step 3: looking.** `#lookView` covers `#vp` (all of it, both halves in split view): dark ground, `#lookImg` fitted whole, `#lookBar` at the top with `#lookLabel` and the three buttons (none orange). The picture is drawn with `withPic` at the size it is shown (device pixels, long side at most 1920) after `prepPic`; it is redrawn when the window size, the style or the frame changes; while it is being prepared the tile's small picture stands in. `looking` is UI state: not saved, not in undo. The looked-at tile carries the grey chosen look (`.on`).
- [ ] **Step 4: guards.** While `looking`: `#left` and `#right` get `inert` and class `dim` (the right panel is left live when `selected === 'export'`); the key handler lets through only Esc, Left, Right, Ctrl+Z, Ctrl+Y, Ctrl+S, Ctrl+C and the keys 1, 2, 3; Build, Frame, the View buttons, the split button, the mode switch, undo, redo, `replaceProject()`, `startTour()` and `deletePicture()` of that frame call `stopLooking()` first; the Export step keeps it, and so does the page lock of Save all and the contact sheet (looking is still on when they finish).
- [ ] **Step 5: `goBack(id)`.** Unreadable copy: red toast `That picture's setup couldn't be opened.` If `liveInPicture() >= 0`: `loadPicture(id)`. Else `confirmBox('You changed the set since your last picture.', 'Going back to picture N replaces the set on stage.', takeThenLoad, 'Take picture first', { label: "Don't keep it", cb: load })`. `takePicture()` and `loadPicture()` are separate undo steps. After loading, looking ends.
- [ ] **Step 6: the live label and Replace.** In Still mode the `#hud` pill's first part reads `Live set`, or `Live set · from picture N` when `state.fromFrame` names a frame. `#cbReplace` (`Replace picture N`, title `Put this setup in place of picture N`) shows beside `#cbTake` (and beside `#stripTake` when that is the one showing) exactly while `state.fromFrame` names a frame.
- [ ] **Step 7: wire the tile click and the tile menu's Go back to this setup** to `lookAt` and `goBack`. **Step 8: look at it; targeted green, full run, commit** `still mode: looking at a frame, going back to its setup, Replace`.

### Task 5: the Export step in Still mode

Model: Sonnet 5.5, high effort.

**Files:** `src/main.js`, `src/index.html`, `test/smoke.cjs`, `test/desktop.cjs`.

**Consumes:** `withPic`, `prepPic`, `looking`, `liveInPicture`, `takePicture`. **Produces:** `stillPrompt`, `savePicture`, `saveAllPictures`, `copyPicture`, `makeStillSheet`, `picOnScreen`, hooks `prompt, save, saveAll, sheet`.

- [ ] **Step 1: failing checks.**
  - `still: the Export step shows only picture actions`: in Still mode `#xoVideo`, `#xoOptions`, `#xoPack`, `#xoPng`, `#xoAll` are not in the page; no text matching `/video|fps|\d s\b|Frame pack|Every shot/i` in `#props`; `#xoSummary` and `Change` are there; in Video mode the panel is exactly as before (compare `#props.innerText` with the text recorded before any Still switch).
  - `still: with 0 or 1 picture Save picture is the main button; with 2 or more Save all pictures (zip) is, and appears`: `.primary` count in `#props` is exactly 1 in each case; `#xsSheet` and `#stripAll` appear with 2 or more.
  - `still: Save picture, Copy picture and the prompt act on the picture on screen`: live set -> PNG of the live set at the export size (decode the PNG's size, check the shirt colour); looking at picture 2 -> PNG of picture 2 while the live set differs; the prompt box changes with it.
  - `still: the Export step says when the live set is in no picture, with a Take picture button`: `#xsNote` text `The set on stage is not in a picture yet.` shown only when the strip has a picture, the live set is in none and nothing is being looked at; `#xsTake` takes it and the line goes.
  - `still: Save all makes a zip of numbered PNGs in strip order plus one prompt file`: read the zip's file names from its central directory: `picture-01.png`, `picture-02.png`, `picture-03.png`, `prompts.txt`; each PNG is its own frame (colour check) at the current export size and style even if the frames were taken at another size; `prompts.txt` has `Picture 1`, `Picture 2`, `Picture 3` headings with one prompt each; a reorder changes the numbering; the page is locked while it runs and unlocked after, also when a frame fails.
  - `still: the contact sheet has every picture with its number and fits frames of different shapes`: two 16:9 pictures and one 9:16: the sheet opens in `#mSheet`, `sheetSave` saves a PNG, and in the 9:16 cell the picture is not stretched (bars left and right are the sheet's background colour).
  - `still: the still prompt has no move or duration words`: on `walktalk` (which has a camera move and walkers) at 2 s, `prompt(null)` matches none of `/\b(seconds?|slowly|quickly|constant speed|eas(e|ing)|then at|pushes|pulls|pans|tilts|tracks|dollies|trucks|orbits|handheld|static camera|the camera (moves|is static))\b/i` and none of `/\d\s?s\b/`; it still names the shot size, the lens, the people and the light, and ends with the aspect ratio. In Video mode `currentPrompt()` is unchanged for the same scene.
  - `test/desktop.cjs`: `still: File > Export… opens the Export step in Still mode, with no video window` (send the `export` menu command; `#mExport` stays hidden; `#xsSave` is visible).
- [ ] **Step 2: see them fail.**
- [ ] **Step 3: the prompt.** `writeStillPrompt(t)`: the first sentence, depth of field, the scene list, the photo line and the light line as in `writePrompt()` but evaluated at `t`; people and cars are described where they are at `t` with their pose at `t` (`poseAt`), no travel, no "then at"; no camera sentence; the last sentence is the aspect ratio alone. `stillPrompt(id)`: live set at `T`, or the frame through `withPic(f, () => writeStillPrompt(f.t))`. In Still mode the prompt box is written from the picture on screen; an edit stays until the picture on screen changes; `prompts.txt` always holds the written ones.
- [ ] **Step 4: the actions.** File names through `nameFrom()` (not `outName()`: shots are hidden): `picture` + style for the live set, `picture-02` + style for a frame, `pictures.zip`, `contact-sheet`. `savePicture(id)`, `copyPicture()` (same clipboard fallback as `copyFrame()`; toast `Picture copied (WxH, Style). Paste it anywhere with Ctrl+V.`), `saveAllPictures()` and `makeStillSheet()` under `whileLocked()` with `prepPic` for each frame first; a frame that can't be read is skipped and named in one red toast at the end. Ctrl+C and `#cbCopy` in Still mode call `copyPicture()`; `#lookSave` and the tile menu's Save picture call `savePicture(id)`.
- [ ] **Step 5: the panel.** `propsExport()` returns `propsExportStill(p)` in Still mode: the `Export` section (summary line and Change, without the fps and length line; while looking the Aspect row is disabled, because aspect belongs to the frame), then `#xsNote` + `#xsTake` when due, then one section `Pictures` with `#xsSave`, `#xsAll`, `#xsCopy`, `#xsSheet` in an `expgrid`, then the prompt section with the note `Written from the picture: framing, lens, who is where, and the light. Edit it freely; your edits stay until the picture changes.` `#stripAll` (`Save all`, at the right end of the strip, 2 or more pictures, not orange) calls `saveAllPictures()`.
- [ ] **Step 6: look at it. Step 7: targeted green; `npm run test:desktop` (Electron count before and after); full run; commit** `still mode: the Export step (Save picture, Save all, contact sheet, still prompt)`.

### Task 6: the tour, fixed screenshots, CLAUDE.md

Model: Sonnet 5.5, medium effort.

**Files:** `src/main.js`, `test/smoke.cjs`, `test/visual.cjs`, `CLAUDE.md`.

- [ ] **Step 1: failing checks.** `still: the quick tour started in Still mode runs on the Video screen and returns to Still when it ends` (finished, ended with Esc; not returned when the tour ended because another project was opened); `still: the practice stage is always the Video screen and the real project's mode and strip come back exactly` (hands-on tour turned on with `__shotref.setHandsTour(true)`); `still: the page under the claude.ai policy takes, looks at and saves a picture with no blocked request` (`app.html`, no console error).
- [ ] **Step 2: `startTour()`**: remember `isStill()`, `setStill(false)`, and on the tour's end with any reason but `external` set it back.
- [ ] **Step 3: `test/visual.cjs`**: four screens, built through `__shotref.still`: `14-still-empty` (Still mode, camera view, empty strip), `15-still-strip` (four pictures with visibly different setups, all thumbnails drawn), `16-still-looking` (looking at picture 2), `17-still-narrow` (1100 x 700, four pictures, camera view). Wait for `thumbsLeft() === 0` before each picture.
- [ ] **Step 4: `CLAUDE.md`**: Architecture gets `state.still`, `state.frames`, `state.fromFrame`, `withPic`/`prepPic`, the strip, looking, the Still Export panel, and the rule "mode switch only hides and shows"; the test count line is updated with the real number.
- [ ] **Step 5: `npm run visual`, read all 17 pictures; full run; `npm run test:desktop`; commit** `still mode: tour, fixed screenshots, CLAUDE.md`.

### Task 7 (extra, separate from Still mode): select several keys on the timeline and delete them together

Added 2026-11-27 on Ali's word ("how can I delete multiple keyframes at once?", then "Add it."). Done LAST, after the Still mode tasks, their reviews and the whole-branch review, in its own commits, so it can be dropped without touching Still mode. Video mode only.

Model: Sonnet 5.5, high effort. Review: Opus 5.5.

**Files:** `src/main.js` (`renderTimeline()`, `keyDrag()`, `scrubOn()`, `removeKey()`, the main key handler), `src/index.html` (CSS for `.dia.ksel` and `#keyBox`), `src/project.js` (`describeChange()`), `test/smoke.cjs`, `test/visual.cjs`.

**Produces:** `keySel` (module-level `let`, a list of `{ id, t }` where `id` is an object id or `'camera'`; interface state, never saved, never in an undo step), `keySelHas(id, t)`, `toggleKeySel(id, t)`, `clearKeySel()`, `removeSelectedKeys()`; hook `window.__shotref.keySel()` returning the list.

Decisions:

- **Shift is the key-selection modifier.** Shift-click a diamond adds it to or removes it from the selection (no retime drag starts). Shift-drag on empty track space draws a box (`#keyBox`) and selects every diamond it touches, across rows and the camera row, added to what is already selected. Without Shift everything is as today: a plain click or drag on a lane moves the playhead and scrubs, a plain drag on a diamond retimes it, a right-click on an unselected diamond deletes that one key.
- A plain click on empty track space (the lane press that moves the playhead) and Esc clear the key selection. So do: a retime drag of any key, undo, redo, a take or shot switch, a length change, opening a project, entering practice, and switching to Still mode. A selected key that no longer exists (compare by holder id and time within 1e-6) is dropped whenever the timeline is rebuilt.
- Delete and Backspace: while `keySel` is not empty they remove the selected keys and do nothing else (the selected item is NOT deleted by that press). With no key selected they do what they do today. In Still mode the selection is always empty, and `removeSelectedKeys()` also returns at once when `isStill()`.
- Right-click on a selected diamond opens the usual menu (`showMenu`) with one item: `Delete 3 keys` (the real count; `Delete 1 key` for one).
- Removal: one `changed(true, true)` for all of it, so one undo step. Per holder the rule is the existing one in `removeKey()`: record the pose at the playhead before removing, and if no key is left, that pose becomes the base. Extract that rule into one helper used by both `removeKey()` and `removeSelectedKeys()`; do not write it twice. Toast, ok kind: `3 keys removed` (`1 key removed` for one).
- `describeChange()`: when the total number of keys (all objects plus the camera) went down by 2 or more and no object was added or removed, the step is named `remove 3 keys`. A single removed key keeps today's name. Check the existing checks that assert undo names for Clear and Clear move and keep them passing; if one of them now reads `remove N keys`, report it instead of changing the check.
- Look: a selected diamond gets class `ksel`: a 2 px white outline with a 1 px dark gap (`outline: 2px solid #fff; outline-offset: 1px`), fill unchanged. White outline is not used for anything else on the timeline; the keyboard focus ring is on focusable elements only and diamonds are not focusable. Not orange, not the grey "chosen" ring. `#keyBox` uses the same look as the 3D view's box select (`#boxSel`). Check it at 1100 x 700.
- Left out on purpose: dragging several selected keys together to retime them. Pose tags (`.act`) are not part of the selection.

- [ ] **Step 1: failing checks** (names start `keys: `):
  - `keys: Shift-click adds a key to the selection and Shift-click again removes it; a plain click and a plain drag still retime and scrub as before` (two objects with keys plus camera keys; `keySel()` contents; the diamond has class `ksel`; a plain lane click moves the playhead and clears the selection; a plain diamond drag still retimes one key).
  - `keys: Shift-drag over the tracks selects the diamonds inside the box, across rows` (real mouse; keys outside the box stay unselected; the playhead does not move during a Shift-drag).
  - `keys: Delete removes the selected keys in one undo step and never the selected item` (an item is selected and has keys; after Delete the item is still there, the keys are gone, the toast reads `3 keys removed`, `history.length` grew by exactly 1, Ctrl+Z brings all three back and the undo toast says `Undo: remove 3 keys`; Backspace does the same).
  - `keys: removing every key of an item leaves it where it was at the playhead` (same pose as the existing single-key rule gives).
  - `keys: right-clicking a selected key offers "Delete 3 keys"; right-clicking an unselected key deletes just that one as before`.
  - `keys: Esc clears the key selection; so do undo, a take switch and a retime drag`.
  - `keys: with no key selected, Delete still deletes the selected item`.
  - `keys: a key selection never acts in Still mode` (select keys, switch to Still: `keySel()` is empty; Delete with an item selected deletes the item as usual and no hidden key is removed).
- [ ] **Step 2: see them fail. Step 3: implement. Step 4:** add screen `18-keys-selected` to `test/visual.cjs` (walktalk starter, tracks open, three keys selected, 1100 x 700) and look at it. **Step 5:** targeted green, the full run, `npm run test:desktop`, commit `timeline: select several keys and delete them together`.

## After the tasks (orchestrator)

1. Whole-branch review by Opus 5.5 (high effort) against the spec, the anti-goals and the review focus; one fix wave; re-review of the fixes.
2. Full `npm run build && npm test`, `npm run test:desktop`, `npm run visual`, the `visual-check` skill on the new screens.
3. By hand on the built page: Ali's four jobs, an animated project to Still and back, and a file with pictures opened in a 1.8.0 build and saved back.
4. Task 7 (extra), its own review, then the full runs again.
5. `PROJECT.md` and Ali's checklist (Task 7 under its own heading).

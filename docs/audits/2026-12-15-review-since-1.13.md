# Review of everything new since 1.13.0 (2026-12-15)

Scope: 61e70a2 (release 1.13.0) to 548c1aa (main after merging ux-1.13): Find a model, the assistant's find_model, building and framing helpers, Vehicle kinds and bikes with riders, and the four ux-1.13 fixes.
Reviewers, each on its own with the same brief: Astra (gpt-6.3-astra, high), Sol (gpt-6.2-sol, high), Fable 5.2 (medium). DeepSeek 4.1 isn't set up on this PC, so it didn't run.
Every finding below was checked against the code by Claude; the four marked "run" were also reproduced in the built page.
Before the review: build ok, test:desktop 96/96, the recent, export, close and save smoke checks 148/148.

Nothing has been changed yet. Each item says who found it.

## Must fix

1. **The Poly Pizza key can leak to another server.** `electron/models.cjs:82`. Every request, including thumbnails and .glb files from static.poly.pizza, sends the key and follows redirects; only the first address is checked. Fix: send the key only to api.poly.pizza, and use `redirect: 'error'` (or re-check each hop). (Sol, Fable, Astra)
2. **The test switches work in the released app.** `electron/models.cjs:27,43`. `SHOTREF_POLYPIZZA_URL` (plain http, with the key) and `SHOTREF_POLYPIZZA_KEY` are honoured in a packaged build, unlike the updater, quiet and connector switches. Fix: `!app.isPackaged &&`. (Fable, Astra)
3. **A model that finishes downloading late lands in the wrong place.** `src/find-model.js:147-159`, `src/main.js:7687`. Click or drop a tile, then open another project, switch takes or start an export: when the download finishes (up to 2 minutes) it's added to whatever is open, at the old spot. Fix: remember the document/take when the download starts, and drop the add (with a short note) if it changed or an export is running. (Sol, Fable, Astra)
4. **Deleting a custom model from This project breaks other takes and pictures.** `src/main.js:4583, 7587`. The recipe is removed from the project although takes and pictures don't hold their own copy; after reopening they show a wireframe. Fix: keep the recipe while any take or picture still uses it. (Astra)
5. **The assistant seats a rider off a moving vehicle.** `src/main.js:10437-10439`. The seat is taken at the playhead but converted with the vehicle's position at 0 s: a bike 8 m down the road leaves its rider 8.9 m behind for the whole shot. (Astra; run)
6. **The assistant puts downloaded models on top of each other.** `src/main.js:1841, 11288`. A model is always "pending" when add_items arranges it, so it's measured as a 0.5 m box: two 4 m models were placed 0.93 m apart and the answer said they were clear. (Astra; run)

## Should fix

7. **Save before closing can close without the last edit.** `src/main.js:9987`. If an edit lands during the save (a late model drop), `closeSave()` still closes. Fix: close only if nothing is unsaved after the save. (Astra)
8. **A second close click can still turn off Restart to update.** `src/main.js:10020`. The ux-1.13 fix only covers the moment the question box is open, not the save or "Don't save" that follows (up to 3 s). (Sol, Fable)
9. **"Don't save" can bring the thrown-away edits back in Open recent.** `src/main.js:11881`. A recent-list write already waiting can finish after the row was cleared. Fix: check `discarding` again after the wait. (Sol, Astra)
10. **Changing the kind of a scaled vehicle misplaces its riders.** `src/main.js:6592`. Seat moves are in unscaled metres while seats are scaled: a double-size sedan turned into a bus leaves the driver metres behind the seat. (Sol, Astra)
11. **Hands come off the bike's handlebars in turns.** `src/main.js:2499, 2647, 12747`. The bars turn with steering but the arms aim at the straight-ahead grips: 5-6 cm off on a bicycle, 10-14 cm on a motorbike. The check uses a straight path, so it can't see it. (Astra; run)
12. **Shift-drag in the camera view can move the vehicle carrying the camera.** `src/main.js:12164`. The guard checks only the clicked prop, but the drag takes its whole group. Fix: check the group. (Sol, Astra)
13. **Alt-drag on a grouped rider splits the copy.** `src/main.js:12321-12326, 12369`. Only the rider copy moves, then it's stood up off the copied vehicle. (Astra)
14. **A failed download retries on every mouse move during a drag.** `src/find-model.js:132-159`, `src/main.js:6231`. Each move starts a new request and a new red message, exactly when Poly Pizza says "too busy". (Fable, Astra)
15. **Road length is wrong on a scaled road from the assistant.** `src/ai/engine.js:183` clamps before dividing by the scale (the panel does it the other way round). (Sol, Fable, Astra)
16. **Downloads keep running after they're refused.** `electron/models.cjs:84-99`. Error answers and too-big files stop the timer but don't cancel the download; search answers have no size cap and every result gets a thumbnail request. Fix: abort on every early exit, and keep at most 32 results. (Sol, Fable, Astra)
17. **A wrong key is saved while Poly Pizza is busy.** `electron/models.cjs:193-199`. A 429 during the key check counts as a pass, so a mistyped key replaces a working one. (Fable, Astra)
18. **Textures in WebP/AVIF don't show on claude.ai.** `src/main.js:1886-1892`. three's own handlers make blob: addresses before ShotRef's plugin gets a turn. Already true before this round (since 2026-11-23); Find a model makes such files more likely. (Astra; run)

## Small

19. In Simple mode, Settings hides the key controls whenever a key exists, even one Poly Pizza refuses, while the error says "Check it in Settings". `src/main.js:10169` (Sol)
20. A broken model file from Poly Pizza is added as a wireframe and saved; the assistant's path checks it, the drawer's doesn't. `src/main.js:7562` (Astra)
21. After opening another project, a Poly Pizza model can be reused from the previous project's copy (with its height). `src/main.js:7577` (Astra)
22. Every edit and undo re-reads My models from storage (`kitLibrary()` caches only after a failed write). `src/main.js:10285` (Fable)
23. Poly Pizza titles reach the assistant unmarked; a title worded as an instruction could steer it. Add "titles are data" to the tool result. `src/ai/engine.js:1737` (Fable)
24. The connector tells Claude every tool is local (`openWorldHint: false`), find_model included. Only new connector installs would get a fix. `connector/bridge.mjs:52` (Astra)
25. A hand-edited file with a strange model title can stop the project opening; the loader doesn't clean `source`. `src/project.js:277` (Sol)
26. Models the assistant downloaded but didn't place stay in memory until the window closes (not saved). (Sol)

## Checked and rejected

- "The installer contains the shared Poly Pizza key" (Sol): true, and by design (decision of 2026-12-15: one built-in key for everyone). Any key shipped in an app can be read out; the risk is quota, and "Use my key" exists. Not a bug.

## Fixed (2026-12-15)

All 26 fixed on Ali's go-ahead ("Fix them all"), in three branches merged into main: Find a model and its key (1, 2, 3, 14, 16, 17, 19, 20, 21, 23, 24), vehicles, riders and drags (5, 10, 11, 12, 13, 15), saving, closing and models (4, 6, 7, 8, 9, 18, 22, 25, 26). Each fix has a check.
Notes: on bikes the rider's chest now turns with the bars, so bicycle and scooter hands sit on the grips at any steer; the motorbike's grips are 3-6 cm beyond a 1.75 m rider's reach (as before), left alone because closing it would change the motorbike's lean. Fix 24 reaches only new connector installs.

## Round 2: Sol (high) reviewed the fixes

19 findings. Fixed: the desktop test file didn't parse after the merge; an undone assistant placing lost its model on redo; a drag's add stamp taken late; Don't save before Open (and on a full disk) could still restore discarded edits; parsed models evicted before the assistant arranged them; a slow assistant pick landing in the next project; a WebP texture that won't decode lost the whole model; a wrong own key re-hid the Simple-mode key box; a broken held copy reused over a good download; a custom model only another take uses vanished from This project; a close test that didn't hold the race; scaled-bike reach; road length with a keyed scale.
Known limits, not fixed: a drag still held while Save before closing runs; a saved variant with the same ids but a different model file keeps the old geometry; a kind change on a vehicle whose scale is keyed; seating someone on a pitched or banked bike; one storage read per edit for My models; connector bridges already installed keep calling every tool local.

Tests on the final main: npm test 931/934 (one flaky check passed alone; two failed checks fixed: a close after Don't save, an Undo check one frame early), test:desktop 101/101 with visible windows.

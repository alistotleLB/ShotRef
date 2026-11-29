# Natural motion, and the car chase demo's place in the app

Approved by Ali on 2026-11-28 ("Yes, build both"), after the design was put to him in the conversation.

## Ali's words

- "the camera movement looks "too smooth" .. can we add a feature that allows a more natural camera movement, with microjitters, and extremely subtle movements that make the camera glide seem more natural?"
- "I want the sample to be presented to the first time user as a "Watch what you can do with Shotref!" .. I also want it to live in Gear > Car Chase Demo"
- "regarding merging, Im not sure, you choose the safer and more efficient route."

## Why

The chase is the first thing a new user sees. A flight that is mathematically perfect reads as computer-made; a real rig carries a faint tremor that grows with speed and a framing that never sits perfectly still. And a sample nobody can find shows nothing: it has to be offered on first launch and stay one click away.

## Part 1: Natural motion

### What exists

`state.camera.shake` (the Handheld slider, Lens tab, 0 to 2): three slow sine waves per axis (0.27, 0.5 and 1.2 Hz), the same size whatever the camera is doing. No fine tremor. It is applied in `prepRenderCam(t)` on top of the key pose and never written into keys.

### Approaches considered

1. **A second layer with its own slider, "Natural motion"** (picked). Handheld keeps its look; the two can be mixed (a gimbal glide: natural only; a shoulder camera: both).
2. Rebuild Handheld to include the tremor. One control, but every project that uses Handheld today would look different, and jitter without sway would be impossible.
3. Bake the jitter into the sample's keys. No feature for users, and hundreds of keys nobody could edit.

### What it is

A saved number per shot camera, `camera.natural`, 0 to 2, default 0. A file without it opens at 0 (unchanged picture); an older build ignores it.

Three ingredients, all a pure function of shot time, so a frame always looks the same and exports repeat:

- **Micro-jitter**: fast, tiny tremor, mostly in the aim. It has a small floor and grows with the camera's speed.
- **Load**: more of the same tremor while the camera accelerates, brakes or turns hard.
- **Drift**: a slow, uneven wander of the framing that does not repeat within a shot.

It is a layer on the picture only (camera view, exports, depth of field pass), like Handheld: keys, the camera path and every measured target read the clean pose; the camera icon in the editor and the "is the subject in frame" test of a move preview follow the picture, as they do with Handheld.

### Numbers (at slider value 1; everything scales linearly with the slider)

Noise: 1-D value noise on an integer lattice with quintic easing, range -1 to 1, a different seed per axis. No sines: nothing may repeat within a 60 s shot.

| Layer | Frequency | Yaw | Pitch | Roll | Sideways | Up-down |
|---|---|---|---|---|---|---|
| Drift | 0.35 Hz plus half as much at 0.9 Hz | 0.18° | 0.14° | 0.10° | 6 mm | 5 mm |
| Micro-jitter | 7 Hz plus half as much at 9 Hz | 0.11° x g | 0.10° x g | 0.06° x g | 1.5 mm x g | 1.5 mm x g |

`g = 0.25 + 0.75 x min(1, speed / 15) + 0.5 x min(1, accel / 8) + 0.35 x min(1, turn / 90)` with speed in m/s, accel in m/s², turn in degrees a second, all three taken from the clean camera in world space (so a camera riding a car feels the car's speed). The jitter stays at or under 9 Hz so it survives a 24 frames a second export.

Limits a test holds it to: at value 1 the layer never turns the camera more than 1.0° or moves it more than 2 cm; at 0 the camera is exactly the key pose.

Tuned on 2026-11-28 after measuring the first build on the chase (`node scripts/check-street-chase.cjs --natural`): with the first jitter numbers (0.045°, 0.040°, 0.030°) the picture moved about half a pixel a frame at value 1 on a 1920-wide frame, too faint to see. The jitter angles were raised about two and a half times, and the limit from 0.6° to 1.0°.

These numbers are a starting point. The look is tuned by rendering the chase, and Ali picks the strength that ships in the demo from three clips.

### Where it lives

Lens tab: a section "Steadiness" under Lens holding two sliders, Natural motion above Handheld (Handheld moves out of the Lens section into it). Note on the section: "Natural motion: the faint tremor and drift of a real camera rig. It grows as the camera moves faster. Handheld: the slow sway of a camera on the shoulder."

Prompt writer: with Natural motion above 0.05 and Handheld not on, the camera line gains ", with the slight natural float and tremor of a real camera". Handheld's words win when both are on.

## Part 2: The demo

### Approaches considered

1. **One first-run window with three buttons** (picked): the demo is the main offer, the tour sits beside it.
2. A demo window first, then the tour question. Two windows before the user sees the app.
3. Auto-play on first launch. Nobody asked for the scene to change under them, and it hides the app for 30 seconds.

### What it is

- **The sample travels in the page.** `build.mjs` passes `samples/street-chase.shotref` to the bundle (`__DEMO__`); the build fails with a plain message if the file is missing. Still one offline file, about 84 KB larger.
- **`openDemo({ firstRun })`** is the only entry. It loads the sample through `normalizeProject` like any file, as a new untitled document named "Car chase demo" (Save asks for a name; nothing is marked unsaved), then shows the camera view with the left panel folded and plays once from 0 s.
- **When it has played to the end** it stops on the last frame and says: "That was one 30-second shot. It's a normal project: press Play to watch it again, or go to Build and move anything." If the user stops it or touches anything first, nothing is said.
- **First-run window (`#mTour`)**: heading "Watch what you can do with ShotRef!". Buttons: **Watch the demo** (main), **Take the quick tour**, **Not now** (and Try it hands-on while that tour is switched on). Body, web: "A 30-second car chase, one shot with no cuts, made in ShotRef. Or take the one-minute tour of where everything is. Both stay under the gear button, top right." Desktop: the same with "The demo stays under the gear button, the tour in the Help menu." Watch the demo closes the window and opens the demo; the starter picker does not follow it. The other buttons, Esc and a click outside behave as before.
- **Gear menu**: "Car chase demo" on every platform, after Settings… and a divider. On the Windows app the gear menu therefore has three items.
- **With a scene open** (not first run): the same question starter sets ask. Desktop with unsaved work: `guardUnsaved`. Otherwise, with objects or a photo in the scene: "Replace the current scene?" / "Open the car chase demo. You can undo this with Ctrl+Z." / "Replace scene". Undo brings the old scene back (`replaceProject`).
- **During a tour or practice**: `endPracticeFirst` first, like every action that swaps the scene.

### Not in this change

A native Windows menu item, a starter-set card for the chase, auto-play, a loop.

## Part 3: Merging (Claude's ruling, Ali handed it over)

Nothing goes to main until both parts are built and Ali has OK'd them. Then the branch approved first goes into main as it is; the second takes main into its own branch, fits and runs the full tests there, and only then goes in. Trial merge with `claude/still-mode-build-2e08d7` on 2026-11-28: 6 small collisions (5 in `src/main.js`, 1 in `test/smoke.cjs`).

## Left to the builder

Names of helpers and hooks, where the cached camera speed lives, the exact place of the toast at the end of the demo, the wording of test names.

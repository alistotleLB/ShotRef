# ShotRef: notes for Claude Code

ShotRef is a "very dumbed-down Blender" for **blocking and camera moves only**. It makes reference animations for AI video generation (Kling, Runway, Veo, Higgsfield…). The owner is a TV producer and videographer, not a 3D artist. Keep the UI simple, plain-spoken and visual. When a feature sits between "powerful" and "easy", choose easy. Put power-user detail behind the **Advanced** mode switch (`simple` flag, the Advanced switch in the top bar, beside Video and Still): Simple keeps what about 80% of people need; Advanced only adds, never moves or swaps, and anything it can change shows in Simple while it is in use, with a way back (build it with `expert()`; docs/ARCHITECTURE.md, Panels, Simple and Advanced).

## Build and run

- `npm install` once (`npm ci` for a clean install that matches `package-lock.json` exactly), then `npm run build`. The output is `dist/ShotRef.html`, one self-contained file.
- `npm run build:debug` writes `dist/ShotRef.debug.html`: not minified, with readable names in errors. Use it when a stack trace is unreadable.
- The app must stay a **single HTML file** that works offline: no CDNs or fonts. The page makes two kinds of requests only: the web assistant to Anthropic (`src/ai/web-link.js`) and the hosted page's own `version.json`; the security policy at the top of `src/platform.js` refuses every other one, and any script added later.
- `build.mjs` puts `samples/street-chase.shotref` into the page as `__DEMO__` (a JSON value, about 84 KB) for the car chase demo; the build stops with a plain message if that file is missing or is not a project file.
- Check changes in Chrome or Edge.
- Desktop app (Windows, Electron, `electron/main.cjs` + `preload.cjs`, loads the same `dist/ShotRef.html`): `npm run desktop` builds the page and starts it; `npm run dist:win` writes `release/ShotRef-Setup-<ver>.exe` and `ShotRef-<ver>-portable.exe` (unsigned). If `electron` has no `dist` folder after `npm install`, run `node node_modules/electron/install.js`.
- **Desktop updates** (`electron/updater.cjs`, electron-updater, GitHub Releases of alistotleLB/ShotRef): main process only. Ship with the `release` skill. Only `electron-updater` and `@anthropic-ai/sdk` (the AI assistant, `electron/ai.cjs`) are runtime dependencies (`three` and `mp4-muxer` are devDependencies bundled into the page), so keep `files` in package.json free of a `node_modules` exclusion. Details: docs/ARCHITECTURE.md, Desktop app.
- **Connector** (`electron/connector.cjs`, `connector/bridge.mjs`, `src/ai/connector.js`): the Claude desktop app builds in ShotRef through an MCP bridge and a named pipe, on the person's own Claude plan (no API key). Off until the person turns it on. `npm run build` also writes `dist/connector/` (the bridge and `ShotRef.mcpb`), shipped beside the app. An installed bridge never updates, so the pipe's messages only gain fields, and the bridge only reads ShotRef's files and opens ShotRef through `explorer.exe`. Details: docs/ARCHITECTURE.md, Connector.
- **Find a model** (`electron/models.cjs`, `src/find-model.js`; desktop only): search Poly Pizza's free models and add one. The main process makes every request; the page stays offline. ShotRef's own Poly Pizza key is `electron/polypizza-key.txt`, **git-ignored, never committed** (the repo is public); a release build must have it. Details: docs/ARCHITECTURE.md, Find a model.
- **Find a model, Sketchfab** (`electron/sketchfab.cjs`): the drawer's second library. Each person signs in with their own Sketchfab account to download (OAuth with PKCE, no client secret: never add one). The redirect ports 47615 and 47616 are registered with Sketchfab; don't change them. Sketchfab's rules: show author, licence and source (`creditFine`), and never offer models tagged NoAI. A no-changes (ND) licence locks the model's colours (`paintLocked`). Details: docs/ARCHITECTURE.md, Find a model, Sketchfab.
- **Desktop message boxes:** never call `dialog.showMessageBox`; use `popup.show(parent, opts)` from `electron/popup.cjs` (ShotRef's own box, no alert sound). Tests stub `global.__shotrefPopup.show`. The native Save and Open file pickers stay.
- **Desktop differences:** the page hides `#bFile` (the Windows File and Help menus do that work) and user-facing "in this browser" goes through `whereSaved()` ("on this computer" on the desktop). Window memory, menus and What's new: docs/ARCHITECTURE.md, Desktop app.
- **mp4-muxer** is deprecated: it's superseded by Mediabunny upstream. It works and is bundled; don't upgrade or swap it without testing exports.

- **Web page** (https://alistotlelb.github.io/ShotRef/, branch `gh-pages`): the released `ShotRef.html`, put there by `npm run publish:web` (part of `publish:win`). Never push an unreleased build there.
- **One change, every version:** the page is the same code everywhere. Anything that needs the desktop's main process also gets a web version in `src/platform.js`, or a line in `WHERE` (`src/features.js`) saying why not; the checks "every version" fail until then. Code both sides need lives in `electron/ai-core.cjs` and `electron/notes.cjs` (no Electron, no Node).

## Testing

- `npm test` runs `test/smoke.cjs`: headless Edge or Chrome (playwright-core) against the built `dist/ShotRef.html`: about 1,450 checks. It also serves the page as `app.html` under a strict claude.ai-like content security policy.
- Checks run side by side, each in its own browser context (`--workers <n>` or `SHOTREF_WORKERS`; default half the processor cores, at most 4; `--workers 1` runs them one at a time, as before, about 28 minutes). Checks marked `{ serial: true }` run after the rest, one at a time. Mark a check serial when it measures speed, frame counts or timing, or fails only when the machine is busy; never loosen it to make it pass side by side.
- Every run writes the names of the checks that failed to `test/.last-failed.json` (not committed). `node test/smoke.cjs --failed` runs only those (a name that no longer matches a check, after a rename, is listed and the run is not a pass).
- **When to run what** (a full run costs Ali's PC about half an hour):
  - While working, run `npm run build` and only the checks that cover what you changed (`node test/smoke.cjs --only <name>`).
  - Run the full `npm run build && npm test` **once per round, at the end**: after the code, the reviews and their fixes are in, not after each fix. Don't start a full run while code is still changing; its result is out of date before it ends.
  - A fix after a passing full run (a review finding, a flaky check) re-runs only the checks that cover the fix. Run the full suite again only when the fix touches shared code (`src/main.js` beyond one feature, `src/project.js`, the build) or many areas.
  - A full run that fails: fix, then `node test/smoke.cjs --failed`, then the checks for whatever the fix touched. Don't repeat the full run for one or two failures.
  - Never run two full suites on the same machine at once (two threads, or a page and a desktop run): both slow down and timing checks fail. Ask first, or wait.
  - `npm run test:desktop` too when you touched `src/platform.js`, `electron/` or anything that differs on the desktop. Never finish with a failing test.
- An uncaught error in the page fails any check, in both suites, whatever the check asserts (`{ throws: 'why' }` allows it in smoke.cjs). An `--only` that matches no check is not a pass (exit code 2).
- `node test/smoke.cjs --only <part of a check name>` runs single checks. To add one, append a `check('what it proves', async ({ open }) => …)` at the end; the header of the file explains the helpers.
- Browser: `SHOTREF_BROWSER`, else the system Edge, else Chrome. The test file uses LF line endings only.
- `npm run visual` (`test/visual.cjs`, about 35 s, four at a time) saves 74 fixed screenshots of the built page to `dist/visual/`. After a visible change, look at them with the `visual-check` skill before calling it done.
- `node test/perf.cjs` prints performance numbers by hand. It isn't part of `npm test`.
- **Sample project** (`samples/street-chase.shotref`, a 30-second one-take car chase): never edit the file by hand. `node scripts/make-street-chase.mjs` works out the street, the cars and the camera flight and writes it; `node scripts/check-street-chase.cjs --bake` then opens it in the built page and saves it back the way the app writes it (items settled on the road and pavement; refused with `--set` or when the page has errors), and that is the file that ships. `node scripts/check-street-chase.cjs` measures it against its design targets (opens with no repairs, camera speed, acceleration, turning, clearances, framing, size); `--frames` saves a contact sheet to `dist/chase/` to look at; `--natural` prints how far Natural motion moves the picture, in pixels a frame; `--slow 6` measures playback with the processor slowed; `--video --name x --set '{"camera":{"natural":1}}'` exports a clip with a setting tried on top. Design: `docs/superpowers/specs/2026-11-27-street-chase-sample-design.md`.
- `npm run test:desktop` (`test/desktop.cjs`, playwright-core `_electron`, about 20 s) checks the Electron shell against the built page with stubbed native dialogs. Run `npm run build` first. Dirty apps ask before closing, so tests end them by killing the whole Electron process tree. After a run, `tasklist | grep -ci electron` should print 0.
- `test/desktop.cjs` opens real, visible ShotRef windows **behind all of Ali's windows, without taking focus** (`SHOTREF_TEST_BEHIND=1`, set by the test; Ali, 2026-12-16), so he can keep working. `electron/quiet.cjs` (ignored in a packaged build) shows each window see-through and inactive, sends it to the back with `~/.claude/bin/send-to-back.ps1`, then makes it opaque; occlusion tracking and background throttling are off so covered windows keep drawing; modal message boxes are unfocusable (they ignore `showInactive`). Any new raise or focus call in `electron/` goes through `quiet` (`quiet.show`, `quiet.focus`). To look at or click a test window, use the computer-use `app_*` tools, which work on covered windows. `SHOTREF_TEST_QUIET=1` set by hand hides the windows instead; it's optional.
- Ask the owner before adding another test framework.

## Where it runs: keep all of them working

1. **Offline file**, opened from disk in Chrome or Edge, and the same file **hosted** as the web page. `kind` is `web` for both; `platform.hosted` tells them apart (key storage, update check).
2. **Published artifact on claude.ai**, inside a sandboxed iframe with a strict content security policy:
   - **No `blob:` URLs** for images or fetch. Images use `data:` URLs or decode from bytes with `createImageBitmap`. See `decodeToCanvas()` and the GLB `embeddedTexturePlugin`. This rule caused a real bug before: location photos showed nothing on claude.ai.
   - **No network** of any kind.
   - **Downloads** go through `window.claude.use('downloads')` when it exists, otherwise a plain `<a download>`. Where claude.ai refuses it (`use()` gives `null`), nothing can be saved and the page says so: never report "Saved" there. See `saveFile()`, which hands over to `platform.saveBlob` in `src/platform.js`. The artifact declares the `downloads` capability.
   - **Clipboard image writes** may be refused. `copyFrame()` falls back to a dialog where the user right-clicks the image to copy it.
   - **`localStorage`** may throw. Always wrap it in try/catch.
   - **No `alert`, `confirm` or `prompt`.** Use the in-page modals (`confirmBox()`).

   To imitate this locally: run `npm run build`, copy `dist/ShotRef.html` to `sandbox/app.html`, run `python3 sandbox/serve.py sandbox`, and open http://127.0.0.1:8765/index.html.

## Architecture

**Before changing an area, read its section in `docs/ARCHITECTURE.md`** (the full notes: every field, rule and edge case). Keep that file up to date in the same commit. This section is the map and the rules that break things when missed.

Files:

- `src/main.js`: the app. The comment block at the top lists every shared module-level `let` and what changes it.
- `src/project.js`: pure. `normalizeProject(raw, defaults)` is the **only loader** for project files and autosaves (checks, repairs, fills in). `describeChange()` names an undo step. `FORMAT_VERSION` is 2.
- `src/platform.js`: where the app runs (`web`, `claude`, `desktop`) and the file and unsaved state: `platform.kind`, `setCurrent`, `setDirty`, `saveBlob`, `pickFile`.
- `src/templates.js` (the finished shots behind the box's Templates button; a new one is a row and a case), `src/kits.js` (custom model recipes), `src/features.js` (`hasFeature`: the one gate for the AI assistant, later Pro), `src/ai/` (the assistant: `tools.js`, `engine.js`, `agent.js`, `prompt.js`, `models.js` the model list; its requests go through `electron/ai-core.cjs`, driven by `electron/ai.cjs` on the desktop, where the page never sees the key, and by `src/ai/web-link.js` on the web), `src/web-updates.js` (the web page's update check), `src/assistant-ui.js` (its chat popup, desktop and web).
- `src/look.js` (Real look: its fields and prompt sentences, and what a shot keeps of its own), `src/shot-check.js` (the words of Check my shot: a new kind of finding in the scan needs its words there), `src/paint.js` (part colours of imported models), `src/trees.js` (the shapes of the pine, palm and bare tree), `src/animals.js` (the cat, dog and horse: their shapes and how they move), `src/keys.js` (keyframe maths), `src/campath.js` (the camera path tool's maths: stops, speeds and waits along a line; write camera keys with `putCamKey`), `src/gait.js` (walk and run), `src/board.js` (getting into and out of vehicles), `src/motion.js` (Natural motion, operator lag, dashcam ride), `src/follow.js` (build views following the camera in play), `src/sky.js` (clouds and sky dome), `src/weather.js` and `src/weather-draw.js`, `src/weather-ground.js`, `src/weather-caps.js` (rain, snow, the one wind, snow on things), `src/dof.js` (depth of field: lens maths, the live two-layer pass, the exact lens for exports), `src/tour.js` (tour engine), `src/tour-copy.js` (every tour word; change wording there only), `src/slides.js` (the slides of a first start). All but `tour-copy.js` and `weather-draw.js` are pure or import-free.
- **Model part colours** (`opts.paint`, src/paint.js): each copy of a model draws with its own material clones and a painted texture with its own `THREE.Source`; anything that removes a view calls `dropPaint(v)`. Details: docs/ARCHITECTURE.md, Part colours.

State and files:

- `state` is the single source of truth: plain JSON, saved as `.shotref`, snapshotted for undo. Three.js objects are rebuilt from it. Main parts: `settings`, `camera` (the active shot's; `shots[]` holds the others, `syncShot()`/`stateForSave()`), `objects[]`, `takes[]`, `frames[]` (Still mode pictures), `still`, `plate` (the active shot's location photo: each shot keeps its own, like its camera), `meta`. `assets` (photos, models) are saved with the project but kept out of undo snapshots.
- Project file format 2: `{app:'ShotRef', version:2, state, assets}`. **Only add fields**, so older builds can still read new files. Swapping scenes (Open, starter sets, the demo) goes through `replaceProject()`.
- Autosave: `localStorage` `shotref.autosave` plus IndexedDB `shotref` for assets and Recent projects; inline fallback where IndexedDB fails.

Rules:

- **Edits:** change `state`, then `changed(commit, propsDirty)`; `pushHistory()` makes the undo step. Outside `changed()` or an input event, anything that changes the screen calls `requestRender()` (ShotRef draws only on change).
- **Playhead:** `setTime(t)` (or `setTime(t, false)` many times a second), never assign `T`.
- **Transforms:** `writeObj()` and `writeCam()` auto-key (a key at the playhead if the item has keys, else the base pose) and convert world space to the parent's or the mount's.
- **Selection:** always `select(id, mode)` and `sanitizeSel()`.
- **Shot renders** always go through `withShotStyle()`; `shotPass()` adds depth of field (live). Exports and pictures pass `{ lens }` to `renderExportFrame` for the exact lens; thumbnails and AI pictures don't.
- **Weather** is a layer: read the light as drawn from `weatherLook(state.settings)`, never write it back. One wind (`windOf`, `setWind`): nothing gets a wind of its own.
- **Panels:** the right panel's tabs are Words, the selected item's name and Scene (look, weather, fog, light: always there). A person's panel starts with Appearance, Doing now, Position (Ali, 2026-12-29); every other item keeps Placement on top. Anything that leads to a control in a panel opens it when it is folded (`openRight()`, `openLeft()`). Build with `numField`, `slider`, `selectRow`, `check`, `sec`; notes go in `p.note`. One home per control.
- **Names are text, never markup:** anything from a project file (item, shot, take, group or project names) goes into the page with `textContent` or `h()`; inside `putHTML` or an `html:` field wrap it in `esc()`. A name once ran as page code in the camera info line.
- **Messages:** `toast(msg, ms, kind)` with `'info'`, `'ok'` or `'bad'`. Buttons take `data-tip` or `title`, never both.
- **Practice stage:** every action that touches the real scene (Open, New, Save, a dropped file, an export, closing the window) goes through `endPracticeFirst(go)`.
- **Templates** are built-in (`STARTERS`) or the person's own (`my:<id>`, IndexedDB); take either from `starterBuilt(kind)`, never from `STARTERS` alone. Details: docs/ARCHITECTURE.md, Templates and My templates.
- **Experimental features** (Preferences, the gear, > Scene > Experimental, off by default) are gated by `expOn()` everywhere they show or act; the project data they store stays untouched when off. Today: the location photo on the set and the moving set.
- **The "What do you want to do?" box** with its Words tab is on for everyone (Ali, 2026-12-20), with its own switch in Preferences > View (`askBox`); it rests as one line and opens on a click (UX review 17) (`src/ask.js` has the choices and the search, `src/ask-ui.js` the tiles and the time strip, `src/ask-icons.js` their drawings; every sentence is acted out before Do it, and a preview never changes the project; everything offered must work; details: docs/ARCHITECTURE.md).
- **A new setting** goes in one of the groups of the Preferences window (the gear) (`SET_GROUPS`: Scene, View, Mouse and keys, Files, Assistant and models), under a heading, never on a page of its own; checks reach it with `setPrefUI()`, which opens its group first.
- **Still mode** only hides and shows (`isStill()`, `setStill(on)`); it never edits the scene and is never an undo step.
- **People:** test seated poses with `sitPose(p)`, never `=== 'sit'`; every pose needs its words in the prompt writer's `DOES` and `THEN_DOES`, and one that can be done on the move a `WHILE_DOES` word ("waving"); a move with a pose is one key, `'walk+wave'` (`comboKey`, `splitPose`; Walk + On phone and Walk + Carry keep `walkphone`, `walkcarry`).
- **New object types** must set `CATALOG[type].mountable`; see-through glass goes through `seeThrough(mesh)`; a car's police lights follow shot time (`policeFlash(t)`), never the clock.
- **Camera layers on the picture** (Handheld, Natural motion, operator lag) never change keys, the path or measured targets; frames are pure functions of shot time.
- `window.__shotref` exposes test hooks (state, setT, project, evalObj, evalCam, history, renderStats(), …).

Where the details are in `docs/ARCHITECTURE.md`: Desktop app (and the connector); `state.settings` and clouds; `state.camera` (mount, spots, Natural motion, lag, depth of field); `state.objects[]` (vehicles, seats, glass, even pace); takes, shots, Still mode, pictures; autosave; data flow (drawing, follow, messages); keyframes and timeline key picking; rendering and pictures; people and the gait; interaction and handles; panels and the left panel fold; tours and practice; car chase demo; export and motion blur.

## Conventions

- Units are metres and degrees. +Y is up, and characters face +Z.
- Camera lens maths uses a 36 mm (full-frame) sensor across the frame's long side, via `filmGauge = 36`.
- UI text: plain English and sentence case. Use the real terms an operator knows (dolly, truck, rack focus) with short notes.
- After a change, rebuild and run the matching checks; run the full `npm test` once at the end of the round (and `npm run test:desktop` for desktop changes) before finishing (see Testing, When to run what). For visible changes, also check the page in Chrome: the camera view and an export too.

## Design rules

- Subtract first: if removing a control breaks nothing, remove it or move it behind Advanced mode. A new panel should make sense to a first-time user in about 3 seconds.
- Design every state: empty (no objects, keys or shots), loading, error and over-long text, not just the full panel.
- The scene and camera view are the star: secondary controls stay quiet and come forward on hover, selection or when relevant.
- One cue, one meaning: a colour or icon always means the same thing, and nothing that can't be clicked gets a hover effect.
- About three text sizes (heading, label, note); don't add in-between sizes. Choosing the right word is part of the design.
- Motion or flourish only when it tells the user something (a key was set, an export finished), never just for decoration.

## Ideas discussed but not built yet

- Photo to scene: send a photo to Claude, using the artifact's `sample` capability with images, to recreate the people, props and camera match.
- OpenPose-style skeleton and line-art render styles.
- An audio track for timing.
- Wardrobe presets (body types are done).

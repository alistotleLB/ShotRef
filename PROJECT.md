# ShotRef
Owner: Ali. Project file started 2026-11-22 (code existed from 2026-11-14 or earlier).
Read this before doing anything. Claude updates it at the end of every session.

## One sentence
A "very dumbed-down Blender" in one offline HTML file: block people and props, move the camera, export reference clips and frames for AI video models.

## Current state            (rewritten every session, 15 lines max)
Works:   ShotRef 1.8.0, RELEASED 2026-11-27 (https://github.com/alistotleLB/ShotRef/releases/tag/v1.8.0): the UI audit pass, all 18 findings of UI-AUDIT.md
         (grey "chosen" ring, left panel folds in steps 2-3, camera tabs Shot/Move/Lens, starter pictures and framed opening view, messages in 3 kinds,
         one tooltip, drawn symbols with a real gear, "Video saved" finish, Windows: one File menu, window memory); plus everything in 1.7.0 and earlier.
Off:     the hands-on tour (built, tested, switched off). Turn on: HANDS_TOUR_DEFAULT in src/main.js + HANDS_TOUR in electron/main.cjs.
Builds:  dist/ShotRef.html 1107 KB; release/ShotRef-Setup-1.8.0.exe (122 MB), ShotRef-1.8.0-portable.exe (111 MB), unsigned.
Tests:   npm test 431/431 (882 s), test:desktop 38/38, 0 Electron left (2026-11-27, release commit 7c0c196).
Code:    PUBLIC GitHub main = 1.8.0 (7c0c196). claude.ai artifact 6uRy4QMBjvK9Rn5PLedSUq = 1.8.0 (version 13, private, Desert overlook demo kept).
Known:   walking feet slide slightly at heel strike. Not checked: a real update from an installed copy to 1.8.0; the page inside the real claude.ai frame.
Go back: tag before-ui-audit-fixes (8651127) is the 1.7.0 code.
Building: Still mode and the film strip. Design approved by Ali 2026-11-27 ("design approved"): docs/superpowers/specs/2026-11-27-still-mode-design.md
         on branch feature/still-mode. A separate session builds it in its own worktree and branch; it will not merge or release. Planned as 1.9.0.
Next:    Ali runs C8 (installs the 1.8.0 update, opens the claude.ai page). Still mode: wait for the build session's report and checklist.
         Still Ali's call (old phase 4): steps vs Editor/Top/Camera, Take menu placement; the audit's "bolder idea" (each step owns the screen).
Not yet tried by Ali: the 1.8.0 update from an installed copy; the quick tour.

## Ali's goals              (his exact words, dated; never reworded)
"Act as a principal software engineer leading a review of my application. Inspect the actual code, run the app and safe checks where possible, and give me a prioritized plan covering architecture, bugs and reliability, performance, and UI/UX." - Ali, 2026-11-22
"This is a review only. ... do not change my project files. The only exception is PROJECT.md" - Ali, 2026-11-22
Claude's reading (from CLAUDE.md): keep it simple and visual for a TV producer; easy beats powerful; power-user detail behind Advanced.

## What matters most
The core loop never loses work and always produces a correct clip: block -> move camera -> export.

## Scope
In: blocking, camera moves, people poses/walks, location photo, MP4/PNG export, save/open, claude.ai artifact build.
Out (ideas only, see CLAUDE.md): photo-to-scene, prompt card, OpenPose styles, shot list, audio, desktop packaging.

## Decisions and why
- One codebase, three outputs (offline file, Windows app via Electron, web app). Only file handling differs, in src/platform.js. Why: every fix reaches all three.
- Electron over Tauri. Why: Ali ranked updatability, performance, stability, portability, file handling over size; Electron pins its own browser engine.
- New project files use `.shotref`. Why: Windows can't give `.shotref.json` its own icon/double-click without taking over all .json files.
- Desktop autosave stays in the app's browser storage (large quota in Electron). Why: no new code in the riskiest area.
- Single offline HTML file, no network. Why: runs from disk and as a claude.ai artifact (see CLAUDE.md).
- `state` is plain JSON and the single source of truth; three.js rebuilt from it. Why: save, undo and autosave all come from one model. (Review 2026-11-22: keep this.)
- Assets kept out of undo snapshots. Why: snapshots stay ~25 KB even with 123 objects.

## How to build and run
Build: `npm install` once, then `npm run build` -> `dist/ShotRef.html` (0.7 s)
Run:   open `dist/ShotRef.html` in Chrome or Edge. Desktop: `npm run desktop`.
Windows installers: `npm run dist:win` -> release/ (about 3 min). Desktop tests: `npm run test:desktop`.
Test:  `npm test` (78 checks, headless Edge, ~2 min; `node test/smoke.cjs --only <word>` for one). Speed: `node test/perf.cjs [file]`. Readable build: `npm run build:debug`.
Sandbox (claude.ai rules): see CLAUDE.md.

## Machine and tool quirks  (add the moment a trap is found)
- Chrome is not installed; Microsoft Edge is at `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe` -> use it for headless tests.
- playwright-core 1.49 cannot drive this Edge (v156); 1.65.1 works (installed in scratchpad only).
- The Claude desktop browser pane blocks the sandbox iframe page (net::ERR_BLOCKED_BY_CLIENT) and runs at ~30 fps -> open `/app.html` directly for CSP checks; use headless Edge for timings.
- Git + private GitHub repo since 2026-11-23. GitHub CLI is at `C:/Program Files/GitHub CLI/gh.exe` (not on the Bash PATH). Commits use the GitHub no-reply email.
- npm may skip Electron's download -> run `node node_modules/electron/install.js`.
- Playwright can't attach to the packaged ShotRef.exe -> desktop tests run `electron .`; app.close() hangs with unsaved changes -> tests kill the process.

## Ground rules
Never: change project files during a review (except PROJECT.md); add a test framework or dependency without asking Ali; commit or publish without asking.
Storage: build output in `dist/` (git-ignored).
Tests: CLAUDE.md wins over Project Keeper's "run every test after a change". While working, run the matching checks (`--only`); run the full suite once before calling a task done.
Archive: closed notes and old log lines live in `PROJECT-archive.md`, word for word. Read it only when an old decision or result is needed.

## Tests and targets         (targets set before the work; change only under Target changes)
| Test | How to run | Target | Set by | Status |
|------|------------|--------|--------|--------|
| Build | `npm run build` | prints "ok", no errors | Claude | PASS 2026-11-22 (854 KB, 0.68 s) |
| Load, no console errors | headless Edge, ShotRef.html and app.html (CSP) | 0 errors | Claude | PASS 2026-11-22 |
| MP4 export 5 s 1080p default scene | `__shotref.exportVideo()` | completes, file > 0 | Claude | PASS 2026-11-22 (734 ms in desktop pane; 1228 ms headless) |
| Smoke suite | `npm run build && npm test` | all pass, 0 known-fail | Claude | PASS 2026-11-23 (89/89) |
| Idle CPU, 3 objects | `node test/perf.cjs` idle3.scriptMs | lower than before | Claude | PASS 2026-11-23: 123 -> 10 ms per 3 s |
| Idle CPU, 123 objects | `node test/perf.cjs` idle123.scriptMs | lower than before | Claude | PASS 2026-11-23: 1584 -> 6 ms per 3 s |
| Ali's own check | checklist C1 | all items OK | Ali | not run |
| Desktop checks | `npm run test:desktop` | all pass | Claude | PASS 2026-11-23 (13/13) |
| Ali's desktop check | checklist C2 | all items OK | Ali | not run |
| Tours: smoke + desktop | `npm test`, `npm run test:desktop` | all pass | Claude | PASS 2026-11-24 (317/317, 23/23) |
| Ali's tour check | checklist C4 | all items OK | Ali | not run |
| UI audit fixes: smoke + desktop | `npm run build && npm test`, `npm run test:desktop` | all pass | Claude | PASS 2026-11-27 (431/431, 38/38) on ui/audit-fixes |
| Main task by hand, new build | new empty stage, add a man, Frame, Set start/end, Export video | MP4 saved, clear finish | Claude | PASS 2026-11-27 (9 clicks, 1.1 MB MP4, "Video saved") |
| Ali's UI audit check | checklist C7 | all items OK | Ali | PASS 2026-11-27 ("all look good") |
| Street chase: smoke + desktop (branch feature/street-chase) | `npm run build && npm test`, `npm run test:desktop` | all pass | Claude | PASS 2026-11-27 (450/450 in 930 s, 38/38, 0 Electron left) |
| Street chase S1: opens with no repairs | `node scripts/check-street-chase.cjs` | no repairs, 0 errors, 30.0 s, 24 fps | Claude | PASS 2026-11-27 |
| Street chase S2: camera weight | same | acceleration <= 9 m/s2, speed <= 28 m/s | Claude | PASS 8.2 m/s2, 25.3 m/s |
| Street chase S3: camera turning | same | <= 90 deg/s; the one whip <= 240 deg/s for <= 0.8 s | Claude | PASS 81 deg/s; whip 221 deg/s for 0.63 s |
| Street chase S4: lean and lens | same | roll <= 12 deg, lens <= 12 mm/s | Claude | PASS 5.6 deg, 6.9 mm/s |
| Street chase S5: clearance | same | >= 0.4 m above the road, >= 0.6 m from anything | Claude | PASS 0.76 m, 1.12 m |
| Street chase S6: no collisions | same | none, police car 1 and the crates aside | Claude | PASS |
| Street chase S7: framing | same | subject in the middle 80% for >= 95% of each beat | Claude | PASS 100%, 100%, 100% |
| Street chase S8: size and speed | same | <= 160 items, <= 300 KB, >= 30 frames a second | Claude | PASS 160 items, 81 KB, 60 fps (headless Edge on this machine's RTX 5080) |
| Street chase S9: the look, one export | `--frames`, `--video` | contact sheet and frames checked by eye; one MP4 finishes | Claude | PASS: sheet read by Claude; MP4 1920x1080, 19.4 MB, exported in 9 s |
| Street chase S11: new pieces usable | smoke checks "new props", "police lights", "pose", "Stormy", "convertible" | all pass | Claude | PASS (in the 450) |
| Street chase S12: existing projects look the same | full `npm test`, `npm run visual` | all pass; only the Add panel and pose list differ | Claude | PASS, except by design: a convertible's riders now sit 0.4 m lower (inside the car) |
| Ali's street chase check | checklist C9 | all items OK | Ali | not run |

### Known failures
- None (2026-11-23). Parked: storage probe treats a completely full localStorage as "no storage" for that session.

### Target changes          (old target stays written here)
- none

### Ali's checklists
- C1: build dist/ShotRef.html of 2026-11-23. Steps in the Handoff section. Result: 2026-11-27 PASS. "Ok, all look good, I tested the list above." During it he could not find the gear (item 12): the settings button was drawn like a sun; redrawn as a gear the same day (N-021).
- C2: Windows app 1.1.0. Superseded by C3 (never run).
- C3: ShotRef 1.2.0 web + Windows. Steps in the Handoff section. Result: (waiting)
- C5: What's new + ShotRef message boxes, 1.5.0 (after release). Steps in the Handoff section. Result: (waiting)
- C6: UI refresh, branch ui/refresh (npm run build, open dist/ShotRef.html). Steps in the Handoff section. Result: (waiting)
- C4: quick tour, ShotRef 1.4.0 (released). Steps in the Handoff section. Result: (waiting). Hands-on items dropped (tour switched off, N-012).
- C7: UI audit fixes, branch ui/audit-fixes (commit 6b3004e or later). Steps in the Handoff section. Result: (waiting)
- C8: 1.8.0 update, https://github.com/alistotleLB/ShotRef/releases/tag/v1.8.0. 1. Open the installed ShotRef -> it offers 1.8.0 -> install it. 2. After the restart -> What's new lists the seven 1.8.0 items. 3. The gear button at the top right is a gear. 4. Open https://claude.ai/artifact/6uRy4QMBjvK9Rn5PLedSUq -> the Desert overlook scene in the new look; export a video -> "Video saved", and the file is in Downloads. Result: (waiting)
- C9: street chase sample, branch feature/street-chase (folder `.claude/worktrees/street-chase`; `npm run build`, open `dist/ShotRef.html`, File, Open, `samples/street-chase.shotref`). Clip already exported: `dist/chase/street-chase.mp4`. 1. Press Play in the camera view -> one 30-second take: down from the roofs to a woman on the phone, the chase passes her, road works, alongside the car, the junction, crates, the climb. 2. Does the camera feel flown by a person (weight, lean, no sudden stops)? 3. At about 16 s, beside the car -> the two riders sit inside it, behind the door. 4. Sky and light -> dark storm clouds lit from below, long shadows: dramatic enough? 5. Add panel -> Van, Traffic light, Traffic cone, Road barrier, Road; a car's panel -> Police lights; a person's poses -> Drive, Duck, Film, Walk on phone; Sky -> Stormy. 6. Open one of your own projects that has people in a convertible -> they now sit inside the car; say if a shot's framing needs redoing. 7. Export video from step 3 -> "Video saved". Result: (waiting)

## Ali's notes               (every request/feedback, word for word)
| Id | Date | Ali's words | Status |
|----|------|-------------|--------|
| (closed notes N-001 to N-016 are in PROJECT-archive.md) | | | |


| N-009 | 2026-11-24 | "Please add an update mechanism to the desktop app so I'm able to update the app whenever a make changes to the github." | built 2026-11-24 as 1.3.0, awaiting release + Ali's try-out (guessed: electron-updater, ask-before-download, Help menu check + auto-check switch, portable only opens the download page) |
| N-011 | 2026-11-24 | "add: onboarding tour. Basic onboaring, and advanced interactive onboarding." then "Let's start with the onboarding process. Give me a clear plan before execution. I want you to orchestrate the development across Opus and Sonnet helpers. Use project keeper, and use all helpful skills for this tast." Answers: "Let's stop at \"they know where things are\"", "A: spotlight engine", "make sure to use UI/UX design skills", "Practice stage", then "Approved, but take these points into consideration: 1) On first run only, ask the user is they would like to take the tour. Mention that the tour can be taken later through the Help menu. 2) Use a copywriting specialized helper to write the content of the tour in an engaging and easy language." | built 2026-11-24 on branch feature/onboarding-tour, awaiting C4 (design docs/superpowers/specs/2026-11-24-onboarding-tour-design.md); guessed: "Help menu" = desktop Help menu + a Help heading in the gear menu |
| N-018 | 2026-11-25 | "Yes, phases 1–3" | done 2026-11-25 on branch ui/refresh (not merged, not released) |
| N-017 | 2026-11-25 | "In this conversation we'll work on improving the UI and the menu panels. Use all relevant skills, as well as project keeper. Split tasks and orchestrate when needed. Use Sonnet 5.5 and Opus 5.5..." then "commit them, and start executin. The main painpoint is that the interface looks cluttered and intimidating. It's hard to find what I am looking for. There is too much wordiness and unnecesary clitter on some panels. And the colors/shades all seem too monotonous, so it's challenging to see where one section ends and the other begins." | phases 1-3 done 2026-11-25 (branch ui/refresh); phase 4 (structure) waits on Ali's choices |
| N-007 | 2026-11-23 | "dont forget to orchestrate the tasks across Opus and Sonnet for maximum efficiency" | done (Sonnet built, Opus reviewed, medium effort) |
| N-019 | 2026-11-26 | "Audit the UI design of this project and recommend changes. Do not change any files until I approve." (full 6-step brief: understand, look at the real thing, audit 18 areas, report as UI-AUDIT.md, stop and wait, then apply approved fixes group by group with before/after screenshots) | done 2026-11-26: UI-AUDIT.md, 18 findings, pictures in docs/ui-audit/ |
| N-020 | 2026-11-26 | "How about we do everything? But I need you to orchestrate the tasks between Sonnet 5.5 and Opus 5.5 helpers for maximum efficiency and maximum output quality. choose the appropriate model and effort level for each task. You can also create new sessions under this project when needed to split the work efficiently. Use any relevant skills. Always keep in mind: this app is meant to be used by the average person, so it should be clear, helpful, and easily understandable. It should guide the user where guidance is needed. It should not over-complicate things. Clear?" | built 2026-11-27 on branch ui/audit-fixes, awaiting C7 (guessed: "everything" = the 18 findings, not the optional "bolder idea"; finding 6 built as recommended in the report) |
| N-021 | 2026-11-27 | "for number 12, where is the gear?" then, asked whether to redraw the button as a proper gear: "Yes, redraw it" | done 2026-11-27 (the top-right settings button was drawn like a sun; now a gear) |
| N-022 | 2026-11-27 | "Ok, all look good, I tested the list above." | done 2026-11-27 (C7 passed) |
| N-023 | 2026-11-27 | On releasing: "not yet." then, later the same day, "Also, release 1.8"; on the What's new lines "Ship these words"; on the push "Yes, send it"; on the release "Publish 1.8.0" | done 2026-11-27 (1.8.0 released) |
| N-024 | 2026-11-27 | Still mode, in his words: "Sometimes I only want to work on static frames." ... "think of it as a photographer on set" ... "every time I capture a frame, it is stored on a film strip instead of a timeline" (full quotes at the top of the design doc). On the sketch: "Looks good!" On the design: "design approved". On where to build: asked "Should we build this is a separate session, or here?" | building in a separate session since 2026-11-27 |
| N-025 | 2026-11-27 | "how can I delete multiple keyframes at once?" Told there is no way to pick several; offered to add "select several diamonds on the timeline, then Delete" to the list of changes: "Add it." | building: on his "yes" (2026-11-27) sent to the Still mode session as its last, separate task (Shift-click or box-select diamonds, Delete, one undo step; retiming several keys together left out) |
| N-026 | 2026-11-27 | "I want you to Create a very impressive one 30 second shot sample project that demostrates to new users the power of Shotref. Imagine a complex sequence with different characters, very dynamic camera movement, diverse angles, all in one seemless shot with no cuts. Propose 3 ideas for me to pick from. You will be doing the modeling and the animation. The project will be saved as a sample project." Then: "Oh, also, you can create new assets if needed." On the three ideas: "Let's do number 1, but intensify the action, a more impressive car chase scene. Make the camera moves feel natural." On the design: "nice ..also, use a dramatic sky and lighting. I need to sequence to push ShotRef to it's maximum limits. You can generate new assets, movements, models, if you believe they are useful for future projects." On a door-height frame of the two riders: "did you notice whats wrong here ?" (they sat on top of the convertible, not in it). On rebuilding the convertible with a real cockpit and moving riders in older projects down with the seats: "Yes, rebuild it". After watching the finished clip: "Looks great! Can you adjust the camera so it also goes through the font police car window, shows us a POV , then exits from the other window and continues" | building since 2026-11-27 on branch feature/street-chase (worktree .claude/worktrees/street-chase), not merged. guessed: "nice" = design approved with the three additions; new built-ins picked by Claude (Van, Traffic light, Traffic cone, Road barrier, Road, Police lights on a car, poses Drive, Duck, Film, Walk on phone, cloud look Stormy). Design: docs/superpowers/specs/2026-11-27-street-chase-sample-design.md |

### Approved and locked     (changing these needs Ali's yes)
- 2026-11-22 "Approve all": every item in the review checklist, including adding playwright-core as a dev-only test tool.
- 2026-11-24 "Approved, but take these points into consideration": onboarding tour design (docs/superpowers/specs/2026-11-24-onboarding-tour-design.md), including the practice stage and the first-run question.
- 2026-11-26 "How about we do everything?": all 18 findings of UI-AUDIT.md. This changes the 2026-11-26 "one selected look" from an orange ring to a grey ring (#c3c8cf), still one look everywhere (finding 1 said so and asked for his yes).
- 2026-11-27 "Yes, rebuild it": the convertible has a real cockpit and riders sit inside it; riders in projects saved before are moved down with the seats, once, when the project opens (branch feature/street-chase, not merged yet).

## Lessons
- Street chase 2026-11-27: Claude showed a door-height frame of riders perched on top of the convertible and had only flagged that it was dark; Ali had to ask "did you notice whats wrong here ?" / cause: frames were checked for the shot (framing, light, action), not for whether each thing in them looks like the real thing / rule: before showing Ali a picture, look at every person and prop in it as a stranger would and ask "is anything here plainly wrong?"; a close-up puts the app's own models on trial too.
- A built-in model's flaw can sit unseen until a camera gets close (the convertible's seats were on its top deck from the day it was made) / rule: a new prop or pose is looked at from a camera 3 to 5 m away at eye height, from the side and the front, with a person in or beside it, before it is called done.
- The claude.ai artifact was edited in another conversation and drifted far ahead of this folder; the desktop app was built from the old code / cause: two copies of the app with no shared source / rule: this folder (GitHub) is the only source; never publish or edit ShotRef on claude.ai without building it from here, and republish from dist/ after changes.
- Desktop tests left 72 Electron copies (288 processes) running, slowing every later run 2-3x / cause: killing only the main process on Windows / rule: kill the whole tree (taskkill /T /F); check `tasklist | grep -ci electron` = 0 after test runs.
- Each review round on file handling found a new way to lose work (open over unsaved, undo past Open, Save as + undo, restored autosave) / cause: file identity and unsaved state interact with undo and autosave / rule: any change to save/open/undo/autosave gets a reviewer and a test per path.
- Each fix's own review caught real problems the fix itself created (backup of a broken autosave lost on quota; IndexedDB clean-up deleting a broken session's photos; keyboard reaching buttons behind the export window; shortcut letters changing a focused dropdown) / cause: fixes that touch storage or keyboard interact with other features / rule: keep a review after every fix and a test for each review finding.
- UI audit fixes 2026-11-27: every one of the 5 tasks came back from its helper with a full test run that had 1-2 failures "re-run alone", and 3 of 5 reviews found a real problem the tests missed (hints cut off in a small window; an invisible faded message swallowing clicks; the left panel jumping under the mouse mid-drag). Helpers also changed content nobody asked for twice (starter people turned into women; a starter walker moved) / cause: helpers finish on a targeted re-run, and design briefs leave room for "improvements" / rule: a task is not done until the FINAL code has one clean full run; keep an independent review per task plus one whole-branch review; say "design only, starter content unchanged" in every brief and have the reviewer check it.
- A helper working in its own copy of the project (worktree) cannot edit the main folder, and needs a link to node_modules / rule: give worktree helpers a task whose files no other helper touches, have them commit there, merge afterwards; remove the node_modules link (cmd //c rmdir node_modules) before the worktree is deleted, or the real node_modules can be deleted with it.
- Mixed CRLF/LF line endings crept into test/smoke.cjs and made diffs unreadable / cause: different editing tools / rule: keep all files LF (check with `tr -cd '\r' < file | wc -c` = 0).

## Review 2026-11-22
Full interactive report (private link): https://claude.ai/artifact/TJioX5TrTD7WdSdGpriewz
Method: Ali's 4-phase prompt. Code map, then 4 specialist reviewers (architecture, bugs, performance, UI/UX) using headless Edge, then 1 independent verifier. All 20 key findings were confirmed; 11 had their priority adjusted (mostly lowered for typical 1-10 object scenes) and 3 were added.
Overall: the core design is sound (keep the single JSON state, assets out of undo, the panel builders, single-file build). All three journeys work. The risks are in keeping work safe.

Top 3 (in order): 1) A1 autosave silently drops photos/models; 2) U1 walk-path Cancel covered by the camera preview at 1280-1536 px; 3) A2+A3+S2 safe Open (confirm, keep undo, refuse damaged files, one normalise step).
Flagged (could lose work): A1, A2, A3. Until fixed: press Save before opening another project or replacing a photo.

High:   A1 autosave drops assets · A2 damaged file can brick the app · U1 path Cancel hidden · S1 no automatic smoke test
Medium: A3 Open with no confirm/undo · A4 export settings changeable mid-export (stretched/cropped clips) · U2 programmer-language errors · U3 Camera view doesn't show camera tools · S2 no file version handling
Low:    A5-A12, U4-U8, P1-P8, S3-S5 (details in the report)
Perf baseline: cold start ~0.4 s, warm ~0.1 s; MP4 5 s 1080p ~0.7-1.2 s; 4K 10 s ~2.1 s; idle CPU 5-9% of one core for typical scenes. The 30 fps seen in the desktop pane is the pane, not ShotRef.
Not verified: the real claude.ai frame (downloads, clipboard), a normal non-headless window, slower PCs, Ali's own files.
Proposed order: Step 0 backup + smoke test (needs OK) -> quick wins -> A1, then A2+S2 -> design/measure items -> optional tidy-ups.

## Handoff                   (replaced each session)
STATE     1.8.0 is released (https://github.com/alistotleLB/ShotRef/releases/tag/v1.8.0) and GitHub main = 7c0c196. The claude.ai page is 1.8.0 too (version 13).
          Still mode: design approved, build running in a separate session (worktree cut from feature/still-mode). Its branch will also edit PROJECT.md: expect to merge this file by hand.
CHANGED   See Log 2026-11-27. Plan with exact values: docs/superpowers/plans/2026-11-26-ui-audit-fixes.md. Before/after pictures: docs/ui-audit/ and docs/ui-audit/after/.
TESTS     npm test 431/431 (882 s), test:desktop 38/38, 0 Electron left, on the release commit 7c0c196. Release: 5 files on GitHub, latest.yml says 1.8.0 and its sha512 matches the local installer.
OPEN      C8 (Ali installs the update). Not checked: a real update from an installed copy. Not checked by anyone: the page inside the real claude.ai frame (does a download land in Downloads, as the finish window says?);
          window memory on two monitors or a scaled display; a slow PC; a screen reader; a light-mode Windows title bar.
          Small leftovers (reviewed, left on purpose): in split view at 1100x700 the editor half's hint is cut with "…"; the empty-stage line wraps to two lines at 1100x700;
          a problem message can sit over the title row of a tall dialog for up to 8 s; Quick start tabs have no arrow-key movement.
          Choices made for Ali that he can reverse: listed under "Rulings" in the 2026-11-27 log line.
TRIED     A helper turned the second person in four starter sets into a woman so the name "Woman 1" fitted: reverted (starter content is not a design change).
          Folding the left panel from the derived step (selection-based): jumped under the mouse mid-drag; replaced by "only on deliberate navigation".
FINDINGS  A worktree helper cannot edit the main folder (harness rule) and needs a node_modules junction; remove the junction before deleting the worktree.
          The old flaky check "restoring an autosave at start never moves anything either" raced the page's own start-up autosave (400 ms debounce); its wait is now 1000 ms.
          Leftover worktree: .claude/worktrees/agent-af48337753a8f8b4b (branch worktree-agent-af48337753a8f8b4b, fully merged, junction already removed). Safe to delete.
NEXT      Ali runs C8; read the Still mode session's report and check its diff before telling Ali it is done. C7 as he ran it (passed): Build: branch ui/audit-fixes (`npm run build`, open dist/ShotRef.html in Edge or Chrome; Windows app: `npm run desktop`).
          1. Open the page fresh -> the screen looks calmer: chosen settings have a grey outline, orange is only on the step number, the time counter and main buttons.
          2. File, New -> seven starter sets, each with a picture; "Empty stage" is last.
          3. Pick "Walk and talk", then "Street" -> each opens on a clear view of the people, not a black screen.
          4. Pick "Empty stage" -> a line in the middle says what to do, and "Getting started" is at the top of the right panel. Add a man: both disappear.
          5. Press 2 Frame -> the left panel folds to a narrow strip and the picture gets bigger; the camera has three tabs (Shot, Move, Lens); "Set start" appears once.
          6. Click the small "16:9" chip above the picture -> aspect choices. Click the grid button next to it -> guide choices.
          7. Set start, turn the camera, Set end -> it plays; the message appears at the top and covers no button.
          8. Press 1 Build, then drag the camera icon in the 3D view -> the left panel stays put while you drag.
          9. Press 3 Export, Export video -> a small progress window, then "Video saved" with the file name and Done / Copy prompt.
          10. Hover the timeline buttons -> drawn symbols with an instant tooltip above them.
          11. Open a file that is not a project (any .json) -> a red-edged message that stays about 8 seconds.
          12. Gear button (far top right), "Quick start and shortcuts" (Windows app: Help menu, "Quick start") -> seven short steps, Shortcuts on its own tab.
          13. Windows app (`npm run desktop`): one File menu (the Windows one), thin scroll bars, Settings says "Saved on this computer."; resize, close, reopen -> same size and place.
          14. Overall: does anything still feel cluttered or unclear? Name the panel.
          Reply with the numbers that didn't work, and what you saw.

## Handoff: street chase (branch feature/street-chase, added 2026-11-27; the main Handoff above belongs to main)
STATE     Built, reviewed and tested on its own branch in .claude/worktrees/street-chase (node_modules is a junction: remove it before deleting the folder). Not merged, not pushed, not released.
CHANGED   See the Log line of 2026-11-27 (street chase). Design: docs/superpowers/specs/2026-11-27-street-chase-sample-design.md. Plan: docs/superpowers/plans/2026-11-27-street-chase.md.
TESTS     npm test 450/450 (930 s), test:desktop 38/38; sample targets S1 to S9 pass (numbers in the Tests table).
OPEN      Ali watches it (C9). Merge order with Still mode (both branches edit src/main.js, test/smoke.cjs and this file; this branch's N-026 row replaces the earlier uncommitted wording in the main folder).
          Where the sample lives in the app (Start window or File menu) is Ali's call and is not built. Release notes must say: riders in a convertible now sit inside it, and a project saved by this build shows riders lower in 1.8.0.
          Small leftovers (reviewed, left on purpose): a rider who only sits in a convertible through a later pose change keeps the old seat height; things that rested on the old convertible's flat deck now float; shadows reach only about 22 m from where the camera aims.
TRIED     Camera cutting the inside of the junction ahead of the car: it cannot brake in time within its acceleration limit and ran 25 m wide. Sun in the east: the whole avenue fell into the buildings' shadow. Fluffy clouds with darker colours: a pleasant dusk, never a storm.
FINDINGS  The app turns a head at most about 85 degrees toward an eyeline target, and straight ahead when the target is behind. Keys two a second carry a camera flight only if it has nothing quicker than about half a second in it: the generator blurs the simulated flight (sigma 0.27 s) before writing keys.
          The ground rule settles items onto roads and pavements on load, so the shipped file must be the one the app saved back (--bake), or it changes on every open.
NEXT      Ali runs C9. Then: merge (after or before Still mode, his call), the sample's home in the app, release notes.

## Log                       (append only, dated, real numbers; always last)
- (2026-11-22 to 2026-11-24 entries moved to PROJECT-archive.md)
- 2026-11-25 drag and drop from the Add panel (side session, not committed): people, floor mark, props, shapes and My sets drag onto the editor, top, camera view and both split halves; the tile's own click-to-place runs when the pointer reaches the floor, so the real item is the preview and the drop is the same one undo step. Esc or letting go off the view leaves nothing. A chip with the tile follows the pointer off the view. Clicks still place as before. 3 new smoke checks; npm test 322/322 (640 s), test:desktop 28/28, 0 Electron left. Reviewed by a Sonnet helper; fixed Esc reaching the tour, the swallowed-click timing, drops over labels drawn on the view. Design: side-session notes drag-drop-design.md.
- 2026-11-25 UI audit (N-017): committed pending sky-panel work (c3a52ce); 78 screenshots (Sonnet); 3 reviews: visual (Opus, scratchpad ui-audit/review-visual.md), IA/clutter (Opus, review-ia.md), copy (Sonnet, review-copy.md, 89 rewrites). Key numbers: neighbouring surfaces 1.07-1.09:1 contrast; section headings 11px dimmer than their content; 14 orange states on one screen; ~15 settings duplicated in 2-3 places; person panel 12 sections. Colour preview (tokens, section cards, 13px headings, orange checkboxes) on branch ui/refresh, not committed. Proposal sent to Ali, awaiting approval.
- 2026-11-25 sky and clouds built on branch feature/sky-clouds (cloud cover chips, looks, drift, shuffle, a world-anchored sky dome, clouds soften the sun, sky named in the prompt); fix wave applied after visual QA. Not merged, not released.
- 2026-11-25 UI refresh phases 1-3 (N-018) on branch ui/refresh: 36da0ca (surfaces, cards, headings), a300f5a (button tiers, neutral .on, type scale 11.5/13/15, Add-panel cards, timeline clusters; Sun panel sun-only, simple sun = 3 controls, Getting started/Start from a set only on empty scene, Frame with camera… button replaces grid, Camera section removed, rare sections folded unless in use, Export format summary line, Items/Appearance renames, hint bar first 5 sessions, ground toggle only in Settings), abd3835 (~85 label rewrites, one name per thing, Opus review fixes x10, docs). Sonnet built, Opus reviewed. npm test 362/362 (678 s), test:desktop 28/28, 0 Electron left. Electron window/popup colours follow the new tokens. Not merged, not released.
- 2026-11-26 tiles: Scene/Light rows are 5 picture tiles using Ali's reference art (src/tile-pics.js, 15 KB WebP data: URLs; an engine-rendered version was built and dropped at Ali's request); cloud tiles match; right panel 300->336 px. One selected look everywhere (Ali: "why is the scene selection in orange, while the cloud selection in white?"): --sel fill + 1.5px orange ring; tabs/steps orange underline/disc; outliner and timeline rows identical; white focus ring; --accd removed. npm test 364/364, test:desktop see commit.
- 2026-11-26 token review: Higgsfield, Drive and DaVinci connectors blocked for this project (.claude/settings.local.json, git-ignored); design-council and colorist skills hidden; CLAUDE.md test rule changed to matching checks while working, full suite before done; Design rules section added to CLAUDE.md. 13 closed notes and 16 old log lines moved word for word to PROJECT-archive.md (PROJECT.md 4,300 -> about 3,000 words).
- 2026-11-26 1.6.0 RELEASED (Ali: "Yes, publish"): ui/refresh fast-forwarded into main, What's new + docs/RELEASE-NOTES-1.6.0.md, 6 README screenshots retaken (Sonnet). npm test 364/364 (659 s), test:desktop 28/28, 0 Electron. Installers 122/111 MB. Release has 5 assets; latest.yml serves 1.6.0. Not checked: update from an installed copy.
- 2026-11-26 claude.ai artifact 6uRy4QMBjvK9Rn5PLedSUq republished from 1.6.0 (Ali: "Yes, republish"), version 11, Desert overlook embed (key desert-overlook-v2) carried over from the live page. Checked headless first: 23 objects + photo, 10 picture tiles, 0 console errors. Not checked: inside the real claude.ai frame.
- 2026-11-26 1.7.0 RELEASED (Ali: "publish the new release"): Items list grouped by category (Ali approved a mockup, then asked for bigger category names), double-click rename fixed (the click's redraw wiped the rename box), hover previews. npm test 377/377 (702 s), test:desktop 28/28, 0 Electron. Installers 122/111 MB. Release has 5 assets; latest.yml serves 1.7.0. Not checked: update from an installed copy; claude.ai artifact not republished.
- 2026-11-26 claude.ai artifact 6uRy4QMBjvK9Rn5PLedSUq republished from 1.7.0 (Ali: "Yes, update it"), version 12, Desert overlook embed (key desert-overlook-v2) carried over from the live page. Checked headless under the claude.ai CSP first: 23 objects + photo, grouped Items list, 0 console errors. Not checked: inside the real claude.ai frame.
- 2026-11-27 UI audit fixes (N-019, N-020) on branch ui/audit-fixes, 16 commits after the save point tag before-ui-audit-fixes; not merged, not released. Audit 2026-11-26: built app driven in headless Edge at 6 window sizes plus imitated 125%/150% scaling, real Windows app opened once; 18 findings, none Critical (UI-AUDIT.md). Work split by docs/superpowers/plans/2026-11-26-ui-audit-fixes.md into 5 tasks: T1 colour/text/clarity (Sonnet 5.5 medium), T2 Windows app in its own worktree in parallel (Sonnet medium), T3 first-time guidance (Opus 5.5 medium), T4 messages/names/tooltips/symbols (Sonnet medium), T5 camera tabs 5->3, folding left panel, export finish (Opus high). Each task: Opus review, fix round by the same helper, scoped re-review; then one whole-branch Opus review (verdict: ready to merge, 10 small notes) and one fix wave of 12 small items. Reviews caught 3 real problems the tests missed (hints cut off at 1100x700; a faded problem message still swallowing clicks; the left panel folding under the mouse mid-drag). Numbers: 3D view width in steps 2-3 868->1060 px at 1440x900, 708->900 px on a 150% laptop, 528->720 px at 1100x700; main task 10->9 clicks; orange outlines on the opening screen 13->2; checks 377->431. Final: npm test 431/431 (848 s), test:desktop 38/38, 0 Electron left, commit 6b3004e. Behaviour changes beyond pure styling (all in the audit or ruled during the work): editor view framed automatically when a scene loads (50 ms search limit); Street starter walker moved x 3.4->3.8 (stood inside the parked car); "Every shot" export stops at the first failed save; Windows window min height 700->600 and it remembers size/position. Rulings made for Ali (reversible): "everything" = the 18 findings, not the bolder idea; hints kept to 3 short tips (right-click tip only when an item is selected); lock icon and menu tick no longer orange; starter people keep their bodies and are named Man 1 / Man 2; Advanced camera Position/Aims at live on the Shot tab; the left panel folds only on deliberate navigation; aspect ratio is a chip above the picture (also in Export); "Choose photo…" is an ordinary button; Windows File menu items read "Open recent file" and "Browse recent projects…". Not checked: real claude.ai frame, two monitors, scaled display, slow PC, screen reader.
- 2026-11-27 (later) Ali ran C7: "Ok, all look good, I tested the list above." He could not find the gear ("for number 12, where is the gear?"): the top-right settings button was drawn as a circle with eight rays (a sun), and had been since before the audit (same drawing at tag before-ui-audit-fixes); the audit and the task 4 symbol pass both missed it. Redrawn as an 8-tooth gear on his "Yes, redraw it" (src/index.html, one line). npm test 431/431 (875 s), test:desktop 38/38, 0 Electron left. Checklist line 12 corrected (the item is "Quick start and shortcuts"; on the Windows app it is Help, Quick start).
- 2026-11-27 (release) 1.8.0 RELEASED: https://github.com/alistotleLB/ShotRef/releases/tag/v1.8.0. Ali: "Also, release 1.8", "Ship these words", "Yes, send it", "Publish 1.8.0". Release commit 7c0c196 (version, What's new with 7 items, docs/RELEASE-NOTES-1.8.0.md, six docs/img pictures retaken at 1600x900 because they showed the old look, GUIDE.md lines for the three camera tabs, .claude/worktrees/ added to .gitignore so a helper folder cannot block publish:win). npm test 431/431 (882 s), test:desktop 38/38, 0 Electron left. Files: Setup 121,894,933 bytes, portable 110,906,071, blockmap, latest.yml (1.8.0, sha512 matches), ShotRef.html 1,133,375. Not checked: an update from an installed copy; the claude.ai page (not republished). Same day: Still mode designed with Ali (brainstorm, sketch, builder check by an Opus reviewer: 6 questions, all settled without Ali), approved by him, build started in a separate session.
- 2026-11-27 claude.ai artifact 6uRy4QMBjvK9Rn5PLedSUq republished from 1.8.0 (Ali: "Update the page"), version 13, Desert overlook embed (key desert-overlook-v2) carried over from the live page, downloads capability carried forward. The page is the released dist/ShotRef.html (1,133,375 bytes) plus the embed. Checked headless under the claude.ai CSP first: 23 objects + photo, three camera tabs, left panel folds in Frame, gear icon, 0 console errors. Not checked: inside the real claude.ai frame (the browser pane is not signed in to claude.ai; on Ali's checklist C8 item 4).
- 2026-11-27 street chase sample (N-026) on branch feature/street-chase, 15 commits, not merged, not released. A 30-second one-take car chase (samples/street-chase.shotref, 160 items, 81 KB, 61 camera keys) written by scripts/make-street-chase.mjs and saved back by the app (scripts/check-street-chase.cjs --bake). New in the app: props Van, Traffic light, Traffic cone, Road barrier, Road; Police lights on a car; poses Drive, Duck, Film, Walk on phone; cloud look Stormy; the convertible rebuilt with a cockpit (seat 1.1 -> 0.70 m, see-through windscreen, riders of older projects moved down once, flag opts.cockpit). Built by Sonnet 5.5 helpers (props, police lights, poses) and Opus 5.5 helpers (convertible, final fixes), each reviewed by Opus 5.5; one whole-branch review, one fix round (prompt words for the new poses; the windscreen no longer blocks clicks and focus), re-review clean. npm test 450/450 (930 s), test:desktop 38/38, 0 Electron left. Sample measured in the app: S1-S9 pass (acceleration 8.2 m/s2, turning 81 deg/s, whip 221 deg/s for 0.63 s, nearest thing 1.12 m, 60 fps). Not checked: Ali has not watched it (C9); the page under the claude.ai frame with the new props; a slower machine. Left for Ali: where the sample lives in the app (it is a file to open, not in the Start window); the sample needs this build, in 1.8.0 the new props draw as boxes. Rulings: sun just west of north, not east; both police pass on the camera's left; the camera takes the outside of the junction; cameras are not moved by the convertible migration; Simple mode gains five prop tiles and four pose buttons.

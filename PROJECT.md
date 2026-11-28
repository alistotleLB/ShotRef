# ShotRef
Owner: Ali. Project file started 2026-11-22 (code existed from 2026-11-14 or earlier).
Read this before doing anything. Claude updates it at the end of every session.

## One sentence
A "very dumbed-down Blender" in one offline HTML file: block people and props, move the camera, export reference clips and frames for AI video models.

## Current state            (rewritten every session, 15 lines max)
Works:   ShotRef 1.8.0, RELEASED 2026-11-27 (https://github.com/alistotleLB/ShotRef/releases/tag/v1.8.0): the UI audit pass; plus everything in 1.7.0 and earlier.
Built, NOT merged: branch claude/still-mode-build-2e08d7 (worktree .claude/worktrees/still-mode-build-2e08d7) = 1.8.0 + Still mode + key selection:
         Video | Still switch; Take picture; film strip; looking at a picture; Go back to this setup (asks first); Replace; Export step for stills
         (Save picture, Save all zip, contact sheet, still prompt). N-025: Shift-click / Shift-drag keys on the timeline, Delete removes them together.
         Version number not raised (planned 1.9.0). Not merging the branch leaves 1.8.0 untouched.
Off:     the hands-on tour (built, tested, switched off). Turn on: HANDS_TOUR_DEFAULT in src/main.js + HANDS_TOUR in electron/main.cjs.
Tests:   branch: npm test 513/513 (1151 s), test:desktop 39/39, 0 Electron left, 18 fixed screens OK (2026-11-28, commit 7b1fac5). Released 1.8.0: 431/431, 38/38.
Code:    PUBLIC GitHub main = 1.8.0 (7c0c196). claude.ai artifact 6uRy4QMBjvK9Rn5PLedSUq = 1.8.0 (version 13, private, Desert overlook demo kept).
Known:   walking feet slide slightly at heel strike. In 1.8.0 Close-up / Extreme close are not named in the info line or the prompt (fixed on the branch).
         Branch only: a file with pictures re-saved by 1.8.0 loses photos/models that only a picture uses; an animated project in Still mode reopens
         at the start of the shot, so "You changed the set since your last picture" can show although nothing changed.
Next:    Ali runs C9 (Still mode and key selection, on the branch build). On his yes: merge into main, release as 1.9.0, republish the claude.ai page.
         C8 (the 1.8.0 update) still waits. Still Ali's call (old phase 4): steps vs Editor/Top/Camera, Take menu placement; the audit's "bolder idea".
Not yet tried by Ali: Still mode; selecting several keys; the 1.8.0 update from an installed copy; the quick tour.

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
- Headless Edge does not scroll on a real mouse wheel while a mouse button is held -> a check for "the wheel is blocked during a drag" dispatches a cancelable WheelEvent and reads `defaultPrevented`.
- To build another commit without touching a checkout: `git archive <commit> src build.mjs package.json | tar -x -C <scratch>`, link node_modules there (`cmd /c mklink /J`), `node build.mjs`. Used for the real 1.8.0 build in the round-trip check.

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
| Still mode + key selection: smoke + desktop | `npm run build && npm test`, `npm run test:desktop` | all pass | Claude | PASS 2026-11-28 (513/513, 39/39) on claude/still-mode-build-2e08d7 (7b1fac5) |
| Ali's four still jobs by hand | real clicks on the built page (one picture; one reference picture; start + end frame; several frames) and an animated project to Still and back | each job ends in its file; the project is unchanged | Claude | PASS 2026-11-28 (28/28 steps; 5, 6 and 8 clicks for jobs 1-3) |
| Round trip through 1.8.0 | file with pictures: new build -> real 1.8.0 build -> new build | pictures, order, times, mode kept | Claude | PASS 2026-11-28 (14/14), one limit: 1.8.0 drops a photo only a picture uses |
| Ali's Still mode check | checklist C9 | all items OK | Ali | not run |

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
- C9: Still mode and key selection, branch claude/still-mode-build-2e08d7 (commit 7b1fac5 or later). Steps in the Handoff section. Result: (waiting)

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
| N-024 | 2026-11-27 | Still mode, in his words: "Sometimes I only want to work on static frames." ... "think of it as a photographer on set" ... "every time I capture a frame, it is stored on a film strip instead of a timeline" (full quotes at the top of the design doc). On the sketch: "Looks good!" On the design: "design approved". On where to build: asked "Should we build this is a separate session, or here?" | built 2026-11-28 on branch claude/still-mode-build-2e08d7, awaiting C9 (not merged, not released). His first reaction to the sketch, kept as the rule for the build: "It's a bit too complex and busy .. simplify it." Calls made for him: listed under "Rulings" in the 2026-11-28 log line |
| N-026 | 2026-11-28 | During the build: "is something wrong here, or all going well?", "whats stuck .. can you continue", and after the usage limit stopped the session: "Yes, finish it" | done 2026-11-28 (nothing was stuck: every piece ends on a 19-minute full test run and a review) |
| N-027 | 2026-11-28 | Asked whether to fix the missing shot-size name for Close-up in the prompt on this branch: "Yes, fix it" | done 2026-11-28 (7b1fac5): the info line and both prompts name Close-up and Extreme close-up; the other sizes read as before |
| N-025 | 2026-11-27 | "how can I delete multiple keyframes at once?" Told there is no way to pick several; offered to add "select several diamonds on the timeline, then Delete" to the list of changes: "Add it." | built 2026-11-28 on the same branch as its own three commits (3099bfb, 7a1dfee, 94ad8ae), awaiting C9 (guessed: Shift is the way in: Shift-click a key, Shift-drag a box; a plain drag still scrubs; retiming several keys together left out) |

### Approved and locked     (changing these needs Ali's yes)
- 2026-11-22 "Approve all": every item in the review checklist, including adding playwright-core as a dev-only test tool.
- 2026-11-24 "Approved, but take these points into consideration": onboarding tour design (docs/superpowers/specs/2026-11-24-onboarding-tour-design.md), including the practice stage and the first-run question.
- 2026-11-26 "How about we do everything?": all 18 findings of UI-AUDIT.md. This changes the 2026-11-26 "one selected look" from an orange ring to a grey ring (#c3c8cf), still one look everywhere (finding 1 said so and asked for his yes).
- 2026-11-27 "design approved": the Still mode design (docs/superpowers/specs/2026-11-27-still-mode-design.md): the Video | Still switch only hides and shows; a frame holds the whole set; the three-button question before an untaken set is replaced; what Still mode hides.

## Lessons
- The claude.ai artifact was edited in another conversation and drifted far ahead of this folder; the desktop app was built from the old code / cause: two copies of the app with no shared source / rule: this folder (GitHub) is the only source; never publish or edit ShotRef on claude.ai without building it from here, and republish from dist/ after changes.
- Desktop tests left 72 Electron copies (288 processes) running, slowing every later run 2-3x / cause: killing only the main process on Windows / rule: kill the whole tree (taskkill /T /F); check `tasklist | grep -ci electron` = 0 after test runs.
- Each review round on file handling found a new way to lose work (open over unsaved, undo past Open, Save as + undo, restored autosave) / cause: file identity and unsaved state interact with undo and autosave / rule: any change to save/open/undo/autosave gets a reviewer and a test per path.
- Each fix's own review caught real problems the fix itself created (backup of a broken autosave lost on quota; IndexedDB clean-up deleting a broken session's photos; keyboard reaching buttons behind the export window; shortcut letters changing a focused dropdown) / cause: fixes that touch storage or keyboard interact with other features / rule: keep a review after every fix and a test for each review finding.
- UI audit fixes 2026-11-27: every one of the 5 tasks came back from its helper with a full test run that had 1-2 failures "re-run alone", and 3 of 5 reviews found a real problem the tests missed (hints cut off in a small window; an invisible faded message swallowing clicks; the left panel jumping under the mouse mid-drag). Helpers also changed content nobody asked for twice (starter people turned into women; a starter walker moved) / cause: helpers finish on a targeted re-run, and design briefs leave room for "improvements" / rule: a task is not done until the FINAL code has one clean full run; keep an independent review per task plus one whole-branch review; say "design only, starter content unchanged" in every brief and have the reviewer check it.
- A helper working in its own copy of the project (worktree) cannot edit the main folder, and needs a link to node_modules / rule: give worktree helpers a task whose files no other helper touches, have them commit there, merge afterwards; remove the node_modules link (cmd //c rmdir node_modules) before the worktree is deleted, or the real node_modules can be deleted with it.
- Mixed CRLF/LF line endings crept into test/smoke.cjs and made diffs unreadable / cause: different editing tools / rule: keep all files LF (check with `tr -cd '\r' < file | wc -c` = 0).
- Still mode 2026-11-28: of 7 tasks, 4 came back from review with a real problem the 500 checks missed (a tile press released outside the strip stopped all small pictures; "clouds drifting" reached the still prompt and a mode switch threw away a typed Video prompt; the quick tour's temporary switch to Video got saved; a key box picked a key hidden under the ruler), and the whole-branch review found one no task could see (a playhead left away from 0 made a static project act animated). One fix created its own problem (a wheel block that could stick) / cause: each helper tests what it was told to build, not what happens around it / rule: keep the review after every task AND after every fix, and have the whole-branch reviewer drive the built page, not only read the diff.
- The account usage limit stopped the session twice mid-task / rule: keep the ledger current after every step and resume the same helper (its reading is saved); a helper cut off before writing leaves the worktree clean, check `git status` first.
- A branch that edits PROJECT.md while main also does will conflict / rule: merge main INTO the feature branch before writing PROJECT.md there, so the hand-off text is written once on top of main's.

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
STATE     1.8.0 is released; GitHub main = 7c0c196; the claude.ai page is 1.8.0 (version 13). Nothing of the work below is in main.
          Branch claude/still-mode-build-2e08d7 (worktree .claude/worktrees/still-mode-build-2e08d7) holds Still mode (design docs/superpowers/specs/2026-11-27-still-mode-design.md,
          plan docs/superpowers/plans/2026-11-27-still-mode.md) and, as its last three commits, selecting several keys on the timeline (N-025). main's 1.8.0 paperwork
          is merged INTO the branch (a79ce88), so the branch merges into main without a PROJECT.md conflict if main has not moved.
CHANGED   See Log 2026-11-28. New in state (all optional): `still`, `frames[]`, `fromFrame`. CLAUDE.md on the branch describes them, the strip, looking, the Still Export step and the key selection.
TESTS     On 7b1fac5: npm test 513/513 (1151 s), test:desktop 39/39, 0 Electron left, npm run visual 18 OK. By hand: four still jobs 28/28; 1.8.0 round trip 14/14.
OPEN      C9 (Ali). Not checked by anyone: the Windows app by hand in Still mode (only the automatic checks ran); the page inside the real claude.ai frame
          (taking, looking at and saving a picture was checked only under an imitated content policy); a lost graphics context while small pictures draw;
          heavy .glb models across many pictures; two monitors, scaled displays, a slow PC, a screen reader.
          Known limits: (1) 1.8.0 re-saving a file with pictures drops photos/models only a picture uses (the picture stays, drawn without them);
          (2) an animated project reopened in Still mode starts at 0 s, so the "You changed the set" question can show when nothing changed
          (a fix would be one saved field for the live playhead); (3) a set that becomes static while already in Still mode keeps its playhead;
          (4) undoing an Open made from Still mode brings the old project back on the Video screen (its pictures are there; press Still).
          Leftovers for Ali's taste: the Export panel's own Take picture button and "Save all" on the strip (both in the approved design) could go.
          .claude/skills/visual-check/SKILL.md still says 8 screens; there are 18.
TRIED     Hiding the strip's Take picture with display:none while looking: the tiles jumped under the pointer; visibility:hidden keeps them still.
          Keying small pictures by the copy text alone: pictures of one set at different times replaced each other; the key is copy text + time.
          Clearing the Video prompt edit on a mode switch: broke "only hide and show"; Still has its own edit slot.
FINDINGS  A frame's scene can be shown to the export renderer synchronously (`withPic`) only if its photos and models were prepared first (`prepPic`); nothing may yield while it is swapped in.
          "Is the live set in a picture" is a comparison of content read through the one loader, with output settings (size, style, guides, grids, depth range) removed.
          The junctions: node_modules in the worktree and in the scratchpad builds are links to the main checkout's; remove them with `cmd /c rmdir node_modules` before deleting those folders.
          The plan's ledger with every review result: .superpowers/sdd/2026-11-27-still-mode/progress.md in the worktree (git-ignored).
NEXT      Ali runs C9. Build: branch claude/still-mode-build-2e08d7, commit 7b1fac5 or later. Open `.claude\worktrees\still-mode-build-2e08d7\dist\ShotRef.html` in Edge or Chrome
          (built 2026-11-28; to rebuild: `npm run build` in that folder). Windows app: `npm run desktop` in that folder.
          Still mode
          1. Top right: click Still -> the timeline disappears; the bottom row says "Pictures you take appear here."
          2. Press 2 Frame, pick a shot size, press the orange Take picture -> "Picture 1 taken" and a small numbered picture lands on the strip.
          3. Change something (another shot size, move the person), Take picture again -> picture 2. Both small pictures show their own setup.
          4. Click picture 1 -> it shows large, "Looking at picture 1", three buttons; the side panels are dimmed. Left/right arrows move between pictures; Esc goes back.
          5. Change the set without taking a picture, click picture 1, Go back to this setup -> a question: Cancel, Don't keep it, Take picture first.
             Take picture first -> the changed set becomes the last picture, picture 1's setup is on stage, the label reads "Live set · from picture 1".
          6. Adjust it and press Replace picture 1 -> picture 1 updates. Ctrl+Z undoes it.
          7. Drag a tile to another place -> the numbers follow. Right-click a tile -> Go back to this setup, Save picture, Delete.
          8. Press 3 Export -> only picture buttons (Save all pictures (zip) in orange, Save picture, Copy picture, Contact sheet) and a prompt with no move and no seconds.
          9. Save all pictures (zip) -> a zip with picture-01.png, picture-02.png... and prompts.txt (one prompt per picture).
          10. Contact sheet -> one page with every picture and its number; Save as PNG.
          11. Click Video -> the timeline, keys, takes and shots are exactly as before; click Still -> the pictures are still there.
          12. File, New, "Walk and talk", click Still, look around the panels -> no Key, Length, Loop, Play, Record or seconds anywhere. Tell me any you find.
          13. Save the project, close the page, open the file again -> it opens in Still with the pictures.
          14. Overall: is the Still screen simple enough? Name anything to remove (candidates: the Take picture button inside the Export panel; "Save all" on the strip).
          Selecting several keys (Video mode)
          15. File, New, "Walk and talk"; open Tracks (bottom right). Shift-click three diamonds -> each gets a white outline.
          16. Press Delete -> "3 keys removed"; the selected person is still there. Ctrl+Z brings the three keys back.
          17. Hold Shift and drag a box over the tracks -> the keys inside are picked. Esc, or a plain click on a track, clears them.
          18. Right-click a picked key -> "Delete 3 keys". Right-click a key that is not picked -> only that key goes, as before.
          19. Without Shift: drag on a track still moves the playhead; dragging a diamond still retimes it.
          Shot size names (both modes)
          20. Press 2 Frame, Shot tab, press Close-up, then Extreme close -> the line over the picture starts "Close-up", then "Extreme close-up"; in 3 Export the prompt starts the same way (not "Shot,").
          Windows app
          21. `npm run desktop`, click Still, File > Export... -> the Export step with the picture buttons (no video window).
          Reply with the numbers that didn't work, and what you saw.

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
- 2026-11-28 Still mode and the film strip (N-024) plus selecting several keys (N-025), on branch claude/still-mode-build-2e08d7 (worktree, cut from feature/still-mode at 98d8044; 18 commits of its own; main's 1.8.0 paperwork merged in at a79ce88); not merged, not pushed, not released, version not raised. Plan docs/superpowers/plans/2026-11-27-still-mode.md, 7 tasks, each built by one helper, reviewed by Opus 5.5, fixed by the same helper, re-reviewed: T1 data (mode field, frames, undo by reference, used assets; Opus high) 444/444; T2 switch and hiding (Sonnet 5.5 high) 449/449; T3 drawing a frame, strip, Take picture (Opus high) 459 then 460/460 after 1 fix round; T4 looking, go back, Replace (Opus high) 470/470; T5 Export step for stills (Sonnet high) 482 then 490/490 after 1 fix round; T6 tour, screens, CLAUDE.md (Sonnet medium) 494 then 495/495 after 1 fix round; whole-branch review (Opus high, drove the built page with 9 probe scripts): "ready after fixes", 0 Critical, 2 Important, fix wave (Sonnet high) 501/501; T7 key selection (Sonnet high) 509, 511, then 512/512 after 2 fix rounds. Final on 94ad8ae: npm test 512/512 (1157 s), test:desktop 39/39 (four runs here; one helper run printed 38/39 once, the failing check was not captured, and it did not recur in seven later runs), 0 Electron left, 18 fixed screens OK (5 new: 14-still-empty, 15-still-strip, 16-still-looking, 17-still-narrow, 18-keys-selected). dist/ShotRef.html 1143 KB (1.8.0: 1107 KB). Checks 431 -> 512 (70 named "still:", 11 "keys:"). Reviews caught what the tests missed: a tile press released outside the strip stopped every later small picture and could reorder on the next click; the still prompt could say "clouds drifting"; a mode switch discarded a typed Video prompt; the quick tour's temporary switch to Video was autosaved, so a Still project could reopen in Video; a playhead left at 2 s made a static project store poses as timed changes and ask "You changed the set" after a reload; three messages named keys and seconds in Still mode; a key box picked a key hidden under the sticky ruler. By hand on the final build (real clicks, headless Edge 1440x900): one picture in 5 clicks (1920x1080 PNG, 519 KB), one reference picture in 6, start + end frame as a zip in 8 (picture-01.png, picture-02.png, prompts.txt), five pictures with the question dialog, Take picture first, Replace, Ctrl+Z, drag reorder, contact sheet (1144x544) and Save all from the strip; Walk and talk with a second take and shot switched to Still, two pictures at 0 s and 4.96 s, go back, undo, back to Video: state identical apart from the pictures, 4 keys before and after. Round trip through a real 1.8.0 build (built from main in the scratchpad): 14/14; limit: 1.8.0 drops a photo only a picture uses (a 212 KB file came back 3 KB). Behaviour beyond the design's letter, all reversible ("Rulings"): `state.fromFrame` is saved and undoable; a Still-mode undo step carries the playhead; the question's buttons follow the app's own dialog order (Cancel, Don't keep it, Take picture first) and "Take picture first" + going back are two undo steps; Save all, the contact sheet and the strip's Save all appear at 2+ pictures; "Copy frame" reads "Copy picture" in Still; some notes are reworded in Still only so no time word shows; the Still prompt box keeps "Rewrite from scene" and its own edit; Save all says in its confirmation when the live set is not in the zip; the P key saves the picture on screen in Still; the editor grid, export grid, guides, size, style and depth range are output choices, not part of a picture; a project with no animation is put at 0 s when Still is switched on; the practice stage disables the switch; the contact sheet captions add shot size and lens; key selection uses Shift (Shift-click, Shift-drag), a 2+ key removal is named "remove N keys" only when keys were only taken away. Parked: the live playhead of an animated project is not saved (reopens at 0 s in Still); a set that becomes static inside Still keeps its playhead; undo of an Open keeps the new screen mode. Not checked: Windows app by hand in Still mode, the real claude.ai frame, a lost graphics context mid-thumbnail, heavy models across many pictures.
- 2026-11-28 (later) Shot size names (N-027, Ali: "Yes, fix it"), commit 7b1fac5 on the same branch: after the Close-up or Extreme close button the info line read "35 mm · eye level" and the prompt began "Shot, 35mm wide lens" (measured the same on a real 1.8.0 build). Cause: describeShot looked for the person by one point at the chest, which a close-up leaves out of the frame. Now a second pass tries the head and body only when the chest test finds nobody, so the six sizes read Wide shot, Full shot, Medium shot, Medium close-up, Close-up, Extreme close-up and every earlier description is unchanged. Reviewed by Opus 5.5 (approved, one test message reworded). 1 new check. npm test 513/513 (1151 s), test:desktop 39/39, 0 Electron left, 18 screens OK, four still jobs by hand still pass. Not changed: a person hidden with the eye icon is still counted for the size (same in 1.8.0).

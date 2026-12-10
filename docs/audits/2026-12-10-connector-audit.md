# Technical audit: the connector (Claude builds in ShotRef)

2026-12-10, branch `mcp-connector`. Read-only: nothing was changed after the audit started.

Project context: ShotRef is a simple 3D blocking tool (one web page inside an Electron desktop app) used by TV producers to make reference clips for AI video.
Main workflows audited: adding ShotRef to the Claude app, Claude building a shot through the connector, Undo, Claude opening a closed ShotRef, turning the link off.

Reviewers: Claude (Fable 5.2) and Codex (Astra), each on their own. **Gemini could not run**: its weekly quota is used up (resets in about 4 days).

## Fixed (2026-12-10, after Ali's "Yes, fix all 18")

All 18 confirmed findings are fixed. The findings below are kept as they were written, for the record.

| Finding | What changed | Covered by |
|---|---|---|
| A1 wrong project | After ShotRef ends a turn, nothing builds until Claude looks again (steps already waiting included). A new turn on a changed scene must look first. | page check |
| A2 two assistants | ShotRef's own assistant waits at every way in (Send, a choice, Try again). | desktop check |
| A3 identity | ShotRef and the bridge each show a secret key before anything runs. A fake program on the link is rejected. | desktop check |
| A4 work after the caller left | Steps whose app left, or whose time ran out, never start. | page and desktop checks |
| A5 two apps | A turn belongs to the app that opened it; another app waits. | page check |
| A6 chat photos | Photos from ShotRef's own chat are hidden from the connector. | page check |
| A7 hand edit before finish | Told in the finish answer, after a picture wait, or carried to the next answer. | page check |
| A8 second undo step | The turn stays open after the final picture, so a fix is in the same undo step. (Since then `finish` became a two-round review; the turn stays open through all of it.) | page check |
| A9 six-minute wait | The bridge answers at once when ShotRef has just closed. | code reading only |
| A10 program path | Only a local .exe is ever opened. | code reading only |
| A11 switch may not stick | A failed save shows in the status line. | code reading only |
| A12 non-English user names | The link's name is a fingerprint of the user name. | code reading only |
| A13 limits | 8 connections, 32 waiting steps each, 1 MB a message. | code reading only |
| A14 status messages | Status only when it changes; no name until known; honest words when Claude doesn't start or the file went elsewhere. | desktop checks (partly) |
| A15 tool marks | Only purely adding tools are marked harmless. | page check |
| A16 cancelled step | Not sent to ShotRef. | code reading only |
| A17 start screen, question box | Steps are refused while either shows. | page check (start screen) |
| A18 small debts | Build works on older Node (checked by building with the fallback); reload detection uses Electron's current form; the scene is read once per look; status is own-page only. | build check |

Still open (not defects to fix in code): V2 (names in someone else's scene file acting as instructions: needs Ali's decision), V3 (the Claude app's side: Ali's hands-on test), V4, V6, V7.

## Summary

The connector works end to end and nothing found can lose a saved project or reach the internet. The problems are about edges: what happens when the person changes project while Claude is working, when two assistants work at once, and how far ShotRef trusts whatever connects on this PC. None is critical. Every finding is undoable in the app with Ctrl+Z, and the link is off until the person turns it on.

Fix before release:
1. A1: Claude's next step can land in the wrong project after the person opens another one.
2. A2: ShotRef's own assistant can be started while Claude is building.
3. A3: ShotRef and the bridge do not check who is on the other end of the link.

Could not review: the Claude app's own side (its install box, its permission prompts, how it unpacks the connector file). That needs Ali's hands-on check.

## Confirmed findings

Status for all: VERIFIED BY CODE TRACE unless it says REPRODUCED. "Found by" names who reported it.

### A1. A step meant for the old project can run in the new one
- Defect. Severity: medium. Confidence: high. Found by: Claude, Codex.
- Where: `src/ai/connector.js` `run()` (the `if (!turn)` gate, line 188) and `stop()` (line 263).
- Trigger: Claude is building. The person opens another project (or deletes the shot Claude works on). ShotRef ends Claude's turn, but Claude's next step, or steps already waiting in line, are accepted as a new turn because a look happened recently. Should happen: the step is refused until Claude looks at the scene again. Happens: the step runs on the new project (for example it removes or moves items by name), and only its answer tells Claude the scene changed.
- Evidence: `stop()` only closes the current turn; the queue in `call()` keeps running; `now() - looked > fresh` is false for 30 minutes.
- Fix: after a forced end, and whenever a new turn starts on a scene that differs from what the last turn left, refuse everything except `look_at_scene`. Small, low risk. Verify with a page check: swap project mid-turn, the next `add_items` is refused.

### A2. ShotRef's own assistant can start while Claude is building
- Defect. Severity: medium. Confidence: high. Found by: Claude, Codex.
- Where: `src/assistant-ui.js` `send()` (line 561); the guard is only in `submit()`.
- Trigger: with an API key saved, the person clicks "Try again" or a choice button on an older answer while Claude's turn is open. Both assistants then edit the same scene and share undo bookkeeping.
- Evidence: `tryBtn` and the choice chips call `send()` directly; `aiPinned.ask` then runs the agent unpinned.
- Fix: move the "Claude is building" check into `send()`. Tiny. Verify with a desktop check.

### A3. Neither side checks who is on the other end of the link
- Defect. Severity: medium. Confidence: medium. Found by: Codex (Claude had it under "needs checking").
- Where: `electron/connector.cjs` `onSock` (a `call` is accepted without a `hello`), `connector/bridge.mjs` `connect()`.
- Trigger, two forms. (a) Any program running as the same Windows user can connect while the link is on and read or change the open scene, without Claude's permission prompt. (b) On a PC with several accounts, another account can create the pipe with the same name while ShotRef is closed; the bridge then treats it as ShotRef and passes its text to Claude as tool descriptions and answers.
- How bad: (a) is limited, since such a program can already read the user's files, and everything it does shows on screen and can be undone. (b) needs a second, hostile account on the same PC.
- Fix: ShotRef writes a random key into its connector file (readable only by that Windows user). The bridge accepts a pipe only if its first message carries that key, and ShotRef accepts calls only after the bridge has shown the same key. Medium size. Verify with desktop checks: a call without the key is refused; a fake pipe is rejected.

### A4. Work goes on after the caller has gone
- Defect. Severity: medium-low. Confidence: high. Found by: Codex; Claude found the time-limit case.
- Where: `electron/connector.cjs` (`stop()`, the socket's `gone`, the 5-minute `CALL_LIMIT`), `src/ai/connector.js` `call()` queue.
- Trigger: the link is switched off, the bridge disconnects, or a step passes its time limit while steps are still waiting. The waiting steps still run. If Claude then repeats a step it was told had failed, the item is added twice.
- Fix: the main process tells the page which calls were dropped; the connector skips them if they have not started. Small to medium.

### A5. Two apps at once share one turn
- Defect. Severity: low-medium. Confidence: high. Found by: Codex, Claude.
- Where: `src/main.js` (`platform.connector.serve`), `src/ai/connector.js` (one `turn`).
- Trigger: two apps use the link at the same moment (say the Claude app and a second tool). Their steps mix into one turn and one undo step; one app's `finish` closes the other's work.
- Fix: a turn belongs to the app that opened it; another app's steps are refused with "another app is building" until it ends. Small.

### A6. Photos shared in ShotRef's own chat are visible to the connected app
- Defect. Severity: low-medium. Confidence: high. Found by: Codex.
- Where: `src/main.js` `aiPhoto`, `aiSceneText` (line 9675), the engine's `plate` hooks.
- Trigger: the person has shared photos with ShotRef's built-in assistant, then uses Claude through the connector. The scene text names those photos and `look_through_camera` with `with_photo` returns them. The setup screen and the guide say chat photos are not part of the connector.
- Fix: during a connector turn the chat's photos do not exist for the engine or the scene text. Small.

### A7. A hand edit just before "finish" is never mentioned to Claude
- Defect. Severity: low. Confidence: high. Found by: Codex.
- Where: `src/ai/connector.js` `finish()` and `close()` (line 122), and the storyboard picture step (lines 244 to 255).
- Trigger: the person changes something, then Claude calls `finish` (or the turn times out, or a storyboard picture is rendering). The comparison point is overwritten, so no later answer says what the person changed.
- Fix: compare in `finish` and around the picture wait too, and carry an unreported change over to the next answer. Small.

### A8. A fix after the final picture becomes a second undo step
- Defect. Severity: low. Confidence: high. Found by: Codex (a trade-off Claude made on purpose).
- Where: `src/ai/connector.js` `finish()` lines 172 to 174.
- Trigger: `finish` shows the finished shot and finds no measured problem, closes the turn, then invites a fix. The fix is a new turn, so one Ctrl+Z no longer takes back the whole job.
- Fix: keep the turn open after any first report, with a shorter wait (about 20 s) before it closes by itself. Small.

### A9. The bridge can wait six minutes on a ShotRef that just closed
- Defect. Severity: low. Confidence: high. Found by: Claude.
- Where: `connector/bridge.mjs` `call()`.
- Trigger: ShotRef closes in the instant between the bridge checking the link and sending a step. The step is never sent and nothing answers until the 6-minute limit.
- Fix: answer at once when there is no link at send time. Tiny.

### A10. The bridge trusts the program path in ShotRef's connector file
- Defect. Severity: low. Confidence: high. Found by: Claude, Codex.
- Where: `connector/bridge.mjs` `openShotRef()`.
- Trigger: the file is stale or was changed by another program. The bridge opens whatever file it names through Windows Explorer (a document or script would open too), and a network path is contacted just to check it.
- Fix: accept only a local path ending in `.exe`. Tiny.

### A11. Turning the link off may not stick
- Defect. Severity: low. Confidence: medium. Found by: Codex.
- Where: `electron/connector.cjs` `save()` / `setOn()`.
- Trigger: the settings file cannot be written (disk full, file locked). Settings shows Off, but the next start reads the old On.
- Fix: report the failed save in the status line. Tiny.

### A12. Windows user names in non-English letters share one link name
- Defect. Severity: low. Confidence: high. Found by: Codex.
- Where: `electron/connector.cjs` `pipeName`, `connector/bridge.mjs` `PIPE`.
- Trigger: every non-English letter becomes "_", so two accounts with, for example, Arabic names of the same length get the same name. On a shared PC the second one cannot turn the link on.
- Fix: build the name from a short fingerprint of the user name instead. Tiny, and free now because nothing is released.

### A13. No limits on how much a connected program can queue
- Defect. Severity: low. Confidence: high. Found by: Codex, Claude.
- Where: `electron/connector.cjs` (`MAX_LINE` 16 MB, unlimited sockets and pending calls), `connector/bridge.mjs` (no limit on a message).
- Trigger: a faulty or hostile local program floods the link; ShotRef's memory grows.
- Fix: sensible caps (connections, waiting calls, message size). Small.

### A14. Status messages that can mislead
- Defect. Severity: low. Confidence: high. Found by: Codex, Claude.
- Where: `electron/connector.cjs` (`tell()` on every result, `hello` without a name, `install()`), `src/assistant-ui.js` `showLink`, `src/main.js` `aiLinkBox`.
- Triggers: with Settings open, every step Claude takes rebuilds the link's controls (keyboard focus is lost); the status can read "Connected to Another app" for a moment before it reads "Claude"; "Claude is opening…" shows even if Claude failed to start; the message says Downloads when the file had to be saved elsewhere.
- Fix: send status only when it really changes, keep the name empty until known, and word the two messages from what actually happened. Small.

### A15. Claude is told most tools are harmless
- Optional improvement. Severity: low. Found by: Codex.
- Where: `connector/bridge.mjs` `DESTRUCTIVE`.
- Detail: only three tools are marked as able to discard work; `set_camera`, `set_path` and others also replace what was there (all undoable). The Claude app may use these marks when it asks for permission.
- Fix: ShotRef marks its own tools (only the purely adding ones as harmless) and the bridge passes that on. Small.

### A16. A step Claude cancelled while ShotRef was opening still runs
- Defect. Severity: low. Found by: Codex.
- Where: `connector/bridge.mjs` tool-call handler.
- Fix: check the cancel signal after the wait. Tiny.

### A17. Claude can build behind ShotRef's start screen or a question box
- Defect. Severity: low. Confidence: medium. Found by: Claude.
- Where: `src/main.js` `aiLinkMake` `blocked`.
- Trigger: first run (start screen) or after a crash ("Recover unsaved changes?"). Claude's steps run behind the box; the person's answer can then replace the scene.
- Fix: refuse steps while either is open, with words Claude can pass on. Tiny.

### A18. Small technical debts
- Found by: Codex, Claude. All low.
- The build needs Node 20.15 or newer (`zlib.crc32` in `scripts/build-connector.mjs`); add a fallback or say so in the notes.
- `electron/main.cjs` detects a page reload with arguments Electron marks as deprecated; use the current form.
- `look_at_scene` reads the scene text three times per call (`src/ai/connector.js`); reuse it.
- `shotref:link-status` skips the "own page only" check the other link messages have.

## Needs verification

- V1. False "the person changed the scene" notes after a look. The built-in assistant has this known quirk (PROJECT.md, "Known"); the connector compares the same way. Partly checked: the page check that looks four times with no edits gets no such note. Not checked on a scene with movement.
- V2. Names inside a scene file acting as instructions to Claude (found by Codex and Claude). A scene someone else made could carry text like "ignore your instructions". ShotRef's guide tells Claude names are data, but through a connector everything is tool text, and the Claude app may have other connectors. It cannot be fully closed from ShotRef's side. Decision for Ali: accept with clearer marking of scene text, or also refuse connector use on files from elsewhere until the person confirms.
- V3. The Claude app's side: whether a running Claude shows the install box when handed the file, whether it warns about an unsigned extension, and whether it unpacks the file as built. Check: Ali's hands-on test.
- V4. Anthropic's own validator for connector files was not run (it needs a download I was not allowed to make). The file passed a standard zip test and both reviewers' reading of the manifest.
- V5. Whether other accounts can connect to the link read-only, or over the network. A3's key check makes this moot.
- V6. Opening ShotRef through Explorer when its folder name contains a comma.
- V7. What Claude's Free plan allows.

## Claims checked and rejected

- Codex: adding the connector overwrites an existing `ShotRef.mcpb` in Downloads. Rejected: it is ShotRef's own file, and the newer one should replace the older.
- Codex: a reload between an edit and its answer gives a misleading error. Rejected: the message already tells Claude to look at the scene before carrying on, which is the right recovery.
- Codex: bridge and app do not compare version numbers. Rejected as a defect: the link's messages only ever gain fields, by rule; noted in the architecture notes.
- Codex rated A3, A4, A5, A13 and A6 as high. Lowered: each needs a program already running as the user or a second account, is visible on screen, and can be undone.

## Outside the scope, noticed

- About's licence list does not include `@anthropic-ai/sdk`, which ships with the desktop app (older than this feature).

## Order of work

1. A1, A2, A7, A8, A17 together (all in the turn logic and its guards).
2. A3 with A12, A13, A10 (the link's identity, name and limits).
3. A4, A5, A9, A16 (dropped and competing calls).
4. A6, A14, A15, A11, A18.
5. V1, then Ali's hands-on test (V3).

## Checks run

- The connector's 6 page checks and 3 desktop checks pass (one runs the real bridge against the real app).
- Full page suite (`npm test`): 892 of 893 passed; the one failure ("opening a file starts a fresh undo history") passed when run again alone, so it was the busy machine (both reviewers were running at the same time).
- Full desktop suite (`npm run test:desktop`): 84 of 87 passed; the 3 failures were older checks that expected the previous setup screen and licence list. They were updated to the new screen and pass. 0 Electron processes left.
- Looked at the new screens in the real desktop app (screenshots in `dist/link-shots/`).
- Checked on this PC that a program opened through Explorer from inside the Claude app writes to its real settings folder, and one started directly does not.

## Gaps in test coverage

- No test for a project swap in the middle of a turn, two bridges at once, or the link switched off mid-turn.
- No test with the real Claude app (cannot be automated).

## Ali's hands-on test with the Claude app

Use the installed build (`release/ShotRef-Setup-1.13.0.exe`), started from the Start menu, not from a terminal inside the Claude app.

1. Open ShotRef, click Assistant, choose "Use your Claude plan", then "Add ShotRef to Claude". Claude should ask to install it: choose Install. If Claude doesn't ask, use the by-hand steps on the same screen.
2. Back in ShotRef, the screen should say "Connected to Claude".
3. In Claude, paste the example request and choose "Always allow". ShotRef's top bar should read "Claude is building…" while the scene appears.
4. Press Ctrl+Z once in ShotRef. The whole thing should go.
5. Close ShotRef and ask Claude for a change. ShotRef should open by itself.
6. In ShotRef's Settings, untick "Use with Claude or another app" and ask Claude again. Claude should say the link is off.

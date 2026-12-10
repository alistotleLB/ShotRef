# Use ShotRef with a Claude or ChatGPT plan (the connector)

Plan written 2026-12-10. Branch `mcp-connector` (from `ux-1.13`, which holds the unreleased 1.13.0). Target version 1.14.0.

## What Ali asked for

"I want users who do not have an API key to be able to use the AI assistant."

Decisions Ali made on 2026-12-10:

- Build the connector (MCP) first. Sign in with ChatGPT comes later, if at all.
- If ShotRef is closed when Claude needs it, open it.
- No offer to move the window for a side-by-side layout.
- Check what Claude's Free plan allows before promising it.
- Build on Fable 5.2, then run a technical audit.

## What the user gets

Someone with a Claude plan and no API key opens the assistant in ShotRef and picks "Use your Claude plan". ShotRef hands the Claude desktop app a small connector file. From then on they type in Claude, and Claude builds the scene in ShotRef while they watch. Their plan pays; ShotRef never sees an account, a key or a bill.

The API-key assistant stays exactly as it is. Both use the same building tools.

## What is checked and what is not

Checked on this PC:

- The Claude desktop app here is the Microsoft Store kind (packaged). It registers no "open with" for connector files, so a double-click does not install one.
- It does install a connector file handed to it when it starts (its start-up code looks for `.mcpb` files it was given). Whether it also does so when it is **already running** is not proven. So the setup screen always shows the by-hand way too: Claude > Settings > Extensions, drop the file in.
- A packaged Claude keeps its own private copy of files written under AppData. So the connector only ever reads there, and it opens ShotRef through Windows Explorer, which starts ShotRef as a normal program with its normal settings.
- Claude ships its own Node, so users install nothing else.

Not checked, and said so in the app's words where it matters:

- **ChatGPT desktop is not installed on this PC.** The connector uses the standard protocol, so it should work, but the ChatGPT steps cannot be tested here. They ship as "Other apps (Advanced)" with a command line to copy, clearly marked untested, until Ali or a tester confirms them.
- **Claude's Free plan.** Anthropic's pages do not say which plans may use local connectors. The setup screen says "Needs the Claude desktop app" and makes no promise about Free.
- **A photo pasted into Claude's chat cannot reach ShotRef.** Claude gives tools text only. Matching a photo still works with the API-key assistant, and with a location photo already loaded in ShotRef.

## How it works

```
Claude desktop app  <-- MCP over stdio -->  bridge (small script, runs in Claude's own Node)
                                               |
                                               |  named pipe on this PC, one JSON line per message
                                               v
                                    ShotRef main process (electron/connector.cjs)
                                               |
                                               |  the same IPC route the assistant uses
                                               v
                                    ShotRef page: connector session (src/ai/connector.js) -> engine.run()
```

- **The bridge** (`connector/bridge.mjs`, built to one file, packed as `ShotRef.mcpb`). It speaks MCP to Claude and plain JSON lines to ShotRef. It answers "what tools do you have" by itself, so Claude starting up never opens ShotRef. Only a real tool call opens ShotRef, and only when it is closed.
- **Tools come from ShotRef, not from the bridge.** The bridge carries a built-in copy of the tool list and replaces it with the running ShotRef's list on connect (then tells Claude the list changed). ShotRef updates itself often; the installed connector file does not, so it has to stay small and dumb.
- **The pipe** is `\\.\pipe\shotref-connector-<a fingerprint of the Windows user name>`. Windows lets only the same user write to it. It exists only while the person has the connector turned on in ShotRef (off by default). Added after the audit: ShotRef and the bridge each show a secret key from ShotRef's settings folder before anything runs, so neither can be fooled by another program on the PC.
- **The page side** (`src/ai/connector.js`, pure like `agent.js`) turns loose tool calls into a "turn":
  - calls run one at a time;
  - every request starts with `look_at_scene`, whose answer carries ShotRef's working guide unless Claude says it already has it (Claude's app may cut long server instructions, a tool answer is never cut);
  - the same limits as the assistant (4 looks through the camera, 6 plans from above, per turn);
  - a `finish` tool that is a review of up to four rounds (added on Ali's requests, 2026-12-10), alternating between technical (ShotRef measures the shot and shows it, a moving shot as frames over time; Claude fixes what is wrong) and the look (Claude improves how it looks, from full-size frames); a look round with nothing to improve ends it, and the last call makes the turn one undo step. A turn also ends after 45 seconds with no call (90 during the review);
  - if the person edits by hand meanwhile, their edit wins and the next tool answer tells Claude what changed;
  - refused with a plain reason while a tour, the practice stage, an export, a recording or the built-in assistant is busy.
- **Left out of the connector on purpose:** `remember` (Claude's app has its own memory) and `make_options` (its result is drawn by ShotRef's chat window).

## The screens (in the app's existing look)

1. **Assistant, no key yet:** two choices. "Use your Claude plan" (chat in Claude's app, it builds here) and "Use an API key" (chat here, pay per use).
2. **Set up with Claude:** one picture of the two windows, one sentence, one button "Add ShotRef to Claude". Under it, the by-hand steps with "Show the file". If the Claude app is not found: "Get the Claude app".
3. **Connected:** "Connected to Claude", a first request to copy, and the tip to choose "Always allow" in Claude.
4. **While Claude works:** a quiet "Claude is building…" label; the built-in chat's send box is held.
5. **Settings > Assistant:** connection on or off, last used, Remove. "Other apps (Advanced)" with the command line to copy.

The `design-devibify` skill is read before any of this UI is written. These are panels inside the existing assistant window and Settings, so they follow the look already there.

## Build steps

1. `src/ai/connector.js` and its checks in `test/smoke.cjs` (turns, guide, limits, finish, hand edits, refusals, undo as one step).
2. `electron/connector.cjs` (pipe server, on/off, pointer file, handing the file to Claude), `preload.cjs`, `src/platform.js` (`platform.connector`).
3. `connector/bridge.mjs`, `connector/manifest.json`, a build step that writes `dist/connector/bridge.cjs` and `dist/connector/ShotRef.mcpb`, and `package.json` so both ship beside the app.
4. `src/main.js` wiring and the five screens above.
5. Checks in `test/desktop.cjs`: a real bridge process talks MCP to the real built app through the pipe (list tools, build, look and get a picture back, finish, undo is one step, off means no pipe, opening ShotRef when closed with the launcher stubbed).
6. Notes: `docs/ARCHITECTURE.md` (new "Connector" part), `CLAUDE.md` map, `CHANGELOG.md`, `electron/whats-new.json` (words for Ali to approve), version 1.14.0, `PROJECT.md`.
7. Full `npm run build && npm test` once, `npm run test:desktop`, `npm run visual` and a look at the new screens.
8. Technical audit of the new code: Claude, Codex (Astra) and Gemini each on their own, then one merged report.

One new development-only package: `@modelcontextprotocol/sdk` (the official MCP library), bundled into the bridge file the way `three` is bundled into the page. Nothing new at runtime inside ShotRef itself.

## What Ali has to try by hand at the end

Automated tests cannot click inside the Claude app. A short numbered checklist will cover: adding the connector from ShotRef, the first request, "Always allow", Claude opening a closed ShotRef, and Remove.

## Later, not in this build

- Sign in with ChatGPT (register now; decide once OpenAI's plan route is known to take pictures and tools).
- A lighter assistant on the claude.ai page, on the viewer's own plan.

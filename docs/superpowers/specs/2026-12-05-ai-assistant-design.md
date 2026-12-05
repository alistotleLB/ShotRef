# AI assistant: design

Ali, 2026-12-05: "I upload a photo or a prompt and it creates a scene, including any required models/props. So the program should have a
backend that allows the API to use it to build stuff natively. Models created that are not already part of the original library should be
only usable on the respective projects, and should not be integrated with the main library unless the user selects 'Add this to the main
objects library'." Chat in a popup like a support chat; it asks questions when unclear. Desktop app, his own API key, network allowed.
Later it sits behind a Pro version.

Agreed plan (4 steps): 1. the engine underneath; 2. the chat window and text to scene; 3. photo to scene; 4. creative angles.
This file covers step 1 in full and sketches the rest.

## Shape

```
page (dist/ShotRef.html)                                   desktop main process (electron/)
  src/features.js   hasFeature('assistant'): the one gate
  src/kits.js       custom model recipes (pure)
  src/ai/tools.js   what Claude may call (schemas, pure)
  src/ai/engine.js  runs a call against the scene  <- host hooks from main.js
  src/ai/agent.js   the conversation loop  -- platform.ai.send(request) -->  electron/ai.cjs: key, Anthropic SDK, streaming
```

- **The page never touches the network.** It builds the request (system prompt, history, tools) and hands it to the main process
  through the preload; `electron/ai.cjs` adds the key and the model, calls the API with `@anthropic-ai/sdk`, streams text back as events
  and returns the final message. The renderer's session keeps blocking every request that is not `file:`/`data:`. The page's own rule
  ("a single offline HTML file") still holds: on the web and on claude.ai the assistant is simply not there.
- **The loop runs in the page** (Messages API, manual tool loop): the tools change `state`, which lives in the page. Claude answers;
  each `tool_use` runs through the engine; results go back; repeat until `end_turn`. A question to the user is just a reply that ends the turn.
- **Model:** `claude-opus-5-5`, adaptive thinking, effort `high`, streaming, refusal fallbacks `"default"`. Kept in `electron/ai.cjs` (one place).
- **The key** is typed once in Settings and kept with Electron `safeStorage` (Windows DPAPI) in `userData/shotref-ai.json`. It never
  goes back to the page: the page can only ask "is there a key", set it and remove it.

## One undo step per answer

The engine edits `state` directly (plain JSON, like `normalizeProject`), never through the UI functions (no toasts, no placing mode).
After all the tool calls of one assistant answer, the page calls `syncScene()` and `changed(true, true)` once: Ctrl+Z takes the whole
answer back (its undo title is the usual one, such as "add Man 1 and 5 more"). Each call is all or nothing: one that fails part way
leaves the scene as it was. Practice stage, export, recording and Still mode's look-at block the assistant
(`endPracticeFirst`, and the engine refuses while `exporting || rec`).

## Custom models ("kits")

A model the assistant makes is a **recipe**, not a mesh: a list of simple parts.

```
kit = { id, name, cat: 'Props' | 'Furniture' | 'Vehicles' | 'Nature' | 'Buildings' | 'Shapes',
        parts: [ { shape: 'box'|'sphere'|'cylinder'|'cone'|'capsule'|'torus'|'wedge',
                   size: [x, y, z] (metres), p: [x, y, z] (centre, metres, item space: +Y up, front +Z),
                   r: [x, y, z] (degrees), color: '#rrggbb', glass?: true } ] }
```

- 1 to 80 parts; sizes 0.01 to 60 m; the whole thing is moved so its lowest point stands on the floor.
- **Project only by default:** `state.kits` (new field, only added) holds every recipe the project uses. Items are `type: 'kit'` with
  `opts.kit = <kit id>`. A project file carries its recipes, so it opens anywhere, with or without the assistant (the free version too).
- **Main library:** right-click a custom item -> "Add this to the main objects library" copies the recipe to `localStorage`
  `shotref.kits` (per computer, like My sets). The Add panel then lists it under "My models" in every project; adding one copies the
  recipe into that project's `state.kits` (so the file stays self-contained). "Remove from my models" (the ×) takes it out of the library
  only. Until then a recipe shows only under "This project" in the Add panel of the project that made it.
- Old builds: an item of an unknown type already loads and is kept (normalizeProject keeps any type string); it just draws nothing.

## The building actions (tools)

All positions are metres, +Y up, characters face +Z, turns in degrees (yaw, 0 = facing +Z). Items are named by id or by exact name.

| tool | what it does |
|---|---|
| `look_at_scene` | the scene as text: settings, every item (id, name, type, place, turn, size, colour, pose, path), camera, shots, custom models, the catalogue and poses |
| `add_items` | several items at once: type (catalogue or a custom model id), name, place, turn, scale, colour, and for people body/height/pose |
| `change_items` | change name, place, turn, scale, colour, pose, visible, convertible/police/light |
| `remove_items` | by id |
| `set_path` | a move over time: points `{t, x, z, y?, turn?}`; for a person `pose: walk|run` and an even pace |
| `make_model` | a new custom model recipe (above), project only; returns its id |
| `set_camera` | a still framing: position, aim (a point or an item), lens mm, roll; clears the move |
| `set_camera_move` | keys `{t, position, aim, lens}`; feel; follows an item if asked |
| `set_scene` | length, light (`studio/day/overcast/sunset/night`), clouds look, aspect |
| `add_shot` | a new shot from the current framing (or a copy), made active |

Each call checks its input and answers with a short plain result ("Added Man 1 (abc123) at 0, 0, 2") or an error the model can act on.
Nothing in a tool result is ever put into the page as markup.

## Pro later

`src/features.js` exports `hasFeature(name)`. Today `assistant` is on in the desktop app and off elsewhere. A Pro licence check later
changes only that file (and its main-process twin). Everything the assistant builds is ordinary project data, so the free version opens it.

## Not in step 1

The chat window (step 2), photos (step 3), angle suggestions (step 4). Step 1 ends with the engine, kits in the Add panel and the
library, the key in Settings, and one end-to-end request driven from the test hook `__shotref.ai`.

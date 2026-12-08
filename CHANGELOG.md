# Changelog

Developer notes on each milestone, newest first. What users see after an update comes from `electron/whats-new.json`, written at release time (the `release` skill), which also raises the version in `package.json`.

## Unreleased (next: 1.12.0)

### "Show me options" for the assistant, as trial takes (2026-12-08)
- An **Options** toggle in the chat box (or asking in words) makes the assistant build 2 or 3 clearly different versions, each a take ("Option A: Through the door"), ending on the one it recommends. A bar on top of the timeline switches between them (A | B | C) and ends them: Keep option B (B takes the first take's place and name), Keep all as takes, or Discard all; each is one undo step, and the bar waits while an answer runs (`make_options`, `#optBar`; Ali chose direction C, trial takes).

### Memory between chats for the assistant (2026-12-08)
- A Memory page in the chat popup (Chat | Memory): notes about you (kept on this computer) and for this project (saved in the file), each with edit, remove and Add a note, an on/off switch, and Forget everything. When the assistant keeps a note, the chat says "Remembered about you: … Undo". Notes about you live in the app's data folder, read and written by the main process; a damaged file is set aside and memory turns off (`remember`; Ali chose direction A with C's Undo line).
- Reviews for both: Codex Astra (13 findings) and Fable (9), checked against the code: 20 fixed, 2 answered with honest wording instead (a chat that already saw notes keeps them until a new chat); Gemini was out of weekly quota.

### Tried and undone: a cheaper cache and pictures sent once (2026-12-08)
- Undone after paid runs ($1.65): the seal cost more than the 5-minute cache saved (Anthropic rewrote the whole chat at the hour price), and the missing-picture fallback broke the chat (the model's saved thinking is bound to the earlier messages). The cache is an hour again and pictures go inline, as in 1.11.0. Details: the spec's Outcome.
- What was built (ea20eb1):
- The chat's moving cache entry is kept 5 minutes inside an answer (stored at 1.25x instead of 2x); the reply that ends an answer is sealed for an hour by one more request with `max_tokens: 0`, asked for by the page (only it knows which reply ends the answer), skipped when the chat's 5-minute entries may have run out, stoppable, and its cost counted in the chat's (`electron/ai.cjs`, spec `docs/superpowers/specs/2026-12-08-ai-cache-and-files-design.md`).
- The assistant's own look pictures go up once with the Files API and are sent as file references; failures, slow uploads and missing files fall back to inline pictures; uploads are deleted at quit, at the next start, and when the key is removed or replaced.
- Not measured yet: the saving needs a paid run (Ali's yes first). Reviews: Codex Astra (9 findings) and Fable (9), checked against the code.

### Checkpoints within an answer for the assistant (2026-12-08)
- `checkpoint {action: save | restore | list, name}`: the assistant keeps a good state and goes back to it exactly in one call; never past the person's own edit or Undo (seen through the undo step's lasting id), gone when the answer ends, and the answer stays one undo step (none when it ends where it began). Reviews: Codex Astra (8 findings) and Fable (5), checked against the code.

### Walks round furniture and a plan from above for the assistant (2026-12-08)
- `set_path` points can name an item (`to`, with `side`, `gap`, `offset`): "walk to the door", "round the back of the table". People's paths go round still furniture and people by themselves (`avoid`, on by default for people), step out of a sofa they stand in, walk over stairs, and the answer says what each path goes round, what it still touches, and what moving thing it passes close to (`src/ai/route.js`).
- `look_from_above`: the set drawn from straight above as a plan (grid, footprints, names, the camera and the floor its frame takes in, paths with times). Quick, not one of the four looks, at most 6 per answer.
- Reviews: Codex Astra (19 findings) and Fable (25 findings), every one checked against the code; Gemini was out of weekly quota.

### Placing by relationship and arrangement for the assistant (2026-12-08)
- `add_items` and `change_items` place an item by another instead of x and z: `next_to` with `side` (its own sides, screen-left/right, nearer, farther, or `on` top), `gap` (clear metres, edge to edge) and `offset`, or `between` two items; `facing` turns it to an item, the camera, the same way or away. `arrange` places all of a call's items as a `row`, `grid`, `around` (following an item's outline, or a circle with `arc` and `toward`) or `scatter`, with `spacing` and `loose` (a fixed seed: the same call lands the same). ShotRef measures the drawn footprints (`aiFootprint`, pure maths in `src/ai/arrange.js`) and answers with where each landed, plus any footprints that overlap at 0 s. On the test set (paid runs, requests 6 crowd and 8 coverage, one run each): $1.67 to $1.32, 363 s to 254 s, output tokens -35%, the same problems left (1, a framing note).

### Adaptive effort, the new default (2026-12-08)
- Settings > AI assistant > Effort gains **Adaptive (recommended)**: each answer plans at high, and the routine steps after it run at medium (routine rounds, below). Medium, High and Extra high stay as they were, and a choice already made is kept. On the test set (paid runs, requests 1 and 4): $1.13 to $0.95, 272 s to 204 s, no more problems left. The agent now reads `routine` when a chat starts, like the model and effort.

### Camera solvers for the assistant (2026-12-08)
- `set_camera` frames a person by goal (side, height, distance, where the eyes land, others to keep in frame) and matches a photo from marked heads, feet and horizon: ShotRef places, aims and picks the lens, and answers with where everyone lands. New read-only tool `try_cameras` compares up to 6 framings by their numbers, without pictures. Pure maths in `src/ai/solve.js`.

### Lower effort on routine rounds (2026-12-08)
- The agent's `routine` option: after an answer's first round, fix-ups and the final check's round run one effort level lower through per-message effort, keeping the cache. Switched on in the app as the Effort setting's Adaptive choice (above).

### Tool timing in the usage log (2026-12-08)
- Each tool call the assistant runs is timed inside ShotRef (renders and pictures included, the final check's picture as `final_look`), and the usage log records the times with the next request, with `gap` (ShotRef's time between a reply and the next request) and `delta` (time to the first word). Numbers and ShotRef's own tool names only; nothing of it goes to Anthropic.

### The assistant's test set (2026-12-08)
- `scripts/ai-bench.cjs`: 12 fixed requests run through the real assistant, quietly, with a side-by-side report of two runs (problems left, rounds, looks, tokens, dollars, time).
- Two made-up, AI-generated sample photos for the photo-match requests (`test/fixtures/bench/`).

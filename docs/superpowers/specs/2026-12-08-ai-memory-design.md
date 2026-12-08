# Memory between chats (design)

Date: 2026-12-08. Step 4 of the seven assistant improvements. Ali chose direction A (a Memory page in the chat popup) plus C's
"Remembered … Undo" line in the chat (mockups: `docs/mockups/ai-memory/`), and the storage as proposed: "Yes, as proposed".

## What the person sees

- The popup's header gets a **Chat | Memory** switch (the setup screen, with no key, has no Memory page).
- **Memory page**: a "Remember between chats" switch; **About you** (on this computer) and **This project** (saved in the file), each a
  list of notes with edit and remove (shown on hover and keyboard focus) and an "Add a note" field; **Forget everything** at the bottom
  (asks first, in ShotRef's own dialog). Empty lists say what fills them. With memory off the lists stay visible but dimmed, with one line
  saying the assistant neither reads nor keeps notes.
- **In the chat**: when the assistant keeps a note, a line under its answer: "Remembered about you: …" or "Remembered for this project:
  …" with **Undo** (removes that note).

## Where it is kept

- **About you**: `userData/shotref-ai-memory.json` (`{ version: 1, on, notes: [{ id, text }] }`), read and written by the main process
  (`electron/ai.cjs`, IPC `shotref:ai-memory` / `shotref:ai-memory-set`). The switch lives there too. Desktop only, like the assistant.
- **This project**: `state.aiNotes` (`[{ id, text }]`), saved in the .shotref file, autosaved, in Recent projects. Not an undo step: the
  history snapshot leaves it out and an undo keeps the current notes (as Still mode's `still`), takes and pictures don't own it
  (`PIC_NOT_OWN`), and the engine's all-or-nothing snapshot and checkpoints leave it alone. `normalizeProject` keeps at most 30 notes of
  at most 300 characters. Older builds keep the field untouched (unknown state fields pass through).
- At most 30 notes in each list, each at most 300 characters.

## How the assistant uses it

- The agent puts the notes in front of a message when they differ from what this chat last saw (the first message of a chat; again
  only after a change), as text: "What you remember …" with each note's id. Memory off sends nothing (and says so once if it was on).
- Tool `remember { action: add | forget, about: person | project, note, id }`. The tool description says when: a lasting preference or
  fact the person states or confirms (framing, lens habits, names), never details of the scene itself. Refused while memory is off.
- Not a scene change: no undo step; a project note marks the project unsaved.

## Tests

Smoke: `remember` adds, forgets and refuses (off, too long, 31st, unknown id); the notes reach the first message and again only after a
change; undo keeps `state.aiNotes`; a saved file and a take switch keep them; `normalizeProject` repairs them. Desktop: the memory file
is written and read back by the main process; the Memory page shows both lists, adds, edits, removes, and Forget everything clears
both; the chat's "Remembered … Undo" line removes the note.

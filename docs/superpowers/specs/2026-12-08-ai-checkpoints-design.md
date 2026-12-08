# Checkpoints within one answer (design)

Date: 2026-12-08. Step 3 of the seven assistant improvements Ali picked (PROJECT.md NEXT: "checkpoints within an answer").

## Why

Part way through an answer the model often has a good state (the blocking reads well, the framing works) and then tries something that
makes it worse: a camera move that loses the subject, a crowd re-blocked into a tangle. Today it can only fix forward, step by step,
spending rounds and looks to get back to what it had. A checkpoint lets it keep the good state and go back to it in one call.

## The tool: `checkpoint`

- `{ action: 'save', name }`: keeps a copy of the whole scene as it is now (`host.snapshot()`: items, camera, shots, takes, pictures,
  light) under that name (a short word; saving the same name again replaces it). At most 8 per answer.
- `{ action: 'restore', name }`: puts the scene back exactly as it was at that checkpoint. The answer says which lines of the scene
  text changed back (the same "Lines now gone / Lines now" form the person's edits use, so the model's picture of the scene stays right).
- `{ action: 'list' }`: the checkpoints of this answer, oldest first; a stale one says it can't be gone back to.

Rules:

- **One answer only.** Checkpoints are dropped when the answer ends (`engine.finish(true)`), and a name from an earlier answer is
  refused in plain words ("checkpoints last for one answer").
- **The person's edits are never undone.** When the person edits the scene by hand (or presses Undo) while the answer works, every
  checkpoint saved before that is marked stale (the engine sees an undo step that isn't its own, by its lasting id; the agent's
  scene-text watch also tells it, `engine.handEdited()`), and restoring a stale one is refused:
  "the person changed the scene by hand after this checkpoint, so going back would undo their change: fix it forward instead."
- **Undo stays one step.** A restore is an ordinary change inside the answer: the answer's undo steps are still squashed into one at
  the end, so Ctrl+Z takes the whole answer back; an answer that ends where it began leaves no step.
- A restore changes the shot's picture, so the final look still happens if the model hasn't looked since.
- Custom models made after a checkpoint and dropped by a restore go at the end of the answer like any unused model.
- Photos (assets) added after a checkpoint stay in the project's assets; only the scene's use of them goes back.

## Prompt

No prompt line: the tool's description says when to use it (once something works, before a risky change), and the prompt is at its
length cap.

## Tests

`AI checkpoint`: save, change, restore gives the same scene (state JSON equal); the answer names the changed lines; a stale checkpoint
after a hand edit is refused and changes nothing; restore of an unknown name and a ninth save are refused, saving over a name is not;
checkpoints are gone after the answer ends; the answer is one undo step.

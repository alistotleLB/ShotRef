# Real look, Check my shot, and prompts that stay with their shot

Asked for by Ali on 2026-12-24 ("i love them. Let's implement both."). Layout, chosen by Ali on 2026-12-24: direction A for both (`docs/mockups/real-look`, `docs/mockups/check-shot`), plus the upload list from Real look's direction C. All of it is in Simple mode, offline, in every version.

## Real look
- Every person, vehicle, prop and model can say who or what it really is: words (up to 300 characters) and one optional photo.
- Stored on the item: `real: { text, photo }`, both optional, `photo` an id in `assets` (kind `image`). Undo, duplicate, takes, shots, templates and Still pictures carry it like any other field. `normalizeProject` checks it; `usedAssetIds` counts the photo. Older builds ignore it.
- In the prompt it is one block after the opening line, only for items seen in this shot: "The man in a blue top should look like the person in Image 1: tired detective, 50s, grey wool coat." The rest of the prompt keeps naming the figures as they look, so the two can be matched.
- Two figures the words can't tell apart (same body, same top) get where they are at the start as well ("on the left"); if that fails too, the panel says to change a top's colour.
- Photos are numbered per shot, in the order they are first named. The same photo on two items is one number. The export hands them over as "Image 1 - Detective.jpg", and says which to upload. The frame pack zip holds them too.
- No photo: words only, no "Image" in the prompt. Photo only: "should look like the person in Image 1".
- A photo that can't be read says so and changes nothing. A late decode after the item was deleted, or the project swapped, is dropped.

## Check my shot
- Runs `aiScanShot()` (no AI, no network) on the active shot, for everyone. Entering, leaving and "fine if meant" notes (rank 5) are left out.
- Each finding: a small picture at its worst moment, the time, one short sentence for a person (not the assistant's wording, which holds tool terms). Worst first, three shown, the rest behind "Show 4 more".
- Click: the camera view goes to that moment, and the row says what to do, with a button to the item (selecting it straight away would close the Export panel and the list with it). "It's fine" hides it for this shot, stored with the shot, with a way to bring the hidden ones back.
- Never blocks or delays an export.
- After an edit the list says the shot has changed and offers Check again; it never shows old findings as current.
- Nothing found: "No problems found", and what was checked. If only every 2nd or 3rd frame was checked (long, busy shots), it says so.
- It checks for technical mistakes only, and the text never says a shot is good.

## Prompts that stay with their shot (bug)
- Today one unsaved variable (`promptEdit`) holds the edited video prompt: it shows on every shot and is lost on reopening (reproduced 2026-12-24).
- An edited prompt is stored with its shot, saved in the project, and is one undo step per edit. A new or duplicated shot starts with a freshly written one.
- When the scene has changed since the edit, the box says so beside Rewrite from scene. Nothing is rewritten by itself.

## Checks to write
Per part: save and reopen; undo; shot and take switches; Still mode; an old file; a damaged field; names and looks with markup in them; a slow photo; every message above; the box, the assistant and exports unchanged when nothing is filled in.

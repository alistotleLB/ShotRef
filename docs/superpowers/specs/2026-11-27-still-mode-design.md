# Still mode and the film strip: design

Date: 2026-11-27. Owner: Ali. Status: approved by Ali on 2026-11-27 ("design approved").
Base: `main` after the UI audit merge (89a3469 or later). Ships after 1.8.0, as its own version.

## Intent and why

Ali sometimes makes only still frames, not moving shots. Today a stills job still carries the
whole animation kit on screen (timeline, camera moves, Set start / Set end, Record).

His words:

- "Sometimes I only want to work on static frames. Would it be useful to have an interface setting
  that would hide everything related to animation and camera movement, and only focus on creating
  static frames?"
- "I want Still and Video modes to be interchangable. It is merely an interface level adjustment."
- "Basically think of it as a photographer on set. I create the scene, more the frame the shot,
  take a picture. Then adjust the camera and take another picture, then adjust the scene and take
  another picture. And every time I capture a frame, it is stored on a film strip instead of a
  timeline."
- On an old frame: "Option B .. I want it to remember the set, in case I want to make adjustments."
- On not losing the current set: "how about we warn the user, and offer taking a snapshot of the
  current setup before changing to a previous one?"

What the stills are for (his list):

1. One image for an image generator.
2. One reference image for a video generator (a static video).
3. A start frame and an end frame for a video generator.
4. Several frame references for a multi-shot video.

So the number of frames is the only difference between his four jobs: one, two, or several.

## Goals

- A visible two-way switch, **Video | Still**, over the same project.
- In Still mode nothing about time is on screen: no timeline, no camera moves, no lengths.
- A photographer's loop: set the stage, press **Take picture**, change anything, take another.
- Every picture lands on a **film strip** where the timeline sits in Video mode.
- Every frame remembers the whole set (people, props, light, sky, camera, lens), so Ali can go
  back to it, adjust, and replace it or take it as a new picture.
- The set on stage is never lost without the user choosing that.
- Saving: one picture, all pictures, a contact sheet, each with a prompt written for a still.

## Non-goals (not in this version)

- Turning frames into a video move (frame 1 as the start, frame 2 as the end of a camera move).
- Names, notes or colours on frames. Frames are numbered by their place on the strip.
- Changing one thing across all frames at once (a shirt colour, a prop).
- Importing outside pictures onto the strip.
- A separate strip per take.
- New keyboard shortcuts, beyond Esc and the arrow keys while looking at a frame.

## Anti-goals (a failure even if it "works")

- Switching modes changes or deletes anything in the project. It may only hide and show.
- An untaken set disappears without a question.
- Any animation word left on screen in Still mode ("Shot 1 · 5 s", Length, Loop, Key, Play).
- The Still screen is busier than the Video screen it replaces. Ali's first reaction to the sketch
  was "It's a bit too complex and busy .. simplify it." before he approved it; when in doubt,
  leave a control out.
- A project saved by this version fails to open in 1.8.0, or an older project fails to open here.

## Constraints

- Everything in CLAUDE.md: one offline HTML file, no network, no `blob:` URLs, `localStorage` in
  try/catch, no `alert/confirm/prompt`, both environments (offline file, claude.ai frame) and the
  Windows app keep working.
- Project files: only add fields. `normalizeProject()` stays the only loader.
- The design rules in CLAUDE.md, and the audit's colour rule: orange is for the main button of a
  step, so **Take picture** is orange and nothing else new is.
- No new test framework or dependency.

## Approaches considered

1. **A film strip of its own (chosen).** A new list of frames in the project. Each frame holds a
   full copy of the scene, made the way a take's copy is made today. Small pictures are drawn from
   the copy the way the Start window draws its starter pictures. Trade-off: frames are independent,
   so a change to the live set does not reach earlier frames.
2. **Reuse takes.** Every picture is a take. Nothing new is stored, but twelve pictures put twelve
   entries in the Take menu in Video mode, and a take saves edits as they happen, so there would be
   no "Replace frame 2 or take as new" choice. Rejected.
3. **Frames as moments on the hidden timeline.** One scene, keys at each frame's time. Ali said no:
   it is not how a photographer thinks, and light, lens and which props exist cannot differ from
   frame to frame. Rejected.

Ali left the how to Claude; approach 1 is Claude's pick.

## The design

### The switch

- `Video | Still`, two segments with an icon and a word each, in the top bar, always visible.
  It must fit at 1100 px wide beside what is there now.
- Stored with the project (a new, optional field; a file without it is Video).
- The mode belongs to the screen, not to the scene. Undo, redo, switching takes and going back to a
  setup never change it. Switching is not an undo step and does not mark the project as unsaved;
  it is written with the next save and with the autosave. (Claude's call.)
- Switching stops playback first. It is refused, with a plain message, while an export or a live
  recording runs. (Claude's call.)
- A new project starts in Video mode. (Claude's call.)

### What Still mode hides

Hidden, never removed from the project:

- The whole timeline row: transport buttons, the time counter, Key, Length, Loop, Tracks, the
  motion feel buttons, pose tags, and the Shots strip.
- The Take menu in the top bar.
- Camera panel: the Move tab (the panel has two tabs, Shot and Lens), Handheld on the Lens tab,
  and Set start / Set end above the picture.
- People and props: path drawing and the controls whose only job is change over time.
- Sky: the Drift row.
- Export: video export, Video options, Frame pack, Every shot.

If the live set already has animation (a project made in Video mode), Still mode shows it at the
playhead's current time and leaves the animation stored. An edit to an item that has keys still
lands as a key at that time, as it does today; nothing is rewritten. Poses and sitting follow the
same rule: a pose picked in Still mode goes through the same path as in Video mode, at the
playhead's time. In a project with no animation that time is 0, so the pose itself is set.
(Claude's call: this keeps "only hide and show" true.)

### Take picture

- One orange button, **Take picture**. It sits above the picture where Set start / Set end sit in
  Video mode, whenever a pane shows the camera. When no pane shows the camera, the same button
  sits at the left end of the film strip instead. Never both at once. (This is the pattern the
  move card already uses.)
- Pressing it adds a frame at the end of the strip: a full copy of the live scene (objects,
  camera, settings, location photo, groups, shots; not takes, not the strip itself, not the
  project name), plus the playhead time.
- Feedback: the new tile appears and is highlighted for a moment, and a short ok message says
  "Picture 3 taken". No flash, no sound.
- It is an undo step.

### What a frame holds, and what stays shared

- A frame holds the set as it was framed: people, props, light, sky, time of day, the camera, the
  lens, depth of field, the location photo, and the aspect ratio (the framing depends on it).
- Output choices are not part of a frame: export size, render style and guides. Saving, the
  contact sheet and Copy picture draw every frame with the current ones, so any frame can be
  saved later at another size or style. Going back to a setup leaves them as they are.
  (Claude's call.)
- If frames have different aspect ratios, the contact sheet fits each one in its cell.

### The film strip

- Sits where the timeline row is. Shown only in Still mode. Kept in the project in both modes.
- Tiles are numbered 1, 2, 3… by position. Each shows a small picture of its frame, drawn through
  the shot renderer from the frame's copy, cached in memory, never stored in the file, and drawn a
  few at a time so the page stays responsive.
- Empty strip: one quiet line, "Pictures you take appear here."
- Many frames: the strip scrolls sideways. No limit.
- Drag a tile to reorder. Right-click (and a small menu button on the tile) gives: Go back to this
  setup, Save picture, Delete. Delete is an undo step and asks nothing.
- **Save all** at the right end, when there are two or more frames.

### Looking at a frame

- Clicking a tile shows that frame large, in place of the live picture, with a label
  "Looking at picture 2" and three buttons: **Go back to this setup**, **Save picture**,
  **Back to live set**.
- The live set does not change while looking. Esc and "Back to live set" leave. Left and right
  arrows move to the neighbouring frame.
- While looking, the panels do not edit the frame. (Builder decides whether they are dimmed or the
  first edit simply returns to the live set; dimmed is Claude's preference.)

### Going back to a setup

- **Go back to this setup** makes the frame's copy the live scene.
- If the live set is in no picture, ask first, in the app's own dialog. "In no picture" means its
  content (what a frame would hold, plus the playhead time) equals no frame on the strip. This is
  a comparison of content, not an edit counter, so undo, delete and replace are handled without
  special cases, and a change of export size, style, guides or mode never triggers the question.

  > You changed the set since your last picture.
  > [ Take picture first ] [ Don't keep it ] [ Cancel ]

  "Take picture first" adds the live set to the end of the strip, then goes back.
  If nothing changed, go back without asking.
- Going back is an undo step, so Ctrl+Z also returns the previous set.
- After going back, the live label reads "Live set · from picture 2", and a second, ordinary
  button **Replace picture 2** sits beside Take picture. Replace swaps that frame's copy for the
  live set. Take picture adds a new frame as always. The Replace button goes away after either is
  used, or when another setup is loaded, or when picture 2 is deleted.
- Selection is cleared and nothing is moved or settled on going back, as when switching takes.

### Export step in Still mode

- **Save picture**, **Copy picture** and the prompt box always act on the picture on screen: the
  frame being looked at, otherwise the live set. This holds for an empty strip, one frame or many.
- **Save all pictures (zip)** saves the strip, and appears when it has two or more frames. It is
  then the main (orange) button; otherwise Save picture is.
- If the live set is in no picture, the panel says so in one quiet line with a Take picture
  button beside it, so Save all never silently leaves the newest setup out.
- The zip holds the pictures as PNG, numbered in strip order (01, 02…), and one text file with a
  prompt per picture.
- Also: Copy picture, Contact sheet (one page with every frame and its number).
- The prompt writer in Still mode describes a still image: no camera move, no duration.
- Size and render style stay behind Change, as today.

### Video mode

Unchanged. The strip is hidden and its frames stay in the project. Frames are not shown anywhere
in Video mode in this version.

### Tours, practice, Windows app

- The quick tour describes the Video screen. Starting it in Still mode switches to Video for the
  tour and switches back when it ends. (Claude's call.)
- Practice mode writes nothing, as today; that includes the strip.
- The Windows app needs no new menu items. "Export…" in the File menu opens the Export step in
  whichever mode is on.

## Data, for the builder

- New, optional, additive fields. The mode is a top-level field of `state` handled like `meta`
  (suggested `state.still`, boolean): saved with the project and the autosave, but never changed
  by `restore()`, by a take switch or by loading a frame, and left out of take and frame copies.
- `state.frames[] = { id, snap, t }`, where `snap` is a JSON string made like `takeSceneJSON()`,
  read back through `takeState()` / `normalizeProject()`. Take copies and frame copies both leave
  out `frames` and the mode (today `takeSceneJSON()` leaves out only `takes`, `takeId`, `meta`),
  and a copy read back that still carries them (one written by 1.8.0) has them ignored.
  `loadScene()` keeps the live strip, so the strip is never per take.
- Undo steps must hold frame copies by reference, the way take copies are held (`snapshot()`,
  `snapPool`), so a step stays small.
- `loadScene()` and `replaceProject()` must carry `frames` correctly: going back to a setup keeps
  the strip; opening another project replaces it.
- Photos and models used only by a frame count as used (saved with the project, kept in autosave).
- `normalizeProject()` repairs `frames` (drops entries that are not objects, fixes duplicate ids,
  keeps an unreadable copy as written and shows that tile as unavailable, like takes).
- Check that 1.8.0 opens a project with frames and saves it back without losing them
  (`normalizeProject()` starts from a copy of the whole state, so it should). That is the whole
  promise for 1.8.0: it may carry the strip inside its own take copies and undo steps, which this
  version ignores on reading.
- Small pictures: `renderStarterPic()` is a starting point only. It draws at time 0 from a state
  with no photos or models; a frame must be drawn at its own time with its photos and models
  loaded, without touching the live scene, undo or autosave.
- `describeChange()` names the new undo steps: take picture, replace picture, delete picture,
  reorder pictures, go back to picture N's setup.

## Left to the builder

Element ids and CSS, the exact icon drawings, the thumbnail size and draw budget, how the large
"looking" picture is drawn (a render of the copy, not a stored image), file names inside the zip,
and the wording of tooltips, within the UI text rules in CLAUDE.md.

## Done means

- `npm run build && npm test` and `npm run test:desktop` pass, with new checks for: the switch
  hides and restores every listed control and changes nothing in the saved state besides the mode
  field; take, replace, delete, reorder; going back with and without untaken changes, each of the
  three answers; undo and redo through all of them; save and reopen with frames; a frame that uses
  a photo or model nothing else uses; Save all; the still prompt has no move or duration words;
  an animated project switched to Still and back is unchanged.
- New fixed screenshots in `test/visual.cjs`: Still mode with an empty strip, with four frames,
  looking at a frame, and at 1100 x 700.
- Ali's four jobs, done by hand on the built page, and a checklist for him.

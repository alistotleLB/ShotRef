# Show me options (design)

Date: 2026-12-08. Step 5 of the seven assistant improvements. Ali chose direction C, options as trial takes (mockup:
`docs/mockups/ai-options/direction-c.png`).

## What the person sees

- **Asking**: an **Options** toggle beside the photo button in the chat box. On, the next message asks for 2 or 3 versions; it turns off
  after sending. Asking in words ("show me a few ways") works too.
- **Trying them**: the assistant builds each option as a take ("Option A: Through the door", …) and ends on the one it would pick. A bar
  under the stage shows while options are open: "Trying options" with a switch **A | B | C** (each with its idea on hover), then
  **Keep option B** (the one on screen), **Keep all as takes** and **Discard all**. Each option is the real scene: play it, move
  around, change it.
- **Keep option B**: B takes the place of the take the options started from (its name and place in the list); the other options go.
  **Keep all as takes**: the options stay as ordinary takes. **Discard all**: back to the take the options started from, the options go.
  Each is one undo step. The switch sits in the bar, not the top bar as in the mockup: one home for everything about the options, next to
  the stage, and the top bar is already full.
- While an answer is under way the bar's buttons wait (disabled).

## How it works

- Each option is a take with `opt: { set, from, letter, idea }` (`from`: the take they started from). Options are open while any take
  has `opt`. No new state key: older builds see ordinary takes.
- Tool `make_options { ideas: [2 to 3 short ideas] }`: refused while options are open, while the person is on another shot, or when a
  take switch would drop unsaved typing. Makes one take per idea (copies of the current take), switches to Option A, and says how to
  build the rest (`manage_take switch`), ending on the one it recommends.
- Keep, keep all and discard are the person's (the bar, in `src/main.js`), never the assistant's.

## Tests

Smoke: `make_options` makes the takes and refuses bad input and a second set; the bar shows A | B | C and switches takes; Keep option
B puts B in the first take's place and drops the others; Keep all clears `opt`; Discard all returns to the first take; each is one undo
step; the Options toggle adds its request to the message once.

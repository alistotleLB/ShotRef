# The assistant's plan from above (design)

Date: 2026-12-08. Step 2 of the seven assistant improvements Ali picked (PROJECT.md NEXT: "a top-down plan picture").

## Why

To check a layout (who stands where, how far apart, whether a walk clears the table, what the camera covers) the model spends one of
its four camera looks per answer, or a strip. A camera picture is the wrong tool for that: depth is hard to judge through a lens, and
a 3D render takes about a second. A plan from straight above answers those questions at a glance, costs no 3D render and is not a look.

Nothing changes for the person: the plan is only for the model (the chat's build list doesn't show it).

## The tool: `look_from_above`

Input (all optional): `t` (the moment, default 0 s), `area` `[x0, z0, x1, z1]` in metres (2 to 200 m across; default: everything),
`paths` (default true). Read-only, no undo step, not counted as a look; at most 6 per answer (the agent; a refused one doesn't count).

The picture (`aiPlan` in main.js, a plain 2D canvas, JPEG, about 790 px on the long side, so about the token cost of one camera look):

- A metre grid (5 m when the area is big) with numbers along the top and left edges. +X right, +Z down: the default camera, standing
  at +Z, is at the bottom looking up the picture.
- Every visible item's footprint at moment t (`aiFootprint(o, t)`, the same measure placing uses), with its name placed where it doesn't
  cover another label: people as orange circles with a tick for where they face; vehicles blue with a tick at the front; furniture and
  props grey (custom models purple), a tick on the front of seats and buildings; flat things (roads, rugs, tiles, marks) faint.
- The camera: a red dot with its lens and height, and the floor it sees: a wedge as wide as the lens's horizontal view (36 mm across the
  frame's long side), reaching past the aim; when it looks steeply down, the frame's rectangle on the floor. Its move, if it moves
  (keys, a mount, a follow), as a dotted red line.
- Paths: anything whose place changes over the shot (its own keys or what it rides with) as a dashed blue line with an arrowhead, dots
  at its keys and their times.

The text the model reads gives the area in metres, the grid and numbering steps, the legend, and whether something lies outside the area.

Edge cases: items with broken sizes or far off (over 500 m) are left out and the answer says some lie outside; the default area is at
most 120 m across (centred on what the camera looks at when everything is spread wider); the grid loops are counted, so a huge
coordinate can't hang the page; a canvas with no size is an error, not an empty picture.

## Tests

`AI look_from_above`: a person drawn orange where they stand at the moment asked, the camera red, a table pale, a path's key a blue
dot, the camera's view tinted and the floor outside it not; an area zooms in and says items lie outside; bad input draws nothing; no
change, no undo step.

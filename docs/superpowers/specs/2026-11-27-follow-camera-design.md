# The view follows the camera during play (short design)

**Ali's words (2026-11-27):** "When I am in the build mode, and I play the animation, I want the view to follow the camera so I can always see where the camera is". On how it follows: "Only near the edge".

**Approved by Ali 2026-11-27:** "Sounds good .. also, make sure that it moves smoothly, with eased motion."

**Why:** on a long move the camera icon travels out of the editor picture and Ali loses where the camera is. The small camera preview shows what the camera sees, not where it is.

**What:**
- While the shot plays, the editor view and the top view keep the camera icon inside a "safe" middle part of the picture.
- While the icon is inside that part, the view does not move at all. A short dolly looks exactly as it does today.
- When the icon gets near an edge, the view glides sideways, up or down with it. The viewing angle and the zoom never change. If the camera comes too close to the view, the view backs away instead.
- The camera preview in the corner counts as an edge: the icon never goes behind it.
- Split view: the left (build) half follows the same way. The camera view itself is untouched.
- The user can still orbit, pan and zoom during play. While the mouse is held on the view, following waits; it carries on at release.
- Every movement of the view is eased (Ali's addition): it starts gently, never jerks or snaps, and comes to rest gently. This holds when the view starts to follow, when the camera stops, when the shot loops and when the camera starts outside the picture.
- When play stops the view finishes its glide (a second or so) and then stays where it ended. When the shot loops, the view glides back with the camera.
- Dragging the playhead, stepping frames and exporting never move the view.
- Settings, Viewport: a tick "Follow the camera during play", on by default (`prefs.followCam`). No new button on the screen.
- Nothing is saved in the project file, and following is never an undo step.

**Not included (anti-goals):** the view never turns or zooms on its own; it never follows an object or a person; it does not follow while recording a live camera move in the camera view.

**Approaches:**
- Only near the edge (picked by Ali): still on small moves, so the move itself stays readable; long moves never lose the camera.
- Always glide along: the icon stays pinned on screen and the scene slides past. Simpler, but the scene is always moving, which hides small moves.
- Turn to look at the camera from a fixed spot: changes the angle Ali chose, and a far camera becomes a dot.

**Claude's calls:** top view and split view included; playing only, not scrubbing; a Settings tick and no button; the view stays put when play stops.

**Left to the builder:** the size of the safe part (about the middle half), the glide speed, and a firm outer limit so a very fast camera (a car chase) still cannot leave the picture. The one accepted exception: a camera that is already outside the picture when following starts is brought in with a glide, not a snap.

**Where it is built:** its own branch `feature/follow-camera` in its own working copy, because Still mode and Street chase are both changing `src/main.js` on their branches.

## Addition, 2026-11-28: climb over what hides the camera

**Approved by Ali 2026-11-28:** "Yes, build it"

**Ali's words (2026-11-28), after trying the first build:** "When the camera is hidden by a building, the follow shot doesn't adapt .. can we make it so the follow mode adjust the frame as needed to make sure the camera is visible? as if it's a drone on follow mode". On how: "Climb over it .. but how will the climb algorythm work? I dont want jarry motion"

**This changes one anti-goal above:** the view may now tilt on its own, upwards only, and only to get the camera back in sight. It still never zooms and never turns left or right.

**What:**
- Sight check: during play, about ten times a second, sight lines are drawn from the view to the camera icon (the middle and four points around it). The camera counts as hidden when the middle and most of the others are blocked, so a lamp post or a thin trunk crossing the line does nothing.
- Looks ahead: the same check is made for where the camera will be about half a second and one second later. The climb starts before the camera goes behind the building.
- The climb: the view swings up in an arc around the camera, like a drone gaining height while it keeps looking at its subject. The camera icon stays at the same place in the picture and at the same distance. The height it aims for is the lowest one with a clear line of sight, plus a small margin.
- Eased: the tilt uses the same soft spring as the sideways glide (gentle start, gentle stop) and has a top speed. If a fast camera ducks behind a tall building, the view may lose it for a moment; it does not lurch to catch it. Smooth wins over never hidden.
- No bobbing: while the shot plays the view only goes up, never down. Along a row of buildings it climbs once and stays.
- After play it stays where it ended (as the sideways glide does). Ali brings it down by orbiting. A loop keeps the height.
- No clear height (the camera is indoors or under a roof): the view does not climb.
- Steepest: just short of straight down. Top view: no climb (it already looks down). Split view: the build half, as before.
- The mouse still wins: while it is held, nothing moves; at release the check starts again, softly.
- The same Settings tick switches it off with the rest of following. Nothing is saved, no undo step.

**Also (Claude's call, Ali did not answer the question):** the view keeps up when the camera drives far away, so it does not get small: it moves forward, eased, once the camera is much further than it was when play started. Easy to take out.

**Keeps its height (Claude's call, from the final review):** backing away and keeping up move the view level, like a drone holding its altitude, so a long drive never lowers it onto the floor and a loop brings it back the same way. Only a view that looks down steeply (past about 45 degrees, fully by 65) moves along its own line of sight, as the first build did.

**At a loop, one straight glide (Ali, 2026-11-28, asked "Fix the swoop at the loop now?": "Yes, fix it"):** when the shot loops, or Play is pressed again with the view untouched, the camera jumps and the view owes the same jump. It pays it as one straight, eased glide to the same framing at the camera's new place: no rise and fall, the angle unchanged. Following meanwhile works as if the glide were already done.

**Approaches:**
- Climb over it (picked by Ali): drone-like, and from above a camera in a street is nearly always visible.
- Swing around it: keeps the height, but in a street with buildings on both sides it may swing a long way.
- Move in past it: keeps the angle, but ends close to the camera with less of the scene.
- See through it: the view never moves and it works indoors, but it is not a drone.

**Claude's calls:** look-ahead times (0.5 s and 1 s); what counts as hidden (the middle and most of five lines); never comes down on its own; smooth wins over never hidden; no climb when no height is clear; keep-up distance.

**Done means (addition):** new smoke checks (a camera passing behind a building is in clear sight again, and the climb starts before it is hidden; the tilt eases in and out, no step change; a row of buildings gives one climb, no bobbing; a lamp post does not start a climb; a camera under a roof does not; the tick switches it off; the icon keeps its place in the picture during the climb; a camera driving away does not get small), the full `npm test`, `npm run test:desktop`, and a look at the real page in the Street set.

**Done means:** new smoke checks (the icon stays in the picture through a long move in the editor, top and split views; a short move does not move the view; the tick switches it off; no undo step and no unsaved mark from following), the full `npm test`, `npm run test:desktop`, and a look at the real page playing a long move.

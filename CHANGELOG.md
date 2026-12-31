# Changelog

Developer notes on each milestone, newest first. What users see after an update comes from `electron/whats-new.json`, written at release time (the `release` skill), which also raises the version in `package.json`.

## 1.22.0 (2026-12-31)

### The UX review of 1.21.0, and a new start window

The 53 findings and 9 ideas Ali accepted on 2026-12-29 (the numbers are the review's).

- **Panels** (15, 16, 20, 26, 31, 33, 34, 36, 37, 53). Pick an item to open its tab at the top. For a person, clothes and height come first. Doing now shows their action and gaze. Scene lets you adjust weather and lighting without clearing the selection. Fog is in Weather and Night shows 22:00. Camera framing separates sizes, angles and two-person shots. The current lens is highlighted. Frame both keeps both heads whole. Unnamed model colours have numbers.
- **Actions** (17, 19, 21, 27, 35, 44, ideas 1, 3 and 5). The box folds to one row. Use All actions or press / to search. People, animals and vehicles come first. Type a time to preview it and click Do it once. Select two people to talk, walk or frame them together. Choose where someone enters the picture and where they stop. Two people can stand up, take a pose or start talking at the playhead, and side by side they no longer walk through each other. What either of them does later in the shot stays, or the box says what is in the way. Drive asks who takes the wheel, with a Driver row to change it, and says why someone can't. Someone who enters comes in through the edge of the picture you picked. Edit its path sits beside Search.
- **View and Preferences** (18, 28–32). In split view the panels fold to leave room for the shot. View groups zoom, reset, camera placement and snapping. Item controls avoid names and the camera picture. Find a model steps aside while you place a model. The gear opens Preferences directly. Find the car chase demo in Help or at the start.
- **Reverse angle** (idea 6). After framing over a shoulder, choose Now the other way to add the reverse shot on the same side of the line between the two people, sharp on the person it shows.
- **Shot length** (2, 40): with something moving in the shot, a new length asks "Add time at the end" or "Stretch everything", the same with several shots and in the box. Undo names it. What a shorter shot hides stays in step and stays hidden, also at another frame rate, and the prompt and Words leave it out.
- **Sitting and talking** (1): somebody who sits stays in the seat while they talk, wave, point or phone. Words and the video prompt say so.
- **Walks and seats** (7, 41, 42): a walk to a chair goes round to its front. Move the arrival and the sitting down moves along. Turn or move a chair, sofa or bed and whoever sits on it goes with it, also when it is attached to something that you move. A locked person stays, and the message says so.
- **Walk and Run ask where to** (10, 38): from the Pose list too. Walking on the spot is in Advanced and in the menu of the dotted word, and Check my shot points it out.
- **Animals** (39, 43): Sit, Stand and Lie down can start at any moment, without a jump. An animal told to run "runs" everywhere it is named.
- **The video prompt** says that a car drives, and a person walks, when they go away and come back to where they started.
- **Export** (22, idea 2). Check the shot and play it with the editing tools tucked away. Export for AI puts the current video, prompt, first and last frames and any Real look photos named in the prompt in one zip. You can also save individual parts or export every shot as a separate video.
- **Contact sheets** (23, 50). Make a sheet with just one shot or picture. Long titles and shot names wrap to two lines. Hover over a shortened shot name below the picture to read it in full.
- **File names** (51). Clay, Depth and Normals exports include the style in their names.
- **Follow Focus** (12): pick a person, an animal or a thing under Lens, or middle-click a person: they stay sharp when they or the camera move, in the picture, the exports and the prompt. A fixed distance is in Advanced.
- **Pull focus** (13): under Lens, move the sharpness from one person to another: from, to, when and how long, with Preview, and a bar on the timeline to drag. Middle-click somebody else later in the shot does the same.
- **Focus and camera moves** (8): a new camera move keeps the focus changes you made, and the message says so.
- **Lens on a move** (3): a new lens is for the whole move, and a zoom stays a zoom. "Only from here" keeps the old way.
- **Shot sizes on a move** (4): ShotRef asks where the framing belongs: at the end, at the start, or the whole shot. The box asks the same and shows it first.
- **Still pictures** (5): a framing, lens, focus or blur chosen in Still is for the picture; the video keeps its own. "Use it for the video too" copies it over, asks first when the video has focus changes, and says what was copied. The assistant keeps to the mode you asked it in, also when you switch while it works, and frames a picture on where people are at that moment.
- **Static and Stay still** (6, 9): the camera stops as it is at the playhead and no longer turns after anyone, and the Words say when a camera turns with someone.
- **Camera moves in the panel** (11) are shown first; Do it applies them, and the message has Undo.
- **Over the shoulder** (14): you choose whose face and whose shoulder, and the camera steps aside until the face is clear.
- **Start window** (Ali chose layout C, 2026-12-30): one window with New shot, My projects, My templates and Show me how. Every shot is in view, nothing scrolls sideways, and a shot plays from its first frame when you point at it. My projects is sorted by day and has a search. Delete never removes work that another tab saved meanwhile. Escape closes only the window in front.
- **First start**: four slides show what ShotRef does (build, move the camera, the Assistant, export), then New shot opens. Each one plays its idea once: a man walks to the table, the film camera follows its path, a typed request becomes a rainy night street with a police road block, and that same shot plays as the finished clip. The rain falls until you go on. Help > What ShotRef does shows them again.
- **Start and New scene** (47–49, idea 7). Pick from the same cards in both windows. The car chase example has a way back and stays out of autosave and Recent projects until edited. Start fresh from a saved file without a question and use Go back to it to return. Empty tracks and Frame link to short guides.
- **Shots and takes** (25, 45, idea 9). Choose + New for another camera angle or another take. Compare the same shot on both sides and use the take you prefer. If a take lacks that shot, the comparison says so.
- **Tour** (46). Each step reveals the controls it describes. Ending or skipping restores your workspace.
- **Size and Real look** (24, 52). Type width, depth or height in metres for one prop or several. Keep the proportions starts on. What it does uses a relevant example or stays blank.
- **Playback** (ideas 4 and 8). Drag the time bar with Tracks closed. Press V for Only the picture and Esc to return. The automatic Export check gives time back to playback and clicks between batches and stops on edits or leaving Export.

## 1.21.0 (2026-12-29)

### Technical audit of 1.19.0: every confirmed problem corrected (2026-12-28)
The list with all numbers is in `docs/audits/2026-12-27-technical-audit.md`. Four review rounds followed.

- **Opening and saving:** opening the file that is already open brings in the version on disk before a save can put an old one back. An edit made while a save runs, a note, or a slider still held is asked about before something else opens, also when everything else is saved, and before the window closes. The project asked for last is the one that stays. A damaged file no longer freezes the app.
- **Recent projects:** every project keeps its own entry, also with two tabs, after Save as, after an undo into another project and when its file was moved. New takes and pictures reach the list. A full disk no longer costs older entries, and a drive that doesn't answer no longer holds up the list.
- **After a restart (web too):** photos and models added just before a reload are kept, and a photo or model is never swapped for another one, licence and credit included. A project saved as a download is only called saved when you say it arrived.
- **Photos and models:** a slow one lands in the shot, take and project it was chosen for, or not at all. A removed location photo leaves the saved file. Very large files are refused with a message before they fill the memory.
- **Exports:** an export waits for its photos and models and shows it. Cancel works at every point, also while a zip is packed or the encoder stands still. A failed recording is never saved as a finished video. Compare keeps the shape of both pictures. Every shot keeps the scene locked from the first clip to the last.
- **The scene:** a locked item gets no keys and no moves; another frame rate keeps the playhead, the actions and the camera inside the shot; shortened shots keep their hidden keys where they were; people copied together look at each other's copies; very fast walks step forwards.
- **The assistant and the Claude connection:** previews, Play shot and the second try work on the shot and take the answer was made for; the spending limit counts before a second try; a cancelled call changes nothing; the connector proves who it is without sending its key first, and idle connections end. (Bridges installed up to 1.20.0 go on the old way until the connector is installed again.)
- **Find a model:** a model whose page says NoAI is refused; where ShotRef can't tell, it asks. Two quick searches no longer mix.
- **Faster:** shots with several vehicles, colouring detailed models and opening Recent projects; projects with many photos use much less memory.
- **Under the hood:** Electron 45.8.2, libraries without known warnings, one packaging run per release (`npm run dist:win` records its commit, and publishing refuses anything else), benchmarks and the car chase checker keep off real data.

## 1.20.0 (2026-12-28)

### The camera's path: last small faults (2026-12-28)
- While you drag a stop or its height arrow, a key pressed by accident (T, C, K, Space, Delete) does nothing. T used to send the stop sideways.
- Delete right after recording a camera move no longer takes a stop out of the new move.
- Same speed keeps the camera's waits on both sides of a cut.
- A click on a wait on the timeline always picks its stop, and markers can still be dragged after a delete that was refused.
- Extend the path is narrower in a small window, so the pictures get more room.

### The camera's path: clicks and Space (2026-12-28)
- Space always plays and stops, whatever button, stop or number was clicked last.
- Stops, Fit path and the other buttons of the bar take every press, also when the mouse slips a little. Fit path says so when the whole path is in view already.

### The camera's path: cuts and deleted people (2026-12-27)
- Dragging a yellow marker right at a cut moves the cut. It stays a cut.
- When the person or vehicle the camera travels with is deleted, the camera keeps its way and its aim between the stops too, not only at them.

### The row of stops along time, and the wait bar (2026-12-26)
- Stops shows the whole shot at once: a picture of every stop, and under them a strip where each part is as wide as it is long, in the colour of its speed, with its seconds. Waits are grey parts. Nothing scrolls.
- Seconds between two stops, waits and heights can be typed. One line under the strip changes the picked stop, in Top view too. A click on a part of the strip goes to its number.
- Add a stop is called Extend the path.
- On the timeline a wait of the camera is one bar. Drag it to move the wait, or an end to change how long it is; its menu removes the wait or the stop.

### The camera's path: found by the reviews of these fixes (2026-12-26)
- Deleting the stop between two equal ones works; the camera waits there instead.
- Cuts stay when a lens change is set right beside them, and at another frame rate when two of them follow each other or one is at the very end.
- Lens changes on the way are never dropped when their part of the path gets very short.
- Seconds you set are shared out when K puts a stop on their way, and stay in a longer shot in every case.
- Delete and Undo keep to the stop that is picked, also where two stops stand at the same place.
- The words and the prompt say when the camera waits at the end.
- Opening the row of stops keeps the whole path in view.

### The camera's path: easier to use (2026-12-26)
- Edit path comes first wherever the camera has a move; starting over is called Draw a new path.
- Seconds you set for a part of the path stay when you add, move or delete stops, change a wait or make the shot longer. The other parts give up the time. If they no longer fit, a message says so.
- Edit path brings the whole path into view when a part of it is hidden or its stops sit on each other, and Fit path does it whenever you like.
- A stop's card has minus and plus for its height, also in Top view.
- The speed menu has Very slow. Same speed looks like a button. The minus and plus buttons say what they do.
- An orbit goes round the person in the middle of the picture, names them and keeps them in frame.
- The camera's move is counted in stops everywhere, not in keys.
- Templates in the box also has Empty stage. The empty stage's hint points at the folded panel's plus. A full shot with the feet cut off is called a medium full shot. The first-run tour no longer darkens the picture while the shot plays.

### The camera's path: smaller faults (2026-12-26)
- Drawing a path waits while you look through the camera, with Go on drawing to carry on. Nothing is placed or replaced there.
- The path's line stops at a cut and goes on after it, instead of crossing over.
- Move with them takes the whole path along and no longer adds a stop.
- Pointing at a Motion feel shows the same move that picking it gives.
- Add a stop says so when something stands in the way on every side, instead of going into it.
- The lens no longer overshoots between stops, and two stops looking opposite ways turn smoothly.
- Natural motion no longer jolts after a cut. Older projects with cuts and Natural motion play a little calmer there.
- A stop stays its own when it is deleted while being dragged, and undo keeps the same stop picked. Picking a stop stops the playback.
- A stop's picture is taken at the very frame the playhead goes to. A damaged file with an absurd camera position opens.

### The camera's path: wrong results put right (2026-12-26)
- Delete takes the stop you clicked last, whether you clicked it on the line, in the row or on the timeline.
- A cut inside the shot stays a cut at another frame rate, at another length and when a stop beside it is deleted. A stop can now also be added right beside one.
- A stop pulled exactly onto the next one no longer breaks the path.
- A stop added to an older move is reached at the moment that was clicked.
- Changing the lens, the tilt or the focus between two stops no longer bends the path or turns the camera.
- Straight ahead follows the path again when a stop is moved.
- Stop times stay put when the person the camera travels with is deleted.
- When the assistant shortens the shot, the whole path goes with it instead of losing its end.
- The Words tab and the video prompt say what the path really does: where it slows down, speeds up or waits, and "custom move" when no film word fits.

## 1.19.0 (2026-12-26)

What's new: Draw the camera's path; Shape it by hand; See every stop; Bullet time; General performance and stability improvements.

### Draw and shape the camera's path (2026-12-25)
- Draw path: click stops on the floor or draw the line in one go, in the editor or top view. The camera looks at a person, straight ahead or where it looks now.
- Pull the line anywhere to bend it. Click a stop to see its picture, raise it, aim it or make the camera wait there.
- Slow, Normal and Fast for each stretch, with the line coloured by speed. The shot keeps its length.
- Older moves play as before until a speed or a wait is used on them.
- Stops: a row under the 3D view with a picture of every stop, its time and its wait, and the speed between two stops. Click a picture to go there; Add a stop makes the path go on.
- Seconds between stops: choose how long the camera takes from one stop to the next, up to most of the shot, so it can creep past someone like bullet time.
- Picking a stop in an older move puts the playhead where the camera really is at that stop, and a change made there goes into that stop.

## 1.18.0 (2026-12-25)

What's new: Rain, snow and wind; A cat, a dog and a horse; Real look; Check my shot; Easier moving around; General performance and stability improvements.

### A cat, a dog and a horse that move (2026-12-25)
- Three built-in animals in the Add panel, under Animals: smooth clay figures that stand, sit, walk and run. A horse lies down where the others sit, and gallops where they run.
- Give one a path and its legs follow its real speed: a walk, a trot, then a run or gallop. Paws stay where they land, and it stands when it stops. With Sit picked, it sits before it sets off and after it arrives. With no path, Walk and Run move on the spot.
- Walk and Run in the panel set the path to that animal's own pace, as far as the shot's length allows.
- The "What do you want to do?" box, the Words list, the assistant and the video prompt all know them: "A tan dog enters from the left at about 0.5 s, running…". The assistant uses the built-in ones instead of a downloaded model for a cat, dog or horse.
- Other animals are still downloaded or custom models: they glide along in one piece, with their movement written into the prompt. Riding a horse isn't there yet.

### When the assistant is asked for a movement ShotRef doesn't have (2026-12-25)
- The assistant knows what ShotRef can't move (an animal's legs, wings, a downloaded model's own animation). It says so in a line before it builds, builds the path, speed and camera anyway, and writes the missing movement into the video prompt.
- What it does: a line under Real look for any 3D or custom model ("gallops with its ears back"). The prompt says it with who it is and which way it goes. The assistant writes it too (`motion_words`), also for people and vehicles; it shows there whenever it is set.
- Downloaded animals and vehicles, and custom models made as vehicles, face the way they go on a path from the assistant (`face_travel` on `set_path`). Anything else keeps its turn, and the answer says how to change that.
- A model whose front points the wrong way can be turned for good: Turn it 90° under Move & face, or `front` from the assistant, which now sees each downloaded model from two sides.
- Paths of animals and things may go up to 30 m/s (they stopped at a person's 8).
- The prompt calls a 3D model by its name, not "the 3d model".

### Moving around in the build view (2026-12-25)
- Middle-drag turns the build view wherever the pointer is, also on an item that a left-drag would move; Shift and middle-drag slides it. In the top view it slides. It no longer zooms there (the wheel does); in the camera view it still dollies the shot camera.
- One turn of the wheel no longer jumps across the set when the pointer is on something far away.
- A right-drag keeps the spot you pressed under the pointer (far-off ground moves less) and stops when you let go. Turning goes round what is in the middle of the picture, or what F centred on. Both used to go by a point that zooming could leave far away.
- Turning, zooming and flying are much calmer from the start: Orbit speed and Zoom speed begin at 0.40× and Fly speed at 1.5 m/s, in the build and camera views. All three are in Settings, Mouse and keys, and the first two now go down to 0.10×.
- The same mouse movement turns the build view by the same amount at any window size; with the timeline open it used to turn further.
- Fix: in split view a drag in the top view moved the plan only part of the way. Fix: a middle-drag that ended where it began changed the lens focus.

### The steering wheel is on the left, or on the right, and you choose the seat (2026-12-25)
- Steering wheels are on the left now, in every car, the truck and the bus, and the bus door is on the right. They were on the right since November. Under Kind, Steering puts the wheel of one vehicle on the right: its driver, passenger and bus door change sides with it. A change of kind keeps the side, and the assistant can set it (`wheel`).
- Get in... asks which seat, beside the times: Driver's seat or Passenger seat. Not chosen, the first one in drives (on a bus, a passenger seat). Somebody in the driver's seat holds the wheel. Right-click on a vehicle offers both seats, and so does the Words list.
- Somebody who gets in on the far side walks round the vehicle, not through it, also when the vehicle is moved later.
- The templates and the car chase demo are rebuilt for the new side; Out of the car is mirrored, so she still steps out onto the pavement.
- Projects from before: nobody is moved, so somebody who drove a car, truck or bus sits in the passenger seat now. Put the wheel on the right to have them drive again.

### Real look, Check my shot, and prompts that stay with their shot (2026-12-24)
- Real look: words and a photo for any person, vehicle, prop or model. The prompt of every shot that shows them says who they are, and Upload with this prompt lists the clip and the photos by the prompt's own numbers, in one zip.
- Check my shot, in Export: lists what looks like a mistake, with a picture of the moment and what to do about it. It's fine takes one off that shot's list.
- Fix: an edited video prompt showed on every shot and was lost on closing. It now belongs to its shot and is saved in the project. The assistant may switch takes with an edited prompt on screen, since nothing is lost.

### Where the new parts meet (2026-12-25)
- The shot scan (Check my shot and the assistant) measures a pine, palm or bare tree by its limbs, not by one box round its crown: standing beside a bare tree no longer counts as going through it.
- The prompt says that somebody waits before they set off when they have two keys at the same place ("waits, then at 2.0 s walks"), and a still taken during a wait says they stand.
- Real look: a leafy tree beside another kind is "the leafy tree"; a tree is looked for where the wind has it, and so is what hides a person; bikes and trees have their own hint.
- Check my shot's pictures follow the weather and the light; a change of wind makes the list old when there is a tree.

### Escape closes the window in front (2026-12-25)
- Opening Settings right after the assistant could leave the keyboard in the assistant behind it on a busy computer: Escape then closed the assistant and left Settings open. The assistant no longer takes the keyboard while a window is open over it.

### Waiting means standing still (2026-12-24)
- With Smooth or Natural motion, people, cars and every other item stand still between two keys at the same place, turn or size, as the camera already did. Before, they drifted (about 25 cm back before a 5 m walk).
- Older projects with such a wait play a little differently: the item sets off from rest and arrives at rest. Projects without one are unchanged, and so are walks made with Draw walk path. In the car chase sample the crates no longer creep before they are hit.
- A car that waits keeps facing the way it was going (it used to snap round), and somebody who turns round while waiting takes small steps on the spot.
- Somebody who walks off the moment they are out of a car no longer jumps a step.

### Standing pose to walk, without a sliding foot (2026-12-24)
- When a standing pose (Stand, Wave, Arms folded...) changes to a walk or a run just as the path starts, the planted foot no longer slides about 12 cm. The legs start their step shortly before they go; the arms still blend with the action. The same when setting off again after a stop on the way of about 0.7 s or more.
- Several actions close together (Run then Walk, Stand then Arms folded then Walk) no longer make a foot or the hips jump as they set off, and a frame no longer depends on which moment was looked at before it.
- Unchanged: walks that start at 0 s, getting out of vehicles, and changes from Crouch, Duck or a seat.

### Standing first, walking later (2026-12-24)
- Somebody whose walk or run starts after 0 s no longer snaps into a step 0.3 s before they set off (one foot jumped about 23 cm ahead in one frame). They stand with both feet down and take the start of the first step over the half second before they go.
- The same for a wait at the first key (a key at 0 s and one later at the same place): one foot was held in the air all the while.
- Walks that start at 0 s are unchanged, and so are the steps of a later one from the moment they set off.

### Right-click on a key opens a menu (2026-12-24)
- Right-clicking a key on the timeline, or a blue pose tag, used to delete it at once. It now opens a small menu with Delete (on one of several picked keys: all of them). Middle-click deletes at once.

### Four kinds of tree (2026-12-24)
- A tree's settings have Kind: Leafy (the one there was), Pine, Palm and Bare (no leaves). The box, the assistant and the written prompt know them. Trees in older projects stay as they are; an older ShotRef shows the new kinds as the leafy tree.
- The Tree button's icon is now a leafy tree; the pine icon belongs to the pine.

### Add panel: Furniture, City, Buildings, Nature (2026-12-24)
- Props and Bikes are now four groups (Ali's request): Furniture, City (vehicles, bikes, road, traffic light, street lamp), Buildings, Nature. Shapes stay last.
- The bikes are one Bike button, like Vehicle: it adds a bicycle, and Kind in its settings makes it a scooter or motorbike. The rider, the handlebar camera and an automatic name follow, in one undo step.
- Traffic cone, Road barrier and Ball are no longer offered (Add panel, the box, the assistant). Projects that have them, and the car chase demo, still show them.
- Changing a vehicle's or bike's Kind moves only what is on its seats: people who get on later, share a seat at different times or walk off afterwards keep their places, also while the vehicle changes size; someone on a chair in the same spot is left alone. Undo names the vehicle (two Codex reviews found these; they were in the vehicles' Kind before).

### Rain, snow and wind (2026-12-24)
- The Scene panel has a Weather strip: drag it left for snow, up to a blizzard, right for rain, up to a downpour, back to the middle for dry (Ali picked it from three pictures). Your own sky, clouds and sun stay while something falls; Grey sky in the same card covers them with grey cloud, and the saved sky and light are never changed.
- Drops and flakes are thin at every strength, stay out of roofed places and cars, and are the same in every export of a frame, also with motion blur. Clay, Depth and Normals leave them out.
- The ground takes the weather: damp to soaked with puddles in rain, a dusting to all white in snow, on the floor, roads, floor tiles and low boxes. It follows the strip until its own Ground slider is moved.
- Wet ground mirrors people, cars, buildings and lamps: soft on damp ground, clear in puddles, trembling where drops land. Drops splash on the ground, roofs and bonnets, wheels throw up spray and steps splash.
- Heavy snow has depth: feet and wheels stand in it and leave footprints and tyre tracks.
- Snow settles on roofs, cars, trees, lamps, furniture and walls, thicker as Ground goes up. Glass, wheels, people and whatever is under a roof stay clear, and a car that moves keeps less.
- Snow on trees and roofs stands still while the camera moves (it flickered). Drops and flakes right at the lens are soft and see-through instead of hard white shapes, or missing.
- Fog fades things into the sky behind them, so far trees melt away at sunset instead of standing out as pale shapes.
- The Build view shows the weather while the Weather card is open.
- One Wind setting slants what falls, moves the clouds and sways the trees. It replaces the clouds' Drift; its direction is in Advanced. Older projects keep their clouds as they were, and their trees stand still until a wind is set.
- The prompt names the weather, a wind someone set, and fog. The assistant sets them (`weather`, `weather_strength`, `wind`, `wind_toward` in set_scene), the "What do you want to do?" box offers them, and Help has "Make it rain or snow".

## 1.17.0 (2026-12-24)

What's new: A simpler Simple mode; Newer AI models; General performance and stability improvements.

### Opus 5.6 and Sonnet 5.6 (2026-12-23)
- The assistant uses Opus 5.6 (the default) and Sonnet 5.6, at the same prices as the 5.5 models. A saved choice of Sonnet stays Sonnet.
- On the 5.6 models the summary of the thinking comes only once it is over, so the working line would have said nothing during a long think. It now shows Anthropic's own short titles, which stream while it thinks, and a stopped answer's cost counts the thinking so far.

### The web version catches up with the desktop app (2026-12-23)
- AI assistant in the browser, with your own Anthropic API key. The page asks whether to remember the key; opened as a file, it keeps the key only until the tab closes or reloads.
- Save writes back to the same file in Chrome and Edge, also after a reload and from Recent projects. A file something else changed is never written over. Firefox and Safari download as before.
- The web page says when a new version is out (See what's new, Reload to update), and shows What's new once after an update.
- Publishing a release updates the web page too (`npm run publish:web` on its own).
- One list says what works where (`src/features.js`); the tests fail when a feature reaches only one version without a reason written down.
- The page refuses scripts and web addresses that aren't its own, so a project file can't reach the key.

### Click who or what in the scene (2026-12-23)
- When the "What do you want to do?" box asks for a second person or thing (walk to, look at, talk to, sit on, camera follow, frame, point of view and the rest), it can be clicked in the scene, in every view, instead of being looked for among the tiles. The name lights up under the pointer. Ali: "This makes it easier when there are many objects in the scene."
- A click beside it keeps the sentence and says what to do; before, any click in the scene dropped the sentence and selected something else. A click on another thing changes the choice until Do it.

### Simple and Advanced, round 1 (2026-12-23)
- Advanced is a switch in the top bar, beside Video and Still, and no longer in the gear menu (Ali's request).
- Ali: "Simple is to give less experienced users a less overwhelming user experience. It keeps everything that 80% of the users needs." Advanced gives experienced users "much more settings and controls".
- New in Simple: skin and hair colour, fog on and off, Remove key on the timeline (where there is a key), the frame rate (Export, Change), a wall's length and height, the date in file names.
- Now in Advanced: aperture and f-stops, the blur strength number, focus distance, Operator lag, Natural motion, a car's or thing's speed, Fit path to shot length, cloud look, drift and shuffle, depth range, Grid in export.
- Advanced only adds: Turn, Size and Lift stay where they were, with the numbers under them; the camera's numbers come last, so the tabs no longer jump; Ground is its own section in both modes.
- Nothing set in Advanced gets stuck: a hidden setting that changes the picture shows in Simple with a way back (Reset, Level, Stand upright, Undo the stretch). It goes as soon as the setting is back to normal.
- A car's drive shows its times in words, with Change and Stretch to whole shot, like a walk.
- One home: motion feel is on the Move tab only, the assistant's model at the top of the chat only.
- Fixed: in split view, Add key and Remove key in a person's panel could act on the camera instead; the key line kept saying "one here" after the playhead moved; R did nothing with Precise move on the camera (and could start a recording in Still mode); the triangle counts in Find a model ignored the switch; the assistant's "model isn't available" message pointed at a setting Simple mode hid; the tours named a "Quick start page" that no longer exists.

## 1.16.0 (2026-12-22)

What's new: What do you want to do?; Templates; Your own templates; Getting into a car; Sketchfab models; Size any object; General performance and stability improvements.

### Settings in groups (2026-12-22)
- The Settings window has a list on the left (Scene, View, Mouse and keys, Files, Assistant and models) and shows one group at a time, with small headings, instead of nine cards in one long scroll. Every setting is still there, in one place. Ali: "The settings page is getting too busy, we need to organize it".
- It opens on the group last shown; Open Settings from the assistant or Find a model goes straight to Assistant and models. Reset all settings asks first. The key fields look like the other fields. The example file name shows only beside the date and time tick (Advanced).
- Fixed: a layout picked in Settings was forgotten at the next start (older than this change; found by the Codex review).

### The UX audit's 32 fixes (2026-12-20)
- Vehicles: no drop to the ground when somebody gets out, gets in again or waves meanwhile; a seat is taken for as long as somebody uses it; the walk ends at the door even when the car has moved by then; somebody in another vehicle gets out of it first. Get in, Get on, Get out and Get off are their own tiles.
- Times: the next thing waits until somebody is in; a shot with no room left says so and offers a longer one, and nothing that is there is quietly replaced; changing the length keeps the timing.
- Box and Words: "A spot I click" ends in a preview, Escape always cancels one, messages keep off the view's buttons, clearer tiles and search, a camera move warns when the person leaves the picture, Words and the export prompt match the picture. Each conversation keeps its own eyeline.
- Templates replace the scene without a question: Undo brings it back, with the prompts they wrote themselves.
- A pan or a tilt lets go of who the camera keeps in frame (it did nothing before).
- New optional fields in project files: `acts[].look`, `keys[].in` and `out`, `camera.move`. Older builds ignore them.
- A Codex review of the result found ten more faults, all fixed, each with a check.

### Saves that could lose work, and stricter tests (2026-12-22)
- Save right after a start waits until the stored photos and models have loaded; the file could miss them before.
- A full disk no longer empties Recent projects: the list keeps what it had, and one message says there is no room.
- On claude.ai, "Saved" only shows when the file was really handed over; a slow answer is waited for.
- Desktop: Ctrl+S no longer writes over a file another program changed; the Save dialog says so and suggests a new name.
- Cancel while an MP4 is being finished cancels it.
- Tests: 10 checks from a Codex review of the gaps. Saved videos are played and compared with their shots; an uncaught page error fails any check; an `--only` that matches nothing is not a pass.

### Rename and delete in Recent projects (2026-12-22)
- Each card has a ⋯ menu: Rename (a saved file is renamed in its folder), Remove from this list, Delete….
- Delete moves the file to the Recycle Bin and lists the project's custom models: the ticked ones stay in My models, the others go. If one can't be kept, nothing is deleted.
- My models now also holds downloaded and imported models, kept this way.

### Your own templates (2026-12-22)
- File > Save as template… keeps the whole project (every shot, take, photo and model) under a name, with an optional line about what happens in it. A name already used says so and replaces.
- The Templates window (File > New) has a list on the left (All, Built-in, My templates, Add from a file…) and a strip at the bottom about the picked one: rename, Save as file…, Delete, Start from this. A click picks, a double-click starts. The first run is unchanged: one click starts.
- The box offers them too, before the built-in ones. They play on hover like the others.
- New optional field in project files: `template` (name, about, the picture's time). Older builds ignore it.
- A Codex review found eight faults (a replace without a warning, a file sharing its project's Recent entry, missing photos left out quietly, a preview changing the real scene, a rename undoing another tab's change, and three smaller ones), all fixed.

### Templates play on hover (2026-12-21)
- In the Templates window (File > New), a card plays its shot while the pointer rests on it (or it has keyboard focus), from the moment its picture shows. Ali: "let's have the animation play on hover".
- Frames are drawn aside a few at a time (288 px, 12 a second, at most 96) and play as they arrive; the last three templates keep theirs, closing the window lets them go. Nothing plays with "reduce motion". 2 checks.

### Find a model: Sketchfab (2026-12-18)
- A Poly Pizza | Sketchfab switch in the drawer (`electron/sketchfab.cjs`). Each person signs in with their own account in their web browser; ShotRef never sees the password and ships no client secret. Models tagged NoAI, paid, age-restricted, over 40 MB or over 200,000 faces are left out.
- A Sketchfab model's panel ends with fine print: author, licence, Copy credit, "Not for commercial projects" and, for licences that allow no changes, locked colours.
- Models with the older "specular" materials keep their colour and picture (they came in white).
- 2 desktop checks, 1 web check.

### Size control and models with a skeleton (2026-12-18)
- The Size slider goes from 0.05 to 20 times (it was 0.1 to 5) with normal size in the middle, and the number beside it can be typed, from 0.01 up to 250 m.
- Imported characters with a skeleton stay in one piece: their body was drawn in the middle of the scene, apart from the rest (every version so far).
- Big models load faster and use less memory: their pictures are drawn at 2048 pixels at most, colours are worked out only when needed (a model with thousands of separate pieces could freeze ShotRef for half a minute), and models tried but not placed are let go.
- Damaged or enormous model files are handled or refused in plain words; a project too big to save says so.
- A size that changes over time no longer passes through zero between smooth keys.
- Desktop tests always pick the main window, not a message box that opened over it (What's new made two window checks fail by chance).
- A number box goes back to its value when what was typed isn't a number.

### "What do you want to do?" (2026-12-18 to 2026-12-20)
- A box under the picture where a sentence is built from picture tiles (`src/ask.js`, `src/ask-ui.js`, `src/ask-icons.js`), and a Words tab on the right. Every sentence is previewed first and nothing changes before Do it, which is one undo step. No AI and no network. On for everyone; the switch is in Settings > Viewport.
- Found by running every check with the box on: the Build view moved for no reason while following the camera in play (it kept clear of the wrong corner), the camera picture jumped or changed size when placing something or drawing a path, the hint was cut off in a small window, and the box covered the path bar's Cancel for one frame.
- `test/visual.cjs` takes four screens at a time (about 35 s) and has three new ones for the box.

### Templates (2026-12-19)
- `src/templates.js`, in the Start window and in the box. Two-person dialogue and Living room are gone (covered by Conversation and Enter and sit); people in Café table now really sit.

### Getting into and out of vehicles (2026-12-19)
- `src/board.js`. Only for a seat that names its vehicle, so older projects move as they did.

### Clearer messages (2026-12-20)
- A rename that fails, and a saved file that can't be opened after Discard, now say what happened and what to do.

## 1.15.0 (2026-12-16)

What’s new: Part colours; Real lens blur; Pull focus; General performance and stability improvements.

### Desktop test windows open behind (2026-12-16)
- `test/desktop.cjs` sets `SHOTREF_TEST_BEHIND=1`: real, visible windows open behind Ali's without taking focus (`electron/quiet.cjs`, test runs only). 1 desktop check.

### Part colours for imported models (2026-12-16)
- What's new (proposed): "Change the colours of an imported model: its body, its glass, its wheels. Point at a colour to see the part, or click the part on the model."
- A Colours section for models (`opts.paint`, a new field: older builds ignore it). Works on models with plain materials and on models painted from one image (the usual free low-poly models), which `src/paint.js` splits into parts. Parts under 1% of the surface keep their colour and stay out of the list, but Pick on model reaches them. Each copy keeps its own colours; exports and pictures use them.
- Tried on seven Poly Pizza models first (a throwaway test page): a sports car, a desk chair, a hatchback, two plants, a man and a woman. Hue and saturation sliders were dropped (Ali); a Clay look was left for later.
- 5 web checks; fixtures `chair.glb` (Kenney) and `hatchback.glb` (Kay Lousberg), both CC0 (test/fixtures/README.md).

### Depth of field, rebuilt (2026-12-16)
- What's new (proposed): "Depth of field looks like a real lens: no glow round sharp subjects, blurred foregrounds melt away, and exports draw the blur through the lens itself."
- `src/dof.js`: the blur size is a real lens's (the old shader used the diameter as the radius, so every strength blurred twice as much; old projects open with the new look, Ali's choice). The live view is a two-layer pass (background and foreground), so a sharp subject no longer glows into the blur behind it and a blurred foreground spreads past its outline. Pictures, Copy frame, the frame pack and video exports draw the shot from many points across the lens and add them (the exact lens), together with motion blur when it is on. 9-blade iris; Advanced mode adds "Anamorphic look (oval blur)" (`camera.dof.anamorphic`, a new field: older builds ignore it). Auto focus measures along the lens's axis.
- Reviewed by Astra 6.3 (high) before and after building (Ali's request); its 12 findings fixed (a dilate that could stall the graphics card, a real check that half-float colour can be added, the location photo under the shadow catcher, thin foreground railings, the far layer's upsample, odd sizes, the moment/iris link, the focus readout, graphics-reset checks, motion blur's buffers made only when needed, and the checks now measure the drawn blur). 6 new web checks.

### Middle-click pulls focus; the timeline ends cleanly (2026-12-16)
- What's new (proposed): "Middle-click anything to pull focus onto it: the panel stays where it is."
- A middle-click (press and release in place) focuses the lens and selects nothing; a middle drag still dollies; double-click no longer focuses (its first click opened the item's panel). Menu, Help, hint, tour and toast say middle-click; trackpads use right-click, Pull focus here.
- The tracks end with 12 px of room under the last row (the list looked cut off at the window's edge); with more rows than fit, half of the next row shows under a soft fade (`#tl.more`, `syncTlFade`). Visual screens 37 and 38.

## 1.14.0 (2026-12-15)

What's new: Find a model; Vehicles and bikes; Move from the camera view; Longer roads; General performance and stability improvements. Plus the 2026-12-15 review: 26 findings and 13 more in the fixes, all fixed (docs/audits/2026-12-15-review-since-1.13.md); desktop checks open visible windows.

### The assistant finds models on Poly Pizza (2026-12-15)
- What's new (proposed): "The assistant can now add real 3D models, like a horse or a helicopter, from Poly Pizza's free library."
- `find_model` (search, then pick with a real height; desktop only) and `add_items` model_id `pp:<id>`. Falls back to `make_model` on the web page, with no key or no connection. At most 4 searches and 4 downloads an answer.
- 1 desktop check, 1 web check.

### Find a model (2026-12-15)
- What's new (proposed, for Ali to approve at release): "Find a model: search thousands of free 3D models and drag one into your scene (desktop app)."
- Desktop only: the Add panel opens a drawer that searches Poly Pizza's free models (`src/find-model.js`); every request is made by the main process (`electron/models.cjs`) with ShotRef's own key (git-ignored `electron/polypizza-key.txt`), or the person's own key from Settings (Advanced). The page stays offline.
- Click a result to place it, or drag it onto the view (a drop before the download ends lands where it was dropped). Models come in at a real-world size guessed from their name and category.
- This project lists the Poly Pizza models in the scene with a picture drawn from the model itself; its tiles and custom models' tiles have a delete button (the model and its items, one undo step).
- No credits or licences are shown (Ali: confusing); the asset keeps `source` (site, id, title, creator, licence, page, height) in the file. New field only, older builds open these files.
- 5 desktop checks, 1 web check.

### Building and framing helpers (2026-12-15)
- What's new (proposed, for Ali to approve at release): "Move things from the camera view: hold Shift and drag an item." / "Alt-drag an item to copy it." / "Roads have a Length: one road can run up to 400 m." / "Resize the camera preview from its top left corner; right-click it to change the aspect." / "Look from the shot camera: a Build view button puts your view where the camera stands."
- Shift-drag in the camera picture moves an item across the floor (the pointer aims through the camera as it stood at the press; an item that carries the camera is refused). Shift-drag on empty picture still trucks the camera.
- Alt-drag copies what is selected and drags the copy, as one undo step; Alt-click still picks one item in a group.
- Placement / Transform is the first section of an item's panel, above its name; Advanced mode's camera Placement is first, above the tabs.
- Roads: `opts.length` (4 to 400 m, older builds draw the usual 20 m); the dashes repeat.
- The corner preview resizes from its top left corner up to a quarter of the 3D view (pref `pipScale`), right-click offers the aspect; the Build view has Look from the shot camera (`#bViewCam`).
- After an Alt-drag, Ctrl+Z works at once: the Alt release no longer hands the keyboard to the Windows or browser menu.
- The assistant can set a road's `length` (add and change items) and its scene text gives each road's length.
- 7 new checks.

### One Vehicle item with kinds, and bikes with riders (2026-12-15)
- What's new (proposed, for Ali to approve at release): "Vehicles: one Vehicle item, then pick sedan, convertible, coupe, SUV, van, bus, police car or truck." and "Bikes: a bicycle, a scooter and a motorbike that people can ride."
- Why: Ali asked for one Vehicle item with a Kind choice instead of separate Car and Van tiles, new vehicles (coupe, SUV, bus, box truck), and bikes with riders.
- Kind: the Vehicle panel's first control. Switching keeps riders on their seats where the new kind has them (driver to the driver's seat), stands the rest beside it, moves a dashcam to the new dashboard and is one undo step. Saved on the old types (`car` + `opts.convertible`/`opts.police`, `van`) plus a new `opts.kind` for coupe, SUV, bus and truck, so older builds still open the files (they show a sedan or a van). Old files open unchanged. The Convertible switch is gone (it is a kind); Police lights stays for the other car kinds in Advanced mode.
- Bikes: a person sat on a bike gets the Ride pose (legs on the pedals or footrests, hands on the grips; a bicycle's pedals go round with the distance ridden) and rides along its path; the camera mounts on the handlebars.
- Assistant: `kind` on add and change, `seat_person` with pose `ride`; the catalogue lists the bikes and the vehicle kinds' sizes. The system prompt limit in the two checks went from 16,700 to 17,000 characters (now about 16,960).
- 9 new checks; 6 older checks moved from the Convertible and Police lights switches to the Kind choice, the mountable list now includes the bikes, and the drag-and-drop helper scrolls a tile into view (the Add panel is longer). A fresh-eyes review (Opus helper) found 8 rider and assistant gaps, all fixed: a rider who walked off keeps their seat, later Sit actions follow the seats, the assistant seats passengers before the driver, "ride" on a chair is a sit, "convertible" from the assistant is a kind switch, lights on a car switched to Sedan make it the Police car, bikes sit under Vehicles in the item list. Later fix: every bike stood 7 to 9 cm off the floor (the ground rule measured the front wheel under the raked steering with its upright turn wiped, so its box read below the floor); the front wheel now keeps that turn (`rest` in `bikeRun`, used by `updateWheels` and `restOffset`), and the bike check asserts the bike stands on the floor. That lift, landing between the check's two measurements on a busy machine, was what made "bikes: a rider gets on each bike…" flaky.

### Connector test fixes: what the shot check and the prompt missed (2026-12-10)
- What's new: covered by "General performance and stability improvements."
- Why: an MCP test (a woman walks round her convertible, gets in and drives off; a drone follow, then a cut to her point of view) had problems ShotRef did not report or misdescribed.
- Shot check: people attached to a car (`rides_with`) were skipped entirely. On their feet they now get the walk and run pace, sliding and jump checks (by their path inside the car) and the inside check, against their own car only while walking ("walks through Car, which they ride with").
- `src/keys.js`: on the camera, a key beside a hold gets no slope, so two equal camera keys hold still; before, the "held" camera dipped 0.4 m and drifted before its move. Not on paths: tried there too, it made a walker brake harder into the stop after a hold and the gait check caught a pelvis jolt.
- Prompt: someone attached to a car who walks round it first reads on foot, then "gets in and drives the light blue convertible" (was "rides in…, then starts walking"); plurals ending in s, sh, ch, x or z take -es ("dry brushes", "two boxes"); a camera more than 3 m up looking down more than 3 degrees reads "high angle" (also in the camera info line).
- Cuts inside a shot (Ali, 2026-12-10: the camera can switch angle with a key one frame after the one before). ShotRef now knows such a cut: each side is its own move (no guard keys needed, clean at any frame rate, motion blur does not cross it), the shot check notes the cut instead of calling it a lurch, and the prompt says "At 16.0 s it cuts to …". The AI learns it from the camera move tool's description. What's new (proposed, for Ali to approve at release): "Cuts inside a shot: put a camera key one frame after the last and the shot cuts cleanly to the new angle."
- 4 new checks; two camera pan checks updated (their pans ended on a hold, which no longer overshoots).

### Calmer walk and run (2026-12-10)
- What's new (proposed, for Ali to approve at release): "Calmer walk and run: shoulders stay level, and runners keep their arms in."
- Why: Ali found the walk and run looked "almost dancing", and the run reached its arms out in front. The chest tilted with the hips at every step, so the shoulders rocked.
- `src/gait.js`: the chest is kept upright against the pelvis tilt (spine roll = -pelvis roll); chest twist walk 5 to 3, run 9 to 5; run hip shift 0.008 to 0.003 m; run arms `arm` 22 to 10, `armV` 5 to 2.5, `arm0` 7 to -5, `el0` 72 to 88.
- Tried and left out: halving the hip turn, tilt and shift (Ali saw no difference next to the upright chest, and less hip turn makes the legs reach further: 7 walk and pace checks caught small snaps in rare cases). Replaying motion capture (CMU, 100STYLE) or game loops (Quaternius) on the mannequin was also tried and ruled out: the feet slid and the body popped. Mockups (local only, not committed: about 13 MB of pages with the videos inside): `docs/mockups/walk-run/`, `docs/mockups/calmer-walk/`.

### Use the assistant's tools with a Claude plan: the connector (2026-12-10)
- What's new (proposed, for Ali to approve at release): "Use your Claude plan: add ShotRef to the Claude desktop app and ask Claude to build your shot. No API key."
- Why: people without an API key could not use the assistant. Anthropic does not allow another app to offer a claude.ai sign-in, so ShotRef offers its building tools to the Claude desktop app as an MCP connector instead. The API-key assistant is unchanged. Plan and Ali's decisions: `docs/plans/2026-12-10-mcp-connector.md`.
- The assistant window, with no key: two ways in (Use your Claude plan / Use an API key). The Claude steps: Add ShotRef to Claude (the connector file goes to Downloads and is handed to the Claude app; the by-hand way is always shown), a first request to copy, the connection status. Settings, AI assistant: "Use with Claude or another app" (off by default), its status, Set up with Claude, and in Advanced the lines for another app (not tested).
- While Claude works: the launcher reads "Claude is building…", the built-in chat's Send waits, the turn keeps its shot, and Ctrl+Z takes a whole turn back.
- Review (Ali, 2026-12-10: "I want the MCP to also be able to do visual check, and do 2 rounds of recursive improvement to the shot. The same with any animated shots.", then "how about we do 4 rounds. alternating between technical and aesthetic"): `finish` is a review of up to four rounds. Rounds 1 and 3 are technical: ShotRef measures the shot and shows it (one frame for a still shot, numbered frames over time for a moving one, a closer set in round 3), and Claude fixes what is wrong. Rounds 2 and 4 are for the look: Claude gets the frame (a moving shot's first, middle and last frames at full size) and improves the weakest one or two of composition, depth, a clean read, light, lens and the camera move, keeping what the person asked for. A technical round with nothing to fix goes straight to the look; a look round with no change after it ends the review. The API-key assistant keeps its single final check.
- Closed ShotRef: Claude's first tool call opens it (through Windows Explorer, so it starts with its own settings).
- New: `src/ai/connector.js`, `electron/connector.cjs`, `connector/bridge.mjs`, `connector/manifest.json`, `scripts/build-connector.mjs`; `@modelcontextprotocol/sdk` as a devDependency bundled into the bridge (its licences are in About). 11 page checks and 5 desktop checks, one of them a real bridge process building in the real app.
- Audit (2026-12-10, Claude and Codex Astra, each on their own; Gemini was out of quota): 18 findings, none critical, all fixed the same day (`docs/audits/2026-12-10-connector-audit.md`). The main ones: a step meant for the old project can no longer land in a new one; ShotRef's own assistant waits while Claude has a turn open; ShotRef and the bridge prove who they are with a key before anything runs; steps whose app has left never run; photos from ShotRef's own chat stay out of the connector.
- Not tested: clicking through the Claude app itself (Ali's checklist), ChatGPT desktop (not on the build PC), Claude's Free plan.

## 1.13.0 (2026-12-09)

### UX round: 34 changes from three usability audits (2026-12-09)
- What's new (Ali approved 2026-12-09, "Yes, all three"; goes into `electron/whats-new.json` at release):
  - "New start screen: pick a set, then three quick steps take you to your first clip."
  - "Saving you can trust: a project keeps its file name, and "Don't save" really discards."
  - "Better walks: walks start at the beginning, show their timing, and can be reshaped by dragging. People can wave, carry or use a phone while walking."
  - "Follow a person: a new camera move that keeps someone in frame as they move."
  - "General performance and stability improvements."
- Plan, sources and Ali's decisions: `docs/plans/2026-12-09-ux-round.md`; approved words and looks: `docs/ux-audit/2026-12-09-plan/proposals.html`.
- Saving and files (batches 0, 1): a reopened project stays linked to its file (Ctrl+S writes there while the file is unchanged on disk); Don't save discards, and only a crash offers "Recover unsaved changes?" (Keep changes / Discard); one name per project (Save as suggests it, renaming the top bar renames the file); one recent list (File > Open recent is the Recent projects list, cards say "Saved file" or "Not saved to a file"); opening a file starts a fresh undo history and asks nothing when nothing is unsaved.
- Walks (batch 1): a new walk starts at 0:00 at walking pace and says its timing; Change shows Starts at / Ends at, Stretch to whole shot, Start at 0:00 for a late walk; path points are handles; Redraw walk replaces it (Continue from here keeps the walk before); the view can't orbit under the floor; Reset view (Home).
- Moves and Poses (a0d1f4d): the Pose section has Moves (In place, Walk, Run) and Poses that combine (`'walk+wave'`); Stand is Relaxed; Walk on phone / Walk carrying are Walk + On phone / Walk + Carry (old keys kept).
- First run and finding things (batch 2): one start screen with the three steps, then a 3-step guide (the 9-step tour stays in Help); Follow a person in Camera moves; nothing selected leads with a hint and Scene look; Help opens on How do I… with Show me; the timeline area keeps its height.
- Export, takes, pictures, undo (batch 3a): file names from scene and shot, Show in folder (desktop); one home for export settings (the Video options window is gone); the prompt places people against each other and says who enters or leaves; take menu note; Still pictures with the moment, a Save icon and a Moment slider; Undo in the Delete and Clear move messages; "X replaced Y."; the file name prefix is gone.
- Assistant and About (batch 3b): the assistant's setup page before a key; About drops the online sentence and shows the update status itself (Update now / See what's new / Later); long names end in "…"; "▶ Playing"; clearer right-click entries; Ctrl+N; Effort words that fit.
- Round end: a whole-branch review by Fable (Astra and Gemini out of quota) found 9 issues, 7 fixed (0a8c934): Don't save no longer comes back through Open recent; a crash Discard whose file can't be read keeps the unsaved mark; a pose on the move keeps playing after the walk; prompt words for actions during a walk and for the still prompt; Stretch / Start at 0:00 keep actions off 0 s; the assistant's walk+phone / walk+carry. Ali's decisions on the other two: Sit, Crouch and the other in-place poses are allowed from the moment a walk ends (walk to a chair, then sit) and stay off only during the walk; File > Open recent keeps one row per project (a Save as chain shows its last file), no change. The in-place poses and the seat named in the prompt ("then at 3.0 s sits down on the chair") are 08ca45e, with two out-of-date checks brought up to date. Tests: npm test 883/885 then the 2 fixed; test:desktop 84/84 with the 1.13.0 What's new entry.

## 1.12.0 (2026-12-08)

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

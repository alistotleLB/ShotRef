# ShotRef user guide

ShotRef helps you plan a shot and hand it to an AI video model. You build a rough set, move the camera, and export a clip or frames. This guide covers the basics. Everything is also in the app: press the **?** on any panel heading, or open **Help** and choose **How do I…**.

**Contents**
[First start and tours](#the-first-start-and-the-tours) · [The three steps](#the-three-steps) · [1. Build](#1-build-the-scene) · [2. Frame](#2-frame-the-shot-and-move-the-camera) · [3. Export](#3-export) · [Still pictures](#still-pictures) · [Shots, takes and sets](#shots-takes-and-sets) · [Saving](#saving-and-opening) · [Shortcuts](#shortcuts) · [Advanced mode](#advanced-mode) · [Troubleshooting](#troubleshooting)

## The first start and the tours

ShotRef has a guided tour, **Take the quick tour**, with 10 stops (9 in the Windows app). It points out each part of the screen and changes nothing.

The first time you open ShotRef, four short slides show what it does. Then the start window opens: pick a shot, or open **Show me how** for **Your first shot, step by step** and the car chase, a 30-second shot with no cuts that you can play and take apart.

All of it stays in the **Help** menu (in the browser, the **?** at the top right): **What ShotRef does**, **Take the quick tour**, **Car chase demo** and **How do I…**.

Press `Esc` or **End tour** to stop a tour at any time.

## The three steps

The bar at the top has three steps. Press `1`, `2` or `3` to jump between them.

| Step | What you do |
|---|---|
| **1 · Build** | Place people and props. Move them. Set the light. |
| **2 · Frame** | Look through the camera, then set where it starts and ends. |
| **3 · Export** | Render the video or frames and copy the prompt. |

You have three **views**. The **View** buttons are in the row under the picture, between the Shots chips and the Contact sheet button. Use whichever suits the job.

| View | Key | Use it for |
|---|---|---|
| **Editor** | | Walking around the set from outside |
| **Top** | `T` | A floor plan. Good for placing people and drawing paths |
| **Camera** | `C` | What the shot sees. Good for framing |

The small **split view** button next to them shows the editor on the left and the camera on the right. The half your pointer is over is the one you steer.

Press `V` for **Only the picture**: the panels step aside. `V` or `Esc` brings them back.

![Build step](img/02-build-the-scene.png)

## 1. Build the scene

**Say what should happen.** Select someone, and the row under the picture shows what they can do. Click it and answer what it asks, for example **Walk**, **Towards the camera**. **All actions** shows everything, and `/` searches. When it asks who or what, you can also click that person or thing in the scene. The result is acted out in orange before anything changes. Press **Do it** to keep it or `Esc` to cancel; it is one step to undo. The strip shows when it happens: drag it, or type the times. The **Words** tab on the right lists the whole shot in plain words, and a click on a dotted word changes it. To hide the box, open **Preferences** (the gear), **View**.

**Two people at once.** Hold `Shift` and click two people. The row then offers what they can do together: talk to each other, walk side by side or be framed in one picture.

**Start from a template.** **File, New** opens the start window with **New shot**: 11 finished shots (Walk to camera, Follow behind, Side by side, Slow push in, Orbit, Conversation, Enter and sit, Car drive, Product, Rise and reveal, Get out of the car), simple sets (Walk and talk, Café table, Street, Blocking practice) and an empty stage. Rest the pointer on one to watch it play. Everything in it can be moved, changed or deleted. To keep a project of your own, use **File, Save as template…**; it shows under **My templates**.

**Add things.** Click an item on the **Add** tab on the left, then click the floor to place it. The **Items** tab lists everything in the scene. There are people (man, woman, child), floor marks, and four groups of things: **Furniture**, **City** (vehicles, bikes, roads, traffic lights, street lamps), **Buildings** and **Nature**, then basic shapes. **Vehicle** and **Bike** are one button each: pick the kind (sedan, bus, truck; bicycle, scooter, motorbike) on the item's tab. A **Tree** has kinds too: leafy, pine, palm and bare. A car can have **police lights** that flash during the shot. People sit inside cars: drag them onto the car, or choose **Get in** in the box and they walk to the door, open it and get in. **Import** lets you bring in a location **Image** or a **Model .glb** of your own.

**Move things.** What you select gets a soft orange outline on the floor. Drag it across the floor. Drag the orange **ring** to turn someone, and the white arrow to raise something that can float. Let go over another person or the camera and they turn to face it. Hold `Shift` and click to select several, or drag a box on empty space. `Ctrl G` groups the selection. `Ctrl L` locks it so it can't be dragged by accident.

**Right-click anything** to see what you can do: add a person here, walk them to a mark, face the camera, frame a medium shot, duplicate, hide.

**Move people.**
- Select a person, press **Draw walk path** and click points on the floor. Press `Enter` to finish. They walk at a steady pace, slow down for tight turns, and their feet stay planted on the floor. A walk turns smoothly into a run.
- Or send them to a **floor mark** with an arrival time.
- Drag a person onto a chair, sofa or bed to sit them down. Drag them away to stand.
- Poses include Stand, Sit, Drive, Duck, Film (holding a camera), Walk, Run and Walk on phone.
- **Doing now**, on the person's tab, says what they do at this moment. Click the dotted word to change it. Move the playhead first to change it later in the shot. It shows as a blue tag on the timeline.
- The eye button over a person makes them look at the camera.

**Light.** The **Scene** tab is always there, whatever you selected. It has presets (Studio, Day, Overcast, Sunset, Night) and a **Sun & shadows** section. In Simple mode that is **Light the shot from** (front, side, backlight, top), **Time of day** and **Cast shadows**. Advanced mode adds direction, height, softness, shadow depth, strength and colour. Drag the yellow sun in the editor to turn the light and the shadows. Clicking the sun shows the sun alone; sky and clouds stay in the **Scene** panel.

**Sky and clouds.** The **Sky** section of the **Scene** panel has cloud buttons from clear to full cover. Clouds also soften the sun, so more cloud means softer shadows, and the sky is named in the prompt. Advanced mode adds the clouds' **Look** (fluffy, wispy, a flat layer or stormy), **Shuffle clouds**, exact amount, edge softness and the sky colour.

**Weather.** The **Weather** strip on the **Scene** tab makes it rain or snow. **Fog** is there too. Drag the handle right for rain, from drizzle to a downpour, or left for snow, from a few flakes to a blizzard. The middle is dry. Your own sky, clouds and sun stay, so it can rain while the sun shines; tick **Grey sky** under the strip for grey cloud and soft light instead. Picking a sky or clouds yourself unticks it. Rain and snow stay out of roofed places and cars, and they show in the camera picture and in shaded exports, not in Clay, Depth or Normals. **Ground** says how wet or how white the ground and roads are; it follows the strip until you move it, which turns **Auto** off; press Auto to let it follow again. Wet ground mirrors the scene, wheels throw up spray, and in deep snow people and cars leave tracks. Snow settles on roofs, cars, trees and furniture too; what stands well under a roof stays bare, and so do people, windows and the inside of closed cars. **Wind** slants the rain, moves the clouds and sways the trees; Advanced mode adds its direction. The prompt says what the weather is.

**Location photo.** In **Frame**, press **Location photo** above the picture to put a photo behind your scene as a location. Its settings are on the camera's **Shot** tab. Useful when you want the AI to match a real place.

## 2. Frame the shot and move the camera

Press `C` for camera view.

**Steer the camera.**
- Drag to orbit, right-drag to pan, scroll to dolly in and out.
- `W A S D Q E` fly the camera. `Alt` plus scroll changes the lens.
- Or pick a framing on the **Shot** tab: a **Size** (Wide, Medium, Close-up and so on), an **Angle**, or **Two people** (Over shoulder, Two-shot). After an over-the-shoulder shot, **Now the other way** adds the opposite angle as a new shot.
- To frame a person, select them and press **Frame with camera…** in their panel. It opens the camera's Shot tab with that person picked.

**Make the move.** There are four ways, pick any:

1. **Set start, then Set end.** Frame the first moment and press **Set start**. Frame the last and press **Set end**. ShotRef moves the camera between them.
2. **One-click moves.** Dolly in, Dolly out, Orbit left and right, Truck left and right, Crane up and down, Pan, Tilt, Zoom in, Dolly zoom, Arc and push, Drone rise, Reveal. An orbit goes round the person in the middle of the picture and keeps them in frame. **Strength** makes the move bigger or smaller. ShotRef shows you the move first; press **Do it** to keep it.
3. **Record a move.** Press **Record** and fly the camera live. ShotRef keeps what you did.
4. **Draw path.** In the editor or top view, press **Draw path**. Click the floor to place stops, then **Finish path**; or hold the mouse and draw the whole line in one go. **Look at** says what the camera faces. Once the camera has a move, **Edit path** changes it and **Draw a new path** starts over.

**Clear move** removes the camera's move and keeps it where it is now.

Press **Play** or `Space` to watch it. A path starts at the green stop and ends at the red one.

**Shape and time the path.** Click the path in the editor or top view, or press **Edit path**.
- **Bend it:** drag a stop, or pull the line anywhere. A new stop appears where you pull.
- **Height, aim and wait:** click a stop. Pull its arrow to raise the camera there, drag the small dot to aim it, and press **+** beside **Wait here** to hold the camera. **Height** on the card does the same as the arrow, also in the top view.
- **Speed:** point at the line, click the word on it and pick **Very slow**, **Slow**, **Normal** or **Fast**. The colour of the line shows the speed: blue is slow, yellow is fast. **Same speed** makes it even again.
- **See every stop:** press **Stops** for a row under the view: a picture of every stop and, under them, a strip that is your whole shot. Each part of the strip is the way to the next stop: the wider it is, the longer it takes, and its colour shows how fast the camera goes. A grey part is a wait. Click a picture or a part of the strip, then change its **Wait**, **Height**, the seconds **To stop** … and the speed in the line below: type a number, or press **−** and **+**. **Extend the path** adds a stop past the last one; the shot stays as long as it was.
- **Waits on the timeline:** a wait is one yellow bar. Drag the bar to make the camera wait earlier or later, or drag an end to make the wait longer or shorter.
- **Bullet time:** put one stop just before the person and one just after, press **Stops**, and give the stretch between those two 3 or 4 seconds. The camera races up, creeps past and races off. Only the camera slows down: people who move keep their speed.
- **Lost sight of it?** **Fit path** brings the whole path into view.
- The shot keeps its length: when one part gets slower or waits, the rest gets a little faster. Seconds you set yourself stay as they are; the other parts make up the time. If there is no room left for them, ShotRef tells you, and a longer shot brings them back.
- Press **Done** when you are finished.

While the shot plays, the editor view follows the camera so it stays in sight (it backs away, catches up and rises over walls). The mouse wheel zooms towards whatever is under the pointer.

**Camera tabs.** The panel on the right has **Shot**, **Move** and **Lens**.
- **Lens:** focal length in mm, **Handheld** (the slow sway of a shoulder camera), and **Blur background** with four looks from Real lens to Dreamy. **Follow Focus** keeps the person or thing you pick sharp while they or the camera move. **Pull focus** moves the sharpness from one person to another: choose from, to, when and how long. Quicker: middle-click someone in the picture to keep them sharp, and middle-click someone else later in the shot to pull focus. Without a middle button, right-click them and choose **Pull focus here**.
- **Move:** the ready-made camera moves, **Record**, and motion feel (**Constant**, **Gentle**, **Strong**).
- **Above the picture:** the small **16:9** chip changes the aspect ratio, and the grid button beside it shows framing guides.
- In **Frame** and **Export** the left panel folds to a thin strip so the picture gets more room. Click the strip, or go back to **Build**, to open it.
- The camera can also aim at a person (**Keep in frame** on the Shot tab).
- **Mount camera on this** (right-click a person, car or van, or the **Mount** section of the Shot tab) puts the camera at a person's eyes or on a car's dashboard. It then moves with them: a point of view shot, or a dashcam with road shake. Drag in the picture to turn the camera where it sits. Choose nothing in **Mount** to free it again.
- Rarely used sections (Animation, Attach, Save as set, Mount) start folded. Click the heading to open them.

**Length.** The bar under the picture sets the shot length (5 s, 8 s, 10 s or your own). If something already moves, ShotRef asks whether to add time at the end or stretch everything.

![Frame step](img/03-frame-the-camera-move.png)

## 3. Export

Press `3`.

| Button | You get |
|---|---|
| **Export for AI** | One zip with the video, the prompt, the first and last frame, and any Real look photos the prompt names |
| **Video** | The whole shot as an MP4, rendered frame by frame. If your browser can't do MP4, you get a WebM instead |
| **Prompt** | The prompt on your clipboard, ready to paste |
| **This frame** | The frame at the playhead, as a PNG or on your clipboard |
| **Frame pack** | Start, middle and end frames, plus the prompt, in one zip |
| **Contact sheet** | One page with the first and last frame of every shot |
| **Every shot** | Each shot as its own video. Shown when you have two or more shots |

The panel runs top to bottom: a one-line summary of the format (size, aspect, style) with a **Change** button, the check of your shot, **Export for AI**, the single parts, then the prompt. Press **Change** to choose **Aspect** (16:9, 9:16 vertical, 1:1, 4:5, 4:3, 2.39:1, 21:9) and **Size** (720p up to 4K).

**Motion blur** (under **Change**) makes each video frame the average of 16 moments, like a real 180 degree shutter. It takes longer to export. Stills stay sharp.

**Render style** (under **Change**).
- **Shaded** is the normal look.
- **Clay** is plain grey, to keep the AI from copying the colours.
- **Depth** and **Normals** are guide passes for tools that take depth or normal input.

**Prompt for the AI model.** ShotRef writes a short description of the shot from your scene: lens, camera move, who is where, and the light. Edit it (your words are saved with this shot), then press **Copy** beside **Prompt**. **Rewrite from scene** starts again from what is in the scene now.

**Real look.** ShotRef's people and cars are plain models. To tell the AI who they really are, select one and fill in **Real look** in its settings: a few words ("Tired detective, 50s, grey wool coat") and, if you like, a photo. You do it once; every shot that shows them says it in its prompt.

**Upload with this prompt** appears when the prompt names a photo. It lists what to give the AI tool, in order: Video 1 is the clip, Image 1 and so on are the photos. **Export for AI** includes the photos. **Save these files** puts just the clip, the photos and the prompt in one zip.

**Check my shot.** The Export panel checks the shot for you; **Check again** repeats it. ShotRef goes through the shot and lists what looks like a mistake: the camera going through something, a head cut off, feet that slide. Click one to see that moment. **It's fine** takes it off the list if you meant it.

![Export step](img/04-export-and-prompt.png)

### Which export for which kind of AI tool?

| Your tool takes | Export |
|---|---|
| A first frame (image-to-video) | **Export for AI**. Use the first frame and the prompt |
| First and last frame | **Export for AI**. Use both frames and the prompt |
| A reference video | The **MP4** |
| Depth or normal maps | The **MP4** or frames, with the **Depth** or **Normals** style |

Every tool has its own limits on length, size and file type. Set **Aspect** and **Length** to match.

## Still pictures

For image models, switch **Video | Still** at the top to **Still**. The timeline and camera moves go away, and a **film strip** appears at the bottom.

- Set up the scene and the camera, then press **Take picture**. The setup is kept on the strip.
- Change things and take more. Drag the pictures on the strip to reorder them.
- Click a picture to look at it large. **Go back to this setup** makes it the live set again, so you can change it and press **Replace**.
- In **Export**: **Save picture**, **Copy picture**, **Save all** (every picture as a PNG plus the prompts, in one zip) and a contact sheet. The prompt describes a still, with no move.

Switching between Video and Still only hides and shows things. Nothing in your scene is changed or deleted.

## Shots, takes and sets

- **Shots** are different camera setups on the same scene. Add one with **+ New**, **New shot**, beside the shots under the picture. Each has its own camera and length. Export one shot or all of them.
- **Takes** are alternative versions of the whole scene. **+ New**, **New take** makes a copy to try something in, and you can switch back. Right-click **+ New** for **Rename take…**, **Compare takes…** and **Delete take**. Compare shows the same shot of two takes side by side.
- **My sets** (on the Add tab) keep a layout you use again and again. Save one with **Save as set** on an object's tab.

## Saving and opening

Your work is **autosaved in the app**, but a file is safer. Use **File, Save** (`Ctrl S`) to write a `.shotref` project file. Open one with **File, Open** (`Ctrl O`). In the Windows app you can also double-click a `.shotref` file.

In the Windows app, and in Chrome and Edge, Save asks where the first time and then writes back to the same file. **Save as** makes a new one. The browser may ask once whether ShotRef may change the file. If something else changed the file meanwhile, ShotRef doesn't write over it: it asks where to save. Firefox and Safari download a new file each time.

**My projects**, in the start window (**File, New**), shows what you worked on lately, by day, and has a search. The **⋯** on a card renames it, takes it off the list or deletes it.

Project files hold your photos and models, so they can be moved to another computer.

## Updates (Windows app)

The installed Windows app looks for a new version a few seconds after it starts. If there is one, it asks whether to download it, then whether to restart now or install when you next close ShotRef. ShotRef asks about unsaved work before it closes, and your projects are not touched.

- **Help, Check for updates…** checks on demand.
- **Help, Check for updates automatically** switches the check on launch off.
- After an update, ShotRef shows **What's new**: every change since the version you had. **Help, What's new** shows it again for this version.
- The portable version can't update itself. It opens the download page instead.

## Updates (browser)

The web page ([alistotlelb.github.io/ShotRef](https://alistotlelb.github.io/ShotRef/)) is always the latest version when you open it. If a new one comes out while it is open, **About** says so, with **See what's new** and **Reload to update**. Your work is kept.

The file `ShotRef.html` doesn't update itself: download the new one from the [Releases page](https://github.com/alistotleLB/ShotRef/releases/latest).

## Shortcuts

| Key | What it does |
|---|---|
| `Space` | Play or pause |
| `1` `2` `3` | Build, Frame, Export |
| `C` · `T` | Camera view · Top view |
| `V` | Only the picture (again, or `Esc`, brings the panels back) |
| `/` | Search all actions |
| `R` | Record a camera move, and stop |
| `K` | Add a key for the selection (the camera, in camera view) |
| `←` `→` | Step one frame (`Shift`: ten frames) |
| `Home` · `End` | Reset the view · go to the end |
| `F` | Zoom the view to the selection |
| `Enter` · `Esc` | Finish a path · cancel placing, a path or a recording |
| `Shift` click or drag on the timeline · `Del` | Pick several keys · remove them together |
| `Ctrl Z` · `Ctrl Y` | Undo · redo |
| `Ctrl D` · `Del` | Duplicate · delete |
| `Ctrl G` · `Ctrl Shift G` | Group · ungroup |
| `Ctrl L` | Lock or unlock |
| `Ctrl A` | Select everything |
| `Ctrl S` · `Ctrl O` | Save · open |
| `P` · `Ctrl C` | Save the current frame as PNG · copy it |
| Right-click | A menu for what is under the pointer |
| Middle-drag | Turn the build view, even when the pointer is on a person or a thing (with Shift: slide it). In the top view it slides; in the camera view it moves the camera in or out |
| Right-drag | Slide the view |
| Middle-click | Keep it sharp; someone else later in the shot: pull focus to them (**Pull focus here** in the right-click menu) |

## Advanced mode

ShotRef starts simple: it shows what most shots need. If you know film, animation or design tools, turn on the **Advanced** switch at the top right, beside **Video** and **Still**. Everything stays where it was, and exact controls join it:

- **Camera:** aperture and f-stops, focus distance, anamorphic blur, Dutch roll, and exact position numbers. **Natural motion** adds the faint float and weight of a real rig: it banks into turns, nods when it brakes and overshoots a pan. **Operator lag** (Shot tab, with a subject chosen) lets the aim trail behind when they speed up, stop or turn, then catch up.
- **People and things:** position, rotation and scale numbers, and travel speed. The selection toolbar has **Precise move**: arrows to slide, turn or stretch one item along one line (`W` `E` `R` while it is on).
- **Light and sky:** exact sun, shadows, clouds, fog and colours.
- **Export:** the depth range and the grid.

You can switch back at any time. If something set in Advanced mode still changes your picture, its control stays in view with a button that puts it back.

A few things live in **Preferences** (the gear) instead: the **Hint bar** under the picture (it shows for your first 5 launches, then stays off unless you turn it on) and **Keep things on the ground**.

## Troubleshooting

**Windows says "Windows protected your PC."** The app isn't code-signed yet. Click **More info**, then **Run anyway**.

**I get a WebM instead of an MP4.** Your browser does not support MP4 encoding. Use a recent Chrome or Edge, or the Windows app.

**Export takes a while.** ShotRef renders every frame at full quality. A 10-second, 24 fps clip is 240 frames, and 4K takes longer than 720p. The page is locked while it works.

**The picture is black or won't draw.** Your graphics driver may have reset. Wait a moment, or reload the page. Your work is autosaved.

**I opened ShotRef in two tabs.** ShotRef warns you. Two tabs share one autosave, so close one.

**Anything else.** [Open an issue](https://github.com/alistotleLB/ShotRef/issues) and attach your `.shotref` file if you can.

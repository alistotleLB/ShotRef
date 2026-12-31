<p align="center">
  <img src="branding/png/app-icon-256.png" width="110" alt="ShotRef icon">
</p>

<h1 align="center">ShotRef</h1>

<p align="center"><b>Block the shot. Move the camera. Guide the AI.</b></p>

<p align="center">
  A simple 3D tool for blocking scenes and camera moves, then exporting reference clips and frames for AI video models like Kling, Runway, Veo and Higgsfield.<br>
  No 3D skills needed. Free. Works offline. New: one export with everything your AI video tool needs, and focus that follows people.
</p>

<p align="center">
  <a href="https://github.com/alistotleLB/ShotRef/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/alistotleLB/ShotRef?color=ff9a3c&label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-ff9a3c"></a>
  <img alt="Windows, or any browser" src="https://img.shields.io/badge/runs%20on-Windows%20%7C%20Chrome%20%7C%20Edge-444">
</p>

<h3 align="center">
  <a href="https://github.com/alistotleLB/ShotRef/releases/latest/download/ShotRef-Setup-1.22.0.exe">⬇ Download ShotRef for Windows</a>
</h3>

<p align="center">
  Free · Windows 10 and 11 · <a href="#download">Other downloads (Mac, Linux, no install)</a> · <a href="docs/GUIDE.md">User guide</a>
</p>

**How to install it**

1. Click **Download ShotRef for Windows** above. Your browser saves `ShotRef-Setup-1.22.0.exe`.
2. Open the file. If Windows says "Windows protected your PC", click **More info**, then **Run anyway** (see [why](#download)).
3. Click **Next** through the installer, and leave **Run ShotRef** ticked on the last page.
4. Four short slides show what ShotRef does. Then pick a shot and you're working.

ShotRef updates itself: when a new version is out, it tells you and offers **Restart to update**.

<p align="center">
  <img src="docs/img/03-frame-the-camera-move.png" alt="ShotRef: two people at a café table in camera view, with an orbit-right move set up and a row of things the camera can do under the picture">
</p>

## Example: from ShotRef to Seedance

The same 30-second car chase, twice. **Left: the reference video, made in ShotRef** (the car chase demo that comes with the app). **Right: the final video, made with Seedance** using that reference to guide the camera move and the blocking. The AI changed the look; the shot stayed the same.

<p align="center">
  <img src="docs/media/chase-reference-vs-seedance.gif" width="720" alt="Side by side: on the left, the reference video made in ShotRef (simple 3D cars chasing down a street); on the right, the final video made with Seedance (the same chase and camera move, rendered as a dusty old-town street with a police car)">
</p>

<table>
  <tr>
    <th width="50%">1. Reference video, made in ShotRef</th>
    <th width="50%">2. Final video, made with Seedance</th>
  </tr>
  <tr>
    <td>Blocking and camera move only: simple cars, buildings and a one-take camera flight.</td>
    <td>The AI output, following the ShotRef reference for the move and the action.</td>
  </tr>
  <tr>
    <td align="center"><a href="docs/media/chase-reference-shotref.mp4"><b>▶ Watch the ShotRef reference (MP4)</b></a></td>
    <td align="center"><a href="docs/media/chase-final-seedance.mp4"><b>▶ Watch the Seedance result (MP4)</b></a></td>
  </tr>
</table>

## Why ShotRef

AI video models are good at looks and bad at following directions. Describe "a slow orbit around two people on a sofa" and you get something close, maybe. Show the model a clip with the exact move and the exact blocking, and you get much closer.

ShotRef is for that. Put simple mannequins and props on a floor, set where the camera starts and ends, and export a clean reference clip, start and end frames, or depth and normal passes. Use them as the first frame, as a video reference, or as a guide for the prompt. It is a "very dumbed-down Blender" for blocking and camera moves, and nothing else, so you can do a shot in minutes.

It was made by a TV producer and videographer, for people who think in shots, not in meshes. The words in the app are the ones on set: dolly, truck, crane, rack focus, mark.

## Draw the camera's path

Press **Draw path**, click a few stops on the floor, and the camera flies along them. Then shape the move the way you would explain it to an operator: "come in fast, creep past them, then speed away".

<p align="center">
  <img src="docs/img/10-draw-the-camera-path.png" alt="A camera path curves around two people at a café table. The line is coloured by speed, and a row of pictures below shows what the camera sees at each stop, with the seconds between them">
</p>
<p align="center"><sub>Every stop has its own picture. Here the camera creeps past the table for 4 seconds.</sub></p>

- **Bend it.** Pull the line anywhere. Raise a stop, aim it, or make the camera wait there.
- **Set the speed.** Slow, Normal or Fast between two stops, or the exact seconds. The shot keeps its length.
- **See it before you export.** A picture of every stop shows what the camera sees on the way.

## What do you want to do?

You don't have to look for the right button. Select someone, and the row under the picture shows what they can do. Answer by clicking: **Walk**, **to the street lamp**. ShotRef acts it out right away, so you see it before anything changes. Press **Do it** to keep it, or **Cancel**.

<p align="center">
  <img src="docs/img/09-say-what-happens.png" alt="The box under the picture says Man 1 walks to Street lamp 1. An orange figure acts it out in the scene, a strip shows when it happens, and there are Cancel and Do it buttons">
</p>
<p align="center"><sub>"Man 1 walks to Street lamp 1", acted out in orange. Nothing changes until you press Do it.</sub></p>

- **People, cars, camera and props.** Walk, sit, talk, wave, get into a car, move the camera, add a tree.
- **Two people at once.** Select both to make them talk, walk side by side, or share the picture.
- **You choose when.** Drag the action along the strip, or start it after the last one.
- **Read your shot in plain words.** The **Words** tab lists what everybody does and when. Click a dotted word to change it.
- **No AI, no account, no internet.** It works in the Windows app and in the browser.

## The AI assistant

Tell ShotRef the shot in your own words, or show it a photo, and the assistant sets it up for you: the people, the props, the light and the camera move. It's like a chat with a first AD who knows the app. Then you change anything by hand, or ask it for more.

<p align="center">
  <img src="docs/img/07-assistant-builds-a-scene.png" alt="The assistant chat on the right: asked for two friends at a café table at golden hour with a slow push in, it has built the scene, which shows in the camera view, and asks how Sam reacts with three choices to tap">
</p>
<p align="center"><sub>Asked for "two friends at a café table at golden hour, slow push in on her", the assistant builds the shot, then asks a question with choices you can tap.</sub></p>

- **Describe it.** "A detective walks into a dark alley, camera follows from behind." The assistant places everything and sets the move. If something isn't clear, it asks you.
- **Show it a photo.** Attach a still from a film, a storyboard frame or a location photo. It recreates the people, the props, the light and the framing, then compares its shot with your photo.
- **Get angle ideas.** Ask for other ways to cover the scene. It shows 2 to 4 angles as small pictures. Point at one to see it in the camera view, and click **Add as Shot 2** to keep it.
- **Undo it in one go.** Everything the assistant does in one answer is one step: **Undo this** (or Ctrl+Z) takes it all back.
- **It checks its own work.** Before it hands a shot back, it looks through the camera for problems like a head cut off or someone walking through a table, and fixes them.

<p align="center">
  <img src="docs/img/08-assistant-angle-ideas.png" alt="The assistant offering three angles as small pictures (over her shoulder, wide through the window, low and close on Maya); pointing at one shows it in the camera view">
</p>
<p align="center"><sub>Angle ideas: point at a picture to preview it in the camera view, then add the one you like as a new shot.</sub></p>

**What you need:** your own Anthropic account. It works in the Windows app and in the browser. Open the assistant with the **Assistant** button (top right), click **Set up your Anthropic account**, and paste the key you create there. Anthropic charges your account a small amount for each request, and you can see your spending on their site. Your key stays on your computer: encrypted in the Windows app, or in your browser if you let it remember the key.

## What you can do

- **Let the AI set it up.** Describe the shot or show a photo, and get angle ideas. See [the AI assistant](#the-ai-assistant).
- **Learn it in minutes.** Four slides at the first start, then a guide through your first shot. The Help menu also has a quick tour of the screen and a 30-second car chase made in ShotRef.
- **Say what should happen.** Click it together in the box under the picture and watch it before you keep it. See [What do you want to do?](#what-do-you-want-to-do)
- **Start from a template.** 11 finished shots, such as Walk to camera, Orbit, Conversation, Car drive and Product, plus simple sets and an empty stage. Swap the person, the car or the light and export.
- **Keep your own templates.** Save any project as a template and start from it again.
- **Video or stills.** Make a moving shot, or switch to **Still** and keep a film strip of still setups, each with its own prompt.
- **Place people and props.** Men, women and children, tables, chairs, sofas, vehicles (sedan, convertible, coupe, SUV, van, bus, police car, truck), bicycles, scooters and motorbikes people can ride, roads of any length up to 400 m, traffic lights, street lamps, trees (leafy, pine, palm, bare), rocks, buildings, and basic shapes. People get in and out by the door. Make anything up to 20 times bigger or smaller, or type its exact size. Bring in your own `.glb` models and a location photo.
- **Find a model** (Windows app). Search thousands of free 3D models and drag one into your scene, at a real-world size: simple ones from Poly Pizza, detailed ones from Sketchfab (with your own free Sketchfab account).
- **Block the action.** Draw walk paths, send people to floor marks with an arrival time, sit them on a chair or sofa or behind the wheel, change pose mid-shot, and make them look at the camera. They walk and run with real steps.
- **Add a cat, a dog or a horse.** They stand, sit, walk and run. Give one a path, and its legs follow.
- **Move the camera.** Pick a one-click move (dolly in or out, orbit, truck, crane, pan, tilt, zoom, drone rise, reveal), set a start and an end, or press Record and fly it live. Or [draw the path](#draw-the-cameras-path) on the floor, bend it, and set its speed from stop to stop. Mount the camera at a person's eyes or on a car's dashboard.
- **Real lens controls.** Focal length in mm, depth of field, dutch roll, handheld shake, and ease in and out.
- **Focus that follows.** Pick someone and they stay sharp while they or the camera move. Or pull focus from one person to another: choose who, when and how long.
- **A camera that feels real.** Natural motion gives the float and weight of a real rig, Operator lag lets the aim trail a moving subject, and video exports can have motion blur.
- **Light it.** Time of day, sun direction and shadows, or a preset: Studio, Day, Overcast, Sunset, Night. Clouds from clear to stormy.
- **Make it rain or snow.** Drag one strip from blizzard to dry to downpour, and set the wind. Drops stay out of cars and roofed places.
- **Try versions.** Takes keep alternative versions of a scene, and you can compare two side by side. Shots hold several camera setups on the same scene.
- **Say who they really are.** Fill in **Real look** with a few words and a photo for any person, vehicle or prop. The prompt includes it, and the photos are saved with your clip.
- **Check your shot.** Before you export, ShotRef lists what looks like a mistake, with a picture of each and what to do about it.
- **Export what the AI needs.** **Export for AI** makes one zip with the video, the prompt and the first and last frame. Or save only one part:
  - MP4 of the shot, from 720p up to 4K, in 16:9, vertical and other aspect ratios
  - PNG of any frame, or a **frame pack** (start, middle and end frames plus the prompt) for image-to-video models
  - A **contact sheet** of every shot
  - Render styles: shaded, clay, **depth** and **normals**
  - A **prompt writer** that describes the shot in plain words from your scene
- **Never lose work.** Autosave, undo and redo, and **My projects**: everything you worked on, by day, with a search. Projects save as small `.shotref` files.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/img/01-start-a-shot.png" alt="The start window: ready-made shots with one person, two people, cars and products, and empty sets"><br><sub><b>Start.</b> Pick a ready-made shot or an empty stage.</sub></td>
    <td width="50%"><img src="docs/img/02-build-the-scene.png" alt="Build step: two people at a café table, with the camera view in the corner"><br><sub><b>1 · Build.</b> Drag people and props around. The camera view stays in the corner.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/03-frame-the-camera-move.png" alt="Frame step: one-click camera moves and keys on the timeline"><br><sub><b>2 · Frame.</b> Set a start and an end, or pick a one-click move.</sub></td>
    <td width="50%"><img src="docs/img/04-export-and-prompt.png" alt="Export step with one button for everything and an auto-written prompt"><br><sub><b>3 · Export.</b> One zip for your AI tool, or only the part you need.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/05-depth-render.png" alt="The same shot rendered as a depth pass"><br><sub><b>Depth pass</b> for depth-guided video models.</sub></td>
    <td width="50%"><img src="docs/img/06-normals-render.png" alt="The same shot rendered as a normals pass"><br><sub><b>Normals pass.</b> Same shot, same move.</sub></td>
  </tr>
</table>

## Download

Get the latest build from the **[Releases page](https://github.com/alistotleLB/ShotRef/releases/latest)**.

| You want | Download | Notes |
|---|---|---|
| Windows app, installs like normal | `ShotRef-Setup-<version>.exe` | Start menu entry, double-click `.shotref` files to open them |
| Windows app, no install | `ShotRef-<version>-portable.exe` | Run it from anywhere, for example a USB stick |
| Any computer, nothing to install | **[Open ShotRef in your browser](https://alistotlelb.github.io/ShotRef/)** | Mac, Windows and Linux. Best in Chrome or Edge. Always the latest version |
| The browser version as a file | `ShotRef.html` | One file. Double-click it. Works without internet |

> **Windows says "Windows protected your PC".** The Windows builds are not code-signed yet, so SmartScreen warns about any new app. Click **More info**, then **Run anyway**. The whole source is in this repository, and you can build the same files yourself (see [docs/DEVELOPING.md](docs/DEVELOPING.md)).

Your scenes, photos and models stay on your computer. ShotRef goes online for three things only: to check for a new version (the Windows app and the web page), when you use Find a model (Windows app), and when you use the AI assistant. Then your request, any photo you attach and a description of your scene go to Anthropic, the company that makes Claude.

## Quick start

1. **Start from a template.** Open ShotRef and pick a finished shot, or click an item on the left and then click the floor to place it.
2. **Block it.** Drag people and props across the floor. Drag the orange ring to turn them. Press `T` for a top-down floor plan.
3. **Move people.** Select a person and click what they should do in the row under the picture. Or press **Draw walk path** and click points on the floor. Drag them onto a chair to sit them down.
4. **Frame the shot.** Press `C` for camera view. Drag to orbit, scroll to dolly, `W A S D Q E` to fly.
5. **Make the move.** Press **Set start**, reframe, then **Set end**. Or pick a one-click move such as **Orbit right** or **Dolly in**, or press **Draw path** and click the camera's stops on the floor.
6. **Export.** Press `3`. Click **Export for AI**: one zip with the video, the prompt and the first and last frame.

The full walkthrough, shortcuts and tips are in the **[user guide](docs/GUIDE.md)**.

## Using it with AI video tools

- **Image-to-video** (Kling, Runway, Veo, Higgsfield and similar): click **Export for AI**. Use the first frame, the last one too if your tool takes it, and paste the prompt ShotRef wrote.
- **Video-to-video and motion references:** upload the **video** from the same zip as the reference clip.
- **Depth-guided workflows:** switch the render style to **Depth** or **Normals** before exporting.
- Every tool has its own limits on length, size and features. Check yours, then match the **Aspect** and **Length** in ShotRef's Export step.

ShotRef is not affiliated with any of these tools.

## FAQ

**Do I need to know 3D?** No. The mannequins are simple on purpose. If you can place a camera on a set, you can use ShotRef.

**Is it really free?** Yes. It is open source under the MIT license.

**Does it need an account or internet?** No account. The Windows app and the `ShotRef.html` file work without internet; the web page needs it only to open. Two optional extras use the internet: the AI assistant (your own Anthropic account) and Find a model (a free Sketchfab account if you want Sketchfab's models).

**What does the AI assistant cost?** ShotRef is free. Anthropic charges your account for what the assistant uses: a small amount per request, more for big scenes and photos. You choose the model at the top of the chat: Opus 5.6 is the default, Fable 5.2 is the most capable (about twice the price), and Sonnet 5.6 is faster (about half the price).

**Is the browser version the same as the Windows app?** Almost. It has the same tools, the AI assistant and the same project files. Only the Windows app has Find a model and building from the Claude desktop app. In Chrome and Edge, Save writes back to the same file; Firefox and Safari download a new file each time.

**Where are my projects?** Your work is autosaved in the app. Use **File, Save** to keep a `.shotref` file you can back up or send to someone.

**Why mannequins and not realistic people?** ShotRef is for blocking and camera moves. The AI model supplies the look. A plain figure is faster to place and keeps the model focused on the move.

**Something broke.** Please [open an issue](https://github.com/alistotleLB/ShotRef/issues). Say what you did, what happened, and attach the `.shotref` file if you can.

## Build from source

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm run build   # writes dist/ShotRef.html
```

More about the code, tests and the Windows build is in [docs/DEVELOPING.md](docs/DEVELOPING.md).

## Credits and license

ShotRef is released under the [MIT license](LICENSE).

Built with [three.js](https://threejs.org) for 3D, [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) for MP4 files, [esbuild](https://esbuild.github.io) and [Electron](https://www.electronjs.org) for the Windows app, and Anthropic's [Claude](https://www.anthropic.com/claude) for the AI assistant.

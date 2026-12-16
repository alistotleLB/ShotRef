<p align="center">
  <img src="branding/png/app-icon-256.png" width="110" alt="ShotRef icon">
</p>

<h1 align="center">ShotRef</h1>

<p align="center"><b>Block the shot. Move the camera. Guide the AI.</b></p>

<p align="center">
  A simple 3D tool for blocking scenes and camera moves, then exporting reference clips and frames for AI video models like Kling, Runway, Veo and Higgsfield.<br>
  No 3D skills needed. Free. Works offline. New: describe a shot or drop in a photo, and the AI assistant builds it for you.
</p>

<p align="center">
  <a href="https://github.com/alistotleLB/ShotRef/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/alistotleLB/ShotRef?color=ff9a3c&label=release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-ff9a3c"></a>
  <img alt="Windows, or any browser" src="https://img.shields.io/badge/runs%20on-Windows%20%7C%20Chrome%20%7C%20Edge-444">
</p>

<h3 align="center">
  <a href="https://github.com/alistotleLB/ShotRef/releases/latest/download/ShotRef-Setup-1.15.0.exe">⬇ Download ShotRef for Windows</a>
</h3>

<p align="center">
  Free · Windows 10 and 11 · <a href="#download">Other downloads (Mac, Linux, no install)</a> · <a href="docs/GUIDE.md">User guide</a>
</p>

**How to install it**

1. Click **Download ShotRef for Windows** above. Your browser saves `ShotRef-Setup-1.15.0.exe`.
2. Open the file. If Windows says "Windows protected your PC", click **More info**, then **Run anyway** (see [why](#download)).
3. Click **Next** through the installer, and leave **Run ShotRef** ticked on the last page.
4. ShotRef opens on **Start a shot**. Pick a starter set and you're working.

ShotRef updates itself: when a new version is out, it tells you and offers **Restart to update**.

<p align="center">
  <img src="docs/img/03-frame-the-camera-move.png" alt="ShotRef: a living-room scene in camera view with an orbit-right move set up on the timeline">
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

## New: the AI assistant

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

**What you need:** the Windows app and your own Anthropic account. Open the assistant with the **Assistant** button (top right) or Ctrl+K, click **Get a key**, and paste the key it gives you. Anthropic charges your account a small amount for each request, and you can see your spending on their site. Your key stays on your computer.

## What you can do

- **Let the AI set it up** (Windows app). Describe the shot or show a photo, and get angle ideas. See [the AI assistant](#new-the-ai-assistant).
- **Learn it in minutes.** A quick guided tour of the screen, always in the Help menu, and a 30-second car chase demo made in ShotRef.
- **Start from a set.** Two-person dialogue, walk and talk, living room, café table, street, blocking practice. Or an empty stage.
- **Video or stills.** Make a moving shot, or switch to **Still** and keep a film strip of still setups, each with its own prompt.
- **Place people and props.** Men, women and children, tables, chairs, sofas, vehicles (sedan, convertible, coupe, SUV, van, bus, police car, truck), bicycles, scooters and motorbikes people can ride, roads of any length up to 400 m, traffic lights, cones and barriers, trees, buildings, and basic shapes. People sit inside the cars. Bring in your own `.glb` models and a location photo.
- **Find a model** (Windows app). Search thousands of free 3D models from Poly Pizza and drag one into your scene, at a real-world size.
- **Block the action.** Draw walk paths, send people to floor marks with an arrival time, sit them on a chair or sofa or behind the wheel, change pose mid-shot, and make them look at the camera. They walk and run with real steps.
- **Move the camera.** Pick a one-click move (dolly in or out, orbit, truck, crane, pan, tilt, zoom, drone rise, reveal), set a start and an end, or press Record and fly it live. Reshape the path by dragging its points. Mount the camera at a person's eyes or on a car's dashboard.
- **Real lens controls.** Focal length in mm, depth of field with click-to-focus, rack focus, dutch roll, handheld shake, and ease in and out.
- **A camera that feels real.** Natural motion gives the float and weight of a real rig, Operator lag lets the aim trail a moving subject, and video exports can have motion blur.
- **Light it.** Time of day, sun direction and shadows, or a preset: Studio, Day, Overcast, Sunset, Night. Clouds from clear to stormy.
- **Try versions.** Takes keep alternative versions of a scene. Shots hold several camera setups on the same scene.
- **Export what the AI needs.**
  - MP4 of the shot, from 720p up to 4K, in 16:9, vertical and other aspect ratios
  - PNG of any frame, or a **frame pack** (start, middle and end frames plus the prompt) for image-to-video models
  - A **contact sheet** of every shot
  - Render styles: shaded, clay, **depth** and **normals**
  - A **prompt writer** that describes the shot in plain words from your scene
- **Never lose work.** Autosave, undo and redo, and Recent projects. Projects save as small `.shotref` files.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/img/01-start-a-shot.png" alt="Start a shot: pick a starter set"><br><sub><b>Start a shot.</b> Pick a starter set or an empty stage.</sub></td>
    <td width="50%"><img src="docs/img/02-build-the-scene.png" alt="Build step: a living room with two people, with the camera view in the corner"><br><sub><b>1 · Build.</b> Drag people and props around. The camera view stays in the corner.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/03-frame-the-camera-move.png" alt="Frame step: one-click camera moves and keys on the timeline"><br><sub><b>2 · Frame.</b> Set a start and an end, or pick a one-click move.</sub></td>
    <td width="50%"><img src="docs/img/04-export-and-prompt.png" alt="Export step with an auto-written prompt"><br><sub><b>3 · Export.</b> MP4, frames, and a prompt written from your scene.</sub></td>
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
| Any computer with Chrome or Edge | `ShotRef.html` | One file. Double-click it. Works offline. Mac and Linux users use this one |

> **Windows says "Windows protected your PC".** The Windows builds are not code-signed yet, so SmartScreen warns about any new app. Click **More info**, then **Run anyway**. The whole source is in this repository, and you can build the same files yourself (see [docs/DEVELOPING.md](docs/DEVELOPING.md)).

Your scenes, photos and models stay on your computer. ShotRef only goes online to check for updates (Windows app), and when you use the AI assistant: then your request, any photo you attach and a description of your scene go to Anthropic, the company that makes Claude.

## Quick start

1. **Start from a set.** Open ShotRef and pick a starter set, or click an item on the left and then click the floor to place it.
2. **Block it.** Drag people and props across the floor. Drag the orange ring to turn them. Press `T` for a top-down floor plan.
3. **Move people.** Select a person, press **Draw walk path** and click points on the floor. Drag them onto a chair to sit them down.
4. **Frame the shot.** Press `C` for camera view. Drag to orbit, scroll to dolly, `W A S D Q E` to fly.
5. **Make the move.** Press **Set start**, reframe, then **Set end**. Or pick a one-click move such as **Orbit right** or **Dolly in**.
6. **Export.** Press `3`. Export the video (MP4), grab the frame pack, and copy the prompt.

The full walkthrough, shortcuts and tips are in the **[user guide](docs/GUIDE.md)**.

## Using it with AI video tools

- **Image-to-video** (Kling, Runway, Veo, Higgsfield and similar): export the **frame pack**. Use the start frame as the first frame, and paste the prompt ShotRef wrote.
- **Video-to-video and motion references:** export the **MP4** and upload it as the reference clip.
- **Depth-guided workflows:** switch the render style to **Depth** or **Normals** before exporting.
- Every tool has its own limits on length, size and features. Check yours, then match the **Aspect** and **Length** in ShotRef's Export step.

ShotRef is not affiliated with any of these tools.

## FAQ

**Do I need to know 3D?** No. The mannequins are simple on purpose. If you can place a camera on a set, you can use ShotRef.

**Is it really free?** Yes. It is open source under the MIT license.

**Does it need an account or internet?** No. Everything works offline without an account. Only the optional AI assistant needs the internet and your own Anthropic account.

**What does the AI assistant cost?** ShotRef is free. Anthropic charges your account for what the assistant uses: a small amount per request, more for big scenes and photos. You choose the model at the top of the chat: Opus 5.5 is the default, Fable 5.2 is the most capable (about twice the price), and Sonnet 5.5 is faster (about half the price).

**Why isn't the assistant in the browser version?** The browser version (`ShotRef.html`) never goes online. The assistant needs to reach Anthropic, so it's only in the Windows app.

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

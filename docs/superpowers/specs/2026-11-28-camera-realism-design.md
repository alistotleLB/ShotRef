# Camera realism: weight, operator lag, motion blur

Asked for by Ali on 2026-11-28 after a critique of Natural motion and Handheld: "let's build 1 and 2 and 4", with a reference clip: "you can use this video for motion reference".

The three are: 1. give the camera weight (and rebuild the tremor so it cannot pulse and has no gap in the middle); 2. motion blur in exports; 4. operator lag when the camera follows a subject. Number 3 (one "Camera rig" choice instead of two sliders) was not picked and is not built.

## The reference clip, measured

`C:\Users\USER\Desktop\Hannet\Videos\123.mp4` (Ali's file, not copied into the project): 1920 x 1080, 24 frames a second, 30 s, eight shots. Camera-only movement was measured frame to frame (8 tiles, phase correlation, median of the tiles so the actress is left out), the intended move (everything slower than about half a second) taken out, and the rest split by how fast it is. RMS pixels on a 1920-wide frame:

| Shots | 0.3-1 Hz | 1-2 Hz | 2-4 Hz | 4-8 Hz | 8-12 Hz |
|---|---|---|---|---|---|
| Handheld (4 shots) | 5.9 to 22 | 2.6 to 6.7 | 0.8 to 2.4 | 0.45 to 0.86 | 0.29 to 0.51 |
| Gentle move (1 shot) | 0.89 | 0.56 | 0.37 | 0.36 | 0.17 |
| Locked off (3 shots) | under 0.1 in every band |||||
| Natural motion as first built, 1.0, camera still (pan only, 30 mm) | 0.71 | 0.24 | 0.25 | 0.11 | 0.02 |
| the same at 15 m/s | 1.14 | 0.91 | 1.01 | 0.46 | 0.08 |

What it says: real camera movement is "red": most of it is slow float, and each faster band holds roughly half the one before. The first build was flat from 0.3 to 4 Hz, so it read as buzz rather than float. A locked-off shot is truly still.

## Part 1: the camera has weight (Natural motion, second version)

Still one slider, `camera.natural` 0 to 2 (the feature has not shipped, so its look may change freely). Still a layer on the picture only, and still a pure function of shot time. It now has two parts.

### Float (replaces drift and micro-jitter)

Five layers of value noise whose lattice rates double: 0.7, 1.4, 2.8, 5.6 and 11 a second (value noise moves at about half its lattice rate, so this covers about 0.35 to 5.5 Hz, safely under the 12 Hz a 24 frames a second export can show). Each layer has a base size, and the faster layers also have a part that grows with the load.

At slider value 1, yaw in degrees (peak); pitch is 0.8 of yaw, roll 0.5 of yaw:

| Lattice rate | 0.7 | 1.4 | 2.8 | 5.6 | 11 |
|---|---|---|---|---|---|
| Base | 0.10 | 0.07 | 0.045 | 0.03 | 0.015 |
| Added per unit of load | 0.02 | 0.03 | 0.06 | 0.06 | 0.03 |

Sideways and up-down, base only, in millimetres: 5, 3, 1.5, 0.8, 0.4 (up-down is 0.8 of sideways).

Load `L = 0.75 x min(1, speed / 15) + 0.5 x min(1, accel / 8) + 0.35 x min(1, turn / 90)`, where speed (m/s), accel (m/s²) and turn (degrees a second) are **averages over the last half second** of the clean camera, not the values at one instant. That is what stops the tremor pulsing at keys.

As built (2026-11-28): every layer above the slowest is band-limited (the noise minus its own average over one lattice step either side), so each stays in its own band and the slow band hardly grows with load. A filtered layer can reach up to twice its listed size, so the sizes in the table are settings, not peaks. Measured with the tool below at 1.0 with the camera still: 0.96, 0.51, 0.31, 0.17, 0.06 px in the five bands, against the reference's gentle move at 0.89, 0.56, 0.37, 0.36, 0.17 (whose two fastest bands sit close to the measuring noise); at load 1: 1.28, 1.04, 0.88, 0.50, 0.17. The sizes were left as they are.

These sizes are the starting point; they are tuned against the table above with `node scripts/check-street-chase.cjs --natural` (which prints the same five bands). Target at 1.0: with the camera still, close to the reference's gentle move times 1.5; at 15 m/s, the slow bands about the same and the 1 to 8 Hz bands two to three times the gentle move.

### Weight (new)

The camera answers its own movement the way a mass on a soft mount does. Rotation only: the path is never moved, so every clearance stays true.

All three read the clean camera over the last 1.25 s (sampled every 1/30 s) and pass it through one damped spring, natural frequency 1.6 Hz, damping 0.5, impulse response `h(τ) = e^(−ζωτ) sin(ω_d τ) / ω_d` with `ω = 2π x 1.6`, `ω_d = ω √(1 − ζ²)`.

| Response | Driven by | Size at slider 1 | Never more than | What you see |
|---|---|---|---|---|
| Aim trails and overshoots | the angular acceleration of the camera's heading and of its tilt | 0.10 x the spring's answer (a steady 600°/s² gives 0.6°) | 2.5° | at the start of a pan the picture hangs back; when the pan stops it carries on a little and comes back |
| Bank | sideways acceleration (m/s²), smoothed by the same spring with unit gain | 0.25° per m/s² | 3° | the top of the camera tips toward the inside of a turn |
| Nod | forward acceleration (m/s²), smoothed the same way | 0.12° per m/s² | 1.5° | braking tips the view down, pulling away tips it up |

Everything scales with the slider. Before 0 s the camera is taken to have been moving just as it moves at 0 s, so a shot that starts mid-move has no start-up kick; a camera moving in a straight line at a steady speed gets no weight response at all, at any time.

## Part 2: operator lag

A saved number per shot camera, `camera.lag`, 0 to 2, default 0 (old files draw unchanged). It only does anything while the camera is told to keep aimed at a subject (`camera.lookAtId`).

A real operator follows a steady mover without falling behind, and is caught out only when the subject changes speed or direction. So the aim error is driven by the subject's **acceleration**: `e(t) = lag x ∫ h(τ) a_subject(t − τ) dτ` over the last 2 s, with a softer spring (0.64 Hz, `ω = 4`, damping 0.55), and the picture aims at `subject − e`. A steady 3 m/s² gives 0.19 m at slider 1; the error is never more than 1.5 m times the slider. Before 0 s the subject is taken to have been moving as it moves at 0 s.

It is a layer on the picture (a turn of the render camera from "toward the subject" to "toward the trailing point"), like Natural motion: keys, the aim line, focus and measured framing read the clean pose. It does not move a camera that travels with its subject (`follow`); it only turns it.

Where it lives: Shot tab, Subject section, a slider "Operator lag" shown only while a subject is chosen. Note: "A real operator reacts a moment late when the subject speeds up, stops or turns, then catches up."

## Part 3: motion blur in exports

A saved setting, `settings.motionBlur` (true or false, default false), a checkbox "Motion blur" in the Export panel with the note "Fast movement smears across each frame, like a real shutter. The video takes much longer to export."

When on, every frame of a video export is the average of 16 moments spread evenly over half the frame's time (a 180° shutter), centred on the frame's own time and kept inside the shot. Each moment is a full draw of the shot (people, cars, lights, camera with its layers, depth of field), so anything that moves blurs, and the camera's float blurs with it. The average is taken on the graphics card in a high-precision buffer, in linear light where the pipeline allows.

Only the offline video export (MP4, and the every-shot export) uses it. Still frames, the frame pack, the contact sheet, the live view and the real-time WebM fallback stay sharp.

Cost: about 16 times the drawing time. The chase's 8-second export becomes roughly two minutes.

## Approaches considered

- Weight by simulating a spring forward from 0 s: simplest to write, but a frame would depend on every frame before it, and scrubbing or exporting from the middle would need the whole history replayed. Reading a fixed window of the past keeps each frame a pure function of its time.
- Operator lag as a plain delay or low-pass of the subject's position: falls behind any steady mover (3 m behind a car at 15 m/s), which no operator does.
- Motion blur as a screen-space smear from velocity: cheap, but wrong at edges and for anything turning; the average of real sub-frames is correct by construction and needs no new shader maths.
- Putting weight into the keys: no feature for users, and uneditable.

## Not in this change

The "Camera rig" choice; a new look for Handheld (the reference suggests it should get the same red texture; left for Ali to decide); shutter angle and sample count as settings; blur in the live view.

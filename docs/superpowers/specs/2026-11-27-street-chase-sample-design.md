# Street chase: a 30-second one-take sample project

Design for Ali's approval. Written 2026-11-27.

## What Ali asked for (his words)

"I want you to Create a very impressive one 30 second shot sample project that demostrates to new users the power of Shotref. Imagine a complex sequence with different characters, very dynamic camera movement, diverse angles, all in one seemless shot with no cuts. ... You will be doing the modeling and the animation. The project will be saved as a sample project."

"Oh, also, you can create new assets if needed."

On the three ideas: "Let's do number 1, but intensify the action, a more impressive car chase scene. Make the camera moves feel natural."

## Intent

A new user opens one file, presses Play and sees what ShotRef can do: a busy street, people who react, three cars in a chase and a camera that goes from rooftop height to the road surface and back, all in one unbroken take. It should make them think "I could block my own shot like this".

## Goals

- One shot, 30.0 s at 24 fps, 16:9, no cuts and no second shot or take.
- A car chase that reads at a glance: one car fleeing, two police cars after it, people getting out of the way, one near miss and one crash through a stack of crates.
- Many angles in the one take: high and wide, eye level, road level, door height beside the car, in front of the car looking back, high and wide again.
- Camera moves that feel flown by a real operator (see "Natural camera").
- Opens in the released ShotRef 1.8.0 with no repairs and no app changes.

## Not in scope

- No change to the app's code or its built-in props. Anything new (a delivery truck, police light bars, crates, cones, road markings) is built inside the project from ShotRef's own shapes, grouped so each selects as one item.
- Not added to the Start window. That is a change to the app and gets its own question to Ali once the shot exists.
- No imported 3D models or photos, so the file stays small and works on the claude.ai page.

## What would make it a failure

- A robotic camera: straight-line moves, sudden stops, a turn with no lean.
- The camera passing through a building, a car, a person or the ground.
- Cars that slide like soap: no steering, no lean, no weight.
- Action so busy that a first-time viewer cannot tell who is chasing whom.
- A file that plays in stutters on Ali's machine.

## Approaches considered

The shot idea: three were offered (street handoff, house party, desert road). Ali picked the street and asked for a bigger car chase.

How it gets made (Claude's call; Ali handed over the how):

1. **Key it by hand in the app** through the browser. Closest to what a user does, but slow, hard to repeat and hard to fine-tune a 30-second camera path.
2. **A generator script that writes the project file** (picked). The street, the car paths and the camera are worked out in a script, which writes `samples/street-chase.shotref`. Every number can be tuned and the file rebuilt in a second. The result is an ordinary project file: nothing in it that a user could not have made in the app.
3. **Add new built-in props to the app** (truck, police car, cone). Nicer for all users, but it changes the app while Still mode is being built on another branch, and the sample would then not open in 1.8.0. Left as a possible follow-up.

## The street (top view, north is +Z)

```
   cross avenue ─────────────────┬────────────────►  the fleeing car leaves east; camera rises (24 to 30 s)
               delivery truck ►  │ ■ crates on the corner
                                 │
                                 │ ▲ road works and cones (the car weaves, 17 to 20 s)
                                 │
                                 │   camera beside the car, then ahead of it (14 to 20 s)
                                 │
                                 │   police pass the camera (9.5 to 11 s)
        café table, bystanders ● │ ● woman on the phone
                                 │
   side street ──────────────────┘   the fleeing car slides in (4.5 s)
```

- Main avenue about 330 m long and 10 m wide with pavements, buildings on both sides (varied height and colour, some stretched to make long blocks), street lamps, trees, parked cars. Dark road surface and lane dashes from floor tiles.
- Light: golden hour (low warm sun, long shadows, a few clouds), light haze so the far end of the avenue fades and the edge of the ground never shows. The exact sun height is tuned on the pictures, because the app only draws shadows near where the camera aims.
- The scene stays inside the app's 600 m ground.
- Budget: 160 items at most.

## Cast

| Who | What they do |
|---|---|
| Woman on the phone | Walks up the pavement, lowers the phone, stops, watches the car come, flinches as it passes |
| Driver and passenger | Ride in the red convertible (the fleeing car). The passenger looks back at the police |
| Police car 1 and 2 | Dark cars with a blue and red light bar. Car 1 clips the crates, spins and stops at the truck. Car 2 makes the turn |
| Man crossing the road | Starts to cross, sees the car, runs back |
| Two people at a café table | Seated, talking; one stands up as the cars pass |
| Bystander at the corner | On the phone, then points after the cars |
| Parent and child | On the pavement near the road works; the parent steps back |
| Delivery truck | Crosses the junction; the near miss |

About ten people, three chase cars, one truck, six or so parked cars.

## Beat sheet

Times are targets; the builder may shift a beat by up to a second to make the action read.

| Time | Action | Camera |
|---|---|---|
| 0 to 4 s | Calm street. The woman walks and talks on the phone. | High over the rooftops, gliding forward and down between the buildings toward her. Wide lens (24 mm). |
| 4 to 8 s | She lowers the phone. Far behind her the convertible slides out of the side street and grows fast, police behind it. She stops and turns to look. | Settles at eye level in front of her, backing away at her pace. Lens eases to 35 mm. The chase arrives in the background of her shot. |
| 8 to 10 s | The convertible blasts past. She flinches. The man crossing runs back. | One motivated whip pan with the car as it passes, dropping toward the road. |
| 10 to 14 s | Both police cars overtake the camera, one each side. | Low over the road, speeding up after them, then climbing a little and threading between the police cars. |
| 14 to 17 s | Convertible at full speed. Passenger looks back. | Pulls level with the car at door height, close on the two riders. Longer lens (50 mm), soft background. |
| 17 to 20 s | The convertible weaves through the road works; cones, the parent and child step back. | Slides ahead of the car and turns to look back at it, police in the background. |
| 20 to 24 s | Junction. The delivery truck crosses. The convertible brakes, slides right around the corner. Police 1 clips the crates (they scatter), spins and stops by the truck. Police 2 makes the turn. | Cuts the inside of the corner low and wide (20 mm), leaning into the turn, crates flying through the frame. |
| 24 to 30 s | The convertible and police 2 race off down the avenue toward the low sun. | Lifts off the road and climbs backward into a high wide shot; the cars shrink into the haze. Ends slowing, never stopping dead. |

## Natural camera

The whole take is designed as one FPV drone flight (the small fast drones used for chase shots). That gives one believable "operator" from rooftop to bumper height, and it sets rules that can be measured:

- **It has weight.** Speed and direction change gradually. No instant start, stop or turn.
- **It leans into turns** (a few degrees of roll, level again on the straights).
- **It lags, then settles.** The aim trails a fast subject by a fraction of a second and catches up without wobbling.
- **One whip only**, and it is motivated by the car passing.
- **The lens changes slowly**, hidden inside a move.
- **A little handheld float** all the way through (low Handheld setting).

How: the script flies a simulated camera that chases an ideal position and aim with a spring (so the lag and the easing come out of the physics), then writes it as camera keys. Motion feel is set to Constant, because the easing is already in the keys. Use as few keys as hold the targets below (expected 30 to 60).

## How it is built and saved

- `scripts/make-street-chase.mjs`: the generator. Plain Node, no new dependency.
- `samples/street-chase.shotref`: the result, format 2, project name "Street chase". Opens with File, Open, by double-click in the Windows app, or by dropping it on the page.
- One new check at the end of `test/smoke.cjs`: the sample opens cleanly, is 30 s long and has its camera keys.
- Nothing is committed, pushed or published without Ali's yes.

## Targets (set before the work; Claude's own)

| # | Test | Target |
|---|---|---|
| S1 | Opens in the built 1.8.0 page | No repairs by the loader, 0 console errors, 30.0 s, 24 fps |
| S2 | Camera weight (measured from the app's own camera at 48 samples a second) | Acceleration 9 m/s² at most; speed 28 m/s at most |
| S3 | Camera turning | 90°/s at most, except the one whip: 240°/s at most for 0.8 s at most |
| S4 | Lean and lens | Roll 12° at most; lens change 12 mm/s at most |
| S5 | Clearance | Camera always 0.4 m or more above the road and 0.6 m or more from any building, car or person |
| S6 | No collisions | Moving cars and people never overlap each other or a building, except police 1 and the crates |
| S7 | Framing | The subject of each beat is inside the middle 80% of the picture for 95% of that beat |
| S8 | Size and speed | 160 items at most, file 300 KB at most, playback in the camera view at 30 frames a second or better on this machine |
| S9 | The look | A contact sheet with one frame per second and six full-size frames, checked by eye; one MP4 export finishes |
| S10 | Nothing else broke | Full `npm test` passes |

Then Ali's checklist: he watches it in the app and says what he thinks.

## Left to the builder

- Exact coordinates, speeds and key times; colours; how many buildings, lamps and trees.
- How the truck, light bars, crates and cones are put together from shapes.
- Whether depth of field is on for the whole take or kept very light.
- The exact sun height and haze.

## Calls Claude made after a reviewer read this (2026-11-27)

- The camera numbers S2 to S4 are measured on the camera's own path, without the handheld float (the float is a few centimetres and is the app's own).
- The sun sits low in the east, the direction the cars leave in, so the last picture looks toward it.
- The convertible tops out near 20 m/s (about 70 km/h), so the camera can pull level with it inside its own speed limit.

## Additions after Ali's reply (2026-11-27)

His words: "nice ..also, use a dramatic sky and lighting. I need to sequence to push ShotRef to it's maximum limits. You can generate new assets, movements, models, if you believe they are useful for future projects."

Claude's reading: the design is approved, with three additions. These replace the "No change to the app" line under Not in scope and approach 3's "left as a follow-up".

1. **Dramatic sky and light.** A storm-light dusk: heavy fast clouds with the low sun breaking under them, warm rim light on the cars, long shadows, haze, glowing street lamps, headlights and police lights. First tried with the settings the app has (sky colour, cloud cover, drift, time of day, haze). A new "Stormy" cloud look is added to the app only if the pictures show the existing looks cannot do it.
2. **Push the limits.** The take uses the full range the app has: pose changes, eyelines, seats, riders, items riding on items, groups, floating items, lens, focus and roll keys, depth of field, handheld, clouds that drift, haze. Where the app falls short for this shot, it is extended (next point) rather than worked around.
3. **New built-in pieces, kept to what future street and car scenes will reuse** (Claude's picks):
   - Props: **Van** (wheels roll and steer like the car's), **Traffic light**, **Traffic cone**, **Road barrier**, **Road** (a strip of asphalt with a dashed centre line, so a street is a few pieces and not dozens of tiles).
   - Car option: **Police lights** (a roof bar that flashes red and blue with shot time, so every render of a frame shows the same flash).
   - Poses: **Drive** (seated, hands on the wheel), **Duck** (flinch, arms over the head), **Film** (holding a phone up to film).
   - Crates stay plain boxes.

What this changes:

- The sample needs the next version of the app, not 1.8.0. Target S1 becomes "opens in the built page of this branch". In 1.8.0 a new prop would show as a plain box.
- New targets: **S11** every new prop and pose can be added from the Add panel and the pose list, saves, reopens and exports; **S12** existing projects look the same (the full `npm test` and the 8 fixed screenshots, with only the Add panel changed).
- The work is done on its own branch, `feature/street-chase`, in its own folder, apart from Still mode. Merging and releasing stay Ali's call.
- Not done without asking: changes to how the app draws light and shadow (for example shadows that reach further in wide shots). If the pictures need that, Ali is asked first.

## Changes made while building (2026-11-27)

- **Sun.** It sits low and just west of north (ahead of the chase), not in the east. With the sun across the avenue, the whole street lay in the buildings' shadow. Now the chase is backlit on the way up the avenue, the woman is lit from the front against a dark sky, and the cross avenue is side-lit.
- **Police passing the camera.** Both pass on the camera's left, close to the lens. One each side would have put the camera across the lane the police drive in.
- **The junction.** The camera does not cut the inside of the corner. It takes the outside, brakes, lets the cars turn across in front of it, then follows: the van, the swerve and the crates all happen ahead of the lens. The camera then climbs behind the cars; there is no turn-around at the end.
- **The passenger** looks at the driver. The app turns a head about 85 degrees at most, so she cannot look back at the police.
- **Stormy cloud look** added to the app (design addition 1 allowed it): the three existing looks gave a pleasant dusk, not a storm sky.
- **A fourth new pose, Walk on phone:** the Phone pose has no walking legs, so the woman would have slid along the pavement.
- **The convertible is rebuilt with a real cockpit.** Ali, on a door-height frame of the two riders: "did you notice whats wrong here ?" The built-in convertible was a slab with the seats on its top deck, so riders sat on the car, not in it. On the fix: "Yes, rebuild it". Riders in projects saved before the change are moved down with the seats, once, when the project is opened. Cameras are left where they are.
- **The scene is written shifted** (80 m west, 110 m south of where the generator works it out), so the street sits in the middle of the app's ground and the ground's edge stays in the haze.

## The fly-through (added 2026-11-27, after Ali watched the clip)

His words: "Looks great! Can you adjust the camera so it also goes through the font police car window, shows us a POV , then exits from the other window and continues"

Claude's reading: the camera catches the leading police car from behind, goes in through its rear window, holds a view from between the two officers out through the windscreen (the getaway car weaving through the road works ahead), leaves through the windscreen and carries on to the getaway car. A chase drone can fly that line without a sharp turn inside the car. If Ali meant in one side window and out the other, the flight is redone.

What it needs:

- **The closed car gets a real cabin** (it was two solid boxes): see-through windows all round, seats, dashboard, wheel, room for a driver, a clear line through the middle. People can now sit in closed cars.
- **The middle of the take is retimed** to make room: the chase passes the woman at 7.5 s (was 9.0), the cars run at 17.5 m/s on the avenue (was 20.5), and the road works are 24 m further up and longer. The camera is inside the police car for about 1.9 s, from about 13.7 to 15.6 s.
- **More camera keys** (about 82, was 61): four a second from the whip pan to the far side of the police car, where the flight has to be exact; spacing changes two frames at a time so the app's curve does not jolt.

**Target change, S5** (the old target stays: 0.6 m or more from any building, car or person): police car 1 and its two officers are left out of S5 while the camera is over or inside that car. They are judged by a new target instead.

**S13, the way through the police car:** inside for 1.2 s or more; within 0.2 m of the cabin's centre line; between 1.16 and 1.40 m high; 0.25 m or more from an officer's head; 0.25 m or more above the boot and the bonnet.

## Known limits (accepted)

- People are mannequins with the app's poses; riders start in the car.
- The app draws shadows only within about 22 m of where the camera aims, so in the high wide shots far buildings have no shadow.
- Street lamps, headlights and police lights glow but do not light the things around them.

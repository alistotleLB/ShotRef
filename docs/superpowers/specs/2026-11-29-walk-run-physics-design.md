# Walking and running that look right: design

Approved by Ali on 2026-11-29. Built in `.claude/worktrees/real-mount` on top of the real-mount work (the point of view rides on the walk, so the two are tuned together).

## Ali's words

"can you check why the person walk animation is jittery?" Then, on the diagnosis and the three proposed changes (round the bounce, keep a steady pace on drawn paths, smooth the start and stop): "yes, improve the walking physics as much as you can. walking and running"

## What is wrong today (measured 2026-11-29, 240 samples a second, built page)

1. Body height is set from the lowest of four sole points (`posePerson`, `P.pelvis.position.y -= minY`): a 6.0 cm bounce with a sharp V once per step; vertical speed flips by up to 1.47 m/s inside one 1/240 s sample.
2. The pace is not the pace that was set: 1.4 m/s becomes 0 to 2.1 to 0 with two path points and 1.05 to 1.85 m/s through six (the "smooth" curve through the points); the legs follow the distance, so they speed up and slow down too.
3. At start and stop the pose snaps as the speed crosses `minSpeed` (hip swing speed jumps 70 to 160 degrees a second).
4. The legs are two sine waves on the hips: the planted foot is not held on the ground (known: "feet slide slightly at heel strike"), there is no real stance and swing, and the run has no flight. The elbow has a hard corner (`Math.max(0, -s)`).
5. One stride length whatever the speed (1.45 m walk, 2.6 m run for a 1.75 m person): a slow walk is the same walk in slow motion.

## Goals

- A walk and a run that read as a person moving under their own weight, in the editor, in shot renders and from the point-of-view mount.
- No jitter: every joint and the body move smoothly, at any playhead time, forwards or scrubbed.
- The planted foot stays planted.
- A drawn path is walked at the speed that was set.

## Not goals

- Motion capture, physics simulation, or anything that carries state from one frame to the next. Everything stays a pure function of the state and the time `t` (scrubbing, thumbnails, motion-blur sub-frames and the point-of-view head all pose at arbitrary times).
- New controls. No new slider or option for Ali.
- Cars and vans (their drawn paths have the same pace problem; left for later).
- Walking on stairs or slopes, turning in place, sidestepping, walking backwards.

## Would make it a failure

- An existing project or the car chase demo changes its timing or where anybody is at a given time.
- The walk looks more robotic or floaty than today, or the point of view gets less comfortable.
- Playback or export clearly slower.

## Approaches

- **A. Patch the symptoms**: a soft minimum for the body height, smoothstep on the blends. Cheap; removes the kinks but keeps the sine legs, the sliding feet and the missing flight. Not "as much as you can".
- **B. A procedural gait with leg IK (picked)**: per cycle phase, each foot follows a ground path (stance: fixed on the floor while the body passes over it; swing: lifted and carried forward), the hips follow a smooth height, sway and turn curve, and the hip and knee angles are solved from hip to ankle (two-bone IK). Feet are planted by construction and everything is smooth by construction. It still returns the same pose values (`lHip`, `lKnee`, `spine`, ...), so pose blending, pose changes over time, seats and the eyeline keep working.
- **C. Tables of joint angles from gait data**: realistic at one speed, but hard to retarget to three body types, any height and any speed without the feet drifting.

Ali handed over the how; B is Claude's pick.

## Design

### The gait (Walk, Run, and poses that walk, such as Walk on phone)

- **Phase from distance, stride from speed.** The cycle advances with the distance travelled divided by the stride at that moment, so feet match the ground. The stride grows with speed (walk: about 1.2 m at 0.7 m/s, 1.45 m at 1.4 m/s, 1.7 m at 2 m/s for a 1.75 m person; run: about 2.0 m at 2.5 m/s, 2.5 m at 3.5 m/s, 3.2 m at 5 m/s) and scales with height. `personMotion()` already walks the path in 1/40 s steps; it returns the phase.
- **Walk**: stance about 60% of the cycle, swing 40%, both feet down for about 10% twice a cycle. The body is lowest when both feet are down and highest over the planted foot. Heel first, toe last; the knee gives a little as the weight lands and bends about 60° in the swing. Hips shift a couple of centimetres over the planted foot and turn a few degrees with the stride; shoulders turn the other way; arms swing opposite the legs from the shoulder with a soft elbow; the head stays level.
- **Run**: stance about 35 to 40%, with a flight where neither foot is down. The body is lowest in the middle of stance and highest in flight. Forward lean, elbows near 90°, the knee folds well up in the swing, the foot lands close to under the body.
- **Start, stop and slow speeds**: steps shorten and the gait fades into the standing pose smoothly as the speed falls; no snap at any threshold.
- **Body height** comes from the gait's own smooth curve while walking or running. Every other pose keeps today's rule (lowest sole on the floor), and a blend between the two is smooth.

### Steady pace on a drawn path (people)

- "Draw walk path" marks the person with a new saved field `opts.evenPace`. For such a person the position between two path points moves along the same curve as today, at a constant speed within the segment, reaching each point at its key time. A short ease at the very start and the very end only.
- No flag, no change: existing projects, starter sets and the demo keep their timing exactly. Older builds ignore the flag and show the old uneven pace.

### The point of view

The mount's head softening is retuned to the new gait (or dropped if the new head motion already meets the targets).

## Targets (set before the work, Claude's; measured in the built page at 240 samples a second, 1.75 m man, straight path)

| What | Today | Target |
|---|---|---|
| Walk 1.4 m/s: body (pelvis) rise and fall | 6.0 cm | 3 to 5 cm |
| Walk: biggest change of vertical speed between two samples | 1.47 m/s | under 0.05 m/s |
| Walk: planted foot drifts over the floor during its stance | to be measured first | under 1.5 cm |
| Walk: lowest sole | on the floor | within 0.5 cm of the floor while a foot is planted |
| Walk and run, steady: no jumps or corners, and joint sizes | 55 to 150 °/s | (a) for hip, knee, ankle (foot pitch) and pelvis height, the figure at 960 samples a second is at most 0.5 × the figure at 240 + 5 °/s (pelvis: + 0.005 m/s); no toe moves more than 1.2 cm in one 1/960 s sample. (b) At 240: walk 1.4 m/s hip < 30, knee < 50, shoulder and elbow < 12 °/s; run 3.5 m/s hip < 120, knee < 230, shoulder < 15, elbow < 12 °/s. Also a 5 m/s run (rule a, no NaN, knee never straighter than Stand) and on-the-spot Walk and Run at Action speed 1×, 2×, 3× (rule a) |
| Start and stop (first and last second) | 70 to 500 °/s | rule (a) over the first and the last second; no joint more than 25 °/s per sample above its steady figure at that speed; pelvis vertical speed step under 0.05 m/s; 1 s after the path ends the legs are within 2° of Stand and both heels on the floor (within 0.5 cm) |
| Walk: head rise and fall | 6.1 cm | 2 to 4.5 cm |
| Run 3.5 m/s: share of each step with both feet off the floor | 0 | 15 to 40% |
| Run: body rise and fall, smooth as above | - | 6 to 10 cm |
| Run: planted foot drift | to be measured first | under 3 cm |
| Slow walk 0.7 m/s: steps per second | 0.97 (slow motion) | 1.1 to 1.4 |
| Drawn path, 6 points, 1.4 m/s: speed in the middle 70% | 1.05 to 1.85 m/s | 1.36 to 1.44 m/s |
| Drawn path: reaches each point at its key time | yes | within one frame; path shape unchanged within 1 mm |
| Point of view: bob at a walk / wobble on a straight walk | 3.35 cm / 0° | 1.5 to 4 cm / under 1° |
| Cost of posing one walking person | to be measured first | under 1.5 times today |

Replaced on 2026-11-29 after review: the row "Walk and run, steady" was "biggest change of hip, knee, shoulder, elbow swing speed between two samples: under 12 °/s", and the row "Start and stop" was "under 25 °/s". A single 12 °/s limit on the sampled figure cannot tell a jump or a corner from a joint that simply turns round quickly (a knee folding in a run), so the rows now test continuity by halving the sample step, with per-joint sizes.

## Constraints

- CLAUDE.md rules (single offline file, both environments, pure functions of `t`).
- Only added fields in the project file (`opts.evenPace`).
- Three body types, heights from child to tall, scaled people, people riding on something, Walk on phone, pose changes over time, the eyeline, seats: all keep working.
- No test may open a window in front of Ali: headless browsers only; no Windows app tests on this branch.

## Left to the builder

The exact curves and constants, tuned by measuring against the table and by looking at rendered frame strips; how the stride follows speed; cache shapes.

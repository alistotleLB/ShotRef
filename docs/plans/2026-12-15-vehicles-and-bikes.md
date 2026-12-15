# One Vehicle item, and bikes with riders (2026-12-15)

Ali's request: the Add panel's Car and Van become one **Vehicle** tile with a Kind choice (Sedan, Convertible, Coupe, SUV, Van, Bus, Police car, Truck = box lorry), and a new **Bikes** category (bicycle, scooter, motorbike) that people can ride.

## Saved data (only new fields; older builds still open the files)

- Kinds are stored on the two existing types, so an older build shows something close instead of a grey box:
  - `type:'car'`: Sedan (no flags), Convertible (`opts.convertible`), Police car (`opts.police`), and the new `opts.kind: 'coupe' | 'suv'` (an older build draws a sedan).
  - `type:'van'`: Van, and the new `opts.kind: 'bus' | 'truck'` (an older build draws a van).
- `vehicleKind(o)` reads the kind; `setVehicleKind(o, kind)` writes the flags and the type. An unknown `opts.kind` string (from a newer build) is kept and read as the base kind; a non-string is removed by `normalizeProject`.
- Bikes are three new types, `bicycle`, `scooter`, `motorbike` (mountable, `cat:'Bikes'`). An older build draws its unknown-type box.
- One new pose, `ride` (seated): its shape comes from the bike the person sits on (pedalling on the bicycle, feet on the boards of the scooter, the motorbike's stance).

## Code

1. `isVehicle` (drives along a path: wheels, steering, speed, prompt) covers cars, vans and bikes; `isBike`, `carriesRiders` (seats that take people along). Every `type === 'car'` seat/ride check goes through these.
2. Car builder takes a cabin (`CAR_CABIN` for the sedan unchanged, `COUPE_CABIN`, `SUV_CABIN` with a lift and bigger wheels). New builders for bus and truck (see-through glass through `seeThrough`, seats, steering wheel placed for the Drive pose), and the three bikes (front fork and bars steer, wheels roll).
3. Seats (`seatsOf`) and mount spots (`MOUNT_SPOTS`) per kind; bikes' dashcam is the handlebars ("handlebars" in every message).
4. Kind switch: one undo step; riders move seat to seat (same index, else the nearest free one), extras get off beside the vehicle; the dashcam moves with `reseatSpot`; an automatic name ("Car 2") follows the kind.
5. Riding: sitting on a bike takes pose `ride` and rides along; the pose solves legs and arms to the pedals or footrests and the grips (two-bone, in the side plane) with the pelvis held on the saddle; the bicycle's cranks turn with the distance ridden and the legs follow them.
6. Words: `describeObj` per kind ("a red SUV", "a white box truck", "a blue bicycle"), `DOES/THEN_DOES` for ride, "rides the bicycle", "gets on the scooter"; the assistant's catalogue, a `kind` field in change/add items and `seat_person` pose `ride`.
7. Checks at the end of `test/smoke.cjs`: kind switching (riders, undo, names), old files (police convertible, van, sedan) unchanged, each new vehicle's seats and glass, a rider on each bike riding a path, the camera on a bike.

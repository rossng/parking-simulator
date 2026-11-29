# Teaching approach: reference points

The goal is not just to know *how* a parallel or bay park works, but to remember **what to look for and when to act**, using references a driver can actually see, not distances they would have to estimate.

## What instructors teach

UK driving instruction is built on *reference points*: a visible alignment between part of your car and something outside, paired with an action. The common ones:

**Parallel parking** (kerb on the left)
- Pull alongside the lead car, about a door's width out, back bumpers level.
- Reverse until its back bumper is level with your back wheel (often taught as "in your rear side window"), then steer towards the kerb (often "one turn").
- At about 45°, when the kerb dips into the corner of the left mirror, straighten.
- When your front corner clears its back corner, go full lock away to swing the front in ("two turns"), then straighten ("one turn"). This sequence is the **1-2-1** method.

**Reverse bay parking**
- Drive past until the middle of your passenger door or mirror lines up with the line two (some say three) along from the bay.
- Full lock towards the bay and reverse; watch the bay lines appear in both mirrors.
- Straighten when the lines are parallel with the car, then reverse in and stop.

**The caveat every source gives:** reference points vary between cars, with driver height and with bay width. Your instructor will adjust them for your car.

Sources: [RAC](https://www.rac.co.uk/drive/advice/learning-to-drive/how-to-parallel-park), [AA](https://www.theaa.com/driving-school/driving-lessons/advice/beginners-guide-to-bay-parking), [Carwow](https://carwow.co.uk/editorial/driving-rules-and-laws/driving-licences/how-to-reverse-bay-park), [Drivingtesttips: bay](https://drivingtesttips.biz/bay-parking-reference-points.html), [Drivingtesttips: parallel](https://drivingtesttips.biz/parallel-parking-reference-points.html), [Passrates](https://passrates.uk/guide/driving-test-parallel-park), [Start Rescue: 1-2-1 method](https://www.startrescue.co.uk/breakdown-cover/motoring-advice/safety-and-security/how-to-parallel-park-in-6-steps-121-method), [Passmefast](https://www.passmefast.co.uk/parallel-parking-manoeuvre-guide), [Veygo](https://www.veygo.com/learner-driver-insurance/guides/parallel-parking).

## Principles

1. **Moments, not distances.** Each manoeuvre is 3–4 *moments*, each a **cue → action** pair, worded as what you see ("Its back bumper level with your back wheel → full lock towards the kerb"). That is the chunk people remember on the road.
2. **Show the cue from the driver's seat.** In coached lessons the car is cut away: translucent glass, no roof, and a driver in the right-hand seat (UK). Each moment says *where to look*: a beam runs from the driver's eye straight through the right window, or bounces off the door mirror, to the feature. The window or mirror in use glows, and the feature is highlighted. Live door-mirror views sit either side of the wheel, so the same cue can be checked in the mirror itself. All of this comes from one shared cabin layout (`cabin()` in `footprint.ts`), so the model, eye, windows and sightlines always agree.
3. **Fade the scaffolding** (worked example → guided → independent):
   - **Demo**: an animated replay with captions in the same cue language.
   - **Guided**: highlights, a closeness meter and a NOW signal.
   - **Call it**: no highlights; you judge the moment and get instant "Perfect / 30 cm late" feedback, like a rhythm game.
   - **On your own**: no help while driving, then a per-moment debrief.
4. **Honest, car-specific references.** The ideal moment is *solved* for your car and the actual layout:
   - For parallel parking, a planner sweeps the textbook method (straight → lock in → straighten → lock out) and takes the middle of the feasible window. The tolerance is how forgiving that gap really is.
   - For bays, it simulates the full-lock swing from the line you're actually driving on, and re-plans if you drive past wider or closer.
   - The wording adapts, e.g. "your mirror *is just short of* the 2nd line past the bay" (city car) vs "*just passes*" (van). This turns the instructors' caveat into something the player sees for themselves.
   - The planner also confirms the textbook rules: in normal gaps, every vehicle's ideal lock point is with its back wheel within about 15–40 cm of the lead car's bumper.
5. **Judge where the car actually pivots.** Steering while still rolling changes the path, so "stop, then full lock" is scored at the point you are stopped and fully locked. Overshooting while braking shows up as "late", which is a real mistake worth learning from.

**First reference point (coned boxes).** The boxes have a cone halfway along each side, and the cue is a side reference: "the middle cones are level with your shoulder". The planner names whichever visible part sits at the car's middle: your shoulder (hatch, SUV), the door pillar just behind you (city car), or the sliding-door seam seen in the mirror (van). The same cue works forwards and in reverse. A "cones vanish under the bonnet" cue was tried and dropped: the corner cones sit wider than the bonnet, so they never disappear behind it.

## Progression in the game

| Chapter | Lesson | Coaching |
| --- | --- | --- |
| Getting started | Stop in the box | Guided: first reference point |
| | Reverse into the box | Call it |
| Bay parking | Reverse into a bay | Guided |
| | Busy car park | Call it |
| Parallel parking | Big gap | Guided |
| | No guides | Call it |
| | Tight street | On your own + debrief |
| No aids | Tight bays, The exam | On your own + debrief |
| Practice | Bay reverse, Parallel | Call it |

## Next ideas

- **Reference-point quiz** (spaced retrieval): quick-fire stills from the driver's seat or mirror, "turn now, or not yet?". It trains the recognition directly, and missed cards come back more often.
- **Driver's-eye inset**: a small view from the driver's eye along the current sightline, framing the window edge, to complete the move from top-down to first-person.
- **Personal calibration**: after a few attempts, show learners their own typical timing error per moment.

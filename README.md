# Parking Simulator

A browser game for learning to manoeuvre a car, from the basics up to parallel parking. You steer by moving the mouse in circles, like turning a real wheel. Built with Three.js, TypeScript and Vite.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
```

## How it plays

- **Learn**: 15 lessons in 5 chapters: Getting started → Steering feel → Bay parking → Parallel parking → No aids. Guides are on early and removed later. Every attempt gets a new random layout, and stars are saved in the browser.
- **Practice**: any manoeuvre (sidestep, turn in the road, bay forwards/reverse, parallel from alongside or the full drive-up) at Easy / Medium / Hard. Layouts are randomly rotated and sometimes mirrored.
- **Free drive**: an open car park.
- **Garage**: pick a city car, hatchback, SUV or van. Each has its own size, turning circle and steering ratio.

Stars: finish (1), with no contact (+1), within the move par (+1).

**Reference points.** Bay and parallel lessons teach the instructor-style "when you see X, do Y" moments, with live door mirrors either side of the wheel and a cutaway car showing the driver's sightline through the relevant window or mirror. Guided lessons highlight each cue and signal NOW; "Call it" lessons rate your timing instantly; later lessons debrief you afterwards. Ideal moments are solved for your car and the actual layout. See [docs/teaching-approach.md](docs/teaching-approach.md).

## Controls

| Input | Action |
| --- | --- |
| Mouse in circles (or slide left/right) | Turn the steering wheel. Circles: one mouse circle is one wheel turn. Slide: ~300 px to full lock. Switch on the home screen or pause menu |
| W / ↑, S / ↓ | Drive forward / reverse (release to stop) |
| Shift | Creep · Space brake |
| Scroll, + / − (0 resets) | Zoom in / out |
| C | Camera: Follow (heading-up), Overhead, North up, Chase, Driver view |
| M | Toggle door mirrors |
| V | Toggle cutaway (driver and sightlines) |
| G | Toggle guides (where allowed) · H show me how (animated demo) · Q/E look in driver view |
| Esc | Pause |

**Touch (phones and tablets, portrait or landscape).** The on-screen steering wheel turns under your fingers: one circle of your finger is one turn of the wheel, as with the mouse, and two thumbs can turn it hand over hand (or drag across it in Slide mode). Hold the ▲ D / ▼ R pedals to drive. Pinch the scene to zoom; the round buttons on the right do pause, camera, guides, mirrors, cutaway and show me how. The game switches between mouse and touch layouts by whichever you last used.

## Code map

| File | Purpose |
| --- | --- |
| `config.ts` | Vehicle presets: dimensions, steering ratio, lock |
| `steering.ts` | Wheel input: circular mouse (pointer lock, virtual hand, dead zone, slip at lock) and the touch wheel |
| `controls.ts` | Active control scheme (mouse/touch, circles/slide) and scheme-dependent wording |
| `vehicle.ts` | Kinematic bicycle model, Ackermann angles, body and tyre footprints |
| `scenario.ts` | Scenario data model, seeded RNG, builder, rotate/mirror transform |
| `generators.ts` | Random layout generators for each manoeuvre, scaled by difficulty and the player's car |
| `challenges.ts` | Lesson progression, tutorial steps, tips, practice types |
| `sceneBuilder.ts` | Turns a scenario into Three.js meshes and the target zone |
| `batch.ts` | Merges static scenery into one mesh per material per grid cell, and shared materials |
| `carMesh.ts` | Procedural EV-style car (handles a future glTF model must provide) |
| `footprint.ts` | Shared body proportions and the matching collision footprint (body, wheels, mirrors) |
| `coach.ts` | Reference-point coaching: moments (cue → action), per-car planning, timing verdicts, highlights |
| `mirrors.ts` | Live door-mirror views (render targets composited into the main canvas) |
| `guides.ts` | Projected wheel paths and turning centre |
| `hud.ts`, `screens.ts` | In-game HUD, and the menu / briefing / pause / result screens |
| `main.ts` | Game state machine, loop, collisions, scoring, cameras |

Collisions use footprints that match the 3D model (body, four wheels with the front pair steering, and wing mirrors) for every car, tested with convex SAT. When a move would collide, the step is bisected so the car stops at the contact point. Kerbs collide with the tyres only, so the body can overhang a kerb as in a real car. Cones (`cones.ts`) are dynamic: the car shoves them using the contact-point velocity, hard hits topple them, and they slide, spin and bump into each other and the scenery. Each cone touched counts once as a contact.

`window.__sim` exposes the vehicle, steering, renderer, scene and `onAction` for debugging and profiling.

Pushes to `main` deploy to GitHub Pages via `.github/workflows/pages.yml`.

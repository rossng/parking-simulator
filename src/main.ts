import * as THREE from 'three';
import './style.css';
import { CAR_PRESETS, CarSpec, DEFAULT_CAR, centreOffset, lockDeg } from './config';
import { CarMesh, buildCar } from './carMesh';
import { obbInside, polyOverlap } from './collision';
import { Poly, carBodyOBB, carFootprint, obbToPoly, toWorld } from './footprint';
import {
  ALL_CHALLENGES,
  CHAPTERS,
  Challenge,
  DIFFICULTIES,
  FREE_DRIVE,
  PRACTICE,
  StepContext,
  practiceChallenge,
  resolveAttempt,
} from './challenges';
import { Cones } from './cones';
import { Coach, makeCoach } from './coach';
import { MirrorViews } from './mirrors';
import { Guides } from './guides';
import { Hud } from './hud';
import { controls, say } from './controls';
import { bestStars, recordStars, savedSteerMode, saveSteerMode, savedVehicle, saveVehicle } from './progress';
import { Scenario, mulberry32, randomSeed } from './scenario';
import { BuiltScene, buildScene, toThree } from './sceneBuilder';
import { Action, MenuView, Screens } from './screens';
import { SteeringInput } from './steering';
import { Pose, Vehicle, bodyOBB } from './vehicle';
import type { OBB } from './collision';

// --- Renderer / scene -------------------------------------------------------
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Shadows are drawn once per frame, not again for each mirror view.
renderer.shadowMap.autoUpdate = false;
app.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfe3f2);
scene.fog = new THREE.Fog(0xbfe3f2, 70, 170);
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 400);
scene.add(new THREE.HemisphereLight(0xf2f7ff, 0x6a7a5a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const guides = new Guides();
scene.add(guides.group);

// --- State ------------------------------------------------------------------
type Mode = 'menu' | 'briefing' | 'playing' | 'paused' | 'result';
let mode: Mode = 'menu';

let spec: CarSpec = CAR_PRESETS.find((p) => p.id === savedVehicle()) ?? DEFAULT_CAR;
const vehicle = new Vehicle(spec);
let car: CarMesh = buildCar(spec, spec.color, { player: true });
scene.add(car.group);
const steering = new SteeringInput(lockDeg(spec), renderer.domElement);
steering.mode = savedSteerMode();

let challenge: Challenge = FREE_DRIVE;
let attempt: Challenge = FREE_DRIVE;
let seed = randomSeed();
let scenario: Scenario;
let built: BuiltScene | null = null;
let cones: Cones | null = null;
let coach: Coach | null = null;
let mirrorsOn = false;
/** See-through cabin showing the driver and their sightlines. */
let cutawayOn = false;

/** Obstacles pre-converted to world-space collision polygons, with a bounding circle for a quick reject. */
interface Solid {
  kerb: boolean;
  polys: Poly[];
  cx: number;
  cy: number;
  r: number;
}
let solids: Solid[] = [];

function buildSolids(s: Scenario): Solid[] {
  return s.obstacles
    .filter((o) => o.type !== 'cone')
    .map((o) => {
      const b = o.box;
      let polys: Poly[];
      if (o.type === 'car' && o.spec) {
        // Parked cars use the same detailed footprint as the player's car.
        const c = centreOffset(o.spec);
        const rearAxle = { x: b.cx - Math.cos(b.angle) * c, y: b.cy - Math.sin(b.angle) * c, heading: b.angle };
        polys = carFootprint(o.spec).map((p) => toWorld(p, rearAxle));
      } else polys = [obbToPoly(b)];
      return { kerb: o.type === 'kerb', polys, cx: b.cx, cy: b.cy, r: Math.hypot(b.hx, b.hy) + 0.4 };
    });
}
let guidesOn = true;

/** Per-attempt counters, reset by load(). */
const newRun = () => ({ step: 0, stepFwd: 0, stepRev: 0, moves: 0, lastMoveDir: 0, moveRun: 0, contacts: 0, contactTimer: 0, hold: 0, elapsed: 0 });
let run = newRun();
const HOLD_SECONDS = 1.0;

const uiRoot = document.createElement('div');
uiRoot.id = 'ui';
document.body.append(uiRoot);
const hud = new Hud(uiRoot, (code) => command(code));
hud.setSpec(spec);
steering.bindTouchWheel(hud.wheelEl);
const screens = new Screens(uiRoot, onAction);
const mirrors = new MirrorViews(hud.root, renderer);
controls.linear = steering.mode === 'linear';

/** Match the HUD and wording to the control scheme (menus pick it up when next drawn). */
function applyControls(): void {
  hud.setTouch(controls.touch);
  mirrors.invalidate();
  if (attempt.steps && run.step < attempt.steps.length) setStepObjective();
}
// Switch scheme live with whatever the player touches the screen with.
addEventListener(
  'pointerdown',
  (e) => {
    const touch = e.pointerType !== 'mouse';
    if (touch === controls.touch) return;
    controls.touch = touch;
    applyControls();
  },
  true,
);

function setSpec(next: CarSpec): void {
  spec = next;
  vehicle.spec = next;
  steering.lockDeg = lockDeg(next);
  scene.remove(car.group);
  car = buildCar(next, next.color, { player: true });
  car.setCutaway(cutawayOn);
  scene.add(car.group);
  hud.setSpec(next);
  saveVehicle(next.id);
}

function chapterOf(c: Challenge): string {
  const ci = CHAPTERS.findIndex((ch) => ch.challenges.includes(c));
  if (ci >= 0) return `Chapter ${ci + 1} · ${CHAPTERS[ci].title}`;
  if (c.id === 'free') return 'Free drive';
  return `Practice · ${DIFFICULTIES.find((d) => d.d === c.difficulty)?.label ?? ''}`;
}

function nextChallengeId(): string | null {
  return ALL_CHALLENGES.find((c) => bestStars(c.id) === 0)?.id ?? null;
}

// --- Loading attempts ---------------------------------------------------------
function load(c: Challenge, newSeed = true): void {
  challenge = c;
  if (newSeed) seed = randomSeed();
  const rng = mulberry32(seed);
  attempt = resolveAttempt(c, rng);
  scenario = attempt.generator(rng, attempt.difficulty, spec);

  if (built) {
    scene.remove(built.group);
    built.dispose();
  }
  built = buildScene(scenario);
  scene.add(built.group);
  if (cones) scene.remove(cones.group);
  cones = new Cones(scenario.obstacles);
  solids = buildSolids(scenario);
  if (coach) scene.remove(coach.group);
  coach = attempt.coach ? makeCoach(scenario, spec, attempt.coach) : null;
  if (coach) {
    scene.add(coach.group);
    coach.onVerdict = (text, kind) => hud.verdict(text, kind);
  }
  // Door mirrors come up automatically when the lesson is about reference points.
  mirrorsOn = !!coach && coach.mode !== 'debrief';
  cutawayOn = mirrorsOn;
  car.setCutaway(cutawayOn);
  hud.setCoach(null);
  scene.add(cones.group);

  vehicle.pose = scenario.start;
  vehicle.speed = 0;
  vehicle.gear = 'D';
  steering.centre();
  guidesOn = attempt.guides !== 'off';
  run = newRun();
  snapCamera = true;

  const steps = attempt.steps;
  if (steps) setStepObjective();
  else hud.setObjective(chapterOf(c), attempt.objective);
  hud.setDemo(attempt.demo);
  hud.toggleTips(false);
}

function setStepObjective(): void {
  const steps = attempt.steps!;
  const st = steps[run.step];
  hud.setObjective(chapterOf(challenge), say(st.text), { index: run.step, count: steps.length });
}

function brief(): void {
  mode = 'briefing';
  hud.setVisible(false);
  screens.briefing(attempt, chapterOf(challenge));
}

function play(): void {
  if (!controls.touch) steering.requestLock();
  mode = 'playing';
  screens.hide();
  hud.setVisible(true);
}

let menuView: MenuView = 'home';

function showMenu(view: MenuView): void {
  menuView = view;
  snapCamera = true;
  screens.menu(view, spec.id, nextChallengeId());
}

function toMenu(): void {
  mode = 'menu';
  if (document.pointerLockElement) document.exitPointerLock();
  load(FREE_DRIVE);
  hud.setVisible(false);
  showMenu('home');
}

function onAction(a: Action): void {
  switch (a.type) {
    case 'continue': {
      const id = nextChallengeId();
      if (id) onAction({ type: 'play', id });
      break;
    }
    case 'play':
      load(ALL_CHALLENGES.find((c) => c.id === a.id)!);
      brief();
      break;
    case 'practice': {
      const type = PRACTICE.find((p) => p.id === a.id)!;
      load(practiceChallenge(type, screens.difficulty));
      brief();
      break;
    }
    case 'free':
      load(FREE_DRIVE);
      brief();
      break;
    case 'start':
    case 'resume':
      play();
      break;
    case 'restart':
      load(challenge, false);
      play();
      break;
    case 'newLayout':
      load(challenge, true);
      play();
      break;
    case 'next': {
      const i = ALL_CHALLENGES.indexOf(challenge);
      const nxt = ALL_CHALLENGES[i + 1];
      if (nxt) {
        load(nxt);
        brief();
      } else toMenu();
      break;
    }
    case 'menu':
      toMenu();
      break;
    case 'vehicle':
      setSpec(CAR_PRESETS.find((p) => p.id === a.id) ?? DEFAULT_CAR);
      load(FREE_DRIVE, false);
      showMenu('garage');
      break;
    case 'view':
      showMenu(a.view);
      break;
    case 'steerMode':
      steering.mode = steering.mode === 'linear' ? 'circular' : 'linear';
      saveSteerMode(steering.mode);
      controls.linear = steering.mode === 'linear';
      if (mode === 'menu') showMenu(menuView);
      else if (mode === 'paused') screens.pause(!attempt.steps && challenge.id !== 'free');
      if (attempt.steps && run.step < attempt.steps.length) setStepObjective();
      break;
  }
}

function pause(): void {
  if (mode !== 'playing') return;
  mode = 'paused';
  if (document.pointerLockElement) document.exitPointerLock();
  screens.pause(!attempt.steps && challenge.id !== 'free');
}
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement) pause();
});
renderer.domElement.addEventListener('click', () => {
  if (mode === 'playing' && !controls.touch && !steering.locked) steering.requestLock();
});

// Pinch the scene to zoom (touch).
const pinch = new Map<number, [number, number]>();
let pinchFrom = 0;
let zoomFrom = 1;
const pinchDist = () => {
  const [a, b] = [...pinch.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
};
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  pinch.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch.size === 2) [pinchFrom, zoomFrom] = [pinchDist(), zoom];
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!pinch.has(e.pointerId)) return;
  pinch.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch.size === 2 && pinchFrom > 0 && mode === 'playing') setZoom((zoomFrom * pinchDist()) / pinchFrom);
});
for (const ev of ['pointerup', 'pointercancel'] as const)
  renderer.domElement.addEventListener(ev, (e) => {
    pinch.delete(e.pointerId);
    pinchFrom = 0;
  });

function finish(): void {
  mode = 'result';
  if (document.pointerLockElement) document.exitPointerLock();
  const tutorial = !!attempt.steps;
  let stars = 3;
  if (run.contacts > 0) stars--;
  if (run.moves > scenario.par) stars--;
  stars = Math.max(1, stars);
  const isChallenge = ALL_CHALLENGES.includes(challenge);
  const improved = isChallenge ? recordStars(challenge.id, tutorial ? 3 : stars) : false;
  const hasNext = isChallenge && ALL_CHALLENGES.indexOf(challenge) < ALL_CHALLENGES.length - 1;
  hud.setVisible(false);
  coach?.finish();
  screens.result({ stars, moves: run.moves, par: scenario.par, contacts: run.contacts, seconds: run.elapsed, improved, tutorial, hasNext, moments: coach?.results });
}

// --- Keyboard ---------------------------------------------------------------
const keys = new Set<string>();
/** Heading-up views rotate with the car so "forward" is always up the screen. */
const CAMERAS = ['Follow', 'Overhead', 'North up', 'Chase', 'Driver view'] as const;
let camMode = 0;
let snapCamera = true;

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement) return;
  if (mode !== 'playing') return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  keys.add(e.code);
  // Zoom keys repeat while held.
  const zoomStep = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1 }[e.code];
  if (zoomStep) return setZoom(zoom * Math.pow(1.12, zoomStep));
  if (e.code === 'Digit0' || e.code === 'Numpad0') return setZoom(1);
  if (!e.repeat) command(e.code);
});

/** Game commands, from the keyboard or the touch toolbar. */
function command(code: string): void {
  if (mode !== 'playing') return;
  switch (code) {
    case 'Escape':
      pause();
      break;
    case 'KeyC':
      camMode = (camMode + 1) % CAMERAS.length;
      snapCamera = true;
      hud.toast(`Camera: ${CAMERAS[camMode]}`, 1.2);
      break;
    case 'KeyG':
      if (attempt.guides === 'off') hud.toast('No guides in this challenge');
      else if (attempt.guides === 'on') hud.toast('Guides stay on for this challenge');
      else {
        guidesOn = !guidesOn;
        hud.toast(`Guides ${guidesOn ? 'on' : 'off'}`, 1.2);
      }
      break;
    case 'KeyV':
      cutawayOn = !cutawayOn;
      car.setCutaway(cutawayOn);
      hud.toast(`Cutaway ${cutawayOn ? 'on' : 'off'}`, 1.2);
      break;
    case 'KeyM':
      mirrorsOn = !mirrorsOn;
      hud.toast(`Mirrors ${mirrorsOn ? 'on' : 'off'}`, 1.2);
      break;
    case 'KeyH':
      if (attempt.demo) hud.toggleTips();
      else hud.toast('Nothing to show for this one');
      break;
  }
}
addEventListener('keyup', (e) => keys.delete(e.code));
// Scroll (or pinch) to zoom; deltaY scales smoothly for both wheels and trackpads.
addEventListener(
  'wheel',
  (e) => {
    if (mode !== 'playing') return;
    e.preventDefault();
    setZoom(zoom * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.002)); // scroll up = closer
  },
  { passive: false },
);
addEventListener('blur', () => keys.clear());

// --- Simulation helpers -----------------------------------------------------
function blocked(p: Pose): boolean {
  const { left, right } = vehicle.wheelAngles();
  const parts = carFootprint(spec, left, right).map((poly) => toWorld(poly, p));
  const wheels = parts.slice(1, 5);
  const reach = spec.length / 2 + 0.6;
  const c = centreOffset(spec);
  const mx = p.x + Math.cos(p.heading) * c;
  const my = p.y + Math.sin(p.heading) * c;
  for (const s of solids) {
    if (Math.hypot(s.cx - mx, s.cy - my) > s.r + reach) continue;
    // Kerbs only stop the tyres; everything else stops any part of the car.
    const mine = s.kerb ? wheels : parts;
    for (const a of mine) for (const b of s.polys) if (polyOverlap(a, b)) return true;
  }
  return false;
}

/** 0 outside, 1 inside but misaligned, 2 in position. */
function targetState(): 0 | 1 | 2 {
  const t = scenario.target;
  if (!t) return 0;
  const body = bodyOBB(vehicle.pose, spec);
  const inside = obbInside(body, t.box);
  let dh = (vehicle.heading - t.heading) % (2 * Math.PI);
  if (dh > Math.PI) dh -= 2 * Math.PI;
  if (dh < -Math.PI) dh += 2 * Math.PI;
  if (inside && Math.abs(dh) <= t.headingTol) return 2;
  // "Nearly": body centre inside the zone.
  return obbInside({ ...body, hx: 0.01, hy: 0.01 }, t.box) ? 1 : 0;
}

/** Whether the target zone is currently part of the task (tutorial shows it only at the last step). */
function targetActive(): boolean {
  return !!scenario.target && (!attempt.steps || run.step === attempt.steps.length - 1);
}

/** Screen-space bounding box of an OBB on the ground. */
function screenBox(b: OBB): DOMRect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const p = toThree(b.cx + c * u * b.hx - s * v * b.hy, b.cy + s * u * b.hx + c * v * b.hy).project(camera);
    const x = ((p.x + 1) / 2) * innerWidth;
    const y = ((1 - p.y) / 2) * innerHeight;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return new DOMRect(x0, y0, x1 - x0, y1 - y0);
}

/** Fade HUD panels that would hide the car or the target. */
function updateOcclusion(): void {
  const boxes = [screenBox(bodyOBB(vehicle.pose, spec))];
  if (scenario.target && targetActive()) boxes.push(screenBox(scenario.target.box));
  for (const el of hud.occluders()) {
    const r = el.getBoundingClientRect();
    const hit = boxes.some((b) => b.right > r.left && b.left < r.right && b.bottom > r.top + 4 && b.top < r.bottom);
    el.classList.toggle('faded', hit);
  }
}

// --- Camera -----------------------------------------------------------------
const camPos = new THREE.Vector3();
const camTarget = new THREE.Vector3();
let lookYaw = 0;
let orbit = 0;
let camYaw = 0;
let lookAhead = 3;
/** Camera zoom: > 1 is closer. Scales the camera distance, or narrows the driver's field of view. */
let zoom = 1;
function setZoom(z: number): void {
  zoom = Math.max(0.4, Math.min(3, z));
  if (Math.abs(zoom - 1) < 0.03) zoom = 1; // snap back to 100%
  hud.toast(`Zoom ${Math.round(zoom * 100)}%`, 0.8);
}

function updateCamera(dt: number): void {
  car.interior.visible = cutawayOn; // hidden again below in driver view
  const p = vehicle.pose;
  const c = centreOffset(spec);
  const centre = toThree(p.x + Math.cos(p.heading) * c, p.y + Math.sin(p.heading) * c);
  const fwd = new THREE.Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading));
  const wantPos = new THREE.Vector3();
  const wantTarget = centre.clone();
  camera.fov = 45;

  // Keep the shadow camera centred on the car.
  sun.position.copy(centre).add(new THREE.Vector3(-20, 40, 25));
  sun.target.position.copy(centre);

  // In the garage, shift the image right so the car sits beside the picker.
  const garage = mode === 'menu' && menuView === 'garage';
  if (garage && innerWidth > 760) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.2, 0, innerWidth, innerHeight);
  else if (mode !== 'menu' && CAMERAS[camMode] !== 'Driver view') {
    // The bottom steering panel is taller than the top objective pill, so
    // centre the picture in the clear space between them.
    const shift = (hud.insets.bottom - hud.insets.top) / 2;
    camera.setViewOffset(innerWidth, innerHeight, 0, Math.max(0, Math.min(shift, innerHeight * 0.2)), innerWidth, innerHeight);
  } else camera.clearViewOffset();

  if (garage) {
    orbit += dt * 0.35;
    const r = spec.length * 1.25 + 1.5;
    wantPos.copy(centre).add(new THREE.Vector3(Math.cos(orbit) * r, 1.6 + spec.height * 0.6, Math.sin(orbit) * r));
    wantTarget.copy(centre).add(new THREE.Vector3(0, spec.height * 0.45, 0));
  } else if (mode === 'menu') {
    orbit += dt * 0.06;
    wantPos.set(Math.cos(orbit) * 34, 22, Math.sin(orbit) * 34);
    wantTarget.set(0, 0, 0);
  } else {
    // Smoothed yaw so heading-up views don't jerk with every steering input.
    let dy = p.heading - camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    camYaw = snapCamera ? p.heading : camYaw + dy * (1 - Math.exp(-dt * 3));
    const yawFwd = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    switch (CAMERAS[camMode]) {
      case 'Follow': {
        // Look where you're going: ahead in drive, behind in reverse.
        const ahead = vehicle.gear === 'D' ? 3 : -4;
        lookAhead += (ahead - lookAhead) * (1 - Math.exp(-dt * 2));
        const focus = centre.clone().addScaledVector(yawFwd, lookAhead);
        // Near a target, frame car and target together and zoom out to fit.
        let height = 20;
        const t = scenario.target;
        if (t && targetActive()) {
          const tc = toThree(t.box.cx, t.box.cy);
          const d = tc.distanceTo(centre);
          const w = Math.max(0, Math.min(1, (34 - d) / 12));
          focus.lerp(centre.clone().lerp(tc, 0.5), w);
          height = THREE.MathUtils.lerp(20, Math.max(20, Math.min(32, (d + 7) * 1.65)), w);
        }
        // Closer in cutaway so you can see the driver and their sightlines.
        if (cutawayOn) height *= 0.72;
        // Pull back a little when HUD panels leave only a short strip of scene (portrait phones).
        const clear = Math.max(120, innerHeight - hud.insets.top - hud.insets.bottom);
        height *= Math.max(1, Math.min(1.35, innerHeight / clear / 1.6));
        wantTarget.copy(focus);
        wantPos.copy(focus).addScaledVector(yawFwd, -9 * (height / 20)).add(new THREE.Vector3(0, height, 0));
        break;
      }
      case 'Overhead':
        wantPos.copy(centre).addScaledVector(yawFwd, -0.6).add(new THREE.Vector3(0, 25, 0));
        break;
      case 'North up':
        wantPos.copy(centre).add(new THREE.Vector3(0, 20, 13));
        break;
      case 'Chase':
        wantPos.copy(centre).addScaledVector(fwd, -9).add(new THREE.Vector3(0, 5.5, 0));
        wantTarget.addScaledVector(fwd, 3);
        break;
      case 'Driver view': {
        car.interior.visible = false;
        const want = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0);
        lookYaw += (want * 1.6 - lookYaw) * Math.min(1, dt * 6);
        car.group.updateMatrixWorld();
        camera.position.copy(car.group.localToWorld(car.eye.clone()));
        camera.lookAt(car.group.localToWorld(car.eye.clone().add(new THREE.Vector3(Math.cos(lookYaw), -0.12, -Math.sin(lookYaw)))));
        camera.fov = Math.max(25, Math.min(100, 70 / zoom));
        camera.updateProjectionMatrix();
        snapCamera = true;
        return;
      }
    }
  }
  // Zoom pulls the camera in towards (or out from) what it looks at; smoothed below.
  if (mode !== 'menu') wantPos.sub(wantTarget).divideScalar(zoom).add(wantTarget);
  if (snapCamera) {
    camPos.copy(wantPos);
    camTarget.copy(wantTarget);
    snapCamera = false;
  } else {
    const k = 1 - Math.exp(-dt * 5);
    camPos.lerp(wantPos, k);
    camTarget.lerp(wantTarget, k);
  }
  camera.position.copy(camPos);
  camera.lookAt(camTarget);
  camera.updateProjectionMatrix();
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// --- Main loop --------------------------------------------------------------
let last = performance.now();
let lastLayout = 0;
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const playing = mode === 'playing';

  let throttle = 0;
  if (playing) {
    run.elapsed += dt;
    vehicle.wheelDeg = steering.wheelDeg;
    throttle = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) || hud.pedal;
    const before = vehicle.distance;
    const prevPose = vehicle.pose;
    const hit = vehicle.update(dt, { throttle, creep: keys.has('ShiftLeft') || keys.has('ShiftRight'), brake: keys.has('Space') }, blocked);
    const ds = vehicle.distance - before;
    if (ds > 0) run.stepFwd += ds;
    else run.stepRev -= ds;
    // A "move" is a run in one direction; count it once it has gone 15 cm.
    const dir = Math.sign(vehicle.speed);
    if (dir !== 0 && dir !== run.lastMoveDir && Math.abs(ds) > 0) {
      run.moveRun += Math.abs(ds);
      if (run.moveRun > 0.15) {
        run.moves++;
        run.lastMoveDir = dir;
        run.moveRun = 0;
      }
    } else run.moveRun = 0;
    // Cones: map a point on the car body now back to where it was last step.
    const pose = vehicle.pose;
    const knocked = cones!.update(dt, carBodyOBB(pose, spec), (x, y) => {
      const dx = x - pose.x;
      const dy = y - pose.y;
      const c = Math.cos(pose.heading);
      const s = Math.sin(pose.heading);
      const f = c * dx + s * dy;
      const l = -s * dx + c * dy;
      const pc = Math.cos(prevPose.heading);
      const ps = Math.sin(prevPose.heading);
      return [prevPose.x + pc * f - ps * l, prevPose.y + ps * f + pc * l];
    });
    if (knocked > 0) {
      run.contacts += knocked;
      run.contactTimer = 0.7;
    } else if (hit) {
      if (run.contactTimer <= 0) run.contacts++;
      run.contactTimer = 0.7;
    } else run.contactTimer -= dt;
  } else {
    vehicle.speed = 0;
  }

  // Target / steps.
  const ts = targetState();
  const stopped = vehicle.speed === 0 && throttle === 0;
  const steps = attempt.steps;
  const active = targetActive();
  if (playing && active && ts === 2 && stopped) run.hold += dt;
  else run.hold = 0;
  const parked = run.hold >= HOLD_SECONDS;

  if (playing && steps) {
    const ctx: StepContext = { wheelDeg: vehicle.wheelDeg, lockDeg: lockDeg(spec), fwd: run.stepFwd, rev: run.stepRev, parked };
    if (steps[run.step].done(ctx)) {
      run.step++;
      run.stepFwd = run.stepRev = 0;
      if (run.step >= steps.length) finish();
      else setStepObjective();
    }
  } else if (playing && parked) finish();

  built?.target?.setState(ts, Math.min(1, run.hold / HOLD_SECONDS), active || mode === 'result');

  // Sync the player car.
  const { left, right } = vehicle.wheelAngles();
  car.group.position.copy(toThree(vehicle.x, vehicle.y));
  car.group.rotation.y = vehicle.heading;
  car.frontLeft.rotation.y = left;
  car.frontRight.rotation.y = right;
  for (const s of car.spinners) s.rotation.z = -vehicle.distance / spec.wheelRadius;
  car.reverseLight.emissiveIntensity = vehicle.gear === 'R' ? 1.2 : 0;
  car.brakeLight.emissiveIntensity = throttle === 0 || keys.has('Space') ? 1.0 : 0.15;
  car.group.visible = mode !== 'menu' || menuView === 'garage';
  const showGuides = guidesOn && mode !== 'menu';
  for (const p of [car.frontLeft, car.frontRight]) if (p.children[1]) p.children[1].visible = showGuides;
  guides.mode = showGuides ? 1 : 0;
  guides.update(vehicle.pose, vehicle.steerAngle, vehicle.gear === 'D' ? 1 : -1, spec);
  updateCamera(dt);
  // Layout reads (getBoundingClientRect) force style recalcs, so only ~10 times a second.
  if (playing && now - lastLayout > 100) {
    lastLayout = now;
    updateOcclusion();
    hud.layout();
  }

  if (playing && coach) hud.setCoach(coach.update(dt, vehicle.pose, vehicle.wheelDeg, vehicle.speed, throttle));
  mirrors.setVisible(playing && mirrorsOn);

  if (playing) {
    if (!steering.locked && !controls.touch) hud.toast('Click to grab the wheel', 0.1);
    hud.update(
      {
        wheelDeg: vehicle.wheelDeg,
        handX: steering.hx,
        handY: steering.hy,
        handActive: steering.handActive && steering.locked,
        leftRad: left,
        rightRad: right,
        gear: vehicle.gear,
        moving: vehicle.speed !== 0,
        hold: Math.min(1, run.hold / HOLD_SECONDS),
        contact: run.contactTimer > 0,
      },
      dt,
    );
  }

  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  if (playing && mirrorsOn) {
    // Coaching beams are for the top-down view, not the real mirror image.
    const was = coach?.group.visible ?? false;
    if (coach) coach.group.visible = false;
    mirrors.render(scene, car, spec);
    if (coach) coach.group.visible = was;
  }
  requestAnimationFrame(frame);
}

applyControls();
toMenu();
requestAnimationFrame(frame);

// Exposed for debugging / automated testing in the console.
Object.assign(window, { __sim: { vehicle, steering, onAction, renderer, scene, mirrors, get mode() { return mode; }, get scenario() { return scenario; }, get cones() { return cones; }, get coach() { return coach; }, finish } });

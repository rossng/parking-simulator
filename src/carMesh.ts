import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CarSpec, centreOffset } from './config';
import { BODY_INSET, STYLE, cabin, mirrorX } from './footprint';
import { standard } from './batch';

/**
 * Procedural car in a friendly modern-EV style: soft rounded body, glass
 * canopy, contrasting roof, full-width light bars and bright aero hubs.
 *
 * Local frame: origin at the rear axle centre on the ground, +x forward, +y
 * up, -z to the car's left (matches sim via world(x, y) -> three(x, 0, -y)
 * and rotation.y = heading). Swap for a glTF later by providing the same
 * handles (front wheel pivots, spinners, light materials, eye point).
 */
export interface CarMesh {
  group: THREE.Group;
  frontLeft: THREE.Group;
  frontRight: THREE.Group;
  spinners: THREE.Group[];
  reverseLight: THREE.MeshStandardMaterial;
  brakeLight: THREE.MeshStandardMaterial;
  /** Driver eye position in the car's local frame. */
  eye: THREE.Vector3;
  /** Seats, steering wheel and driver (visible in cutaway). */
  interior: THREE.Group;
  /** See-through cabin: translucent glass, no roof, interior visible. */
  setCutaway: (on: boolean) => void;
}

const tyreMat = new THREE.MeshStandardMaterial({ color: 0x1c1d26, roughness: 0.85 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x26375e, roughness: 0.1, metalness: 0.45 });
const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4fbff, emissiveIntensity: 0.9 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x23253a, roughness: 0.6 });
const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd7ff3a, roughness: 0.5 });
const brakeMat = new THREE.MeshStandardMaterial({ color: 0x7a0f1a, emissive: 0xff2d4a, emissiveIntensity: 0.25 });
const reverseMat = new THREE.MeshStandardMaterial({ color: 0x6d1424, emissive: 0xffffff, emissiveIntensity: 0 });
const arrowMat = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.95, depthWrite: false });

export interface CarStyle {
  roof?: number;
  hub?: number;
}

/** `player`: the driven car, with wheel arrows, cutaway cabin and its own light materials. */
export function buildCar(spec: CarSpec, color: number, opts: { player?: boolean; style?: CarStyle } = {}): CarMesh {
  const player = !!opts.player;
  const group = new THREE.Group();
  const cx = centreOffset(spec);
  const clearance = spec.body === 'suv' ? 0.26 : 0.18;
  const bodyMat = standard(color, 0.38, 0.1);
  const roofMat = standard(opts.style?.roof ?? 0xf6f3ec, 0.4);
  const hubMat = standard(opts.style?.hub ?? 0xf6f3ec, 0.35, 0.2);
  const front = cx + spec.length / 2;
  const rear = cx - spec.length / 2;
  const L = spec.length;

  /** Extrude a side profile (x forward, y up) across the car's width. */
  const extrude = (shape: THREE.Shape, depth: number, mat: THREE.Material, bevel = 0.06): THREE.Mesh => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel + 0.02, bevelSize: bevel, bevelSegments: 4, curveSegments: 12 });
    geo.translate(0, 0, -depth / 2);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    group.add(m);
    return m;
  };
  const rbox = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material, r = 0.04) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 3, Math.min(r, sx / 2, sy / 2, sz / 2)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
    return m;
  };

  // Per-style proportions. g0/g1 are the glasshouse base ends, rake the
  // windscreen's horizontal run, hatch the rear glass run, belt the waistline.
  const P = STYLE[spec.body];
  const cab = cabin(spec);
  const belt = cab.belt;
  // Player car gets its own glass so it can turn see-through.
  const gMat = player ? glassMat.clone() : glassMat;
  const bodyDepth = spec.width - BODY_INSET; // narrower than the track so the wheels sit proud at the corners

  // Lower body: rounded nose and tail.
  const r = Math.min(P.nose, (belt - clearance) * 0.7);
  const bs = new THREE.Shape();
  bs.moveTo(rear + 0.12, clearance);
  bs.lineTo(front - 0.2, clearance);
  bs.quadraticCurveTo(front, clearance, front, clearance + 0.18);
  bs.lineTo(front - 0.04, belt - r);
  bs.quadraticCurveTo(front - 0.08, belt, front - r - 0.2, belt);
  bs.lineTo(rear + r, belt + 0.02);
  bs.quadraticCurveTo(rear, belt + 0.02, rear, belt - r);
  bs.lineTo(rear, clearance + 0.12);
  bs.quadraticCurveTo(rear, clearance, rear + 0.12, clearance);
  extrude(bs, bodyDepth, bodyMat);

  // Cladding: a thin band on most, chunky wheel-arch blocks on the SUV.
  if (spec.body === 'suv') {
    rbox(L - 0.2, 0.26, spec.width - 0.18, cx, clearance + 0.1, 0, trimMat, 0.08);
    for (const x of [0, spec.wheelbase]) for (const side of [-1, 1]) rbox(spec.wheelRadius * 2.5, 0.2, 0.1, x, spec.wheelRadius * 1.75, side * (spec.width / 2 - 0.08), trimMat, 0.05);
  } else {
    rbox(L - 0.12, 0.12, spec.width - 0.22, cx, clearance + 0.05, 0, trimMat, 0.05);
  }

  // Van: a tall cargo box behind the cab, in body colour, no glass.
  const top = cab.top;
  const g0 = cab.g0;
  if (spec.body === 'van') {
    const cargoFront = cab.cargoFront!;
    rbox(cargoFront - rear, top - belt + 0.06, bodyDepth + 0.12, (rear + cargoFront) / 2, (belt + top) / 2 - 0.0, 0, bodyMat, 0.14);
    // Quirky side stripe and sliding-door seam.
    for (const side of [-1, 1]) {
      rbox(cargoFront - rear - 0.5, 0.1, 0.02, (rear + cargoFront) / 2, belt + 0.25, side * (bodyDepth / 2 + 0.13), stripeMat, 0.02);
      rbox(0.03, top - clearance - 0.3, 0.02, cargoFront - 0.9, (top + clearance) / 2, side * (bodyDepth / 2 + 0.13), trimMat, 0.01);
    }
  }

  // Glasshouse.
  const { g1, rake, hatch, base } = cab;
  const gs = new THREE.Shape();
  gs.moveTo(g0, base);
  gs.lineTo(g1, base);
  gs.quadraticCurveTo(g1 - rake * 0.5, top - 0.02, g1 - rake, top);
  if (spec.body === 'city') {
    // Bubbly: big rounded rear corner, nearly vertical tail.
    gs.lineTo(g0 + 0.3, top);
    gs.quadraticCurveTo(g0 + hatch, top, g0 + hatch, top - 0.3);
  } else {
    gs.lineTo(g0 + hatch + 0.12, top);
    gs.quadraticCurveTo(g0 + 0.02, top, g0 + 0.02, top - 0.16);
  }
  gs.lineTo(g0, base);
  extrude(gs, spec.width * P.glassW, gMat, spec.body === 'city' ? 0.09 : 0.06);

  const roofParts: THREE.Mesh[] = [];
  // Roof: floating contrast panel (hatch, city), flat roof with rails (SUV), none (van cab).
  const roofStart = g0 + hatch + (spec.body === 'city' ? 0.1 : 0.05);
  const roofLen = Math.max(0.5, g1 - rake - roofStart - 0.05);
  if (spec.body === 'suv') {
    roofParts.push(rbox(roofLen + 0.1, 0.06, spec.width * 0.76, roofStart + roofLen / 2, top + 0.06, 0, bodyMat, 0.03));
    for (const side of [-1, 1]) roofParts.push(rbox(roofLen, 0.05, 0.05, roofStart + roofLen / 2, top + 0.14, side * spec.width * 0.34, trimMat, 0.02));
  } else if (spec.body !== 'van') {
    roofParts.push(rbox(roofLen, 0.08, spec.width * (spec.body === 'city' ? 0.8 : 0.74), roofStart + roofLen / 2, top + 0.06, 0, roofMat, 0.035));
  }

  // Lights.
  const barY = belt - 0.12;
  const brakeLight = player ? brakeMat.clone() : brakeMat;
  const reverseLight = player ? reverseMat.clone() : reverseMat;
  const bar = (x: number, w: number, mat: THREE.Material, z = 0, h = 0.06, y = barY) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, w), mat);
    m.position.set(x, y, z);
    group.add(m);
  };
  if (spec.body === 'city') {
    // Round "eyes".
    const eyeGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.05, 20);
    eyeGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      const e = new THREE.Mesh(eyeGeo, headMat);
      e.position.set(front + 0.03, belt - 0.2, side * spec.width * 0.27);
      group.add(e);
    }
  } else if (spec.body === 'suv') {
    bar(front + 0.035, spec.width * 0.7, headMat, 0, 0.04, belt - 0.08);
    for (const side of [-1, 1]) bar(front + 0.03, 0.22, headMat, side * spec.width * 0.26, 0.08, clearance + 0.3);
  } else {
    bar(front + 0.035, spec.width * 0.66, headMat);
  }
  if (spec.body === 'van') {
    // Tall vertical tail lights at the corners of the cargo box.
    for (const side of [-1, 1]) bar(rear - 0.075, 0.1, brakeLight, side * (bodyDepth / 2 - 0.02), 0.7, belt + 0.1);
  } else {
    bar(rear - 0.075, spec.width * 0.66, brakeLight);
  }
  for (const side of [-1, 1]) {
    bar(rear - 0.078, 0.12, reverseLight, side * spec.width * 0.18, 0.05);
    rbox(0.14, 0.11, 0.2, mirrorX(spec), belt + 0.06, side * (spec.width / 2 - 0.05), bodyMat, 0.04);
  }

  const tyreGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, spec.wheelWidth, 28);
  tyreGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.62, spec.wheelRadius * 0.62, spec.wheelWidth + 0.02, 24);
  hubGeo.rotateX(Math.PI / 2);
  // A single dark slot across the hub makes the wheel's rotation visible.
  const slotGeo = new THREE.BoxGeometry(spec.wheelRadius * 1.1, spec.wheelRadius * 0.16, spec.wheelWidth + 0.04);

  const spinners: THREE.Group[] = [];
  const makeWheel = (x: number, z: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, spec.wheelRadius, z);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeo, tyreMat);
    tyre.castShadow = true;
    spin.add(tyre, new THREE.Mesh(hubGeo, hubMat), new THREE.Mesh(slotGeo, trimMat));
    pivot.add(spin);
    spinners.push(spin);
    group.add(pivot);
    return pivot;
  };
  makeWheel(0, -spec.track / 2);
  makeWheel(0, spec.track / 2);
  const frontLeft = makeWheel(spec.wheelbase, -spec.track / 2);
  const frontRight = makeWheel(spec.wheelbase, spec.track / 2);

  if (player) {
    // Flat arrows on the ground showing exactly where each front wheel points.
    const shape = new THREE.Shape();
    const w = 0.06;
    const len = 1.6;
    shape.moveTo(0.35, -w);
    shape.lineTo(len - 0.3, -w);
    shape.lineTo(len - 0.3, -0.18);
    shape.lineTo(len, 0);
    shape.lineTo(len - 0.3, 0.18);
    shape.lineTo(len - 0.3, w);
    shape.lineTo(0.35, w);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    for (const p of [frontLeft, frontRight]) {
      const a = new THREE.Mesh(geo, arrowMat);
      a.position.y = -spec.wheelRadius + 0.03;
      a.renderOrder = 2;
      p.add(a);
    }
  }

  const eye = new THREE.Vector3(...cab.eye);
  // Parked cars are never seen in cutaway, so they get no interior.
  const interior = player ? buildInterior(spec, cab) : new THREE.Group();
  interior.visible = false;
  group.add(interior);
  const setCutaway = (on: boolean) => {
    if (!player) return;
    gMat.transparent = on;
    gMat.opacity = on ? 0.2 : 1;
    gMat.depthWrite = !on;
    gMat.needsUpdate = true;
    for (const r of roofParts) r.visible = !on;
    interior.visible = on;
  };
  return { group, frontLeft, frontRight, spinners, reverseLight, brakeLight, eye, interior, setCutaway };
}

const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a2d48, roughness: 0.8 });
const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c6a2, roughness: 0.7 });
const shirtMat = new THREE.MeshStandardMaterial({ color: 0x4cc3ff, roughness: 0.7 });
const hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.9 });

/** Seats, steering wheel and a driver, laid out from the shared cabin. Only seen in cutaway. */
function buildInterior(spec: CarSpec, cab: ReturnType<typeof cabin>): THREE.Group {
  const g = new THREE.Group();
  const [ex, ey, ez] = cab.eye;
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material, r = 0.04) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 2, sy / 2, sz / 2)), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const seatBackX = ex - 0.22;
  const seatTop = ey + 0.02;
  for (const z of [ez, -ez]) {
    // Seat back and headrest, rising above the waistline.
    box(0.1, seatTop - cab.belt + 0.2, 0.5, seatBackX, (seatTop + cab.belt - 0.2) / 2, z, seatMat);
    box(0.08, 0.16, 0.26, seatBackX, seatTop + 0.1, z, seatMat);
  }
  if (spec.body !== 'van') {
    const rx = cab.g0 + cab.hatch + 0.3;
    if (rx < seatBackX - 0.5) box(0.1, seatTop - cab.belt + 0.1, cab.glassHalfW * 1.6, rx, (seatTop + cab.belt - 0.3) / 2 + 0.05, 0, seatMat);
  }
  // Driver: torso, head (eye height), hair, arms to the wheel.
  box(0.24, 0.5, 0.42, ex - 0.1, ey - 0.38, ez, shirtMat, 0.1);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), skinMat);
  head.position.set(ex - 0.03, ey + 0.02, ez);
  g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), hairMat);
  hair.position.set(ex - 0.05, ey + 0.05, ez);
  hair.rotation.z = 0.35;
  g.add(hair);
  const wheelX = ex + 0.42;
  const wheelY = ey - 0.28;
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 24), seatMat);
  wheel.position.set(wheelX, wheelY, ez);
  wheel.rotation.y = Math.PI / 2;
  wheel.rotateX(-0.35); // tilted back towards the driver
  g.add(wheel);
  for (const side of [-1, 1]) {
    const from = new THREE.Vector3(ex - 0.08, ey - 0.2, ez + side * 0.19);
    const to = new THREE.Vector3(wheelX - 0.02, wheelY + 0.05, ez + side * 0.14);
    const len = from.distanceTo(to);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 8), shirtMat);
    arm.position.copy(from).add(to).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    g.add(arm);
  }
  return g;
}

import * as THREE from 'three';
import { centreOffset } from './config';
import { buildCar } from './carMesh';
import { StaticBatch, standard } from './batch';
import type { Scenario, Target } from './scenario';

/** sim (x, y) -> three (x, h, -y) */
export function toThree(x: number, y: number, h = 0): THREE.Vector3 {
  return new THREE.Vector3(x, h, -y);
}

const white = new THREE.MeshBasicMaterial({ color: 0xf0f0f0 });
const yellow = new THREE.MeshBasicMaterial({ color: 0xd7ff3a });

export interface BuiltScene {
  group: THREE.Group;
  target?: TargetZone;
  dispose(): void;
}

/** Glowing zone that changes colour as the car gets into position. */
export class TargetZone {
  readonly group = new THREE.Group();
  private fill: THREE.MeshBasicMaterial;
  private edge: THREE.MeshBasicMaterial;
  private chevron: THREE.MeshBasicMaterial;

  constructor(t: Target) {
    const { box } = t;
    this.fill = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.14, depthWrite: false });
    this.edge = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.95, depthWrite: false });
    this.chevron = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.5, depthWrite: false });

    const plane = new THREE.Mesh(new THREE.PlaneGeometry(box.hx * 2, box.hy * 2), this.fill);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.015;
    this.group.add(plane);

    const w = 0.12;
    const edges: [number, number, number, number][] = [
      [0, box.hy, box.hx * 2 + w, w],
      [0, -box.hy, box.hx * 2 + w, w],
      [box.hx, 0, w, box.hy * 2],
      [-box.hx, 0, w, box.hy * 2],
    ];
    for (const [x, y, sx, sy] of edges) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), this.edge);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, -y);
      this.group.add(m);
    }

    // Chevron pointing in the required heading (relative to the box's own axis).
    const s = Math.min(box.hy, 1.0);
    const shape = new THREE.Shape();
    shape.moveTo(s * 0.6, 0);
    shape.lineTo(-s * 0.3, s * 0.55);
    shape.lineTo(-s * 0.3, s * 0.25);
    shape.lineTo(s * 0.2, 0);
    shape.lineTo(-s * 0.3, -s * 0.25);
    shape.lineTo(-s * 0.3, -s * 0.55);
    const chev = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.chevron);
    chev.rotation.x = -Math.PI / 2;
    chev.position.y = 0.025;
    const holder = new THREE.Group();
    holder.rotation.y = t.heading - box.angle;
    holder.add(chev);
    this.group.add(holder);

    this.group.position.copy(toThree(box.cx, box.cy));
    this.group.rotation.y = box.angle;
    this.group.renderOrder = 1;
  }

  /** 0 = outside, 1 = inside but not aligned, 2 = in position; hold = 0..1 success progress. */
  setState(state: 0 | 1 | 2, hold: number, visible = true): void {
    this.group.visible = visible;
    const col = state === 2 ? 0x2fd39a : state === 1 ? 0xf0ffb0 : 0xd7ff3a;
    this.fill.color.setHex(col);
    this.edge.color.setHex(col);
    this.chevron.color.setHex(col);
    this.fill.opacity = state === 2 ? 0.22 + 0.3 * hold : 0.14;
  }
}

const PARKED_STYLE = { roof: 0x3a3f52, hub: 0xd9dde4 };
/** Parked-car models, built once per car type and colour and then baked into the batch. */
const parkedCars = new Map<string, THREE.Group>();
function parkedCar(spec: NonNullable<Scenario['obstacles'][number]['spec']>, color: number): THREE.Group {
  const key = `${spec.id}/${color}`;
  let g = parkedCars.get(key);
  if (!g) parkedCars.set(key, (g = buildCar(spec, color, { style: PARKED_STYLE }).group));
  return g;
}

const flat = (w: number, h: number) => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
const bollardGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.9, 12);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const one = new THREE.Vector3(1, 1, 1);
/** World matrix for a ground-frame placement: sim (x, y) at height h, rotated by sim angle `a`. */
const place = (x: number, y: number, h: number, a: number) => m4.compose(toThree(x, y, h), q.setFromAxisAngle(up, a), one);

export function buildScene(s: Scenario): BuiltScene {
  const batch = new StaticBatch();
  const ground = flat(400, 400);
  batch.add(ground, standard(0x9ccf6a, 1), place(0, 0, -0.02, 0), false, true);
  ground.dispose();

  const asphalt = standard(0x50566a, 0.95);
  for (const g of s.ground) {
    const geo = flat(g.hx * 2, g.hy * 2);
    batch.add(geo, asphalt, place(g.cx, g.cy, 0, g.angle), false, true);
    geo.dispose();
  }

  for (const k of s.markings) {
    const geo = flat(Math.hypot(k.x2 - k.x1, k.y2 - k.y1), k.w ?? 0.1);
    batch.add(geo, k.color === 'yellow' ? yellow : white, place((k.x1 + k.x2) / 2, (k.y1 + k.y2) / 2, 0.01, Math.atan2(k.y2 - k.y1, k.x2 - k.x1)));
    geo.dispose();
  }

  for (const o of s.obstacles) {
    const b = o.box;
    switch (o.type) {
      case 'car': {
        const c = centreOffset(o.spec!);
        batch.addObject(parkedCar(o.spec!, o.color ?? 0xc9d3dc), place(b.cx - Math.cos(b.angle) * c, b.cy - Math.sin(b.angle) * c, 0, b.angle).clone());
        break;
      }
      case 'wall':
      case 'kerb': {
        const h = o.height ?? 1;
        const geo = new THREE.BoxGeometry(b.hx * 2, h, b.hy * 2);
        batch.add(geo, standard(o.color ?? 0x999999), place(b.cx, b.cy, h / 2, b.angle), h > 0.3, true);
        geo.dispose();
        break;
      }
      case 'bollard':
        batch.add(bollardGeo, standard(0xd7ff3a, 0.5), place(b.cx, b.cy, 0.45, 0), true);
        break;
      case 'cone':
        break; // dynamic: built and simulated by Cones
    }
  }

  const group = batch.build();
  const target = s.target ? new TargetZone(s.target) : undefined;
  if (target) group.add(target.group);
  return {
    group,
    target,
    dispose() {
      group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    },
  };
}

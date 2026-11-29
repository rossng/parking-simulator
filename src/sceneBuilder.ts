import * as THREE from 'three';
import { centreOffset } from './config';
import { buildCar } from './carMesh';
import type { OBB } from './collision';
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

function addBox(group: THREE.Group, b: OBB, h: number, color: number, roughness = 0.9): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2, h, b.hy * 2), new THREE.MeshStandardMaterial({ color, roughness }));
  m.position.copy(toThree(b.cx, b.cy, h / 2));
  m.rotation.y = b.angle;
  m.castShadow = h > 0.3;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

export function buildScene(s: Scenario): BuiltScene {
  const group = new THREE.Group();

  const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x9ccf6a, roughness: 1 }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.02;
  grass.receiveShadow = true;
  group.add(grass);

  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x50566a, roughness: 0.95 });
  for (const g of s.ground) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(g.hx * 2, g.hy * 2), asphaltMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = g.angle;
    m.position.copy(toThree(g.cx, g.cy, 0));
    m.receiveShadow = true;
    group.add(m);
  }

  for (const k of s.markings) {
    const len = Math.hypot(k.x2 - k.x1, k.y2 - k.y1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, k.w ?? 0.1), k.color === 'yellow' ? yellow : white);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.atan2(k.y2 - k.y1, k.x2 - k.x1);
    m.position.copy(toThree((k.x1 + k.x2) / 2, (k.y1 + k.y2) / 2, 0.01));
    group.add(m);
  }

  const bollardGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.9, 12);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xd7ff3a, roughness: 0.5 });

  for (const o of s.obstacles) {
    switch (o.type) {
      case 'car': {
        const spec = o.spec!;
        const car = buildCar(spec, o.color ?? 0xc9d3dc, { style: { roof: 0x3a3f52, hub: 0xd9dde4 } });
        const c = centreOffset(spec);
        car.group.position.copy(toThree(o.box.cx - Math.cos(o.box.angle) * c, o.box.cy - Math.sin(o.box.angle) * c));
        car.group.rotation.y = o.box.angle;
        group.add(car.group);
        break;
      }
      case 'wall':
      case 'kerb':
        addBox(group, o.box, o.height ?? 1, o.color ?? 0x999999);
        break;
      case 'cone':
        break; // dynamic: built and simulated by Cones
      case 'bollard': {
        const m = new THREE.Mesh(bollardGeo, bollardMat);
        m.position.copy(toThree(o.box.cx, o.box.cy, 0.45));
        m.castShadow = true;
        group.add(m);
        break;
      }
    }
  }

  let target: TargetZone | undefined;
  if (s.target) {
    target = new TargetZone(s.target);
    group.add(target.group);
  }

  return {
    group,
    target,
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          if (o.geometry !== bollardGeo) o.geometry.dispose();
        }
      });
    },
  };
}

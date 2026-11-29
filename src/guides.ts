import * as THREE from 'three';
import { CarSpec, centreOffset } from './config';
import { Pose, advance } from './vehicle';

/** A flat, variable-length ribbon on the ground (WebGL lines are always 1px). */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private geo = new THREE.BufferGeometry();

  constructor(
    private maxPoints: number,
    private width: number,
    color: number,
    opacity = 0.85,
    private height = 0.025,
  ) {
    this.pos = new Float32Array(maxPoints * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i < maxPoints - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  set(points: [number, number][]): void {
    const n = Math.min(points.length, this.maxPoints);
    for (let i = 0; i < n; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0];
      let ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const nx = (-ty * this.width) / 2;
      const ny = (tx * this.width) / 2;
      const [x, y] = points[i];
      this.pos.set([x + nx, this.height, -(y + ny), x - nx, this.height, -(y - ny)], i * 6);
    }
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
  }
}

export type GuideMode = 0 | 1 | 2;
export const GUIDE_LABELS = ['Off', 'Wheel paths', 'Wheel + body paths'];

const SAMPLES = 48;
const PATH_LENGTH = 7;

/**
 * Projected paths for the current steering angle, in the current gear's
 * direction: each tyre's track, the body corners' sweep, and the
 * instantaneous turning centre.
 */
export class Guides {
  readonly group = new THREE.Group();
  mode: GuideMode = 1;
  private wheels = [
    new Ribbon(SAMPLES, 0.12, 0xd7ff3a),
    new Ribbon(SAMPLES, 0.12, 0xd7ff3a),
    new Ribbon(SAMPLES, 0.12, 0xffffff, 0.7),
    new Ribbon(SAMPLES, 0.12, 0xffffff, 0.7),
  ];
  private corners = [0, 1, 2, 3].map(() => new Ribbon(SAMPLES, 0.06, 0x3fd5ff, 0.75));
  private icrLine = new Ribbon(2, 0.04, 0xff6b4a, 0.7);
  private icr: THREE.Mesh;

  constructor() {
    for (const r of [...this.wheels, ...this.corners, this.icrLine]) this.group.add(r.mesh);
    this.icr = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.3, 24),
      new THREE.MeshBasicMaterial({ color: 0xff6b4a, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.icr.rotation.x = -Math.PI / 2;
    this.icr.position.y = 0.03;
    this.group.add(this.icr);
  }

  update(pose: Pose, delta: number, dir: 1 | -1, spec: CarSpec): void {
    this.group.visible = this.mode !== 0;
    if (this.mode === 0) return;
    const c = centreOffset(spec);
    const hl = spec.length / 2;
    const hw = spec.width / 2;
    const ht = spec.track / 2;
    // Points in the car frame: (forward from rear axle, left).
    const wheelPts: [number, number][] = [
      [spec.wheelbase, ht],
      [spec.wheelbase, -ht],
      [0, ht],
      [0, -ht],
    ];
    const cornerPts: [number, number][] = [
      [c + hl, hw],
      [c + hl, -hw],
      [c - hl, hw],
      [c - hl, -hw],
    ];
    const wheelTracks: [number, number][][] = wheelPts.map(() => []);
    const cornerTracks: [number, number][][] = cornerPts.map(() => []);
    for (let i = 0; i < SAMPLES; i++) {
      const p = advance(pose, (dir * PATH_LENGTH * i) / (SAMPLES - 1), delta, spec.wheelbase);
      const cs = Math.cos(p.heading);
      const sn = Math.sin(p.heading);
      const at = ([f, l]: [number, number]): [number, number] => [p.x + cs * f - sn * l, p.y + sn * f + cs * l];
      wheelPts.forEach((w, k) => wheelTracks[k].push(at(w)));
      cornerPts.forEach((w, k) => cornerTracks[k].push(at(w)));
    }
    this.wheels.forEach((r, k) => r.set(wheelTracks[k]));
    this.corners.forEach((r, k) => {
      r.mesh.visible = this.mode === 2;
      r.set(cornerTracks[k]);
    });

    const straight = Math.abs(delta) < 1e-3;
    this.icr.visible = !straight;
    this.icrLine.mesh.visible = false;
    if (!straight) {
      const R = spec.wheelbase / Math.tan(delta);
      const ix = pose.x - Math.sin(pose.heading) * R;
      const iy = pose.y + Math.cos(pose.heading) * R;
      this.icr.position.x = ix;
      this.icr.position.z = -iy;
      this.icrLine.set([
        [pose.x, pose.y],
        [ix, iy],
      ]);
    }
  }
}

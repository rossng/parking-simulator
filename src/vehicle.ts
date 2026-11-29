import { CarSpec, DEG, centreOffset, lockDeg } from './config';
import type { OBB } from './collision';

/**
 * Simulation frame: 2D ground plane (x east, y north), heading in radians
 * measured anticlockwise from +x. The pose reference point is the centre of
 * the rear axle, which is what a kinematic bicycle model rotates about.
 */
export interface Pose {
  x: number;
  y: number;
  heading: number;
}

export type Gear = 'D' | 'R';

export interface DriveInput {
  /** +1 forward, -1 reverse, 0 none. */
  throttle: number;
  creep: boolean;
  brake: boolean;
}

/** Advance a pose by signed arc length `ds` with bicycle steer angle `delta` (+ = left). */
export function advance(p: Pose, ds: number, delta: number, wheelbase: number): Pose {
  if (Math.abs(delta) < 1e-5) {
    return { x: p.x + Math.cos(p.heading) * ds, y: p.y + Math.sin(p.heading) * ds, heading: p.heading };
  }
  const R = wheelbase / Math.tan(delta);
  const icx = p.x - Math.sin(p.heading) * R;
  const icy = p.y + Math.cos(p.heading) * R;
  const h = p.heading + ds / R;
  return { x: icx + Math.sin(h) * R, y: icy - Math.cos(h) * R, heading: h };
}

export function bodyOBB(p: Pose, spec: CarSpec): OBB {
  const c = centreOffset(spec);
  return {
    cx: p.x + Math.cos(p.heading) * c,
    cy: p.y + Math.sin(p.heading) * c,
    hx: spec.length / 2,
    hy: spec.width / 2,
    angle: p.heading,
  };
}

/** Tyre footprints, used for kerb contact (the body may overhang a kerb, the wheels may not). */
export function wheelOBBs(p: Pose, spec: CarSpec): OBB[] {
  const c = Math.cos(p.heading);
  const s = Math.sin(p.heading);
  const t = spec.track / 2;
  return [
    [0, t],
    [0, -t],
    [spec.wheelbase, t],
    [spec.wheelbase, -t],
  ].map(([f, l]) => ({
    cx: p.x + c * f - s * l,
    cy: p.y + s * f + c * l,
    hx: spec.wheelRadius * 0.8,
    hy: spec.wheelWidth / 2,
    angle: p.heading,
  }));
}

function approach(v: number, target: number, step: number): number {
  if (v < target) return Math.min(v + step, target);
  if (v > target) return Math.max(v - step, target);
  return v;
}

export class Vehicle {
  x = 0;
  y = 0;
  heading = 0;
  /** Signed speed along heading, m/s. */
  speed = 0;
  /** Steering-wheel angle in degrees, + = clockwise (turn right). */
  wheelDeg = 0;
  /** Accumulated distance travelled (for wheel spin). */
  distance = 0;
  gear: Gear = 'D';

  constructor(public spec: CarSpec) {}

  get pose(): Pose {
    return { x: this.x, y: this.y, heading: this.heading };
  }

  set pose(p: Pose) {
    this.x = p.x;
    this.y = p.y;
    this.heading = p.heading;
  }

  get lockDeg(): number {
    return lockDeg(this.spec);
  }

  /** Bicycle-model road-wheel angle in radians, + = left. */
  get steerAngle(): number {
    return (-this.wheelDeg / this.spec.steeringRatio) * DEG;
  }

  /**
   * Individual front wheel angles under ideal Ackermann geometry (radians,
   * + = left) and the signed turning radius at the rear axle centre
   * (+ = turning centre on the left).
   */
  wheelAngles(): { left: number; right: number; radius: number } {
    const d = this.steerAngle;
    const { wheelbase: L, track: t } = this.spec;
    if (Math.abs(d) < 1e-5) return { left: 0, right: 0, radius: Infinity };
    const R = L / Math.tan(d);
    return { left: Math.atan(L / (R - t / 2)), right: Math.atan(L / (R + t / 2)), radius: R };
  }

  /** Returns true if the move was blocked by a collision this step. */
  update(dt: number, input: DriveInput, blocked: (p: Pose) => boolean): boolean {
    if (input.throttle > 0) this.gear = 'D';
    else if (input.throttle < 0) this.gear = 'R';

    const vmax = input.creep ? 0.6 : input.throttle > 0 ? 3.0 : 1.8;
    const target = input.brake ? 0 : input.throttle * vmax;
    const speeding = Math.abs(target) > Math.abs(this.speed) && (this.speed === 0 || Math.sign(target) === Math.sign(this.speed));
    this.speed = approach(this.speed, target, (speeding ? 1.5 : 4.5) * dt);

    const ds = this.speed * dt;
    if (ds === 0) return false;
    const next = advance(this.pose, ds, this.steerAngle, this.spec.wheelbase);
    if (blocked(next)) {
      // Move as far as possible without touching: bisect the step (~1 mm).
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (blocked(advance(this.pose, ds * mid, this.steerAngle, this.spec.wheelbase))) hi = mid;
        else lo = mid;
      }
      this.pose = advance(this.pose, ds * lo, this.steerAngle, this.spec.wheelbase);
      this.distance += ds * lo;
      this.speed = 0;
      return true;
    }
    this.pose = next;
    this.distance += ds;
    return false;
  }
}

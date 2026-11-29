/**
 * Circular-mouse steering wheel.
 *
 * While the pointer is locked we integrate raw mouse movement into a virtual
 * "hand" position around an imaginary wheel centre. The hand is kept inside a
 * ring of radius HAND_MAX, so you can keep circling indefinitely without
 * drifting off. Each frame the change in the hand's angle around the centre is
 * added to the steering-wheel angle: one full circle of the mouse is one full
 * turn of the steering wheel. Movement inside the dead zone (near the centre)
 * is ignored, because angles become noisy there.
 *
 * At full lock the wheel stops but the hand slips round, so reversing
 * direction immediately starts unwinding — just like a real wheel.
 */
export const HAND_MAX = 110; // px of mouse travel
export const HAND_DEADZONE = 25;
/** Linear mode: wheel degrees per pixel of horizontal mouse travel (~300 px to full lock). */
export const LINEAR_DEG_PER_PX = 1.6;

export type SteerMode = 'circular' | 'linear';

export class SteeringInput {
  /** Steering-wheel angle, degrees, + = clockwise. */
  wheelDeg = 0;
  hx = 0;
  hy = -HAND_MAX;
  locked = false;
  private _mode: SteerMode = 'circular';
  private prevAngle: number | null = Math.atan2(-HAND_MAX, 0);

  constructor(
    public lockDeg: number,
    private el: HTMLElement,
  ) {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      this.prevAngle = this.handActive ? Math.atan2(this.hy, this.hx) : null;
    });
    document.addEventListener('mousemove', (e) => {
      if (this.locked) this.move(e.movementX, e.movementY);
    });
  }

  requestLock(): void {
    try {
      const r = this.el.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => {});
    } catch {
      /* ignore */
    }
  }

  get mode(): SteerMode {
    return this._mode;
  }

  set mode(m: SteerMode) {
    this._mode = m;
    if (m === 'linear') this.placeHandOnMarker();
    else this.prevAngle = this.handActive ? Math.atan2(this.hy, this.hx) : null;
  }

  get handActive(): boolean {
    return this._mode === 'linear' || Math.hypot(this.hx, this.hy) >= HAND_DEADZONE;
  }

  /** In linear mode the hand rides on the wheel's top marker. */
  private placeHandOnMarker(): void {
    const a = ((this.wheelDeg - 90) * Math.PI) / 180;
    this.hx = Math.cos(a) * HAND_MAX;
    this.hy = Math.sin(a) * HAND_MAX;
  }

  move(dx: number, dy: number): void {
    if (this._mode === 'linear') {
      this.wheelDeg = Math.max(-this.lockDeg, Math.min(this.lockDeg, this.wheelDeg + dx * LINEAR_DEG_PER_PX));
      this.placeHandOnMarker();
      return;
    }
    this.hx += dx;
    this.hy += dy;
    const r = Math.hypot(this.hx, this.hy);
    if (r > HAND_MAX) {
      this.hx *= HAND_MAX / r;
      this.hy *= HAND_MAX / r;
    }
    if (!this.handActive) {
      this.prevAngle = null;
      return;
    }
    // Screen y points down, so atan2 increases clockwise — matching wheelDeg.
    const a = Math.atan2(this.hy, this.hx);
    if (this.prevAngle !== null) {
      let d = a - this.prevAngle;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      this.wheelDeg = Math.max(-this.lockDeg, Math.min(this.lockDeg, this.wheelDeg + (d * 180) / Math.PI));
    }
    this.prevAngle = a;
  }

  centre(): void {
    this.wheelDeg = 0;
    if (this._mode === 'linear') this.placeHandOnMarker();
  }
}

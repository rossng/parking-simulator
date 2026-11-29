import * as THREE from 'three';
import type { OBB } from './collision';
import type { Obstacle } from './scenario';

/**
 * Lightweight cone physics. Cones are dynamic: the car shoves them using the
 * velocity of the contact point on the car body (so a swinging corner flicks
 * them sideways), hard hits topple them, and they slide, spin and settle with
 * friction. Cones also collide with each other and with walls / parked cars.
 * Simulation is in the 2D ground frame (x east, y north).
 */
const R = 0.2; // collision radius at the base
const HEIGHT = 0.62;
const TOPPLE_SPEED = 0.7; // m/s impact needed to knock a cone over
const FRICTION_STANDING = 5.5; // m/s² (rubber base grips)
const FRICTION_LYING = 2.6; // m/s² (rolls / skids on its side)

interface Cone {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Heading spin (rad), and its rate. */
  yaw: number;
  yawVel: number;
  /** Tilt from upright (rad) towards direction `tiltDir`, and its rate. */
  tilt: number;
  tiltVel: number;
  tiltDir: number;
  /** Small decaying wobble for light nudges. */
  wobble: number;
  wobbleT: number;
  down: boolean;
  touched: boolean;
  group: THREE.Group;
  body: THREE.Group;
}

const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.5 });
const bandMat = new THREE.MeshStandardMaterial({ color: 0xf6f3ec, roughness: 0.4 });
const baseMat = new THREE.MeshStandardMaterial({ color: 0x23253a, roughness: 0.8 });
const coneGeo = new THREE.CylinderGeometry(0.035, 0.16, HEIGHT - 0.05, 18).translate(0, (HEIGHT - 0.05) / 2 + 0.05, 0);
const bandGeo = new THREE.CylinderGeometry(0.083, 0.106, 0.1, 18).translate(0, 0.36, 0);
const baseGeo = new THREE.BoxGeometry(0.4, 0.05, 0.4).translate(0, 0.025, 0);

/** Closest-point test between a circle and an OBB. Returns push normal (out of box) and depth. */
function circleVsOBB(x: number, y: number, r: number, b: OBB): { nx: number; ny: number; depth: number; px: number; py: number } | null {
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  const dx = x - b.cx;
  const dy = y - b.cy;
  const lx = c * dx + s * dy;
  const ly = -s * dx + c * dy;
  const qx = Math.max(-b.hx, Math.min(b.hx, lx));
  const qy = Math.max(-b.hy, Math.min(b.hy, ly));
  let nlx = lx - qx;
  let nly = ly - qy;
  let dist = Math.hypot(nlx, nly);
  let depth: number;
  if (dist > 1e-6) {
    if (dist >= r) return null;
    nlx /= dist;
    nly /= dist;
    depth = r - dist;
  } else {
    // Centre inside the box: push out through the nearest face.
    const ex = b.hx - Math.abs(lx);
    const ey = b.hy - Math.abs(ly);
    if (ex < ey) {
      nlx = Math.sign(lx) || 1;
      nly = 0;
      depth = ex + r;
    } else {
      nlx = 0;
      nly = Math.sign(ly) || 1;
      depth = ey + r;
    }
    dist = 0;
  }
  return {
    nx: c * nlx - s * nly,
    ny: s * nlx + c * nly,
    depth,
    px: b.cx + c * qx - s * qy,
    py: b.cy + s * qx + c * qy,
  };
}

export class Cones {
  readonly group = new THREE.Group();
  private cones: Cone[] = [];
  private statics: OBB[];

  constructor(obstacles: Obstacle[]) {
    this.statics = obstacles.filter((o) => o.type !== 'cone' && o.type !== 'kerb').map((o) => o.box);
    for (const o of obstacles) {
      if (o.type !== 'cone') continue;
      const group = new THREE.Group();
      const body = new THREE.Group();
      const parts = [new THREE.Mesh(coneGeo, coneMat), new THREE.Mesh(bandGeo, bandMat), new THREE.Mesh(baseGeo, baseMat)];
      for (const m of parts) m.castShadow = true;
      body.add(...parts);
      group.add(body);
      this.group.add(group);
      this.cones.push({
        x: o.box.cx,
        y: o.box.cy,
        vx: 0,
        vy: 0,
        yaw: Math.random() * Math.PI,
        yawVel: 0,
        tilt: 0,
        tiltVel: 0,
        tiltDir: 0,
        wobble: 0,
        wobbleT: 0,
        down: false,
        touched: false,
        group,
        body,
      });
    }
    this.sync();
  }

  /**
   * Step the cones. `car` is the car body box now; `prev` maps a world point
   * on the car body now to where that same body point was last step, giving
   * the contact-point velocity. Returns how many cones were touched for the
   * first time this step.
   */
  update(dt: number, car: OBB, prev: (x: number, y: number) => [number, number]): number {
    let newlyTouched = 0;
    for (const k of this.cones) {
      // Car contact.
      const hit = circleVsOBB(k.x, k.y, R, car);
      if (hit) {
        const [ox, oy] = prev(hit.px, hit.py);
        const pvx = dt > 0 ? (hit.px - ox) / dt : 0;
        const pvy = dt > 0 ? (hit.py - oy) / dt : 0;
        const approach = pvx * hit.nx + pvy * hit.ny; // contact speed along normal
        k.x += hit.nx * hit.depth;
        k.y += hit.ny * hit.depth;
        if (approach > 0) {
          // Push along the normal a bit faster than the car (light cone bounces off), plus some drag sideways.
          const vn = k.vx * hit.nx + k.vy * hit.ny;
          const target = approach * 1.35;
          if (vn < target) {
            k.vx += (target - vn) * hit.nx + pvx * 0.25;
            k.vy += (target - vn) * hit.ny + pvy * 0.25;
          }
          // Off-centre hits spin the cone.
          const tx = -hit.ny;
          const ty = hit.nx;
          k.yawVel += (pvx * tx + pvy * ty) * 6;
          if (!k.down && approach > TOPPLE_SPEED) {
            k.down = true;
            k.tiltDir = Math.atan2(hit.ny, hit.nx);
            k.tiltVel = 2 + approach * 2;
          } else if (!k.down) {
            k.wobble = Math.min(0.35, 0.12 + approach * 0.3);
            k.wobbleT = 0;
            k.tiltDir = Math.atan2(hit.ny, hit.nx);
          }
        }
        if (!k.touched) {
          k.touched = true;
          newlyTouched++;
        }
      }

      // Static world: walls, parked cars, bollards.
      for (const b of this.statics) {
        const h = circleVsOBB(k.x, k.y, R, b);
        if (!h) continue;
        k.x += h.nx * h.depth;
        k.y += h.ny * h.depth;
        const vn = k.vx * h.nx + k.vy * h.ny;
        if (vn < 0) {
          k.vx -= 1.5 * vn * h.nx;
          k.vy -= 1.5 * vn * h.ny;
        }
      }
    }

    // Cone vs cone.
    for (let i = 0; i < this.cones.length; i++) {
      for (let j = i + 1; j < this.cones.length; j++) {
        const a = this.cones[i];
        const b = this.cones[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= 2 * R || d < 1e-6) continue;
        const nx = dx / d;
        const ny = dy / d;
        const push = (2 * R - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const imp = -rel * 0.9;
          a.vx -= imp * nx;
          a.vy -= imp * ny;
          b.vx += imp * nx;
          b.vy += imp * ny;
          // A fast cone can knock a standing one over.
          for (const [c, s] of [
            [b, 1],
            [a, -1],
          ] as const) {
            if (!c.down && -rel > TOPPLE_SPEED * 1.2) {
              c.down = true;
              c.tiltDir = Math.atan2(ny * s, nx * s);
              c.tiltVel = 2;
            }
          }
        }
      }
    }

    // Integrate.
    for (const k of this.cones) {
      const sp = Math.hypot(k.vx, k.vy);
      if (sp > 0) {
        const dec = (k.down ? FRICTION_LYING : FRICTION_STANDING) * dt;
        const f = sp > dec ? (sp - dec) / sp : 0;
        k.vx *= f;
        k.vy *= f;
      }
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      k.yaw += k.yawVel * dt;
      k.yawVel *= Math.exp(-dt * (k.down ? 1.5 : 6));

      if (k.down && k.tilt < Math.PI / 2) {
        // Fall like an inverted pendulum, then a small bounce.
        k.tiltVel += 14 * Math.sin(k.tilt + 0.25) * dt;
        k.tilt += k.tiltVel * dt;
        if (k.tilt >= Math.PI / 2) {
          k.tilt = Math.PI / 2;
          k.tiltVel = Math.abs(k.tiltVel) > 1.5 ? -k.tiltVel * 0.25 : 0;
        }
      } else if (k.down && k.tiltVel < 0) {
        k.tiltVel += 14 * dt;
        k.tilt += k.tiltVel * dt;
        if (k.tilt >= Math.PI / 2) {
          k.tilt = Math.PI / 2;
          k.tiltVel = 0;
        }
      }
      if (k.wobble > 0) {
        k.wobbleT += dt;
        k.wobble *= Math.exp(-dt * 3);
        if (k.wobble < 0.005) k.wobble = 0;
      }
    }
    this.sync();
    return newlyTouched;
  }

  private sync(): void {
    const axis = new THREE.Vector3();
    for (const k of this.cones) {
      const tilt = k.down ? k.tilt : k.wobble * Math.sin(k.wobbleT * 18);
      // Tip towards tiltDir: axis = up × dir (three frame: sim (x, y) -> (x, -y)).
      const dx = Math.cos(k.tiltDir);
      const dz = -Math.sin(k.tiltDir);
      axis.set(dz, 0, -dx).normalize();
      // up × (dx,0,dz) = (dz, 0, -dx); rotating `up` about it tips the top towards dir.
      k.group.position.set(k.x, Math.abs(Math.sin(tilt)) * 0.16, -k.y);
      k.group.quaternion.setFromAxisAngle(axis, tilt);
      k.body.rotation.y = k.yaw;
    }
  }
}

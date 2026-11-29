import { CAR_PRESETS, CarSpec, centreOffset } from './config';
import type { OBB } from './collision';
import type { Pose } from './vehicle';

/**
 * A scenario is pure data: everything needed to build the scene, run
 * collisions and judge success. Generators produce these from a seeded RNG,
 * so the same seed always reproduces the same layout.
 */
export type ObstacleType = 'car' | 'wall' | 'kerb' | 'cone' | 'bollard';

export interface Obstacle {
  type: ObstacleType;
  box: OBB;
  height?: number;
  color?: number;
  spec?: CarSpec;
}

export interface Marking {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w?: number;
  color?: 'white' | 'yellow';
  dashed?: boolean;
}

export interface Target {
  box: OBB;
  heading: number;
  headingTol: number;
}

/**
 * Where a layout's canonical frame sits in the world. Generators author
 * layouts heading +x with the kerb / bays on the left (+y); rotating or
 * mirroring a scenario moves this frame, so reference-point coaching can
 * always reason in the canonical frame. world = origin + R(heading)·M^mirror·local.
 */
export interface Frame {
  x: number;
  y: number;
  heading: number;
  mirror: boolean;
}

/** Semantic features the reference-point coach needs, in the canonical frame. */
export type Refs =
  | {
      kind: 'parallel';
      frame: Frame;
      /** x of the lead (front) car's back bumper; it sits ahead at larger x. */
      leadRearX: number;
      /** Lead car's kerb-side and road-side edges (y). */
      leadInnerY: number;
      leadOuterY: number;
      /** Rear-axle y of a good "alongside" position. */
      laneY: number;
      fromBehind: boolean;
    }
  | {
      kind: 'bay';
      frame: Frame;
      /** Target bay centre x and width; bays occupy y in [0, depth]. */
      bayCx: number;
      bayW: number;
      depth: number;
    }
  | {
      kind: 'box';
      /**
       * Box centre, x along the box (the car faces +x when parked). Mirrored
       * so the canonical "near" side is the driver's side.
       */
      frame: Frame;
      hx: number;
      /** Side cones sit at (0, ±coneY), halfway along the box. */
      coneY: number;
      /** +1 drive in forwards, -1 reverse in. */
      dir: 1 | -1;
    };

export interface Scenario {
  refs?: Refs;
  ground: OBB[];
  start: Pose;
  obstacles: Obstacle[];
  markings: Marking[];
  target?: Target;
  /** Number of separate moves an efficient driver would use. */
  par: number;
}

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randomSeed = () => (Math.random() * 2 ** 32) >>> 0;

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const range = (rng: Rng, a: number, b: number) => a + (b - a) * rng();
export const pick = <T>(rng: Rng, xs: T[]): T => xs[Math.floor(rng() * xs.length)];

const PARKED_COLOURS = [0xc9d3dc, 0xe6ddd0, 0x8e98a8, 0xb7c7b4, 0xd8c3b8, 0xa9b8cc, 0x5d6475, 0xeeeae2, 0xc4b9d6, 0x9fb0a8];

export function randomParkedSpec(rng: Rng, allowVan = true): CarSpec {
  const r = rng();
  const id = r < 0.3 ? 'city' : r < 0.7 ? 'hatchback' : r < 0.9 || !allowVan ? 'suv' : 'van';
  return CAR_PRESETS.find((p) => p.id === id)!;
}

/** Small helper for assembling scenarios. */
export class Builder {
  ground: OBB[] = [];
  obstacles: Obstacle[] = [];
  markings: Marking[] = [];

  constructor(private rng: Rng) {}

  asphalt(cx: number, cy: number, sx: number, sy: number, angle = 0): void {
    this.ground.push({ cx, cy, hx: sx / 2, hy: sy / 2, angle });
  }

  line(x1: number, y1: number, x2: number, y2: number, w = 0.1, color: 'white' | 'yellow' = 'white', dashed = false): void {
    this.markings.push({ x1, y1, x2, y2, w, color, dashed });
  }

  wall(cx: number, cy: number, sx: number, sy: number, height = 1, color = 0xf0a07a): void {
    this.obstacles.push({ type: 'wall', box: { cx, cy, hx: sx / 2, hy: sy / 2, angle: 0 }, height, color });
  }

  /** Raised pavement: wheels can't cross it but the body can overhang it. */
  kerb(cx: number, cy: number, sx: number, sy: number): void {
    this.obstacles.push({ type: 'kerb', box: { cx, cy, hx: sx / 2, hy: sy / 2, angle: 0 }, height: 0.12, color: 0xe8e1d4 });
  }

  cone(x: number, y: number): void {
    this.obstacles.push({ type: 'cone', box: { cx: x, cy: y, hx: 0.18, hy: 0.18, angle: 0 }, height: 0.6, color: 0xff6b4a });
  }

  bollard(x: number, y: number): void {
    this.obstacles.push({ type: 'bollard', box: { cx: x, cy: y, hx: 0.13, hy: 0.13, angle: 0 }, height: 0.9, color: 0xd7ff3a });
  }

  /** A parked car given its body centre. */
  car(cx: number, cy: number, heading: number, spec = randomParkedSpec(this.rng)): CarSpec {
    this.obstacles.push({
      type: 'car',
      box: { cx, cy, hx: spec.length / 2, hy: spec.width / 2, angle: heading },
      spec,
      color: pick(this.rng, PARKED_COLOURS),
    });
    return spec;
  }

  static readonly CONE_MARGIN = 0.35;

  /** Cones at the corners, and optionally halfway along each side. */
  coneBox(box: OBB, margin = Builder.CONE_MARGIN, mid = false): void {
    const c = Math.cos(box.angle);
    const s = Math.sin(box.angle);
    const at: [number, number][] = [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ];
    if (mid) at.push([0, 1], [0, -1]);
    for (const [u, v] of at) {
      const lx = u * (box.hx + margin);
      const ly = v * (box.hy + margin);
      this.cone(box.cx + c * lx - s * ly, box.cy + s * lx + c * ly);
    }
  }

  build(start: Pose, par: number, target?: Target): Scenario {
    return { ground: this.ground, obstacles: this.obstacles, markings: this.markings, start, target, par };
  }
}

/** Target box for a given rear-axle pose of `spec`, padded by (padL, padW). */
export function targetForPose(p: Pose, spec: CarSpec, padL: number, padW: number, tolDeg: number): Target {
  const c = centreOffset(spec);
  return {
    box: {
      cx: p.x + Math.cos(p.heading) * c,
      cy: p.y + Math.sin(p.heading) * c,
      hx: spec.length / 2 + padL,
      hy: spec.width / 2 + padW,
      angle: p.heading,
    },
    heading: p.heading,
    headingTol: (tolDeg * Math.PI) / 180,
  };
}

/** Rotate the whole scenario about the origin and optionally mirror it (y -> -y). */
export function transformScenario(s: Scenario, rot: number, mirror: boolean): Scenario {
  const m = mirror ? -1 : 1;
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  const pt = (x: number, y: number): [number, number] => {
    const yy = y * m;
    return [c * x - sn * yy, sn * x + c * yy];
  };
  const ang = (a: number) => a * m + rot;
  const box = (b: OBB): OBB => {
    const [cx, cy] = pt(b.cx, b.cy);
    return { ...b, cx, cy, angle: ang(b.angle) };
  };
  const [sx, sy] = pt(s.start.x, s.start.y);
  return {
    ground: s.ground.map(box),
    obstacles: s.obstacles.map((o) => ({ ...o, box: box(o.box) })),
    markings: s.markings.map((k) => {
      const [x1, y1] = pt(k.x1, k.y1);
      const [x2, y2] = pt(k.x2, k.y2);
      return { ...k, x1, y1, x2, y2 };
    }),
    start: { x: sx, y: sy, heading: ang(s.start.heading) },
    target: s.target && { ...s.target, box: box(s.target.box), heading: ang(s.target.heading) },
    par: s.par,
    refs: s.refs && {
      ...s.refs,
      frame: (() => {
        const [fx, fy] = pt(s.refs.frame.x, s.refs.frame.y);
        return { x: fx, y: fy, heading: ang(s.refs.frame.heading), mirror: s.refs.frame.mirror !== mirror };
      })(),
    },
  };
}

export const IDENTITY_FRAME: Frame = { x: 0, y: 0, heading: 0, mirror: false };

import { CarSpec, centreOffset } from './config';
import type { OBB } from './collision';
import type { Pose } from './vehicle';

/**
 * Shared body proportions (used by the 3D model) and the matching collision
 * footprint. Keeping both here means what you see is what you hit.
 *
 * g0/g1: glasshouse base ends as fractions of length from rear/front;
 * rake/hatch: windscreen and rear-glass runs as fractions of glass length.
 */
export const STYLE = {
  hatch: { belt: 0.55, g0: 0.14, g1: 0.26, rake: 0.3, hatch: 0.14, nose: 0.32, glassW: 0.7 },
  city: { belt: 0.5, g0: 0.05, g1: 0.17, rake: 0.2, hatch: 0.03, nose: 0.42, glassW: 0.74 },
  suv: { belt: 0.6, g0: 0.07, g1: 0.28, rake: 0.2, hatch: 0.05, nose: 0.22, glassW: 0.74 },
  van: { belt: 0.46, g0: 0.62, g1: 0.1, rake: 0.42, hatch: 0, nose: 0.3, glassW: 0.8 },
} as const;

/** Body is narrower than the track so the wheels sit proud; extrude bevel adds 0.06. */
export const BODY_INSET = 0.42;
export const BEVEL = 0.06;

/** A convex polygon on the ground plane, counter-clockwise, in metres. */
export type Poly = [number, number][];

/** Half-width of the widest body part (the lower cladding band). */
export function bodyHalfWidth(spec: CarSpec): number {
  return spec.width / 2 - (spec.body === 'suv' ? 0.09 : 0.11);
}

/** Wing-mirror centre, metres forward of the rear axle. */
export function mirrorX(spec: CarSpec): number {
  const front = centreOffset(spec) + spec.length / 2;
  return front - spec.length * STYLE[spec.body].g1 - 0.15;
}

const rect = (x0: number, x1: number, y0: number, y1: number): Poly => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

function rotRect(cx: number, cy: number, hx: number, hy: number, a: number): Poly {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ].map(([x, y]) => [cx + c * x - s * y, cy + s * x + c * y]);
}

/**
 * Collision parts in the car's local frame (x forward from the rear axle,
 * y to the left): [body, rearL, rearR, frontL, frontR, mirrorL, mirrorR].
 * Front wheels turn with the steering (radians, + = left).
 */
export function carFootprint(spec: CarSpec, steerL = 0, steerR = 0): Poly[] {
  const cx = centreOffset(spec);
  const front = cx + spec.length / 2 + BEVEL;
  const rear = cx - spec.length / 2 - BEVEL;
  const hw = bodyHalfWidth(spec);
  const ty = spec.track / 2;
  const wr = spec.wheelRadius * 0.92;
  const ww = spec.wheelWidth / 2;
  const mx = mirrorX(spec);
  const mOut = spec.width / 2 + 0.05;
  return [
    rect(rear, front, -hw, hw),
    rotRect(0, ty, wr, ww, 0),
    rotRect(0, -ty, wr, ww, 0),
    rotRect(spec.wheelbase, ty, wr, ww, steerL),
    rotRect(spec.wheelbase, -ty, wr, ww, steerR),
    rect(mx - 0.07, mx + 0.07, hw - 0.02, mOut),
    rect(mx - 0.07, mx + 0.07, -mOut, -(hw - 0.02)),
  ];
}

export function toWorld(poly: Poly, p: Pose): Poly {
  const c = Math.cos(p.heading);
  const s = Math.sin(p.heading);
  return poly.map(([x, y]) => [p.x + c * x - s * y, p.y + s * x + c * y]);
}

export function obbToPoly(b: OBB): Poly {
  return rotRect(b.cx, b.cy, b.hx, b.hy, b.angle);
}

/** The visible body as an OBB (for cones, which only touch the body). */
export function carBodyOBB(p: Pose, spec: CarSpec): OBB {
  const c = centreOffset(spec);
  return {
    cx: p.x + Math.cos(p.heading) * c,
    cy: p.y + Math.sin(p.heading) * c,
    hx: spec.length / 2 + BEVEL,
    hy: bodyHalfWidth(spec),
    angle: p.heading,
  };
}

/**
 * Cabin layout shared by the 3D model, the driver's eye, the window panels
 * and the reference-point sightlines. Local frame of the car model: x forward
 * from the rear axle, y up, z to the car's right.
 */
export interface Cabin {
  belt: number;
  base: number;
  top: number;
  /** Glasshouse base: rear end g0, front end g1 (foot of the windscreen). */
  g0: number;
  g1: number;
  rake: number;
  hatch: number;
  /** Half-width of the glasshouse surface. */
  glassHalfW: number;
  /** Van only: front face of the cargo box. */
  cargoFront?: number;
  /** x of the pillar between front and rear side windows. */
  bPillar: number;
  /** Driver's eye. */
  eye: [number, number, number];
}

export function cabin(spec: CarSpec): Cabin {
  const cx = centreOffset(spec);
  const L = spec.length;
  const front = cx + L / 2;
  const rear = cx - L / 2;
  const P = STYLE[spec.body];
  const belt = Math.min(spec.height * P.belt, 1.1);
  const top = spec.height - 0.04;
  let g0 = rear + L * P.g0;
  let cargoFront: number | undefined;
  if (spec.body === 'van') {
    cargoFront = g0 + 0.05;
    g0 = cargoFront - 0.25;
  }
  const g1 = front - L * P.g1;
  const gl = g1 - g0;
  const rake = gl * P.rake;
  const hatch = gl * P.hatch;
  // The driver sits just behind the top of the windscreen.
  const eyeX = Math.max(g0 + hatch + 0.3, g1 - rake - 0.4);
  const eyeY = Math.min(spec.eyeHeight, top - 0.14);
  const eyeZ = (spec.driverSide === 'right' ? 1 : -1) * spec.width * 0.21;
  return {
    belt,
    base: belt - 0.02,
    top,
    g0,
    g1,
    rake,
    hatch,
    glassHalfW: (spec.width * P.glassW) / 2 + (spec.body === 'city' ? 0.09 : 0.06),
    cargoFront,
    bPillar: spec.body === 'van' ? g0 + 0.12 : eyeX - 0.2,
    eye: [eyeX, eyeY, eyeZ],
  };
}

export type WindowId = 'windscreen' | 'rear' | 'front-left' | 'front-right' | 'rear-left' | 'rear-right' | 'mirror-left' | 'mirror-right';

/**
 * Window panels as quads (4 points, model-local), slightly proud of the glass
 * so they can glow. Mirrors are small panels on the mirror glass.
 */
export function windowQuads(spec: CarSpec): Partial<Record<WindowId, [number, number, number][]>> {
  const c = cabin(spec);
  const gz = c.glassHalfW + 0.015;
  const lo = c.base + 0.07;
  const hi = c.top - 0.08;
  const q: Partial<Record<WindowId, [number, number, number][]>> = {};
  for (const [side, s] of [
    ['left', -1],
    ['right', 1],
  ] as const) {
    q[`front-${side}`] = [
      [c.bPillar + 0.06, lo, s * gz],
      [c.g1 - 0.12, lo, s * gz],
      [c.g1 - c.rake + 0.04, hi, s * gz],
      [c.bPillar + 0.06, hi, s * gz],
    ];
    if (spec.body !== 'van')
      q[`rear-${side}`] = [
        [c.g0 + Math.max(0.12, c.hatch * 0.5), lo, s * gz],
        [c.bPillar - 0.06, lo, s * gz],
        [c.bPillar - 0.06, hi, s * gz],
        [c.g0 + c.hatch + 0.16, hi, s * gz],
      ];
    const mx = mirrorX(spec) - 0.075;
    const mz = s * (spec.width / 2 - 0.05);
    q[`mirror-${side}`] = [
      [mx, c.belt + 0.02, mz - 0.09],
      [mx, c.belt + 0.02, mz + 0.09],
      [mx, c.belt + 0.1, mz + 0.09],
      [mx, c.belt + 0.1, mz - 0.09],
    ];
  }
  const w = gz * 0.85;
  q.windscreen = [
    [c.g1 + 0.01, c.base + 0.06, -w],
    [c.g1 + 0.01, c.base + 0.06, w],
    [c.g1 - c.rake + 0.05, c.top - 0.02, w],
    [c.g1 - c.rake + 0.05, c.top - 0.02, -w],
  ];
  if (spec.body !== 'van')
    q.rear = [
      [c.g0 - 0.02, c.base + 0.1, -w],
      [c.g0 - 0.02, c.base + 0.1, w],
      [c.g0 + c.hatch * 0.8, c.top - 0.04, w],
      [c.g0 + c.hatch * 0.8, c.top - 0.04, -w],
    ];
  return q;
}


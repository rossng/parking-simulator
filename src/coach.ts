import * as THREE from 'three';
import { CarSpec, DEG, centreOffset, lockDeg, rearOverhang } from './config';
import { Box, boxOverlap, obbInside, toBox } from './collision';
import { BEVEL, WindowId, cabin, mirrorX, windowQuads } from './footprint';
import type { Frame, Refs, Scenario } from './scenario';
import { Pose, advance, bodyOBB } from './vehicle';

/**
 * Reference-point coaching.
 *
 * Each manoeuvre is a short sequence of *moments*: a visual cue ("its back
 * bumper in your rear side window") paired with an action ("full lock
 * towards the kerb"). The ideal moment is solved for the player's car and
 * the actual layout, so references are honest about varying between cars.
 *
 * Modes fade the scaffolding:
 *  - guided:  the cue is highlighted in the world and a NOW signal fires
 *  - call:    you judge the moment; instant timing feedback when you act
 *  - debrief: no help while driving; per-moment timing shown afterwards
 *
 * Everything is computed in the layout's canonical frame (heading +x, kerb /
 * bays on the left, +y), so rotated and mirrored layouts just work.
 */
export type CoachMode = 'guided' | 'call' | 'debrief';
type Act = 'lock-near' | 'lock-far' | 'straighten' | 'stop';

/** Viewpoints relative to the near side (kerb / bay side) of the car. */
type View = 'near-front' | 'near-rear' | 'windscreen' | 'rear' | 'near-mirror' | 'far-mirror';
/** Look through `via` at a feature point (canonical x, y, height). */
interface Look {
  via: View;
  at: [number, number, number];
}

interface Moment {
  /** Optional: refresh cue / ideal / tol from the live pose (e.g. your line past the bays). */
  replan?: (c: Pose) => void;
  cue: string;
  action: string;
  act: Act;
  /** Measured quantity in canonical frame; `dir` is its sign of travel. */
  metric: (c: Pose) => number;
  ideal: number;
  tol: number;
  dir: 1 | -1;
  unit: 'm' | 'deg';
  /** Judge only once the car has stopped (or is reversing): where it actually pivots. */
  still?: boolean;
  /** Highlights, in canonical coordinates: a point on the car and a feature in the world. */
  /** Where the driver looks (through which window / mirror, at what) and the world feature to highlight. */
  marker: (c: Pose) => { looks?: Look[]; seg?: [number, number, number, number] };
}

export interface MomentResult {
  cue: string;
  action: string;
  verdict: 'perfect' | 'good' | 'early' | 'late' | 'missed';
  detail: string;
}

export interface CoachView {
  mode: CoachMode;
  index: number;
  count: number;
  cue: string;
  action: string;
  /** 0..1 closeness to the ideal moment (guided only). */
  near: number;
  now: boolean;
}

// --- Frames -------------------------------------------------------------------
export function toCanon(f: Frame, p: Pose): Pose {
  const dx = p.x - f.x;
  const dy = p.y - f.y;
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  const lx = c * dx + s * dy;
  const ly = -s * dx + c * dy;
  const h = p.heading - f.heading;
  return f.mirror ? { x: lx, y: -ly, heading: -h } : { x: lx, y: ly, heading: h };
}

function fromCanon(f: Frame, x: number, y: number): [number, number] {
  const yy = f.mirror ? -y : y;
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [f.x + c * x - s * yy, f.y + s * x + c * yy];
}

function poseFromCanon(f: Frame, p: Pose): Pose {
  const [x, y] = fromCanon(f, p.x, p.y);
  return { x, y, heading: f.heading + (f.mirror ? -p.heading : p.heading) };
}

/** A point on the car (fwd from rear axle, left), in canonical coordinates. */
const at = (p: Pose, fwd: number, left: number): [number, number] => [
  p.x + Math.cos(p.heading) * fwd - Math.sin(p.heading) * left,
  p.y + Math.sin(p.heading) * fwd + Math.cos(p.heading) * left,
];

const wrapDeg = (r: number) => {
  let d = (r * 180) / Math.PI;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];

// --- Solver -----------------------------------------------------------------
/**
 * Fast, slightly conservative collision for the planner, taking a pose in
 * the canonical frame: boxes that cover a car's bumpers, wheels and mirrors
 * (so anything it approves really fits), plus tyres vs kerbs. Allocation
 * free, since the planner calls it tens of thousands of times.
 */
const PAD_X = BEVEL;
const PAD_Y = 0.05;
function makeBlocked(s: Scenario, spec: CarSpec, f: Frame, near: [number, number], radius: number): (p: Pose) => boolean {
  const obs = s.obstacles
    .filter((o) => o.type !== 'cone' && Math.hypot(o.box.cx - near[0], o.box.cy - near[1]) < radius + Math.hypot(o.box.hx, o.box.hy))
    .map((o) => {
      const pad = o.type === 'car';
      const box = toBox({ ...o.box, hx: o.box.hx + (pad ? PAD_X : 0), hy: o.box.hy + (pad ? PAD_Y : 0) });
      return { kerb: o.type === 'kerb', box, r: Math.hypot(box.hx, box.hy) };
    });
  const body: Box = { cx: 0, cy: 0, hx: spec.length / 2 + PAD_X, hy: spec.width / 2 + PAD_Y, c: 1, s: 0 };
  const wheel: Box = { cx: 0, cy: 0, hx: spec.wheelRadius * 0.8, hy: spec.wheelWidth / 2, c: 1, s: 0 };
  const bodyR = Math.hypot(body.hx, body.hy);
  const co = centreOffset(spec);
  const t = spec.track / 2;
  const wheels = [0, t, 0, -t, spec.wheelbase, t, spec.wheelbase, -t];
  const fc = Math.cos(f.heading);
  const fs = Math.sin(f.heading);
  const m = f.mirror ? -1 : 1;
  return (p) => {
    const y = m * p.y;
    const x = f.x + fc * p.x - fs * y;
    const yy = f.y + fs * p.x + fc * y;
    const c = Math.cos(f.heading + m * p.heading);
    const sn = Math.sin(f.heading + m * p.heading);
    body.cx = x + c * co;
    body.cy = yy + sn * co;
    body.c = wheel.c = c;
    body.s = wheel.s = sn;
    for (const o of obs) {
      const dx = o.box.cx - body.cx;
      const dy = o.box.cy - body.cy;
      if (dx * dx + dy * dy > (o.r + bodyR) ** 2) continue;
      if (!o.kerb) {
        if (boxOverlap(body, o.box)) return true;
        continue;
      }
      for (let i = 0; i < 8; i += 2) {
        wheel.cx = x + c * wheels[i] - sn * wheels[i + 1];
        wheel.cy = yy + sn * wheels[i] + c * wheels[i + 1];
        if (boxOverlap(wheel, o.box)) return true;
      }
    }
    return false;
  };
}

/** In the target; `slack` lets tight gaps finish with a short shuffle (extra length, a few degrees). */
function inTarget(s: Scenario, p: Pose, spec: CarSpec, slack = 0): boolean {
  const t = s.target!;
  const dh = Math.abs(wrapDeg(p.heading - t.heading));
  const box = slack ? { ...t.box, hx: t.box.hx + slack, hy: t.box.hy + slack * 0.15 } : t.box;
  return obbInside(bodyOBB(p, spec), box) && dh <= (t.headingTol * 180) / Math.PI + slack * 10;
}

/**
 * Drive from `p` in steps of `ds` (signed) with steer angle `delta`, for at
 * most `max` metres. Calls `visit(pose, distance)` after each step; stops
 * when it returns true (returning that pose), or on a collision (null).
 */
function drive(p: Pose, ds: number, delta: number, wheelbase: number, max: number, blocked: (p: Pose) => boolean, visit: (q: Pose, d: number) => boolean | void): Pose | null {
  for (let d = Math.abs(ds); d <= max + 1e-9; d += Math.abs(ds)) {
    p = advance(p, ds, delta, wheelbase);
    if (blocked(p)) return null;
    if (visit(p, d)) return p;
  }
  return null;
}

interface ParallelPlan {
  lockX: number; // rear-axle x when going to full lock towards the kerb
  lockTol: number;
  angle: number; // degrees to straighten at
  cornerX: number; // front kerb-side corner x when going to opposite lock
  cornerTol: number;
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const A_GRID = range(0, 3, 0.2); // straight back before locking, m
const H_GRID = range(25, 55, 5); // angle to straighten at, deg
const ST_GRID = range(0, 2, 0.25); // straight back at that angle, m

/**
 * Sample poses along one drive at a grid of thresholds: out[i] is the first
 * pose whose progress reaches grid[i] (null if blocked before reaching it).
 */
function sample(start: Pose, grid: number[], progress: (q: Pose, d: number) => number, run: (visit: (q: Pose, d: number) => boolean) => void): (Pose | null)[] {
  const out: (Pose | null)[] = grid.map((g) => (g <= 0 ? start : null));
  let i = out.findIndex((x) => x === null);
  if (i >= 0) run((q, d) => {
    while (i < grid.length && progress(q, d) >= grid[i] - 1e-6) out[i++] = q;
    return i >= grid.length;
  });
  return out;
}

/**
 * Plan a textbook parallel park (straight back, lock in, straighten, lock
 * out) for this car and gap. Chooses the middle of the feasible window, so
 * the tolerance reflects how forgiving the gap really is. Each leg is driven
 * once and sampled, so shared prefixes aren't re-simulated.
 */
export function planParallel(s: Scenario, r: Extract<Refs, { kind: 'parallel' }>, spec: CarSpec, slack = 0): ParallelPlan | null {
  const f = r.frame;
  const L = spec.maxRoadWheelAngleDeg * DEG;
  const wb = spec.wheelbase;
  const start: Pose = { x: r.leadRearX + rearOverhang(spec), y: r.laneY, heading: 0 };
  const blocked = makeBlocked(s, spec, f, fromCanon(f, r.leadRearX - 2, r.laneY / 2), 14);
  const ds = -0.06;
  type Hit = { a: number; h: number; cornerX: number };
  const hits: Hit[] = [];
  const backs = sample(start, A_GRID, (_, d) => d, (v) => drive(start, ds, 0, wb, 3.1, blocked, v));
  backs.forEach((pa, ai) => {
    if (!pa) return;
    const turns = sample(pa, H_GRID, (q) => -wrapDeg(q.heading), (v) => drive(pa, ds, L, wb, 12, blocked, v));
    turns.forEach((ph, hi) => {
      if (!ph) return;
      const straights = sample(ph, ST_GRID, (_, d) => d, (v) => drive(ph, ds, 0, wb, 2.1, blocked, v));
      for (const q of straights) {
        if (!q) continue;
        const end = drive(q, ds, -L, wb, 12, blocked, (z) => wrapDeg(z.heading) >= 0);
        if (end && inTarget(s, poseFromCanon(f, end), spec, slack))
          hits.push({ a: A_GRID[ai], h: H_GRID[hi], cornerX: at(q, wb + spec.frontOverhang, spec.width / 2)[0] });
      }
    });
  });
  if (!hits.length) return slack ? null : planParallel(s, r, spec, 0.6);
  // Most forgiving angle, then the middle of its feasible windows.
  const byH = new Map<number, Hit[]>();
  for (const x of hits) byH.set(x.h, [...(byH.get(x.h) ?? []), x]);
  const [h, hs] = [...byH.entries()].sort((a, b) => b[1].length - a[1].length || Math.abs(a[0] - 40) - Math.abs(b[0] - 40))[0];
  const as = hs.map((x) => x.a);
  const aMid = (Math.min(...as) + Math.max(...as)) / 2;
  const nearestA = hs.reduce((best, x) => (Math.abs(x.a - aMid) < Math.abs(best.a - aMid) ? x : best)).a;
  const cs = hs.filter((x) => x.a === nearestA).map((x) => x.cornerX);
  return {
    lockX: start.x - nearestA,
    lockTol: Math.max(0.2, Math.min(0.6, (Math.max(...as) - Math.min(...as)) / 2)),
    angle: h,
    cornerX: (Math.min(...cs) + Math.max(...cs)) / 2,
    cornerTol: Math.max(0.2, Math.min(0.5, (Math.max(...cs) - Math.min(...cs)) / 2)),
  };
}

// --- Moments ----------------------------------------------------------------
function parallelMoments(s: Scenario, r: Extract<Refs, { kind: 'parallel' }>, spec: CarSpec): Moment[] {
  const side = r.frame.mirror ? 'right' : 'left';
  // Fallback when no single sweep fits (tight gap, big car: expect a shuffle):
  // the textbook references, which the planner confirms for every car in normal gaps.
  const plan = planParallel(s, r, spec) ?? { lockX: r.leadRearX + 0.25, lockTol: 0.4, angle: 40, cornerX: r.leadRearX + 0.3, cornerTol: 0.35 };
  const bumper: [number, number, number, number] = [r.leadRearX, r.leadInnerY, r.leadRearX, r.leadOuterY];
  // Which part of your car is level with its bumper at the lock moment?
  const levelAt = r.leadRearX - plan.lockX; // metres forward of your rear axle
  const part = levelAt < -0.2 ? 'boot' : levelAt < 0.5 ? 'back wheel' : levelAt < 1.3 ? 'rear side window' : 'back of your front door';
  const ms: Moment[] = [];
  if (r.fromBehind) {
    ms.push({
      cue: 'Pull alongside it, a door’s width out, back bumpers level',
      action: 'Stop',
      act: 'stop',
      metric: (c) => c.x - rearOverhang(spec) - r.leadRearX,
      ideal: 0,
      tol: 0.5,
      dir: 1,
      unit: 'm',
      marker: () => ({ looks: [{ via: 'near-rear', at: [r.leadRearX, r.leadOuterY + 0.1, 0.5] }], seg: bumper }),
    });
  }
  ms.push(
    {
      cue: `Its back bumper level with your ${part}`,
      action: 'Full lock towards the kerb',
      act: 'lock-near',
      metric: (c) => c.x,
      ideal: plan.lockX,
      tol: plan.lockTol,
      dir: -1,
      unit: 'm',
      marker: () => ({ looks: [{ via: 'near-rear', at: [r.leadRearX, r.leadOuterY + 0.1, 0.5] }], seg: bumper }),
    },
    {
      cue: `About ${Math.round(plan.angle / 5) * 5}°: the kerb dips into the corner of your ${side} mirror`,
      action: 'Straighten the wheel',
      act: 'straighten',
      metric: (c) => -wrapDeg(c.heading),
      ideal: plan.angle,
      tol: 6,
      dir: 1,
      unit: 'deg',
      // The kerb behind you, seen in the near-side mirror.
      marker: (c) => ({ looks: [{ via: 'near-mirror', at: [c.x - 2.5, 0, 0.12] }], seg: [c.x - 4.5, 0.03, c.x - 0.5, 0.03] }),
    },
    {
      cue: 'Your front corner clears its back corner',
      action: 'Full lock away from the kerb',
      act: 'lock-far',
      metric: (c) => at(c, spec.wheelbase + spec.frontOverhang, spec.width / 2)[0],
      ideal: plan.cornerX,
      tol: plan.cornerTol,
      dir: -1,
      unit: 'm',
      marker: () => ({ looks: [{ via: 'windscreen', at: [r.leadRearX, r.leadOuterY, 0.5] }], seg: [r.leadRearX, r.leadOuterY, r.leadRearX + 0.6, r.leadOuterY] }),
    },
    {
      cue: 'Straight and parallel with the kerb',
      action: 'Straighten the wheel and stop',
      act: 'straighten',
      metric: (c) => wrapDeg(c.heading),
      ideal: 0,
      tol: 4,
      dir: 1,
      unit: 'deg',
      marker: (c) => ({ looks: [{ via: 'near-mirror', at: [c.x - 3.5, 0, 0.12] }], seg: [c.x - 5, 0.03, c.x + 1, 0.03] }),
    },
  );
  return ms;
}

/**
 * Find the window of turning points (rear-axle x) from which a single
 * full-lock reverse swing gets this car cleanly into the bay, driving past
 * on line `y`. Returns the middle of the widest window.
 */
function planBay(s: Scenario, r: Extract<Refs, { kind: 'bay' }>, spec: CarSpec, y: number, blocked: (p: Pose) => boolean): { x: number; tol: number } | null {
  const R = spec.wheelbase / Math.tan(spec.maxRoadWheelAngleDeg * DEG);
  const L = spec.maxRoadWheelAngleDeg * DEG;
  const ok: number[] = [];
  for (let x = r.bayCx + R - 2.4; x <= r.bayCx + R + 2.4; x += 0.1) {
    const p: Pose = { x, y, heading: 0 };
    if (blocked(p)) continue;
    // Swing in at full lock until square to the bay, then straight back until parked.
    const square = drive(p, -0.08, L, spec.wheelbase, 16, blocked, (q) => wrapDeg(q.heading) <= -89);
    const parked = (q: Pose) => inTarget(s, poseFromCanon(r.frame, q), spec);
    if (square && (parked(square) || drive(square, -0.08, 0, spec.wheelbase, 16, blocked, parked))) ok.push(x);
  }
  if (!ok.length) return null;
  // Widest contiguous run.
  let best: number[] = [];
  let run: number[] = [];
  for (const x of ok) {
    if (run.length && x - run[run.length - 1] > 0.15) run = [];
    run.push(x);
    if (run.length > best.length) best = [...run];
  }
  const lo = best[0];
  const hi = best[best.length - 1];
  return { x: (lo + hi) / 2, tol: Math.max(0.2, Math.min(0.6, (hi - lo) / 2)) };
}

function bayMoments(s: Scenario, r: Extract<Refs, { kind: 'bay' }>, spec: CarSpec): Moment[] {
  const R = spec.wheelbase / Math.tan(spec.maxRoadWheelAngleDeg * DEG);
  const mx = mirrorX(spec);
  const firstLine = r.bayCx + r.bayW / 2;
  const side = r.frame.mirror ? 'right' : 'left';
  let plannedY = NaN;
  let lineX = firstLine;
  const blocked = makeBlocked(s, spec, r.frame, fromCanon(r.frame, r.bayCx, 0), 16);
  // Plans for the line you're driving past on, cached to the nearest 10 cm.
  const plans = new Map<number, ReturnType<typeof planBay>>();
  const planFor = (y: number) => {
    const k = Math.round(y * 10);
    if (!plans.has(k)) plans.set(k, planBay(s, r, spec, k / 10, blocked));
    return plans.get(k)!;
  };

  const first: Moment = {
    cue: '',
    action: 'Stop. Full lock towards the bay, reverse',
    act: 'lock-near',
    still: true,
    metric: (c) => at(c, mx, 0)[0],
    ideal: r.bayCx + R + mx,
    tol: 0.45,
    dir: 1,
    unit: 'm',
    marker: () => ({ looks: [{ via: 'near-front', at: [lineX, 0.1, 0.02] }], seg: [lineX, 0, lineX, r.depth] }),
    // Re-plan for the line you're actually driving past on.
    replan: (c) => {
      if (Math.abs(c.y - plannedY) < 0.3) return;
      plannedY = c.y;
      const plan = planFor(c.y);
      // Fallback: the geometric ideal (pivot one turning radius past the bay centre).
      const pivot = plan?.x ?? r.bayCx + R;
      first.ideal = pivot + mx;
      first.tol = plan?.tol ?? 0.45;
      const k = Math.max(0, Math.round((first.ideal - firstLine) / r.bayW));
      lineX = firstLine + k * r.bayW;
      const off = first.ideal - lineX;
      const which = k === 0 ? 'the bay’s far line' : k === 1 ? 'the next line along' : `the ${ORD[k] ?? k + 'th'} line past the bay`;
      const nuance = off > 0.35 ? 'just passes ' : off < -0.35 ? 'is just short of ' : 'lines up with ';
      first.cue = `Your ${side} mirror ${nuance}${which}${plan ? '' : ' (tight: expect a shunt)'}`;
    },
  };
  return [
    first,
    {
      cue: 'Bay lines parallel with your car in both mirrors',
      action: 'Straighten the wheel',
      act: 'straighten',
      metric: (c) => -wrapDeg(c.heading),
      ideal: 90,
      tol: 6,
      dir: 1,
      unit: 'deg',
      // Reversing in, the car's near (left) side faces +x: each mirror shows one bay line.
      marker: () => ({
        looks: [
          { via: 'near-mirror', at: [r.bayCx + r.bayW / 2, r.depth * 0.75, 0.02] },
          { via: 'far-mirror', at: [r.bayCx - r.bayW / 2, r.depth * 0.75, 0.02] },
        ],
        seg: [r.bayCx - r.bayW / 2, 0, r.bayCx - r.bayW / 2, r.depth],
      }),
    },
    (() => {
      // Stop window: front bumper past the entrance line, back bumper short of the back of the bay.
      const len = spec.length + 2 * BEVEL;
      const maxFront = Math.max(0.1, r.depth - len - 0.05);
      return {
        cue: 'Front bumper inside the bay entrance',
        action: 'Stop',
        act: 'stop' as Act,
        metric: (c: Pose) => at(c, spec.wheelbase + spec.frontOverhang, 0)[1],
        ideal: maxFront / 2,
        tol: Math.max(0.15, maxFront / 2),
        dir: 1 as const,
        unit: 'm' as const,
        marker: () => ({ looks: [{ via: 'near-front' as View, at: [r.bayCx + r.bayW / 2, 0, 0.02] as [number, number, number] }], seg: [r.bayCx - r.bayW / 2, 0, r.bayCx + r.bayW / 2, 0] as [number, number, number, number] }),
      };
    })(),
  ];
}

// --- Coned box ---------------------------------------------------------------
/**
 * Side reference: the cones halfway along the box are level with the middle
 * of a car parked in it. Which part of *your* car that is depends on the car:
 * your shoulder in most, the door pillar behind you in a short city car, the
 * sliding door (seen in the mirror) in a van.
 */
export function planBox(r: Extract<Refs, { kind: 'box' }>, spec: CarSpec): { cue: string; via: View; partX: number; tol: number } {
  const c = cabin(spec);
  const mid = centreOffset(spec); // the car's middle, forward of the rear axle
  const eye = c.eye[0];
  // Name the visible part nearest the middle; judge against that part exactly.
  let part: string;
  let partX: number;
  let via: View = 'near-front';
  if (c.cargoFront !== undefined && mid < c.cargoFront) {
    part = 'your sliding-door seam, in the mirror';
    partX = c.cargoFront - 0.9; // matches the seam on the 3D model
    via = 'near-mirror';
  } else if (Math.abs(mid - eye) <= 0.2) {
    part = 'your shoulder';
    partX = eye;
  } else if (Math.abs(mid - c.bPillar) <= 0.2) {
    part = 'the door pillar just behind you';
    partX = c.bPillar;
  } else if (mid < c.bPillar) {
    part = 'your rear side window';
    partX = mid;
    via = 'near-rear';
  } else {
    part = 'the front of your door window';
    partX = mid;
  }
  // Room either way before the car pokes out of the box.
  const slack = r.hx - spec.length / 2 - Math.abs(partX - mid);
  return { cue: `The middle cones are level with ${part}`, via, partX, tol: Math.max(0.15, Math.min(0.6, slack * 0.8)) };
}

function boxMoments(r: Extract<Refs, { kind: 'box' }>, spec: CarSpec): Moment[] {
  const plan = planBox(r, spec);
  return [
    {
      cue: plan.cue,
      action: 'Stop',
      act: 'stop',
      metric: (c) => at(c, plan.partX, 0)[0],
      ideal: 0,
      tol: plan.tol,
      dir: r.dir,
      unit: 'm',
      marker: () => ({
        looks: [{ via: plan.via, at: [0, r.coneY, 0.45] }],
        seg: [0, r.coneY - 0.5, 0, -r.coneY + 0.5],
      }),
    },
  ];
}

// --- Controller --------------------------------------------------------------
const fmtErr = (v: number, unit: 'm' | 'deg') => (unit === 'm' ? (Math.abs(v) < 1 ? `${Math.round(Math.abs(v) * 100)} cm` : `${Math.abs(v).toFixed(1)} m`) : `${Math.round(Math.abs(v))}°`);

export class Coach {
  readonly group = new THREE.Group();
  readonly results: MomentResult[] = [];
  private moments: Moment[];
  private index = 0;
  private moved = 0;
  private wasMoving = false;
  private bar: THREE.Mesh;
  private barMat = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.95, depthWrite: false });
  private beamMat = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.9, depthWrite: false });
  private glowMat = new THREE.MeshBasicMaterial({ color: 0xd7ff3a, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  private beams: THREE.Mesh[] = [];
  private glows: THREE.Mesh[] = [];
  private dots: THREE.Mesh[] = [];
  private quads: ReturnType<typeof windowQuads>;
  private eye: [number, number, number];
  /** Called with (label, kind) when the player acts on a moment. */
  onVerdict: (text: string, kind: MomentResult['verdict']) => void = () => {};

  constructor(
    s: Scenario,
    private refs: Refs,
    private spec: CarSpec,
    readonly mode: CoachMode,
  ) {
    this.moments = refs.kind === 'parallel' ? parallelMoments(s, refs, spec) : refs.kind === 'bay' ? bayMoments(s, refs, spec) : boxMoments(refs, spec);
    this.moments[0].replan?.(toCanon(refs.frame, s.start));
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.08, 0.16), this.barMat);
    this.group.add(this.bar);
    this.quads = windowQuads(spec);
    this.eye = cabin(spec).eye;
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(beamGeo, this.beamMat);
      b.renderOrder = 3;
      this.beams.push(b);
    }
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Mesh(new THREE.BufferGeometry(), this.glowMat);
      g.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
      g.geometry.setIndex([0, 1, 2, 0, 2, 3]);
      g.frustumCulled = false;
      g.renderOrder = 3;
      this.glows.push(g);
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), this.barMat);
      this.dots.push(d);
    }
    this.group.add(...this.beams, ...this.glows, ...this.dots);
    this.group.visible = mode === 'guided';
  }

  get done(): boolean {
    return this.index >= this.moments.length;
  }

  /** Remaining moments count as missed when the attempt ends. */
  finish(): void {
    for (; this.index < this.moments.length; this.index++) {
      const m = this.moments[this.index];
      this.results.push({ cue: m.cue, action: m.action, verdict: 'missed', detail: 'not done' });
    }
  }

  update(dt: number, pose: Pose, wheelDeg: number, speed: number, throttle: number): CoachView | null {
    if (this.done) {
      this.group.visible = false;
      return null;
    }
    const f = this.refs.frame;
    const c = toCanon(f, pose);
    const wc = f.mirror ? -wheelDeg : wheelDeg;
    const lock = lockDeg(this.spec);
    const m = this.moments[this.index];
    m.replan?.(c);
    const value = m.metric(c);
    const err = (value - m.ideal) * m.dir; // < 0 early, > 0 late
    this.moved += Math.abs(speed) * dt;

    // Did the player act?
    let acted = false;
    switch (m.act) {
      case 'lock-near':
        acted = wc <= -0.9 * lock && (!m.still || speed <= 0); // the instruction is *full* lock
        break;
      case 'lock-far':
        acted = wc >= 0.9 * lock;
        break;
      case 'straighten':
        acted = Math.abs(wc) <= 0.2 * lock;
        break;
      case 'stop':
        acted = this.wasMoving && speed === 0 && throttle === 0 && this.moved > 0.3 && Math.abs(err) < 3 * m.tol;
        break;
    }
    this.wasMoving = speed !== 0;

    if (acted) this.resolve(m, err);
    else if (err > 4 * m.tol + (m.unit === 'm' ? 0.5 : 8)) this.resolve(m, err, true);
    if (this.done) {
      this.group.visible = false;
      return null;
    }

    // Show the *current* moment (it may have just advanced).
    const cur = this.moments[this.index];
    const cerr = (cur.metric(c) - cur.ideal) * cur.dir;
    // NOW fires in the heart of the window, so following it scores Perfect.
    const now = Math.abs(cerr) <= cur.tol * 0.35;
    const near = Math.max(0, 1 - Math.max(0, Math.abs(cerr) - cur.tol * 0.35) / (3 * cur.tol));
    if (this.mode === 'guided') this.drawMarkers(cur, c, pose, now);
    return { mode: this.mode, index: this.index, count: this.moments.length, cue: cur.cue, action: cur.action, near, now };
  }

  private resolve(m: Moment, err: number, missed = false): void {
    let verdict: MomentResult['verdict'];
    let detail: string;
    if (missed) {
      verdict = 'missed';
      detail = 'missed the moment';
    } else if (Math.abs(err) <= m.tol * 0.4) {
      verdict = 'perfect';
      detail = 'spot on';
    } else if (Math.abs(err) <= m.tol) {
      verdict = 'good';
      detail = `${fmtErr(err, m.unit)} ${err < 0 ? 'early' : 'late'}`;
    } else {
      verdict = err < 0 ? 'early' : 'late';
      detail = `${fmtErr(err, m.unit)} ${verdict}`;
    }
    this.results.push({ cue: m.cue, action: m.action, verdict, detail });
    if (this.mode !== 'debrief')
      this.onVerdict(verdict === 'perfect' ? 'Perfect!' : verdict === 'good' ? `Good, ${detail}` : verdict === 'missed' ? 'Missed that one' : detail[0].toUpperCase() + detail.slice(1), verdict);
    this.index++;
    this.moved = 0;
  }

  private drawMarkers(m: Moment, c: Pose, pose: Pose, now: boolean): void {
    const f = this.refs.frame;
    const mk = m.marker(c);
    const col = now ? 0x2fd39a : 0xd7ff3a;
    for (const mat of [this.barMat, this.beamMat, this.glowMat]) mat.color.setHex(col);
    this.group.visible = true;

    // Car-local (x fwd, y up, z right) -> three world.
    const ch = Math.cos(pose.heading);
    const sh = Math.sin(pose.heading);
    const local = ([x, y, z]: [number, number, number]) =>
      new THREE.Vector3(pose.x + ch * x + sh * z, y, -(pose.y + sh * x - ch * z));
    const world = ([x, y, h]: [number, number, number]) => {
      const [wx, wy] = fromCanon(f, x, y);
      return new THREE.Vector3(wx, h, -wy);
    };
    // "Near" is the canonical left; in a mirrored layout that's the car's right.
    const near = f.mirror ? 'right' : 'left';
    const far = f.mirror ? 'left' : 'right';
    const windowFor = (v: View): WindowId => {
      switch (v) {
        case 'near-front':
          return `front-${near}`;
        case 'near-rear':
          return this.quads[`rear-${near}`] ? `rear-${near}` : `front-${near}`;
        case 'near-mirror':
          return `mirror-${near}`;
        case 'far-mirror':
          return `mirror-${far}`;
        default:
          return v;
      }
    };

    const eye = local(this.eye);
    let beam = 0;
    const setBeam = (a: THREE.Vector3, b: THREE.Vector3) => {
      const mesh = this.beams[beam++];
      const len = a.distanceTo(b);
      mesh.visible = true;
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      mesh.scale.set(0.035, len, 0.035);
    };
    const looks = mk.looks ?? [];
    looks.forEach((look, i) => {
      const id = windowFor(look.via);
      const quad = this.quads[id];
      const target = world(look.at);
      const glow = this.glows[i];
      glow.visible = !!quad;
      if (quad) {
        const pos = glow.geometry.getAttribute('position') as THREE.BufferAttribute;
        quad.forEach((p, k) => {
          const v = local(p);
          pos.setXYZ(k, v.x, v.y, v.z);
        });
        pos.needsUpdate = true;
        glow.geometry.computeBoundingSphere();
      }
      if (id.startsWith('mirror') && quad) {
        // Eye -> mirror glass -> reflected out to the feature.
        const mid = local([(quad[0][0] + quad[2][0]) / 2, (quad[0][1] + quad[2][1]) / 2, (quad[0][2] + quad[2][2]) / 2]);
        setBeam(eye, mid);
        setBeam(mid, target);
      } else setBeam(eye, target);
      const dot = this.dots[i];
      dot.visible = true;
      dot.position.copy(target);
      dot.scale.setScalar(now ? 1.3 + 0.25 * Math.sin(performance.now() / 90) : 1);
    });
    for (let i = beam; i < this.beams.length; i++) this.beams[i].visible = false;
    for (let i = looks.length; i < this.glows.length; i++) {
      this.glows[i].visible = false;
      this.dots[i].visible = false;
    }

    this.bar.visible = !!mk.seg;
    if (mk.seg) {
      const [a, b] = [fromCanon(f, mk.seg[0], mk.seg[1]), fromCanon(f, mk.seg[2], mk.seg[3])];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.bar.scale.set(Math.max(0.2, len), 1, 1);
      this.bar.position.set((a[0] + b[0]) / 2, 0.06, -(a[1] + b[1]) / 2);
      this.bar.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
  }
}

export function makeCoach(s: Scenario, spec: CarSpec, mode: CoachMode): Coach | null {
  if (!s.refs || !s.target) return null;
  return new Coach(s, s.refs, spec, mode);
}

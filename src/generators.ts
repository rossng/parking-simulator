import { CarSpec, rearOverhang } from './config';
import { Builder, IDENTITY_FRAME, Rng, Scenario, lerp, pick, randomParkedSpec, range, targetForPose, transformScenario } from './scenario';

/**
 * Scenario generators. Each takes a seeded RNG, a difficulty in [0, 1] and
 * the player's vehicle (so bays and gaps scale with the car being driven).
 * Difficulty tightens tolerances and gaps and adds clutter. Layouts are
 * authored with the player heading east (+x) and the UK convention of
 * parking on the left kerb; `orient` can then rotate or mirror them.
 */
export type Generator = (rng: Rng, d: number, car: CarSpec) => Scenario;

const DEG = Math.PI / 180;

/** Randomly rotate (and, if allowed, mirror) a layout for variety. */
export function orient(gen: Generator, opts: { rotate?: boolean; mirror?: boolean } = {}): Generator {
  return (rng, d, car) => {
    const s = gen(rng, d, car);
    const rot = opts.rotate ? pick(rng, [0, Math.PI / 2, Math.PI, -Math.PI / 2]) + range(rng, -0.2, 0.2) : 0;
    const mirror = !!opts.mirror && rng() < 0.5;
    return rot || mirror ? transformScenario(s, rot, mirror) : s;
  };
}

function openArea(b: Builder, cx = 0, cy = 0, sx = 70, sy = 50): void {
  b.asphalt(cx, cy, sx, sy);
  // A few faint bay-style lines around the edge so motion is visible.
  for (let x = cx - sx / 2 + 4; x < cx + sx / 2 - 2; x += 6) {
    b.line(x, cy + sy / 2 - 1, x, cy + sy / 2 - 4, 0.08);
    b.line(x, cy - sy / 2 + 1, x, cy - sy / 2 + 4, 0.08);
  }
}

/** Drive (dir = 1) or reverse (dir = -1) into a coned box. */
export function boxDrive(dir: 1 | -1): Generator {
  return (rng, d, car) => {
    const b = new Builder(rng);
    openArea(b);
    const dist = range(rng, 9, 13);
    const off = (rng() * 2 - 1) * lerp(0.4, 2.5, d);
    const h = (rng() * 2 - 1) * lerp(0, 20, d) * DEG;
    const target = targetForPose({ x: dir * dist, y: off, heading: h }, car, lerp(0.8, 0.35, d), lerp(0.55, 0.3, d), lerp(12, 6, d));
    b.coneBox(target.box, Builder.CONE_MARGIN, true);
    const t = target.box;
    return {
      ...b.build({ x: 0, y: 0, heading: 0 }, 1, target),
      // UK cars: the driver sits on the right, so mirror to make that the near side.
      refs: { kind: 'box', frame: { x: t.cx, y: t.cy, heading: t.angle, mirror: true }, hx: t.hx, coneY: t.hy + Builder.CONE_MARGIN, dir },
    };
  };
}

/** Move sideways into a box parallel to the start, forwards or in reverse. */
export function sidestep(dir: 1 | -1): Generator {
  return (rng, d, car) => {
    const b = new Builder(rng);
    openArea(b);
    const side = rng() < 0.5 ? 1 : -1;
    const dist = range(rng, 10, 13) - 2 * d;
    const lateral = side * range(rng, 2.4, 3.4);
    const target = targetForPose({ x: dir * dist, y: lateral, heading: 0 }, car, lerp(0.7, 0.3, d), lerp(0.45, 0.25, d), lerp(8, 4, d));
    b.coneBox(target.box);
    if (d > 0.4) {
      // A row of cones on the far side limits how wide you can swing.
      const fy = lateral + side * (car.width / 2 + 1.6);
      for (let x = -2; x <= dist + 4; x += 2.5) b.cone(dir * x, fy);
    }
    return b.build({ x: 0, y: 0, heading: 0 }, 1, target);
  };
}

/** Turn to face the other way on a road too narrow for a U-turn. */
export const turnInRoad: Generator = (rng, d, car) => {
  const b = new Builder(rng);
  const roadW = lerp(9.5, 6.4, d) + range(rng, -0.3, 0.3);
  const len = 90;
  const pave = 2.2;
  b.asphalt(0, roadW / 2, len, roadW);
  b.kerb(0, roadW + pave / 2, len, pave);
  b.kerb(0, -pave / 2, len, pave);
  b.wall(0, roadW + pave + 0.2, len, 0.4, 1.2, 0x8fd0c4);
  b.wall(0, -pave - 0.2, len, 0.4, 1.2, 0x8fd0c4);
  for (let x = -len / 2; x < len / 2; x += 6) b.line(x, roadW / 2, x + 3, roadW / 2, 0.12);
  // Parked cars away from the turning area make the street feel real.
  const clutter = Math.round(lerp(1, 5, d));
  for (let i = 0; i < clutter; i++) {
    const spec = randomParkedSpec(rng, false);
    const north = rng() < 0.5;
    const x = (rng() < 0.5 ? -1 : 1) * range(rng, 13, 38);
    b.car(x, north ? roadW - spec.width / 2 - 0.2 : spec.width / 2 + 0.2, north ? 0 : Math.PI, spec);
  }
  // UK: drive on the left, so eastbound uses the north lane.
  const start = { x: -6, y: roadW - car.width / 2 - range(rng, 0.7, 1.1), heading: 0 };
  const target = {
    box: { cx: 0, cy: roadW / 4, hx: 9, hy: roadW / 4 + 0.15, angle: 0 },
    heading: Math.PI,
    headingTol: lerp(14, 8, d) * DEG,
  };
  return b.build(start, 3, target);
};

/** Perpendicular bay parking in a row of bays, forwards or in reverse. */
export function bay(reverse: boolean): Generator {
  return (rng, d, car) => {
    const b = new Builder(rng);
    const bayW = Math.max(car.width + lerp(0.9, 0.5, d), car.width + 0.45);
    const bayD = Math.max(4.8, car.length + 0.6);
    const aisle = lerp(7.5, 5.8, d) + range(rng, -0.2, 0.2);
    const n = 9;
    const k = 4;
    const x0 = -(k + 0.5) * bayW;
    const width = n * bayW + 20;

    b.asphalt(0, (bayD - aisle - bayD) / 2, width, 2 * bayD + aisle + 2);
    b.wall(0, bayD + 0.5, width, 0.4, 1);
    for (let i = 0; i <= n; i++) b.line(x0 + i * bayW, 0.1, x0 + i * bayW, bayD);
    b.line(x0 - 8, -aisle - 0.05, x0 + n * bayW + 8, -aisle - 0.05, 0.1, 'yellow');

    const fillP = d < 0.15 ? 0 : lerp(0.5, 0.95, d);
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const near = Math.abs(i - k) === 1;
      if (rng() > (near ? fillP : 0.7)) continue;
      const spec = randomParkedSpec(rng, bayW > 2.4);
      const jitter = range(rng, -1, 1) * Math.max(0, (bayW - spec.width) / 2 - 0.05) * lerp(0.3, 0.9, d);
      const nose = rng() < 0.6 ? Math.PI / 2 : -Math.PI / 2;
      b.car(x0 + (i + 0.5) * bayW + jitter, bayD - spec.length / 2 - range(rng, 0.15, 0.5), nose + range(rng, -1, 1) * lerp(0.01, 0.05, d), spec);
    }
    // Opposite row on harder levels: limits the swing.
    if (d > 0.4) {
      for (let i = -1; i <= n; i++) {
        if (rng() < 0.3) continue;
        const spec = randomParkedSpec(rng);
        b.car(x0 + (i + 0.5) * bayW + range(rng, -0.2, 0.2), -aisle - spec.length / 2 - 0.3, rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2, spec);
      }
    } else {
      for (let i = 0; i < 6; i++) b.bollard(x0 + i * 4.5, -aisle - 1.2);
    }

    const target = {
      box: { cx: x0 + (k + 0.5) * bayW, cy: (bayD - 0.4) / 2, hx: (bayD + 0.4) / 2, hy: bayW / 2 + 0.02, angle: Math.PI / 2 },
      heading: reverse ? -Math.PI / 2 : Math.PI / 2,
      headingTol: lerp(9, 5, d) * DEG,
    };
    b.line(target.box.cx - bayW / 2 + 0.15, 0.25, target.box.cx + bayW / 2 - 0.15, 0.25, 0.12, 'yellow');
    const start = {
      x: target.box.cx - range(rng, 11, 15) + (reverse ? 0 : -2),
      y: -aisle / 2 + range(rng, -0.4, 0.3),
      heading: 0,
    };
    const sc = b.build(start, reverse ? 2 : 1, target);
    if (reverse) sc.refs = { kind: 'bay', frame: IDENTITY_FRAME, bayCx: target.box.cx, bayW, depth: bayD };
    return sc;
  };
}

/** Parallel park between two cars on the left kerb. */
export function parallel(fromBehind: boolean): Generator {
  return (rng, d, car) => {
    const b = new Builder(rng);
    const roadW = 8;
    const len = 110;
    const pave = 2.4;
    b.asphalt(0, -roadW / 2, len, roadW);
    b.kerb(0, pave / 2, len, pave);
    b.wall(0, pave + 0.2, len, 0.4, 1.1, 0x8fd0c4);
    b.kerb(0, -roadW - pave / 2, len, pave);
    b.wall(0, -roadW - pave - 0.2, len, 0.4, 1.1, 0x8fd0c4);
    for (let x = -len / 2; x < len / 2; x += 6) b.line(x, -roadW / 2, x + 3, -roadW / 2, 0.12);

    const gap = car.length + lerp(3.0, 1.15, d) + range(rng, 0, 0.5);
    const kerbGap = () => range(rng, 0.12, lerp(0.25, 0.45, d));
    // Front car (ahead of the gap) and rear car (behind it).
    const front = randomParkedSpec(rng);
    const frontY = -(front.width / 2 + kerbGap());
    b.car(gap / 2 + front.length / 2, frontY, range(rng, -1, 1) * lerp(0, 0.04, d), front);
    const rear = randomParkedSpec(rng);
    b.car(-gap / 2 - rear.length / 2, -(rear.width / 2 + kerbGap()), range(rng, -1, 1) * lerp(0, 0.04, d), rear);
    // More cars along the kerb in both directions.
    let x = gap / 2 + front.length;
    for (let i = 0; i < 4; i++) {
      const s = randomParkedSpec(rng);
      x += range(rng, 1.0, 2.5);
      if (rng() < 0.8) b.car(x + s.length / 2, -(s.width / 2 + kerbGap()), 0, s);
      x += s.length;
    }
    x = -gap / 2 - rear.length;
    for (let i = 0; i < 5; i++) {
      const s = randomParkedSpec(rng);
      x -= range(rng, 1.0, 2.5);
      if (rng() < 0.8) b.car(x - s.length / 2, -(s.width / 2 + kerbGap()), 0, s);
      x -= s.length;
    }
    // Cars on the far side of the road narrow the space to manoeuvre.
    if (d > 0.5) {
      let fx = range(rng, -25, -15);
      while (fx < 30) {
        const s = randomParkedSpec(rng);
        if (rng() < 0.7) b.car(fx + s.length / 2, -roadW + s.width / 2 + 0.2, Math.PI, s);
        fx += s.length + range(rng, 1.5, 6);
      }
    }

    const target = {
      box: { cx: 0, cy: -(car.width + 0.55 - 0.15) / 2, hx: gap / 2 - 0.12, hy: (car.width + 0.7) / 2, angle: 0 },
      heading: 0,
      headingTol: lerp(7, 4, d) * DEG,
    };
    const laneY = frontY - front.width / 2 - range(rng, 0.8, 1.1) - car.width / 2;
    const start = fromBehind
      ? { x: -gap / 2 - range(rng, 14, 18), y: -roadW / 2 + range(rng, -0.1, 0.3), heading: 0 }
      : { x: gap / 2 + rearOverhang(car) + range(rng, -0.2, 0.3), y: laneY, heading: 0 };
    const sc = b.build(start, fromBehind ? 3 : 2, target);
    sc.refs = {
      kind: 'parallel',
      frame: IDENTITY_FRAME,
      leadRearX: gap / 2,
      leadInnerY: frontY + front.width / 2,
      leadOuterY: frontY - front.width / 2,
      laneY,
      fromBehind,
    };
    return sc;
  };
}

/** Free-drive car park, no target. */
export const carPark: Generator = (rng, _d, car) => {
  const b = new Builder(rng);
  const minX = -30;
  const maxX = 30;
  const maxY = 20;
  const kerbY = -18;
  b.asphalt(0, 0, 60, 40);
  b.wall(0, maxY + 0.25, 61, 0.5, 0.9);
  b.wall(minX - 0.25, 0, 0.5, 40, 0.9);
  b.wall(maxX + 0.25, 0, 0.5, 40, 0.9);
  b.kerb(0, (kerbY - 20) / 2, 60, 2);
  b.wall(0, -20.25, 61, 0.5, 0.9);

  const bayW = 2.5;
  const bayD = 5;
  for (let i = 0; i <= 22; i++) {
    const x = -27.5 + i * bayW;
    b.line(x, maxY, x, maxY - bayD);
    if (i < 22 && rng() < 0.6) b.car(x + bayW / 2, maxY - bayD / 2 - 0.1, rng() < 0.6 ? Math.PI / 2 : -Math.PI / 2, randomParkedSpec(rng, false));
  }
  const midY = 4;
  b.line(-20, midY, 20, midY);
  for (let i = 0; i <= 16; i++) {
    const x = -20 + i * bayW;
    b.line(x, midY - bayD, x, midY + bayD);
    if (i < 16) {
      if (rng() < 0.6) b.car(x + bayW / 2, midY + bayD / 2 + 0.15, rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2, randomParkedSpec(rng, false));
      if (rng() < 0.6) b.car(x + bayW / 2, midY - bayD / 2 - 0.15, rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2, randomParkedSpec(rng, false));
    }
  }
  for (const x of [-20.6, 20.6]) for (const y of [midY - 3, midY + 3]) b.bollard(x, y);
  // Parallel spaces along the kerb.
  b.line(-27, kerbY + 2.1, 27, kerbY + 2.1);
  for (let i = 0; i <= 9; i++) {
    const x = -27 + i * 6;
    b.line(x, kerbY, x, kerbY + 2.1);
    if (i < 9 && rng() < 0.65) {
      const s = randomParkedSpec(rng, false);
      b.car(x + 3 + range(rng, -0.4, 0.4), kerbY + s.width / 2 + 0.15, 0, s);
    }
  }
  // A cone slalom in the open area, for fun.
  for (let i = 0; i < 6; i++) b.cone(6 + i * 3.2, -11 + (i % 2 ? 0.4 : -0.4));
  return b.build({ x: -car.length, y: -11, heading: 0 }, 0);
};

/** Tutorial: open area with a stop box far ahead. */
export const tutorialArea: Generator = (rng, _d, car) => {
  const b = new Builder(rng);
  openArea(b, 10, 0, 80, 50);
  const target = targetForPose({ x: 18, y: 0, heading: 0 }, car, 1.0, 0.7, 15);
  b.coneBox(target.box);
  return b.build({ x: 0, y: 0, heading: 0 }, 0, target);
};

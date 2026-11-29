import { CAR_PRESETS, CarSpec, DEG, centreOffset, rearOverhang } from './config';
import { Pose, advance } from './vehicle';

/**
 * Animated manoeuvre demos. Each demo is a script of (steering-wheel angle,
 * signed distance) steps run through the same kinematic model as the game,
 * so the animation is physically exact. The scenery is laid out around the
 * poses the script actually reaches, so the car always ends in the target.
 */
export type DemoId = 'box-fwd' | 'box-rev' | 'sidestep-fwd' | 'sidestep-rev' | 'turn' | 'bay-fwd' | 'bay-rev' | 'parallel';

interface Step {
  /** Steering-wheel angle, degrees, + = right. */
  wheel: number;
  /** Signed distance along the path, metres (negative = reverse). */
  dist: number;
  say: string;
}

type Prop =
  | { kind: 'car'; cx: number; cy: number; angle: number; len: number; wid: number }
  | { kind: 'pave'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; dashed?: boolean }
  | { kind: 'cone'; x: number; y: number; ref?: boolean };

interface DemoDef {
  steps: Step[];
  /** Scenery placed relative to the pose at the end of each step (ends[0] = start). */
  layout: (ends: Pose[], spec: CarSpec) => Prop[];
}

const SPEC = CAR_PRESETS[0]; // demos always use the hatchback
const LOCK = SPEC.steeringRatio * SPEC.maxRoadWheelAngleDeg;

/** Arc length needed to turn `deg` degrees with the wheel at `wheel` degrees. */
function arc(wheel: number, deg: number): number {
  const delta = (Math.abs(wheel) / SPEC.steeringRatio) * DEG;
  return (SPEC.wheelbase / Math.tan(delta)) * deg * DEG;
}

const bodyCentre = (p: Pose, spec: CarSpec) => {
  const c = centreOffset(spec);
  return { cx: p.x + Math.cos(p.heading) * c, cy: p.y + Math.sin(p.heading) * c };
};

/** A row of perpendicular bays around the final pose, with some neighbours parked. */
/** The coned box round the final pose: corners plus the reference cones halfway along. */
function conesAround(end: Pose, spec: CarSpec): Prop[] {
  const c = bodyCentre(end, spec);
  const hx = spec.length / 2 + 0.75;
  const hy = spec.width / 2 + 0.65;
  const ch = Math.cos(end.heading);
  const sh = Math.sin(end.heading);
  const out: Prop[] = [];
  for (const u of [-1, 0, 1])
    for (const v of [-1, 1]) out.push({ kind: 'cone', x: c.cx + ch * u * hx - sh * v * hy, y: c.cy + sh * u * hx + ch * v * hy, ref: u === 0 });
  return out;
}

function baysAround(end: Pose, spec: CarSpec): Prop[] {
  const { cx, cy } = bodyCentre(end, spec);
  const props: Prop[] = [];
  const w = 2.6;
  const depth = 5;
  // Bays open towards -y (the aisle); the final car sits centred in one.
  const front = cy - depth / 2;
  for (let i = -3; i <= 3; i++) props.push({ kind: 'line', x1: cx + (i + 0.5) * w, y1: front, x2: cx + (i + 0.5) * w, y2: front + depth });
  for (const i of [-2, -1, 2, 3]) props.push({ kind: 'car', cx: cx + i * w, cy: cy + 0.2, angle: i % 2 ? Math.PI / 2 : -Math.PI / 2, len: 4.3, wid: 1.8 });
  props.push({ kind: 'pave', x0: cx - 9, y0: front + depth + 0.3, x1: cx + 9, y1: front + depth + 1.2 });
  return props;
}

const DEMOS: Record<DemoId, DemoDef> = {
  'box-fwd': {
    steps: [
      { wheel: 0, dist: 1.5, say: 'Drive forward' },
      { wheel: -180, dist: 3.2, say: 'Half a turn left' },
      { wheel: 180, dist: 3.2, say: 'Half a turn right' },
      { wheel: 0, dist: 2, say: 'Straighten, stop with the middle cones beside you' },
    ],
    layout: (ends, spec) => conesAround(ends[ends.length - 1], spec),
  },
  'box-rev': {
    steps: [
      { wheel: 0, dist: -1.5, say: 'Reverse' },
      { wheel: 180, dist: -3.2, say: 'Steer right: the back goes right' },
      { wheel: -180, dist: -3.2, say: 'Half a turn back the other way' },
      { wheel: 0, dist: -2, say: 'Straighten, stop with the middle cones beside you' },
    ],
    layout: (ends, spec) => conesAround(ends[ends.length - 1], spec),
  },
  'sidestep-fwd': {
    steps: [
      { wheel: 0, dist: 1, say: 'Drive forward' },
      { wheel: -360, dist: arc(360, 38), say: 'One turn left' },
      { wheel: 360, dist: arc(360, 38), say: 'The same amount right' },
      { wheel: 0, dist: 1.5, say: 'Centre: straight again' },
    ],
    layout: () => [],
  },
  'sidestep-rev': {
    steps: [
      { wheel: 0, dist: -1, say: 'Reverse' },
      { wheel: -360, dist: -arc(360, 38), say: 'One turn left' },
      { wheel: 360, dist: -arc(360, 38), say: 'The same amount right' },
      { wheel: 0, dist: -1.5, say: 'Centre: straight again' },
    ],
    layout: () => [],
  },
  turn: {
    steps: [
      { wheel: LOCK, dist: arc(LOCK, 48), say: 'Full lock right, creep forward' },
      { wheel: -LOCK, dist: -arc(LOCK, 40), say: 'Stop. Full lock left, reverse' },
      { wheel: LOCK, dist: arc(LOCK, 92), say: 'Full lock right, forward' },
      { wheel: 0, dist: 1.5, say: 'Straighten up' },
    ],
    layout: (ends) => {
      const s = ends[0];
      // A 6.5 m road: too narrow to U-turn, wheels stay 20 cm+ off both kerbs.
      const top = s.y + 1.5;
      const bottom = top - 6.5;
      return [
        { kind: 'pave', x0: s.x - 14, y0: top, x1: s.x + 18, y1: top + 1.5 },
        { kind: 'pave', x0: s.x - 14, y0: bottom - 1.5, x1: s.x + 18, y1: bottom },
        { kind: 'line', x1: s.x - 14, y1: (top + bottom) / 2, x2: s.x + 18, y2: (top + bottom) / 2, dashed: true },
      ];
    },
  },
  'bay-fwd': {
    steps: [
      { wheel: 180, dist: 2, say: 'Swing out a little' },
      { wheel: -LOCK, dist: arc(LOCK, 90 + (2 / arc(180, 1))), say: 'Full lock into the bay' },
      { wheel: 0, dist: 1.6, say: 'Straighten and stop' },
    ],
    layout: (ends, spec) => baysAround(ends[ends.length - 1], spec),
  },
  'bay-rev': {
    steps: [
      { wheel: 0, dist: 5.5, say: 'Drive past: mirror to the 2nd line' },
      { wheel: -LOCK, dist: -arc(LOCK, 90), say: 'Stop. Full lock towards it, reverse' },
      { wheel: 0, dist: -1.8, say: 'Lines parallel: straighten, back in' },
    ],
    layout: (ends, spec) => baysAround(ends[ends.length - 1], spec),
  },
  parallel: {
    steps: [
      { wheel: 0, dist: -1.6, say: 'Reverse: its back bumper level with your back wheel' },
      { wheel: -LOCK, dist: -arc(LOCK, 38), say: 'Full lock towards the kerb' },
      { wheel: 0, dist: -1.0, say: 'At about 40°, straighten' },
      { wheel: LOCK, dist: -arc(LOCK, 38), say: 'Front corner clear: full lock away' },
    ],
    layout: (ends, spec) => {
      const s = ends[0];
      const e = ends[ends.length - 1];
      const kerb = e.y + spec.width / 2 + 0.25;
      const startRear = s.x - rearOverhang(spec);
      const endRear = e.x - rearOverhang(spec);
      return [
        { kind: 'pave', x0: endRear - 12, y0: kerb, x1: startRear + 12, y1: kerb + 1.6 },
        { kind: 'car', cx: startRear + 2.15, cy: kerb - 1.15, angle: 0, len: 4.3, wid: 1.8 },
        { kind: 'car', cx: endRear - 0.9 - 2.15, cy: kerb - 1.1, angle: 0, len: 4.3, wid: 1.8 },
      ];
    },
  },
};

// --- Timeline -----------------------------------------------------------------
interface Segment {
  step: number;
  t0: number;
  t1: number;
  /** Steering phase (car still) or driving phase. */
  kind: 'steer' | 'drive' | 'hold';
  wheelFrom: number;
  wheelTo: number;
  from: Pose;
  dist: number;
}

const STEER_RATE = 420; // deg/s
const SPEED = 2.4; // m/s
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function build(def: DemoDef) {
  const start: Pose = { x: 0, y: 0, heading: 0 };
  const segs: Segment[] = [];
  const ends: Pose[] = [start];
  let t = 0.6;
  let wheel = 0;
  let pose = start;
  def.steps.forEach((s, i) => {
    if (s.wheel !== wheel) {
      const d = Math.max(0.35, Math.abs(s.wheel - wheel) / STEER_RATE);
      segs.push({ step: i, t0: t, t1: t + d, kind: 'steer', wheelFrom: wheel, wheelTo: s.wheel, from: pose, dist: 0 });
      t += d;
      wheel = s.wheel;
    }
    const d = Math.max(0.5, Math.abs(s.dist) / SPEED);
    segs.push({ step: i, t0: t, t1: t + d, kind: 'drive', wheelFrom: wheel, wheelTo: wheel, from: pose, dist: s.dist });
    t += d + 0.25;
    pose = advance(pose, s.dist, (-wheel / SPEC.steeringRatio) * DEG, SPEC.wheelbase);
    ends.push(pose);
  });
  segs.push({ step: def.steps.length - 1, t0: t, t1: t + 1.8, kind: 'hold', wheelFrom: wheel, wheelTo: wheel, from: pose, dist: 0 });
  return { segs, ends, duration: t + 1.8, props: def.layout(ends, SPEC) };
}

// --- Player -----------------------------------------------------------------
const C = {
  asphalt: '#50566a',
  pave: '#e8e1d4',
  line: 'rgba(255,255,255,0.75)',
  parked: '#c9d3dc',
  parkedRoof: '#3a3f52',
  me: '#ff6b4a',
  glass: '#26375e',
  lime: '#d7ff3a',
  ink: '#14162b',
  coral: '#ff6b4a',
};

/** Plays a demo on a canvas, looping, while it is attached to the document. */
export class DemoPlayer {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private caption: HTMLDivElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private observer: IntersectionObserver;
  private t0 = performance.now();
  private data: ReturnType<typeof build>;
  private bounds = { x0: 0, y0: 0, x1: 1, y1: 1 };

  constructor(id: DemoId, private steps = DEMOS[id].steps) {
    this.data = build(DEMOS[id]);
    this.el = document.createElement('div');
    this.el.className = 'demo';
    this.canvas = document.createElement('canvas');
    this.caption = document.createElement('div');
    this.caption.className = 'demo-cap';
    this.el.append(this.canvas, this.caption);
    this.ctx = this.canvas.getContext('2d')!;
    this.computeBounds();
    // Only animate while actually on screen (hidden panels cost nothing).
    this.observer = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(this.raf);
      if (e.isIntersecting) this.raf = requestAnimationFrame(this.frame);
    });
    this.observer.observe(this.el);
  }

  stop(): void {
    this.observer.disconnect();
    cancelAnimationFrame(this.raf);
  }

  private computeBounds(): void {
    const xs: number[] = [];
    const ys: number[] = [];
    // Path (sampled) plus the car outline extent.
    for (const s of this.data.segs) {
      if (s.kind !== 'drive') continue;
      for (let k = 0; k <= 10; k++) {
        const p = advance(s.from, (s.dist * k) / 10, (-s.wheelFrom / SPEC.steeringRatio) * DEG, SPEC.wheelbase);
        const { cx, cy } = bodyCentre(p, SPEC);
        xs.push(-cy - 2.6, -cy + 2.6);
        ys.push(cx - 2.6, cx + 2.6);
      }
    }
    for (const p of this.data.props) {
      if (p.kind === 'car') {
        xs.push(-p.cy - 1.2, -p.cy + 1.2);
        ys.push(p.cx);
      }
    }
    this.bounds = { x0: Math.min(...xs) - 0.8, x1: Math.max(...xs) + 0.8, y0: Math.min(...ys) - 0.8, y1: Math.max(...ys) + 0.8 };
  }

  private frame = (now: number): void => {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const t = ((now - this.t0) / 1000) % this.data.duration;
    this.draw(t, w, h, dpr);
    this.raf = requestAnimationFrame(this.frame);
  };

  private state(t: number): { pose: Pose; wheel: number; step: number; reversing: boolean } {
    const segs = this.data.segs;
    let seg = segs[0];
    for (const s of segs) if (t >= s.t0) seg = s;
    if (t < segs[0].t0) return { pose: segs[0].from, wheel: 0, step: 0, reversing: this.steps[0].dist < 0 };
    const u = Math.min(1, Math.max(0, (t - seg.t0) / (seg.t1 - seg.t0)));
    const reversing = this.steps[seg.step].dist < 0;
    if (seg.kind === 'steer') return { pose: seg.from, wheel: seg.wheelFrom + (seg.wheelTo - seg.wheelFrom) * ease(u), step: seg.step, reversing };
    if (seg.kind === 'hold') return { pose: seg.from, wheel: seg.wheelTo, step: seg.step, reversing };
    const p = advance(seg.from, seg.dist * ease(u), (-seg.wheelFrom / SPEC.steeringRatio) * DEG, SPEC.wheelbase);
    return { pose: p, wheel: seg.wheelFrom, step: seg.step, reversing };
  }

  private draw(t: number, w: number, h: number, dpr: number): void {
    const ctx = this.ctx;
    const b = this.bounds;
    const scale = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0));
    const ox = (w - (b.x1 - b.x0) * scale) / 2;
    const oy = (h - (b.y1 - b.y0) * scale) / 2;
    // World (x east, y north) is turned so the start heading points up,
    // matching the game's heading-up camera: screen-x = -y, screen-up = x.
    const SX = (sx: number) => ox + (sx - b.x0) * scale;
    const SY = (sy: number) => oy + (b.y1 - sy) * scale;
    const X = (_x: number, y: number) => SX(-y);
    const Y = (x: number, _y: number) => SY(x);
    const UP = Math.PI / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.asphalt;
    ctx.fillRect(0, 0, w, h);

    for (const p of this.data.props) {
      if (p.kind === 'pave') {
        ctx.fillStyle = C.pave;
        ctx.fillRect(SX(-p.y1), SY(p.x1), (p.y1 - p.y0) * scale, (p.x1 - p.x0) * scale);
      } else if (p.kind === 'line') {
        ctx.strokeStyle = C.line;
        ctx.lineWidth = Math.max(1, 0.1 * scale);
        ctx.setLineDash(p.dashed ? [3 * scale * 0.3, 3 * scale * 0.3] : []);
        ctx.beginPath();
        ctx.moveTo(X(p.x1, p.y1), Y(p.x1, p.y1));
        ctx.lineTo(X(p.x2, p.y2), Y(p.x2, p.y2));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const p of this.data.props)
      if (p.kind === 'cone') {
        ctx.fillStyle = C.coral;
        ctx.beginPath();
        ctx.arc(X(p.x, p.y), Y(p.x, p.y), Math.max(2.5, 0.22 * scale), 0, Math.PI * 2);
        ctx.fill();
        if (p.ref) {
          ctx.strokeStyle = C.lime;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(X(p.x, p.y), Y(p.x, p.y), Math.max(5, 0.45 * scale), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    for (const p of this.data.props) if (p.kind === 'car') this.drawCar(X(p.cx, p.cy), Y(p.cx, p.cy), p.angle + UP, p.len * scale, p.wid * scale, C.parked, C.parkedRoof, 0, 0);

    // Target where the script ends.
    const end = this.data.ends[this.data.ends.length - 1];
    const ec = bodyCentre(end, SPEC);
    ctx.save();
    ctx.translate(X(ec.cx, ec.cy), Y(ec.cx, ec.cy));
    ctx.rotate(-(end.heading + UP));
    ctx.strokeStyle = C.lime;
    ctx.fillStyle = 'rgba(215,255,58,0.16)';
    ctx.lineWidth = 2;
    const tw = (SPEC.length + 0.8) * scale;
    const th = (SPEC.width + 0.6) * scale;
    ctx.beginPath();
    ctx.roundRect(-tw / 2, -th / 2, tw, th, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const st = this.state(t);

    // Trail of the path so far.
    ctx.strokeStyle = 'rgba(215,255,58,0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    let first = true;
    for (const s of this.data.segs) {
      if (s.kind !== 'drive' || s.t0 > t) continue;
      const u = Math.min(1, (t - s.t0) / (s.t1 - s.t0));
      const n = 16;
      for (let k = 0; k <= n; k++) {
        const p = advance(s.from, s.dist * ease((u * k) / n), (-s.wheelFrom / SPEC.steeringRatio) * DEG, SPEC.wheelbase);
        const c = bodyCentre(p, SPEC);
        if (first) ctx.moveTo(X(c.cx, c.cy), Y(c.cx, c.cy));
        else ctx.lineTo(X(c.cx, c.cy), Y(c.cx, c.cy));
        first = false;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // The car, with its front wheels at the real angle.
    const c = bodyCentre(st.pose, SPEC);
    const steer = (-st.wheel / SPEC.steeringRatio) * DEG;
    this.drawCar(X(c.cx, c.cy), Y(c.cx, c.cy), st.pose.heading + UP, SPEC.length * scale, SPEC.width * scale, C.me, C.glass, steer, scale, st.reversing);

    // Steering wheel + gear badge, bottom-left.
    this.drawWheel(30, h - 30, 20, st.wheel, st.reversing);

    const total = this.steps.length;
    this.caption.innerHTML = `<b>${st.step + 1}/${total}</b> ${this.steps[st.step].say}`;
  }

  private drawCar(x: number, y: number, heading: number, len: number, wid: number, body: string, roof: string, steer: number, scale: number, reversing = false): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-heading);
    if (scale) {
      // Wheels (only drawn for the player's car).
      const L = SPEC.wheelbase * scale;
      const t = SPEC.track * scale;
      const rearX = -centreOffset(SPEC) * scale;
      const wl = SPEC.wheelRadius * 2 * scale;
      const ww = Math.max(2, SPEC.wheelWidth * scale);
      ctx.fillStyle = C.ink;
      for (const [wx, wy, a] of [
        [rearX, -t / 2, 0],
        [rearX, t / 2, 0],
        [rearX + L, -t / 2, -steer],
        [rearX + L, t / 2, -steer],
      ]) {
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(a);
        ctx.fillRect(-wl / 2, -ww / 2, wl, ww);
        ctx.restore();
      }
    }
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-len / 2, -wid / 2 + (scale ? 0.1 * scale : 0), len, wid - (scale ? 0.2 * scale : 0), wid * 0.3);
    ctx.fill();
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.roundRect(-len * 0.28, -wid * 0.36, len * 0.5, wid * 0.72, wid * 0.18);
    ctx.fill();
    if (scale) {
      // Headlights, and reverse lights when backing up.
      ctx.fillStyle = '#fff';
      ctx.fillRect(len / 2 - 2, -wid * 0.3, 2, wid * 0.6);
      ctx.fillStyle = reversing ? '#fff' : '#ff2d4a';
      ctx.fillRect(-len / 2, -wid * 0.3, 2, wid * 0.6);
    }
    ctx.restore();
  }

  private drawWheel(x: number, y: number, r: number, deg: number, reversing: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.roundRect(x - r - 8, y - r - 8, 2 * r + 16 + 34, 2 * r + 16, 14);
    ctx.fill();
    ctx.translate(x, y);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, 0, r - 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-r + 2, 0);
    ctx.lineTo(r - 2, 0);
    ctx.moveTo(0, 0);
    ctx.lineTo(0, r - 2);
    ctx.stroke();
    ctx.fillStyle = C.lime;
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1;
    ctx.fillRect(-2.5, -r - 2, 5, 7);
    ctx.strokeRect(-2.5, -r - 2, 5, 7);
    ctx.restore();
    // Gear badge.
    ctx.fillStyle = reversing ? C.coral : C.lime;
    ctx.beginPath();
    ctx.roundRect(x + r + 6, y - 13, 26, 26, 8);
    ctx.fill();
    ctx.fillStyle = reversing ? '#fff' : C.ink;
    ctx.font = '800 14px Sora, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(reversing ? 'R' : 'D', x + r + 19, y + 1);
  }
}

/** Oriented bounding box on the ground plane. hx is the half-extent along `angle`. */
export interface OBB {
  cx: number;
  cy: number;
  hx: number;
  hy: number;
  angle: number;
}

/** An OBB with its axis direction (c, s) = (cos, sin) precomputed, for allocation-free tests. */
export interface Box {
  cx: number;
  cy: number;
  hx: number;
  hy: number;
  c: number;
  s: number;
}

export const toBox = (o: OBB): Box => ({ cx: o.cx, cy: o.cy, hx: o.hx, hy: o.hy, c: Math.cos(o.angle), s: Math.sin(o.angle) });

/** Separating-axis test for two boxes (the four candidate axes share two cosines). */
export function boxOverlap(a: Box, b: Box): boolean {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const C = Math.abs(a.c * b.c + a.s * b.s);
  const S = Math.abs(a.s * b.c - a.c * b.s);
  return !(
    Math.abs(dx * a.c + dy * a.s) > a.hx + b.hx * C + b.hy * S ||
    Math.abs(dy * a.c - dx * a.s) > a.hy + b.hx * S + b.hy * C ||
    Math.abs(dx * b.c + dy * b.s) > b.hx + a.hx * C + a.hy * S ||
    Math.abs(dy * b.c - dx * b.s) > b.hy + a.hx * S + a.hy * C
  );
}

/** True if every corner of `inner` lies inside `outer`. */
export function obbInside(inner: OBB, outer: OBB): boolean {
  const c = Math.cos(outer.angle);
  const s = Math.sin(outer.angle);
  const ic = Math.cos(inner.angle);
  const is = Math.sin(inner.angle);
  for (const [u, v] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    const x = inner.cx + ic * u * inner.hx - is * v * inner.hy - outer.cx;
    const y = inner.cy + is * u * inner.hx + ic * v * inner.hy - outer.cy;
    if (Math.abs(c * x + s * y) > outer.hx || Math.abs(-s * x + c * y) > outer.hy) return false;
  }
  return true;
}

/** Separating-axis test for two convex polygons. */
export function polyOverlap(a: [number, number][], b: [number, number][]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      const nx = y1 - y2;
      const ny = x2 - x1;
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (const [x, y] of a) {
        const d = x * nx + y * ny;
        if (d < amin) amin = d;
        if (d > amax) amax = d;
      }
      for (const [x, y] of b) {
        const d = x * nx + y * ny;
        if (d < bmin) bmin = d;
        if (d > bmax) bmax = d;
      }
      if (amax <= bmin || bmax <= amin) return false;
    }
  }
  return true;
}

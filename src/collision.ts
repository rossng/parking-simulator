/** Oriented bounding box on the ground plane. hx is the half-extent along `angle`. */
export interface OBB {
  cx: number;
  cy: number;
  hx: number;
  hy: number;
  angle: number;
}

/** Separating-axis test for two OBBs. */
export function obbOverlap(a: OBB, b: OBB): boolean {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const axes = [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2];
  for (const ang of axes) {
    const nx = Math.cos(ang);
    const ny = Math.sin(ang);
    const dist = Math.abs(dx * nx + dy * ny);
    if (dist > radius(a, nx, ny) + radius(b, nx, ny)) return false;
  }
  return true;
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

function radius(o: OBB, nx: number, ny: number): number {
  const c = Math.cos(o.angle);
  const s = Math.sin(o.angle);
  return o.hx * Math.abs(c * nx + s * ny) + o.hy * Math.abs(-s * nx + c * ny);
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

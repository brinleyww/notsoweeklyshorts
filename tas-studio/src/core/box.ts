// Oriented boxes: the car's detection box, checkpoint boxes and the studio's own goal boxes.
export interface Box {
  c: Float64Array;
  // Axes in the world, one after the other, and half sizes along them.
  u: Float64Array;
  h: Float64Array;
  // Radius of the ball around it.
  r: number;
}
export interface BoxSpec {
  at: [number, number, number];
  // Degrees: about Y, then X, then Z.
  turn: [number, number, number];
  size: [number, number, number];
}
export const newBox = (): Box => ({ c: new Float64Array(3), u: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), h: new Float64Array(3), r: 0 });
const ball = (b: Box) => ((b.r = Math.sqrt(b.h[0] * b.h[0] + b.h[1] * b.h[1] + b.h[2] * b.h[2])), b);

export function boxOf(s: BoxSpec): Box {
  const b = newBox(), g = Math.PI / 180;
  const cy = Math.cos(s.turn[0] * g), sy = Math.sin(s.turn[0] * g), cp = Math.cos(s.turn[1] * g), sp = Math.sin(s.turn[1] * g), cr = Math.cos(s.turn[2] * g), sr = Math.sin(s.turn[2] * g);
  b.c.set(s.at);
  b.u.set([cy * cr + sy * sp * sr, cp * sr, cy * sp * sr - sy * cr, sy * sp * cr - cy * sr, cp * cr, sy * sr + cy * sp * cr, sy * cp, -sp, cy * cp]);
  for (let k = 0; k < 3; k++) b.h[k] = Math.max(0.01, s.size[k] / 2);
  return ball(b);
}
export function boundsBox(min: ArrayLike<number>, max: ArrayLike<number>): Box {
  const b = newBox();
  for (let k = 0; k < 3; k++) {
    b.c[k] = (min[k] + max[k]) / 2;
    b.h[k] = (max[k] - min[k]) / 2;
  }
  return ball(b);
}
// A box from a row-major rotation (world = r * local).
export function turnedBox(c: ArrayLike<number>, r: ArrayLike<number>, half: ArrayLike<number>): Box {
  const b = newBox();
  for (let k = 0; k < 3; k++) {
    b.c[k] = c[k];
    b.h[k] = half[k];
    for (let j = 0; j < 3; j++) b.u[k * 3 + j] = r[j * 3 + k];
  }
  return ball(b);
}

// The box the physics tests checkpoints with, in the car's own frame.
const CX = 0, CY = 0.48, CZ = -0.15, HX = 0.89, HY = 0.22, HZ = 1.8, CAR_R = Math.sqrt(HX * HX + HY * HY + HZ * HZ);
export function carBox(px: number, py: number, pz: number, x: number, y: number, z: number, w: number, b: Box): Box {
  const u = b.u;
  u[0] = 1 - 2 * (y * y + z * z); u[1] = 2 * (x * y + z * w); u[2] = 2 * (x * z - y * w);
  u[3] = 2 * (x * y - z * w); u[4] = 1 - 2 * (x * x + z * z); u[5] = 2 * (y * z + x * w);
  u[6] = 2 * (x * z + y * w); u[7] = 2 * (y * z - x * w); u[8] = 1 - 2 * (x * x + y * y);
  b.c[0] = px + u[0] * CX + u[3] * CY + u[6] * CZ;
  b.c[1] = py + u[1] * CX + u[4] * CY + u[7] * CZ;
  b.c[2] = pz + u[2] * CX + u[5] * CY + u[8] * CZ;
  b.h[0] = HX; b.h[1] = HY; b.h[2] = HZ;
  b.r = CAR_R;
  return b;
}

const M = new Float64Array(9), N = new Float64Array(9), T = new Float64Array(3);
export function overlap(a: Box, b: Box): boolean {
  const dx = b.c[0] - a.c[0], dy = b.c[1] - a.c[1], dz = b.c[2] - a.c[2], r = a.r + b.r;
  if (dx * dx + dy * dy + dz * dz > r * r) return false;
  const u = a.u, v = b.u, h = a.h, k = b.h;
  for (let i = 0; i < 3; i++) {
    T[i] = dx * u[i * 3] + dy * u[i * 3 + 1] + dz * u[i * 3 + 2];
    for (let j = 0; j < 3; j++) {
      const m = (M[i * 3 + j] = u[i * 3] * v[j * 3] + u[i * 3 + 1] * v[j * 3 + 1] + u[i * 3 + 2] * v[j * 3 + 2]);
      N[i * 3 + j] = (m < 0 ? -m : m) + 2.3e-16;
    }
  }
  for (let i = 0; i < 3; i++) {
    const t = T[i];
    if ((t < 0 ? -t : t) > h[i] + k[0] * N[i * 3] + k[1] * N[i * 3 + 1] + k[2] * N[i * 3 + 2]) return false;
  }
  for (let j = 0; j < 3; j++) {
    const t = T[0] * M[j] + T[1] * M[3 + j] + T[2] * M[6 + j];
    if ((t < 0 ? -t : t) > k[j] + h[0] * N[j] + h[1] * N[3 + j] + h[2] * N[6 + j]) return false;
  }
  for (let i = 0; i < 3; i++) {
    const i1 = (i + 1) % 3, i2 = (i + 2) % 3;
    for (let j = 0; j < 3; j++) {
      const j1 = (j + 1) % 3, j2 = (j + 2) % 3, t = T[i2] * M[i1 * 3 + j] - T[i1] * M[i2 * 3 + j];
      if ((t < 0 ? -t : t) > h[i1] * N[i2 * 3 + j] + h[i2] * N[i1 * 3 + j] + k[j1] * N[i * 3 + j2] + k[j2] * N[i * 3 + j1]) return false;
    }
  }
  return true;
}

// The gap between two boxes, 0 when they touch: alternating projections onto each box, which close in on the nearest
// pair of points of two convex shapes.
const P = new Float64Array(3), Q = new Float64Array(3);
function nearest(b: Box, p: Float64Array, out: Float64Array) {
  const dx = p[0] - b.c[0], dy = p[1] - b.c[1], dz = p[2] - b.c[2];
  let x = b.c[0], y = b.c[1], z = b.c[2];
  for (let k = 0; k < 3; k++) {
    const ux = b.u[k * 3], uy = b.u[k * 3 + 1], uz = b.u[k * 3 + 2], h = b.h[k];
    let d = dx * ux + dy * uy + dz * uz;
    d = d > h ? h : d < -h ? -h : d;
    x += d * ux; y += d * uy; z += d * uz;
  }
  out[0] = x; out[1] = y; out[2] = z;
}
export function gap(a: Box, b: Box): number {
  P.set(a.c);
  let last = Infinity;
  for (let k = 0; k < 60; k++) {
    nearest(b, P, Q);
    nearest(a, Q, P);
    const dx = P[0] - Q[0], dy = P[1] - Q[1], dz = P[2] - Q[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (last - d < 1e-6) return d;
    last = d;
  }
  return last;
}

// A pose: position, rotation, speed in km/h.
export const POSE = 8;
const between = newBox();
export function boxBetween(a: Float64Array, b: Float64Array, f: number): Box {
  const s = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
  const x = a[3] + (b[3] * s - a[3]) * f, y = a[4] + (b[4] * s - a[4]) * f, z = a[5] + (b[5] * s - a[5]) * f, w = a[6] + (b[6] * s - a[6]) * f, l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  return carBox(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, x * l, y * l, z * l, w * l, between);
}
// How far into the step from a to b the car first touched any of the boxes: 0 already did, 1 not even at b.
export function firstTouch(a: Float64Array, b: Float64Array, boxes: Box[]): number {
  const hits = (f: number) => {
    const c = boxBetween(a, b, f);
    for (const x of boxes) if (overlap(c, x)) return true;
    return false;
  };
  if (hits(0)) return 0;
  if (!hits(1)) return 1;
  let lo = 0, hi = 1;
  for (let k = 0; k < 20; k++) {
    const m = (lo + hi) / 2;
    if (hits(m)) hi = m;
    else lo = m;
  }
  return hi;
}

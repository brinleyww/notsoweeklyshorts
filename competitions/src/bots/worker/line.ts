// A racing line along a way found by surface.ts: the way smoothed onto the surface, the room beside it measured
// with rays, the line in that room that bends least, and how fast a car can take each point of it.
import { HALF_WIDTH } from './clearance.ts';
import type { Gate } from './gates.ts';
import type { TrackRays } from './rays.ts';
import { crosses, DRAG, FALL, GRAVITY, holds, THRUST, type WayPoint } from './surface.ts';

const TOP = 160;
const SIDE = 12;
const BODY = 0.5;
// Kept from walls and edges, units (half the car's width comes off besides).
const MARGIN = 0.35;
const BRAKE = 30;
// Records go through bends about this much faster than a car holds them on full throttle.
const PUSH = 1.08;
// Over the speed a jump was planned with, a car still about lands where it should.
const OVER = 1.12;

export class Line {
  readonly n: number;
  // Point, surface normal, direction of travel, left: 3 each.
  readonly p: Float32Array;
  readonly up: Float32Array;
  readonly dir: Float32Array;
  readonly left: Float32Array;
  readonly arc: Float32Array;
  readonly curv: Float32Array;
  // Room for the car's middle to the left (+) and right (-) of the line.
  readonly hi: Float32Array;
  readonly lo: Float32Array;
  readonly air: Uint8Array;
  // Next gate's rank at each point.
  readonly cp: Uint16Array;
  // Speed limit with braking for what comes, and a guess at the speed and time a car gets there with.
  readonly cap: Float32Array;
  readonly v: Float32Array;
  readonly time: Float32Array;
  // Lowest place it goes.
  minY = Infinity;

  constructor(n: number) {
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.up = new Float32Array(n * 3);
    this.dir = new Float32Array(n * 3);
    this.left = new Float32Array(n * 3);
    this.arc = new Float32Array(n);
    this.curv = new Float32Array(n);
    this.hi = new Float32Array(n);
    this.lo = new Float32Array(n);
    this.air = new Uint8Array(n);
    this.cp = new Uint16Array(n);
    this.cap = new Float32Array(n);
    this.v = new Float32Array(n);
    this.time = new Float32Array(n);
  }
}

interface Pt {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  air: boolean;
  v: number;
  gate: number;
}

// Points every `step` units; a flight's takeoff and landing and each gate's point keep their marks.
function resample(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [{ ...pts[0] }];
  let carry = 0, gate = -1, v = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (b.gate >= 0) gate = b.gate;
    if (b.v > 0) v = b.v;
    let s = step - carry;
    while (s <= d) {
      const u = s / d;
      out.push({
        x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u,
        nx: a.nx + (b.nx - a.nx) * u, ny: a.ny + (b.ny - a.ny) * u, nz: a.nz + (b.nz - a.nz) * u,
        air: a.air || b.air, v, gate,
      });
      gate = -1;
      v = 0;
      s += step;
    }
    carry = d - (s - step);
  }
  const last = pts[pts.length - 1];
  if (gate >= 0) out.push({ ...last });
  return out;
}

function unit(p: Pt) {
  const l = Math.hypot(p.nx, p.ny, p.nz) || 1;
  p.nx /= l;
  p.ny /= l;
  p.nz /= l;
}

// Puts surface points back on the surface under them.
function settle(rays: TrackRays, pts: Pt[]) {
  const n = new Float32Array(3);
  for (const p of pts) {
    unit(p);
    if (p.air) continue;
    const t = rays.cast(p.x + p.nx * 1.2, p.y + p.ny * 1.2, p.z + p.nz * 1.2, -p.nx, -p.ny, -p.nz, 3, n);
    if (!(t < Infinity) || n[0] * p.nx + n[1] * p.ny + n[2] * p.nz < 0.6) continue;
    p.x += p.nx * (1.2 - t);
    p.y += p.ny * (1.2 - t);
    p.z += p.nz * (1.2 - t);
    p.nx = 0.5 * p.nx + 0.5 * n[0];
    p.ny = 0.5 * p.ny + 0.5 * n[1];
    p.nz = 0.5 * p.nz + 0.5 * n[2];
    unit(p);
  }
}

// Whether the straight way between two points is clear at the car's sides.
function clear(rays: TrackRays, a: Pt, b: Pt) {
  const h = BODY;
  return !(rays.cast(a.x + a.nx * h, a.y + a.ny * h, a.z + a.nz * h, b.x + b.nx * h - a.x - a.nx * h, b.y + b.ny * h - a.y - a.ny * h, b.z + b.nz * h - a.z - a.nz * h, 1) < 1);
}

function smooth(rays: TrackRays, pts: Pt[], reach: number): Pt[] {
  const n = pts.length, width = new Uint8Array(n).fill(reach);
  // Never across a takeoff or a landing.
  for (let i = 0; i < n; i++) {
    let r = 0;
    while (r < reach && i - r - 1 >= 0 && i + r + 1 < n && pts[i - r - 1].air === pts[i].air && pts[i + r + 1].air === pts[i].air) r++;
    width[i] = r;
  }
  const pass = (q: Pt[]) =>
    q.map((p, i) => {
      const r = Math.min(width[i], i, n - 1 - i);
      const o: Pt = { ...p, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
      for (let k = i - r; k <= i + r; k++) {
        o.x += q[k].x;
        o.y += q[k].y;
        o.z += q[k].z;
        o.nx += q[k].nx;
        o.ny += q[k].ny;
        o.nz += q[k].nz;
      }
      const m = 2 * r + 1;
      o.x /= m;
      o.y /= m;
      o.z /= m;
      unit(o);
      return o;
    });
  let out = pts;
  for (let round = 0; round < 4; round++) {
    out = pass(pass(pts));
    settle(rays, out);
    const less = new Set<number>();
    for (let i = 1; i < n; i++) if (!out[i].air && !clear(rays, out[i - 1], out[i])) for (let k = Math.max(0, i - reach); k < Math.min(n, i + reach); k++) less.add(k);
    if (!less.size) break;
    for (const k of less) width[k] >>= 1;
  }
  return out;
}

const T = new Float64Array(3), LEFT = new Float64Array(3);
function frame(pts: Pt[], i: number, span = 2) {
  const a = pts[Math.max(0, i - span)], b = pts[Math.min(pts.length - 1, i + span)], p = pts[i];
  let x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
  const d = x * p.nx + y * p.ny + z * p.nz;
  x -= d * p.nx;
  y -= d * p.ny;
  z -= d * p.nz;
  const l = Math.hypot(x, y, z) || 1;
  T[0] = x / l;
  T[1] = y / l;
  T[2] = z / l;
  LEFT[0] = p.ny * T[2] - p.nz * T[1];
  LEFT[1] = p.nz * T[0] - p.nx * T[2];
  LEFT[2] = p.nx * T[1] - p.ny * T[0];
}

// Room beside point i, to the left for side 1, to the right for -1: to a wall, or where the surface ends.
function roomBeside(rays: TrackRays, p: Pt, side: number, n: Float32Array) {
  const lx = LEFT[0] * side, ly = LEFT[1] * side, lz = LEFT[2] * side;
  const wall = Math.min(SIDE, rays.cast(p.x + p.nx * BODY, p.y + p.ny * BODY, p.z + p.nz * BODY, lx, ly, lz, SIDE));
  if (p.air) return Math.min(4, wall - HALF_WIDTH);
  // Along the surface as it bends: each probe starts from the last one's.
  let x = p.x, y = p.y, z = p.z, nx = p.nx, ny = p.ny, nz = p.nz, dx = lx, dy = ly, dz = lz, d = 0;
  while (d < SIDE) {
    const t = rays.cast(x + dx + nx * 1.2, y + dy + ny * 1.2, z + dz + nz * 1.2, -nx, -ny, -nz, 2.2, n);
    if (!(t < Infinity) || n[0] * nx + n[1] * ny + n[2] * nz < 0.8) break;
    const lift = 1.2 - t;
    if (lift > 0.75 || lift < -0.75) break;
    x += dx + nx * lift;
    y += dy + ny * lift;
    z += dz + nz * lift;
    nx = n[0];
    ny = n[1];
    nz = n[2];
    const q = dx * nx + dy * ny + dz * nz;
    dx -= q * nx;
    dy -= q * ny;
    dz -= q * nz;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    d += 1;
  }
  return Math.min(wall - HALF_WIDTH, d >= SIDE ? SIDE : d - 0.35);
}

// Moves each point sideways within its room so that the line bends least (a little for its length too), coarse to fine.
function bend(rays: TrackRays, pts: Pt[], gates: Gate[][]) {
  const n = pts.length;
  const lo = new Float64Array(n), hi = new Float64Array(n), left = new Float64Array(n * 3), hit = new Float32Array(3);
  for (let i = 0; i < n; i++) {
    frame(pts, i);
    left.set(LEFT, i * 3);
    let h = roomBeside(rays, pts[i], 1, hit) - MARGIN, l = -(roomBeside(rays, pts[i], -1, hit) - MARGIN);
    if (h < l) h = l = (h + l) / 2;
    hi[i] = h;
    lo[i] = l;
  }
  // Through the gates.
  for (let i = 1; i < n; i++) {
    const gate = pts[i].gate;
    if (gate < 0) continue;
    const g = gates[gate];
    for (const k of [i - 1, i]) {
      const p = pts[k];
      const inside = (o: number) => {
        const x = p.x + left[k * 3] * o + p.nx * BODY, y = p.y + left[k * 3 + 1] * o + p.ny * BODY, z = p.z + left[k * 3 + 2] * o + p.nz * BODY;
        frame(pts, k);
        return g.some((q) => crosses(q, x - T[0] * 4, y - T[1] * 4, z - T[2] * 4, x + T[0] * 4, y + T[1] * 4, z + T[2] * 4, 0));
      };
      if (!inside(0)) continue;
      let a = 0, b = 0;
      while (b + 0.5 <= hi[k] && inside(b + 0.5)) b += 0.5;
      while (a - 0.5 >= lo[k] && inside(a - 0.5)) a -= 0.5;
      hi[k] = Math.min(hi[k], b);
      lo[k] = Math.max(lo[k], a);
    }
  }
  const o = new Float64Array(n);
  for (let i = 0; i < n; i++) o[i] = Math.max(lo[i], Math.min(hi[i], 0));
  const at = (i: number, a: number) => (a === 0 ? pts[i].x : a === 1 ? pts[i].y : pts[i].z) + left[i * 3 + a] * o[i];
  for (const h of [32, 16, 8, 4, 2, 1]) {
    if (h * 6 > n) continue;
    const idx: number[] = [];
    for (let i = 0; i < n; i += h) idx.push(i);
    if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
    const m = idx.length;
    // Least room of the points a coarse one stands for.
    const L = new Float64Array(m), H = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      const c = idx[j];
      L[j] = lo[c];
      H[j] = hi[c];
      for (let i = Math.max(0, c - (h >> 1)); i <= Math.min(n - 1, c + (h >> 1)); i++) {
        L[j] = Math.max(L[j], Math.min(lo[i], hi[c]));
        H[j] = Math.min(H[j], Math.max(hi[i], lo[c]));
      }
      if (L[j] > H[j]) L[j] = H[j] = (L[j] + H[j]) / 2;
      o[c] = Math.max(L[j], Math.min(H[j], o[c]));
    }
    const pull = 0.004 / h;
    for (let round = 0; round < 60; round++) {
      let most = 0;
      for (let j = 1; j < m - 1; j++) {
        const i = idx[j];
        let num = 0, den = 0;
        // The three second differences point j is in, and its two neighbours' distance.
        const add = (w: number, ...t: [number, number][]) => {
          for (let a = 0; a < 3; a++) {
            let s = 0, g = 0;
            for (const [q, k] of t) {
              s += k * at(q, a);
              if (q === i) g += k * left[i * 3 + a];
            }
            num += w * g * s;
            den += w * g * g;
          }
        };
        const a = idx[j - 1], b = idx[j + 1];
        add(1, [a, 1], [i, -2], [b, 1]);
        if (j > 1) add(1, [idx[j - 2], 1], [a, -2], [i, 1]);
        if (j < m - 2) add(1, [i, 1], [b, -2], [idx[j + 2], 1]);
        add(pull * h * h, [i, 1], [a, -1]);
        add(pull * h * h, [i, 1], [b, -1]);
        if (den < 1e-9) continue;
        const was = o[i];
        o[i] = Math.max(L[j], Math.min(H[j], was - (1.3 * num) / den));
        most = Math.max(most, Math.abs(o[i] - was));
      }
      if (most < 0.004) break;
    }
    for (let j = 1; j < m; j++) for (let i = idx[j - 1] + 1; i < idx[j]; i++) {
      const u = (i - idx[j - 1]) / (idx[j] - idx[j - 1]);
      o[i] = Math.max(lo[i], Math.min(hi[i], o[idx[j - 1]] * (1 - u) + o[idx[j]] * u));
    }
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    p.x += left[i * 3] * o[i];
    p.y += left[i * 3 + 1] * o[i];
    p.z += left[i * 3 + 2] * o[i];
  }
}

// racing: false keeps the middle of the way.
export function lineOf(rays: TrackRays, way: WayPoint[], gates: Gate[][], racing = true): Line | null {
  let pts = resample(way, 1);
  if (pts.length < 12) return null;
  pts = smooth(rays, pts, 7);
  if (racing)
    for (let k = 0; k < 2; k++) {
      bend(rays, pts, gates);
      settle(rays, pts);
    }
  pts = resample(pts, 1);
  settle(rays, pts);
  const n = pts.length, L = new Line(n), hit = new Float32Array(3);
  let cp = 0;
  const takeoff = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    frame(pts, i, 2);
    L.p.set([p.x, p.y, p.z], i * 3);
    L.up.set([p.nx, p.ny, p.nz], i * 3);
    L.dir.set(T, i * 3);
    L.left.set(LEFT, i * 3);
    L.hi[i] = Math.max(0, roomBeside(rays, p, 1, hit));
    L.lo[i] = -Math.max(0, roomBeside(rays, p, -1, hit));
    L.air[i] = p.air ? 1 : 0;
    L.minY = Math.min(L.minY, p.y);
    if (p.gate >= 0) cp = Math.max(cp, p.gate + 1);
    L.cp[i] = cp;
    if (i > 0) L.arc[i] = L.arc[i - 1] + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y, p.z - pts[i - 1].z);
    if (p.v > 0) for (let k = Math.max(0, i - 7); k <= i; k++) takeoff[k] = p.v;
  }
  const S = 4;
  for (let i = 0; i < n; i++) {
    // Not across a takeoff or a landing, where the line may have a kink no car follows.
    let from = i, to = i;
    while (from > Math.max(0, i - S) && !L.air[from - 1]) from--;
    while (to < Math.min(n - 1, i + S) && !L.air[to + 1]) to++;
    const a = from * 3, b = to * 3, u = i * 3;
    const ds = L.arc[b / 3] - L.arc[a / 3];
    if (L.air[i] || ds < 3) continue;
    const D = L.dir, U = L.up;
    const cx = D[a + 1] * D[b + 2] - D[a + 2] * D[b + 1], cy = D[a + 2] * D[b] - D[a] * D[b + 2], cz = D[a] * D[b + 1] - D[a + 1] * D[b];
    L.curv[i] = Math.atan2(cx * U[u] + cy * U[u + 1] + cz * U[u + 2], D[a] * D[b] + D[a + 1] * D[b + 1] + D[a + 2] * D[b + 2]) / ds;
  }
  // A car takes a kink over its own length and more, the more so the faster: the bend that counts is the mean over that.
  const turned = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) turned[i + 1] = turned[i] + L.curv[i];
  const mean = (i: number, w: number) => {
    let a = i, b = i;
    while (a > Math.max(0, i - w) && !L.air[a - 1]) a--;
    while (b < Math.min(n - 1, i + w) && !L.air[b + 1]) b++;
    return (turned[b + 1] - turned[a]) / (b + 1 - a);
  };
  for (let i = n - 1; i >= 0; i--) {
    let c = L.air[i] ? TOP : Math.min(1.4 * holds(mean(i, 3)), PUSH * holds(mean(i, Math.round(4 + holds(mean(i, 4)) * 0.16))));
    if (takeoff[i] > 0) c = Math.min(Math.max(c, takeoff[i]), takeoff[i] * OVER);
    if (i < n - 1) c = Math.min(c, L.air[i] ? TOP : (L.cap[i + 1] ** 2 + 2 * BRAKE * (L.arc[i + 1] - L.arc[i])) ** 0.5);
    L.cap[i] = c;
  }
  for (let i = 1; i < n; i++) {
    const ds = L.arc[i] - L.arc[i - 1], v = L.v[i - 1];
    const a = (L.air[i] ? 0 : THRUST) - DRAG * v - (L.air[i] ? FALL : GRAVITY) * L.dir[i * 3 + 1];
    L.v[i] = Math.min(L.cap[i], Math.max(4, Math.max(0, v * v + 2 * a * ds) ** 0.5));
    L.time[i] = L.time[i - 1] + (1000 * ds) / Math.max(2, (L.v[i] + v) / 2);
  }
  return L;
}

// A way round a track nobody has driven yet, over whatever a car's wheels can hold: from the start, rays walk the
// surfaces in 2-unit steps whichever way they face (road, bank, loop, wall ride, the ground), and where a surface
// ends a car's flight off it is followed to where it lands. The cheapest way through one gate of each checkpoint
// group to the finish comes out. It is a plan only: whether a car can drive it, scout.ts finds out.
import type { Gate } from './gates.ts';
import type { PlacedPart, TrackRays } from './rays.ts';

export const GRAVITY = 21.3;
const STEP = 2;
// Room a car needs above the surface, and the heights that must be clear on the way to the next point.
const ROOM = 1.05;
const BODY = 0.6;
const LOW = 0.3;
// The next surface is looked for from this far above to this far below where the current one would go on.
const REACH_UP = 1.5;
const REACH_DOWN = 1.6;
// Surfaces meeting at more than about 57 degrees are a wall, not a way on; a step up of more than CURB too.
const BEND = 0.55;
const CURB = 0.35;
const FLAT = 0.995;
const MAX_NODES = 500_000;
const JUMP_COST = 30;
const JUMP_SPEEDS = [15, 25, 35, 47, 60, 75, 92, 110];
const FINE_SPEEDS = [12, 18, 21, 28, 31, 38, 41, 44, 50, 54, 57, 63, 67, 71, 79, 83, 87, 97, 103, 117, 125, 135];
const JUMP_TIME = 7;
// Flights are followed in pieces of about this many units.
const JUMP_PIECE = 3;
// Speed into the surface a landing may have, units/s: at most, and before it costs more.
const LAND_HARD = 75;
const LAND_SOFT = 28;
// Half the car's width in a flight.
const SIDES = 0.8;
const GROUND_COST = 3;
const SCENERY_COST = 2;
// Blocks, pillars, plane walls and signs: runs on the community tracks rarely drive on them for how many there are.
const SCENERY = new Set([19, 20, 21, 22, 26, 27, 28, 29, 45, 46, 47, 48, 53, 54, 58, 59, 61, 62, 63, 64, 68, 69, 70, 71, 72, 73, 85, 86, 87, 88, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 130, 131, 132, 133, 140, 141, 144, 151, 152, 153, 154, 155, 168, 169, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188]);
const LAUNCH = 3.5;
// How much the straight-line distance left counts: above 1 looks at fewer places, for a way at most this much dearer.
const GREED = 1.5;
// Nodes back a car's direction is taken over (one step is only ever along one of eight ways).
const DIR_BACK = 4;
// Least time a leg gets to find a way, ms.
const LEG_MS = 1500;
const WIDE = 400;
// Times it may go back a leg.
const BACKS = 24;
// Places on the ground a leg looks at (twice as many on scenery): big flat areas would take all the time.
const OFF_ROAD = 15_000;
const TURN_COST = 12;
const RAD = Math.PI / 180;
// Costs are units of road at this speed (units/s).
const PACE = 40;
// Speed a car needs to stay on a wall and on a ceiling, units/s.
const WALL_SPEED = 12;
const CEILING_SPEED = 17;
// Steps back a bend is measured over.
const BEND_BACK = 5;

const TOP = 160;
// Tightest circle (units) a car holds on full throttle, by speed (every 50 km/h), from the community tracks' records.
const RADIUS = [7, 14, 29, 41, 61, 86, 116, 155, 192, 232, 272, 330, 395];

export function tightest(v: number) {
  const x = Math.min(RADIUS.length - 1.001, (Math.abs(v) * 3.6) / 50), i = Math.floor(x);
  return RADIUS[i] + (RADIUS[i + 1] - RADIUS[i]) * (x - i);
}
// Fastest speed (units/s) that holds a curvature.
export function holds(k: number) {
  const r = 1 / Math.max(1e-5, Math.abs(k));
  if (r <= RADIUS[0]) return 6;
  for (let i = 1; i < RADIUS.length; i++) if (r < RADIUS[i]) return Math.max(6, ((i - 1 + (r - RADIUS[i - 1]) / (RADIUS[i] - RADIUS[i - 1])) * 50) / 3.6);
  return TOP;
}
// Slowing down from v to w and getting back up to it.
const slowed = (v: number, w: number) => (w < v ? (PACE * 0.09 * (v - w) ** 2) / (2 * v) : 0);

export interface WayPoint {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  air: boolean;
  // Speed the flight was found with, on its takeoff point (units/s); 0 elsewhere.
  v: number;
  // The gate rank crossed on the way to this point, or -1.
  gate: number;
  // Surface node (-1 in the air).
  node: number;
}

export interface WayInfo {
  why?: string;
  nodes?: number;
  legs?: number;
  jumps?: number;
}

// Direction k the other way.
const BACK = [1, 0, 3, 2, 7, 6, 5, 4];
const AX = [1, -1, 0, 0, 1, 1, -1, -1], AZ = [0, 0, 1, -1, 1, -1, 1, -1];

class Heap {
  k: number[] = [];
  v: number[] = [];
  push(key: number, v: number) {
    const k = this.k, a = this.v;
    let i = k.length;
    k.push(key);
    a.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      a[i] = a[p];
      i = p;
    }
    k[i] = key;
    a[i] = v;
  }
  pop() {
    const k = this.k, a = this.v, top = a[0], lk = k.pop()!, lv = a.pop()!, n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c];
        a[i] = a[c];
        i = c;
      }
      k[i] = lk;
      a[i] = lv;
    }
    return top;
  }
}

// Whether the segment a..b (the car's body along it) passes through the gate's box, `room` larger to the sides.
export function crosses(g: Gate, ax: number, ay: number, az: number, bx: number, by: number, bz: number, room = 0.3) {
  const c = [(g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2];
  const o = [ax - c[0], ay - c[1], az - c[2]], d = [bx - ax, by - ay, bz - az];
  let lo = 0, hi = 1;
  for (let k = 0; k < 3; k++) {
    let p = o[k], v = d[k], h = (g.max[k] - g.min[k]) / 2;
    if (g.turn) {
      const r = g.turn.r;
      p = r[k] * o[0] + r[3 + k] * o[1] + r[6 + k] * o[2];
      v = r[k] * d[0] + r[3 + k] * d[1] + r[6 + k] * d[2];
      h = g.turn.half[k];
    }
    // Wide sides less room for the car's own middle to be well inside.
    h += h > 4 ? -0.8 : room;
    if (Math.abs(v) < 1e-9) {
      if (p > h || p < -h) return false;
      continue;
    }
    let t0 = (-h - p) / v, t1 = (h - p) / v;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0);
    hi = Math.min(hi, t1);
    if (lo > hi) return false;
  }
  return true;
}

interface Jump {
  to: number;
  cost: number;
  v: number;
  path: number[];
}

interface Block {
  min: number[];
  max: number[];
  gates: Gate[];
}

// Gates close together, as one box: some tracks have thousands.
function clusters(gates: Gate[]) {
  const size = gates.length > 32 ? 60 : 1e-3, by = new Map<string, Block>();
  gates.forEach((g, i) => {
    const key = size < 1 ? String(i) : [0, 1, 2].map((k) => Math.floor((g.min[k] + g.max[k]) / 2 / size)).join();
    let b = by.get(key);
    if (!b) by.set(key, (b = { min: [...g.min], max: [...g.max], gates: [] }));
    b.gates.push(g);
    for (let k = 0; k < 3; k++) {
      b.min[k] = Math.min(b.min[k], g.min[k]);
      b.max[k] = Math.max(b.max[k], g.max[k]);
    }
  });
  return [...by.values()];
}

function through(blocks: Block[], ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  for (const b of blocks) {
    if (Math.max(ax, bx) < b.min[0] - 1 || Math.min(ax, bx) > b.max[0] + 1 || Math.max(ay, by) < b.min[1] - 1 || Math.min(ay, by) > b.max[1] + 1 || Math.max(az, bz) < b.min[2] - 1 || Math.min(az, bz) > b.max[2] + 1) continue;
    const g = b.gates.find((g) => crosses(g, ax, ay, az, bx, by, bz));
    if (g) return g;
  }
  return undefined;
}

export class Surface {
  readonly rays: TrackRays;
  // x, y, z, normal: 6 per node.
  p: number[] = [];
  // Next node each of the 8 ways, -1 none (an edge or a drop), -2 blocked by a wall, -3 not looked at yet.
  next: Int32Array = new Int32Array(8 * 4096).fill(-3);
  // What the car would drive on there: 0 road, 1 scenery (blocks, mostly), 2 the ground.
  kind: number[] = [];
  // Nodes by 2-unit cell: the first in each hash slot, and the next one in the same slot.
  #slot = new Int32Array(1 << 19).fill(-1);
  #chain = new Int32Array(4096);
  readonly #n = new Float32Array(3);
  readonly #m = new Float32Array(3);
  readonly #part = new Int32Array(1);
  readonly jumps = new Map<number, Jump[] & { tried?: number }>();

  readonly #ids: number[];

  constructor(rays: TrackRays, parts: PlacedPart[]) {
    this.rays = rays;
    this.#ids = parts.map((p) => p.id);
  }

  get size() {
    return this.kind.length;
  }

  // The node at surface point (x, y, z) with this normal (one within a unit or so of it stands in), or -1 where
  // a car has no room.
  node(x: number, y: number, z: number, nx: number, ny: number, nz: number, part: number) {
    // Cells within reach of the point: its own, and the one on the nearer side each way.
    const fx = x / STEP, fy = y / STEP, fz = z / STEP;
    const cx = Math.floor(fx), cy = Math.floor(fy), cz = Math.floor(fz);
    const hx = fx - cx < 0.5 ? -1 : 1, hy = fy - cy < 0.5 ? -1 : 1, hz = fz - cz < 0.5 ? -1 : 1;
    const P = this.p;
    let best = -1, bd = 1.1 * 1.1;
    for (let q = 0; q < 8; q++) {
      for (let i = this.#slot[this.#hash(cx + (q & 1 ? hx : 0), cy + (q & 2 ? hy : 0), cz + (q & 4 ? hz : 0))]; i >= 0; i = this.#chain[i]) {
        const o = i * 6, ex = P[o] - x, ey = P[o + 1] - y, ez = P[o + 2] - z, d = ex * ex + ey * ey + ez * ez;
        if (d < bd && P[o + 3] * nx + P[o + 4] * ny + P[o + 5] * nz > 0.8) {
          bd = d;
          best = i;
        }
      }
    }
    if (best >= 0) return best;
    if (this.rays.cast(x + nx * 0.12, y + ny * 0.12, z + nz * 0.12, nx, ny, nz, ROOM) < ROOM) return -1;
    const i = this.size;
    if (i >= MAX_NODES) return -1;
    this.p.push(x, y, z, nx, ny, nz);
    this.kind.push(part < 0 ? 2 : SCENERY.has(this.#ids[part]) ? 1 : 0);
    if (this.next.length < (i + 1) * 8) {
      const g = new Int32Array(this.next.length * 2).fill(-3);
      g.set(this.next);
      this.next = g;
    }
    if (this.#chain.length <= i) {
      const g = new Int32Array(this.#chain.length * 2);
      g.set(this.#chain);
      this.#chain = g;
    }
    const k = this.#hash(cx, cy, cz);
    this.#chain[i] = this.#slot[k];
    this.#slot[k] = i;
    return i;
  }

  #hash(a: number, b: number, c: number) {
    return (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & (this.#slot.length - 1);
  }

  // Where the surface goes on one step from node i in direction k (of the 8 along its flattest axes).
  step(i: number, k: number) {
    const at = i * 8 + k;
    if (this.next[at] !== -3) return this.next[at];
    const j = this.#step(i, k);
    this.next[at] = j;
    // The way back is the same way.
    if (j >= 0 && this.#plain) {
      const back = j * 8 + BACK[k];
      if (this.next[back] === -3) this.next[back] = i;
    }
    return j;
  }

  // Whether the last step looked at stayed on the same grid of points.
  #plain = false;

  #step(i: number, k: number) {
    const P = this.p, o = i * 6, n = this.#n, rays = this.rays;
    const x = P[o], y = P[o + 1], z = P[o + 2], nx = P[o + 3], ny = P[o + 4], nz = P[o + 5];
    // Steps go along the two world axes the surface lies flattest on, and look for the next surface along the third.
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const main = ay >= ax * 0.98 && ay >= az * 0.98 ? 1 : ax >= az ? 0 : 2;
    const u = AX[k] * STEP, v = AZ[k] * STEP;
    let dx = 0, dy = 0, dz = 0, sx = 0, sy = 0, sz = 0;
    if (main === 1) {
      dx = u;
      dz = v;
      sy = ny > 0 ? 1 : -1;
      dy = -(nx * dx + nz * dz) / ny;
    } else if (main === 0) {
      dy = u;
      dz = v;
      sx = nx > 0 ? 1 : -1;
      dx = -(ny * dy + nz * dz) / nx;
    } else {
      dx = u;
      dy = v;
      sz = nz > 0 ? 1 : -1;
      dz = -(nx * dx + ny * dy) / nz;
    }
    const tx = x + dx, ty = y + dy, tz = z + dz;
    // Up from the surface as far as nothing hangs over it.
    let up = REACH_UP;
    const t = rays.cast(tx + sx * up, ty + sy * up, tz + sz * up, -sx, -sy, -sz, up + REACH_DOWN, n, this.#part);
    if (!(t < Infinity)) return this.#wall(x, y, z, nx, ny, nz, dx, dy, dz) ? -2 : -1;
    up -= t;
    const mx = n[0], my = n[1], mz = n[2], part = this.#part[0];
    const qx = tx + sx * up, qy = ty + sy * up, qz = tz + sz * up;
    const ex = qx - x, ey = qy - y, ez = qz - z;
    const off = ex * nx + ey * ny + ez * nz, back = -(ex * mx + ey * my + ez * mz);
    if (nx * mx + ny * my + nz * mz < BEND) return this.#wall(x, y, z, nx, ny, nz, dx, dy, dz) ? -2 : -1;
    // A step between the two surfaces: neither carried on reaches the other's point.
    const gap = Math.min(Math.abs(off), Math.abs(back));
    if (gap > CURB && off > 0) return -2;
    if (gap > CURB) return -1;
    if (this.#blocked(x, y, z, nx, ny, nz, qx, qy, qz, mx, my, mz)) return -2;
    const j = this.node(qx, qy, qz, mx, my, mz, part);
    const b = j * 6;
    this.#plain = j >= 0 && Math.abs(P[b] - qx) + Math.abs(P[b + 1] - qy) + Math.abs(P[b + 2] - qz) < 0.1 && nx * mx + ny * my + nz * mz > 0.99;
    return j < 0 ? -2 : j === i ? -1 : j;
  }

  // Cosine between direction k from node i and a unit vector.
  along(i: number, k: number, d: readonly number[]) {
    const o = i * 6, P = this.p, nx = P[o + 3], ny = P[o + 4], nz = P[o + 5];
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const u = AX[k], v = AZ[k];
    let x = u, y = v, z = v;
    if (ay >= ax * 0.98 && ay >= az * 0.98) y = -(nx * u + nz * v) / ny;
    else if (ax >= az) {
      y = u;
      x = -(ny * u + nz * v) / nx;
    } else z = -(nx * u + ny * v) / nz;
    return (x * d[0] + y * d[1] + z * d[2]) / Math.hypot(x, y, z);
  }

  #wall(x: number, y: number, z: number, nx: number, ny: number, nz: number, dx: number, dy: number, dz: number) {
    return this.rays.cast(x + nx * BODY, y + ny * BODY, z + nz * BODY, dx, dy, dz, 1) < 1;
  }

  #blocked(x: number, y: number, z: number, nx: number, ny: number, nz: number, qx: number, qy: number, qz: number, mx: number, my: number, mz: number) {
    const rays = this.rays;
    for (const h of nx * mx + ny * my + nz * mz > FLAT ? [BODY, LOW] : [BODY]) {
      const ax = x + nx * h, ay = y + ny * h, az = z + nz * h;
      if (rays.cast(ax, ay, az, qx + mx * h - ax, qy + my * h - ay, qz + mz * h - az, 1) < 1) return true;
    }
    return false;
  }

  // Whether a car, not just its middle, gets along a flight: its sides all the way, its wheels just after takeoff.
  #fits(x: number, y: number, z: number, nx: number, ny: number, nz: number, dx: number, dy: number, dz: number, path: number[]) {
    const rays = this.rays, sx = (ny * dz - nz * dy) * SIDES, sy = (nz * dx - nx * dz) * SIDES, sz = (nx * dy - ny * dx) * SIDES;
    let ax = x + nx * 0.4, ay = y + ny * 0.4, az = z + nz * 0.4;
    for (let q = 0; q < path.length; q += 3) {
      const ex = path[q] - ax, ey = path[q + 1] - ay, ez = path[q + 2] - az;
      if (rays.cast(ax + sx, ay + sy, az + sz, ex, ey, ez, 1) < 1 || rays.cast(ax - sx, ay - sy, az - sz, ex, ey, ez, 1) < 1) return false;
      if (q < 6 && rays.cast(ax - nx * 0.25, ay - ny * 0.25, az - nz * 0.25, ex, ey, ez, 1, this.#n) < 1 && this.#n[0] * dx + this.#n[1] * dy + this.#n[2] * dz < -0.4) return false;
      ax = path[q];
      ay = path[q + 1];
      az = path[q + 2];
    }
    return true;
  }

  // Where flights off node i in direction (dx, dy, dz) (a unit vector along the surface) land: the landing node and
  // the points on the way (3 each).
  // fine: at speeds in between, too.
  flights(i: number, dx: number, dy: number, dz: number, fastest: number, fine: boolean): Jump[] {
    const jumps = this.#flights(i, dx, dy, dz, fastest, JUMP_SPEEDS, 0);
    return fine ? [...jumps, ...this.#flights(i, dx, dy, dz, fastest, FINE_SPEEDS, 0.5)] : jumps;
  }

  #flights(i: number, dx: number, dy: number, dz: number, fastest: number, speeds: number[], set: number): Jump[] {
    const key = set + i * 512 + Math.round((dx + 1) * 3.5) * 64 + Math.round((dy + 1) * 3.5) * 8 + Math.round((dz + 1) * 3.5);
    let list = this.jumps.get(key);
    if (!list) this.jumps.set(key, (list = []));
    const P = this.p, o = i * 6, n = this.#m, rays = this.rays;
    // The slower ones are done already where it got here before.
    for (let q = list.tried ?? 0; q < speeds.length && speeds[q] <= fastest; q++) {
      const v = speeds[q];
      list.tried = q + 1;
      let x = P[o] + P[o + 3] * 0.4, y = P[o + 1] + P[o + 4] * 0.4, z = P[o + 2] + P[o + 5] * 0.4;
      const vx = dx * v, vz = dz * v;
      let vy = dy * v;
      const path: number[] = [];
      for (let t = 0, dt = 0; t < JUMP_TIME; t += dt) {
        dt = JUMP_PIECE / (v + Math.abs(vy));
        const hx = vx * dt, hy = vy * dt - 0.5 * GRAVITY * dt * dt, hz = vz * dt;
        const s = rays.cast(x, y, z, hx, hy, hz, 1, n, this.#part);
        if (s <= 1) {
          const hard = -(vx * n[0] + vy * n[1] + vz * n[2]);
          // Straight back down beside the takeoff, a wall, or too hard: no landing.
          if (hard > LAND_HARD || t < 0.1 || (n[1] < 0.35 && hard > 0.35 * v)) break;
          const qx = x + hx * s, qy = y + hy * s, qz = z + hz * s;
          const j = this.node(qx, qy, qz, n[0], n[1], n[2], this.#part[0]);
          if (j >= 0 && j !== i && this.#fits(P[o], P[o + 1], P[o + 2], P[o + 3], P[o + 4], P[o + 5], dx, dy, dz, path)) list.push({ to: j, cost: Math.hypot(qx - P[o], qy - P[o + 1], qz - P[o + 2]) * 1.15 + JUMP_COST + 2 * Math.max(0, hard - LAND_SOFT), v, path });
          break;
        }
        x += hx;
        y += hy;
        z += hz;
        vy -= GRAVITY * dt;
        path.push(x, y, z);
        if (y < -5) break;
      }
    }
    return list;
  }
}

function grow(leg: Leg, n: number) {
  n = Math.max(n, leg.cost.length * 2);
  const v = new Float32Array(n), c = new Float32Array(n).fill(Infinity), p = new Int32Array(n).fill(-1), d = new Uint8Array(n);
  c.set(leg.cost);
  v.set(leg.v);
  p.set(leg.prev);
  d.set(leg.done);
  leg.cost = c;
  leg.v = v;
  leg.prev = p;
  leg.done = d;
}

interface Leg {
  cost: Float32Array;
  // About how fast a car gets there, units/s.
  v: Float32Array;
  // From node, or -1 (a start of the leg); jumps keep their flight.
  prev: Int32Array;
  done: Uint8Array;
  flight: Map<number, { v: number; path: number[] }>;
  // The places just past the gates, kept apart: a cheaper way may get to the same place beside the gate.
  ends: Map<number, End>;
}

interface End {
  prev: number;
  cost: number;
  v: number;
  flight: { v: number; path: number[] } | null;
  gate: Gate;
}

// Room beside each node, in steps to the nearest edge or wall (at most ROOMY), kept as the walk finds it.
const ROOMY = 3;
function roomAt(s: Surface, i: number, memo: Map<number, number>) {
  let r = memo.get(i);
  if (r !== undefined) return r;
  r = ROOMY;
  for (let k = 0; k < 4 && r > 0; k++) {
    let j = i;
    for (let d = 1; d <= ROOMY; d++) {
      j = s.step(j, k);
      if (j < 0) {
        r = Math.min(r, d - 1);
        break;
      }
    }
  }
  memo.set(i, r);
  return r;
}

export interface WayOptions {
  // Wall ms it may take.
  ms?: number;
  // Cost added per place (nodes of ways that turned out undrivable), by node.
  avoid?: Float32Array;
  jumpCost?: number;
  ground?: number;
}

// The way from the start through each group's gates to the finish, or null (info.why says what stopped it).
export function findWay(s: Surface, groups: Gate[][], finish: Gate[], start: { x: number; y: number; z: number }, heading: [number, number, number], info: WayInfo = {}, opt: WayOptions = {}): WayPoint[] | null {
  const t0 = performance.now(), ms = opt.ms ?? 20_000, extraJump = (opt.jumpCost ?? JUMP_COST) - JUMP_COST, groundCost = opt.ground ?? GROUND_COST;
  info.legs = info.jumps = 0;
  if (!finish.length) return (info.why = 'no finish'), null;
  const n = new Float32Array(3), part = new Int32Array(1);
  const down = s.rays.cast(start.x, start.y + 0.8, start.z, 0, -1, 0, 400, n, part);
  const first = down < Infinity ? s.node(start.x, start.y + 0.8 - down, start.z, n[0], n[1], n[2], part[0]) : -1;
  if (first < 0) return (info.why = 'start'), null;
  // A start in mid-air: the car drops to where the way begins.
  const fall = down - 0.8;
  const room = new Map<number, number>();
  const P = s.p;
  const legs: Leg[] = [];
  const targets = [...groups.filter((g) => g.length), finish];
  let from = new Map<number, number>([[first, 0]]);
  // Node m steps back from i, across gates.
  const before = (l: number, i: number, m: number) => {
    for (; m > 0; m--) {
      let q = legs[l].prev[i];
      if (q < 0) {
        if (l === 0) return i;
        q = legs[--l].ends.get(i)?.prev ?? -1;
        if (q < 0) return i;
      }
      i = q;
    }
    return i;
  };
  // Where each leg starts from, and the gates, or places just past them, that nothing goes on from.
  const starts = [from], dead = targets.map(() => new Set<Gate | number>());
  let backs = 0;
  for (let l = 0; l < targets.length; l++) {
    from = starts[l];
    const gates = targets[l], blocks = clusters(gates), left = ms - (performance.now() - t0);
    let found: Map<number, number> | null = null, count = 0;
    // The best way first; failing that in time, any way, and then one that is only possible on paper.
    for (const [greed, loose, share] of [[GREED, false, 0.4], [GREED * 2, false, 0.6], [GREED * 2, true, 1]] as const) {
    const t1 = performance.now(), most = Math.max(LEG_MS, (left * share) / Math.max(1, (targets.length - l) * 0.5));
    count = 0;
    // Places and takeoffs off the road left to look at.
    let ground = loose ? OFF_ROAD * 3 : OFF_ROAD, scenery = ground * 2, leaps = ground / 6;
    const leg: Leg = { cost: new Float32Array(0), v: new Float32Array(0), prev: new Int32Array(0), done: new Uint8Array(0), flight: new Map(), ends: new Map() };
    grow(leg, s.size + 4096);
    legs[l] = leg;
    const away = (b: { min: ArrayLike<number>; max: ArrayLike<number> }, i: number) => {
      const o = i * 6, x = P[o], y = P[o + 1], z = P[o + 2];
      const ex = Math.max(b.min[0] - x, 0, x - b.max[0]), ey = Math.max(b.min[1] - y, 0, y - b.max[1]), ez = Math.max(b.min[2] - z, 0, z - b.max[2]);
      return ex * ex + ey * ey + ez * ez;
    };
    const h = (i: number) => {
      let m = Infinity;
      for (const b of blocks) m = Math.min(m, away(b, i));
      return greed * m ** 0.5;
    };
    const heap = new Heap();
    for (const [i, c] of from) {
      leg.cost[i] = c;
      leg.prev[i] = -1;
      leg.v[i] = l > 0 ? legs[l - 1].ends.get(i)!.v : fall > 3 ? Math.min(60, (2 * GRAVITY * fall) ** 0.5) : 0;
      heap.push(c + h(i), i);
    }
    // The search ends a little after the cheapest way through a gate: the next leg goes on from every way found.
    let least = Infinity;
    const launched = new Set<string>();
    const dirTo = (i: number): [number, number, number] | null => {
      let q = leg.prev[i], fl = leg.flight.get(i);
      if (q < 0) {
        // Across a gate, or at the start line.
        const end = l > 0 ? legs[l - 1].ends.get(i) : undefined;
        if (!end) return i === first ? heading : null;
        q = end.prev;
        fl = end.flight ?? undefined;
      }
      for (let d = 1; d < DIR_BACK && !fl; d++) {
        const b = leg.prev[q] ?? -1;
        if (b < 0) break;
        if ((fl = leg.flight.get(q))) break;
        q = b;
      }
      const a = fl && fl.path.length >= 6 ? fl.path.slice(-3) : [P[q * 6], P[q * 6 + 1], P[q * 6 + 2]];
      const dx = P[i * 6] - a[0], dy = P[i * 6 + 1] - a[1], dz = P[i * 6 + 2] - a[2], d = Math.hypot(dx, dy, dz) || 1;
      return [dx / d, dy / d, dz / d];
    };
    const reach = (i: number, j: number, c: number, v: number, fl: { v: number; path: number[] } | null) => {
      if (j >= leg.cost.length) grow(leg, s.size + 4096);
      // Through one of the leg's gates on the way?
      let hit: Gate | undefined;
      const a = i * 6, b = j * 6;
      if (fl) {
        const pts = [P[a], P[a + 1] + 0.4, P[a + 2], ...fl.path, P[b], P[b + 1] + 0.4, P[b + 2]];
        for (let q = 3; q < pts.length && !hit; q += 3) hit = through(blocks, pts[q - 3], pts[q - 2] + 0.3, pts[q - 1], pts[q], pts[q + 1] + 0.3, pts[q + 2]);
      } else hit = through(blocks, P[a] + P[a + 3] * BODY, P[a + 1] + P[a + 4] * BODY, P[a + 2] + P[a + 5] * BODY, P[b] + P[b + 3] * BODY, P[b + 1] + P[b + 4] * BODY, P[b + 2] + P[b + 5] * BODY);
      if (hit) {
        if (dead[l].has(hit) || dead[l].has(j) || c >= (leg.ends.get(j)?.cost ?? Infinity)) return;
        leg.ends.set(j, { prev: i, cost: c, v, flight: fl, gate: hit });
        least = Math.min(least, c);
        slack = dead[l].size ? WIDE : 15 + 0.06 * (least - base);
        return;
      }
      if (leg.done[j] || c >= leg.cost[j]) return;
      leg.cost[j] = c;
      leg.prev[j] = i;
      leg.v[j] = v;
      if (fl) leg.flight.set(j, fl);
      else leg.flight.delete(j);
      heap.push(c + h(j), j);
    };
    let base = Infinity;
    for (const c of from.values()) base = Math.min(base, c);
    let slack = 0;
    while (heap.k.length) {
      if (heap.k[0] > least + slack) break;
      const e = heap.pop();
      if ((++count & 255) === 0 && (performance.now() - t1 > most || performance.now() - t0 > ms)) break;
      const jump = e < 0, i = jump ? -e - 1 : e;
      const c0 = leg.cost[i];
      const dir = dirTo(i);
      if (jump) {
        if (!dir || (s.kind[i] && --leaps < 0)) continue;
        // One takeoff per few units of an edge, each way, and only where the surface ends ahead.
        const o6 = i * 6, spot = `${Math.floor(P[o6] / LAUNCH)},${Math.floor(P[o6 + 1] / LAUNCH)},${Math.floor(P[o6 + 2] / LAUNCH)},${Math.round(Math.atan2(dir[0], dir[2]) / (30 * RAD))}`;
        if (launched.has(spot)) continue;
        launched.add(spot);
        const fastest = loose ? Math.max(30, Math.min(130, (28 * (c0 + 5)) ** 0.5)) : Math.max(18, leg.v[i] * 1.12);
        const o = i * 6, nx = P[o + 3], ny = P[o + 4], nz = P[o + 5];
        for (const turn of s.kind[i] ? [0] : [0, -20 * RAD, 20 * RAD]) {
          const cs = Math.cos(turn), sn = Math.sin(turn);
          // Turned about the surface's normal.
          const wx = ny * dir[2] - nz * dir[1], wy = nz * dir[0] - nx * dir[2], wz = nx * dir[1] - ny * dir[0];
          for (const f of s.flights(i, dir[0] * cs + wx * sn, dir[1] * cs + wy * sn, dir[2] * cs + wz * sn, fastest, loose)) {
            const av = opt.avoid?.[f.to] ?? 0;
            // Slower than it gets there: braked for.
            reach(i, f.to, c0 + f.cost + extraJump + av + (turn ? 6 : 0) + slowed(leg.v[i], f.v), Math.min(leg.v[i], f.v), f);
          }
        }
        continue;
      }
      if (leg.done[i]) continue;
      leg.done[i] = 1;
      if (s.kind[i] === 2 ? --ground < 0 : s.kind[i] === 1 && --scenery < 0) continue;
      let edge = false, ahead = -1;
      const m1 = before(l, i, BEND_BACK), m2 = before(l, m1, BEND_BACK), v0 = leg.v[i];
      for (let k = 0; k < 8; k++) {
        const j = s.step(i, k);
        if (j === -1) {
          edge = true;
          if (dir) ahead = Math.max(ahead, s.along(i, k, dir));
        }
        if (j < 0) continue;
        const a = i * 6, b = j * 6;
        const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], d = Math.hypot(dx, dy, dz) || 1e-3;
        const ny = P[b + 4];
        let c = c0 + d * (1 + 1.6 / (1 + roomAt(s, j, room)) ** 2) * (s.kind[j] === 2 ? groundCost : s.kind[j] === 1 ? SCENERY_COST : 1) * (ny > 0.6 ? 1 : ny > 0 ? 1.35 : 1.6);
        if (dir) {
          const cos = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / d;
          if (cos < 0.3) c += TURN_COST * (0.3 - cos);
        }
        c += opt.avoid?.[j] ?? 0;
        // How fast a car gets there, and what the bend so far takes off that.
        let v = Math.sqrt(Math.max(9, v0 * v0 + 2 * (19.3 - 0.099 * v0 - (GRAVITY * dy) / d) * d));
        if (m2 !== m1) {
          const e = m1 * 6, f = m2 * 6;
          const px = P[e] - P[f], py = P[e + 1] - P[f + 1], pz = P[e + 2] - P[f + 2], qx = P[b] - P[e], qy = P[b + 1] - P[e + 1], qz = P[b + 2] - P[e + 2];
          const lp = Math.hypot(px, py, pz) || 1, lq = Math.hypot(qx, qy, qz) || 1;
          const turned = Math.acos(Math.max(-1, Math.min(1, (px * qx + py * qy + pz * qz) / (lp * lq))));
          // Bends out of the surface's plane (a loop, a dip) take no grip.
          const up = Math.abs((qx / lq - px / lp) * P[b + 3] + (qy / lq - py / lp) * ny + (qz / lq - pz / lp) * P[b + 5]);
          const most = holds(Math.max(0, turned - up - 0.12) / ((lp + lq) / 2));
          if (v > most) {
            c += slowed(v, most);
            v = most;
          }
        }
        if (!loose && ny < 0.3 && v < (ny < -0.3 ? CEILING_SPEED : WALL_SPEED)) continue;
        if (v < PACE) c += 0.5 * d * (PACE / Math.max(8, v) - 1);
        reach(i, j, c, v, null);
      }
      if (edge && ahead > 0.85) heap.push(c0 + JUMP_COST + extraJump + h(i), -i - 1);
    }
    if (leg.ends.size) {
      found = new Map([...leg.ends].map(([j, e]) => [j, e.cost]));
      break;
    }
    if (performance.now() - t0 > ms) break;
    }
    info.nodes = s.size;
    if (!found && l > 0 && backs++ < BACKS && performance.now() - t0 < ms) {
      // Nothing goes on from there: other gates of the last group, or other ways through its only one.
      const used = new Set([...legs[l - 1].ends.values()].map((e) => e.gate));
      if (used.size < targets[l - 1].length - [...dead[l - 1]].filter((d) => typeof d !== 'number').length) for (const g of used) dead[l - 1].add(g);
      else for (const j of legs[l - 1].ends.keys()) dead[l - 1].add(j);
      dead[l].clear();
      l -= 2;
      continue;
    }
    if (!found) return (info.why = `leg ${l} of ${targets.length}, ${count} looked at, ${performance.now() - t0 > ms ? 'out of time' : 'nowhere left'}`), null;
    info.legs = l + 1;
    starts[l + 1] = from = found;
  }
  // Back from the cheapest finish.
  let i = -1, bc = Infinity;
  for (const [j, c] of from) if (c < bc) {
    bc = c;
    i = j;
  }
  const rev: WayPoint[] = [];
  for (let l = legs.length - 1; l >= 0; l--) {
    const leg = legs[l];
    let gate = l, end = leg.ends.get(i);
    while (i >= 0) {
      const o = i * 6, q = end ? end.prev : leg.prev[i];
      if (q < 0 && l > 0) break;
      const wp: WayPoint = { x: P[o], y: P[o + 1], z: P[o + 2], nx: P[o + 3], ny: P[o + 4], nz: P[o + 5], air: false, v: 0, gate, node: i };
      gate = -1;
      rev.push(wp);
      const fl = end ? end.flight : leg.flight.get(i);
      end = undefined;
      if (fl && q >= 0) {
        info.jumps!++;
        const m = fl.path.length / 3;
        for (let a = m - 1; a >= 0; a--) rev.push({ x: fl.path[a * 3], y: fl.path[a * 3 + 1] - 0.4, z: fl.path[a * 3 + 2], nx: 0, ny: 1, nz: 0, air: true, v: a === 0 ? fl.v : 0, gate: -1, node: -1 });
      }
      i = q;
    }
  }
  if (fall > 3) for (let y = 0; y < fall; y += JUMP_PIECE) rev.push({ x: start.x, y: start.y - fall + Math.max(0.1, y), z: start.z, nx: 0, ny: 1, nz: 0, air: true, v: 0, gate: -1, node: -1 });
  return rev.reverse();
}



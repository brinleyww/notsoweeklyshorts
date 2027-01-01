import { ORIENT, orientIndex, validOrient } from '../../../competitions/src/bots/worker/rays';
import { bulletOrder } from './bulletorder';
import { bodyKey } from './layout';

export interface PlacedPart { id: number; x: number; y: number; z: number; rot: number; axis: number; always?: boolean }
// tris: 9 floats per triangle, v0, v1 - v0, v2 - v0, turned to world axes but relative to its part's origin.
// Suspension force follows the surface normal times the car's speed, so edges taken from rounded world
// coordinates are not good enough. part: index into origins (4 per part: x y z, body key).
// order: the triangles of a part count up in the order the game handles them.
// known: which cells (size metres, bit x + dims.x * (y + dims.y * z)) hold everything the full track has there.
export interface WorldTriangles { tris: Float32Array; part: Uint32Array; origins: Float32Array; order: Uint32Array; known?: KnownCells }
export interface KnownCells { min: [number, number, number]; size: number; dims: [number, number, number]; bits: Uint32Array }

// The track's collision triangles. near: only parts within `radius` metres of one of the path's points (xyz
// triples) are kept; the mountain and those marked `always` are in any case.
export function worldTriangles(
  trackParts: { id: number; vertices: Float32Array }[],
  parts: PlacedPart[],
  mountain: { vertices: ArrayLike<number>; offset: { x: number; y: number; z: number } } | null,
  near?: { path: ArrayLike<number>; radius: number },
): WorldTriangles {
  const mesh = new Map<number, { v: Float32Array; order?: Uint32Array }>();
  for (const p of trackParts) mesh.set(p.id, { v: p.vertices });
  const C = 32, cells = new Set<string>(), seen = new Set<string>();
  if (near) {
    const reach = Math.ceil((near.radius + 32) / C);
    for (let i = 0; i + 2 < near.path.length; i += 3) {
      const x = Math.floor(near.path[i] / C), y = Math.floor(near.path[i + 1] / C), z = Math.floor(near.path[i + 2] / C);
      const here = `${x},${y},${z}`;
      if (seen.has(here)) continue;
      seen.add(here);
      for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (let c = -reach; c <= reach; c++) cells.add(`${x + a},${y + b},${z + c}`);
    }
  }
  const keep: PlacedPart[] = [];
  let n = 0;
  for (const p of parts) {
    const m = mesh.get(p.id);
    if (!m || !validOrient(orientIndex(p.rot, p.axis))) continue;
    if (near && !p.always && !cells.has(`${Math.floor((p.x * 5) / C)},${Math.floor((p.y * 5) / C)},${Math.floor((p.z * 5) / C)}`)) continue;
    keep.push(p);
    n += m.v.length;
  }
  const mv = mountain ? mountain.vertices : [], mn = Math.floor(mv.length / 9) * 9;
  const tris = new Float32Array(n + mn), part = new Uint32Array((n + mn) / 9), origins = new Float32Array((keep.length + 1) * 4), order = new Uint32Array((n + mn) / 9);
  const f = Math.fround;
  let at = 0;
  const put = (v: ArrayLike<number>, i: number, R: ArrayLike<number>, r: number) => {
    const ax = f(v[i]), ay = f(v[i + 1]), az = f(v[i + 2]);
    for (let k = 0; k < 9; k += 3, at += 3) {
      const x = k ? f(f(v[i + k]) - ax) : ax, y = k ? f(f(v[i + k + 1]) - ay) : ay, z = k ? f(f(v[i + k + 2]) - az) : az;
      tris[at] = R[r] * x + R[r + 1] * y + R[r + 2] * z;
      tris[at + 1] = R[r + 3] * x + R[r + 4] * y + R[r + 5] * z;
      tris[at + 2] = R[r + 6] * x + R[r + 7] * y + R[r + 8] * z;
    }
  };
  const rank = (r: Uint32Array) => { const t = at / 9; for (let i = 0; i < r.length; i++) order[t + i] = t + r[i]; };
  keep.forEach((p, j) => {
    const m = mesh.get(p.id)!, v = m.v, r = orientIndex(p.rot, p.axis) * 9, x = p.x * 5, y = p.y * 5, z = p.z * 5;
    origins.set([x, y, z, bodyKey(x, y, z)], j * 4);
    part.fill(j, at / 9, (at + v.length) / 9);
    rank((m.order ??= bulletOrder(v)));
    for (let i = 0; i < v.length; i += 9) put(v, i, ORIENT, r);
  });
  if (mountain && mn) {
    const o = mountain.offset, j = keep.length;
    origins.set([o.x, o.y, o.z, bodyKey(o.x, o.y, o.z)], j * 4);
    part.fill(j, at / 9);
    rank(bulletOrder(mv));
    for (let i = 0; i < mn; i += 9) put(mv, i, ORIENT, 0);
  }
  return { tris, part, origins, order, known: near ? knownCells(near) : undefined };
}

const KNOWN_BITS = 1 << 18;
function knownCells(near: { path: ArrayLike<number>; radius: number }): KnownCells | undefined {
  const { path } = near, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < path.length; i++) { lo[i % 3] = Math.min(lo[i % 3], path[i]); hi[i % 3] = Math.max(hi[i % 3], path[i]); }
  if (!(hi[0] >= lo[0])) return undefined;
  let size = Math.max(8, near.radius / 3);
  const cells = (a: number) => Math.floor((hi[a] - lo[a] + 2 * near.radius) / size) + 1;
  while (cells(0) * cells(1) * cells(2) > KNOWN_BITS) size *= 1.25;
  const dims: [number, number, number] = [cells(0), cells(1), cells(2)], min: [number, number, number] = [lo[0] - near.radius, lo[1] - near.radius, lo[2] - near.radius];
  const bits = new Uint32Array(Math.ceil((dims[0] * dims[1] * dims[2]) / 32)), reach = Math.max(0, Math.floor(near.radius / size - 0.5)), seen = new Set<number>();
  for (let i = 0; i + 2 < path.length; i += 3) {
    const c = [0, 1, 2].map((a) => Math.floor((path[i + a] - min[a]) / size)), at = c[0] + dims[0] * (c[1] + dims[1] * c[2]);
    if (seen.has(at)) continue;
    seen.add(at);
    for (let x = c[0] - reach; x <= c[0] + reach; x++) for (let y = c[1] - reach; y <= c[1] + reach; y++) for (let z = c[2] - reach; z <= c[2] + reach; z++) {
      if (x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2]) continue;
      const k = x + dims[0] * (y + dims[1] * z);
      bits[k >> 5] |= 1 << (k & 31);
    }
  }
  return { min, size, dims, bits };
}

// Plain world-space triangles (9 floats each) as one body.
export function looseTriangles(world: Float32Array): WorldTriangles {
  const n = Math.floor(world.length / 9), tris = new Float32Array(n * 9);
  for (let i = 0; i < n * 9; i += 9) for (let a = 0; a < 3; a++) {
    tris[i + a] = world[i + a];
    tris[i + 3 + a] = world[i + 3 + a] - world[i + a];
    tris[i + 6 + a] = world[i + 6 + a] - world[i + a];
  }
  return { tris, part: new Uint32Array(n), origins: new Float32Array([0, 0, 0, 1]), order: Uint32Array.from({ length: n }, (_, i) => i) };
}

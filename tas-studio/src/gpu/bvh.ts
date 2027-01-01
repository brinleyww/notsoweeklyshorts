import type { WorldTriangles } from './world';

export interface Bvh {
  // 8 per node: min xyz, left child (the right one follows) or first triangle; max xyz, triangle count (0 for inner nodes).
  nodes: Float32Array;
  links: Uint32Array;
  // As WorldTriangles, in leaf order.
  tris: Float32Array;
  part: Uint32Array;
  origins: Float32Array;
  order: Uint32Array;
  nodeCount: number;
  triCount: number;
  depth: number;
}

const LEAF = 4, BINS = 12;

// Binned SAH; node boxes are in world space.
export function buildTriBvh(world: WorldTriangles): Bvh {
  const src = world.tris, n = (src.length / 9) | 0;
  const lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), cen = new Float32Array(n * 3);
  for (let t = 0, p = 0; t < n; t++) {
    const o = world.part[t] * 4;
    for (let a = 0; a < 3; a++, p++) {
      const i = t * 9 + a, x = src[i] + world.origins[o + a], y = x + src[i + 3], z = x + src[i + 6];
      const l = x < y ? (x < z ? x : z) : y < z ? y : z, h = x > y ? (x > z ? x : z) : y > z ? y : z;
      // A little slack covers the rounding of these sums.
      lo[p] = l - 1e-4; hi[p] = h + 1e-4; cen[p] = (l + h) * 0.5;
    }
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const cap = Math.max(1, 2 * n);
  const buf = new ArrayBuffer(cap * 32), nodes = new Float32Array(buf), links = new Uint32Array(buf);
  let used = 1, depth = 0;
  const bin = new Float64Array(BINS * 6), cnt = new Int32Array(BINS), rA = new Float64Array(BINS), rN = new Int32Array(BINS);
  const stack = [0, 0, n, 1];
  while (stack.length) {
    const d = stack.pop()!, e = stack.pop()!, s = stack.pop()!, node = stack.pop()!;
    if (d > depth) depth = d;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
    for (let k = s; k < e; k++) {
      const i = order[k] * 3;
      if (lo[i] < x0) x0 = lo[i]; if (lo[i + 1] < y0) y0 = lo[i + 1]; if (lo[i + 2] < z0) z0 = lo[i + 2];
      if (hi[i] > x1) x1 = hi[i]; if (hi[i + 1] > y1) y1 = hi[i + 1]; if (hi[i + 2] > z1) z1 = hi[i + 2];
      const a = cen[i], b = cen[i + 1], c = cen[i + 2];
      if (a < cx0) cx0 = a; if (b < cy0) cy0 = b; if (c < cz0) cz0 = c;
      if (a > cx1) cx1 = a; if (b > cy1) cy1 = b; if (c > cz1) cz1 = c;
    }
    const o = node * 8;
    nodes[o] = x0; nodes[o + 1] = y0; nodes[o + 2] = z0;
    nodes[o + 4] = x1; nodes[o + 5] = y1; nodes[o + 6] = z1;
    const count = e - s;
    if (count <= LEAF) {
      links[o + 3] = s; links[o + 7] = count;
      continue;
    }
    const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2, ext = axis === 0 ? ex : axis === 1 ? ey : ez;
    let mid = (s + e) >> 1;
    if (ext > 0) {
      const c0 = axis === 0 ? cx0 : axis === 1 ? cy0 : cz0, scale = BINS / ext;
      cnt.fill(0);
      for (let b = 0; b < BINS; b++) for (let a = 0; a < 3; a++) { bin[b * 6 + a] = Infinity; bin[b * 6 + 3 + a] = -Infinity; }
      for (let k = s; k < e; k++) {
        const i = order[k] * 3;
        let b = ((cen[i + axis] - c0) * scale) | 0;
        if (b >= BINS) b = BINS - 1;
        cnt[b]++;
        const q = b * 6;
        for (let a = 0; a < 3; a++) {
          if (lo[i + a] < bin[q + a]) bin[q + a] = lo[i + a];
          if (hi[i + a] > bin[q + 3 + a]) bin[q + 3 + a] = hi[i + a];
        }
      }
      let a0 = Infinity, a1 = Infinity, a2 = Infinity, a3 = -Infinity, a4 = -Infinity, a5 = -Infinity, c = 0;
      const add = (q: number) => {
        a0 = Math.min(a0, bin[q]); a1 = Math.min(a1, bin[q + 1]); a2 = Math.min(a2, bin[q + 2]);
        a3 = Math.max(a3, bin[q + 3]); a4 = Math.max(a4, bin[q + 4]); a5 = Math.max(a5, bin[q + 5]);
      };
      const area = () => { const x = a3 - a0, y = a4 - a1, z = a5 - a2; return x * y + y * z + z * x; };
      for (let b = BINS - 1; b > 0; b--) {
        if (cnt[b]) { add(b * 6); c += cnt[b]; }
        rN[b] = c; rA[b] = c ? area() : 0;
      }
      a0 = a1 = a2 = Infinity; a3 = a4 = a5 = -Infinity; c = 0;
      let best = Infinity, at = -1;
      for (let b = 0; b < BINS - 1; b++) {
        if (cnt[b]) { add(b * 6); c += cnt[b]; }
        if (!c || !rN[b + 1]) continue;
        const cost = area() * c + rA[b + 1] * rN[b + 1];
        if (cost < best) { best = cost; at = b + 1; }
      }
      if (at > 0) {
        let i = s, j = e - 1;
        while (i <= j) {
          let b = ((cen[order[i] * 3 + axis] - c0) * scale) | 0;
          if (b >= BINS) b = BINS - 1;
          if (b < at) i++;
          else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
        }
        if (i > s && i < e) mid = i;
      }
    }
    const left = used;
    used += 2;
    links[o + 3] = left; links[o + 7] = 0;
    stack.push(left, s, mid, d + 1, left + 1, mid, e, d + 1);
  }
  if (n === 0) { nodes.fill(0); nodes[0] = nodes[1] = nodes[2] = 1e30; nodes[4] = nodes[5] = nodes[6] = -1e30; links[3] = 0; links[7] = 0; }
  const tris = new Float32Array(Math.max(1, n) * 9), part = new Uint32Array(Math.max(1, n)), rank = new Uint32Array(Math.max(1, n));
  for (let k = 0; k < n; k++) {
    const i = order[k] * 9;
    for (let a = 0; a < 9; a++) tris[k * 9 + a] = src[i + a];
    part[k] = world.part[order[k]];
    rank[k] = world.order[order[k]];
  }
  return { nodes: nodes.slice(0, used * 8), links: links.slice(0, used * 8), tris, part, origins: world.origins, order: rank, nodeCount: used, triCount: n, depth };
}

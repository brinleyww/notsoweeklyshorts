// Single-threaded reference of one 1 ms tick of the game's car, for checking the shader against.
import { buildTriBvh, type Bvh } from './bvh';
import type { WorldTriangles } from './world';
import { bodyKey, CAR_STATE_FLOATS, CONTACT_FLOATS, CS, KEY_DOWN, KEY_LEFT, KEY_RESET, KEY_RIGHT, KEY_UP } from './layout';
import * as P from './params';

const fr = Math.fround;
const GROUND_KEY = bodyKey(0, 0, 0);
type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mad = (a: V3, b: V3, s: number): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const cross32 = (a: V3, b: V3): V3 => [fr(fr(a[1] * b[2]) - fr(a[2] * b[1])), fr(fr(a[2] * b[0]) - fr(a[0] * b[2])), fr(fr(a[0] * b[1]) - fr(a[1] * b[0]))];
const unit = (a: V3): V3 => mul(a, 1 / Math.sqrt(dot(a, a)));

export class RefWorld {
  readonly bvh: Bvh;
  constructor(world: WorldTriangles, readonly ground = true) { this.bvh = buildTriBvh(world); }

  // Nearest hit of from -> to as Bullet finds it: fraction (1 = none), normal facing the ray's start.
  ray(from: V3, to: V3, n: V3): number {
    const { nodes, links, tris, part, origins } = this.bvh;
    let best = 1, bi = -1;
    if (this.ground) {
      const a = from[1], b = to[1];
      if (a * b < 0) { best = a / (a - b); n[0] = 0; n[1] = a > 0 ? 1 : -1; n[2] = 0; }
    }
    const lo: V3 = [0, 0, 0], hi: V3 = [0, 0, 0];
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(from[k], to[k]); hi[k] = Math.max(from[k], to[k]); }
    const d = sub(to, from);
    const stack = [0];
    let flip = 1;
    while (stack.length) {
      const o = stack.pop()! * 8;
      if (nodes[o] > hi[0] || nodes[o + 4] < lo[0] || nodes[o + 1] > hi[1] || nodes[o + 5] < lo[1] || nodes[o + 2] > hi[2] || nodes[o + 6] < lo[2]) continue;
      const first = links[o + 3], count = links[o + 7];
      if (!count) { stack.push(first, first + 1); continue; }
      for (let t = first; t < first + count; t++) {
        const i = t * 9;
        const e1: V3 = [tris[i + 3], tris[i + 4], tris[i + 5]], e2: V3 = [tris[i + 6], tris[i + 7], tris[i + 8]];
        const N = cross32(e1, e2), g = part[t] * 4;
        const s: V3 = [from[0] - origins[g] - tris[i], from[1] - origins[g + 1] - tris[i + 1], from[2] - origins[g + 2] - tris[i + 2]];
        const da = dot(N, s), db = da + dot(N, d);
        if (da * db >= 0) continue;
        const f = da / (da - db);
        if (!(f < best)) continue;
        const tol = dot(N, N) * -0.0001;
        const p = mad(s, d, f), q1 = sub(e1, p), q2 = sub(e2, p), q0 = mul(p, -1);
        if (dot(cross(q0, q1), N) < tol || dot(cross(q1, q2), N) < tol || dot(cross(q2, q0), N) < tol) continue;
        let bn = -Infinity, bf = Infinity;
        for (let k = 0; k < 3; k++) {
          const inv = d[k] ? 1 / d[k] : 1e18, u = (Math.min(0, e1[k], e2[k]) - s[k]) * inv, v = (Math.max(0, e1[k], e2[k]) - s[k]) * inv;
          bn = Math.max(bn, Math.min(u, v)); bf = Math.min(bf, Math.max(u, v));
        }
        if (bn > bf) continue;
        best = f; bi = t; flip = da <= 0 ? -1 : 1;
      }
    }
    if (bi >= 0) {
      const i = bi * 9;
      const u = unit(cross32([tris[i + 3], tris[i + 4], tris[i + 5]], [tris[i + 6], tris[i + 7], tris[i + 8]]));
      n[0] = u[0] * flip; n[1] = u[1] * flip; n[2] = u[2] * flip;
    }
    return best;
  }

  near(lo: V3, hi: V3, out: number[]): void {
    const { nodes, links, tris, part, origins } = this.bvh;
    const stack = [0];
    while (stack.length) {
      const o = stack.pop()! * 8;
      if (nodes[o] > hi[0] || nodes[o + 4] < lo[0] || nodes[o + 1] > hi[1] || nodes[o + 5] < lo[1] || nodes[o + 2] > hi[2] || nodes[o + 6] < lo[2]) continue;
      const first = links[o + 3], count = links[o + 7];
      if (!count) { stack.push(first, first + 1); continue; }
      for (let t = first; t < first + count; t++) {
        const i = t * 9, g = part[t] * 4;
        let hit = true;
        for (let a = 0; a < 3 && hit; a++) {
          const x = tris[i + a] + origins[g + a], y = x + tris[i + 3 + a], z = x + tris[i + 6 + a];
          if (Math.min(x, y, z) > hi[a] || Math.max(x, y, z) < lo[a]) hit = false;
        }
        if (hit) out.push(t);
      }
    }
  }
}

function basis(q: number[]): number[] {
  const [x, y, z, w] = q, s = 2 / (x * x + y * y + z * z + w * w);
  const xs = x * s, ys = y * s, zs = z * s;
  return [1 - (y * ys + z * zs), x * ys - w * zs, x * zs + w * ys, x * ys + w * zs, 1 - (x * xs + z * zs), y * zs - w * xs, x * zs - w * ys, y * zs + w * xs, 1 - (x * xs + y * ys)];
}
const col = (m: number[], k: number): V3 => [m[k], m[k + 3], m[k + 6]];
const rot = (m: number[], v: readonly number[]): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const rotT = (m: number[], v: V3): V3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
const invInertia = (m: number[], t: V3): V3 => {
  const l = rotT(m, t);
  return rot(m, [l[0] * P.INV_INERTIA[0], l[1] * P.INV_INERTIA[1], l[2] * P.INV_INERTIA[2]]);
};
function integrateQuat(q: number[], w: V3, dt: number): number[] {
  let a = Math.sqrt(dot(w, w));
  if (a * dt > 0.785398185) a = 0.785398185 / dt;
  const k = a < 0.001 ? 0.5 * dt - dt * dt * dt * 0.020833333333 * a * a : Math.sin(0.5 * a * dt) / a;
  const x = w[0] * k, y = w[1] * k, z = w[2] * k, c = Math.cos(a * dt * 0.5), [X, Y, Z, W] = q;
  const r = [c * X + x * W + y * Z - z * Y, c * Y + y * W + z * X - x * Z, c * Z + z * W + x * Y - y * X, c * W - x * X - y * Y - z * Z];
  const l = 1 / Math.hypot(r[0], r[1], r[2], r[3]);
  return r.map((v) => v * l);
}

interface Simplex { w: V3[]; a: V3[] }
interface Closest { v: V3; a: V3; keep: number[]; inside: boolean }
function segment(s: Simplex, i: number, j: number): Closest {
  const p = s.w[i], d = sub(s.w[j], p), dd = dot(d, d);
  const t = dd > 0 ? Math.min(1, Math.max(0, -dot(p, d) / dd)) : 0;
  return { v: mad(p, d, t), a: mad(s.a[i], sub(s.a[j], s.a[i]), t), keep: t <= 0 ? [i] : t >= 1 ? [j] : [i, j], inside: false };
}
function triangle(s: Simplex, i: number, j: number, k: number): Closest {
  const a = s.w[i], b = s.w[j], c = s.w[k], ab = sub(b, a), ac = sub(c, a);
  const one = (q: number): Closest => ({ v: s.w[q], a: s.a[q], keep: [q], inside: false });
  const d1 = -dot(ab, a), d2 = -dot(ac, a), d3 = -dot(ab, b), d4 = -dot(ac, b), d5 = -dot(ab, c), d6 = -dot(ac, c);
  if (d1 <= 0 && d2 <= 0) return one(i);
  if (d3 >= 0 && d4 <= d3) return one(j);
  if (d1 * d4 - d3 * d2 <= 0 && d1 >= 0 && d3 <= 0) return segment(s, i, j);
  if (d6 >= 0 && d5 <= d6) return one(k);
  if (d5 * d2 - d1 * d6 <= 0 && d2 >= 0 && d6 <= 0) return segment(s, i, k);
  if (d3 * d6 - d5 * d4 <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return segment(s, j, k);
  const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2, f = 1 / (va + vb + vc), v = vb * f, w = vc * f;
  return { v: mad(mad(a, ab, v), ac, w), a: mad(mad(s.a[i], sub(s.a[j], s.a[i]), v), sub(s.a[k], s.a[i]), w), keep: [i, j, k], inside: false };
}
function closest(s: Simplex): Closest {
  const n = s.w.length;
  if (n === 1) return { v: s.w[0], a: s.a[0], keep: [0], inside: false };
  if (n === 2) return segment(s, 0, 1);
  if (n === 3) return triangle(s, 0, 1, 2);
  let best: Closest | null = null;
  for (const [i, j, k, o] of [[0, 1, 2, 3], [0, 2, 3, 1], [0, 3, 1, 2], [1, 3, 2, 0]]) {
    const N = cross(sub(s.w[j], s.w[i]), sub(s.w[k], s.w[i]));
    const so = -dot(s.w[i], N), sd = dot(sub(s.w[o], s.w[i]), N);
    // Flat simplices (parallel edges) have sides of rounding noise: under a millimetre thick, try every face.
    if (so * sd >= 0 && sd * sd > 1e-6 * dot(N, N)) continue;
    const c = triangle(s, i, j, k);
    if (!best || dot(c.v, c.v) < dot(best.v, best.v)) best = c;
  }
  return best ?? { v: [0, 0, 0], a: [0, 0, 0], keep: [0, 1, 2, 3], inside: true };
}

export interface HullHit { n: V3; b: V3; d: number; deep?: boolean }
// Closest points of the chassis hull (world corners, axes the car's) and a triangle; margins included in d. null: too far.
export function hullTriangle(hull: V3[], tri: V3[], axes: V3[]): HullHit | null {
  const margin = P.HULL_MARGIN + P.MESH_MARGIN, reach = margin + P.CONTACT_BREAKING;
  let axis: V3 = [0, 1, 0], sq = 1e18;
  const s: Simplex = { w: [], a: [] };
  let c: Closest | null = null, overlap = false;
  for (let it = 0; it < 32; it++) {
    let a = hull[0], m = Infinity;
    for (const h of hull) { const e = dot(h, axis); if (e < m) { m = e; a = h; } }
    let b = tri[0]; m = -Infinity;
    for (const t of tri) { const e = dot(t, axis); if (e > m) { m = e; b = t; } }
    const w = sub(a, b), delta = dot(axis, w);
    if (delta > 0 && delta * delta > sq * reach * reach) return null;
    if (s.w.some((q) => q[0] === w[0] && q[1] === w[1] && q[2] === w[2])) break;
    if (sq - delta <= sq * 1e-6) break;
    s.w.push(w); s.a.push(a);
    const n = closest(s);
    if (n.inside) { overlap = true; break; }
    s.w = n.keep.map((k) => s.w[k]); s.a = n.keep.map((k) => s.a[k]);
    const l = dot(n.v, n.v);
    c = n;
    if (l < 1e-6) { overlap = true; break; }
    const prev = sq;
    sq = l; axis = n.v;
    if (prev - sq <= 1.1920929e-7 * prev) break;
  }
  if (!overlap && c) {
    const d = Math.sqrt(dot(c.v, c.v)), n = mul(c.v, 1 / d);
    if (d > reach) return null;
    return { n, b: mad(mad(c.a, c.v, -1), n, P.MESH_MARGIN), d: d - margin };
  }
  // Cores overlap: the least push along the triangle's normal, the car's axes or their products with the
  // triangle's edges stands in for Bullet's EPA. The hull is close enough to a box for that.
  const E = [sub(tri[1], tri[0]), sub(tri[2], tri[1]), sub(tri[0], tri[2])], cand: V3[] = [cross(E[0], E[1]), ...axes];
  for (const e of E) for (const x of axes) cand.push(cross(e, x));
  let depth = Infinity, n: V3 = [0, 1, 0], a = hull[0];
  for (const c of cand) {
    const l = Math.sqrt(dot(c, c));
    if (l < 1e-4) continue;
    const N = mul(c, 1 / l), t = tri.map((v) => dot(N, v)), h = hull.map((v) => dot(N, v));
    const lo = Math.min(...h), hi = Math.max(...h), up = Math.max(...t) - lo, down = hi - Math.min(...t);
    if (up < depth) { depth = up; n = N; a = hull[h.indexOf(lo)]; }
    if (down < depth) { depth = down; n = mul(N, -1); a = hull[h.indexOf(hi)]; }
  }
  return { n, b: mad(mad(a, n, depth), n, P.MESH_MARGIN), d: -depth - margin, deep: true };
}

export interface TickInfo { contacts: number; overlap: boolean }

export class CarRef {
  readonly s: Float32Array;
  readonly info: TickInfo = { contacts: 0, overlap: false };
  constructor(readonly world: RefWorld, state: Float32Array) { this.s = state.slice(0, CAR_STATE_FLOATS); }

  step(keys: number): void {
    const s = this.s, D = P.DT;
    const get = (o: number): V3 => [s[o], s[o + 1], s[o + 2]];
    const put = (o: number, v: V3) => { s[o] = v[0]; s[o + 1] = v[1]; s[o + 2] = v[2]; };
    let pos = get(CS.POS), v = get(CS.VEL), w = get(CS.ANG);
    let q = [s[CS.QUAT], s[CS.QUAT + 1], s[CS.QUAT + 2], s[CS.QUAT + 3]];
    let R = basis(q);
    if (s[CS.FINISHED]) keys = 0;
    const up = (keys & KEY_UP) !== 0, left = (keys & KEY_LEFT) !== 0, down = (keys & KEY_DOWN) !== 0, right = (keys & KEY_RIGHT) !== 0;
    s[CS.FRAME]++;

    // Downforce grows with the speed along the car's nose.
    const down05 = Math.abs(dot(v, col(R, 2))) * 0.05 * P.INV_MASS;
    v = mad(v, col(R, 1), -down05).map(fr) as V3;

    const wc = s[CS.WHEELS], grounded = wc !== 0, speed = s[CS.SPEED];
    const spinDamp = !grounded && down ? P.DAMP_AIR_BRAKE : P.DAMP;
    let engineOff = true;
    if (!grounded) {
      const t = fr(s[CS.AIR] + D);
      s[CS.AIR] = t;
      if (t > fr(0.2)) { s[CS.AIR] = 0.2; s[CS.LAND] = 0.2; } else engineOff = s[CS.LAND] !== 0;
    } else {
      s[CS.AIR] = 0;
      s[CS.LAND] = Math.max(0, fr(s[CS.LAND] - D));
      engineOff = s[CS.LAND] !== 0;
    }
    let engine = up && !engineOff ? P.ENGINE : 0, brake = 0;
    if (down) {
      if (grounded && speed <= 1) engine = Math.min(0, Math.max(-2000, (speed / 100 + 1) * -2000));
      else brake = P.BRAKE;
    }

    let lx = dot(v, col(R, 0)), lz = dot(v, col(R, 2));
    const ll = Math.hypot(lx, lz);
    if (ll !== 0) { lx /= ll; lz /= ll; }
    let assist = (wc & 3) !== 0 ? Math.min(1, Math.max(0, speed / 30)) * (Math.PI / 2 - (Math.atan2(-lz, -lx) + Math.PI)) : 0;
    assist = Math.min(0.410258055, Math.max(-0.410258055, assist));
    let st = s[CS.STEER];
    if (left && !right) st = Math.min(1, st + 0.01);
    else if (right && !left) st = Math.max(-1, st - 0.01);
    else if (st > 0) st = Math.max(0, st - 0.01);
    else if (st < 0) st = Math.min(0, st + 0.01);
    s[CS.STEER] = st;
    const input = (155 / Math.pow(Math.max(46, Math.abs(speed)), 1.55)) * s[CS.STEER];
    let steer = assist < 0 && input < 0 ? Math.min(assist, input) : assist > 0 && input > 0 ? Math.max(assist, input) : assist + input;
    const stiff = [0, 1, 2, 3].map((k) => (s[CS.SUSP + k] < fr(-0.2) ? 200 : 50));

    // The game wakes the parts of the car's 20 m cell (and 3 m around it) before it handles a reset, so for the
    // tick of a reset to elsewhere the car meets no track.
    let blind = false;
    if (keys & KEY_RESET) {
      if (!s[CS.RESET_HELD] && s[CS.HAS_RESPAWN]) {
        const to = get(CS.RESPAWN);
        blind = to.some((x, a) => { const c = Math.floor(pos[a] / 20) * 20; return x < c - 3 || x > c + 23; });
        pos = to;
        q = [s[CS.RESPAWN + 3], s[CS.RESPAWN + 4], s[CS.RESPAWN + 5], s[CS.RESPAWN + 6]];
        R = basis(q);
        v = [0, 0, 0]; w = [0, 0, 0];
        steer = 0;
      }
      s[CS.RESET_HELD] = 1;
    } else s[CS.RESET_HELD] = 0;

    v = mul(v, P.DAMP).map(fr) as V3;
    w = mul(w, spinDamp).map(fr) as V3;

    // Contacts and the solver use the pose before this tick's move.
    this.#collide(pos, q, R, blind);
    const push: V3 = [0, 0, 0], turn: V3 = [0, 0, 0];
    [v, w] = this.#solve(pos, R, v, w, push, turn);
    if (push[0] || push[1] || push[2] || turn[0] || turn[1] || turn[2]) {
      pos = mad(pos, push, D).map(fr) as V3;
      q = integrateQuat(q, mul(turn, P.SPLIT_TURN), D);
    }
    pos = [fr(pos[0] + fr(D * v[0])), fr(pos[1] + fr(D * v[1])), fr(pos[2] + fr(D * v[2]))];
    q = integrateQuat(q, w, D).map(fr);
    R = basis(q);

    const X = col(R, 0), Y = col(R, 1), Z = col(R, 2);
    let kmh = Math.sqrt(dot(v, v)) * fr(3.6);
    if (dot(Z, v) < 0) kmh = -kmh;
    s[CS.SPEED] = kmh;
    const sn = Math.sin(steer), cs = Math.cos(steer);
    const hits: ({ p: V3; n: V3; force: number; fwd: V3; side: V3; fi: number; si: number; skid: number } | null)[] = [];
    let bits = 0;
    const dir = mul(Y, -1);
    for (let k = 0; k < 4; k++) {
      const hard = rot(R, P.WHEELS[k]);
      for (let a = 0; a < 3; a++) hard[a] = fr(hard[a] + pos[a]);
      const len = P.REST + P.RADIUS, to = mad(hard, dir, len).map(fr) as V3, n: V3 = [0, 0, 0];
      const f = blind ? 1 : this.world.ray(hard, to, n);
      if (f >= 1) { s[CS.SUSP + k] = P.REST; hits.push(null); continue; }
      bits |= 1 << k;
      const susp = fr(f * len - P.RADIUS), p: V3 = [hard[0] * (1 - f) + to[0] * f, hard[1] * (1 - f) + to[1] * f, hard[2] * (1 - f) + to[2] * f].map(fr) as V3;
      s[CS.SUSP + k] = susp;
      const nd = dot(n, dir);
      let rel = 0, inv = 10;
      if (nd < fr(-0.1)) {
        inv = -1 / nd;
        rel = inv * dot(n, [v[0] + (w[1] * (p[2] - pos[2]) - w[2] * (p[1] - pos[1])), v[1] + (w[2] * (p[0] - pos[0]) - w[0] * (p[2] - pos[2])), v[2] + (w[0] * (p[1] - pos[1]) - w[1] * (p[0] - pos[0]))]);
      }
      const force = Math.max(0, (stiff[k] * (P.REST - susp) * inv - (rel < 0 ? P.DAMP_COMPRESS : P.DAMP_RELAX) * rel) / P.INV_MASS);
      const axle: V3 = k < 2 ? mad(mul(X, -cs), Z, sn) : mul(X, -1);
      const side = unit(mad(axle, n, -dot(axle, n))), fwd = unit(cross(n, side));
      hits.push({ p, n, force: Math.min(force, 1e6), fwd, side, fi: 0, si: 0, skid: 1 });
    }
    s[CS.WHEELS] = bits;
    const kick = (j: V3, r: V3) => {
      v = mad(v, j, P.INV_MASS).map(fr) as V3;
      const dw = invInertia(R, cross(r, j));
      w = [fr(w[0] + dw[0]), fr(w[1] + dw[1]), fr(w[2] + dw[2])];
    };
    for (const h of hits) if (h) kick(mul(h.n, h.force * D), sub(h.p, pos));
    hits.forEach((h, k) => {
      if (!h) return;
      const r = sub(h.p, pos), vel = sub(v, cross(r, w));
      const rs = cross(r, h.side), rf = cross(r, h.fwd);
      h.si = (-0.2 * dot(h.side, vel)) / (P.INV_MASS + dot(rs, invInertia(R, rs)));
      const E = k >= 2 ? engine : 0;
      if (E !== 0) h.fi = D * E;
      else h.fi = Math.min(brake, Math.max(-brake, -dot(h.fwd, vel) / (P.INV_MASS + dot(rf, invInertia(R, rf)))));
      const most = D * h.force * P.FRICTION_SLIP, sum = h.fi * h.fi * 0.25 + h.si * h.si;
      if (sum > most * most) h.skid = most / Math.sqrt(sum);
    });
    for (const h of hits) {
      if (!h) continue;
      const cut = h.si !== 0 ? h.skid : 1, r = sub(h.p, pos);
      if (h.fi) kick(mul(h.fwd, h.fi * cut), r);
      if (h.si) kick(mul(h.side, h.si * cut), mad(r, Y, -dot(Y, r) * (1 - P.ROLL_INFLUENCE)));
    }
    put(CS.POS, pos); put(CS.VEL, v); put(CS.ANG, w);
    for (let k = 0; k < 4; k++) s[CS.QUAT + k] = q[k];
  }

  #collide(pos: V3, q: number[], R: number[], blind: boolean): void {
    const s = this.s;
    this.info.contacts = 0; this.info.overlap = false;
    const half: V3 = [0, 0, 0], mid: V3 = [0, 0, 0];
    for (let a = 0; a < 3; a++) { half[a] = (P.HULL_HI[a] - P.HULL_LO[a]) / 2 + P.HULL_MARGIN; mid[a] = (P.HULL_HI[a] + P.HULL_LO[a]) / 2; }
    const c = rot(R, mid), lo: V3 = [0, 0, 0], hi: V3 = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      const e = Math.abs(R[a * 3]) * half[0] + Math.abs(R[a * 3 + 1]) * half[1] + Math.abs(R[a * 3 + 2]) * half[2] + P.MESH_MARGIN;
      lo[a] = pos[a] + c[a] - e; hi[a] = pos[a] + c[a] + e;
    }
    const found: number[] = [];
    if (!blind) this.world.near(lo, hi, found);
    const lowGround = this.world.ground && lo[1] < P.CONTACT_BREAKING;
    if (!found.length && !lowGround && !s[CS.MANIFOLDS] && !s[CS.MANIFOLDS + 2]) return;
    const hull = P.HULL.map((h) => { const r = rot(R, h); return [r[0] + pos[0], r[1] + pos[1], r[2] + pos[2]] as V3; });
    const { tris, part, origins, order } = this.world.bvh;
    found.sort((a, b) => order[a] - order[b]);
    for (const t of found) {
      const i = t * 9, g = part[t] * 4, v0: V3 = [tris[i] + origins[g], tris[i + 1] + origins[g + 1], tris[i + 2] + origins[g + 2]];
      const h = hullTriangle(hull, [v0, [v0[0] + tris[i + 3], v0[1] + tris[i + 4], v0[2] + tris[i + 5]], [v0[0] + tris[i + 6], v0[1] + tris[i + 7], v0[2] + tris[i + 8]]], [col(R, 0), col(R, 1), col(R, 2)]);
      if (h?.deep) this.info.overlap = true;
      if (h && h.d <= P.CONTACT_BREAKING) this.#add(origins[g + 3], h, pos, R);
    }
    if (lowGround) {
      let a = hull[0];
      for (const h of hull) if (h[1] < a[1]) a = h;
      const d = a[1] - P.HULL_MARGIN;
      if (d < P.CONTACT_BREAKING) this.#add(GROUND_KEY, { n: [0, 1, 0], b: [a[0], 0, a[2]], d }, pos, R);
    }
    this.#refresh(pos, R);
  }

  #add(key: number, h: HullHit, pos: V3, R: number[]): void {
    const s = this.s;
    let m = -1;
    for (let k = 0; k < 2 && m < 0; k++) if (s[CS.MANIFOLDS + k * 2] > 0 && s[CS.MANIFOLDS + k * 2 + 1] === key) m = k;
    for (let k = 0; k < 2 && m < 0; k++) if (!s[CS.MANIFOLDS + k * 2]) m = k;
    if (m < 0) m = 1;
    s[CS.MANIFOLDS + m * 2 + 1] = key;
    const local = rotT(R, sub(mad(h.b, h.n, h.d), pos)), base = CS.CONTACTS + m * 4 * CONTACT_FLOATS;
    const n = s[CS.MANIFOLDS + m * 2], at = (k: number): V3 => { const o = base + k * CONTACT_FLOATS; return [s[o], s[o + 1], s[o + 2]]; };
    let slot = -1, near = P.CONTACT_BREAKING * P.CONTACT_BREAKING;
    for (let k = 0; k < n; k++) { const e = sub(at(k), local), d = dot(e, e); if (d < near) { near = d; slot = k; } }
    const fresh = slot < 0;
    if (fresh) {
      if (n < 4) { slot = n; s[CS.MANIFOLDS + m * 2] = n + 1; } else {
        // Bullet keeps the deepest point and the biggest quad.
        let deepest = -1, dd = h.d;
        for (let k = 0; k < 4; k++) { const e = s[base + k * CONTACT_FLOATS + 11]; if (e < dd) { dd = e; deepest = k; } }
        const area = (a: V3, b: V3, c: V3, d: V3) => { const x = cross(sub(a, b), sub(c, d)); return dot(x, x); };
        const r = [
          deepest !== 0 ? area(local, at(1), at(3), at(2)) : 0,
          deepest !== 1 ? area(local, at(0), at(3), at(2)) : 0,
          deepest !== 2 ? area(local, at(0), at(3), at(1)) : 0,
          deepest !== 3 ? area(local, at(0), at(2), at(1)) : 0,
        ];
        slot = 0;
        for (let k = 1; k < 4; k++) if (r[k] > r[slot]) slot = k;
      }
    }
    const o = base + slot * CONTACT_FLOATS;
    for (let a = 0; a < 3; a++) { s[o + a] = local[a]; s[o + 4 + a] = h.b[a]; s[o + 8 + a] = h.n[a]; }
    s[o + 11] = h.d;
    if (fresh) { s[o + 3] = 0; s[o + 7] = 0; }
  }

  #refresh(pos: V3, R: number[]): void {
    const s = this.s, lim = P.CONTACT_BREAKING;
    for (let m = 0; m < 2; m++) {
      let n = s[CS.MANIFOLDS + m * 2];
      const base = CS.CONTACTS + m * 4 * CONTACT_FLOATS;
      for (let k = n - 1; k >= 0; k--) {
        const o = base + k * CONTACT_FLOATS;
        const a = rot(R, [s[o], s[o + 1], s[o + 2]]), N: V3 = [s[o + 8], s[o + 9], s[o + 10]];
        const e: V3 = [a[0] + pos[0] - s[o + 4], a[1] + pos[1] - s[o + 5], a[2] + pos[2] - s[o + 6]], d = dot(e, N), t = mad(e, N, -d);
        s[o + 11] = d;
        if (d > lim || dot(t, t) > lim * lim) {
          n--;
          s.copyWithin(o, base + n * CONTACT_FLOATS, base + (n + 1) * CONTACT_FLOATS);
        }
      }
      s[CS.MANIFOLDS + m * 2] = n;
      this.info.contacts += n;
    }
  }

  #solve(pos: V3, R: number[], v: V3, w: V3, push: V3, turn: V3): [V3, V3] {
    const s = this.s, M = P.INV_MASS;
    let dv: V3 = [0, 0, 0], dw: V3 = [0, 0, 0];
    const ext: V3 = [v[0], v[1] + P.GRAVITY_DV, v[2]];
    const rows: { o: number; n: V3; rn: V3; in: V3; jn: number; rhs: number; pen: number; ln: number; pn: number; t: V3; rt: V3; it: V3; jt: number; rt0: number; lt: number }[] = [];
    for (let m = 0; m < 2; m++) for (let k = 0; k < s[CS.MANIFOLDS + m * 2]; k++) {
      const o = CS.CONTACTS + (m * 4 + k) * CONTACT_FLOATS;
      // The game's manifolds have a processing threshold of 0: points still apart are kept but not solved.
      if (s[o + 11] > 0) continue;
      const r = rot(R, [s[o], s[o + 1], s[o + 2]]), n: V3 = [s[o + 8], s[o + 9], s[o + 10]], d = s[o + 11];
      const rn = cross(r, n), jIn = invInertia(R, rn), jn = 1 / (M + dot(rn, jIn));
      const ln = s[o + 3] * P.WARM_START;
      const vel = sub(mad(ext, dv, 1), cross(r, mad(w, dw, 1)));
      dv = mad(dv, n, ln * M); dw = mad(dw, jIn, ln);
      const e = -(dot(n, ext) + dot(rn, w)), split = d <= P.SPLIT_LIMIT;
      const pe = (-d * (split ? P.ERP_SPLIT : P.ERP)) / P.DT;
      let t = mad(vel, n, -dot(vel, n));
      const tt = dot(t, t);
      if (tt > 1.1920929e-7) t = mul(t, 1 / Math.sqrt(tt));
      else t = Math.abs(n[2]) > Math.SQRT1_2 ? unit([0, -n[2], n[1]]) : unit([-n[1], n[0], 0]);
      const rt = cross(r, t), it = invInertia(R, rt), jt = 1 / (M + dot(rt, it)), lt = s[o + 7] * P.WARM_START;
      const rt0 = -(dot(t, ext) + dot(rt, w)) * jt;
      dv = mad(dv, t, lt * M); dw = mad(dw, it, lt);
      rows.push({ o, n, rn, in: jIn, jn, rhs: (split ? e : e + pe) * jn, pen: split ? pe * jn : 0, ln, pn: 0, t, rt, it, jt, rt0, lt });
    }
    if (rows.length) {
      let pv: V3 = [0, 0, 0], pw: V3 = [0, 0, 0];
      for (let i = 0; i < P.SOLVER_ITERATIONS; i++) for (const r of rows) {
        if (!r.pen) continue;
        const x = Math.max(0, r.pn + r.pen - (dot(r.n, pv) + dot(r.rn, pw)) * r.jn), k = x - r.pn;
        r.pn = x; pv = mad(pv, r.n, k * M); pw = mad(pw, r.in, k);
      }
      for (let i = 0; i < P.SOLVER_ITERATIONS; i++) {
        for (const r of rows) {
          const x = Math.max(0, r.ln + r.rhs - (dot(r.n, dv) + dot(r.rn, dw)) * r.jn), k = x - r.ln;
          r.ln = x; dv = mad(dv, r.n, k * M); dw = mad(dw, r.in, k);
        }
        for (const r of rows) {
          if (!(r.ln > 0)) continue;
          const x = Math.min(r.ln, Math.max(-r.ln, r.lt + r.rt0 - (dot(r.t, dv) + dot(r.rt, dw)) * r.jt)), k = x - r.lt;
          r.lt = x; dv = mad(dv, r.t, k * M); dw = mad(dw, r.it, k);
        }
      }
      for (const r of rows) { s[r.o + 3] = r.ln; s[r.o + 7] = r.lt; }
      for (let a = 0; a < 3; a++) { push[a] = pv[a]; turn[a] = pw[a]; }
    }
    return [mad(ext, dv, 1).map(fr) as V3, mad(w, dw, 1).map(fr) as V3];
  }
}

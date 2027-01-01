// Exact stand-ins for two of the physics' own functions, working in its memory: a wheel's ray, and the check of the car's
// body against one piece of track. Anything out of the ordinary goes to the originals.
@external("g", "ray") declare function realRay(rc: i32, from: i32, to: i32, out: i32): i32;
@external("g", "tri") declare function realTri(cb: i32, v: i32, part: i32, index: i32): void;
// @ts-ignore
@external("g", "near") declare function realNear(pair: i32, disp: i32, info: i32): void;
// The block (from the physics' own malloc): header, the objects awake, the short lists, and every piece met so far in the form
// the lists are made from, which the next tries meet again.
const TB: i32 = 104, HULL: i32 = 1536, OBJS: i32 = 2560, MAXO: i32 = 160, OB: i32 = 64, SLOT: i32 = OBJS + MAXO * OB, SCAP: i32 = 508, GROUP: i32 = 352, SIDS: i32 = 32, SGR: i32 = SIDS + SCAP * 4 + 16, SB: i32 = SGR + (SCAP / 4) * GROUP, BODY: i32 = 4, HEADS: i32 = 1024, HEAD: i32 = SLOT + 5 * SB, POOL: i32 = HEAD + HEADS * 4, POOLB: i32 = 6 << 20;
const PAGES: i32 = 131072, NOTES: i32 = 2048, MARK: i32 = POOL + POOLB, NOTE: i32 = MARK + PAGES;
export const KEYS: i32 = 256, KEYBUF: i32 = NOTE + NOTES * 4, RES: i32 = KEYBUF + KEYS;
export const SPOTS: i32 = 64, SPOT: i32 = RES + KEYS * 40;
export function blockBytes(): i32 { return SPOT + 16 + SPOTS * 16; }
// The pages (4 KB) written since wipe(): how many, and the list of them. lost: there were too many to note.
let noted: i32 = 0, lost: bool = false;
export function notes(): i32 { return lost ? -1 : noted; }
export function noteList(): i32 { return H + NOTE; }
export function wipe(whole: bool): void {
  if (whole || lost) memory.fill(H + MARK, 0, PAGES); else for (let k = 0; k < noted; k++) store<u8>(H + MARK + I(H + NOTE + (k << 2)), 0);
  noted = 0; lost = false;
}
// @ts-ignore
@inline export function touch(p: i32): void { const q = p >>> 12; if (q >= PAGES || !load<u8>(H + MARK + q)) note(q); }
function note(q: i32): void {
  if (q >= PAGES || noted == NOTES) { lost = true; return; }
  store<u8>(H + MARK + q, 1); store<i32>(H + NOTE + (noted++ << 2), q);
}
const BIG: f32 = 1e18, EPS: f32 = -0.0000999999975;
const PAD: f32 = 0.12, AHEAD: f32 = 0.014;
export let H: i32 = 0;
export let car: i32 = 0;
// Header: 0..8 where the cells were last woken, 12 broadphase, 16 objects, 20 bad, 24 plane, 28..36 middle of the list, 40 triangles in it, 44 next slot.
export function setup(block: i32, carPtr: i32): void { H = block; car = carPtr; memory.fill(block, 0, OBJS); empty(); wipe(true); hull(); store<f32>(block, NaN); drop(); }
// @ts-ignore
@inline export function I(p: i32): i32 { return load<i32>(p); }
// @ts-ignore
@inline export function F(p: i32): f32 { return load<f32>(p); }
// Look at what is awake again before trusting the lists.
export function forget(): void { store<f32>(H, NaN); }
// The body's corners, four side by side: x, y and z of 64 at most. points: none of them when it is another kind of body.
let points: i32 = 0;
function hull(): void {
  points = 0;
  const s = I(I(car + 36) + 192);
  if (I(s + 4) != 4 || I(s + 96) > 64) return;
  const n = I(s + 96), data = I(s + 104), to = (n + 3) & ~3;
  for (let k = 0; k < to; k++) { const q = data + (k < n ? k : 0) * 16; for (let a = 0; a < 3; a++) store<f32>(H + HULL + (k >> 2) * 48 + a * 16 + ((k & 3) << 2), F(q + a * 4)); }
  points = to >> 2;
}
// How far along (u, v, w) the body reaches, seen from its own middle: into low and high.
let low: f32 = 0, high: f32 = 0;
// @ts-ignore
@inline function reachOf(u: f32, v: f32, w: f32): void {
  const U = f32x4.splat(u), V = f32x4.splat(v), W = f32x4.splat(w);
  let lo = f32x4.splat(Infinity), hi = f32x4.splat(-Infinity);
  for (let q = H + HULL, e = q + points * 48; q < e; q += 48) { const g = f32x4.add(f32x4.add(f32x4.mul(v128.load(q), U), f32x4.mul(v128.load(q, 16), V)), f32x4.mul(v128.load(q, 32), W)); lo = f32x4.min(lo, g); hi = f32x4.max(hi, g); }
  low = min(min(f32x4.extract_lane(lo, 0), f32x4.extract_lane(lo, 1)), min(f32x4.extract_lane(lo, 2), f32x4.extract_lane(lo, 3))); high = max(max(f32x4.extract_lane(hi, 0), f32x4.extract_lane(hi, 1)), max(f32x4.extract_lane(hi, 2), f32x4.extract_lane(hi, 3)));
}
function drop(): void { seen = -1; for (let k = 0; k < 5; k++) store<f32>(H + SLOT + k * SB, Infinity); }

let same: bool = false;
function walk(n: i32): void {
  if (!n) return;
  const c1 = I(n + 40);
  if (c1) { walk(I(n + 36)); walk(c1); return; }
  const px = I(n + 36);
  if (!load<u16>(px + 4) || !(load<u16>(px + 6) & 1)) return;
  const o = I(px), s = I(o + 192), ty = I(s + 4);
  if (ty == 28) { store<i32>(H + 24, 1); return; }
  const k = I(H + 16);
  if (ty != 21 || !(F(s + 12) <= PIECEM) || !(load<u8>(o + 236) & 2) || (load<u8>(o + 204) & 4) || k >= MAXO) { store<i32>(H + 20, 1); return; }
  const b = I(s + 52), mi = I(s + 48), im = I(mi + 32);
  if (load<u8>(b + 60) || I(mi + 24) != 1 || I(im + 24) != 2 || I(im + 28) != 0) { store<i32>(H + 20, 1); return; }
  const at = H + OBJS + k * OB, e = piece(o, s);
  if (!e) { store<i32>(H + 20, 1); return; }
  if (I(at) != o || I(at + 16) != e) { same = false; store<i32>(at, o); store<i32>(at + 16, e); }
  store<i32>(e + 76, k);
  const ox = F(o + 52), oy = F(o + 56), oz = F(o + 60);
  for (let a = 0; a < 12; a += 4) store<f32>(at + 4 + a, ((F(o + 4 + a) * -ox) - (F(o + 20 + a) * oy)) - (F(o + 36 + a) * oz));
  store<i32>(H + 16, k + 1);
}
// A piece: shape, pose (64 bytes), next with its hash, triangles, place in the object list, box (min, max), then a box for every
// 32 triangles, the triangles four side by side, and each one's own record (A B C, N, N.A, its tree box, the piece).
let used: i32 = 0;
function empty(): void { used = 0; memory.fill(H + HEAD, 0, HEADS * 4); drop(); }
function piece(o: i32, s: i32): i32 {
  const head = H + HEAD + (((s >>> 4) ^ (I(o + 52) >>> 9) ^ (I(o + 56) >>> 11) ^ (I(o + 60) >>> 13) ^ I(o + 4) >>> 20) & (HEADS - 1)) * 4;
  // Two of the same piece in the same place are two pieces: one that an object before this one has already is not for this one.
  const mine = I(H + 16);
  for (let e = I(head); e; e = I(e + 68)) if (I(e) == s && !(I(e + 76) < mine && I(H + OBJS + I(e + 76) * OB + 16) == e) && i8x16.all_true(i8x16.eq(v128.load(e + 4), v128.load(o + 4))) && i8x16.all_true(i8x16.eq(v128.load(e + 20), v128.load(o + 20))) && i8x16.all_true(i8x16.eq(v128.load(e + 36), v128.load(o + 36))) && i8x16.all_true(i8x16.eq(v128.load(e + 52), v128.load(o + 52)))) return e;
  const b = I(s + 52), nodes = I(b + 56), e = nodes > 2 * BIGN ? parts(o, b, nodes) : build(o, s, 0, nodes, 0);
  if (!e) return 0;
  store<i32>(e, s); for (let a = 0; a < 64; a += 16) v128.store(e + 4 + a, v128.load(o + 4 + a));
  store<i32>(e + 68, I(head)); store<i32>(head, e);
  return e;
}
// A piece of very many triangles: a list of its parts, whole branches of its tree of at most PART triangles each (box, the part's own
// piece once the car has been near it, first branch, how long), at e + 120, as many
// as e + 124 says, and a box for every 32 of them at e + 116.
const BIGN: i32 = 1500, PART: i32 = 128;
function parts(o: i32, b: i32, nodes: i32): i32 {
  const nd = I(b + 96);
  let n = 0;
  for (let i = 0; i < nodes;) { const l = I(nd + i * 64 + 32), z = l == -1 ? 1 : l; if (z < 2 * PART) { n++; i += z; } else i++; }
  const rows = (n + 31) >> 5, bytes = 128 + n * 48 + ((rows * 24 + 15) & ~15);
  if (bytes > POOLB) return 0;
  if (used + bytes > POOLB) { full = true; return 0; }
  const e = H + POOL + used; let d = e + 128;
  for (let a = 0; a < 12; a += 4) { store<f32>(e + 80 + a, Infinity); store<f32>(e + 92 + a, -Infinity); }
  for (let i = 0; i < nodes;) {
    const q = nd + i * 64, l = I(q + 32), z = l == -1 ? 1 : l;
    if (z >= 2 * PART) { i++; continue; }
    for (let a = 0; a < 3; a++) {
      const r = o + 4 + a * 16, g = a * 4; let lo = F(o + 52 + g), hi = lo;
      for (let c = 0; c < 12; c += 4) { const u = F(r + c) * F(q + c), v = F(r + c) * F(q + 16 + c); lo += min(u, v); hi += max(u, v); }
      lo -= 0.06; hi += 0.06;
      store<f32>(d + g, lo); store<f32>(d + 12 + g, hi); store<f32>(e + 80 + g, min(F(e + 80 + g), lo)); store<f32>(e + 92 + g, max(F(e + 92 + g), hi));
    }
    store<i32>(d + 24, 0); store<i32>(d + 28, i); store<i32>(d + 32, z); d += 48; i += z;
  }
  for (let a = 0; a < 24; a += 4) if (!(abs(F(e + 80 + a)) < 8000)) return 0;
  // A box for every 32 of them.
  for (let w = 0, q = e + 128 + n * 48; w < rows; w++, q += 24) {
    for (let a = 0; a < 12; a += 4) { store<f32>(q + a, Infinity); store<f32>(q + 12 + a, -Infinity); }
    for (let i = w * 32, p = e + 128 + i * 48; i < min(n, w * 32 + 32); i++, p += 48) for (let a = 0; a < 12; a += 4) { store<f32>(q + a, min(F(q + a), F(p + a))); store<f32>(q + 12 + a, max(F(q + 12 + a), F(p + 12 + a))); }
  }
  store<i32>(e + 72, 0); store<i32>(e + 116, e + 128 + n * 48); store<i32>(e + 120, e + 128); store<i32>(e + 124, n);
  used += bytes;
  return e;
}
// The branches from, from + 1... of a piece's tree as triangles to look through; own: the piece they are a part of.
function build(o: i32, s: i32, from: i32, nodes: i32, own: i32): i32 {
  const b = I(s + 52), mi = I(s + 48), im = I(mi + 32), first = I(b + 96) + from * 64;
  let n = 0;
  for (let k = 0, nd = first; k < nodes; k++, nd += 64) if (I(nd + 32) == -1) n++;
  const groups = (n + 3) >> 2, chunks = (groups + 7) >> 3, bytes = 128 + ((chunks * 24 + 15) & ~15) + groups * GROUP + ((n * TB + 15) & ~15);
  if (bytes > POOLB) return 0;
  if (used + bytes > POOLB) { full = true; return 0; }
  const e = H + POOL + used, cb = e + 128, gr = cb + ((chunks * 24 + 15) & ~15), rec = gr + groups * GROUP;
    const m00 = F(o + 4), m01 = F(o + 8), m02 = F(o + 12), m10 = F(o + 20), m11 = F(o + 24), m12 = F(o + 28), m20 = F(o + 36), m21 = F(o + 40), m22 = F(o + 44), ox = F(o + 52), oy = F(o + 56), oz = F(o + 60);
  const ib = I(im + 4), is = I(im + 8), vb = I(im + 16), vs = I(im + 20), sx = F(mi + 4), sy = F(mi + 8), sz = F(mi + 12);
  for (let c = 0; c <= chunks; c++) { const q = c < chunks ? cb + c * 24 : e + 80; for (let a = 0; a < 12; a += 4) { store<f32>(q + a, Infinity); store<f32>(q + 12 + a, -Infinity); } }
  n = 0;
  for (let k = 0, nd = first; k < nodes; k++, nd += 64) {
    if (I(nd + 32) != -1) continue;
    const t = rec + n * TB, ix = ib + is * I(nd + 40), g = gr + (n >> 2) * GROUP + ((n & 3) << 2), c = cb + (n >> 5) * 24;
    for (let a = 0; a < 3; a++) { const v = vb + vs * I(ix + a * 4), q = t + a * 12; store<f32>(q, F(v) * sx); store<f32>(q + 4, F(v + 4) * sy); store<f32>(q + 8, F(v + 8) * sz); }
    const v11 = F(t), v9 = F(t + 4), v12 = F(t + 8), v16 = F(t + 12), v8 = F(t + 16), v14 = F(t + 20), v15 = F(t + 24), v13 = F(t + 28), v20 = F(t + 32);
    const v6 = v16 - v11, v10 = v13 - v9, v4 = v8 - v9, v7 = v15 - v11, nz = (v6 * v10) - (v4 * v7), e4 = v20 - v12, v17 = v14 - v12, nx = (v4 * e4) - (v17 * v10), ny = (v17 * v7) - (v6 * e4);
    store<f32>(t + 36, nx); store<f32>(t + 40, ny); store<f32>(t + 44, nz); store<f32>(t + 48, (v12 * nz) + ((v11 * nx) + (v9 * ny)));
    store<f32>(t + 52, F(nd)); store<f32>(t + 56, F(nd + 4)); store<f32>(t + 60, F(nd + 8)); store<f32>(t + 64, F(nd + 16)); store<f32>(t + 68, F(nd + 20)); store<f32>(t + 72, F(nd + 24));
    store<i32>(t + 76, own ? own : e);
    for (let a = 0; a < 3; a++) {
      const r = o + 4 + a * 16, at = F(o + 52 + a * 4), g0 = F(r) * v11 + F(r + 4) * v9 + F(r + 8) * v12 + at, g1 = F(r) * v16 + F(r + 4) * v8 + F(r + 8) * v14 + at, g2 = F(r) * v15 + F(r + 4) * v13 + F(r + 8) * v20 + at;
      const lo = min(g0, min(g1, g2)) - <f32>0.05, hi = max(g0, max(g1, g2)) + <f32>0.05, d = a * 4;
      store<f32>(g + a * 32, lo); store<f32>(g + a * 32 + 16, hi);
      store<f32>(c + d, min(F(c + d), lo)); store<f32>(c + 12 + d, max(F(c + 12 + d), hi)); store<f32>(e + 80 + d, min(F(e + 80 + d), lo)); store<f32>(e + 92 + d, max(F(e + 92 + d), hi));
    }
    const wx = m00 * nx + m01 * ny + m02 * nz, wy = m10 * nx + m11 * ny + m12 * nz, wz = m20 * nx + m21 * ny + m22 * nz, wl = sqrt<f32>(wx * wx + wy * wy + wz * wz), wi: f32 = wl > 1e-5 ? <f32>1 / wl : 0;
    store<f32>(g + 96, wx * wi); store<f32>(g + 112, wy * wi); store<f32>(g + 128, wz * wi);
    store<f32>(g + 144, ((m00 * v11 + m01 * v9 + m02 * v12 + ox) * wx + (m10 * v11 + m11 * v9 + m12 * v12 + oy) * wy + (m20 * v11 + m21 * v9 + m22 * v12 + oz) * wz) * wi);
    // Its edges as planes square to it: on the inside of all three is over the triangle.
    for (let j = 0; j < 3; j++) {
      const a = t + j * 12, d = t + (j == 2 ? 0 : j + 1) * 12, px = F(a), py = F(a + 4), pz = F(a + 8), dx = F(d) - px, dy = F(d + 4) - py, dz = F(d + 8) - pz;
      const ux = ny * dz - nz * dy, uy = nz * dx - nx * dz, uz = nx * dy - ny * dx, gx = m00 * ux + m01 * uy + m02 * uz, gy = m10 * ux + m11 * uy + m12 * uz, gz = m20 * ux + m21 * uy + m22 * uz, gl = sqrt<f32>(gx * gx + gy * gy + gz * gz), gi: f32 = gl > 1e-7 ? <f32>1 / gl : 0;
      const q = g + 160 + j * 64;
      store<f32>(q, gx * gi); store<f32>(q + 16, gy * gi); store<f32>(q + 32, gz * gi);
      store<f32>(q + 48, ((m00 * px + m01 * py + m02 * pz + ox) * gx + (m10 * px + m11 * py + m12 * pz + oy) * gy + (m20 * px + m21 * py + m22 * pz + oz) * gz) * gi);
    }
    n++;
  }
  // So far out that the sums above would be too rough.
  for (let a = 0; a < 24; a += 4) if (n && !(abs(F(e + 80 + a)) < 8000)) return 0;
  close(gr, n);
  store<i32>(e + 72, n); store<i32>(e + 124, 0);
  store<i32>(e + 104, cb); store<i32>(e + 108, gr); store<i32>(e + 112, rec); store<i32>(e + 116, chunks);
  used += bytes;
  return e;
}
let full: bool = false;
function ensure(bp: i32): void {
  const pp = I(car + 188);
  if (pp && F(pp) == F(H) && F(pp + 4) == F(H + 4) && F(pp + 8) == F(H + 8) && I(H + 12) == bp) return;
  if (pp) { store<f32>(H, F(pp)); store<f32>(H + 4, F(pp + 4)); store<f32>(H + 8, F(pp + 8)); }
  const was = I(H + 16), plane = I(H + 24);
  store<i32>(H + 12, bp); store<i32>(H + 16, 0); store<i32>(H + 20, 0); store<i32>(H + 24, 0);
  if (full) empty();
  same = true; full = false;
  walk(I(bp + 4)); walk(I(bp + 64));
  // No room for another piece: start afresh with the ones awake now.
  if (full) { empty(); same = false; store<i32>(H + 16, 0); store<i32>(H + 20, 0); store<i32>(H + 24, 0); walk(I(bp + 4)); walk(I(bp + 64)); }
  if (!same || was != I(H + 16)) { drop(); }
}
// Fills the last group up with boxes nothing meets.
function close(g: i32, n: i32): void { for (; n & 3; n++) { const q = g + (n >> 2) * GROUP + ((n & 3) << 2); store<f32>(q, Infinity); store<f32>(q + 16, -Infinity); } }
// Adds a piece's triangles that meet the box to a slot with n in it. -1: too many.
function fill(s: i32, e: i32, n: i32, ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32): i32 {
  const Ax = f32x4.splat(ax), Ay = f32x4.splat(ay), Az = f32x4.splat(az), Bx = f32x4.splat(bx), By = f32x4.splat(by), Bz = f32x4.splat(bz);
  const gr = I(e + 108), ge = gr + ((I(e + 72) + 3) >> 2) * GROUP, rec = I(e + 112);
  for (let c = I(e + 104), ce = c + I(e + 116) * 24, g8 = gr, t8 = rec; c < ce; c += 24, g8 += GROUP * 8, t8 += TB * 32) {
    if (F(c) > bx || F(c + 4) > by || F(c + 8) > bz || F(c + 12) < ax || F(c + 16) < ay || F(c + 20) < az) continue;
    for (let g = g8, g9 = min(g8 + GROUP * 8, ge), t = t8; g < g9; g += GROUP, t += TB * 4) {
      let m = i32x4.bitmask(v128.and(v128.and(v128.and(f32x4.le(v128.load(g), Bx), f32x4.ge(v128.load(g, 16), Ax)), v128.and(f32x4.le(v128.load(g, 32), By), f32x4.ge(v128.load(g, 48), Ay))), v128.and(f32x4.le(v128.load(g, 64), Bz), f32x4.ge(v128.load(g, 80), Az))));
      for (; m; m &= m - 1) {
        if (n == SCAP) return -1;
        const l = ctz(m), q = s + SGR + (n >> 2) * GROUP + ((n & 3) << 2), p = g + (l << 2);
        for (let a = 0; a < GROUP; a += 16) store<i32>(q + a, I(p + a));
        store<i32>(s + SIDS + (n << 2), t + l * TB); n++;
      }
    }
  }
  return n;
}
// The slot holding every triangle that meets the box, made when there is none. 0: too many.
function slot(body: bool, lx: f32, ly: f32, lz: f32, hx: f32, hy: f32, hz: f32): i32 {
  let s = 0;
  if (body) { const q = H + SLOT + BODY * SB; if (lx >= F(q) && ly >= F(q + 4) && lz >= F(q + 8) && hx <= F(q + 12) && hy <= F(q + 16) && hz <= F(q + 20)) return q; s = q; }
  else {
    for (let k = 0, q = H + SLOT; k < 4; k++, q += SB) if (lx >= F(q) && ly >= F(q + 4) && lz >= F(q + 8) && hx <= F(q + 12) && hy <= F(q + 16) && hz <= F(q + 20)) return q;
    const nx = I(H + 44); store<i32>(H + 44, (nx + 1) & 3);
    s = H + SLOT + nx * SB;
  }
    // Roomier the way the car is going, so it lasts.
  const rb = I(car + 36), gx = F(rb + 312) * AHEAD, gy = F(rb + 316) * AHEAD, gz = F(rb + 320) * AHEAD;
  const ax = lx - PAD + min(gx, <f32>0), ay = ly - PAD + min(gy, <f32>0), az = lz - PAD + min(gz, <f32>0), bx = hx + PAD + max(gx, <f32>0), by = hy + PAD + max(gy, <f32>0), bz = hz + PAD + max(gz, <f32>0);
  store<f32>(s, ax); store<f32>(s + 4, ay); store<f32>(s + 8, az); store<f32>(s + 12, bx); store<f32>(s + 16, by); store<f32>(s + 20, bz);
  let n = 0;
  for (let at = H + OBJS, ae = at + I(H + 16) * OB; at < ae; at += OB) {
    const e = I(at + 16);
    if (F(e + 80) > bx || F(e + 84) > by || F(e + 88) > bz || F(e + 92) < ax || F(e + 96) < ay || F(e + 100) < az) continue;
    if (!I(e + 124)) { n = fill(s, e, n, ax, ay, az, bx, by, bz); if (n < 0) { store<f32>(s, Infinity); return 0; } continue; }
    for (let w = I(e + 116), d8 = I(e + 120), d9 = d8 + I(e + 124) * 48; d8 < d9; w += 24, d8 += 48 * 32) {
      if (F(w) > bx || F(w + 4) > by || F(w + 8) > bz || F(w + 12) < ax || F(w + 16) < ay || F(w + 20) < az) continue;
      for (let d = d8, de = min(d8 + 48 * 32, d9); d < de; d += 48) {
        if (F(d) > bx || F(d + 4) > by || F(d + 8) > bz || F(d + 12) < ax || F(d + 16) < ay || F(d + 20) < az) continue;
        let p = I(d + 24);
        if (!p) {
          const o = I(at); p = build(o, I(o + 192), I(d + 28), I(d + 32), e);
          // No room: the next look at the pieces awake starts afresh.
          if (!p) { if (full) store<i32>(H + 12, 0); else store<i32>(H + 20, 1); store<f32>(s, Infinity); return 0; }
          store<i32>(d + 24, p);
        }
        n = fill(s, p, n, ax, ay, az, bx, by, bz);
        if (n < 0) { store<f32>(s, Infinity); return 0; }
      }
    }
  }
  close(s + SGR, n);
  store<i32>(s + 24, n);
  return s;
}
// Makes sure the pieces listed are the ones awake.
export function cover(bp: i32): void { ensure(bp); }

export function ray(rc: i32, pf: i32, pt: i32, out: i32): i32 {
    cover(I(I(rc + 4) + 68));
  const fx = F(pf), fy = F(pf + 4), fz = F(pf + 8), tx = F(pt), ty = F(pt + 4), tz = F(pt + 8);
  const lx = min(fx, tx), hx = max(fx, tx), ly = min(fy, ty), hy = max(fy, ty), lz = min(fz, tz), hz = max(fz, tz);
  if (I(H + 20) || (I(H + 24) && ly < 0.05) || (fx == tx && fy == ty && fz == tz) || !(abs(lx) < 8000 && abs(ly) < 8000 && abs(lz) < 8000)) return realRay(rc, pf, pt, out);
  const s = slot(false, lx, ly, lz, hx, hy, hz);
  if (!s) return realRay(rc, pf, pt, out);
    let best: f32 = 1, hit = 0, flip = false, last = -1, ready = false;
  let ax: f32 = 0, ay: f32 = 0, az: f32 = 0, bx: f32 = 0, by: f32 = 0, bz: f32 = 0, ix: f32 = 0, iy: f32 = 0, iz: f32 = 0, lm: f32 = 0;
  // The ones whose box the ray's meets and whose plane it may cross, four at a time.
  const Lx = f32x4.splat(lx), Ly = f32x4.splat(ly), Lz = f32x4.splat(lz), Hx = f32x4.splat(hx), Hy = f32x4.splat(hy), Hz = f32x4.splat(hz);
  const Fx = f32x4.splat(fx), Fy = f32x4.splat(fy), Fz = f32x4.splat(fz), Tx = f32x4.splat(tx), Ty = f32x4.splat(ty), Tz = f32x4.splat(tz), E4 = f32x4.splat(0.01), N4 = f32x4.splat(-0.01), M4 = f32x4.splat(-0.03);
  for (let g = s + SGR, ge = g + ((I(s + 24) + 3) >> 2) * GROUP, ids = s + SIDS; g < ge; g += GROUP, ids += 16) {
    let m = i32x4.bitmask(v128.and(v128.and(v128.and(f32x4.le(v128.load(g), Hx), f32x4.ge(v128.load(g, 16), Lx)), v128.and(f32x4.le(v128.load(g, 32), Hy), f32x4.ge(v128.load(g, 48), Ly))), v128.and(f32x4.le(v128.load(g, 64), Hz), f32x4.ge(v128.load(g, 80), Lz))));
    if (!m) continue;
    const n0 = v128.load(g, 96), n1 = v128.load(g, 112), n2 = v128.load(g, 128), nd = v128.load(g, 144);
    const d0 = f32x4.sub(f32x4.add(f32x4.add(f32x4.mul(n0, Fx), f32x4.mul(n1, Fy)), f32x4.mul(n2, Fz)), nd), d1 = f32x4.sub(f32x4.add(f32x4.add(f32x4.mul(n0, Tx), f32x4.mul(n1, Ty)), f32x4.mul(n2, Tz)), nd);
    m &= ~i32x4.bitmask(v128.or(v128.and(f32x4.gt(d0, E4), f32x4.gt(d1, E4)), v128.and(f32x4.lt(d0, N4), f32x4.lt(d1, N4))));
    if (!m) continue;
    // Where it crosses the plane, if it does so at a clear angle.
    const dd = f32x4.sub(d0, d1), at = f32x4.div(d0, dd), Px = f32x4.add(Fx, f32x4.mul(at, f32x4.sub(Tx, Fx))), Py = f32x4.add(Fy, f32x4.mul(at, f32x4.sub(Ty, Fy))), Pz = f32x4.add(Fz, f32x4.mul(at, f32x4.sub(Tz, Fz)));
    const e0 = f32x4.sub(f32x4.add(f32x4.add(f32x4.mul(v128.load(g, 160), Px), f32x4.mul(v128.load(g, 176), Py)), f32x4.mul(v128.load(g, 192), Pz)), v128.load(g, 208));
    const e1 = f32x4.sub(f32x4.add(f32x4.add(f32x4.mul(v128.load(g, 224), Px), f32x4.mul(v128.load(g, 240), Py)), f32x4.mul(v128.load(g, 256), Pz)), v128.load(g, 272));
    const e2 = f32x4.sub(f32x4.add(f32x4.add(f32x4.mul(v128.load(g, 288), Px), f32x4.mul(v128.load(g, 304), Py)), f32x4.mul(v128.load(g, 320), Pz)), v128.load(g, 336));
    m &= ~i32x4.bitmask(v128.and(f32x4.gt(f32x4.abs(dd), f32x4.splat(0.05)), v128.or(v128.or(f32x4.lt(e0, M4), f32x4.lt(e1, M4)), f32x4.lt(e2, M4))));
   for (; m; m &= m - 1) {
    const t = I(ids + (ctz(m) << 2));
        const k = I(I(t + 76) + 76);
    if (k != last) {
      last = k; ready = false;
      const ob = H + OBJS + k * OB, o = I(ob), m0 = F(o + 4), m1 = F(o + 8), m2 = F(o + 12), m3 = F(o + 20), m4 = F(o + 24), m5 = F(o + 28), m6 = F(o + 36), m7 = F(o + 40), m8 = F(o + 44), o0 = F(ob + 4), o1 = F(ob + 8), o2 = F(ob + 12);
      ax = o0 + ((fz * m6) + ((fx * m0) + (m3 * fy))); ay = o1 + ((fz * m7) + ((fx * m1) + (m4 * fy))); az = o2 + ((fz * m8) + ((fx * m2) + (m5 * fy)));
      bx = o0 + ((tz * m6) + ((tx * m0) + (m3 * ty))); by = o1 + ((tz * m7) + ((tx * m1) + (m4 * ty))); bz = o2 + ((tz * m8) + ((tx * m2) + (m5 * ty)));
    }
    const nx = F(t + 36), ny = F(t + 40), nz = F(t + 44), d = F(t + 48);
    const da = ((nz * az) + ((nx * ax) + (ny * ay))) - d, db = ((nz * bz) + ((nx * bx) + (ny * by))) - d;
    if (da * db >= 0) continue;
    const f = da / (da - db);
    if (!(f <= best) || f == 1) continue;
    const tol = ((nz * nz) + ((nx * nx) + (ny * ny))) * EPS, g: f32 = <f32>1 - f, px = (g * ax) + (bx * f), py = (g * ay) + (by * f), pz = (g * az) + (bz * f);
    const x0 = F(t) - px, y0 = F(t + 4) - py, z0 = F(t + 8) - pz, x1 = F(t + 12) - px, y1 = F(t + 16) - py, z1 = F(t + 20) - pz;
    if (!(tol <= (((x0 * y1) - (y0 * x1)) * nz) + ((((y0 * z1) - (z0 * y1)) * nx) + (ny * ((z0 * x1) - (x0 * z1)))))) continue;
    const x2 = F(t + 24) - px, y2 = F(t + 28) - py, z2 = F(t + 32) - pz;
    if (!((((x1 * y2) - (y1 * x2)) * nz) + ((((y1 * z2) - (z1 * y2)) * nx) + (ny * ((z1 * x2) - (x1 * z2)))) >= tol)) continue;
    if (!((((x2 * y0) - (y2 * x0)) * nz) + ((((y2 * z0) - (z2 * y0)) * nx) + (ny * ((z2 * x0) - (x2 * z0)))) >= tol)) continue;
    if (!ready) {
      ready = true;
      const dz = bz - az, dx = bx - ax, dy = by - ay, l: f32 = <f32>1 / sqrt<f32>((dz * dz) + ((dx * dx) + (dy * dy))), uz = dz * l, uy = dy * l, ux = dx * l;
      iz = uz == 0 ? BIG : <f32>1 / uz; iy = uy == 0 ? BIG : <f32>1 / uy; ix = ux == 0 ? BIG : <f32>1 / ux;
      lm = (uz * dz) + ((ux * dx) + (dy * uy));
    }
    const n0 = F(t + 52), n1 = F(t + 56), n2 = F(t + 60), n4 = F(t + 64), n5 = F(t + 68), n6 = F(t + 72);
    if (min(ay, by) > n5 || min(az, bz) > n6 || max(az, bz) < n2 || min(ax, bx) > n4 || max(ax, bx) < n0 || max(ay, by) < n1) continue;
    let v7 = ix * ((ix < 0 ? n4 : n0) - ax), v8 = iy * ((iy < 0 ? n1 : n5) - ay);
    if (v7 > v8) continue;
    let v6 = iy * ((iy < 0 ? n5 : n1) - ay);
    const v9 = ix * ((ix < 0 ? n0 : n4) - ax);
    if (v6 > v9) continue;
    if (v6 > v7) v7 = v6;
    v6 = iz * ((iz < 0 ? n2 : n6) - az);
    if (v7 > v6) continue;
    const v10 = iz * ((iz < 0 ? n6 : n2) - az);
    if (!(v8 < v9)) v8 = v9;
    if (v10 > v8) continue;
    if (!((v7 < v10 ? v10 : v7) < lm && (v6 < v8 ? v6 : v8) > 0)) continue;
    // Two at the very same distance: the one the physics tries first counts. In one body that is this order.
    if (f == best) {
      if (I(hit + 76) == I(t + 76)) continue;
            if (first(I(H + OBJS + I(I(hit + 76) + 76) * OB), I(H + OBJS + I(I(t + 76) + 76) * OB))) continue;
    }
    best = f; hit = t; flip = da <= 0;
   }
  }
  if (!hit) return 0;
  normal(hit, flip);
  const g: f32 = <f32>1 - best;
  store<f32>(out, (g * fx) + (best * tx)); store<f32>(out + 4, (g * fy) + (best * ty)); store<f32>(out + 8, (g * fz) + (best * tz)); store<f32>(out + 12, 0);
  store<f32>(out + 16, ox_); store<f32>(out + 20, oy_); store<f32>(out + 24, oz_); store<f32>(out + 28, 0); store<f32>(out + 32, best);
  return I(H + OBJS + I(I(hit + 76) + 76) * OB);
}
// Which of two bodies the physics' search comes to first: its first tree before its second, and in a tree the second branch before the first.
function first(a: i32, b: i32): bool {
  let p = I(I(a + 188) + 48), q = I(I(b + 188) + 48), d = 0, pr = p, qr = q;
  for (let n = I(p + 32); n; n = I(n + 32)) { d++; pr = n; }
  for (let n = I(q + 32); n; n = I(n + 32)) { d--; qr = n; }
  if (pr != qr) return pr == I(I(H + 12) + 4);
  for (; d > 0; d--) p = I(p + 32);
  for (; d < 0; d++) q = I(q + 32);
  while (I(p + 32) != I(q + 32)) { p = I(p + 32); q = I(q + 32); }
  return I(I(p + 32) + 40) == p;
}
let ox_: f32 = 0, oy_: f32 = 0, oz_: f32 = 0;
function normal(t: i32, flip: bool): void {
  const o = I(H + OBJS + I(I(t + 76) + 76) * OB);
  let nx = F(t + 36), ny = F(t + 40), nz = F(t + 44);
  const il: f32 = <f32>1 / sqrt<f32>((nz * nz) + ((nx * nx) + (ny * ny)));
  nz *= il; ny *= il; nx *= il;
  if (flip) { nx = -nx; ny = -ny; nz = -nz; }
  const wx = (F(o + 12) * nz) + ((F(o + 4) * nx) + (F(o + 8) * ny)), wy = (F(o + 28) * nz) + ((F(o + 20) * nx) + (ny * F(o + 24))), wz = (F(o + 44) * nz) + ((F(o + 36) * nx) + (ny * F(o + 40)));
  const wl: f32 = <f32>1 / sqrt<f32>((wz * wz) + ((wx * wx) + (wy * wy)));
  ox_ = wx * wl; oy_ = wy * wl; oz_ = wz * wl;
}

// The car's body against one body of track. Nothing to do when they have no contact points now and no triangle is near enough to make one.
export function near(pair: i32, disp: i32, info: i32): void {
    const rb = I(car + 36), a = I(I(pair)), b = I(I(pair + 4)), alg = I(pair + 8), other = a == rb ? b : a;
  if (alg && (a == rb || b == rb) && I(info + 8) == 1 && I(I(rb + 192) + 4) == 4 && I(I(other + 192) + 4) == 21) {
    const mf = I(alg + 76);
    if (mf && !I(mf + 748) && F(mf + 752) <= SLACK && F(I(rb + 192) + 44) <= CARM && ((I(mf + 740) == rb && I(mf + 744) == other) || (I(mf + 740) == other && I(mf + 744) == rb))) {
      cover(I(I(I(car + 24) + 4) + 68));
      if (!I(H + 20) && clear(rb, other)) return;
    }
  }
    realNear(pair, disp, info);
}
// Which pieces' triangles are near enough to matter, for the pose at H + 1024; kept in a byte a piece at H + 1152 (1: near).
let seen: i32 = -1;
function clear(rb: i32, other: i32): bool {
  if (!posed(rb)) return false;
  if (seen < 0) seen = look(rb) ? 1 : 0;
  if (!seen) return false;
  const cnt = I(H + 16);
  let k = 0;
  while (k < cnt && I(H + OBJS + k * OB) != other) k++;
  return k < cnt && !load<u8>(H + 1152 + k);
}
// The body's pose, its corners' box and the middle of it, for the tests below. false: too far out for them.
function posed(rb: i32): bool {
  const q = H + 1024;
  if (!(i8x16.all_true(i8x16.eq(v128.load(rb + 4), v128.load(q))) && i8x16.all_true(i8x16.eq(v128.load(rb + 20), v128.load(q + 16))) && i8x16.all_true(i8x16.eq(v128.load(rb + 36), v128.load(q + 32))) && i8x16.all_true(i8x16.eq(v128.load(rb + 52), v128.load(q + 48))))) {
    for (let k = 0; k < 64; k += 16) v128.store(q + k, v128.load(rb + 4 + k));
    const s = I(rb + 192), px = F(rb + 52), py = F(rb + 56), pz = F(rb + 60), mx = (F(s + 72) + F(s + 56)) * 0.5, my = (F(s + 76) + F(s + 60)) * 0.5, mz = (F(s + 80) + F(s + 64)) * 0.5;
    seen = -1;
    Q0 = F(rb + 4); Q1 = F(rb + 8); Q2 = F(rb + 12); Q3 = F(rb + 20); Q4 = F(rb + 24); Q5 = F(rb + 28); Q6 = F(rb + 36); Q7 = F(rb + 40); Q8 = F(rb + 44);
    Qhx = (F(s + 72) - F(s + 56)) * 0.5; Qhy = (F(s + 76) - F(s + 60)) * 0.5; Qhz = (F(s + 80) - F(s + 64)) * 0.5;
    Qcx = px + Q0 * mx + Q1 * my + Q2 * mz; Qcy = py + Q3 * mx + Q4 * my + Q5 * mz; Qcz = pz + Q6 * mx + Q7 * my + Q8 * mz;
    Qmu = px - Qcx; Qmv = py - Qcy; Qmw = pz - Qcz;
  }
  return abs(Qcx) < 7990 && abs(Qcy) < 7990 && abs(Qcz) < 7990;
}
function look(rb: i32): bool {
  const r0 = Q0, r1 = Q1, r2 = Q2, r3 = Q3, r4 = Q4, r5 = Q5, r6 = Q6, r7 = Q7, r8 = Q8, hx = Qhx, hy = Qhy, hz = Qhz, cx = Qcx, cy = Qcy, cz = Qcz;
  const reach: f32 = SLACK + CARM + PIECEM + ROUND, E: f32 = reach + 0.06;
  const ex = abs(r0) * hx + abs(r1) * hy + abs(r2) * hz + E, ey = abs(r3) * hx + abs(r4) * hy + abs(r5) * hz + E, ez = abs(r6) * hx + abs(r7) * hy + abs(r8) * hz + E;
  const x0 = cx - ex, x1 = cx + ex, y0 = cy - ey, y1 = cy + ey, z0 = cz - ez, z1 = cz + ez;
  for (let a = 0; a < MAXO; a += 16) v128.store(H + 1152 + a, i32x4.splat(0));
  const sl = slot(true, x0, y0, z0, x1, y1, z1);
  if (!sl) return false;
  const Lx = f32x4.splat(x0), Ly = f32x4.splat(y0), Lz = f32x4.splat(z0), Hx = f32x4.splat(x1), Hy = f32x4.splat(y1), Hz = f32x4.splat(z1);
  const Cx = f32x4.splat(cx), Cy = f32x4.splat(cy), Cz = f32x4.splat(cz), HX = f32x4.splat(hx), HY = f32x4.splat(hy), HZ = f32x4.splat(hz), RE = f32x4.splat(reach + 0.006);
  const R0 = f32x4.splat(r0), R1 = f32x4.splat(r1), R2 = f32x4.splat(r2), R3 = f32x4.splat(r3), R4 = f32x4.splat(r4), R5 = f32x4.splat(r5), R6 = f32x4.splat(r6), R7 = f32x4.splat(r7), R8 = f32x4.splat(r8);
  for (let g = sl + SGR, ge = g + ((I(sl + 24) + 3) >> 2) * GROUP, ids = sl + SIDS; g < ge; g += GROUP, ids += 16) {
    let m = i32x4.bitmask(v128.and(v128.and(v128.and(f32x4.le(v128.load(g), Hx), f32x4.ge(v128.load(g, 16), Lx)), v128.and(f32x4.le(v128.load(g, 32), Hy), f32x4.ge(v128.load(g, 48), Ly))), v128.and(f32x4.le(v128.load(g, 64), Hz), f32x4.ge(v128.load(g, 80), Lz))));
    if (!m) continue;
    const n0 = v128.load(g, 96), n1 = v128.load(g, 112), n2 = v128.load(g, 128), nd = v128.load(g, 144);
    const dd = f32x4.abs(f32x4.sub(f32x4.add(f32x4.add(f32x4.mul(n0, Cx), f32x4.mul(n1, Cy)), f32x4.mul(n2, Cz)), nd));
    const u4 = f32x4.abs(f32x4.add(f32x4.add(f32x4.mul(n0, R0), f32x4.mul(n1, R3)), f32x4.mul(n2, R6))), v4 = f32x4.abs(f32x4.add(f32x4.add(f32x4.mul(n0, R1), f32x4.mul(n1, R4)), f32x4.mul(n2, R7))), w4 = f32x4.abs(f32x4.add(f32x4.add(f32x4.mul(n0, R2), f32x4.mul(n1, R5)), f32x4.mul(n2, R8)));
    m &= ~i32x4.bitmask(f32x4.gt(f32x4.sub(dd, f32x4.add(f32x4.add(f32x4.mul(u4, HX), f32x4.mul(v4, HY)), f32x4.mul(w4, HZ))), RE));
   for (; m; m &= m - 1) {
    const t = I(ids + (ctz(m) << 2)), k = I(I(t + 76) + 76);
    if (load<u8>(H + 1152 + k)) continue;
    const other = I(H + OBJS + k * OB), o0 = F(other + 4), o1 = F(other + 8), o2 = F(other + 12), o3 = F(other + 20), o4 = F(other + 24), o5 = F(other + 28), o6 = F(other + 36), o7 = F(other + 40), o8 = F(other + 44), ox = F(other + 52), oy = F(other + 56), oz = F(other + 60);
        REACH = SLACK + CARM + F(I(other + 192) + 12) + ROUND;
    const nx = F(t + 36), ny = F(t + 40), nz = F(t + 44), wx = o0 * nx + o1 * ny + o2 * nz, wy = o3 * nx + o4 * ny + o5 * nz, wz = o6 * nx + o7 * ny + o8 * nz, l = sqrt<f32>(wx * wx + wy * wy + wz * wz);
    const ax = o0 * F(t) + o1 * F(t + 4) + o2 * F(t + 8) + ox, ay = o3 * F(t) + o4 * F(t + 4) + o5 * F(t + 8) + oy, az = o6 * F(t) + o7 * F(t + 4) + o8 * F(t + 8) + oz;
    const u = wx * r0 + wy * r3 + wz * r6, v = wx * r1 + wy * r4 + wz * r7, w = wx * r2 + wy * r5 + wz * r8;
    const d = wx * (cx - ax) + wy * (cy - ay) + wz * (cz - az);
    if (l > 1e-5) {
      if (abs(d) - (abs(u) * hx + abs(v) * hy + abs(w) * hz) > REACH * l) continue;
    }
    const bx = o0 * F(t + 12) + o1 * F(t + 16) + o2 * F(t + 20) + ox - cx, by = o3 * F(t + 12) + o4 * F(t + 16) + o5 * F(t + 20) + oy - cy, bz = o6 * F(t + 12) + o7 * F(t + 16) + o8 * F(t + 20) + oz - cz;
    const gx = o0 * F(t + 24) + o1 * F(t + 28) + o2 * F(t + 32) + ox - cx, gy = o3 * F(t + 24) + o4 * F(t + 28) + o5 * F(t + 32) + oy - cy, gz = o6 * F(t + 24) + o7 * F(t + 28) + o8 * F(t + 32) + oz - cz;
    if (sep(H + 1344 + ((t >>> 3) & 127), wx, wy, wz, l, ax - cx, ay - cy, az - cz, bx, by, bz, gx, gy, gz)) continue;
    store<u8>(H + 1152 + k, 1);
   }
  }
  return true;
}
let Q0: f32 = 0, Q1: f32 = 0, Q2: f32 = 0, Q3: f32 = 0, Q4: f32 = 0, Q5: f32 = 0, Q6: f32 = 0, Q7: f32 = 0, Q8: f32 = 0, Qhx: f32 = 0, Qhy: f32 = 0, Qhz: f32 = 0, Qmu: f32 = 0, Qmv: f32 = 0, Qmw: f32 = 0, Qcx: f32 = 0, Qcy: f32 = 0, Qcz: f32 = 0;
// A touch counts from the two surfaces' margins and the physics' own slack apart (the car's here; a piece's is its own, and
// Better Editor's are wider), and a little for rounding.
const SLACK: f32 = 0.0546, CARM: f32 = 0.0201, PIECEM: f32 = 0.0201, ROUND: f32 = 0.004;
let REACH: f32 = 0;
// Whether a triangle (normal w of length l, corners seen from the middle of the body's box) is too far from the body to touch it.
function sep(hint: i32, wx: f32, wy: f32, wz: f32, l: f32, qx: f32, qy: f32, qz: f32, bx: f32, by: f32, bz: f32, gx: f32, gy: f32, gz: f32): bool {
  // Apart along one of 25 directions: the car's axes, those square to an edge of each, and the triangle's own, for the car's box and
  // then for the body itself. The one that told them apart last time goes first.
  const was = <i32>load<u8>(hint), from = points ? 12 : 0, to = points ? 25 : 12;
  let off = false;
  for (let n = from, c = was >= from && was < to ? was : from; n < to && !off; n++) {
    let sx: f32, sy: f32, sz: f32, sl2: f32 = 1;
    const a = c < 3 ? c : c < 12 ? (c - 3) / 3 : (c - 12) >> 2, b = c < 3 ? -1 : c < 12 ? (c - 3) % 3 : ((c - 12) & 3) - 1;
    if (c == 24) { sx = wx; sy = wy; sz = wz; sl2 = l; }
    else {
      sx = a == 0 ? Q0 : a == 1 ? Q1 : Q2; sy = a == 0 ? Q3 : a == 1 ? Q4 : Q5; sz = a == 0 ? Q6 : a == 1 ? Q7 : Q8;
      if (b >= 0) {
        const gx0 = b == 0 ? bx - qx : b == 1 ? gx - bx : qx - gx, gy0 = b == 0 ? by - qy : b == 1 ? gy - by : qy - gy, gz0 = b == 0 ? bz - qz : b == 1 ? gz - bz : qz - gz;
        const ex = sx, ey = sy, ez = sz; sx = ey * gz0 - ez * gy0; sy = ez * gx0 - ex * gz0; sz = ex * gy0 - ey * gx0;
        sl2 = sqrt<f32>(sx * sx + sy * sy + sz * sz);
      }
    }
    if (sl2 > 1e-4) {
      const su = sx * Q0 + sy * Q3 + sz * Q6, sv = sx * Q1 + sy * Q4 + sz * Q7, sw = sx * Q2 + sy * Q5 + sz * Q8;
      if (c < 12) off = apart(sx, sy, sz, qx, qy, qz, bx, by, bz, gx, gy, gz, abs(su) * Qhx + abs(sv) * Qhy + abs(sw) * Qhz + REACH * sl2);
      else {
        reachOf(su, sv, sw);
        const t0 = sx * (qx - Qmu) + sy * (qy - Qmv) + sz * (qz - Qmw), t1 = sx * (bx - Qmu) + sy * (by - Qmv) + sz * (bz - Qmw), t2 = sx * (gx - Qmu) + sy * (gy - Qmv) + sz * (gz - Qmw);
        off = min(t0, min(t1, t2)) > high + REACH * sl2 || max(t0, max(t1, t2)) < low - REACH * sl2;
      }
    }
    if (off) store<u8>(hint, c);
    if (++c == to) c = from;
  }
  return off;
}
// The physics' own look at one triangle of a piece (the corners at v, in the piece's frame): not when it is too far to touch.
export function tri(cb: i32, v: i32, part: i32, index: i32): void {
  const rb = I(car + 36), o = I(I(cb + 8) + 8);
  if (I(I(cb + 4) + 8) == rb && posed(rb)) {
    const o0 = F(o + 4), o1 = F(o + 8), o2 = F(o + 12), o3 = F(o + 20), o4 = F(o + 24), o5 = F(o + 28), o6 = F(o + 36), o7 = F(o + 40), o8 = F(o + 44), ox = F(o + 52) - Qcx, oy = F(o + 56) - Qcy, oz = F(o + 60) - Qcz;
    const ax = o0 * F(v) + o1 * F(v + 4) + o2 * F(v + 8) + ox, ay = o3 * F(v) + o4 * F(v + 4) + o5 * F(v + 8) + oy, az = o6 * F(v) + o7 * F(v + 4) + o8 * F(v + 8) + oz;
    const bx = o0 * F(v + 16) + o1 * F(v + 20) + o2 * F(v + 24) + ox, by = o3 * F(v + 16) + o4 * F(v + 20) + o5 * F(v + 24) + oy, bz = o6 * F(v + 16) + o7 * F(v + 20) + o8 * F(v + 24) + oz;
    const gx = o0 * F(v + 32) + o1 * F(v + 36) + o2 * F(v + 40) + ox, gy = o3 * F(v + 32) + o4 * F(v + 36) + o5 * F(v + 40) + oy, gz = o6 * F(v + 32) + o7 * F(v + 36) + o8 * F(v + 40) + oz;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = gx - ax, vy = gy - ay, vz = gz - az, wx = uy * vz - uz * vy, wy = uz * vx - ux * vz, wz = ux * vy - uy * vx;
        REACH = F(I(I(cb + 44) + 4) + 752) + F(I(rb + 192) + 44) + F(cb + 56) + ROUND;
    if (sep(H + 1344 + ((index * 7 + (o >>> 4)) & 127), wx, wy, wz, sqrt<f32>(wx * wx + wy * wy + wz * wz), ax, ay, az, bx, by, bz, gx, gy, gz)) return;
  }
    realTri(cb, v, part, index);
}
// @ts-ignore
@inline function apart(x: f32, y: f32, z: f32, ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32, cx: f32, cy: f32, cz: f32, h: f32): bool {
  const a = x * ax + y * ay + z * az, b = x * bx + y * by + z * bz, c = x * cx + y * cy + z * cz;
  return (a > h && b > h && c > h) || (a < -h && b < -h && c < -h);
}

// Walks of the packed tree. h: header {0 nodes, 4 count, 8 order, 12 indices, 16 vertices, 20 origin xyz, 32 step xyz}.
// Node, 16 bytes: u16 min xyz, u16 max xyz, i32 link. link >= 0: how many nodes its branch is; < 0: triangles (count - 1 in bits 28..30, first in 0..27).
// @ts-ignore
@inline function I(p: i32): i32 { return load<i32>(p); }
// @ts-ignore
@inline function F(p: i32): f32 { return load<f32>(p); }
// @ts-ignore
@inline function lo3(a: f32, b: f32, c: f32): f32 { let m = a; if (b < m) m = b; if (c < m) m = c; return m; }
// @ts-ignore
@inline function hi3(a: f32, b: f32, c: f32): f32 { let m = a; if (b > m) m = b; if (c > m) m = c; return m; }
export function packBox(h: i32, cb: i32, lo: i32, hi: i32): void {
  const lx = F(lo), ly = F(lo + 4), lz = F(lo + 8), hx = F(hi), hy = F(hi + 4), hz = F(hi + 8);
  const ox = F(h + 20), oy = F(h + 24), oz = F(h + 28), sx = F(h + 32), sy = F(h + 36), sz = F(h + 40);
  const order = I(h + 8), ib = I(h + 12), vb = I(h + 16);
  let n = I(h), end = n + (I(h + 4) << 4);
  while (n < end) {
    const link = I(n + 12);
    const hit = !(lx > ox + <f32>load<u16>(n + 6) * sx) && !(hx < ox + <f32>load<u16>(n) * sx) && !(lz > oz + <f32>load<u16>(n + 10) * sz) && !(hz < oz + <f32>load<u16>(n + 4) * sz) && !(ly > oy + <f32>load<u16>(n + 8) * sy) && !(hy < oy + <f32>load<u16>(n + 2) * sy);
    if (link >= 0) { n += hit ? 16 : link << 4; continue; }
    n += 16;
    if (!hit) continue;
    let o = order + ((link & 0xfffffff) << 2); const e = o + (((link >>> 28) & 7) << 2) + 4;
    for (; o < e; o += 4) {
      const t = I(o), x = ib + t * 12, a = vb + I(x) * 12, b = vb + I(x + 4) * 12, c = vb + I(x + 8) * 12;
      if (lx > hi3(F(a), F(b), F(c)) || hx < lo3(F(a), F(b), F(c)) || lz > hi3(F(a + 8), F(b + 8), F(c + 8)) || hz < lo3(F(a + 8), F(b + 8), F(c + 8)) || ly > hi3(F(a + 4), F(b + 4), F(c + 4)) || hy < lo3(F(a + 4), F(b + 4), F(c + 4))) continue;
      call_indirect<void>(I(I(cb) + 8), cb, 0, t);
    }
  }
}
let r0: f32 = 0;
export function packRay(h: i32, cb: i32, from: i32, to: i32, amin: i32, amax: i32): void {
  const fx = F(from), fy = F(from + 4), fz = F(from + 8), tx = F(to), ty = F(to + 4), tz = F(to + 8);
  const dz = tz - fz, dx = tx - fx, dy = ty - fy, il = <f32>1 / sqrt<f32>(dz * dz + (dx * dx + dy * dy));
  const nz = dz * il, ny = dy * il, nx = dx * il, BIG: f32 = 999999984306749440;
  const iz = nz == 0 ? BIG : <f32>1 / nz, iy = ny == 0 ? BIG : <f32>1 / ny, ix = nx == 0 ? BIG : <f32>1 / nx;
  const len = nz * dz + (nx * dx + dy * ny);
  const mxx = F(amax), mxy = F(amax + 4), mxz = F(amax + 8), mnx = F(amin), mny = F(amin + 4), mnz = F(amin + 8);
  const Hz = (tz > fz ? tz : fz) + mxz, Hy = (ty > fy ? ty : fy) + mxy, Hx = (tx > fx ? tx : fx) + mxx;
  const Lz = (tz < fz ? tz : fz) + mnz, Ly = (ty < fy ? ty : fy) + mny, Lx = (tx < fx ? tx : fx) + mnx;
  const ox = F(h + 20), oy = F(h + 24), oz = F(h + 28), sx = F(h + 32), sy = F(h + 36), sz = F(h + 40);
  const order = I(h + 8), ib = I(h + 12), vb = I(h + 16);
  let n = I(h), end = n + (I(h + 4) << 4);
  while (n < end) {
    const link = I(n + 12);
    const hit = test(ox + <f32>load<u16>(n) * sx, oy + <f32>load<u16>(n + 2) * sy, oz + <f32>load<u16>(n + 4) * sz, ox + <f32>load<u16>(n + 6) * sx, oy + <f32>load<u16>(n + 8) * sy, oz + <f32>load<u16>(n + 10) * sz, fx, fy, fz, ix, iy, iz, len, mnx, mny, mnz, mxx, mxy, mxz, Lx, Ly, Lz, Hx, Hy, Hz);
    if (link >= 0) { n += hit ? 16 : link << 4; continue; }
    n += 16;
    if (!hit) continue;
    let o = order + ((link & 0xfffffff) << 2); const e = o + (((link >>> 28) & 7) << 2) + 4;
    for (; o < e; o += 4) {
      const t = I(o), x = ib + t * 12, a = vb + I(x) * 12, b = vb + I(x + 4) * 12, c = vb + I(x + 8) * 12;
      if (test(lo3(F(a), F(b), F(c)), lo3(F(a + 4), F(b + 4), F(c + 4)), lo3(F(a + 8), F(b + 8), F(c + 8)), hi3(F(a), F(b), F(c)), hi3(F(a + 4), F(b + 4), F(c + 4)), hi3(F(a + 8), F(b + 8), F(c + 8)), fx, fy, fz, ix, iy, iz, len, mnx, mny, mnz, mxx, mxy, mxz, Lx, Ly, Lz, Hx, Hy, Hz)) call_indirect<void>(I(I(cb) + 8), cb, 0, t);
    }
  }
}
// The same sums in the same order as function 142's.
// @ts-ignore
@inline function test(ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32, fx: f32, fy: f32, fz: f32, ix: f32, iy: f32, iz: f32, len: f32, mnx: f32, mny: f32, mnz: f32, mxx: f32, mxy: f32, mxz: f32, Lx: f32, Ly: f32, Lz: f32, Hx: f32, Hy: f32, Hz: f32): bool {
  if (Ly > by || Lz > bz || Hz < az || Lx > bx || Hx < ax || Hy < ay) return false;
  const X1 = bx - mnx, X0 = ax - mxx, Y0 = ay - mxy, Y1 = by - mny, Z0 = az - mxz, Z1 = bz - mnz;
  const nX = ix < 0, nY = iy < 0, nZ = iz < 0;
  const x0 = ix * ((nX ? X1 : X0) - fx), y1 = iy * ((nY ? Y0 : Y1) - fy);
  if (x0 > y1) return false;
  const y0 = iy * ((nY ? Y1 : Y0) - fy), x1 = ix * ((nX ? X0 : X1) - fx);
  if (y0 > x1) return false;
  const t0 = y0 > x0 ? y0 : x0, z1 = iz * ((nZ ? Z0 : Z1) - fz);
  if (t0 > z1) return false;
  const z0 = iz * ((nZ ? Z1 : Z0) - fz), t1 = y1 < x1 ? y1 : x1;
  if (z0 > t1) return false;
  return (t0 < z0 ? z0 : t0) < len && (z1 < t1 ? z1 : t1) > 0;
}

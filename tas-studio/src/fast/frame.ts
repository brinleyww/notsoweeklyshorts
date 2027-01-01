// A whole millisecond of the car, as the physics' own _updateCarModel does it, for the frames where the car's body touches nothing.
// Line for line the same sums in the same order, so the results are the same to the last bit. Anything else goes to the originals.
import { I, F, near, ray, H, car, touch, KEYS, KEYBUF, RES, SPOT, forget as forgetList } from "./rays";
import { on as fx, controls, held, whole, after } from "./fx";
export { blockBytes, setup, notes, noteList, wipe, ray, near, tri} from "./rays";
export { fxRecord, fxWork, fxHash, fxZone, fxUsed, fxSetup, fxFlush } from "./fx";
@external("g", "update") declare function realUpdate(id: i32, up: i32, right: i32, down: i32, left: i32, reset: i32, out: i32): void;
@external("g", "wake") declare function realWake(track: i32, pos: i32): void;
@external("g", "gate") declare function realGate(out: i32, track: i32, box: i32, index: i32): void;
@external("g", "malloc") declare function malloc(n: i32): i32;
// @ts-ignore
@inline function B(p: i32): i32 { return load<u8>(p); }
// @ts-ignore
@inline function S(p: i32, v: f32): void { store<f32>(p, v); }
// @ts-ignore
@inline function W(p: i32, v: i32): void { store<i32>(p, v); }
// @ts-ignore
@inline function C(to: i32, from: i32): void { store<i64>(to, load<i64>(from)); }
// @ts-ignore
@inline function D(p: i32): f64 { return load<f64>(p); }
let carId: i32 = -1, touched: bool = false;
export function bind(id: i32): void { carId = id; forget(); }
// Nothing kept from before counts any more (the memory was put back).
export function forget(): void { forgetList(); gFree = -1; if (H) W(H + 48, -1); }

// The game's own sin, cos, atan2 and pow.
function s64(x: f64): f32 { const a = x * x, b = x * a; return <f32>(((b * (a * a)) * ((a * 0.000002718311493989822) + -0.00019839334836096632)) + ((b * ((a * 0.008333329385889463) + -0.16666666641626524)) + x)); }
function c64(x: f64): f32 { const a = x * x, b = a * a; return <f32>(((a * b) * ((a * 0.00002439044879627741) + -0.001388676377460993)) + ((b * 0.04166662332373906) + ((a * -0.499999997251031) + 1))); }
let rem: f64 = 0;
function reduce(x: f32): i32 {
  const v = <f64>x; let q = ((v * 0.6366197723675814) + 6755399441055744) + -6755399441055744;
  rem = (v + (q * -1.5707963109016418)) + (q * -1.5893254773528196e-8);
  let n = <i32>q;
  if (rem < -0.7853981852531433) { q = q + -1; rem = (v + (q * -1.5707963109016418)) + (q * -1.5893254773528196e-8); n--; }
  else if (rem > 0.7853981852531433) { q = q + 1; rem = (v + (q * -1.5707963109016418)) + (q * -1.5893254773528196e-8); n++; }
  return n & 3;
}
// The wheels turn without end, so their angle reaches 1305022426 (about 4.2e8) never.
function sinf(x: f32): f32 {
  const b = reinterpret<i32>(x), a = b & 0x7fffffff;
  if (a <= 1061752794) return a < 964689920 ? x : s64(<f64>x);
  const v = <f64>x;
  if (a <= 1081824209) {
    if (a <= 1075235811) return b < 0 ? -c64(v + 1.5707963267948966) : c64(v + -1.5707963267948966);
    return s64(-((b >= 0 ? <f64>-3.141592653589793 : <f64>3.141592653589793) + v));
  }
  if (a <= 1088565717) {
    if (a <= 1085271519) return b < 0 ? c64(v + 4.71238898038469) : -c64(v + -4.71238898038469);
    return s64((b < 0 ? <f64>6.283185307179586 : <f64>-6.283185307179586) + v);
  }
  if (a >= 2139095040) return x - x;
  const n = reduce(x);
  return n == 0 ? s64(rem) : n == 1 ? c64(rem) : n == 2 ? s64(-rem) : -c64(rem);
}
function cosf(x: f32): f32 {
  const b = reinterpret<i32>(x), a = b & 0x7fffffff;
  if (a <= 1061752794) return a < 964689920 ? 1 : c64(<f64>x);
  const v = <f64>x;
  if (a <= 1081824209) {
    if (a >= 1075235812) return -c64((b < 0 ? <f64>3.141592653589793 : <f64>-3.141592653589793) + v);
    return b < 0 ? s64(v + 1.5707963267948966) : s64(1.5707963267948966 - v);
  }
  if (a <= 1088565717) {
    if (a >= 1085271520) return c64((b < 0 ? <f64>6.283185307179586 : <f64>-6.283185307179586) + v);
    return b < 0 ? s64(-4.71238898038469 - v) : s64(v + -4.71238898038469);
  }
  if (a >= 2139095040) return x - x;
  const n = reduce(x);
  return n == 0 ? c64(rem) : n == 1 ? s64(-rem) : n == 2 ? -c64(rem) : s64(rem);
}
function atanf(x: f32): f32 {
  const b = reinterpret<i32>(x), a = b & 0x7fffffff;
  if (a >= 1283457024) return a > 2139095040 ? x : copysign<f32>(1.57079625, x);
  let k = -1, v = x;
  if (a <= 1054867455) { if (a < 964689920) return x; }
  else {
    v = abs(v);
    if (a <= 1066926079) { if (a <= 1060110335) { k = 0; v = ((v + v) + -1) / (v + 2); } else { k = 1; v = (v + -1) / (v + 1); } }
    else if (a <= 1075576831) { k = 2; v = (v + -1.5) / ((v * 1.5) + 1); } else { k = 3; v = <f32>-1 / v; }
  }
  const z = v * v, w = z * z, p = w * ((w * -0.106480174) + -0.199991584), q = z * ((w * ((w * 0.0616876073) + 0.142536357)) + 0.333333284);
  if (a <= 1054867455) return v - (v * (p + q));
  k <<= 2;
  const r = F(k + 15392) - (((v * (p + q)) - F(k + 15408)) - v);
  return b < 0 ? -r : r;
}
function atan2f(y: f32, x: f32): f32 {
  let a = reinterpret<i32>(x), b = reinterpret<i32>(y);
  if ((a & 0x7fffffff) > 2139095040 || (b & 0x7fffffff) > 2139095040) return y + x;
  if (a == 1065353216) return atanf(y);
  const s = (a >>> 30) & 2, m = s | (b >>> 31);
  b &= 0x7fffffff; a &= 0x7fffffff;
  if (!b) return m == 2 ? 3.14159274 : m == 3 ? -3.14159274 : y;
  if (!a || a == 2139095040 || b == 2139095040 || !(<u32>(a + 218103808) >= <u32>b)) { if (a == 2139095040) return b == 2139095040 ? F((m << 2) + 15356) : F((m << 2) + 15372); return copysign<f32>(1.57079637, y); }
  const v: f32 = s && <u32>(b + 218103808) < <u32>a ? 0 : atanf(abs(y / x));
  return m == 0 ? v : m == 1 ? -v : m == 2 ? <f32>3.14159274 - (v + 8.74227766e-8) : (v + 8.74227766e-8) + -3.14159274;
}
// For bases and powers that are ordinary positive numbers.
function powf(x: f32, y: f32): f32 {
  const i = reinterpret<i32>(x);
  if (i == 1065353216) return 1;
  const t = i - 1060306944, k = (t >>> 15) & 240;
  const r = (<f64>reinterpret<f32>(i - (t & -8388608)) * D(k + 18272)) + -1, r2 = r * r;
  const v = ((((r * 0.288457581109214) + -0.36092606229713164) * (r2 * r2)) + ((((r * 0.480898481472577) + -0.7213474675006291) * r2) + ((r * 1.4426950408774342) + (D(k + 18280) + <f64>(t >> 23))))) * <f64>y;
  const sh = D(1280), kd = v + sh, e = v - (kd - sh), ki = reinterpret<i64>(kd);
  return <f32>(((((D(1288) * e) + D(1296)) * (e * e)) + ((D(1304) * e) + 1)) * reinterpret<f64>((ki << 47) + load<i64>((((<i32>ki) & 31) << 3) + 1024)));
}
let pBase: f32 = -1, pRes: f32 = 0, pBase2: f32 = -1, pRes2: f32 = 0;
function damp(d: f32, dt: f32): f32 {
  const b: f32 = <f32>1 - d;
  if (b == pBase) return pRes;
  if (b == pBase2) return pRes2;
  if (b <= 0 || b >= 2) return b == 0 ? 0 : NaN;
  pBase2 = pBase; pRes2 = pRes; pBase = b; pRes = powf(b, dt);
  return pRes;
}

let qx: f32 = 0, qy: f32 = 0, qz: f32 = 0, qw: f32 = 0;
// A rotation matrix's quaternion.
function quat(m: i32): void {
  const a = F(m), b = F(m + 20), c = F(m + 40), t = (a + b) + c;
  if (t > 0) { const r = sqrt<f32>(t + 1), s = <f32>0.5 / r; qz = s * (F(m + 16) - F(m + 4)); qy = s * (F(m + 8) - F(m + 32)); qx = s * (F(m + 36) - F(m + 24)); qw = r * 0.5; return; }
  const i = a < b ? (b < c ? 2 : 1) : a < c ? 2 : 0, j = i == 2 ? 0 : i + 1, k = i ? i - 1 : 2;
  const I4 = i << 2, J4 = j << 2, K4 = k << 2, mi = m + (i << 4), mj = m + (j << 4), mk = m + (k << 4), q = H + 128;
  const r = sqrt<f32>(((F(mi + I4) - F(mj + J4)) - F(mk + K4)) + 1), s = <f32>0.5 / r;
  S(q + I4, r * 0.5); S(q + 12, (F(mk + J4) - F(mj + K4)) * s); S(q + J4, s * (F(mj + I4) + F(mi + J4))); S(q + K4, s * (F(mk + I4) + F(mi + K4)));
  qx = F(q); qy = F(q + 4); qz = F(q + 8); qw = F(q + 12);
}
// Where a body at pose m is after dt at these speeds.
function move(m: i32, v: i32, w: i32, dt: f32, to: i32): void {
  const px = F(m + 48) + dt * F(v), py = F(m + 52) + dt * F(v + 4), pz = F(m + 56) + dt * F(v + 8);
  const wz = F(w + 8), wx = F(w), wy = F(w + 4);
  let l = sqrt<f32>((wz * wz) + ((wx * wx) + (wy * wy)));
  if (dt * l > 0.785398185) l = <f32>0.785398185 / dt;
  const k: f32 = l < 0.00100000005 ? (dt * 0.5) + ((((dt * (dt * dt)) * -0.020833334) * l) * l) : sinf(dt * (l * 0.5)) / l;
  quat(m);
  const v9 = qz, v7 = qx, v8 = qy, v10 = qw, v11 = wz * k, c = cosf((dt * l) * 0.5), v5 = wy * k, v6 = wx * k;
  const a = ((v7 * v11) + ((v8 * c) + (v10 * v5))) - (v9 * v6), b = (((c * v10) - (v6 * v7)) - (v5 * v8)) - (v11 * v9), d = ((v6 * v8) + ((c * v9) + (v11 * v10))) - (v5 * v7), e = ((v5 * v9) + ((c * v7) + (v6 * v10))) - (v11 * v8);
  const n: f32 = <f32>1 / sqrt<f32>((b * b) + ((d * d) + ((e * e) + (a * a)))), y = a * n, z = d * n, q = b * n, x = e * n;
  const s: f32 = <f32>2 / ((q * q) + ((z * z) + ((x * x) + (y * y)))), zs = z * s, yz = y * zs, xs = x * s, wxs = q * xs, xz = x * zs, ys = y * s, wys = q * ys, xy = x * ys, wzs = q * zs, xx = x * xs, yy = y * ys, zz = z * zs;
  S(to + 36, yz + wxs); S(to + 32, xz - wys); S(to + 24, yz - wxs); S(to + 16, xy + wzs); S(to + 8, xz + wys); S(to + 4, xy - wzs); S(to + 40, <f32>1 - (xx + yy)); S(to + 20, <f32>1 - (xx + zz)); S(to, <f32>1 - (yy + zz));
  W(to + 12, 0); W(to + 28, 0); W(to + 44, 0); W(to + 60, 0);
  S(to + 48, px); S(to + 52, py); S(to + 56, pz);
}
// A push p on the body at r from its middle.
// @ts-ignore
@inline function kick(rb: i32, px: f32, py: f32, pz: f32, rx: f32, ry: f32, rz: f32): void {
  const m = F(rb + 344);
  if (m == 0) return;
  const fx = F(rb + 348), fy = F(rb + 352), fz = F(rb + 356);
  S(rb + 312, (m * (px * fx)) + F(rb + 312)); S(rb + 316, (m * (py * fy)) + F(rb + 316)); S(rb + 320, (m * (pz * fz)) + F(rb + 320));
  const y = fy * py, x = fx * px, c = (rx * y) - (ry * x), z = fz * pz, a = (ry * z) - (rz * y), b = (rz * x) - (rx * z);
  S(rb + 328, (((F(rb + 272) * c) + ((F(rb + 264) * a) + (F(rb + 268) * b))) * F(rb + 544)) + F(rb + 328));
  S(rb + 332, (F(rb + 548) * ((F(rb + 288) * c) + ((F(rb + 280) * a) + (b * F(rb + 284))))) + F(rb + 332));
  S(rb + 336, (F(rb + 552) * ((F(rb + 304) * c) + ((F(rb + 296) * a) + (b * F(rb + 300))))) + F(rb + 336));
}
// @ts-ignore
@inline function clamp(v: f32): f32 { return v < 0 ? 0 : v > 1 ? 1 : v; }

let lox: f32 = 0, loy: f32 = 0, loz: f32 = 0, hix: f32 = 0, hiy: f32 = 0, hiz: f32 = 0;
function box(s: i32, m: i32): void {
  const g = F(s + 44), v12 = F(m + 8), v13 = F(m), v14 = F(m + 4), v7 = F(m + 24), v8 = F(m + 16), v15 = F(m + 20), v5 = F(m + 40), v11 = F(m + 32), v18 = F(m + 36);
  const z0 = F(s + 64), z1 = F(s + 80), x0 = F(s + 56), x1 = F(s + 72), y0 = F(s + 60), y1 = F(s + 76), cz = (z1 + z0) * 0.5, cx = (x1 + x0) * 0.5, cy = (y1 + y0) * 0.5, ez = g + ((z1 - z0) * 0.5), ex = g + ((x1 - x0) * 0.5), ey = g + ((y1 - y0) * 0.5);
  const pz = F(m + 56) + ((v5 * cz) + ((v11 * cx) + (v18 * cy))), rz = (ez * abs(v5)) + ((ex * abs(v11)) + (ey * abs(v18)));
  const py = F(m + 52) + ((cz * v7) + ((cx * v8) + (cy * v15))), ry = (ez * abs(v7)) + ((ex * abs(v8)) + (ey * abs(v15)));
  const px = F(m + 48) + ((cz * v12) + ((cx * v13) + (cy * v14))), rx = (ez * abs(v12)) + ((ex * abs(v13)) + (ey * abs(v14)));
  loz = pz - rz; loy = py - ry; lox = px - rx; hiz = rz + pz; hiy = ry + py; hix = rx + px;
}
// Lifts a leaf out of the tree, as the physics' own tree does.
function pluck(t: i32, n: i32): i32 {
  if (I(t) == n) { W(t, 0); return 0; }
  const p = I(n + 32), sib = I(p + (I(p + 40) != n ? 4 : 0) + 36); let g = I(p + 32);
  touch(p); touch(sib);
  const old = I(t + 4);
  if (!g) { W(t, sib); W(sib + 32, 0); if (old) { W(19552, I(19552) + 1); free(I(old - 4)); } W(t + 4, p); return I(t); }
  W(g + (I(g + 40) == p ? 4 : 0) + 36, sib); W(sib + 32, g);
  if (old) { W(19552, I(19552) + 1); free(I(old - 4)); }
  W(t + 4, p);
  while (g) {
    touch(g);
    const a = I(g + 36), b = I(g + 40), o0 = F(g), o1 = F(g + 4), o2 = F(g + 8), o3 = F(g + 16), o4 = F(g + 20), o5 = F(g + 24);
    const n0 = F(a) < F(b) ? F(a) : F(b), n3 = F(a + 16) > F(b + 16) ? F(a + 16) : F(b + 16), n1 = F(a + 4) < F(b + 4) ? F(a + 4) : F(b + 4), n4 = F(a + 20) > F(b + 20) ? F(a + 20) : F(b + 20), n2 = F(a + 8) < F(b + 8) ? F(a + 8) : F(b + 8), n5 = F(a + 24) > F(b + 24) ? F(a + 24) : F(b + 24);
    S(g, n0); S(g + 16, n3); S(g + 4, n1); S(g + 20, n4); S(g + 8, n2); S(g + 24, n5);
    if (n0 == o0 && n1 == o1 && n2 == o2 && n3 == o3 && n4 == o4 && n5 == o5) return g;
    g = I(g + 32);
  }
  return I(t);
}
@external("g", "free") declare function free(p: i32): void;
// @ts-ignore
@inline function sum(a: i32, b: i32): void {
  const x0 = F(a), y0 = F(b), x3 = F(a + 16), y3 = F(b + 16), x1 = F(a + 4), y1 = F(b + 4), x4 = F(a + 20), y4 = F(b + 20), x2 = F(a + 8), y2 = F(b + 8), x5 = F(a + 24), y5 = F(b + 24);
  m0 = y0 > x0 ? x0 : y0; m3 = y3 < x3 ? x3 : y3; m1 = y1 > x1 ? x1 : y1; m4 = y4 < x4 ? x4 : y4; m2 = y2 > x2 ? x2 : y2; m5 = y5 < x5 ? x5 : y5;
}
let m0: f32 = 0, m1: f32 = 0, m2: f32 = 0, m3: f32 = 0, m4: f32 = 0, m5: f32 = 0;
// Puts a leaf back in below root r. False when the tree has no spare node to use (then the original does it).
function graft(t: i32, r: i32, n: i32): void {
  touch(n);
  if (!I(t)) { W(t, n); W(n + 32, 0); return; }
  let c = I(r + 40);
  const z = F(n + 8) + F(n + 24), y = F(n + 4) + F(n + 20), x = F(n) + F(n + 16);
  while (c) {
    const a = I(r + 36);
    const da = (abs(x - (F(a) + F(a + 16))) + abs(y - (F(a + 4) + F(a + 20)))) + abs(z - (F(a + 8) + F(a + 24))), dc = (abs(x - (F(c) + F(c + 16))) + abs(y - (F(c + 4) + F(c + 20)))) + abs(z - (F(c + 8) + F(c + 24)));
    r = da < dc ? a : c;
    c = I(r + 40);
  }
  const p = I(r + 32); let q = I(t + 4);
  W(t + 4, 0);
  touch(q); touch(r); if (p) touch(p);
  W(q + 36, 0); W(q + 40, 0); W(q + 32, p);
  sum(n, r);
  S(q, m0); S(q + 16, m3); S(q + 4, m1); S(q + 20, m4); S(q + 8, m2); S(q + 24, m5);
  if (!p) { W(q + 36, r); W(r + 32, q); W(q + 40, n); W(n + 32, q); W(t, q); return; }
  W(p + (I(I(r + 32) + 40) == r ? 4 : 0) + 36, q); W(q + 36, r); W(r + 32, q); W(q + 40, n); W(n + 32, q);
  let g = p, k = q;
  while (g) {
    if (F(g) <= F(k) && F(g + 4) <= F(k + 4) && F(g + 8) <= F(k + 8) && F(g + 16) >= F(k + 16) && F(g + 20) >= F(k + 20) && F(g + 24) >= F(k + 24)) return;
    touch(g);
    const a = I(g + 36), b = I(g + 40);
    S(g, F(b) > F(a) ? F(a) : F(b)); S(g + 16, F(a + 16) > F(b + 16) ? F(a + 16) : F(b + 16)); S(g + 4, F(a + 4) < F(b + 4) ? F(a + 4) : F(b + 4)); S(g + 20, F(a + 20) > F(b + 20) ? F(a + 20) : F(b + 20)); S(g + 8, F(a + 8) < F(b + 8) ? F(a + 8) : F(b + 8)); S(g + 24, F(a + 24) > F(b + 24) ? F(a + 24) : F(b + 24));
    k = g; g = I(g + 32);
  }
}
// The tree's own upkeep: one leaf a frame is taken out and put back.
function tend(t: i32): void {
  let n = I(t);
  if (!n) return;
  let bit = 0;
  while (I(n + 40)) {
    let p = I(n + 32);
    if (<u32>n >= <u32>p) p = n;
    else {
      const first = I(p + 40) == n, oth = I(p + (first ? 0 : 4) + 36), g = I(p + 32);
      touch(p); touch(n); touch(oth); touch(I(n + 36)); touch(I(n + 40)); if (g) touch(g);
      if (g) W(g + (I(g + 40) == p ? 4 : 0) + 36, n); else W(t, n);
      W(oth + 32, n); W(p + 32, n); W(n + 32, g);
      W(p + 36, I(n + 36)); W(p + 40, I(n + 40));
      W(I(n + 36) + 32, p); W(I(n + 40) + 32, p);
      W(n + 36 + (first ? 4 : 0), p); W(n + 36 + (first ? 0 : 4), oth);
      for (let k = 0; k < 32; k += 8) { const a = load<i64>(p + k); store<i64>(p + k, load<i64>(n + k)); store<i64>(n + k, a); }
    }
    n = I(p + (((I(t + 16) >>> bit) & 1) << 2) + 36);
    bit = (bit + 1) & 31;
  }
  const r = pluck(t, n);
  graft(t, r ? I(t) : 0, n);
  W(t + 16, I(t + 16) + 1);
}

// Whether waking and sleeping the track's pieces round pos would change anything. Same look-ups as the game's.
function cell(map: i32, k: i32): i32 {
  const n = I(map + 4);
  if (!n) return 0;
  const two = popcnt(n) <= 1, at = two ? (n - 1) & k : <u32>k < <u32>n ? k : <i32>(<u32>k % <u32>n);
  let p = I(I(map) + (at << 2));
  if (!p) return 0;
  for (p = I(p); p; p = I(p)) {
    const h = I(p + 4);
    if (h == k) { if (I(p + 8) == k) return p; }
    else if ((two ? (n - 1) & h : <u32>h >= <u32>n ? <i32>(<u32>h % <u32>n) : h) != at) return 0;
  }
  return 0;
}
// The game's own waking, which first copies the whole slice of the map the cell is in: here it gets a map with just that cell.
function wake(t: i32, pos: i32): void {
  const m = t + 40, x = <i32>floor<f32>(F(pos) * 0.0500000007), y = <i32>floor<f32>(F(pos + 4) * 0.0500000007), z = <i32>floor<f32>(F(pos + 8) * 0.0500000007), q = H + 768;
  const a = cell(m, x), b = a ? cell(a + 12, y) : 0, c = b ? cell(b + 12, z) : 0;
  C(q + 160, m); C(q + 168, m + 8);
  if (!c) W(m + 4, 0);
  else {
    // Nodes at q, q + 40 and q + 80: next, hash, key, then the map or list inside. Their bucket arrays at q + 128.
    one(m, q, q + 128, x); one(q + 12, q + 40, q + 132, y); one(q + 52, q + 80, q + 136, z);
    W(q + 92, I(c + 12)); W(q + 96, I(c + 16)); W(q + 100, I(c + 16));
  }
  realWake(t, pos);
  C(m, q + 160); C(m + 8, q + 168);
}
function one(map: i32, node: i32, buckets: i32, key: i32): void {
  W(map, buckets); W(map + 4, 1); W(map + 8, node); W(map + 12, 1); S(map + 16, 1);
  W(buckets, map + 8); W(node, 0); W(node + 4, key); W(node + 8, key);
}
function wakes(t: i32, pos: i32): bool {
  const x = F(pos), y = F(pos + 4), z = F(pos + 8);
  const g = I(t + 20);
  if (g) { if (y < 4) { if (!B(g + 8)) return true; } else if (y > 5 && B(g + 8) == 1) return true; }
  const m = I(t + 24);
  if (m) {
    const dz = F(m + 20) - z, dx = F(m + 12) - x, dy = F(m + 16) - y, d = sqrt<f32>((dz * dz) + ((dx * dx) + (dy * dy))), r = F(m + 28);
    if (d > r + -10) { if (!B(m + 32)) return true; } else if (d < r + -20 && B(m + 32) == 1) return true;
  }
  for (let p = I(t + 60), e = I(t + 64); p != e; p += 4) {
    const o = I(p);
    if (B(o) == 1 && (x < F(o + 76) + -3 || x > F(o + 92) + 3 || y < F(o + 80) + -3 || y > F(o + 96) + 3 || z < F(o + 84) + -3 || z > F(o + 100) + 3)) return true;
  }
  const a = cell(t + 40, <i32>floor<f32>(x * 0.0500000007));
  if (!a) return false;
  const b = cell(a + 12, <i32>floor<f32>(y * 0.0500000007));
  if (!b) return false;
  const c = cell(b + 12, <i32>floor<f32>(z * 0.0500000007));
  if (!c) return false;
  for (let p = I(c + 12), e = I(c + 16); p != e; p += 4) {
    const o = I(p);
    if (!B(o) && x >= F(o + 76) + -3 && x <= F(o + 92) + 3 && y >= F(o + 80) + -3 && y <= F(o + 96) + 3 && z >= F(o + 84) + -3 && z <= F(o + 100) + 3) return true;
  }
  return false;
}

// How far the car may go from (gx, gy, gz) before any of the gates it could pass is within reach.
let gFree: f32 = -1, gx: f32 = 0, gy: f32 = 0, gz: f32 = 0, gIndex: i32 = -2, gList: i32 = 0;
function gates(track: i32, index: i32, x: f32, y: f32, z: f32): bool {
  let list = track + 24, want = -1;
  if (index >= 0) { list = track + 36; want = I(I(track + 48) + (index << 2)); }
  if (gFree > 0 && gIndex == index && gList == list && (abs(x - gx) + abs(y - gy)) + abs(z - gz) < gFree) return false;
    let free: f32 = 1e9;
  for (let p = I(list), e = I(list + 4); p != e; p += 32) {
    if (I(p + 24) != want) continue;
    const c = I(p + 28), dx = x - <f32>(I(p + 4) * 5), dy = y - <f32>(I(p + 8) * 5), dz = z - <f32>(I(p + 12) * 5);
    const off = sqrt<f32>(F(c + 4) * F(c + 4) + F(c + 8) * F(c + 8) + F(c + 12) * F(c + 12)), size = sqrt<f32>(F(c + 20) * F(c + 20) + F(c + 24) * F(c + 24) + F(c + 28) * F(c + 28)), own = sqrt<f32>(F(1352) * F(1352) + F(1356) * F(1356) + F(1360) * F(1360));
    free = min(free, sqrt<f32>(dx * dx + dy * dy + dz * dz) * 0.999 - (off + size * 0.5 + own + 0.1));
  }
  gx = x; gy = y; gz = z; gIndex = index; gList = list; gFree = free;
  return free <= 0;
}

export function update(id: i32, up: i32, right: i32, down: i32, left: i32, reset: i32, out: i32): void {
    const pp = id == carId && I(I(car + 32) + 136) == 4 && !I(I(car + 32) + 120) ? I(car + 188) : 0;
  const done = I(car + 168) != -1;
  if (!pp || reset || I(car + 172) > 5999998) { realUpdate(id, up, right, down, left, reset, out); return; }
  const rb = I(car + 36), veh = I(car + 32), wh = I(veh + 144), track = I(car + 24), w = I(track + 4), cp = car + 124;
  if (full || pp != lastPp) { lastPp = pp; touch(pp); touch(car); touch(rb); touch(veh); touch(wh); touch(w); touch(I(w + 68)); touch(I(rb + 480)); touch(I(rb + 188)); touch(out); touch(19552); }
  if ((abs(F(pp) - F(cp)) + abs(F(pp + 4) - F(cp + 4))) + abs(F(pp + 8) - F(cp + 8)) > 1.5) {
    C(pp + 8, cp + 8); C(pp, cp);
    if (wakes(track, cp)) { wake(track, cp); W(H + 48, -1); }
  }
  { // Downforce.
    const v28 = F(rb + 320), v30 = F(rb + 312), v31 = F(rb + 316), x = F(car + 140), q = F(car + 152), z = F(car + 148), y = F(car + 144);
    const s: f32 = <f32>2 / ((q * q) + ((z * z) + ((x * x) + (y * y)))), xs = x * s, xx = x * xs, ys = y * s, yy = y * ys, v33: f32 = <f32>1 - (xx + yy), zs = z * s, xz = x * zs, wy = q * ys, v38 = (xz - wy) * 0, yz = y * zs, wx = q * xs, v37 = yz + wx;
    const t5 = v28 * (v33 + (v38 + (v37 * 0))), a = xz + wy, zz = z * zs, b = (<f32>1 - (yy + zz)) * 0, xy = x * ys, wz = q * zs, c = xy - wz, d = yz - wx, e = (xy + wz) * 0, f: f32 = <f32>1 - (xx + zz);
    const v = abs((t5 + ((v30 * (a + (b + (c * 0)))) + (v31 * (d + (e + (f * 0)))))));
    const fz = (((v33 * 0) + (v38 - v37)) * v) * 0.0500000007, fy = (((d * 0) + (e - f)) * v) * 0.0500000007, fx = (((a * 0) + (b - c)) * v) * 0.0500000007, m = F(rb + 344);
    W(car + 120, 0); S(car + 116, fz); S(car + 112, fy); S(car + 108, fx);
    S(rb + 312, F(rb + 312) + (m * (F(rb + 348) * fx))); S(rb + 316, F(rb + 316) + (m * (F(rb + 352) * fy))); S(rb + 320, F(rb + 320) + (m * (F(rb + 356) * fz)));
  }
  // Past the finish the car gets no keys, though its state still says which are down.
  const up0 = up, right0 = right, down0 = down, left0 = left;
  if (done) { up = 0; right = 0; down = 0; left = 0; }
  store<u8>(car + 185, 0);
  W(car + 172, I(car + 172) + 1);
  const c0 = B(wh + 84), c1 = B(wh + 368), c3 = B(wh + 936), speed = F(veh + 112);
  const grounded = c0 || c1 || B(wh + 652) || (c3 & 1);
  S(rb + 444, clamp(F(car))); S(rb + 448, clamp(F(!grounded && down ? car + 8 : car + 4)));
  let engine: f32 = 0;
  if (!grounded) {
    const a = F(car + 160) + 0.00100000005;
    S(car + 160, a);
    if (a > 0.200000003) store<i64>(car + 160, 4489188110467124429); else if (up && F(car + 164) == 0) engine = 4000;
  } else {
    W(car + 160, 0);
    let a = F(car + 164) + -0.00100000005;
    S(car + 164, a);
    if (a < 0) { a = 0; W(car + 164, 0); }
    if (up && a == 0) engine = 4000;
  }
  let brake: f32 = 0;
  if (down) {
    if (!grounded || speed > 1) { brake = 10; store<u8>(car + 185, 1); }
    else { engine = ((speed / 100) + 1) * -2000; engine = engine > -2000 ? engine : -2000; engine = engine < 0 ? engine : 0; }
  }
  S(wh + 1104, engine); S(wh + 820, engine); S(wh + 1108, brake); S(wh + 824, brake); S(wh + 540, brake); S(wh + 256, brake);
  { // Steering.
    let v22 = F(car + 152), v23 = F(car + 148), v24 = F(car + 140), v26 = F(car + 144);
    const v27: f32 = <f32>2 / ((v22 * v22) + ((v23 * v23) + ((v24 * v24) + (v26 * v26)))), v25 = v27 * -v23, v28 = -v24, v31 = v25 * v28, n26 = -v26, v30 = v27 * n26, v32 = v22 * v30, v35 = F(rb + 320), v29 = v30 * n26, v33 = F(rb + 312), v34 = F(rb + 316);
    let sx = ((v31 + v32) * v35) + (((((v23 * v25) - v29) + 1) * v33) + (v34 * ((v30 * v28) - (v22 * v25))));
    const u = v27 * v28;
    let sz = ((((v24 * u) - v29) + 1) * v35) + (((v31 - v32) * v33) + (v34 * ((v22 * u) - (v26 * v25))));
    let l = (sx * sx) + (sz * sz);
    if (l != 0) { l = sqrt<f32>(l); sz = sz / l; sx = sx / l; }
    let assist: f32 = 0;
    let k = speed / 30;
    k = k < 1 ? k : 1; k = k > 0 ? k : 0;
    const g: f32 = c0 || c1 ? k : 0;
    assist = g * <f32>(<f64>1.5707963267948966 - (<f64>atan2f(-sz, -sx) + 3.141592653589793));
    assist = assist < 0.410258055 ? assist : 0.410258055; assist = assist > -0.410258055 ? assist : -0.410258055;
    const fast = abs(speed), lock: f32 = <f32>155 / powf(fast > 46 ? fast : 46, 1.54999995);
    let st = F(car + 156);
    const was = st;
    if (left && !right) { st = st + 0.0100000007; st = st > 1 ? 1 : st; }
    else if (right && !left) { st = st + -0.0100000007; st = st < -1 ? -1 : st; }
    else if (st > 0) { st = st + -0.0100000007; st = st < 0 ? 0 : st; }
    else if (st < 0) { st = st + 0.0100000007; st = st > 0 ? 0 : st; }
    if (st != was) S(car + 156, st);
    st = lock * st;
    const turn: f32 = assist < 0 && st < 0 ? (assist > st ? st : assist) : assist > 0 && st > 0 ? (assist < st ? st : assist) : assist + st;
    S(wh + 516, turn); S(wh + 232, turn);
  }
  for (let k = 0, p = wh; k < 4; k++, p += 284) { const v: f32 = F(p + 32) < -0.200000003 ? 200 : 50; if (v != F(p + 216)) S(p + 216, v); }
  store<u8>(car + 184, 0); own = true;

  world(w, rb, 0.00100000005);
  wheels(veh, wh, rb, 0.00100000005);

  // The pose the game shows, and the car's own copy of it.
  const pose = H + 64, ms = I(rb + 480), own = car + 44;
  move(rb + 68, rb + 132, rb + 148, 0, pose);
  for (let a = 0; a < 48; a += 16) { S(ms + 4 + a, F(pose + a) + 0); S(ms + 8 + a, F(pose + a + 4) + 0); S(ms + 12 + a, F(pose + a + 8) + 0); W(ms + 16 + a, 0); S(own + a, F(pose + a) + 0); S(own + a + 4, F(pose + a + 4) + 0); S(own + a + 8, F(pose + a + 8) + 0); W(own + a + 12, 0); }
  for (let a = 48; a < 60; a += 4) { S(ms + 4 + a, F(pose + a) + 0); S(own + a, F(pose + a) + 0); }
  W(ms + 64, 0); W(own + 60, 0);
  store<i64>(rb + 412, 0); store<i64>(rb + 420, 0); store<i64>(rb + 428, 0); store<i64>(rb + 436, 0);
  C(car + 132, car + 100); C(car + 124, car + 92);
  quat(own);
  S(car + 140, qx); S(car + 144, qy); S(car + 148, qz); S(car + 152, qw);
  if (!done) passed();
  if (full) write(id, up0, right0, down0, left0, out);
}
let full: bool = true;

// @ts-ignore
@inline function over(a: i32, b: i32): bool { return F(a) <= F(b + 16) && F(a + 16) >= F(b) && F(a + 4) <= F(b + 20) && F(a + 20) >= F(b + 4) && F(a + 8) <= F(b + 24) && F(a + 24) >= F(b + 8); }
// Pairs for every piece whose box the car's new one meets, in the order the original finds them.
function meet(bp: i32, n: i32, leaf: i32): void {
  if (n == leaf || !over(n, leaf)) return;
  const c1 = I(n + 40);
  if (c1) { meet(bp, c1, leaf); meet(bp, I(n + 36), leaf); return; }
  const a = I(n + 36), b = I(leaf + 36), pc = I(bp + 136), l = I(pc + 16);
  W(bp + 160, I(bp + 160) + 1);
  for (let p = l, e = l + (I(pc + 8) << 4); p < e; p += 16) if ((I(p) == a && I(p + 4) == b) || (I(p) == b && I(p + 4) == a)) return;
  call_indirect<i32>(I(I(pc) + 8), pc, a, b);
}
// Drops the pairs that no longer meet; the original looks at a few of them each time, and so does this.
function part(bp: i32, disp: i32): void {
  const pc = I(bp + 136), n0 = I(pc + 8);
  if (n0 > 0) {
    const few = I(bp + 156) * n0 / 100, fresh = I(bp + 160);
    let n = few > fresh ? few : fresh;
    n = n0 < n ? n0 : n;
    for (let k = 0; k < n; k++) {
      const p = I(pc + 16) + ((I(bp + 184) + k) % I(pc + 8) << 4), a = I(p), b = I(p + 4);
      if (!over(I(a + 48), I(b + 48))) { call_indirect<i32>(I(I(pc) + 12), pc, a, b, disp); k--; n--; }
    }
    const m = I(pc + 8);
    W(bp + 184, m > 0 ? (I(bp + 184) + n) % m : 0);
  }
  W(bp + 160, 1);
}
function world(w: i32, rb: i32, dt: f32): void {
  const bp = I(w + 68), sh = I(rb + 192), inv = F(rb + 344), to = H + 64;
  S(rb + 412, (F(rb + 364) * F(rb + 348)) + F(rb + 412)); S(rb + 416, (F(rb + 368) * F(rb + 352)) + F(rb + 416)); S(rb + 420, (F(rb + 372) * F(rb + 356)) + F(rb + 420));
  const a = damp(F(rb + 444), dt), b = damp(F(rb + 448), dt);
  S(rb + 312, F(rb + 312) * a); S(rb + 316, a * F(rb + 316)); S(rb + 320, a * F(rb + 320)); S(rb + 328, F(rb + 328) * b); S(rb + 332, b * F(rb + 332)); S(rb + 336, b * F(rb + 336));
  move(rb + 4, rb + 312, rb + 328, dt, rb + 68);
  W(w + 32, 0); S(w + 28, dt); W(w + 48, I(w + 72));
  // Its box, now and where it is going; the pairs only change when that leaves the roomier box the tree has for it.
  box(sh, rb + 4);
  let x0 = lox + -0.0199999996, y0 = loy + -0.0199999996, z0 = loz + -0.0199999996, x1 = hix + 0.0199999996, y1 = hiy + 0.0199999996, z1 = hiz + 0.0199999996;
  box(sh, rb + 68);
  x0 = min(x0, lox + -0.0199999996); y0 = min(y0, loy + -0.0199999996); z0 = min(z0, loz + -0.0199999996); x1 = max(x1, hix + 0.0199999996); y1 = max(y1, hiy + 0.0199999996); z1 = max(z1, hiz + 0.0199999996);
  const px = I(rb + 188), leaf = I(px + 48), at = I(w + 8);
  if (I(px + 60) != 2 && !I(bp + 64) && F(bp + 140) == 0 && !I(bp + 164) && !B(bp + 194) && !B(bp + 193) && !I(bp + 152) && at == I(H + 48) && I(I(w + 16) + (at << 2) - 4) == I(H + 52)
    && F(leaf) <= x1 && F(leaf + 16) >= x0 && F(leaf + 4) <= y1 && F(leaf + 20) >= y0 && F(leaf + 8) <= z1 && F(leaf + 24) >= z0) {
    S(px + 16, x0); S(px + 20, y0); S(px + 24, z0); S(px + 32, x1); S(px + 36, y1); S(px + 40, z1);
    if (F(leaf) <= x0 && F(leaf + 4) <= y0 && F(leaf + 8) <= z0 && F(leaf + 16) >= x1 && F(leaf + 20) >= y1 && F(leaf + 24) >= z1) tend(bp + 4);
    else {
            const t = bp + 4, root = pluck(t, leaf);
      S(leaf, x0 + -0.0500000007); S(leaf + 4, y0 + -0.0500000007); S(leaf + 8, z0 + -0.0500000007); S(leaf + 16, x1 + 0.0500000007); S(leaf + 20, y1 + 0.0500000007); S(leaf + 24, z1 + 0.0500000007);
      graft(t, root ? I(t) : 0, leaf);
      meet(bp, I(t), leaf);
      tend(t);
      part(bp, I(w + 24));
    }
  } else {
        call_indirect<void>(I(I(w) + 8), w); call_indirect<void>(I(I(w) + 12), w);
    W(H + 48, I(w + 8)); W(H + 52, I(I(w + 16) + (I(w + 8) << 2) - 4));
  }
  const pc = I(bp + 136), disp = I(w + 24);
  for (let k = 0; k < I(pc + 8); k++) near(I(pc + 16) + (k << 4), disp, w + 28);
  let hit = false;
  for (let k = 0, n = I(disp + 12), l = I(disp + 20); k < n; k++) if (I(I(l + (k << 2)) + 748)) { hit = true; break; }
  S(w + 104, dt);
  touched = hit;
  if (hit) {
        call_indirect<void>(I(I(w) + 148), w); call_indirect<void>(I(I(w) + 152), w, w + 92); call_indirect<void>(I(I(w) + 144), w, dt);
    return;
  }
  const z: f32 = 0;
  S(rb + 312, (z + F(rb + 312)) + (dt * (inv * F(rb + 412)))); S(rb + 316, (z + F(rb + 316)) + (dt * (inv * F(rb + 416)))); S(rb + 320, (z + F(rb + 320)) + (dt * (inv * F(rb + 420))));
  const p = F(rb + 436), q = F(rb + 428), r = F(rb + 432);
  if (p != 0 || q != 0 || r != 0) {
    const tx = dt * ((F(rb + 296) * p) + ((F(rb + 264) * q) + (F(rb + 280) * r))), ty = dt * ((F(rb + 300) * p) + ((F(rb + 268) * q) + (r * F(rb + 284)))), tz = dt * ((F(rb + 304) * p) + ((F(rb + 272) * q) + (r * F(rb + 288))));
    S(rb + 328, F(rb + 328) + tx); S(rb + 332, F(rb + 332) + ty); S(rb + 336, F(rb + 336) + tz);
  }
  move(rb + 4, rb + 312, rb + 328, dt, to);
  for (let k = 0; k < 64; k += 8) { C(rb + 4 + k, to + k); C(rb + 68 + k, to + k); }
  C(rb + 156, rb + 336); C(rb + 148, rb + 328); C(rb + 132, rb + 312); C(rb + 140, rb + 320);
  const v8 = F(rb + 12), v9 = F(rb + 4), v10 = F(rb + 8), v11 = F(rb + 28), v12 = F(rb + 20), v13 = F(rb + 24), v2 = F(rb + 44), v14 = F(rb + 404), v3 = F(rb + 36), v15 = F(rb + 396), v4 = F(rb + 40), v16 = F(rb + 400);
  let v5 = v14 * v2, v6 = v15 * v3, v7 = v16 * v4;
  S(rb + 304, (v2 * v5) + ((v3 * v6) + (v4 * v7))); S(rb + 300, (v11 * v5) + ((v12 * v6) + (v13 * v7))); S(rb + 296, (v8 * v5) + ((v9 * v6) + (v10 * v7)));
  v5 = v14 * v11; v6 = v15 * v12; v7 = v16 * v13;
  S(rb + 288, (v2 * v5) + ((v3 * v6) + (v4 * v7))); S(rb + 284, (v11 * v5) + ((v12 * v6) + (v13 * v7))); S(rb + 280, (v8 * v5) + ((v9 * v6) + (v10 * v7)));
  v5 = v8 * v14; v6 = v9 * v15; v7 = v10 * v16;
  S(rb + 272, (v2 * v5) + ((v3 * v6) + (v4 * v7))); S(rb + 268, (v11 * v5) + ((v12 * v6) + (v7 * v13))); S(rb + 264, (v8 * v5) + ((v9 * v6) + (v10 * v7)));
}

// What the wheels' rays hit counts as the physics' fixed body (19556): still, at the origin, and far too heavy to push.
const FIXED: i32 = 19556;
function wheels(veh: i32, wh: i32, rb: i32, dt: f32): void {
  const rc = I(veh + 100), hit = H + 192, fwd = rb + (I(veh + 128) << 2), mine = H + 320;
  {
    const z = F(rb + 320), x = F(rb + 312), y = F(rb + 316), s = sqrt<f32>((z * z) + ((x * x) + (y * y))) * 3.5999999;
    S(veh + 112, ((F(fwd + 36) * F(rb + 320)) + ((F(fwd + 4) * F(rb + 312)) + (F(fwd + 20) * F(rb + 316)))) < 0 ? -s : s);
  }
  const X = F(rb + 52), Y = F(rb + 56), Z = F(rb + 60), v8 = F(rb + 12), v9 = F(rb + 4), v10 = F(rb + 8), v11 = F(rb + 28), v12 = F(rb + 20), v13 = F(rb + 24), v17 = F(rb + 44), v18 = F(rb + 36), v19 = F(rb + 40);
  for (let k = 0, p = wh; k < 4; k++, p += 284) {
    store<u8>(p + 84, 0);
    W(p + 48, 0); W(p + 64, 0); W(p + 80, 0); W(p + 28, 0);
    let a = F(p + 164), b = F(p + 156), c = F(p + 160);
    const hz = Z + ((v17 * a) + ((v18 * b) + (v19 * c))), hy = Y + ((a * v11) + ((b * v12) + (v13 * c))), hx = X + ((a * v8) + ((b * v9) + (v10 * c)));
    S(p + 44, hz); S(p + 40, hy); S(p + 36, hx);
    a = F(p + 180); b = F(p + 172); c = F(p + 176);
    const dz = (v17 * a) + ((v18 * b) + (v19 * c)), dy = (v11 * a) + ((v12 * b) + (v13 * c)), dx = (v8 * a) + ((v9 * b) + (v10 * c));
    S(p + 60, dz); S(p + 56, dy); S(p + 52, dx);
    // Where the wheel is. The physics never asks, but Better Editor does (its banked walls). Its turn is the one thing left out: nobody reads it.
    const was = F(p + 32);
    S(p + 140, (was * dx) + hx); S(p + 144, (was * dy) + hy); S(p + 148, (was * dz) + hz);
    a = F(p + 196); b = F(p + 188); c = F(p + 192);
    S(p + 76, (v17 * a) + ((v18 * b) + (v19 * c))); S(p + 72, (v11 * a) + ((v12 * b) + (v13 * c))); S(p + 68, (v8 * a) + ((v9 * b) + (v10 * c)));
    const rest = F(p + 204), len = rest + F(p + 212);
    S(p + 24, (len * dz) + hz); S(p + 20, (len * dy) + hy); S(p + 16, (dx * len) + hx);
    S(hit + 32, -1);
    const o = ray(rc, p + 36, p + 16, hit);
    W(p + 88, 0);
    if (o) {
      const f = F(hit + 32);
      C(p + 8, hit + 24); C(p, hit + 16);
      store<u8>(p + 84, 1);
      W(p + 88, FIXED);
      let s = (len * f) - F(p + 212);
      const tr = F(p + 208) * 0.00999999978, lo = rest - tr, hi = tr + rest, low = s < lo;
      s = low ? lo : s;
      if (s > hi) s = hi;
      S(p + 32, s);
      C(p + 24, hit + 8); C(p + 16, hit);
      const nz = F(p + 8), nx = F(p), ny = F(p + 4);
      let d = (nz * F(p + 60)) + ((nx * F(p + 52)) + (ny * F(p + 56)));
      if (d >= -0.100000001) { W(p + 272, 0); S(p + 268, 10); }
      else {
        d = <f32>-1 / d;
        const w0 = F(rb + 328), w1 = F(rb + 332), w2 = F(rb + 336), ry = F(p + 20) - Y, rx = F(p + 16) - X, rz = F(p + 24) - Z;
        S(p + 272, d * ((nz * (F(rb + 320) + ((w0 * ry) - (w1 * rx)))) + ((nx * (F(rb + 312) + ((w1 * rz) - (w2 * ry)))) + (ny * (((w2 * rx) - (w0 * rz)) + F(rb + 316))))));
        S(p + 268, d);
      }
    } else { W(p + 272, 0); S(p + 32, rest); S(p + 8, -F(p + 60)); S(p + 4, -F(p + 56)); S(p, -F(p + 52)); S(p + 268, 1); }
  }
  const mass: f32 = <f32>1 / F(rb + 344);
  for (let k = 0, p = wh; k < 4; k++, p += 284) {
    let f: f32 = 0;
    if (B(p + 84) == 1) { const v = F(p + 272); f = mass * (((F(p + 216) * (F(p + 204) - F(p + 32))) * F(p + 268)) - (F(p + (v < 0 ? 220 : 224)) * v)); f = f < 0 ? 0 : f; }
    S(p + 276, f);
  }
  for (let k = 0, p = wh; k < 4; k++, p += 284) {
    const a = F(p + 248), b = F(p + 276), f = a < b ? a : b;
    if (f == 0) continue;
    kick(rb, dt * (F(p) * f), dt * (f * F(p + 4)), dt * (F(p + 8) * f), F(p + 16) - X, F(p + 20) - Y, F(p + 24) - Z);
  }
  // Grip. For each wheel: axle (0..8), which way it rolls (16..24), side push (32), rolling push (36).
  let slid = false;
  for (let k = 0, p = wh, m = mine; k < 4; k++, p += 284, m += 48) {
    S(m + 32, 0);
    if (!B(p + 84)) continue;
    axle(p);
    const nz = F(p + 8), nx = F(p), ny = F(p + 4), e = ((az * nz) + ((ax_ * nx) + (ay * ny)));
    let c = az - (nz * e);
    let a = ax_ - (nx * e), b = ay - (ny * e);
    let l: f32 = <f32>1 / sqrt<f32>((c * c) + ((a * a) + (b * b)));
    c = c * l; b = b * l; a = a * l;
    S(m + 8, c); S(m + 4, b); S(m, a);
    const fz = (nx * b) - (ny * a), fy = (nz * a) - (nx * c), fx = (ny * c) - (nz * b);
    l = <f32>1 / sqrt<f32>((fz * fz) + ((fx * fx) + (fy * fy)));
    S(m + 24, fz * l); S(m + 20, fy * l); S(m + 16, fx * l);
    let side: f32 = 0;
    if (!((c * c) + ((a * a) + (b * b)) > 1.10000002)) {
      const w0 = F(rb + 328), w1 = F(rb + 332), w2 = F(rb + 336), ry = F(p + 20) - Y, rx = F(p + 16) - X, rz = F(p + 24) - Z;
      const v = ((c * (((w0 * ry) - (w1 * rx)) + F(rb + 320))) + ((a * (((w1 * rz) - (w2 * ry)) + F(rb + 312))) + (b * (((w2 * rx) - (w0 * rz)) + F(rb + 316))))) * -0.200000003;
      const t2 = (rx * b) - (ry * a), t0 = (ry * c) - (rz * b), t1 = (rz * a) - (rx * c);
      const j2 = (F(rb + 44) * t2) + ((F(rb + 12) * t0) + (t1 * F(rb + 28))), j0 = (F(rb + 36) * t2) + ((F(rb + 4) * t0) + (t1 * F(rb + 20))), j1 = (F(rb + 40) * t2) + ((F(rb + 8) * t0) + (t1 * F(rb + 24)));
      side = v * (<f32>1 / (F(rb + 344) + (((j2 * F(rb + 404)) * j2) + (((j0 * F(rb + 396)) * j0) + (j1 * (j1 * F(rb + 400)))))));
    }
    S(m + 32, side);
  }
  for (let k = 0, p = wh, m = mine; k < 4; k++, p += 284, m += 48) {
    W(p + 280, 0x3f800000);
    if (!B(p + 84)) { S(m + 36, 0); continue; }
    let roll = F(p + 252);
    if (roll != 0) roll = dt * roll;
    else {
      const br = F(p + 256), hi: f32 = br == 0 ? 0 : br, lo = -hi;
      const fz = F(m + 24), rx = F(p + 16) - X, fy = F(m + 20), ry = F(p + 20) - Y, fx = F(m + 16), t2 = (rx * fy) - (ry * fx), rz = F(p + 24) - Z, t0 = (ry * fz) - (rz * fy), t1 = (rz * fx) - (rx * fz);
      const a = (F(rb + 296) * t2) + ((F(rb + 264) * t0) + (t1 * F(rb + 280))), b = (F(rb + 300) * t2) + ((F(rb + 268) * t0) + (t1 * F(rb + 284))), c = (F(rb + 304) * t2) + ((F(rb + 272) * t0) + (t1 * F(rb + 288)));
      const j: f32 = <f32>-1 / (F(rb + 344) + ((fz * ((a * ry) - (b * rx))) + ((fx * ((b * rz) - (c * ry))) + (fy * ((c * rx) - (a * rz)))))), w0 = F(rb + 328), w1 = F(rb + 332), w2 = F(rb + 336);
      roll = j * ((fz * (((w0 * ry) - (w1 * rx)) + F(rb + 320))) + ((fx * (((w1 * rz) - (w2 * ry)) + F(rb + 312))) + ((((w2 * rx) - (w0 * rz)) + F(rb + 316)) * fy)));
      roll = roll > hi ? hi : roll;
      roll = roll < lo ? lo : roll;
    }
    S(m + 36, roll);
    const h = roll * 0.5, sd = F(m + 32), q = (h * h) + (sd * sd), most = F(p + 228) * (dt * F(p + 276));
    if (q > most * most) { S(p + 280, (most / sqrt<f32>(q)) * F(p + 280)); slid = true; }
  }
  if (slid) for (let k = 0, p = wh, m = mine; k < 4; k++, p += 284, m += 48) if (F(m + 32) != 0 && F(p + 280) < 1) { S(m + 36, F(p + 280) * F(m + 36)); S(m + 32, F(p + 280) * F(m + 32)); }
  const up = rb + (I(veh + 124) << 2), ux = F(up + 4), uy = F(up + 20), uz = F(up + 36);
  for (let k = 0, p = wh, m = mine; k < 4; k++, p += 284, m += 48) {
    const rz = F(p + 24) - Z, ry = F(p + 20) - Y, rx = F(p + 16) - X, r = F(m + 36), s = F(m + 32);
    if (r != 0) kick(rb, F(m + 16) * r, r * F(m + 20), r * F(m + 24), rx, ry, rz);
    if (s != 0) { const d: f32 = ((uz * rz) + ((ux * rx) + (uy * ry))) * (<f32>1 - F(p + 244)); kick(rb, F(m) * s, s * F(m + 4), s * F(m + 8), rx - (ux * d), ry - (uy * d), rz - (uz * d)); }
  }
  // How fast each wheel turns.
  for (let k = 0, p = wh; k < 4; k++, p += 284) {
    let v: f32;
    if (B(p + 84) == 1) {
      const a = F(fwd + 36), nz = F(p + 8), b = F(fwd + 4), nx = F(p), c = F(fwd + 20), ny = F(p + 4), d = (a * nz) + ((b * nx) + (c * ny)), w0 = F(rb + 328), ry = F(p + 40) - Y, w1 = F(rb + 332), rx = F(p + 36) - X, e = b - (nx * d), rz = F(p + 44) - Z, w2 = F(rb + 336);
      v = (dt * (((a - (nz * d)) * (F(rb + 320) + ((w0 * ry) - (w1 * rx)))) + ((e * (((w1 * rz) - (w2 * ry)) + F(rb + 312))) + ((F(rb + 316) + ((w2 * rx) - (w0 * rz))) * (c - (ny * d)))))) / F(p + 212);
      S(p + 236, F(p + 236) + v);
    } else { v = F(p + 240); S(p + 236, v + F(p + 236)); }
    S(p + 240, v * 0.99000001);
  }
}
let ax_: f32 = 0, ay: f32 = 0, az: f32 = 0;
// The wheel's axle in the world: one column of its turned and steered pose.
let wasH: i32 = 0, wasS: f32 = 0, wasC: f32 = 1;
function axle(p: i32): void {
  const v14 = F(p + 60), v16 = F(p + 56), v17 = F(p + 52), v8 = F(p + 76), v13 = F(p + 72), v12 = F(p + 68), half = F(p + 232) * 0.5;
  if (reinterpret<i32>(half) != wasH) { wasH = reinterpret<i32>(half); wasS = sinf(half); wasC = cosf(half); }
  let v6 = wasS;
  const v4 = wasC, v9 = -v17, spin = F(p + 236) * -0.5, v7 = sinf(spin) / sqrt<f32>((v8 * v8) + ((v12 * v12) + (v13 * v13))), v10 = v12 * v7, v5 = v8 * v7, v15 = cosf(spin), v18 = v13 * v7;
  const v21: f32 = <f32>2 / ((v15 * v15) + ((v5 * v5) + ((v10 * v10) + (v18 * v18)))), v11 = v5 * v21, v19 = v10 * v11, v25 = v18 * v21, v22 = v15 * v25, v30 = v19 - v22;
  v6 = v6 / sqrt<f32>((v14 * v14) + ((v17 * v17) + (v16 * v16)));
  const a = v9 * v6, c = v6 * -v14, b = v6 * -v16, v20: f32 = <f32>2 / ((v4 * v4) + ((c * c) + ((a * a) + (b * b)))), v24 = a * v20, v32 = a * v24, v27 = b * v20, v33 = b * v27, v28 = v18 * v25, v29 = v5 * v11, v31: f32 = <f32>1 - (v28 + v29), cs = c * v20, v34 = a * cs, v35 = v4 * v27, v36 = b * cs, v37 = v4 * v24, v38 = v10 * v25, v39 = v15 * v11, l25 = v38 + v39, v40 = v18 * v11, xs = v10 * v21, v41 = v15 * xs, l15 = v40 + v41, l18 = v38 - v39, xx = v10 * xs, l10: f32 = <f32>1 - (xx + v29), l21: f32 = <f32>1 - (xx + v28), l26 = v19 + v22, l6 = v40 - v41;
  // Row order of the original: columns 0, 1 and 2 of (steer x roll), each against the wheel's own axes.
  const s00: f32 = v34 + v35, s10: f32 = <f32>1 - (v33 + c * cs), s20: f32 = (a * v27) - (v4 * cs);
  const t5 = (v30 * s00) + ((v31 * s10) + (s20 * l25)), t10 = (l15 * s00) + ((l18 * s10) + (s20 * l10)), t4 = (l21 * s00) + ((l26 * s10) + (s20 * l6));
  ax_ = (v8 * t4) + ((v12 * t5) + (v13 * t10));
  const r11 = v36 - v37, r4 = (a * v27) + (v4 * cs), r7: f32 = <f32>1 - (v32 + c * cs), u5 = (v30 * r11) + ((v31 * r4) + (l25 * r7)), u23 = (l15 * r11) + ((l18 * r4) + (r7 * l10)), u4 = (l21 * r11) + ((l26 * r4) + (l6 * r7));
  ay = (v8 * u4) + ((v12 * u5) + (v13 * u23));
  const k26: f32 = <f32>1 - (v32 + v33), k20 = v34 - v35, k6 = v36 + v37, w24 = (v30 * k26) + ((v31 * k20) + (k6 * l25)), w11 = (l15 * k26) + ((l18 * k20) + (k6 * l10)), w20 = (l21 * k26) + ((l26 * k20) + (k6 * l6));
  az = (v8 * w20) + ((v12 * w24) + (v13 * w11));
}

// Checkpoints and the finish.
function passed(): void {
  const track = I(car + 20), index = I(car + 176), x = F(car + 124), y = F(car + 128), z = F(car + 132), last = index == (I(track + 52) - I(track + 48)) >> 2;
  if (!gates(track, last ? -1 : index, x, y, z)) return;
    const b = H + 192, out = H + 64, v23 = F(car + 152), v26 = F(car + 148), v22 = F(car + 140), v24 = F(car + 144);
  C(b + 24, 1360); C(b + 16, 1352); W(b + 12, 0); W(b + 76, 0); W(b + 60, 0); W(b + 44, 0);
  const s: f32 = <f32>2 / ((v23 * v23) + ((v26 * v26) + ((v22 * v22) + (v24 * v24)))), v25 = v26 * s, v29 = v24 * v25, xs = v22 * s, v35 = v23 * xs, v33 = v29 + v35, v34 = v22 * v25, ys = v24 * s, v36 = v23 * ys, v38 = v34 - v36, xx = v22 * xs, yy = v24 * ys, v37: f32 = <f32>1 - (xx + yy);
  S(b + 68, v33); S(b + 64, v38); S(b + 72, v37);
  S(b + 8, z + ((v37 * -0.150000006) + ((v38 * 0) + (v33 * 0.479999989))));
  const xy = v22 * ys, wz = v23 * v25, v27 = xy + wz, zz = v26 * v25, m11: f32 = <f32>1 - (xx + zz), v31 = v29 - v35;
  S(b + 48, v27); S(b + 52, m11); S(b + 56, v31);
  S(b + 4, y + ((v31 * -0.150000006) + ((v27 * 0) + (m11 * 0.479999989))));
  const m01 = xy - wz, m00: f32 = <f32>1 - (yy + zz), m02 = v34 + v36;
  S(b + 36, m01); S(b + 32, m00); S(b + 40, m02);
  S(b, x + ((m02 * -0.150000006) + ((m00 * 0) + (m01 * 0.479999989))));
  realGate(out, track, b, last ? -1 : index);
  const type = I(out);
  if (type == -1) return;
  if (last) { W(car + 168, I(car + 172)); return; }
  W(car + 176, index + 1);
  if (!I(out + 20)) respawn(type, out, index + 1);
}
// Where a reset puts the car after this checkpoint.
function respawn(type: i32, hit: i32, count: i32): void {
  const rb = I(car + 36), vz = F(rb + 320), vx = F(rb + 312), rot = I(hit + 16), turn = <f32>((<f64>rot * 3.141592653589793) * 0.5);
  let a = turn;
  if (rot == 0 ? vz < 0 : rot == 1 ? vx < 0 : rot == 2 ? vz > 0 : rot == 3 ? vx > 0 : false) a = <f32>(<f64>turn + 3.141592653589793);
  a = a * 0.5;
  let v23 = cosf(a), v24 = v23 * 0; const v25 = sinf(a); let v26 = v25 * 0; const v22 = v24 + v26; v23 = v23 + v26; v26 = v24 + (v25 * 0); v24 = v25 - v24;
  const s: f32 = <f32>2 / ((v23 * v23) + ((v26 * v26) + ((v22 * v22) + (v24 * v24)))), v28 = v22 * s, v30 = v22 * v28, v27 = v24 * s, v31 = v24 * v27, zs = v26 * s, v29 = v22 * zs, v34 = v23 * v27, v33 = v24 * zs, wx = v23 * v28;
  let z: f32 = ((<f32>1 - (v30 + v31)) * -1.35000002) + (((v29 - v34) * 0) + ((v33 + wx) * 0.349999994));
  const xy = v22 * v27, wz = v23 * zs, zz = v26 * zs;
  let y: f32 = ((v33 - wx) * -1.35000002) + (((xy + wz) * 0) + ((<f32>1 - (v30 + zz)) * 0.349999994));
  let x: f32 = ((v29 + v34) * -1.35000002) + (((<f32>1 - (v31 + zz)) * 0) + ((xy - wz) * 0.349999994));
  if (type == 65 || type == 77) {
    const a0: f32 = 0, a1: f32 = 1, a2: f32 = 0, p0: f32 = -10, p1: f32 = 0, p2: f32 = 0, c = cosf(turn), sn = sinf(turn);
    const d = (a2 * p2) + ((a0 * p0) + (a1 * p1));
    let e = a2 * d;
    const q2 = (sn * ((a0 * p1) - (a1 * p0))) + (e + (c * (p2 - e)));
    e = a1 * d;
    const q1 = (sn * ((a2 * p0) - (a0 * p2))) + (e + (c * (p1 - e)));
    e = a0 * d;
    const q0 = (sn * ((a1 * p2) - (a2 * p1))) + (e + (c * (p0 - e)));
    z = z - q2; y = y - q1; x = x - q0;
  }
  const r = malloc(36);
  touch(r);
  W(r + 32, count); S(r + 28, v23); S(r + 24, v26); S(r + 20, v24); S(r + 16, v22); W(r + 12, 0);
  S(r + 8, z + <f32>(I(hit + 12) * 5)); S(r + 4, y + <f32>(I(hit + 8) * 5)); S(r, x + <f32>(I(hit + 4) * 5));
  W(car + 180, r);
}

// The state the game's own code reads, laid out as the original lays it out.
function write(id: i32, up: i32, right: i32, down: i32, left: i32, o: i32): void {
  const veh = I(car + 32), wh = I(veh + 144), t = I(car + 172), fin = I(car + 168), done = fin != -1;
  W(o, id); store<u16>(o + 4, t); store<u8>(o + 6, t >> 16); S(o + 7, F(veh + 112));
  store<u8>(o + 11, (B(wh + 936) << 6) | (((((done ? 3 : 1) | (I(car + 180) ? 4 : 0)) | (B(wh + 84) << 3)) | (B(wh + 368) << 4)) | (B(wh + 652) << 5)));
  let p = o + 12;
  if (done) { store<u16>(p, fin); store<u8>(p + 2, fin >> 16); p += 3; }
  store<u16>(p, I(car + 176)); C(p + 2, car + 124); W(p + 10, I(car + 132)); C(p + 14, car + 140); C(p + 22, car + 148);
  let n = 0, q = p + 31;
  if (touched) { n = impulses(I(I(car + 24)), q); q += n << 2; }
  store<u8>(p + 30, n);
  for (let k = 0, w = wh; k < 4; k++, w += 284) if (B(w + 84)) { C(q, w + 16); S(q + 8, F(w + 24)); S(q + 12, F(w)); C(q + 16, w + 4); q += 24; }
  for (let k = 0, w = wh; k < 4; k++, w += 284, q += 4) { S(q, F(w + 32)); S(q + 16, F(w + 272)); S(q + 32, F(w + 240)); S(q + 48, F(w + 280)); }
  S(q + 48, F(wh + 232));
  store<u8>(q + 52, ((((((right ? 2 : 0) | up) | (down ? 4 : 0)) | (left ? 8 : 0))) | (B(car + 185) << 5)));
}
// The four biggest contact impulses, in the order they come.
function impulses(disp: i32, to: i32): i32 {
  const rb = I(car + 36), l = I(disp + 20), L = H + 512; let n = 0;
  for (let k = 0, c = I(disp + 12); k < c; k++) { const m = I(l + (k << 2)); if (I(m + 740) != rb && I(m + 744) != rb) continue; for (let j = 0, e = I(m + 748); j < e && n < 60; j++) S(L + (n++ << 2), F(m + j * 184 + 124)); }
  while (n > 4) { let at = 0, v = F(L); for (let k = 1; k < n; k++) { const x = F(L + (k << 2)); if (x < v) { v = x; at = k; } } n--; for (let k = at; k < n; k++) S(L + (k << 2), F(L + (k << 2) + 4)); }
  for (let k = 0; k < n; k++) S(to + (k << 2), F(L + (k << 2)));
  return n;
}
// Many frames in one call: their keys (the bits of a try's key bytes) from keys() on, and what the search reads of each to results():
// speed, flags, checkpoints, place, turn.
export function keys(): i32 { return H + KEYBUF; }
export function results(): i32 { return H + RES; }
// The places the search watches: how many (-1: everywhere), then from 16 on x, y, z and the square of how near the car has to be. A frame
// near one has bit 256 of its flags set.
export function spots(): i32 { return H + SPOT; }
export function run(id: i32, n: i32, out: i32): void {
  let q = H + RES;
  const spots = I(H + SPOT), s0 = H + SPOT + 16, s1 = s0 + spots * 16;
  for (let k = 0; k < n; k++, q += 40) {
    let v = B(H + KEYBUF + k);
    full = k == n - 1; own = false; if (!k) lastPp = 0;
    let still = false;
    if (fx) { v = controls(v); still = held(out); if (whole()) full = true; }
    if (!still) {
      update(id, v & 1, (v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, (v >> 4) & 1, out);
      if (fx) after(own, out);
    }
    let fl: i32;
    if (own) {
      fl = I(car + 168) != -1 ? 2 : 0;
      store<i32>(q, I(I(car + 32) + 112)); store<i32>(q + 8, load<u16>(car + 176));
      C(q + 12, car + 124); store<i32>(q + 20, I(car + 132)); C(q + 24, car + 140); C(q + 32, car + 148);
    } else {
      fl = B(out + 11);
      const p = out + 12 + (fl & 2 ? 3 : 0);
      store<i32>(q, I(out + 7)); store<i32>(q + 8, load<u16>(p));
      for (let a = 0; a < 28; a += 4) store<i32>(q + 12 + a, I(p + 2 + a));
    }
    const x = F(q + 12), y = F(q + 16), z = F(q + 20);
    let by = spots < 0;
    for (let s = s0; s < s1 && !by; s += 16) { const dx = x - F(s), dy = y - F(s + 4), dz = z - F(s + 8); by = !(dx * dx + dy * dy + dz * dz > F(s + 12)); }
    store<i32>(q + 4, by ? fl | 256 : fl);
  }
  full = true;
}
let own: bool = false, lastPp: i32 = 0;
// The square root in one instruction, for the worker's Math (whose own gives the same, slowly).
export function root(x: f64): f64 { return sqrt<f64>(x); }

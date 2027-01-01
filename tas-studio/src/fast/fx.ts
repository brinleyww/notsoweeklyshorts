// Better Editor's surfaces, blocks and vehicles round a frame: its fxControls, fxSkip and fxStep (tm_runtime.js), the same sums
// in the same order. Its numbers are not here: $SLIDE.pull is that number of the script the track runs with, put in the
// table at T by tas/tas-fx.js, and $s(f, drag) the one of row f of a table (build-fast.mjs turns both into loads; ?1: what
// stands in for one that is missing). What is where on the track comes from tas-fx.js too, a cell at a time, when it is first needed.
import { I, F, car, touch } from "./rays";
@external("g", "atan2") declare function atan2(y: f64, x: f64): f64;
@external("g", "asin") declare function asin(x: f64): f64;
@external("g", "exp") declare function exp(x: f64): f64;
@external("g", "tan") declare function tan(x: f64): f64;
@external("g", "sin") declare function realSin(x: f64): f64;
@external("g", "pow") declare function pow(x: f64, y: f64): f64;
@external("g", "need") declare function need(kind: i32, x: i32, y: i32, z: i32): i32;
const PI: f64 = 3.141592653589793, TURN: f64 = 6.283185307179586;

// A car's own state. All are f64; 0 and 1 for no and yes; has...: whether the next one is there at all.
@unmanaged class Rec {
  boostLeft: f64; boost: f64; reactorLeft: f64; reactor: f64; slow: f64; slowTick: f64; hasState: f64;
  noEngine: f64; noBrake: f64; noSteer: f64; cruise: f64; fragile: f64; noGripLeft: f64; pulseReset: f64; justReset: f64;
  bug: f64; bugV: f64; catchRamp: f64; gripRamp: f64; gripSide: f64; gripIdle: f64;
  kickLeft: f64; kickFrames: f64; kickRear: f64; kickSide: f64; kickDeg: f64; want: f64; wantSide: f64; neo: f64;
  ctlFrames: f64; steerWas: f64; steerHeld: f64; steerGap: f64; neoArmed: f64; neoAt: f64; neoSide: f64; brakeAt: f64; downRaw: f64; tapSide: f64;
  noBrakeLeft: f64; canNeo: f64; canTap: f64; tapV: f64; tapAt: f64; downWas: f64; autoSide: f64;
  hasPath: f64; pathWas: f64; ssGap: f64; ssKeep: f64; hasWall: f64; wallH: f64; wallRate: f64; iceSpin: f64; iceSide: f64;
  hasCtl: f64; ctlDown: f64; ctlLeft: f64; ctlRight: f64; gas: f64; vehicle: f64; cpVehicle: f64; suspSet: f64;
  hasSusp: f64; susp0: f64; susp1: f64; susp2: f64; susp3: f64; susp4: f64; susp5: f64; susp6: f64; susp7: f64;
  susp8: f64; susp9: f64; susp10: f64; susp11: f64; susp12: f64; susp13: f64; susp14: f64; susp15: f64;
  hasLast: f64; lastX: f64; lastY: f64; lastZ: f64; lastVx: f64; lastVy: f64; lastVz: f64;
  hasHit: f64; hitSx: f64; hitSy: f64; hitSz: f64; hitVx: f64; hitVy: f64; hitVz: f64; hitFrames: f64; hitQuiet: f64;
  steady: f64; bounceWait: f64; chainLeft: f64; chainLevel: f64; lastCp: f64; floorCp: f64; speed: f64;
  hasStock: f64; stockGrip: f64; hasYaw: f64; yawWas: f64; hasSlip: f64; slipWas: f64; slipRate: f64;
  wet0: f64; wet1: f64; wet2: f64; wet3: f64; ice0: f64; ice1: f64; ice2: f64; ice3: f64; mud0: f64; mud1: f64; mud2: f64; mud3: f64;
  waterGuard: f64; overWater: f64; skim: f64; air: f64; landing: f64; magK: f64; insideN: f64;
}
// The record at R, then a slow car's held state, then the zones it is in, ascending: index, and the boost it got there << 16.
const STATE: i32 = offsetof<Rec>(), HELD: i32 = 240, INSIDE: i32 = STATE + HELD, INMAX: i32 = 1024;
export const RECB: i32 = INSIDE + INMAX * 4;
let T: i32 = 0, R: i32 = 0, W: i32 = 0, HASH: i32 = 0, hashed: i32 = 0, ZONES: i32 = 0, zoneN: i32 = 0, FLOORS: i32 = 0, floorN: i32 = 0, SPAWNS: i32 = 0, spawnN: i32 = 0, CURVE: i32 = 0, SINES: i32 = 0, walls: bool = false, mags: bool = false;
export let on: bool = false;
// Working space at W: the wheels' normals (12 numbers) and contact points (12), three sums by surface (9 each), a box's axes and middle (12), the zones near.
const PTS: i32 = 96, ON: i32 = 192, TYRE: i32 = 264, LOAD: i32 = 336, AX: i32 = 408, NEAR: i32 = 512, NEARMAX: i32 = 4096;
const HASHES: i32 = 4096;
export function fxRecord(): i32 { return RECB; }
export function fxWork(): i32 { return NEAR + NEARMAX * 4; }
export function fxHash(): i32 { return HASHES * 32; }
export function fxUsed(): i32 { return INSIDE + (<i32>changetype<Rec>(R).insideN) * 4; }
export function fxSetup(t: i32, r: i32, w: i32, hash: i32, zones: i32, zn: i32, floors: i32, fn: i32, spawns: i32, sn: i32, curve: i32, sines: i32, hasWalls: i32, hasMags: i32): void {
  T = t; R = r; W = w; HASH = hash; ZONES = zones; zoneN = zn; FLOORS = floors; floorN = fn; SPAWNS = spawns; spawnN = sn; CURVE = curve; SINES = sines; walls = hasWalls != 0; mags = hasMags != 0;
  on = t != 0;
  if (on) fxFlush();
}
// What was fetched of the track goes (its room is to be used again).
export function fxFlush(): void { memory.fill(HASH, 0, HASHES * 32); hashed = 0; zoneAt = 0; }

// @ts-ignore
@inline function f(p: i32): f64 { return <f64>load<f32>(p); }
// @ts-ignore
@inline function D(p: i32): f64 { return load<f64>(p); }
// @ts-ignore
@inline function put(p: i32, x: f64): void { store<f32>(p, <f32>x); }
// @ts-ignore
@inline function add(p: i32, x: f64): void { store<f32>(p, <f32>(<f64>load<f32>(p) + x)); }
// @ts-ignore
@inline function sub(p: i32, x: f64): void { store<f32>(p, <f32>(<f64>load<f32>(p) - x)); }
// @ts-ignore
@inline function add3(p: i32, x: f64, y: f64, z: f64, k: f64): void { add(p, x * k); add(p + 4, y * k); add(p + 8, z * k); }
// @ts-ignore
@inline function sub3(p: i32, x: f64, y: f64, z: f64, k: f64): void { sub(p, x * k); sub(p + 4, y * k); sub(p + 8, z * k); }
// @ts-ignore
@inline function mul3(p: i32, k: f64): void { put(p, f(p) * k); put(p + 4, f(p + 4) * k); put(p + 8, f(p + 8) * k); }
// @ts-ignore
@inline function dot3(p: i32, x: f64, y: f64, z: f64): f64 { return f(p) * x + f(p + 4) * y + f(p + 8) * z; }
// @ts-ignore
@inline function len3(x: f64, y: f64, z: f64): f64 { return sqrt<f64>(x * x + y * y + z * z); }
// @ts-ignore
@inline function size3(p: i32): f64 { return len3(f(p), f(p + 4), f(p + 8)); }
// @ts-ignore
@inline function sign(x: f64): f64 { return x > 0 ? 1 : x < 0 ? -1 : x; }
// @ts-ignore
@inline function smooth(x: f64): f64 { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
// @ts-ignore
@inline function B(p: i32): i32 { return <i32>load<u8>(p); }
// The worker's own sine: a table of a whole turn with straight lines between.
function sin(x: f64): f64 {
  if (!(x > -TURN && x < TURN)) return realSin(x);
  let e = (x < 0 ? x + TURN : x) / TURN * 360;
  if (e >= 360) e -= 360;
  const k = floor<f64>(e), s = e - k, p = SINES + (<i32>k << 3);
  return D(p) * (1 - s) + D(p + 8) * s;
}
// @ts-ignore
@inline function cos(x: f64): f64 { return sin(x + PI / 2); }
function tanh(x: f64): f64 { const e = exp(2 * x); return (e - 1) / (e + 1); }
// A curve: how many points, then each one's place and value.
function lerp(curve: i32, x: f64): f64 {
  const p = CURVE + curve * 520, n = I(p);
  let q = p + 8;
  for (let i = 1; i < n; i++, q += 16) if (x < D(q + 16)) return D(q + 8) + ((D(q + 24) - D(q + 8)) * max<f64>(0, x - D(q))) / (D(q + 16) - D(q));
  return D(q + 8);
}

// ---- What is where: records fetched by kind and cell, kept in a table.
const CELL: i32 = 0, NEARBY: i32 = 1, MAGNETS: i32 = 2, TOPS: i32 = 3, ZONE: i32 = 4;
function fetch(kind: i32, x: f64, y: f64, z: f64): i32 {
  if (!(abs<f64>(x) < 1e6 && abs<f64>(y) < 1e6 && abs<f64>(z) < 1e6)) return 0;
  const a = <i32>x, b = <i32>y, c = <i32>z;
  let h = ((a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ (kind * 2654435)) & (HASHES - 1);
  for (;;) {
    const p = HASH + (h << 5);
    if (!I(p)) break;
    if (I(p) == kind + 1 && I(p + 4) == a && I(p + 8) == b && I(p + 12) == c) return I(p + 16);
    h = (h + 1) & (HASHES - 1);
  }
  if (hashed > 3000) { fxFlush(); need(-1, 0, 0, 0); }
  const was = hashed, at = need(kind, a, b, c);
  if (hashed < was || !was) { h = ((a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ (kind * 2654435)) & (HASHES - 1); while (I(HASH + (h << 5))) h = (h + 1) & (HASHES - 1); }
  const p = HASH + (h << 5);
  store<i32>(p, kind + 1); store<i32>(p + 4, a); store<i32>(p + 8, b); store<i32>(p + 12, c); store<i32>(p + 16, at);
  hashed++;
  return at;
}
let cx: f64 = 0, cy: f64 = 0, cz: f64 = 0;
// @ts-ignore
@inline function on3(t: i32, abx: f64, aby: f64, abz: f64, acx: f64, acy: f64, acz: f64, u: f64, v: f64): void {
  cx = D(t) + abx * u + acx * v;
  cy = D(t + 8) + aby * u + acy * v;
  cz = D(t + 16) + abz * u + acz * v;
}
function closest(px: f64, py: f64, pz: f64, t: i32): void {
  const ax = D(t), ay = D(t + 8), az = D(t + 16), bx = D(t + 24), by = D(t + 32), bz = D(t + 40), gx = D(t + 48), gy = D(t + 56), gz = D(t + 64);
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = gx - ax, acy = gy - ay, acz = gz - az, apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { on3(t, abx, aby, abz, acx, acy, acz, 0, 0); return; }
  const bpx = px - bx, bpy = py - by, bpz = pz - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { on3(t, abx, aby, abz, acx, acy, acz, 1, 0); return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { on3(t, abx, aby, abz, acx, acy, acz, d1 / (d1 - d3), 0); return; }
  const cpx = px - gx, cpy = py - gy, cpz = pz - gz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { on3(t, abx, aby, abz, acx, acy, acz, 0, 1); return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { on3(t, abx, aby, abz, acx, acy, acz, 0, d2 / (d2 - d6)); return; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); on3(t, abx, aby, abz, acx, acy, acz, 1 - w, w); return; }
  const den: f64 = 1 / (va + vb + vc);
  on3(t, abx, aby, abz, acx, acy, acz, vb * den, vc * den);
}
function faceGap(n: i32, t: i32, b: i32, x: f64, y: f64, z: f64): f64 {
  let best: f64 = Infinity;
  for (let k = 0; k < n; k++, t += 72, b += 48) {
    if (x < D(b) || x > D(b + 8) || z < D(b + 32) || z > D(b + 40) || y < D(b + 16) || y > D(b + 24)) continue;
    closest(x, y, z, t);
    const d = len3(x - cx, y - cy, z - cz);
    if (d < best) best = d;
  }
  return best <= $OVER.touch ? best : Infinity;
}
// The surface under a wheel: -1 stock road. A cell is either one answer for all of it, or its parts one by one: 128 bytes each.
function cellAt(x: f64, y: f64, z: f64, px: f64, py: f64, pz: f64): i32 {
  const l = fetch(CELL, floor<f64>(x / 5), floor<f64>(y / 5), floor<f64>(z / 5));
  if (!l) return -1;
  const n = I(l);
  if (!n) return I(l + 4);
  const how = I(l + 8), one = I(l + 4), end = l + 16 + n * 128;
  let limit: f64 = Infinity;
  if (how & 2) {
    let near: f64 = Infinity;
    for (let e = l + 16; e < end && !(one >= 0 && near < Infinity); e += 128) { const g = faceGap(I(e + 12), I(e + 16), I(e + 20), px, py, pz); store<f64>(e + 24, g); near = min<f64>(near, g); }
    if (near < Infinity) { if (one >= 0) return one; limit = near + $OVER.tie; }
    else if (how & 1) return -1;
  }
  for (let e = l + 16; e < end; e += 128) {
    if (!I(e + 4) || !(D(e + 24) <= limit)) continue;
    const dx = x - D(e + 32), dy = y - D(e + 40), dz = z - D(e + 48), m = e + 56;
    const lx = D(m) * dx + D(m + 24) * dy + D(m + 48) * dz, ly = D(m + 8) * dx + D(m + 32) * dy + D(m + 56) * dz, lz = D(m + 16) * dx + D(m + 40) * dy + D(m + 64) * dz;
    for (let q = I(e + 8), k = I(e + 4) - 1; k > 0; k--, q += 56) if (lx >= D(q) && lx <= D(q + 24) && ly >= D(q + 8) && ly <= D(q + 32) && lz >= D(q + 16) && lz <= D(q + 40)) return <i32>D(q + 48);
  }
  for (let e = l + 16; e < end; e += 128) if (I(e) >= 0 && D(e + 24) <= limit) return I(e);
  return -1;
}
let n0: f64 = 0, n1: f64 = 0, n2: f64 = 0, nd: f64 = 0;
// The nearest face's normal among those near (x, y, z): of the magnets', or of the walls' that faces a push from (dx, dy, dz).
function nearest(kind: i32, x: f64, y: f64, z: f64, dx: f64, dy: f64, dz: f64, ux: f64, uy: f64, uz: f64): bool {
  const l = fetch(kind, floor<f64>(x / 5), floor<f64>(y / 5), floor<f64>(z / 5));
  if (!l) return false;
  let bestD: f64 = kind == MAGNETS ? $MAGNET.reach * $MAGNET.reach : 3.5 * 3.5, got = false;
  for (let k = I(l), t = l + 8; k > 0; k--, t += 72) {
    closest(x, y, z, t);
    const ex = x - cx, ey = y - cy, ez = z - cz, d = ex * ex + ey * ey + ez * ez;
    if (d >= bestD) continue;
    const a0 = D(t), a1 = D(t + 8), a2 = D(t + 16), b0 = D(t + 24), b1 = D(t + 32), b2 = D(t + 40), g0 = D(t + 48), g1 = D(t + 56), g2 = D(t + 64);
    let nx = (b1 - a1) * (g2 - a2) - (b2 - a2) * (g1 - a1), ny = (b2 - a2) * (g0 - a0) - (b0 - a0) * (g2 - a2), nz = (b0 - a0) * (g1 - a1) - (b1 - a1) * (g0 - a0);
    const nl = len3(nx, ny, nz);
    if (nl < 1e-9) continue;
    nx /= nl; ny /= nl; nz /= nl;
    if (nx * ex + ny * ey + nz * ez < 0) { nx = -nx; ny = -ny; nz = -nz; }
    if (kind == MAGNETS ? nx * ux + ny * uy + nz * uz < $MAGNET.facing : nx * dx + ny * dy + nz * dz < 0.3 || nx * ux + ny * uy + nz * uz > 0.5) continue;
    n0 = nx; n1 = ny; n2 = nz; nd = d; bestD = d; got = true;
  }
  return got;
}
// How high the top of an ice wall is above (x, y, z), or NaN.
function iceTop(x: f64, y: f64, z: f64, ox: f64, oz: f64): f64 {
  const l = fetch(TOPS, floor<f64>(x / 5), 0, floor<f64>(z / 5));
  let best: f64 = NaN;
  if (l) for (let k = I(l), t = l + 8; k > 0; k--, t += 72) {
    const ax = D(t + 24) - D(t), az = D(t + 40) - D(t + 16), bx = D(t + 48) - D(t), bz = D(t + 64) - D(t + 16), px = x - D(t), pz = z - D(t + 16), det = ax * bz - az * bx;
    if (abs<f64>(det) < 1e-9) continue;
    const u = (px * bz - pz * bx) / det, w = (ax * pz - az * px) / det;
    if (u < 0 || w < 0 || u + w > 1) continue;
    const h = D(t + 8) + u * (D(t + 32) - D(t + 8)) + w * (D(t + 56) - D(t + 8));
    if (h < y || h >= best) continue;
    const ay = D(t + 32) - D(t + 8), by = D(t + 56) - D(t + 8), nx = ay * bz - az * by, nz = ax * by - ay * bx;
    if (abs<f64>(nx * ox + nz * oz) > $ICE_TOP.lean * len3(nx, det, nz)) continue;
    best = h;
  }
  return best;
}

// ---- The blocks with an effect. A box: lowest and highest corner, whether it is turned, its middle, axes and half sizes (22 numbers). A
// zone: its box, kind, whether it holds, water level, whether it has one, its middle, and which way it points, its right and its up; then
// a bumper plate's deck: whether, height, base and box; then how far its box reaches with room round it.
const BOXB: i32 = 176, ZT: i32 = BOXB, ZHOLD: i32 = ZT + 8, ZTOP: i32 = ZT + 16, ZC: i32 = ZT + 32, ZFWD: i32 = ZC + 24, ZRIGHT: i32 = ZFWD + 24, ZUP: i32 = ZRIGHT + 24, ZDECK: i32 = ZUP + 24, ZHIGH: i32 = ZDECK + 8, ZBASE: i32 = ZHIGH + 8, ZDBOX: i32 = ZBASE + 24, ZREACH: i32 = ZDBOX + BOXB;
export const ZONEB: i32 = ZREACH + 48;
export function fxZone(): i32 { return ZONEB; }
// @ts-ignore
@inline function along(p: i32, x: f64, y: f64, z: f64): f64 { return abs<f64>(D(p) * x + D(p + 8) * y + D(p + 16) * z); }
function apart(q: i32, x: f64, y: f64, z: f64): bool {
  const a = W + AX, c = q + 56, b = q + 80, h = q + 152;
  const r = $FX_BOX.h.0 * along(a, x, y, z) + $FX_BOX.h.1 * along(a + 24, x, y, z) + $FX_BOX.h.2 * along(a + 48, x, y, z) + D(h) * along(b, x, y, z) + D(h + 8) * along(b + 24, x, y, z) + D(h + 16) * along(b + 48, x, y, z);
  return abs<f64>((D(c) - D(a + 72)) * x + (D(c + 8) - D(a + 80)) * y + (D(c + 16) - D(a + 88)) * z) > r;
}
function touches(q: i32, x: f64, y: f64, z: f64, qx: f64, qy: f64, qz: f64, qw: f64): bool {
  const X0 = 1 - 2 * (qy * qy + qz * qz), X1 = 2 * (qx * qy + qw * qz), X2 = 2 * (qx * qz - qw * qy);
  const Y0 = 2 * (qx * qy - qw * qz), Y1 = 1 - 2 * (qx * qx + qz * qz), Y2 = 2 * (qy * qz + qw * qx);
  const Z0 = 2 * (qx * qz + qw * qy), Z1 = 2 * (qy * qz - qw * qx), Z2 = 1 - 2 * (qx * qx + qy * qy);
  const c0 = $FX_BOX.c.0, c1 = $FX_BOX.c.1, c2 = $FX_BOX.c.2, h0 = $FX_BOX.h.0, h1 = $FX_BOX.h.1, h2 = $FX_BOX.h.2;
  const C0 = x + X0 * c0 + Y0 * c1 + Z0 * c2, C1 = y + X1 * c0 + Y1 * c1 + Z1 * c2, C2 = z + X2 * c0 + Y2 * c1 + Z2 * c2;
  const aX0 = abs<f64>(X0), aX1 = abs<f64>(X1), aX2 = abs<f64>(X2), aY0 = abs<f64>(Y0), aY1 = abs<f64>(Y1), aY2 = abs<f64>(Y2), aZ0 = abs<f64>(Z0), aZ1 = abs<f64>(Z1), aZ2 = abs<f64>(Z2);
  const r0 = aX0 * h0 + aY0 * h1 + aZ0 * h2, r1 = aX1 * h0 + aY1 * h1 + aZ1 * h2, r2 = aX2 * h0 + aY2 * h1 + aZ2 * h2;
  const l0 = D(q), l1 = D(q + 8), l2 = D(q + 16), m0 = D(q + 24), m1 = D(q + 32), m2 = D(q + 40);
  if (C0 + r0 < l0 || C0 - r0 > m0 || C1 + r1 < l1 || C1 - r1 > m1 || C2 + r2 < l2 || C2 - r2 > m2) return false;
  if (D(q + 48) != 0) {
    const a = W + AX, b = q + 80;
    store<f64>(a, X0); store<f64>(a + 8, X1); store<f64>(a + 16, X2); store<f64>(a + 24, Y0); store<f64>(a + 32, Y1); store<f64>(a + 40, Y2); store<f64>(a + 48, Z0); store<f64>(a + 56, Z1); store<f64>(a + 64, Z2);
    store<f64>(a + 72, C0); store<f64>(a + 80, C1); store<f64>(a + 88, C2);
    for (let k = 0; k < 72; k += 24) if (apart(q, D(a + k), D(a + k + 8), D(a + k + 16))) return false;
    for (let k = 0; k < 72; k += 24) if (apart(q, D(b + k), D(b + k + 8), D(b + k + 16))) return false;
    for (let j = a; j < a + 72; j += 24) for (let k = b; k < b + 72; k += 24) {
      const u = D(j + 8) * D(k + 16) - D(j + 16) * D(k + 8), v = D(j + 16) * D(k) - D(j) * D(k + 16), w = D(j) * D(k + 8) - D(j + 8) * D(k);
      if (u * u + v * v + w * w > 1e-12 && apart(q, u, v, w)) return false;
    }
    return true;
  }
  const b0 = (m0 - l0) / 2, b1 = (m1 - l1) / 2, b2 = (m2 - l2) / 2, d0 = l0 + b0 - C0, d1 = l1 + b1 - C1, d2 = l2 + b2 - C2;
  if (abs<f64>(d0 * X0 + d1 * X1 + d2 * X2) > b0 * aX0 + b1 * aX1 + b2 * aX2 + h0) return false;
  if (abs<f64>(d0 * Y0 + d1 * Y1 + d2 * Y2) > b0 * aY0 + b1 * aY1 + b2 * aY2 + h1) return false;
  if (abs<f64>(d0 * Z0 + d1 * Z1 + d2 * Z2) > b0 * aZ0 + b1 * aZ1 + b2 * aZ2 + h2) return false;
  return true;
}
function inBox(q: i32, x: f64, y: f64, z: f64, flat: bool): bool {
  if (D(q + 48) == 0) return x >= D(q) && x <= D(q + 24) && (flat || (y >= D(q + 8) && y <= D(q + 32))) && z >= D(q + 16) && z <= D(q + 40);
  if (x < D(q) || x > D(q + 24) || z < D(q + 16) || z > D(q + 40) || (!flat && (y < D(q + 8) || y > D(q + 32)))) return false;
  const dx = x - D(q + 56), dy = y - D(q + 64), dz = z - D(q + 72);
  for (let k = 0, a = q + 80, h = q + 152; k < 3; k++, a += 24, h += 8) if ((!flat || abs<f64>(D(a + 8)) < 0.5) && abs<f64>(dx * D(a) + dy * D(a + 8) + dz * D(a + 16)) > D(h)) return false;
  return true;
}
// Whether the car stands on a bumper plate and not over it. wh: its wheels.
function onDeck(q: i32, wh: i32, x: f64, y: f64, z: f64, qx: f64, qy: f64, qz: f64, qw: f64): bool {
  const p0 = D(q + ZUP), p1 = D(q + ZUP + 8), p2 = D(q + ZUP + 16);
  for (let w = 0, g = wh; w < 4; w++, g += 284) {
    if (!B(g + 84)) continue;
    const h = (f(g + 16) - D(q + ZBASE)) * p0 + (f(g + 20) - D(q + ZBASE + 8)) * p1 + (f(g + 24) - D(q + ZBASE + 16)) * p2;
    if (abs<f64>(h) <= D(q + ZHIGH) / 2 + $DECK_REACH) return true;
  }
  const upright = 2 * (qx * qy - qw * qz) * p0 + (1 - 2 * (qx * qx + qz * qz)) * p1 + 2 * (qy * qz + qw * qx) * p2;
  return upright < 0.5 && touches(q + ZDBOX, x, y, z, qx, qy, qz, qw);
}
// Where zone i is in the list of those the car is in, or where it would go: -1 - that.
function insideAt(i: i32): i32 {
  const l = R + INSIDE, n = <i32>changetype<Rec>(R).insideN;
  for (let k = 0; k < n; k++) { const v = I(l + (k << 2)) & 0xffff; if (v == i) return k; if (v > i) return -1 - k; }
  return -1 - n;
}
let zoneAt: i32 = 0, zx: f64 = 0, zy: f64 = 0, zz: f64 = 0;
// The zones to look at from (x, y, z), ascending, those the car is in among them: into NEAR.
function zonesNear(x: f64, y: f64, z: f64): i32 {
  const c = changetype<Rec>(R), to = W + NEAR, ins = R + INSIDE, n = <i32>c.insideN;
  let l = 0;
  if (zoneN >= 32 && abs<f64>(x) < Infinity && abs<f64>(y) < Infinity && abs<f64>(z) < Infinity) {
    const a = floor<f64>(x / $ZONE_CELL?20), b = floor<f64>(y / $ZONE_CELL?20), d = floor<f64>(z / $ZONE_CELL?20);
    if (!zoneAt || a != zx || b != zy || d != zz) { zoneAt = fetch(ZONE, a, b, d); zx = a; zy = b; zz = d; }
    l = zoneAt;
  }
  let k = 0, out = 0, i = 0;
  const m = l ? I(l) : zoneN;
  while (i < m || k < n) {
    const a = i < m ? (l ? I(l + 4 + (i << 2)) : i) : 0x7fffffff, b = k < n ? I(ins + (k << 2)) & 0xffff : 0x7fffffff;
    if (a <= b) i++;
    if (b <= a) k++;
    store<i32>(to + (out++ << 2), a < b ? a : b);
  }
  return out;
}

// ---- Keys
function clear(c: Rec): void {
  c.boostLeft = 0; c.boost = 0; c.reactorLeft = 0; c.reactor = 0; c.slow = 0;
  c.noEngine = 0; c.noBrake = 0; c.noSteer = 0; c.cruise = 0; c.fragile = 0; c.noGripLeft = 0;
}
function cleanTyres(c: Rec): void { memory.fill(R + offsetof<Rec>("wet0"), 0, 96); }
// A try's key bits (1 up, 2 left, 4 down, 8 right, 16 reset) as the blocks leave them.
export function controls(v: i32): i32 {
  const c = changetype<Rec>(R);
  let up = (v & 1) != 0, left = (v & 2) != 0, down = (v & 4) != 0, right = (v & 8) != 0, reset = (v & 16) != 0;
  const s: f64 = (left ? 1 : 0) - (right ? 1 : 0), pressed = down;
  if (c.pulseReset != 0) { reset = true; c.pulseReset = 0; }
  if (reset) {
    clear(c);
    c.bug = 0; c.catchRamp = 0; c.gripRamp = 0; c.kickLeft = 0; c.noBrakeLeft = 0; c.iceSpin = 0;
    c.want = 0; c.neo = 0; c.justReset = 1;
  }
  if (c.noEngine != 0) up = false;
  if (c.noBrake != 0) down = false;
  c.ctlFrames++;
  if (s != 0 && s == c.steerWas) c.steerHeld++;
  else if (s != 0) {
    if (c.steerWas == 0 && c.neoArmed != 0 && c.steerGap >= $KICK.neo.gap.0 && c.steerGap <= $KICK.neo.gap.1) { c.neoAt = c.ctlFrames; c.neoSide = s; }
    if (c.steerWas != 0) c.neoArmed = 0;
    c.steerHeld = 1;
  } else {
    if (c.steerWas != 0) { c.neoArmed = c.steerHeld >= $KICK.neo.held ? 1 : 0; c.steerGap = 0; }
    c.steerGap = min<f64>(1e6, c.steerGap + 1);
    c.steerHeld = 0;
  }
  c.steerWas = s;
  if (pressed && c.downRaw == 0) { c.brakeAt = c.ctlFrames; c.tapSide = s; }
  if (c.neoAt >= 0 && c.ctlFrames - c.neoAt > $KICK.neo.brake) c.neoAt = -1;
  if (c.neoAt >= 0 && s == c.neoSide && abs<f64>(c.brakeAt - c.neoAt) <= $KICK.neo.brake && (pressed || c.ctlFrames == c.brakeAt) && c.canNeo != 0) {
    c.want = 1; c.wantSide = s;
    c.neoAt = -1; c.neoArmed = 0; c.tapSide = 0;
    c.noBrakeLeft = $KICK.neo.noBrake;
  } else if (!pressed && c.downRaw != 0 && c.tapSide != 0 && s == c.tapSide && c.ctlFrames - c.brakeAt <= $KICK.s4d.tap && c.canTap != 0) { c.want = 2; c.wantSide = s; }
  c.downRaw = pressed ? 1 : 0;
  if (c.noBrakeLeft > 0) { c.noBrakeLeft--; down = false; }
  if (c.noSteer != 0) { left = false; right = false; }
  if (c.cruise != 0) { up = true; down = false; }
  c.gas = up && !down ? 1 : 0;
  c.hasCtl = 1; c.ctlDown = down ? 1 : 0; c.ctlLeft = left ? 1 : 0; c.ctlRight = right ? 1 : 0;
  return (up ? 1 : 0) | (left ? 2 : 0) | (down ? 4 : 0) | (right ? 8 : 0) | (reset ? 16 : 0);
}

// ---- Before the physics' frame: the vehicle's springs, and whether slow motion holds the car still for this one (its state then goes to `out`).
export function held(out: i32): bool {
  const c = changetype<Rec>(R), v = <i32>c.vehicle;
  const soft = $v(v, susp) != 0;
  if (soft || c.suspSet != 0) {
    const wh = I(I(car + 32) + 144), s = R + offsetof<Rec>("susp0");
    touch(wh); touch(wh + 1135);
    if (c.hasSusp == 0) {
      c.hasSusp = 1;
      for (let w = 0, a = wh, q = s; w < 4; w++, a += 284, q += 32) { store<f64>(q, f(a + 204)); store<f64>(q + 8, f(a + 220)); store<f64>(q + 16, f(a + 224)); store<f64>(q + 24, f(a + 244)); }
    }
    for (let w = 0, a = wh, q = s; w < 4; w++, a += 284, q += 32) {
      if (!soft) { put(a + 204, D(q)); put(a + 220, D(q + 8)); put(a + 224, D(q + 16)); put(a + 244, D(q + 24)); continue; }
      const rest = D(q) + $v(v, susp.rest), L = f(a + 32), down = B(a + 84), past: f64 = $v(v, susp.stop?-1e9) != -1e9 && down ? max<f64>(0, $v(v, susp.stop?-1e9) - L) : 0, bd: f64 = past > 0 ? $v(v, susp.bumpDamp) : 0;
      put(a + 204, down && L < rest ? rest - (1 - $v(v, susp.stiff)) * (rest - L) + (past > 0 ? $v(v, susp.bump) * past : 0) : rest);
      put(a + 220, D(q + 8) * max<f64>($v(v, dampIn), bd));
      put(a + 224, D(q + 16) * max<f64>($v(v, susp.damp), bd));
      put(a + 244, D(q + 24) * $v(v, susp.roll));
    }
    c.suspSet = soft ? 1 : 0;
  }
  if (c.slow == 0 || c.hasState == 0) return false;
  c.slowTick = c.slowTick != 0 ? 0 : 1;
  if (c.slowTick == 0) return false;
  const n = I(car + 172) + 1, st = R + STATE;
  touch(car); touch(out);
  store<i32>(car + 172, n);
  store<u16>(st + 4, n); store<u8>(st + 6, n >> 16);
  memory.copy(out, st, 227);
  return true;
}
// Whether the next frame's state has to be written out whole, as slow motion keeps it.
export function whole(): bool { return changetype<Rec>(R).slow != 0; }

// ---- After it
function turnBy(v: i32, ux: f64, uy: f64, uz: f64, c0: f64, s0: f64): void {
  const x = f(v), y = f(v + 4), z = f(v + 8), k = ux * x + uy * y + uz * z, ax = uy * z - uz * y, ay = uz * x - ux * z, az = ux * y - uy * x;
  put(v, x * c0 + ax * s0 + ux * k * (1 - c0));
  put(v + 4, y * c0 + ay * s0 + uy * k * (1 - c0));
  put(v + 8, z * c0 + az * s0 + uz * k * (1 - c0));
}
function turnBodyBy(rb: i32, ux: f64, uy: f64, uz: f64, c0: f64, s0: f64): void {
  turnBy(rb + 328, ux, uy, uz, c0, s0);
  for (let n = 0, b = rb + 4; n < 2; n++, b += 64) for (let j = b; j < b + 12; j += 4) {
    const x = f(j), y = f(j + 16), z = f(j + 32), k = ux * x + uy * y + uz * z;
    put(j, x * c0 + (uy * z - uz * y) * s0 + ux * k * (1 - c0));
    put(j + 16, y * c0 + (uz * x - ux * z) * s0 + uy * k * (1 - c0));
    put(j + 32, z * c0 + (ux * y - uy * x) * s0 + uz * k * (1 - c0));
  }
}
function turnCar(rb: i32, ux: f64, uy: f64, uz: f64, a: f64): void {
  const c0 = cos(a), s0 = sin(a);
  turnBy(rb + 312, ux, uy, uz, c0, s0);
  turnBodyBy(rb, ux, uy, uz, c0, s0);
}
// The row of the tyres' table for surface u: 8 the road, 9 the air, 10 water.
// @ts-ignore
@inline function rowOf(u: i32): i32 { return u == -2 ? 9 : u < 0 || u == 8 ? 8 : u; }
// One millisecond of a tyre on surface u (-2: in the air).
function tyre(w: i32, u: i32, inWater: bool, heat: f64, v: i32): void {
  const at = R + offsetof<Rec>("wet0") + (w << 3), r = inWater ? 10 : rowOf(u), dt: f64 = 0.001;
  const ices = ($t(r, ice) != 0 || $t(r, freeze) != 0) && u >= 0 && (<i32>$v(v, ices) >> u & 1) != 0, hot = 1 + $TYRES.HEAT * heat;
  let wet = D(at), ice = D(at + 32), mud = D(at + 64);
  if ($t(r, soak) != 0) wet = min<f64>(1, wet + $t(r, soak) * dt);
  if ($t(r, freeze) != 0 && wet > 0) { const g = wet * $t(r, freeze) * dt; wet -= g; if (ices) ice = min<f64>(1, ice + g * $TYRES.iceGain); }
  if ($t(r, ice) != 0 && ices) ice = min<f64>(1, ice + $t(r, ice) * dt);
  if ($t(r, dry) != 0 && wet > 0) wet = max<f64>(0, wet - ($t(r, dryMax) != 0 ? min<f64>($t(r, dryMax), $t(r, dry) * hot) : $t(r, dry) * hot) * dt);
  if ($t(r, thaw) != 0 && ice > 0) ice = max<f64>(0, ice - $t(r, thaw) * hot * dt);
  if ($t(r, mud) != 0 && mud < $t(r, mudCap)) mud = min<f64>($t(r, mudCap), mud + $t(r, mud) * dt);
  if ($t(r, wetMud) != 0 && wet > 0) mud = min<f64>(1, mud + $t(r, wetMud) * wet * dt);
  if ($t(r, wear) != 0 && mud > 0) mud = max<f64>(0, mud - $t(r, wear) * hot * $v(v, shed) * dt);
  store<f64>(at, wet); store<f64>(at + 32, ice); store<f64>(at + 64, mud);
}
function tyreGrip(u: i32, wet: f64, ice: f64, mud: f64, rear: bool): f64 {
  if (wet == 0 && ice == 0 && mud == 0) return 1;
  const r = rowOf(u), a = rear && $t(r, wetLossRear?-1) != -1 ? 1 - $t(r, wetLossRear?-1) * pow(wet, $t(r, wetCurveRear?1)) : 1 - $t(r, wetLoss) * wet, b = 1 - $t(r, iceLoss) * ice, m = 1 - $t(r, mudLoss) * mud;
  return max<f64>(a * b * m, $TYRES.KEEP * min<f64>(min<f64>(a, b), m));
}
function slippery(u: i32, wet: f64, ice: f64, loose: f64): f64 {
  let k: f64 = u >= 0 && ($s(u, ice) != 0 || u == 7) ? $SLIDE_DRIVE.ice : u >= 0 && $s(u, loose) != 0 ? $SLIDE_DRIVE.loose * loose : 0;
  const r = rowOf(u);
  if (wet > 0 && $t(r, slick) != 0) k = max<f64>(k, pow(wet, $t(r, wetCurveRear?1)) * $SLIDE_DRIVE.wet);
  if (ice > 0) k = max<f64>(k, ice * $SLIDE_DRIVE.iced);
  return k;
}
// How much of the engine gets through on these surfaces, in this vehicle.
function engineKeep(mask: i32, v: i32, spd: f64, looseWheels: f64, contacts: f64): f64 {
  let keep: f64 = 1;
  for (let m = mask; m; m &= m - 1) { const u = ctz(m); if ($s(u, engine) != 0) keep -= ($s(u, engine) * D(W + ON + (u << 3))) / 4 / $v(v, grip[9], u + 1); }
  const p = CURVE + (20 + v) * 520, loose = $v(v, loose);
  for (let k = I(p), q = p + 8; k > 0; k--, q += 16) if (spd < D(q)) { const g = D(q + 8); keep *= loose != 0 && looseWheels != 0 ? g + ((loose - g) * looseWheels) / contacts : g; break; }
  return keep;
}
// @ts-ignore
@inline function heldSlip(i: i32, slip: f64, cap: f64): f64 { const x = sign(slip) * max<f64>(0, abs<f64>(slip) - cap); return $i(i, selfMax?1) * tanh(($i(i, self) * x) / $i(i, selfMax?1)); }
// @ts-ignore
@inline function bell(x: f64, a: f64, b: f64, c: f64, d: f64): f64 { return smooth((x - a) / (b - a)) * (1 - smooth((x - c) / (d - c))); }
// @ts-ignore
@inline function ramp(x: f64, a: f64, b: f64): f64 { return smooth((x - a) / (b - a)); }
// A kick into a slide: 1 a neoslide, 2 a tap of the brake, 3 by itself.
function startKick(c: Rec, side: f64, deg: f64, kind: i32, spd: f64, v: i32): void {
  c.kickLeft = c.kickFrames = kind == 1 ? $KICK.neo.frames : kind == 2 ? $KICK.s4d.frames : $KICK.auto.frames;
  c.kickRear = kind == 1 ? $KICK.neo.rear : kind == 2 ? $KICK.s4d.rear : $KICK.auto.rear;
  c.kickSide = side; c.kickDeg = deg;
  if (c.tapV > spd && spd > 1 && c.ctlFrames - c.tapAt < 400) mul3(v, min<f64>(c.tapV / spd, 1.25));
}
// Where a reset will put the car at a checkpoint on a slope.
function settle(c: Rec, cp: f64): void {
  if (cp <= c.floorCp) return;
  c.floorCp = cp;
  const rec = I(car + 180);
  if (!rec) return;
  for (let k = 0, q = FLOORS; k < floorN; k++, q += 80) if (abs<f64>(D(q) - f(rec)) + abs<f64>(D(q + 8) - f(rec + 4)) + abs<f64>(D(q + 16) - f(rec + 8)) < 0.05) {
    touch(rec);
    for (let j = 0; j < 3; j++) put(rec + (j << 2), D(q + 24 + (j << 3)));
    for (let j = 0; j < 4; j++) put(rec + 16 + (j << 2), D(q + 48 + (j << 3)));
    return;
  }
}
// And at a checkpoint that is one of several with its number.
function spawnAt(x: f64, y: f64, z: f64, v: i32): void {
  let best = 0, bestD: f64 = 625;
  for (let k = 0, g = SPAWNS; k < spawnN; k++, g += 48) {
    const dx = D(g) - x, dz = D(g + 16) - z, d = pow(dx, 2) + pow(dz, 2);
    if (d < bestD && abs<f64>(D(g + 8) - y) < 8) { best = g; bestD = d; }
  }
  const rec = best ? I(car + 180) : 0;
  if (!rec) return;
  const d0 = D(best + 24), d2 = D(best + 40), ahead: f64 = f(v) * d0 + f(v + 8) * d2 >= 0 ? 1 : -1, dx = d0 * ahead, dz = d2 * ahead, yaw = atan2(dx, dz);
  touch(rec);
  put(rec, D(best) - dx * 1.35); put(rec + 8, D(best + 16) - dz * 1.35);
  put(rec + 16, 0); put(rec + 20, sin(yaw / 2)); put(rec + 24, 0); put(rec + 28, cos(yaw / 2));
}

// own: the frame's results are in the car's own memory; otherwise in the state at `out`.
export function after(own: bool, out: i32): void {
  const c = changetype<Rec>(R), rb = I(car + 36), veh = I(car + 32), wh = I(veh + 144), v = rb + 312, av = rb + 328;
  touch(rb); touch(wh); touch(wh + 1135);
  let done: bool, pos: i32, turn: i32, speed: f64, cp: f64, frame: i32;
  if (own) { done = I(car + 168) != -1; speed = f(veh + 112); cp = <f64>load<u16>(car + 176); pos = car + 124; turn = car + 140; frame = I(car + 172) & 0xffffff; }
  else { done = (B(out + 11) & 2) != 0; const p = out + 12 + (done ? 3 : 0); speed = f(out + 7); cp = <f64>load<u16>(p); pos = p + 2; turn = p + 14; frame = I(out + 4) & 0xffffff; }
  if (floorN) settle(c, cp);
  if (done) return;
  const x = f(pos), y = f(pos + 4), z = f(pos + 8), qx = f(turn), qy = f(turn + 4), qz = f(turn + 8), qw = f(turn + 12);
  if (c.slow != 0) { memory.copy(R + STATE, out, 236); c.hasState = 1; } else c.hasState = 0;
  const moved = c.hasLast != 0 ? abs<f64>(x - c.lastX) + abs<f64>(y - c.lastY) + abs<f64>(z - c.lastZ) : 0;
  if ((c.hasLast != 0 && moved > 5) || (c.justReset != 0 && c.lastCp > 0)) {
    clear(c);
    c.vehicle = c.cpVehicle;
    c.hasHit = 0; c.steady = 0; c.bounceWait = 0; c.chainLeft = 0; c.chainLevel = 1;
    cleanTyres(c);
  }
  if (cp > c.lastCp) { clear(c); c.cpVehicle = c.vehicle; if (spawnN) spawnAt(x, y, z, v); }
  c.lastCp = cp;

  // The blocks it is in.
  let water = 0, kick = 0, plate = 0;
  for (let k = 0, n = zoneN ? zonesNear(x, y, z) : 0; k < n; k++) {
    const i = I(W + NEAR + (k << 2)), q = ZONES + i * ZONEB, b = q + ZREACH, at = insideAt(i);
    if (at < 0 && (x < D(b) || x > D(b + 8) || z < D(b + 32) || z > D(b + 40) || y < D(b + 16) || y > D(b + 24))) continue;
    const type = <i32>D(q + ZT), wet = type == 26 || type == 27, hit = wet ? inBox(q, x, y, z, false) : touches(q, x, y, z, qx, qy, qz, qw), hold = D(q + ZHOLD) != 0;
    if (wet && y >= D(q + 8) - 1 && y <= D(q + ZTOP) + 3 && inBox(q, x, y, z, true)) water = q;
    const l = R + INSIDE, m = <i32>c.insideN;
    if (!hit) {
      if (at >= 0) { memory.copy(l + (at << 2), l + (at << 2) + 4, (m - at - 1) << 2); c.insideN = m - 1; }
      continue;
    }
    if (at >= 0) {
      const g = hold ? I(l + (at << 2)) >> 16 : 0;
      if (g && (!plate || $b(g - 1, push) > $b(plate - 1, push))) plate = g;
      continue;
    }
    if (D(q + ZDECK) != 0 && !onDeck(q, wh, x, y, z, qx, qy, qz, qw)) continue;
    const to = -1 - at;
    if (m >= INMAX) unreachable();
    memory.copy(l + (to << 2) + 4, l + (to << 2), (m - to) << 2);
    store<i32>(l + (to << 2), i);
    c.insideN = m + 1;
    if (type >= 1 && type <= 4) {
      const g = type == 4 ? frame % 3 + 1 : type;
      if (hold) { store<i32>(l + (to << 2), i | (g << 16)); if (!plate || $b(g - 1, push) > $b(plate - 1, push)) plate = g; }
      else { c.boost = g; c.boostLeft = $b(g - 1, frames); }
    } else if (type >= 5 && type <= 10) {
      const near = c.hasLast != 0 && moved < 5, dx: f64 = near ? x - c.lastX : 0, dy: f64 = near ? y - c.lastY : 0, dz: f64 = near ? z - c.lastZ : 0;
      const a = -$p(type - 5, arrow), ax = D(q + ZFWD) * a, ay = D(q + ZFWD + 8) * a, az = D(q + ZFWD + 16) * a, s = len3(dx, dy, dz), d = dx * ax + dy * ay + dz * az;
      const way = s > 1e-6 && abs<f64>(d) >= $REACTOR_PICK.band * s ? d : 2 * (qx * qz + qw * qy) * ax + 2 * (qy * qz - qw * qx) * ay + (1 - 2 * (qx * qx + qy * qy)) * az;
      c.reactor = ($p(type - 5, level) == 2 ? 3 : 1) + (way >= 0 ? 0 : 1);
      c.reactorLeft = $r(<i32>c.reactor - 1, frames);
    } else switch (type) {
      case 11: c.slow = 1; break;
      case 12: clear(c); break;
      case 13: cleanTyres(c); c.noGripLeft = 0; break;
      case 14: c.noGripLeft = $NOGRIP.frames; break;
      case 15: c.noEngine = 1; break;
      case 16: c.noBrake = 1; break;
      case 17: c.noSteer = 1; break;
      case 18: c.cruise = 1; break;
      case 19: c.fragile = 1; break;
      case 20: case 21: kick = q; break;
      case 22: case 23: case 24: case 25: if (c.vehicle != type - 22) cleanTyres(c); c.vehicle = type - 22; break;
    }
  }
  if (c.fragile != 0 && c.speed - speed > 12) c.pulseReset = 1;
  c.speed = speed;

  const fx = 2 * (qx * qz + qw * qy), fy = 2 * (qy * qz - qw * qx), fz = 1 - 2 * (qx * qx + qy * qy);
  const lx = 1 - 2 * (qy * qy + qz * qz), ly = 2 * (qx * qy + qw * qz), lz = 2 * (qx * qz - qw * qy);
  const upx = 2 * (qx * qy - qw * qz), upy = 1 - 2 * (qx * qx + qz * qz), upz = 2 * (qy * qz + qw * qx);
  const lat = dot3(v, lx, ly, lz), fwd = dot3(v, fx, fy, fz), slip = atan2(lat, abs<f64>(fwd)), aslip = abs<f64>(slip), slipDeg = (aslip * 180) / PI, gas = c.gas != 0, ctlDown = c.ctlDown != 0;
  const steer: f64 = c.ctlLeft - c.ctlRight;
  const counter = sqrt<f64>(lat * lat + fwd * fwd) > $SLIDE.minSpeed && steer != 0 && sign(steer) == sign(lat) && aslip > $SLIDE.from;
  c.catchRamp = counter ? min<f64>(1, c.catchRamp + 1 / $SLIDE.rampIn) : max<f64>(0, c.catchRamp - 1 / $SLIDE.hold);
  const ease = c.catchRamp * c.catchRamp * (3 - 2 * c.catchRamp);
  if (steer != 0 && steer == c.gripSide) c.gripRamp = min<f64>(1, c.gripRamp + 1 / $TURN_BUILD.frames);
  else if (c.gripRamp > 0) c.gripRamp = max<f64>(0, c.gripRamp - $TURN_BUILD.fade / $TURN_BUILD.frames);
  else c.gripSide = steer;
  c.gripIdle = steer != 0 ? 0 : min<f64>(1e6, c.gripIdle + 1);

  if (kick) {
    const k = <i32>D(kick + ZT) - 20, P = kick + ZUP, p0 = D(P), p1 = D(P + 8), p2 = D(P + 16), m = kick + ZC;
    let r0 = f(v + 4) * p2 - f(v + 8) * p1, r1 = f(v + 8) * p0 - f(v) * p2, r2 = f(v) * p1 - f(v + 4) * p0;
    const n = len3(r0, r1, r2);
    if (n > 1e-6) { r0 /= n; r1 /= n; r2 /= n; } else { r0 = D(kick + ZRIGHT); r1 = D(kick + ZRIGHT + 8); r2 = D(kick + ZRIGHT + 16); }
    const off = (x - D(m)) * r0 + (y - D(m + 8)) * r1 + (z - D(m + 16)) * r2, side: f64 = abs<f64>(off) > $BUMPER.centre ? sign(off) : 1;
    add(v, r0 * side * $k(k, side) + p0 * $k(k, up)); add(v + 4, r1 * side * $k(k, side) + p1 * $k(k, up)); add(v + 8, r2 * side * $k(k, side) + p2 * $k(k, up));
  }

  // Each wheel: what it stands on, and its grip there.
  const V = <i32>c.vehicle, assist = $v(V, iceAssist), N = W, P = W + PTS, mass = f(rb + 344);
  memory.fill(W + ON, 0, 216);
  let nn = 0, mask = 0, plasticWheels = 0, wetRoll: f64 = 0, slideWheels: f64 = 0, slideOn = 0;
  if (c.hasStock == 0) { c.hasStock = 1; c.stockGrip = f(wh + 228); }
  const ngK: f64 = c.noGripLeft > 0 ? min<f64>(1, c.noGripLeft / $NOGRIP.fade) : 0;
  let launchWheels: f64 = 0, launch: f64 = 0, launchUntil: f64 = 0, dragWheels: f64 = 0, drag: f64 = 0, expoWheels: f64 = 0, expo = 0, iceWheels: f64 = 0, ice = -1, looseWheels: f64 = 0, drive: f64 = 0, straight: f64 = 0, straightCap: f64 = 0;
  const looseSlide = smooth((slipDeg - $SLIDE_DRIVE.looseSlip.0) / ($SLIDE_DRIVE.looseSlip.1 - $SLIDE_DRIVE.looseSlip.0));
  let sIce: f64 = 0, sLow: f64 = 0, sRoad: f64 = 0, neoWheels = 0, contacts: f64 = 0;
  for (let w = 0, a = wh; w < 4; w++, a += 284) {
    const t = R + offsetof<Rec>("wet0") + (w << 3), skid = f(a + 280), heat = max<f64>(0, min<f64>(1, (0.9 - skid) / 0.5));
    if (!B(a + 84)) { tyre(w, -2, water != 0 && y - $WATER.under < D(water + ZTOP), heat, V); continue; }
    contacts++;
    const u = cellAt(f(a + 16) - f(a) * 0.1, f(a + 20) - f(a + 4) * 0.1, f(a + 24) - f(a + 8) * 0.1, f(a + 16), f(a + 20), f(a + 24)), rear = w >= 2, load_ = f(a + 276), at = W + ON + (u << 3);
    const wet = D(t), iced = D(t + 32), mud = D(t + 64);
    let grip: f64 = 1;
    if (u >= 0) { mask |= 1 << u; store<f64>(at, D(at) + 1); grip = rear ? $s(u, gripRear) : $s(u, gripFront); if ($s(u, brakeGrip) != 0 && ctlDown) grip = min<f64>(grip, $s(u, brakeGrip)); }
    const g9 = u < 0 || u == 8 ? 0 : u + 1, vg = rear ? $v(V, rear[9], g9) : $v(V, grip[9], g9);
    if (vg != 1) grip *= vg;
    if (grip > 1) { const rest = ((9.81 / mass) / 4) * (u >= 0 ? $s(u, loadCap?1) : 1); if (load_ > rest) grip = 1 + ((grip - 1) * rest) / load_; }
    if (u >= 0) { if ($s(u, bounce) != 0) plasticWheels++; if ($s(u, loose) != 0) looseWheels++; }
    if (c.bug > 0) grip *= $BUG.grip;
    const tk = tyreGrip(u, wet, iced, mud, rear);
    if (tk != 1) grip *= tk;
    if (ngK > 0) grip *= 1 - (1 - $NOGRIP.grip) * ngK;
    if (rear && c.kickLeft > 0 && slipDeg < c.kickDeg) grip *= 1 - (1 - c.kickRear) * (c.kickLeft / c.kickFrames);
    if (u >= 0) { store<f64>(at + 72, D(at + 72) + tk); if (!rear) store<f64>(at + 144, D(at + 144) + load_); }
    const r = rowOf(u);
    if (wet > 0) { if ($t(r, wetRoll) != 0) wetRoll += $t(r, wetRoll) * wet; if ($t(r, slick) != 0) { slideWheels += wet; slideOn++; } }
    store<f64>(N + nn, f(a)); store<f64>(N + nn + 8, f(a + 4)); store<f64>(N + nn + 16, f(a + 8));
    store<f64>(P + nn, f(a + 16)); store<f64>(P + nn + 8, f(a + 20)); store<f64>(P + nn + 16, f(a + 24));
    nn += 24;
    const push = f(a + 252);
    if (gas && push > 0 && load_ > 0) {
      const e = push * 0.001, alone = min<f64>(1, (load_ * 0.001 * f(a + 228)) / (0.5 * e)), sl = slippery(u, wet, iced, looseSlide), sd = ngK > 0 ? max<f64>(ngK * $SLIDE_DRIVE.ice, sl) : sl;
      straight += e;
      straightCap += load_ * 0.001 * f(a + 228);
      const al = ngK > 0 ? alone + (1 - alone) * ngK : alone;
      if (sd > 0 && al > skid) drive += e * (al - skid) * sd;
    }
    {
      let i1: f64 = u >= 0 && ($s(u, ice) != 0 || u == 7) ? $SLIDE_TECH.speed.ice.ice : 0, l1: f64 = u >= 0 && $s(u, loose) != 0 && u != 7 ? $SLIDE_TECH.speed.low.loose : u == 0 ? $SLIDE_TECH.speed.low.plastic : 0;
      if (iced > 0) i1 = max<f64>(i1, iced * $SLIDE_TECH.speed.ice.iced);
      if (wet > 0 && $t(r, slick) != 0) l1 = max<f64>(l1, pow(wet, $t(r, wetCurveRear?1)) * $SLIDE_TECH.speed.low.wet);
      sIce += i1; sLow += l1; sRoad += u == 8 ? $SLIDE_TECH.speed.road.tech : 0;
    }
    if (u == 0 || u == 5 || u == 6 || u == 8 || (u == 1 && wet < 0.05 && iced < 0.5)) neoWheels++;
    put(a + 228, c.stockGrip * grip);
    tyre(w, u, water != 0 && f(a + 20) < D(water + ZTOP), heat, V);
    if (u >= 0) {
      if ($s(u, drag) != 0) { dragWheels++; drag = $s(u, drag); }
      if ($s(u, expo) != 0) { expoWheels++; expo = u; }
      if ($s(u, ice) != 0) { iceWheels++; ice = u; }
      if ($s(u, launch) > 0 && !(assist != 1 && ($s(u, ice) != 0 || u == 7))) { launchWheels++; launch = $s(u, launch); launchUntil = $s(u, launchUntil); }
    }
  }

  {
    let ya: f64 = 0, yw: f64 = 0;
    for (let m = mask; m; m &= m - 1) { const u = ctz(m), o = D(W + ON + (u << 3)); if ($s(u, yawAcc) != 0) { ya += $s(u, yawAcc) * o; yw += o; } }
    if (yw >= 2 && c.hasYaw != 0) {
      const lim = (ya / yw) * 0.001, yaw = dot3(av, upx, upy, upz), d = yaw - c.yawWas;
      if (abs<f64>(d) > lim) add3(av, upx, upy, upz, c.yawWas + sign(d) * lim - yaw);
    }
  }
  if (straight > 0) straight *= min<f64>(1, straightCap / (0.5 * straight));
  if (ease > 0 && plasticWheels >= 2) { const yaw = dot3(av, upx, upy, upz); add3(av, upx, upy, upz, ($SLIDE.maxRate * tanh(($SLIDE.catchRate * slip) / $SLIDE.maxRate) - yaw) * $SLIDE.pull * ease); }

  // A bugslide.
  let kink = false;
  for (let i = N; i < N + nn; i += 24) for (let j = i + 24; j < N + nn; j += 24) if (D(i) * D(j) + D(i + 8) * D(j + 8) + D(i + 16) * D(j + 16) < $BUG.kink) kink = true;
  if (contacts >= 1 && c.air >= $BUG.air) c.landing = $BUG.window; else if (c.landing > 0) c.landing--;
  const spd = size3(v);
  c.air = contacts == 0 ? c.air + 1 : 0;
  if (c.bug == 0 && gas && (contacts >= 2 && c.landing > 0 || contacts >= 3 && kink) && aslip >= $BUG.minSlip && spd >= $BUG.minSpeed) { c.bug = $BUG.frames; c.bugV = spd; c.landing = 0; }
  if (c.bug > 0) {
    c.bug--;
    if (!gas || aslip < $BUG.endSlip || c.air > $BUG.air) c.bug = 0;
    else { c.bugV = max<f64>(spd, c.bugV * $BUG.keep - 0.00981 * (f(v + 4) / spd)); if (spd < c.bugV) mul3(v, c.bugV / spd); }
  }

  // Ice, wet wood, and no grip.
  let iceWeight: f64 = 1, slick = false;
  if (iceWheels < 2 && slideWheels > 0) {
    if (ice < 0) { ice = 10; slick = true; }
    iceWeight = slick ? pow(min<f64>(1, slideWheels / 4), $i(10, curve?1)) : min<f64>(1, slideWheels / 2);
    iceWheels += slick ? <f64>slideOn : slideWheels;
  }
  if (ngK > 0 && contacts >= 2 && !(ice >= 0 && !slick && iceWheels >= 2)) { ice = 9; slick = false; iceWeight = ngK; iceWheels = contacts; }
  const icy = iceWheels >= 2 || iceWeight < 1, iceBrake = !slick && icy && ctlDown && spd > $ICE_BRAKE.minSpeed?1e9;
  const spinning = iceBrake && steer != 0 && (c.iceSpin > 0 && steer == c.iceSide ? true : !counter && (c.iceSpin > 0 || fwd > 0));
  if (spinning && c.iceSpin == 0) c.iceSide = steer;
  c.iceSpin = spinning && steer == c.iceSide ? min<f64>(1, c.iceSpin + 1 / $ICE_BRAKE.ramp?1) : max<f64>(0, c.iceSpin - 1 / $ICE_BRAKE.fall?1);
  if (icy) {
    const yaw = dot3(av, upx, upy, upz), sp: f64 = slick ? 0 : c.iceSpin, tight = iceBrake && counter && fwd > 0 && !(spinning && steer == c.iceSide), iy = $i(ice, yaw), ip = $i(ice, pull);
    let d0: f64;
    if (steer != 0) d0 = (steer * (iy + ($ICE_BRAKE.spin.yaw - iy) * sp) * (tight ? $ICE_BRAKE.counter.yaw?1 : 1) * min<f64>(1, spd / 15) * (slick && !gas ? $i(ice, lift) : 1) - yaw) * (ip + ($ICE_BRAKE.spin.pull - ip) * sp);
    else d0 = slick && aslip < 1.2 && spd > 3 ? (heldSlip(ice, slip, 0) - yaw) * $i(ice, selfPull) : -yaw * $i(ice, spin);
    add3(av, upx, upy, upz, (assist != 1 && steer != 0 ? d0 * assist : d0) * iceWeight + (slick && steer != 0 ? heldSlip(ice, slip, $i(ice, angle) * pow(iceWeight, $i(ice, capCurve?1))) * $i(ice, capPull) : 0));
    const sn = sin(aslip), tn = sign(slip) * min<f64>(aslip, (assist != 1 ? assist : 1) * $i(ice, align) * (1 - $ICE_BRAKE.spin.free * sp) * (tight ? $ICE_BRAKE.counter.align?1 : 1) * sn * 0.001 * (iceWheels / 4));
    if (spd > 1 && tn != 0 && aslip < 1.4) { turnBy(v, upx, upy, upz, cos(-tn), sin(-tn)); mul3(v, 1 - $i(ice, loss) * sn * sn * 0.001 * (iceWheels / 4)); }
    if ($i(ice, stick) != 0) bobsleigh(c, v, wh, ice, nn, steer, fx, fy, fz, lx, ly, lz);
  }

  let launchA: f64 = 0;
  if (gas && launchWheels > 0) { const fade = 1 - spd / launchUntil; if (fade > 0) { const dv = launch * fade * (launchWheels / 4) * 0.001; launchA = dv * 1000; add3(v, fx, fy, fz, dv); } }
  if (drive > 0) add3(v, fx, fy, fz, drive * mass * engineKeep(mask, V, spd, looseWheels, contacts));
  let expoA: f64 = 0;
  if (gas && expoWheels > 0) {
    const now = abs<f64>(speed) / 3.6, fade = min<f64>(1, max<f64>(0, ($s(expo, expo.end) - now) / ($s(expo, expo.end) - $s(expo, expo.peak)))), a = min<f64>($s(expo, expo.max), $s(expo, expo.push) * (exp(now / $s(expo, expo.scale)) - 1)) * fade * (expoWheels / 4) * 0.001;
    add3(v, fx, fy, fz, a);
    expoA = a * 1000;
  }

  // The stronger turn on some surfaces.
  let gx: f64 = 0, gy: f64 = 0, gz: f64 = 0;
  for (let i = N; i < N + nn; i += 24) { gx += D(i); gy += D(i + 8); gz += D(i + 16); }
  const gl = len3(gx, gy, gz), square: f64 = gl > 0 ? (upx * gx + upy * gy + upz * gz) / gl : 0;
  if (!(c.bug > 0)) for (let m = mask; m; m &= m - 1) {
    const u = ctz(m);
    if ($s(u, turn) == 0) continue;
    const lo = $s(u, turnLo), hi = $s(u, turnHi), level = max<f64>(0, min<f64>(1, (square - lo) / (hi - lo)));
    if (level == 0) continue;
    const r = c.gripRamp, slow = $TURN_BUILD.slow, start = slow + ($TURN_BUILD.tap - slow) * max<f64>(0, min<f64>(1, (spd - $TURN_BUILD.slowFrom) / ($TURN_BUILD.slowTo - $TURN_BUILD.slowFrom)));
    const kept = 1 - (1 - start) * (1 - r * r * (3 - 2 * r)), build = steer != 0 ? kept : kept + (1 - kept) * smooth(c.gripIdle / $TURN_BUILD.settle);
    const k = lerp(steer == 0 && $s(u, turnFree) != 0 ? 9 + u : u, spd), o = D(W + ON + (u << 3));
    const angle = (f(wh + 232) + f(wh + 516)) / 2, base = f(wh + 164) - f(wh + 732), hold = max<f64>(0, 1 - aslip / 0.35), tyres = D(W + TYRE + (u << 3)) / o, light = min<f64>(1, D(W + LOAD + (u << 3)) / ((9.81 / mass) / 4));
    const a = ((fwd * tan(angle)) / base) * k * build * hold * level * tyres * $v(V, grip[9], u + 1) * (o / 4) * light * (1 - ngK) * 0.001;
    if (a != 0 && base > 0.5 && !(steer != 0 && angle * steer < 0)) turnCar(rb, gx / gl, gy / gl, gz / gl, a);
  }
  if (dragWheels > 0) mul3(v, 1 - drag * 0.001 * pow(dragWheels / 4, 2));
  for (let m = mask; m; m &= m - 1) {
    const u = ctz(m);
    if ($s(u, roll) == 0 && $s(u, slide) == 0) continue;
    const sn = sin(min<f64>(aslip, PI / 2));
    mul3(v, 1 - ($s(u, roll) + $s(u, slide) * sn * sn) * (D(W + ON + (u << 3)) / 4) * 0.001);
  }
  if (wetRoll > 0) mul3(v, 1 - (wetRoll / 4) * 0.001);

  // Kicks into a slide, and the speed a good one gains.
  const kmh = spd * 3.6, fast = sRoad > sLow, best = lerp(fast ? 19 : 18, kmh), tapGround = contacts >= 2 && sLow + sRoad > sIce && kmh >= (fast ? $SLIDE_TECH.speed.road.kmh.1 : $SLIDE_TECH.speed.low.kmh.1);
  {
    if (ctlDown && c.downWas == 0) { c.tapV = spd; c.tapAt = c.ctlFrames; }
    c.downWas = ctlDown ? 1 : 0;
    c.canNeo = contacts >= 2 && <f64>(neoWheels * 2) >= contacts && kmh >= $KICK.neo.minKmh && c.bug == 0 ? 1 : 0;
    c.canTap = tapGround && c.bug == 0 ? 1 : 0;
    if (c.want != 0) {
      const w = c.want;
      c.want = 0;
      if (w == 1 && c.canNeo != 0) { startKick(c, c.wantSide, $KICK.neo.deg, 1, spd, v); c.neo = 1; }
      else if (w == 2 && c.canTap != 0) startKick(c, c.wantSide, best, 2, spd, v);
    }
    if (steer == 0 || steer != c.autoSide) c.autoSide = 0;
    if (steer != 0 && c.autoSide == 0 && c.kickLeft == 0 && tapGround && kmh >= $KICK.auto.kmh.0 && contacts >= 3) {
      const ms = $KICK.auto.ms.0 + ($KICK.auto.ms.1 - $KICK.auto.ms.0) * min<f64>(1, (kmh - $KICK.auto.kmh.0) / ($KICK.auto.kmh.1 - $KICK.auto.kmh.0));
      if (kink || (square > 0.9945 && c.steerHeld >= ms)) { startKick(c, steer, best, 3, spd, v); c.autoSide = steer; }
    }
    const path = atan2(f(v), f(v + 8));
    let pathRate: f64 = 0;
    if (c.hasPath != 0) {
      // The remainder by a whole turn of a number between a half and two and a half turns.
      let d = path - c.pathWas + 3 * PI;
      if (d >= 2 * TURN) d -= 2 * TURN; else if (d >= TURN) d -= TURN;
      pathRate = (d - PI) * 1000;
    }
    c.hasPath = 1; c.pathWas = path;
    if (c.kickLeft > 0) {
      if (contacts >= 2) {
        const want = (-c.kickSide * c.kickDeg * PI) / 180, a = max<f64>(-$KICK.step, min<f64>($KICK.step, (slip - want) * $KICK.gain));
        if (gl > 0) turnBodyBy(rb, gx / gl, gy / gl, gz / gl, cos(a), sin(a));
      }
      c.kickLeft--;
      if (c.kickLeft == 0 && contacts >= 2 && abs<f64>(upy) > 0.9) add3(av, upx, upy, upz, pathRate - dot3(av, upx, upy, upz));
    }
  }
  {
    const a = slipDeg, was = c.hasSlip != 0 ? c.slipWas : a;
    if (c.neo != 0 && contacts == 0) c.neo = 0;
    else if (c.neo != 0 && c.kickLeft == 0 && (a < $SLIDE_TECH.neo.end.0 || a > $SLIDE_TECH.neo.end.1)) c.neo = 0;
    c.hasSlip = 1; c.slipWas = a;
    c.slipRate = c.slipRate + ((a - was) * 1000 - c.slipRate) * 0.02;
    if (gas && contacts > 0 && fwd > 0 && spd > 5 && (sIce + sLow + sRoad > 0 || c.neo != 0)) {
      const yaw = abs<f64>(dot3(av, upx, upy, upz));
      const calm = 1 - smooth(((abs<f64>(c.slipRate) * PI) / 180 - $SLIDE_TECH.slipRate.0) / ($SLIDE_TECH.slipRate.1 - $SLIDE_TECH.slipRate.0));
      const spin = 1 - smooth((yaw - $SLIDE_TECH.speed.yaw.0) / ($SLIDE_TECH.speed.yaw.1 - $SLIDE_TECH.speed.yaw.0));
      const w0 = $SLIDE_TECH.speed.window.0, w1 = $SLIDE_TECH.speed.window.1, w2 = $SLIDE_TECH.speed.window.2, w3 = $SLIDE_TECH.speed.window.3;
      let kw = (sLow > 0 ? (sLow / 4) * bell(a / lerp(18, kmh), w0, w1, w2, w3) * ramp(kmh, $SLIDE_TECH.speed.low.kmh.0, $SLIDE_TECH.speed.low.kmh.1) : 0) + (sRoad > 0 ? (sRoad / 4) * bell(a / lerp(19, kmh), w0, w1, w2, w3) * ramp(kmh, $SLIDE_TECH.speed.road.kmh.0, $SLIDE_TECH.speed.road.kmh.1) : 0);
      if (kw > 0) { c.ssKeep = kw; c.ssGap = 0; }
      else if (sLow + sRoad > 0 && c.ssGap < $SLIDE_TECH.speed.hold && a < best * w0) { kw = c.ssKeep; c.ssGap++; }
      else c.ssGap = $SLIDE_TECH.speed.hold;
      const ks = ((sIce / 4) * bell(a, $SLIDE_TECH.speed.ice.slip.0, $SLIDE_TECH.speed.ice.slip.1, $SLIDE_TECH.speed.ice.slip.2, $SLIDE_TECH.speed.ice.slip.3) * ramp(kmh, $SLIDE_TECH.speed.ice.kmh.0, $SLIDE_TECH.speed.ice.kmh.1) * calm + kw) * spin;
      const kn: f64 = c.neo != 0 ? $SLIDE_TECH.neo.k * ramp(kmh, $SLIDE_TECH.neo.kmh.0, $SLIDE_TECH.neo.kmh.1) : 0, k = max<f64>(ks, kn);
      if (k > 0) {
        let roll = wetRoll / 4;
        for (let m = mask; m; m &= m - 1) { const u = ctz(m); if ($s(u, roll) != 0) roll += ($s(u, roll) * D(W + ON + (u << 3))) / 4; }
        const sp = size3(v), top = $v(V, topSpeed), over: f64 = top != 0 && spd > top ? $v(V, topDrag) * ($v(V, loose) != 0 && contacts != 0 ? 1 - looseWheels / contacts : 1) * pow(spd - top, 2) : 0;
        const net = straight * mass * 1000 * engineKeep(mask, V, spd, looseWheels, contacts) + launchA + expoA - ($SLIDE_TECH.damp + roll) * spd - over;
        const gain = c.hasLast != 0 ? (sp - len3(c.lastVx, c.lastVy, c.lastVz)) * 1000 + ($G * f(v + 4)) / spd : (1 + k) * net;
        const push = min<f64>(1, k / $SLIDE_TECH.full) * max<f64>(0, min<f64>($SLIDE_TECH.cap, (1 + k) * max<f64>(0, net) - gain));
        if (push > 0 && sp > 1) mul3(v, 1 + (push * 0.001) / sp);
      }
    }
  }

  // How a slide is held and let go.
  if (ease > 0 && looseWheels >= 2) { const yaw = dot3(av, upx, upy, upz); add3(av, upx, upy, upz, ($SLIDE.maxRate * tanh(($SLIDE.catchRate * slip) / $SLIDE.maxRate) - yaw) * $SLIDE.pull * ease * (looseWheels / 4)); }
  if (steer != 0 && contacts > 0 && spd > 5) {
    let d: f64 = 0;
    const yaw = dot3(av, upx, upy, upz);
    for (let m = mask; m; m &= m - 1) { const u = ctz(m); if ($s(u, steerHelp) != 0) d += (steer * $s(u, steerHelp.0) - yaw) * $s(u, steerHelp.1) * (D(W + ON + (u << 3)) / 4); }
    if (d != 0) add3(av, upx, upy, upz, d);
  }
  if (steer != 0 && !counter && contacts > 0 && spd > $SLIDE.minSpeed) {
    let d: f64 = 0;
    for (let m = mask; m; m &= m - 1) {
      const u = ctz(m);
      if ($s(u, cap) == 0) continue;
      const s = sign(slip) * max<f64>(0, aslip - $s(u, cap.from));
      d += $s(u, cap.max) * tanh(($s(u, cap.self) * s) / $s(u, cap.max)) * $s(u, cap.pull) * (D(W + ON + (u << 3)) / 4);
    }
    if (d != 0) add3(av, upx, upy, upz, d);
  }
  let calmed: f64 = 0, align: f64 = 0;
  for (let m = mask; m; m &= m - 1) { const u = ctz(m), o = D(W + ON + (u << 3)); calmed += ($s(u, settle) * o) / 4; align += ($s(u, align) * o) / 4; }
  if (calmed != 0 && (steer == 0 || counter)) { const yaw = dot3(av, upx, upy, upz); sub(av, upx * yaw * calmed); sub(av + 4, upy * yaw * calmed); sub(av + 8, upz * yaw * calmed); }
  if (align != 0 && (steer == 0 || counter) && spd > 1 && aslip < 1.4) { const tn = sign(slip) * min<f64>(aslip, align * sin(aslip) * 0.001); if (tn != 0) turnBy(v, upx, upy, upz, cos(-tn), sin(-tn)); }

  if (c.hasLast != 0 && contacts > 0) {
    const gain = fwd - (c.lastVx * fx + c.lastVy * fy + c.lastVz * fz);
    let cut: f64 = 0;
    if (gas && gain > 0 && gain < 0.05) { const keep = engineKeep(mask, V, spd, looseWheels, contacts); if (keep != 1) cut = gain * (1 - keep); }
    else if (ctlDown && fwd > 0 && gain < 0 && gain > -0.2) {
      let back: f64 = 0;
      for (let m = mask; m; m &= m - 1) { const u = ctz(m), o = D(W + ON + (u << 3)); if ($s(u, brake) != 0) back += ($s(u, brake) * o) / 4 / $v(V, grip[9], u + 1); if ($s(u, studBrake) != 0 && assist != 1) back += ($s(u, studBrake) * o) / 4; }
      if (back != 0) cut = gain * back;
    }
    if (cut != 0) sub3(v, fx, fy, fz, cut);
  }
  const top = $v(V, topSpeed), firm: f64 = $v(V, loose) != 0 && contacts != 0 ? 1 - looseWheels / contacts : 1;
  if (top != 0 && spd > top && firm > 0) mul3(v, 1 - min<f64>(spd, $v(V, topDrag) * firm * pow(spd - top, 2) * 0.001) / spd);
  if ($v(V, air) > 1 && contacts == 0 && c.air > $AIR.after && c.reactorLeft == 0 && c.hasCtl != 0) { const pull = $AIR.pull * ($v(V, air) - 1), yaw = dot3(av, upx, upy, upz); add3(av, upx, upy, upz, (steer * $AIR.yaw - yaw) * pull); }
  if ($v(V, flight) != 0 && contacts == 0) {
    const pitch = dot3(av, lx, ly, lz), roll = dot3(av, fx, fy, fz), dp = (max<f64>(-$FLIGHT.pitchMax, min<f64>($FLIGHT.pitchMax, pitch)) - pitch) * $FLIGHT.pull, dr = -roll * $FLIGHT.roll;
    add(av, lx * dp + fx * dr); add(av + 4, ly * dp + fy * dr); add(av + 8, lz * dp + fz * dr);
  }

  // Water.
  if (c.waterGuard > 0) c.waterGuard--;
  if (water && D(water + ZT) == 26) {
    const surface = D(water + ZTOP), under = y - $WATER.under, fall = -f(v + 4), along = sqrt<f64>(f(v) * f(v) + f(v + 8) * f(v + 8));
    if (c.overWater != 0 && under <= surface && fall > 0 && c.waterGuard == 0 && along >= $WATER.bounce.minSpeed && fall <= $WATER.bounce.maxSlope * along && upy >= $WATER.bounce.upright) {
      put(v + 4, max<f64>($WATER.bounce.rebound * fall, $WATER.bounce.minUp));
      put(v, f(v) * $WATER.bounce.keep); put(v + 8, f(v + 8) * $WATER.bounce.keep);
      const yaw = dot3(av, upx, upy, upz), calm = $WATER.bounce.calm;
      put(av, (f(av) - upx * yaw) * calm + upx * yaw); put(av + 4, (f(av + 4) - upy * yaw) * calm + upy * yaw); put(av + 8, (f(av + 8) - upz * yaw) * calm + upz * yaw);
      c.waterGuard = $WATER.bounce.guard;
      c.skim = $WATER.bounce.contact;
    }
    if (c.skim > 0) { if (under > surface + $WATER.bounce.touch) c.skim = 0; else { c.skim--; if (steer != 0) turnCar(rb, 0, 1, 0, steer * $WATER.bounce.steer * 0.001); } }
    c.overWater = under > surface ? 1 : 0;
  } else { c.overWater = 1; c.skim = 0; }
  if (water) {
    const w = D(water + ZT) == 26 ? 0 : 1, k = min<f64>(1, max<f64>(0, (D(water + ZTOP) - (y - $WATER.under)) / $w(w, depth)));
    if (k > 0) {
      const sp = size3(v);
      if (sp > 0.01) { const d = min<f64>(sp, k * ($w(w, lin) * sp + $w(w, quad) * sp * sp) * 0.001) / sp; sub(v, f(v) * d); sub(v + 4, f(v + 4) * d); sub(v + 8, f(v + 8) * d); }
      if (gas && c.hasLast != 0 && contacts > 0) { const gain = fwd - (c.lastVx * fx + c.lastVy * fy + c.lastVz * fz); if (gain > 0 && gain < 0.05) sub3(v, fx, fy, fz, gain * $w(w, engine) * k); }
      if ($w(w, lift) != 0) put(v + 4, f(v + 4) * (1 - $w(w, sink) * k * 0.001) + $w(w, lift) * k * 0.001);
      if ($w(w, right) != 0 && upy < 0.95) { const ax = -upz, az = upx; let n = sqrt<f64>(ax * ax + az * az); if (n == 0) n = 1; const t = $w(w, right) * k * 0.001; add(av, (ax / n) * t); add(av + 8, (az / n) * t); }
    }
  }

  c.magK = 0;
  if (mags && nearest(MAGNETS, x, y, z, 0, 0, 0, upx, upy, upz)) {
    const k = 1 - smooth((sqrt<f64>(nd) - $MAGNET.full) / ($MAGNET.reach - $MAGNET.full)), a = $G * k * 0.001, m1 = n0, m2 = n1, m3 = n2;
    c.magK = k;
    sub(v, m1 * a * $MAGNET.pull); add(v + 4, a - m2 * a * $MAGNET.pull); sub(v + 8, m3 * a * $MAGNET.pull);
    const hold = $MAGNET.hold * k * (contacts == 0 ? 1 : contacts < 4 ? 0.25 : 0);
    if (hold > 0) {
      const ax = upy * m3 - upz * m2, ay = upz * m1 - upx * m3, az = upx * m2 - upy * m1, sn = len3(ax, ay, az), g: f64 = sn > 1e-6 ? (atan2(sn, upx * m1 + upy * m2 + upz * m3) * $MAGNET.level) / sn : 0, sp = f(av) * m1 + f(av + 4) * m2 + f(av + 8) * m3;
      add(av, (ax * g - (f(av) - m1 * sp)) * hold); add(av + 4, (ay * g - (f(av + 4) - m2 * sp)) * hold); add(av + 8, (az * g - (f(av + 8) - m3 * sp)) * hold);
    }
  }

  if (c.reactorLeft > 0) {
    c.reactorLeft--;
    const r = <i32>c.reactor - 1, dir = $r(r, dir), fade = min<f64>(1, c.reactorLeft / $r(r, fade)), aired: f64 = contacts == 0 ? smooth((c.air - $REACTOR_AIR.from) / ($REACTOR_AIR.full - $REACTOR_AIR.from)) * fade : 0;
    if (gas) {
      if (dir > 0) add(v + 4, $r(r, lift) * aired * 0.001);
      else {
        const k = $r(r, press) * fade * 0.001;
        if (contacts > 0 && gl > 0) { sub(v, (gx / gl) * k); sub(v + 4, (gy / gl) * k); sub(v + 8, (gz / gl) * k); } else sub(v + 4, k);
      }
      if (aired > 0) add3(v, fx, fy, fz, ($r(r, level) == 2 ? $REACTOR_AIR.thrust.1 : $REACTOR_AIR.thrust.0) * aired * 0.001);
      if (dir > 0 && $REACTOR_AIR.nose != 0 && aired > 0) {
        const drop = f(av + 8) * fx - f(av) * fz;
        if (drop < 0) sub3(av, lx, ly, lz, dot3(av, lx, ly, lz) * $REACTOR_AIR.nose * aired);
      }
    }
    if (contacts == 0 && c.air > $AIR.after) { const yaw = dot3(av, upx, upy, upz); add3(av, upx, upy, upz, (steer * $REACTOR_AIR.yaw - yaw) * $REACTOR_AIR.pull * fade); }
  }

  bounce(c, v, av, moved, contacts, x, y, z, upx, upy, upz);
  c.justReset = 0;
  if (c.noGripLeft > 0) c.noGripLeft--;
  if (c.boostLeft > 0) { c.boostLeft--; const b = <i32>c.boost - 1; add3(v, fx, fy, fz, $b(b, accel) * 2 * (c.boostLeft / $b(b, frames)) * 0.001); }
  if (plate && contacts > 0) add3(v, fx, fy, fz, $b(plate - 1, push) * 0.001);
  c.hasLast = 1; c.lastX = x; c.lastY = y; c.lastZ = z; c.lastVx = f(v); c.lastVy = f(v + 4); c.lastVz = f(v + 8);
  c.hasYaw = 1; c.yawWas = dot3(av, upx, upy, upz);
}
// Bobsleigh ice holds the car to it, and carries it round its walls.
function bobsleigh(c: Rec, v: i32, wh: i32, ice: i32, nn: i32, steer: f64, fx: f64, fy: f64, fz: f64, lx: f64, ly: f64, lz: f64): void {
  const N = W, P = W + PTS;
  let nx: f64 = 0, ny: f64 = 0, nz: f64 = 0;
  for (let i = N; i < N + nn; i += 24) { nx += D(i); ny += D(i + 8); nz += D(i + 16); }
  const nl = len3(nx, ny, nz), nq: f64 = nl != 0 ? nl : 1;
  sub3(v, nx, ny, nz, ($i(ice, stick) * 0.001) / nq);
  const ax = nx / nq, ay = ny / nq, az = nz / nq, follow = $i(ice, follow), from = $i(ice, from);
  if (follow != 0 && nl > 0 && ay < 0.9) {
    const hh = atan2(ax, az);
    if (c.hasWall != 0) { const dh = hh - c.wallH; c.wallRate += (abs<f64>(atan2(sin(dh), cos(dh))) * 1000 - c.wallRate) * 0.05; }
    c.hasWall = 1; c.wallH = hh;
  } else { c.hasWall = 0; c.wallRate *= 0.995; }
  if (!(follow != 0 && nl > 0 && ay < from)) return;
  let wx = -ax * ay, wy = 1 - ay * ay, wz = -az * ay;
  const wl = len3(wx, wy, wz);
  wx /= wl; wy /= wl; wz /= wl;
  const up = dot3(v, wx, wy, wz);
  if (!(up > 0)) return;
  let near = 1 - ay / from, h = 0;
  for (let i = 24; i < nn; i += 24) if (D(P + i + 8) > D(P + h + 8)) h = i;
  const ox = -D(N + h), oz = -D(N + h + 16), ol = sqrt<f64>(ox * ox + oz * oz), py = D(P + h + 8);
  const top: f64 = ol > 0.05 ? iceTop(D(P + h) + (ox / ol) * $ICE_TOP.reach, py - $ICE_TOP.below, D(P + h + 16) + (oz / ol) * $ICE_TOP.reach, ox / ol, oz / ol) : NaN, hasTop = top == top;
  if (hasTop) near = min<f64>(near, 1 - (top - py - $ICE_TOP.hold) / $ICE_TOP.band);
  const aims = $i(ice, aim) != 0, aim = (asin(max<f64>(-1, min<f64>(1, fx * wx + fy * wy + fz * wz))) * 180) / PI + (aims && steer * (lx * wx + ly * wy + lz * wz) > 0.5 ? $i(ice, aimSteer) : 0);
  const aimGo: f64 = aims ? smooth((aim - $i(ice, aim.0)) / ($i(ice, aim.1) - $i(ice, aim.0))) : 0, hub = max<f64>(max<f64>(max<f64>(f(wh + 144), f(wh + 428)), f(wh + 712)), f(wh + 996));
  const lipGo: f64 = $i(ice, lip) != 0 && hasTop ? smooth((hub - top - $i(ice, lip.0)) / ($i(ice, lip.1) - $i(ice, lip.0))) : 0, letGo = 1 - (1 - aimGo) * (1 - lipGo), before = size3(v);
  const cap = $i(ice, followMax?1e9) + $i(ice, followCurve) * sqrt<f64>(f(v) * f(v) + f(v + 8) * f(v + 8)) * c.wallRate, d: f64 = near > 0 ? min<f64>(up * min<f64>(1, follow * 0.001 * near * near), cap * 0.001 * near * near) * (1 - letGo) : 0;
  sub3(v, wx, wy, wz, d);
  const now = size3(v);
  if (now > 1e-6) mul3(v, before / now);
}
// A hit on plastic throws the car back.
function bounce(c: Rec, v: i32, w: i32, moved: f64, contacts: f64, x: f64, y: f64, z: f64, ux: f64, uy: f64, uz: f64): void {
  const vx = f(v), vy = f(v + 4), vz = f(v + 8);
  if (c.bounceWait > 0) c.bounceWait--;
  if (c.chainLeft > 0) c.chainLeft = contacts >= 3 ? 0 : c.chainLeft - 1;
  if (c.steady > 0) { c.steady--; mul3(w, $BOUNCE.calm); }
  if (!(c.hasLast != 0 && c.justReset == 0 && moved < 5)) return;
  const dx = vx - c.lastVx, dy = vy - c.lastVy, dz = vz - c.lastVz, d = len3(dx, dy, dz), had = c.hasHit != 0;
  if (d > $BOUNCE.hit && (!had || c.hitFrames < $BOUNCE.window)) {
    if (!had) { c.hasHit = 1; c.hitSx = dx; c.hitSy = dy; c.hitSz = dz; c.hitVx = c.lastVx; c.hitVy = c.lastVy; c.hitVz = c.lastVz; c.hitFrames = 1; c.hitQuiet = 0; }
    else { c.hitSx += dx; c.hitSy += dy; c.hitSz += dz; c.hitFrames++; c.hitQuiet = 0; }
    if (c.bounceWait == 0 && wallOf(c, x, y, z, ux, uy, uz)) mul3(w, $BOUNCE.grip);
  } else if (had && d <= $BOUNCE.hit && c.hitQuiet < $BOUNCE.gap && c.hitFrames < $BOUNCE.window) { c.hitSx += dx; c.hitSy += dy; c.hitSz += dz; c.hitQuiet++; }
  else if (had) {
    c.hasHit = 0;
    if (!(c.bounceWait == 0 && wallOf(c, x, y, z, ux, uy, uz))) return;
    const ax = n0, ay = n1, az = n2, into = -(c.hitVx * ax + c.hitVy * ay + c.hitVz * az), stopped = c.hitSx * ax + c.hitSy * ay + c.hitSz * az;
    if (!(into > $BOUNCE.minInto && stopped > $BOUNCE.share * into)) return;
    c.chainLevel = c.chainLeft > 0 ? c.chainLevel * $BOUNCE.fade : 1;
    c.chainLeft = $BOUNCE.chain;
    const out = (into * $BOUNCE.restitution + $BOUNCE.pop) * c.chainLevel;
    put(v, c.hitVx + ax * (into + out)); put(v + 4, c.hitVy + ay * (into + out)); put(v + 8, c.hitVz + az * (into + out));
    put(w, 0); put(w + 4, 0); put(w + 8, 0);
    c.steady = $BOUNCE.steady;
    c.bounceWait = $BOUNCE.cooldown;
  }
}
function wallOf(c: Rec, x: f64, y: f64, z: f64, ux: f64, uy: f64, uz: f64): bool {
  const m = len3(c.hitSx, c.hitSy, c.hitSz);
  if (m < 1e-6 || !walls) return false;
  return nearest(NEARBY, x, y, z, c.hitSx / m, c.hitSy / m, c.hitSz / m, ux, uy, uz);
}

// One 1 ms tick of the car, as carref.ts computes it. Needs @workgroup_size(32) or less, and `slot` set to
// the local invocation index before load_car. Lines ending in //fx are for Better Editor tracks only (fx.wgsl), those in
// //plain for the others.

struct Params {
  cars: u32,
  ticks: u32,        // ticks to run in this dispatch
  first_tick: u32,   // ticks already run
  key_stride: u32,   // bytes of keys per car; 0: keys holds one u32 per car, held for the whole dispatch
  sample_every: u32,
  out_stride: u32,   // u32s per car in out_data
  gate_count: u32,
  flags: u32,        // 1: ground plane y = 0, 2: known grid present
  known_min: vec4f,  // xyz, cell size
  known_dim: vec4u,
  car_base: u32,     // first car of this dispatch
  pad0: u32,
  pad1: u32,
  pad2: u32,
}
struct Gate { center: vec4f, ax: vec4f, ay: vec4f, az: vec4f } // axes: xyz + half size in w

@group(0) @binding(0) var<storage, read> nodes: array<vec4f>;
@group(0) @binding(1) var<storage, read> tris: array<vec4f>;   // v0 + part, v1 - v0 + order, v2 - v0
@group(0) @binding(2) var<storage, read> origins: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> cars: array<f32>;
@group(0) @binding(4) var<uniform> P: Params;
@group(0) @binding(5) var<storage, read> keys: array<u32>;
@group(0) @binding(6) var<storage, read_write> out_data: array<u32>;
@group(0) @binding(7) var<uniform> gates: array<Gate, 64>;
@group(0) @binding(8) var<uniform> known: array<vec4u, 2048>;

const STATE: u32 = STATE_VALUEu;
const DT: f32 = 0.001;
const INV_MASS: f32 = 0.0025;
const INV_INERTIA = vec3f(0.0019647402, 0.0017376974, 0.0084287655);
const GRAVITY_DV: f32 = -0.00982;
const DAMP: f32 = DAMP_VALUE;
const DAMP_AIR_BRAKE: f32 = DAMP_AIR_BRAKE_VALUE;
const REST: f32 = 0.12;
const RADIUS: f32 = 0.331;
const RAY_LEN: f32 = 0.451;
const WHEEL = array<vec3f, 4>(
  vec3f(0.627909, 0.27, 1.3478), vec3f(-0.627909, 0.27, 1.3478),
  vec3f(0.720832, 0.27, -1.52686), vec3f(-0.720832, 0.27, -1.52686));
const HULL_N: u32 = 12u;
const HULL = array<vec3f, 12>(
  vec3f(-0.75323707, 0.5672532, -1.857268), vec3f(-0.16806357, 0.97836757, -0.5776124),
  vec3f(0.75323695, 0.5672532, -1.857268), vec3f(0.16806339, 0.97836757, -0.5776124),
  vec3f(0.75323725, 0.49174345, 1.5797449), vec3f(-0.75323707, 0.49174345, 1.5797429),
  vec3f(-0.75323707, 0.25400198, 1.5797429), vec3f(-0.75323707, 0.25400198, -1.857268),
  vec3f(-5.9604645e-8, 0.25400198, -1.9763006), vec3f(0.75323695, 0.25400198, -1.857268),
  vec3f(0.75323695, 0.25400198, 1.5797429), vec3f(-1.1920929e-7, 0.25400135, 1.6698905));
const HULL_MID = vec3f(1e-7, 0.61618449, -0.15320534);
const HULL_HALF = vec3f(0.81323718, 0.42218304, 1.88309534);
const HULL_MARGIN: f32 = 0.02;
const MESH_MARGIN: f32 = 0.01;
const BREAKING: f32 = 0.054582749;
const REACH: f32 = 0.084582749;

const WHEEL_LIST: u32 = 15u;
const HULL_LIST: u32 = 64u;
const LISTS: u32 = 128u;           // per car: 4 x (count, 15 triangles), then hits of the hull box
const GROUP: u32 = 32u;
const GATHER_TIME: f32 = 0.016;    // seconds of travel the triangle lists are gathered for
const GATHER_SLACK: f32 = 0.06;
const STACK: u32 = 48u;

struct Car {
  pos: vec3f, steer: f32,
  quat: vec4f,
  vel: vec3f, speed: f32,
  ang: vec3f, air: f32,
  susp: vec4f,
  land: f32, wheels: u32, reset_held: u32, finished: u32,
  points: vec2u,                   // contact points of the two manifolds
  frame: f32,
  // Pose the triangle lists were gathered at, and the travel (in that frame) they cover.
  g_pos: vec3f, g_quat: vec4f, g_lo: vec3f, g_hi: vec3f, g_turn: f32,
  g_ready: bool, g_reach: f32, hull_near: u32, overflow: bool, touched: bool,
}
struct Hit { f: f32, n: vec3f }
struct HullHit { hit: bool, n: vec3f, b: vec3f, d: f32 }

var<workgroup> lists: array<u32, 4096>; // GROUP * LISTS
var<private> slot: u32 = 0u;
var<private> stack: array<u32, 48>;

fn quat_mat(q: vec4f) -> mat3x3f {
  let s = q.xyz * (2.0 / dot(q, q));
  let xx = q.x * s.x; let yy = q.y * s.y; let zz = q.z * s.z;
  let xy = q.x * s.y; let xz = q.x * s.z; let yz = q.y * s.z;
  let wx = q.w * s.x; let wy = q.w * s.y; let wz = q.w * s.z;
  return mat3x3f(vec3f(1.0 - (yy + zz), xy + wz, xz - wy), vec3f(xy - wz, 1.0 - (xx + zz), yz + wx), vec3f(xz + wy, yz - wx, 1.0 - (xx + yy)));
}

fn quat_step(q: vec4f, w: vec3f, dt: f32) -> vec4f {
  var a = length(w);
  a = min(a, 0.785398185 / dt);
  // Half angle per tick is small: a series beats the driver's sin and cos.
  let h = a * dt * 0.5;
  let h2 = h * h;
  let k = 0.5 * dt * (1.0 - h2 * (1.0 / 6.0 - h2 * (1.0 / 120.0 - h2 / 5040.0)));
  let c = 1.0 - h2 * (0.5 - h2 * (1.0 / 24.0 - h2 / 720.0));
  let v = w * k;
  return normalize(vec4f(q.xyz * c + v * q.w + cross(v, q.xyz), c * q.w - dot(v, q.xyz)));
}

fn small_sin(x: f32) -> f32 { let y = x * x; return x * (1.0 - y * (1.0 / 6.0 - y * (1.0 / 120.0 - y / 5040.0))); }
fn small_cos(x: f32) -> f32 { let y = x * x; return 1.0 - y * (0.5 - y * (1.0 / 24.0 - y * (1.0 / 720.0 - y / 40320.0))); }
fn atan01(x: f32) -> f32 {
  let a = abs(x);
  var z = a; var o = 0.0;
  if (a > 0.41421356) { z = (a - 1.0) / (a + 1.0); o = 0.78539816; }
  let y = z * z;
  let r = o + z + z * y * (-0.333329491539 + y * (0.199777106478 + y * (-0.138776856032 + y * 0.0805374449538)));
  return select(r, -r, x < 0.0);
}

fn bad(x: f32) -> bool { return (bitcast<u32>(x) & 0x7f800000u) == 0x7f800000u; }

fn load_car(id: u32) -> Car {
  let o = id * STATE;
  var c: Car;
  c.pos = vec3f(cars[o], cars[o + 1u], cars[o + 2u]); c.steer = cars[o + 3u];
  c.quat = vec4f(cars[o + 4u], cars[o + 5u], cars[o + 6u], cars[o + 7u]);
  c.vel = vec3f(cars[o + 8u], cars[o + 9u], cars[o + 10u]); c.speed = cars[o + 11u];
  c.ang = vec3f(cars[o + 12u], cars[o + 13u], cars[o + 14u]); c.air = cars[o + 15u];
  c.susp = vec4f(cars[o + 16u], cars[o + 17u], cars[o + 18u], cars[o + 19u]);
  c.land = cars[o + 20u]; c.wheels = u32(cars[o + 21u]); c.reset_held = u32(cars[o + 22u]); c.finished = u32(cars[o + 23u]);
  c.frame = cars[o + 32u];
  c.points = vec2u(u32(cars[o + 34u]), u32(cars[o + 36u]));
  c.g_ready = false; c.hull_near = 0u; c.overflow = false; c.touched = false;
  load_fx(o + 136u); //fx
  return c;
}

fn store_car(id: u32, c: Car) {
  let o = id * STATE;
  cars[o] = c.pos.x; cars[o + 1u] = c.pos.y; cars[o + 2u] = c.pos.z; cars[o + 3u] = c.steer;
  cars[o + 4u] = c.quat.x; cars[o + 5u] = c.quat.y; cars[o + 6u] = c.quat.z; cars[o + 7u] = c.quat.w;
  cars[o + 8u] = c.vel.x; cars[o + 9u] = c.vel.y; cars[o + 10u] = c.vel.z; cars[o + 11u] = c.speed;
  cars[o + 12u] = c.ang.x; cars[o + 13u] = c.ang.y; cars[o + 14u] = c.ang.z; cars[o + 15u] = c.air;
  cars[o + 16u] = c.susp.x; cars[o + 17u] = c.susp.y; cars[o + 18u] = c.susp.z; cars[o + 19u] = c.susp.w;
  cars[o + 20u] = c.land; cars[o + 21u] = f32(c.wheels); cars[o + 22u] = f32(c.reset_held); cars[o + 23u] = f32(c.finished);
  cars[o + 32u] = c.frame;
  cars[o + 34u] = f32(c.points.x); cars[o + 36u] = f32(c.points.y);
  store_fx(o + 136u); //fx
}

// ---- rays

// Far from the middle of the world one wrong bit in where a ray hits moves the wheel by centimetres, so these round as the
// processor does. alone: keeps the driver from joining a product with the sum it goes into (the flag is never set).
fn alone(v: vec3f) -> vec3f { return bitcast<vec3f>(bitcast<vec3u>(v) ^ vec3u(P.flags & 0x80000000u)); }
fn alone1(v: f32) -> f32 { return bitcast<f32>(bitcast<u32>(v) ^ (P.flags & 0x80000000u)); }
fn quotient(a: f32, b: f32) -> f32 {
  let q = a / b; let p = alone1(q * b);
  let qh = bitcast<f32>(bitcast<u32>(q) & 0xfffff000u); let bh = bitcast<f32>(bitcast<u32>(b) & 0xfffff000u);
  let ql = q - qh; let bl = b - bh;
  let e = ((qh * bh - p) + qh * bl + ql * bh) + ql * bl;
  return q + ((a - p) - e) / b;
}

// Bullet's triangle test along a + t * d; best is the nearest fraction so far. Returns the new one.
fn ray_tri(t: u32, a: vec3f, d: vec3f, best: ptr<function, f32>, n: ptr<function, vec3f>) {
  let r0 = tris[t * 3u]; let e1 = tris[t * 3u + 1u].xyz; let e2 = tris[t * 3u + 2u].xyz;
  let nn = cross(e1, e2);
  let g = origins[bitcast<u32>(r0.w)].xyz; let here = a - g;
  let s = here - r0.xyz;
  let plane = alone1(dot(r0.xyz, nn));
  let da = alone1(dot(nn, here)) - plane;
  let db = alone1(dot(nn, (a + d) - g)) - plane;
  if (da * db >= 0.0) { return; }
  let f = quotient(da, da - db);
  if (!(f < *best)) { return; }
  let tol = dot(nn, nn) * -0.0001;
  let p = s + d * f;
  let q1 = e1 - p; let q2 = e2 - p;
  if (dot(cross(q1, p), nn) < tol || dot(cross(q1, q2), nn) < tol || dot(cross(p, q2), nn) < tol) { return; }
  // The test lets a ray miss by a little, but the game's tree only hands over triangles whose box the ray meets.
  let inv = select(1.0 / d, vec3f(1e18), d == vec3f(0.0));
  let b0 = (min(vec3f(0.0), min(e1, e2)) - s) * inv; let b1 = (max(vec3f(0.0), max(e1, e2)) - s) * inv;
  let bn = min(b0, b1); let bf = max(b0, b1);
  if (max(bn.x, max(bn.y, bn.z)) > min(bf.x, min(bf.y, bf.z))) { return; }
  *best = f;
  *n = select(nn, -nn, da <= 0.0);
}

// Nearest hit from a to a + d: fraction (1 = none) and the unit normal facing a.
fn ray_cast(a: vec3f, d: vec3f) -> Hit {
  var best = 1.0; var n = vec3f(0.0);
  if ((P.flags & 1u) != 0u && a.y * (a.y + d.y) < 0.0) { best = a.y / -d.y; n = vec3f(0.0, select(-1.0, 1.0, a.y > 0.0), 0.0); }
  let inv = 1.0 / select(d, vec3f(1e-20), abs(d) < vec3f(1e-20));
  var sp = 1u; stack[0] = 0u;
  while (sp > 0u) {
    sp--;
    let k = stack[sp];
    let lo = nodes[k * 2u]; let hi = nodes[k * 2u + 1u];
    let t0 = (lo.xyz - a) * inv; let t1 = (hi.xyz - a) * inv;
    let tn = min(t0, t1); let tf = max(t0, t1);
    let near = max(max(tn.x, tn.y), max(tn.z, 0.0)); let far = min(min(tf.x, tf.y), min(tf.z, best));
    if (near > far) { continue; }
    let first = bitcast<u32>(lo.w); let count = bitcast<u32>(hi.w);
    if (count == 0u) {
      if (sp + 2u <= STACK) { stack[sp] = first; stack[sp + 1u] = first + 1u; sp += 2u; }
      continue;
    }
    for (var t = first; t < first + count; t++) { ray_tri(t, a, d, &best, &n); }
  }
  if (best < 1.0) { n = normalize(n); }
  return Hit(best, n);
}

fn wheel_ray(k: u32, a: vec3f, d: vec3f) -> Hit {
  let base = slot * LISTS + k * 16u;
  let count = lists[base];
  if (count > WHEEL_LIST) { return ray_cast(a, d); }
  var best = 1.0; var n = vec3f(0.0);
  if ((P.flags & 1u) != 0u && a.y * (a.y + d.y) < 0.0) { best = a.y / -d.y; n = vec3f(0.0, select(-1.0, 1.0, a.y > 0.0), 0.0); }
  for (var i = 1u; i <= count; i++) { ray_tri(lists[base + i], a, d, &best, &n); }
  if (best < 1.0) { n = normalize(n); }
  return Hit(best, n);
}

// Collects the triangles each wheel ray and the hull can meet during the next GATHER_TIME.
fn gather(c: ptr<function, Car>, R: mat3x3f) {
  let vl = transpose(R) * (*c).vel * GATHER_TIME;
  let turn = 0.03 + min(length((*c).ang) * 2.2 * GATHER_TIME, 0.4); // metres at the farthest corner, 2.2 m out
  let slack = GATHER_SLACK + turn; (*c).g_turn = turn;
  let lo = min(vl, vec3f(0.0)) - slack; let hi = max(vl, vec3f(0.0)) + slack;
  (*c).g_pos = (*c).pos; (*c).g_quat = (*c).quat; (*c).g_lo = min(vl, vec3f(0.0)) - GATHER_SLACK; (*c).g_hi = max(vl, vec3f(0.0)) + GATHER_SLACK; (*c).g_ready = true;
  let base = slot * LISTS;
  lists[base] = 0u; lists[base + 16u] = 0u; lists[base + 32u] = 0u; lists[base + 48u] = 0u;
  var hulls = 0u;
  // Everything the wheels and the hull sweep, in the car's frame.
  let low = -0.181; //plain
  (*c).g_reach = max(0.451, select(reach, reach + 0.25, reach > 0.452)); let low = 0.27 - (*c).g_reach; //fx
  let all_lo = vec3f(-0.84, low - 0.009, -2.05) + lo; let all_hi = vec3f(0.84, 1.07, 1.75) + hi;
  let mid = (all_lo + all_hi) * 0.5; let half = (all_hi - all_lo) * 0.5;
  let wm = (*c).pos + R * mid;
  let wh = abs(R[0]) * half.x + abs(R[1]) * half.y + abs(R[2]) * half.z;
  let blo = wm - wh; let bhi = wm + wh;
  let RT = transpose(R);
  var sp = 1u; stack[0] = 0u;
  while (sp > 0u) {
    sp--;
    let k = stack[sp];
    let nlo = nodes[k * 2u]; let nhi = nodes[k * 2u + 1u];
    if (any(nlo.xyz > bhi) || any(nhi.xyz < blo)) { continue; }
    let first = bitcast<u32>(nlo.w); let count = bitcast<u32>(nhi.w);
    if (count == 0u) {
      if (sp + 2u <= STACK) { stack[sp] = first; stack[sp + 1u] = first + 1u; sp += 2u; } else { (*c).overflow = true; }
      continue;
    }
    for (var t = first; t < first + count; t++) {
      let r0 = tris[t * 3u];
      let v0 = RT * ((r0.xyz + origins[bitcast<u32>(r0.w)].xyz) - (*c).pos);
      let e1 = RT * tris[t * 3u + 1u].xyz; let e2 = RT * tris[t * 3u + 2u].xyz;
      let tlo = min(v0, min(v0 + e1, v0 + e2)); let thi = max(v0, max(v0 + e1, v0 + e2));
      if (any(tlo > all_hi) || any(thi < all_lo)) { continue; }
      let nn = cross(e1, e2); let an = abs(nn);
      let pd = dot(nn, v0);
      for (var w = 0u; w < 4u; w++) {
        let p = WHEEL[w];
        let a = vec3f(p.x, low, p.z) + lo; let b = p + hi;
        if (any(tlo > b) || any(thi < a)) { continue; }
        let m = (a + b) * 0.5; let h = (b - a) * 0.5;
        if (abs(dot(nn, m) - pd) > dot(an, h)) { continue; }
        let at = base + w * 16u; let have = lists[at];
        if (have < WHEEL_LIST) { lists[at + have + 1u] = t; }
        lists[at] = have + 1u;
      }
      let a = HULL_MID - HULL_HALF - 0.055 + lo; let b = HULL_MID + HULL_HALF + 0.055 + hi;
      if (any(tlo > b) || any(thi < a)) { continue; }
      let m = (a + b) * 0.5; let h = (b - a) * 0.5;
      if (abs(dot(nn, m) - pd) > dot(an, h)) { continue; }
      if (hulls < HULL_LIST) {
        // In the game's order: of two triangles touching at one point the last sets the normal.
        let rank = bitcast<u32>(tris[t * 3u + 1u].w);
        var at = base + 64u + hulls;
        while (at > base + 64u && bitcast<u32>(tris[lists[at - 1u] * 3u + 1u].w) > rank) { lists[at] = lists[at - 1u]; at--; }
        lists[at] = t;
      }
      hulls++;
    }
  }
  (*c).hull_near = hulls;
}

fn gather_stale(c: ptr<function, Car>) -> bool {
  if (!(*c).g_ready) { return true; }
  if (reach > (*c).g_reach) { return true; } //fx
  let d = (*c).pos - (*c).g_pos;
  let q = (*c).g_quat;
  // d turned by the inverse of the gather pose.
  let t = cross(d, q.xyz) * 2.0;
  let l = d + t * q.w + cross(t, q.xyz);
  if (any(l > (*c).g_hi) || any(l < (*c).g_lo)) { return true; }
  // 1 - |cos| of half the angle turned since is angle^2 / 8.
  return (1.0 - abs(dot(q, (*c).quat))) * 8.0 * 4.84 > (*c).g_turn * (*c).g_turn;
}

// ---- chassis contacts. A contact is 12 floats in cars[]: local point, impulse; world point, friction impulse; normal, distance.

struct Closest { v: vec3f, a: vec3f, mask: u32 }

fn seg(w0: vec3f, w1: vec3f, a0: vec3f, a1: vec3f, m0: u32, m1: u32) -> Closest {
  let d = w1 - w0; let dd = dot(d, d);
  let t = select(0.0, clamp(-dot(w0, d) / dd, 0.0, 1.0), dd > 0.0);
  return Closest(w0 + d * t, a0 + (a1 - a0) * t, select(select(m0 | m1, m1, t >= 1.0), m0, t <= 0.0));
}
// Barycentrics through the normal: the usual products of dots lose thin triangles in f32.
fn tri3(a: vec3f, b: vec3f, c: vec3f, pa: vec3f, pb: vec3f, pc: vec3f, ma: u32, mb: u32, mc: u32) -> Closest {
  let ab = b - a; let ac = c - a;
  let d1 = -dot(ab, a); let d2 = -dot(ac, a);
  if (d1 <= 0.0 && d2 <= 0.0) { return Closest(a, pa, ma); }
  let d3 = -dot(ab, b); let d4 = -dot(ac, b);
  if (d3 >= 0.0 && d4 <= d3) { return Closest(b, pb, mb); }
  let n = cross(ab, ac);
  let vc = dot(n, cross(a, ab));
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return seg(a, b, pa, pb, ma, mb); }
  let d5 = -dot(ab, c); let d6 = -dot(ac, c);
  if (d6 >= 0.0 && d5 <= d6) { return Closest(c, pc, mc); }
  let vb = dot(n, cross(ac, a));
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return seg(a, c, pa, pc, ma, mc); }
  let va = dot(n, cross(b, c - b));
  if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) { return seg(b, c, pb, pc, mb, mc); }
  let f = 1.0 / (va + vb + vc); let v = vb * f; let w = vc * f;
  return Closest(n * (dot(n, a) / dot(n, n)), pa + (pb - pa) * v + (pc - pa) * w, ma | mb | mc);
}

// Closest points of the hull and a triangle, all relative to the car's position. d includes both margins.
fn hull_tri(R: mat3x3f, t0: vec3f, t1: vec3f, t2: vec3f) -> HullHit {
  var axis = vec3f(0.0, 1.0, 0.0); var sq = 1e18;
  var W: array<vec3f, 4>; var A: array<vec3f, 4>;
  var count = 0u; var overlap = false; var got = false;
  var cv = vec3f(0.0); var ca = vec3f(0.0);
  let RT = transpose(R);
  for (var it = 0u; it < 24u; it++) {
    let la = RT * axis;
    var bi = 0u; var bd = 1e30;
    for (var i = 0u; i < HULL_N; i++) { let e = dot(HULL[i], la); if (e < bd) { bd = e; bi = i; } }
    let a = R * HULL[bi];
    let e0 = dot(t0, axis); let e1 = dot(t1, axis); let e2 = dot(t2, axis);
    var b = t0; var be = e0;
    if (e1 > be) { b = t1; be = e1; }
    if (e2 > be) { b = t2; }
    let w = a - b; let delta = dot(axis, w);
    if (delta > 0.0 && delta * delta > sq * REACH * REACH) { return HullHit(false, vec3f(0.0), vec3f(0.0), 0.0); }
    var seen = false;
    for (var i = 0u; i < count; i++) { if (all(W[i] == w)) { seen = true; } }
    if (seen || sq - delta <= sq * 1e-6) { break; }
    W[count] = w; A[count] = a; count++;
    var c: Closest;
    if (count == 1u) { c = Closest(W[0], A[0], 1u); }
    else if (count == 2u) { c = seg(W[0], W[1], A[0], A[1], 1u, 2u); }
    else if (count == 3u) { c = tri3(W[0], W[1], W[2], A[0], A[1], A[2], 1u, 2u, 4u); }
    else {
      var bestq = 1e30; var inside = true;
      for (var f = 0u; f < 4u; f++) {
        var i = 0u; var j = 1u; var k = 2u; var o = 3u;
        if (f == 1u) { j = 2u; k = 3u; o = 1u; } else if (f == 2u) { j = 3u; k = 1u; o = 2u; } else if (f == 3u) { i = 1u; j = 3u; k = 2u; o = 0u; }
        let nn = cross(W[j] - W[i], W[k] - W[i]);
        let so = -dot(W[i], nn); let sd = dot(W[o] - W[i], nn);
        // Parallel edges make flat simplices, whose sides are rounding noise: under a millimetre thick, try every face.
        if (so * sd >= 0.0 && sd * sd > 1e-6 * dot(nn, nn)) { continue; }
        inside = false;
        let q = tri3(W[i], W[j], W[k], A[i], A[j], A[k], 1u << i, 1u << j, 1u << k);
        let l = dot(q.v, q.v);
        if (l < bestq) { bestq = l; c = q; }
      }
      if (inside) { overlap = true; break; }
    }
    var m = 0u;
    for (var i = 0u; i < count; i++) { if ((c.mask & (1u << i)) != 0u) { W[m] = W[i]; A[m] = A[i]; m++; } }
    count = m;
    let l = dot(c.v, c.v);
    cv = c.v; ca = c.a; got = true;
    if (l < 1e-6) { overlap = true; break; }
    let prev = sq;
    sq = l; axis = c.v;
    if (prev - sq <= 1.1920929e-7 * prev) { break; }
  }
  let margin = HULL_MARGIN + MESH_MARGIN;
  if (!overlap && got) {
    let d = length(cv); let n = cv / d;
    return HullHit(d <= REACH, n, ca - cv + n * MESH_MARGIN, d - margin);
  }
  // Cores overlap: see carref.ts.
  var depth = 1e30; var n = vec3f(0.0, 1.0, 0.0); var a = vec3f(0.0);
  let e0 = t1 - t0; let e1 = t2 - t1; let e2 = t0 - t2;
  for (var k = 0u; k < 13u; k++) {
    var c: vec3f;
    if (k == 0u) { c = cross(e0, e1); } else if (k < 4u) { c = R[k - 1u]; }
    else if (k < 7u) { c = cross(e0, R[k - 4u]); } else if (k < 10u) { c = cross(e1, R[k - 7u]); } else { c = cross(e2, R[k - 10u]); }
    let l = length(c);
    if (l < 1e-4) { continue; }
    let N = c / l; let ln = RT * N;
    let t = vec3f(dot(N, t0), dot(N, t1), dot(N, t2));
    var lo = 1e30; var hi = -1e30; var il = 0u; var ih = 0u;
    for (var i = 0u; i < HULL_N; i++) { let e = dot(HULL[i], ln); if (e < lo) { lo = e; il = i; } if (e > hi) { hi = e; ih = i; } }
    let up = max(t.x, max(t.y, t.z)) - lo; let down = hi - min(t.x, min(t.y, t.z));
    if (up < depth) { depth = up; n = N; a = HULL[il]; }
    if (down < depth) { depth = down; n = -N; a = HULL[ih]; }
  }
  return HullHit(true, n, R * a + n * (depth + MESH_MARGIN), -depth - margin);
}

fn vec_at(o: u32) -> vec3f { return vec3f(cars[o], cars[o + 1u], cars[o + 2u]); }
fn put_at(o: u32, v: vec3f) { cars[o] = v.x; cars[o + 1u] = v.y; cars[o + 2u] = v.z; }
fn quad_area(a: vec3f, b: vec3f, c: vec3f, d: vec3f) -> f32 { let x = cross(a - b, c - d); return dot(x, x); }

// h.b is relative to the car's position.
fn add_contact(c: ptr<function, Car>, id: u32, key: f32, h: HullHit, R: mat3x3f) {
  let o = id * STATE;
  var m = 1u;
  if ((*c).points.x > 0u && cars[o + 35u] == key) { m = 0u; }
  else if ((*c).points.y > 0u && cars[o + 37u] == key) { m = 1u; }
  else if ((*c).points.x == 0u) { m = 0u; }
  cars[o + 35u + m * 2u] = key;
  let local = transpose(R) * (h.b + h.n * h.d);
  let base = o + 40u + m * 48u;
  let n = (*c).points[m];
  var at = 99u; var near = BREAKING * BREAKING;
  for (var k = 0u; k < n; k++) { let e = vec_at(base + k * 12u) - local; let d = dot(e, e); if (d < near) { near = d; at = k; } }
  let fresh = at == 99u;
  if (fresh) {
    if (n < 4u) { at = n; (*c).points[m] = n + 1u; }
    else {
      var deepest = 9u; var dd = h.d;
      for (var k = 0u; k < 4u; k++) { let e = cars[base + k * 12u + 11u]; if (e < dd) { dd = e; deepest = k; } }
      let p0 = vec_at(base); let p1 = vec_at(base + 12u); let p2 = vec_at(base + 24u); let p3 = vec_at(base + 36u);
      let r = vec4f(select(quad_area(local, p1, p3, p2), 0.0, deepest == 0u), select(quad_area(local, p0, p3, p2), 0.0, deepest == 1u),
        select(quad_area(local, p0, p3, p1), 0.0, deepest == 2u), select(quad_area(local, p0, p2, p1), 0.0, deepest == 3u));
      at = 0u;
      if (r.y > r.x) { at = 1u; }
      if (r.z > r[at]) { at = 2u; }
      if (r.w > r[at]) { at = 3u; }
    }
  }
  let s = base + at * 12u;
  put_at(s, local); put_at(s + 4u, h.b + (*c).pos); put_at(s + 8u, h.n);
  cars[s + 11u] = h.d;
  if (fresh) { cars[s + 3u] = 0.0; cars[s + 7u] = 0.0; }
}

fn refresh_contacts(c: ptr<function, Car>, id: u32, R: mat3x3f) {
  for (var m = 0u; m < 2u; m++) {
    let base = id * STATE + 40u + m * 48u;
    var n = (*c).points[m];
    for (var k = n; k > 0u; k--) {
      let s = base + (k - 1u) * 12u;
      let nn = vec_at(s + 8u);
      let e = R * vec_at(s) + ((*c).pos - vec_at(s + 4u));
      let d = dot(e, nn); let t = e - nn * d;
      cars[s + 11u] = d;
      if (d > BREAKING || dot(t, t) > BREAKING * BREAKING) {
        n--;
        let last = base + n * 12u;
        for (var i = 0u; i < 12u; i++) { cars[s + i] = cars[last + i]; }
      }
    }
    (*c).points[m] = n;
  }
}

fn touch_tri(c: ptr<function, Car>, id: u32, R: mat3x3f, t: u32, lo: vec3f, hi: vec3f) {
  let r0 = tris[t * 3u]; let g = origins[bitcast<u32>(r0.w)];
  let v0 = (g.xyz - (*c).pos) + r0.xyz; let v1 = v0 + tris[t * 3u + 1u].xyz; let v2 = v0 + tris[t * 3u + 2u].xyz;
  if (any(min(v0, min(v1, v2)) > hi) || any(max(v0, max(v1, v2)) < lo)) { return; }
  let h = hull_tri(R, v0, v1, v2);
  if (h.hit && h.d <= BREAKING) { add_contact(c, id, g.w, h, R); }
}

fn collide(c: ptr<function, Car>, id: u32, R: mat3x3f) {
  let mid = R * HULL_MID;
  let half = abs(R[0]) * HULL_HALF.x + abs(R[1]) * HULL_HALF.y + abs(R[2]) * HULL_HALF.z + MESH_MARGIN;
  let lo = mid - half; let hi = mid + half;
  if ((*c).hull_near <= HULL_LIST) {
    for (var i = 0u; i < (*c).hull_near; i++) { touch_tri(c, id, R, lists[slot * LISTS + 64u + i], lo, hi); }
  } else {
    let a = (*c).pos + lo; let b = (*c).pos + hi;
    var sp = 1u; stack[0] = 0u;
    while (sp > 0u) {
      sp--;
      let k = stack[sp];
      let nlo = nodes[k * 2u]; let nhi = nodes[k * 2u + 1u];
      if (any(nlo.xyz > b) || any(nhi.xyz < a)) { continue; }
      let first = bitcast<u32>(nlo.w); let count = bitcast<u32>(nhi.w);
      if (count == 0u) { if (sp + 2u <= STACK) { stack[sp] = first; stack[sp + 1u] = first + 1u; sp += 2u; } continue; }
      for (var t = first; t < first + count; t++) { touch_tri(c, id, R, t, lo, hi); }
    }
  }
  if ((P.flags & 1u) != 0u && (*c).pos.y + lo.y < BREAKING) {
    let ly = vec3f(R[0].y, R[1].y, R[2].y);
    var b = 0u; var e = 1e30;
    for (var i = 0u; i < HULL_N; i++) { let x = dot(HULL[i], ly); if (x < e) { e = x; b = i; } }
    let d = e + (*c).pos.y - HULL_MARGIN;
    if (d < BREAKING) {
      let a = R * HULL[b];
      add_contact(c, id, 0.0, HullHit(true, vec3f(0.0, 1.0, 0.0), vec3f(a.x, -(*c).pos.y, a.z), d), R);
    }
  }
  refresh_contacts(c, id, R);
}

struct Row { o: u32, n: vec3f, rn: vec3f, i_n: vec3f, jn: f32, rhs: f32, pen: f32, ln: f32, pn: f32, t: vec3f, rt: vec3f, i_t: vec3f, jt: f32, r0: f32, lt: f32 }

// Bullet's sequential impulses for the car alone (the track is fixed). Also moves the car out of deep overlaps.
fn solve_contacts(c: ptr<function, Car>, id: u32, R: mat3x3f, I: mat3x3f) {
  var rows: array<Row, 8>;
  var count = 0u;
  let ext = (*c).vel; let w = (*c).ang;
  var dv = vec3f(0.0); var dw = vec3f(0.0); var deep = false;
  for (var m = 0u; m < 2u; m++) {
    for (var k = 0u; k < (*c).points[m]; k++) {
      let o = id * STATE + 40u + m * 48u + k * 12u;
      // The game's manifolds have a processing threshold of 0: points still apart are kept but not solved.
      let d = cars[o + 11u];
      if (d > 0.0) { continue; }
      let r = R * vec_at(o); let n = vec_at(o + 8u);
      var q: Row;
      q.o = o; q.n = n; q.rn = cross(r, n); q.i_n = I * q.rn; q.jn = 1.0 / (INV_MASS + dot(q.rn, q.i_n));
      q.ln = cars[o + 3u] * 0.85; q.pn = 0.0;
      let vel = ext + dv - cross(r, w + dw);
      dv += n * (q.ln * INV_MASS); dw += q.i_n * q.ln;
      let split = d <= -0.04;
      let e = -(dot(n, ext) + dot(q.rn, w)); let pe = -d * select(0.2, 0.8, split) / DT;
      q.rhs = select(e + pe, e, split) * q.jn; q.pen = select(0.0, pe * q.jn, split);
      deep = deep || split;
      var t = vel - n * dot(vel, n); let tt = dot(t, t);
      if (tt > 1.1920929e-7) { t = t * inverseSqrt(tt); }
      else if (abs(n.z) > 0.70710678) { t = normalize(vec3f(0.0, -n.z, n.y)); } else { t = normalize(vec3f(-n.y, n.x, 0.0)); }
      q.t = t; q.rt = cross(r, t); q.i_t = I * q.rt; q.jt = 1.0 / (INV_MASS + dot(q.rt, q.i_t));
      q.lt = cars[o + 7u] * 0.85; q.r0 = -(dot(t, ext) + dot(q.rt, w)) * q.jt;
      dv += t * (q.lt * INV_MASS); dw += q.i_t * q.lt;
      rows[count] = q; count++;
    }
  }
  if (deep) {
    var pv = vec3f(0.0); var pw = vec3f(0.0);
    for (var i = 0u; i < 10u; i++) { for (var j = 0u; j < count; j++) {
      if (rows[j].pen == 0.0) { continue; }
      let x = max(0.0, rows[j].pn + rows[j].pen - (dot(rows[j].n, pv) + dot(rows[j].rn, pw)) * rows[j].jn); let k = x - rows[j].pn;
      rows[j].pn = x; pv += rows[j].n * (k * INV_MASS); pw += rows[j].i_n * k;
    } }
    (*c).pos += pv * DT;
    (*c).quat = quat_step((*c).quat, pw * 0.1, DT);
  }
  for (var i = 0u; i < 10u; i++) {
    for (var j = 0u; j < count; j++) {
      let x = max(0.0, rows[j].ln + rows[j].rhs - (dot(rows[j].n, dv) + dot(rows[j].rn, dw)) * rows[j].jn); let k = x - rows[j].ln;
      rows[j].ln = x; dv += rows[j].n * (k * INV_MASS); dw += rows[j].i_n * k;
    }
    for (var j = 0u; j < count; j++) {
      let lim = rows[j].ln;
      if (!(lim > 0.0)) { continue; }
      let x = clamp(rows[j].lt + rows[j].r0 - (dot(rows[j].t, dv) + dot(rows[j].rt, dw)) * rows[j].jt, -lim, lim); let k = x - rows[j].lt;
      rows[j].lt = x; dv += rows[j].t * (k * INV_MASS); dw += rows[j].i_t * k;
    }
  }
  for (var j = 0u; j < count; j++) { cars[rows[j].o + 3u] = rows[j].ln; cars[rows[j].o + 7u] = rows[j].lt; }
  (*c).vel = ext + dv; (*c).ang = w + dw;
}

// ---- the tick

fn inv_inertia(R: mat3x3f) -> mat3x3f {
  let a = R[0] * INV_INERTIA.x; let b = R[1] * INV_INERTIA.y; let d = R[2] * INV_INERTIA.z;
  return mat3x3f(a * R[0].x + b * R[1].x + d * R[2].x, a * R[0].y + b * R[1].y + d * R[2].y, a * R[0].z + b * R[1].z + d * R[2].z);
}

fn step_car(c: ptr<function, Car>, id: u32, pressed: u32) {
  var k = select(pressed, 0u, (*c).finished != 0u); //plain
  var k = select(fx_controls(pressed), 0u, (*c).finished != 0u); //fx
  fx_suspension(*c); //fx
  var R = quat_mat((*c).quat);
  (*c).frame += 1.0;
  if (fx_held()) { return; } //fx
  var v = (*c).vel; var w = (*c).ang;
  v -= R[1] * (abs(dot(v, R[2])) * 0.05 * INV_MASS);

  let up = (k & 1u) != 0u; let left = (k & 2u) != 0u; let down = (k & 4u) != 0u; let right = (k & 8u) != 0u;
  let on_ground = (*c).wheels != 0u;
  let speed = (*c).speed;
  let spin = select(DAMP, DAMP_AIR_BRAKE, !on_ground && down);
  var cut = true;
  if (!on_ground) {
    (*c).air += DT;
    if ((*c).air > 0.2) { (*c).air = 0.2; (*c).land = 0.2; } else { cut = (*c).land != 0.0; }
  } else {
    (*c).air = 0.0;
    (*c).land = max(0.0, (*c).land - DT);
    cut = (*c).land != 0.0;
  }
  var engine = select(0.0, 4000.0, up && !cut);
  var brake = 0.0;
  if (down) {
    if (on_ground && speed <= 1.0) { engine = clamp((speed / 100.0 + 1.0) * -2000.0, -2000.0, 0.0); } else { brake = 10.0; }
  }

  let lx = dot(v, R[0]); let lz = dot(v, R[2]); //plain
  let was = quat_mat(X.quat_was); let lx = dot(v, was[0]); let lz = dot(v, was[2]); //fx
  var assist = 0.0;
  if (((*c).wheels & 3u) != 0u) {
    let grip = clamp(speed / 30.0, 0.0, 1.0);
    var angle = 0.0;
    if (lz > 0.0 && abs(lx) < lz) { angle = atan01(lx / lz); } else if (lx != 0.0 || lz != 0.0) { angle = -(1.57079633 + atan2(-lz, -lx)); }
    assist = clamp(grip * angle, -0.410258055, 0.410258055);
  }
  var st = (*c).steer;
  if (left && !right) { st = min(1.0, st + 0.01); } else if (right && !left) { st = max(-1.0, st - 0.01); }
  else if (st > 0.0) { st = max(0.0, st - 0.01); } else if (st < 0.0) { st = min(0.0, st + 0.01); }
  (*c).steer = st;
  let sp = max(46.0, abs(speed));
  // sp ^ 1.55, with the driver's log and exp only on the last 0.05.
  let input = 155.0 / (sp * sqrt(sp) * exp2(0.05 * log2(sp))) * st;
  var steer = assist + input;
  if (assist < 0.0 && input < 0.0) { steer = min(assist, input); } else if (assist > 0.0 && input > 0.0) { steer = max(assist, input); }
  let stiff = select(vec4f(50.0), vec4f(200.0), (*c).susp < vec4f(-0.2));

  var blind = false; // see carref.ts
  if ((k & 16u) != 0u) {
    let o = id * STATE;
    if ((*c).reset_held == 0u && cars[o + 31u] != 0.0) {
      let to = vec_at(o + 24u); let cell = floor((*c).pos / 20.0) * 20.0;
      blind = any(to < cell - 3.0) || any(to > cell + 23.0);
      (*c).pos = to;
      (*c).quat = vec4f(cars[o + 27u], cars[o + 28u], cars[o + 29u], cars[o + 30u]);
      R = quat_mat((*c).quat);
      v = vec3f(0.0); w = vec3f(0.0); steer = 0.0;
    }
    (*c).reset_held = 1u;
  } else { (*c).reset_held = 0u; }

  v *= DAMP; w *= spin;

  if (gather_stale(c)) { (*c).vel = v; gather(c, R); }
  (*c).vel = vec3f(v.x, v.y + GRAVITY_DV, v.z); (*c).ang = w;
  if (blind) { (*c).hull_near = 0u; (*c).g_ready = false; }
  if ((*c).hull_near != 0u || any((*c).points != vec2u(0u)) || (*c).pos.y < 2.2) {
    collide(c, id, R);
    if (any((*c).points != vec2u(0u))) {
      (*c).touched = true;
      solve_contacts(c, id, R, inv_inertia(R));
    }
  }
  v = (*c).vel; w = (*c).ang;
  (*c).pos += v * DT;
  (*c).quat = quat_step((*c).quat, w, DT);
  R = quat_mat((*c).quat);
  let I = inv_inertia(R);
  let pos = (*c).pos;

  let kmh = length(v) * 3.6;
  (*c).speed = select(kmh, -kmh, dot(R[2], v) < 0.0);

  let sn = small_sin(steer); let cs = small_cos(steer);
  let dir = -R[1];
  var N: array<vec3f, 4>; var r: array<vec3f, 4>; var force = vec4f(0.0); var bits = 0u;
  for (var i = 0u; i < 4u; i++) {
    let hard = pos + R * WHEEL[i];
    let rest = REST; let damp = vec2f(200.0, 1.35); //plain
    let rest = w_rest[i]; let damp = vec2f(w_press[i], w_relax[i]); //fx
    let ray = dir * (rest + RADIUS);
    let h = wheel_ray(i, hard, (hard + ray) - hard);
    if (blind || h.f >= 1.0) { (*c).susp[i] = rest; continue; }
    bits |= 1u << i;
    let len = h.f * (rest + RADIUS) - RADIUS;
    (*c).susp[i] = len;
    N[i] = h.n; r[i] = (alone(hard * (1.0 - h.f)) + alone((hard + ray) * h.f)) - pos;
    let nd = dot(h.n, dir);
    var rel = 0.0; var inv = 10.0;
    if (nd < -0.1) { inv = -1.0 / nd; rel = inv * dot(h.n, v + cross(w, r[i])); }
    force[i] = min(1e6, max(0.0, (stiff[i] * (rest - len) * inv - select(damp.y, damp.x, rel < 0.0) * rel) * 400.0));
  }
  (*c).wheels = bits;
  skid = vec4f(1.0); //fx
  if (bits != 0u) {
    for (var i = 0u; i < 4u; i++) {
      if ((bits & (1u << i)) == 0u) { continue; }
      let j = N[i] * (force[i] * DT);
      v += j * INV_MASS; w += I * cross(r[i], j);
    }
    let lift = 0.5; //plain
    let lift = 1.0 - w_roll; //fx
    var side: array<vec3f, 4>; var fwd: array<vec3f, 4>; var fi = vec4f(0.0); var si = vec4f(0.0);
    for (var i = 0u; i < 4u; i++) {
      if ((bits & (1u << i)) == 0u) { continue; }
      var axle = -R[0];
      if (i < 2u) { axle = R[2] * sn - R[0] * cs; }
      let s = normalize(axle - N[i] * dot(axle, N[i])); let f = normalize(cross(N[i], s));
      side[i] = s; fwd[i] = f;
      let vel = v + cross(w, r[i]);
      let rs = cross(r[i], s);
      var a = -0.2 * dot(s, vel) / (INV_MASS + dot(rs, I * rs));
      var b = 0.0;
      if (i >= 2u && engine != 0.0) { b = DT * engine; }
      else if (brake != 0.0) { let rf = cross(r[i], f); b = clamp(-dot(f, vel) / (INV_MASS + dot(rf, I * rf)), -brake, brake); }
      let most = DT * force[i] * 3.0; //plain
      let most = DT * force[i] * 3.0 * X.grip[i]; //fx
      let sum = b * b * 0.25 + a * a;
      if (sum > most * most) { skid[i] = most * inverseSqrt(sum); } //fx
      if (sum > most * most && a != 0.0) { let q = most * inverseSqrt(sum); a *= q; b *= q; }
      si[i] = a; fi[i] = b;
    }
    for (var i = 0u; i < 4u; i++) {
      if ((bits & (1u << i)) == 0u) { continue; }
      let jf = fwd[i] * fi[i]; let js = side[i] * si[i];
      v += (jf + js) * INV_MASS;
      w += I * (cross(r[i], jf) + cross(r[i] - R[1] * (dot(R[1], r[i]) * lift), js));
    }
  }
  (*c).vel = v; (*c).ang = w;
  hit_n = N; hit_r = r; hit_f = force; drive_f = max(engine, 0.0); wheel_turn = steer; //fx
  fx_step(c, R); //fx
}

// ---- what a rollout reports

// The game's detection box against an oriented box (axes with half sizes in w).
fn in_gate(c: Car, g: Gate) -> bool {
  let R = quat_mat(c.quat);
  let d = g.center.xyz - (c.pos + R * vec3f(0.0, 0.48, -0.15));
  let ha = vec3f(0.89, 0.22, 1.8); let hb = vec3f(g.ax.w, g.ay.w, g.az.w);
  if (dot(d, d) > (length(ha) + length(hb)) * (length(ha) + length(hb))) { return false; }
  let G = mat3x3f(g.ax.xyz, g.ay.xyz, g.az.xyz);
  let M = transpose(R) * G; // columns: gate axes in the car's frame
  let t = transpose(R) * d;
  let A = mat3x3f(abs(M[0]) + 1.1920929e-7, abs(M[1]) + 1.1920929e-7, abs(M[2]) + 1.1920929e-7);
  if (any(abs(t) > ha + A * hb)) { return false; }
  let u = transpose(M) * t;
  if (any(abs(u) > hb + transpose(A) * ha)) { return false; }
  for (var j = 0u; j < 3u; j++) {
    let j1 = (j + 1u) % 3u; let j2 = (j + 2u) % 3u;
    for (var i = 0u; i < 3u; i++) {
      let i1 = (i + 1u) % 3u; let i2 = (i + 2u) % 3u;
      let ra = ha[i1] * A[j][i2] + ha[i2] * A[j][i1]; let rb = hb[j1] * A[j2][i] + hb[j2] * A[j1][i];
      if (abs(t[i2] * M[j][i1] - t[i1] * M[j][i2]) > ra + rb) { return false; }
    }
  }
  return true;
}

fn outside_known(p: vec3f) -> bool {
  if ((P.flags & 2u) == 0u) { return p.y < -20.0; }
  let q = (p - P.known_min.xyz) / P.known_min.w;
  if (any(q < vec3f(0.0)) || any(q >= vec3f(P.known_dim.xyz))) { return true; }
  let u = vec3u(q);
  let i = u.x + P.known_dim.x * (u.y + P.known_dim.y * u.z);
  return (known[i >> 7u][(i >> 5u) & 3u] & (1u << (i & 31u))) == 0u;
}

// out_data per car: 0 flags, 1 tick of the first chassis contact, 2 ticks run, 3 contact ticks, then the tick each
// gate was entered (ticks count from 1, 0 = never), then samples of 8 floats: position, speed, quaternion.
const FLAG_TOUCHED: u32 = 1u;
const FLAG_LEFT_WORLD: u32 = 2u;
const FLAG_NON_FINITE: u32 = 4u;
const FLAG_OVERFLOW: u32 = 8u;

@compute @workgroup_size(32)
fn run(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) li: u32) {
  slot = li;
  let id = gid.x + P.car_base;
  if (id >= P.cars) { return; }
  let o = id * P.out_stride;
  var flags = 0u;
  if (P.out_stride > 0u) { flags = out_data[o]; }
  if ((flags & FLAG_NON_FINITE) != 0u) { return; }
  var c = load_car(id);
  var touching = 0u; var first_touch = 0u;
  for (var i = 0u; i < P.ticks; i++) {
    let tick = P.first_tick + i;
    var k = 0u;
    if (P.key_stride == 0u) { k = keys[id]; }
    else { let b = id * P.key_stride + tick; k = (keys[b >> 2u] >> ((b & 3u) * 8u)) & 255u; }
    step_car(&c, id, k);
    if (c.touched) { c.touched = false; touching++; if (first_touch == 0u) { first_touch = tick + 1u; } }
    if (bad(c.pos.x + c.pos.y + c.pos.z + c.vel.x + c.vel.y + c.vel.z + c.ang.x + c.ang.y + c.ang.z + c.quat.x)) { flags |= FLAG_NON_FINITE; break; }
    if ((i & 15u) == 0u && outside_known(c.pos)) { flags |= FLAG_LEFT_WORLD; }
    if (P.out_stride > 0u) {
      for (var g = 0u; g < P.gate_count; g++) { if (out_data[o + 4u + g] == 0u && in_gate(c, gates[g])) { out_data[o + 4u + g] = tick + 1u; } }
      if (P.sample_every > 0u && (tick + 1u) % P.sample_every == 0u) {
        let s = o + 4u + P.gate_count + ((tick + 1u) / P.sample_every - 1u) * 8u;
        out_data[s] = bitcast<u32>(c.pos.x); out_data[s + 1u] = bitcast<u32>(c.pos.y); out_data[s + 2u] = bitcast<u32>(c.pos.z); out_data[s + 3u] = bitcast<u32>(c.speed);
        out_data[s + 4u] = bitcast<u32>(c.quat.x); out_data[s + 5u] = bitcast<u32>(c.quat.y); out_data[s + 6u] = bitcast<u32>(c.quat.z); out_data[s + 7u] = bitcast<u32>(c.quat.w);
      }
    }
  }
  if (P.out_stride > 0u) {
    if (touching > 0u) { flags |= FLAG_TOUCHED; if (out_data[o + 1u] == 0u) { out_data[o + 1u] = first_touch; } }
    if (c.overflow) { flags |= FLAG_OVERFLOW; }
    out_data[o] = flags;
    out_data[o + 2u] += P.ticks;
    out_data[o + 3u] += touching;
  }
  store_car(id, c);
}

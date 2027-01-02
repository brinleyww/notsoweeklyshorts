/* Not So Weekly Shorts. Built from tas-studio/ - edit the source, not this file. */
(()=>{function Ie(r){let e=r|0,t=-1640531527,s=608135816,n=1,a=()=>{let i=(e+t|0)+n|0;return n=n+1|0,e=t^t>>>9,t=s+(s<<3)|0,s=(s<<21|s>>>11)+i|0,(i>>>0)/4294967296};for(let i=0;i<12;i++)a();return a}var Ye=()=>({c:new Float64Array(3),u:new Float64Array([1,0,0,0,1,0,0,0,1]),h:new Float64Array(3),r:0});var wt=.89,vt=.22,_t=1.8,Jr=Math.sqrt(wt*wt+vt*vt+_t*_t);var Qr=new Float64Array(9),Zr=new Float64Array(9),es=new Float64Array(3);var ts=new Float64Array(3),rs=new Float64Array(3);var ss=Ye();var kt=`// Better Editor's physics (tm_runtime.js: fxControls, suspension, fxSkip, fxStep), which runs around every tick on its
// tracks. fx.ts fills in the $ names: numbers of whichever version of it the track runs on, read from K.

@group(0) @binding(9) var<storage, read> W: array<u32>;      // surfaces, effect zones and checkpoints by place
@group(0) @binding(10) var<uniform> K: array<vec4f, 512>;

var<private> X: Fx;
var<private> ctl: u32 = 0u;
var<private> gas: bool = false;
// What the tick's wheels did, for fx_step.
var<private> hit_n: array<vec3f, 4>;
var<private> hit_r: array<vec3f, 4>;
var<private> hit_f: vec4f;
var<private> skid: vec4f;
var<private> drive_f: f32;
var<private> wheel_turn: f32;
var<private> w_rest = vec4f(0.12);
var<private> w_press = vec4f(200.0);
var<private> w_relax = vec4f(1.35);
var<private> w_roll: f32 = 0.5;
var<private> reach: f32 = 0.451;

const PI: f32 = 3.14159265;
const C_UP: u32 = 1u; const C_LEFT: u32 = 2u; const C_DOWN: u32 = 4u; const C_RIGHT: u32 = 8u; const C_RESET: u32 = 16u;
const ROAD: i32 = -1;
const T_ROAD: u32 = 9u; const T_AIR: u32 = 10u; const T_WATER: u32 = 11u;
const ICE_NOGRIP: u32 = 9u; const ICE_SLICK: u32 = 10u; const NO_ICE: u32 = 99u;
const KIND_SURFACE: u32 = 1u; const KIND_WALL: u32 = 2u; const KIND_TOP: u32 = 3u; const KIND_MAGNET: u32 = 4u; const KIND_ZONE: u32 = 5u;

fn kf(i: u32) -> f32 { return K[i >> 2u][i & 3u]; }
fn wf(i: u32) -> f32 { return bitcast<f32>(W[i]); }
fn wv(i: u32) -> vec3f { return vec3f(wf(i), wf(i + 1u), wf(i + 2u)); }
fn smooth1(x: f32) -> f32 { let y = clamp(x, 0.0, 1.0); return y * y * (3.0 - 2.0 * y); }
// The game's Math has a sine that is a table of whole degrees with straight lines between: a small turn by it costs a
// little speed. Its other functions are true ones, but the driver's are only good to a few decimals.
fn sine_of(degrees: i32) -> f32 {
  var k = degrees % 360; if (k < 0) { k += 360; }
  let down = k >= 180; if (down) { k -= 180; }
  if (k > 90) { k = 180 - k; }
  let a = f32(select(90 - k, k, k <= 45)) * (PI / 180.0);
  let y = select(small_cos(a), small_sin(a), k <= 45);
  return select(y, -y, down);
}
fn sine_at(degrees: f32, more: i32) -> f32 {
  let i = floor(degrees); let y = sine_of(i32(i) + more);
  return y + (sine_of(i32(i) + more + 1) - y) * (degrees - i);
}
fn sine(x: f32) -> f32 { return sine_at(x * (180.0 / PI), 0); }
fn cosine(x: f32) -> f32 { return sine_at(x * (180.0 / PI), 90); }
fn heading(y: f32, x: f32) -> f32 { // atan2
  let a = abs(y); let b = abs(x);
  if (a == 0.0 && b == 0.0) { return 0.0; }
  var t = 0.0;
  if (a <= b) { t = atan01(a / b); } else { t = PI * 0.5 - atan01(b / a); }
  if (x < 0.0) { t = PI - t; }
  return select(t, -t, y < 0.0);
}
fn sgn(x: f32) -> f32 { return select(select(0.0, -1.0, x < 0.0), 1.0, x > 0.0); }
fn lerp_table(which: u32, x: f32) -> f32 {
  let at = u32(kf($tables + which * 2u)); let n = u32(kf($tables + which * 2u + 1u));
  for (var i = 1u; i < n; i++) {
    let x1 = kf(at + i * 2u);
    if (x < x1) { let x0 = kf(at + i * 2u - 2u); let y0 = kf(at + i * 2u - 1u); return y0 + (kf(at + i * 2u + 1u) - y0) * max(0.0, x - x0) / (x1 - x0); }
  }
  return kf(at + n * 2u - 1u);
}

// The list kept for a cell: where it starts in W and how long it is. Word 0: slots - 1, and the slots start at word 16.
fn cell(kind: u32, x: i32, y: i32, z: i32) -> vec2u {
  let a = (u32(x) & 0xffffu) | (u32(z) << 16u); let b = (u32(y) & 0xffffu) | (kind << 16u);
  var h = ((a * 2654435761u) ^ (b * 2246822519u)); h = (h ^ (h >> 15u)) & W[0];
  for (var i = 0u; i < 64u; i++) {
    let o = 16u + h * 4u;
    if (W[o + 1u] == 0u) { return vec2u(0u); }
    if (W[o] == a && W[o + 1u] == b) { return vec2u(W[o + 2u], W[o + 3u]); }
    h = (h + 1u) & W[0];
  }
  return vec2u(0u);
}

fn near_tri(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec3f {
  let ab = b - a; let ac = c - a; let ap = p - a;
  let d1 = dot(ab, ap); let d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) { return a; }
  let bp = p - b; let d3 = dot(ab, bp); let d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) { return b; }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return a + ab * (d1 / (d1 - d3)); }
  let cp = p - c; let d5 = dot(ab, cp); let d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) { return c; }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return a + ac * (d2 / (d2 - d6)); }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) { return b + (c - b) * ((d4 - d3) / (d4 - d3 + d5 - d6)); }
  let den = 1.0 / (va + vb + vc);
  return a + ab * (vb * den) + ac * (vc * den);
}

// The surface just under the wheel's contact p, whose normal is n; ROAD where Better Editor has none. A cell's record: entries, flags
// (1: several parts share the cell, 2: a stock one among them), then per entry its surface + 1, boxes (where, how many),
// triangles (where, how many).
// Places are kept as a cell and a spot in it: some tracks are so far out that small steps are lost in the whole number.
fn surface_at(p: vec3f, n: vec3f) -> i32 {
  let c = floor(p / 5.0); var lp = p - c * 5.0; let under = lp - n * 0.1; let over = floor(under / 5.0);
  let g = vec3i(c + over); let lq = under - over * 5.0; lp -= over * 5.0; let l = cell(KIND_SURFACE, g.x, g.y, g.z);
  if (l.y == 0u) { return ROAD; }
  let count = min(l.y, 48u); let flags = W[l.x];
  var gaps: array<f32, 48>; var near = 1e30;
  if ((flags & 1u) != 0u) {
    let t = $OVER.touch?0.02;
    for (var i = 0u; i < count; i++) {
      let e = l.x + 1u + i * 5u; var best = 1e30;
      let from3 = W[e + 3u]; let to = from3 + W[e + 4u] * 9u;
      for (var k = from3; k < to; k += 9u) {
        let a = wv(k); let b = wv(k + 3u); let c = wv(k + 6u);
        if (any(lp < min(a, min(b, c)) - t) || any(lp > max(a, max(b, c)) + t)) { continue; }
        best = min(best, distance(lp, near_tri(lp, a, b, c)));
      }
      gaps[i] = select(1e30, best, best <= t); near = min(near, gaps[i]);
    }
    if (near > 1e29 && (flags & 2u) != 0u) { return ROAD; }
  }
  let every = near > 1e29; let most = near + $OVER.tie?0.002;
  for (var i = 0u; i < count; i++) {
    let e = l.x + 1u + i * 5u;
    if (W[e + 2u] == 0u || !(every || gaps[i] <= most)) { continue; }
    let o = W[e + 1u]; let d = lq - wv(o);
    let local = vec3f(dot(wv(o + 3u), d), dot(wv(o + 6u), d), dot(wv(o + 9u), d));
    for (var k = 0u; k < W[e + 2u]; k++) {
      let b = o + 12u + k * 7u;
      if (all(local >= wv(b)) && all(local <= wv(b + 3u))) { return i32(W[b + 6u]); }
    }
  }
  for (var i = 0u; i < count; i++) { let u = W[l.x + 1u + i * 5u]; if (u != 0u && (every || gaps[i] <= most)) { return i32(u) - 1; } }
  return ROAD;
}

// The nearest plastic face a hit pushed the car away from. w: 1 when there is one.
fn plastic_normal(p: vec3f, dir: vec3f, up: vec3f) -> vec4f {
  let g = vec3i(floor(p / 5.0)); var best = vec4f(0.0); var near = 3.5 * 3.5;
  for (var i = 0; i < 27; i++) {
    let l = cell(KIND_WALL, g.x + i / 9 - 1, g.y + (i / 3) % 3 - 1, g.z + i % 3 - 1);
    for (var k = l.x; k < l.x + l.y; k++) {
      let t = W[k]; let a = wv(t); let b = wv(t + 3u); let c = wv(t + 6u);
      let e = p - near_tri(p, a, b, c); let d = dot(e, e);
      if (d >= near) { continue; }
      var n = cross(b - a, c - a); let s = length(n);
      if (s < 1e-9) { continue; }
      n = n / s; if (dot(n, e) < 0.0) { n = -n; }
      if (dot(n, dir) < 0.3 || dot(n, up) > 0.5) { continue; }
      best = vec4f(n, 1.0); near = d;
    }
  }
  return best;
}
// The nearest magnet face: its normal, and how far it is (1e9: none).
fn magnet_near(p: vec3f, up: vec3f) -> vec4f {
  let g = vec3i(floor(p / 5.0)); var best = vec4f(0.0, 0.0, 0.0, 1e9); var near = $MAGNET.reach * $MAGNET.reach;
  for (var i = 0; i < 27; i++) {
    let l = cell(KIND_MAGNET, g.x + i / 9 - 1, g.y + (i / 3) % 3 - 1, g.z + i % 3 - 1);
    for (var k = l.x; k < l.x + l.y; k++) {
      let t = W[k]; let a = wv(t); let b = wv(t + 3u); let c = wv(t + 6u);
      let e = p - near_tri(p, a, b, c); let d = dot(e, e);
      if (d >= near) { continue; }
      var n = cross(b - a, c - a); let s = length(n);
      if (s < 1e-9) { continue; }
      n = n / s; if (dot(n, e) < 0.0) { n = -n; }
      if (dot(n, up) < $MAGNET.facing) { continue; }
      best = vec4f(n, sqrt(d)); near = d;
    }
  }
  return best;
}
// The top of the bobsleigh wall over a spot, for a wall facing o. 1e9: none.
fn ice_top(p: vec3f, o: vec2f) -> f32 {
  let l = cell(KIND_TOP, i32(floor(p.x / 5.0)), 0, i32(floor(p.z / 5.0))); var best = 1e9;
  for (var k = l.x; k < l.x + l.y; k++) {
    let t = W[k]; let v = wv(t); let a = wv(t + 3u) - v; let b = wv(t + 6u) - v; let q = p.xz - v.xz;
    let det = a.x * b.z - a.z * b.x;
    if (abs(det) < 1e-9) { continue; }
    let u = (q.x * b.z - q.y * b.x) / det; let w = (a.x * q.y - a.z * q.x) / det;
    if (u < 0.0 || w < 0.0 || u + w > 1.0) { continue; }
    let h = v.y + u * a.y + w * b.y;
    if (h < p.y || h >= best) { continue; }
    let n = vec2f(a.y * b.z - a.z * b.y, a.x * b.y - a.y * b.x);
    if (abs(dot(n, o)) > $ICE_TOP.lean * length(vec3f(n.x, det, n.y))) { continue; }
    best = h;
  }
  return best;
}

// Two boxes: the car's (axes R) and another (axes G). edges: also the axes across their edges.
fn boxes_meet(d: vec3f, R: mat3x3f, ha: vec3f, G: mat3x3f, hb: vec3f, edges: bool) -> bool {
  let M = transpose(R) * G; let t = transpose(R) * d;
  let A = mat3x3f(abs(M[0]), abs(M[1]), abs(M[2]));
  if (any(abs(t) > ha + A * hb)) { return false; }
  if (any(abs(transpose(M) * t) > hb + transpose(A) * ha)) { return false; }
  if (!edges) { return true; }
  for (var j = 0u; j < 3u; j++) {
    let j1 = (j + 1u) % 3u; let j2 = (j + 2u) % 3u;
    for (var i = 0u; i < 3u; i++) {
      let i1 = (i + 1u) % 3u; let i2 = (i + 2u) % 3u;
      if (1.0 - M[j][i] * M[j][i] < 1e-10) { continue; }
      let ra = ha[i1] * A[j][i2] + ha[i2] * A[j][i1]; let rb = hb[j1] * A[j2][i] + hb[j2] * A[j1][i];
      if (abs(t[i2] * M[j][i1] - t[i1] * M[j][i2]) > ra + rb) { return false; }
    }
  }
  return true;
}
const UNIT = mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
fn axes(o: u32) -> mat3x3f { return mat3x3f(wv(o), wv(o + 3u), wv(o + 6u)); }

// A zone: 52 words, see zoneWords in fx.ts.
fn zone_touch(z: u32, p: vec3f, R: mat3x3f, deck: bool) -> bool {
  let c = R * $3FX_BOX.c; let h = $3FX_BOX.h;
  let o = z + select(2u, 40u, deck); let lo = wv(o) - p; let hi = wv(o + 3u) - p;
  let r = abs(R[0]) * h.x + abs(R[1]) * h.y + abs(R[2]) * h.z;
  if (any(c + r < lo) || any(c - r > hi)) { return false; }
  if ((W[z + 1u] & 2u) != 0u) { return boxes_meet((wv(z + select(22u, 37u, deck)) - p) - c, R, h, axes(z + 25u), wv(z + select(34u, 46u, deck)), true); }
  return boxes_meet((lo + hi) * 0.5 - c, R, h, UNIT, (hi - lo) * 0.5, false);
}
fn zone_has(z: u32, p: vec3f, flat_: bool) -> bool {
  let lo = wv(z + 2u); let hi = wv(z + 5u);
  if (p.x < lo.x || p.x > hi.x || p.z < lo.z || p.z > hi.z || (!flat_ && (p.y < lo.y || p.y > hi.y))) { return false; }
  if ((W[z + 1u] & 2u) == 0u) { return true; }
  let d = p - wv(z + 22u); let h = wv(z + 34u);
  for (var k = 0u; k < 3u; k++) { let a = wv(z + 25u + k * 3u); if ((!flat_ || abs(a.y) < 0.5) && abs(dot(d, a)) > h[k]) { return false; } }
  return true;
}

fn spin_about(v: vec3f, u: vec3f, a: f32) -> vec3f {
  let c = cosine(a); let s = sine(a);
  return v * c + cross(u, v) * s + u * (dot(u, v) * (1.0 - c));
}
fn turn_body(c: ptr<function, Car>, u: vec3f, a: f32) {
  (*c).ang = spin_about((*c).ang, u, a);
  let s = small_sin(a * 0.5); let w = small_cos(a * 0.5); let q = (*c).quat;
  (*c).quat = normalize(vec4f(q.xyz * w + u * (s * q.w) + cross(u, q.xyz) * s, w * q.w - s * dot(u, q.xyz)));
}

// ---- tyres

fn row_of(f: i32) -> u32 { return select(select(u32(f), T_ROAD, f < 0), T_ROAD, f == 8); }
fn tyre_step(i: u32, row: u32, f: i32, heat: f32) {
  let hot = 1.0 + $TYRES.HEAT * heat; var wet = X.wet[i]; var ice = X.ice[i]; var mud = X.mud[i];
  let ices = f >= 0 && ((u32($v(X.vehicle, ices)) >> u32(f)) & 1u) != 0u;
  if ($t(row, soak) > 0.0) { wet = min(1.0, wet + $t(row, soak) * DT); }
  if ($t(row, freeze) > 0.0 && wet > 0.0) { let k = wet * $t(row, freeze) * DT; wet -= k; if (ices) { ice = min(1.0, ice + k * $TYRES.iceGain); } }
  if ($t(row, ice) > 0.0 && ices) { ice = min(1.0, ice + $t(row, ice) * DT); }
  if (wet > 0.0) { wet = max(0.0, wet - min($t(row, dryMax), $t(row, dry) * hot) * DT); }
  if (ice > 0.0) { ice = max(0.0, ice - $t(row, thaw) * hot * DT); }
  if (mud < $t(row, mudCap)) { mud = min($t(row, mudCap), mud + $t(row, mud) * DT); }
  if (wet > 0.0) { mud = min(1.0, mud + $t(row, wetMud) * wet * DT); }
  if (mud > 0.0) { mud = max(0.0, mud - $t(row, wear) * hot * $v(X.vehicle, shed) * DT); }
  X.wet[i] = wet; X.ice[i] = ice; X.mud[i] = mud;
}
fn tyre_factor(i: u32, row: u32) -> f32 {
  let wet = X.wet[i]; let ice = X.ice[i]; let mud = X.mud[i];
  if (wet == 0.0 && ice == 0.0 && mud == 0.0) { return 1.0; }
  var a = 1.0 - $t(row, wetLoss) * wet;
  if (i >= 2u && $t(row, wetLossRear) >= 0.0) { a = 1.0 - $t(row, wetLossRear) * pow(wet, $t(row, wetCurveRear)); }
  let b = 1.0 - $t(row, iceLoss) * ice; let m = 1.0 - $t(row, mudLoss) * mud;
  return max(a * b * m, $TYRES.KEEP * min(a, min(b, m)));
}

// ---- before the tick

fn fx_clear() {
  X.boost = 0.0; X.boost_left = 0.0; X.reactor = 0.0; X.reactor_left = 0.0; X.slow = 0.0;
  X.no_engine = 0.0; X.no_brake = 0.0; X.no_steer = 0.0; X.cruise = 0.0; X.fragile = 0.0; X.no_grip = 0.0;
}

// The keys as the effects leave them.
fn fx_controls(keys_in: u32) -> u32 {
  var r = keys_in & 15u; var reset = (keys_in & C_RESET) != 0u;
  if (X.pulse != 0.0) { reset = true; X.pulse = 0.0; }
  if (reset) {
    fx_clear();
    X.bug = 0.0; X.catch_ramp = 0.0; X.grip_ramp = 0.0; X.kick_left = 0.0; X.no_brake_left = 0.0; X.ice_spin = 0.0;
    X.want = 0.0; X.neo = 0.0; X.just_reset = 1.0;
  }
  if (X.no_engine != 0.0) { r &= ~C_UP; }
  if (X.no_brake != 0.0) { r &= ~C_DOWN; }
  let s = select(0.0, 1.0, (keys_in & C_LEFT) != 0u) - select(0.0, 1.0, (keys_in & C_RIGHT) != 0u); let down = (keys_in & C_DOWN) != 0u;
  X.ctl_frames += 1.0;
  if (s != 0.0 && s == X.steer_was) { X.steer_held += 1.0; }
  else if (s != 0.0) {
    if (X.steer_was == 0.0 && X.neo_armed != 0.0 && X.steer_gap >= $KICK.neo.gap.0 && X.steer_gap <= $KICK.neo.gap.1) { X.neo_at = X.ctl_frames; X.neo_side = s; }
    if (X.steer_was != 0.0) { X.neo_armed = 0.0; }
    X.steer_held = 1.0;
  } else {
    if (X.steer_was != 0.0) { X.neo_armed = select(0.0, 1.0, X.steer_held >= $KICK.neo.held); X.steer_gap = 0.0; }
    X.steer_gap = min(1e6, X.steer_gap + 1.0);
    X.steer_held = 0.0;
  }
  X.steer_was = s;
  if (down && X.down_raw == 0.0) { X.brake_at = X.ctl_frames; X.tap_side = s; }
  if (X.neo_at >= 0.0 && X.ctl_frames - X.neo_at > $KICK.neo.brake) { X.neo_at = -1.0; }
  if (X.neo_at >= 0.0 && s == X.neo_side && abs(X.brake_at - X.neo_at) <= $KICK.neo.brake && (down || X.ctl_frames == X.brake_at) && X.can_neo != 0.0) {
    X.want = 1.0; X.want_side = s; X.neo_at = -1.0; X.neo_armed = 0.0; X.tap_side = 0.0; X.no_brake_left = $KICK.neo.noBrake;
  } else if (!down && X.down_raw != 0.0 && X.tap_side != 0.0 && s == X.tap_side && X.ctl_frames - X.brake_at <= $KICK.s4d.tap && X.can_tap != 0.0) { X.want = 2.0; X.want_side = s; }
  X.down_raw = select(0.0, 1.0, down);
  if (X.no_brake_left > 0.0) { X.no_brake_left -= 1.0; r &= ~C_DOWN; }
  if (X.no_steer != 0.0) { r &= ~(C_LEFT | C_RIGHT); }
  if (X.cruise != 0.0) { r = (r | C_UP) & ~C_DOWN; }
  ctl = r; gas = (r & (C_UP | C_DOWN)) == C_UP;
  return r | select(0u, C_RESET, reset);
}

fn fx_suspension(c: Car) {
  let V = X.vehicle;
  w_rest = vec4f(REST); w_press = vec4f(200.0); w_relax = vec4f(1.35); w_roll = 0.5;
  if ($v(V, soft) != 0.0) {
    let rest = REST + $v(V, rest); w_roll = 0.5 * $v(V, roll);
    for (var i = 0u; i < 4u; i++) {
      let L = c.susp[i]; let on = (c.wheels & (1u << i)) != 0u;
      let past = select(0.0, max(0.0, $v(V, stop) - L), on); let bd = select(0.0, $v(V, bumpDamp), past > 0.0);
      w_rest[i] = select(rest, rest - (1.0 - $v(V, stiff)) * (rest - L) + $v(V, bump) * past, on && L < rest);
      w_press[i] = 200.0 * max($v(V, dampIn), bd); w_relax[i] = 1.35 * max($v(V, damp), bd);
    }
  }
  reach = max(w_rest.x, max(w_rest.y, max(w_rest.z, w_rest.w))) + RADIUS;
}

// Whether the car stands still this tick: slow motion drives every other one.
fn fx_held() -> bool {
  if (X.slow == 0.0 || X.has_state == 0.0) { return false; }
  X.slow_tick = 1.0 - X.slow_tick;
  return X.slow_tick != 0.0;
}

// ---- after the tick

fn engine_keep(on: ptr<function, array<f32, 9>>, spd: f32, loose: f32, contacts: f32) -> f32 {
  let V = X.vehicle; var keep = 1.0;
  for (var u = 0u; u < 9u; u++) { if ((*on)[u] > 0.0 && $s(u, engine) != 0.0) { keep -= $s(u, engine) * (*on)[u] / 4.0 / kf($vAt(V, grip0) + u + 1u); } }
  for (var i = 0u; i < 3u; i++) {
    if (spd < kf($vAt(V, until0) + i * 2u)) {
      let k = kf($vAt(V, until0) + i * 2u + 1u); let L = $v(V, loose);
      keep *= select(k, k + (L - k) * loose / max(1.0, contacts), L != 0.0 && loose > 0.0);
      break;
    }
  }
  return keep;
}
fn slippery(i: u32, f: i32, row: u32, slide: f32) -> f32 {
  var k = 0.0;
  if (f >= 0) { if ($s(u32(f), icy) != 0.0) { k = $SLIDE_DRIVE.ice; } else if ($s(u32(f), loose) != 0.0) { k = $SLIDE_DRIVE.loose * slide; } }
  if (X.wet[i] > 0.0 && $t(row, slick) != 0.0) { k = max(k, pow(X.wet[i], $t(row, wetCurveRear)) * $SLIDE_DRIVE.wet); }
  if (X.ice[i] > 0.0) { k = max(k, X.ice[i] * $SLIDE_DRIVE.iced); }
  return k;
}
fn slick_held(slip: f32, cap: f32) -> f32 {
  let x = sgn(slip) * max(0.0, abs(slip) - cap);
  return $i(ICE_SLICK, selfMax) * tanh($i(ICE_SLICK, self) * x / $i(ICE_SLICK, selfMax));
}
fn start_kick(c: ptr<function, Car>, side: f32, deg: f32, frames: f32, rear: f32, spd: f32) {
  X.kick_left = frames; X.kick_frames = frames; X.kick_rear = rear; X.kick_side = side; X.kick_deg = deg;
  if (X.tap_v > spd && spd > 1.0 && X.ctl_frames - X.tap_at < 400.0) { (*c).vel *= min(X.tap_v / spd, 1.25); }
}
fn turn_toward(c: ptr<function, Car>, g: vec3f, slip: f32, deg: f32, side: f32) {
  let want = -side * deg * PI / 180.0;
  turn_body(c, g, clamp((slip - want) * $KICK.gain, -$KICK.step, $KICK.step));
}
fn window(x: f32, a: f32, b: f32, c: f32, d: f32) -> f32 { return smooth1((x - a) / (b - a)) * (1.0 - smooth1((x - c) / (d - c))); }

// The zones the car is in. Returns the word a bumper or plate it meets is at.
struct Zoned { water: u32, kick: u32, plate: f32 }
fn fx_enter(z: u32, c: ptr<function, Car>, out: ptr<function, Zoned>) {
  let kind = W[z]; let p = (*c).pos;
  if (kind <= 4u) {
    let t = select(kind, 1u + u32((*c).frame) % 3u, kind == 4u);
    if ((W[z + 1u] & 1u) != 0u) { (*out).plate = max((*out).plate, kf($turbo + t * 3u + 2u)); return; }
    X.boost = f32(t); X.boost_left = kf($turbo + t * 3u + 1u);
  } else if (kind <= 10u) {
    let two = kind == 7u || kind == 8u || kind == 10u; let arrow = select(1.0, -1.0, kind == 6u || kind == 8u);
    let a = wv(z + 12u) * -arrow; var d = p - X.last_p;
    if (X.has_last == 0.0 || abs(d.x) + abs(d.y) + abs(d.z) >= 5.0) { d = vec3f(0.0); }
    let s = length(d); var along = dot(d, a);
    if (!(s > 1e-6 && abs(along) >= $REACTOR_PICK.band?0.2 * s)) { along = dot(quat_mat((*c).quat)[2], a); }
    X.reactor = select(1.0, 3.0, two) + select(1.0, 0.0, along >= 0.0);
    X.reactor_left = kf($reactor + u32(X.reactor) * 4u);
  }
  switch (kind) {
    case 11u: { X.slow = 1.0; }
    case 12u: { fx_clear(); }
    case 13u: { X.wet = vec4f(0.0); X.ice = vec4f(0.0); X.mud = vec4f(0.0); X.no_grip = 0.0; }
    case 14u: { X.no_grip = $NOGRIP.frames; }
    case 15u: { X.no_engine = 1.0; }
    case 16u: { X.no_brake = 1.0; }
    case 17u: { X.no_steer = 1.0; }
    case 18u: { X.cruise = 1.0; }
    case 19u: { X.fragile = 1.0; }
    case 20u, 21u: { (*out).kick = z; }
    case 22u, 23u, 24u, 25u: {
      let v = select(kind - 21u, 0u, kind == 25u);
      if (X.vehicle != f32(v)) { X.wet = vec4f(0.0); X.ice = vec4f(0.0); X.mud = vec4f(0.0); }
      X.vehicle = f32(v);
    }
    default: {}
  }
}
fn deck_touch(z: u32, c: ptr<function, Car>, R: mat3x3f) -> bool {
  if ((W[z + 1u] & 4u) == 0u) { return true; }
  let up = wv(z + 18u); let base = wv(z + 37u);
  for (var i = 0u; i < 4u; i++) { if (((*c).wheels & (1u << i)) != 0u && abs(dot((*c).pos - base + hit_r[i], up)) <= wf(z + 21u) * 0.5 + 0.5) { return true; } }
  return dot(R[1], up) < 0.5 && zone_touch(z, (*c).pos, R, true);
}
fn fx_zones(c: ptr<function, Car>, R: mat3x3f) -> Zoned {
  var out = Zoned(0u, 0u, 0.0); let p = (*c).pos; let base = W[2];
  for (var s = 0u; s < 8u; s++) {
    if (X.inside[s] == 0.0) { continue; }
    let z = base + (u32(X.inside[s]) - 1u) * 52u;
    var hit = false;
    if (W[z] >= 26u) { hit = zone_has(z, p, false); } else { hit = zone_touch(z, p, R, false); }
    if (!hit) { X.inside[s] = 0.0; X.holds[s] = 0.0; }
  }
  let l = cell(KIND_ZONE, i32(floor(p.x / 20.0)), i32(floor(p.y / 20.0)), i32(floor(p.z / 20.0)));
  for (var k = l.x; k < l.x + l.y; k++) {
    let id = W[k]; let z = base + id * 52u; let wet = W[z] >= 26u;
    var slot_at = 9u; var spare = 9u;
    for (var s = 0u; s < 8u; s++) { if (X.inside[s] == f32(id + 1u)) { slot_at = s; } else if (X.inside[s] == 0.0) { spare = s; } }
    if (wet && p.y >= wf(z + 3u) - 1.0 && p.y <= wf(z + 8u) + 3.0 && zone_has(z, p, true)) { out.water = z; }
    if (slot_at < 9u) { if (X.holds[slot_at] != 0.0) { out.plate = max(out.plate, kf($turbo + u32(X.holds[slot_at]) * 3u + 2u)); } continue; }
    var hit = false;
    if (wet) { hit = zone_has(z, p, false); } else { hit = zone_touch(z, p, R, false); }
    if (!hit || !deck_touch(z, c, R)) { continue; }
    if (spare < 9u) {
      X.inside[spare] = f32(id + 1u);
      X.holds[spare] = select(0.0, f32(select(W[z], 1u + u32((*c).frame) % 3u, W[z] == 4u)), (W[z + 1u] & 1u) != 0u);
    }
    fx_enter(z, c, &out);
  }
  return out;
}

fn fx_passed(c: ptr<function, Car>) -> bool {
  let n = u32(X.last_cp);
  if (n >= W[4]) { return false; }
  let at = W[3] + n * 2u; let from3 = W[at];
  for (var i = 0u; i < W[at + 1u]; i++) {
    let o = from3 + i * 15u;
    if (in_gate(*c, Gate(vec4f(wv(o), 0.0), vec4f(wv(o + 3u), wf(o + 12u)), vec4f(wv(o + 6u), wf(o + 13u)), vec4f(wv(o + 9u), wf(o + 14u))))) { return true; }
  }
  return false;
}

fn fx_step(c: ptr<function, Car>, R: mat3x3f) {
  let p = (*c).pos; let speed = (*c).speed;
  let up = R[1]; let left = R[0]; let f = R[2]; let bits = (*c).wheels;
  X.has_state = X.slow; X.quat_was = (*c).quat;
  let jump = abs(p - X.last_p);
  let moved = X.has_last != 0.0 && jump.x + jump.y + jump.z > 5.0;
  if (moved || (X.just_reset != 0.0 && X.last_cp > 0.0)) {
    fx_clear(); X.vehicle = X.cp_vehicle; X.hit_frames = 0.0; X.steady = 0.0; X.bounce_wait = 0.0; X.chain_left = 0.0; X.chain_level = 1.0;
    X.wet = vec4f(0.0); X.ice = vec4f(0.0); X.mud = vec4f(0.0);
  }
  if (fx_passed(c)) { fx_clear(); X.cp_vehicle = X.vehicle; X.last_cp += 1.0; }
  let zoned = fx_zones(c, R);
  if (X.fragile != 0.0 && X.speed_was - speed > 12.0) { X.pulse = 1.0; }
  X.speed_was = speed;

  var v = (*c).vel;
  let lat = dot(v, left); let fwd = dot(v, f);
  let slip = heading(lat, abs(fwd)); let side = abs(slip); let deg = side * 180.0 / PI;
  let steer = select(0.0, 1.0, (ctl & C_LEFT) != 0u) - select(0.0, 1.0, (ctl & C_RIGHT) != 0u); let braking = (ctl & C_DOWN) != 0u;
  let counter = length(vec2f(lat, fwd)) > $SLIDE.minSpeed && steer != 0.0 && sgn(steer) == sgn(lat) && side > $SLIDE.from;
  X.catch_ramp = select(max(0.0, X.catch_ramp - 1.0 / $SLIDE.hold), min(1.0, X.catch_ramp + 1.0 / $SLIDE.rampIn), counter);
  let ease = smooth1(X.catch_ramp);
  if (steer != 0.0 && steer == X.grip_side) { X.grip_ramp = min(1.0, X.grip_ramp + 1.0 / $TURN_BUILD.frames); }
  else if (X.grip_ramp > 0.0) { X.grip_ramp = max(0.0, X.grip_ramp - $TURN_BUILD.fade / $TURN_BUILD.frames); }
  else { X.grip_side = steer; }
  X.grip_idle = select(min(1e6, X.grip_idle + 1.0), 0.0, steer != 0.0);
  if (zoned.kick != 0u) {
    let z = zoned.kick; let P = wv(z + 18u); var q = cross(v, P); let n = length(q);
    if (n > 1e-6) { q = q / n; } else { q = wv(z + 15u); }
    let off = dot(p - wv(z + 9u), q); let way = select(1.0, sgn(off), abs(off) > $BUMPER.centre);
    let two = W[z] == 21u;
    v += q * (way * select($BUMPER.Bumper.side, $BUMPER.Bumper2.side, two)) + P * select($BUMPER.Bumper.up, $BUMPER.Bumper2.up, two);
  }

  // The wheels: what each stands on sets its grip for the next tick.
  let car = X.vehicle; let help = $v(car, iceAssist);
  let ng = select(0.0, min(1.0, X.no_grip / $NOGRIP.fade), X.no_grip > 0.0);
  let loose_slide = smooth1((deg - $SLIDE_DRIVE.looseSlip.0) / ($SLIDE_DRIVE.looseSlip.1 - $SLIDE_DRIVE.looseSlip.0));
  let top_rest = 9.81 / INV_MASS / 4.0;
  var on: array<f32, 9>; var tyre_on: array<f32, 9>; var front_load: array<f32, 9>;
  var plastic = 0.0; var wet_roll = 0.0; var slide_wheels = 0.0; var slide_on = 0.0; var slide_ice = false;
  var launch_wheels = 0.0; var launch = 0.0; var launch_until = 1.0; var drag_wheels = 0.0; var drag = 0.0;
  var expo_wheels = 0.0; var expo = 0u; var ice_wheels = 0.0; var ice = NO_ICE; var loose_wheels = 0.0;
  var drive = 0.0; var straight = 0.0; var straight_cap = 0.0; var kinds = vec3f(0.0); var neo_wheels = 0.0; var contacts = 0.0;
  var g = vec3f(0.0);
  let wet_sky = zoned.water != 0u && p.y - $WATER.under < wf(zoned.water + 8u);
  for (var i = 0u; i < 4u; i++) {
    let heat = clamp((0.9 - skid[i]) / 0.5, 0.0, 1.0);
    if ((bits & (1u << i)) == 0u) { tyre_step(i, select(T_AIR, T_WATER, wet_sky), -2, heat); continue; }
    contacts += 1.0;
    let n = hit_n[i]; let at = p + hit_r[i]; let s = surface_at(at, n); let has = s >= 0; let u = u32(max(s, 0)); let row = row_of(s);
    let load = hit_f[i];
    var grip = 1.0;
    if (has) {
      on[u] += 1.0;
      grip = select($s(u, gripRear), $s(u, gripFront), i < 2u);
      if ($s(u, brakeGrip) != 0.0 && braking) { grip = min(grip, $s(u, brakeGrip)); }
    }
    grip *= kf(select($vAt(car, grip0), $vAt(car, rear0), i >= 2u) + select(u + 1u, 0u, !has || u == 8u));
    if (grip > 1.0) { let rest = top_rest * select(1.0, $s(u, loadCap), has); if (load > rest) { grip = 1.0 + (grip - 1.0) * rest / load; } }
    if (has && $s(u, bounce) != 0.0) { plastic += 1.0; }
    if (has && $s(u, loose) != 0.0) { loose_wheels += 1.0; }
    if (X.bug > 0.0) { grip *= $BUG.grip; }
    let tk = tyre_factor(i, row); grip *= tk;
    grip *= 1.0 - (1.0 - $NOGRIP.grip) * ng;
    if (i >= 2u && X.kick_left > 0.0 && deg < X.kick_deg) { grip *= 1.0 - (1.0 - X.kick_rear) * (X.kick_left / X.kick_frames); }
    if (has) { tyre_on[u] += tk; if (i < 2u) { front_load[u] += load; } }
    if (X.wet[i] > 0.0) { wet_roll += $t(row, wetRoll) * X.wet[i]; if ($t(row, slick) != 0.0) { slide_wheels += X.wet[i]; slide_on += 1.0; slide_ice = true; } }
    g += n;
    let e = select(0.0, drive_f, i >= 2u) * DT; let had = X.grip[i] * 3.0;
    if (gas && e > 0.0 && load > 0.0) {
      let alone = min(1.0, load * DT * had / (0.5 * e));
      let sd = max(ng * $SLIDE_DRIVE.ice, slippery(i, s, row, loose_slide));
      straight += e; straight_cap += load * DT * had;
      let al = alone + (1.0 - alone) * ng;
      if (sd > 0.0 && al > skid[i]) { drive += e * (al - skid[i]) * sd; }
    }
    var k_ice = 0.0; var k_low = 0.0;
    if (has) {
      if ($s(u, icy) != 0.0) { k_ice = $SLIDE_TECH.speed.ice.ice; }
      if ($s(u, loose) != 0.0 && u != 7u) { k_low = $SLIDE_TECH.speed.low.loose; } else if (u == 0u) { k_low = $SLIDE_TECH.speed.low.plastic; }
      if (u == 8u) { kinds.z += $SLIDE_TECH.speed.road.tech; }
      if (u == 0u || u == 5u || u == 6u || u == 8u || (u == 1u && X.wet[i] < 0.05 && X.ice[i] < 0.5)) { neo_wheels += 1.0; }
    }
    if (X.ice[i] > 0.0) { k_ice = max(k_ice, X.ice[i] * $SLIDE_TECH.speed.ice.iced); }
    if (X.wet[i] > 0.0 && $t(row, slick) != 0.0) { k_low = max(k_low, pow(X.wet[i], $t(row, wetCurveRear)) * $SLIDE_TECH.speed.low.wet); }
    kinds.x += k_ice; kinds.y += k_low;
    X.grip[i] = grip;
    tyre_step(i, select(row, T_WATER, zoned.water != 0u && at.y < wf(zoned.water + 8u)), s, heat);
    if (has) {
      if ($s(u, drag) != 0.0) { drag_wheels += 1.0; drag = $s(u, drag); }
      if ($s(u, expoEnd) != 0.0) { expo_wheels += 1.0; expo = u; }
      if ($i(u, is) != 0.0) { ice_wheels += 1.0; ice = u; }
      if ($s(u, launch) > 0.0 && !(help != 1.0 && $s(u, icy) != 0.0)) { launch_wheels += 1.0; launch = $s(u, launch); launch_until = $s(u, launchUntil); }
    }
  }
  var w = (*c).ang;
  {
    var ya = 0.0; var yw = 0.0;
    for (var u = 0u; u < 9u; u++) { if (on[u] > 0.0 && $s(u, yawAcc) != 0.0) { ya += $s(u, yawAcc) * on[u]; yw += on[u]; } }
    if (yw >= 2.0 && X.has_yaw != 0.0) {
      let lim = ya / yw * DT; let yaw = dot(w, up); let d = yaw - X.yaw_was;
      if (abs(d) > lim) { w += up * (X.yaw_was + sgn(d) * lim - yaw); }
    }
  }
  if (straight > 0.0) { straight *= min(1.0, straight_cap / (0.5 * straight)); }
  let caught = $SLIDE.maxRate * tanh($SLIDE.catchRate * slip / $SLIDE.maxRate);
  if (ease > 0.0 && plastic >= 2.0) { w += up * ((caught - dot(w, up)) * $SLIDE.pull * ease); }
  var kink = false;
  for (var i = 0u; i < 3u; i++) { for (var j = i + 1u; j < 4u; j++) { if (((bits >> i) & 1u) + ((bits >> j) & 1u) == 2u && dot(hit_n[i], hit_n[j]) < $BUG.kink) { kink = true; } } }
  if (contacts >= 1.0 && X.air >= $BUG.air) { X.landing = $BUG.window; } else if (X.landing > 0.0) { X.landing -= 1.0; }
  let spd = length(v);
  X.air = select(0.0, X.air + 1.0, contacts == 0.0);
  if (X.bug == 0.0 && gas && ((contacts >= 2.0 && X.landing > 0.0) || (contacts >= 3.0 && kink)) && side >= $BUG.minSlip && spd >= $BUG.minSpeed) { X.bug = $BUG.frames; X.bug_v = spd; X.landing = 0.0; }
  if (X.bug > 0.0) {
    X.bug -= 1.0;
    if (!gas || side < $BUG.endSlip || X.air > $BUG.air) { X.bug = 0.0; }
    else { X.bug_v = max(spd, X.bug_v * $BUG.keep - 0.00981 * (v.y / spd)); if (spd < X.bug_v) { v *= X.bug_v / spd; } }
  }

  // Ice, wet wood and no grip.
  var ice_weight = 1.0; var slick = false;
  if (ice_wheels < 2.0 && slide_wheels > 0.0) {
    if (ice == NO_ICE) { ice = ICE_SLICK; slick = true; }
    if (slick) { ice_weight = pow(min(1.0, slide_wheels / 4.0), $i(ICE_SLICK, curve)); ice_wheels += slide_on; } else { ice_weight = min(1.0, slide_wheels / 2.0); ice_wheels += slide_wheels; }
  }
  if (ng > 0.0 && contacts >= 2.0 && !(ice != NO_ICE && !slick && ice_wheels >= 2.0)) { ice = ICE_NOGRIP; slick = false; ice_weight = ng; ice_wheels = contacts; }
  let on_ice = ice_wheels >= 2.0 || ice_weight < 1.0;
  let ice_brake = !slick && on_ice && braking && spd > $ICE_BRAKE.minSpeed?1e9;
  let spinning = ice_brake && steer != 0.0 && ((X.ice_spin > 0.0 && steer == X.ice_side) || (!counter && (X.ice_spin > 0.0 || fwd > 0.0)));
  if (spinning && X.ice_spin == 0.0) { X.ice_side = steer; }
  X.ice_spin = select(max(0.0, X.ice_spin - 1.0 / $ICE_BRAKE.fall?150), min(1.0, X.ice_spin + 1.0 / $ICE_BRAKE.ramp?250), spinning && steer == X.ice_side);
  if (on_ice) {
    let yaw = dot(w, up); let sp = select(X.ice_spin, 0.0, slick); let tight = ice_brake && counter && fwd > 0.0 && !(spinning && steer == X.ice_side);
    var d = -yaw * $i(ice, spin);
    if (steer != 0.0) {
      let want = steer * ($i(ice, yaw) + ($ICE_BRAKE.spin.yaw?0 - $i(ice, yaw)) * sp) * select(1.0, $ICE_BRAKE.counter.yaw?1, tight) * min(1.0, spd / 15.0) * select(1.0, $i(ICE_SLICK, lift), slick && !gas);
      d = (want - yaw) * ($i(ice, pull) + ($ICE_BRAKE.spin.pull?0 - $i(ice, pull)) * sp) * help;
    } else if (slick && side < 1.2 && spd > 3.0) { d = (slick_held(slip, 0.0) - yaw) * $i(ICE_SLICK, selfPull); }
    d *= ice_weight;
    if (slick && steer != 0.0) { d += slick_held(slip, $i(ICE_SLICK, angle) * pow(ice_weight, $i(ICE_SLICK, capCurve))) * $i(ICE_SLICK, capPull); }
    w += up * d;
    let sn = sine(side); let turn = sgn(slip) * min(side, help * $i(ice, align) * (1.0 - $ICE_BRAKE.spin.free?0 * sp) * select(1.0, $ICE_BRAKE.counter.align?1, tight) * sn * DT * (ice_wheels / 4.0));
    if (spd > 1.0 && turn != 0.0 && side < 1.4) { v = spin_about(v, up, -turn) * (1.0 - $i(ice, loss) * sn * sn * DT * (ice_wheels / 4.0)); }
    if ($i(ice, stick) != 0.0) {
      let nl = length(g); let a = g / select(nl, 1.0, nl == 0.0); let follow = $i(ice, follow);
      v -= a * ($i(ice, stick) * DT);
      if (follow != 0.0 && nl > 0.0 && a.y < 0.9) {
        let h = heading(a.x, a.z);
        if (X.has_wall != 0.0) { let dh = h - X.wall_h; X.wall_rate += (abs(dh - 2.0 * PI * round(dh / (2.0 * PI))) * 1000.0 - X.wall_rate) * 0.05; }
        X.wall_h = h; X.has_wall = 1.0;
      } else { X.has_wall = 0.0; X.wall_rate *= 0.995; }
      if (follow != 0.0 && nl > 0.0 && a.y < $i(ice, from)) {
        let wall = normalize(vec3f(-a.x * a.y, 1.0 - a.y * a.y, -a.z * a.y)); let climb = dot(v, wall);
        if (climb > 0.0) {
          var near = 1.0 - a.y / $i(ice, from); var h = 9u; var hub = -1e9;
          for (var i = 0u; i < 4u; i++) {
            if (((bits >> i) & 1u) != 0u && (h == 9u || hit_r[i].y > hit_r[h].y)) { h = i; }
            hub = max(hub, p.y + (R * WHEEL[i]).y - up.y * (*c).susp[i]);
          }
          let o = -hit_n[h].xz; let ol = length(o); let at = p + hit_r[h]; var top = 1e9;
          if (ol > 0.05) { let q = o / ol; top = ice_top(vec3f(at.x + q.x * $ICE_TOP.reach, at.y - $ICE_TOP.below, at.z + q.y * $ICE_TOP.reach), q); }
          if (top < 1e8) { near = min(near, 1.0 - (top - at.y - $ICE_TOP.hold) / $ICE_TOP.band); }
          var aim_go = 0.0; var lip_go = 0.0;
          if ($i(ice, aim1) != 0.0) {
            let aim = asin(clamp(dot(f, wall), -1.0, 1.0)) * 180.0 / PI + select(0.0, $i(ice, aimSteer), steer * dot(left, wall) > 0.5);
            aim_go = smooth1((aim - $i(ice, aim0)) / ($i(ice, aim1) - $i(ice, aim0)));
          }
          if ($i(ice, lip1) != 0.0 && top < 1e8) { lip_go = smooth1((hub - top - $i(ice, lip0)) / ($i(ice, lip1) - $i(ice, lip0))); }
          let before = length(v); let cap = $i(ice, followMax) + $i(ice, followCurve) * length(v.xz) * X.wall_rate;
          if (near > 0.0) { v -= wall * (min(climb * min(1.0, follow * DT * near * near), cap * DT * near * near) * (1.0 - aim_go) * (1.0 - lip_go)); }
          let after = length(v);
          if (after > 1e-6) { v *= before / after; }
        }
      }
    }
  }

  // The engine's helpers.
  var launch_a = 0.0;
  if (gas && launch_wheels > 0.0) { let fade = 1.0 - spd / launch_until; if (fade > 0.0) { launch_a = launch * fade * (launch_wheels / 4.0); v += f * (launch_a * DT); } }
  let keep = engine_keep(&on, spd, loose_wheels, contacts);
  if (drive > 0.0) { v += f * (drive * INV_MASS * keep); }
  var expo_a = 0.0;
  if (gas && expo_wheels > 0.0) {
    let now = abs(speed) / 3.6; let fade = clamp(($s(expo, expoEnd) - now) / ($s(expo, expoEnd) - $s(expo, expoPeak)), 0.0, 1.0);
    expo_a = min($s(expo, expoMax), $s(expo, expoPush) * (exp(now / $s(expo, expoScale)) - 1.0)) * fade * (expo_wheels / 4.0);
    v += f * (expo_a * DT);
  }

  let gl = length(g); let gu = g / max(gl, 1e-9); let square = select(0.0, dot(up, gu), gl > 0.0);
  (*c).vel = v; (*c).ang = w;
  for (var u = 0u; u < 9u; u++) {
    if (on[u] == 0.0 || $s(u, turns) == 0.0 || X.bug > 0.0) { continue; }
    let lo = cosine($s(u, level1) * PI / 180.0); let hi = cosine($s(u, level0) * PI / 180.0); let level = clamp((square - lo) / (hi - lo), 0.0, 1.0);
    if (level == 0.0) { continue; }
    let r = X.grip_ramp; let start = $TURN_BUILD.slow + ($TURN_BUILD.tap - $TURN_BUILD.slow) * clamp((spd - $TURN_BUILD.slowFrom) / ($TURN_BUILD.slowTo - $TURN_BUILD.slowFrom), 0.0, 1.0);
    let held = 1.0 - (1.0 - start) * (1.0 - r * r * (3.0 - 2.0 * r)); let build = select(held + (1.0 - held) * smooth1(X.grip_idle / $TURN_BUILD.settle), held, steer != 0.0);
    let k = lerp_table(select(u, u + 9u, steer == 0.0 && $s(u, turns) > 1.0), spd);
    let light = min(1.0, front_load[u] / top_rest);
    let a = fwd * small_sin(wheel_turn) / small_cos(wheel_turn) / (WHEEL[0].z - WHEEL[2].z) * k * build * max(0.0, 1.0 - side / 0.35) * level * (tyre_on[u] / on[u]) * kf($vAt(car, grip0) + u + 1u) * (on[u] / 4.0) * light * (1.0 - ng) * DT;
    if (a != 0.0 && !(steer != 0.0 && wheel_turn * steer < 0.0)) { (*c).vel = spin_about((*c).vel, gu, a); turn_body(c, gu, a); }
  }
  if (drag_wheels > 0.0) { let q = drag_wheels / 4.0; (*c).vel *= 1.0 - drag * DT * q * q; }
  let sm = sine(min(side, PI / 2.0)); var roll = wet_roll / 4.0;
  for (var u = 0u; u < 9u; u++) { if (on[u] > 0.0) { (*c).vel *= 1.0 - ($s(u, roll) + $s(u, slide) * sm * sm) * (on[u] / 4.0) * DT; roll += $s(u, roll) * on[u] / 4.0; } }
  if (wet_roll > 0.0) { (*c).vel *= 1.0 - (wet_roll / 4.0) * DT; }

  // Slides: neoslides, taps and speedslides.
  let kmh = spd * 3.6; let road = kinds.z > kinds.y;
  let best = lerp_table(select(18u, 19u, road), kmh);
  let tap_ground = contacts >= 2.0 && kinds.y + kinds.z > kinds.x && kmh >= select($SLIDE_TECH.speed.low.kmh.1, $SLIDE_TECH.speed.road.kmh.1, road);
  if (braking && X.down_was == 0.0) { X.tap_v = spd; X.tap_at = X.ctl_frames; }
  X.down_was = select(0.0, 1.0, braking);
  X.can_neo = select(0.0, 1.0, contacts >= 2.0 && neo_wheels * 2.0 >= contacts && kmh >= $KICK.neo.minKmh && X.bug == 0.0);
  X.can_tap = select(0.0, 1.0, tap_ground && X.bug == 0.0);
  if (X.want != 0.0) {
    if (X.want == 1.0 && X.can_neo != 0.0) { start_kick(c, X.want_side, $KICK.neo.deg, $KICK.neo.frames, $KICK.neo.rear, spd); X.neo = 1.0; }
    else if (X.want == 2.0 && X.can_tap != 0.0) { start_kick(c, X.want_side, best, $KICK.s4d.frames, $KICK.s4d.rear, spd); }
    X.want = 0.0;
  }
  if (steer == 0.0 || steer != X.auto_side) { X.auto_side = 0.0; }
  if (steer != 0.0 && X.auto_side == 0.0 && X.kick_left == 0.0 && tap_ground && kmh >= $KICK.auto.kmh.0 && contacts >= 3.0) {
    let ms = $KICK.auto.ms.0 + ($KICK.auto.ms.1 - $KICK.auto.ms.0) * min(1.0, (kmh - $KICK.auto.kmh.0) / ($KICK.auto.kmh.1 - $KICK.auto.kmh.0));
    if (kink || (square > 0.9945 && X.steer_held >= ms)) { start_kick(c, steer, best, $KICK.auto.frames, $KICK.auto.rear, spd); X.auto_side = steer; }
  }
  let way = heading((*c).vel.x, (*c).vel.z); var way_rate = 0.0;
  if (X.has_path != 0.0) { var d = way - X.path_was; if (d > PI) { d -= 2.0 * PI; } if (d < -PI) { d += 2.0 * PI; } way_rate = d * 1000.0; }
  X.path_was = way; X.has_path = 1.0;
  if (X.kick_left > 0.0) {
    if (contacts >= 2.0 && gl > 0.0) { turn_toward(c, gu, slip, X.kick_deg, X.kick_side); }
    X.kick_left -= 1.0;
    if (X.kick_left == 0.0 && contacts >= 2.0 && abs(up.y) > 0.9) { (*c).ang += up * (way_rate - dot((*c).ang, up)); }
  }
  v = (*c).vel; w = (*c).ang;
  if (X.neo != 0.0 && (contacts == 0.0 || (X.kick_left == 0.0 && (deg < $SLIDE_TECH.neo.end.0 || deg > $SLIDE_TECH.neo.end.1)))) { X.neo = 0.0; }
  let slip_was = select(deg, X.slip_was, X.has_slip != 0.0); X.slip_was = deg; X.has_slip = 1.0;
  X.slip_rate += ((deg - slip_was) * 1000.0 - X.slip_rate) * 0.02;
  if (gas && contacts > 0.0 && fwd > 0.0 && spd > 5.0 && (kinds.x + kinds.y + kinds.z > 0.0 || X.neo != 0.0)) {
    let calm = 1.0 - smooth1((abs(X.slip_rate) * PI / 180.0 - $SLIDE_TECH.slipRate.0) / ($SLIDE_TECH.slipRate.1 - $SLIDE_TECH.slipRate.0));
    let spin = 1.0 - smooth1((abs(dot(w, up)) - $SLIDE_TECH.speed.yaw.0) / ($SLIDE_TECH.speed.yaw.1 - $SLIDE_TECH.speed.yaw.0));
    var kw = 0.0;
    if (kinds.y > 0.0) { kw += kinds.y / 4.0 * window(deg / lerp_table(18u, kmh), $SLIDE_TECH.speed.window.0, $SLIDE_TECH.speed.window.1, $SLIDE_TECH.speed.window.2, $SLIDE_TECH.speed.window.3) * smooth1((kmh - $SLIDE_TECH.speed.low.kmh.0) / ($SLIDE_TECH.speed.low.kmh.1 - $SLIDE_TECH.speed.low.kmh.0)); }
    if (kinds.z > 0.0) { kw += kinds.z / 4.0 * window(deg / lerp_table(19u, kmh), $SLIDE_TECH.speed.window.0, $SLIDE_TECH.speed.window.1, $SLIDE_TECH.speed.window.2, $SLIDE_TECH.speed.window.3) * smooth1((kmh - $SLIDE_TECH.speed.road.kmh.0) / ($SLIDE_TECH.speed.road.kmh.1 - $SLIDE_TECH.speed.road.kmh.0)); }
    if (kw > 0.0) { X.ss_keep = kw; X.ss_gap = 0.0; }
    else if (kinds.y + kinds.z > 0.0 && X.ss_gap < $SLIDE_TECH.speed.hold && deg < best * $SLIDE_TECH.speed.window.0) { kw = X.ss_keep; X.ss_gap += 1.0; }
    else { X.ss_gap = $SLIDE_TECH.speed.hold; }
    let ks = (kinds.x / 4.0 * window(deg, $SLIDE_TECH.speed.ice.slip.0, $SLIDE_TECH.speed.ice.slip.1, $SLIDE_TECH.speed.ice.slip.2, $SLIDE_TECH.speed.ice.slip.3) * smooth1((kmh - $SLIDE_TECH.speed.ice.kmh.0) / ($SLIDE_TECH.speed.ice.kmh.1 - $SLIDE_TECH.speed.ice.kmh.0)) * calm + kw) * spin;
    let kn = select(0.0, $SLIDE_TECH.neo.k * smooth1((kmh - $SLIDE_TECH.neo.kmh.0) / ($SLIDE_TECH.neo.kmh.1 - $SLIDE_TECH.neo.kmh.0)), X.neo != 0.0);
    let k = max(ks, kn);
    if (k > 0.0) {
      let sp = length(v); let past = spd - $v(car, topSpeed);
      let over = select(0.0, $v(car, topDrag) * select(1.0, 1.0 - loose_wheels / contacts, $v(car, loose) != 0.0) * past * past, $v(car, topSpeed) != 0.0 && past > 0.0);
      let net = straight * INV_MASS * 1000.0 * keep + launch_a + expo_a - ($SLIDE_TECH.damp + roll) * spd - over;
      let gain = select((1.0 + k) * net, (sp - length(X.last_v)) * 1000.0 + $G * v.y / spd, X.has_last != 0.0);
      let push = min(1.0, k / $SLIDE_TECH.full) * clamp((1.0 + k) * max(0.0, net) - gain, 0.0, $SLIDE_TECH.cap);
      if (push > 0.0 && sp > 1.0) { v *= 1.0 + push * DT / sp; }
    }
  }

  // Steering help and slides settling.
  if (ease > 0.0 && loose_wheels >= 2.0) { w += up * ((caught - dot(w, up)) * $SLIDE.pull * ease * (loose_wheels / 4.0)); }
  var settle = 0.0; var align = 0.0; var d_help = 0.0; var d_cap = 0.0; let yaw0 = dot(w, up);
  for (var u = 0u; u < 9u; u++) {
    if (on[u] == 0.0) { continue; }
    let q = on[u] / 4.0;
    settle += $s(u, settle) * q; align += $s(u, align) * q;
    d_help += (steer * $s(u, help0) - yaw0) * $s(u, help1) * q;
    if ($s(u, capMax) != 0.0) { let x = sgn(slip) * max(0.0, side - $s(u, capFrom)); d_cap += $s(u, capMax) * tanh($s(u, capSelf) * x / $s(u, capMax)) * $s(u, capPull) * q; }
  }
  if (steer != 0.0 && contacts > 0.0 && spd > 5.0) { w += up * d_help; }
  if (steer != 0.0 && !counter && contacts > 0.0 && spd > $SLIDE.minSpeed) { w += up * d_cap; }
  if (steer == 0.0 || counter) {
    w -= up * (dot(w, up) * settle);
    if (align != 0.0 && spd > 1.0 && side < 1.4) { v = spin_about(v, up, -sgn(slip) * min(side, align * sine(side) * DT)); }
  }

  // Weaker engine and brakes.
  if (X.has_last != 0.0 && contacts > 0.0) {
    let gain = fwd - dot(X.last_v, f); var cut = 0.0;
    if (gas && gain > 0.0 && gain < 0.05) { cut = gain * (1.0 - keep); }
    else if (braking && fwd > 0.0 && gain < 0.0 && gain > -0.2) {
      for (var u = 0u; u < 9u; u++) { if (on[u] > 0.0) { cut += gain * ($s(u, brake) / kf($vAt(car, grip0) + u + 1u) + select(0.0, $s(u, studBrake), help != 1.0)) * on[u] / 4.0; } }
    }
    v -= f * cut;
  }
  let firm = select(1.0, 1.0 - loose_wheels / max(1.0, contacts), $v(car, loose) != 0.0 && contacts > 0.0); let past = spd - $v(car, topSpeed);
  if ($v(car, topSpeed) != 0.0 && past > 0.0 && firm > 0.0) { v *= 1.0 - min(spd, $v(car, topDrag) * firm * past * past * DT) / spd; }
  if ($v(car, air) > 1.0 && contacts == 0.0 && X.air > $AIR.after && X.reactor_left == 0.0) { w += up * ((steer * $AIR.yaw - dot(w, up)) * $AIR.pull * ($v(car, air) - 1.0)); }
  if ($v(car, flight) != 0.0 && contacts == 0.0) {
    let pitch = dot(w, left);
    w += left * ((clamp(pitch, -$FLIGHT.pitchMax, $FLIGHT.pitchMax) - pitch) * $FLIGHT.pull) - f * (dot(w, f) * $FLIGHT.roll);
  }

  // Water.
  if (X.water_guard > 0.0) { X.water_guard -= 1.0; }
  let under = p.y - $WATER.under; (*c).vel = v; (*c).ang = w;
  if (zoned.water != 0u && W[zoned.water] == 26u) {
    let level = wf(zoned.water + 8u); let along = length(v.xz); let fall = -v.y;
    if (X.over_water != 0.0 && under <= level && fall > 0.0 && X.water_guard == 0.0 && along >= $WATER.bounce.minSpeed && fall <= $WATER.bounce.maxSlope * along && up.y >= $WATER.bounce.upright) {
      v = vec3f(v.x * $WATER.bounce.keep, max($WATER.bounce.rebound * fall, $WATER.bounce.minUp), v.z * $WATER.bounce.keep);
      let turn = up * dot(w, up); w = (w - turn) * $WATER.bounce.calm + turn;
      X.water_guard = $WATER.bounce.guard; X.skim = $WATER.bounce.contact;
      (*c).vel = v; (*c).ang = w;
    }
    if (X.skim > 0.0) {
      if (under > level + $WATER.bounce.touch) { X.skim = 0.0; }
      else {
        X.skim -= 1.0;
        if (steer != 0.0) { let a = steer * $WATER.bounce.steer * DT; (*c).vel = spin_about((*c).vel, vec3f(0.0, 1.0, 0.0), a); turn_body(c, vec3f(0.0, 1.0, 0.0), a); v = (*c).vel; w = (*c).ang; }
      }
    }
    X.over_water = select(0.0, 1.0, under > level);
  } else { X.over_water = 1.0; X.skim = 0.0; }
  if (zoned.water != 0u) {
    let o = select($waters + 8u, $waters, W[zoned.water] == 26u); let k = clamp((wf(zoned.water + 8u) - under) / kf(o + 6u), 0.0, 1.0);
    if (k > 0.0) {
      let sp = length(v);
      if (sp > 0.01) { v *= 1.0 - min(sp, k * (kf(o) * sp + kf(o + 1u) * sp * sp) * DT) / sp; }
      if (gas && X.has_last != 0.0 && contacts > 0.0) { let gain = fwd - dot(X.last_v, f); if (gain > 0.0 && gain < 0.05) { v -= f * (gain * kf(o + 2u) * k); } }
      if (kf(o + 3u) != 0.0) { v.y = v.y * (1.0 - kf(o + 4u) * k * DT) + kf(o + 3u) * k * DT; }
      if (kf(o + 5u) != 0.0 && up.y < 0.95) { let n = length(up.xz); w += vec3f(-up.z, 0.0, up.x) * (kf(o + 5u) * k * DT / select(n, 1.0, n == 0.0)); }
    }
  }

  if (W[5] != 0u) {
    let m = magnet_near(p, up);
    if (m.w < 1e8) {
      let k = 1.0 - smooth1((m.w - $MAGNET.full) / ($MAGNET.reach - $MAGNET.full)); let a = $G * k * DT;
      v += vec3f(0.0, a, 0.0) - m.xyz * (a * $MAGNET.pull);
      let hold = $MAGNET.hold * k * select(select(0.0, 0.25, contacts < 4.0), 1.0, contacts == 0.0);
      if (hold > 0.0) {
        let x = cross(up, m.xyz); let sn = length(x); let q = select(0.0, heading(sn, dot(up, m.xyz)) * $MAGNET.level / max(sn, 1e-9), sn > 1e-6);
        w += (x * q - (w - m.xyz * dot(w, m.xyz))) * hold;
      }
    }
  }

  if (X.reactor_left > 0.0) {
    X.reactor_left -= 1.0;
    let o = $reactor + u32(X.reactor) * 4u; let fade = min(1.0, X.reactor_left / kf(o + 1u)); let lift = kf(o + 2u); let press = kf(o + 3u);
    let aired = select(0.0, smooth1((X.air - $REACTOR_AIR.from) / ($REACTOR_AIR.full - $REACTOR_AIR.from)) * fade, contacts == 0.0);
    if (gas) {
      if (lift > 0.0) { v.y += lift * aired * DT; }
      else if (contacts > 0.0 && gl > 0.0) { v -= gu * (press * fade * DT); } else { v.y -= press * fade * DT; }
      if (aired > 0.0) {
        v += f * (select($REACTOR_AIR.thrust.0, $REACTOR_AIR.thrust.1, X.reactor > 2.0) * aired * DT);
        if (lift > 0.0 && w.z * f.x - w.x * f.z < 0.0) { w -= left * (dot(w, left) * $REACTOR_AIR.nose * aired); }
      }
    }
    if (contacts == 0.0 && X.air > $AIR.after) { w += up * ((steer * $REACTOR_AIR.yaw - dot(w, up)) * $REACTOR_AIR.pull * fade); }
  }

  // Plastic throws the car back.
  if (X.bounce_wait > 0.0) { X.bounce_wait -= 1.0; }
  if (X.chain_left > 0.0) { X.chain_left = select(X.chain_left - 1.0, 0.0, contacts >= 3.0); }
  if (X.steady > 0.0) { X.steady -= 1.0; w *= $BOUNCE.calm; }
  if (X.has_last != 0.0 && X.just_reset == 0.0 && !moved) {
    let dv = v - X.last_v; let d = length(dv);
    var judged = false;
    if (d > $BOUNCE.hit && X.hit_frames < $BOUNCE.window) {
      if (X.hit_frames == 0.0) { X.hit_s = dv; X.hit_v = X.last_v; } else { X.hit_s += dv; }
      X.hit_frames += 1.0; X.hit_quiet = 0.0;
      judged = true;
    } else if (X.hit_frames > 0.0 && d <= $BOUNCE.hit && X.hit_quiet < $BOUNCE.gap && X.hit_frames < $BOUNCE.window) { X.hit_s += dv; X.hit_quiet += 1.0; }
    else if (X.hit_frames > 0.0) { X.hit_frames = 0.0; judged = true; }
    if (judged && X.bounce_wait == 0.0 && W[6] != 0u) {
      let m = length(X.hit_s);
      if (m >= 1e-6) {
        let n = plastic_normal(p, X.hit_s / m, up);
        if (n.w != 0.0) {
          if (X.hit_frames > 0.0) { w *= $BOUNCE.grip; }
          else {
            let into = -dot(X.hit_v, n.xyz);
            if (into > $BOUNCE.minInto && dot(X.hit_s, n.xyz) > $BOUNCE.share * into) {
              X.chain_level = select(1.0, X.chain_level * $BOUNCE.fade, X.chain_left > 0.0); X.chain_left = $BOUNCE.chain;
              v = X.hit_v + n.xyz * (into + (into * $BOUNCE.restitution + $BOUNCE.pop) * X.chain_level);
              w = vec3f(0.0); X.steady = $BOUNCE.steady; X.bounce_wait = $BOUNCE.cooldown;
            }
          }
        }
      }
    }
  }
  X.just_reset = 0.0;
  if (X.no_grip > 0.0) { X.no_grip -= 1.0; }
  if (X.boost_left > 0.0) { X.boost_left -= 1.0; let o = $turbo + u32(X.boost) * 3u; v += f * (kf(o) * 2.0 * (X.boost_left / kf(o + 1u)) * DT); }
  if (zoned.plate > 0.0 && contacts > 0.0) { v += f * (zoned.plate * DT); }
  (*c).vel = v; (*c).ang = w;
  X.last_p = p; X.last_v = v; X.has_last = 1.0; X.yaw_was = dot(w, up); X.has_yaw = 1.0;
}
`;var Re=[["quat_was",4],["grip",4],["wet",4],["ice",4],["mud",4],["inside",8],["holds",8],["last_p",3],["last_v",3],["hit_s",3],["hit_v",3],..."has_last has_yaw has_wall has_path has_slip has_state vehicle cp_vehicle last_cp hit_frames hit_quiet reactor reactor_left boost boost_left slow slow_tick no_engine no_brake no_steer cruise fragile pulse just_reset no_grip speed_was bounce_wait steady chain_left chain_level air landing bug bug_v catch_ramp grip_ramp grip_side grip_idle kick_left kick_frames kick_rear kick_side kick_deg want want_side ctl_frames steer_was steer_held steer_gap neo_armed neo_at neo_side brake_at down_raw tap_side no_brake_left can_neo can_tap tap_v tap_at down_was auto_side path_was ss_gap ss_keep neo wall_h wall_rate ice_spin ice_side yaw_was slip_was slip_rate water_guard over_water skim".split(" ").map(r=>[r])],Qe={},Je=0;for(let[r,e=1]of Re)Qe[r]=Je,Je+=e;var Rt=Je,ar={1:"f32",3:"vec3f",4:"vec4f",8:"array<f32, 8>"},Tt=["Stadium","Snow","Rally","Desert"],ir=["Turbo","Super","Ultra"],or=["ReactorUp","ReactorDown","Reactor2Up","Reactor2Down"],os=[...ir,"Roulette",...or,"ReactorOriented","Reactor2Oriented","Slow","Reset","ResetWheels","NoGrip","NoEngine","NoBrake","NoSteer","Cruise","Fragile","Bumper","Bumper2","CarSnow","CarRally","CarDesert","CarStadium","Water","Shallow"];var T=(r,e=0)=>r==null?e:Number(r),ee=(r,e=0)=>t=>T(t?.[r],e),ge=(r,e=0)=>Object.fromEntries(r.split(" ").map(t=>[t,ee(t,e)])),lr={...ge("gripFront gripRear brakeGrip launch launchUntil bounce settle align drag studBrake engine brake roll slide loose yawAcc"),loadCap:ee("loadCap",1),icy:(r,e,t)=>r?.ice||t===7?1:0,capFrom:r=>T(r?.cap?.from),capSelf:r=>T(r?.cap?.self),capMax:r=>T(r?.cap?.max),capPull:r=>T(r?.cap?.pull),expoPush:r=>T(r?.expo?.push),expoScale:r=>T(r?.expo?.scale,1),expoMax:r=>T(r?.expo?.max),expoPeak:r=>T(r?.expo?.peak),expoEnd:r=>T(r?.expo?.end),turns:r=>r?.turn?r.turnFree?2:1:0,level0:r=>T(r?.turnLevel?.[0],3),level1:r=>T(r?.turnLevel?.[1],8),help0:r=>T(r?.steerHelp?.[0]),help1:r=>T(r?.steerHelp?.[1])},ur={is:r=>r?1:0,...ge("yaw pull spin align loss stick follow followCurve aimSteer angle capPull selfPull self lift"),from:ee("from",1),followMax:ee("followMax",1e9),aim0:r=>T(r?.aim?.[0]),aim1:r=>T(r?.aim?.[1]),lip0:r=>T(r?.lip?.[0]),lip1:r=>T(r?.lip?.[1]),...ge("selfMax curve capCurve",1)},cr={...ge("soak freeze ice dry thaw mud mudCap wetMud wear wetLoss iceLoss mudLoss wetRoll"),dryMax:ee("dryMax",1e9),wetLossRear:ee("wetLossRear",-1),wetCurveRear:ee("wetCurveRear",1),slick:r=>r?.slick?1:0},xt=(r,e=0)=>Object.fromEntries(r.split(" ").map(t=>[t,s=>T(s?.susp?.[t],e)])),fr={iceAssist:ee("iceAssist",1),...ge("loose topSpeed topDrag flight"),air:ee("air",1),soft:r=>r?.susp?1:0,...xt("rest bump bumpDamp"),...xt("stiff damp roll",1),stop:r=>T(r?.susp?.stop,-1e9),dampIn:r=>T(r?.susp?.dampIn??r?.susp?.damp,1),ices:r=>(r?.ices??[]).reduce((e,t)=>e|1<<t,0),shed:(r,e,t)=>T(e.TYRES.shed[Tt[t]],1),...Object.fromEntries(Array.from({length:9},(r,e)=>[`grip${e}`,t=>T(t?.grip?.[e],1)])),...Object.fromEntries(Array.from({length:9},(r,e)=>[`rear${e}`,t=>T((t?.rearGrip??t?.grip)?.[e],1)])),...Object.fromEntries([0,1,2].flatMap(r=>[[`until${r}`,e=>T(e?.accel?.[r]?.[0],-1)],[`times${r}`,e=>T(e?.accel?.[r]?.[1],1)]]))},hr=r=>Object.values(r.TYRES.table).find(e=>e.slick)?.slick,Pt={s:{row:lr,rows:9,get:(r,e)=>r.SURFACES[e]},i:{row:ur,rows:11,get:(r,e)=>e<9?r.SURFACES[e]?.ice:e===9?r.NOGRIP.ice:hr(r)},t:{row:cr,rows:12,get:(r,e)=>e<8?r.TYRES.table[e]:r.TYRES.table[e<10?"road":e===10?"air":"water"]},v:{row:fr,rows:4,get:(r,e)=>r.VEHICLES[Tt[e]]}},dr=20;var At=new Map,Te={},pr=0,ce=r=>(pr+=r)-r,Et=(r,e)=>{let t=At.get(r);return t||At.set(r,t={at:ce(1)}),e!=null&&(t.or=Number(e)),`K[${t.at>>2}][${t.at&3}]`},mr=kt.replace(/\$3([A-Z_]+(?:\.\w+)*)/g,(r,e)=>`vec3f(${[0,1,2].map(t=>Et(`${e}.${t}`)).join(", ")})`).replace(/\$([A-Z][A-Z_]*(?:\.\w+)*)(?:\?([\d.]+(?:e\d+)?))?/g,(r,e,t)=>Et(e,t));for(let[r,e]of Object.entries(Pt))Te[r]=ce(e.rows*Object.keys(e.row).length);Object.assign(Te,{turbo:ce(12),reactor:ce(20),waters:ce(16),tables:ce(dr*2)});var St=(r,e,t)=>{let s=Object.keys(Pt[r].row),n=s.indexOf(t);if(n<0)throw new Error(`fx.wgsl: no ${t} in ${r}`);return`${Te[r]+n}u + u32(${e}) * ${s.length}u`},Lt=`struct Fx { ${Re.map(([r,e=1])=>`${r}: ${ar[e]}`).join(", ")} }
`+mr.replace(/\$([sitv])At\(([^,]+), (\w+)\)/g,(r,e,t,s)=>`(${St(e,t,s)})`).replace(/\$([sitv])\(([^,]+), (\w+)\)/g,(r,e,t,s)=>`kf(${St(e,t,s)})`).replace(/\$(turbo|reactor|waters|tables)\b/g,(r,e)=>`${Te[e]}u`)+`
fn load_fx(o: u32) {
${Re.map(([r,e=1])=>It(r,e).map(([t,s])=>`X.${t} = cars[o + ${s}u];`).join(" ")).join(`
`)}
}
fn store_fx(o: u32) {
${Re.map(([r,e=1])=>It(r,e).map(([t,s])=>`cars[o + ${s}u] = X.${t};`).join(" ")).join(`
`)}
}
`;function It(r,e){return Array.from({length:e},(t,s)=>[e===1?r:`${r}[${s}]`,Qe[r]+s])}var F=136+Rt;var Ze=1.5;function yr(r,e){let t=[],s=[],n=new Float64Array(3),a=0,i=0,u=0,o=!1,c=0;for(let h=0;h<r;h++){let d=e(h,n);if(!o){t.push(n[0],n[1],n[2]),s.push(d),o=!0,[a,i,u]=n,c=Ze;continue}let f=n[0]-a,y=n[1]-i,w=n[2]-u,v=Math.sqrt(f*f+y*y+w*w);for(;v>=c;){let b=c/v;a+=f*b,i+=y*b,u+=w*b,t.push(a,i,u),s.push(d),f=n[0]-a,y=n[1]-i,w=n[2]-u,v=Math.sqrt(f*f+y*y+w*w),c=Ze}c-=v,a=n[0],i=n[1],u=n[2]}return{n:s.length,at:Float32Array.from(t),time:Float32Array.from(s)}}function Mt(r,e){let t=e;for(let n=0;n<e;n++)if(r[n*28+8]&2){t=n+1;break}let s=[];for(let n=0;n<t;n++){if(s.length){let a=s[s.length-1]*28,i=n*28;if(Math.hypot(r[a+0]-r[i+0],r[a+1]-r[i+1],r[a+2]-r[i+2])>3)for(;s.length>1;){let o=s[s.length-1]*28;if(Math.hypot(r[o+0]-r[i+0],r[o+1]-r[i+1],r[o+2]-r[i+2])<3)break;s.pop()}}s.push(n)}return yr(s.length,(n,a)=>{let i=s[n]*28;return a[0]=r[i+0],a[1]=r[i+1],a[2]=r[i+2],n})}var Pe=[3,1,9,2,0,8,6,4,12],vr=[4,8,14,22,32,46,64,90],Ct=[0,-7,7,-16,16,-28,28,-45,45,-70,70,-110,110],$t=[[0,4],[0,10],[-20,8],[20,8]],Ut=Ct.length+$t.length;var tt=21+vr.length*3+4+Ut+2,fe=new Float32Array(Ut*3);{let r=Math.PI/180,e=0;for(let t of Ct)fe[e++]=-Math.sin(t*r),fe[e++]=0,fe[e++]=Math.cos(t*r);for(let[t,s]of $t)fe[e++]=-Math.sin(t*r)*Math.cos(s*r),fe[e++]=-Math.sin(s*r),fe[e++]=Math.cos(t*r)*Math.cos(s*r)}var _s=Ye();var _r=r=>r>=3?1:r<=-3?-1:r*(27+r*r)/(27+9*r*r),kr=r=>{if(r>=3||r<=-3)return 0;let e=r*r,t=27+9*e;return((27+3*e)*t-18*e*(27+e))/(t*t)},re=class r{sizes;count;#e;#t;#r;constructor(e){this.sizes=e,this.count=r.count(e),this.#e=e.map(t=>new Float32Array(t)),this.#t=e.map(t=>new Float32Array(t)),this.#r=e.map(t=>new Float32Array(t))}static count(e){let t=0;for(let s=1;s<e.length;s++)t+=(e[s-1]+1)*e[s];return t}static fresh(e,t,s){let n=new Float32Array(r.count(e)),a=0;for(let i=1;i<e.length;i++){let u=e[i-1],o=e[i],c=(i===e.length-1?s:1.4)/Math.sqrt(u);for(let h=0;h<u*o;h++)n[a++]=c*Math.sqrt(-2*Math.log(1-t()))*Math.cos(6.283185307*t());a+=o}return n}run(e,t,s,n=0){let a=this.sizes,i=a.length-1,u=this.#e[0];for(let o=0;o<u.length;o++)u[o]=s[n+o];for(let o=1;o<=i;o++){let c=this.#e[o-1],h=this.#t[o],d=this.#e[o],f=a[o-1],y=a[o],w=t+f*y,v=o===i;for(let b=0;b<y;b++){let k=t+b*f,U=e[w+b],R=0,g=0,p=0,l=0;for(;l+3<f;l+=4)U+=e[k+l]*c[l],R+=e[k+l+1]*c[l+1],g+=e[k+l+2]*c[l+2],p+=e[k+l+3]*c[l+3];for(;l<f;l++)U+=e[k+l]*c[l];let m=U+R+g+p;h[b]=m,d[b]=v?m:_r(m)}t=w+y}return this.#e[i]}back(e,t,s,n){let a=this.sizes,i=a.length-1;this.#r[i].set(n);let u=s+this.count;for(let o=i;o>=1;o--){let c=a[o-1],h=a[o],d=u-(c+1)*h,f=d+c*h,y=this.#r[o],w=this.#e[o-1],v=this.#r[o-1];o>1&&v.fill(0);for(let b=0;b<h;b++){let k=y[b];if(k===0)continue;let U=d+b*c;if(t[f+b]+=k,o>1)for(let R=0;R<c;R++)t[U+R]+=k*w[R],v[R]+=k*e[U+R];else for(let R=0;R<c;R++)t[U+R]+=k*w[R]}if(o>1){let b=this.#t[o-1];for(let k=0;k<c;k++)v[k]*=kr(b[k])}u=d}}},ke=class{#e;#t;#r=0;constructor(e){this.#e=new Float32Array(e),this.#t=new Float32Array(e)}step(e,t,s,n){let a=0;for(let f=0;f<t.length;f++)a+=t[f]*t[f];let i=Math.sqrt(a),u=i>n?n/i:1,o=this.#e,c=this.#t;if(!(i<1/0))return i;this.#r++;let h=s/(1-Math.pow(.9,this.#r)),d=1/(1-Math.pow(.999,this.#r));for(let f=0;f<e.length;f++){let y=t[f]*u;o[f]=.9*o[f]+.1*y,c[f]=.999*c[f]+.001*y*y,e[f]-=h*o[f]/(Math.sqrt(c[f]*d)+1e-6)}return i}};var Le=r=>({policy:[tt,r,r,Pe.length],value:[tt,r,r,1]});var Cs=new Float64Array(8);var rt={hidden:96,every:20,long:6,lost:14,batch:12e3,gpuBatch:48e3,passes:4,parts:32,rate:6e-4,clip:.2,entropy:.004,gamma:.993,lambda:.95,scale:.5,tail:8,fresh:.25,copy:!0},Me=class{set;#e;#t;w;#r;#s;#n;#a=!1;#i=0;#o=0;best=null;solo=null;mind=null;#l=!0;ready=async()=>{};onTurn=()=>{};onBest=()=>{};constructor(e,t,s,n,a,i=1){this.#e=e,this.set=n;let u={every:n.every,long:n.long*1e3,lost:n.lost};this.#t={route:t,trail:s,hidden:n.hidden,rules:u,gamma:n.gamma,lambda:n.lambda,fresh:n.fresh,seed:i};let o=Le(n.hidden),c=re.count(o.policy)+re.count(o.value);if(a&&a.w.length===c)this.w=a.w.slice();else{let h=Ie(i*977+5),d=re.fresh(o.policy,h,.05),f=re.fresh(o.value,h,.3);for(let y=0;y<3;y++)d[d.length-Pe.length+y]=1.6;this.w=new Float32Array(c),this.w.set(d),this.w.set(f,d.length)}this.#r=new ke(c),this.#s=Ie(i*13+1),this.#n=n.rate}get going(){return this.#a}stop(){this.#a=!1}async#c(e,t,s,n,a,i,u){let o=this.set,c=await Promise.all(this.#e.map(f=>f.grad({w:this.w,kind:e,part:s,parts:n,pass:t,clip:o.clip,entropy:e==="copy"?.001:o.entropy,mean:a,dev:i}))),h=c[0].g,d={n:0,loss:0,value:0,entropy:0,kl:0,right:0};for(let f=1;f<c.length;f++)for(let y=0,w=c[f].g;y<h.length;y++)h[y]+=w[y];for(let f of c)for(let y in d)d[y]+=f[y];if(!d.n)return d;for(let f=0;f<h.length;f++)h[f]/=d.n;return this.#r.step(this.w,h,u,.7),d}async run(){this.#a=!0;let e=this.#e,t=this.set,s=this.#t.trail.length>0;if(await Promise.all(e.map((n,a)=>n.set({...this.#t,seed:this.#t.seed+a*101}))),this.#a&&await this.ready(),s&&t.copy&&!await this.#u()){let n=this.#e.splice(1),a=await e[0].copy();for(let i=0;i<40&&this.#a&&a>10;i++){let u=Math.max(1,Math.round(a/256)),o={n:0,entropy:0,right:0,value:0};for(let c=0;c<u&&this.#a;c++){let h=await this.#c("copy",i,c,u,0,1,.0015);for(let d in o)o[d]+=h[d]}i%4===3&&this.onTurn({turn:i,phase:"copy",pace:0,finished:0,episodes:0,far:0,entropy:o.entropy/o.n,kl:0,value:o.value/o.n,right:o.right/o.n,rate:.0015,decisions:0,speed:0,exam:null,gpu:!1,drove:0})}this.#e.push(...n),this.#r=new ke(this.w.length)}for(;this.#a;)await this.turn()}async#u(){let e=this.mind,t=this.#e[0];if(!e||!t.lessons)return!1;try{let s=await t.copy();if(s>10){e.weights(this.w),e.lessons([await t.lessons()],0,1);for(let n=0;n<60&&this.#a;n++){let a=await e.pass({copy:!0,parts:Math.max(1,Math.round(s/256)),rate:.0015,clip:.2,entropy:.001,most:.7},this.#s);n%12===11&&this.onTurn({turn:n,phase:"copy",pace:0,finished:0,episodes:0,far:0,entropy:a.entropy,kl:0,value:a.value,right:a.right,rate:.0015,decisions:0,speed:0,exam:null,gpu:!0,drove:0})}this.w=await e.read()}return!0}catch{return this.mind=null,!1}}async#f(e,t,s){let n=this.mind,a=this.set;if(!n||!this.#e.every(i=>i.lessons))return!1;try{this.#l&&n.weights(this.w),this.#l=!1,n.lessons(await Promise.all(this.#e.map(i=>i.lessons())),t,s*a.scale,a.tail);for(let i=0;i<a.passes&&this.#a;i++){let u=await n.pass({copy:!1,parts:a.parts,rate:this.#n,clip:a.clip,entropy:a.entropy,most:.7},this.#s);if(e.entropy=u.entropy,e.value=u.value,e.right=u.right,e.kl=u.kl,u.kl>.04)break}return this.w=await n.read(),!0}catch{return this.mind=null,!1}}async#p(e,t,s){let n=this.set,a=0,i=0;this.#l=!0;e:for(let u=0;u<n.passes;u++)for(let o=0;o<n.parts;o++){let c=await this.#c("ppo",this.#i*16+u,o,n.parts,t,s,this.#n);if(!this.#a)return;if(a++,i=c.kl/c.n,e.entropy+=c.entropy/c.n,e.value+=c.value/c.n,e.right+=c.right/c.n,i>.045)break e}e.entropy/=a,e.value/=a,e.right/=a,e.kl=i}async turn(){let e=this.#e,t=this.set,s=performance.now(),n=e.every(m=>m.practise),a=this.#i%4===3||!this.#i,i=n&&!a,u=Math.max(64,Math.ceil((i?t.gpuBatch:t.batch)/e.length)),o=m=>m.drive(this.w,3e5/t.every,!0),c=m=>m.drive(this.w,u,!1),h=null,d;if(i?d=await Promise.all(e.map(m=>m.practise(this.w,u))):a&&e.length>1?[h,...d]=await Promise.all(e.map((m,S)=>S?c(m):o(m))):(a&&(h=await o(e[0])),d=await Promise.all(e.map(c))),!this.#a)return;let f=0,y=0,w=0,v=0,b={turn:++this.#i,phase:"drive",pace:0,finished:0,episodes:0,far:0,entropy:0,kl:0,value:0,right:0,rate:this.#n,decisions:0,speed:0,exam:h?.run??null,gpu:i,drove:performance.now()-s};for(let m of d)f+=m.decisions,y+=m.sum,w+=m.sum2,v+=m.ticks,b.pace+=m.reward,b.finished+=m.finished,b.episodes+=m.episodes,b.far=Math.max(b.far,m.far);b.pace/=f;let k=y/f,U=Math.sqrt(Math.max(1e-8,w/f-k*k)),R=await this.#f(b,k,U);if(!this.#a)return;R||await this.#p(b,k,U);let g=b.kl;this.#n=Math.max(t.rate/20,Math.min(t.rate*3,g>.03?this.#n/1.5:g<.01?this.#n*1.2:this.#n)),this.#o+=f,b.decisions=this.#o,b.speed=v/(performance.now()-s);let p=null;for(let m of[...d.map(S=>S.run),h?.run??null])m&&this.#d(m,p??this.best)&&(p=m);if(p){let m=this.best;this.best=p,(!m||p.finish>=0||p.along>m.along+25)&&await Promise.all(e.map(S=>S.follow(p.keys)))}let l=null;for(let m of[...d,h])m?.solo&&this.#d(m.solo,l??this.solo,!0)&&(l=m.solo);l&&(this.solo=l),(p||l)&&this.onBest(),this.onTurn(b)}#d(e,t,s=!1){return t?e.finish>=0?t.finish<0||e.finish<t.finish:t.finish<0&&e.along>t.along+1:s||e.finish>=0||!this.#t.trail.length}};function Xt(r){let e=r.tris,t=e.length/9|0,s=new Float32Array(t*3),n=new Float32Array(t*3),a=new Float32Array(t*3);for(let p=0,l=0;p<t;p++){let m=r.part[p]*4;for(let S=0;S<3;S++,l++){let A=p*9+S,E=e[A]+r.origins[m+S],M=E+e[A+3],C=E+e[A+6],q=E<M?E<C?E:C:M<C?M:C,z=E>M?E>C?E:C:M>C?M:C;s[l]=q-1e-4,n[l]=z+1e-4,a[l]=(q+z)*.5}}let i=new Uint32Array(t);for(let p=0;p<t;p++)i[p]=p;let u=Math.max(1,2*t),o=new ArrayBuffer(u*32),c=new Float32Array(o),h=new Uint32Array(o),d=1,f=0,y=new Float64Array(72),w=new Int32Array(12),v=new Float64Array(12),b=new Int32Array(12),k=[0,0,t,1];for(;k.length;){let p=k.pop(),l=k.pop(),m=k.pop(),S=k.pop();p>f&&(f=p);let A=1/0,E=1/0,M=1/0,C=-1/0,q=-1/0,z=-1/0,G=1/0,x=1/0,P=1/0,$=-1/0,D=-1/0,be=-1/0;for(let le=m;le<l;le++){let B=i[le]*3;s[B]<A&&(A=s[B]),s[B+1]<E&&(E=s[B+1]),s[B+2]<M&&(M=s[B+2]),n[B]>C&&(C=n[B]),n[B+1]>q&&(q=n[B+1]),n[B+2]>z&&(z=n[B+2]);let J=a[B],Q=a[B+1],Z=a[B+2];J<G&&(G=J),Q<x&&(x=Q),Z<P&&(P=Z),J>$&&($=J),Q>D&&(D=Q),Z>be&&(be=Z)}let N=S*8;c[N]=A,c[N+1]=E,c[N+2]=M,c[N+4]=C,c[N+5]=q,c[N+6]=z;let ae=l-m;if(ae<=4){h[N+3]=m,h[N+7]=ae;continue}let ie=$-G,He=D-x,We=be-P,oe=ie>=He&&ie>=We?0:He>=We?1:2,mt=oe===0?ie:oe===1?He:We,je=m+l>>1;if(mt>0){let le=oe===0?G:oe===1?x:P,B=12/mt;w.fill(0);for(let _=0;_<12;_++)for(let X=0;X<3;X++)y[_*6+X]=1/0,y[_*6+3+X]=-1/0;for(let _=m;_<l;_++){let X=i[_]*3,j=(a[X+oe]-le)*B|0;j>=12&&(j=11),w[j]++;let ue=j*6;for(let V=0;V<3;V++)s[X+V]<y[ue+V]&&(y[ue+V]=s[X+V]),n[X+V]>y[ue+3+V]&&(y[ue+3+V]=n[X+V])}let J=1/0,Q=1/0,Z=1/0,Ae=-1/0,Ee=-1/0,Se=-1/0,se=0,yt=_=>{J=Math.min(J,y[_]),Q=Math.min(Q,y[_+1]),Z=Math.min(Z,y[_+2]),Ae=Math.max(Ae,y[_+3]),Ee=Math.max(Ee,y[_+4]),Se=Math.max(Se,y[_+5])},bt=()=>{let _=Ae-J,X=Ee-Q,j=Se-Z;return _*X+X*j+j*_};for(let _=11;_>0;_--)w[_]&&(yt(_*6),se+=w[_]),b[_]=se,v[_]=se?bt():0;J=Q=Z=1/0,Ae=Ee=Se=-1/0,se=0;let gt=1/0,Ve=-1;for(let _=0;_<11;_++){if(w[_]&&(yt(_*6),se+=w[_]),!se||!b[_+1])continue;let X=bt()*se+v[_+1]*b[_+1];X<gt&&(gt=X,Ve=_+1)}if(Ve>0){let _=m,X=l-1;for(;_<=X;){let j=(a[i[_]*3+oe]-le)*B|0;if(j>=12&&(j=11),j<Ve)_++;else{let ue=i[_];i[_]=i[X],i[X]=ue,X--}}_>m&&_<l&&(je=_)}}let Ke=d;d+=2,h[N+3]=Ke,h[N+7]=0,k.push(Ke,m,je,p+1,Ke+1,je,l,p+1)}t===0&&(c.fill(0),c[0]=c[1]=c[2]=1e30,c[4]=c[5]=c[6]=-1e30,h[3]=0,h[7]=0);let U=new Float32Array(Math.max(1,t)*9),R=new Uint32Array(Math.max(1,t)),g=new Uint32Array(Math.max(1,t));for(let p=0;p<t;p++){let l=i[p]*9;for(let m=0;m<9;m++)U[p*9+m]=e[l+m];R[p]=r.part[i[p]],g[p]=r.order[i[p]]}return{nodes:c.slice(0,d*8),links:h.slice(0,d*8),tris:U,part:R,origins:r.origins,order:g,nodeCount:d,triCount:t,depth:f}}var Ft=`// One 1 ms tick of the car, as carref.ts computes it. Needs @workgroup_size(32) or less, and \`slot\` set to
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
`;var st=Math.fround(.001),Ar=Math.fround(.0025);var Ns=Math.fround(st*Math.fround(Ar*-3928)),zt=Math.fround(Math.pow(Math.fround(.9),st)),Bt=Math.fround(Math.pow(Math.fround(.4),st));var qs=Math.fround(.12),Os=Math.fround(.331);var Hs=Math.fround(1.35);var Ws=Math.fround(.02),js=Math.fround(.01);var Ks=Math.fround(.05458274856209755);var Vs=Math.fround(.85),Ys=Math.fround(.2),Js=Math.fround(.8),Qs=Math.fround(-.04),Zs=Math.fround(.1);var I=.7071067811865476,Er=[[0,0,0,1],[0,I,0,I],[0,1,0,0],[0,I,0,-I],[0,0,1,0],[I,0,I,0],[1,0,0,0],[I,0,-I,0],[0,0,-I,I],[.5,.5,-.5,.5],[I,I,0,0],[.5,.5,.5,-.5],[0,0,I,I],[.5,-.5,.5,.5],[I,-I,0,0],[.5,-.5,-.5,-.5],[I,0,0,I],[.5,.5,.5,.5],[0,I,I,0],[-.5,.5,.5,-.5],[-I,0,0,I],[-.5,-.5,.5,.5],[0,-I,I,0],[.5,-.5,.5,-.5]];function Sr(r,e,t,s,n){n[0]=1-2*(e*e+t*t),n[1]=2*(r*e-t*s),n[2]=2*(r*t+e*s),n[3]=2*(r*e+t*s),n[4]=1-2*(r*r+t*t),n[5]=2*(e*t-r*s),n[6]=2*(r*t-e*s),n[7]=2*(e*t+r*s),n[8]=1-2*(r*r+e*e)}var Ir=48,W=new Float64Array(Ir*9);for(let r=0;r<24;r++){let e=Er[r],t=r*18;Sr(e[0],e[1],e[2],e[3],W.subarray(t,t+9));for(let n=t;n<t+9;n++)W[n]=Math.round(W[n])+0;let s=r&4?-I:I;for(let n=t;n<t+9;n+=3)W[n+9]=W[n]*I-W[n+2]*s,W[n+10]=W[n+1],W[n+11]=W[n]*s+W[n+2]*I}var tn=new Float64Array(7),rn=new Float64Array(7);var dn=1<<18;function Gt(r){let e=Math.floor(r.length/9),t=new Float32Array(e*9);for(let s=0;s<e*9;s+=9)for(let n=0;n<3;n++)t[s+n]=r[s+n],t[s+3+n]=r[s+3+n]-r[s+n],t[s+6+n]=r[s+6+n]-r[s+n];return{tris:t,part:new Uint32Array(e),origins:new Float32Array([0,0,0,1]),order:Uint32Array.from({length:e},(s,n)=>n)}}async function ot(){let r=globalThis.navigator?.gpu;if(!r)return null;let e=null;try{e=await r.requestAdapter({powerPreference:"high-performance"})}catch{return null}if(!e)return null;let t=e.info,s=e.limits,n=`${t?.vendor??""} ${t?.architecture??""} ${t?.device??""} ${t?.description??""}`,a=t?.isFallbackAdapter===!0||e.isFallbackAdapter===!0;return{adapter:e,software:a||/swiftshader|llvmpipe|lavapipe|basic render|warp|software/i.test(n),vendor:t?.vendor??"",architecture:t?.architecture??"",description:t?.description??"",limits:{maxStorageBufferBindingSize:s.maxStorageBufferBindingSize,maxBufferSize:s.maxBufferSize,maxStorageBuffersPerShaderStage:s.maxStorageBuffersPerShaderStage}}}function Dt(r){let e=r.adapter.limits;return r.adapter.requestDevice({requiredLimits:{maxStorageBufferBindingSize:Math.min(e.maxStorageBufferBindingSize,1<<30),maxBufferSize:Math.min(e.maxBufferSize,1<<30),maxStorageBuffersPerShaderStage:Math.min(e.maxStorageBuffersPerShaderStage,10)}})}var Rr=r=>Ft.split(`
`).filter(e=>!e.endsWith(r?" //plain":" //fx")).join(`
`).replace("STATE_VALUE",String(F)).replace("DAMP_VALUE",zt.toFixed(10)).replace("DAMP_AIR_BRAKE_VALUE",Bt.toFixed(10))+(r?Lt:""),$e=32;var Ce=64;var nt=8,Tr=r=>new Promise(e=>setTimeout(e,r)),at=80;function Pr(r,e=!0){let t=r instanceof Float32Array?Gt(r):r,s=Xt(t);if(s.depth>47)throw new Error("BVH too deep");let n=new ArrayBuffer(Math.max(1,s.triCount)*48),a=new Float32Array(n),i=new Uint32Array(n);for(let h=0;h<s.triCount;h++){let d=h*9,f=h*12;a[f]=s.tris[d],a[f+1]=s.tris[d+1],a[f+2]=s.tris[d+2],i[f+3]=s.part[h],a[f+4]=s.tris[d+3],a[f+5]=s.tris[d+4],a[f+6]=s.tris[d+5],i[f+7]=s.order[h],a[f+8]=s.tris[d+6],a[f+9]=s.tris[d+7],a[f+10]=s.tris[d+8]}let u=new Float32Array(s.nodes),o=new Uint32Array(u.buffer),c=new Uint32Array(8192);for(let h=3;h<o.length;h+=4)o[h]=s.links[h];return t.known&&c.set(t.known.bits),{nodes:u,tris:a,origins:t.origins,bits:c,known:t.known?{min:t.known.min,size:t.known.size,dims:t.known.dims}:null,flags:(e?1:0)|(t.known?2:0),count:s.triCount}}var Ue=class r{device;layout;#e;#t;#r;#s=null;#n=0;#a=null;#i;#o=new Map;#l=0;constructor(e,t,s,n){this.device=e,this.layout=t,this.#e=this.#r=s,this.#t=n,n.catch(()=>{}),this.#i=e.createBuffer({size:Ce*64,usage:GPUBufferUsage.UNIFORM})}static async create(e){let t="read-only-storage",s="storage",n="uniform",a=[t,t,t,s,n,t,s,n,n,t,n],i=e.createBindGroupLayout({entries:a.map((h,d)=>({binding:d,visibility:GPUShaderStage.COMPUTE,buffer:{type:h}}))}),u=async h=>{let d=Rr(h),f=e.createShaderModule({code:d}),y=(await f.getCompilationInfo()).messages.filter(w=>w.type==="error");if(y.length)throw new Error(y.slice(0,5).map(w=>`${w.lineNum}:${w.linePos} ${w.message} in ${d.split(`
`)[w.lineNum-1]?.trim().slice(0,160)}`).join(`
`));return e.createComputePipelineAsync({layout:e.createPipelineLayout({bindGroupLayouts:[i]}),compute:{module:f,entryPoint:"run"}})},o=await u(!1),c=new r(e,i,o,u(!0));c.#l=1/0;for(let h=0;h<6;h++){let d=performance.now();e.queue.submit([e.createCommandEncoder().finish()]),await e.queue.onSubmittedWorkDone(),c.#l=Math.min(c.#l,performance.now()-d)}return c}setWorld(e,t=!0){return this.useWorld(Pr(e,t))}async useWorld(e){let t=e.fx?await this.#t:this.#e,s=this.device.limits.maxStorageBufferBindingSize;if(e.tris.byteLength>s||e.nodes.byteLength>s||(e.fx?.words.byteLength??0)>s)throw new Error(`The track is too big for this GPU: ${e.count} triangles`);this.#y(),this.#r=t,this.#o.clear();let n=GPUBufferUsage.STORAGE;this.#s={nodes:this.#h(e.nodes,n),tris:this.#h(e.tris,n),origins:this.#h(e.origins,n),known:this.#h(e.bits,GPUBufferUsage.UNIFORM),fx:this.#h(e.fx?.words??new Uint32Array(32),n),numbers:this.#h(e.fx?.numbers??new Float32Array(2048),GPUBufferUsage.UNIFORM)},this.#a=e.known,this.#n=e.flags}async rollout(e){let{n:t,ticks:s}=e,n=e.gates??[],a=e.sampleEvery|0,i=new Uint8Array(e.keys.buffer,e.keys.byteOffset,e.keys.byteLength);if(i.length<t*s)throw new Error("not enough keys");if(n.length>Ce)throw new Error(`at most ${Ce} gates`);if(e.start.length!==F&&e.start.length!==t*F)throw new Error("bad start");let u=a>0?Math.floor(s/a):0,o=4+n.length+u*nt,c={n:t,final:new Float32Array(t*F),samples:new Float32Array(t*u*nt),samplesPer:u,gateTicks:new Uint32Array(t*n.length),flags:new Uint32Array(t),touchTick:new Uint32Array(t),touchTicks:new Uint32Array(t),gpuMs:0,submits:0},h=this.device.limits.maxStorageBufferBindingSize,d=Math.max(1,Math.min(t,Math.floor(h/Math.max(s,o*4,F*4)/$e)*$e));for(let f=0;f<t;f+=d)await this.#c(e,i,n,f,Math.min(d,t-f),o,c);return c}async#c(e,t,s,n,a,i,u){let o=this.device,c=GPUBufferUsage.STORAGE,h=GPUBufferUsage.COPY_SRC,d=GPUBufferUsage.COPY_DST,{ticks:f}=e,y=e.sampleEvery|0,w=[],v=b=>(w.push(b),b);try{let b=v(o.createBuffer({size:a*F*4,usage:c|h|d}));if(e.start.length===F){let x=new Float32Array(a*F);x.set(e.start);for(let P=1;P<a;P*=2)x.copyWithin(P*F,0,Math.min(P,a-P)*F);o.queue.writeBuffer(b,0,x)}else o.queue.writeBuffer(b,0,e.start,n*F,a*F);let k=v(this.#h(t.subarray(n*f,(n+a)*f),c)),U=v(o.createBuffer({size:a*i*4,usage:c|h})),R=v(o.createBuffer({size:at,usage:GPUBufferUsage.UNIFORM|d})),g=s.length?v(this.#d(s)):this.#i,p=this.#f(b,R,k,U,g),l=Math.ceil(a/$e),m=Math.max(1,e.maxTicksPerSubmit??1e3),S=Math.min(40,e.targetMs??5),A=0;for(;A<f;){e.signal?.throwIfAborted();let x=this.#o.get(l),P=Math.min(f-A,m,x?Math.max(1,Math.floor(x*S)):8);this.#p(R,{cars:a,ticks:P,firstTick:A,keyStride:f,sampleEvery:y,outStride:i,gates:s.length,base:0});let $=o.createCommandEncoder(),D=$.beginComputePass();D.setPipeline(this.#r),D.setBindGroup(0,p),D.dispatchWorkgroups(l),D.end();let be=performance.now();o.queue.submit([$.finish()]),await o.queue.onSubmittedWorkDone();let N=Math.max(.05,performance.now()-be);u.gpuMs+=N,u.submits++,this.#o.set(l,Math.min(P/Math.max(N-this.#l,N*.1),(x??8/S)*4)),A+=P;let ae=e.throttle??1,ie=Math.min(1,Math.max(.01,typeof ae=="function"?ae():ae));ie<1&&await Tr(N*(1/ie-1))}let[E,M]=await Promise.all([this.#m(b),this.#m(U)]);u.final.set(new Float32Array(E),n*F);let C=new Uint32Array(M),q=new Float32Array(M),z=s.length,G=u.samplesPer*nt;for(let x=0;x<a;x++){let P=x*i,$=n+x;u.flags[$]=C[P],u.touchTick[$]=C[P+1],u.touchTicks[$]=C[P+3];for(let D=0;D<z;D++)u.gateTicks[$*z+D]=C[P+4+D];G&&u.samples.set(q.subarray(P+4+z,P+4+z+G),$*G)}}finally{for(let b of w)b.destroy()}}createEnvs(e,t=[]){let s=e.length/F;if(!Number.isInteger(s)||s<1)throw new Error("bad starts");let n=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST,a=4+t.length,i=this.#h(e,n),u=this.device.createBuffer({size:s*4,usage:n}),o=this.device.createBuffer({size:s*a*4,usage:n}),c=this.device.createBuffer({size:at,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),h=this.#d(t),d=this.#f(i,c,u,o,h);return new it(this,{n:s,cars:i,actions:u,out:o,outStride:a,params:c,gates:h,group:d,pipeline:this.#r},f=>this.#p(c,{cars:s,ticks:f,firstTick:0,keyStride:0,sampleEvery:0,outStride:a,gates:t.length,base:0}),f=>this.#m(f))}entries(e,t){let s=this.#u(),n=[s.nodes,s.tris,s.origins,t?.cars,t?.params,t?.actions,t?.out,t?.gates,s.known,s.fx,s.numbers];return e.map(a=>({binding:a,resource:{buffer:n[a]}}))}destroy(){this.#y(),this.#i.destroy()}#u(){if(!this.#s)throw new Error("setWorld first");return this.#s}#f(e,t,s,n,a){let i=this.#u();return this.device.createBindGroup({layout:this.layout,entries:[i.nodes,i.tris,i.origins,e,t,s,n,a,i.known,i.fx,i.numbers].map((u,o)=>({binding:o,resource:{buffer:u}}))})}#p(e,t){let s=new ArrayBuffer(at),n=new Uint32Array(s),a=new Float32Array(s),i=this.#a;n.set([t.cars,t.ticks,t.firstTick,t.keyStride,t.sampleEvery,t.outStride,t.gates,this.#n]),i&&(a.set([i.min[0],i.min[1],i.min[2],i.size],8),n.set([i.dims[0],i.dims[1],i.dims[2],0],12)),n[16]=t.base,this.device.queue.writeBuffer(e,0,s)}#d(e){let t=new Float32Array(Ce*16);return e.forEach((s,n)=>{let a=n*16,i=s.rot??[1,0,0,0,1,0,0,0,1];for(let u=0;u<3;u++){t[a+u]=s.center[u];for(let o=0;o<3;o++)t[a+4+u*4+o]=i[o*3+u];t[a+7+u*4]=s.half[u]}}),this.#h(t,GPUBufferUsage.UNIFORM)}#h(e,t){let s=this.device.createBuffer({size:Math.max(16,Math.ceil(e.byteLength/4)*4),usage:t|GPUBufferUsage.COPY_DST,mappedAtCreation:!0});return new Uint8Array(s.getMappedRange()).set(new Uint8Array(e.buffer,e.byteOffset,e.byteLength)),s.unmap(),s}async#m(e){let t=this.device.createBuffer({size:e.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),s=this.device.createCommandEncoder();s.copyBufferToBuffer(e,0,t,0,e.size),this.device.queue.submit([s.finish()]),await t.mapAsync(GPUMapMode.READ);let n=t.getMappedRange().slice(0);return t.destroy(),n}#y(){if(this.#s){for(let e of Object.values(this.#s))e.destroy();this.#s=null}}},it=class{constructor(e,t,s,n){this.sim=e;this.setTicks=s;this.readBuffer=n;this.#e=t,this.n=t.n,this.cars=t.cars,this.actions=t.actions,this.out=t.out,this.outStride=t.outStride,this.params=t.params,this.gates=t.gates}sim;setTicks;readBuffer;n;cars;actions;out;outStride;params;gates;#e;#t=0;encodeStep(e,t){t!==this.#t&&(this.setTicks(t),this.#t=t);let s=e.beginComputePass();s.setPipeline(this.#e.pipeline),s.setBindGroup(0,this.#e.group),s.dispatchWorkgroups(Math.ceil(this.n/$e)),s.end()}envStep(e){let t=this.sim.device.createCommandEncoder();this.encodeStep(t,e),this.sim.device.queue.submit([t.finish()])}setActions(e,t=0){this.sim.device.queue.writeBuffer(this.actions,t*4,e)}setStates(e,t=0){let s=e.length/F;this.sim.device.queue.writeBuffer(this.cars,t*F*4,e),this.sim.device.queue.writeBuffer(this.out,t*this.outStride*4,new Uint32Array(s*this.outStride))}async readStates(){return new Float32Array(await this.readBuffer(this.cars))}async readOut(){return new Uint32Array(await this.readBuffer(this.out))}destroy(){for(let e of[this.cars,this.actions,this.out,this.params,this.gates])e.destroy()}};var Nt=`// One part of a PPO step for the two small networks: the same sums as Student.grad and Adam.step do on the processor.
struct U {
  n: u32, m: u32,          // inputs and outputs of the layer
  w: u32,                  // where its weights start (rows by output, then the biases)
  a: u32, z: u32,          // where its inputs and outputs start in net
  count: u32, first: u32,  // samples in this part, and the first in order
  last: u32,               // 1: the layer has no curve after it
  copy: u32, slot: u32, total: u32, net: u32, // net: floats in each of net's three planes
  clip: f32, entropy: f32, rate: f32, b1: f32,
  b2: f32, most: f32, v: u32, sight: u32, // v: where the value network's answer is
}
@group(0) @binding(0) var<storage, read_write> w: array<f32>;
@group(0) @binding(1) var<storage, read_write> opt: array<f32>;  // gradient, then Adam's two averages
@group(0) @binding(2) var<storage, read_write> net: array<f32>;  // after the curve, before it, error coming back
@group(0) @binding(3) var<storage, read> x: array<f32>;
@group(0) @binding(4) var<storage, read> what: array<vec4f>;     // action, log chance then, advantage, return
@group(0) @binding(5) var<storage, read> order: array<u32>;
@group(0) @binding(6) var<storage, read_write> stats: array<f32>;
@group(0) @binding(7) var<uniform> P: U;

fn curve(v: f32) -> f32 { let t = clamp(v, -3.0, 3.0); let q = t * t; return t * (27.0 + q) / (27.0 + 9.0 * q); }
fn slope(v: f32) -> f32 {
  if (abs(v) >= 3.0) { return 0.0; }
  let q = v * v; let d = 27.0 + 9.0 * q;
  return ((27.0 + 3.0 * q) * d - 18.0 * q * (27.0 + q)) / (d * d);
}

@compute @workgroup_size(64) fn load(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 4194240u;
  if (i >= P.count * P.sight) { return; }
  net[P.a + i] = x[order[P.first + i / P.sight] * P.sight + i % P.sight];
}

@compute @workgroup_size(64) fn forward(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 4194240u;
  if (i >= P.count * P.m) { return; }
  let b = i / P.m; let j = i % P.m;
  let row = P.w + j * P.n; let at = P.a + b * P.n;
  var s = w[P.w + P.n * P.m + j];
  for (var k = 0u; k < P.n; k++) { s += w[row + k] * net[at + k]; }
  net[P.net + P.z + i] = s;
  net[P.z + i] = select(curve(s), s, P.last == 1u);
}

@compute @workgroup_size(64) fn loss(@builtin(global_invocation_id) id: vec3u) {
  let b = id.x;
  if (b >= P.count) { return; }
  let o = P.z + b * P.m; let t = what[order[P.first + b]]; let act = u32(t.x);
  var top = net[o]; var sum = 0.0; var h = 0.0; var right = 0u;
  for (var i = 1u; i < P.m; i++) { if (net[o + i] > top) { top = net[o + i]; right = i; } }
  var p: array<f32, 16>;
  for (var i = 0u; i < P.m; i++) { p[i] = exp(net[o + i] - top); sum += p[i]; }
  for (var i = 0u; i < P.m; i++) { p[i] /= sum; h -= p[i] * log(p[i] + 1e-12); }
  let lp = log(p[act] + 1e-12);
  var push = -1.0; var kl = 0.0;
  if (P.copy == 0u) {
    let ratio = exp(min(20.0, lp - t.y));
    let held = select((ratio < 1.0 - P.clip), (ratio > 1.0 + P.clip), (t.z > 0.0));
    push = select(-t.z * ratio, 0.0, held);
    kl = ratio - 1.0 - (lp - t.y);
  }
  let e = 2u * P.net + o;
  for (var i = 0u; i < P.m; i++) { net[e + i] = push * (select(0.0, 1.0, i == act) - p[i]) + P.entropy * p[i] * (log(p[i] + 1e-12) + h); }
  let d = net[P.v + b] - t.w;
  net[2u * P.net + P.v + b] = clamp(d, -1.0, 1.0);
  // In the sights' own error space, which nothing else needs.
  let q = 2u * P.net + b * 4u;
  net[q] = h; net[q + 1u] = kl; net[q + 2u] = d * d; net[q + 3u] = select(0.0, 1.0, right == act);
}

@compute @workgroup_size(64) fn back(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 4194240u;
  if (i >= P.count * P.n) { return; }
  let b = i / P.n; let k = i % P.n; let e = 2u * P.net + P.z + b * P.m;
  var s = 0.0;
  for (var j = 0u; j < P.m; j++) { s += net[e + j] * w[P.w + j * P.n + k]; }
  net[2u * P.net + P.a + i] = s * slope(net[P.net + P.a + i]);
}

@compute @workgroup_size(64) fn grad(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 4194240u;
  if (i >= (P.n + 1u) * P.m) { return; }
  let bias = i >= P.n * P.m; let j = select(i / P.n, i - P.n * P.m, bias); let k = i % P.n;
  let e = 2u * P.net + P.z + j;
  var s = 0.0;
  if (bias) { for (var b = 0u; b < P.count; b++) { s += net[e + b * P.m]; } }
  else { for (var b = 0u; b < P.count; b++) { s += net[e + b * P.m] * net[P.a + b * P.n + k]; } }
  opt[P.w + i] = s / f32(P.count);
}

var<workgroup> part: array<vec4f, 64>;
// The gradient's length and the part's figures, each thread adding up a share of them.
@compute @workgroup_size(64) fn sums(@builtin(local_invocation_index) t: u32) {
  var g = 0.0; var s = vec4f();
  for (var i = t; i < P.total; i += 64u) { g += opt[i] * opt[i]; }
  for (var b = t; b < P.count; b += 64u) { let q = 2u * P.net + b * 4u; s += vec4f(net[q], net[q + 1u], net[q + 2u], net[q + 3u]); }
  part[t] = s;
  workgroupBarrier();
  if (t == 0u) { var a = vec4f(); for (var i = 0u; i < 64u; i++) { a += part[i]; } let o = P.slot * 8u; stats[o] = a.x; stats[o + 1u] = a.y; stats[o + 2u] = a.z; stats[o + 3u] = a.w; }
  workgroupBarrier();
  part[t] = vec4f(g, 0.0, 0.0, 0.0);
  workgroupBarrier();
  if (t == 0u) { var a = 0.0; for (var i = 0u; i < 64u; i++) { a += part[i].x; } stats[P.slot * 8u + 4u] = sqrt(a); }
}

@compute @workgroup_size(64) fn adam(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.total) { return; }
  let len = stats[P.slot * 8u + 4u];
  if (!(len < 1e30)) { return; }
  let d = opt[i] * select(1.0, P.most / len, len > P.most); let m = P.total + i; let v = 2u * P.total + i;
  opt[m] = 0.9 * opt[m] + 0.1 * d;
  opt[v] = 0.999 * opt[v] + 0.001 * d * d;
  w[i] -= P.rate * P.b1 * opt[m] / (sqrt(opt[v] * P.b2) + 1e-6);
}
`;var qt=["load","forward","loss","back","grad","sums","adam"],Mr=8192,Ot=20,lt=256,Xe=class r{#e;#t;#r;#s;#n;#a;#i;#o=null;#l=null;#c=0;#u=0;constructor(e,t,s,n){this.#e=e,this.#t=t,this.#r=s,this.#s=n,this.#n=n.reduce((i,u)=>i+u.slice(1).reduce((o,c,h)=>o+(u[h]+1)*c,0),0);let a=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC;this.#a=e.createBuffer({size:this.#n*4,usage:a}),this.#i=e.createBuffer({size:this.#n*12,usage:a})}static async create(e,t){let s=o=>o===7?{type:"uniform",hasDynamicOffset:!0,minBindingSize:Ot*4}:{type:o>=3&&o<=5?"read-only-storage":"storage"},n=e.createBindGroupLayout({entries:Array.from({length:8},(o,c)=>({binding:c,visibility:GPUShaderStage.COMPUTE,buffer:s(c)}))}),a=e.createShaderModule({code:Nt}),i=e.createPipelineLayout({bindGroupLayouts:[n]}),u=await Promise.all(qt.map(o=>e.createComputePipelineAsync({layout:i,compute:{module:a,entryPoint:o}})));return new r(e,n,Object.fromEntries(qt.map((o,c)=>[o,u[c]])),t)}#f(e,t=GPUBufferUsage.STORAGE){let s=this.#e.createBuffer({size:Math.max(16,e.byteLength),usage:t|GPUBufferUsage.COPY_DST});return this.#e.queue.writeBuffer(s,0,e),s}weights(e){this.#e.queue.writeBuffer(this.#a,0,e),this.#e.queue.writeBuffer(this.#i,0,new Float32Array(this.#n*3)),this.#u=0}async read(){return new Float32Array(await this.#p(this.#a))}async#p(e){let t=this.#e.createBuffer({size:e.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),s=this.#e.createCommandEncoder();s.copyBufferToBuffer(e,0,t,0,e.size),this.#e.queue.submit([s.finish()]),await t.mapAsync(GPUMapMode.READ);let n=t.getMappedRange().slice(0);return t.destroy(),n}lessons(e,t,s,n=1/0){this.#d();let a=e.reduce((h,d)=>h+d.n,0),i=this.#s[0][0],u=new Float32Array(a*i),o=new Float32Array(a*4),c=0;for(let h of e){u.set(h.x.subarray(0,h.n*i),c*i);for(let d=0;d<h.n;d++,c++)o[c*4]=h.a[d],o[c*4+1]=h.p[d],o[c*4+2]=Math.max(-n,Math.min(n,(h.adv[d]-t)/s)),o[c*4+3]=h.ret[d]}this.#o={n:a,x:this.#f(u),what:this.#f(o),order:this.#f(new Uint32Array(a))}}async pass(e,t){let s=this.#o,n=this.#e,a=s.n,i=Math.max(e.parts,Math.ceil(a/Mr)),u=new Uint32Array(a),o=Math.ceil(a/i);for(let l=0;l<a;l++)u[l]=l;for(let l=a-1;l>0;l--){let m=Math.floor(t()*(l+1)),S=u[l];u[l]=u[m],u[m]=S}n.queue.writeBuffer(s.order,0,u);let c=this.#s[0][0]*o,h=0,d=[];this.#s.forEach((l,m)=>{let S=0;for(let A=1;A<l.length;A++)d.push({n:l[A-1],m:l[A],w:h,a:S,z:c,first:A===1,last:A===l.length-1,net:m}),h+=(l[A-1]+1)*l[A],S=c,c+=l[A]*o}),this.#c<c&&(this.#l?.destroy(),this.#l=n.createBuffer({size:c*12,usage:GPUBufferUsage.STORAGE}),this.#c=c);let f=d.find(l=>l.last&&l.net===0),y=d.find(l=>l.last&&l.net===1),w=[{step:"load",l:d[0],size:l=>l*d[0].n},...d.map(l=>({step:"forward",l,size:m=>m*l.m})),{step:"loss",l:f,size:l=>l},...[...d].reverse().filter(l=>!l.first).map(l=>({step:"back",l,size:m=>m*l.n})),...d.map(l=>({step:"grad",l,size:()=>(l.n+1)*l.m})),{step:"sums",l:f,size:()=>1},{step:"adam",l:f,size:()=>this.#n}],v=new Uint32Array(i*w.length*lt/4),b=new Float32Array(v.buffer);for(let l=0,m=0;l<i;l++){let S=Math.floor(a*l/i),A=Math.floor(a*(l+1)/i)-S;this.#u++;for(let{l:E}of w)v.set([E.n,E.m,E.w,E.a,E.z,A,S,E.last?1:0,e.copy?1:0,l,this.#n,c],m),b.set([e.clip,e.entropy,e.rate,1/(1-.9**this.#u),1/(1-.999**this.#u),e.most],m+12),v[m+18]=y.z,v[m+19]=this.#s[0][0],m+=lt/4}let k=this.#f(v,GPUBufferUsage.UNIFORM),U=n.createBuffer({size:i*32,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),R=n.createBindGroup({layout:this.#t,entries:[this.#a,this.#i,this.#l,s.x,s.what,s.order,U,k].map((l,m)=>({binding:m,resource:m===7?{buffer:l,size:Ot*4}:{buffer:l}}))});for(let l=0,m=0;l<i;){let S=n.createCommandEncoder(),A=S.beginComputePass();for(let E=0;E<16&&l<i;E++,l++){let M=Math.floor(a*(l+1)/i)-Math.floor(a*l/i);for(let{step:C,size:q}of w){let z=Math.ceil(q(M)/64);A.setPipeline(this.#r[C]),A.setBindGroup(0,R,[m]),A.dispatchWorkgroups(Math.min(z,65535),Math.ceil(z/65535)),m+=lt}}A.end(),n.queue.submit([S.finish()])}let g=new Float32Array(await this.#p(U)),p={n:a,entropy:0,kl:0,value:0,right:0};for(let l=0;l<i;l++)p.entropy+=g[l*8]/a,p.kl+=g[l*8+1]/a,p.value+=g[l*8+2]/a,p.right+=g[l*8+3]/a;return k.destroy(),U.destroy(),p}#d(){this.#o&&(this.#o.x.destroy(),this.#o.what.destroy(),this.#o.order.destroy(),this.#o=null)}destroy(){this.#d(),this.#l?.destroy(),this.#a.destroy(),this.#i.destroy()}};var Fe=class r{#e;name;#t=null;#r=null;#s=null;constructor(e){this.#e=e,this.name=[e.vendor,e.description||e.architecture].filter(Boolean).join(" ").slice(0,40)||"found"}static async find(){let e=await Promise.race([ot(),new Promise(t=>setTimeout(t,2500,null))]);return e&&!e.software?new r(e):null}async#n(e){let t=this.#r;return t&&await Promise.race([t.lost.then(()=>!0),new Promise(n=>setTimeout(n,300,!1))])?"The GPU stopped answering":String(e?.message??e)}twin(){return new r(this.#e)}#a(){return this.#t??=(async()=>{let e=await Dt({...this.#e,adapter:(await ot())?.adapter??this.#e.adapter});return this.#r=e,e.lost.then(()=>{this.#t=null,this.#i.clear(),this.#l=!1}),Ue.create(e)})().catch(e=>{throw this.#t=null,e})}#i=new Map;#o=null;#l=!1;clear(){for(let e of this.#i.values())for(let t of e)t?.destroy();this.#i.clear(),this.#o?.destroy(),this.#o=null,this.#l=!1}async mind(e,t){let s=this.#o=await Xe.create((await this.#a()).device,e);return{weights:n=>s.weights(n),lessons:(...n)=>s.lessons(...n),read:()=>s.read(),pass:async(n,a)=>{let i=performance.now(),u=await s.pass(n,a),o=t();return o<1&&await new Promise(c=>setTimeout(c,(performance.now()-i)*(1/o-1))),u}}}#c=Promise.resolve();#u=new AbortController;halt(){this.#u.abort()}warm(){this.#a().catch(()=>{})}serve(e,t){e.on("cars",async s=>{try{let n=await this.#a();if(s.world&&(await n.useWorld(s.world),this.#l=!0),s.make){if(!this.#l)throw new Error("The GPU has no track");let u=this.#i.get(e)??[];u[s.group]?.destroy(),u[s.group]=n.createEnvs(s.make),this.#i.set(e,u)}let a=this.#i.get(e)?.[s.group];if(!a)throw new Error("The GPU stopped answering");if(s.states&&s.at.forEach((u,o)=>a.setStates(s.states.subarray(o*F,(o+1)*F),u)),!s.ticks)return e.post({tas:"gpuDid",n:s.n,out:null,cars:new Float32Array(0),why:""});a.setActions(s.keys);for(let u=s.ticks;u>0;u-=100)a.envStep(Math.min(u,100));let i=await a.readStates();e.post({tas:"gpuDid",n:s.n,out:null,cars:i,why:""},[i.buffer])}catch(n){e.post({tas:"gpuDid",n:s.n,out:null,why:await this.#n(n)})}}),e.on("gpuDo",async s=>{s.world&&(this.#u.abort(),this.#u=new AbortController);let{signal:n}=this.#u,a=this.#c,i=()=>{};this.#c=new Promise(u=>i=u);try{await a;let u=await this.#a();if(n.throwIfAborted(),s.world)await u.useWorld(s.world),this.#s=e;else if(this.#s!==e)throw new Error("The GPU was taken for something else");if(!s.job)return e.post({tas:"gpuDid",n:s.n,out:null,why:""});let o=await u.rollout({...s.job,signal:n,...t?{throttle:t}:{}});e.post({tas:"gpuDid",n:s.n,out:o,why:""},[o.final.buffer,o.samples.buffer,o.gateTicks.buffer,o.flags.buffer,o.touchTick.buffer,o.touchTicks.buffer])}catch(u){e.post({tas:"gpuDid",n:s.n,out:null,why:n.aborted?"Stopped":await this.#n(u)})}finally{i()}})}};var Cr=r=>({set:async e=>{await r.ask({tas:"ai",job:e},"ai")},copy:async()=>(await r.ask({tas:"copy"},"copy")).n,drive:async(e,t,s)=>(await r.ask({tas:"drive",w:e,decisions:t,exam:s},"drive")).got,grad:async e=>(await r.ask({tas:"grad",job:e},"grad")).got,follow:async e=>{await r.ask({tas:"follow",trail:e},"follow")}}),$r=128,ze=class{#e;#t=[];#r=null;going=!1;note="";turns=[];best=null;solo=null;brain=null;par=-1;limits;set;#s=0;card=null;onGpu=!1;gpuNote="";onChange=()=>{};constructor(e,t,s){this.#e=e,this.limits=t,this.set=s}caps(){for(let e of this.#t)e.post({tas:"duty",duty:this.limits.cpu/100}),e.post({tas:"load",load:this.#n()})}#n=()=>this.limits.gpuLoad/100;async#a(e,t){if(this.gpuNote="",this.onGpu=!1,!(!this.card||!this.limits.gpu)){this.card.clear();for(let s=0;s<this.#t.length;s++){let n=this.#t[s];this.card.serve(n);let a=await n.ask({tas:"aiGpu",cars:$r,world:s===0,load:this.#n()},"aiGpu");if(a.why||a.drift>.3){this.gpuNote=a.why?`${a.why}. Practising on the processor.`:"The graphics card\u2019s copy of the physics is too far off on this track, so the AI practises on the processor instead. It learns the same, only slower.";for(let i of e)delete i.practise;return}e[s].practise=async(i,u)=>(await n.ask({tas:"practise",w:i,decisions:u},"practise")).got}try{let s=Le(t.set.hidden);t.mind=await this.card.mind([s.policy,s.value],()=>this.#n()),e.forEach((n,a)=>n.lessons=async()=>(await this.#t[a].ask({tas:"lessons"},"lessons")).got)}catch{}this.onGpu=!0}}start(e){let t=this.#i;this.#i=t.then(()=>this.#o(e))}#i=Promise.resolve();async#o(e){let t=this.limits.threads,s=++this.#s,n=()=>this.going&&s===this.#s;this.going=!0,this.note="Starting workers",this.onChange();try{for(;this.#t.length>t;)this.#t.pop().close();for(;this.#t.length<t&&n();){let d=await Promise.all(Array.from({length:Math.min(4,t-this.#t.length)},()=>this.#e.make()));if(!n()){for(let f of d)f.close();return}this.#t.push(...d),this.note=`Starting workers, ${this.#t.length} of ${t}`,this.onChange()}if(!n())return;this.caps();let a=null,i=new Uint8Array(0);if(e)a=Mt(e.states,e.keys.length),i=e.keys,this.par=e.finish;else{this.note="Looking for a way to the finish",this.onChange();let d=await this.#t[0].ask({tas:"way"},"way");if(!d.route)throw new Error("It found no way to the finish by itself. Let it learn from a car that finishes.");a=d.route,this.par=-1}let u={...this.set},o=this.brain?.hidden===u.hidden&&this.brain.every===u.every?this.brain:null,c=this.#t.map(Cr),h=this.#r=new Me(c,a,i,o?{...u,copy:!1}:u,o,Math.random()*1e6|0);this.note="",this.turns=[],this.best=this.solo=null,h.onTurn=d=>{this.turns.push(d),this.turns.length>2e3&&this.turns.splice(0,500),this.brain={hidden:u.hidden,every:u.every,w:h.w},this.onChange()},h.onBest=()=>{this.best=h.best,this.solo=h.solo,this.shown&&this.onBest(this.shown),this.onChange()},h.ready=async()=>{this.card&&this.limits.gpu&&(this.note="Getting the graphics card ready. The first time on a track can take a minute."),this.onChange(),await this.#a(c,h),this.note="",this.onChange()},await h.run()}catch(a){n()&&(this.note=String(a.message))}s===this.#s&&(this.going=!1,this.onChange())}get shown(){let e=this.best;return e&&e.finish>=0&&(this.par<0||e.finish<this.par)&&(!this.solo||this.solo.finish<0||e.finish<this.solo.finish)?e:this.solo}onBest=()=>{};stop(){this.going=!1,this.#s++,this.#r?.stop(),this.onChange()}rest(){this.stop();for(let e of this.#t.splice(0))e.close();this.card?.clear()}forget(){this.rest(),this.brain=null,this.turns=[],this.best=this.solo=null,this.onChange()}get crew(){return this.#t.length}};var he=class{buf=new Uint8Array(1<<20);n=0;room(e){if(this.n+e<=this.buf.length)return;let t=new Uint8Array(Math.max(this.buf.length*2,this.n+e));t.set(this.buf.subarray(0,this.n)),this.buf=t}u8(...e){this.room(e.length);for(let t of e)this.buf[this.n++]=t}bytes(e){this.room(e.length),this.buf.set(e,this.n),this.n+=e.length}u32(e){this.room(5);do{let t=e&127;e>>>=7,this.buf[this.n++]=e?t|128:t}while(e)}s32(e){for(this.room(5);;){let t=e&127;if(e>>=7,e===0&&!(t&64)||e===-1&&t&64){this.buf[this.n++]=t;return}this.buf[this.n++]=t|128}}name(e){this.u32(e.length);for(let t=0;t<e.length;t++)this.u8(e.charCodeAt(t))}done(){return this.buf.slice(0,this.n)}},K=127,de=126,ut=125,ct=124,Ur={54:K,55:de,56:ut,57:ct,58:K,59:K,60:de,61:de,62:de};function Ht(r){let e=0,t=()=>{let g=0,p=0,l;do l=r[e++],g|=(l&127)<<p,p+=7;while(l&128);return g>>>0},s=()=>{let g=t();e+=g},n=()=>{for(;r[e++]&128;);},a=[];for(e=8;e<r.length;){let g=r[e++],p=t();a.push({id:g,from:e,to:e+p}),e+=p}let i=[],u=0,o=0,c=0,h=[],d=[];for(let g of a)if(e=g.from,g.id===1)for(let p=t();p--;){if(r[e++]!==96)throw new Error("wasm: a type is not a function");let l=t();i.push(l),e+=l,s()}else if(g.id===2)for(let p=t();p--;){s(),s();let l=r[e++];if(l===0)d.push(t()),u++;else if(l===3)e+=2,o++;else{l===1&&e++;let m=t();t(),m&1&&t()}}else if(g.id===3)for(let p=t();p--;)h.push(t());else g.id===6&&(c=t());let f=i.length,y=u+h.length,w=o+c,v=w+1,b=new he;b.bytes(r.subarray(0,8));let k=(g,p)=>{b.u8(g),b.u32(p.n),b.bytes(p.buf.subarray(0,p.n))};for(let g of a){e=g.from;let p=new he;if(g.id===1)p.u32(t()+1),p.bytes(r.subarray(e,g.to)),p.u8(96,2,K,K,0),k(1,p);else if(g.id===3)p.u32(t()+1),p.bytes(r.subarray(e,g.to)),p.u32(f),k(3,p);else if(g.id===6)p.u32(t()+2),p.bytes(r.subarray(e,g.to)),p.u8(K,1,65),p.s32(16),p.u8(11,K,1,65),p.s32(31),p.u8(11),k(6,p);else if(g.id===7){p.u32(t()+3),p.bytes(r.subarray(e,g.to));for(let[l,m]of[["tas_mb",w],["tas_sh",v],["tas_sp",0]])p.name(l),p.u8(3),p.u32(m);k(7,p)}else if(g.id===10){let l=t();p.u32(l+1);for(let S=0;S<l;S++){let A=t(),E=e+A,M=U(i[h[S]],E);p.u32(M.n),p.bytes(M.buf.subarray(0,M.n)),e=E}let m=R();p.u32(m.n),p.bytes(m.buf.subarray(0,m.n)),k(10,p)}else b.u8(g.id),b.u32(g.to-g.from),b.bytes(r.subarray(g.from,g.to))}return b.done();function U(g,p){let l=new he,m=t(),S=e,A=g;for(let G=m;G--;)A+=t(),e++;l.u32(m+4),l.bytes(r.subarray(S,e)),l.u8(3,K,1,de,1,ut,1,ct);let E=A,M={[K]:A+1,[de]:A+3,[ut]:A+4,[ct]:A+5},C=A+2,q=e,z=G=>{l.bytes(r.subarray(q,G))};for(;e<p;){let G=e,x=r[e++],P=Ur[x];if(P){n();let $=t();z(G);let D=M[P];l.u8(33),l.u32(D),l.u8(33),l.u32(E),l.u8(35),l.u32(w),l.u8(32),l.u32(E),$&&(l.u8(65),l.s32($|0),l.u8(106)),l.u8(35),l.u32(v),l.u8(118,106,65,1,58,0,0,32),l.u32(E),l.u8(32),l.u32(D),q=G;continue}if(x>=40&&x<=53)n(),n();else if(x===2||x===3||x===4)n();else if(x>=32&&x<=36||x===12||x===13||x===16||x===65||x===66||x===210)n();else if(x===17)n(),n();else if(x===14)for(let $=t()+1;$--;)n();else if(x===67)e+=4;else if(x===68)e+=8;else if(x===63||x===64)e++;else if(x===28)s();else if(x===252){let $=t();if($===10||$===11)z(G),l.u8(33),l.u32(C),l.u8(33),l.u32(M[K]),l.u8(34),l.u32(E),l.u8(32),l.u32(C),l.u8(16),l.u32(y),l.u8(32),l.u32(E),l.u8(32),l.u32(M[K]),l.u8(32),l.u32(C),q=G,e+=$===10?2:1;else if($>7)throw new Error("wasm: bulk operation "+$)}else if(x===253||x===254)throw new Error("wasm: vector or atomic code")}return z(p),l}function R(){let g=new he;return g.u32(0),g.u8(32,1,69,4,64,15,11),g.u8(32,0,32,1,106,65,1,107,35),g.u32(v),g.u8(118,33,1,32,0,35),g.u32(v),g.u8(118,33,0,3,64,35),g.u32(w),g.u8(32,0,106,65,1,58,0,0),g.u8(32,0,65,1,106,34,0,32,1,77,13,0,11,11),g}}var pe=globalThis,O=()=>pe.TAS,me=()=>pe.TASBrute,Wt=()=>pe.TASInputs,Be=()=>pe.TASBruteCore,jt=()=>pe.__tasGame,xe=()=>pe.__tasHost;var ft=class{#e;#t;#r=[];#s=new Map;dead=!1;onError=()=>{};constructor(e){let t=jt();self.__tasWorkerName="tas-ai";try{this.#e=new t.SimulationWorker(!1,t.trackParts,t.loader)}finally{self.__tasWorkerName=null}this.#t=this.#e.__tasWorker(),this.#t.addEventListener("message",s=>{let n=s.data;if(!n||typeof n.tas!="string")return;if(n.tas==="error")return this.#n(n.text);let a=this.#r.findIndex(i=>i.tas===n.tas);a>=0?this.#r.splice(a,1)[0].done(n):this.#s.get(n.tas)?.(n)}),this.#t.addEventListener("error",s=>this.#n(s.message||"A physics worker stopped")),this.#t.postMessage({tas:"module",module:e})}payload(){let e=null;this.#t.postMessage=t=>{e=t};try{let t=O();t.api.spawn(this.#e,t.api.cars()[0].settings.recording,()=>{})}finally{delete this.#t.postMessage}if(!e)throw new Error("The track could not be read");return e}#n(e){for(let t of this.#r.splice(0))t.fail(new Error(e));this.onError(e)}post(e,t=[]){this.dead||this.#t.postMessage(e,t)}ask(e,t){return new Promise((s,n)=>{if(this.dead)return n(new Error("Stopped"));this.#r.push({tas:t,done:s,fail:n}),this.post(e)})}on(e,t){this.#s.set(e,t)}close(){this.dead=!0,this.onError=()=>{},this.#e.dispose(),this.#n("Stopped")}},Kt=null,Xr=()=>Kt??=fetch("polytrack_physics.wasm").then(async r=>{if(!r.ok)throw new Error("The physics did not load");return WebAssembly.compile(Ht(new Uint8Array(await r.arrayBuffer())))}).catch(r=>{throw Kt=null,r}),Ge=class{#e=null;async make(){let e=new ft(await Xr());try{await e.ask({tas:"init",parts:self.__tasParts},"ready");let t=await e.ask({tas:"track",payload:this.#e??=e.payload()},"track");if(t.why)throw new Error(t.why)}catch(t){throw e.close(),t}return e}};var De=r=>({clean:r.clean,hits:r.hits,value:r.value,time:Number.isFinite(r.T)?r.T:-1,speed:r.V,distance:0}),Vt=r=>({at:r.c,turn:r.rot,size:r.size});function Fr(r){let e=me(),t=e.model.settings,s=e.model.objectives,n=s.filter(o=>o.enabled&&o.kind==="box"&&o.nogo).map(o=>({id:o.id,name:"",on:!0,box:Vt(o)})),a=o=>({id:o.ids[0],name:"",on:!0,ways:s.filter(c=>o.ids.includes(c.id)).map(c=>c.kind==="box"?{kind:"box",box:Vt(c)}:c.kind==="cp"?{kind:"cp",n:c.k}:{kind:"finish"})}),i={goals:r.groups.map(a),noGo:n,near:r.near?a(r.near):void 0,scoring:{alpha:r.alpha,when:r.scoreMode==="hit"?"arrival":"check",speed:r.speed==="signed"?"signed":"raw"}},u=r.weights;return{keys:Be().statesOf(r.base,0,r.C-1),from:r.S,to:r.E+1,check:r.C,plan:i,seed:r.id,worth:0,cost:r.cost,changes:{combos:r.inputs.map(o=>({keys:o.bits,swap:o.toggle,insert:o.insert,shift:o.shift,only:o.ranges&&o.ranges.map(([c,h])=>[Math.min(c,h),Math.max(c,h)+1])})),weight:{swap:u.toggle,insert:u.insert,shift:u.shift,slide:u.shift/2,flip:u.insert/2,mix:.5,drop:u.drop},insert:t.insert,shift:t.shift,per:t.per,learn:!0}}}var Ne=class{#e;#t;#r=null;#s=null;tries=0;rate=0;note="";drift=-1;going=!1;load=1;duty=1;onChange=()=>{};constructor(e,t){this.#e=e,this.#t=t}warm(){this.#t.warm()}caps(e,t){this.duty=e,this.load=t,this.#r?.then(s=>{s.post({tas:"duty",duty:e}),s.post({tas:"load",load:t})},()=>{})}async start(e){this.stop();let t=!0,s=[];this.#s=()=>{t=!1;for(let a of s)a()},this.tries=this.rate=0,this.note="",this.going=!0,this.onChange();let n=a=>{t&&(this.note=`${a}. The processor goes on alone.`,this.stop())};try{let a=Fr(e),i=await(this.#r??=this.#e.make().then(f=>(this.#t.serve(f,()=>this.load),f)));if(!t)return;i.onError=n,s.push(()=>{i.post({tas:"stop"}),this.#t.halt()}),i.post({tas:"duty",duty:this.duty});let u=()=>e.threads.filter(f=>!f.done),o=performance.now(),c=e.id,h=0;i.on("gpu",f=>{if(!t||f.id!==c)return;if(f.why)return n(f.why);if(this.tries+=f.tries,this.rate=this.tries/(performance.now()-o)*1e3,this.drift=f.drift,f.drift>3)return n("The graphics card\u2019s copy of the physics is too far off here");let y=u(),w=y.map(()=>[]);if(y.length)for(let v of f.picks)w[h++%y.length].push(v);w.forEach((v,b)=>v.length&&y[b].worker.postMessage({__tas:"brute-picks",id:c,list:v})),this.onChange()});for(let f of e.threads){let y=w=>{let v=w.data;if(!(!t||v?.id!==c))if(v.__tas==="brute-tried"){let b=v.list.filter(k=>k.score).map(k=>({keys:k.win,score:De(k.score)}));i.post({tas:"elite",id:c,list:b,n:v.list.length})}else v.__tas==="brute-found"&&i.post({tas:"elite",id:c,n:0,list:[{keys:v.win,score:De(v.score)}]})};f.worker.addEventListener("message",y),s.push(()=>f.worker.removeEventListener("message",y))}i.post({tas:"gpu",id:c,job:a,want:Math.max(8,e.threads.length*6),load:this.load});let d=[];e.baseScore&&d.push({keys:a.keys.slice(a.from,a.to),score:De(e.baseScore)}),e.best?.win&&d.push({keys:e.best.win,score:De(e.best.score)}),d.length&&i.post({tas:"elite",id:c,n:0,list:d})}catch(a){this.#r=null,n(String(a?.message??a))}}skip(e){this.stop(),this.tries=this.rate=0,this.note=e,this.onChange()}stop(){let e=this.#s;this.#s=null,this.going=!1,e?.(),this.onChange()}rest(){this.stop(),this.#r?.then(e=>e.close(),()=>{}),this.#r=null,this.#t.clear()}};var Jt="tas-lab",dt=Math.max(1,navigator.hardwareConcurrency||4),Br=200,ye=(r,e,t,s)=>typeof r=="number"&&Number.isFinite(r)?Math.min(t,Math.max(e,r)):s,Yt={hidden:[16,256],every:[5,100],long:[1,60],lost:[3,200],batch:[1e3,5e5],gpuBatch:[1e3,1e6],passes:[1,20],parts:[1,64],rate:[1e-5,.01],clip:[.05,.5],entropy:[0,.1],gamma:[.9,.999],lambda:[.5,1],fresh:[.05,1]};function qe(r){let e=r?.brute,t=r?.ai,s={...rt};for(let n of Object.keys(Yt))s[n]=ye(r?.set?.[n],...Yt[n],rt[n]);for(let n of["hidden","every","batch","gpuBatch","passes","parts"])s[n]=Math.round(s[n]);return s.copy=r?.set?.copy!==!1,{brute:{cpu:ye(e?.cpu,5,100,100),gpu:e?.gpu!==!1,gpuLoad:ye(e?.gpuLoad,5,100,70)},ai:{threads:Math.round(ye(t?.threads,1,dt,Math.max(1,Math.min(6,dt>>1)))),cpu:ye(t?.cpu,5,100,100),gpu:t?.gpu!==!1,gpuLoad:ye(t?.gpuLoad,5,100,70)},set:s,live:r?.live!==!1}}var Gr=()=>{try{return qe(JSON.parse(localStorage.getItem(Jt)??"null"))}catch{return qe(null)}},Dr=r=>{let e=new Uint8Array(r.buffer,r.byteOffset,r.byteLength),t="";for(let s=0;s<e.length;s+=8192)t+=String.fromCharCode(...e.subarray(s,s+8192));return btoa(t)},Nr=r=>{let e=atob(r),t=new Uint8Array(e.length);for(let s=0;s<e.length;s++)t[s]=e.charCodeAt(s);return new Float32Array(t.buffer)},qr=r=>{let e=[],t=0;for(let s=0;s<r.length;s++)r[s]!==t&&e.push({t:s,bits:t=r[s]});return e},L=Gr(),Qt=Fe.find().catch(()=>null),Zt=null;Qt.then(r=>{Zt=r,te()});var H=null,Oe=!1,ht=0,er=r=>xe().panel.send("ai",r);function te(r=!1){if(!Oe)return;if(!r){ht||=window.setTimeout(()=>te(!0),150);return}clearTimeout(ht),ht=0;let e=H,t=e?.coach,s=e?.feed,n=O(),a=n.session?n.api.focus():-1,i=t?.turns[t.turns.length-1]??null;er({type:"state",open:!!e&&a>=0,cores:dt,gpu:Zt?.name??"",prefs:L,car:a>=0?{name:n.session.cars[a].name,finish:n.finishOf(a)}:null,feed:s?{going:s.going,tries:s.tries,rate:s.rate,note:s.note}:null,coach:t?{going:t.going,note:t.note,gpuNote:t.gpuNote,onGpu:t.onGpu,crew:t.crew,par:t.par,learned:!!t.brain,last:i&&{...i,exam:null},solo:t.solo&&{finish:t.solo.finish,along:t.solo.along},chart:t.turns.filter(u=>u.phase==="drive").map(u=>[u.pace,u.episodes?u.finished/u.episodes:0])}:null,results:e?e.results.slice(-Br).map(({text:u,...o})=>o):[]})}function Or(){let r=O(),e=r.api.focus(),t=r.api.cars()[e],s=r.finishOf(e);if(r.lanes.get(e)?.busy())return"This car is still being simulated. Try again in a moment.";if(s===null)return"This car does not finish, so the AI has no way to learn from it. Watch one that does, or let it find its own way.";let n=r.build(r.appliedText(e),0);if(n.errors)return"This car's inputs have an error.";let a=new Float32Array(s*28);for(let i=0;i<s;i++){let u=t.replay.getFrame(i+1)?.position;if(!u)return"This car has not been simulated to its finish yet. Try again in a moment.";a.set([u.x,u.y,u.z],i*28+0),a[i*28+3+3]=1}return a[(s-1)*28+8]=2,{states:a,keys:Be().statesOf(n.changes,0,s-1),finish:s}}var pt=()=>O().session.cars.findIndex(r=>r.kind==="tas");function tr(r){let e=pt();e<0||!H||(H.shown=r.text,O().apply(e,r.text))}function Hr(r,e){let t=Wt().toText(qr(e.keys));if(r.results.some(a=>a.text===t))return;let s={n:r.results.length,text:t,finish:e.finish,from:e.from,along:e.along,at:performance.now()-r.t0,start:!1};r.results.push(s);let n=pt();L.live&&n>=0&&(r.shown===null||O().appliedText(n)===r.shown)&&tr(s)}function Wr(){let r=new Ge,e=H={engines:r,coach:new ze(r,L.ai,L.set),feed:null,results:[],t0:0,shown:null,id:O().session.trackId};e.coach.onChange=()=>te(),e.coach.onBest=t=>Hr(e,t),Qt.then(t=>{!t||H!==e||(e.coach.card=t.twin(),e.feed=new Ne(r,t.twin()),e.feed.onChange=()=>te(),e.feed.caps(L.brute.cpu/100,L.brute.gpuLoad/100),te())}),te()}function jr(){let r=H;H=null,r?.coach.rest(),r?.feed?.rest(),te()}function rr(){let r=me().run,e=H;if(!(!r||r.finished||!e)){for(let t of r.threads)t.worker.postMessage({__tas:"brute-duty",duty:L.brute.cpu/100});!e.feed||!L.brute.gpu||r.search!=="random"||(r.parts?e.feed.skip("Auto-segment runs on the processor only. A part is over before the graphics card has got ready for it."):e.feed.start(r))}}function Kr(){let r=me().run,e=H;if(r&&!r.finished)for(let t of r.threads)t.worker.postMessage({__tas:"brute-duty",duty:L.brute.cpu/100});e&&(e.feed?.caps(L.brute.cpu/100,L.brute.gpuLoad/100),e.feed?.going&&!L.brute.gpu?e.feed.stop():e.feed&&!e.feed.going&&!e.feed.note&&L.brute.gpu&&rr(),e.coach.limits=L.ai,e.coach.set=L.set,e.coach.caps())}function sr(r){let e=H,t=s=>er({type:"note",text:s});switch(r.type){case"hello":Oe=!0,L.brute.gpu&&e?.feed?.warm();break;case"closed":Oe=!1;return;case"set":Object.assign(L,qe({...L,...r.prefs})),localStorage.setItem(Jt,JSON.stringify(L)),Kr();break;case"start":{if(!e||e.coach.going)return;if(O().drive)return t("Stop driving first.");let s=r.own?null:Or();if(typeof s=="string")return t(s);let n=pt();!e.results.length&&n>=0&&e.results.push({n:0,text:O().appliedText(n),finish:O().finishOf(n)??-1,from:0,along:0,at:0,start:!0}),e.t0=performance.now(),e.shown=n>=0?O().appliedText(n):null,e.coach.start(s);break}case"stop":e?.coach.stop();break;case"forget":e?.coach.forget();break;case"apply":{let s=e?.results.find(n=>n.n===r.n);s&&tr(s);return}case"save":{let s=e?.coach.brain;if(!s)return t("It has learned nothing yet.");xe().ask("file",{name:"ai-driver",kind:"brain",text:JSON.stringify({nswsBrain:1,hidden:s.hidden,every:s.every,w:Dr(s.w)})});return}case"brain":if(!e||e.coach.going)return;try{let s=JSON.parse(r.text),n=Nr(String(s.w));if(s.nswsBrain!==1||!n.length||!n.every(Number.isFinite))throw 0;e.coach.brain={hidden:+s.hidden,every:+s.every,w:n},Object.assign(L,qe({...L,set:{...L.set,hidden:+s.hidden,every:+s.every}})),e.coach.set=L.set,t("Loaded. Start to go on from it.")}catch{t("That file isn't a saved driver.")}}te(!0)}{let r=me(),e=O(),{attach:t,detach:s,start:n,finish:a}=r,{viewerKey:i}=e;r.attach=function(u){t.call(this,u),Wr()},r.detach=function(){s.call(this),H&&jr()},r.start=function(){let u=this.run;n.call(this),this.run!==u&&rr()},r.finish=function(u,o){H?.feed?.stop(),a.call(this,u,o)},e.viewerKey=function(u,o){let c=o.target;return this.api&&!this.drive&&c?.tagName!=="INPUT"&&c?.tagName!=="TEXTAREA"&&this.keyIs(o,"TASAI")?(o.preventDefault(),o.repeat||xe().panel.open("ai"),!0):i.call(this,u,o)},xe().panel.on("ai",sr),setInterval(()=>H&&Oe&&te(),500)}globalThis.TASLab={get desk(){return H},prefs:L,hear:sr};})();

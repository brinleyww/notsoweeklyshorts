// Better Editor's physics (tm_runtime.js: fxControls, suspension, fxSkip, fxStep), which runs around every tick on its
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

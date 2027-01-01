// One part of a PPO step for the two small networks: the same sums as Student.grad and Adam.step do on the processor.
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

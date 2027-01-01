import { FX_AT, FX_FLOATS, fxState, type Tables } from './fx.ts';

// One car as float32 values: 136 of the game's own, then Better Editor's (fx.ts). Integers and flags are stored as whole floats.
export const CAR_STATE_FLOATS = 136 + FX_FLOATS;
export const CS = {
  POS: 0,          // x y z, metres
  STEER: 3,        // steering input, -1 (right) to 1 (left)
  QUAT: 4,         // x y z w
  VEL: 8,          // m/s
  SPEED: 11,       // the game's speedometer, km/h, negative when rolling backwards
  ANG: 12,         // rad/s, world axes
  AIR: 15,         // seconds since the wheels left the ground, capped at 0.2
  SUSP: 16,        // suspension length of each wheel (front left, front right, rear left, rear right)
  LAND: 20,        // engine cut left after a landing, seconds
  WHEELS: 21,      // bit per wheel in contact
  RESET_HELD: 22,
  FINISHED: 23,    // 1: the game ignores the keys
  RESPAWN: 24,     // x y z qx qy qz qw
  HAS_RESPAWN: 31,
  FRAME: 32,
  CHECKPOINT: 33,  // checkpoints passed
  MANIFOLDS: 34,   // point count, body key, point count, body key
  CONTACTS: 40,    // two manifolds of 4 points, 12 floats each: local point on the car + normal impulse,
                   // world point on the track + friction impulse, world normal (towards the car) + distance
} as const;
export const CONTACT_FLOATS = 12;
export const KEY_UP = 1, KEY_LEFT = 2, KEY_DOWN = 4, KEY_RIGHT = 8, KEY_RESET = 16;

// The box the game tests against checkpoints and the finish, in the car's frame.
export const DETECT_CENTER = [0, 0.48, -0.15] as const;
export const DETECT_HALF = [0.89, 0.22, 1.8] as const;

// The first SENSE floats only, which is all a driver needs to know.
export const SENSE = 24;
export function readSense(heapBuffer: ArrayBufferLike, carPtr: number, s: Float32Array): void {
  const f = new Float32Array(heapBuffer), i = new Int32Array(heapBuffer), u = new Uint8Array(heapBuffer), c = carPtr >> 2;
  const rb = i[c + 9] >> 2, veh = i[c + 8] >> 2, wheels = i[veh + 36];
  for (let k = 0; k < 3; k++) {
    s[CS.POS + k] = f[rb + 13 + k];
    s[CS.VEL + k] = f[rb + 78 + k];
    s[CS.ANG + k] = f[rb + 82 + k];
  }
  s[CS.WHEELS] = 0;
  for (let k = 0; k < 4; k++) {
    s[CS.QUAT + k] = f[c + 35 + k];
    s[CS.SUSP + k] = f[(wheels + k * 284 + 32) >> 2];
    if (u[wheels + k * 284 + 84]) s[CS.WHEELS] += 1 << k;
  }
  s[CS.STEER] = f[c + 39];
  s[CS.SPEED] = f[veh + 28];
  s[CS.AIR] = f[c + 40];
  s[CS.LAND] = f[c + 41];
  s[CS.RESET_HELD] = u[carPtr + 184];
  s[CS.FINISHED] = i[c + 42] !== -1 ? 1 : 0;
}

// Which static body a contact belongs to. Bodies on one tile share a key.
export function bodyKey(x: number, y: number, z: number): number {
  const a = Math.round(x * 2), b = Math.round(y * 2), c = Math.round(z * 2);
  return (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & 0x7fffff;
}

// x y z w of a 3 by 3 rotation in rows of four.
function turnOf(m: Float32Array, o: number): number[] {
  const at = (r: number, c: number) => m[o + r * 4 + c], q = [0, 0, 0, 0], t = at(0, 0) + at(1, 1) + at(2, 2);
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(at(2, 1) - at(1, 2)) / s, (at(0, 2) - at(2, 0)) / s, (at(1, 0) - at(0, 1)) / s, s / 4];
  }
  const i = at(0, 0) > at(1, 1) ? (at(0, 0) > at(2, 2) ? 0 : 2) : at(1, 1) > at(2, 2) ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = Math.sqrt(1 + at(i, i) - at(j, j) - at(k, k)) * 2;
  q[i] = s / 4;
  q[j] = (at(j, i) + at(i, j)) / s;
  q[k] = (at(k, i) + at(i, k)) / s;
  q[3] = (at(k, j) - at(j, k)) / s;
  return q;
}

// Reads a live car of the game's physics. carPtr: the car model's address in the wasm heap. fx: Better Editor's side of it.
export function readCarState(heapBuffer: ArrayBufferLike, carPtr: number, fx?: { tables: Tables; state: unknown } | null): Float32Array {
  const f = new Float32Array(heapBuffer), i = new Int32Array(heapBuffer), u = new Uint8Array(heapBuffer);
  const F = (p: number) => f[p >> 2], I = (p: number) => i[p >> 2];
  const s = new Float32Array(CAR_STATE_FLOATS);
  const rb = I(carPtr + 36), veh = I(carPtr + 32), wheels = I(veh + 144);
  for (let k = 0; k < 3; k++) {
    s[CS.POS + k] = F(rb + 52 + k * 4);
    s[CS.VEL + k] = F(rb + 312 + k * 4);
    s[CS.ANG + k] = F(rb + 328 + k * 4);
  }
  for (let k = 0; k < 4; k++) {
    s[CS.QUAT + k] = F(carPtr + 140 + k * 4);
    s[CS.SUSP + k] = F(wheels + k * 284 + 32);
    if (u[wheels + k * 284 + 84]) s[CS.WHEELS] += 1 << k;
  }
  if (fx) {
    s.set(fxState(fx.tables, fx.state as Record<string, unknown>, [0, 1, 2, 3].map((k) => F(wheels + k * 284 + 228))), 136);
    // It turns the body after the game has noted which way the car points.
    s.set(s.subarray(CS.QUAT, CS.QUAT + 4), 136 + FX_AT.quat_was);
    s.set(turnOf(f, (rb + 4) >> 2), CS.QUAT);
  }
  s[CS.STEER] = F(carPtr + 156);
  s[CS.SPEED] = F(veh + 112);
  s[CS.AIR] = F(carPtr + 160);
  s[CS.LAND] = F(carPtr + 164);
  s[CS.RESET_HELD] = u[carPtr + 184];
  s[CS.FINISHED] = I(carPtr + 168) !== -1 ? 1 : 0;
  s[CS.FRAME] = I(carPtr + 172);
  s[CS.CHECKPOINT] = I(carPtr + 176);
  const rec = I(carPtr + 180);
  if (rec) {
    for (let k = 0; k < 3; k++) s[CS.RESPAWN + k] = F(rec + k * 4);
    for (let k = 0; k < 4; k++) s[CS.RESPAWN + 3 + k] = F(rec + 16 + k * 4);
    s[CS.HAS_RESPAWN] = 1;
  }
  const disp = I(I(carPtr + 24)), n = I(disp + 12), list = I(disp + 20);
  let m = 0;
  for (let k = 0; k < n && m < 2; k++) {
    const mf = I(list + k * 4), pts = I(mf + 748);
    if (pts <= 0 || I(mf + 740) !== rb) continue;
    const other = I(mf + 744);
    s[CS.MANIFOLDS + m * 2] = pts;
    s[CS.MANIFOLDS + m * 2 + 1] = bodyKey(F(other + 52), F(other + 56), F(other + 60));
    for (let q = 0; q < pts; q++) {
      const at = mf + 4 + q * 184, o = CS.CONTACTS + (m * 4 + q) * CONTACT_FLOATS;
      for (let a = 0; a < 3; a++) {
        s[o + a] = F(at + a * 4);
        s[o + 4 + a] = F(at + 32 + a * 4);
        s[o + 8 + a] = F(at + 64 + a * 4);
      }
      s[o + 3] = F(at + 120);
      s[o + 7] = F(at + 124);
      s[o + 11] = F(at + 80);
    }
    m++;
  }
  return s;
}

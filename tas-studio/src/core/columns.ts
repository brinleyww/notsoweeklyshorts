// The car's state after each millisecond as COLS floats: what the studio draws, measures and scores.
export const COLS = 28;
export const X = 0, Y = 1, Z = 2, QX = 3, QY = 4, QZ = 5, QW = 6, SPEED = 7, FLAGS = 8, CP = 9, STEER = 10, SUSP = 11, SPIN = 15, SKID = 19, PUSH = 23, HIT = 27;
// FLAGS
export const STARTED = 1, FINISHED = 2, RESPAWNABLE = 4, WHEEL0 = 8;

let bytes: Uint8Array | null = null, view: DataView;
const see = (u: Uint8Array) => {
  // The state buffer moves when the physics' memory grows.
  if (bytes !== u) {
    bytes = u;
    view = new DataView(u.buffer, u.byteOffset, u.byteLength);
  }
  return view;
};

// Only position, rotation and speed; `out` is a pose (core/box.ts). Returns the flags | checkpoints << 8.
export function readPose(u: Uint8Array, out: Float64Array): number {
  const v = see(u), fl = u[11], i = fl & 2 ? 15 : 12;
  out[7] = v.getFloat32(7, true);
  for (let k = 0; k < 7; k++) out[k] = v.getFloat32(i + 2 + k * 4, true);
  return fl | ((u[i] | (u[i + 1] << 8)) << 8);
}
// The whole state into out[o...].
export function readState(u: Uint8Array, out: Float32Array, o: number): number {
  const v = see(u), fl = u[11];
  let i = fl & 2 ? 15 : 12;
  out[o + SPEED] = v.getFloat32(7, true);
  out[o + FLAGS] = fl;
  out[o + CP] = u[i] | (u[i + 1] << 8);
  i += 2;
  for (let k = 0; k < 7; k++) out[o + k] = v.getFloat32(i + k * 4, true);
  i += 28;
  const hits = u[i++];
  let push = 0;
  for (let k = 0; k < hits; k++, i += 4) push = Math.max(push, v.getFloat32(i, true));
  out[o + HIT] = push;
  for (let w = 0; w < 4; w++)
    if (fl & (WHEEL0 << w)) i += 24;
  for (let w = 0; w < 4; w++) {
    out[o + SUSP + w] = v.getFloat32(i + w * 4, true);
    out[o + PUSH + w] = v.getFloat32(i + 16 + w * 4, true);
    out[o + SPIN + w] = v.getFloat32(i + 32 + w * 4, true);
    out[o + SKID + w] = v.getFloat32(i + 48 + w * 4, true);
  }
  out[o + STEER] = v.getFloat32(i + 64, true);
  return fl;
}

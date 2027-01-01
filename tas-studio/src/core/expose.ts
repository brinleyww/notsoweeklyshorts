// Adds exports to a wasm file; its code stays as it is. The fast frame (src/fast) calls these parts of the game's physics
// when a frame needs the original: the function table, waking the pieces near the car, and the checkpoint test.
export const FAST_EXPORTS: Record<string, [kind: number, index: number]> = { tab: [1, 0], wake: [0, 207], gate: [0, 138] };

// null when it has them already.
export function expose(src: Uint8Array, add: Record<string, [number, number]>): Uint8Array | null {
  let p = 8;
  const u32 = () => {
    let r = 0, s = 0, b;
    do {
      b = src[p++];
      r |= (b & 127) << s;
      s += 7;
    } while (b & 128);
    return r >>> 0;
  };
  const leb = (v: number) => {
    const o: number[] = [];
    do {
      const b = v & 127;
      v >>>= 7;
      o.push(v ? b | 128 : b);
    } while (v);
    return o;
  };
  while (p < src.length) {
    const at = p, id = src[p++], n = u32(), to = p + n;
    if (id !== 7) {
      p = to;
      continue;
    }
    const count = u32(), rest = p, have = new Set<string>();
    for (let k = 0; k < count; k++) {
      const l = u32();
      have.add(new TextDecoder().decode(src.subarray(p, p + l)));
      p += l + 1;
      u32();
    }
    const more = Object.keys(add).filter((name) => !have.has(name)), extra: number[] = [];
    if (!more.length) return null;
    for (const name of more) extra.push(name.length, ...new TextEncoder().encode(name), add[name][0], ...leb(add[name][1]));
    const head = leb(count + more.length), body = head.length + (to - rest) + extra.length, front = [7, ...leb(body), ...head];
    const out = new Uint8Array(at + front.length + (to - rest) + extra.length + (src.length - to));
    out.set(src.subarray(0, at));
    out.set(front, at);
    out.set(src.subarray(rest, to), at + front.length);
    out.set(extra, at + front.length + to - rest);
    out.set(src.subarray(to), at + front.length + to - rest + extra.length);
    return out;
  }
  throw new Error('wasm: no exports');
}

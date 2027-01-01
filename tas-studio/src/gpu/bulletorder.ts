const f = Math.fround;

// The order in which Bullet's own tree hands over a mesh's triangles (9 floats each): when two of them touch the
// chassis at one point, the last one's normal wins. Follows btQuantizedBvh::buildTree (the game's is not quantized), rounding included.
export function bulletOrder(v: ArrayLike<number>): Uint32Array {
  const n = Math.floor(v.length / 9), rank = new Uint32Array(n);
  if (!n) return rank;
  const sides = [0, 1, 2].map((a) => Float32Array.from({ length: n }, (_, t) => {
    const x = v[t * 9 + a], y = v[t * 9 + 3 + a], z = v[t * 9 + 6 + a];
    return f(0.5 * f(Math.max(x, y, z) + Math.min(x, y, z)));
  }));
  const at = Uint32Array.from({ length: n }, (_, i) => i);
  const stack = [[0, n]];
  while (stack.length) {
    const [s, e] = stack.pop()!, count = e - s;
    if (count <= 1) continue;
    const inv = f(1 / count), mean = [0, 0, 0];
    let axis = 0, most = -1;
    for (let a = 0; a < 3; a++) {
      let m = 0, d = 0;
      for (let i = s; i < e; i++) m = f(m + sides[a][at[i]]);
      m = f(m * inv);
      for (let i = s; i < e; i++) { const x = f(sides[a][at[i]] - m); d = f(d + f(x * x)); }
      d = f(d * f(1 / (count - 1)));
      mean[a] = m;
      if (d > most) { most = d; axis = a; }
    }
    let split = s;
    for (let i = s; i < e; i++) if (sides[axis][at[i]] > mean[axis]) { const t = at[i]; at[i] = at[split]; at[split++] = t; }
    const third = Math.floor(count / 3);
    if (split <= s + third || split >= e - 1 - third) split = s + (count >> 1);
    stack.push([s, split], [split, e]);
  }
  for (let i = 0; i < n; i++) rank[at[i]] = i;
  return rank;
}

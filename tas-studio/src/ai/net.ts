// The driver's two small networks (which keys to hold, and how well things are going), with their gradients.
import type { Rng } from '../core/rng.ts';

// A tanh-like curve that is quick to work out: flat at +-1 from +-3 on, with a matching slope.
const act = (x: number) => (x >= 3 ? 1 : x <= -3 ? -1 : (x * (27 + x * x)) / (27 + 9 * x * x));
const slope = (x: number) => {
  if (x >= 3 || x <= -3) return 0;
  const q = x * x, d = 27 + 9 * q;
  return ((27 + 3 * q) * d - 18 * q * (27 + q)) / (d * d);
};

export class Mlp {
  readonly sizes: number[];
  readonly count: number;
  // Per layer: inputs of the layer, sums before the curve, and the error coming back.
  readonly #x: Float32Array[];
  readonly #z: Float32Array[];
  readonly #e: Float32Array[];
  constructor(sizes: number[]) {
    this.sizes = sizes;
    this.count = Mlp.count(sizes);
    this.#x = sizes.map((n) => new Float32Array(n));
    this.#z = sizes.map((n) => new Float32Array(n));
    this.#e = sizes.map((n) => new Float32Array(n));
  }
  static count(sizes: number[]) {
    let n = 0;
    for (let l = 1; l < sizes.length; l++) n += (sizes[l - 1] + 1) * sizes[l];
    return n;
  }
  static fresh(sizes: number[], r: Rng, last: number): Float32Array {
    const w = new Float32Array(Mlp.count(sizes));
    let i = 0;
    for (let l = 1; l < sizes.length; l++) {
      const a = sizes[l - 1], b = sizes[l], s = (l === sizes.length - 1 ? last : 1.4) / Math.sqrt(a);
      for (let k = 0; k < a * b; k++) w[i++] = s * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307 * r());
      i += b;
    }
    return w;
  }

  // w[at...]: for each layer its weights by output row, then its biases.
  run(w: Float32Array, at: number, x: ArrayLike<number>, xi = 0): Float32Array {
    const S = this.sizes, L = S.length - 1;
    const x0 = this.#x[0];
    for (let k = 0; k < x0.length; k++) x0[k] = x[xi + k];
    for (let l = 1; l <= L; l++) {
      const a = this.#x[l - 1], z = this.#z[l], o = this.#x[l], n = S[l - 1], m = S[l], bias = at + n * m, last = l === L;
      for (let j = 0; j < m; j++) {
        const row = at + j * n;
        let s0 = w[bias + j], s1 = 0, s2 = 0, s3 = 0, k = 0;
        for (; k + 3 < n; k += 4) {
          s0 += w[row + k] * a[k];
          s1 += w[row + k + 1] * a[k + 1];
          s2 += w[row + k + 2] * a[k + 2];
          s3 += w[row + k + 3] * a[k + 3];
        }
        for (; k < n; k++) s0 += w[row + k] * a[k];
        const v = s0 + s1 + s2 + s3;
        z[j] = v;
        o[j] = last ? v : act(v);
      }
      at = bias + m;
    }
    return this.#x[L];
  }

  // Adds the gradient for the last run() to g[at...], given d(loss)/d(output).
  back(w: Float32Array, g: Float32Array, at: number, out: ArrayLike<number>) {
    const S = this.sizes, L = S.length - 1;
    this.#e[L].set(out);
    let end = at + this.count;
    for (let l = L; l >= 1; l--) {
      const n = S[l - 1], m = S[l], from = end - (n + 1) * m, bias = from + n * m, e = this.#e[l], a = this.#x[l - 1], p = this.#e[l - 1];
      if (l > 1) p.fill(0);
      for (let j = 0; j < m; j++) {
        const d = e[j];
        if (d === 0) continue;
        const row = from + j * n;
        g[bias + j] += d;
        if (l > 1) for (let k = 0; k < n; k++) {
          g[row + k] += d * a[k];
          p[k] += d * w[row + k];
        }
        else for (let k = 0; k < n; k++) g[row + k] += d * a[k];
      }
      if (l > 1) {
        const z = this.#z[l - 1];
        for (let k = 0; k < n; k++) p[k] *= slope(z[k]);
      }
      end = from;
    }
  }
}

// Adam, with the whole gradient held to a length.
export class Adam {
  readonly #m: Float32Array;
  readonly #v: Float32Array;
  #t = 0;
  constructor(n: number) {
    this.#m = new Float32Array(n);
    this.#v = new Float32Array(n);
  }
  step(w: Float32Array, g: Float32Array, rate: number, most: number): number {
    let s = 0;
    for (let i = 0; i < g.length; i++) s += g[i] * g[i];
    const norm = Math.sqrt(s), k = norm > most ? most / norm : 1, m = this.#m, v = this.#v;
    if (!(norm < Infinity)) return norm;
    this.#t++;
    const a = rate / (1 - Math.pow(0.9, this.#t)), b = 1 / (1 - Math.pow(0.999, this.#t));
    for (let i = 0; i < w.length; i++) {
      const d = g[i] * k;
      m[i] = 0.9 * m[i] + 0.1 * d;
      v[i] = 0.999 * v[i] + 0.001 * d * d;
      w[i] -= (a * m[i]) / (Math.sqrt(v[i] * b) + 1e-6);
    }
    return norm;
  }
}

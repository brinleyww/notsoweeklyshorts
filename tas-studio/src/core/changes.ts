// The changes a search tries on the keys inside its window [from, to), and every pattern of them for a full search.
import { int, type Rng } from './rng.ts';

export interface Combo {
  keys: number;
  // Which changes may put this combination in: swap a whole stretch for it, insert it, move its edges.
  swap: boolean;
  insert: boolean;
  shift: boolean;
  // Only at these times (null: anywhere in the window).
  only: [number, number][] | null;
}
// drop: one change of keys goes.
export const OPS = ['swap', 'insert', 'shift', 'slide', 'flip', 'mix', 'drop'] as const;
export type Op = (typeof OPS)[number];
export interface Changes {
  combos: Combo[];
  weight: Record<Op, number>;
  // Milliseconds: length of an insert or flip, distance of a shift or slide.
  insert: [number, number];
  shift: [number, number];
  per: [number, number];
  // Use the kinds of change more that have been paying off.
  learn: boolean;
}

export function readTimes(text: string): [number, number][] | null | string {
  if (!text.trim()) return null;
  const out: [number, number][] = [];
  for (const p of text.split(/[,;]/)) {
    const m = /^\s*(\d+)\s*(?:-|–|to)\s*(\d+)\s*$/.exec(p);
    if (!m) return `“${p.trim()}” isn't a time range like 2300-2500`;
    if (+m[2] <= +m[1]) return `${p.trim()} ends before it starts`;
    out.push([+m[1], +m[2]]);
  }
  return out;
}

function within(only: Combo['only'], a: number, b: number): [number, number][] {
  if (!only) return b > a ? [[a, b]] : [];
  const cut = only.map(([x, y]) => [Math.max(a, x), Math.min(b, y)] as [number, number]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const r of cut) {
    const l = out[out.length - 1];
    if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]);
    else out.push(r);
  }
  return out;
}

export class Mutator {
  readonly from: number;
  readonly to: number;
  readonly spec: Changes;
  readonly #ranges: [number, number][][];
  readonly #room: number[];
  readonly #known = new Map<number, number>();
  readonly #bits: number[] = [];
  readonly tried = new Float64Array(OPS.length);
  readonly won = new Float64Array(OPS.length);
  // Kinds of change in the last try.
  used = 0;

  constructor(spec: Changes, from: number, to: number) {
    this.spec = spec;
    this.from = from;
    this.to = to;
    this.#ranges = spec.combos.map((c) => within(c.only, from, to));
    this.#room = this.#ranges.map((r) => r.reduce((n, [a, b]) => n + b - a, 0));
    spec.combos.forEach((c, i) => this.#known.set(c.keys, i));
    let or = 0, and = 31;
    for (const c of spec.combos) {
      or |= c.keys;
      and &= c.keys;
    }
    for (let b = 1; b < 32; b <<= 1) if (or & b && !(and & b)) this.#bits.push(b);
  }

  #pick(r: Rng, pairs: boolean): number {
    const w = this.spec.weight;
    let sum = 0;
    const p = OPS.map((o, i) => {
      let v = Math.max(0, w[o] || 0);
      if (o === 'mix' && !pairs) v = 0;
      if (this.spec.learn) v *= 0.15 + (this.won[i] + 1) / (this.tried[i] + 40) * 40;
      sum += v;
      return v;
    });
    let u = r() * sum;
    for (let i = 0; i < p.length; i++) if ((u -= p[i]) < 0) return i;
    return -1;
  }
  // Lengths spread evenly over orders of magnitude: 3 ms matters as much as 300.
  #length(r: Rng, [lo, hi]: [number, number]) {
    const a = Math.max(1, lo), b = Math.max(a, hi);
    return Math.min(b, Math.floor(a * Math.exp(r() * Math.log((b + 1) / a))));
  }
  #allowed(i: number, a: number, b: number) {
    for (const [x, y] of this.#ranges[i]) if (a >= x && b <= y) return true;
    return false;
  }
  #fill(k: Uint8Array, a: number, b: number, v: number): number {
    let first = -1;
    for (let t = a; t < b; t++) if (k[t] !== v) {
      if (first < 0) first = t;
      k[t] = v;
    }
    return first;
  }
  #stretch(k: Uint8Array, t: number): [number, number] {
    let a = t, b = t + 1;
    while (a > this.from && k[a - 1] === k[t]) a--;
    while (b < this.to && k[b] === k[t]) b++;
    return [a, b];
  }

  // Changes `k` in place; the first millisecond changed, or -1.
  try(k: Uint8Array, r: Rng, other: Uint8Array | null): number {
    this.used = 0;
    let first = -1;
    for (let n = int(r, Math.max(1, this.spec.per[0]), Math.max(1, this.spec.per[1])); n > 0; n--) {
      for (let tries = 0; tries < 8; tries++) {
        const op = this.#pick(r, !!other);
        if (op < 0) return first;
        const at = this.#one(op, k, r, other);
        if (at < 0) continue;
        this.used |= 1 << op;
        if (first < 0 || at < first) first = at;
        break;
      }
    }
    return first;
  }
  #combo(r: Rng, may: 'swap' | 'insert'): number {
    let sum = 0;
    const c = this.spec.combos;
    for (let i = 0; i < c.length; i++) if (c[i][may] && this.#room[i]) sum++;
    let u = Math.floor(r() * sum);
    for (let i = 0; i < c.length; i++) if (c[i][may] && this.#room[i] && u-- === 0) return i;
    return -1;
  }
  #one(op: number, k: Uint8Array, r: Rng, other: Uint8Array | null): number {
    const { from, to, spec } = this;
    switch (OPS[op]) {
      case 'insert': {
        const c = this.#combo(r, 'insert');
        if (c < 0) return -1;
        // Uniform over the times it may be used at; it can start before a range and be cut to it.
        const len = this.#length(r, spec.insert);
        let u = Math.floor(r() * this.#room[c]);
        for (const [x, y] of this.#ranges[c]) {
          if (u >= y - x) {
            u -= y - x;
            continue;
          }
          const back = r() < 0.5, a = back ? Math.max(x, x + u + 1 - len) : x + u, b = back ? x + u + 1 : Math.min(y, x + u + len);
          return this.#fill(k, a, b, spec.combos[c].keys);
        }
        return -1;
      }
      case 'swap': {
        const [a, b] = this.#stretch(k, int(r, from, to - 1)), c = this.#combo(r, 'swap');
        if (c < 0 || spec.combos[c].keys === k[a]) return -1;
        let first = -1;
        for (const [x, y] of this.#ranges[c]) {
          const f = this.#fill(k, Math.max(a, x), Math.min(b, y), spec.combos[c].keys);
          if (f >= 0 && first < 0) first = f;
        }
        return first;
      }
      case 'shift':
      case 'slide': {
        const edges: number[] = [];
        for (let t = Math.max(1, from); t < to; t++) if (k[t] !== k[t - 1]) edges.push(t);
        if (!edges.length) return -1;
        const i = int(r, 0, edges.length - 1), e = edges[i], d = this.#length(r, spec.shift) * (r() < 0.5 ? -1 : 1);
        const may = (keys: number, a: number, b: number) => {
          const c = this.#known.get(keys);
          return c !== undefined && spec.combos[c].shift && this.#allowed(c, a, b);
        };
        const lo = i > 0 ? edges[i - 1] : from, hi = i + 1 < edges.length ? edges[i + 1] : to;
        if (OPS[op] === 'shift') {
          const a = Math.max(lo, d < 0 ? e + d : e), b = Math.min(hi, d > 0 ? e + d : e), before = k[e - 1], after = k[e];
          if (b <= a || !(may(before, a, b) || may(after, a, b))) return -1;
          return this.#fill(k, a, b, d < 0 ? after : before);
        }
        // Slide: the stretch from this edge to the next moves as a whole.
        if (i + 1 >= edges.length) return -1;
        const e2 = hi, stop = i + 2 < edges.length ? edges[i + 2] : to, m = Math.max(lo - e, Math.min(stop - e2, d));
        if (!m || !may(k[e], Math.min(e, e + m), Math.max(e2, e2 + m))) return -1;
        const before = k[e - 1], mid = k[e], after = k[e2];
        if (m > 0) {
          // The far end first: a long slide's near end runs over it.
          this.#fill(k, e2, e2 + m, mid);
          return this.#fill(k, e, e + m, before);
        }
        const f = this.#fill(k, e + m, e, mid);
        this.#fill(k, e2 + m, e2, after);
        return f;
      }
      case 'flip': {
        if (!this.#bits.length) return -1;
        const bit = this.#bits[int(r, 0, this.#bits.length - 1)], a = int(r, from, to - 1), b = Math.min(to, a + this.#length(r, spec.insert)), on = !(k[a] & bit);
        let first = -1;
        for (let t = a; t < b; t++) {
          const v = on ? k[t] | bit : k[t] & ~bit;
          if (v === k[t]) continue;
          const c = this.#known.get(v);
          if (c === undefined || !spec.combos[c].insert || !this.#allowed(c, t, t + 1)) continue;
          k[t] = v;
          if (first < 0) first = t;
        }
        return first;
      }
      case 'drop': {
        const edges: number[] = [];
        for (let t = Math.max(1, from); t < to; t++) if (k[t] !== k[t - 1]) edges.push(t);
        // The last stretch goes on after the window: taking it away would only move its start there.
        if (edges.length && to < k.length && k[to] === k[to - 1]) edges.pop();
        if (!edges.length) return -1;
        const a = edges[int(r, 0, edges.length - 1)];
        let b = a + 1;
        while (b < to && k[b] === k[a]) b++;
        return this.#fill(k, a, b, r() < 0.5 || b >= k.length ? k[a - 1] : k[b]);
      }
      default: {
        if (!other) return -1;
        const a = int(r, from, to - 1), b = Math.min(to, a + 1 + Math.floor(r() * (to - from)));
        let first = -1;
        for (let t = a; t < b; t++) if (k[t] !== other[t]) {
          k[t] = other[t];
          if (first < 0) first = t;
        }
        return first;
      }
    }
  }
  // Tells which kinds of change a try used, and whether it paid off.
  learn(good: boolean) {
    for (let i = 0; i < OPS.length; i++) if (this.used & (1 << i)) {
      this.tried[i]++;
      if (good) this.won[i]++;
      if (this.tried[i] > 4000) {
        this.tried[i] /= 2;
        this.won[i] /= 2;
      }
    }
  }
}

// Every pattern: the window in slots of `grid` ms, each with any combination allowed at it. Pattern n's slots are the
// digits of n, the last slot changing fastest, so runs share their beginnings.
export class Patterns {
  readonly slots: { a: number; b: number; keys: number[] }[] = [];
  readonly total: bigint;
  constructor(spec: Changes, from: number, to: number, grid: number, base: Uint8Array) {
    const g = Math.max(1, Math.floor(grid)), ranges = spec.combos.map((c) => (c.swap || c.insert ? within(c.only, from, to) : []));
    let n = 1n;
    for (let a = from; a < to; a += g) {
      const b = Math.min(to, a + g), keys = [...new Set(spec.combos.filter((_, i) => ranges[i].some(([x, y]) => a >= x && b <= y)).map((c) => c.keys))];
      if (!keys.length) continue;
      // The run's own keys first, where a slot can have them.
      keys.sort((p, q) => Number(q === base[a]) - Number(p === base[a]));
      if (keys.length < 2 && keys[0] === base[a]) continue;
      this.slots.push({ a, b, keys });
      n *= BigInt(keys.length);
    }
    this.total = this.slots.length ? n : 0n;
  }
  digits(n: bigint, out: Int32Array) {
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const k = BigInt(this.slots[i].keys.length);
      out[i] = Number(n % k);
      n /= k;
    }
  }
  // The next pattern in place; the first slot that changed, or -1 after the last pattern.
  next(d: Int32Array): number {
    for (let i = this.slots.length - 1; i >= 0; i--) {
      if (++d[i] < this.slots[i].keys.length) return i;
      d[i] = 0;
    }
    return -1;
  }
  put(k: Uint8Array, d: Int32Array, from = 0) {
    for (let i = from; i < this.slots.length; i++) k.fill(this.slots[i].keys[d[i]], this.slots[i].a, this.slots[i].b);
  }
}

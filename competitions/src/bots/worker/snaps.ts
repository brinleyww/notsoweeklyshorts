// Snapshots of one car's physics that only keep the memory it changes: a car changes some 100 KB of the 30-50 MB
// heap. A snapshot that misses a changed page is broken physics, so a page is only trusted unchanged once compared.
import { editor, type Sim } from './sim.ts';

// Ints per page.
const PAGE = 256;
export const ROUND = 8;
const BESIDE = 40;
// Looks at first that compare all memory: a car made in the memory of a deleted one doesn't show in full otherwise.
const TRIAL = 24;
// With more pages than this to look at every time, only those near a changed one stay: on Better Editor tracks most of
// what is made with the car is the ground's mesh, tens of MB.
const MANY = 14_000;

export interface Snap {
  // Contents of the pages in Snaps.#pages at the time, in its order; shared with the snapshot before where equal.
  data: Int32Array[];
  fx: unknown;
}

export class Snaps {
  readonly #sim: Sim;
  readonly #car: number;
  #heap: Int32Array;
  #base: Int32Array;
  #pages: number[] = [];
  // 1 known to change, 2 looked at every time, 3 so too, as it was made with the car.
  #known: Uint8Array;
  #close: number[] = [];
  #turn = 0;
  #trial = TRIAL;
  #all = true;
  readonly #fx: unknown;

  // before: the heap before the car was made.
  constructor(sim: Sim, car: number, before: Int32Array) {
    this.#sim = sim;
    this.#car = car;
    this.#heap = new Int32Array(sim.heap.buffer);
    this.#base = this.#heap.slice();
    this.#fx = editor()?.fxSave?.(car) ?? null;
    const n = this.#base.length / PAGE;
    this.#known = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (p * PAGE * 4 >= sim.fixed || differs(this.#base, p * PAGE, before, p * PAGE)) this.#watch(p, 3);
  }

  #watch(p: number, as: number) {
    const was = this.#known[p];
    if (was === 3) this.#known[p] = as;
    if (was) return;
    this.#known[p] = as;
    this.#close.push(p);
  }

  #view() {
    const buffer = this.#sim.heap.buffer;
    if (this.#heap.buffer === buffer) return;
    this.#heap = new Int32Array(buffer);
    // Memory that has grown was zero.
    const base = new Int32Array(this.#heap.length), known = new Uint8Array(base.length / PAGE);
    base.set(this.#base);
    known.set(this.#known);
    const was = this.#known.length;
    this.#base = base;
    this.#known = known;
    for (let p = was; p < known.length; p++) this.#watch(p, 3);
    this.#trial = TRIAL;
  }

  // Finds newly changed pages, before every save and restore: in the car's world every time, in the rest of memory in
  // ROUND turns. True if one turned up there: memory now and the snapshots of the last ROUND looks can't be trusted.
  look(): boolean {
    this.#view();
    for (let j = 0; j < this.#close.length; j++) this.#test(this.#close[j]);
    const mid = this.#pages.length, n = this.#known.length;
    if (this.#trial > 0) {
      for (let p = 0; p < n; p++) this.#test(p);
      if (--this.#trial === 0 && this.#close.length > MANY) {
        for (const p of this.#close) if (this.#known[p] === 3) this.#known[p] = 0;
        this.#close = this.#close.filter((p) => this.#known[p] === 2);
      }
      const late = !this.#all && this.#pages.length > mid;
      this.#all = true;
      return late;
    }
    this.#all = false;
    const from = Math.floor((this.#turn * n) / ROUND), to = Math.floor(((this.#turn + 1) * n) / ROUND);
    this.#turn = (this.#turn + 1) % ROUND;
    for (let p = from; p < to; p++) this.#test(p);
    return this.#pages.length > mid;
  }

  #test(p: number) {
    if (this.#known[p] === 1 || !differs(this.#heap, p * PAGE, this.#base, p * PAGE)) return;
    this.#known[p] = 1;
    this.#pages.push(p);
    for (let q = Math.max(0, p - BESIDE); q <= Math.min(this.#known.length - 1, p + BESIDE); q++) this.#watch(q, 2);
  }

  save(prev: Snap | null): Snap {
    this.#view();
    const h = this.#heap, pages = this.#pages, data = new Array<Int32Array>(pages.length);
    for (let j = 0; j < pages.length; j++) {
      const a = pages[j] * PAGE, old = prev && j < prev.data.length ? prev.data[j] : null;
      data[j] = old && !differs(h, a, old, 0) ? old : h.slice(a, a + PAGE);
    }
    return { data, fx: editor()?.fxSave?.(this.#car) ?? null };
  }

  restore(s: Snap) {
    this.#view();
    const h = this.#heap, pages = this.#pages;
    for (let j = 0; j < pages.length; j++) {
      const a = pages[j] * PAGE;
      if (j < s.data.length) h.set(s.data[j], a);
      else h.set(this.#base.subarray(a, a + PAGE), a);
    }
    if (s.fx !== null) editor()?.fxLoad?.(this.#car, s.fx);
  }

  // Everything as it was when this was made, whatever has changed.
  reset() {
    this.#view();
    this.#heap.set(this.#base);
    if (this.#fx !== null) editor()?.fxLoad?.(this.#car, this.#fx);
  }
}

function differs(a: Int32Array, i: number, b: Int32Array, j: number) {
  for (let k = 0; k < PAGE; k += 4) if (((a[i + k] ^ b[j + k]) | (a[i + k + 1] ^ b[j + k + 1]) | (a[i + k + 2] ^ b[j + k + 2]) | (a[i + k + 3] ^ b[j + k + 3])) !== 0) return true;
  return false;
}

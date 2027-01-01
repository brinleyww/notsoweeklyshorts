// One car in the game's own physics, with exact, cheap rewinds. The physics is the game's binary with page marks
// (core/wasmmarks.ts), so going back copies only the pages written since.
import { PAGE_BYTES, PAGE_SHIFT } from '../core/wasmmarks.ts';
import type { Tables } from '../gpu/fx.ts';
import type { SimInternals, TrackLoad } from '../../../competitions/src/bots/worker/sim.ts';

export interface Internals extends SimInternals {
  royale?: Map<number, { passed: number }>;
}
interface Physics {
  tas_mb: WebAssembly.Global;
  tas_sh: WebAssembly.Global;
  tas_sp: WebAssembly.Global;
}
interface Editor {
  fxSave?(car: number): unknown;
  fxLoad?(car: number, saved: unknown): void;
  prepareCar?(...args: unknown[]): unknown;
  __tas?(): Tables;
}
type Scope = { __tasPhysics?: Physics; __tasJs?: number; TM?: Editor };
const scope = globalThis as unknown as Scope;

// Bits of a key byte.
export const W = 1, A = 2, S = 4, D = 8, R = 16;

export interface Snap {
  tick: number;
  // Pages that differ from the start of the run, their contents, and where each one is (page -> index + 1).
  pages: Int32Array;
  data: Uint8Array;
  where: Int32Array;
  fx: unknown;
  royale: number;
}

const MAX_PAGES = 2 ** (31 - PAGE_SHIFT);

export class Machine {
  readonly I: Internals;
  readonly id = 1;
  tick = 0;
  #keys = { up: false, right: false, down: false, left: false, reset: false, rocket: 0 };
  #marks = 0;
  #base = new Uint8Array(0);
  #at: Snap | null = null;
  #startFx: unknown = null;
  #startRoyale = 0;
  #sp = 0;
  #js = 0;
  #list = new Int32Array(4096);
  #seen = new Int32Array(0);
  #turn = 0;
  #spare: Uint8Array[] = [];
  fullRestores = 0;
  #made = false;

  constructor(internals: Internals) {
    this.I = internals;
    const p = scope.__tasPhysics;
    if (!p?.tas_mb) throw new Error('The physics has no page marks');
    const at = internals.module.ccall('malloc', 'number', ['number'], [MAX_PAGES + 8]) as number;
    if (!at) throw new Error('No memory for the page marks');
    this.#marks = (at + 3) & ~3;
  }

  get heap() {
    return this.I.module.HEAPU8;
  }
  get bytes() {
    return this.heap.length;
  }

  // Builds the car. The memory as it is now is tick 0, which every snapshot is kept relative to.
  make(t: TrackLoad) {
    const p = scope.__tasPhysics!;
    p.tas_mb.value = 16;
    p.tas_sh.value = 31;
    if (this.#made) this.#unmake();
    this.I.create(this.id, t.mountain, t.offset, t.track, t.start);
    this.#made = true;
    this.#keys.up = this.#keys.right = this.#keys.down = this.#keys.left = this.#keys.reset = false;
    this.heap.fill(0, this.#marks, this.#marks + MAX_PAGES);
    this.#base = this.heap.slice();
    this.#seen = new Int32Array(MAX_PAGES);
    this.#turn = 0;
    this.#at = null;
    this.#spare = [];
    this.#startFx = scope.TM?.fxSave?.(this.id) ?? null;
    this.#startRoyale = this.I.royale?.get(this.id)?.passed ?? 0;
    this.#sp = p.tas_sp.value;
    this.#js = scope.__tasJs ?? 0;
    p.tas_mb.value = this.#marks;
    p.tas_sh.value = PAGE_SHIFT;
    this.tick = 0;
  }

  #unmake() {
    this.I.module.ccall('deleteCarModel', 'void', ['number'], [this.id]);
    // Better Editor keeps a car's tables until its id is made again: with an empty track.
    scope.TM?.prepareCar?.(this.id, new Float32Array(0), { x: 0, y: 0, z: 0 }, { forEachPart() {} }, () => ({ forEach() {} }));
    this.#made = false;
  }

  // One millisecond with these keys held. The state buffer is good until the next step.
  step(keys: number): Uint8Array {
    const k = this.#keys;
    k.up = (keys & W) !== 0;
    k.left = (keys & A) !== 0;
    k.down = (keys & S) !== 0;
    k.right = (keys & D) !== 0;
    k.reset = (keys & R) !== 0;
    this.tick++;
    return this.I.step(this as unknown as { id: number }, k);
  }

  // Pages written since memory was last put back or saved, into #list from n on, once each.
  #written(n: number): number {
    const h = this.heap, count = h.length >>> PAGE_SHIFT, words = new Int32Array(h.buffer, this.#marks, (count + 3) >> 2), seen = this.#seen, turn = this.#turn;
    for (let w = 0; w < words.length; w++) {
      const v = words[w];
      if (v === 0) continue;
      words[w] = 0;
      for (let j = 0; j < 4; j++) {
        if (((v >>> (j * 8)) & 255) === 0) continue;
        const q = w * 4 + j;
        if (seen[q] === turn) continue;
        seen[q] = turn;
        if (n === this.#list.length) this.#grow();
        this.#list[n++] = q;
      }
    }
    return n;
  }
  #grow() {
    const l = new Int32Array(this.#list.length * 2);
    l.set(this.#list);
    this.#list = l;
  }
  #add(pages: Int32Array, n: number): number {
    const seen = this.#seen, turn = this.#turn;
    for (let j = 0; j < pages.length; j++) {
      const q = pages[j];
      if (seen[q] === turn) continue;
      seen[q] = turn;
      if (n === this.#list.length) this.#grow();
      this.#list[n++] = q;
    }
    return n;
  }

  // Whether memory changed in ways the marks don't show: then only a full copy is exact.
  #blind() {
    return (scope.__tasJs ?? 0) !== this.#js || scope.__tasPhysics!.tas_sp.value !== this.#sp;
  }

  save(): Snap | null {
    if (this.#blind()) return null;
    this.#turn++;
    let n = this.#written(0);
    if (this.#at) n = this.#add(this.#at.pages, n);
    const h = this.heap, pages = this.#list.slice(0, n), bytes = n << PAGE_SHIFT;
    let data: Uint8Array | null = null;
    for (let j = 0; j < this.#spare.length; j++)
      if (this.#spare[j].length >= bytes && this.#spare[j].length <= bytes * 2 + 65536) {
        data = this.#spare.splice(j, 1)[0];
        break;
      }
    data ??= new Uint8Array(bytes + (32 << PAGE_SHIFT));
    const where = new Int32Array(h.length >>> PAGE_SHIFT);
    for (let j = 0; j < n; j++) {
      const a = pages[j] << PAGE_SHIFT;
      data.set(h.subarray(a, a + PAGE_BYTES), j << PAGE_SHIFT);
      where[pages[j]] = j + 1;
    }
    const s: Snap = { tick: this.tick, pages, data, where, fx: scope.TM?.fxSave?.(this.id) ?? null, royale: this.I.royale?.get(this.id)?.passed ?? 0 };
    this.#at = s;
    return s;
  }

  // Gives a snapshot's memory back for the next ones. It must not be restored again.
  free(s: Snap | null) {
    if (!s || s === this.#at || this.#spare.length > 48) return;
    this.#spare.push(s.data);
  }

  // Memory exactly as it was at the snapshot, or at tick 0 (null). all: copy everything, trusting no mark.
  restore(to: Snap | null, all = false) {
    const h = this.heap, base = this.#base;
    if (all || this.#blind()) {
      this.fullRestores++;
      scope.__tasPhysics!.tas_sp.value = this.#sp;
      this.#js = scope.__tasJs ?? 0;
      h.set(base);
      if (h.length > base.length) h.fill(0, base.length);
      if (to) for (let j = 0; j < to.pages.length; j++) h.set(to.data.subarray(j << PAGE_SHIFT, (j + 1) << PAGE_SHIFT), to.pages[j] << PAGE_SHIFT);
    } else {
      this.#turn++;
      let n = this.#written(0);
      const at = this.#at;
      if (at !== to) {
        if (at) n = this.#add(at.pages, n);
        if (to) n = this.#add(to.pages, n);
      }
      const list = this.#list;
      for (let j = 0; j < n; j++) {
        const q = list[j], a = q << PAGE_SHIFT, k = to ? to.where[q] | 0 : 0;
        if (k > 0) h.set(to!.data.subarray((k - 1) << PAGE_SHIFT, k << PAGE_SHIFT), a);
        else if (a < base.length) h.set(base.subarray(a, a + PAGE_BYTES), a);
        else h.fill(0, a, a + PAGE_BYTES);
      }
    }
    this.#at = to;
    this.tick = to ? to.tick : 0;
    const fx = to ? to.fx : this.#startFx;
    if (fx != null) scope.TM?.fxLoad?.(this.id, fx);
    const royale = this.I.royale?.get(this.id);
    if (royale) royale.passed = to ? to.royale : this.#startRoyale;
  }

  // Better Editor's side of the car, on a track where it has one.
  fx(): { tables: Tables; car: Record<string, any>; state: unknown } | null {
    const tables = scope.TM?.__tas?.() ?? null, car = tables?.cars.get(this.id);
    return tables && car?.active ? { tables, car, state: scope.TM!.fxSave!(this.id) } : null;
  }
  // Whether it has one that only the processor can drive.
  get closed(): boolean {
    return scope.TM != null && !scope.TM.__tas;
  }

  carPointer() {
    return this.I.carPointer(this.id);
  }

  // Tests only: pages of memory that differ from what the snapshot should give.
  wrong(to: Snap | null): number[] {
    const h = new Int32Array(this.heap.buffer), b = new Int32Array(this.#base.buffer), bad: number[] = [], W4 = PAGE_BYTES / 4;
    const m0 = this.#marks >>> PAGE_SHIFT, m1 = (this.#marks + MAX_PAGES) >>> PAGE_SHIFT;
    for (let q = 0; q < h.length / W4; q++) {
      if (q >= m0 && q <= m1) continue;
      const k = to ? to.where[q] | 0 : 0, d = k ? new Int32Array(to!.data.buffer, to!.data.byteOffset + (k - 1) * PAGE_BYTES, W4) : null;
      for (let j = 0; j < W4; j++) {
        const want = d ? d[j] : q * W4 < b.length ? b[q * W4 + j] : 0;
        if (h[q * W4 + j] !== want) {
          bad.push(q);
          break;
        }
      }
    }
    return bad;
  }
}

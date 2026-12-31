// Drives a line nobody has driven yet: searches with the real physics for a run to the finish, then for faster ones.
// It keeps the best few car states of every stretch of the line and goes on from those, first at the front (further
// back the longer the front doesn't move), after the first finish everywhere.
import type { Line } from './line.ts';
import { axes, newRaw, readRaw, type Keys, type Raw, type Sim, type TrackLoad } from './sim.ts';
import { DRAG, tightest } from './surface.ts';
import { ROUND, Snaps, type Snap } from './snaps.ts';

const CELL = 8;
const KEEP = 5;
// Frames between decisions.
const HOLD = 5;
const MAX_SNAPS = 900;
// A run may be this far from the line (units), on the ground and in the air.
const OFF_GROUND = 13;
const OFF_AIR = 26;
// How near the line (units) a car must be to count as having got there.
const ON_LINE = 11;
const STALL_MS = 700;
const FALL_MS = 4000;
const SETTLE_MS = 3000;
// Frames between snapshots along a drive: a place between two is driven to again from the one before.
const SNAP_EVERY = 220;
// Once there is a finish, a drive that is this much behind the best run is given up, ms.
const BEHIND = 350;
// Losing this much speed (units/s) that the line keeps is a crash: before the first finish a drive ends there, and the
// search only goes on from behind it after this many drives without a clean way through.
const CRASH = 11;
const CLEAN = 24;
// A place is ahead of the best run from this much on, ms; and drives from the furthest one that don't get it on before
// it is let go.
const AHEAD = 25;
const PUSHES = 45;
const TAIL_MS = 2500;

interface Genes {
  pace: number;
  // Across the room beside the line, -1 (right) to 1 (left).
  side: number;
  // Lateral error is closed in about this long, seconds.
  tau: number;
  // Steers for the curve this far ahead, seconds.
  lead: number;
  // Share of the car's own direction (rather than where it slides) in the heading it corrects.
  nose: number;
  // Keys held from a frame of the drive on, for a while: 0 none, 1 brake, 2 lift, 3 left, 4 right,
  // 5 and 6 full throttle whatever the line's speed.
  key: number;
  from: number;
  long: number;
  // Which of AIR's keys it holds in the air.
  air: number;
}

// Gas, nothing, brake, both: they turn the car's nose.
const AIR = [1, 0, 4, 5];
const PLAIN: Genes = { pace: 1, side: 0, tau: 0.4, lead: 0.12, nose: 0.4, key: 0, from: 0, long: 0, air: 0 };

interface Node {
  from: Node | null;
  keys: Uint8Array;
  // Frames driven.
  t: number;
  // Place on the line (always with wheels down), and sideways from it.
  i: number;
  lat: number;
  v: number;
  cost: number;
  snap: Snap | null;
  genes: Genes;
  // How long those had been driven by when its own keys began, frames.
  off: number;
  tries: number;
  // Drives from here that ended soon after.
  dead: number;
  used: number;
  // Where the car was, to find out whether driving there again ends up the same.
  x: number;
  y: number;
  z: number;
  bad: boolean;
}

export interface ScoutRun {
  keys: Uint8Array;
  frames: number;
}

export function mulberry(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Scout {
  readonly line: Line;
  readonly #sim: Sim;
  readonly #rand: () => number;
  readonly #car: number;
  readonly #snaps: Snaps;
  readonly #cells: Node[][];
  readonly #root: Node;
  readonly #credit: Float32Array;
  readonly #floor: Float32Array;
  #last: Node;
  #front = 0;
  #since = 0;
  #clock = 0;
  #held: Node[] = [];
  // Snapshots since memory was last looked over everywhere, with the look they were made at.
  #fresh: { n: Node; look: number }[] = [];
  #looks = 0;
  #lost = false;
  #raw = newRaw();
  #vel = new Float32Array(3);
  #fw = new Float32Array(3);
  #up = new Float32Array(3);
  #keys: Keys = { up: false, right: false, down: false, left: false, reset: false, rocket: 0 };
  #log = new Uint8Array(4096);
  runs: ScoutRun[] = [];
  // A faster finish not made sure of yet, and when that was last done.
  #found: (ScoutRun & { at: Node }) | null = null;
  #settled = 0;
  #checkMs = 0;
  // Where the fastest run made sure of ends.
  #best: Node | null = null;
  // The best run's node in each cell, and how much each place on it is worth another go.
  #path: (Node | undefined)[] = [];
  #worth: { n: Node; w: number; tried: number }[] = [];
  // What a place must cost less than to be ahead, by cell; the furthest one that does, and drives since it moved.
  #bar = new Float64Array(0);
  #lead = -1;
  #pushes = 0;
  readonly stats = { drives: 0, frames: 0, snaps: 0, replays: 0, again: 0, traps: 0, late: 0, unsound: 0 };

  constructor(sim: Sim, track: TrackLoad, line: Line, seed: number) {
    this.#sim = sim;
    this.line = line;
    this.#rand = mulberry(seed);
    const before = new Int32Array(sim.heap.buffer).slice();
    this.#car = sim.newCar(track);
    this.#snaps = new Snaps(sim, this.#car, before);
    this.#cells = Array.from({ length: Math.ceil((line.arc[line.n - 1] + 1) / CELL) + 1 }, () => []);
    this.#root = { from: null, keys: new Uint8Array(0), t: 0, i: 0, lat: 0, v: 0, cost: 0, snap: this.#snaps.save(null), genes: PLAIN, off: 0, tries: 0, dead: 0, used: 0, x: 0, y: 0, z: 0, bad: false };
    this.#cells[0].push(this.#root);
    this.#last = this.#root;
    // Below any place the line goes soon.
    this.#floor = new Float32Array(line.n);
    for (let i = 0; i < line.n; i++) {
      let y = Infinity, e = Math.min(line.n - 1, i + 12);
      while (e < line.n - 1 && line.air[e]) e++;
      for (let k = Math.max(0, i - 8); k <= e; k++) y = Math.min(y, line.p[k * 3 + 1]);
      this.#floor[i] = y - 2.5;
    }
    // What a unit/s more is worth here: the way it gains until the next place that caps the speed, over the speed.
    this.#credit = new Float32Array(line.n);
    let left = 0;
    for (let i = line.n - 2; i >= 0; i--) {
      const dt = (line.time[i + 1] - line.time[i]) / 1000;
      left = line.v[i] >= line.cap[i] * 0.98 ? 0 : left + dt;
      this.#credit[i] = (1000 * (1 - Math.exp(-DRAG * left))) / DRAG / Math.max(12, line.v[i]);
    }
  }

  // Share of the line driven, 0..1.
  get reached() {
    return Math.min(1, (this.#front * CELL) / this.line.arc[this.line.n - 1]);
  }
  // Where the search has got to, as an index into the line.
  get front() {
    const best = this.#cells[this.#front];
    return best?.[0]?.i ?? 0;
  }
  // Drives since the front last moved.
  get stuck() {
    return this.#since;
  }

  // Starts counting drives without getting on anew.
  rest() {
    this.#since = 0;
  }

  dispose() {
    this.#snaps.reset();
    this.#sim.deleteCar(this.#car);
  }

  #enter(n: Node) {
    this.#look();
    this.#lost = false;
    this.#last = n;
    n.used = ++this.#clock;
    if (n.snap) return this.#snaps.restore(n.snap);
    const chain: Node[] = [];
    let a: Node = n;
    while (!a.snap) {
      chain.push(a);
      a = a.from!;
    }
    this.#snaps.restore(a.snap);
    for (const c of chain.reverse()) for (const k of c.keys) this.#press(k);
    this.stats.replays++;
    this.stats.again += n.t - a.t;
    this.#hold(n);
  }

  // Learns which pages this drive has changed. Before any restore, which only puts back pages known to change.
  // True if the state in memory can't be trusted any more.
  #look() {
    const late = this.#snaps.look();
    this.#looks++;
    while (this.#fresh.length && this.#fresh[0].look < this.#looks - ROUND) this.#fresh.shift();
    if (late) {
      this.stats.late++;
      for (const f of this.#fresh.splice(0)) if (f.n !== this.#root) f.n.snap = null;
    }
    return late;
  }

  #hold(n: Node) {
    this.#lost = this.#look();
    this.#fresh.push({ n, look: this.#looks });
    let a = n.from;
    while (a && !a.snap) a = a.from;
    n.snap = this.#snaps.save(a?.snap ?? null);
    n.used = ++this.#clock;
    this.stats.snaps++;
    if (n === this.#root) return;
    this.#held.push(n);
    if (this.#held.length <= MAX_SNAPS) return;
    this.#held.sort((x, y) => y.used - x.used);
    for (const old of this.#held.splice((MAX_SNAPS * 3) >> 2)) old.snap = null;
  }

  #press(k: number) {
    const keys = this.#keys;
    keys.up = (k & 1) !== 0;
    keys.right = (k & 2) !== 0;
    keys.down = (k & 4) !== 0;
    keys.left = (k & 8) !== 0;
    this.stats.frames++;
    return this.#sim.step(this.#car, keys);
  }

  // The plain way to drive; once a run is in, up to a fifth faster through bends than the line's cautious speeds.
  #plain(): Genes {
    return this.runs.length ? { ...PLAIN, pace: 1 + this.#rand() * 0.2 } : PLAIN;
  }

  #vary(g: Genes, wild: number): Genes {
    const r = this.#rand, o = { ...g, key: 0 };
    if (r() < 0.5) o.pace = Math.max(0.5, Math.min(1.5, o.pace + (r() + r() - 1) * 0.35 * wild));
    if (r() < 0.5) o.side = r() < 0.3 ? 0 : Math.max(-1, Math.min(1, o.side + (r() + r() - 1) * 1.2 * wild));
    if (r() < 0.3) o.tau = 0.2 + r() * 0.6;
    if (r() < 0.3) o.lead = r() * 0.35;
    if (r() < 0.3) o.nose = r();
    if (r() < 0.3) o.air = Math.floor(r() * 4);
    if (r() < 0.4 * wild) {
      o.key = 1 + Math.floor(r() * 6);
      o.from = Math.floor(r() * 500);
      o.long = o.key > 4 ? 200 + Math.floor(r() * 900) : 30 + Math.floor(r() * r() * 500);
    }
    return o;
  }

  // Follows the line from i to the point nearest the car; its distance goes to #dist.
  #dist = 0;
  #place(i: number, r: Raw, reach = 14) {
    const p = this.line.p, n = this.line.n;
    let best = i, bd = Infinity;
    for (let k = Math.max(0, i - 4), e = Math.min(n - 1, i + reach); k <= e; k++) {
      const dx = r.x - p[k * 3], dy = r.y - p[k * 3 + 1], dz = r.z - p[k * 3 + 2], d = dx * dx + dy * dy + dz * dz;
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    this.#dist = bd ** 0.5;
    return best;
  }

  // Keeps the state the car is in (reached from `from` with the logged keys) as cell c's, if it is good enough.
  #arrive(from: Node, genes: Genes, off: number, len: number, t: number, i: number, lat: number, v: number, c: number): Node | null {
    const n: Node = { from, keys: this.#log.slice(0, len), t, i, lat, v, cost: t - this.#credit[i] * (Math.min(v, this.line.cap[i] * 1.05) - this.line.v[i]), snap: null, genes, off, tries: 0, dead: 0, used: 0, x: this.#raw.x, y: this.#raw.y, z: this.#raw.z, bad: false };
    if (!this.#keep(c, n)) return null;
    let a = from;
    while (!a.snap) a = a.from!;
    this.#lost = false;
    if (t - a.t >= SNAP_EVERY) this.#hold(n);
    if (this.#lost) {
      n.snap = null;
      this.#cells[c].splice(this.#cells[c].indexOf(n), 1);
      return null;
    }
    if (c > this.#front && !this.#crashed(n)) {
      this.#front = c;
      this.#since = 0;
    }
    return n;
  }

  #crashed(n: Node) {
    if (this.runs.length) return false;
    const L = this.line;
    let a = n;
    for (let k = 0; k < 4 && a.from; k++) {
      a = a.from;
      if (Math.min(a.v, L.cap[a.i]) - n.v - Math.max(0, L.v[a.i] - L.v[n.i]) > CRASH) return true;
    }
    return false;
  }

  // The keys that lead to the furthest place reached.
  way(): Uint8Array {
    return this.#join(this.#cells[this.#front]?.[0] ?? this.#root, 0);
  }

  #join(at: Node, len: number) {
    const parts: Uint8Array[] = [this.#log.slice(0, len)];
    for (let n: Node | null = at; n; n = n.from) parts.push(n.keys);
    const keys = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
    let o = 0;
    for (const p of parts.reverse()) {
      keys.set(p, o);
      o += p.length;
    }
    return keys;
  }

  // Takes over a drive made along another line, as far as it keeps to this one.
  follow(keys: Uint8Array) {
    const L = this.line, r = this.#raw, vel = this.#vel;
    this.#enter(this.#root);
    let at = this.#root, len = 0, i = 0, cell = 0;
    for (let t = 1; t <= keys.length; t++) {
      if (len === this.#log.length) this.#grow();
      const u = this.#press((this.#log[len++] = keys[t - 1]));
      if (t % HOLD) continue;
      readRaw(u, r);
      i = this.#place(i, r, r.wheels >= 2 ? 40 : 14);
      const c = Math.floor(L.arc[i] / CELL), o = i * 3;
      if (this.#dist > (L.air[i] || r.wheels === 0 ? OFF_AIR : ON_LINE) || L.cp[Math.max(0, i - 8)] > r.cp) return;
      if (c <= cell || r.wheels < 2 || this.#dist > ON_LINE) continue;
      cell = c;
      this.#sim.velocity(this.#car, vel);
      const next = this.#arrive(at, PLAIN, 0, len, t, i, (r.x - L.p[o]) * L.left[o] + (r.y - L.p[o + 1]) * L.left[o + 1] + (r.z - L.p[o + 2]) * L.left[o + 2], Math.hypot(vel[0], vel[1], vel[2]), c);
      if (this.#lost) return;
      if (next) {
        at = next;
        len = 0;
      }
    }
  }

  #grow() {
    const more = new Uint8Array(this.#log.length * 2);
    more.set(this.#log);
    this.#log = more;
  }

  // Drives on from a node until the run ends or leads nowhere new. Returns how far it got (index into the line).
  // own: cells after which it does what the best run did from there on.
  #drive(node: Node, genes: Genes, patience: number, own = Infinity): number {
    const L = this.line, r = this.#raw, vel = this.#vel, fw = this.#fw, up = this.#up;
    this.stats.drives++;
    node.tries++;
    this.#enter(node);
    let at = node, g = genes, i = node.i, t = node.t, len = 0, start = t;
    let cell = Math.floor(L.arc[i] / CELL), far = i, farAt = t, flown = 0, useless = 0, tail = 0, s = this.#sim.steerInput(this.#car), target = s;
    let base = 1;
    // A state to decide from: the car's own, one frame on (steering held).
    readRaw(this.#press(this.#log[0] = 1 | (s > 0.005 ? 8 : s < -0.005 ? 2 : 0)), r);
    len = 1;
    t++;
    for (;;) {
      this.#sim.velocity(this.#car, vel);
      axes(r, fw, up);
      i = this.#place(i, r);
      const u = i * 3, v = Math.hypot(vel[0], vel[1], vel[2]);
      const lx = L.left[u], ly = L.left[u + 1], lz = L.left[u + 2];
      const ex = r.x - L.p[u], ey = r.y - L.p[u + 1], ez = r.z - L.p[u + 2];
      const lat = ex * lx + ey * ly + ez * lz;
      if (i > far + 1) {
        far = i;
        farAt = t;
      }
      const last = i >= L.n - 2;
      if (last) tail += HOLD;
      // In the air nothing is reached yet: that is known where it lands.
      if (r.wheels >= 2) {
        if (flown > 60) i = this.#place(i, r, 90);
        flown = 0;
      } else flown += HOLD;
      const c = Math.floor(L.arc[i] / CELL);
      if (c > cell && !last && r.wheels >= 2 && this.#dist < ON_LINE && Math.abs(ex * L.up[i * 3] + ey * L.up[i * 3 + 1] + ez * L.up[i * 3 + 2]) < 1.5) {
        cell = c;
        const next = this.#arrive(at, g, t - len - start, len, t, i, lat, v, c);
        if (next) {
          at = next;
          len = 0;
          useless = 0;
          if (this.#since < CLEAN && c > this.#front) break;
        } else if (this.#lost || ++useless > patience) break;
        const best = this.#path[c];
        if (own < Infinity && best && t - best.t > BEHIND + (v - best.v) * 20) break;
        if (--own < 0) {
          let k = c + 1;
          while (k < c + 12 && !this.#path[k]) k++;
          const to = this.#path[k];
          if (to) {
            g = to.genes;
            start = t - to.off;
          }
        } else if (this.#rand() < 0.12) g = this.#vary(g, 0.6);
      }
      const behind = Math.max(0, i - 8);
      if (
        L.cp[behind] > r.cp || this.#dist > (r.wheels > 0 && !L.air[i] ? OFF_GROUND : OFF_AIR) || t - farAt > (r.wheels > 0 ? STALL_MS : FALL_MS) || r.y < this.#floor[i] ||
        tail > TAIL_MS || (r.wheels === 0 && up[0] * L.up[u] + up[1] * L.up[u + 1] + up[2] * L.up[u + 2] < -0.2 && v < 8)
      )
        break;
      // Steering for the curve ahead, and back to the line.
      const room = g.side > 0 ? g.side * L.hi[i] : -g.side * L.lo[i];
      const err = lat - Math.max(L.lo[i], Math.min(L.hi[i], room));
      const j = Math.min(L.n - 1, i + Math.round(v * g.lead));
      const dx = L.dir[u], dy = L.dir[u + 1], dz = L.dir[u + 2];
      const nx = L.up[u], ny = L.up[u + 1], nz = L.up[u + 2];
      const slide = v > 6 ? 1 - g.nose : 0, q = v > 6 ? 1 / v : 0;
      const hx = fw[0] * (1 - slide) + vel[0] * q * slide, hy = fw[1] * (1 - slide) + vel[1] * q * slide, hz = fw[2] * (1 - slide) + vel[2] * q * slide;
      const cx = dy * hz - dz * hy, cy = dz * hx - dx * hz, cz = dx * hy - dy * hx;
      const head = Math.atan2(cx * nx + cy * ny + cz * nz, dx * hx + dy * hy + dz * hz);
      const reach = Math.max(4, v * g.tau);
      const want = -Math.max(-0.7, Math.min(0.7, err / reach));
      const bend = L.curv[j] + (1.6 * (want - head)) / reach;
      target = bend * tightest(v);
      if (r.speed < -3) target = -target;
      // A car in the air points where it will land.
      let keys = 1;
      const cap = Math.min(L.cap[i], L.cap[Math.min(L.n - 1, i + 2)]) * g.pace;
      if (v > cap + 3.5) keys = 4;
      else if (v > cap + 0.4) keys = 0;
      if (Math.abs(target) > 1.6 && r.wheels >= 2 && v > 15 && Math.abs(err) > 1 && err * target < 0) keys = 0;
      if (r.wheels === 0) keys = AIR[g.air];
      const since = t - start;
      if (g.key && since >= g.from && since < g.from + g.long) {
        if (g.key === 1) keys = 4;
        else if (g.key === 2) keys = 0;
        else if (g.key < 5) target = g.key === 3 ? 1 : -1;
        else if (r.wheels) keys = 1;
      }
      target = target > 1 ? 1 : target < -1 ? -1 : target;
      if (len + HOLD > this.#log.length) this.#grow();
      let u8: Uint8Array | null = null;
      s = this.#sim.steerInput(this.#car);
      for (let k = 0; k < HOLD; k++) {
        const zero = s > 0 ? Math.max(0, s - 0.01) : Math.min(0, s + 0.01), l = Math.min(1, s + 0.01), rr = Math.max(-1, s - 0.01);
        const a = Math.abs(l - target), b = Math.abs(rr - target), z = Math.abs(zero - target);
        const side = a < b && a < z ? 8 : b < a && b < z ? 2 : 0;
        s = side === 8 ? l : side === 2 ? rr : zero;
        const key = keys | side;
        this.#log[len++] = key;
        u8 = this.#press(key);
        // The finish flag is the lowest but one bit of the flags after id, frames and speed.
        if (u8[11] & 2) break;
      }
      readRaw(u8!, r);
      t += u8![11] & 2 ? 0 : HOLD;
      if (r.finished) {
        this.#finish(at, len, r.finishFrames);
        base = 0;
        break;
      }
    }
    if (base && far < node.i + 30) node.dead++;
    return base ? far : L.n;
  }

  #finish(at: Node, len: number, frames: number) {
    const best = Math.min(this.#found?.frames ?? Infinity, this.runs[0]?.frames ?? Infinity);
    if (best <= frames) return;
    this.#found = { keys: this.#join(at, len).slice(0, frames), frames, at };
    this.#follow(at);
    if (!this.runs.length || performance.now() - this.#settled > this.#rest()) this.settle();
  }

  // Between two checks of a finish: they take a small part of the time.
  #rest() {
    return Math.max(SETTLE_MS, this.#checkMs * 8);
  }

  // Makes sure of the fastest finish found by driving it again from the start.
  settle() {
    const f = this.#found;
    this.#found = null;
    if (!f) return;
    const t0 = performance.now(), ok = this.check(f);
    this.#settled = performance.now();
    this.#checkMs = this.#settled - t0;
    if (!ok) {
      this.#sound(f.at);
      if (this.#best) this.#follow(this.#best);
      return;
    }
    this.#best = f.at;
    this.#front = this.#cells.length - 1;
    this.runs.unshift({ keys: f.keys, frames: f.frames });
    this.runs.length = Math.min(this.runs.length, 6);
  }

  // Takes the drive to this node as the best run: its places, and what each costs over the line's own time. The time
  // it takes to get back up to speed counts where the speed was lost: that is where to do something else.
  #follow(at: Node) {
    const L = this.line;
    this.#path = [];
    this.#worth = [];
    this.#bar = new Float64Array(this.#cells.length).fill(-Infinity);
    this.#lead = -1;
    const chain: Node[] = [];
    for (let n: Node = at; n.from; n = n.from) chain.push(n);
    let cause: { n: Node; w: number; tried: number } | null = null;
    for (const n of chain.reverse()) {
      const a = n.from!, c = Math.floor(L.arc[n.i] / CELL);
      this.#path[c] = n;
      this.#bar[c] = n.cost;
      const lost = Math.min(a.v, L.cap[a.i]) - n.v - Math.max(0, L.v[a.i] - L.v[n.i]);
      const late = Math.max(0, n.t - a.t - (L.time[n.i] - L.time[a.i]));
      const own = { n, w: 12 + 40 * Math.max(0, lost - 1), tried: 0 };
      this.#worth.push(own);
      if (lost > 4) cause = own;
      (cause ?? own).w += late;
      if (n.v > L.v[n.i] * 0.92) cause = null;
    }
  }

  // The furthest place ahead of the best run, or -1.
  #ahead() {
    let c = this.#cells.length - 1;
    while (c > 0 && !(this.#cells[c].length && this.#cells[c][0].cost < this.#bar[c] - AHEAD)) c--;
    if (c <= 0) return (this.#lead = -1);
    if (c !== this.#lead) {
      this.#lead = c;
      this.#pushes = 0;
    } else if (++this.#pushes > PUSHES) {
      for (let k = 0; k <= c; k++) if (this.#cells[k].length) this.#bar[k] = Math.min(this.#bar[k], this.#cells[k][0].cost);
      return (this.#lead = -1);
    }
    return c;
  }

  // A place on the best run some way before one where it loses time.
  #weak(): Node {
    const r = this.#rand;
    let sum = 0, pick = this.#worth[0];
    for (const p of this.#worth) {
      const w = p.w / (1 + 0.1 * p.tried);
      sum += w;
      if (r() * sum < w) pick = p;
    }
    pick.tried++;
    // Back from there by time on the ground: what a flight comes to is decided before it.
    let n = pick.n.from!, left = r() * 2000;
    while (n.from && (left -= Math.min(300, n.t - n.from.t)) > 0) n = n.from;
    return n;
  }

  // Drives a node's whole chain again from the start. A snapshot that missed a page shows as a different place:
  // what came from it goes.
  #sound(n: Node) {
    const chain: Node[] = [], r = this.#raw;
    for (let a: Node | null = n; a?.from; a = a.from) chain.push(a);
    this.#snaps.reset();
    for (const c of chain.reverse()) {
      let u: Uint8Array | null = null;
      for (const k of c.keys) u = this.#press(k);
      if (u) readRaw(u, r);
      if (!u || (r.x === c.x && r.y === c.y && r.z === c.z)) continue;
      this.stats.unsound++;
      c.bad = true;
      for (const cell of this.#cells)
        for (let k = cell.length - 1; k >= 0; k--) {
          for (let a: Node | null = cell[k]; a; a = a.from) if (a.bad) {
            cell[k].snap = null;
            cell.splice(k, 1);
            break;
          }
        }
      while (this.#front > 0 && !this.#cells[this.#front].length) this.#front--;
      return false;
    }
    return true;
  }

  // Puts a state into its cell if it is one of the best there.
  #keep(c: number, n: Node) {
    const cell = this.#cells[c];
    const rank = (x: Node) => x.cost + (x.tries > 2 ? (220 * x.dead) / 3 : 0);
    const twin = cell.findIndex((x) => Math.abs(x.lat - n.lat) < 0.6 && Math.abs(x.v - n.v) < 4);
    if (twin >= 0) {
      if (rank(cell[twin]) <= n.cost + 1) return false;
      cell[twin] = n;
    } else if (cell.length < KEEP) cell.push(n);
    else {
      let worst = 0;
      for (let k = 1; k < cell.length; k++) if (rank(cell[k]) > rank(cell[worst])) worst = k;
      if (rank(cell[worst]) <= n.cost) return false;
      cell[worst] = n;
    }
    cell.sort((a, b) => rank(a) - rank(b));
    return true;
  }

  #pick(cell: Node[]) {
    // The best more often, less the more they were tried.
    let pick = cell[0], best = -Infinity;
    for (let k = 0; k < cell.length; k++) {
      const n = cell[k], score = -0.5 * k - 0.35 * n.tries - n.dead + this.#rand() * 2.5;
      if (score > best) {
        best = score;
        pick = n;
      }
    }
    return pick;
  }

  // One drive.
  turn() {
    const r = this.#rand;
    if (this.#found && performance.now() - this.#settled > this.#rest()) this.settle();
    try {
      if (!this.runs.length) {
        if (this.#since === CLEAN) {
          let far = this.#cells.length - 1;
          while (far > this.#front && !this.#cells[far].length) far--;
          if (far > this.#front) {
            this.#front = far;
            this.#since = 0;
          }
        }
        const back = (0.75 + this.#since * 0.175) * Math.max(1, (this.#cells[this.#front][0]?.v ?? 0) / 25);
        let c = this.#front - Math.floor(-Math.log(1 - r() * 0.98) * back);
        c = Math.max(0, c);
        while (c > 0 && !this.#cells[c].length) c--;
        this.#since++;
        const n = this.#pick(this.#cells[c]);
        this.#drive(n, n.tries === 0 ? { ...n.genes, key: 0 } : r() < 0.2 ? PLAIN : this.#vary(r() < 0.5 ? n.genes : PLAIN, Math.min(1.6, 0.6 + this.#since * 0.02)), 5);
        return;
      }
      const u = r(), lead = this.#ahead();
      if (lead > 0 && u < 0.75) {
        // Ahead of the best run: on from there like the first time, with what it did there as often as not.
        let c = Math.max(0, lead - Math.floor(-Math.log(1 - r() * 0.98) * (0.75 + this.#pushes * 0.12) * Math.max(1, this.#cells[lead][0].v / 25)));
        while (c > 0 && !this.#cells[c].length) c--;
        const n = this.#pick(this.#cells[c]);
        if (n.tries === 0) this.#drive(n, { ...n.genes, key: 0 }, 6, r() < 0.5 ? 0 : Infinity);
        else this.#drive(n, r() < 0.15 ? this.#plain() : this.#vary(r() < 0.5 ? n.genes : this.#plain(), Math.min(1.4, 0.6 + this.#pushes * 0.03)), 6, r() < 0.5 ? 1 + Math.floor(r() * 12) : Infinity);
        return;
      }
      let n: Node;
      if (this.#worth.length && u < 0.93) n = this.#weak();
      else {
        let c = Math.floor(r() * this.#cells.length);
        while (c > 0 && !this.#cells[c].length) c--;
        n = this.#pick(this.#cells[c]);
      }
      this.#drive(n, this.#vary(r() < 0.6 ? n.genes : this.#plain(), 0.4 + r() * 0.9), 6, 1 + Math.floor(r() * r() * 24));
    } catch (error) {
      // Broken physics from a snapshot that missed a page: a trap, or an exception of the module's own (a number).
      if (!(error instanceof WebAssembly.RuntimeError) && typeof error !== 'number') throw error;
      if (++this.stats.traps > 30) throw error;
      this.#fresh.length = 0;
      if (!this.#sound(this.#last)) return;
      if (this.#last !== this.#root) this.#last.snap = null;
      this.#last.dead++;
    }
  }

  // Replays a run on the car from the start; its frames if it finishes in them.
  check(run: ScoutRun) {
    this.#snaps.reset();
    const r = this.#raw;
    for (let i = 0; i < run.frames; i++) {
      const u = this.#press(run.keys[i]);
      if (u[11] & 2) return readRaw(u, r).finishFrames === run.frames;
    }
    return false;
  }
}

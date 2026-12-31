// Finds a drive round a track without anybody's run on it: plans a way (surface.ts), a line along it (line.ts) and
// searches for a drive of it (scout.ts). Where no drive gets through, it plans another way round that place.
import type { Gate } from './gates.ts';
import { lineOf, type Line } from './line.ts';
import type { PlacedPart, TrackRays } from './rays.ts';
import { Scout, type ScoutRun } from './scout.ts';
import type { Sim, TrackLoad } from './sim.ts';
import { findWay, Surface, type WayInfo, type WayOptions } from './surface.ts';

export interface Course {
  sim: Sim;
  load: TrackLoad;
  rays: TrackRays;
  placed: PlacedPart[];
  groups: Gate[][];
  finish: Gate[];
  // Drive on every part: a Better Editor track's ground is made from its parts, so with fewer a run comes out different.
  whole: boolean;
}

// Drives without getting on before another way is tried; it grows with every way.
const PATIENCE = 70;
// How far round a place that couldn't be driven the next way pays more, units, and how much more per node.
const ROUND = 7;
const DEARER = 30;
// Longest a way may take to plan, ms.
const PLAN_MS = 12_000;
// Ways that get stuck within this far of each other are stuck at the same place.
const SAME = 40;
// What scouts of one track price differently, so they don't all plan the same way.
const TASTES: WayOptions[] = [
  { jumpCost: 30, fast: 1, guess: 0.6, off: 600 },
  { jumpCost: 60, fast: 0.5, guess: 0.8, off: 1200 },
  { jumpCost: 15, fast: 1, guess: 0.6, off: 250 },
  { jumpCost: 30, fast: 0.5, guess: 0.8, off: 60 },
];
// How much further round, of the whole way, makes a drive worth handing to the other scouts.
const LEAD = 0.03;
// Times it starts over after broken physics.
const MENDS = 5;

// The track with only the parts a car on the line can touch.
const CELL = 16, REACH = 3;
function near(sim: Sim, t: TrackLoad, L: Line): TrackLoad {
  const key = (x: number, y: number, z: number) => ((x & 1023) << 20) | ((y & 1023) << 10) | (z & 1023);
  const cells = new Set<number>();
  let last = -1;
  for (let i = 0; i < L.n; i += 4) {
    const x = Math.floor(L.p[i * 3] / CELL), y = Math.floor(L.p[i * 3 + 1] / CELL), z = Math.floor(L.p[i * 3 + 2] / CELL);
    if (key(x, y, z) === last) continue;
    last = key(x, y, z);
    for (let a = -REACH; a <= REACH; a++) for (let b = -REACH; b <= REACH; b++) for (let c = -REACH; c <= REACH; c++) cells.add(key(x + a, y + b, z + c));
  }
  return sim.prune(t, (x, y, z, _id, cp, start) => cp != null || start != null || cells.has(key(Math.floor((x * 5) / CELL), Math.floor((y * 5) / CELL), Math.floor((z * 5) / CELL))));
}

export class Pioneer {
  readonly #c: Course;
  readonly #seed: number;
  readonly #surface: Surface;
  readonly #goals: Gate[][];
  #avoid = new Float32Array(0);
  #scout: Scout | null = null;
  #ways = 0;
  // The best drive so far, and how much of its line it covers.
  #keys = new Uint8Array(0);
  #kept = 0;
  // One from another scout to take over next, and how far this one was when it last handed its own on.
  #next: Uint8Array | null = null;
  #told = 0;
  #broken = 0;
  // Where its ways got stuck.
  readonly #stuck: [number, number, number][] = [];
  // Why there is no way at all.
  lost = '';
  readonly info: WayInfo = {};

  constructor(c: Course, seed: number) {
    this.#c = c;
    this.#seed = seed;
    this.#surface = new Surface(c.rays, c.placed);
    this.#goals = [...c.groups, c.finish];
  }

  get runs(): ScoutRun[] {
    return this.#scout?.runs ?? [];
  }
  get reached() {
    return this.#scout?.reached ?? 0;
  }
  get ways() {
    return this.#ways;
  }
  get line(): Line | null {
    return this.#scout?.line ?? null;
  }
  get scout() {
    return this.#scout;
  }

  #plan() {
    const c = this.#c, s = c.load.start as { position: { x: number; y: number; z: number }; quaternion: { x: number; y: number; z: number; w: number } };
    const q = s.quaternion;
    const heading: [number, number, number] = [2 * (q.x * q.z + q.y * q.w), 2 * (q.y * q.z - q.x * q.w), 1 - 2 * (q.x * q.x + q.y * q.y)];
    const way = findWay(this.#surface, c.groups, c.finish, s.position, heading, this.info, { avoid: this.#avoid, ms: PLAN_MS, ...TASTES[(this.#seed + this.#ways) % TASTES.length] });
    const line = way && lineOf(c.rays, way, this.#goals);
    this.#ways++;
    if (!way || !line) return false;
    this.#scout?.dispose();
    this.#scout = new Scout(c.sim, this.#track(line), line, this.#seed * 7919 + this.#ways);
    if (this.#keys.length) this.#next = this.#keys;
    return true;
  }

  #track(line: Line) {
    return this.#c.whole ? this.#c.load : near(this.#c.sim, this.#c.load, line);
  }

  #mend() {
    const old = this.#scout!, runs = old.runs;
    old.dispose();
    this.#scout = new Scout(this.#c.sim, this.#track(old.line), old.line, this.#seed * 7919 + this.#ways + 977 * this.#broken);
    this.#scout.runs = runs;
  }

  // Makes the place where the drives end dearer: from just before it to where the way next touches down.
  #shun() {
    const L = this.#scout!.line, S = this.#surface, f = this.#scout!.front;
    // Stuck about where it was before: a wider bend round it than last time.
    const x = L.p[f * 3], y = L.p[f * 3 + 1], z = L.p[f * 3 + 2];
    const again = this.#stuck.filter((s) => Math.hypot(s[0] - x, s[1] - y, s[2] - z) < SAME).length;
    this.#stuck.push([x, y, z]);
    const round = ROUND * (1 + 0.6 * again), dearer = DEARER * (1 + again);
    let e = f;
    while (e < L.n - 1 && !L.air[e] && e < f + 16) e++;
    while (e < L.n - 1 && L.air[e]) e++;
    const at = [f, Math.min(L.n - 1, f + 8), e];
    if (this.#avoid.length < S.size) {
      const more = new Float32Array(S.size);
      more.set(this.#avoid);
      this.#avoid = more;
    }
    for (let i = 0; i < S.size; i++)
      for (const k of at) {
        const dx = S.p[i * 6] - L.p[k * 3], dy = S.p[i * 6 + 1] - L.p[k * 3 + 1], dz = S.p[i * 6 + 2] - L.p[k * 3 + 2];
        if (dx * dx + dy * dy + dz * dz < round * round) {
          this.#avoid[i] += dearer;
          break;
        }
      }
  }

  // Takes over a drive another scout made (it got `reached` of its way round), as far as it is along this way.
  follow(keys: Uint8Array, reached: number) {
    if (reached >= this.#kept) {
      this.#keys = keys;
      this.#kept = reached;
    }
    if (reached > this.reached + LEAD || (reached === 1 && !this.runs.length)) this.#next = keys;
  }

  // Its own drive that got furthest, once it is further than the last one asked for.
  lead(): Uint8Array | null {
    if (!this.#scout || this.reached < this.#told + LEAD) return null;
    this.#told = this.reached;
    return this.#scout.way();
  }

  // Works for about `ms`; false once there is nothing left to try.
  work(ms: number) {
    const until = performance.now() + ms;
    while (performance.now() < until) {
      if (!this.#scout) {
        if (this.lost) return false;
        if (!this.#plan() && this.#ways >= TASTES.length) {
          this.lost = this.info.why ?? 'no line';
          return false;
        }
        continue;
      }
      if (!this.#scout.runs.length && this.#scout.stuck > PATIENCE * (1 + 0.5 * this.#ways)) {
        const keys = this.#scout.way();
        if (this.#scout.reached >= this.#kept) {
          this.#keys = keys;
          this.#kept = this.#scout.reached;
        }
        this.#shun();
        if (!this.#plan()) this.#scout.rest();
      }
      const next = this.#next;
      this.#next = null;
      try {
        if (next) this.#scout.follow(next);
        this.#scout.turn();
      } catch (error) {
        // The physics broke (Scout.turn): the same way again, in clean memory.
        if (++this.#broken > MENDS) throw error;
        this.#mend();
      }
    }
    return true;
  }

  dispose() {
    this.#scout?.dispose();
    this.#scout = null;
  }
}

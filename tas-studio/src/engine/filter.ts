// The search's GPU half. It drives thousands of changed windows at once in a close copy of the physics (gpu/) and passes
// on the most promising few; the search workers drive those in the exact physics, and only what they say counts.
import { Mutator } from '../core/changes.ts';
import { better, Judge, type Score } from '../core/goals.ts';
import { boxOf, carBox, gap, newBox, POSE, type Box } from '../core/box.ts';
import { FINISHED, readPose } from '../core/columns.ts';
import { rng, type Rng } from '../core/rng.ts';
import { CAR_STATE_FLOATS, CS, readCarState } from '../gpu/layout.ts';
import { packFx } from '../gpu/fx.ts';
import { worldTriangles } from '../gpu/world.ts';
import { FLAG_LEFT_WORLD, FLAG_NON_FINITE, MAX_GATES, SAMPLE_FLOATS, packWorld, type GateBox, type PackedWorld, type RolloutJob, type RolloutResult } from '../gpu/gpusim.ts';
import type { Machine } from './machine.ts';
import type { SearchJob } from './job.ts';
import type { InitPart, World } from './world.ts';

// What a car near the path (x y z ...) can touch.
export function packTrack(m: Machine, world: World, parts: InitPart[], path: ArrayLike<number>, radius: number): PackedWorld {
  if (m.closed) throw new Error('This version of Better Editor is not known to the graphics card');
  const fx = m.fx();
  const extra = world.extra ? [{ id: 255, x: world.offset.x / 5, y: world.offset.y / 5, z: world.offset.z / 5, rot: 0, axis: 0, always: true }] : [];
  const more = world.extra ? nearby(world.extra, world.offset, path, radius) : null;
  const packed = packWorld(worldTriangles(more ? [...parts.filter((x) => x.id !== 255), { id: 255, vertices: more }] : parts, [...world.placed, ...extra], { vertices: world.load.mountain, offset: world.offset }, { path, radius }));
  packed.fx = fx && packFx(fx.tables, fx.car, path, radius, world.gates.cps);
  return packed;
}
// The triangles of one big mesh that are near the path: a Better Editor track is a single one, often far bigger than
// the stretch being driven.
function nearby(v: Float32Array, o: { x: number; y: number; z: number }, path: ArrayLike<number>, radius: number): Float32Array {
  const C = 16, cells = new Set<number>(), seen = new Set<number>(), R = Math.ceil(radius / C), key = (x: number, y: number, z: number) => (x + 2048) * 16777216 + (y + 2048) * 4096 + (z + 2048);
  for (let i = 0; i + 2 < path.length; i += 3) {
    const x = Math.floor((path[i] - o.x) / C), y = Math.floor((path[i + 1] - o.y) / C), z = Math.floor((path[i + 2] - o.z) / C), k = key(x, y, z);
    if (seen.has(k)) continue;
    seen.add(k);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) cells.add(key(x + a, y + b, z + c));
  }
  const out = new Float32Array(v.length);
  let n = 0;
  for (let i = 0; i + 8 < v.length; i += 9) {
    const lo = [0, 1, 2].map((k) => Math.floor(Math.min(v[i + k], v[i + 3 + k], v[i + 6 + k]) / C)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(v[i + k], v[i + 3 + k], v[i + 6 + k]) / C));
    let hit = (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 512;
    for (let x = lo[0]; x <= hi[0] && !hit; x++) for (let y = lo[1]; y <= hi[1] && !hit; y++) for (let z = lo[2]; z <= hi[2] && !hit; z++) hit = cells.has(key(x, y, z));
    if (hit) for (let k = 0; k < 9; k++) out[n++] = v[i + k];
  }
  return out.slice(0, n);
}

export interface Elite { keys: Uint8Array; score: Score }
export interface Batch { picks: Uint8Array[]; tries: number; gpuMs: number }

// Runs a job on the page's GPU, in the world that came with the first one.
export type Runner = (job: RolloutJob | null, world: PackedWorld | null) => Promise<RolloutResult | null>;

const ELITES = 24;
// Car-ticks in one go: small enough that a find is built on a few times a second.
const WORK = 7e6;
const BEAM = 48;

const gateBox = (b: Box): GateBox => ({ center: [...b.c], half: [...b.h], rot: [b.u[0], b.u[3], b.u[6], b.u[1], b.u[4], b.u[7], b.u[2], b.u[5], b.u[8]] });
const hash = (k: Uint8Array) => {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < k.length; i++) {
    a = Math.imul(a ^ k[i], 16777619);
    b = (Math.imul(b, 33) + k[i]) | 0;
  }
  return (a >>> 0) * 2097152 + (b & 2097151);
};

export class Filter {
  readonly #run: Runner;
  #world: PackedWorld | null;
  readonly #job: SearchJob;
  readonly #mut: Mutator;
  readonly #r: Rng;
  readonly #start: Float32Array;
  readonly #gates: GateBox[] = [];
  // Per goal still ahead at the window's start: its gates, whether they have to come in order, and its boxes.
  readonly #goals: { at: number[]; strict: boolean[]; boxes: Box[] }[] = [];
  readonly #near: Box[] = [];
  #noGo = 0;
  readonly #ticks: number;
  readonly #worth: number;
  // The run as it is at the last tick driven here: where, and which way it goes.
  readonly #end = { p: [0, 0, 0], dir: [0, 0, 1], speed: 1 };
  #elites: Elite[] = [];
  // The best by the GPU's own count, and a loose handful from the last round: they are built on before anyone has
  // driven them exactly.
  #beam: { keys: Uint8Array; hash: number; hits: number; value: number }[] = [];
  #loose: Uint8Array[] = [];
  #tried = new Set<number>();
  readonly n: number;
  // Metres the GPU's copy of the unchanged run ended away from the exact one.
  drift = -1;

  constructor(run: Runner, m: Machine, world: World, parts: InitPart[], job: SearchJob) {
    this.#run = run;
    this.#job = job;
    this.#mut = new Mutator(job.changes, job.from, job.to);
    this.#r = rng(job.seed ^ 0x5bd1e995);
    const judge = new Judge(job.plan, world.gates), p = new Float64Array(POSE), path: number[] = [], all: number[] = [];
    m.restore(null);
    judge.reset(p);
    while (m.tick < job.from) {
      const f = readPose(m.step(job.keys[m.tick]), p);
      if (m.tick === 1) judge.reset(p);
      judge.step(m.tick, p, f >> 8, (f & FINISHED) !== 0, false);
    }
    if (!m.tick) readPose(m.step(0), p), m.restore(null);
    const had = judge.hits, v0 = Math.abs(p[7]);
    this.#start = readCarState(m.heap.buffer, m.carPointer(), m.fx());
    let over = -1;
    while (m.tick < job.check) {
      const f = readPose(m.step(job.keys[m.tick]), p);
      all.push(p[0], p[1], p[2], p[7]);
      if (m.tick % 40 === 0) path.push(p[0], p[1], p[2]);
      if (over < 0 && judge.step(m.tick, p, f >> 8, (f & FINISHED) !== 0, true)) over = m.tick;
      // A little past the finish is enough to know the way it was going.
      if (f & FINISHED && over >= 0 && m.tick > over + 20) break;
    }
    path.push(p[0], p[1], p[2]);
    // With only the time to beat, a try still on its way when the run has arrived has lost.
    const most = all.length / 4, t = (this.#ticks = Math.min(most, over >= 0 && job.plan.scoring.alpha === 0 ? over - job.from + 2 : most));
    const o = (t - 1) * 4, q = Math.max(0, t - 21) * 4, d = [0, 1, 2].map((i) => all[o + i] - all[q + i]), l = Math.hypot(...d) || 1;
    this.#end = { p: all.slice(o, o + 3), dir: d.map((x) => x / l), speed: Math.max(1, Math.abs(all[o + 3]) / 3.6) };
    this.#worth = job.worth || Math.max(10, Math.abs(all[o + 3]), v0 / 2);

    const gate = (b: Box) => this.#gates.push(gateBox(b)) - 1;
    for (const n of job.plan.noGo) if (n.on) gate(boxOf(n.box));
    this.#noGo = this.#gates.length;
    for (const g of job.plan.goals.filter((x) => x.on && x.ways.length).slice(had)) {
      const e = { at: [] as number[], strict: [] as boolean[], boxes: [] as Box[] };
      for (const w of g.ways) for (const b of w.kind === 'box' ? [boxOf(w.box)] : w.kind === 'cp' ? (world.gates.cps[w.n] ?? []) : world.gates.finish) {
        e.boxes.push(b);
        if (this.#gates.length >= MAX_GATES) continue;
        e.at.push(gate(b));
        e.strict.push(w.kind !== 'box');
      }
      this.#goals.push(e);
    }
    const near = job.plan.near;
    if (near) for (const w of near.ways) this.#near.push(...(w.kind === 'box' ? [boxOf(w.box)] : w.kind === 'cp' ? (world.gates.cps[w.n] ?? []) : world.gates.finish));
    this.#world = packTrack(m, world, parts, path, 60 + this.#ticks * 0.01);
    this.n = Math.max(2048, Math.min(16384, Math.floor(WORK / this.#ticks / 1024) * 1024));
  }

  add(list: Elite[]) {
    for (const e of list) {
      const h = hash(e.keys);
      const had = this.#elites.findIndex((x) => hash(x.keys) === h);
      if (had >= 0) this.#elites.splice(had, 1);
      const i = this.#elites.findIndex((x) => better(e.score, x.score));
      if (i >= 0) this.#elites.splice(i, 0, e);
      else this.#elites.push(e);
    }
    this.#elites.length = Math.min(this.#elites.length, ELITES);
  }

  // One round: changes of the best runs so far, driven on the GPU. want: how many to pass on at most.
  async round(want: number, throttle: number, rest: () => Promise<void> | null): Promise<Batch> {
    const { from, to, keys: run, plan: { scoring } } = this.#job, n = this.n, T = this.#ticks, E = this.#elites, r = this.#r, mut = this.#mut;
    const keys = new Uint8Array(n * T), cur = run.slice(), used = new Uint8Array(n), w = to - from, keep = Math.min(E.length, 8);
    for (let i = 0; i < n; i++) {
      const u = r(), B = this.#beam, L = this.#loose, from3 = i < keep || !B.length ? 0 : i % 3;
      cur.set(from3 === 0 ? E[i < keep ? i : Math.floor(u * u * E.length)].keys : from3 === 1 || !L.length ? B[Math.floor(u * u * B.length)].keys : L[Math.floor(u * L.length)], from);
      if (i >= keep) {
        let other: Uint8Array | null = null;
        if (E.length + B.length > 1) {
          other = this.#other;
          other.set(B.length && r() < 0.6 ? B[Math.floor(r() * B.length)].keys : E[Math.floor(r() * E.length)].keys, from);
        }
        mut.try(cur, r, other);
        used[i] = mut.used;
      }
      keys.set(cur.subarray(from, from + T), i * T);
      if (i % 512 === 511) await rest();
    }
    const arrival = scoring.alpha > 0 && scoring.when === 'arrival', every = arrival ? Math.max(8, Math.ceil(T / 64)) : 0;
    const out = (await this.#run({ start: this.#start, n, ticks: T, keys, sampleEvery: every, gates: this.#gates, throttle, targetMs: 5 + 9 * throttle }, this.#world))!;
    this.#world = null;
    await rest();
    const G = this.#gates.length, hits = new Uint8Array(n), value = new Float64Array(n), order: number[] = [], car = newBox(), end = this.#end;
    for (let i = 0; i < n; i++) {
      if (out.flags[i] & (FLAG_LEFT_WORLD | FLAG_NON_FINITE)) continue;
      const g = i * G, s = i * CAR_STATE_FLOATS, F = out.final;
      let at = 0;
      for (const goal of this.#goals) {
        let when = Infinity;
        goal.at.forEach((q, k) => {
          const t = out.gateTicks[g + q];
          if (t && (t >= at || !goal.strict[k])) when = Math.min(when, Math.max(t, at));
        });
        if (when === Infinity) break;
        at = when;
        hits[i]++;
      }
      const done = this.#goals.length > 0 && hits[i] === this.#goals.length, ends = done && (scoring.alpha === 0 || scoring.when === 'arrival');
      let dirty = false;
      for (let q = 0; q < this.#noGo; q++) if (out.gateTicks[g + q] && (!ends || out.gateTicks[g + q] <= at)) dirty = true;
      if (dirty) continue;
      let v = F[s + CS.SPEED];
      if (done && arrival) {
        const k = Math.max(0, Math.min(out.samplesPer - 1, Math.round(at / every) - 1));
        v = out.samples[(i * out.samplesPer + k) * SAMPLE_FLOATS + 3];
      }
      if (scoring.speed === 'raw') v = Math.abs(v);
      let dist = 0;
      if (done) {
        // Part of a millisecond: how far along it is of the run itself when both stop.
        const ahead = ((F[s] - end.p[0]) * end.dir[0] + (F[s + 1] - end.p[1]) * end.dir[1] + (F[s + 2] - end.p[2]) * end.dir[2]) / end.speed;
        dist = (-(at - Math.max(-0.5, Math.min(0.5, ahead * 50))) / 1000) * (this.#worth / 3.6);
      } else if (this.#goals.length || this.#near.length) {
        carBox(F[s], F[s + 1], F[s + 2], F[s + CS.QUAT], F[s + CS.QUAT + 1], F[s + CS.QUAT + 2], F[s + CS.QUAT + 3], car);
        let d = Infinity;
        for (const b of this.#goals.length ? this.#goals[hits[i]].boxes : this.#near) d = Math.min(d, gap(car, b));
        dist = -d;
      }
      value[i] = (1 - scoring.alpha) * dist + scoring.alpha * v;
      if (this.#job.cost) value[i] -= this.#job.cost * this.#inputs(keys, i * T, Math.min(w, T));
      order.push(i);
    }
    if (this.drift < 0) this.drift = Math.hypot(out.final[0] - end.p[0], out.final[1] - end.p[1], out.final[2] - end.p[2]);
    const beats = (a: number, b: number) => hits[a] !== hits[b] ? hits[a] > hits[b] : value[a] > value[b];
    order.sort((a, b) => (beats(a, b) ? -1 : beats(b, a) ? 1 : 0));
    // Where the best known run comes on the GPU: what is well behind it isn't worth a drive in the exact physics.
    const par = Math.max(6, order.indexOf(0)), picks: Uint8Array[] = [], good = new Uint8Array(n), take = (i: number) => {
      const win = run.slice(from, to);
      win.set(keys.subarray(i * T, i * T + Math.min(w, T)));
      return win;
    };
    for (const i of order.slice(0, BEAM)) {
      const win = take(i), h = hash(win);
      if (!this.#beam.some((x) => x.hash === h)) this.#beam.push({ keys: win, hash: h, hits: hits[i], value: value[i] });
    }
    this.#beam.sort((a, b) => b.hits - a.hits || b.value - a.value);
    this.#beam.length = Math.min(this.#beam.length, BEAM);
    this.#loose = Array.from({ length: Math.min(BEAM, order.length) }, () => take(order[Math.floor(r() * r() * order.length * 0.08)]));
    for (let k = 0; k < order.length && picks.length < want && k < par * 2; k++) {
      const i = order[k];
      good[i] = 1;
      if (i < keep) continue;
      const win = take(i), h = hash(win);
      if (this.#tried.has(h)) continue;
      this.#tried.add(h);
      picks.push(win);
    }
    if (this.#tried.size > 2e5) this.#tried.clear();
    for (let i = keep; i < n; i++) {
      mut.used = used[i];
      mut.learn(!!good[i]);
    }
    return { picks, tries: n, gpuMs: out.gpuMs };
  }
  // Changes of keys from the tick before the window to the one after it.
  #inputs(keys: Uint8Array, at: number, w: number) {
    const { from, keys: run } = this.#job;
    let was = from ? run[from - 1] : 0, n = 0;
    for (let i = 0; i <= w; i++) {
      const k = i < w ? keys[at + i] : (run[from + w] ?? was);
      if (k !== was) n++;
      was = k;
    }
    return n;
  }
  get #other() {
    return (this.#spare ??= this.#job.keys.slice());
  }
  #spare: Uint8Array | null = null;
}

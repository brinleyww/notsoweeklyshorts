// A worker's share of the training: it drives episodes with the current network, keeps what happened, and works out the
// gradient over its own part. The page adds the parts up and moves the network (trainer.ts).
import { int, rng, type Rng } from '../core/rng.ts';
import type { Machine, Snap } from '../engine/machine.ts';
import type { World } from '../engine/world.ts';
import type { TrackRays } from '../../../competitions/src/bots/worker/rays.ts';
import { FINISHED } from '../core/columns.ts';
import { CAR_STATE_FLOATS, CS, readCarState, readSense, SENSE } from '../gpu/layout.ts';
import { ACTIONS, End, Env, SIGHT, type Rules, type Start } from './env.ts';
import type { Lesson } from '../gpu/learner.ts';
import { Mlp } from './net.ts';
import type { Route } from './route.ts';

export interface AiJob {
  route: Route;
  // The best run so far, or as far as one got: episodes start from places along it.
  trail: Uint8Array;
  hidden: number;
  rules: Rules;
  gamma: number;
  lambda: number;
  // Share of episodes from the very start.
  fresh: number;
  seed: number;
}
// from: the tick the network took over at; what comes before is the run it started from.
export interface Run { keys: Uint8Array; finish: number; along: number; from: number }
export interface Drove {
  decisions: number;
  ticks: number;
  episodes: number;
  finished: number;
  lost: number;
  reward: number;
  // Furthest along the way (metres) from the start of the track, and the best run of this turn if it got anywhere.
  far: number;
  run: Run | null;
  // The best it drove all the way from the start.
  solo: Run | null;
  // Mean and square of the advantages, for all workers to share.
  sum: number;
  sum2: number;
}
export interface GradJob { w: Float32Array; kind: 'copy' | 'ppo'; part: number; parts: number; pass: number; clip: number; entropy: number; mean: number; dev: number }
export interface Grad { g: Float32Array; n: number; loss: number; value: number; entropy: number; kl: number; right: number }

interface Lane { env: Env; start: { tries: number; worth: number } | null }
// Cars that stay on the GPU: puts those at `at` in the states given, holds each car's keys for so many ticks, and
// tells where all of them are.
export interface Cars { step(keys: Uint32Array, ticks: number, at: number[], states: Float32Array | null): Promise<Float32Array> }

export const shape = (hidden: number) => ({ policy: [SIGHT, hidden, hidden, ACTIONS.length], value: [SIGHT, hidden, hidden, 1] });
const EVERY_START = 400;
// The value network works in units of this much reward.
const UNIT = 25;

export class Student {
  readonly #m: Machine;
  readonly #env: Env;
  readonly #job: AiJob;
  readonly #r: Rng;
  readonly #policy: Mlp;
  readonly #value: Mlp;
  #trail: Uint8Array;
  #starts: (Start & { tick: number; snap: Snap | null; full: Float32Array; tries: number; worth: number })[] = [];
  readonly #see: () => Env;
  // Two groups of cars: one is driven on while the other is being thought about.
  #groups: { gpu: Cars; lanes: Lane[] }[] = [];
  #boot = new Float32Array(0);
  // What happened: sight, action, log chance, value, reward, how the step ended, return and advantage.
  #size = 0;
  #n = 0;
  #x = new Float32Array(0);
  #a = new Uint8Array(0);
  #p = new Float32Array(0);
  #v = new Float32Array(0);
  #w = new Float32Array(0);
  #ret = new Float32Array(0);
  #adv = new Float32Array(0);
  #order = new Int32Array(0);
  #copied = false;

  constructor(m: Machine, world: World, rays: TrackRays, job: AiJob) {
    this.#m = m;
    this.#job = job;
    this.#r = rng(job.seed);
    this.#env = new Env(m, world, rays, job.route, job.rules);
    this.#see = () => new Env(null, world, rays, job.route, job.rules);
    const s = shape(job.hidden);
    this.#policy = new Mlp(s.policy);
    this.#value = new Mlp(s.value);
    this.#trail = job.trail;
    this.follow(job.trail);
  }
  get route() {
    return this.#job.route;
  }
  // x y z of where the run goes: its route, and every place to start from (a Royale track moves the car to other courses).
  get places(): number[] {
    return [...this.#job.route.at, ...this.#starts.flatMap((s) => [s.full[CS.POS], s.full[CS.POS + 1], s.full[CS.POS + 2]])];
  }
  #room(n: number) {
    if (n <= this.#size) return;
    this.#size = n;
    this.#x = new Float32Array(n * SIGHT);
    this.#a = new Uint8Array(n);
    this.#boot = new Float32Array(n);
    for (const k of ['p', 'v', 'w', 'ret', 'adv'] as const) {
      const f = new Float32Array(n);
      if (k === 'p') this.#p = f;
      else if (k === 'v') this.#v = f;
      else if (k === 'w') this.#w = f;
      else if (k === 'ret') this.#ret = f;
      else this.#adv = f;
    }
    this.#order = new Int32Array(n);
  }

  // Lays the places to start from along a run.
  follow(trail: Uint8Array) {
    const m = this.#m, env = this.#env;
    this.#trail = trail;
    for (const s of this.#starts) m.free(s.snap);
    this.#starts = [];
    m.restore(null);
    const see = (cp: number): Start & { full: Float32Array } => {
      const car = new Float32Array(SENSE);
      readSense(m.heap.buffer, m.carPointer(), car);
      return { car, cp, at: env.along.i, full: readCarState(m.heap.buffer, m.carPointer(), m.fx()) };
    };
    m.step(0);
    const first = see(0);
    m.restore(null);
    first.full = readCarState(m.heap.buffer, m.carPointer(), m.fx());
    env.begin({ ...first, at: 0 }, false);
    this.#starts.push({ ...first, at: 0, tick: 0, snap: null, tries: 0, worth: 0 });
    const gap = Math.max(EVERY_START, Math.ceil(trail.length / 90));
    while (m.tick < trail.length - gap / 2) {
      const u = m.step(trail[m.tick]);
      if (u[11] & FINISHED) break;
      if (m.tick % 20 === 0) env.along.find(...pos(u), 12, 60);
      if (m.tick % gap) continue;
      const snap = m.save();
      if (!snap) break;
      env.along.find(...pos(u), 12, 60);
      this.#starts.push({ ...see(u[12] | (u[13] << 8)), tick: m.tick, snap, tries: 0, worth: 0 });
    }
  }

  // The run the way came from, as lessons: what was seen and pressed at each decision, and how it went on from there.
  copy(): number {
    const m = this.#m, env = this.#env, { every } = this.#job.rules, t = this.#trail, n = Math.floor(t.length / every);
    this.#room(Math.max(1, n));
    m.restore(null);
    env.begin(this.#starts[0], false);
    let k = 0;
    const count = new Int32Array(ACTIONS.length);
    for (; k < n && env.end === End.No; k++) {
      // The driver's own keys, not the rounded ones, so the lesson stays on the run.
      this.#x.set(env.sight, k * SIGHT);
      count.fill(0);
      for (let q = 0; q < every; q++) {
        const b = t[k * every + q], steer = b & 2 && !(b & 8) ? 0 : b & 8 && !(b & 2) ? 2 : 1;
        count[(b & 1 ? 0 : b & 4 ? 2 : 1) * 3 + steer]++;
      }
      let a = 0;
      for (let q = 1; q < count.length; q++) if (count[q] > count[a]) a = q;
      this.#a[k] = a;
      env.replay(t, k * every, a);
      this.#w[k] = env.reward;
    }
    let r = 0;
    for (let q = k - 1; q >= 0; q--) this.#ret[q] = r = this.#w[q] + this.#job.gamma * r;
    this.#n = k;
    this.#copied = true;
    return k;
  }

  // Drives for about `decisions`, then works out how much better or worse than expected each one went.
  // greedy: one run from the start, always the likeliest keys. pause: lets the worker rest and hear messages.
  async drive(w: Float32Array, decisions: number, greedy: boolean, pause: () => Promise<void> | null): Promise<Drove> {
    const env = this.#env, m = this.#m, job = this.#job, V0 = this.#policy.count, r = this.#r, soft = new Float32Array(ACTIONS.length);
    this.#room(decisions + 1);
    this.#copied = false;
    const out: Drove = { decisions: 0, ticks: 0, episodes: 0, finished: 0, lost: 0, reward: 0, far: 0, run: null, solo: null, sum: 0, sum2: 0 };
    let n = 0;
    while (n < decisions) {
      const s = greedy ? this.#starts[0] : this.#pick();
      m.restore(s.snap);
      env.begin(s, s.tick > 0);
      const from = n;
      while (env.end === End.No && n < decisions) {
        this.#x.set(env.sight, n * SIGHT);
        const o = this.#policy.run(w, 0, env.sight), a = greedy ? most(o) : draw(o, r, soft);
        if (greedy) softmax(o, soft);
        this.#a[n] = a;
        this.#p[n] = Math.log(soft[a] + 1e-12);
        this.#v[n] = this.#value.run(w, V0, env.sight)[0] * UNIT;
        env.act(a);
        this.#w[n] = env.reward;
        out.reward += env.reward;
        n++;
        if ((n & 7) === 0) {
          const p = pause();
          if (p) await p;
        }
      }
      // Cut short rather than over: what the value network expects from here still counts.
      let next = env.end === End.No || env.end === End.Time ? this.#value.run(w, V0, env.sight)[0] * UNIT : 0, g = 0;
      for (let k = n - 1; k >= from; k--) {
        const d = this.#w[k] + job.gamma * next - this.#v[k];
        g = d + job.gamma * job.lambda * g;
        this.#adv[k] = g;
        this.#ret[k] = g + this.#v[k];
        next = this.#v[k];
      }
      out.episodes++;
      out.ticks += env.n;
      if (env.end === End.Finish) out.finished++;
      if (env.end === End.Lost) out.lost++;
      s.tries++;
      s.worth = s.worth * 0.9 + (env.end === End.Lost ? 0 : 0.1);
      out.far = Math.max(out.far, env.along.s);
      if (env.end !== End.No) {
        const finish = env.end === End.Finish ? s.tick + env.n : -1, along = env.along.s, wins = (b: Run | null) => !b || (finish >= 0 ? b.finish < 0 || finish < b.finish : b.finish < 0 && along > b.along);
        if (wins(out.run) || (!s.tick && wins(out.solo))) {
          const keys = new Uint8Array(s.tick + env.n);
          keys.set(this.#trail.subarray(0, s.tick));
          keys.set(env.keys.subarray(0, env.n), s.tick);
          const run = { keys, finish, along, from: s.tick };
          if (wins(out.run)) out.run = run;
          if (!s.tick && wins(out.solo)) out.solo = run;
        }
      }
      if (greedy) break;
    }
    // A run with no dice is no lesson: nothing in it was a choice.
    this.#n = greedy ? 0 : n;
    for (let k = 0; k < this.#n; k++) {
      out.sum += this.#adv[k];
      out.sum2 += this.#adv[k] * this.#adv[k];
    }
    out.decisions = n;
    return out;
  }

  #pick() {
    const r = this.#r, all = this.#starts;
    let s = all[0], best = -Infinity;
    if (r() <= this.#job.fresh || all.length < 2) return s;
    // Places not tried much, and those where runs still go wrong, come up more.
    for (let k = 0; k < 4; k++) {
      const c = all[int(r, 1, all.length - 1)], v = r() * (1.2 - c.worth) + 1 / (1 + c.tries);
      if (v > best) {
        best = v;
        s = c;
      }
    }
    return s;
  }

  // Sets up groups of n cars on the GPU. Returns how far (metres, the middle one of a few) they end up from the real physics after
  // half a second from places along the run.
  async onGpu(make: (starts: Float32Array, group: number) => Promise<Cars>, n: number): Promise<number> {
    const m = this.#m, TICKS = 500, full = new Float32Array(n * CAR_STATE_FLOATS), some = Math.min(24, this.#starts.length), ends: Float32Array[] = [];
    for (let i = 0; i < n; i++) full.set(this.#starts[Math.floor(((i % some) * this.#starts.length) / some)].full, i * CAR_STATE_FLOATS);
    for (let i = 0; i < some; i++) {
      m.restore(this.#starts[Math.floor((i * this.#starts.length) / some)].snap);
      for (let t = 0; t < TICKS; t++) m.step(1);
      const c = new Float32Array(SENSE);
      readSense(m.heap.buffer, m.carPointer(), c);
      ends.push(c);
    }
    this.#groups = [];
    for (let g = 0; g < 2; g++) this.#groups.push({ gpu: await make(full.slice(), g), lanes: Array.from({ length: n }, () => ({ env: this.#see(), start: null })) });
    const got = await this.#groups[0].gpu.step(new Uint32Array(n).fill(1), TICKS, [], null), off = ends.map((e, i) => Math.hypot(...[0, 1, 2].map((k) => e[k] - got[i * CAR_STATE_FLOATS + k]))).sort((a, b) => a - b);
    return off[off.length >> 1];
  }

  // The same as drive(), but for many cars at once, in the GPU's close copy of the physics. Their runs are for learning
  // from only: none is given as a best run.
  async practise(w: Float32Array, decisions: number, pause: () => Promise<void> | null): Promise<Drove> {
    const N = this.#groups[0].lanes.length, all = N * this.#groups.length, T = Math.max(8, Math.ceil(decisions / all)), every = this.#job.rules.every;
    const out: Drove = { decisions: all * T, ticks: all * T * every, episodes: 0, finished: 0, lost: 0, reward: 0, far: 0, run: null, solo: null, sum: 0, sum2: 0 };
    this.#room(all * T);
    this.#copied = false;
    this.#boot.fill(NaN);
    this.#n = all * T;
    await Promise.all(this.#groups.map((g, i) => this.#group(w, g.gpu, g.lanes, i * N * T, T, out, pause)));
    return out;
  }
  // One group's share; what happened goes in from place `base` on.
  async #group(w: Float32Array, gpu: Cars, lanes: Lane[], base: number, T: number, out: Drove, pause: () => Promise<void> | null) {
    const N = lanes.length, job = this.#job, V0 = this.#policy.count, r = this.#r, every = job.rules.every, boot = this.#boot, soft = new Float32Array(ACTIONS.length);
    let at: number[] = [], states: Float32Array[] = [];
    const again = (i: number) => {
      const s = this.#pick(), l = lanes[i];
      l.start = s;
      l.env.begin(s, s.tick > 0);
      at.push(i);
      states.push(s.full);
    };
    // A new run to follow since last time moves the starts, but cars on their way just go on.
    for (let i = 0; i < N; i++) if (!lanes[i].start) again(i);
    for (let t = 0; t < T; t++) {
      const keys = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        const k = base + t * N + i, e = lanes[i].env;
        this.#x.set(e.sight, k * SIGHT);
        const a = draw(this.#policy.run(w, 0, e.sight), r, soft);
        this.#a[k] = a;
        this.#p[k] = Math.log(soft[a] + 1e-12);
        this.#v[k] = this.#value.run(w, V0, e.sight)[0] * UNIT;
        keys[i] = ACTIONS[a];
      }
      let set: Float32Array | null = null;
      if (at.length) {
        set = new Float32Array(at.length * CAR_STATE_FLOATS);
        states.forEach((s, q) => set!.set(s, q * CAR_STATE_FLOATS));
      }
      const go = gpu.step(keys, every, at, set);
      at = [];
      states = [];
      const cars = await go;
      for (let i = 0; i < N; i++) {
        const k = base + t * N + i, l = lanes[i], e = l.env;
        e.arrive(this.#a[k], cars, i * CAR_STATE_FLOATS);
        if (!Number.isFinite(e.reward) || !Number.isFinite(e.car[0])) {
          e.reward = 0;
          e.end = End.Lost;
          e.sight.fill(0);
        }
        this.#w[k] = e.reward;
        out.reward += e.reward;
        out.far = Math.max(out.far, e.along.s);
        if (e.end === End.No) continue;
        boot[k] = e.end === End.Time ? this.#value.run(w, V0, e.sight)[0] * UNIT : 0;
        out.episodes++;
        if (e.end === End.Finish) out.finished++;
        if (e.end === End.Lost) out.lost++;
        const s = l.start!;
        s.tries++;
        s.worth = s.worth * 0.9 + (e.end === End.Lost ? 0 : 0.1);
        again(i);
      }
      await pause();
    }
    // The cars given a new start at the very end have yet to be put there.
    if (at.length) {
      const set = new Float32Array(at.length * CAR_STATE_FLOATS);
      states.forEach((s, q) => set.set(s, q * CAR_STATE_FLOATS));
      await gpu.step(new Uint32Array(N), 0, at, set);
    }
    for (let i = 0; i < N; i++) {
      let next = this.#value.run(w, V0, lanes[i].env.sight)[0] * UNIT, g = 0;
      for (let t = T - 1; t >= 0; t--) {
        const k = base + t * N + i, b = boot[k];
        // NaN: the same drive goes on.
        if (b === b) {
          next = b;
          g = 0;
        }
        const d = this.#w[k] + job.gamma * next - this.#v[k];
        g = d + job.gamma * job.lambda * g;
        this.#adv[k] = g;
        this.#ret[k] = g + this.#v[k];
        next = this.#v[k];
        out.sum += g;
        out.sum2 += g * g;
      }
    }
  }

  // All of it, for the GPU to learn from.
  lessons(): Lesson {
    const n = this.#n;
    return { n, x: this.#x.slice(0, n * SIGHT), a: this.#a.slice(0, n), p: this.#p.slice(0, n), adv: this.#adv.slice(0, n), ret: this.#ret.slice(0, n).map((v) => v / UNIT) };
  }

  grad(j: GradJob): Grad {
    const n = this.#n, w = j.w, V0 = this.#policy.count, g = new Float32Array(V0 + this.#value.count), A = ACTIONS.length;
    const soft = new Float32Array(A), dp = new Float32Array(A), dv = new Float32Array(1), order = this.#order;
    if (j.part === 0) {
      const r = rng(this.#job.seed * 31 + j.pass);
      for (let k = 0; k < n; k++) order[k] = k;
      for (let k = n - 1; k > 0; k--) {
        const q = Math.floor(r() * (k + 1)), t = order[k];
        order[k] = order[q];
        order[q] = t;
      }
    }
    const a0 = Math.floor((n * j.part) / j.parts), a1 = Math.floor((n * (j.part + 1)) / j.parts), out: Grad = { g, n: a1 - a0, loss: 0, value: 0, entropy: 0, kl: 0, right: 0 };
    if (j.kind === 'ppo' && this.#copied) throw new Error('Nothing was driven yet');
    for (let q = a0; q < a1; q++) {
      const k = order[q], a = this.#a[k];
      softmax(this.#policy.run(w, 0, this.#x, k * SIGHT), soft);
      let H = 0;
      for (let i = 0; i < A; i++) H -= soft[i] * Math.log(soft[i] + 1e-12);
      const lp = Math.log(soft[a] + 1e-12);
      let push: number;
      if (j.kind === 'copy') {
        push = -1;
        out.loss -= lp;
      } else {
        const adv = (this.#adv[k] - j.mean) / j.dev, ratio = Math.exp(Math.min(20, lp - this.#p[k])), held = adv > 0 ? ratio > 1 + j.clip : ratio < 1 - j.clip;
        push = held ? 0 : -adv * ratio;
        out.loss -= Math.min(adv * ratio, adv * Math.max(1 - j.clip, Math.min(1 + j.clip, ratio)));
        out.kl += ratio - 1 - (lp - this.#p[k]);
      }
      // d(-H)/d(logit) = p * (log p + H)
      for (let i = 0; i < A; i++) dp[i] = push * ((i === a ? 1 : 0) - soft[i]) + j.entropy * soft[i] * (Math.log(soft[i] + 1e-12) + H);
      this.#policy.back(w, g, 0, dp);
      out.entropy += H;
      if (most(soft) === a) out.right++;
      const e = this.#value.run(w, V0, this.#x, k * SIGHT)[0] - this.#ret[k] / UNIT;
      out.value += e * e;
      // Held in: one bad guess must not throw the network about.
      dv[0] = Math.max(-1, Math.min(1, e));
      this.#value.back(w, g, V0, dv);
    }
    return out;
  }
}
const P = new Float64Array(8);
function pos(u: Uint8Array): [number, number, number] {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), i = (u[11] & FINISHED ? 15 : 12) + 2;
  for (let k = 0; k < 3; k++) P[k] = v.getFloat32(i + k * 4, true);
  return [P[0], P[1], P[2]];
}
function most(o: ArrayLike<number>) {
  let a = 0;
  for (let k = 1; k < o.length; k++) if (o[k] > o[a]) a = k;
  return a;
}
function softmax(o: ArrayLike<number>, out: Float32Array) {
  let m = -Infinity, s = 0;
  for (let k = 0; k < o.length; k++) if (o[k] > m) m = o[k];
  for (let k = 0; k < o.length; k++) s += out[k] = Math.exp(o[k] - m);
  for (let k = 0; k < o.length; k++) out[k] /= s;
}
function draw(o: ArrayLike<number>, r: Rng, out: Float32Array) {
  softmax(o, out);
  let u = r();
  for (let k = 0; k < out.length; k++) if ((u -= out[k]) < 0) return k;
  return most(out);
}

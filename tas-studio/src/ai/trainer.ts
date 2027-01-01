// Moves the network: hands it to the workers to drive with, adds up what each learned, and steps (PPO). Runs on the page.
import { rng, type Rng } from '../core/rng.ts';
import { ACTIONS, type Rules } from './env.ts';
import { Adam, Mlp } from './net.ts';
import type { Learner, Lesson } from '../gpu/learner.ts';
import type { Route } from './route.ts';
import { shape, type AiJob, type Drove, type Grad, type GradJob, type Run } from './student.ts';

// One worker (or the GPU): the same five questions.
export interface Hand {
  set(job: AiJob): Promise<void>;
  copy(): Promise<number>;
  drive(w: Float32Array, decisions: number, exam: boolean): Promise<Drove>;
  grad(j: GradJob): Promise<Grad>;
  // Drives on the GPU instead; missing where there is none.
  practise?(w: Float32Array, decisions: number): Promise<Drove>;
  lessons?(): Promise<Lesson>;
  follow(trail: Uint8Array): Promise<void>;
}
// Learns on the GPU, in place of the hands' grad().
export type Mind = Pick<Learner, 'weights' | 'lessons' | 'pass' | 'read'>;
export interface AiSettings {
  hidden: number;
  every: number;
  // Seconds an episode from part of the way in lasts, and how far off the way is lost (metres).
  long: number;
  lost: number;
  // Decisions a turn, over all workers; passes over them; parts per pass.
  batch: number;
  // The same for turns driven on the GPU.
  gpuBatch: number;
  passes: number;
  parts: number;
  rate: number;
  clip: number;
  entropy: number;
  gamma: number;
  lambda: number;
  // Advantages count in units of this share of their spread, and for at most `tail` of those: a few crashes would
  // otherwise drown out everything else.
  scale: number;
  tail: number;
  fresh: number;
  // Learn the run's own driving first.
  copy: boolean;
}
export const AI_DEFAULTS: AiSettings = { hidden: 96, every: 20, long: 6, lost: 14, batch: 12000, gpuBatch: 48000, passes: 4, parts: 32, rate: 6e-4, clip: 0.2, entropy: 0.004, gamma: 0.993, lambda: 0.95, scale: 0.5, tail: 8, fresh: 0.25, copy: true };

export interface Turn {
  turn: number;
  phase: 'copy' | 'drive';
  // Mean reward a decision: 1 is the pace of the run the way was taken from.
  pace: number;
  finished: number;
  episodes: number;
  far: number;
  entropy: number;
  kl: number;
  value: number;
  right: number;
  rate: number;
  // Totals so far, and game seconds driven per second.
  decisions: number;
  speed: number;
  exam: Run | null;
  gpu: boolean;
  // How long the driving took, in ms; the rest went into learning.
  drove: number;
}
export interface Brain { hidden: number; every: number; w: Float32Array }

export class Trainer {
  readonly set: AiSettings;
  readonly #hands: Hand[];
  readonly #job: AiJob;
  w: Float32Array;
  #adam: Adam;
  readonly #r: Rng;
  #rate: number;
  #going = false;
  #turns = 0;
  #decisions = 0;
  best: Run | null = null;
  // Its best with nothing taken from the run it learned from.
  solo: Run | null = null;
  mind: Mind | null = null;
  // The network moved on the processor since the GPU last had it.
  #stale = true;
  // Runs once the hands know the job.
  ready: () => Promise<void> = async () => {};
  onTurn: (t: Turn) => void = () => {};
  onBest: () => void = () => {};

  constructor(hands: Hand[], route: Route, trail: Uint8Array, set: AiSettings, brain: Brain | null, seed = 1) {
    this.#hands = hands;
    this.set = set;
    const rules: Rules = { every: set.every, long: set.long * 1000, lost: set.lost };
    this.#job = { route, trail, hidden: set.hidden, rules, gamma: set.gamma, lambda: set.lambda, fresh: set.fresh, seed };
    const s = shape(set.hidden), size = Mlp.count(s.policy) + Mlp.count(s.value);
    if (brain && brain.w.length === size) this.w = brain.w.slice();
    else {
      const r = rng(seed * 977 + 5), p = Mlp.fresh(s.policy, r, 0.05), v = Mlp.fresh(s.value, r, 0.3);
      // It starts out mostly on the throttle: a driver that stands still learns nothing.
      for (let a = 0; a < 3; a++) p[p.length - ACTIONS.length + a] = 1.6;
      this.w = new Float32Array(size);
      this.w.set(p);
      this.w.set(v, p.length);
    }
    this.#adam = new Adam(size);
    this.#r = rng(seed * 13 + 1);
    this.#rate = set.rate;
  }
  get going() {
    return this.#going;
  }
  stop() {
    this.#going = false;
  }

  async #step(kind: 'copy' | 'ppo', pass: number, part: number, parts: number, mean: number, dev: number, rate: number) {
    const s = this.set, got = await Promise.all(this.#hands.map((h) => h.grad({ w: this.w, kind, part, parts, pass, clip: s.clip, entropy: kind === 'copy' ? 0.001 : s.entropy, mean, dev })));
    const g = got[0].g, sum = { n: 0, loss: 0, value: 0, entropy: 0, kl: 0, right: 0 };
    for (let k = 1; k < got.length; k++) for (let i = 0, o = got[k].g; i < g.length; i++) g[i] += o[i];
    for (const x of got) for (const k in sum) sum[k as 'n'] += x[k as 'n'];
    if (!sum.n) return sum;
    for (let i = 0; i < g.length; i++) g[i] /= sum.n;
    this.#adam.step(this.w, g, rate, 0.7);
    return sum;
  }

  async run() {
    this.#going = true;
    const H = this.#hands, s = this.set, trailed = this.#job.trail.length > 0;
    await Promise.all(H.map((h, i) => h.set({ ...this.#job, seed: this.#job.seed + i * 101 })));
    if (this.#going) await this.ready();
    if (trailed && s.copy && !(await this.#copyOnGpu())) {
      // Every worker would have the same lessons: one is enough, unless it is slow.
      const all = this.#hands.splice(1);
      const n = await H[0].copy();
      for (let pass = 0; pass < 40 && this.#going && n > 10; pass++) {
        const parts = Math.max(1, Math.round(n / 256)), t = { n: 0, entropy: 0, right: 0, value: 0 };
        for (let k = 0; k < parts && this.#going; k++) {
          const g = await this.#step('copy', pass, k, parts, 0, 1, 1.5e-3);
          for (const q in t) t[q as 'n'] += g[q as 'n'];
        }
        if (pass % 4 === 3) this.onTurn({ turn: pass, phase: 'copy', pace: 0, finished: 0, episodes: 0, far: 0, entropy: t.entropy / t.n, kl: 0, value: t.value / t.n, right: t.right / t.n, rate: 1.5e-3, decisions: 0, speed: 0, exam: null, gpu: false, drove: 0 });
      }
      this.#hands.push(...all);
      this.#adam = new Adam(this.w.length);
    }
    while (this.#going) await this.turn();
  }

  // The same lessons as in run(), all at once.
  async #copyOnGpu() {
    const M = this.mind, h = this.#hands[0];
    if (!M || !h.lessons) return false;
    try {
      const n = await h.copy();
      if (n > 10) {
        M.weights(this.w);
        M.lessons([await h.lessons()], 0, 1);
        for (let pass = 0; pass < 60 && this.#going; pass++) {
          const g = await M.pass({ copy: true, parts: Math.max(1, Math.round(n / 256)), rate: 1.5e-3, clip: 0.2, entropy: 0.001, most: 0.7 }, this.#r);
          if (pass % 12 === 11) this.onTurn({ turn: pass, phase: 'copy', pace: 0, finished: 0, episodes: 0, far: 0, entropy: g.entropy, kl: 0, value: g.value, right: g.right, rate: 1.5e-3, decisions: 0, speed: 0, exam: null, gpu: true, drove: 0 });
        }
        this.w = await M.read();
      }
      return true;
    } catch {
      this.mind = null;
      return false;
    }
  }
  // Learns from the turn just driven. False: the GPU gave up, and nothing was changed.
  async #think(t: Turn, mean: number, dev: number) {
    const M = this.mind, s = this.set;
    if (!M || !this.#hands.every((h) => h.lessons)) return false;
    try {
      if (this.#stale) M.weights(this.w);
      this.#stale = false;
      M.lessons(await Promise.all(this.#hands.map((h) => h.lessons!())), mean, dev * s.scale, s.tail);
      for (let pass = 0; pass < s.passes && this.#going; pass++) {
        const g = await M.pass({ copy: false, parts: s.parts, rate: this.#rate, clip: s.clip, entropy: s.entropy, most: 0.7 }, this.#r);
        t.entropy = g.entropy;
        t.value = g.value;
        t.right = g.right;
        t.kl = g.kl;
        if (g.kl > 0.04) break;
      }
      this.w = await M.read();
      return true;
    } catch {
      this.mind = null;
      return false;
    }
  }

  async #byHand(t: Turn, mean: number, dev: number) {
    const s = this.set;
    let steps = 0, kl = 0;
    this.#stale = true;
    passes: for (let pass = 0; pass < s.passes; pass++)
      for (let k = 0; k < s.parts; k++) {
        const g = await this.#step('ppo', this.#turns * 16 + pass, k, s.parts, mean, dev, this.#rate);
        if (!this.#going) return;
        steps++;
        kl = g.kl / g.n;
        t.entropy += g.entropy / g.n;
        t.value += g.value / g.n;
        t.right += g.right / g.n;
        if (kl > 0.045) break passes;
      }
    t.entropy /= steps;
    t.value /= steps;
    t.right /= steps;
    t.kl = kl;
  }

  async turn() {
    const H = this.#hands, s = this.set, t0 = performance.now();
    const gpu = H.every((h) => h.practise), due = this.#turns % 4 === 3 || !this.#turns;
    // A turn in the exact physics among the GPU's: that is where its best runs come from.
    const fast = gpu && !due, each = Math.max(64, Math.ceil((fast ? s.gpuBatch : s.batch) / H.length));
    // And then one of them drives once from the start with no dice, to see how good it is.
    const exam = (h: Hand) => h.drive(this.w, 300000 / s.every, true), practice = (h: Hand) => h.drive(this.w, each, false);
    let test: Drove | null = null, got: Drove[];
    if (fast) got = await Promise.all(H.map((h) => h.practise!(this.w, each)));
    else if (due && H.length > 1) {
      [test, ...got] = await Promise.all(H.map((h, i) => (i ? practice(h) : exam(h))));
    } else {
      if (due) test = await exam(H[0]);
      got = await Promise.all(H.map(practice));
    }
    if (!this.#going) return;
    let n = 0, sum = 0, sum2 = 0, ticks = 0;
    const t: Turn = { turn: ++this.#turns, phase: 'drive', pace: 0, finished: 0, episodes: 0, far: 0, entropy: 0, kl: 0, value: 0, right: 0, rate: this.#rate, decisions: 0, speed: 0, exam: test?.run ?? null, gpu: fast, drove: performance.now() - t0 };
    for (const d of got) {
      n += d.decisions;
      sum += d.sum;
      sum2 += d.sum2;
      ticks += d.ticks;
      t.pace += d.reward;
      t.finished += d.finished;
      t.episodes += d.episodes;
      t.far = Math.max(t.far, d.far);
    }
    t.pace /= n;
    const mean = sum / n, dev = Math.sqrt(Math.max(1e-8, sum2 / n - mean * mean));
    const thought = await this.#think(t, mean, dev);
    if (!this.#going) return;
    if (!thought) await this.#byHand(t, mean, dev);
    const kl = t.kl;
    // Steps that changed the driving too much or too little set the pace of the next ones.
    this.#rate = Math.max(s.rate / 20, Math.min(s.rate * 3, kl > 0.03 ? this.#rate / 1.5 : kl < 0.01 ? this.#rate * 1.2 : this.#rate));
    this.#decisions += n;
    t.decisions = this.#decisions;
    t.speed = ticks / (performance.now() - t0);
    let better: Run | null = null;
    for (const r of [...got.map((d) => d.run), test?.run ?? null]) if (r && this.#beats(r, better ?? this.best)) better = r;
    if (better) {
      const was = this.best;
      this.best = better;
      // New places to start from only when it is worth it.
      if (!was || better.finish >= 0 || better.along > was.along + 25) await Promise.all(H.map((h) => h.follow(better!.keys)));
    }
    let solo: Run | null = null;
    for (const d of [...got, test]) if (d?.solo && this.#beats(d.solo, solo ?? this.solo, true)) solo = d.solo;
    if (solo) this.solo = solo;
    if (better || solo) this.onBest();
    this.onTurn(t);
  }
  #beats(r: Run, b: Run | null, alone = false) {
    if (!b) return alone || r.finish >= 0 || !this.#job.trail.length;
    return r.finish >= 0 ? b.finish < 0 || r.finish < b.finish : b.finish < 0 && r.along > b.along + 1;
  }
}

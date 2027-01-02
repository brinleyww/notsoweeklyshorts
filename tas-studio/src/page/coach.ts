// Runs the AI's training over many physics workers.
import { Trainer, type AiSettings, type Brain, type Hand, type Turn } from '../ai/trainer.ts';
import { routeOfRun, type Route } from '../ai/route.ts';
import { shape, type Run } from '../ai/student.ts';
import type { Card } from './card.ts';
import type { Engine, Engines } from './engines.ts';

// A run to learn from: its states (core/columns.ts), keys and finish.
export interface Lead { states: Float32Array; keys: Uint8Array; finish: number }
export interface Limits { threads: number; cpu: number; gpu: boolean; gpuLoad: number }

export const handOf = (e: Engine): Hand => ({
  set: async (job) => void (await e.ask({ tas: 'ai', job }, 'ai')),
  copy: async () => (await e.ask({ tas: 'copy' }, 'copy')).n,
  drive: async (w, decisions, exam) => (await e.ask({ tas: 'drive', w, decisions, exam }, 'drive')).got,
  grad: async (job) => (await e.ask({ tas: 'grad', job }, 'grad')).got,
  follow: async (trail) => void (await e.ask({ tas: 'follow', trail }, 'follow')),
});
const CARS = 128;

export class Coach {
  readonly #engines: Engines;
  #crew: Engine[] = [];
  #trainer: Trainer | null = null;
  going = false;
  note = '';
  turns: Turn[] = [];
  best: Run | null = null;
  solo: Run | null = null;
  brain: Brain | null = null;
  // The run it is measured against: its finish, or -1.
  par = -1;
  limits: Limits;
  set: AiSettings;
  #ends = 0;
  // The GPU, when there is one; and whether this training drives on it.
  card: Card | null = null;
  onGpu = false;
  gpuNote = '';
  onChange: () => void = () => {};
  constructor(engines: Engines, limits: Limits, set: AiSettings) {
    this.#engines = engines;
    this.limits = limits;
    this.set = set;
  }
  caps() {
    for (const e of this.#crew) {
      e.post({ tas: 'duty', duty: this.limits.cpu / 100 });
      e.post({ tas: 'load', load: this.#gpuLoad() });
    }
  }
  #gpuLoad = () => this.limits.gpuLoad / 100;
  // Puts the crew's practice on the GPU, if its physics keep up with the real ones on this track.
  async #toGpu(hands: Hand[], t: Trainer) {
    this.gpuNote = '';
    this.onGpu = false;
    if (!this.card || !this.limits.gpu) return;
    this.card.clear();
    for (let i = 0; i < this.#crew.length; i++) {
      const e = this.#crew[i];
      this.card.serve(e);
      const r = await e.ask({ tas: 'aiGpu', cars: CARS, world: i === 0, load: this.#gpuLoad() }, 'aiGpu');
      if (r.why || r.drift > 0.3) {
        this.gpuNote = r.why ? `${r.why}. Practising on the processor.` : 'The graphics card’s copy of the physics is too far off on this track, so the AI practises on the processor instead. It learns the same, only slower.';
        for (const h of hands) delete h.practise;
        return;
      }
      hands[i].practise = async (w, decisions) => (await e.ask({ tas: 'practise', w, decisions }, 'practise')).got;
    }
    try {
      const s = shape(t.set.hidden);
      t.mind = await this.card.mind([s.policy, s.value], () => this.#gpuLoad());
      hands.forEach((h, i) => (h.lessons = async () => (await this.#crew[i].ask({ tas: 'lessons' }, 'lessons')).got));
    } catch {
      // The workers can learn too, only slower.
    }
    this.onGpu = true;
  }
  // from: the run it learns the way from, or null to find one by itself.
  start(from: Lead | null) {
    const was = this.#run;
    this.#run = was.then(() => this.#start(from));
  }
  #run = Promise.resolve();
  async #start(from: Lead | null) {
    const want = this.limits.threads, run = ++this.#ends, going = () => this.going && run === this.#ends;
    this.going = true;
    this.note = 'Starting workers';
    this.onChange();
    try {
      while (this.#crew.length > want) this.#crew.pop()!.close();
      while (this.#crew.length < want && going()) {
        const got = await Promise.all(Array.from({ length: Math.min(4, want - this.#crew.length) }, () => this.#engines.make()));
        if (!going()) {
          for (const e of got) e.close();
          return;
        }
        this.#crew.push(...got);
        this.note = `Starting workers, ${this.#crew.length} of ${want}`;
        this.onChange();
      }
      if (!going()) return;
      this.caps();
      let route: Route | null = null, trail = new Uint8Array(0);
      if (from) {
        route = routeOfRun(from.states, from.keys.length);
        trail = from.keys as Uint8Array<ArrayBuffer>;
        this.par = from.finish;
      } else {
        this.note = 'Looking for a way to the finish';
        this.onChange();
        const w = await this.#crew[0].ask({ tas: 'way' }, 'way');
        if (!w.route) throw new Error('It found no way to the finish by itself. Let it learn from a car that finishes.');
        route = w.route;
        this.par = -1;
      }
      const set = { ...this.set }, brain = this.brain?.hidden === set.hidden && this.brain.every === set.every ? this.brain : null;
      const hands = this.#crew.map(handOf);
      const t = (this.#trainer = new Trainer(hands, route, trail, brain ? { ...set, copy: false } : set, brain, (Math.random() * 1e6) | 0));
      this.note = '';
      this.turns = [];
      this.best = this.solo = null;
      t.onTurn = (x) => {
        this.turns.push(x);
        if (this.turns.length > 2000) this.turns.splice(0, 500);
        this.brain = { hidden: set.hidden, every: set.every, w: t.w };
        this.onChange();
      };
      t.onBest = () => {
        this.best = t.best;
        this.solo = t.solo;
        if (this.shown) this.onBest(this.shown);
        this.onChange();
      };
      t.ready = async () => {
        if (this.card && this.limits.gpu) this.note = 'Getting the graphics card ready. The first time on a track can take a minute.';
        this.onChange();
        await this.#toGpu(hands, t);
        this.note = '';
        this.onChange();
      };
      await t.run();
    } catch (e) {
      if (going()) this.note = String((e as Error).message);
    }
    if (run !== this.#ends) return;
    this.going = false;
    this.onChange();
  }
  // What its car drives: its own run from the start, unless it found a faster end to the one it learned from.
  get shown(): Run | null {
    const b = this.best;
    return b && b.finish >= 0 && (this.par < 0 || b.finish < this.par) && (!this.solo || this.solo.finish < 0 || b.finish < this.solo.finish) ? b : this.solo;
  }
  onBest: (r: Run) => void = () => {};
  stop() {
    this.going = false;
    this.#ends++;
    this.#trainer?.stop();
    this.onChange();
  }
  rest() {
    this.stop();
    for (const e of this.#crew.splice(0)) e.close();
    this.card?.clear();
  }
  forget() {
    this.rest();
    this.brain = null;
    this.turns = [];
    this.best = this.solo = null;
    this.onChange();
  }
  get crew() {
    return this.#crew.length;
  }
}

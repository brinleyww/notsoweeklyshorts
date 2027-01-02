// The graphics card's half of a bruteforce: it drives thousands of changed windows at once in a close copy of the
// physics, and gives the most promising few to the bruteforce's own threads. Those drive them in the exact physics like
// any other try, so nothing the card says counts by itself.
import type { Goal, NoGo, Plan, Score } from '../core/goals.ts';
import type { Elite } from '../engine/filter.ts';
import type { SearchJob } from '../engine/job.ts';
import type { Card } from './card.ts';
import type { Engine, Engines } from './engines.ts';
import { brute, core, type Box3, type BruteRun, type OldScore } from './tool.ts';

const scored = (s: OldScore): Score => ({ clean: s.clean, hits: s.hits, value: s.value, time: Number.isFinite(s.T) ? s.T : -1, speed: s.V, distance: 0 });
const boxOf = (o: Box3) => ({ at: o.c, turn: o.rot, size: o.size }) as NoGo['box'];

function jobOf(run: BruteRun): SearchJob {
  const B = brute(), s = B.model.settings, all = B.model.objectives;
  const noGo = all.filter((o) => o.enabled && o.kind === 'box' && o.nogo).map((o): NoGo => ({ id: o.id, name: '', on: true, box: boxOf(o) }));
  const goal = (g: { ids: string[] }): Goal => ({
    id: g.ids[0], name: '', on: true,
    ways: all.filter((o) => g.ids.includes(o.id)).map((o) => (o.kind === 'box' ? { kind: 'box', box: boxOf(o) } : o.kind === 'cp' ? { kind: 'cp', n: o.k } : { kind: 'finish' })),
  });
  const plan: Plan = { goals: run.groups.map(goal), noGo, near: run.near ? goal(run.near) : undefined, scoring: { alpha: run.alpha, when: run.scoreMode === 'hit' ? 'arrival' : 'check', speed: run.speed === 'signed' ? 'signed' : 'raw' } };
  const w = run.weights;
  return {
    keys: core().statesOf(run.base, 0, run.C - 1), from: run.S, to: run.E + 1, check: run.C, plan, seed: run.id, worth: 0, cost: run.cost,
    changes: {
      combos: run.inputs.map((r) => ({ keys: r.bits, swap: r.toggle, insert: r.insert, shift: r.shift, only: r.ranges && r.ranges.map(([a, b]) => [Math.min(a, b), Math.max(a, b) + 1] as [number, number]) })),
      weight: { swap: w.toggle, insert: w.insert, shift: w.shift, slide: w.shift / 2, flip: w.insert / 2, mix: 0.5, drop: w.drop },
      insert: s.insert, shift: s.shift, per: s.per, learn: true,
    },
  };
}

export class Feed {
  readonly #engines: Engines;
  readonly #card: Card;
  #engine: Promise<Engine> | null = null;
  #stop: (() => void) | null = null;
  tries = 0;
  rate = 0;
  note = '';
  drift = -1;
  going = false;
  load = 1;
  duty = 1;
  onChange: () => void = () => {};
  constructor(engines: Engines, card: Card) {
    this.#engines = engines;
    this.#card = card;
  }
  warm() {
    this.#card.warm();
  }
  caps(duty: number, load: number) {
    this.duty = duty;
    this.load = load;
    void this.#engine?.then((e) => {
      e.post({ tas: 'duty', duty });
      e.post({ tas: 'load', load });
    }, () => {});
  }
  async start(run: BruteRun) {
    this.stop();
    let live = true;
    const undo: (() => void)[] = [];
    this.#stop = () => {
      live = false;
      for (const f of undo) f();
    };
    this.tries = this.rate = 0;
    this.note = '';
    this.going = true;
    this.onChange();
    const oops = (why: string) => {
      if (!live) return;
      this.note = `${why}. The processor goes on alone.`;
      this.stop();
    };
    try {
      const job = jobOf(run);
      const e = await (this.#engine ??= this.#engines.make().then((e) => {
        this.#card.serve(e, () => this.load);
        return e;
      }));
      if (!live) return;
      e.onError = oops;
      undo.push(() => {
        e.post({ tas: 'stop' });
        this.#card.halt();
      });
      e.post({ tas: 'duty', duty: this.duty });
      const open = () => run.threads.filter((t) => !t.done), t0 = performance.now(), id = run.id;
      let next = 0;
      e.on('gpu', (r) => {
        if (!live || r.id !== id) return;
        if (r.why) return oops(r.why);
        this.tries += r.tries;
        this.rate = (this.tries / (performance.now() - t0)) * 1000;
        this.drift = r.drift;
        if (r.drift > 3) return oops('The graphics card’s copy of the physics is too far off here');
        const to = open(), lots: Uint8Array[][] = to.map(() => []);
        if (to.length) for (const k of r.picks) lots[next++ % to.length].push(k);
        lots.forEach((list, i) => list.length && to[i].worker.postMessage({ __tas: 'brute-picks', id, list }));
        this.onChange();
      });
      for (const t of run.threads) {
        const hear = (ev: MessageEvent) => {
          const d = ev.data;
          if (!live || d?.id !== id) return;
          if (d.__tas === 'brute-tried') {
            const list = (d.list as { win: Uint8Array; score: OldScore | null }[]).filter((x) => x.score).map((x): Elite => ({ keys: x.win, score: scored(x.score!) }));
            e.post({ tas: 'elite', id, list, n: d.list.length });
          } else if (d.__tas === 'brute-found') e.post({ tas: 'elite', id, n: 0, list: [{ keys: d.win, score: scored(d.score) }] });
        };
        t.worker.addEventListener('message', hear);
        undo.push(() => t.worker.removeEventListener('message', hear));
      }
      e.post({ tas: 'gpu', id, job, want: Math.max(8, run.threads.length * 6), load: this.load });
      const first: Elite[] = [];
      if (run.baseScore) first.push({ keys: job.keys.slice(job.from, job.to), score: scored(run.baseScore) });
      if (run.best?.win) first.push({ keys: run.best.win, score: scored(run.best.score) });
      if (first.length) e.post({ tas: 'elite', id, n: 0, list: first });
    } catch (x) {
      this.#engine = null;
      oops(String((x as Error)?.message ?? x));
    }
  }
  /** Sits this search out. */
  skip(why: string) {
    this.stop();
    this.tries = this.rate = 0;
    this.note = why;
    this.onChange();
  }
  stop() {
    const s = this.#stop;
    this.#stop = null;
    this.going = false;
    s?.();
    this.onChange();
  }
  rest() {
    this.stop();
    void this.#engine?.then((e) => e.close(), () => {});
    this.#engine = null;
    this.#card.clear();
  }
}

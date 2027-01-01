// The GPU, for the workers: one in a sealed frame can't reach it, so the page runs what they prepare.
import { detectGpu, GpuSim, requestSimDevice, type GpuEnvs, type GpuInfo } from '../gpu/gpusim.ts';
import { Learner } from '../gpu/learner.ts';
import type { Mind } from '../ai/trainer.ts';
import { CAR_STATE_FLOATS } from '../gpu/layout.ts';
import type { FromEngine } from '../engine/index.ts';
import type { Engine } from './engines.ts';

export class Card {
  readonly #info: GpuInfo;
  readonly name: string;
  #sim: Promise<GpuSim> | null = null;
  #device: GPUDevice | null = null;
  #owner: Engine | null = null;
  constructor(info: GpuInfo) {
    this.#info = info;
    this.name = [info.vendor, info.description || info.architecture].filter(Boolean).join(' ').slice(0, 40) || 'found';
  }
  static async find(): Promise<Card | null> {
    const info = await Promise.race([detectGpu(), new Promise<null>((r) => setTimeout(r, 2500, null))]);
    return info && !info.software ? new Card(info) : null;
  }
  // A lost GPU fails whatever it was asked with its own words, a moment before it says it is gone.
  async #why(x: unknown) {
    const d = this.#device, gone = d && (await Promise.race([d.lost.then(() => true), new Promise((r) => setTimeout(r, 300, false))]));
    return gone ? 'The GPU stopped answering' : String((x as Error)?.message ?? x);
  }
  // One with a device of its own, so the AI and the search don't share a track.
  twin() {
    return new Card(this.#info);
  }
  #get() {
    return (this.#sim ??= (async () => {
      const d = await requestSimDevice({ ...this.#info, adapter: (await detectGpu())?.adapter ?? this.#info.adapter });
      this.#device = d;
      void d.lost.then(() => {
        this.#sim = null;
        this.#cars.clear();
        this.#worldly = false;
      });
      return GpuSim.create(d);
    })().catch((e) => {
      this.#sim = null;
      throw e;
    }));
  }
  #cars = new Map<Engine, GpuEnvs[]>();
  #mind: Learner | null = null;
  #worldly = false;
  clear() {
    for (const a of this.#cars.values()) for (const c of a) c?.destroy();
    this.#cars.clear();
    this.#mind?.destroy();
    this.#mind = null;
    this.#worldly = false;
  }
  // Networks of these layer sizes, to train here. load: the share of the time the GPU may be kept busy.
  async mind(nets: number[][], load: () => number): Promise<Mind> {
    const L = (this.#mind = await Learner.create((await this.#get()).device, nets));
    return {
      weights: (w) => L.weights(w),
      lessons: (...a) => L.lessons(...a),
      read: () => L.read(),
      pass: async (j, r) => {
        const t0 = performance.now(), got = await L.pass(j, r), l = load();
        if (l < 1) await new Promise((ok) => setTimeout(ok, (performance.now() - t0) * (1 / l - 1)));
        return got;
      },
    };
  }
  // One search at a time: a new track takes the place of the one the last job is still driving on.
  #turn: Promise<unknown> = Promise.resolve();
  #job = new AbortController();
  halt() {
    this.#job.abort();
  }
  // Gets the GPU ready ahead of its first use: its programs take seconds to prepare.
  warm() {
    this.#get().catch(() => {});
  }
  // Does the GPU work an engine asks for. load: as above, and it may change in the middle of a job.
  serve(e: Engine, load?: () => number) {
    e.on('cars', async (m: Extract<FromEngine, { tas: 'cars' }>) => {
      try {
        const sim = await this.#get();
        if (m.world) {
          await sim.useWorld(m.world);
          this.#worldly = true;
        }
        if (m.make) {
          if (!this.#worldly) throw new Error('The GPU has no track');
          const all = this.#cars.get(e) ?? [];
          all[m.group]?.destroy();
          all[m.group] = sim.createEnvs(m.make);
          this.#cars.set(e, all);
        }
        const c = this.#cars.get(e)?.[m.group];
        if (!c) throw new Error('The GPU stopped answering');
        if (m.states) m.at.forEach((i, q) => c.setStates(m.states!.subarray(q * CAR_STATE_FLOATS, (q + 1) * CAR_STATE_FLOATS), i));
        if (!m.ticks) return e.post({ tas: 'gpuDid', n: m.n, out: null, cars: new Float32Array(0), why: '' });
        c.setActions(m.keys);
        // In pieces a screen can be drawn between.
        for (let t = m.ticks; t > 0; t -= 100) c.envStep(Math.min(t, 100));
        const cars = await c.readStates();
        e.post({ tas: 'gpuDid', n: m.n, out: null, cars, why: '' }, [cars.buffer as ArrayBuffer]);
      } catch (x) {
        e.post({ tas: 'gpuDid', n: m.n, out: null, why: await this.#why(x) });
      }
    });
    e.on('gpuDo', async (m: Extract<FromEngine, { tas: 'gpuDo' }>) => {
      if (m.world) {
        this.#job.abort();
        this.#job = new AbortController();
      }
      const { signal } = this.#job, before = this.#turn;
      let next = () => {};
      this.#turn = new Promise<void>((r) => (next = r));
      try {
        await before;
        const sim = await this.#get();
        signal.throwIfAborted();
        if (m.world) {
          await sim.useWorld(m.world);
          this.#owner = e;
        } else if (this.#owner !== e) throw new Error('The GPU was taken for something else');
        if (!m.job) return e.post({ tas: 'gpuDid', n: m.n, out: null, why: '' });
        const out = await sim.rollout({ ...m.job, signal, ...(load ? { throttle: load } : {}) });
        e.post({ tas: 'gpuDid', n: m.n, out, why: '' }, [out.final.buffer, out.samples.buffer, out.gateTicks.buffer, out.flags.buffer, out.touchTick.buffer, out.touchTicks.buffer] as ArrayBuffer[]);
      } catch (x) {
        e.post({ tas: 'gpuDid', n: m.n, out: null, why: signal.aborted ? 'Stopped' : await this.#why(x) });
      } finally {
        next();
      }
    });
  }
}

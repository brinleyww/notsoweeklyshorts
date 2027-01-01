// Physics workers of the AI driver and the graphics card's half of the bruteforce: the game's own simulation worker
// named tas-ai, which loads tas/tas-engine.js.
import { markWasm } from '../core/wasmmarks.ts';
import type { FromEngine, ToEngine } from '../engine/index.ts';
import type { InitPart, Payload } from '../engine/world.ts';
import { game, tas } from './tool.ts';

type Reply<K extends FromEngine['tas']> = Extract<FromEngine, { tas: K }>;

export class Engine {
  readonly #sim: { dispose(): void };
  readonly #w: Worker;
  #waits: { tas: string; done: (m: never) => void; fail: (e: Error) => void }[] = [];
  #on = new Map<string, (m: never) => void>();
  dead = false;
  onError: (text: string) => void = () => {};
  constructor(module: WebAssembly.Module) {
    const g = game();
    self.__tasWorkerName = 'tas-ai';
    try {
      this.#sim = new g.SimulationWorker(false, g.trackParts, g.loader);
    } finally {
      self.__tasWorkerName = null;
    }
    this.#w = (this.#sim as unknown as { __tasWorker(): Worker }).__tasWorker();
    this.#w.addEventListener('message', (e: MessageEvent<FromEngine>) => {
      const m = e.data;
      if (!m || typeof m.tas !== 'string') return;
      if (m.tas === 'error') return this.#oops(m.text);
      const i = this.#waits.findIndex((w) => w.tas === m.tas);
      if (i >= 0) this.#waits.splice(i, 1)[0].done(m as never);
      else this.#on.get(m.tas)?.(m as never);
    });
    this.#w.addEventListener('error', (e) => this.#oops(e.message || 'A physics worker stopped'));
    this.#w.postMessage({ tas: 'module', module });
  }
  // What the game tells a worker to make a car on this track.
  payload(): Payload {
    let p: Payload | null = null;
    this.#w.postMessage = (m: Payload) => void (p = m);
    try {
      const T = tas();
      T.api.spawn(this.#sim, T.api.cars()[0].settings.recording, () => {});
    } finally {
      delete (this.#w as { postMessage?: unknown }).postMessage;
    }
    if (!p) throw new Error('The track could not be read');
    return p;
  }
  #oops(text: string) {
    for (const w of this.#waits.splice(0)) w.fail(new Error(text));
    this.onError(text);
  }
  post(m: ToEngine, move: Transferable[] = []) {
    if (!this.dead) this.#w.postMessage(m, move);
  }
  ask<K extends FromEngine['tas']>(m: ToEngine, tas: K): Promise<Reply<K>> {
    return new Promise((done, fail) => {
      if (this.dead) return fail(new Error('Stopped'));
      this.#waits.push({ tas, done: done as (m: never) => void, fail });
      this.post(m);
    });
  }
  on<K extends FromEngine['tas']>(tas: K, f: (m: Reply<K>) => void) {
    this.#on.set(tas, f as (m: never) => void);
  }
  close() {
    this.dead = true;
    this.onError = () => {};
    this.#sim.dispose();
    this.#oops('Stopped');
  }
}

let module: Promise<WebAssembly.Module> | null = null;
const physics = () => (module ??= fetch('polytrack_physics.wasm').then(async (r) => {
  if (!r.ok) throw new Error('The physics did not load');
  return WebAssembly.compile(markWasm(new Uint8Array(await r.arrayBuffer())) as BufferSource);
}).catch((e) => {
  module = null;
  throw e;
}));

// Workers for the track the Replay Editor is on.
export class Engines {
  #payload: Payload | null = null;
  async make(): Promise<Engine> {
    const engine = new Engine(await physics());
    try {
      await engine.ask({ tas: 'init', parts: self.__tasParts as InitPart[] }, 'ready');
      const t = await engine.ask({ tas: 'track', payload: (this.#payload ??= engine.payload()) }, 'track');
      if (t.why) throw new Error(t.why);
    } catch (e) {
      engine.close();
      throw e;
    }
    return engine;
  }
}

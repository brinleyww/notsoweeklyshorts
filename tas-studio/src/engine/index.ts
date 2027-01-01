// tas/tas-engine.js: runs inside a copy of the game's own simulation worker named tas-ai (see tas/tas-physics.js) and
// drives cars in the game's own physics, for the AI driver and the graphics card's half of the bruteforce.
import { Machine, type Internals } from './machine.ts';
import type { SearchJob } from './job.ts';
import { Filter, packTrack, type Elite } from './filter.ts';
import type { Lesson } from '../gpu/learner.ts';
import type { PackedWorld, RolloutJob, RolloutResult } from '../gpu/gpusim.ts';
import { Worlds, type InitPart, type Payload, type World } from './world.ts';
import { NO_SCORE } from '../core/goals.ts';
import { Student, type AiJob, type Drove, type Grad, type GradJob } from '../ai/student.ts';
import { routeOf, type Route } from '../ai/route.ts';
import { Surface, findWay } from '../../../competitions/src/bots/worker/surface.ts';
import type { TrackRays } from '../../../competitions/src/bots/worker/rays.ts';

export type ToEngine =
  | { tas: 'init'; parts: InitPart[] }
  | { tas: 'track'; payload: Payload }
  | { tas: 'duty'; duty: number }
  | { tas: 'gpu'; id: number; job: SearchJob; want: number; load: number }
  | { tas: 'elite'; id: number; list: Elite[]; n: number }
  | { tas: 'load'; load: number }
  | { tas: 'aiGpu'; cars: number; world: boolean; load: number }
  | { tas: 'practise'; w: Float32Array; decisions: number }
  | { tas: 'lessons' }
  | { tas: 'gpuDid'; n: number; out: RolloutResult | null; cars?: Float32Array; why: string }
  | { tas: 'way' }
  | { tas: 'ai'; job: AiJob }
  | { tas: 'copy' }
  | { tas: 'drive'; w: Float32Array; decisions: number; exam: boolean }
  | { tas: 'grad'; job: GradJob }
  | { tas: 'follow'; trail: Uint8Array }
  | { tas: 'stop' };
export type FromEngine =
  | { tas: 'ready' }
  | { tas: 'track'; why: string }
  | { tas: 'gpuDo'; n: number; job: RolloutJob | null; world: PackedWorld | null }
  | { tas: 'cars'; n: number; group: number; make: Float32Array | null; world: PackedWorld | null; keys: Uint32Array; ticks: number; at: number[]; states: Float32Array | null }
  | { tas: 'aiGpu'; drift: number; why: string }
  | { tas: 'practise'; got: Drove }
  | { tas: 'lessons'; got: Lesson }
  | { tas: 'gpu'; id: number; picks: Uint8Array[]; tries: number; ms: number; drift: number; why: string }
  | { tas: 'way'; route: Route | null; why: string }
  | { tas: 'ai' }
  | { tas: 'copy'; n: number }
  | { tas: 'drive'; got: Drove }
  | { tas: 'grad'; got: Grad }
  | { tas: 'follow' }
  | { tas: 'error'; text: string };

const scope = self as unknown as {
  __nswsSimInternals?: Internals;
  __tasTake(fn: (m: ToEngine) => void): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  postMessage(m: FromEngine, move?: Transferable[]): void;
};
const send = (m: FromEngine, move: ArrayBufferLike[] = []) => scope.postMessage(m, move as Transferable[]);

let worlds: Worlds | null = null, world: World | null = null, machine: Machine | null = null;
// Share of the time to work (the CPU limit).
let duty = 1;
let jobs = 0;
const asked = new Map<number, { ok: (r: RolloutResult | null) => void; fail: (e: Error) => void }>();
const onGpu = (job: RolloutJob | null, world: PackedWorld | null) => new Promise<RolloutResult | null>((ok, fail) => {
  asked.set(++jobs, { ok, fail });
  send({ tas: 'gpuDo', n: jobs, job, world }, world ? [world.nodes.buffer, world.tris.buffer] : []);
});
const cars = (group: number, make: Float32Array | null, world: PackedWorld | null, keys: Uint32Array, ticks: number, at: number[], states: Float32Array | null) => new Promise<Float32Array>((ok, fail) => {
  asked.set(++jobs, { ok: ok as unknown as (r: RolloutResult | null) => void, fail });
  send({ tas: 'cars', n: jobs, group, make, world, keys, ticks, at, states }, [keys.buffer, ...(states ? [states.buffer] : []), ...(world ? [world.nodes.buffer, world.tris.buffer] : [])]);
});
let filter: Filter | null = null, gpuId = 0, gpuLoad = 1, ahead = 0, more = () => {};
let rays: TrackRays | null = null, student: Student | null = null;
const raysOf = (w: World) => (rays ??= worlds!.rays(w));
const learner = () => {
  if (!student) throw new Error('The AI is not set up');
  return student;
};
// For work that is one long promise: rests when the slice is used up.
let slice = 0;
const breathe = () => {
  const now = performance.now();
  if (!slice) slice = now;
  const took = now - slice;
  if (took < 20) return null;
  slice = 0;
  return new Promise<void>((r) => setTimeout(r, duty < 1 ? took * (1 / duty - 1) : 0));
};

const need = () => {
  if (!machine || !world) throw new Error('No track is loaded');
  return { machine, world };
};

const handlers: { [K in ToEngine['tas']]: (m: Extract<ToEngine, { tas: K }>) => void | Promise<void> } = {
  init(m) {
    const I = scope.__nswsSimInternals;
    if (!I) throw new Error('The game physics did not load');
    worlds = new Worlds(I, m.parts);
    machine = new Machine(I);
    send({ tas: 'ready' });
  },
  track(m) {
    rays = null;
    student = null;
    world = worlds?.read(m.payload, true) ?? null;
    if (!world || !machine) return send({ tas: 'track', why: 'This track has no start, or it could not be read' });
    machine.make(world.load);
    send({ tas: 'track', why: '' });
  },
  duty(m) {
    duty = Math.min(1, Math.max(0.02, m.duty));
  },
  async gpu(m) {
    const { machine, world } = need(), id = (gpuId = m.id);
    gpuLoad = m.load;
    const off = (why: string) => send({ tas: 'gpu', id, picks: [], tries: 0, ms: 0, drift: -1, why });
    try {
      const f = (filter = new Filter(onGpu, machine, world, worlds!.parts, m.job));
      f.add([{ keys: m.job.keys.slice(m.job.from, m.job.to), score: NO_SCORE }]);
      ahead = 0;
      while (gpuId === id) {
        // Not further ahead than the exact physics can look at.
        if (ahead > m.want * 2) {
          await new Promise<void>((r) => (more = r));
          continue;
        }
        const t0 = performance.now(), b = await f.round(m.want, gpuLoad, breathe);
        if (gpuId !== id) break;
        ahead += b.picks.length;
        send({ tas: 'gpu', id, picks: b.picks, tries: b.tries, ms: performance.now() - t0, drift: f.drift, why: '' });
        if (!b.picks.length) await new Promise((r) => setTimeout(r, 0));
      }
    } catch (e) {
      if (gpuId === id) off(String((e as Error)?.message ?? e));
    }
  },
  elite(m) {
    if (m.id !== gpuId) return;
    filter?.add(m.list);
    ahead -= m.n;
    more();
  },
  gpuDid(m) {
    const a = asked.get(m.n);
    asked.delete(m.n);
    if (m.why) a?.fail(new Error(m.why));
    else a?.ok((m.cars ?? m.out) as RolloutResult);
  },
  load(m) {
    gpuLoad = m.load;
  },
  way() {
    const { machine, world: w } = need(), s = w.start.position, q = w.start.quaternion, info: { why?: string } = {};
    void machine;
    const way = findWay(new Surface(raysOf(w), w.placed), w.groups, w.finish, s, [2 * (q.x * q.z + q.y * q.w), 2 * (q.y * q.z - q.x * q.w), 1 - 2 * (q.x * q.x + q.y * q.y)], info);
    if (!way) return send({ tas: 'way', route: null, why: info.why ?? '' });
    // Timed at an even 30 m/s: only its shape is known.
    let s0 = 0;
    const t = way.map((p, i) => (s0 += i ? Math.hypot(p.x - way[i - 1].x, p.y - way[i - 1].y, p.z - way[i - 1].z) : 0) / 0.03);
    const route = routeOf(way.length, (i, out) => {
      out[0] = way[i].x + way[i].nx * 0.5;
      out[1] = way[i].y + way[i].ny * 0.5;
      out[2] = way[i].z + way[i].nz * 0.5;
      return t[i];
    });
    send({ tas: 'way', route, why: '' });
  },
  ai(m) {
    const { machine, world } = need();
    student = new Student(machine, world, raysOf(world), m.job);
    send({ tas: 'ai' });
  },
  copy() {
    send({ tas: 'copy', n: learner().copy() });
  },
  async drive(m) {
    const got = await learner().drive(m.w, m.decisions, m.exam, breathe);
    send({ tas: 'drive', got });
  },
  async aiGpu(m) {
    const { world, machine } = need();
    gpuLoad = m.load;
    let why = '', drift = -1;
    try {
      const route = learner().route;
      drift = await learner().onGpu(async (starts, group) => {
        await cars(group, starts, m.world && !group ? packTrack(machine, world, worlds!.parts, route.at, 90) : null, new Uint32Array(m.cars), 0, [], null);
        return {
          step: async (keys, ticks, at, states) => {
            const t0 = performance.now(), got = await cars(group, null, null, keys, ticks, at, states);
            if (gpuLoad < 1) await new Promise((r) => setTimeout(r, (performance.now() - t0) * (1 / gpuLoad - 1)));
            return got;
          },
        };
      }, m.cars);
    } catch (e) {
      why = String((e as Error)?.message ?? e);
    }
    send({ tas: 'aiGpu', drift, why });
  },
  async practise(m) {
    send({ tas: 'practise', got: await learner().practise(m.w, m.decisions, breathe) });
  },
  lessons() {
    const got = learner().lessons();
    send({ tas: 'lessons', got }, [got.x.buffer, got.a.buffer, got.p.buffer, got.adv.buffer, got.ret.buffer]);
  },
  async grad(m) {
    const t0 = performance.now(), got = learner().grad(m.job), took = performance.now() - t0;
    if (duty < 1) await new Promise((r) => setTimeout(r, took * (1 / duty - 1)));
    send({ tas: 'grad', got }, [got.g.buffer]);
  },
  follow(m) {
    learner().follow(m.trail);
    send({ tas: 'follow' });
  },
  stop() {
    gpuId = 0;
    more();
  },
};
scope.__tasTake((m) => {
  const oops = (e: unknown) => send({ tas: 'error', text: String((e as Error)?.message ?? e) });
  try {
    (handlers[m.tas] as (m: ToEngine) => void | Promise<void>)(m)?.catch(oops);
  } catch (e) {
    oops(e);
  }
});

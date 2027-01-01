import { buildTriBvh } from './bvh';
import source from './car.wgsl';
import { FX_WGSL, type PackedFx } from './fx.ts';
import { CAR_STATE_FLOATS } from './layout';
import { DAMP, DAMP_AIR_BRAKE } from './params';
import { looseTriangles, type WorldTriangles } from './world';

export interface GpuInfo {
  adapter: GPUAdapter;
  // A CPU renderer posing as a GPU: slower than the wasm, so callers should refuse it.
  software: boolean;
  vendor: string;
  architecture: string;
  description: string;
  limits: { maxStorageBufferBindingSize: number; maxBufferSize: number; maxStorageBuffersPerShaderStage: number };
}

export async function detectGpu(): Promise<GpuInfo | null> {
  const gpu = (globalThis.navigator as Navigator | undefined)?.gpu;
  if (!gpu) return null;
  let adapter: GPUAdapter | null = null;
  try { adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch { return null; }
  if (!adapter) return null;
  const i = adapter.info, l = adapter.limits;
  const text = `${i?.vendor ?? ''} ${i?.architecture ?? ''} ${i?.device ?? ''} ${i?.description ?? ''}`;
  const fallback = (i as { isFallbackAdapter?: boolean } | undefined)?.isFallbackAdapter === true || (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter === true;
  return {
    adapter,
    software: fallback || /swiftshader|llvmpipe|lavapipe|basic render|warp|software/i.test(text),
    vendor: i?.vendor ?? '', architecture: i?.architecture ?? '', description: i?.description ?? '',
    limits: { maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxBufferSize: l.maxBufferSize, maxStorageBuffersPerShaderStage: l.maxStorageBuffersPerShaderStage },
  };
}

// The adapter's own buffer limits where they beat WebGPU's defaults (128 MB per binding).
export function requestSimDevice(info: GpuInfo): Promise<GPUDevice> {
  const l = info.adapter.limits;
  return info.adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: Math.min(l.maxStorageBufferBindingSize, 1 << 30),
      maxBufferSize: Math.min(l.maxBufferSize, 1 << 30),
      maxStorageBuffersPerShaderStage: Math.min(l.maxStorageBuffersPerShaderStage, 10),
    },
  });
}

// Everything in car.wgsl but its entry point: bindings, structs, step_car, ray_cast, load_car, store_car, quat_mat.
// A module built on it runs at most 32 cars per workgroup and sets `slot` to the local invocation index.
// fx: with Better Editor's physics on top, which other tracks are faster without.
const shader = (fx: boolean) => source.split('\n').filter((l) => !l.endsWith(fx ? ' //plain' : ' //fx')).join('\n')
  .replace('STATE_VALUE', String(CAR_STATE_FLOATS)).replace('DAMP_VALUE', DAMP.toFixed(10)).replace('DAMP_AIR_BRAKE_VALUE', DAMP_AIR_BRAKE.toFixed(10)) + (fx ? FX_WGSL : '');
export const GROUP_SIZE = 32;
export const BINDINGS = { nodes: 0, tris: 1, origins: 2, cars: 3, params: 4, keys: 5, out: 6, gates: 7, known: 8, fx: 9, numbers: 10 } as const;
export const MAX_GATES = 64;

export const FLAG_TOUCHED = 1, FLAG_LEFT_WORLD = 2, FLAG_NON_FINITE = 4, FLAG_OVERFLOW = 8;
export const SAMPLE_FLOATS = 8;

export interface GateBox {
  center: ArrayLike<number>;
  half: ArrayLike<number>;
  // Row-major rotation, world = R * local; omitted: axis-aligned.
  rot?: ArrayLike<number>;
}
export interface RolloutJob {
  // One CarState for all, or n of them.
  start: Float32Array;
  n: number;
  ticks: number;
  // A byte per tick, candidate after candidate (KEY_* bits). A Uint32Array is the same bytes.
  keys: Uint8Array | Uint32Array;
  // 0: no samples.
  sampleEvery: number;
  gates?: GateBox[];
  // Share of the time the GPU may be busy, 0 to 1.
  throttle?: number | (() => number);
  maxTicksPerSubmit?: number;
  // Wanted length of one submission, at most 40. A batch that suddenly hits a wall takes up to ten times this
  // for one submission, so the default is short.
  targetMs?: number;
  signal?: AbortSignal;
}
export interface RolloutResult {
  n: number;
  // n CarStates.
  final: Float32Array;
  // n * samplesPer * 8: x y z speed(km/h) qx qy qz qw after ticks sampleEvery, 2 * sampleEvery, ...
  samples: Float32Array;
  samplesPer: number;
  // Per candidate and gate: the tick (from 1) whose step first put the detection box in it, 0 = never.
  gateTicks: Uint32Array;
  flags: Uint32Array;
  // Tick (from 1) of the first chassis contact, 0 = none. From there on the result is less certain.
  touchTick: Uint32Array;
  touchTicks: Uint32Array;
  // Time the GPU was busy, and the number of submissions.
  gpuMs: number;
  submits: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const PARAM_BYTES = 80;

interface Params { cars: number; ticks: number; firstTick: number; keyStride: number; sampleEvery: number; outStride: number; gates: number; base: number }

export interface PackedWorld { nodes: Float32Array; tris: Float32Array; origins: Float32Array; bits: Uint32Array; known: { min: ArrayLike<number>; size: number; dims: ArrayLike<number> } | null; flags: number; count: number; fx?: PackedFx | null }
// The slow part of setWorld, which can be done ahead in a worker.
export function packWorld(world: Float32Array | WorldTriangles, ground = true): PackedWorld {
  const w = world instanceof Float32Array ? looseTriangles(world) : world, b = buildTriBvh(w);
  // The shader's stack holds 48 nodes.
  if (b.depth > 47) throw new Error('BVH too deep');
  const buf = new ArrayBuffer(Math.max(1, b.triCount) * 48), f = new Float32Array(buf), u = new Uint32Array(buf);
  for (let t = 0; t < b.triCount; t++) {
    const i = t * 9, o = t * 12;
    f[o] = b.tris[i]; f[o + 1] = b.tris[i + 1]; f[o + 2] = b.tris[i + 2]; u[o + 3] = b.part[t];
    f[o + 4] = b.tris[i + 3]; f[o + 5] = b.tris[i + 4]; f[o + 6] = b.tris[i + 5]; u[o + 7] = b.order[t];
    f[o + 8] = b.tris[i + 6]; f[o + 9] = b.tris[i + 7]; f[o + 10] = b.tris[i + 8];
  }
  const nodes = new Float32Array(b.nodes), links = new Uint32Array(nodes.buffer), bits = new Uint32Array(8192);
  for (let k = 3; k < links.length; k += 4) links[k] = b.links[k];
  if (w.known) bits.set(w.known.bits);
  return { nodes, tris: f, origins: w.origins, bits, known: w.known ? { min: w.known.min, size: w.known.size, dims: w.known.dims } : null, flags: (ground ? 1 : 0) | (w.known ? 2 : 0), count: b.triCount };
}

export class GpuSim {
  readonly device: GPUDevice;
  readonly layout: GPUBindGroupLayout;
  #plain: GPUComputePipeline;
  #fx: Promise<GPUComputePipeline>;
  #pipeline: GPUComputePipeline;
  #world: { nodes: GPUBuffer; tris: GPUBuffer; origins: GPUBuffer; known: GPUBuffer; fx: GPUBuffer; numbers: GPUBuffer } | null = null;
  #flags = 0;
  #known: { min: ArrayLike<number>; size: number; dims: ArrayLike<number> } | null = null;
  #noGates: GPUBuffer;
  // Ticks per millisecond of GPU time last seen, by workgroup count.
  #pace = new Map<number, number>();
  // Milliseconds an empty submission takes to report back.
  #idle = 0;

  private constructor(device: GPUDevice, layout: GPUBindGroupLayout, plain: GPUComputePipeline, fx: Promise<GPUComputePipeline>) {
    this.device = device;
    this.layout = layout;
    this.#plain = this.#pipeline = plain;
    this.#fx = fx;
    fx.catch(() => {});
    this.#noGates = device.createBuffer({ size: MAX_GATES * 64, usage: GPUBufferUsage.UNIFORM });
  }

  static async create(device: GPUDevice): Promise<GpuSim> {
    const ro = 'read-only-storage', rw = 'storage', un = 'uniform';
    const types: GPUBufferBindingType[] = [ro, ro, ro, rw, un, ro, rw, un, un, ro, un];
    const layout = device.createBindGroupLayout({ entries: types.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })) });
    const build = async (fx: boolean) => {
      const code = shader(fx), module = device.createShaderModule({ code });
      const bad = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
      if (bad.length) throw new Error(bad.slice(0, 5).map((m) => `${m.lineNum}:${m.linePos} ${m.message} in ${code.split('\n')[m.lineNum - 1]?.trim().slice(0, 160)}`).join('\n'));
      return device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: 'run' } });
    };
    const plain = await build(false), sim = new GpuSim(device, layout, plain, build(true));
    sim.#idle = Infinity;
    for (let i = 0; i < 6; i++) {
      const t0 = performance.now();
      device.queue.submit([device.createCommandEncoder().finish()]);
      await device.queue.onSubmittedWorkDone();
      sim.#idle = Math.min(sim.#idle, performance.now() - t0);
    }
    return sim;
  }

  // World-space triangles (9 floats each), or better the exact ones worldTriangles gives. ground: the plane y = 0.
  setWorld(world: Float32Array | WorldTriangles, ground = true): Promise<void> {
    return this.useWorld(packWorld(world, ground));
  }
  async useWorld(w: PackedWorld): Promise<void> {
    const pipeline = w.fx ? await this.#fx : this.#plain;
    const most = this.device.limits.maxStorageBufferBindingSize;
    if (w.tris.byteLength > most || w.nodes.byteLength > most || (w.fx?.words.byteLength ?? 0) > most) throw new Error(`The track is too big for this GPU: ${w.count} triangles`);
    this.#freeWorld();
    this.#pipeline = pipeline;
    this.#pace.clear();
    const S = GPUBufferUsage.STORAGE;
    this.#world = { nodes: this.#upload(w.nodes, S), tris: this.#upload(w.tris, S), origins: this.#upload(w.origins, S), known: this.#upload(w.bits, GPUBufferUsage.UNIFORM), fx: this.#upload(w.fx?.words ?? new Uint32Array(32), S), numbers: this.#upload(w.fx?.numbers ?? new Float32Array(2048), GPUBufferUsage.UNIFORM) };
    this.#known = w.known;
    this.#flags = w.flags;
  }

  async rollout(job: RolloutJob): Promise<RolloutResult> {
    const { n, ticks } = job, gates = job.gates ?? [], every = job.sampleEvery | 0;
    const keys = new Uint8Array(job.keys.buffer, job.keys.byteOffset, job.keys.byteLength);
    if (keys.length < n * ticks) throw new Error('not enough keys');
    if (gates.length > MAX_GATES) throw new Error(`at most ${MAX_GATES} gates`);
    if (job.start.length !== CAR_STATE_FLOATS && job.start.length !== n * CAR_STATE_FLOATS) throw new Error('bad start');
    const samplesPer = every > 0 ? Math.floor(ticks / every) : 0, outStride = 4 + gates.length + samplesPer * SAMPLE_FLOATS;
    const res: RolloutResult = {
      n, final: new Float32Array(n * CAR_STATE_FLOATS), samples: new Float32Array(n * samplesPer * SAMPLE_FLOATS), samplesPer,
      gateTicks: new Uint32Array(n * gates.length), flags: new Uint32Array(n), touchTick: new Uint32Array(n), touchTicks: new Uint32Array(n), gpuMs: 0, submits: 0,
    };
    const most = this.device.limits.maxStorageBufferBindingSize;
    const batch = Math.max(1, Math.min(n, Math.floor(most / Math.max(ticks, outStride * 4, CAR_STATE_FLOATS * 4) / GROUP_SIZE) * GROUP_SIZE));
    for (let at = 0; at < n; at += batch) await this.#batch(job, keys, gates, at, Math.min(batch, n - at), outStride, res);
    return res;
  }

  async #batch(job: RolloutJob, keys: Uint8Array, gates: GateBox[], at: number, n: number, outStride: number, res: RolloutResult): Promise<void> {
    const d = this.device, S = GPUBufferUsage.STORAGE, C = GPUBufferUsage.COPY_SRC, D = GPUBufferUsage.COPY_DST;
    const { ticks } = job, every = job.sampleEvery | 0;
    const own: GPUBuffer[] = [];
    const keep = (b: GPUBuffer) => { own.push(b); return b; };
    try {
      const cars = keep(d.createBuffer({ size: n * CAR_STATE_FLOATS * 4, usage: S | C | D }));
      if (job.start.length === CAR_STATE_FLOATS) {
        const all = new Float32Array(n * CAR_STATE_FLOATS);
        all.set(job.start);
        for (let done = 1; done < n; done *= 2) all.copyWithin(done * CAR_STATE_FLOATS, 0, Math.min(done, n - done) * CAR_STATE_FLOATS);
        d.queue.writeBuffer(cars, 0, all);
      } else d.queue.writeBuffer(cars, 0, job.start as Float32Array<ArrayBuffer>, at * CAR_STATE_FLOATS, n * CAR_STATE_FLOATS);
      const keyBuf = keep(this.#upload(keys.subarray(at * ticks, (at + n) * ticks), S));
      const out = keep(d.createBuffer({ size: n * outStride * 4, usage: S | C }));
      const params = keep(d.createBuffer({ size: PARAM_BYTES, usage: GPUBufferUsage.UNIFORM | D }));
      const gateBuf = gates.length ? keep(this.#gateBuffer(gates)) : this.#noGates;
      const group = this.#group(cars, params, keyBuf, out, gateBuf);
      const groups = Math.ceil(n / GROUP_SIZE), limit = Math.max(1, job.maxTicksPerSubmit ?? 1000), target = Math.min(40, job.targetMs ?? 5);
      let done = 0;
      while (done < ticks) {
        job.signal?.throwIfAborted();
        const pace = this.#pace.get(groups);
        const now = Math.min(ticks - done, limit, pace ? Math.max(1, Math.floor(pace * target)) : 8);
        this.#writeParams(params, { cars: n, ticks: now, firstTick: done, keyStride: ticks, sampleEvery: every, outStride, gates: gates.length, base: 0 });
        const e = d.createCommandEncoder(), p = e.beginComputePass();
        p.setPipeline(this.#pipeline);
        p.setBindGroup(0, group);
        p.dispatchWorkgroups(groups);
        p.end();
        const t0 = performance.now();
        d.queue.submit([e.finish()]);
        await d.queue.onSubmittedWorkDone();
        const ms = Math.max(0.05, performance.now() - t0);
        res.gpuMs += ms; res.submits++;
        // Grow by at most 4x a step: the first submissions are too short to time well.
        this.#pace.set(groups, Math.min(now / Math.max(ms - this.#idle, ms * 0.1), (pace ?? 8 / target) * 4));
        done += now;
        const share = job.throttle ?? 1, duty = Math.min(1, Math.max(0.01, typeof share === 'function' ? share() : share));
        if (duty < 1) await sleep(ms * (1 / duty - 1));
      }
      const [f, o] = await Promise.all([this.#read(cars), this.#read(out)]);
      res.final.set(new Float32Array(f), at * CAR_STATE_FLOATS);
      const u = new Uint32Array(o), fl = new Float32Array(o), G = gates.length, sf = res.samplesPer * SAMPLE_FLOATS;
      for (let i = 0; i < n; i++) {
        const q = i * outStride, j = at + i;
        res.flags[j] = u[q]; res.touchTick[j] = u[q + 1]; res.touchTicks[j] = u[q + 3];
        for (let g = 0; g < G; g++) res.gateTicks[j * G + g] = u[q + 4 + g];
        if (sf) res.samples.set(fl.subarray(q + 4 + G, q + 4 + G + sf), j * sf);
      }
    } finally { for (const b of own) b.destroy(); }
  }

  // Cars that stay on the GPU between steps, for reinforcement learning.
  createEnvs(starts: Float32Array, gates: GateBox[] = []): GpuEnvs {
    const n = starts.length / CAR_STATE_FLOATS;
    if (!Number.isInteger(n) || n < 1) throw new Error('bad starts');
    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST, stride = 4 + gates.length;
    const cars = this.#upload(starts, S), actions = this.device.createBuffer({ size: n * 4, usage: S });
    const out = this.device.createBuffer({ size: n * stride * 4, usage: S });
    const params = this.device.createBuffer({ size: PARAM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const gateBuf = this.#gateBuffer(gates), group = this.#group(cars, params, actions, out, gateBuf);
    return new GpuEnvs(this, { n, cars, actions, out, outStride: stride, params, gates: gateBuf, group, pipeline: this.#pipeline },
      (ticks) => this.#writeParams(params, { cars: n, ticks, firstTick: 0, keyStride: 0, sampleEvery: 0, outStride: stride, gates: gates.length, base: 0 }),
      (b) => this.#read(b));
  }

  // Bind group entries of the shared bindings for another module built on CAR_WGSL; pass the ones it uses.
  entries(bindings: number[], envs?: GpuEnvs): GPUBindGroupEntry[] {
    const w = this.#needWorld();
    const all: (GPUBuffer | undefined)[] = [w.nodes, w.tris, w.origins, envs?.cars, envs?.params, envs?.actions, envs?.out, envs?.gates, w.known, w.fx, w.numbers];
    return bindings.map((binding) => ({ binding, resource: { buffer: all[binding]! } }));
  }

  destroy(): void {
    this.#freeWorld();
    this.#noGates.destroy();
  }

  #needWorld() {
    if (!this.#world) throw new Error('setWorld first');
    return this.#world;
  }

  #group(cars: GPUBuffer, params: GPUBuffer, keys: GPUBuffer, out: GPUBuffer, gates: GPUBuffer): GPUBindGroup {
    const w = this.#needWorld();
    return this.device.createBindGroup({ layout: this.layout, entries: [w.nodes, w.tris, w.origins, cars, params, keys, out, gates, w.known, w.fx, w.numbers].map((buffer, binding) => ({ binding, resource: { buffer } })) });
  }

  #writeParams(buf: GPUBuffer, p: Params): void {
    const b = new ArrayBuffer(PARAM_BYTES), u = new Uint32Array(b), f = new Float32Array(b), k = this.#known;
    u.set([p.cars, p.ticks, p.firstTick, p.keyStride, p.sampleEvery, p.outStride, p.gates, this.#flags]);
    if (k) { f.set([k.min[0], k.min[1], k.min[2], k.size], 8); u.set([k.dims[0], k.dims[1], k.dims[2], 0], 12); }
    u[16] = p.base;
    this.device.queue.writeBuffer(buf, 0, b);
  }

  #gateBuffer(gates: GateBox[]): GPUBuffer {
    const f = new Float32Array(MAX_GATES * 16);
    gates.forEach((g, i) => {
      const o = i * 16, r = g.rot ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
      for (let a = 0; a < 3; a++) {
        f[o + a] = g.center[a];
        for (let k = 0; k < 3; k++) f[o + 4 + a * 4 + k] = r[k * 3 + a];
        f[o + 7 + a * 4] = g.half[a];
      }
    });
    return this.#upload(f, GPUBufferUsage.UNIFORM);
  }

  #upload(data: Uint8Array | Float32Array | Uint32Array, usage: number): GPUBuffer {
    const b = this.device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    b.unmap();
    return b;
  }

  async #read(src: GPUBuffer): Promise<ArrayBuffer> {
    const b = this.device.createBuffer({ size: src.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const e = this.device.createCommandEncoder();
    e.copyBufferToBuffer(src, 0, b, 0, src.size);
    this.device.queue.submit([e.finish()]);
    await b.mapAsync(GPUMapMode.READ);
    const r = b.getMappedRange().slice(0);
    b.destroy();
    return r;
  }

  #freeWorld(): void {
    if (!this.#world) return;
    for (const b of Object.values(this.#world)) b.destroy();
    this.#world = null;
  }
}

interface EnvParts {
  n: number; cars: GPUBuffer; actions: GPUBuffer; out: GPUBuffer; outStride: number; params: GPUBuffer; gates: GPUBuffer; group: GPUBindGroup; pipeline: GPUComputePipeline;
}

export class GpuEnvs {
  readonly n: number;
  // n CarStates. A policy shader may also write them, to restart a car.
  readonly cars: GPUBuffer;
  // One u32 of KEY_* bits per car, held for the whole step.
  readonly actions: GPUBuffer;
  // outStride u32s per car: flags, 1 once the chassis touched, ticks run, ticks touching, then 1 + the tick
  // within its step at which each gate was entered. Only ever set, so clear a car's words when it restarts.
  readonly out: GPUBuffer;
  readonly outStride: number;
  readonly params: GPUBuffer;
  readonly gates: GPUBuffer;
  #p: EnvParts;
  #ticks = 0;

  constructor(readonly sim: GpuSim, p: EnvParts, private readonly setTicks: (ticks: number) => void, private readonly readBuffer: (b: GPUBuffer) => Promise<ArrayBuffer>) {
    this.#p = p;
    this.n = p.n; this.cars = p.cars; this.actions = p.actions; this.out = p.out; this.outStride = p.outStride; this.params = p.params; this.gates = p.gates;
  }

  // Records ticksPerDecision ticks of every car under its action. Every step in one submission must use the same count.
  encodeStep(encoder: GPUCommandEncoder, ticksPerDecision: number): void {
    if (ticksPerDecision !== this.#ticks) { this.setTicks(ticksPerDecision); this.#ticks = ticksPerDecision; }
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.#p.pipeline);
    pass.setBindGroup(0, this.#p.group);
    pass.dispatchWorkgroups(Math.ceil(this.n / GROUP_SIZE));
    pass.end();
  }

  envStep(ticksPerDecision: number): void {
    const e = this.sim.device.createCommandEncoder();
    this.encodeStep(e, ticksPerDecision);
    this.sim.device.queue.submit([e.finish()]);
  }

  setActions(keys: Uint32Array, first = 0): void { this.sim.device.queue.writeBuffer(this.actions, first * 4, keys as Uint32Array<ArrayBuffer>); }

  // Puts cars back to given states and clears what they reported.
  setStates(states: Float32Array, first = 0): void {
    const n = states.length / CAR_STATE_FLOATS;
    this.sim.device.queue.writeBuffer(this.cars, first * CAR_STATE_FLOATS * 4, states as Float32Array<ArrayBuffer>);
    this.sim.device.queue.writeBuffer(this.out, first * this.outStride * 4, new Uint32Array(n * this.outStride));
  }

  async readStates(): Promise<Float32Array> { return new Float32Array(await this.readBuffer(this.cars)); }
  async readOut(): Promise<Uint32Array> { return new Uint32Array(await this.readBuffer(this.out)); }

  destroy(): void { for (const b of [this.cars, this.actions, this.out, this.params, this.gates]) b.destroy(); }
}

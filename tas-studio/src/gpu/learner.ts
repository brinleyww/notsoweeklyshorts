// The learning half of PPO on the GPU: what trainer.ts otherwise shares out over the workers.
import source from './learn.wgsl';

export interface Lesson { n: number; x: Float32Array; a: Uint8Array; p: Float32Array; adv: Float32Array; ret: Float32Array }
export interface PassJob { copy: boolean; parts: number; rate: number; clip: number; entropy: number; most: number }
export interface PassStats { n: number; entropy: number; kl: number; value: number; right: number }

const STEPS = ['load', 'forward', 'loss', 'back', 'grad', 'sums', 'adam'] as const;
type Step = (typeof STEPS)[number];
// Samples one part may hold, so that no single dispatch keeps the screen waiting.
const MOST = 8192;
const WORDS = 20, SLOT = 256;

export class Learner {
  readonly #d: GPUDevice;
  readonly #layout: GPUBindGroupLayout;
  readonly #pipes: Record<Step, GPUComputePipeline>;
  readonly #nets: number[][];
  readonly #total: number;
  readonly #w: GPUBuffer;
  readonly #opt: GPUBuffer;
  #data: { n: number; x: GPUBuffer; what: GPUBuffer; order: GPUBuffer } | null = null;
  #net: GPUBuffer | null = null;
  #room = 0;
  #t = 0;

  private constructor(d: GPUDevice, layout: GPUBindGroupLayout, pipes: Record<Step, GPUComputePipeline>, nets: number[][]) {
    this.#d = d;
    this.#layout = layout;
    this.#pipes = pipes;
    this.#nets = nets;
    this.#total = nets.reduce((s, S) => s + S.slice(1).reduce((q, m, l) => q + (S[l] + 1) * m, 0), 0);
    const use = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.#w = d.createBuffer({ size: this.#total * 4, usage: use });
    this.#opt = d.createBuffer({ size: this.#total * 12, usage: use });
  }
  // nets: layer sizes of the policy and of the value network, whose weights follow each other.
  static async create(d: GPUDevice, nets: number[][]): Promise<Learner> {
    const kind = (b: number): GPUBufferBindingLayout => b === 7 ? { type: 'uniform', hasDynamicOffset: true, minBindingSize: WORDS * 4 } : { type: b >= 3 && b <= 5 ? 'read-only-storage' : 'storage' };
    const layout = d.createBindGroupLayout({ entries: Array.from({ length: 8 }, (_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: kind(binding) })) });
    const module = d.createShaderModule({ code: source }), whole = d.createPipelineLayout({ bindGroupLayouts: [layout] });
    const made = await Promise.all(STEPS.map((entryPoint) => d.createComputePipelineAsync({ layout: whole, compute: { module, entryPoint } })));
    return new Learner(d, layout, Object.fromEntries(STEPS.map((s, i) => [s, made[i]])) as Record<Step, GPUComputePipeline>, nets);
  }
  #upload(a: Float32Array | Uint32Array, usage: number = GPUBufferUsage.STORAGE) {
    const b = this.#d.createBuffer({ size: Math.max(16, a.byteLength), usage: usage | GPUBufferUsage.COPY_DST });
    this.#d.queue.writeBuffer(b, 0, a as Float32Array<ArrayBuffer>);
    return b;
  }
  // New weights, and Adam starts afresh.
  weights(w: Float32Array) {
    this.#d.queue.writeBuffer(this.#w, 0, w as Float32Array<ArrayBuffer>);
    this.#d.queue.writeBuffer(this.#opt, 0, new Float32Array(this.#total * 3));
    this.#t = 0;
  }
  async read(): Promise<Float32Array> {
    return new Float32Array(await this.#back(this.#w));
  }
  async #back(src: GPUBuffer) {
    const b = this.#d.createBuffer({ size: src.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = this.#d.createCommandEncoder();
    e.copyBufferToBuffer(src, 0, b, 0, src.size);
    this.#d.queue.submit([e.finish()]);
    await b.mapAsync(GPUMapMode.READ);
    const r = b.getMappedRange().slice(0);
    b.destroy();
    return r;
  }
  // What was driven, from every worker. mean and dev: of all the advantages.
  // tail: how many times dev an advantage may count for.
  lessons(all: Lesson[], mean: number, dev: number, tail = Infinity) {
    this.#drop();
    const n = all.reduce((s, l) => s + l.n, 0), K = this.#nets[0][0], x = new Float32Array(n * K), what = new Float32Array(n * 4);
    let i = 0;
    for (const l of all) {
      x.set(l.x.subarray(0, l.n * K), i * K);
      for (let k = 0; k < l.n; k++, i++) {
        what[i * 4] = l.a[k];
        what[i * 4 + 1] = l.p[k];
        what[i * 4 + 2] = Math.max(-tail, Math.min(tail, (l.adv[k] - mean) / dev));
        what[i * 4 + 3] = l.ret[k];
      }
    }
    this.#data = { n, x: this.#upload(x), what: this.#upload(what), order: this.#upload(new Uint32Array(n)) };
  }
  // Goes over all lessons once in a new order, moving the network after every part.
  async pass(j: PassJob, random: () => number): Promise<PassStats> {
    const D = this.#data!, d = this.#d, n = D.n, parts = Math.max(j.parts, Math.ceil(n / MOST)), order = new Uint32Array(n), most = Math.ceil(n / parts);
    for (let k = 0; k < n; k++) order[k] = k;
    for (let k = n - 1; k > 0; k--) {
      const q = Math.floor(random() * (k + 1)), t = order[k];
      order[k] = order[q];
      order[q] = t;
    }
    d.queue.writeBuffer(D.order, 0, order);
    // Where each layer's numbers are: the sights, shared by both networks, then the rest.
    let at = this.#nets[0][0] * most, w = 0;
    const layers: { n: number; m: number; w: number; a: number; z: number; first: boolean; last: boolean; net: number }[] = [];
    this.#nets.forEach((S, net) => {
      let a = 0;
      for (let l = 1; l < S.length; l++) {
        layers.push({ n: S[l - 1], m: S[l], w, a, z: at, first: l === 1, last: l === S.length - 1, net });
        w += (S[l - 1] + 1) * S[l];
        a = at;
        at += S[l] * most;
      }
    });
    if (this.#room < at) {
      this.#net?.destroy();
      this.#net = d.createBuffer({ size: at * 12, usage: GPUBufferUsage.STORAGE });
      this.#room = at;
    }
    const policy = layers.find((l) => l.last && l.net === 0)!, value = layers.find((l) => l.last && l.net === 1)!, plan: { step: Step; l: (typeof layers)[number]; size: (count: number) => number }[] = [
      { step: 'load', l: layers[0], size: (c) => c * layers[0].n },
      ...layers.map((l) => ({ step: 'forward' as Step, l, size: (c: number) => c * l.m })),
      { step: 'loss', l: policy, size: (c) => c },
      ...[...layers].reverse().filter((l) => !l.first).map((l) => ({ step: 'back' as Step, l, size: (c: number) => c * l.n })),
      ...layers.map((l) => ({ step: 'grad' as Step, l, size: () => (l.n + 1) * l.m })),
      { step: 'sums', l: policy, size: () => 1 },
      { step: 'adam', l: policy, size: () => this.#total },
    ];
    const u = new Uint32Array((parts * plan.length * SLOT) / 4), f = new Float32Array(u.buffer);
    for (let p = 0, o = 0; p < parts; p++) {
      const first = Math.floor((n * p) / parts), count = Math.floor((n * (p + 1)) / parts) - first;
      this.#t++;
      for (const { l } of plan) {
        u.set([l.n, l.m, l.w, l.a, l.z, count, first, l.last ? 1 : 0, j.copy ? 1 : 0, p, this.#total, at], o);
        f.set([j.clip, j.entropy, j.rate, 1 / (1 - 0.9 ** this.#t), 1 / (1 - 0.999 ** this.#t), j.most], o + 12);
        u[o + 18] = value.z;
        u[o + 19] = this.#nets[0][0];
        o += SLOT / 4;
      }
    }
    const params = this.#upload(u, GPUBufferUsage.UNIFORM), stats = d.createBuffer({ size: parts * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const group = d.createBindGroup({ layout: this.#layout, entries: [this.#w, this.#opt, this.#net!, D.x, D.what, D.order, stats, params].map((buffer, binding) => ({ binding, resource: binding === 7 ? { buffer, size: WORDS * 4 } : { buffer } })) });
    for (let p = 0, o = 0; p < parts; ) {
      const e = d.createCommandEncoder(), c = e.beginComputePass();
      for (let k = 0; k < 16 && p < parts; k++, p++) {
        const count = Math.floor((n * (p + 1)) / parts) - Math.floor((n * p) / parts);
        for (const { step, size } of plan) {
          const g = Math.ceil(size(count) / 64);
          c.setPipeline(this.#pipes[step]);
          c.setBindGroup(0, group, [o]);
          // At most 65535 groups a side; the shader puts the rows back together.
          c.dispatchWorkgroups(Math.min(g, 65535), Math.ceil(g / 65535));
          o += SLOT;
        }
      }
      c.end();
      d.queue.submit([e.finish()]);
    }
    const s = new Float32Array(await this.#back(stats)), out = { n, entropy: 0, kl: 0, value: 0, right: 0 };
    for (let p = 0; p < parts; p++) {
      out.entropy += s[p * 8] / n;
      out.kl += s[p * 8 + 1] / n;
      out.value += s[p * 8 + 2] / n;
      out.right += s[p * 8 + 3] / n;
    }
    params.destroy();
    stats.destroy();
    return out;
  }
  #drop() {
    if (!this.#data) return;
    this.#data.x.destroy();
    this.#data.what.destroy();
    this.#data.order.destroy();
    this.#data = null;
  }
  destroy() {
    this.#drop();
    this.#net?.destroy();
    this.#w.destroy();
    this.#opt.destroy();
  }
}

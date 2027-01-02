// The track as the studio needs it: loaded for the physics, with its checkpoint boxes, and as triangles to draw.
import { Sim, type TrackLoad } from '../../../competitions/src/bots/worker/sim.ts';
import { gatesOf, type Gate } from '../../../competitions/src/bots/worker/gates.ts';
import { ORIENT, orientIndex, PartMeshes, TrackRays, validOrient, type PlacedPart } from '../../../competitions/src/bots/worker/rays.ts';
import { boundsBox, turnedBox, type Box } from '../core/box.ts';
import type { Gates } from '../core/goals.ts';
import type { Internals } from './machine.ts';

type Detector = { type: number; center: number[]; size: number[] };
export interface InitPart { id: number; vertices: Float32Array; detector?: Detector | null }
export interface Payload { trackData: string; mountainVertices: Float32Array; mountainOffset: { x: number; y: number; z: number } }
export type Placed = PlacedPart & { cp: number | null; start: number | null; color: number };
interface Editor {
  prepareCar(...args: unknown[]): { vertices: Float32Array };
  byId: Map<number, { p?: number | null }>;
  data: { proxies: { id: number; detector: Detector | null }[] };
}
const editor = () => (globalThis as unknown as { TM?: Editor }).TM;

export interface World {
  load: TrackLoad;
  placed: Placed[];
  groups: Gate[][];
  finish: Gate[];
  gates: Gates;
  offset: { x: number; y: number; z: number };
  // What Better Editor adds, relative to the mountain's offset.
  extra: Float32Array | null;
  start: { position: { x: number; y: number; z: number }; quaternion: { x: number; y: number; z: number; w: number } };
}

const boxOfGate = (g: Gate): Box => (g.turn ? turnedBox([0, 1, 2].map((k) => (g.min[k] + g.max[k]) / 2), g.turn.r, g.turn.half) : boundsBox(g.min, g.max));

export class Worlds {
  readonly parts: InitPart[];
  readonly #detectors = new Map<number, Detector>();
  readonly #sim: Sim;
  #meshes: PartMeshes | null = null;
  constructor(I: Internals, parts: InitPart[]) {
    this.parts = parts;
    this.#sim = new Sim(I);
    for (const p of parts) if (p.detector) this.#detectors.set(p.id, p.detector);
  }

  read(p: Payload, extra: boolean): World | null {
    const load = this.#sim.load(p.trackData, p.mountainVertices, p.mountainOffset);
    if (!load) return null;
    const placed: Placed[] = [];
    load.track.forEachPart((x, y, z, id, rot, axis, color, cp, start) => placed.push({ id, x, y, z, rot, axis, cp, start, color }));
    const TM = editor(), detectors = this.#detectors;
    if (TM) for (const { id } of placed) {
      const proxy = detectors.has(id) ? null : TM.byId.get(id)?.p, box = proxy == null ? null : TM.data.proxies.find((q) => q.id === proxy)?.detector;
      if (box) detectors.set(id, box);
    }
    const { groups, finish } = gatesOf(placed, detectors);
    return {
      load, placed, groups, finish, gates: { cps: groups.map((g) => g.map(boxOfGate)), finish: finish.map(boxOfGate) },
      offset: p.mountainOffset, extra: extra ? this.#extra(load) : null, start: load.track.getStartTransform()!,
    };
  }

  // Better Editor hands its triangles over only while a car is made.
  #extra(load: TrackLoad): Float32Array | null {
    const TM = editor();
    if (!TM) return null;
    const own = TM.prepareCar;
    let all: Float32Array | null = null;
    TM.prepareCar = (...args) => {
      const r = own.apply(TM, args);
      // Empty cars are made too, to find and free its tables.
      if (r.vertices.length > (all?.length ?? 0)) all = r.vertices;
      return r;
    };
    try {
      this.#sim.deleteCar(this.#sim.newCar(load));
    } finally {
      TM.prepareCar = own;
    }
    const v = all as Float32Array | null;
    return v && v.length > load.mountain.length ? v.slice(load.mountain.length) : null;
  }

  rays(w: World): TrackRays {
    const EXTRA = 255;
    if (!w.extra) {
      this.#meshes ??= new PartMeshes(this.parts);
      return new TrackRays(this.#meshes, w.placed, { vertices: w.load.mountain, offset: w.offset });
    }
    const used = new Set(w.placed.map((p) => p.id));
    const meshes = new PartMeshes([...this.parts.filter((p) => used.has(p.id)), { id: EXTRA, vertices: w.extra }]);
    return new TrackRays(meshes, [...w.placed, { id: EXTRA, x: w.offset.x / 5, y: w.offset.y / 5, z: w.offset.z / 5, rot: 0, axis: 0 }], { vertices: w.load.mountain, offset: w.offset });
  }

  // Every triangle the car can touch, in the world: 9 floats each, and one part id and colour per triangle.
  triangles(w: World): { vertices: Float32Array; part: Uint8Array; color: Uint8Array; mountain: Float32Array } {
    const byId = new Map(this.parts.map((p) => [p.id, p.vertices]));
    let n = w.extra ? w.extra.length : 0;
    for (const p of w.placed) if (validOrient(orientIndex(p.rot, p.axis))) n += byId.get(p.id)?.length ?? 0;
    const v = new Float32Array(n), part = new Uint8Array(n / 9), color = new Uint8Array(n / 9);
    let i = 0;
    for (const p of w.placed) {
      const m = byId.get(p.id), o = orientIndex(p.rot, p.axis) * 9;
      if (!m || !validOrient(o / 9)) continue;
      part.fill(p.id, i / 9, (i + m.length) / 9);
      color.fill(p.color, i / 9, (i + m.length) / 9);
      for (let k = 0; k < m.length; k += 3, i += 3) {
        const x = m[k], y = m[k + 1], z = m[k + 2];
        v[i] = ORIENT[o] * x + ORIENT[o + 1] * y + ORIENT[o + 2] * z + p.x * 5;
        v[i + 1] = ORIENT[o + 3] * x + ORIENT[o + 4] * y + ORIENT[o + 5] * z + p.y * 5;
        v[i + 2] = ORIENT[o + 6] * x + ORIENT[o + 7] * y + ORIENT[o + 8] * z + p.z * 5;
      }
    }
    if (w.extra) {
      part.fill(255, i / 9);
      for (let k = 0; k < w.extra.length; k += 3, i += 3) {
        v[i] = w.extra[k] + w.offset.x;
        v[i + 1] = w.extra[k + 1] + w.offset.y;
        v[i + 2] = w.extra[k + 2] + w.offset.z;
      }
    }
    const m = w.load.mountain.slice();
    for (let k = 0; k < m.length; k += 3) {
      m[k] += w.offset.x;
      m[k + 1] += w.offset.y;
      m[k + 2] += w.offset.z;
    }
    return { vertices: v, part, color, mountain: m };
  }
}

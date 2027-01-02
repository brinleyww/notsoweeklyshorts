// mod/cuppa_bots.js: loaded by importScripts into a copy of the game's simulation worker named
// WORKER_NAME (see simulation_worker.bundle.js). Plans bot runs for the organizer's page and streams
// them back as deflated keyframe chunks.
import { deflate, KeyframeEncoder } from '../codec.ts';
import type { FromWorker, Payload, RefInput, ToWorker } from '../wire.ts';
import { explore } from './explore.ts';
import { gatesOf } from './gates.ts';
import { Learner } from './learn.ts';
import { Pioneer } from './pioneer.ts';
import { Planner, routeTrack, type Job, type Out } from './planner.ts';
import { PartMeshes, TrackRays, type PlacedPart } from './rays.ts';
import { Reference } from './reference.ts';
import { Sim, type SimInternals, type TrackLoad } from './sim.ts';

type Scope = {
  __nswsSimInternals?: SimInternals;
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage(m: unknown, transfer?: Transferable[]): void;
  navigator?: { deviceMemory?: number };
  // Better Editor's runtime (tm_runtime.js), once a track with its blocks or 45 degree parts has loaded.
  TM?: {
    prepareCar(...args: unknown[]): { vertices: Float32Array };
    byId: Map<number, { p?: number | null }>;
    data: { proxies: { id: number; detector: Detector | null }[] };
  };
};
type Detector = { type: number; center: number[]; size: number[] };
type InitPart = { id: number; vertices: Float32Array };
const scope = self as unknown as Scope;
const post = (m: FromWorker, transfer?: Transferable[]) => scope.postMessage(m, transfer);

// Bot time per chunk: shorter chunks deflate worse, longer ones reach pages later. Bumper cups' bots are planned
// at most BUMPER_AHEAD ahead of the race clock (snapshots must still reach back to a hit's frame), handed over
// only BUMPER_SHOW past it (what pages have can't take a hit any more), in short chunks, and retry until
// BUMPER_HURRY ahead.
const CHUNK_FRAMES = 2000;
const BUMPER_CHUNK = 100;
const BUMPER_AHEAD = 2000;
const BUMPER_SHOW = 400;
const BUMPER_HURRY = 700;
const SLICE_MS = 25;
const PROGRESS_MS = 250;
// Planned less than this far ahead of the race clock, bots stop retrying failures until they're ahead again.
const HURRY_MS = 2500;
// The top expert searches its run (Planner.roomy) only before GO or this far ahead of the race clock: it
// costs several times the planning, which the other bots on a weak device can't spare.
const DRILL_AHEAD_MS = 8000;
// A bot goes over its run between runs for up to THINK_MAX_MS, less as planning gets closer to the race clock
// (none within DRILL_AHEAD_MS), and for up to THINK_IDLE_MS while it has nothing else to plan.
const THINK_MAX_MS = 3000;
const THINK_IDLE_MS = 600;

// More Better Editor triangles than this take too long to sort for rays.
const MAX_EXPLORE_TRIANGLES = 1_000_000;

interface TrackState {
  key: string;
  load: TrackLoad;
  route: TrackLoad;
  refs: Reference[];
  planner: Planner | null;
}

interface Stream {
  job: Job;
  enc: KeyframeEncoder;
  seq: number;
  pending: number;
  from: number;
  last: number;
  chain: Promise<void>;
  // Wall clock and frontier when progress was last reported, for the rate.
  at: number;
  was: number;
  rate: number;
  results: number;
  // Last bot frame in a chunk handed over.
  sent: number;
}

const game = scope.onmessage;
const internals = scope.__nswsSimInternals;
let sim: Sim | null = null;
let meshes: PartMeshes | null = null;
let initParts: InitPart[] = [];
const detectors = new Map<number, Detector>();
let track: TrackState | null = null;
const streams = new Map<string, Stream>();
let startAt: number | null = null;
let offset = 0;
let running = false;
let progressAt = 0;
// Only in the organizer's learning worker, which plans no bots.
let learner: Learner | null = null;

const ringSize = () => ((scope.navigator?.deviceMemory ?? 8) >= 8 ? 6 : 4);

function raceNow() {
  return startAt == null ? 0 : Date.now() + offset - startAt;
}

scope.onmessage = (e: MessageEvent) => {
  const m = e.data as ToWorker;
  if (!m || typeof m !== 'object' || !('b' in m)) {
    game?.call(scope, e);
    return;
  }
  try {
    handle(m);
  } catch (error) {
    post({ b: 'error', message: String((error as Error)?.message ?? error) });
  }
};

function handle(m: ToWorker) {
  switch (m.b) {
    case 'init':
      if (!sim && internals) {
        // The game's Init handler copies the part meshes into the physics and keeps no copy: rays need one.
        const parts = (m.init as { trackParts?: { id: number; vertices: Float32Array }[] }).trackParts;
        try {
          if (parts) {
            meshes = new PartMeshes(parts);
            initParts = parts;
            for (const p of parts as { id: number; detector?: { type: number; center: number[]; size: number[] } | null }[]) if (p.detector) detectors.set(p.id, p.detector);
          }
        } catch (error) {
          post({ b: 'error', message: 'rays: ' + String(error) });
        }
        game?.call(scope, { data: m.init } as MessageEvent);
        sim = new Sim(internals);
      }
      return;
    case 'track':
      return loadTrack(m.key, m.payload, m.refs);
    case 'job': {
      if (!track || track.key !== m.key || !track.planner) {
        post({ b: 'error', id: m.id, message: 'no track for job' });
        return;
      }
      if (streams.has(m.id)) return;
      const job = track.planner.add({ id: m.id, bot: m.bot, mode: m.mode, end: m.end, brain: m.brain ?? null, notes: m.notes ?? null, drill: !!m.drill, plans: m.plans ?? null, warm: m.warm ?? 0, bumper: !!m.bumper });
      streams.set(m.id, { job, enc: new KeyframeEncoder(), seq: 0, pending: 0, from: -1, last: 0, chain: Promise.resolve(), at: performance.now(), was: 0, rate: 0, results: 0, sent: 0 });
      kick();
      return;
    }
    case 'clock':
      startAt = m.startAt;
      offset = m.offset;
      return;
    case 'cancel': {
      const s = streams.get(m.id);
      if (!s) return;
      streams.delete(m.id);
      track?.planner?.cancel(m.id);
      return;
    }
    case 'scout':
      return scout(m.key, m.payload, m.seed, m.have);
    case 'lead':
      scouting?.follow(m.keys, m.reached);
      return;
    case 'drop':
      if (track?.key === m.key) dropTrack();
      return;
    case 'bump':
      if (track?.planner?.bump(m.id, m.at, m.v)) kick();
      return;
    case 'brain':
      track?.planner?.brain(m.id, m.w);
      return;
    case 'notes':
      if (track?.key !== m.key) return;
      track.planner?.notes(m.name, m.ref, m.v);
      learner?.merge(m.name, m.ref, m.v);
      return;
    case 'plan':
      if (track?.key !== m.key) return;
      track.planner?.adopt(m.name, m.plan);
      learner?.adopt(m.name, m.plan);
      return;
    case 'tips':
      if (track?.key !== m.key) return;
      for (const tip of m.tips) track.planner?.shared.add(tip);
      learner?.share(m.tips);
      return;
    case 'learn': {
      learner?.dispose();
      learner = null;
      const t = track;
      const practice = m.practice ?? [], polish = m.polish ?? [];
      if (!sim || !t || t.key !== m.key || !t.planner || !(m.tasks.length || practice.length || polish.length)) return;
      learner = new Learner(
        { sim, route: t.route, full: t.load, refs: t.refs, clear: t.planner.clear },
        m.tasks.map((x) => ({ key: x.key, skill: x.skill, w: x.w })),
        m.tasks.length * 7919 + practice.length * 104729 + t.refs[0].n,
        practice.map((p) => ({ bot: p.bot, notes: { ...p.notes } })),
        polish,
      );
      learner.onPlan = (name, plan) => post({ b: 'plan', key: t.key, name, plan: { ...plan, notes: plan.notes.slice(), keys: plan.keys.slice(), sin: plan.sin.slice() } });
      learner.onBetter = (task, cost, was) => post({ b: 'learned', key: t.key, task: task.key, w: task.w.slice(), cost, was }, []);
      learner.onNotes = (bot, ref, v, cost, was) => post({ b: 'notes', key: t.key, name: bot.name ?? bot.u, ref, v, cost, was });
      learner.onTip = (tip) => post({ b: 'tip', key: t.key, tip });
      learner.share(t.planner.shared.tips);
      kick();
      return;
    }
  }
}

function dropTrack() {
  learner?.dispose();
  learner = null;
  track?.planner?.dispose();
  track = null;
  streams.clear();
}

// The trigger boxes of the Better Editor gates on a track, added to the stock ones.
function addGates(parts: PlacedPart[]) {
  const TM = scope.TM;
  if (!TM) return;
  for (const { id } of parts) {
    const proxy = detectors.has(id) ? null : TM.byId.get(id)?.p;
    const box = proxy == null ? null : TM.data.proxies.find((q) => q.id === proxy)?.detector;
    if (box) detectors.set(id, box);
  }
}

// What Better Editor adds to the mountain for the physics, relative to its offset: the triangles of its own blocks, and
// of stock parts turned by 45 degrees or on half tiles. They are only handed over while a car is made.
function editorTriangles(s: Sim, load: TrackLoad): Float32Array | null {
  const TM = scope.TM;
  if (!TM) return null;
  const prepareCar = TM.prepareCar;
  let all: Float32Array | null = null;
  TM.prepareCar = (...args) => {
    const r = prepareCar.apply(TM, args);
    // Empty cars are made too, to find and free its tables.
    if (r.vertices.length > (all?.length ?? 0)) all = r.vertices;
    return r;
  };
  try {
    s.deleteCar(s.newCar(load));
  } finally {
    TM.prepareCar = prepareCar;
  }
  const vertices = all as Float32Array | null;
  return vertices && vertices.length > load.mountain.length ? vertices.subarray(load.mountain.length) : null;
}

// Part id for editorTriangles as one mesh; no stock part has it.
const EDITOR_MESH = 255;

// Rays for finding a route: the track's, with Better Editor's blocks as one more mesh.
function exploreRays(vertices: Float32Array | null, load: TrackLoad, placed: PlacedPart[], offset: { x: number; y: number; z: number }): TrackRays | null {
  if (!vertices || vertices.length > MAX_EXPLORE_TRIANGLES * 9) return null;
  const used = new Set(placed.map((p) => p.id));
  const world = new PartMeshes([...initParts.filter((p) => used.has(p.id)), { id: EDITOR_MESH, vertices }]);
  return new TrackRays(world, [...placed, { id: EDITOR_MESH, x: offset.x / 5, y: offset.y / 5, z: offset.z / 5, rot: 0, axis: 0 }], { vertices: load.mountain, offset });
}

// The track, its parts and rays over them.
function readTrack(sim: Sim, payload: Payload) {
  const mv = payload.mountainVertices instanceof Float32Array ? payload.mountainVertices : new Float32Array(payload.mountainVertices as ArrayLike<number>);
  const load = sim.load(payload.trackData, mv, payload.mountainOffset);
  if (!load) return null;
  const placed: (PlacedPart & { cp: number | null })[] = [];
  load.track.forEachPart((x, y, z, id, rot, axis, _color, cp) => placed.push({ id, x, y, z, rot, axis, cp }));
  addGates(placed);
  let rays: TrackRays | null = null;
  if (meshes)
    try {
      rays = new TrackRays(meshes, placed, { vertices: mv, offset: payload.mountainOffset });
    } catch (error) {
      post({ b: 'error', message: 'rays: ' + String(error) });
    }
  return { load, placed, rays };
}

// A scout works until it is told to stop (its worker is ended) or has nothing left to try.
const SCOUT_SLICE_MS = 250;
let scouting: Pioneer | null = null;
function scout(key: string, payload: Payload, seed: number, have: Uint8Array[]) {
  const over = () => post({ b: 'scouted', key, keys: null, reached: 0, lead: null, over: true });
  const t = sim && readTrack(sim, payload);
  if (!sim || !t?.rays) return over();
  const { groups, finish } = gatesOf(t.placed, detectors);
  const more = editorTriangles(sim, t.load);
  const rays = exploreRays(more, t.load, t.placed, payload.mountainOffset) ?? t.rays;
  const pioneer = new Pioneer({ sim, load: t.load, rays, placed: t.placed, groups, finish, whole: !!more }, seed);
  let best = Math.min(Infinity, ...have.map((k) => k.length));
  for (const k of have) pioneer.follow(k, 1);
  scouting = pioneer;
  const turn = () => {
    let more = false;
    try {
      more = pioneer.work(SCOUT_SLICE_MS);
    } catch (error) {
      post({ b: 'error', message: 'scout: ' + String((error as Error)?.message ?? error) });
    }
    const run = pioneer.runs[0];
    const better = run && run.frames < best ? run.keys.slice(0, run.frames) : null;
    if (better) best = better.length;
    post({ b: 'scouted', key, keys: better, reached: better ? 1 : pioneer.reached, lead: better ? null : pioneer.lead(), over: !more });
    if (more) setTimeout(turn, 0);
  };
  post({ b: 'scouted', key, keys: null, reached: 0, lead: null, over: false });
  turn();
}

function loadTrack(key: string, payload: Payload, inputs: RefInput[]) {
  if (!sim) {
    post({ b: 'track', key, ok: false, refs: [], parts: 0, ms: 0 });
    return;
  }
  if (track?.key === key) return;
  dropTrack();
  const t0 = performance.now();
  const t = readTrack(sim, payload);
  if (!t) {
    post({ b: 'track', key, ok: false, refs: [], parts: 0, ms: 0 });
    return;
  }
  const { load, placed, rays } = t, parts = placed.length;
  const refs: Reference[] = [];
  const report: { id: string; valid: boolean; frames: number }[] = [];
  for (const r of inputs) {
    const ref = r.keys ? Reference.fromKeys(sim, load, r.id, r.rank ?? 0, r.keys) : Reference.build(sim, load, r.id, r.kind, r.rank ?? 0, r.recording, r.frames);
    report.push({ id: r.id, valid: !!ref, frames: r.frames });
    if (ref) refs.push(ref);
  }
  // Nobody's run to follow: find a route with rays.
  if (!refs.length && rays) {
    const { groups, finish } = gatesOf(placed, detectors);
    const start = load.start as { position: { x: number; y: number; z: number } };
    const path = explore(exploreRays(editorTriangles(sim, load), load, placed, payload.mountainOffset) ?? rays, placed, groups, finish, start.position);
    const ref = path && Reference.fromPath('explore', path, [...groups, finish]);
    if (ref) refs.push(ref);
  }
  const ok = refs.length > 0;
  const route = ok ? routeTrack(sim, load, refs, (id) => detectors.has(id)) : load;
  track = { key, load, route, refs, planner: ok ? new Planner(sim, route, refs, ringSize(), rays, load) : null };
  if (track.planner) {
    const planner = track.planner;
    planner.hurry = () => startAt != null && planner.frontier - raceNow() < (planner.jobs.some((j) => j.bumper) ? BUMPER_HURRY : HURRY_MS);
    planner.showBy = () => raceNow() + BUMPER_SHOW;
    planner.roomy = () => startAt == null || planner.frontier - raceNow() > DRILL_AHEAD_MS;
    planner.thinkMs = () => {
      if (startAt == null) return THINK_IDLE_MS;
      const ahead = planner.frontier === Infinity ? Infinity : planner.frontier - raceNow();
      return Math.max(0, Math.min(THINK_MAX_MS, (ahead - DRILL_AHEAD_MS) / 8));
    };
    planner.onPlan = (job, plan) => post({ b: 'plan', key, name: job.name, plan: { ...plan, notes: plan.notes.slice(), keys: plan.keys.slice(), sin: plan.sin.slice() } });
    planner.onTip = (tip) => post({ b: 'tip', key, tip });
    track.planner.onCommit = commit;
    track.planner.onDone = done;
  }
  post({ b: 'track', key, ok, refs: report, parts, ms: Math.round(performance.now() - t0) });
}

function commit(job: Job, outs: Out[]) {
  const s = streams.get(job.id);
  if (!s) return;
  // Frames again from a moment already handed over (a bot pushed by another car): they start a chunk of their
  // own, which pages take as replacing everything from its first frame on.
  if (outs.length && (s.seq > 0 || s.pending > 0) && outs[0].f <= s.last) {
    flush(s);
    s.from = -1;
  }
  for (const o of outs) {
    if (s.from < 0) s.from = o.f;
    s.enc.add(o.f, o.raw, o.cut);
    s.last = o.f;
    s.pending++;
  }
  if (s.last - s.from >= (job.bumper ? BUMPER_CHUNK : CHUNK_FRAMES)) flush(s);
}

function flush(s: Stream) {
  const bytes = s.enc.take();
  if (!bytes) return;
  const seq = s.seq++;
  const to = s.last;
  s.sent = to;
  s.from = -1;
  s.pending = 0;
  const id = s.job.id;
  s.chain = s.chain
    .then(() => deflate(bytes))
    .then((data) => {
      if (streams.get(id) === s) post({ b: 'chunk', id, seq, data, to }, [data.buffer as ArrayBuffer]);
    })
    .catch((error) => post({ b: 'error', id, message: String(error) }));
}

function report(s: Stream) {
  const job = s.job;
  const done = job.runs.filter((r) => r[1] != null) as [number, number][];
  const best = done.length ? Math.min(...done.map((r) => r[1] - r[0])) : null;
  const run = done.find((r) => r[1] - r[0] === best);
  const finish = job.mode === 'ta' ? best : run ? run[1] : null;
  const frontier = job.live ? job.committed : Math.max(job.committed, job.t);
  const inputs = run ? job.keys.slice(run[0], run[1]) : null;
  s.chain = s.chain.then(() => post({ b: 'result', id: job.id, finish, runs: job.runs.map((r) => [r[0], r[1]]), dnf: job.dnfAt, frontier, inputs }));
}

function done(job: Job) {
  const s = streams.get(job.id);
  if (!s) return;
  // The rest of the run is final now.
  queueMicrotask(() => {
    flush(s);
    report(s);
  });
}

function progress(now: number) {
  for (const s of streams.values()) {
    const job = s.job;
    // Frontier: what pages can have; rate: how fast the planner itself moves on (known from its first tick).
    const frontier = job.live ? s.sent : Math.max(job.committed, job.t);
    const dt = now - s.at;
    if (dt > 0) s.rate = s.rate > 0 ? 0.5 * s.rate + (0.5 * Math.max(0, job.t - s.was)) / dt : Math.max(0, job.t - s.was) / dt;
    s.at = now;
    s.was = job.t;
    if (job.live) post({ b: 'progress', id: job.id, frontier, rate: s.rate });
    // A time-attack run that just finished.
    const finished = job.runs.filter((r) => r[1] != null).length;
    if (job.mode === 'ta' && finished > s.results) {
      s.results = finished;
      report(s);
    }
  }
}

function kick() {
  if (running) return;
  running = true;
  setTimeout(pump, 0);
}

function pump() {
  const planner = track?.planner;
  if (!planner || !planner.busy) {
    if (planner) progress(performance.now());
    // Nothing to plan: the bots go over their runs, at most half of this worker's time.
    if (planner?.ponder(performance.now() + THINK_IDLE_MS)) {
      setTimeout(pump, THINK_IDLE_MS);
      return;
    }
    if (learner) {
      // Learning gets at most half of this worker's time (a turn can run long: it rests as long).
      const t0 = performance.now();
      learner.work(t0 + SLICE_MS * 2);
      setTimeout(pump, Math.max(SLICE_MS * 2, performance.now() - t0));
      return;
    }
    running = false;
    return;
  }
  const t0 = performance.now();
  const first = progressAt === 0;
  const bumper = planner.jobs.some((j) => j.bumper && j.live);
  while (performance.now() - t0 < SLICE_MS && !(bumper && planner.frontier > raceNow() + BUMPER_AHEAD) && planner.tick()) {}
  if (bumper) planner.commitAll();
  const now = performance.now();
  if (first || now - progressAt >= PROGRESS_MS) {
    progressAt = now;
    progress(now);
  }
  // Well ahead of the race (GO waits for a lead, and pages need a few seconds of it): leave most of the
  // CPU to the game, which on a weak device shares its cores with this.
  const ahead = planner.frontier - raceNow();
  const rest = bumper ? 4 : ahead > 35_000 ? SLICE_MS * 8 : ahead > 20_000 ? SLICE_MS * 3 : ahead > 12_000 ? SLICE_MS : 0;
  setTimeout(pump, rest);
}

post({ b: 'ready' });

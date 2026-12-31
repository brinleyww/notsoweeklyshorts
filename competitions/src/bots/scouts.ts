// Scouts: workers that drive a track nobody has a run on until they find a way to its finish (worker/pioneer.ts).
// Their best runs stand in for the recorded ones bots follow. They are apart from the planners as a scout can hang
// or run out of memory: one that says nothing for a while is replaced.
import type { Native } from '../game.ts';
import { deflate, fromB64, inflate, toB64 } from './codec.ts';
import { WORKER_NAME, type FromWorker, type Payload, type RefInput, type ToWorker } from './wire.ts';

const RUNS_KEY = 'nsws-cuppa-scout:';
const TRACKS_KEEP = 12;
const RUNS_KEEP = 3;
// Longest saved entry, characters: all pages of the site share about 5 million.
const SAVE_MAX = 120_000;
// Finding a way alone takes up to 20 s, without a word.
const SILENT_MS = 35_000;
// Without a finish, and without a faster one, scouts give a track up after this long.
const FIND_MS = 300_000;
const BETTER_MS = 60_000;

interface Scout {
  w: Worker;
  heard: number;
  over: boolean;
}

interface Course {
  trackId: string;
  key: string;
  payload: Payload;
  scouts: Scout[];
  // When it was started, and when a run last got faster.
  at: number;
  since: number;
  reached: number;
  done: (() => void)[];
}

export class Scouts {
  #course: Course | null = null;
  #runs = new Map<string, Uint8Array[]>();
  #gone = new Set<string>();
  #made = 0;
  #watch: ReturnType<typeof setInterval> | null = null;

  constructor(private native: Native) {}

  // The track being scouted now.
  get on() {
    return this.#course?.trackId ?? null;
  }

  // Scouts got nowhere on this track, for this page's session.
  gaveUp(trackId: string) {
    return this.#gone.has(trackId);
  }

  // The best scouted runs, fastest first.
  runs(trackId: string): RefInput[] {
    return this.#of(trackId).map((keys, i) => ({ id: `scout:${i}`, kind: 'scout', rank: 90 + i, recording: '', frames: keys.length, keys }));
  }

  #of(trackId: string) {
    let list = this.#runs.get(trackId);
    if (!list) this.#runs.set(trackId, (list = []));
    return list;
  }

  // Reads the runs kept from earlier cups; needed before anything else is asked about a track.
  async read(trackId: string) {
    if (this.#runs.has(trackId)) return;
    const list: Uint8Array[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(RUNS_KEY + trackId) ?? 'null') as { r?: string[] } | null;
      for (const s of saved?.r ?? []) list.push(await inflate(fromB64(s)));
    } catch {}
    if (!this.#runs.has(trackId)) this.#runs.set(trackId, list.filter((k) => k.length > 0));
  }

  async #save(trackId: string) {
    try {
      const r: string[] = [];
      let size = 0;
      for (const k of this.#of(trackId).slice()) {
        const s = toB64(await deflate(k));
        if ((size += s.length) > SAVE_MAX) break;
        r.push(s);
      }
      if (!r.length) return;
      const old = Object.keys(localStorage)
        .filter((k) => k.startsWith(RUNS_KEY) && k !== RUNS_KEY + trackId)
        .map((k) => [k, Number(JSON.parse(localStorage.getItem(k) ?? '{}')?.at) || 0] as const)
        .sort((a, b) => b[1] - a[1]);
      for (const [k] of old.slice(TRACKS_KEEP - 1)) localStorage.removeItem(k);
      localStorage.setItem(RUNS_KEY + trackId, JSON.stringify({ at: Date.now(), r }));
    } catch {}
  }

  // Runs that no longer reach the finish (the physics has changed since).
  forget(trackId: string) {
    this.#runs.set(trackId, []);
    try {
      localStorage.removeItem(RUNS_KEY + trackId);
    } catch {}
  }

  // Sends `count` scouts round the track, or changes how many are on it.
  start(trackId: string, payload: Payload, count: number) {
    let c = this.#course;
    if (c && c.trackId !== trackId) {
      this.stop();
      c = null;
    }
    if (!c) c = this.#course = { trackId, key: `${trackId}:${++this.#made}`, payload, scouts: [], at: Date.now(), since: Date.now(), reached: 0, done: [] };
    this.keep(count);
    while (c.scouts.length < count && this.#send(c));
    this.#watch ??= setInterval(() => this.#check(), 2000);
  }

  // Leaves at most `count` scouts on the track.
  keep(count: number) {
    if (!count) return this.stop();
    for (const s of this.#course?.scouts.splice(count) ?? []) s.w.terminate();
  }

  // How long the scouts have been on this track, ms.
  spent(trackId: string) {
    return this.#course?.trackId === trackId ? Date.now() - this.#course.at : 0;
  }

  // Resolves with the first finish on the track being scouted, once the scouts give up, or after `ms`.
  first(trackId: string, ms: number) {
    return new Promise<void>((resolve) => {
      const c = this.#course;
      if (!c || c.trackId !== trackId || this.#of(trackId).length) return resolve();
      c.done.push(resolve);
      setTimeout(resolve, ms);
    });
  }

  stop() {
    const c = this.#course;
    this.#course = null;
    if (this.#watch) clearInterval(this.#watch);
    this.#watch = null;
    if (!c) return;
    for (const s of c.scouts) s.w.terminate();
    for (const f of c.done) f();
  }

  #send(c: Course) {
    let w: Worker;
    try {
      w = new Worker('simulation_worker.bundle.js', { name: WORKER_NAME });
    } catch {
      return false;
    }
    const s: Scout = { w, heard: Date.now(), over: false };
    c.scouts.push(s);
    const post = (m: ToWorker) => w.postMessage(m);
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (!m || typeof m !== 'object' || this.#course !== c) return;
      s.heard = Date.now();
      if (m.b === 'ready') {
        const init = this.native.physicsInit?.();
        if (!init) return this.#lost(c, s);
        post({ b: 'init', init });
        post({ b: 'scout', key: c.key, payload: c.payload, seed: this.#made * 16 + c.scouts.indexOf(s), have: this.#of(c.trackId) });
      } else if (m.b === 'scouted' && m.key === c.key) {
        const lead = m.keys ?? m.lead;
        if (lead && (m.reached > c.reached || m.keys)) for (const o of c.scouts) if (o !== s && !o.over) o.w.postMessage({ b: 'lead', keys: lead, reached: m.reached } satisfies ToWorker);
        c.reached = Math.max(c.reached, m.reached);
        if (m.keys instanceof Uint8Array && m.keys.length) this.#found(c, m.keys);
        if (m.over) this.#lost(c, s);
      } else if (m.b === 'error') console.warn('[Cuppa] scout:', m.message);
    };
    w.onerror = (e) => {
      e.preventDefault();
      this.#lost(c, s);
    };
    return true;
  }

  #lost(c: Course, s: Scout) {
    s.over = true;
    s.w.terminate();
    if (this.#course === c && c.scouts.every((x) => x.over)) this.#end(c);
  }

  #end(c: Course) {
    if (!this.#of(c.trackId).length) this.#gone.add(c.trackId);
    this.stop();
  }

  #found(c: Course, keys: Uint8Array) {
    const list = this.#of(c.trackId);
    if (list.some((k) => k.length === keys.length)) return;
    if (!list.length || keys.length < list[0].length) c.since = Date.now();
    list.push(keys);
    list.sort((a, b) => a.length - b.length);
    list.splice(RUNS_KEEP);
    void this.#save(c.trackId);
    for (const f of c.done.splice(0)) f();
  }

  #check() {
    const c = this.#course, now = Date.now();
    if (!c) return;
    if (now - c.since > (this.#of(c.trackId).length ? BETTER_MS : FIND_MS)) return this.#end(c);
    c.scouts.forEach((s, i) => {
      if (s.over || now - s.heard < SILENT_MS) return;
      s.w.terminate();
      s.over = true;
      // Another in its place, with another seed.
      this.#made++;
      if (this.#send(c)) c.scouts[i] = c.scouts.pop()!;
    });
  }
}

// tas/tas-lab.js: what this site adds to the original tool. The AI driver, the graphics card's half of the bruteforce
// and the limits for both; its controls are in the tool's own window (tas/window/lab.js).
import { AI_DEFAULTS, type AiSettings, type Turn } from '../ai/trainer.ts';
import type { Run } from '../ai/student.ts';
import { COLS, FINISHED, FLAGS, QX, X } from '../core/columns.ts';
import { Card } from './card.ts';
import { Coach, type Lead, type Limits } from './coach.ts';
import { Engines } from './engines.ts';
import { Feed } from './feed.ts';
import { brute, core, host, inputs, tas, type Changed } from './tool.ts';

interface Prefs { brute: { cpu: number; gpu: boolean; gpuLoad: number }; ai: Limits; set: AiSettings; live: boolean }
interface Result { n: number; text: string; finish: number; from: number; along: number; at: number; start: boolean }

const STORE = 'tas-lab', CORES = Math.max(1, navigator.hardwareConcurrency || 4), LINES = 200;
const within = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
// Lowest and highest of each setting of the AI.
const RANGE: { [K in keyof AiSettings]?: [number, number] } = {
  hidden: [16, 256], every: [5, 100], long: [1, 60], lost: [3, 200], batch: [1000, 5e5], gpuBatch: [1000, 1e6], passes: [1, 20], parts: [1, 64], rate: [1e-5, 1e-2], clip: [0.05, 0.5], entropy: [0, 0.1], gamma: [0.9, 0.999], lambda: [0.5, 1], fresh: [0.05, 1],
};
function tidy(p: Partial<Prefs> | null): Prefs {
  const b = p?.brute, a = p?.ai, set = { ...AI_DEFAULTS };
  for (const k of Object.keys(RANGE) as (keyof typeof RANGE)[]) (set as unknown as Record<string, number>)[k] = within(p?.set?.[k], ...RANGE[k]!, AI_DEFAULTS[k] as number);
  for (const k of ['hidden', 'every', 'batch', 'gpuBatch', 'passes', 'parts'] as const) set[k] = Math.round(set[k]);
  set.copy = p?.set?.copy !== false;
  return {
    brute: { cpu: within(b?.cpu, 5, 100, 100), gpu: b?.gpu !== false, gpuLoad: within(b?.gpuLoad, 5, 100, 70) },
    ai: { threads: Math.round(within(a?.threads, 1, CORES, Math.max(1, Math.min(6, CORES >> 1)))), cpu: within(a?.cpu, 5, 100, 100), gpu: a?.gpu !== false, gpuLoad: within(a?.gpuLoad, 5, 100, 70) },
    set, live: p?.live !== false,
  };
}
const load = () => {
  try {
    return tidy(JSON.parse(localStorage.getItem(STORE) ?? 'null'));
  } catch {
    return tidy(null);
  }
};

const b64 = (f: Float32Array) => {
  const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
};
const unb64 = (s: string) => {
  const b = atob(s), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return new Float32Array(u.buffer);
};
const changesOf = (keys: Uint8Array): Changed[] => {
  const out: Changed[] = [];
  let was = 0;
  for (let t = 0; t < keys.length; t++) if (keys[t] !== was) out.push({ t, bits: (was = keys[t]) });
  return out;
};

const prefs = load();
const found = Card.find().catch(() => null);
let card: Card | null = null;
void found.then((c) => {
  card = c;
  tell();
});

// What there is while a Replay Editor is open.
interface Desk { engines: Engines; coach: Coach; feed: Feed | null; results: Result[]; t0: number; shown: string | null; id: string }
let desk: Desk | null = null;
let open = false, timer = 0;

const say = (m: unknown) => host().panel.send('ai', m);
function tell(now = false) {
  if (!open) return;
  if (!now) {
    timer ||= window.setTimeout(() => tell(true), 150);
    return;
  }
  clearTimeout(timer);
  timer = 0;
  const d = desk, c = d?.coach, f = d?.feed, T = tas(), k = T.session ? T.api.focus() : -1;
  const last: Turn | null = c?.turns[c.turns.length - 1] ?? null;
  say({
    type: 'state', open: !!d && k >= 0, cores: CORES, gpu: card?.name ?? '', prefs,
    car: k >= 0 ? { name: T.session!.cars[k].name, finish: T.finishOf(k) } : null,
    feed: f ? { going: f.going, tries: f.tries, rate: f.rate, note: f.note } : null,
    coach: c ? {
      going: c.going, note: c.note, gpuNote: c.gpuNote, onGpu: c.onGpu, crew: c.crew, par: c.par, learned: !!c.brain, last: last && { ...last, exam: null },
      solo: c.solo && { finish: c.solo.finish, along: c.solo.along }, chart: c.turns.filter((t) => t.phase === 'drive').map((t) => [t.pace, t.episodes ? t.finished / t.episodes : 0]),
    } : null,
    results: d ? d.results.slice(-LINES).map(({ text: _, ...r }) => r) : [],
  });
}

// The watched car's run, when it has been driven.
function lead(): Lead | string {
  const T = tas(), k = T.api.focus(), car = T.api.cars()[k], finish = T.finishOf(k);
  if (T.lanes.get(k)?.busy()) return 'This car is still being simulated. Try again in a moment.';
  if (finish === null) return 'This car does not finish, so the AI has no way to learn from it. Watch one that does, or let it find its own way.';
  const built = T.build(T.appliedText(k), 0);
  if (built.errors) return 'This car\'s inputs have an error.';
  const states = new Float32Array(finish * COLS);
  for (let t = 0; t < finish; t++) {
    const p = car.replay.getFrame(t + 1)?.position;
    if (!p) return 'This car has not been simulated to its finish yet. Try again in a moment.';
    states.set([p.x, p.y, p.z], t * COLS + X);
    states[t * COLS + QX + 3] = 1;
  }
  states[(finish - 1) * COLS + FLAGS] = FINISHED;
  return { states, keys: core().statesOf(built.changes, 0, finish - 1), finish };
}

const tasCar = () => tas().session!.cars.findIndex((c) => c.kind === 'tas');
function show(r: Result) {
  const k = tasCar();
  if (k < 0 || !desk) return;
  desk.shown = r.text;
  tas().apply(k, r.text);
}
function add(d: Desk, r: Run) {
  // The driver is on its own past the run's end: a moment more, so it rolls on over the line.
  const text = inputs().toText(changesOf(r.keys));
  if (d.results.some((x) => x.text === text)) return;
  const res: Result = { n: d.results.length, text, finish: r.finish, from: r.from, along: r.along, at: performance.now() - d.t0, start: false };
  d.results.push(res);
  // Inputs changed by hand since the last one went on are left alone.
  const k = tasCar();
  if (prefs.live && k >= 0 && (d.shown === null || tas().appliedText(k) === d.shown)) show(res);
}

function attach() {
  const engines = new Engines();
  const d: Desk = (desk = { engines, coach: new Coach(engines, prefs.ai, prefs.set), feed: null, results: [], t0: 0, shown: null, id: tas().session!.trackId });
  d.coach.onChange = () => tell();
  d.coach.onBest = (r) => add(d, r);
  void found.then((c) => {
    if (!c || desk !== d) return;
    d.coach.card = c.twin();
    d.feed = new Feed(engines, c.twin());
    d.feed.onChange = () => tell();
    d.feed.caps(prefs.brute.cpu / 100, prefs.brute.gpuLoad / 100);
    tell();
  });
  tell();
}
function detach() {
  const d = desk;
  desk = null;
  d?.coach.rest();
  d?.feed?.rest();
  tell();
}
function begun() {
  const run = brute().run, d = desk;
  if (!run || run.finished || !d) return;
  for (const t of run.threads) t.worker.postMessage({ __tas: 'brute-duty', duty: prefs.brute.cpu / 100 });
  if (!d.feed || !prefs.brute.gpu || run.search !== 'random') return;
  if (run.parts) d.feed.skip('Auto-segment runs on the processor only. A part is over before the graphics card has got ready for it.');
  else void d.feed.start(run);
}
function caps() {
  const run = brute().run, d = desk;
  if (run && !run.finished) for (const t of run.threads) t.worker.postMessage({ __tas: 'brute-duty', duty: prefs.brute.cpu / 100 });
  if (!d) return;
  d.feed?.caps(prefs.brute.cpu / 100, prefs.brute.gpuLoad / 100);
  if (d.feed?.going && !prefs.brute.gpu) d.feed.stop();
  else if (d.feed && !d.feed.going && !d.feed.note && prefs.brute.gpu) begun();
  d.coach.limits = prefs.ai;
  d.coach.set = prefs.set;
  d.coach.caps();
}

type FromWindow =
  | { type: 'hello' | 'closed' | 'stop' | 'forget' | 'save' }
  | { type: 'set'; prefs: Partial<Prefs> }
  | { type: 'start'; own: boolean }
  | { type: 'apply'; n: number }
  | { type: 'brain'; text: string };
function hear(m: FromWindow) {
  const d = desk;
  const oops = (text: string) => say({ type: 'note', text });
  switch (m.type) {
    case 'hello':
      open = true;
      // Its programs take seconds to prepare the first time.
      if (prefs.brute.gpu) d?.feed?.warm();
      break;
    case 'closed':
      open = false;
      return;
    case 'set':
      Object.assign(prefs, tidy({ ...prefs, ...m.prefs }));
      localStorage.setItem(STORE, JSON.stringify(prefs));
      caps();
      break;
    case 'start': {
      if (!d || d.coach.going) return;
      if (tas().drive) return oops('Stop driving first.');
      const from = m.own ? null : lead();
      if (typeof from === 'string') return oops(from);
      const k = tasCar();
      if (!d.results.length && k >= 0) d.results.push({ n: 0, text: tas().appliedText(k), finish: tas().finishOf(k) ?? -1, from: 0, along: 0, at: 0, start: true });
      d.t0 = performance.now();
      d.shown = k >= 0 ? tas().appliedText(k) : null;
      d.coach.start(from);
      break;
    }
    case 'stop':
      d?.coach.stop();
      break;
    case 'forget':
      d?.coach.forget();
      break;
    case 'apply': {
      const r = d?.results.find((x) => x.n === m.n);
      if (r) show(r);
      return;
    }
    case 'save': {
      const b = d?.coach.brain;
      if (!b) return oops('It has learned nothing yet.');
      void host().ask('file', { name: 'ai-driver', kind: 'brain', text: JSON.stringify({ nswsBrain: 1, hidden: b.hidden, every: b.every, w: b64(b.w) }) });
      return;
    }
    case 'brain':
      if (!d || d.coach.going) return;
      try {
        const j = JSON.parse(m.text), w = unb64(String(j.w));
        if (j.nswsBrain !== 1 || !w.length || !w.every(Number.isFinite)) throw 0;
        d.coach.brain = { hidden: +j.hidden, every: +j.every, w };
        Object.assign(prefs, tidy({ ...prefs, set: { ...prefs.set, hidden: +j.hidden, every: +j.every } }));
        d.coach.set = prefs.set;
        oops('Loaded. Start to go on from it.');
      } catch {
        oops('That file isn\'t a saved driver.');
      }
  }
  tell(true);
}

{
  const B = brute(), T = tas();
  const { attach: on, detach: off, start, finish } = B, { viewerKey } = T;
  B.attach = function (t) {
    on.call(this, t);
    attach();
  };
  B.detach = function () {
    off.call(this);
    if (desk) detach();
  };
  B.start = function () {
    const was = this.run;
    start.call(this);
    if (this.run !== was) begun();
  };
  B.finish = function (run, complete) {
    desk?.feed?.stop();
    finish.call(this, run, complete);
  };
  T.viewerKey = function (viewer, e) {
    const at = e.target as HTMLElement | null;
    if (this.api && !this.drive && at?.tagName !== 'INPUT' && at?.tagName !== 'TEXTAREA' && this.keyIs(e, 'TASAI')) {
      e.preventDefault();
      if (!e.repeat) host().panel.open('ai');
      return true;
    }
    return viewerKey.call(this, viewer, e);
  };
  host().panel.on('ai', hear);
  // The watched car and its time show in the window.
  setInterval(() => desk && open && tell(), 500);
}
(globalThis as unknown as { TASLab: unknown }).TASLab = { get desk() { return desk; }, prefs, hear };

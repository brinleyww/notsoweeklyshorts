// Better Editor's physics for the GPU (fx.wgsl): its numbers, what is where on the track, and a car's own state.
import type { Box } from '../core/box.ts';
import source from './fx.wgsl';

type Any = Record<string, any>;
type Grid = { tris: ArrayLike<number>; cells: Map<number, number[]> };
// What tas/frame.js adds to tm_runtime.js: its tables and its cars.
export type Tables = Any & { cars: Map<number, Any>; overTris?: (l: Any, e: Any, x: number, y: number, z: number) => ArrayLike<number> };

// ---- A car's own state, after the car's 136 floats
const FIELDS: [name: string, size?: number][] = [
  // Which way the car pointed before its last turn here: what the game's own steering goes by.
  ['quat_was', 4], ['grip', 4], ['wet', 4], ['ice', 4], ['mud', 4], ['inside', 8], ['holds', 8], ['last_p', 3], ['last_v', 3], ['hit_s', 3], ['hit_v', 3],
  ...('has_last has_yaw has_wall has_path has_slip has_state vehicle cp_vehicle last_cp hit_frames hit_quiet reactor reactor_left boost boost_left slow slow_tick ' +
    'no_engine no_brake no_steer cruise fragile pulse just_reset no_grip speed_was bounce_wait steady chain_left chain_level air landing bug bug_v catch_ramp ' +
    'grip_ramp grip_side grip_idle kick_left kick_frames kick_rear kick_side kick_deg want want_side ctl_frames steer_was steer_held steer_gap neo_armed neo_at ' +
    'neo_side brake_at down_raw tap_side no_brake_left can_neo can_tap tap_v tap_at down_was auto_side path_was ss_gap ss_keep neo wall_h wall_rate ice_spin ' +
    'ice_side yaw_was slip_was slip_rate water_guard over_water skim').split(' ').map((n): [string] => [n]),
];
export const FX_AT: Record<string, number> = {};
let size = 0;
for (const [n, k = 1] of FIELDS) (FX_AT[n] = size), (size += k);
export const FX_FLOATS = size;
const TYPE: Record<number, string> = { 1: 'f32', 3: 'vec3f', 4: 'vec4f', 8: 'array<f32, 8>' };

const CARS = ['Stadium', 'Snow', 'Rally', 'Desert'];
const TURBOS = ['Turbo', 'Super', 'Ultra'];
const REACTORS = ['ReactorUp', 'ReactorDown', 'Reactor2Up', 'Reactor2Down'];
const ZONES = [...TURBOS, 'Roulette', ...REACTORS, 'ReactorOriented', 'Reactor2Oriented', 'Slow', 'Reset', 'ResetWheels', 'NoGrip', 'NoEngine', 'NoBrake', 'NoSteer', 'Cruise', 'Fragile', 'Bumper', 'Bumper2', 'CarSnow', 'CarRally', 'CarDesert', 'CarStadium', 'Water', 'Shallow'];

// state: TM.fxSave's copy. slip: each wheel's friction, as the physics has it.
export function fxState(T: Tables, state: Any, slip: ArrayLike<number>): Float32Array {
  const s = new Float32Array(FX_FLOATS), put = (n: string, ...v: unknown[]) => v.forEach((x, k) => (s[FX_AT[n] + k] = Number(x ?? 0))), c = state;
  put('grip', ...[0, 1, 2, 3].map((w) => slip[w] / 3));
  for (const k of ['wet', 'ice', 'mud']) put(k, ...c.tyres.map((t: Any) => t[k]));
  [...c.inside].slice(0, 8).forEach((i: number, k) => {
    s[FX_AT.inside + k] = i + 1;
    s[FX_AT.holds + k] = TURBOS.indexOf(c.holds?.[i]) + 1;
  });
  if (c.last) put('last_p', c.last.x, c.last.y, c.last.z), put('last_v', c.last.vx, c.last.vy, c.last.vz), put('has_last', 1);
  if (c.hit) put('hit_s', c.hit.sx, c.hit.sy, c.hit.sz), put('hit_v', c.hit.vx, c.hit.vy, c.hit.vz), put('hit_frames', c.hit.frames), put('hit_quiet', c.hit.quiet);
  const one = (to: string, from: string, has: string) => c[from] != null && (put(to, c[from]), put(has, 1));
  one('yaw_was', 'yawWas', 'has_yaw');
  one('wall_h', 'wallH', 'has_wall');
  one('path_was', 'pathWas', 'has_path');
  one('slip_was', 'slipWas', 'has_slip');
  put('has_state', c.lastState ? 1 : 0);
  put('vehicle', Math.max(0, CARS.indexOf(c.vehicle)));
  put('cp_vehicle', Math.max(0, CARS.indexOf(c.cpVehicle)));
  if (c.reactor) put('reactor', 1 + REACTORS.findIndex((n) => T.REACTOR[n].level === c.reactor.level && T.REACTOR[n].dir === c.reactor.dir));
  if (c.boost) put('boost', 1 + TURBOS.findIndex((n) => T.TURBO[n].accel === c.boost.accel));
  if (c.kickWant) put('want', c.kickWant.neo ? 1 : 2), put('want_side', c.kickWant.side);
  const plain: Record<string, string> = { no_grip: 'noGripLeft', speed_was: 'speed', pulse: 'pulseReset', over_water: 'overWater' };
  for (const [n, k = 1] of FIELDS) {
    const from = plain[n] ?? n.replace(/_(\w)/g, (_, x: string) => x.toUpperCase());
    if (k === 1 && !/^(has_|vehicle|cp_vehicle|reactor$|boost$|want|hit_|yaw_was|wall_h|path_was|slip_was)/.test(n)) put(n, c[from]);
  }
  return s;
}

// ---- Its numbers, as fx.wgsl reads them from K
type Row = Record<string, (x: any, T: Tables, i: number) => number>;
const num = (x: unknown, or = 0) => (x == null ? or : Number(x)), of = (k: string, or = 0) => (x: any) => num(x?.[k], or);
const all = (names: string, or = 0): Row => Object.fromEntries(names.split(' ').map((n) => [n, of(n, or)]));
const SURFACE: Row = {
  ...all('gripFront gripRear brakeGrip launch launchUntil bounce settle align drag studBrake engine brake roll slide loose yawAcc'),
  loadCap: of('loadCap', 1), icy: (s, _T, i) => (s?.ice || i === 7 ? 1 : 0),
  capFrom: (s) => num(s?.cap?.from), capSelf: (s) => num(s?.cap?.self), capMax: (s) => num(s?.cap?.max), capPull: (s) => num(s?.cap?.pull),
  expoPush: (s) => num(s?.expo?.push), expoScale: (s) => num(s?.expo?.scale, 1), expoMax: (s) => num(s?.expo?.max), expoPeak: (s) => num(s?.expo?.peak), expoEnd: (s) => num(s?.expo?.end),
  turns: (s) => (s?.turn ? (s.turnFree ? 2 : 1) : 0), level0: (s) => num(s?.turnLevel?.[0], 3), level1: (s) => num(s?.turnLevel?.[1], 8),
  help0: (s) => num(s?.steerHelp?.[0]), help1: (s) => num(s?.steerHelp?.[1]),
};
const ICE: Row = {
  is: (s) => (s ? 1 : 0), ...all('yaw pull spin align loss stick follow followCurve aimSteer angle capPull selfPull self lift'), from: of('from', 1), followMax: of('followMax', 1e9),
  aim0: (s) => num(s?.aim?.[0]), aim1: (s) => num(s?.aim?.[1]), lip0: (s) => num(s?.lip?.[0]), lip1: (s) => num(s?.lip?.[1]),
  ...all('selfMax curve capCurve', 1),
};
const TYRE: Row = { ...all('soak freeze ice dry thaw mud mudCap wetMud wear wetLoss iceLoss mudLoss wetRoll'), dryMax: of('dryMax', 1e9), wetLossRear: of('wetLossRear', -1), wetCurveRear: of('wetCurveRear', 1), slick: (r) => (r?.slick ? 1 : 0) };
const susp = (names: string, or = 0): Row => Object.fromEntries(names.split(' ').map((n) => [n, (v: any) => num(v?.susp?.[n], or)]));
const VEHICLE: Row = {
  iceAssist: of('iceAssist', 1), ...all('loose topSpeed topDrag flight'), air: of('air', 1), soft: (v) => (v?.susp ? 1 : 0), ...susp('rest bump bumpDamp'), ...susp('stiff damp roll', 1),
  stop: (v) => num(v?.susp?.stop, -1e9), dampIn: (v) => num(v?.susp?.dampIn ?? v?.susp?.damp, 1),
  ices: (v) => (v?.ices ?? []).reduce((a: number, u: number) => a | (1 << u), 0), shed: (_v, T, i) => num(T.TYRES.shed[CARS[i]], 1),
  ...Object.fromEntries(Array.from({ length: 9 }, (_, u) => [`grip${u}`, (v: any) => num(v?.grip?.[u], 1)])),
  ...Object.fromEntries(Array.from({ length: 9 }, (_, u) => [`rear${u}`, (v: any) => num((v?.rearGrip ?? v?.grip)?.[u], 1)])),
  ...Object.fromEntries([0, 1, 2].flatMap((k): [string, (v: any) => number][] => [[`until${k}`, (v) => num(v?.accel?.[k]?.[0], -1)], [`times${k}`, (v) => num(v?.accel?.[k]?.[1], 1)]])),
};
const slickOf = (T: Tables) => Object.values(T.TYRES.table as Record<string, Any>).find((r) => r.slick)?.slick;
const TABLES: Record<string, { row: Row; rows: number; get: (T: Tables, i: number) => unknown }> = {
  s: { row: SURFACE, rows: 9, get: (T, i) => T.SURFACES[i] },
  i: { row: ICE, rows: 11, get: (T, i) => (i < 9 ? T.SURFACES[i]?.ice : i === 9 ? T.NOGRIP.ice : slickOf(T)) },
  t: { row: TYRE, rows: 12, get: (T, i) => (i < 8 ? T.TYRES.table[i] : T.TYRES.table[i < 10 ? 'road' : i === 10 ? 'air' : 'water']) },
  v: { row: VEHICLE, rows: 4, get: (T, i) => T.VEHICLES[CARS[i]] },
};
const CURVES = 20;
const NUMBERS = 2048;

const scalars = new Map<string, { at: number; or?: number }>();
const at: Record<string, number> = {};
let next = 0;
const place = (n: number) => (next += n) - n;
const number = (path: string, or?: string) => {
  let e = scalars.get(path);
  if (!e) scalars.set(path, (e = { at: place(1) }));
  if (or != null) e.or = Number(or);
  return `K[${e.at >> 2}][${e.at & 3}]`;
};
const src = source.replace(/\$3([A-Z_]+(?:\.\w+)*)/g, (_, p: string) => `vec3f(${[0, 1, 2].map((k) => number(`${p}.${k}`)).join(', ')})`).replace(/\$([A-Z][A-Z_]*(?:\.\w+)*)(?:\?([\d.]+(?:e\d+)?))?/g, (_, p: string, or?: string) => number(p, or));
for (const [k, t] of Object.entries(TABLES)) at[k] = place(t.rows * Object.keys(t.row).length);
Object.assign(at, { turbo: place(12), reactor: place(20), waters: place(16), tables: place(CURVES * 2) });
const curves = next;
const spot = (table: string, row: string, field: string) => {
  const names = Object.keys(TABLES[table].row), i = names.indexOf(field);
  if (i < 0) throw new Error(`fx.wgsl: no ${field} in ${table}`);
  return `${at[table] + i}u + u32(${row}) * ${names.length}u`;
};
export const FX_WGSL = `struct Fx { ${FIELDS.map(([n, k = 1]) => `${n}: ${TYPE[k]}`).join(', ')} }\n` +
  src.replace(/\$([sitv])At\(([^,]+), (\w+)\)/g, (_, t, r, f) => `(${spot(t, r, f)})`).replace(/\$([sitv])\(([^,]+), (\w+)\)/g, (_, t, r, f) => `kf(${spot(t, r, f)})`).replace(/\$(turbo|reactor|waters|tables)\b/g, (_, n: string) => `${at[n]}u`) +
  `\nfn load_fx(o: u32) {\n${FIELDS.map(([n, k = 1]) => each(n, k).map(([v, i]) => `X.${v} = cars[o + ${i}u];`).join(' ')).join('\n')}\n}` +
  `\nfn store_fx(o: u32) {\n${FIELDS.map(([n, k = 1]) => each(n, k).map(([v, i]) => `cars[o + ${i}u] = X.${v};`).join(' ')).join('\n')}\n}\n`;
function each(n: string, k: number): [string, number][] {
  return Array.from({ length: k }, (_, i) => [k === 1 ? n : `${n}[${i}]`, FX_AT[n] + i]);
}

function numbers(T: Tables): Float32Array {
  const k = new Float32Array(NUMBERS);
  for (const [path, e] of scalars) {
    const v = path.split('.').reduce<any>((x, p) => x?.[p], T) ?? e.or;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Better Editor has no ' + path);
    k[e.at] = v;
  }
  for (const [n, t] of Object.entries(TABLES)) {
    const f = Object.values(t.row);
    for (let i = 0; i < t.rows; i++) f.forEach((g, j) => (k[at[n] + i * f.length + j] = g(t.get(T, i), T, i)));
  }
  TURBOS.forEach((n, i) => k.set([T.TURBO[n].accel, T.TURBO[n].frames, num(T.TURBO[n].push)], at.turbo + (i + 1) * 3));
  REACTORS.forEach((n, i) => k.set([T.REACTOR[n].frames, T.REACTOR[n].fade, num(T.REACTOR[n].lift), num(T.REACTOR[n].press)], at.reactor + (i + 1) * 4));
  [T.WATER.deep, T.WATER.shallow].forEach((w: Any, i) => k.set([w.lin, w.quad, w.engine, w.lift, w.sink, w.right, w.depth], at.waters + i * 8));
  let o = curves;
  const curve = (i: number, t?: number[][]) => {
    if (!t) return;
    if (o + t.length * 2 > NUMBERS) throw new Error('Better Editor has too many numbers');
    k.set([o, t.length], at.tables + i * 2);
    k.set(t.flat(), o);
    o += t.length * 2;
  };
  T.SURFACES.forEach((s: Any, i: number) => i < 9 && (curve(i, s.turn), curve(i + 9, s.turnFree)));
  curve(18, T.SLIDE_TECH.speed.low.best);
  curve(19, T.SLIDE_TECH.speed.road.best);
  return k;
}

// ---- What is where: a hash of cells over lists of words
export interface PackedFx { words: Uint32Array; numbers: Float32Array }

class Words {
  u = new Uint32Array(1 << 16);
  f = new Float32Array(this.u.buffer);
  n = 0;
  room(n: number) {
    if (this.n + n > this.u.length) {
      const u = new Uint32Array(Math.max(this.u.length * 2, this.n + n));
      u.set(this.u);
      this.u = u;
      this.f = new Float32Array(u.buffer);
    }
    return (this.n += n) - n;
  }
  ints(v: ArrayLike<number>) {
    const o = this.room(v.length);
    this.u.set(v, o);
    return o;
  }
  floats(v: ArrayLike<number>) {
    const o = this.room(v.length);
    this.f.set(v, o);
    return o;
  }
}
const KEY = 5e4;

// path: x y z of where the car goes; what is further than radius metres from it is left out.
export function packFx(T: Tables, car: Any, path: ArrayLike<number>, radius: number, cps: Box[][]): PackedFx {
  const k = numbers(T), w = new Words(), slots: [kind: number, x: number, y: number, z: number, at: number, n: number][] = [];
  w.room(16);
  // Better Editor's keys have room for 100,000 cells of height, and what is higher runs over into x.
  const turns = Math.round(path[1] / 5e5), unkey = (k: number): [number, number, number] => [Math.floor(k / 1e10) - KEY - turns, Math.floor((k % 1e10) / 1e5) - 5e3 + turns * 1e5, (k % 1e5) - KEY];
  const near = new Set<number>(), seen = new Set<number>(), R = Math.ceil(radius / 20), id = (x: number, y: number, z: number) => ((x & 0xffff) * 65536 + (z & 0xffff)) * 1048576 + (y & 0xfffff);
  for (let i = 0; i + 2 < path.length; i += 3) {
    const [x, y, z] = [0, 1, 2].map((a) => Math.floor(path[i + a] / 20));
    if (seen.has(id(x, y, z))) continue;
    seen.add(id(x, y, z));
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) near.add(id(x + a, y + b, z + c));
  }
  const close = (x: number, y: number, z: number) => near.has(id(x >> 2, y >> 2, z >> 2));

  const turned = new Map<unknown, number>();
  for (const [key, l] of car.cells as Map<number, Any>) {
    const [x, y, z] = unkey(key);
    if (!close(x, y, z)) continue;
    if (l.length > 48) throw new Error('Too many blocks in one place');
    const shared = !!l.over, rec = [(shared ? 1 : 0) | (l.stock ? 2 : 0)];
    for (const e of l as Any[]) {
      let box = 0, boxes = 0, tri = 0, tris = 0;
      if (e.r) {
        const list = e.r.byCell?.get(key) ?? e.r.boxes, m = e.r.M;
        boxes = list.length;
        if (boxes) {
          box = w.floats([e.r.x - x * 5, e.r.y - y * 5, e.r.z - z * 5, m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
          for (const [a, b, u] of list) {
            w.floats([...a, ...b]);
            w.ints([u ?? 2]);
          }
        }
      }
      if (shared) {
        if (typeof l.over.get !== 'function' || !T.overTris) throw new Error('This version of Better Editor is not known');
        const t = Array.from(T.overTris(l, e, x, y, z), (v, i) => v - [x, y, z][i % 3] * 5);
        tris = t.length / 9;
        tri = w.floats(t);
      }
      rec.push(e.u == null ? 0 : e.u + 1, box, boxes, tri, tris);
    }
    slots.push([1, x, y, z, w.ints(rec), l.length]);
  }

  const grid = (kind: number, g: Grid | undefined) => {
    if (!g?.tris.length) return 0;
    for (const [key, l] of g.cells) {
      const [x, y, z] = unkey(key);
      if (kind === 3 ? ![...Array(64)].some((_, i) => close(x, (i - 32) * 4, z)) : !close(x, y, z)) continue;
      const own = l.map((t) => {
        const c = `${kind} ${t}`;
        if (!turned.has(c)) turned.set(c, w.floats(Array.from({ length: 9 }, (_, i) => g.tris[t * 9 + i])));
        return turned.get(c)!;
      });
      slots.push([kind, x, y, z, w.ints(own), own.length]);
    }
    return 1;
  };
  const wall = grid(2, car.walls), magnet = grid(4, car.mags);
  grid(3, car.tops);

  const zones = car.zones as Any[], first = w.room(zones.length * 52), cells = new Map<number, { at: [number, number, number]; l: number[] }>();
  zones.forEach((q, i) => {
    const o = first + i * 52, kind = ZONES.indexOf(q.type) + 1, d = q.deck;
    if (!kind) return;
    w.u[o] = kind;
    w.u[o + 1] = (q.hold ? 1 : 0) | (q.obb ? 2 : 0) | (d ? 4 : 0);
    w.f.set([...q.min, ...q.max, num(q.surface), ...q.centre, ...q.fwd, ...q.right, ...q.up, num(d?.height)], o + 2);
    if (q.obb) w.f.set([...q.obb.c, ...q.obb.A.flat(), ...q.obb.h], o + 22);
    if (d) w.f.set([...d.base, ...d.min, ...d.max, ...(d.obb?.h ?? [0, 0, 0])], o + 37);
    const lo = [0, 1, 2].map((a) => Math.floor((q.min[a] - 4) / 20)), hi = [0, 1, 2].map((a) => Math.floor((Math.max(q.max[a], a === 1 ? num(q.surface, -1e9) : -1e9) + 4) / 20));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const c = id(x, y, z);
      if (!near.has(c)) continue;
      const had = cells.get(c);
      if (had) had.l.push(i);
      else cells.set(c, { at: [x, y, z], l: [i] });
    }
  });
  for (const { at, l } of cells.values()) slots.push([5, ...at, w.ints(l), l.length]);

  const order = w.room(cps.length * 2);
  cps.forEach((boxes, i) => {
    const o = w.n;
    for (const b of boxes) w.floats([...b.c, b.u[0], b.u[1], b.u[2], b.u[3], b.u[4], b.u[5], b.u[6], b.u[7], b.u[8], ...b.h]);
    w.u[order + i * 2] = o;
    w.u[order + i * 2 + 1] = boxes.length;
  });

  let n = 64;
  while (n < slots.length * 2) n *= 2;
  // The slots come first, so every place moves up by their length. Words holding places: a cell's entries, and lists of triangles.
  const shift = n * 4, out = new Uint32Array(w.n + shift), body = w.u.subarray(16, w.n);
  out.set(body, 16 + shift);
  const move = (o: number) => o + shift;
  for (const [kind, , , , o, len] of slots) {
    if (kind === 1) for (let i = 0; i < len; i++) for (const p of [1, 3]) out[move(o) + 1 + i * 5 + p] += shift;
    else if (kind < 5) for (let i = 0; i < len; i++) out[move(o) + i] += shift;
  }
  for (let i = 0; i < cps.length; i++) out[move(order) + i * 2] += shift;
  out.set([n - 1, 0, move(first), move(order), cps.length, magnet, wall], 0);
  for (const [kind, x, y, z, o, len] of slots) {
    const a = ((x & 0xffff) | (z << 16)) >>> 0, b = ((y & 0xffff) | (kind << 16)) >>> 0;
    let h = (Math.imul(a, 2654435761) ^ Math.imul(b, 2246822519)) >>> 0;
    h = (h ^ (h >>> 15)) & (n - 1);
    let tries = 0;
    while (out[16 + h * 4 + 1]) {
      h = (h + 1) & (n - 1);
      if (++tries > 62) throw new Error('The track’s blocks are packed too close');
    }
    out.set([a, b, move(o), len], 16 + h * 4);
  }
  return { words: out, numbers: k };
}

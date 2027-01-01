// One car the network drives, in the exact physics: what it sees, what it can press, and what counts as doing well.
import { FINISHED } from '../core/columns.ts';
import { carBox, gap, newBox, type Box } from '../core/box.ts';
import { CS, readSense, SENSE } from '../gpu/layout.ts';
import type { Machine } from '../engine/machine.ts';
import type { World } from '../engine/world.ts';
import type { TrackRays } from '../../../competitions/src/bots/worker/rays.ts';
import { Along, GAP, type Route } from './route.ts';

// Left, straight, right with throttle, nothing or brake held.
export const ACTIONS = [2 | 1, 1, 8 | 1, 2, 0, 8, 2 | 4, 4, 8 | 4];
const AHEAD = [4, 8, 14, 22, 32, 46, 64, 90];
const FAN = [0, -7, 7, -16, 16, -28, 28, -45, 45, -70, 70, -110, 110];
const DIPS: [number, number][] = [[0, 4], [0, 10], [-20, 8], [20, 8]];
const RAYS = FAN.length + DIPS.length, FAR = 120;
export const SIGHT = 3 + 3 + 3 + 1 + 4 + 4 + 3 + AHEAD.length * 3 + 4 + RAYS + 2;

const dirs = new Float32Array(RAYS * 3);
{
  const g = Math.PI / 180;
  let i = 0;
  for (const a of FAN) {
    dirs[i++] = -Math.sin(a * g);
    dirs[i++] = 0;
    dirs[i++] = Math.cos(a * g);
  }
  for (const [a, d] of DIPS) {
    dirs[i++] = -Math.sin(a * g) * Math.cos(d * g);
    dirs[i++] = -Math.sin(d * g);
    dirs[i++] = Math.cos(a * g) * Math.cos(d * g);
  }
}

export interface Rules {
  // Milliseconds between decisions, and the longest an episode that starts part of the way in goes on.
  every: number;
  long: number;
  // Metres off the way at which the car is lost.
  lost: number;
}
export const enum End { No, Finish, Lost, Time }
// Where an episode starts: the car there, its checkpoints, and the route point.
export interface Start { car: Float32Array; cp: number; at: number }

const box = newBox();

export class Env {
  readonly sight = new Float32Array(SIGHT);
  readonly along: Along;
  // The car as CS in gpu/layout.ts lays it out.
  readonly car = new Float32Array(SENSE);
  cp = 0;
  // Keys pressed since the episode began.
  keys = new Uint8Array(4096);
  n = 0;
  reward = 0;
  end: End = End.No;
  // None: the car is on the GPU, and arrive() is told where it got to.
  readonly #m: Machine | null;
  readonly #rays: TrackRays;
  readonly #world: World;
  readonly rules: Rules;
  #stuck = 0;
  #most = 0;
  #last = 4;
  #limited = false;
  #b = new Float64Array(9);
  #dist = new Float32Array(RAYS);
  #eye = new Float64Array(3);

  constructor(m: Machine | null, world: World, rays: TrackRays, route: Route, rules: Rules) {
    this.#m = m;
    this.#world = world;
    this.#rays = rays;
    this.rules = rules;
    this.along = new Along(route);
  }

  // The machine is already where the episode starts.
  begin(s: Start, limited: boolean) {
    const p = this.car;
    p.set(s.car);
    this.cp = s.cp;
    this.along.i = s.at;
    this.along.find(p[0], p[1], p[2], 12, 12);
    this.#most = this.along.time;
    this.n = this.#stuck = 0;
    this.#last = 1;
    this.#limited = limited;
    this.end = End.No;
    this.#look();
  }

  // Holds action a until the next decision.
  act(a: number) {
    this.#go(a, null, 0);
  }
  // Presses a run's own keys instead, noted as action a.
  replay(from: Uint8Array, at: number, a: number) {
    this.#go(a, from, at);
  }
  #go(a: number, from: Uint8Array | null, at: number) {
    const m = this.#m!, every = this.rules.every;
    let keys = ACTIONS[a], done = false;
    this.#room(every);
    for (let k = 0; k < every && !done; k++) {
      if (from) keys = from[at + k];
      const u = m.step(keys);
      this.keys[this.n++] = keys;
      if (u[11] & FINISHED) done = true;
      if (done || k === every - 1) {
        const i = done ? 15 : 12;
        readSense(m.heap.buffer, m.carPointer(), this.car);
        this.#settle(a, u[i] | (u[i + 1] << 8), done);
      }
    }
  }
  #room(every: number) {
    if (this.n + every > this.keys.length) {
      const k = new Uint8Array(this.keys.length * 2);
      k.set(this.keys);
      this.keys = k;
    }
  }
  // The GPU held action a for one decision; the car got to cars[o...].
  arrive(a: number, cars: Float32Array, o: number) {
    const p = this.car, g = this.#world.gates;
    for (let k = 0; k < SENSE; k++) p[k] = cars[o + k];
    this.n += this.rules.every;
    let cp = this.cp;
    carBox(p[0], p[1], p[2], p[CS.QUAT], p[CS.QUAT + 1], p[CS.QUAT + 2], p[CS.QUAT + 3], box);
    const inside = (boxes: Box[] | undefined) => !!boxes?.some((b) => gap(box, b) <= 0);
    if (cp < g.cps.length && inside(g.cps[cp])) cp++;
    this.#settle(a, cp, cp >= g.cps.length && inside(g.finish));
  }
  #settle(a: number, cp: number, done: boolean) {
    const p = this.car, every = this.rules.every, was = this.along.time, wasCp = this.cp;
    this.cp = cp;
    this.along.find(p[0], p[1], p[2]);
    this.#last = a;
    const now = this.along.time;
    // Worth 1 a decision at the pace of the run the way was taken from; steps back cost what they had paid.
    this.reward = Math.max(-5, Math.min(5, (now - was) / every));
    if (this.cp > wasCp) this.reward += 2;
    if (now > this.#most + 1) {
      this.#most = now;
      this.#stuck = 0;
    } else this.#stuck += every;
    if (done) {
      this.end = End.Finish;
      this.reward += 20;
    } else if (this.along.off2 > this.rules.lost ** 2 || this.#stuck > 1600 || p[1] < -30) {
      this.end = End.Lost;
      this.reward -= 4;
    } else if (this.#limited && this.n >= this.rules.long) this.end = End.Time;
    this.#look();
  }

  #look() {
    const x = this.sight, p = this.car, B = this.#b;
    const qx = p[CS.QUAT], qy = p[CS.QUAT + 1], qz = p[CS.QUAT + 2], qw = p[CS.QUAT + 3];
    B[0] = 1 - 2 * (qy * qy + qz * qz); B[1] = 2 * (qx * qy - qz * qw); B[2] = 2 * (qx * qz + qy * qw);
    B[3] = 2 * (qx * qy + qz * qw); B[4] = 1 - 2 * (qx * qx + qz * qz); B[5] = 2 * (qy * qz - qx * qw);
    B[6] = 2 * (qx * qz - qy * qw); B[7] = 2 * (qy * qz + qx * qw); B[8] = 1 - 2 * (qx * qx + qy * qy);
    let i = 0;
    const local = (dx: number, dy: number, dz: number, s: number) => {
      x[i++] = (B[0] * dx + B[3] * dy + B[6] * dz) * s;
      x[i++] = (B[1] * dx + B[4] * dy + B[7] * dz) * s;
      x[i++] = (B[2] * dx + B[5] * dy + B[8] * dz) * s;
    };
    local(p[CS.VEL], p[CS.VEL + 1], p[CS.VEL + 2], 1 / 40);
    local(p[CS.ANG], p[CS.ANG + 1], p[CS.ANG + 2], 1 / 4);
    x[i++] = B[3]; x[i++] = B[4]; x[i++] = B[5];
    x[i++] = p[CS.STEER];
    for (let w = 0; w < 4; w++) x[i++] = (p[CS.WHEELS] >> w) & 1;
    for (let w = 0; w < 4; w++) x[i++] = p[CS.SUSP + w] * 4;
    const { at, n } = this.along.route, c = this.along.i;
    local(at[c * 3] - p[0], at[c * 3 + 1] - p[1], at[c * 3 + 2] - p[2], 1 / 6);
    for (const d of AHEAD) {
      const k = Math.min(n - 1, c + Math.round(d / GAP));
      local(at[k * 3] - p[0], at[k * 3 + 1] - p[1], at[k * 3 + 2] - p[2], 1 / d);
    }
    // The nearest box of the next checkpoint, or the finish.
    const g = this.#world.gates, boxes = this.cp < g.cps.length ? g.cps[this.cp] : g.finish;
    let bx = 0, by = 0, bz = 0, best = Infinity;
    for (const b of boxes) {
      const dx = b.c[0] - p[0], dy = b.c[1] - p[1], dz = b.c[2] - p[2], d = dx * dx + dy * dy + dz * dz;
      if (d < best) {
        best = d;
        bx = dx; by = dy; bz = dz;
      }
    }
    const far = best < Infinity ? Math.sqrt(best) : 1;
    local(bx, by, bz, 1 / Math.max(1, far));
    x[i++] = Math.min(2, far / 100);
    const e = this.#eye;
    for (let k = 0; k < 3; k++) e[k] = p[k] + B[k * 3 + 1] * 0.6;
    this.#rays.castFan(e, B, dirs, FAR, this.#dist);
    for (let r = 0; r < RAYS; r++) {
      const d = this.#dist[r];
      x[i++] = d < FAR ? 1 - d / (d + 15) : 0;
    }
    x[i++] = (this.#last % 3) - 1;
    x[i++] = 1 - Math.floor(this.#last / 3);
  }
}

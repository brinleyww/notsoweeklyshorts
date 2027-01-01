// What a search is after, and how good a run is at it.
//
// Goals are reached in order; one goal can have several ways to reach it (any counts). A checkpoint or the finish counts
// when the physics itself counts it. No-go boxes end a try. Of two runs the better one is, in this order: the one that
// hit no no-go box, the one with more goals reached, the one with the higher value:
//   (1 - alpha) * distance + alpha * speed
// distance: minus the metres still missing to the next goal, or with all reached the time left at the check moment as
// the metres it is worth; speed in km/h at the check moment or at the last goal. Ties go to the earlier arrival.
import { boxOf, carBox, firstTouch, gap, newBox, overlap, POSE, type Box, type BoxSpec } from './box.ts';

export type Way = { kind: 'cp'; n: number } | { kind: 'finish' } | { kind: 'box'; box: BoxSpec };
export interface Goal { id: string; name: string; on: boolean; ways: Way[] }
export interface NoGo { id: string; name: string; on: boolean; box: BoxSpec }
export interface Scoring {
  alpha: number;
  // Speed counts at the check moment, or where the last goal was reached.
  when: 'check' | 'arrival';
  speed: 'raw' | 'signed';
}
export interface Plan {
  goals: Goal[];
  noGo: NoGo[];
  scoring: Scoring;
  // With no goals: how close the car is to this at the check moment is the distance.
  near?: Goal;
}
export interface Gates { cps: Box[][]; finish: Box[] }

export interface Score {
  clean: boolean;
  hits: number;
  value: number;
  // When the last goal was reached (sub-millisecond), or -1, the speed there or at the check, and the metres above.
  time: number;
  speed: number;
  distance: number;
}
export const NO_SCORE: Score = { clean: false, hits: -1, value: -Infinity, time: -1, speed: 0, distance: -Infinity };

export function better(a: Score, b: Score): boolean {
  if (a.clean !== b.clean) return a.clean;
  if (a.hits !== b.hits) return a.hits > b.hits;
  if (a.value !== b.value) return a.value > b.value;
  return a.time >= 0 && (b.time < 0 || a.time < b.time);
}

interface Target { cps: number[]; finish: boolean; own: Box[]; all: Box[] }

const car = newBox();

export class Judge {
  readonly #targets: Target[];
  readonly #noGo: Box[];
  readonly #scoring: Scoring;
  readonly count: number;
  #hits = 0;
  #at = 0;
  // Speed and time of the last goal reached.
  #time = -1;
  #speed = 0;
  #pose = new Float64Array(POSE);
  #cp = 0;
  // Where each checkpoint and the finish were counted by the physics: tick, exact time, speed.
  #cpAt: Float64Array;
  #dirty = false;

  constructor(plan: Plan, gates: Gates) {
    this.#scoring = plan.scoring;
    this.#noGo = plan.noGo.filter((n) => n.on).map((n) => boxOf(n.box));
    this.#targets = plan.goals.filter((g) => g.on && g.ways.length).map((g) => {
      const t: Target = { cps: [], finish: false, own: [], all: [] };
      for (const w of g.ways) {
        if (w.kind === 'cp') {
          t.cps.push(w.n);
          t.all.push(...(gates.cps[w.n] ?? []));
        } else if (w.kind === 'finish') {
          t.finish = true;
          t.all.push(...gates.finish);
        } else {
          const b = boxOf(w.box);
          t.own.push(b);
          t.all.push(b);
        }
      }
      return t;
    });
    this.count = this.#targets.length;
    this.#cpAt = new Float64Array((gates.cps.length + 1) * 3).fill(-1);
    this.#gates = gates;
  }
  readonly #gates: Gates;

  reset(pose: Float64Array) {
    this.#hits = this.#at = this.#cp = 0;
    this.#time = -1;
    this.#speed = 0;
    this.#dirty = false;
    this.#cpAt.fill(-1);
    this.#pose.set(pose);
  }
  copy(o: Judge) {
    this.#hits = o.#hits;
    this.#at = o.#at;
    this.#cp = o.#cp;
    this.#time = o.#time;
    this.#speed = o.#speed;
    this.#dirty = o.#dirty;
    this.#pose.set(o.#pose);
    this.#cpAt.set(o.#cpAt);
  }
  get hits() {
    return this.#hits;
  }

  // The state after tick `tick`. live: no-go boxes count (not before the search window). True: nothing after this can
  // change the score.
  step(tick: number, pose: Float64Array, cp: number, finished: boolean, live: boolean): boolean {
    const was = this.#pose, F = this.#cpAt, last = F.length - 3;
    const mark = (i: number, boxes: Box[]) => {
      const f = firstTouch(was, pose, boxes);
      F[i] = tick;
      F[i + 1] = tick - 1 + f;
      F[i + 2] = was[7] + (pose[7] - was[7]) * f;
    };
    while (this.#cp < cp && this.#cp * 3 < last) {
      mark(this.#cp * 3, this.#gates.cps[this.#cp] ?? []);
      this.#cp++;
    }
    if (finished && F[last] < 0) mark(last, this.#gates.finish);
    carBox(pose[0], pose[1], pose[2], pose[3], pose[4], pose[5], pose[6], car);
    if (live) for (const b of this.#noGo) if (overlap(car, b)) {
      this.#dirty = true;
      break;
    }
    while (!this.#dirty && this.#hits < this.count) {
      const t = this.#targets[this.#hits];
      let at = Infinity, v = 0;
      const take = (time: number, speed: number) => {
        if (time < at) {
          at = time;
          v = speed;
        }
      };
      // One the physics counted before the goal ahead of it was reached was passed out of order.
      for (const n of t.cps) if (F[n * 3] >= this.#at && F[n * 3] >= 0) take(F[n * 3 + 1], F[n * 3 + 2]);
      if (t.finish && F[last] >= this.#at && F[last] >= 0) take(F[last + 1], F[last + 2]);
      for (const b of t.own) if (overlap(car, b)) {
        ONE[0] = b;
        const f = firstTouch(was, pose, ONE);
        take(tick - 1 + f, was[7] + (pose[7] - was[7]) * f);
      }
      if (at === Infinity) break;
      this.#hits++;
      this.#at = tick;
      this.#time = at > this.#time ? at : this.#time;
      this.#speed = v;
    }
    was.set(pose);
    return this.#dirty || (this.#hits === this.count && this.count > 0 && (this.#scoring.when === 'arrival' || this.#scoring.alpha === 0));
  }

  // Metres from the car to the next goal.
  missing(): number {
    if (this.#hits >= this.count) return 0;
    const p = this.#pose;
    carBox(p[0], p[1], p[2], p[3], p[4], p[5], p[6], car);
    let d = Infinity;
    for (const b of this.#targets[this.#hits].all) {
      const g = gap(car, b);
      if (g < d) d = g;
    }
    return d === Infinity ? 1e6 : d;
  }

  // worth: km/h a spare millisecond counts at.
  score(check: number, worth: number): Score {
    const s = this.#scoring, all = this.#hits === this.count && this.count > 0;
    let v = all && s.when === 'arrival' ? this.#speed : this.#pose[7];
    if (s.speed === 'raw' && v < 0) v = -v;
    const distance = all ? ((check - this.#time) / 1000) * (worth / 3.6) : this.count ? -this.missing() : 0;
    return { clean: !this.#dirty, hits: this.#hits, value: (1 - s.alpha) * distance + s.alpha * v, time: this.#hits ? this.#time : -1, speed: v, distance };
  }
}
const ONE: Box[] = [newBox()];

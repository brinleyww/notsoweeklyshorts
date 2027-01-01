// The way along the track the driver is measured against: points a fixed distance apart, each with the time a car there
// has used (from the run it was taken from, or a guess).
import { COLS, FLAGS, FINISHED, X, Y, Z } from '../core/columns.ts';

export const GAP = 1.5;
export interface Route { n: number; at: Float32Array; time: Float32Array }

// Points along positions given by `get` (null: nothing there), one after the other. A jump of more than `leap` metres
// between two (a reset) starts again from where it lands, so the road between is not measured twice.
export function routeOf(count: number, get: (i: number, out: Float64Array) => number): Route {
  const at: number[] = [], time: number[] = [], p = new Float64Array(3);
  let x = 0, y = 0, z = 0, had = false, left = 0;
  for (let i = 0; i < count; i++) {
    const t = get(i, p);
    if (!had) {
      at.push(p[0], p[1], p[2]);
      time.push(t);
      had = true;
      [x, y, z] = p;
      left = GAP;
      continue;
    }
    let dx = p[0] - x, dy = p[1] - y, dz = p[2] - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    while (d >= left) {
      const f = left / d;
      x += dx * f; y += dy * f; z += dz * f;
      at.push(x, y, z);
      time.push(t);
      dx = p[0] - x; dy = p[1] - y; dz = p[2] - z;
      d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      left = GAP;
    }
    left -= d;
    x = p[0]; y = p[1]; z = p[2];
  }
  return { n: time.length, at: Float32Array.from(at), time: Float32Array.from(time) };
}

// From a driven run's states: a reset cuts out what was driven since the place it goes back to.
export function routeOfRun(s: Float32Array, ticks: number): Route {
  let end = ticks;
  for (let t = 0; t < ticks; t++) if (s[t * COLS + FLAGS] & FINISHED) {
    end = t + 1;
    break;
  }
  const keep: number[] = [];
  for (let t = 0; t < end; t++) {
    if (keep.length) {
      const a = keep[keep.length - 1] * COLS, b = t * COLS, d = Math.hypot(s[a + X] - s[b + X], s[a + Y] - s[b + Y], s[a + Z] - s[b + Z]);
      if (d > 3) {
        while (keep.length > 1) {
          const c = keep[keep.length - 1] * COLS;
          if (Math.hypot(s[c + X] - s[b + X], s[c + Y] - s[b + Y], s[c + Z] - s[b + Z]) < 3) break;
          keep.pop();
        }
      }
    }
    keep.push(t);
  }
  return routeOf(keep.length, (i, out) => {
    const o = keep[i] * COLS;
    out[0] = s[o + X];
    out[1] = s[o + Y];
    out[2] = s[o + Z];
    return i;
  });
}

// Where a car is along the route. It only looks near where it last was, so a way that crosses itself is no trouble.
export class Along {
  readonly route: Route;
  i = 0;
  // Metres along, time there, and squared metres off it.
  s = 0;
  time = 0;
  off2 = 0;
  constructor(route: Route) {
    this.route = route;
  }
  // near: point to look around first (a car that starts part of the way in).
  find(x: number, y: number, z: number, back = 6, on = 40) {
    const { at, n, time } = this.route, a = Math.max(0, this.i - back), b = Math.min(n - 1, this.i + on);
    let best = Infinity, bi = this.i;
    for (let k = a; k <= b; k++) {
      const dx = at[k * 3] - x, dy = at[k * 3 + 1] - y, dz = at[k * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz;
      if (d < best) {
        best = d;
        bi = k;
      }
    }
    this.i = bi;
    this.off2 = best;
    // How far on from that point, along the way ahead.
    const c = Math.min(n - 1, bi + 1), p = Math.max(0, c - 1);
    let tx = at[c * 3] - at[p * 3], ty = at[c * 3 + 1] - at[p * 3 + 1], tz = at[c * 3 + 2] - at[p * 3 + 2];
    const l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
    tx /= l; ty /= l; tz /= l;
    let f = (x - at[bi * 3]) * tx + (y - at[bi * 3 + 1]) * ty + (z - at[bi * 3 + 2]) * tz;
    f = Math.max(-GAP, Math.min(GAP, f)) / GAP;
    this.s = (bi + f) * GAP;
    const q = f >= 0 ? Math.min(n - 1, bi + 1) : Math.max(0, bi - 1);
    this.time = time[bi] + (time[q] - time[bi]) * (f < 0 ? -f : f);
  }
}

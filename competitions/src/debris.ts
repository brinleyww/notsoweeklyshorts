// Things the owner's /troll drops from the sky (mod/nsws_troll.js): ducks, potatoes, trophies, cones and beach balls.
// They bounce off the track and off cars, and never touch a car's own simulation: a hit only flings the thing.
// Each page drops its own. Cheap by design: at most MAX of them, one instanced mesh per kind, spheres against
// the ray caster the bots use (one or two rays each a frame), none at all for one lying still.
import { PartMeshes, TrackRays, type PlacedPart } from './bots/worker/rays.ts';
import { site, type Quat, type TrackData, type Vec3 } from './game.ts';

export type Kind = 'ducks' | 'potato' | 'record' | 'cones' | 'balls';
const MAX = 48;
const RAIN_MS = 7000;
const EVERY_MS = 170;
const LIFE_S = 14;
const SHRINK_S = 0.6;
const GRAVITY = 22;
const MAX_SPEED = 55;
const FALL_S = 1.5;
const FAR = 160;
const GROUPS = 5;
// Half the car, about its middle.
const HX = 1.05, HY = 0.55, HZ = 2.1, CAR_UP = 0.25;

// size: the radius it collides with. bounce: how much speed a landing keeps.
const KINDS: Record<Kind, { size: number; bounce: number; build: (s: Shape) => void }> = {
  ducks: {
    size: 0.5,
    bounce: 0.5,
    build: (s) => {
      s.ball([0, -0.08, 0], [0.4, 0.33, 0.5], 0xffd21f);
      s.ball([0, 0.33, 0.24], [0.25, 0.25, 0.25], 0xffd21f);
      s.ball([0, 0.28, 0.5], [0.14, 0.05, 0.14], 0xff7a1a);
      s.ball([0, 0.08, -0.48], [0.14, 0.14, 0.16], 0xffd21f);
      s.ball([0.13, 0.4, 0.43], [0.045, 0.045, 0.045], 0x111111);
      s.ball([-0.13, 0.4, 0.43], [0.045, 0.045, 0.045], 0x111111);
    },
  },
  potato: { size: 0.38, bounce: 0.25, build: (s) => (s.ball([0, 0, 0], [0.3, 0.27, 0.44], 0xa9783f), s.ball([0.1, 0.06, 0.16], [0.24, 0.25, 0.24], 0xb5854a)) },
  record: {
    size: 0.5,
    bounce: 0.35,
    build: (s) => {
      s.lathe([[0, -0.5], [0.27, -0.5], [0.27, -0.38], [0.07, -0.3], [0.07, -0.08], [0.28, 0.1], [0.36, 0.5], [0.3, 0.5], [0.2, 0.14], [0, 0.08]], 0xf2b632);
      s.ball([0.4, 0.26, 0], [0.09, 0.16, 0.05], 0xf2b632);
      s.ball([-0.4, 0.26, 0], [0.09, 0.16, 0.05], 0xf2b632);
    },
  },
  cones: {
    size: 0.45,
    bounce: 0.4,
    build: (s) => {
      s.lathe([[0, -0.45], [0.42, -0.45], [0.42, -0.37], [0.29, -0.37], [0.21, -0.1]], 0xff5a14);
      s.lathe([[0.21, -0.1], [0.14, 0.14]], 0xf5f5f5);
      s.lathe([[0.14, 0.14], [0.05, 0.5], [0, 0.5]], 0xff5a14);
    },
  },
  balls: { size: 0.6, bounce: 0.78, build: (s) => s.ball([0, 0, 0], [0.6, 0.6, 0.6], 0xffffff, 12, [0xf03e3e, 0xffffff, 0x2f7df6, 0xffffff, 0xffd21f, 0xffffff]) },
};
export const isKind = (id: string): id is Kind => Object.hasOwn(KINDS, id);

// Triangles with a colour per corner, for one instanced mesh a kind.
class Shape {
  pos: number[] = [];
  color: number[] = [];
  // profile: [radius, height] from the bottom up, turned round the vertical axis. stripes colours it by slice.
  lathe(profile: [number, number][], color: number, slices = 8, stripes?: number[], at = [0, 0, 0], scale = [1, 1, 1]) {
    const point = (r: number, y: number, i: number) => {
      const a = (i / slices) * Math.PI * 2;
      return [at[0] + Math.sin(a) * r * scale[0], at[1] + y * scale[1], at[2] + Math.cos(a) * r * scale[2]];
    };
    for (let p = 0; p + 1 < profile.length; p++)
      for (let i = 0; i < slices; i++) {
        const [r0, y0] = profile[p], [r1, y1] = profile[p + 1];
        const a = point(r0, y0, i), b = point(r0, y0, i + 1), c = point(r1, y1, i + 1), d = point(r1, y1, i);
        const hex = stripes ? stripes[Math.floor((i / slices) * stripes.length)] : color;
        if (r0 > 0) this.#tri(a, b, c, hex);
        if (r1 > 0) this.#tri(a, c, d, hex);
      }
  }
  ball(at: number[], half: number[], color: number, slices = 8, stripes?: number[]) {
    const rings = 6;
    const profile = Array.from({ length: rings + 1 }, (_, i): [number, number] => [i % rings ? Math.sin((i / rings) * Math.PI) : 0, -Math.cos((i / rings) * Math.PI)]);
    this.lathe(profile, color, slices, stripes, at, half);
  }
  #tri(a: number[], b: number[], c: number[], hex: number) {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.color.push(((hex >> 16) / 255) ** 2.2, (((hex >> 8) & 255) / 255) ** 2.2, ((hex & 255) / 255) ** 2.2);
  }
}

export interface DebrisCar {
  u: number;
  car: { getCarState(): { position: Vec3; quaternion: Quat } };
}
interface Thing {
  kind: Kind;
  p: Vec3;
  v: Vec3;
  q: Quat;
  // Spin, radians a second about each axis.
  w: Vec3;
  age: number;
  asleep: boolean;
  still: number;
}
interface Rain {
  u: number;
  kind: Kind;
  until: number;
  next: number;
}
interface Mover {
  p: Vec3;
  q: Quat;
  v: Vec3;
}
// The few three.js parts used (window.__nswsTHREE, the game's own build).
type Three = any;

const rand = (n: number) => (Math.random() * 2 - 1) * n;

export class Debris {
  #things: Thing[] = [];
  #rains: Rain[] = [];
  #movers = new Map<number, Mover>();
  #meshes = new Map<Kind, Three>();
  #scene: Three = null;
  #track: TrackData | null = null;
  // The track's shape in groups, built a group a frame so a rain never stalls the race; things fall once all are in.
  #groups: TrackRays[] = [];
  #todo: (() => TrackRays)[] = [];
  #m = new Float32Array(3);
  #n = new Float32Array(3);
  // For the console: the longest frame of the last build and a smoothed frame after it, in ms.
  buildMs = 0;
  frameMs = 0;

  constructor(private physics: () => unknown) {}

  // The first build on a page takes ten times as long as the next (the browser hasn't compiled it yet), which would be
  // a stutter in a race. So it runs once on made-up pieces while a cup loads.
  static #warm = false;
  static warm() {
    if (Debris.#warm) return;
    Debris.#warm = true;
    const out = new Float32Array(3);
    for (let round = 0; round < 6; round++) {
      const vertices = new Float32Array(400 * 9).map(() => rand(2.5));
      const placed = Array.from({ length: 60 }, (_, i): PlacedPart => ({ id: 1, x: i % 8, y: 0, z: i >> 3, rot: i % 4, axis: 0 }));
      const rays = new TrackRays(new PartMeshes([{ id: 1, vertices }]), placed, null);
      for (let i = 0; i < 100; i++) rays.cast(20 + rand(20), 10, 20 + rand(20), 0, -1, 0, 20, out);
    }
  }

  get busy() {
    return this.#rains.length > 0 || this.#things.length > 0;
  }
  get count() {
    return this.#things.length;
  }

  rain(kind: Kind, racers: number[]) {
    const now = performance.now();
    this.#rains = this.#rains.filter((r) => r.kind !== kind || !racers.includes(r.u));
    for (const u of racers) this.#rains.push({ u, kind, until: now + RAIN_MS, next: now });
  }

  // The rain over these racers ends, and what already fell goes away.
  stop(racers: number[]) {
    this.#rains = this.#rains.filter((r) => !racers.includes(r.u));
    if (!this.#rains.length) for (const t of this.#things) t.age = Math.max(t.age, LIFE_S - SHRINK_S);
  }

  clear() {
    this.#rains = [];
    this.#things = [];
    this.#movers.clear();
    for (const mesh of this.#meshes.values()) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose?.();
    }
    this.#meshes.clear();
    this.#scene = null;
    this.#track = null;
    this.#groups = [];
    this.#todo = [];
  }

  // me: this page's own car, which most of the rain is for. dt in seconds.
  frame(scene: unknown, track: TrackData, cars: DebrisCar[], me: number | null, dt: number) {
    if (!this.busy) {
      if (this.#scene) this.clear();
      return;
    }
    const T: Three = site.__nswsTHREE;
    if (!T || !scene) return;
    // Another track or race: whatever was falling belonged to the last one.
    if ((this.#scene && this.#scene !== scene) || (this.#track && this.#track !== track)) return this.clear();
    const t0 = performance.now();
    this.#scene = scene;
    if (this.#track !== track) this.#load(track);
    else if (this.#todo.length) this.#groups.push(this.#todo.pop()!());
    if (this.#todo.length || !this.#groups.length) {
      this.buildMs = Math.max(this.buildMs, performance.now() - t0);
      // The rain waits for the track, so it still lasts as long.
      for (const r of this.#rains) r.until = performance.now() + RAIN_MS;
      return;
    }
    const step = Math.min(dt, 0.04);
    this.#move(cars, dt);
    this.#spawn(t0, me);
    if (step > 0) for (const t of this.#things) this.#step(t, step);
    this.#things = this.#things.filter((t) => t.age < LIFE_S && t.p.y > -50);
    this.#draw(T);
    this.frameMs += (performance.now() - t0 - this.frameMs) * 0.05;
  }

  // Lists the track's pieces by kind and plans the groups. Only the kinds it uses are built.
  #load(track: TrackData) {
    this.buildMs = 0;
    this.#track = track;
    const byKind = new Map<number, PlacedPart[]>();
    (track as unknown as { forEachPart(cb: (x: number, y: number, z: number, id: number, rot: number, axis: number) => void): void }).forEachPart((x, y, z, id, rot, axis) => {
      const list = byKind.get(id);
      if (list) list.push({ id, x, y, z, rot, axis });
      else byKind.set(id, [{ id, x, y, z, rot, axis }]);
    });
    const init = this.physics() as { trackParts?: { id: number; vertices: Float32Array }[] } | null;
    const kinds = (init?.trackParts ?? []).filter((p) => byKind.has(p.id)).map((part) => ({ part, cost: part.vertices.length / 9 + byKind.get(part.id)!.length }));
    kinds.sort((a, b) => b.cost - a.cost);
    const groups = Array.from({ length: Math.max(1, Math.min(GROUPS, kinds.length)) }, () => ({ parts: [] as { id: number; vertices: Float32Array }[], cost: 0 }));
    for (const { part, cost } of kinds) {
      const least = groups.reduce((a, b) => (b.cost < a.cost ? b : a));
      least.parts.push(part);
      least.cost += cost;
    }
    this.#groups = [];
    this.#todo = groups.map(({ parts }) => () => new TrackRays(new PartMeshes(parts), parts.flatMap((p) => byKind.get(p.id)!), null));
  }

  // The nearest hit in any group, its normal in out.
  #cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, out: Float32Array) {
    let best = Infinity;
    for (const g of this.#groups) {
      const t = g.cast(ox, oy, oz, dx, dy, dz, Math.min(maxT, best), this.#m);
      if (t < best) {
        best = t;
        out.set(this.#m);
      }
    }
    return best;
  }

  #move(cars: DebrisCar[], dt: number) {
    const here = new Set<number>();
    for (const { u, car } of cars) {
      const { position: p, quaternion: q } = car.getCarState();
      here.add(u);
      const m = this.#movers.get(u);
      if (!m) {
        this.#movers.set(u, { p: { x: p.x, y: p.y, z: p.z }, q, v: { x: 0, y: 0, z: 0 } });
        continue;
      }
      m.q = q;
      if (dt <= 0) continue;
      const vx = (p.x - m.p.x) / dt, vy = (p.y - m.p.y) / dt, vz = (p.z - m.p.z) / dt;
      // A respawn is a jump, not a speed. Smoothed: the car's state doesn't come exactly once a frame.
      const jump = Math.hypot(vx, vy, vz) > 250;
      const k = jump ? 1 : 0.35;
      m.v.x += ((jump ? 0 : vx) - m.v.x) * k;
      m.v.y += ((jump ? 0 : vy) - m.v.y) * k;
      m.v.z += ((jump ? 0 : vz) - m.v.z) * k;
      m.p.x = p.x;
      m.p.y = p.y;
      m.p.z = p.z;
    }
    for (const u of this.#movers.keys()) if (!here.has(u)) this.#movers.delete(u);
  }

  #spawn(now: number, me: number | null) {
    this.#rains = this.#rains.filter((r) => now < r.until);
    const own = me != null ? this.#movers.get(me) : undefined;
    for (const r of this.#rains) {
      if (now < r.next) continue;
      // The more racers it rains on, the less each gets: MAX is shared.
      r.next = now + EVERY_MS * Math.max(1, this.#rains.length / 2);
      const m = this.#movers.get(r.u);
      if (!m || (own && r.u !== me && Math.hypot(m.p.x - own.p.x, m.p.y - own.p.y, m.p.z - own.p.z) > FAR)) continue;
      // It lands around where the car will be by then, in front more than behind.
      const x = m.p.x + m.v.x * FALL_S + rand(9), z = m.p.z + m.v.z * FALL_S + rand(9);
      const from = m.p.y + Math.max(0, m.v.y * 0.5) + 1.5;
      const height = 18 + Math.random() * 8;
      // Under a roof it starts just below it.
      const roof = this.#cast(x, from, z, 0, 1, 0, height, this.#n);
      const y = from + (roof <= height ? Math.max(0, roof - 0.8) : height);
      if (this.#things.length >= MAX) this.#things.shift();
      this.#things.push({ kind: r.kind, p: { x, y, z }, v: { x: m.v.x * 0.1 + rand(2), y: -4, z: m.v.z * 0.1 + rand(2) }, q: { x: 0, y: Math.sin(x), z: 0, w: Math.cos(x) }, w: { x: rand(5), y: rand(5), z: rand(5) }, age: 0, asleep: false, still: 0 });
    }
  }

  #step(t: Thing, dt: number) {
    t.age += dt;
    this.#hitCars(t);
    if (t.asleep) return;
    const { p, v, w } = t;
    const { size, bounce } = KINDS[t.kind];
    const n = this.#n;
    v.y -= GRAVITY * dt;
    let speed = Math.hypot(v.x, v.y, v.z);
    if (speed > MAX_SPEED) {
      const k = MAX_SPEED / speed;
      v.x *= k; v.y *= k; v.z *= k;
      speed = MAX_SPEED;
    }
    // Along the way it moves, so nothing fast goes through a wall or the road.
    let hit = false;
    if (speed > 1e-4) {
      const d = speed * dt, ux = v.x / speed, uy = v.y / speed, uz = v.z / speed;
      const at = this.#cast(p.x, p.y, p.z, ux, uy, uz, d + size, n);
      const go = at <= d + size ? Math.max(0, at - size) : d;
      p.x += ux * go; p.y += uy * go; p.z += uz * go;
      if (at <= d + size) {
        hit = true;
        this.#bounce(t, n, bounce);
      }
    }
    // Rolling: the road under it.
    const under = this.#cast(p.x, p.y, p.z, 0, -1, 0, size + 0.05, n);
    if (under <= size + 0.05) {
      if (under < size) p.y += size - under;
      if (!hit) this.#bounce(t, n, bounce);
      hit = true;
    }
    if (hit) {
      const drag = Math.max(0, 1 - 1.4 * dt);
      v.x *= drag; v.z *= drag;
      w.x *= drag; w.y *= drag; w.z *= drag;
    }
    t.still = hit && Math.hypot(v.x, v.y, v.z) < 0.7 ? t.still + dt : 0;
    if (t.still > 0.4) {
      t.asleep = true;
      v.x = v.y = v.z = w.x = w.y = w.z = 0;
      return;
    }
    // The turn, q += w q dt / 2.
    const q = t.q, h = dt / 2;
    const x = q.x + h * (w.x * q.w + w.y * q.z - w.z * q.y), y = q.y + h * (w.y * q.w + w.z * q.x - w.x * q.z);
    const z = q.z + h * (w.z * q.w + w.x * q.y - w.y * q.x), W = q.w - h * (w.x * q.x + w.y * q.y + w.z * q.z);
    const l = Math.hypot(x, y, z, W) || 1;
    q.x = x / l; q.y = y / l; q.z = z / l; q.w = W / l;
  }

  #bounce(t: Thing, n: ArrayLike<number>, bounce: number) {
    const v = t.v, into = v.x * n[0] + v.y * n[1] + v.z * n[2];
    if (into >= 0) return;
    const k = (into < -1.5 ? 1 + bounce : 1) * into;
    v.x -= k * n[0]; v.y -= k * n[1]; v.z -= k * n[2];
    if (into < -1.5) {
      v.x *= 0.85; v.z *= 0.85;
    }
    // It rolls the way it goes.
    const r = KINDS[t.kind].size;
    t.w.x += ((n[1] * v.z - n[2] * v.y) / r - t.w.x) * 0.5;
    t.w.y += ((n[2] * v.x - n[0] * v.z) / r - t.w.y) * 0.5;
    t.w.z += ((n[0] * v.y - n[1] * v.x) / r - t.w.z) * 0.5;
  }

  // A ball against each car's box. The car is never told.
  #hitCars(t: Thing) {
    const size = KINDS[t.kind].size;
    for (const m of this.#movers.values()) {
      const rx = t.p.x - m.p.x, ry = t.p.y - m.p.y, rz = t.p.z - m.p.z;
      if (rx * rx + ry * ry + rz * rz > 10) continue;
      const { x: a, y: b, z: c, w: d } = m.q;
      // The car's own axes in the world: side, up, ahead.
      const sx = 1 - 2 * (b * b + c * c), sy = 2 * (a * b + c * d), sz = 2 * (a * c - b * d);
      const ux = 2 * (a * b - c * d), uy = 1 - 2 * (a * a + c * c), uz = 2 * (b * c + a * d);
      const fx = 2 * (a * c + b * d), fy = 2 * (b * c - a * d), fz = 1 - 2 * (a * a + b * b);
      const lx = rx * sx + ry * sy + rz * sz, ly = rx * ux + ry * uy + rz * uz - CAR_UP, lz = rx * fx + ry * fy + rz * fz;
      const cx = Math.max(-HX, Math.min(HX, lx)), cy = Math.max(-HY, Math.min(HY, ly)), cz = Math.max(-HZ, Math.min(HZ, lz));
      let nx = lx - cx, ny = ly - cy, nz = lz - cz;
      let far = Math.hypot(nx, ny, nz);
      if (far >= size) continue;
      if (far < 1e-4) {
        // Its middle is inside the car: out over the top.
        nx = 0; ny = 1; nz = 0;
        far = ly - HY;
      } else {
        nx /= far; ny /= far; nz /= far;
      }
      const wx = sx * nx + ux * ny + fx * nz, wy = sy * nx + uy * ny + fy * nz, wz = sz * nx + uz * ny + fz * nz;
      const out = size - far;
      t.p.x += wx * out; t.p.y += wy * out; t.p.z += wz * out;
      const into = (t.v.x - m.v.x) * wx + (t.v.y - m.v.y) * wy + (t.v.z - m.v.z) * wz;
      if (into < 0) {
        const k = -1.6 * into;
        t.v.x += wx * k; t.v.y += wy * k; t.v.z += wz * k;
        // A little lift and scatter, so a hit sends it flying instead of along the road.
        if (k > 3) {
          const lift = Math.min(10, k * 0.3);
          t.v.x += rand(lift * 0.4); t.v.y += lift; t.v.z += rand(lift * 0.4);
          t.w.x = rand(k * 0.6); t.w.y = rand(k * 0.6); t.w.z = rand(k * 0.6);
        }
      }
      t.asleep = false;
      t.still = 0;
    }
  }

  #mesh(T: Three, kind: Kind) {
    let mesh = this.#meshes.get(kind);
    if (mesh) return mesh;
    const shape = new Shape();
    KINDS[kind].build(shape);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(shape.pos), 3));
    geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(shape.color), 3));
    geometry.computeVertexNormals();
    mesh = new T.InstancedMesh(geometry, new T.MeshLambertMaterial({ vertexColors: true }), MAX);
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.#meshes.set(kind, mesh);
    this.#scene.add(mesh);
    return mesh;
  }

  #draw(T: Three) {
    for (const mesh of this.#meshes.values()) mesh.count = 0;
    for (const t of this.#things) {
      const mesh = this.#mesh(T, t.kind);
      const s = Math.min(1, (LIFE_S - t.age) / SHRINK_S);
      const { x, y, z, w } = t.q, m = mesh.instanceMatrix.array, i = mesh.count++ * 16;
      m[i] = (1 - 2 * (y * y + z * z)) * s; m[i + 1] = 2 * (x * y + z * w) * s; m[i + 2] = 2 * (x * z - y * w) * s; m[i + 3] = 0;
      m[i + 4] = 2 * (x * y - z * w) * s; m[i + 5] = (1 - 2 * (x * x + z * z)) * s; m[i + 6] = 2 * (y * z + x * w) * s; m[i + 7] = 0;
      m[i + 8] = 2 * (x * z + y * w) * s; m[i + 9] = 2 * (y * z - x * w) * s; m[i + 10] = (1 - 2 * (x * x + y * y)) * s; m[i + 11] = 0;
      m[i + 12] = t.p.x; m[i + 13] = t.p.y; m[i + 14] = t.p.z; m[i + 15] = 1;
    }
    for (const mesh of this.#meshes.values()) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

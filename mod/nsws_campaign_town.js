// The holiday campaign's town: a night diorama in plain WebGL2. All of it is generated here, there are no asset files.
// Units are about a metre. +x is right, +y up, +z towards the default camera. The ground is near y = 0.
(function () {
    "use strict";
    const GOAL = 2027;
    const TAU = Math.PI * 2;
    const ICE = -1.2; // y of the frozen river
    const MAP = [-130, -106, 260, 204]; // x, z, width, depth covered by the light and shade maps
    const TOWER = [0, -12]; // the clock tower
    const MOON = norm([-0.5, 0.62, -0.62]); // where moonlight comes from. The moon in the sky hangs lower, to be in view
    const BONES = 48, IDLE_BURSTS = 14, BURSTS = 48, PER = 120; // the show may have more fireworks in the air
    // Light groups: 0-7 landmarks, then these. 16-23 are the markers over dark landmarks.
    const G_CLOCK = 8, G_TRAIN = 9, G_BALLOON = 10, G_FINAL = 11, G_CARS = 12, G_NONE = 15, G_MARK = 16;
    const B_WHEEL = 1, B_GONDOLA = 2, B_TRAIN = 14, B_CAR = 20, B_SKI = 24, B_PARCEL = 25, B_BALLOON = 32, B_HOUR = 37, B_MIN = 38, B_STAR = 39, B_TOY = 40;

    // Windows left out of the 2,027: a snow bank or a landmark is in front of them from everywhere, or they lie deep behind the town. Found by
    // looking at all of them; the numbers (base 36) are the order in which build() makes them, so they are void once buildings change.
    const POOR = new Set("1g 20 23 24 2p 2v 2w 2y 31 32 34 35 37 38 39 3a 3b 3c 47 48 4b 4c 4d 4e 4i 4j 4k 4r 4s 4u 4x 4y 4z 50 51 52 53 58 59 5a 5b 5c 5d 6c 6g 6h 6i 6j 6k 6l 6m 6n 6o 6p 6q 6r 7t 97 9y 9z a1 a2 af ai aj ak al am an ao ap aq ar ax bn bo c1 c5 c7 c8 cv cw cy cz d0 d1 d2 d3 d4 d5 d6 d7 d8 d9 da e2 eg el em en et f6 fk fl fm fo fp g6 g7 g8 g9 gb gn go gy h0 h1 h2 hd he hf ku kv ky l6 o8 o9 oa ob oc od oe of og oh oi oj ok ol om on oo op oq or os pe qn rh vb vc vd ve vf vg vh vj vk vm vp w2 w3 w4 w6 w7 wt wu wv ww wx wy wz x0 x1 x2 x3 x4 x5 x6 z0 z4 z6 z7 z9 zc 15d 15e 174 177 1ev 1ew 1ga 1gb 1gc 1gd 1ge 1iy 1j1 1j2 1j3 1j4 1j6 1j7 1j8 1j9 1ja 1je 1jf 1ji 1jk 1jl 1jq 1jr 1ju 1jx 1lj 1m4 1mm 1mn 1mo 1mp 1mq 1oc 1od 1p6 1p7 1p8 1p9 1pa".split(" ").map((s) => parseInt(s, 36)));

    // p: ground position. top: height the label sits at. hit: [y, radius] spheres for clicks. cam: distance, yaw, pitch, look height
    const LAND = [
        { p: [-86, -34], top: 50, hit: [[8, 8, 0, 15], [-14, 24, 0, 19]], cam: [100, -0.34, 0.24, 29], col: 0x9fe8ff },
        { p: [46, 18], top: 33, hit: [[0, 6, 0, 11], [-9, 20, 0, 11]], cam: [66, -0.12, 0.2, 13], col: 0xff9a3c },
        { p: [-44, 0], top: 43, hit: [[0, 9, 0, 14], [0, 25, 0, 12]], cam: [80, 0.12, 0.22, 17], col: 0xffd36b },
        { p: [79, 8], top: 40, hit: [[0, 20, 0, 18]], cam: [60, -0.22, 0.3, 17], col: 0xff6a7a },
        { p: [-36, -50], top: 42, hit: [[0, 16, 0, 15], [0, 32, 0, 11]], cam: [74, 0.25, 0.27, 20], col: 0xa8ecff },
        { p: [38, -52], top: 97, hit: [[0, 24, 0, 13], [0, 46, 0, 13], [0, 70, 0, 16]], cam: [114, -0.3, 0.06, 53], col: 0x8fb4ff },
        { p: [-68, 22], top: 17, hit: [[-8, 6, 0, 15], [16, 8, 0, 13]], cam: [54, 0.02, 0.28, 6], col: 0xffc861 },
        { p: [75, -44], top: 68, hit: [[0, 16, 0, 15], [0, 44, 0, 15]], cam: [108, -0.3, 0.38, 35], col: 0xff5fae },
    ];

    function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
    const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
    const mix = (a, b, t) => a + (b - a) * t;
    const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
    const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
    const rgb = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
    function seeded(s) {
        return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    }
    const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
    function noise(x, y) {
        const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
        return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
    }

    // 4x4 column-major matrices
    const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    function mul(a, b) {
        const o = new Array(16);
        for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[r + 4] * b[c * 4 + 1] + a[r + 8] * b[c * 4 + 2] + a[r + 12] * b[c * 4 + 3];
        return o;
    }
    const move = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
    const size = (s) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
    const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
    const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
    const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
    const point = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
    const basis = (x, y, z, p) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1];
    function lookAt(eye, at) {
        const z = norm(sub(eye, at)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
        return { x, y, z, m: [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]), -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]), -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1] };
    }

    // What rays are stopped by: the triangles of the still town, listed per square of ground.
    function solids(mesh, things) {
        const F = new Float32Array(mesh.data().buffer), n = mesh.n / 3, C = 2.5, X = -165, Z = -145, NX = 132, NZ = 104; // wider than MAP: woods stand outside it, and cameras between them
        const first = new Uint32Array(NX * NZ + 1), top = new Float32Array(NX * NZ).fill(-1e9), span = new Int16Array(n * 4);
        for (let t = 0; t < n; t++) {
            const i = t * 18, x0 = Math.min(F[i], F[i + 6], F[i + 12]), x1 = Math.max(F[i], F[i + 6], F[i + 12]), y0 = Math.min(F[i + 1], F[i + 7], F[i + 13]), y1 = Math.max(F[i + 1], F[i + 7], F[i + 13]), z0 = Math.min(F[i + 2], F[i + 8], F[i + 14]), z1 = Math.max(F[i + 2], F[i + 8], F[i + 14]);
            // bulbs and other crumbs hide nothing
            if (x1 - x0 + y1 - y0 + z1 - z0 < 1.3 || x1 < X || z1 < Z || x0 >= X + NX * C || z0 >= Z + NZ * C) { span[t * 4 + 1] = -1; continue; }
            const a = Math.max(0, (x0 - X) / C | 0), b = Math.min(NX - 1, (x1 - X) / C | 0), c = Math.max(0, (z0 - Z) / C | 0), d = Math.min(NZ - 1, (z1 - Z) / C | 0);
            span[t * 4] = a; span[t * 4 + 1] = b; span[t * 4 + 2] = c; span[t * 4 + 3] = d;
            for (let q = c; q <= d; q++) for (let p = a; p <= b; p++) { const k = q * NX + p; first[k + 1]++; if (y1 > top[k]) top[k] = y1; }
        }
        for (let k = 0; k < NX * NZ; k++) first[k + 1] += first[k];
        const list = new Uint32Array(first[NX * NZ]), fill = first.slice();
        for (let t = 0; t < n; t++) for (let q = span[t * 4 + 2]; q <= span[t * 4 + 3]; q++) for (let p = span[t * 4]; p <= span[t * 4 + 1]; p++) list[fill[q * NX + p]++] = t * 18;
        const owner = new Int16Array(n).fill(-1); things.forEach((o, i) => owner.fill(i, o.v0 / 3, o.v1 / 3));
        // Metres from (ox, oy, oz) to the first thing on the way to a point, or Infinity. any: the first thing found will do.
        // gone: a flag for each of the things that is to be looked through. cast.hit is the thing found, -1 for the ground and what else can't be taken away.
        return function cast(ox, oy, oz, px, py, pz, any, gone) {
            let dx = px - ox, dy = py - oy, dz = pz - oz; const len = Math.hypot(dx, dy, dz) || 1; dx /= len; dy /= len; dz /= len;
            const ix = 1 / (Math.abs(dx) < 1e-9 ? 1e-9 : dx), iz = 1 / (Math.abs(dz) < 1e-9 ? 1e-9 : dz);
            const ax = (X - ox) * ix, bx = (X + NX * C - ox) * ix, az = (Z - oz) * iz, bz = (Z + NZ * C - oz) * iz;
            let t = Math.max(0, Math.min(ax, bx), Math.min(az, bz)) + 1e-4; const end = Math.min(len, Math.max(ax, bx), Math.max(az, bz)); if (t >= end) return Infinity;
            let i = clamp((ox + dx * t - X) / C | 0, 0, NX - 1), j = clamp((oz + dz * t - Z) / C | 0, 0, NZ - 1), best = Infinity;
            const si = ix > 0 ? 1 : -1, sj = iz > 0 ? 1 : -1, stepX = C * Math.abs(ix), stepZ = C * Math.abs(iz);
            let nx = (X + (i + (si > 0)) * C - ox) * ix, nz = (Z + (j + (sj > 0)) * C - oz) * iz;
            while (t < end) {
                const out = Math.min(nx, nz, end), k = j * NX + i;
                if (Math.min(oy + dy * t, oy + dy * out) <= top[k]) for (let q = first[k]; q < first[k + 1]; q++) {
                    const v = list[q], x0 = F[v], y0 = F[v + 1], z0 = F[v + 2], e1x = F[v + 6] - x0, e1y = F[v + 7] - y0, e1z = F[v + 8] - z0, e2x = F[v + 12] - x0, e2y = F[v + 13] - y0, e2z = F[v + 14] - z0;
                    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, det = e1x * hx + e1y * hy + e1z * hz; if (det > -1e-9 && det < 1e-9) continue;
                    const f = 1 / det, sx = ox - x0, sy = oy - y0, sz = oz - z0, u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue;
                    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, w = f * (dx * qx + dy * qy + dz * qz); if (w < 0 || u + w > 1) continue;
                    const h = f * (e2x * qx + e2y * qy + e2z * qz); if (h > 1e-3 && h < best && h < len) { const o = owner[v / 18]; if (gone && o >= 0 && gone[o]) continue; cast.hit = o; if (any) return h; best = h; }
                }
                if (best <= out) return best;
                t = out; if (nx < nz) { i += si; nx += stepX; if (i < 0 || i >= NX) break; } else { j += sj; nz += stepZ; if (j < 0 || j >= NZ) break; }
            }
            return best;
        };
    }

    // ---- ground ----
    const RIVER = [[34, -150, 5], [28, -92, 5], [22, -60, 5], [16, -36, 5.5], [17, -12, 6.5], [19, 10, 8], [14, 30, 17]];
    // Metres to the river or lake shore, negative on the ice.
    function river(x, z) {
        let best = (Math.hypot((x - 4) / 52, (z - 66) / 35) - 1) * 35;
        for (let i = 0; i + 1 < RIVER.length; i++) {
            const a = RIVER[i], b = RIVER[i + 1], dx = b[0] - a[0], dz = b[1] - a[1];
            const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz));
            best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - mix(a[2], b[2], t));
        }
        return best + (noise(x * 0.13, z * 0.13) - 0.5) * 3.5;
    }
    function terrain(x, z) {
        const r = river(x, z), out = Math.hypot(x / 126, (z + 4) / (z < -4 ? 66 : 112)) - 1;
        let h = smooth(0, 0.8, out) * (z < 0 ? 24 : 12) + smooth(0, 0.3, out) * (noise(x * 0.055, z * 0.055) * 15 - 3);
        h = h * smooth(3, 40, r) + (noise(x * 0.05 + 9, z * 0.05) - 0.4) * 1.5;
        h += 9 * smooth(23, 11, Math.hypot(x + 36, (z + 50) * 1.1));
        return mix(-3, h, smooth(-2.6, 2.4, r));
    }
    const GX = -200, GZ = -140, GS = 1.25, GW = 321, GD = 193;
    const heights = new Float32Array(GW * GD);
    function ground(x, z) {
        x = clamp((x - GX) / GS, 0, GW - 1.001); z = clamp((z - GZ) / GS, 0, GD - 1.001);
        const i = x | 0, j = z | 0, u = x - i, v = z - j, k = j * GW + i;
        return mix(mix(heights[k], heights[k + 1], u), mix(heights[k + GW], heights[k + GW + 1], u), v);
    }

    // ---- the model ----
    // Vertices are 24 bytes: position, normal + height over the ground, colour + glow, light group + blink mode + phase + bone.
    function Mesh() {
        let cap = 1 << 16, buf = new ArrayBuffer(cap * 24), f = new Float32Array(buf), b = new Uint8Array(buf), s = new Int8Array(buf);
        const me = {
            n: 0,
            put(p, nx, ny, nz, h, c, e, P) {
                if (me.n === cap) { cap *= 2; const old = b; buf = new ArrayBuffer(cap * 24); f = new Float32Array(buf); b = new Uint8Array(buf); s = new Int8Array(buf); b.set(old); }
                const i = me.n++ * 24;
                f[i / 4] = p[0]; f[i / 4 + 1] = p[1]; f[i / 4 + 2] = p[2];
                s[i + 12] = nx * 127; s[i + 13] = ny * 127; s[i + 14] = nz * 127; b[i + 15] = clamp(h * 4, 0, 255);
                b[i + 16] = c >> 16; b[i + 17] = c >> 8; b[i + 18] = c; b[i + 19] = clamp(e) * 255;
                b[i + 20] = P.g; b[i + 21] = P.mode; b[i + 22] = P.ph * 255; b[i + 23] = P.bone;
            },
            data: () => new Uint8Array(buf, 0, me.n * 24),
        };
        return me;
    }

    let model = null; // built once, kept for lost contexts
    let making = null; // half built, see warm()
    // Builds the model a part at a time until `until` (performance.now()). True once it is whole.
    function build(low, until) {
        if (model && model.low === low) return true;
        if (!making || making.low !== low) making = { low, steps: parts(low) };
        for (;;) {
            const s = making.steps.next();
            if (s.done) {
                model = s.value;
                making = null;
                return true;
            }
            if (performance.now() >= until) return false;
        }
    }
    function* parts(low) {
        for (let j = 0; j < GD; j++) { if (!(j & 1)) yield; for (let i = 0; i < GW; i++) heights[j * GW + i] = terrain(GX + i * GS, GZ + j * GS); }
        const R = seeded(13), pick = (a) => a[R() * a.length | 0], span = (a, b) => a + R() * (b - a);
        const still = Mesh(), moving = Mesh(), far = Mesh(), ice = Mesh();
        const lights = [], panes = [];
        let own = null;
        // What can step aside when it hides a window from the camera: its triangles, lights and windows.
        const things = [];
        function thing(o, fn) { own = Object.assign(o, { id: things.length, v0: still.n, l0: lights.length, wins: [] }); things.push(own); fn(); own.v1 = still.n; own.l1 = lights.length; own = null; }
        let M = IDENT, P = { g: G_NONE, mode: 0, ph: 0, bone: 0 }, into = still;

        const pen = (o, fn) => { const old = P; P = Object.assign({}, P, o); fn(); P = old; };
        const at = (m, fn) => { const old = M; M = mul(M, m); fn(); M = old; };
        const put = (x, y, z, yaw, fn) => at(yaw ? mul(move(x, y, z), rotY(yaw)) : move(x, y, z), fn);
        // Parts that move are modelled round their own origin and placed by their bone.
        const bone = (n, fn) => { const m = M, i = into; M = IDENT; into = moving; pen({ bone: n }, fn); M = m; into = i; };

        function tri(a, b, c, col, e = 0) {
            const A = point(M, a), B = point(M, b), C = point(M, c), n = norm(cross(sub(B, A), sub(C, A)));
            for (const p of [A, B, C]) into.put(p, n[0], n[1], n[2], P.bone ? 6 : p[1] - ground(p[0], p[2]), col, e, P);
        }
        const quad = (a, b, c, d, col, e) => { tri(a, b, c, col, e); tri(a, c, d, col, e); };
        // corners: 0-3 round the bottom, 4-7 the same above
        function hexa(p, col, e, top = col) {
            quad(p[4], p[7], p[6], p[5], top, e);
            for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(p[i], p[i + 4], p[j + 4], p[j], col, e); }
            quad(p[0], p[1], p[2], p[3], col, e);
        }
        function box(x, y, z, w, h, d, col, e, top) {
            w /= 2; d /= 2;
            hexa([[x - w, y, z - d], [x + w, y, z - d], [x + w, y, z + d], [x - w, y, z + d], [x - w, y + h, z - d], [x + w, y + h, z - d], [x + w, y + h, z + d], [x - w, y + h, z + d]], col, e, top);
        }
        const SNOW = 0xe9f0ff, SHADE = 0xc3d2f0;
        const snow = (x, y, z, w, d, t = 0.5, o = 0.25) => box(x, y, z, w + o * 2, t, d + o * 2, SHADE, 0, SNOW);
        function beam(a, b, w, col, e, h = w) {
            const t = norm(sub(b, a)), s = norm(Math.abs(t[1]) > 0.98 ? cross(t, [0, 0, 1]) : cross(t, [0, 1, 0])), u = cross(s, t), q = [];
            for (const p of [a, b]) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) q.push(mad(mad(p, s, i * w / 2), u, j * h / 2));
            hexa(q, col, e);
        }
        // A round shape from [radius, height] pairs. col can be a list, one per band.
        function lathe(x, y, z, prof, seg, col, o = {}) {
            const ring = prof.map(([r, h], k) => Array.from({ length: seg }, (_, i) => {
                const a = (i + (o.turn || 0) + (o.twist || 0) * k) / seg * TAU, j = o.rough ? 1 + (R() - 0.5) * o.rough : 1;
                return [x + Math.cos(a) * r * j, y + h * (o.rough ? 1 + (R() - 0.5) * o.rough * 0.5 : 1), z + Math.sin(a) * r * j];
            }));
            prof.forEach(([r], k) => r < 0.01 && ring[k].fill(ring[k][0])); // one tip, not one a side
            for (let k = 0; k + 1 < prof.length; k++) for (let i = 0; i < seg; i++) {
                const j = (i + 1) % seg, a = ring[k][i], b = ring[k][j], c = ring[k + 1][j], d = ring[k + 1][i];
                let q = Array.isArray(col) ? col[k % col.length] : col;
                if (Array.isArray(q)) q = q[i % q.length];
                const e = Array.isArray(o.e) ? o.e[k % o.e.length] : o.e;
                if (prof[k + 1][0] > 0.01) tri(a, d, c, q, e);
                if (prof[k][0] > 0.01) tri(a, c, b, q, e);
            }
        }
        const rock = (x, z, s, col = pick([0x6f7a90, 0x7c879d, 0x646e85])) => lathe(x, ground(x, z) - s * 0.3, z, [[s * 0.9, 0], [s * 1.05, s * 0.5], [s * 0.7, s * 1.05], [0, s * 1.25]], 6, [col, col, SNOW], { rough: 0.35, turn: R() * 6 });

        // size is the glow's width, spill how far its light reaches over the ground
        function light(x, y, z, size, col, power, spill = 0, spillPower = 1, extra) {
            const p = P.bone ? [x, y, z] : point(M, [x, y, z]), c = rgb(col);
            lights.push([p[0], p[1], p[2], size, c[0] * c[0], c[1] * c[1], c[2] * c[2], power, extra ? extra.g : P.g, P.mode, P.ph, P.bone, extra ? extra.k : -1, spill, spillPower, 0]);
        }
        function bulb(x, y, z, col, s = 0.4, glow = 5, spill = 0) {
            box(x, y - s / 2, z, s, s, s, col, 0.7);
            light(x, y, z, s * glow, col, 0.42, spill, 0.5);
        }
        function nearest(x, z) {
            let g = 0, best = 1e9;
            LAND.forEach((l, i) => { const d = Math.hypot(l.p[0] - x, l.p[1] - z); if (d < best) { best = d; g = i; } });
            return g;
        }
        function strand(a, b, n, sag, cols, s = 0.34) {
            let last = a;
            for (let i = 1; i <= n; i++) {
                const t = i / n, p = mix3(a, b, t); p[1] -= Math.sin(t * Math.PI) * sag;
                beam(last, p, 0.09, 0x1c2438);
                if (i < n) pen({ mode: 1, ph: R() }, () => bulb(p[0], p[1] - 0.2, p[2], cols[i % cols.length], s, 5));
                last = p;
            }
        }
        function pane(x, y, z, yaw, w, h, style) {
            const p = point(M, [x, y, z]), n = point(M, [x + Math.sin(yaw), y, z + Math.cos(yaw)]), nx = n[0] - p[0], nz = n[2] - p[2];
            if (nz < -0.3) return; // faces away from every camera
            panes.push({ id: panes.length, p, nx, nz, w, h, style, own, c: style ? pick([0xffc878, 0xffd592, 0xffbd66, 0xffe6bd, 0xb9d2ff]) : pick([0xffb95e, 0xffc873, 0xffab4d]) });
        }
        const busy = []; // [x, z, radius] nothing else may stand on
        const claim = (x, z, r, h) => busy.push([x, z, r, h || 0]); // h: hides what is behind it up to this height
        const free = (x, z, r) => river(x, z) > r + 1 && busy.every((b) => Math.hypot(b[0] - x, b[1] - z) > b[2] + r) && road.every((q) => Math.hypot(q.p[0] - x, q.p[2] - z) > r + 4.4);

        yield;
        // ---- ground, mountains, ice ----
        {
            const xs = [], zs = [], step = low ? 5 : 3.4;
            for (let x = -198; x <= 198; x += Math.abs(x) < 118 ? step : step * 2.2) xs.push(x);
            for (let z = -138; z <= 98; z += z > -84 ? step : step * 1.8) zs.push(z);
            const at2 = (i, j) => {
                const x = xs[i] + (hash(i, j) - 0.5) * step * 0.7, z = zs[j] + (hash(i + 99, j) - 0.5) * step * 0.7;
                return [x, ground(x, z), z];
            };
            pen({}, () => {
                for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
                    const a = at2(i, j), b = at2(i + 1, j), c = at2(i + 1, j + 1), d = at2(i, j + 1);
                    for (const t of (i + j & 1) ? [[a, d, c], [a, c, b]] : [[a, d, b], [b, d, c]]) {
                        if (Math.max(t[0][1], t[1][1], t[2][1]) < ICE - 0.1) continue; // left open: the ice and its reflection show here
                        const steep = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])))[1];
                        tri(t[0], t[1], t[2], steep < 0.72 ? 0x707c96 : [0xe4ecff, 0xdde7fb, 0xe9f0ff][hash(i, j) * 3 | 0]); // no R() here: low must give the same town
                    }
                }
                // the front edge slopes into the lake, which goes on under the camera
                for (let i = 0, j = zs.length - 1; i + 1 < xs.length; i++) {
                    const a = at2(i, j), b = at2(i + 1, j), c = [b[0], ICE - 0.6, 105 + 9 * noise(b[0] * 0.07, 3)], d = [a[0], ICE - 0.6, 105 + 9 * noise(a[0] * 0.07, 3)];
                    if (Math.max(a[1], b[1]) > ICE - 0.1) quad(a, d, c, b, 0xdde7fb);
                }
                into = ice;
                for (let x = -204; x < 204; x += 8) for (let z = -138; z < 230; z += 8) {
                    if (z < 94 && (x < -60 || x > 67)) continue;
                    if (z < 94 && Math.min(river(x, z), river(x + 8, z), river(x, z + 8), river(x + 8, z + 8), river(x + 4, z + 4)) > 3) continue;
                    quad([x, ICE, z], [x, ICE, z + 8], [x + 8, ICE, z + 8], [x + 8, ICE, z], 0xffffff);
                }
                into = far;
                const S = 17, W = 56, D = 15, peak = (i, j) => {
                    const x = (i - W / 2) * S + (hash(i, j + 50) - 0.5) * 11, z = -128 - j * S + (hash(i + 7, j) - 0.5) * 11;
                    const n = noise(x * 0.012 + 3, z * 0.012), m = noise(x * 0.035, z * 0.035 + 7);
                    return [x, smooth(0, 7, j) * (18 + 52 * Math.pow(n, 1.4) + 26 * m) * (0.75 + 0.35 * Math.min(1, Math.abs(x - 30) / 190)) + (1 - smooth(0, 3, j)) * 6, z];
                };
                for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) {
                    const a = peak(i, j), b = peak(i + 1, j), c = peak(i + 1, j - 1), d = peak(i, j - 1);
                    for (const t of (i + j & 1) ? [[a, d, c], [a, c, b]] : [[a, d, b], [b, d, c]]) {
                        const y = (t[0][1] + t[1][1] + t[2][1]) / 3, n = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])))[1];
                        tri(t[0], t[1], t[2], y > 34 - n * 14 + hash(i, j) * 10 ? 0xe4ecff : n > 0.75 ? 0xb9c8e6 : 0x4a587a);
                    }
                }
                into = still;
            });
        }

        yield;
        // ---- race road: a closed lap past every landmark, with one loop ----
        const road = [];
        {
            const W = [[-104, 10], [-98, 34], [-76, 41], [-54, 38], [-38, 26], [-20, 19], [-4, 11, 1], [8, 9, 4], [19, 8, 6], [30, 5, 4], [42, 3, 1], [58, 9], [64, 24], [76, 31], [96, 32], [108, 18], [107, -4], [98, -22], [80, -28], [60, -31, 2], [46, -33, 6], [30, -33, 9], [12, -34, 10], [-8, -34, 9], [-26, -30, 6], [-46, -25, 2.5], [-60, -15], [-80, -13], [-98, -9]];
            const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
            const line = [];
            for (let i = 0; i < W.length; i++) {
                const q = [0, 1, 2, 3].map((k) => W[(i + k) % W.length]), n = Math.round(Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]) / 1.6);
                for (let k = 0; k < n; k++) {
                    const x = cr(q[0][0], q[1][0], q[2][0], q[3][0], k / n), z = cr(q[0][1], q[1][1], q[2][1], q[3][1], k / n);
                    line.push([x, Math.max(ground(x, z) + 0.45, cr(q[0][2] || 0, q[1][2] || 0, q[2][2] || 0, q[3][2] || 0, k / n)), z]);
                }
            }
            const N = line.length;
            for (let r = 0; r < 10; r++) { const y = line.map((p, i) => (line[(i + N - 1) % N][1] + p[1] * 2 + line[(i + 1) % N][1]) / 4); line.forEach((p, i) => { p[1] = Math.max(y[i], ground(p[0], p[2]) + 0.3); }); }
            let loop = -1, out = null; // out: how far to the side the loop comes down
            for (let i = 0; i < N; i++) {
                const back = (k) => { const q = line[(i + N - k) % N]; return out && i - k <= loop ? mad(q, out, 1) : q; };
                const p = line[i], t = norm(sub(line[(i + 1) % N], back(1))), s = norm(cross(t, [0, 1, 0])), u = cross(s, t);
                const t2 = norm(sub(line[(i + 5) % N], p)), t1 = norm(sub(p, back(5)));
                road.push({ p, t, s, u, bend: Math.abs(t1[0] * t2[2] - t1[2] * t2[0]) });
                if (loop < 0 && p[2] > 14 && p[0] > -23) {
                    loop = i;
                    const r = 6.2, n = 26, side = 8.2;
                    for (let k = 1; k <= n; k++) {
                        const a = k / n * TAU, w = side * smooth(0.14, 0.86, k / n);
                        const c = mad(mad(mad(p, t, Math.sin(a) * r), [0, 1, 0], (1 - Math.cos(a)) * r), s, w);
                        const tt = mad([t[0] * Math.cos(a), Math.sin(a), t[2] * Math.cos(a)], [0, 0, 0], 0);
                        road.push({ p: c, t: tt, s, u: cross(s, tt), bend: 1, loop: true });
                    }
                    // The rest of the lap eases back from the sideways step the loop makes.
                    out = mad([0, 0, 0], s, side);
                    for (let k = 1; k < 26; k++) { const q = line[(i + k) % N], f = side * (1 - smooth(0, 1, k / 25)); q[0] += s[0] * f; q[2] += s[2] * f; }
                }
            }
            const L = road.length, H = 3.1, DECK = 0x4c5c84;
            const bends = (k) => road.slice(Math.max(0, k - 4), k + 5).some((q) => q.bend > 0.16);
            let run = 0;
            for (let i = 0; i < L; i++) {
                const a = road[i], b = road[(i + 1) % L], c = (f, s, u) => mad(mad(f.p, f.s, s), f.u, u);
                a.d = run; run += Math.hypot(...sub(b.p, a.p));
                const kerb = bends(i) ? (i >> 1 & 1 ? 0xe5484d : 0xf4f6ff) : 0xd7e0f5;
                const across = (s0, s1, u, col, e) => quad(c(a, s0, u), c(a, s1, u), c(b, s1, u), c(b, s0, u), col, e);
                const start = i > 20 && i < 25;
                if (start) for (let k = 0; k < 8; k++) across(mix(-H, H, k / 8), mix(-H, H, (k + 1) / 8), 0, (k + i) & 1 ? 0xf4f6ff : 0x1a2136);
                else { across(-H, -0.14, 0, DECK); across(-0.14, 0.14, 0, i % 4 < 2 ? 0xe8eeff : DECK); across(0.14, H, 0, DECK); }
                for (const s of [-1, 1]) {
                    across(s * H, s * (H + 0.65), 0.22, kerb);
                    quad(c(a, s * H, 0), c(a, s * H, 0.22), c(b, s * H, 0.22), c(b, s * H, 0), kerb);
                    quad(c(a, s * (H + 0.65), 0.22), c(a, s * (H + 0.65), -0.9), c(b, s * (H + 0.65), -0.9), c(b, s * (H + 0.65), 0.22), i % 6 < 3 || a.loop ? 0x8fa2cc : 0x7688b4);
                }
                across(-H - 0.65, H + 0.65, -0.9, 0x55648c);
                if (i % 7 === 0 && !a.loop) {
                    const y = Math.max(ground(a.p[0], a.p[2]), -3);
                    if (a.p[1] - y > 2.2 && river(a.p[0], a.p[2]) > -3) put(a.p[0], 0, a.p[2], Math.atan2(-a.s[2], a.s[0]), () => { box(0, y - 1, 0, 2.2, a.p[1] - y, 1.6, 0x7f90b8); box(0, a.p[1] - 1.7, 0, 5.6, 0.86, 2.2, 0x92a3ca); });
                }
                if (i % 11 === 5 && !a.loop && Math.abs(a.p[0] - 19) > 14) {
                    const s = i % 22 === 5 ? 1 : -1, high = a.p[1] > 2.4, off = high ? 3.88 : 4.4, clear = (q) => road.every((o) => Math.hypot(o.p[0] - q[0], o.p[2] - q[2]) > 3.8), q = [mad(a.p, a.s, s * off), mad(a.p, a.s, -s * off)].find(clear) ?? mad(a.p, a.s, s * off), y = high ? a.p[1] - 0.8 : ground(q[0], q[2]) - 0.3;
                    thing({ x: q[0], z: q[2], tree: true }, () => pen({ g: nearest(q[0], q[2]) }, () => {
                        const top = a.p[1] + 4.6, e = mix3(q, a.p, 1.5 / off);
                        beam([q[0], y, q[2]], [q[0], top, q[2]], 0.26, 0x2c3858);
                        beam([q[0], top, q[2]], [e[0], top, e[2]], 0.22, 0x2c3858);
                        box(e[0], top - 0.45, e[2], 0.9, 0.36, 0.9, 0xffd9a0, 0.9);
                        light(e[0], top - 0.4, e[2], 3.4, 0xffd9a0, 0.5, 9.5, 0.62);
                    }));
                }
            }
            road.total = run;
        }
        LAND.forEach((l, i) => claim(l.p[0], l.p[1], [15, 12, 19.5, 15, 15, 12, 17, 12][i], [0, 16, 26, 0, 24, 70, 11, 20][i]));
        claim(-104, -36, 10); claim(-62, 50, 12); claim(-39, 38, 8); claim(-112, 22, 12); claim(71, -27, 9); claim(67, -14, 7); claim(62, -2, 4); claim(-80, 46, 7); claim(-66, -32, 9); claim(-54, 22, 9); claim(-88, 24, 8); claim(0, -12, 13, 50); claim(66, 41, 15); claim(52, 41, 6); claim(80, 41, 7); claim(-12, 18, 9); claim(-20, 24, 6);

        yield;
        // ---- clock tower ----
        pen({ g: G_CLOCK }, () => put(TOWER[0], 0, TOWER[1], 0, () => {
            const stone = 0x8b93b5, dark = 0x5d678c, trim = 0xc4cbe4;
            for (let i = 0; i < 3; i++) box(0, i * 0.7 - 0.4, 0, 21 - i * 2.4, 0.8, 21 - i * 2.4, 0x9aa4c4, 0, i === 2 ? 0xaab3d0 : SNOW);
            box(0, 1.6, 0, 12.5, 4, 12.5, dark); box(0, 5.6, 0, 11, 22, 11, stone);
            for (const x of [-1, 1]) for (const z of [-1, 1]) { box(x * 5.5, 1.6, z * 5.5, 2.2, 27, 2.2, trim); snow(x * 6.2, 5.6, z * 6.2, 2, 2, 0.4, 0.1); }
            box(0, 13, 0, 11.8, 0.7, 11.8, trim); box(0, 20, 0, 11.8, 0.7, 11.8, trim);
            box(0, 1.6, 6.1, 4.2, 6.2, 0.6, trim); box(0, 1.6, 6.3, 2.8, 5, 0.6, 0x2a2436);
            for (const y of [8.4, 14.4]) for (const x of [-2.6, 0, 2.6]) { box(x, y, 5.6, 1.3, 3.8, 0.3, 0x232b48); pen({ g: G_FINAL }, () => { box(x, y + 0.2, 5.75, 0.9, 3.3, 0.15, 0xffd08a, 0.8); light(x, y + 1.8, 6.4, 4.4, 0xffc478, 0.4); }); }
            box(0, 27.4, 0, 14.6, 1.1, 14.6, trim); box(0, 28.5, 0, 13.4, 14, 13.4, stone); box(0, 42.5, 0, 15, 1.1, 15, trim); snow(0, 43.6, 0, 15, 15, 0.45, 0.1);
            for (const x of [-1, 1]) for (const z of [-1, 1]) { box(x * 6.6, 43.6, z * 6.6, 1.6, 2.4, 1.6, trim); lathe(x * 6.6, 46, z * 6.6, [[1.3, 0], [0, 2.6]], 4, SNOW, { turn: 0.5 }); }
            lathe(0, 43.6, 0, [[8.6, 0], [5.6, 5.4], [3, 11], [0, 19]], 4, [0x37507e, SNOW, 0x37507e], { turn: 0.5 });
            for (const s of [-1, 1]) pen({ g: G_CLOCK }, () => { box(s * 2.6, 45.2, 6, 1.8, 2.6, 2, stone); lathe(s * 2.6, 47.8, 6, [[1.7, 0], [0, 1.8]], 4, SNOW, { turn: 0.5 }); });
            // Three faces: front and both sides
            for (const yaw of [0, Math.PI / 2, -Math.PI / 2]) put(0, 36.2, 0, yaw, () => {
                at(mul(move(0, 0, 6.7), rotX(Math.PI / 2)), () => {
                    lathe(0, 0, 0, [[6.4, 0], [6.4, 0.7], [5.5, 0.7]], 24, [dark, trim]);
                    lathe(0, 0, 0, [[5.5, 0.35], [0, 0.35]], 24, 0xfff0cf, { e: 0.3 });
                });
                for (let i = 0; i < 12; i++) at(rotZ(i * TAU / 12), () => box(0, i % 3 ? 4.4 : 3.8, 7.12, i % 3 ? 0.34 : 0.62, i % 3 ? 0.8 : 1.35, 0.12, 0x1b2340));
                if (!yaw) light(0, 0, 8.6, 23, 0xffd28a, 0.3);
            });
            light(0, 2, 13, 0.01, 0xffd9a0, 0, 24, 0.55);
            light(8, 2, 0, 0.01, 0xffd9a0, 0, 15, 0.3); light(-8, 2, 0, 0.01, 0xffd9a0, 0, 15, 0.3);
            box(0, 22.2, 6.6, 18.6, 5.6, 2, 0x25335f); box(0, 21.8, 6.6, 19.2, 0.5, 2.5, trim); box(0, 27.8, 6.6, 19.2, 0.5, 2.5, SNOW);
            light(0, 25, 8.4, 24, 0x8fb4ff, 0.05);
            beam([0, 61, 0], [0, 67, 0], 0.35, trim);
            pen({ g: G_FINAL, mode: 1, ph: 0.3 }, () => { lathe(0, 65, 0, [[0, -1.8], [1.5, -0.9], [1.5, 0.9], [0, 1.8]], 8, [0xffe9b0, 0xffd36b, 0xffe9b0], { e: 0.8 }); light(0, 65, 0, 15, 0xffe0a0, 0.8, 30, 0.6); });
            pen({ g: G_FINAL, mode: 2 }, () => {
                for (const x of [-6.7, 6.7]) for (let i = 0; i < 9; i++) { P.ph = i / 9; bulb(x, 4 + i * 2.6, 6.8, 0xffd98f, 0.5, 5); }
                for (let i = 0; i < 9; i++) { P.ph = i / 9; bulb(-7 + i * 1.75, 43.2, 7.8, 0xffd98f, 0.5, 5); }
            });
        }));
        for (const [b, len, w] of [[B_HOUR, 3.3, 0.75], [B_MIN, 4.9, 0.5]]) bone(b, () => { box(0, -0.9, 0, w, len + 0.9, 0.16, 0x141b36); });

        yield;
        // ---- landmarks ----
        // 0 ski jump. y of the ramp at x metres from the top
        const RAMP = 29, rampY = (x) => 8.5 + 34 * Math.pow(1 - x / RAMP, 1.75) + 1.1 * smooth(RAMP - 5, RAMP, x);
        pen({ g: 0 }, () => put(-104, ground(-100, -34), -34, 0, () => {
            const red = 0xd8434a, white = 0xeef3ff, N = 16;
            for (let i = 0; i < N; i++) {
                const x0 = i / N * RAMP, x1 = (i + 1) / N * RAMP, y0 = rampY(x0), y1 = rampY(x1), c = i & 1 ? red : white;
                quad([x0, y0, -3], [x0, y0, 3], [x1, y1, 3], [x1, y1, -3], i === N - 1 ? 0x1a2136 : 0xcfe2ff);
                for (const z of [-3, 3]) hexa([[x0, y0 - 1.6, z - 0.3], [x1, y1 - 1.6, z - 0.3], [x1, y1 - 1.6, z + 0.3], [x0, y0 - 1.6, z + 0.3], [x0, y0 + 1.1, z - 0.3], [x1, y1 + 1.1, z - 0.3], [x1, y1 + 1.1, z + 0.3], [x0, y0 + 1.1, z + 0.3]], c);
                pen({ mode: 2, ph: i / N }, () => { bulb((x0 + x1) / 2, (y0 + y1) / 2 + 1.4, 3.1, 0x6fd6ff, 0.7, 5.5, 4); bulb((x0 + x1) / 2, (y0 + y1) / 2 + 1.4, -3.1, 0x9fe8ff, 0.5, 4); });
            }
            for (let k = 0; k < 6; k++) box(RAMP - 1, rampY(RAMP - 1) + 0.05, -2.5 + k, 1.8, 0.12, 1, k & 1 ? 0x1a2136 : 0xffffff);
            for (const [x, w] of [[-2.5, 5], [11, 2.6], [21, 2]]) {
                const top = x < 0 ? 43 : rampY(x) - 1.4, legs = [[-w / 2, -2.6], [w / 2, -2.6], [w / 2, 2.6], [-w / 2, 2.6]];
                legs.forEach((l) => beam([x + l[0], -2, l[1]], [x + l[0], top, l[1]], 0.6, 0x93a2c6));
                for (let y = 0; y < top - 4; y += 5) for (const z of [-2.6, 2.6]) { const f = (y / 5 & 1) ? 1 : -1; beam([x - w / 2 * f, y, z], [x + w / 2 * f, y + 5, z], 0.32, 0x7888b0); }
            }
            box(-3, 42, 0, 9, 1, 9, 0x7888b0); box(-3, 43, 0, 7.4, 4.6, 7.4, red); box(-3, 44.2, 0, 7.6, 1.7, 7.6, 0xbfe9ff, 0.5); box(-3, 47.6, 0, 8.6, 0.6, 8.6, white); snow(-3, 48.2, 0, 8.6, 8.6, 0.6, 0.1);
            beam([-5, 48, 0], [-5, 54, 0], 0.22, white); quad([-5, 54, 0], [-5, 51.4, 0], [-1.2, 52.2, 0], [-1.2, 54, 0], red, 0.1);
            light(-3, 45, 4, 15, 0xbfe9ff, 0.4, 0); light(12, 1, 6, 0.01, 0x9fd8ff, 0, 22, 0.8);
            // landing slope
            const s0 = 34, s1 = 50; let last = null;
            for (let i = 0; i <= 5; i++) { const t = i / 5, q = [mix(s0, s1, t), 8 * (1 - t) * (1 - t) + 0.1]; if (last) { quad([last[0], last[1], -4], [last[0], last[1], 4], [q[0], q[1], 4], [q[0], q[1], -4], i & 1 ? SNOW : 0xb8d4ff); quad([last[0], -3, 4], [q[0], -3, 4], [q[0], q[1], 4], [last[0], last[1], 4], 0x8fa2cc); quad([last[0], -3, -4], [last[0], last[1], -4], [q[0], q[1], -4], [q[0], -3, -4], 0x8fa2cc); } last = q; }
            quad([s0, -3, -4], [s0, -3, 4], [s0, 8.1, 4], [s0, 8.1, -4], 0x7888b0);
            for (let i = 0; i < 6; i++) bulb(s0 + 1 + i * 2.8, 8 * Math.pow(1 - i / 5.6, 2) + 0.6, 4.2, i & 1 ? 0xff7a7f : 0x9fe8ff, 0.5, 5, 5);
        }));
        // toy: the bone of its body, which a player's own car can replace (setCar). The lights stay.
        function car(col, headlights = true, toy = 0) {
            const own = P; if (toy) P = Object.assign({}, P, { bone: toy });
            box(0, 0.35, 0, 1.7, 0.55, 3.8, col); box(0, 0.9, -0.3, 1.35, 0.5, 1.7, 0x1c2438); box(0, 1.35, -0.4, 1.2, 0.14, 1.3, col);
            box(0, 1.05, -1.8, 1.9, 0.14, 0.5, 0xf4f6ff);
            for (const x of [-0.95, 0.95]) for (const z of [-1.2, 1.2]) box(x, 0, z, 0.45, 0.85, 0.9, 0x10141f);
            if (headlights) for (const x of [-0.55, 0.55]) { box(x, 0.5, 1.9, 0.4, 0.25, 0.12, 0xfff3d0, 1); box(x, 0.55, -1.92, 0.4, 0.2, 0.1, 0xff3030, 0.9); }
            P = own;
            if (!headlights) return;
            for (const x of [-0.3, 0.3]) light(x, 0.65, -2.1, 1.6, 0xff3030, 0.5);
            light(0, 0.5, 2.1, 2.8, 0xfff0cc, 0.7, 5, 0.5); light(0, 0.3, 6.5, 0.01, 0xfff0cc, 0, 6.5, 0.8);
        }
        pen({ g: 0 }, () => bone(B_SKI, () => { car(0xffc93c, false); light(0, 0.7, 2.2, 5, 0xfff0cc, 0.9, 5, 0.6); }));

        yield;
        // 1 the pipe cannon
        const AIM = { p: [48, 7.6, 18], a: 0.62 }; // radians off straight up, to the left
        pen({ g: 1 }, () => put(AIM.p[0], 0, AIM.p[2], 0, () => {
            const steel = 0x6f86b8, steel2 = 0x5a6fa0, orange = 0xf08a32;
            at(mul(move(0, AIM.p[1], 0), rotZ(AIM.a)), () => {
                lathe(0, 0, 0, [[0, -5], [3.6, -4.4], [5, -2], [5, 1.5], [4.3, 2.4], [4.1, 20.5], [5.4, 22], [5.4, 24.4], [3.9, 24.4], [3.7, 17]], 12, [steel2, steel2, steel, orange, steel, orange, orange, 0x3a4a72, 0x131a30]);
                for (const y of [6.5, 11.5, 16.5]) lathe(0, y, 0, [[4.2, 0], [4.9, 0.15], [4.9, 1.15], [4.2, 1.3]], 12, orange);
                for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * TAU, x = Math.cos(a) * 5.3, z = Math.sin(a) * 5.3; lathe(x, -0.5, z, [[0.95, 0], [0.95, 17]], 6, i & 1 ? 0x8ea4d4 : steel); lathe(x, 17, z, [[1.15, 0], [1.15, 0.8], [0, 1.5]], 6, orange); }
                for (let k = 0; k < 4; k++) pen({ mode: 2, ph: k / 4 }, () => { const y = [7.1, 12.1, 17.1, 23.2][k], r = k === 3 ? 5.6 : 5.1; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; if (Math.sin(a) > -0.4) bulb(Math.cos(a) * r, y, Math.sin(a) * r, k === 3 ? 0xffd36b : 0xff9a3c, 0.55, 5); } });
                light(0, 24.5, 0, 15, 0xff9a3c, 0.6);
            });
            for (const z of [-5.6, 5.6]) at(mul(move(1, 4.8, z), rotX(Math.PI / 2)), () => {
                lathe(0, -0.6, 0, [[5.4, 0], [5.4, 1.2]], 14, 0x7a4b2c); lathe(0, 0.6, 0, [[5.4, 0], [4.3, 0]], 14, orange); lathe(0, -0.6, 0, [[4.3, 0], [5.4, 0]], 14, orange); lathe(0, -0.8, 0, [[1.2, 0], [1.2, 1.6], [0, 1.7]], 8, orange);
                for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI; beam([Math.cos(a) * 4.6, 0, Math.sin(a) * 4.6], [-Math.cos(a) * 4.6, 0, -Math.sin(a) * 4.6], 0.6, 0x8d5a36); }
            });
            box(0.5, -1, 0, 13, 2.2, 15, 0x55648c); snow(0.5, 1.2, 0, 13, 15, 0.4, 0.05); box(2, 1.4, 0, 8, 4, 7.6, 0x45537c);
            // feed pipe
            beam([5.8, 3.4, 2], [8.5, 3.4, 2], 2.2, steel); beam([8.5, 4.5, 2], [8.5, -1, 2], 2.4, steel); box(6.6, 2.1, 2, 0.8, 2.6, 2.8, orange); box(8.5, 4.4, 2, 2.9, 0.7, 2.9, orange);
            light(-2, 1, 8, 0.01, 0xff9a3c, 0, 21, 0.9);
            for (let i = 0; i < 5; i++) bulb(-5.6 + i * 3.05, 1.9, 7.6, 0xff9a3c, 0.5, 5, 5);
        }));

        yield;
        // 2 the tree
        pen({ g: 2 }, () => put(-44, ground(-44, 0) - 0.4, 0, 0, () => {
            const tiers = [[13, 4, 9], [11.2, 9.5, 8.2], [9.2, 15, 7.4], [7.2, 20, 6.8], [5.2, 24.8, 6], [3.2, 29, 5.6]], cols = [0xff4d4d, 0xffd34d, 0x4dc3ff, 0x6bff8e, 0xff7be0, 0xfff1c9];
            lathe(0, 0, 0, [[2.2, 0], [1.9, 6]], 7, 0x6a4327);
            tiers.forEach(([r, y, h], k) => {
                lathe(0, y, 0, [[r * 0.5, 0.9], [r, 0], [r * 0.93, 0.9], [r * 0.36, h]], 12, [0x123e30, SNOW, [0x1f7350, 0x1a6547]], { turn: k * 0.5 });
                const n = 22 - k * 3;
                for (let i = 0; i < n; i++) { const a = (i + k * 0.4) / n * TAU; if (Math.sin(a) < -0.55) continue; pen({ mode: 1, ph: hash(i, k) }, () => { const t = 0.12 + 0.55 * hash(i + 5, k), q = mix(r * 0.95, r * 0.36, t) + 0.15; bulb(Math.cos(a) * q, y + 0.9 + (h - 0.9) * t, Math.sin(a) * q, cols[(i * 5 + k) % 6], 0.72, 5); }); }
                pen({ mode: 1, ph: k / 6 }, () => { for (let i = 0; i < 12; i++) { const a = (i + k * 0.5) / 12 * TAU; if (Math.sin(a) > -0.5) bulb(Math.cos(a) * (r + 0.1), y + 0.3, Math.sin(a) * (r + 0.1), 0xffc45e, 0.5, 5); } });
            });
            light(0, 36.5, 0, 19, 0xffd36b, 0.85); light(0, 1, 0, 0.01, 0xffb65e, 0, 27, 1.1); light(0, 12, 12, 26, 0xffc070, 0.1);
            for (let i = 0; i < 11; i++) {
                const a = 0.1 + i / 10 * 2.9, r = span(9.5, 12), s = span(1.4, 2.5), c = [0xd8434a, 0x3f86d8, 0xe0b03c, 0x4aa86a, 0xb65ad0][i % 5];
                put(Math.cos(a) * r, 0, Math.sin(a) * r, R(), () => { box(0, 0, 0, s, s * 0.8, s, c); box(0, 0, 0, s * 1.03, s * 0.82, s * 0.22, 0xfff4d6); box(0, 0, 0, s * 0.22, s * 0.82, s * 1.03, 0xfff4d6); });
            }
        }));
        pen({ g: 2 }, () => bone(B_STAR, () => {
            for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { const a = i / 5 * TAU + Math.PI / 2, b = s * TAU / 10, o = [Math.cos(a) * 3.6, Math.sin(a) * 3.6, 0], q = [Math.cos(a + b) * 1.5, Math.sin(a + b) * 1.5, 0]; for (const z of [-0.8, 0.8]) tri(o, q, [0, 0, z], s * z > 0 ? 0xffd84d : 0xffc02e, 0.75); }
        }));

        yield;
        // 3 the wheel, red half and blue half
        const HUB = [79, 21, 8], RW = 15.5, RED = 0xff4a52, BLUE = 0x4a8cff;
        pen({ g: 3 }, () => {
            bone(B_WHEEL, () => {
                const seg = 24;
                for (let i = 0; i < seg; i++) {
                    const a = i / seg * TAU, b = (i + 1) / seg * TAU, red = i < seg / 2, c = red ? 0xd8434a : 0x3f6fd8, q = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z];
                    for (const z of [-1.5, 1.5]) { beam(q(a, RW, z), q(b, RW, z), 0.55, c); beam(q(a, RW * 0.72, z), q(b, RW * 0.72, z), 0.3, c); if (i % 2 === 0) beam(q(a, 1.5, z), q(a, RW, z), 0.34, 0xc4d0ee); }
                    beam(q(a, RW, -1.5), q(a, RW, 1.5), 0.3, 0xc4d0ee);
                    for (const f of [0, 0.5]) { const t = mix(a, b, f), k = red ? RED : BLUE; pen({ mode: 2, ph: i % 6 / 6 + f / 6 }, () => bulb(Math.cos(t) * (RW + 0.1), Math.sin(t) * (RW + 0.1), 1.9, k, 0.6, 5)); }
                    if (i % 2 === 0) for (const r of [4.5, 7.5, 10.8]) pen({ mode: 2, ph: 1 - r / 15 }, () => bulb(Math.cos(a) * r, Math.sin(a) * r, 1.8, red ? RED : BLUE, 0.5, 5));
                }
                at(rotX(Math.PI / 2), () => lathe(0, -2.4, 0, [[0, 0], [2, 0], [2, 4.8], [0, 4.8]], 10, 0xe8eeff));
                light(0, 0, 3, 13, 0xffc0e8, 0.16);
            });
            for (let i = 0; i < 12; i++) bone(B_GONDOLA + i, () => { const red = i < 6, c = red ? 0xe0525a : 0x4f80e6; beam([0, 0, -1.5], [0, 0, 1.5], 0.25, 0xc4d0ee); box(0, -3.1, 0, 2.5, 1.3, 2.3, c); box(0, -1.8, 0, 2.2, 1.1, 2, 0xffe2b0, 0.6); box(0, -0.8, 0, 2.7, 0.35, 2.5, SNOW); light(0, -1.4, 1.4, 4.2, red ? 0xff9a80 : 0x9ac0ff, 0.42); });
            put(HUB[0], 0, HUB[2], 0, () => {
                for (const z of [-3.4, 3.4]) for (const x of [-8.5, 8.5]) beam([x, -1, z * 1.5], [0, HUB[1], z], 0.9, 0xb9c6e6);
                for (const z of [-3.4, 3.4]) beam([-4.6, 9.7, z * 1.25], [4.6, 9.7, z * 1.25], 0.6, 0xb9c6e6);
                box(0, -1, 0, 23, 2, 13, 0x55648c); snow(0, 1, 0, 23, 13, 0.35, 0.05); box(-8.5, 1, 7.2, 4, 3.4, 3, 0xe0b03c); box(-8.5, 2.4, 8.75, 2.8, 1.2, 0.15, 0xffe2b0, 0.8); snow(-8.5, 4.4, 7.2, 4, 3, 0.6, 0.35);
                light(-5, 1, 8, 0.01, RED, 0, 19, 1); light(6, 1, 8, 0.01, BLUE, 0, 19, 1.2); light(-8.5, 3, 9.4, 4, 0xffd9a0, 0.5);
            });
        });

        yield;
        // 4 the ice castle, on its hill
        pen({ g: 4, mode: 3 }, () => put(-36, ground(-36, -50) - 0.6, -50, 0, () => {
            const pale = 0xb8e4fa, deep = 0x7fbfe8, white = 0xe6f7ff;
            const spire = (x, z, r, wall, roof, seg = 6) => {
                P.ph = hash(x * 7 | 0, z * 7 | 0);
                lathe(x, -3, z, [[r * 1.1, 0], [r, wall + 3], [r * 1.35, wall + 3.6], [r * 1.25, wall + 4.6], [0, wall + roof + 3]], seg, [[pale, deep], white, white, [0x9ad8f6, white, 0x86c6ee]], { turn: 0.25, e: [0.055, 0.12, 0.12, 0.1] });
                for (let i = 0; i < seg; i++) { const a = (i + 0.25) / seg * TAU; lathe(x + Math.cos(a) * r * 1.2, wall + 0.3, z + Math.sin(a) * r * 1.2, [[0, -r * 0.7 - 0.8], [0.32, 0.4]], 4, white, { e: 0.12 }); }
                box(x, wall * 0.55, z + r * 0.93, r * 0.5, r * 0.95, 0.3, 0xdff8ff, 0.8);
                light(x, wall * 0.55 + 1, z + r + 0.8, r * 3, 0xa8ecff, 0.45); light(x, wall + roof - 1, z, r * 4.5, 0xa8ecff, 0.42);
            };
            spire(0, -2, 4, 18, 20, 7); spire(-6, 1, 2.6, 13, 13); spire(6, 1.5, 2.7, 12, 14); spire(-10.5, 4, 2.1, 7, 9); spire(10.5, 4.5, 2.1, 7, 9); spire(-3, 4.5, 1.6, 9.5, 8, 5); spire(3, 5, 1.6, 8.5, 9, 5);
            box(0, -3, 5, 20, 8.5, 2.4, pale, 0.05); for (let i = 0; i < 7; i++) box(-9 + i * 3, 5.5, 5, 1.6, 1.4, 2.4, white, 0.07);
            box(0, -1, 6.3, 3.4, 4.6, 0.3, 0x14305a); box(0, -1, 6.5, 2.4, 4, 0.2, 0xc9f4ff, 0.7);
            for (let i = 0; i < 12; i++) { const a = 0.15 + i / 11 * 2.85, r = span(12, 15), h = span(2.5, 6.5); P.ph = R(); at(mul(move(Math.cos(a) * r, -2, Math.sin(a) * r * 0.8), mul(rotZ(-Math.cos(a) * 0.45), rotX(Math.sin(a) * 0.4))), () => lathe(0, 0, 0, [[0.9, 0], [1.1, h * 0.55], [0, h + 2]], 5, [[pale, deep, white]], { e: 0.1 })); }
            light(0, 2, 10, 0.01, 0x8fe0ff, 0, 24, 1.2);
        }));

        yield;
        // 5 the skyscraper, its top in a cloud
        pen({ g: 5 }, () => put(38, ground(38, -52) - 0.5, -52, 0, () => {
            const glass = 0x32426e, fin = 0x8496c4, parts = [[0, 30, 15], [30, 24, 12], [54, 16, 9], [70, 10, 6]];
            box(0, -1, 0, 18, 4, 18, 0x6b7aa6); snow(0, 3, 0, 18, 18, 0.4, 0);
            parts.forEach(([y, h, w]) => {
                box(0, y, 0, w, h, w, glass); snow(0, y + h, 0, w, w, 0.5, 0.15);
                for (let q = 3; q < h - 1; q += 3) box(0, y + q, 0, w + 0.2, 0.35, w + 0.2, 0x51638f);
                for (const s of [0, 1, 2, 3]) at(rotY(s * Math.PI / 2), () => {
                    for (let i = 0; i <= 3; i++) {
                        const x = mix(-w / 2, w / 2, i / 3); box(x, y, w / 2 + 0.1, 0.6, h, 0.6, fin);
                        if (s !== 2) for (let q = 0; q < h; q += 3) pen({ mode: 4, ph: (y + q) / 82 }, () => { box(x, y + q + 0.2, w / 2 + 0.45, 0.42, 2.6, 0.2, i === 0 || i === 3 ? 0x7fb0ff : 0xffcf85, 0.8); if (q % 9 === 0) light(x, y + q + 1.5, w / 2 + 1, 6, i === 0 || i === 3 ? 0x6f9cff : 0xffb860, 0.26); });
                    }
                });
            });
            beam([0, 80, 0], [0, 95, 0], 0.7, 0xc4d0ee); pen({ mode: 1 }, () => light(0, 95, 0, 9, 0xff5a5a, 0.9));
            pen({ mode: 5 }, () => { light(0, 72, 6, 46, 0x86a8ff, 0.42); light(-5, 76, 8, 26, 0xc9b0ff, 0.3); });
            light(0, 1, 12, 0.01, 0x9fc0ff, 0, 22, 1);
            const cloud = 0xc9d6f4, S = [[0, 73, 6, 8], [-9, 71, 4, 6.6], [9, 72, 4, 7], [-16, 69.5, 2, 4.8], [17, 70, 2, 5], [-5, 79, 2, 6.4], [5, 80, 1, 6.8], [0, 72, -8, 7], [-3.5, 69, 9.5, 5], [6, 69, 9, 5.2], [22.5, 68.5, 1, 3], [-21.5, 68, 1, 2.8], [12, 77, 0, 4.6]];
            pen({ mode: 5 }, () => S.forEach(([x, y, z, r]) => lathe(x, y, z, [[0, -r * 0.7], [r * 0.7, -r * 0.55], [r, -r * 0.05], [r * 0.82, r * 0.5], [r * 0.42, r * 0.86], [0, r * 0.95]], 8, cloud, { rough: 0.16, turn: R() * 7, e: 0.05 })));
        }));

        yield;
        // 6 the warehouse and its parcel mountain
        pen({ g: 6 }, () => put(-76, ground(-74, 20), 21, 0, () => {
            const wall = 0x6d80ac, W = 27, card = [0xc89a62, 0xb98850, 0xd6ab74, 0xa97a45, 0xc89a62, 0xd8434a, 0x3f86d8, 0xe9f0ff];
            box(0, -1, 0, W, 10, 15, wall); box(0, -1, 0, W + 0.3, 2.6, 15.3, 0x4b5a86); for (let i = 0; i < 10; i++) box(-W / 2 + 1.4 + i * 2.7, 1.6, 7.6, 0.25, 7.4, 0.2, 0x5b6c98);
            for (let i = 0; i < 4; i++) { const x = -W / 2 + i * W / 4, w = W / 4; const q = [[x, 9, 7.8], [x + w, 9, 7.8], [x, 13, 7.8], [x, 9, -7.8], [x + w, 9, -7.8], [x, 13, -7.8]]; tri(q[0], q[1], q[2], wall); tri(q[3], q[5], q[4], wall); quad(q[2], q[1], q[4], q[5], SNOW); quad([x, 12.9, 7.9], [x + w + 0.3, 8.9, 7.9], [x + w + 0.3, 8.3, 7.9], [x, 12.2, 7.9], SHADE); quad(q[0], q[2], q[5], q[3], 0x8fd0ff, 0.25); box(x + 1.9, 9.6, 7.85, 1.5, 1, 0.2, 0xffe2a8, 0.8); light(x + 1.9, 10, 8.4, 4, 0xffcf80, 0.4); }
            for (let i = 0; i < 3; i++) { const x = -8.6 + i * 7.2; box(x, 0, 7.6, 5.2, 5.8, 0.5, 0x2c3858); box(x, 0, 7.8, 4.4, 5, 0.3, 0xffd48a, 0.5); for (let k = 1; k < 5; k++) box(x, k, 7.98, 4.4, 0.12, 0.05, 0x7a5a2c); box(x, 6, 8.6, 5.6, 0.35, 2.2, 0xe0b03c, 0, SNOW); light(x, 3, 8.6, 9, 0xffc861, 0.4, 12, 0.85); }
            put(0, 0, 0, 0, () => { // the mountain
                const X = 22.5, Z = 1.5;
                for (let i = 0; i < 175; i++) {
                    const t = Math.pow(R(), 0.8), y = t * 13.5, r = (1 - t) * 9.6 * Math.sqrt(span(0.35, 1)), a = R() * TAU, s = span(1.5, 3.4), c = card[i < 120 ? i % 5 : R() * 8 | 0];
                    at(mul(move(X + Math.cos(a) * r, y - 1, Z + Math.sin(a) * r * 0.8), mul(rotY(R() * 3), rotZ(span(-0.22, 0.22)))), () => { box(0, 0, 0, s, s * 0.8, s * 0.9, c, 0, R() < 0.35 ? SNOW : c); box(0, 0.01, 0, s * 0.18, s * 0.81, s * 0.92, 0xeedfae); });
                }
                lathe(X, -2, Z, [[9, 0], [0, 15]], 9, 0x8a6236);
                light(X, 1, Z + 9, 0.01, 0xffc861, 0, 18, 0.95);
                for (const [x, z] of [[X + 9.4, Z + 2.4], [X - 7.5, Z + 9.4]]) { beam([x, -1, z], [x, 9.5, z], 0.35, 0x2c3858); at(mul(move(x, 9.5, z), rotZ(x > X ? 0.4 : -0.4)), () => box(0, 0, 0, 1.7, 1, 0.8, 0xfff0c4, 1)); light(x, 9.9, z, 8, 0xffe0a0, 0.6); }
            });
            beam([W / 2 - 1, 5, 2.5], [20.6, 13.8, 1.7], 2.6, 0x3a4a72, 0, 0.5); for (const z of [-1.2, 1.2]) beam([W / 2 - 1, 5.5, 2.5 + z], [20.6, 14.3, 1.7 + z], 0.3, 0xe0b03c); beam([17.6, 9.8, 2.2], [17.6, 0, 2.2], 0.6, 0x7888b0);
            // delivery truck
            put(-16.5, 0, 5, 0.15, () => { box(0, 0.7, 0, 3, 3.4, 5.6, 0xe9f0ff); box(0, 0.5, 3.9, 2.8, 2.2, 2, 0xd8434a); box(0, 1.6, 4.95, 2.3, 0.9, 0.1, 0x232b48); snow(0, 4.1, 0, 3, 5.6, 0.35, 0.05); for (const x of [-1.4, 1.4]) for (const z of [-1.6, 3.6]) box(x, 0, z, 0.5, 1.1, 1.1, 0x10141f); for (const x of [-0.9, 0.9]) { box(x, 0.9, 4.95, 0.5, 0.35, 0.1, 0xfff0cc, 1); light(x, 1, 5.3, 3, 0xfff0cc, 0.6); } light(0, 0, 9, 0.01, 0xfff0cc, 0, 7, 0.8); });
        }));
        pen({ g: 6 }, () => { for (let i = 0; i < 7; i++) bone(B_PARCEL + i, () => { box(0, 0, 0, 1.6, 1.3, 1.6, [0xc89a62, 0xd8434a, 0xd6ab74, 0x3f86d8][i % 4]); box(0, 0.01, 0, 0.3, 1.32, 1.64, 0xeedfae); }); });

        yield;
        // 7 the fireworks launch tower
        pen({ g: 7 }, () => at(mul(move(75, ground(75, -44), -44), size(1.22)), () => {
            const iron = 0xa8465a, iron2 = 0xc9d3ee, H = 47;
            box(-1, -2, 0, 20, 3.4, 14, 0x55648c); snow(-1, 1.4, 0, 20, 14, 0.4, 0.05);
            const w = (y) => mix(3.6, 1.7, y / H), X = 6.5;
            for (let k = 0; k < 9; k++) {
                const y0 = 1 + k * 5, y1 = y0 + 5, a = w(y0), b = w(y1), c = k & 1 ? iron2 : iron;
                for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) beam([X + i * a, y0, j * a], [X + i * b, y1, j * b], 0.62, c);
                for (const s of [-1, 1]) { beam([X - a, y0, s * a], [X + b, y1, s * b], 0.34, c); beam([X + a, y0, s * a], [X - b, y1, s * b], 0.34, c); beam([X + s * a, y0, -a], [X + s * b, y1, b], 0.34, c); beam([X - b, y1, s * b], [X + b, y1, s * b], 0.4, c); }
                pen({ mode: 2, ph: k / 9 }, () => { for (const i of [-1, 1]) bulb(X + i * b, y1, b + 0.3, k & 1 ? 0xffd36b : 0xff5fae, 0.6, 5.5); });
                if (k === 3 || k === 6) { beam([X, y1 - 1, 0], [-4, y1 - 1, 0], 1, iron2); }
            }
            box(X, 46, 0, 5.4, 0.8, 5.4, iron2); snow(X, 46.8, 0, 5.4, 5.4, 0.4, 0); beam([X, 47, 0], [X, 54, 0], 0.4, iron); pen({ mode: 6 }, () => { bulb(X, 54, 0, 0xff4d4d, 0.8, 9, 0); });
            const rocket = (x, z, s, c) => at(mul(move(x, 2, z), size(s)), () => {
                lathe(0, 0, 0, [[1.6, 0], [2.2, 1.4], [2.7, 3], [2.7, 9], [2.7, 15], [2.7, 21], [3.5, 21.3], [0, 30]], 10, [0x3a4a72, 0x3a4a72, c, 0xeef3ff, c, 0xffd36b, c]);
                for (let i = 0; i < 4; i++) at(rotY(i / 4 * TAU + 0.785), () => hexa([[2.4, 0, -0.2], [5.2, -1.5, -0.2], [5.2, -1.5, 0.2], [2.4, 0, 0.2], [2.4, 7, -0.2], [5, 2.6, -0.2], [5, 2.6, 0.2], [2.4, 7, 0.2]], 0xffd36b));
            });
            rocket(-4.5, 0, 1.32, 0xe0407a); rocket(-12, 4, 0.55, 0x4a8cff); rocket(12, 5, 0.42, 0x41b884);
            for (let i = 0; i < 6; i++) pen({ mode: 2, ph: i / 6 }, () => { for (let k = 0; k < 7; k++) { const a = k / 6 * Math.PI; bulb(-4.5 + Math.cos(a) * 3.7, 6 + i * 4.4, Math.sin(a) * 3.7, i & 1 ? 0xffd36b : 0xff6fb8, 0.55, 5); } });
            light(-4.5, 3, 4, 12, 0xff9a4d, 0.5); light(-4.5, 18, 5, 26, 0xff5fae, 0.13); light(0, 1, 9, 0.01, 0xff5fae, 0, 24, 1.3);
            for (let i = 0; i < 6; i++) at(mul(move(-5 + i * 1.7, 1.6, 6), rotX(0.1)), () => lathe(0, 0, 0, [[0.6, 0], [0.6, 2.2], [0.4, 2.2]], 6, [0x3a4a72, 0x10141f]));
        }));

        yield;
        // ---- bridge over the river ----
        pen({ g: 1 }, () => {
            for (const x of [9.5, 28.5]) {
                const q = road.reduce((a, b) => Math.hypot(b.p[0] - x, b.p[2] - 8) < Math.hypot(a.p[0] - x, a.p[2] - 8) ? b : a), top = 17;
                const L = mad(q.p, q.s, 4.6), Q = mad(q.p, q.s, -4.6);
                for (const s of [L, Q]) { beam([s[0], -4, s[2]], [s[0], top, s[2]], 1.2, 0x8fa2cc); box(s[0], top, s[2], 2, 0.8, 2, 0xb9c6e6, 0, SNOW); bulb(s[0], top + 1.4, s[2], 0xffe0a0, 0.8, 6, 7); }
                for (const y of [top - 1.6, 10.5, q.p[1] - 1.35]) beam([L[0], y, L[2]], [Q[0], y, Q[2]], 0.8, 0x8fa2cc);
                q.pyl = [L, Q]; (road.pylons = road.pylons || []).push(q);
            }
            const [a, b] = road.pylons;
            for (const s of [0, 1]) {
                const A = a.pyl[s], B = b.pyl[s], sg = s ? -1 : 1, n = 12;
                // the middle of the kerb at x
                const edge = (x) => {
                    const j = road.findIndex((q, k) => !q.loop && q.p[2] > 0 && q.p[2] < 25 && q.p[0] <= x && road[k + 1]?.p[0] > x), q = road[j], n = road[j + 1];
                    return mix3(mad(q.p, q.s, sg * 3.42), mad(n.p, n.s, sg * 3.42), (x - q.p[0]) / (n.p[0] - q.p[0]));
                };
                let last = null;
                for (let i = -5; i <= n + 5; i++) {
                    const t = i / n, x = mix(A[0], B[0], t), d = edge(x), u = t < 0 ? -t * n / 5 : t > 1 ? (t - 1) * n / 5 : 0;
                    const foot = u === 1, y = u ? mix(17, d[1] + 0.5, smooth(0, 1, u) * 0.4 + u * 0.6) : 17 - Math.sin(t * Math.PI) * 9.4, p = [x, Math.max(y, d[1] + 0.5), u ? mix(t < 0 ? A[2] : B[2], d[2], u) : mix(A[2], B[2], t)];
                    // where the road bends the cable still ends beside it
                    if (u) for (const q of road) if (!q.loop && Math.hypot(q.p[0] - p[0], q.p[2] - p[2]) < 6) { const o = dot(sub(p, q.p), q.s), f = dot(sub(p, q.p), q.t); if (Math.abs(f) < 1.6 && Math.abs(o) < 3.75) { const k = (o < 0 ? -3.75 : 3.75) - o; p[0] += q.s[0] * k; p[2] += q.s[2] * k; } }
                    if (foot) box(p[0], d[1] - 0.1, p[2], 1.1, 0.7, 0.62, 0x8fa2cc);
                    if (last) beam(last, p, 0.34, 0xb9c6e6);
                    if (i % 2 === 0 && i > 0 && i < n) beam(p, [p[0], d[1] + 0.1, d[2]], 0.12, 0xb9c6e6);
                    pen({ mode: 2, ph: (i + 5) / 22 }, () => bulb(p[0], p[1] + 0.3, p[2], 0xffd08a, 0.42, 5));
                    last = p;
                }
            }
        });

        yield;
        // ---- "2027" on the shore, for the full town ----
        pen({ g: G_FINAL }, () => put(66, ground(66, 41) - 0.3, 41, -0.18, () => {
            const F = ["111001111100111", "111101101101111", "111001111100111", "111001001001001"];
            box(0, -0.6, 0, 27, 1.8, 3, 0x45537c, 0, SNOW);
            F.forEach((d, k) => { for (let i = 0; i < 15; i++) if (d[i] === "1") { const x = -9.9 + k * 6.6 + (i % 3 - 1) * 1.75, y = 1.4 + (4 - (i / 3 | 0)) * 1.75; box(x, y, 0, 1.7, 1.7, 1.5, 0x7f8fc0, 0); box(x, y + 0.2, 0.8, 1.3, 1.3, 0.12, 0xffc65c, 0.9); light(x, y + 0.8, 1.4, 4.2, 0xffa83c, 0.3); } });
            light(0, 1, 5, 0.01, 0xffc861, 0, 19, 1.1);
        }));

        yield;
        // ---- houses ----
        const WALLS = [0xb0503f, 0xd29a58, 0x64896f, 0xd8c9ab, 0x55779f, 0x8a5a40, 0xa8646a];
        function house(x, z, yaw, w, d, h, col) {
            const y = Math.min(ground(x, z), ground(x + 3, z + 3), ground(x - 3, z + 3)), rh = w * 0.62, wood = 0x4c3528, C = Math.cos(yaw), S = Math.sin(yaw);
            // No eaves where they would reach over the lane. Don't move the house instead: the windows' numbers depend on where they are.
            const eave = road.every((q) => { const a = q.p[0] - x, b = q.p[2] - z; return q.p[1] + 3.2 < y + h - 1.4 || Math.hypot(Math.max(0, Math.abs(a * C - b * S) - w / 2 - 0.95), Math.max(0, Math.abs(a * S + b * C) - d / 2 - 0.8)) > 3.3; });
            thing({ x, y, z, w, d, h: h + rh }, () => put(x, y, z, yaw, () => {
                box(0, -2, 0, w, h + 2, d, col); box(0, -2, 0, w + 0.3, 2.7, d + 0.3, 0x737d98);
                for (const s of [-1, 1]) {
                    const Z = s * d / 2; tri([-w / 2, h, Z], [w / 2, h, Z], [0, h + rh, Z], col);
                    for (const q of [-1, 1]) beam([q * w / 2, h - 0.1, Z + s * 0.12], [0, h + rh, Z + s * 0.12], 0.34, wood);
                    beam([-w / 2, h, Z + s * 0.1], [w / 2, h, Z + s * 0.1], 0.3, wood);
                    const o = eave ? 0.95 : 0.1, e = d / 2 + (eave ? 0.8 : 0.3), a = [0, h + rh + 0.1], b = [s * (w / 2 + o), h - o * rh / (w / 2) + 0.1], t = 0.75;
                    hexa([[b[0], b[1], -e], [a[0], a[1], -e], [a[0], a[1], e], [b[0], b[1], e], [b[0], b[1] + t, -e], [a[0], a[1] + t, -e], [a[0], a[1] + t, e], [b[0], b[1] + t, e]], SHADE, 0, SNOW);
                }
                const cx = span(-0.28, 0.28) * w, cz = span(-0.3, 0.1) * d; box(cx, h + 0.4, cz, 1.2, rh + 1.3, 1.2, 0x7a4a40); snow(cx, h + rh + 1.7, cz, 1.2, 1.2, 0.4, 0.12);
                const n = Math.max(1, Math.round(w / 2.15)), door = R() * n | 0, Z = d / 2 + 0.08;
                for (let r = 0; r * 3 + 2.2 < h; r++) for (let i = 0; i < n; i++) {
                    const u = mix(-w / 2, w / 2, (i + 0.5) / n);
                    if (r === 0 && i === door && n > 1) { box(u, 0.6, d / 2, 1.5, 2.5, 0.3, wood); box(u, 3.2, d / 2 + 0.4, 2.1, 0.3, 1.2, SHADE, 0, SNOW); continue; }
                    box(u, 1.35 + r * 3, d / 2 + 0.05, 1.7, 0.22, 0.4, SNOW); pane(u, 2.35 + r * 3, Z, 0, 1.25, 1.5, 0);
                }
                pane(0, h + rh * 0.3, Z, 0, 1.1, 1.2, 0);
                const m = Math.max(1, Math.round(d / 2.4));
                for (const s of [-1, 1]) for (let r = 0; r * 3 + 2.2 < h; r++) for (let i = 0; i < m; i++) pane(s * (w / 2 + 0.08), 2.35 + r * 3, mix(-d / 2, d / 2, (i + 0.5) / m), s * Math.PI / 2, 1.2, 1.45, 0);
                if (R() < 0.55) pen({ g: nearest(x, z) }, () => { for (const s of [-1, 1]) for (let i = 1; i < 6; i++) pen({ mode: 1, ph: R() }, () => { const t = i / 6; bulb(s * (w / 2 + 0.7) * (1 - t), h + rh * t - 0.35, d / 2 + 0.95, pick([0xff5a5a, 0xffd34d, 0x5ad0ff, 0x7dff9a]), 0.3, 5); }); });
            }));
        }
        {
            // by hand near the front, where the shape of the village is read
            const spots = [[-72, -3, 0.2], [-27, 7, -0.35], [-64, 4, 0.4], [-90, -1, 0.1], [-26, -8, -0.3], [-24, -19, -0.2], [-62, -8, 0.3], [-14, 2, -0.2], [-15, -23, -0.1], [-28, 31, -0.15]];
            for (let i = 0; i < 5000; i++) spots.push([span(-122, -11), span(-72, 52), span(-0.5, 0.5) + (R() < 0.35 ? Math.PI / 2 : 0)]);
            let n = 0, tried = 0;
            for (const [x, z, yaw] of spots) {
                if (!(++tried & 63)) yield;
                const big = R(), w = mix(5.6, 8.4, big), d = mix(6, 9, R()), r = Math.max(w, d) * 0.5;
                if (n >= 90 || ground(x, z) > 9 || !free(x, z, r)) continue;
                const h = R() < 0.55 ? 7.4 : 4.6; claim(x, z, r, h + 3); n++; house(x, z, yaw, w, d, h, WALLS[n % WALLS.length]);
            }
        }
        // market stalls round the tree, and the train's track
        for (let i = 0; i < 7; i++) { const a = 0.35 + i * 0.41, x = -44 + Math.cos(a) * 14.6, z = Math.sin(a) * 11.4, c = [0xd8434a, 0x3f86d8, 0x41a06a, 0xe0b03c][i % 4]; pen({ g: 2 }, () => put(x, ground(x, z), z, Math.PI / 2 - a, () => {
            box(0, 0, 0, 3.4, 1.3, 1.7, 0x8a5a36); for (const q of [-1.5, 1.5]) box(q, 0, 0.7, 0.2, 3, 0.2, 0x5b3d28);
            for (let k = 0; k < 5; k++) hexa([[-2 + k * 0.8, 2.7, 1.5], [-1.2 + k * 0.8, 2.7, 1.5], [-1.2 + k * 0.8, 3.8, -1], [-2 + k * 0.8, 3.8, -1], [-2 + k * 0.8, 2.95, 1.5], [-1.2 + k * 0.8, 2.95, 1.5], [-1.2 + k * 0.8, 4.05, -1], [-2 + k * 0.8, 4.05, -1]].map((p) => p), k & 1 ? 0xeef3ff : c);
            box(0, 1.5, -0.6, 3, 1.3, 0.2, 0xffd08a, 0.5); light(0, 2.3, 0.9, 4.6, 0xffc070, 0.5, 6, 0.6);
        })); }
        const RAIL = (t) => { const x = -44 + Math.cos(t) * 18.6, z = 0.4 + Math.sin(t) * 15.6; return [x, ground(x, z) + 0.45, z]; };
        for (let i = 0; i < 84; i++) {
            const a = RAIL(i / 84 * TAU), b = RAIL((i + 1) / 84 * TAU), n = norm(cross(sub(b, a), [0, 1, 0]));
            beam(mad([a[0], a[1] - 0.25, a[2]], n, -1.3), mad([a[0], a[1] - 0.25, a[2]], n, 1.3), 0.5, 0x5b4334, 0, 0.25);
            for (const s of [-0.75, 0.75]) beam(mad(a, n, s), mad(b, n, s), 0.16, 0x9aa8c8);
        }
        pen({ g: G_TRAIN }, () => {
            bone(B_TRAIN, () => {
                at(mul(move(0, 1.7, 0.9), rotX(Math.PI / 2)), () => lathe(0, -2.1, 0, [[0, 0], [1, 0], [1, 3.6], [0, 3.6]], 8, 0xc23b42)); box(0, 0.5, -1.7, 2.1, 3, 1.8, 0xc23b42); box(0, 3.5, -1.7, 2.5, 0.35, 2.3, SNOW); box(0, 2.1, -1.7, 2.16, 0.9, 1.1, 0xffd08a, 0.7); box(0, 0.3, 0, 1.8, 0.5, 5, 0x232b48);
                lathe(0, 2.5, 1.9, [[0.35, 0], [0.35, 0.9], [0.6, 1.4], [0, 1.4]], 6, 0x232b48); box(0, 1.5, 2.65, 0.5, 0.5, 0.2, 0xfff3d0, 1);
                light(0, 1.7, 3, 5.5, 0xfff0cc, 0.8, 5, 0.6); light(0, 0, 8, 0.01, 0xfff0cc, 0, 6.5, 0.8); light(0, 2.4, -1.2, 5, 0xffc070, 0.4);
            });
            for (let i = 1; i < 6; i++) bone(B_TRAIN + i, () => { const c = [0x3f7a58, 0xb98a36, 0x3f62a8][i % 3]; box(0, 0.5, 0, 2, 2.3, 4.2, c); box(0, 0.3, 0, 1.7, 0.4, 4.6, 0x232b48); box(0, 2.8, 0, 2.3, 0.4, 4.5, SNOW); for (const z of [-1.3, 0, 1.3]) box(0, 1.5, z, 2.08, 0.8, 0.8, 0xffd08a, 0.8); light(0, 1.9, 0, 6.5, 0xffc070, 0.45, 6, 0.75); });
        });

        yield;
        // ---- city ----
        const CITY = [0x7c4c50, 0x4e6288, 0x9a8c7c, 0x3f6f7c, 0x4a5688, 0x6a5580, 0x5c7894, 0x86685c];
        function block(x, z, w, d, h, yaw, col, kind) {
            const y = Math.min(ground(x, z), ground(x + w / 2, z + d / 2), ground(x - w / 2, z + d / 2)), g = nearest(x, z);
            const trim = 0x93a0c4;
            thing({ x, y, z, w, d, h }, () => put(x, y, z, yaw, () => pen({ g }, () => {
                let W = w, D = d, base = 0;
                const face = (y0, y1) => {
                    for (const s of [0, x > 0 ? -1 : 1, x > 0 ? 1 : -1]) {
                        const L = s ? D : W, n = Math.floor((L - 0.8) / 2.3), off = (s ? W : D) / 2 + 0.08;
                        for (let q = y0 + 2.4; q + 1.2 < y1; q += 3) for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) * 2.3; if (s) pane(s * off, q, u, s * Math.PI / 2, 1.35, 1.8, 1); else pane(u, q, off, 0, 1.35, 1.8, 1); }
                    }
                };
                const body = (h1) => { box(0, base, 0, W, h1 - base, D, col); for (const a of [-1, 1]) for (const b of [-1, 1]) box(a * W / 2, base, b * D / 2, 0.7, h1 - base, 0.7, trim); box(0, h1 - 0.3, 0, W + 0.9, 0.8, D + 0.9, trim); snow(0, h1 + 0.5, 0, W, D, 0.45, 0.3); face(base, h1); base = h1 + 0.4; };
                box(0, -3, 0, w + 1, 4, d + 1, 0x5a6788);
                if (kind === 1 && h > 20) { body(h * 0.68); W *= 0.72; D *= 0.72; body(h); } else body(h);
                const t = h + 0.9;
                if (kind === 0) { for (const a of [-1, 1]) for (const b of [-1, 1]) beam([W * 0.2 + a, t, b], [W * 0.2 + a, t + 2, b], 0.25, 0x5a4636); lathe(W * 0.2, t + 2, 0, [[1.7, 0], [1.7, 2.8], [0, 4.2]], 8, [0x80573c, SNOW]); box(-W * 0.22, t, 0, 2.4, 1.4, 2, 0x93a0c4, 0, SNOW); }
                else if (kind === 1) { beam([0, t, 0], [0, t + 8, 0], 0.3, 0xc4d0ee); pen({ mode: 6, ph: R() }, () => bulb(0, t + 8, 0, 0xff4d4d, 0.5, 7)); box(1.5, t, 1, 2, 1.6, 2, 0x93a0c4, 0, SNOW); }
                else if (kind === 2) { lathe(0, t - 0.5, 0, [[W * 0.62, 0], [0, W * 0.75]], 4, [[0x3d6f78, SNOW]], { turn: 0.5 }); beam([0, t + W * 0.7, 0], [0, t + W * 0.7 + 4, 0], 0.3, 0xc4d0ee); }
                else if (kind === 3) { // billboard with arrows running along it
                    const bw = W * 0.95, bh = 4.6, z = D / 2 - 0.6; for (const a of [-1, 1]) beam([a * bw * 0.35, t - 0.5, z - 0.6], [a * bw * 0.35, t + 1.6, z - 0.6], 0.35, 0x45537c); box(0, t + 1, z, bw, bh, 0.5, 0x1b2648); snow(0, t + 1 + bh, z, bw, 0.6, 0.3, 0.1);
                    const c = pick([0x4dd0ff, 0xff5fae, 0xffd34d]), n = Math.floor((bw - 1) / 1.9);
                    for (let i = 0; i < n; i++) pen({ mode: 2, ph: i / n }, () => { const u = -bw / 2 + 1.1 + i * (bw - 1.6) / n; for (const s of [-1, 1]) hexa([[u, t + 3.3 + s * 1.5, z + 0.3], [u + 0.7, t + 3.3 + s * 1.5, z + 0.3], [u + 0.7, t + 3.3 + s * 1.5, z + 0.4], [u, t + 3.3 + s * 1.5, z + 0.4], [u + 0.8, t + 3.3, z + 0.3], [u + 1.5, t + 3.3, z + 0.3], [u + 1.5, t + 3.3, z + 0.4], [u + 0.8, t + 3.3, z + 0.4]], c, 0.8); });
                    light(0, t + 3.3, z + 1.5, 13, c, 0.22);
                }
            })));
        }
        {
            const spots = [[53, -10, 8, 9, 17, 0, 3], [30, -14, 8, 9, 15, 0, 2], [42, -14, 10, 9, 23, 0, 0], [83, -12, 9, 9, 23, 0, 1], [54, -21, 9, 8, 30, 0, 1], [94, -14, 9, 8, 19, 0, 3]];
            for (let i = 0; i < 700; i++) { const z = span(-74, 46), x = span(27, 120); spots.push([x, z, span(7.5, 11), span(7.5, 10), z > 6 ? span(8, 13) : z > -28 ? span(14, 30) : span(22, 54) - Math.max(0, x - 88) * 0.6, 0, R() * 4 | 0]); }
            let n = 0, tried = 0;
            for (const [x, z, w, d, h, yaw, kind] of spots) { if (!(++tried & 15)) yield; const r = Math.max(w, d) * 0.57; if (n >= 60 || ground(x, z) > 9 || !free(x, z, r)) continue; const top = z > -44 && Math.abs(x / (200 - z) - 0.305) < 0.052 ? Math.min(h, 11) : h; claim(x, z, r, top); block(x, z, w, d, top, yaw, CITY[n++ % CITY.length], kind); }
        }

        yield;
        // ---- trees and rocks ----
        const pine = (x, z, s) => { const y = ground(x, z) - 0.2, t = R(); thing({ x, z, tree: true }, () => { const g = [0x24594a, 0x1f5046, 0x2c6450][R() * 3 | 0]; lathe(x, y, z, [[0.32 * s, 0], [0.3 * s, 0.9 * s]], 5, 0x55392a); for (let k = 0; k < 3; k++) { const r = (1.55 - k * 0.4) * s, q = y + (0.75 + k * 1.15) * s; lathe(x, q, z, [[r, 0], [r * 0.6, 0.72 * s], [0, 1.95 * s]], 6, [g, k === 2 || R() < 0.75 ? SNOW : g], { turn: t + k * 0.5 }); } }); };
        for (const [x, z, s] of [[-50, 66, 2.4], [-101, 57, 3], [-86, 54, 2.4], [-94, 48, 2.9], [-52, 57, 1.6], [94, 55, 2.8], [102, 52, 3.4], [95, 45, 2.3], [87, 60, 2.2], [46, 47, 1.7], [50, 50, 1.3], [-12, -1, 1.5], [12, -4, 1.5], [-9, 3, 1.2]]) { pine(x, z, s); claim(x, z, s); }
        for (let i = 0, n = 0; i < 4200 && n < (low ? 210 : 430); i++) { if (!(i & 63)) yield; const x = span(-150, 150), z = span(-125, 78), s = span(1.1, 2.4), out = Math.hypot(x / 120, (z + 4) / 66); if (noise(x * 0.04, z * 0.04) + smooth(0.8, 1.2, out) * 0.5 < 0.52 || !free(x, z, s * 1.1)) continue; claim(x, z, s * 0.9); pine(x, z, s * (out > 1 ? 1.25 : 1)); n++; }
        for (let i = 0, n = 0; i < 3000 && n < 90; i++) { if (!(i & 127)) yield; const x = span(-110, 112), z = span(-90, 84), d = river(x, z); if (d < 0.2 || d > 5 || Math.hypot(x - 19, z - 8) < 13 || !road.every((q) => Math.hypot(q.p[0] - x, q.p[2] - z) > 5)) continue; rock(x, z, span(0.8, 2.3)); n++; }

        // string lights over the lanes of the village and by the clock
        for (const [a, b] of [[[-34, 9], [-20, 11]], [[-56, 12], [-66, 9]], [[-12, 4], [-25, 8]], [[8, 0], [-10, 2]], [[-58, -10], [-68, 0]]]) {
            const g = nearest((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), y = (q) => ground(q[0], q[1]);
            pen({ g }, () => { for (const q of [a, b]) beam([q[0], y(q) - 0.4, q[1]], [q[0], y(q) + 6.4, q[1]], 0.26, 0x2c3858); strand([a[0], y(a) + 6.3, a[1]], [b[0], y(b) + 6.3, b[1]], 13, 1.7, [0xff5a5a, 0xffd34d, 0x5ad0ff, 0x7dff9a, 0xff8ae0]); });
        }

        yield;
        // ---- things that move ----
        [0xe5484d, 0x3fa7ff, 0x5ad07a, 0xffc93c].forEach((c, i) => pen({ g: G_CARS }, () => bone(B_CAR + i, () => at(size(1.05), () => car(c, true, B_TOY + i)))));
        for (let i = 0; i < 5; i++) pen({ g: G_BALLOON, mode: 3, ph: i / 5 }, () => bone(B_BALLOON + i, () => {
            const c = [[0xd8434a, 0xf4f1e6], [0x3f86d8, 0xf4f1e6], [0x41a06a, 0xffd34d], [0xe08a2c, 0xf4f1e6], [0x9a5ad0, 0xffd34d]][i];
            lathe(0, 0, 0, [[0.9, 0], [3.4, 3.4], [4.6, 7], [3.6, 10], [1.6, 11.5], [0, 11.9]], 10, [c, c, c, c, c], { e: 0.3 });
            box(0, -3.4, 0, 1.6, 1.3, 1.6, 0x8a5a36); for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) beam([x, -2.2, z], [x * 1.1, 0.2, z * 1.1], 0.1, 0xd9c9a8);
            light(0, 4.5, 3, 17, c[0], 0.3); light(0, -0.8, 0, 3.6, 0xffc070, 0.8, 0);
        }));

        yield;
        // ---- which window is lit when ----
        // Windows in plain view and far from all earlier ones come first, so the first few already cover the whole town.
        while (panes.length < GOAL) panes.push(Object.assign({}, panes[panes.length % 97]));
        const R2 = seeded(7), extra = panes.length - GOAL, spare = []; // its own numbers, or fewer trees would light other windows
        for (let i = 0; i < extra; i++) { const p = panes.splice(R2() * panes.length | 0, 1)[0]; if (!POOR.has(p.id)) spare.push(p); }
        panes.forEach((p, i) => { if (POOR.has(p.id) && spare.length) panes[i] = spare.pop(); });
        const order = [], left = panes.slice();
        const tall = busy.filter((b) => b[3]);
        left.forEach((w) => {
            const dx = -w.p[0], dy = 64 - w.p[1], dz = 200 - w.p[2], q = dx * dx + dz * dz; w.d = 1e9; w.r = R2();
            w.seen = w.nz > 0.5 && !tall.some((b) => { const t = ((b[0] - w.p[0]) * dx + (b[1] - w.p[2]) * dz) / q; return t > 0.02 && Math.hypot(w.p[0] + dx * t - b[0], w.p[2] + dz * t - b[1]) < b[2] * 0.85 && w.p[1] + dy * t < b[3] + 1; });
        });
        yield;
        for (let i = 0; i < 240; i++) {
            if (!(i & 7)) yield;
            let k = 0, best = -1;
            left.forEach((w, j) => { const v = w.d * (0.6 + 0.4 * w.r) * (w.seen ? 1 : 0.15) * (w.p[2] > -45 ? 1 : 0.7); if (v > best) { best = v; k = j; } });
            const w = left.splice(k, 1)[0]; order.push(w);
            for (const q of left) q.d = Math.min(q.d, Math.hypot(q.p[0] - w.p[0], (q.p[1] - w.p[1]) * 0.8, q.p[2] - w.p[2]));
        }
        left.sort((a, b) => a.r - b.r - (a.seen ? 0.3 : 0) + (b.seen ? 0.3 : 0)); order.push(...left);
        yield;
        const wins = new Float32Array(GOAL * 12), winLight = lights.length;
        order.forEach((w, k) => {
            w.own.wins.push(k);
            const c = rgb(w.c); wins.set([w.p[0], w.p[1], w.p[2], k, w.nx, w.nz, w.w, w.h, c[0] * c[0], c[1] * c[1], c[2] * c[2], w.style], k * 12);
            const h = w.p[1] - ground(w.p[0], w.p[2]), low = 1 / (1 + h * 0.13);
            P = { g: G_NONE, mode: 0, ph: 0, bone: 0 }; M = IDENT;
            light(w.p[0] + w.nx * 0.5, w.p[1], w.p[2] + w.nz * 0.5, w.style ? 4 : 4.6, w.c, w.style ? 0.2 : 0.34, w.style ? 6.5 : 6, 0.62 * low, { g: G_NONE, k });
            const L = lights[lights.length - 1]; L[15] = w.nx * 2.6; L.push(w.nz * 2.6);
        });
        LAND.forEach((l, i) => { M = IDENT; P = { g: G_MARK + i, mode: 7, ph: i / 8, bone: 0 }; const h = l.hit[l.hit.length >> 1]; light(l.p[0] + h[0], ground(l.p[0], l.p[1]) + h[1], l.p[1] + 14, 1, 0xbfd8ff, 0.9); });
        yield;
        const L = new Float32Array(lights.length * 17); lights.forEach((l, i) => { l[16] = l[16] || 0; L.set(l, i * 17); });
        return { still, moving, far, ice, wins, lights: L, lightCount: lights.length, road, RAIL, rampY, RAMP, AIM, HUB, RW, low, winLight, homes: order.map((w) => w.own), things, cast: solids(still, things) };
    }
    // ---- shaders ----
    const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
uniform mat4 uVP; uniform vec3 uEye, uFlash; uniform vec4 uPop, uView, uMood; uniform float uT, uWin, uWave, uMaster, uHover; uniform float uG[24]; uniform vec4 uShow, uActs, uRing; uniform vec3 uTint, uPick;
const vec4 BOX=vec4(${MAP.map((v) => v.toFixed(1)).join()});
const vec3 L=vec3(${MOON.map((v) => v.toFixed(4)).join()});
float h1(float n){return fract(sin(n)*43758.5453);}
float h2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
// How bright a light with this blink mode and phase is now.
float blink(float m,float p){
 if(m<.5)return 1.;
 if(m<1.5)return .45+.75*smoothstep(-.4,.8,sin(uT*(1.5+p*2.)+p*47.));
 if(m<2.5)return .3+1.1*pow(fract(p-uT*.45),2.5);
 if(m<3.5)return .8+.3*sin(uT*1.1-p*6.28);
 if(m<4.5)return .45+1.3*pow(fract(p*1.6-uT*.28),4.);
 if(m<5.5)return .7+.6*pow(fract(1.-uT*.28),3.)*smoothstep(0.,.1,fract(uT*.28));
 return m<6.5?step(.55,fract(uT*.6+p)):1.;}
// The town show's light over the windows. uShow = amount, beats so far. uActs = rings from the tower, sweeps, columns that jump, all of them.
// uRing = seconds since the last four beats. hot is how much of the beat's colour a window takes.
float hot=0.;
float showK(vec3 p){hot=0.;if(uShow.x<.004)return 1.;float d=distance(p.xz,vec2(${TOWER.join(".,")}.)),h=0.;
 for(int j=0;j<4;j++){float g=uRing[j],q=d-g*105.;h+=uActs.x*exp(-q*q*.0045)*exp(-g*.8)*1.35;
  q=p.x*(mod(uShow.y-float(j),2.)<.5?1.:-1.)+128.-g*200.;h+=uActs.y*exp(-q*q*.0022)*1.25;}
 float lv=(.22+.95*h1(floor(p.x/7.)*1.7+uShow.y))*exp(-uRing.x*1.5)+.06,hi=p.y/mix(14.,44.,smoothstep(-8.,26.,p.x));
 h+=uActs.z*smoothstep(lv+.05,lv-.05,hi)*1.15+uActs.w*(.62+.5*sin(uT*4.+p.x*.08+p.y*.13));
 hot=min(h,1.)*uShow.x;return mix(1.,.13+2.3*min(h,1.4),uShow.x);}
vec3 tint(vec3 c,float own){return mix(c,uTint*(.35+.65*max(c.r,c.b)),hot*(own>.5?.0:.8));}
// Shared windows: number k is lit once k < uWin. uPop = first, last, seconds since, stagger of the ones being lit now.
float winOn(float k,vec3 p,out float pop){pop=0.;float a=step(k+.5,uWin);
 if(k>=uPop.x&&k<uPop.y){float t=uPop.z-uPop.w*(k-uPop.x)/max(1.,uPop.y-uPop.x);a=clamp(t*6.,0.,1.);pop=t<0.?0.:exp(-t*1.6)*a;}
 a*=abs(k-uPick.x)<.5?mix(1.-.5*uPick.z,1.5,uPick.y):1.-.5*uPick.z; // the visited one shines, the others step back
 return a*smoothstep(0.,7.,uWave-distance(p.xz,vec2(${TOWER.join(".,")}.)))*uMaster*showK(p);}
vec3 sky(vec3 d){float y=max(d.y,0.),m=max(dot(normalize(vec3(d.x,0,d.z)+1e-5),normalize(vec3(L.x,0,L.z))),0.);
 vec3 c=mix(vec3(.013,.032,.100),vec3(.0016,.0042,.021),1.-exp(-y*5.5));
 return (c+vec3(.020,.034,.066)*pow(m,3.)*exp(-y*6.))*uMood.y;}
`;
    const HEAD_F = `vec3 finish(vec3 c){vec2 q=gl_FragCoord.xy/uView.xy-.5;c*=1.-.55*dot(q,q);c=1.-exp(-c*2.5);return sqrt(c)+(h2(gl_FragCoord.xy)-.5)/255.;}
vec3 haze(vec3 c,vec3 w){vec3 v=w-uEye;float d=length(v);return mix(c,sky(vec3(v.x,abs(v.y)*.2,v.z)/d)*1.12,1.-exp(-pow(max(d-130.,0.)/330.,1.35)));}
`;
    const MESH_V = `layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in float aH;layout(location=3)in vec4 aC;layout(location=4)in vec4 aI;
uniform vec4 uB[${BONES * 3}];out vec3 vW,vN,vC,vE;out float vH;
void main(){int b=int(aI.w+.5)*3;vec4 p=vec4(aP,1);vec3 w=aP,n=aN;
 if(b>0){w=vec3(dot(uB[b],p),dot(uB[b+1],p),dot(uB[b+2],p));n=normalize(vec3(dot(uB[b].xyz,aN),dot(uB[b+1].xyz,aN),dot(uB[b+2].xyz,aN)));}
 vW=w;vN=n;vC=aC.rgb*aC.rgb;vH=aH*63.75;
 float g=uG[int(aI.x+.5)];vE=vC*g*(aC.a*1.7*blink(aI.y,aI.z)+(aI.x<7.5?.055:0.));
 if(aI.x<7.5)vE+=vC*.016*uMood.x*(1.-min(g,1.));
 if(abs(aI.x-uHover)<.5)vE+=vC*.10+.012;
 gl_Position=uVP*vec4(w,1);}`;
    const SURF = `uniform mat4 uSh;uniform sampler2D uLight,uAO;uniform sampler2DShadow uShadow;uniform float uFlip,uFine,uAir;
vec2 onMap(vec2 p){return (p-BOX.xy)/BOX.zw;}
float moonlit(vec3 w,vec3 n){vec4 s=uSh*vec4(w+n*.35,1);vec3 q=s.xyz*.5+.5;if(any(lessThan(q,vec3(0)))||any(greaterThan(q,vec3(1))))return 1.;
 if(uFine<.5)return texture(uShadow,q-vec3(0,0,.0012));
 float o=0.;for(int i=0;i<4;i++){vec2 k=vec2(i&1,i>>1)*2.-1.;o+=texture(uShadow,vec3(q.xy+k*.00032,q.z-.0011));}return o*.25;}
vec3 lit(vec3 w,vec3 n,vec3 c,float h){
 vec2 uv=onMap(w.xz+n.xz*1.6);vec2 e=abs(uv-.5);float in1=step(max(e.x,e.y),.495);
 float ao=mix(1.,mix(texture(uAO,uv).r,1.,smoothstep(1.,16.,h)*.8),in1);ao=max(ao,uAir);
 vec3 amb=mix(vec3(.012,.019,.048),vec3(.030,.054,.135),n.y*.5+.5)*ao*uMood.x;
 vec3 moon=vec3(.135,.215,.43)*max(dot(n,L),0.)*moonlit(w,n)*uMood.x;
 vec3 glow=texture(uLight,uv).rgb*in1*exp(-h*.13)*(.55+.45*max(n.y,0.))*(.35+.65*ao);
 return c*(amb+moon+glow*.85+uFlash*(.35+.65*max(n.y,0.)));}
`;
    const MESH_F = `in vec3 vW,vN,vC,vE;in float vH;out vec4 o;uniform float uVeil;
void main(){if(h2(gl_FragCoord.xy)<uVeil)discard;if(uFlip<0.&&vW.y<${(ICE - 0.05).toFixed(2)})discard;
 vec3 n=normalize(vN);if(dot(n,uEye*vec3(1,uFlip,1)-vW*vec3(1,1,1))<0.&&abs(n.y)<.999&&uFlip>0.)n=-n;
 vec3 c=lit(vW,n,vC,vH)+vE;
 if(uFine>.5&&uFlip>0.&&n.y>.6&&vC.b>.75){vec2 g=floor(vW.xz*9.);float s=h2(g);float d=distance(uEye,vW);c+=vec3(.5,.65,1.)*step(.9965,s)*pow(.5+.5*sin(uT*.8+s*900.+uEye.x*2.),8.)*.35*exp(-d*.006)*uMood.x;}
 o=vec4(finish(haze(c,vW)),1);}`;
    // a player's own car: its paint is a pattern between two colours
    const CAR_V = `layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec2 aQ;layout(location=3)in vec4 aC;layout(location=4)in vec4 aI;
uniform vec4 uM[3];out vec3 vW,vN,vC;out vec2 vQ;flat out vec2 vI;out float vY;
void main(){vec4 p=vec4(aP,1);vW=vec3(dot(uM[0],p),dot(uM[1],p),dot(uM[2],p));vN=vec3(dot(uM[0].xyz,aN),dot(uM[1].xyz,aN),dot(uM[2].xyz,aN));
 vC=aC.rgb*aC.rgb;vQ=aQ;vI=aI.xy;vY=aP.y;gl_Position=uVP*vec4(vW,1);}`;
    const CAR_F = `in vec3 vW,vN,vC;in vec2 vQ;flat in vec2 vI;in float vY;out vec4 o;uniform sampler2D uPaint;uniform vec3 uSecond;
void main(){vec3 n=dot(vN,vN)>1e-6?normalize(vN):vec3(0,1,0);if(dot(n,uEye*vec3(1,uFlip,1)-vW)<0.)n=-n;
 vec3 c=mix(vC,uSecond,texture(uPaint,vQ).g*vI.x),v=normalize(uEye-vW);
 float top=max(dot(n,normalize(L+v)),0.);
 o=vec4(finish(haze(lit(vW,n,c,vY)+c*(.05+.10*max(n.y,0.)+1.7*vI.y)*uMood.y+vec3(.5,.65,1.)*pow(top,40.)*.12*uMood.x,vW)),1);}`;
    const ICE_F = `in vec3 vW,vN,vC,vE;in float vH;out vec4 o;
void main(){vec2 p=vW.xz;vec3 v=normalize(uEye-vW);
 float fl=pow(1.-max(v.y,0.),4.),a=vn(p*.11)*.6+vn(p*.27+7.)*.4,dust=smoothstep(.60,.80,a+vn(p*1.3)*.12);

 vec2 uv=onMap(p);vec3 g=texture(uLight,uv).rgb;
 vec3 base=mix(vec3(.035,.085,.16),vec3(.80,.88,1.),dust);
 vec3 c=lit(vW,vec3(0,1,0),base,0.)+g*.10;
 float al=uFine>.5?mix(mix(.46,.22,fl),.90,dust):1.;
 if(uFine<.5)c+=sky(vec3(-v.x,v.y,-v.z))*fl*.7+(texture(uLight,uv-vec2(0,.03)).rgb+texture(uLight,uv-vec2(0,.07)).rgb*.8)*.10*(1.-dust);
 o=vec4(finish(haze(c,vW)),al);}`;
    const WIN_V = `layout(location=0)in vec4 aA;layout(location=1)in vec4 aB;layout(location=2)in vec4 aD;out vec2 vQ;out vec3 vW,vK;flat out float vS;out float vL,vR;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)-.5;vec3 n=vec3(aB.x,0,aB.y),s=vec3(aB.y,0,-aB.x);
 float pop;vL=winOn(aA.w,aA.xyz,pop);vL*=(1.+pop*2.5)*(.72+.5*h1(aA.w));
 vec3 w=aA.xyz+s*q.x*aB.z+vec3(0,q.y*aB.w,0)+n*.05;vW=w;vQ=q+.5;vK=tint(aD.rgb,step(1.5,aD.w));vS=aD.w;vR=h1(aA.w+3.);gl_Position=uVP*vec4(w,1);}`;
    const WIN_F = `in vec2 vQ;in vec3 vW,vK;flat in float vS;in float vL,vR;out vec4 o;uniform float uFlip;
void main(){if(uFlip<0.&&vW.y<${ICE.toFixed(1)})discard;vec2 a=abs(vQ-.5);float w=fwidth(vQ.x)+1e-4;
 float frame=max(smoothstep(.40-w,.40,a.x),smoothstep(.42-w,.42,a.y)),bar=mod(vS,2.)<.5?max(1.-smoothstep(.045,.045+w,a.x),1.-smoothstep(.04,.04+w,abs(vQ.y-.55))):0.;
 bar*=1.-smoothstep(.12,.4,w);
 vec3 dark=mix(vec3(.010,.016,.036),vec3(.030,.048,.10),vQ.y)*uMood.x+uFlash*.05;
 float shade=mix(.62,1.12,vQ.y);if(vS>.5&&vS<1.5&&vR>.62)shade*=vQ.y>.35+vR*.4?.45:1.;
 vec3 on=vK*shade*(vS>1.5?.85:.52)*vL;
 vec3 c=mix(dark+on,vec3(.10,.115,.16)*(.35*uMood.x+vL*.9)*mix(vec3(1),vK,min(vL,1.)),max(frame*.9,bar*.8));
 o=vec4(finish(haze(c,vW)),1);}`;
    const LIGHT_IN = `layout(location=0)in vec4 aA;layout(location=1)in vec4 aB;layout(location=2)in vec4 aD;layout(location=3)in vec4 aE;layout(location=4)in float aF;uniform vec4 uB[${BONES * 3}];
vec3 place(){int b=int(aD.w+.5)*3;vec4 p=vec4(aA.xyz,1);return b>0?vec3(dot(uB[b],p),dot(uB[b+1],p),dot(uB[b+2],p)):aA.xyz;}
float power(vec3 w,out float pop){pop=0.;return aE.x>-.5?winOn(aE.x,w,pop):uG[int(aD.x+.5)]*blink(aD.y,aD.z);}
`;
    // Glows: soft additive squares facing the camera.
    const GLOW_V = LIGHT_IN + `uniform float uFlip;out vec2 vQ;out vec3 vK;out float vM;
void main(){vec3 w=place();float pop,i=power(w,pop);vM=aD.y;gl_Position=vec4(2,2,2,1);vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
 bool mark=aD.y>6.5;if(i<.004||(mark&&uFlip<0.))return;
 float d=distance(uEye,w),s=max(max(aA.w,d*.0052)*(aE.x>-.5?sqrt(uMood.z)+pop*2.:1.),d*.05*pop);
 if(mark){s=2.*uView.w*d*(abs(aD.x-16.-uHover)<.5?1.5:1.);}
 else w+=normalize(uEye*vec3(1,uFlip,1)-w)*min(aA.w*.35,2.);
 vec4 c=uVP*vec4(w,1);c.xy+=vQ*s*.5*uView.z*vec2(uView.y/uView.x,1);if(mark)c.z=-.99*c.w;
 gl_Position=c;float f=exp(-max(d-130.,0.)*.0022);
 vK=(aE.x>-.5?tint(aB.rgb,aD.z):aB.rgb)*aB.w*i*(1.+pop*4.)*f*min(1.,aA.w/(d*.0052)+.35)*(aE.x>-.5?uMood.z:1.);if(mark)vK=aB.rgb*i;}`;
    const GLOW_F = `in vec2 vQ;in vec3 vK;in float vM;out vec4 o;
void main(){float r=length(vQ);
 if(vM>6.5){float p=.5+.5*sin(uT*2.4);float a=exp(-pow((r-.62)*11.,2.))*(.55+.3*p)+smoothstep(.30,.22,r)+exp(-r*r*5.)*.22;o=vec4(vK*a,0);return;}
 float a=max(0.,exp(-r*r*4.5)-.0111)*.62+exp(-r*r*40.)*.9;o=vec4(sqrt(1.-exp(-vK*a*1.4))*sqrt(a>1.?1.:a),0);}`;
    // The same lights seen from above, added up into the light map that every surface reads.
    const SPILL_V = LIGHT_IN + `out vec2 vQ;out vec3 vK;
void main(){vec3 w=place();float pop,i=power(w,pop);gl_Position=vec4(2,2,2,1);vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;if(aE.y<.01||i<.004)return;
 vK=(aE.x>-.5?tint(aB.rgb,aD.z):aB.rgb)*aE.z*i*(1.+pop*2.);gl_Position=vec4(((w.xz+vec2(aE.w,aF)+vQ*aE.y-BOX.xy)/BOX.zw)*2.-1.,0,1);}`;
    const SPILL_F = `in vec2 vQ;in vec3 vK;out vec4 o;uniform float uScale;void main(){float r=max(0.,1.-dot(vQ,vQ));o=vec4(vK*r*r*r*uScale,1);}`;
    const BURST_IN = `uniform vec4 uF[${BURSTS * 3}];`;
    const BSPILL_V = BURST_IN + `out vec2 vQ;out vec3 vK;
void main(){vec4 A=uF[gl_InstanceID*3],C=uF[gl_InstanceID*3+1],D=uF[gl_InstanceID*3+2];vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;gl_Position=vec4(2,2,2,1);
 if(A.w<0.||A.w>2.5)return;vK=C.rgb*D.w*exp(-A.w*2.2);float r=C.w>2.5&&C.w<4.5?22.:62.;gl_Position=vec4(((A.xz+vQ*r-BOX.xy)/BOX.zw)*2.-1.,0,1);}`;
    // Fireworks and confetti. Every spark's path is worked out from its number and the burst's age, nothing is stored.
    // uF per burst: place + age, colour + kind (0 ball, 1 ring, 2 willow, 3 confetti, 4 fountain, 5 two colours, 6 slow gold rain, 7 a digit: speed holds its strokes), seed, speed, launch y, light
    const BURST_V = BURST_IN + `out vec2 vQ;out vec3 vK;out float vF;uniform float uFlip;
vec3 rnd(float i,float s){return vec3(h1(i*1.37+s),h1(i*2.11+s*1.7+4.),h1(i*3.73+s*.6+9.));}
vec3 path(float i,vec3 o,vec3 r,float k,float sp,float t,float seed){vec3 d;float g=4.5,drag=1.7;
 if(k>6.5){int m=int(sp+.5),n=0;for(int j=0;j<7;j++)n+=m>>j&1;int w=int(i)%n,s=0;float along=(floor(i/float(n))+r.x)*float(n)/${PER}.;for(int j=0;j<7;j++)if((m>>j&1)==1){if(w==0)s=j;w--;}
  vec2 a=s==0?vec2(-1,1):s==1?vec2(1,1):s==2?vec2(1,0):s==3?vec2(-1,-1):s==4?vec2(-1,0):s==5?vec2(-1,1):vec2(-1,0),b=s==0||s==3||s==6?vec2(2,0):vec2(0,-1);
  vec3 g=vec3((a+b*along)*vec2(6.2,10.2),0)+(vec3(r.z,fract(r.z*7.),fract(r.z*13.))-.5)*.7;float q=max(0.,t-2.);return o+g*(1.-exp(-t*5.))*(1.+t*.02)-vec3(0,q*q*(1.6+r.z*2.),0);}
 float z=r.x*2.-1.,a=r.y*6.2832;d=vec3(sqrt(1.-z*z)*cos(a),z,sqrt(1.-z*z)*sin(a))*(.82+.18*r.z);
 if(k>.5&&k<1.5){float h=h1(seed)*6.3;d=vec3(cos(a)*cos(h),sin(a)*.9,cos(a)*sin(h)+sin(a)*.4);}
 if(k>1.5&&k<2.5){g=9.;drag=2.1;}
 if(k>5.5){g=5.;drag=1.5;}
 if(k>2.5&&k<3.5){d=normalize(vec3(-.58,.81,0)+(r-.5)*.62)*(.45+.75*r.z);drag=2.4;g=5.;}
 if(k>3.5&&k<4.5){d=normalize(vec3((r.x-.5)*1.1,1.,(r.y-.5)*1.1))*(.3+r.z);g=22.;drag=1.;}
 float e=(1.-exp(-drag*t))/drag;vec3 p=o+d*sp*e;p.y-=k>2.5&&k<3.5?g*max(0.,t-.5):g*.5*t*t;
 if(k>2.5&&k<3.5)p+=vec3(sin(t*3.+r.x*40.),0,cos(t*2.6+r.y*40.))*.8*min(t,1.);return p;}
void main(){int b=gl_InstanceID/${PER},n=gl_InstanceID-b*${PER};vec4 A=uF[b*3],C=uF[b*3+1],D=uF[b*3+2];float i=float(n),t=A.w,k=C.w;
 vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;gl_Position=vec4(2,2,2,1);vF=0.;float life=k>2.5&&k<3.5?5.:k>1.5&&k<2.5?3.2:k>3.5&&k<4.5?1.6:k>6.5?4.:k>5.5?4.6:2.2;
 if(t<-1.3||t>life)return;vec3 r=rnd(i,D.x),p,q;float w=.42;
 if(t<0.){if(n>12)return;float u=1.+t/1.3-i*.018;if(u<0.)return;p=vec3(A.x+sin(u*9.+D.x)*.5,mix(D.z,A.y,1.-(1.-u)*(1.-u)),A.z);q=p-vec3(0,1.6,0);vK=vec3(1.,.75,.4)*1.4*exp(-i*.25);w=.3;}
 else{float f=t/life/(.75+.25*r.z);if(f>=1.)return;p=path(i,A.xyz,r,k,D.y,t,D.x);q=path(i,A.xyz,r,k,D.y,max(0.,t-(k>5.5&&k<6.5?.42:k>1.5&&k<2.5?.34:.17)),D.x);
  vec3 c=C.rgb;if(k>4.5&&k<5.5&&r.z>.5)c=c.gbr;if(k>5.5)w=.6;if(k>6.5){q=p-vec3(0,.6,0);w=1.;}if(k>2.5&&k<3.5){c=.5+.5*cos(6.2832*(r.x+vec3(0,.33,.67)));c=c*c*1.6;}
  float tw=f>.55?.45+.9*step(.4,h1(floor(uT*22.)+i)):1.;vK=mix(vec3(1.,.95,.85)*1.6,c*2.6,smoothstep(0.,.09,f))*(1.-f*f)*tw;if(k>5.5&&k<6.5)vK*=.5+1.1*step(.5,h1(floor(uT*16.+r.x*9.)+i));if(k>6.5)vK=c*2.1*(1.-f*f*f)*(.75+.5*sin(uT*9.+r.x*40.));
  if(k>2.5&&k<3.5){vF=3.+1.-smoothstep(.7,1.,f);vK=c*(.5+.6*abs(sin(t*6.+r.y*30.)));w=.6;float s=t*(2.+r.z*3.)+r.x*40.;q=p+vec3(cos(s),sin(s),0)*.5;}}
 if(n==0&&t>=0.&&t<.7&&(k<2.5||k>4.5)){vF=2.;vec4 c=uVP*vec4(A.xyz,1);c.xy+=vQ*(11.+t*26.)*uView.z*vec2(uView.y/uView.x,1);vK=C.rgb*1.1*exp(-t*5.);gl_Position=c;return;}
 vec4 a=uVP*vec4(p,1),e=uVP*vec4(q,1);if(a.w<1.||e.w<1.)return;float asp=uView.x/uView.y;
 vec2 d=(a.xy/a.w-e.xy/e.w)*vec2(asp,1);float l=length(d);d=l>1e-5?d/l:vec2(0,1);float s=max(w*uView.z/a.w*.5,1.1/uView.y)*(vF>.5?1.:1.6);
 vec4 c=vQ.y>0.?a:e;vec2 g=(vec2(-d.y,d.x)*vQ.x+d*vQ.y*.8)*s;c.xy+=g*vec2(1./asp,1)*c.w;gl_Position=c;}`;
    const BURST_F = `in vec2 vQ;in vec3 vK;in float vF;out vec4 o;void main(){if(vF>2.9){float a=.85*(vF-3.);o=vec4(sqrt(vK)*a,a);return;}if(vF>1.5){float r=length(vQ);o=vec4(vK*pow(max(0.,1.-r),2.5),0);return;}float a=(1.-vQ.x*vQ.x);a*=a*(.55+.45*vQ.y);o=vec4(1.-exp(-vK*a),0);}`;
    // The show's searchlights. uL = foot + length, direction + colour (0-1 along a short list)
    const BEAM_V = `uniform vec4 uL[16];uniform float uFlip;out vec2 vQ;out vec3 vK;
void main(){vec4 A=uL[gl_InstanceID*2],D=uL[gl_InstanceID*2+1];vQ=vec2(float(gl_VertexID&1)*2.-1.,gl_VertexID>>1);vec3 w=A.xyz+D.xyz*A.w*vQ.y;
 vec3 e=uEye*vec3(1,uFlip,1)-w,s=normalize(cross(D.xyz,e));w+=s*vQ.x*mix(.9,8.5,vQ.y);vK=mix(vec3(.62,.80,1.),uTint+.15,D.w)*uShow.x;gl_Position=uVP*vec4(w,1);}`;
    const BEAM_F = `in vec2 vQ;in vec3 vK;out vec4 o;void main(){float x=abs(vQ.x),y=vQ.y,a=(1.-smoothstep(0.,1.,x))*(.35+.65*exp(-x*x*9.))*pow(1.-y,1.35)*smoothstep(0.,.02,y);a=a*.5+exp(-y*26.)*(1.-x)*.8;o=vec4(sqrt(1.-exp(-vK*a*.42)),0);}`;
    // The twinkles over the player's own windows. uS = place, strength
    const STAR_V = `uniform vec4 uS[32];uniform float uSize;out vec2 vQ;out float vA;
void main(){vec4 A=uS[gl_InstanceID];vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;gl_Position=vec4(2,2,2,1);if(A.w<.01)return;float i=float(gl_InstanceID);
 float k=pow(.5+.5*sin(uT*2.1+i*2.4),3.);vA=A.w*(.88+.3*k);vec4 c=uVP*vec4(A.xyz,1);if(c.w<1.)return;
 float px=uSize*2./uView.y*c.w,s=max(px,min(.9*uView.z,px*3.))*(.85+.4*k);
 float r=.12*sin(uT*.9+i);vec2 q=mat2(cos(r),sin(r),-sin(r),cos(r))*vQ;c.xy+=q*s*vec2(uView.y/uView.x,1);c.z=-.98*c.w;gl_Position=c;}`;
    const STAR_F = `in vec2 vQ;in float vA;out vec4 o;void main(){vec2 q=abs(vQ);float r=length(q);
 float s=max(0.,1.-(sqrt(q.x)+sqrt(q.y))*(sqrt(q.x)+sqrt(q.y))),core=exp(-r*r*42.),halo=exp(-r*r*5.)*(1.-smoothstep(.8,1.,r));
 float body=smoothstep(0.,.13,s);vec3 c=vec3(1.,.20,.50)*halo*.62*(1.-body)+mix(vec3(1.,.30,.62),vec3(1.,.86,.93),smoothstep(.12,.5,s))*body+core;
 o=vec4(min(c,1.),min(1.,body+halo*.45))*min(vA,1.);}`; // covers what is behind it, or it would turn white over snow and lit windows
    // The outline round the window the camera has flown to
    const RIM_V = `uniform vec4 uP,uQ;out vec2 vQ;out vec2 vS;void main(){vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vS=uQ.zw*.5+1.5;vec2 q=vQ*vS;vec3 w=uP.xyz+vec3(uQ.y,0,-uQ.x)*q.x+vec3(0,q.y,0)+vec3(uQ.x,0,uQ.y)*.12;
 vec4 c=uVP*vec4(w,1),e=uVP*vec4(w+normalize(uEye-w)*.8,1);c.z=e.z/e.w*c.w;gl_Position=c;}`;
    const RIM_F = `in vec2 vQ;in vec2 vS;uniform vec4 uP;uniform vec3 uCol;out vec4 o;
void main(){vec2 q=abs(vQ*vS)-(vS-1.5)-.12;float d=length(max(q,0.))+min(max(q.x,q.y),0.),b=.5+.5*sin(uT*2.6),w=fwidth(d);
 float t=max(.036,w*1.2),line=1.-smoothstep(t,t+w*1.2,abs(d-.03)),halo=d>0.?exp(-d*2.9)*(1.-smoothstep(.9,1.3,d)):0.;
 o=vec4(min(vec3(1),mix(uCol,vec3(1),.45)*line+uCol*halo*(.55+.25*b))*uP.w,0);}`;
    const SNOW_V = `layout(location=0)in vec4 aA;uniform vec3 uAt;uniform float uSpan;out float vA;
void main(){float z=aA.w;vec3 v=vec3(1.1+sin(uT*.13)*.5,-3.2-z*2.2,.5),p=fract(aA.xyz+(v*uT-uAt)/uSpan)*uSpan-uSpan*.5;p+=uAt+vec3(sin(uT*.9+z*40.),0,cos(uT*.7+z*31.))*.7;
 vec4 c=uVP*vec4(p,1);gl_Position=c;float s=(.20+.22*z)*uView.y*uView.z*.5/c.w;gl_PointSize=clamp(s,1.4,14.);vA=(s<1.4?s/1.4:1.)*smoothstep(3.,14.,c.w)*smoothstep(.5,.4,abs(p.y-uAt.y)/uSpan)*(s>9.?.35:.75);}`;
    const SNOW_F = `in float vA;out vec4 o;void main(){float r=length(gl_PointCoord-.5)*2.;o=vec4(vec3(.62,.74,1.)*vA*smoothstep(1.,.3,r)*(.35+.65*uMood.x),0);}`;
    const SKY_V = `uniform vec3 uX,uY,uZ;out vec3 vD;void main(){vec2 q=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);vD=uX*q.x+uY*q.y+uZ;gl_Position=vec4(q,1.,1.);}`;
    const SKY_F = `in vec3 vD;out vec4 o;uniform float uAurora,uFine;
const vec3 MO=vec3(-.2800,.1080,-.9539);
void main(){vec3 d=normalize(vD);vec3 c=sky(d);float az=atan(d.x,-d.z),el=asin(clamp(d.y,-1.,1.));
 vec2 g=vec2(az*cos(el),el)*95.,i=floor(g),f=fract(g)-.5;float r=h2(i+400.);
 if(r>.80){vec2 q=(vec2(h2(i+31.),h2(i+77.))-.5)*.7;float s=(r-.80)*5.,e=length(f-q)*uView.y*uView.z/190.;c+=mix(vec3(.6,.75,1.),vec3(1.,.9,.75),h2(i+9.))*(.08+.9*s*s*s)*exp(-e*e*(1.3-s*.7))*(.75+.25*sin(uT*(1.+r*3.)+r*90.))*smoothstep(.0,.08,el);}
 float m=dot(d,MO)>0.?length(cross(d,MO)):2.,px=.9/(uView.y*uView.z);
 vec3 ma=normalize(cross(vec3(0,1,0),MO)),mb=cross(MO,ma);vec2 mq=vec2(dot(d,ma),dot(d,mb))/.025;
 float face=.62+.38*smoothstep(.25,.6,vn(mq*2.3+11.));
 c+=vec3(.95,.97,1.)*smoothstep(.025+px,.025-px,m)*face*.62+vec3(.10,.16,.30)*exp(-m*19.)*.6+vec3(.03,.05,.10)*exp(-m*5.);
 if(uAurora>.003){vec3 a=vec3(0);for(int k=0;k<3;k++){float n=float(k),y0=.082+n*.034+.026*sin(az*(2.3+n)+uT*.05+n*2.)+.018*sin(az*7.+uT*.11+n);float h=el-y0;
   float ray=.25+.95*pow(vn(vec2(az*(46.+n*13.)+uT*.35,n*7.+uT*.06)),1.5),wave=.35+.65*vn(vec2(az*3.-uT*.06,n*3.+uT*.03));
   float v=smoothstep(-.012,.012,h)*exp(-max(h,0.)*(15.+n*4.));a+=mix(vec3(.05,.95,.50),vec3(.42,.20,.95),clamp(h*7.+n*.18,0.,1.))*v*ray*wave;}
  c+=a*.34*uAurora;}
 o=vec4(finish(c),1);}`;
    const PANEL_V = `layout(location=0)in vec3 aP;layout(location=1)in vec2 aQ;out vec2 vQ;out vec3 vW;void main(){vQ=aQ;vW=aP;gl_Position=uVP*vec4(aP,1);}`;
    const PANEL_F = `in vec2 vQ;in vec3 vW;out vec4 o;uniform sampler2D uText;uniform float uGlow;void main(){float a=texture(uText,vQ).r;vec3 c=mix(vec3(.012,.026,.075),vec3(1.,.97,.9)*1.25,a)*uGlow;o=vec4(finish(c),1);}`;
    const DEPTH_V = `layout(location=0)in vec3 aP;uniform mat4 uSh;void main(){gl_Position=uSh*vec4(aP,1);}`;
    const DEPTH_F = `void main(){}`;
    const AO_V = `out vec2 vQ;void main(){vQ=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);gl_Position=vec4(vQ*2.-1.,0,1);}`;
    const AO_F = `in vec2 vQ;out vec4 o;uniform mat4 uSh;uniform sampler2D uHigh;uniform sampler2DShadow uShadow;uniform float uPart;uniform vec4 uGrid;
void main(){vec2 p=BOX.xy+vQ*BOX.zw;float y=max(texture(uHigh,(p-uGrid.xy)/uGrid.zw).r,-1.2);vec4 s=uSh*vec4(p.x,y+.7,p.y,1);o=vec4(vec3(texture(uShadow,s.xyz*.5+.5-vec3(0,0,.002))*uPart),1);}`;

    // ---- one town on one canvas ----
    function create(canvas, opts) {
        opts = opts || {};
        const want = { alpha: false, antialias: !opts.low, stencil: !opts.low, depth: true, powerPreference: opts.low ? "default" : "high-performance", preserveDrawingBuffer: false };
        let gl = null;
        try { gl = canvas.getContext("webgl2", want); } catch (e) { }
        if (!gl) return null;
        const info = gl.getExtension("WEBGL_debug_renderer_info"), gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
        const soft = /swiftshader|llvmpipe|software|basic render/i.test(gpu);
        const low = !!opts.low || soft, calm = !!opts.reducedMotion;
        // Drawing quality, lowered when frames are late: 3 everything, 2 fewer pixels, 1 no reflection either, 0 fewer still
        let quality = low ? (soft ? 0 : 1) : 3;
        try { build(low, Infinity); } catch (e) { console.warn("town", e); return null; }
        const T = model;

        let R = null; // everything on the GPU
        let lost = false, dead = false, running = false, raf = 0, last = 0, time = 0;
        const S = { lit: new Array(8).fill(false), windows: 0, step: 0, clock: "", locked: false };
        const glow = new Float32Array(24), bones = new Float32Array(BONES * 12);
        const kick = new Float32Array(8); // extra brightness while a landmark switches on
        let mode = "idle", modeT = 0, wave = 999, master = 1, mood = 0.7, pulse = 0, aurora = 0, hover = -1, focused = null, pop = [0, 0, 99, 1];
        const flash = [0, 0, 0];
        const mine = []; // the player's own windows: { k, a: strength of its twinkle, y: how far it has risen from the window to the roof, seen }
        let win = null, flight = null, sway = 1, tested = 0; const NOTHING = [], veil = { list: NOTHING, a: 0, off: false, gone: new Uint8Array(T.things.length) }; // win: the window the camera is at, with its solved pose. veil: what stands aside for it
        const pick = [-1, 0, 0]; // the visited window, how much it shines, how much the others step back
        const carPos = [null, null, null, null], own = [null, null, null, null]; // own: the cars setCar was given
        const show = { on: 0, n: 0, per: 0.5, ext: -9, auto: 0, acts: [0, 0, 0, 0], ring: [9, 9, 9, 9], tint: [1, 0.8, 0.45], to: [1, 0.8, 0.45], hit: new Float32Array(8), fired: 0, wide: 1, mid: 0, digits: false, crown: false };
        const beams = new Float32Array(64), starAt = new Float32Array(128), burstData = new Float32Array(BURSTS * 12);
        const bursts = Array.from({ length: BURSTS }, () => ({ t: 99, d: new Float32Array(12) })); let nextBurst = 0;
        const due = []; // [seconds from now, function]
        const carAt = [0, 0.27, 0.55, 0.8].map((f) => f * T.road.total); let trainAt = 1.1, clockShown = null;
        const HOME = { x: 0, y: 0, z: -8, d: 217, yaw: 0, pit: 0.285, up: 35, tv: 0 };
        let pose = null, pan = { x: 0, z: 0 }, zoomed = 1, orbit = 0, inset = { left: 0, right: 0, top: 0, bottom: 0 }, shift = [0, 0], cam = null;
        let W = 1, H = 1, cssW = 1, cssH = 1, frameTime = 0;
        const perf = { fps: 0, draws: 0, tris: 0, slow: 0, n: 0, sum: 0, ms: 0 };

        // ---- GPU set-up ----
        let made = []; // for dispose
        const keep = (kind, x) => { made.push([kind, x]); return x; };
        function program(vs, fs) {
            const p = keep("Program", gl.createProgram());
            for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, HEAD_F + fs]]) { const h = gl.createShader(t); gl.shaderSource(h, HEAD + s); gl.compileShader(h); gl.attachShader(p, h); gl.deleteShader(h); }
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("town shader: " + gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join(" "));
            const u = {};
            for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); if (a) u[a.name.replace("[0]", "")] = gl.getUniformLocation(p, a.name); }
            return { p, u };
        }
        function buffer(data) { const b = keep("Buffer", gl.createBuffer()); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
        function layout(data, stride, attrs, each) {
            const v = keep("VertexArray", gl.createVertexArray()); gl.bindVertexArray(v); buffer(data);
            attrs.forEach(([n, type, norm, off], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, stride, off); if (each) gl.vertexAttribDivisor(i, 1); });
            gl.bindVertexArray(null); return v;
        }
        function mesh(m) {
            const F = gl.FLOAT, U = gl.UNSIGNED_BYTE;
            return { v: layout(m.data(), 24, [[3, F, false, 0], [3, gl.BYTE, true, 12], [1, U, true, 15], [4, U, true, 16], [4, U, false, 20]]), n: m.n };
        }
        function texture(w, h, inner, fmt, type, data, filter) {
            const t = keep("Texture", gl.createTexture()); gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, type, data);
            for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
            return t;
        }
        function target(tex, depth) { const f = keep("Framebuffer", gl.createFramebuffer()); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, depth ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); if (depth) gl.drawBuffers([gl.NONE]); return f; }
        // Looks at the town from direction d and fits all of it.
        function sunView(d) {
            const v = lookAt(mad([0, 0, -4], d, 300), [0, 0, -4]).m, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
            for (const x of [MAP[0], MAP[0] + MAP[2]]) for (const z of [MAP[1], MAP[1] + MAP[3]]) for (const y of [-3, 60]) { const p = point(v, [x, y, z]); p.forEach((q, i) => { lo[i] = Math.min(lo[i], q); hi[i] = Math.max(hi[i], q); }); }
            const o = [2 / (hi[0] - lo[0]), 0, 0, 0, 0, 2 / (hi[1] - lo[1]), 0, 0, 0, 0, -2 / (hi[2] - lo[2] + 80), 0, -(hi[0] + lo[0]) / (hi[0] - lo[0]), -(hi[1] + lo[1]) / (hi[1] - lo[1]), (hi[2] + lo[2]) / (hi[2] - lo[2] + 80), 1];
            return mul(o, v);
        }
        function setup() {
            made = [];
            const g = {}, half = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
            g.mesh = program(MESH_V, SURF + MESH_F); g.ice = program(MESH_V, SURF + ICE_F); g.win = program(WIN_V, WIN_F);
            g.glow = program(GLOW_V, GLOW_F); g.spill = program(SPILL_V, SPILL_F); g.bspill = program(BSPILL_V, SPILL_F); g.burst = program(BURST_V, BURST_F);
            g.snow = program(SNOW_V, SNOW_F); g.sky = program(SKY_V, SKY_F); g.panel = program(PANEL_V, PANEL_F); g.beam = program(BEAM_V, BEAM_F); g.star = program(STAR_V, STAR_F); g.rim = program(RIM_V, RIM_F);
            const depth = program(DEPTH_V, DEPTH_F), ao = program(AO_V, AO_F);
            g.still = mesh(T.still); g.moving = mesh(T.moving); g.far = mesh(T.far); g.water = mesh(T.ice);
            const F = gl.FLOAT;
            g.winV = layout(T.wins, 48, [[4, F, false, 0], [4, F, false, 16], [4, F, false, 32]], true); g.winB = made[made.length - 1][1];
            g.lightV = layout(T.lights, 68, [[4, F, false, 0], [4, F, false, 16], [4, F, false, 32], [4, F, false, 48], [1, F, false, 64]], true); g.lightB = made[made.length - 1][1];
            g.none = keep("VertexArray", gl.createVertexArray());
            const rs = seeded(5), fl = new Float32Array(4 * 2600).map(() => rs()); g.snowV = layout(fl, 16, [[4, F, false, 0]]);
            const pv = []; // the clock's text, on three sides
            for (const yaw of [0, Math.PI / 2, -Math.PI / 2]) { const m = mul(move(TOWER[0], 25, TOWER[1]), rotY(yaw)), z = yaw ? 6.75 : 7.66, w = yaw ? 5.4 : 8.8, h = yaw ? 1.8 : 2.45; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) pv.push(...point(m, [x * w, y * h, z]), x * 0.5 + 0.5, 0.5 - y * 0.5); }
            g.panelV = layout(new Float32Array(pv), 20, [[3, F, false, 0], [2, F, false, 12]]);
            g.text = texture(1, 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1), gl.LINEAR); clockShown = null;

            const ls = low ? 256 : 512;
            g.scale = half ? 1 : 0.25;
            g.light = half ? texture(ls, ls, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR) : texture(ls, ls, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR);
            g.lightF = target(g.light); g.ls = ls;
            // Moon shadows and the shade under things never change, so they are drawn once, here.
            const ss = low ? 1024 : 3072;
            const shadowMap = (n) => { const t = texture(n, n, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); return t; };
            const cast = (f, n, m) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, n, n); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(depth.p); gl.uniformMatrix4fv(depth.u.uSh, false, m); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); gl.bindVertexArray(g.still.v); gl.drawArrays(gl.TRIANGLES, 0, g.still.n); gl.disable(gl.POLYGON_OFFSET_FILL); };
            g.shadow = shadowMap(ss); g.sunM = sunView(MOON); const sf = target(g.shadow, true); cast(sf, ss, g.sunM); gl.deleteFramebuffer(sf);
            const an = low ? 256 : 512, tn = low ? 512 : 1024, dirs = low ? 10 : 28;
            const tmp = shadowMap(tn), tf = target(tmp, true), high = texture(GW, GD, gl.R16F, gl.RED, gl.FLOAT, heights, gl.LINEAR);
            g.ao = texture(an, an, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR); const af = target(g.ao);
            gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
            for (let i = 0; i < dirs; i++) {
                const y = 0.25 + 0.72 * (i + 0.5) / dirs, a = i * 2.39996, r = Math.sqrt(1 - y * y), m = sunView([Math.cos(a) * r, y, Math.sin(a) * r]);
                cast(tf, tn, m);
                gl.bindFramebuffer(gl.FRAMEBUFFER, af); gl.viewport(0, 0, an, an); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(ao.p);
                gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tmp); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, high);
                gl.uniform1i(ao.u.uShadow, 0); gl.uniform1i(ao.u.uHigh, 1); gl.uniformMatrix4fv(ao.u.uSh, false, m); gl.uniform1f(ao.u.uPart, 1.02 / dirs); gl.uniform4f(ao.u.uGrid, GX, GZ, GW * GS, GD * GS);
                gl.bindVertexArray(g.none); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
            }
            for (const f of [tf, af]) gl.deleteFramebuffer(f); gl.deleteTexture(tmp); gl.deleteTexture(high); gl.deleteProgram(depth.p); gl.deleteProgram(ao.p);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null);
            g.car = program(CAR_V, SURF + CAR_F); g.cars = own.map((c) => c && loadCar(c));
            R = g; paint(mine.map((m) => m.k)); if (veil.off) { veil.off = false; hide(true); }
        }
        function loadCar(c) {
            const from = made.length, v = layout(c.data, 40, [[3, gl.FLOAT, false, 0], [3, gl.FLOAT, false, 12], [2, gl.FLOAT, false, 24], [4, gl.UNSIGNED_BYTE, true, 32], [4, gl.UNSIGNED_BYTE, true, 36]]);
            const t = keep("Texture", gl.createTexture()); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c.paint); gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.activeTexture(gl.TEXTURE0);
            return { v, t, n: c.data.byteLength / 40, second: c.second, made: made.slice(from) };
        }
        // Gives windows the player's colour, or their own back.
        const ROSE = [1, 0.09, 0.19];
        function paint(list) {
            if (!R) return;
            for (const k of list) {
                const w = T.wins.slice(k * 12, k * 12 + 12), i = T.winLight + k, l = T.lights.slice(i * 17, i * 17 + 17);
                if (mine.some((m) => m.k === k)) { w.set(ROSE, 8); w[11] += 2; l.set(ROSE, 4); l[3] = 7.5; l[7] = 0.8; l[10] = 1; l[13] = 8; l[14] *= 1.9; }
                if (veil.gone[T.homes[k].id]) w[6] = w[7] = l[7] = l[14] = 0;
                gl.bindBuffer(gl.ARRAY_BUFFER, R.winB); gl.bufferSubData(gl.ARRAY_BUFFER, k * 48, w);
                gl.bindBuffer(gl.ARRAY_BUFFER, R.lightB); gl.bufferSubData(gl.ARRAY_BUFFER, i * 68, l);
            }
        }
        // The lights and windows of what steps aside go out, or come back.
        function hide(off) {
            if (veil.off === off) return; veil.off = off; veil.gone.fill(0); if (off) for (const o of veil.list) veil.gone[o.id] = 1;
            if (!R) return;
            for (const o of veil.list) {
                const l = T.lights.slice(o.l0 * 17, o.l1 * 17); if (off) for (let i = 0; i < l.length; i += 17) l[i + 7] = l[i + 14] = 0;
                if (l.length) { gl.bindBuffer(gl.ARRAY_BUFFER, R.lightB); gl.bufferSubData(gl.ARRAY_BUFFER, o.l0 * 68, l); } paint(o.wins);
            }
        }

        const pad = document.createElement("canvas"); let fontReady = false;
        function drawText() {
            if (clockShown === S.clock + fontReady || !R) return;
            clockShown = S.clock + fontReady; pad.width = 512; pad.height = 144;
            const c = pad.getContext("2d"), s = String(S.clock || ""); c.fillStyle = "#000"; c.fillRect(0, 0, 512, 144); c.fillStyle = "#fff"; c.textBaseline = "middle";
            let px = 118; c.font = px + "px ForcedSquare, Arial, sans-serif"; px = Math.min(px, px * 474 / Math.max(1, c.measureText(s.replace(/\d/g, "0")).width)); c.font = px + "px ForcedSquare, Arial, sans-serif";
            // digits sit in equal slots, so a running clock does not shake
            const slot = c.measureText("0").width, w = [...s].map((q) => /\d/.test(q) ? slot : c.measureText(q).width); let x = 256 - w.reduce((a, b) => a + b, 0) / 2;
            [...s].forEach((q, i) => { c.fillText(q, x + (w[i] - c.measureText(q).width) / 2, 76); x += w[i]; });
            gl.bindTexture(gl.TEXTURE_2D, R.text); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, pad);
        }
        if (document.fonts && document.fonts.load) document.fonts.load("40px ForcedSquare").then(() => { fontReady = true; }, () => { });

        // ---- size and camera ----
        function resize() {
            cssW = Math.max(1, canvas.clientWidth || canvas.width); cssH = Math.max(1, canvas.clientHeight || canvas.height);
            const dpr = Math.min(window.devicePixelRatio || 1, quality === 3 ? 2 : quality === 2 ? 1.25 : 1), k = quality === 0 ? 0.6 : 1;
            const most = quality === 3 ? 2560 * 1440 : 1920 * 1080, area = Math.min(1, Math.sqrt(most / (cssW * cssH * dpr * dpr)));
            const w = Math.max(1, Math.round(cssW * dpr * k * area)), h = Math.max(1, Math.round(cssH * dpr * k * area));
            if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
            W = w; H = h;
        }
        function area() {
            const w = Math.max(cssW * 0.25, cssW - inset.left - inset.right), h = Math.max(cssH * 0.25, cssH - inset.top - inset.bottom);
            return { w, h, x: (inset.left + (cssW - inset.right)) / 2, y: (inset.top + (cssH - inset.bottom)) / 2, a: w / h };
        }
        function wanted() {
            const f = area(), full = cssH / f.h;
            if (mode === "dark") return { x: 0, y: 0, z: -12, d: 150, yaw: 0, pit: 0.17, up: 32, tv: clamp(0.2 / f.a, 0.24, 0.42) * full };
            if (win) {
                if (!win.pose) solve(win, f.a);
                const s = win.pose; return { x: s.x, y: s.y, z: s.z, d: s.d * zoomed, yaw: s.yaw + orbit, pit: s.pit, up: 0, tv: s.tv * full };
            }
            if (focused !== null) {
                const l = LAND[focused], c = l.cam, tall = clamp(1.25 / f.a, 0.9, 1.35);
                return { x: l.p[0] + (l.hit[0][0] + l.hit[l.hit.length - 1][0]) / 2, y: ground(l.p[0], l.p[1]), z: l.p[1], d: c[0] * zoomed * tall, yaw: c[1] + orbit, pit: c[2], up: c[3], tv: 0.33 * full };
            }
            const tv = clamp(0.54 / f.a, 0.28, 0.42), wide = HOME.d * zoomed * tv * f.a, room = Math.max(0, 112 - wide * 0.93);
            pan.x = clamp(pan.x, -room, room); pan.z = clamp(pan.z, -48 * (1.15 - zoomed), 34 * (1.15 - zoomed));
            const sky = calm ? 0 : smooth(0, 1, show.on) * 5; // the show needs a little more of it
            return { x: pan.x, y: 0, z: HOME.z + pan.z, d: HOME.d * zoomed, yaw: 0, pit: HOME.pit, up: mix(12, HOME.up, clamp((zoomed - 0.4) / 0.6)) + sky, tv: tv * full };
        }
        function eyeOf(p, yaw, pit) {
            const e = [p.x + p.d * Math.sin(yaw) * Math.cos(pit), p.y + p.d * Math.sin(pit), p.z + p.d * Math.cos(yaw) * Math.cos(pit)];
            e[1] = Math.max(e[1], ground(e[0], e[2]) + 3.5, 2.5); return e;
        }
        // The turning wheel is not among the still things: does a line go through it?
        const wheelBetween = (a, b) => { const [x, y, z] = T.HUB, t = (z - a[2]) / (b[2] - a[2] || 1e-6); return t > 0 && t < 1 && Math.hypot(mix(a[0], b[0], t) - x, mix(a[1], b[1], t) - y) < T.RW + 3; };
        // Finds the best place to look at a window from: nothing in front of it, its building large, seen from the front and a little aside.
        function solve(o, a) {
            const i = o.k * 12, W = T.wins, p = [W[i], W[i + 1], W[i + 2]], nx = W[i + 4], nz = W[i + 5], hw = W[i + 6] * 0.42, hh = W[i + 7] * 0.42, b = T.homes[o.k], face = Math.atan2(nx, nz), tall = b.h > 16;
            const frame = clamp(Math.max(tall ? b.h * 0.6 : b.h * 1.42, Math.max(b.w, b.d) * 1.25 / a), 15, tall ? 21 : 20), side = tall ? 0.35 : 0.45;
            const at = { x: mix(p[0], b.x, side), y: tall ? clamp(p[1], b.y + frame * 0.3, Math.max(b.y + frame * 0.3, b.y + b.h - frame * 0.22)) : mix(p[1], b.y + b.h * 0.46, 0.5), z: mix(p[2], b.z, side) };
            const spots = [[0, 0], [-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [p[0] + nz * u + nx * 0.4, p[1] + v, p[2] - nx * u + nz * 0.4]), N = T.things.length;
            // Takes away what hides the window from e. False if something is in the way that can't go.
            const clear = (e, spots, gone, list) => {
                if (wheelBetween(spots[0], e) || Math.abs(e[2] - T.HUB[2]) < 5 && Math.hypot(e[0] - T.HUB[0], e[1] - T.HUB[1]) < T.RW + 5) return false;
                for (const q of spots) for (let i = 0; ; i++) {
                    if (T.cast(q[0], q[1], q[2], e[0], e[1], e[2], true, gone) === Infinity) break;
                    const t = T.cast.hit; if (t < 0 || t === b.id || i > 8) return false; gone[t] = 1; list.push(T.things[t]);
                }
                return true;
            };
            const cost = (list) => list.reduce((n, t) => n + (t.tree ? 0.05 : 0.2), 0), found = [];
            const upper = [[p[0] + nx * 0.4, p[1] + hh, p[2] + nz * 0.4], spots[3], spots[4]]; // some stand half in the snow
            for (const [spots2, nears] of [[spots, [1, 1.3, 0.75]], [upper, [1, 1.3, 0.75]], [spots, [0.52, 0.36, 0.24]], [upper.slice(0, 1), [1, 0.75, 0.5, 0.3]], [[[p[0] + nx * 0.4, Math.max(p[1], ground(p[0] + nx * 0.4, p[2] + nz * 0.4)) + 2, p[2] + nz * 0.4]], [1, 1.3, 0.75]]]) if (!found.length) { o.deep = spots2.length === 1 && nears.length === 3; for (const near of nears) for (const off of [0.32, -0.32, 0.14, -0.14, 0.52, -0.52, 0.75, -0.75, 1.02, -1.02]) for (const pit of [0.13, 0.22, 0.05, 0.33, 0.48, 0.66]) {
                const yaw = face + off, d = frame / 0.6 * near, c = Math.min(1, near * 1.35), q = { x: mix(p[0], at.x, c), y: mix(p[1], at.y, c), z: mix(p[2], at.z, c), d, yaw, pit, tv: Math.min(0.42, frame / 2 / d) }, e = eyeOf(q, yaw, pit), gone = new Uint8Array(N), list = [];
                if (!clear(e, spots2, gone, list) || !clear(eyeOf(q, yaw - 0.05, pit), spots2.slice(0, 1), gone, list) || !clear(eyeOf(q, yaw + 0.05, pit), spots2.slice(0, 1), gone, list)) continue;
                found.push({ q, e, gone, list, s: -cost(list) - Math.abs(Math.abs(off) - 0.3) * 0.7 - Math.abs(pit - 0.18) * 0.9 - Math.abs(1 - near) * 0.5 - Math.abs(yaw) * 0.12 });
            } }
            found.sort((x, y) => y.s - x.s);
            let best = null, top = -1e9;
            for (const c of found.slice(0, 32)) { // what fills the picture
                const e = c.e, v = lookAt(e, [c.q.x, c.q.y, c.q.z]), tv = c.q.tv, far = Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2]), r = Math.max(b.w, b.d) * 0.62; let s = c.s + cost(c.list);
                for (let y = -3; y <= 3; y++) for (let x = -5; x <= 5; x++) {
                    const u = x / 5 * 0.94 * tv * a, w = y / 3 * 0.92 * tv, d = norm([0, 1, 2].map((k) => v.x[k] * u + v.y[k] * w - v.z[k])), mid = Math.abs(x) < 4 && Math.abs(y) < 3;
                    let m = 0; for (let i = 0; i < 8; i++) {
                        m = T.cast(e[0], e[1], e[2], e[0] + d[0] * 150, e[1] + d[1] * 150, e[2] + d[2] * 150, false, c.gone); const t = T.cast.hit;
                        if (m < far * (mid ? 0.86 : 0.6) && t >= 0 && t !== b.id) { c.gone[t] = 1; c.list.push(T.things[t]); } else break;
                    }
                    if (Math.abs(e[0] + d[0] * m - b.x) < r && Math.abs(e[2] + d[2] * m - b.z) < r) s += 0.011; else if (m < far * 0.8) s -= (m < far * 0.55 ? 0.08 : 0.018) * (mid ? 1.6 : 1);
                }
                for (const [x, y, z] of [[2.5, 0, 0], [-2.5, 0, 0], [0, 0, 2.5], [0, 0, -2.5], [0, 45, 0]]) for (let i = 0; i < 4 && T.cast(e[0], e[1], e[2], e[0] + x, e[1] + y, e[2] + z, true, c.gone) < 99; i++) { // room for the camera, and to fly in from above
                    const t = T.cast.hit; if (t < 0 || t === b.id) { s -= 0.2; break; } c.gone[t] = 1; c.list.push(T.things[t]);
                }
                s -= cost(c.list);
                if (s > top) { top = s; best = c; }
            }
            o.aside = best ? best.list : []; best = best ? best.q : { x: p[0], y: p[1], z: p[2], d: 9, yaw: face, pit: 0.3, tv: 0.42 };
            o.a = a; o.pose = best; o.score = top;
        }
        // A flight between two poses: the eye goes up, across and down again, just high enough to miss everything on the way.
        function along(f, to, u) {
            const m = clamp((u - f.wait) / (1 - 2 * f.wait)), e = m * m * m * (m * (m * 6 - 15) + 10), h = 1 - Math.pow(2 * smooth(0, 1, u) - 1, 4), a = f.from, look = mix3([a.x, a.y + a.up, a.z], [to.x, to.y + to.up, to.z], e), eye = mix3(f.eye, eyeOf(to, to.yaw, to.pit), e); eye[1] += f.lift * h;
            const v = sub(eye, look), d = Math.hypot(...v) || 1; return { x: look[0], y: look[1], z: look[2], d, yaw: Math.atan2(v[0], v[2]), pit: Math.asin(v[1] / d), up: 0, tv: mix(a.tv, to.tv, e) };
        }
        const TRIES = [[0, 0], [8, 0], [16, 0], [26, 0], [40, 0], [60, 0], [80, 0], [26, 0.2], [50, 0.2], [80, 0.2], [50, 0.32], [90, 0.32], [120, 0.32]]; // height, share of the time spent going only up, and only down
        function fly() {
            const from = Object.assign({}, pose), to = wanted(), a = eyeOf(from, from.yaw, from.pit), b = eyeOf(to, to.yaw, to.pit), gone = veil.gone.slice(), f = { from, eye: a, lift: 0, wait: 0, t: 0 };
            if (calm) { // a cut, no swoop through the town
                pose = to; flight = null; hide(false); veil.list = win ? win.aside : NOTHING; veil.a = veil.list.length ? 1 : 0; if (veil.a) hide(true); return;
            }
            if (win) for (const o of win.aside) gone[o.id] = 1;
            const free = (p, q) => T.cast(p[0], p[1], p[2], q[0], q[1], q[2], true, gone) === Infinity && !wheelBetween(p, q);
            let best = null, least = 99;
            for (const [lift, wait] of TRIES) {
                let last = a, hits = 0; f.lift = lift; f.wait = wait;
                for (let i = 1; i <= 30 && hits < least; i++) { const o = along(f, to, i / 30), e = eyeOf(o, o.yaw, o.pit), x = Math.cos(o.yaw) * 2, z = Math.sin(o.yaw) * -2; if (!(free(last, e) && (i > 27 || i < 3 || free([e[0] - x, e[1], e[2] - z], [e[0] + x, e[1], e[2] + z]) && free([e[0], e[1] + 2, e[2]], [e[0], e[1] - 2, e[2]])))) hits++; last = e; }
                if (hits < least) { least = hits; best = [lift, wait]; if (!hits) break; }
            }
            [f.lift, f.wait] = best;
            f.dur = clamp(0.9 + (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) + f.lift) / 120, 1.1, 2.4) * (1 + f.wait * 0.6); flight = f;
        }
        const PATH = [ // the reveal's flight: seconds, then a camera pose
            [0, { x: 1, y: 0, z: -12, d: 62, yaw: 0.62, pit: 0.06, up: 26, tv: 0.36 }], [2.1, { x: -8, y: 0, z: -4, d: 58, yaw: -0.5, pit: 0.13, up: 15, tv: 0.4 }], [3.7, { x: 14, y: 0, z: -8, d: 108, yaw: -0.16, pit: 0.2, up: 20, tv: 0.36 }], [6, null],
        ];

        function aim(dt) {
            const f = area();
            if (win && win.pose && Math.abs(f.a / win.a - 1) > 0.15) { win.pose = null; fly(); } // a panel opened or the window was resized: another place suits better
            const want = wanted();
            if (mode === "reveal" && !calm) {
                let i = 0; while (i < PATH.length - 2 && PATH[i + 1][0] < modeT) i++;
                const P = (k) => PATH[clamp(k, 0, PATH.length - 1)][1] || want, q = clamp((modeT - PATH[i][0]) / (PATH[i + 1][0] - PATH[i][0])), q2 = q * q, q3 = q2 * q, o = {};
                const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2), last = i === PATH.length - 2;
                for (const k in want) { const m1 = i ? (p2[k] - p0[k]) / 2 : 0, m2 = last ? 0 : (p3[k] - p1[k]) / 2; o[k] = (2 * q3 - 3 * q2 + 1) * p1[k] + (q3 - 2 * q2 + q) * m1 + (3 * q2 - 2 * q3) * p2[k] + (q3 - q2) * m2; }
                pose = o;
            } else if (!pose) pose = Object.assign({}, want);
            else if (flight) { flight.t += dt; const u = clamp(flight.t / flight.dur); pose = u < 1 ? along(flight, want, u) : Object.assign({}, want); if (u >= 1) flight = null; }
            else { const k = 1 - Math.exp(-dt * (mode === "dark" ? 1.2 : 3.6)); for (const q in want) pose[q] = mix(pose[q], want[q], k); }
            const sx = f.x / cssW * 2 - 1, sy = 1 - f.y / cssH * 2, k = 1 - Math.exp(-dt * 5); shift[0] = mix(shift[0], sx, k); shift[1] = mix(shift[1], sy, k);
            sway += ((calm || mode === "reveal" ? 0 : win ? 0.8 : focused === null ? 1 : 1.6) - sway) * k;
            const yaw = pose.yaw + Math.sin(time * 0.11) * 0.035 * sway, pit = pose.pit + Math.sin(time * 0.083 + 1) * 0.008 * sway;
            cam = camera(pose, yaw, pit, shift, cssW / cssH);
        }
        function camera(p, yaw, pit, shift, a) {
            const eye = eyeOf(p, yaw, pit), v = lookAt(eye, [p.x, p.y + p.up, p.z]), tv = p.tv, th = tv * a, n = 1.5, fr = 900;
            const P = [1 / th, 0, 0, 0, 0, 1 / tv, 0, 0, -shift[0], -shift[1], (fr + n) / (n - fr), -1, 0, 0, 2 * fr * n / (n - fr), 0];
            return { eye, v, tv, th, vp: mul(P, v.m) };
        }
        function project(p) { const m = cam.vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; const q = point(m, p); return { x: (q[0] / w * 0.5 + 0.5) * cssW, y: (0.5 - q[1] / w * 0.5) * cssH, w, r: cssH / (2 * cam.tv * w) }; }

        // Can a point be seen? Lamp posts and strings of lights don't count, so two of three rays have to be stopped.
        function seen(x, y, z, sx, sz) {
            const e = cam.eye, c = (k) => T.cast(x + sx * k, y, z + sz * k, e[0], e[1], e[2], true, veil.gone) === Infinity, a = c(0), b = c(-1);
            return a === b ? a : c(1);
        }
        function winSeen(k) { if (veil.gone[T.homes[k].id]) return false; const i = k * 12, w = T.wins, nx = w[i + 4], nz = w[i + 5], s = w[i + 6] * 0.36; return seen(w[i] + nx * 0.4, w[i + 1], w[i + 2] + nz * 0.4, nz * s, -nx * s); }
        const facing = (i) => { const w = T.wins, e = cam.eye; return (e[0] - w[i]) * w[i + 4] + (e[2] - w[i + 2]) * w[i + 5] > 0.3; };
        const known = (k) => Number.isInteger(k) && k >= 0 && k < GOAL;

        // ---- what happens in the town ----
        const LIFE = [2.2, 2.2, 3.2, 5, 1.6, 2.2, 4.6, 4]; // by kind, as in BURST_V
        function burst(x, y, z, kind, col, speed, wait, power, from) {
            // The show overlaps many: it takes the slot that is nearest to being over, so the long ones are not cut short.
            if (mode === "show") {
                let old = -99; for (let i = 0; i < (low ? 26 : BURSTS); i++) { const q = bursts[i], e = q.t - LIFE[q.d[7]] - (q.d[7] === 7 ? 9 * (q.t < 4) : 0); if (e > old) { old = e; nextBurst = i; } }
                if (old < 0 && kind === 4) return; // all busy: the jets can miss one
            }
            const b = bursts[nextBurst]; nextBurst = (nextBurst + 1) % (low ? 8 : IDLE_BURSTS);
            const c = rgb(col); b.t = -wait; b.from = from || 0;
            b.d.set([x, y, z, 0, c[0] * c[0] * 1.3, c[1] * c[1] * 1.3, c[2] * c[2] * 1.3, kind, Math.random() * 50, speed, from || 0, power]);
        }
        const COLS = [0xff5a6e, 0xffd35a, 0x5ad8ff, 0x7dff9a, 0xff7ae0, 0xffa24d, 0xb79bff, 0xf4f6ff];
        const any = (a) => a[Math.random() * a.length | 0], between = (a, b) => a + Math.random() * (b - a);
        function rocket(tower) {
            const x = tower ? 75 + between(-16, 16) : between(-85, 95), z = tower ? -44 + between(-8, 6) : between(-75, -30), k = any([0, 0, 1, 2, 5]);
            burst(x, between(62, 84), z, k, k === 2 ? 0xffc65a : any(COLS), k === 2 ? 38 : between(34, 50), 1.3, 0.9, ground(x, z) + 6);
        }
        function firework(n = 1) { for (let i = 0; i < n; i++) due.push([i * between(0.1, 0.35), () => rocket(false)]); }
        const cannon = () => { const u = [-Math.sin(T.AIM.a), Math.cos(T.AIM.a), 0], p = mad(T.AIM.p, u, 25); burst(p[0], p[1], p[2], 3, 0xffb35a, 66, 0, 1.2); };


        // ---- the hourly show: every beat sets something off, what depends on how far the show is ----
        const SHOW = 21, TINTS = [[1, 0.62, 0.2], [0.3, 0.75, 1], [1, 0.16, 0.42], [0.35, 1, 0.6]];
        const shell = (x, y, z, kind, col, speed, power = 0.7) => { const wait = Math.max(1, Math.round(1.3 / show.per)) * show.per; x = show.mid + x * show.wide; burst(x, y, z, kind, col, speed, wait, power, ground(x, z) + 6); }; // goes off on a later beat
        const jet = (x, z, col, v, wait = 0) => burst(x, Math.max(ICE, ground(x, z)) + 0.3, z, 4, col, v, wait, 0.45);
        function tick(s) {
            const t = modeT, m = show.n++, c = COLS[(m >> 1) % 7]; show.ring = [0, show.ring[0], show.ring[1], show.ring[2]];
            show.to = TINTS[(m >> 1) % 4];
            for (let i = 0; i < 8; i++) if ((i + m) % 3 === 0 || t > 16) show.hit[i] = 1;
            if (calm ? m % 3 : show.per < 0.4 && m & 1) return; // fast music fires on every other beat
            const n = show.fired++, q = n & 1 ? 1 : -1, home = !win && focused === null && cam;
            show.wide = home ? clamp(cam.th * 2.2, 0.35, 1) : 1; show.mid = home ? pan.x : 0; // a phone sees only a part of the sky
            if (t < 6) { // jets walk outwards over the ice, one shell over the clock tower
                const k = n % 5; jet(5 - 7.5 * k, 52 - k * 2, c, 42 + k); if (k) jet(5 + 7.5 * k, 52 - k * 2, c, 42 + k);
                if (n % 4 === 1) { shell(0, 84, -40, 0, 0xffe2a0, 60, 1); shell(0, 84, -40, 1, c, 28, 0.3); }
                else if (n % 4 === 3) for (const m of [-1, 1]) shell(m * 56, 74, -50, 0, c, 48);
            } else if (t < 10.4) { // pairs left and right
                const x = between(26, 78), y = between(66, 84), k = n % 4 === 0 ? 5 : n % 4 === 2 ? 1 : 0;
                for (const m of [-1, 1]) { shell(m * x, y, -45, k, c, between(42, 52)); shell(m * x, y, -45, k === 1 ? 0 : 1, 0xfff1d0, 21, 0.3); }
                for (const m of [-1, 1]) jet(5 + m * (10 + n % 3 * 6), 48, q > 0 ? 0xffc65a : c, 46);
            } else if (t < 15.2) { // a fan over the whole town
                const k = n % 6; if (t < 13.9) { shell(-85 + k * 34, 64 + 16 * Math.sin(k / 5 * Math.PI), -50, 2, k & 1 ? 0xffc65a : 0xff9ab8, 50); shell(85 - k * 34, 78 - 10 * Math.sin(k / 5 * Math.PI), -60, 0, c, 56); }
                if (n % 2 === 0) for (const m of [-1, 1]) jet(5 + m * (8 + k * 3), 50, c, 48);
            } else {
                if (!show.digits) { show.digits = true; [0b1011011, 0b0111111, 0b1011011, 0b0000111].forEach((d, i) => { const x = show.mid - 27 + i * 18; burst(x, 79, -8, 7, 0xffc04a, d, Math.max(1, Math.round(1.1 / show.per)) * show.per, 1.1, 8); }); }
                else if (t > 17 && !show.crown) { // the last word: a row of gold over the whole town, and all the jets at once
                    show.crown = true; for (const x of low ? [-70, 0, 70] : [-104, -52, 0, 52, 104]) shell(x, 84 - Math.abs(x) * 0.12, -60, 6, 0xffc24a, 72, 1);
                    for (let k = low ? 1 : 0; k < 4; k++) for (const m of [-1, 1]) jet(5 + m * (4 + k * 8), 50, k & 1 ? 0xfff1d0 : 0xffc65a, 56 - k * 3);
                } else if (t < 18.2) { for (const m of [-1, 1]) { shell(m * between(48, 96), between(70, 90), -55, n & 1 ? 6 : 0, n & 1 ? 0xffc24a : c, n & 1 ? 56 : 58, 0.8); jet(5 + m * (6 + n % 4 * 8), 49, 0xffd27a, 50); } }
            }
        }
        function runShow(dt) {
            const t = modeT, live = mode === "show", s = show, ease = 1 - Math.exp(-dt * 4);
            for (let i = 0; i < 4; i++) s.ring[i] += dt;
            for (let i = 0; i < 8; i++) s.hit[i] *= Math.exp(-dt * 3.2);
            s.on = clamp(s.on + (live && t < SHOW - 1.6 ? dt / 1.1 : -dt / 1.5));
            const act = t < 6 ? 0 : t < 11 ? 1 : t < 15.2 ? 2 : 3; for (let i = 0; i < 4; i++) { s.acts[i] = mix(s.acts[i], i === act ? 1 : 0, ease); }
            s.tint = mix3(s.tint, s.to, 1 - Math.exp(-dt * 9));
            if (!live) return;
            if (time - s.ext > 1.3 && (s.auto += dt) >= 0.5) { s.auto = 0; pulse = Math.max(pulse, calm ? 0.2 : 0.55); s.per = 0.5; tick(0.7); } // no music, no beats: keep time ourselves
            if (t > SHOW) { mode = "idle"; modeT = 0; }
        }
        function aimBeams() {
            const L = [[-3, 60, -12], [3, 60, -12], [-104, 6, -52], [-66, 6, -44], [-14, 4, -34], [62, 20, -58], [92, 18, -50], [112, 8, -30]];
            L.forEach(([x, y, z], i) => {
                const t = time * (calm ? 0.25 : 0.8), m = i < 2 ? (i ? 1 : -1) : x < 0 ? 1 : -1, a = i < 2 ? m * (0.75 + 0.5 * Math.sin(t * 0.9)) : m * (0.12 + 0.5 * Math.sin(t * 0.7 + i * 0.9)), d = norm([Math.sin(a), Math.cos(a), -0.1 + 0.3 * Math.sin(t * 0.5 + i)]);
                beams.set([x, y, z, 105, d[0], d[1], d[2], i & 1 ? 0.8 : 0], i * 8);
            });
        }
        // Where each own window's twinkle sits: over the window, or over the roof while the window is hidden. One is looked at per frame.
        function runStars(dt) {
            const to = win ? win.k : -1; pick[2] = clamp(pick[2] + (win ? dt : -dt) * 1.1);
            if (pick[0] === to) pick[1] = Math.min(1, pick[1] + dt * 1.5); else if ((pick[1] -= dt * 3) <= 0) { pick[1] = 0; pick[0] = to; }
            const need = win && win.aside || NOTHING; // the old ones come back before the new ones go
            if (veil.list !== need) { if (flight && flight.t < flight.dur * 0.35) { /* still close by */ } else veil.a = Math.max(0, veil.a - dt * 4); if (veil.a < 0.5) hide(false); if (veil.a === 0) veil.list = need; }
            else if (need.length) { veil.a = Math.min(1, veil.a + dt * 2.5); if (veil.a > 0.5) hide(true); }
            if (!mine.length) return;
            const o = mine[tested++ % mine.length], lit = (m) => m.k < S.windows && master > 0.5 && mode !== "reveal", b = T.homes[o.k], i = o.k * 12, w = T.wins;
            o.at = facing(i) && winSeen(o.k) ? 0 : 1 + [2.6, 6, 10, 15].findIndex((q) => seen(b.x, b.y + b.h + q, b.z, 0.8, 0)) || -1;
            if (o.a < 0.05 && o.at >= 0) o.y = o.at;
            const e = 1 - Math.exp(-dt * 6);
            for (const m of mine) { const there = m.at >= 0 && Math.abs(m.y - m.at) < 0.02; if (m.at >= 0 && m.a < 0.05) m.y = m.at; m.a += ((lit(m) && there && !(win && win.k === m.k) ? m.at ? 0.92 : 1 : 0) - m.a) * e; }
            mine.slice(0, 32).forEach((m, j) => { const q = m.k * 12, h = T.homes[m.k]; if (m.y > 0.5) starAt.set([h.x, h.y + h.h + [2.6, 6, 10, 15][Math.round(m.y) - 1], h.z, m.a], j * 4); else starAt.set([w[q] + w[q + 4] * 0.5, w[q + 1] + w[q + 7] * 0.5 + 1.1, w[q + 2] + w[q + 5] * 0.5, m.a], j * 4); });
        }

        let nextRocket = 1, nextShot = 1;
        const on = (i) => glow[i] > 0.6, driving = () => S.locked ? 0 : 1 + Math.min(3, S.lit.filter(Boolean).length);
        function advance(dt) {
            time += dt; modeT += dt;
            for (let i = due.length - 1; i >= 0; i--) if ((due[i][0] -= dt) <= 0) due.splice(i, 1)[0][1]();
            const dark = mode === "dark"; let targetMood = dark ? 0.16 : 0.68 + 0.32 * smooth(0, 1, S.windows / 1600 + S.lit.filter(Boolean).length / 12) * (mode === "show" ? 0.5 : 1);
            runShow(dt);
            if (mode === "reveal") {
                const u = clamp((modeT - 0.5) / 4.3); wave = 190 * u * (0.35 + 0.65 * u);
                if (modeT > 6.2) { mode = "idle"; modeT = 0; wave = 999; }
            } else if (mode === "finale") { if (modeT > 20) { mode = "idle"; modeT = 0; } } else wave = 999;
            master = dark ? Math.max(0, master - dt * 2.5) : mode === "reveal" ? 1 : Math.min(1, master + dt * 1.6);
            mood += (targetMood - mood) * (1 - Math.exp(-dt * (mode === "reveal" ? 0.9 : 2.6)));
            pulse *= Math.exp(-dt * 5.5);
            const ease = 1 - Math.exp(-dt * 3.2), bright = 1 + pulse * 0.9;
            for (let i = 0; i < 8; i++) {
                kick[i] *= Math.exp(-dt * 1.7);
                const l = LAND[i].p, there = wave > Math.hypot(l[0] - TOWER[0], l[1] - TOWER[1]) ? 1 : 0, t = S.lit[i] && there ? master : 0;
                const flick = kick[i] > 0.5 ? (Math.sin(time * 47) > -0.3 ? 1 : 0.25) : 1;
                glow[i] += (t - glow[i]) * (kick[i] > 0.05 ? 1 - Math.exp(-dt * 12) : ease);
                R_G[i] = glow[i] * bright * (1 + kick[i] * 1.3) * flick * mix(1, 0.3 + 1.35 * show.hit[i], show.on);
                glow[G_MARK + i] += ((!S.lit[i] && !S.locked && !win && focused !== i && mode !== "reveal" ? master : 0) - glow[G_MARK + i]) * ease; R_G[G_MARK + i] = glow[G_MARK + i];
            }
            const set = (g, v) => { glow[g] += (v - glow[g]) * ease; R_G[g] = glow[g] * bright; }, far = wave > 60 ? master : 0;
            glow[G_CLOCK] = 1; R_G[G_CLOCK] = 1 + pulse * 0.6;
            set(G_TRAIN, S.step >= 1 ? far : 0); set(G_BALLOON, S.step >= 2 ? far : 0); set(G_FINAL, S.step >= 4 && wave > 20 ? master : 0); set(G_CARS, S.locked ? 0 : master);
            aurora += ((S.step >= 3 ? master * (wave > 130 ? 1 : 0) : 0) - aurora) * (1 - Math.exp(-dt * 0.9));
            pop[2] += dt; if (pop[2] > pop[3] + 4) { pop[0] = pop[1] = 0; }

            // rockets, confetti
            nextRocket -= dt; nextShot -= dt;
            const rate = mode === "show" ? 0 : mode === "finale" ? 0.17 : mode === "reveal" ? (modeT > 1.2 ? 0.38 : 9) : S.step >= 4 && !dark ? (calm ? 3.5 : 1.1) : on(7) && !dark ? (calm ? 5 : 2.3) : 0;
            if (rate && nextRocket <= 0) { nextRocket = rate * between(0.6, 1.5); rocket(mode === "idle" && S.step < 4); } else if (!rate) nextRocket = Math.min(nextRocket, 0.6);
            if (on(1) && !dark && nextShot <= 0) { nextShot = calm ? 9 : 5.2; cannon(); }
            flash[0] = flash[1] = flash[2] = 0;
            for (const b of bursts) { b.t += dt; b.d[3] = b.t; if (b.t > 0 && b.t < 2.5) { const k = b.d[11] * Math.exp(-b.t * 2.4) * (calm ? 0.02 : 0.045); for (let i = 0; i < 3; i++) flash[i] += b.d[4 + i] * k; } }
            if (show.on > 0) for (let i = 0; i < 3; i++) flash[i] = Math.min(flash[i], 0.06); // many shells at once must not turn into a strobe

            // moving parts
            const bone = (i, m) => { for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) bones[(i * 3 + r) * 4 + c] = m[c * 4 + r]; }, gone = size(0);
            if (on(3)) wheel += dt * (calm ? 0.05 : 0.16);
            bone(B_WHEEL, mul(move(...T.HUB), rotZ(wheel)));
            for (let i = 0; i < 12; i++) { const a = wheel + (i * 2) / 24 * TAU + 0.0001; bone(B_GONDOLA + i, mul(move(T.HUB[0] + Math.cos(a) * T.RW, T.HUB[1] + Math.sin(a) * T.RW, T.HUB[2]), rotZ(Math.sin(time * 0.9 + i) * 0.05))); }
            trainAt += dt * glow[G_TRAIN] * 0.24;
            for (let i = 0; i < 6; i++) { const a = trainAt - i * 0.292, p = T.RAIL(a), q = T.RAIL(a + 0.05), f = norm(sub(q, p)), s = norm(cross([0, 1, 0], f)); bone(B_TRAIN + i, basis(s, cross(f, s), f, p)); }
            const cars = driving();
            for (let i = 0; i < 4; i++) {
                carAt[i] = (carAt[i] + dt * 15) % T.road.total; // also while it is not out yet, so the gaps between them stay
                if (i >= cars) { bone(B_CAR + i, gone); bone(B_TOY + i, gone); carPos[i] = null; continue; }
                const c = carOn(T.road, carAt[i]), m = basis(c.s, c.up, c.t, c.at); bone(B_CAR + i, m); bone(B_TOY + i, own[i] ? gone : m); carPos[i] = [c.at, c.up, c.s];
            }
            { // the little car on the ski jump: down the ramp, through the air, onto the slope
                const o = [-104, ground(-100, -34), -34], c = on(0) ? (time % 6) / 6 * 6 : 0; let x, y, a;
                if (c < 2.3) { const u = c / 2.3; x = 1 + (T.RAMP - 1) * u * u; y = T.rampY(x); a = Math.atan((T.rampY(Math.min(T.RAMP, x + 0.3)) - T.rampY(x - 0.3)) / 0.6); }
                else if (c < 3.9) { const u = (c - 2.3) / 1.6; x = T.RAMP + 19 * u; y = T.rampY(T.RAMP) + 9 * u - 15.5 * u * u; a = 0.35 - 0.95 * u; }
                else { const u = Math.min(1, (c - 3.9) / 0.8); x = T.RAMP + 19 + 7 * u; y = 1.3 * (1 - u) + 0.2; a = -0.15; }
                bone(B_SKI, c > 4.9 ? gone : mul(move(o[0] + x, o[1] + y + 0.1, o[2]), mul(rotZ(a), mul(rotY(Math.PI / 2), size(1.35)))));
            }
            for (let i = 0; i < 7; i++) { const u = on(6) ? (time * 0.13 + i / 7) % 1 : (i + 0.5) / 7, y0 = ground(-74, 20), p = u < 0.86 ? mix3([-64.4, 5.6 + y0, 23.4], [-55.6, 14.3 + y0, 22.7], u / 0.86) : [-55.6 + (u - 0.86) * 16, 14.3 + y0 - Math.pow((u - 0.86) * 13, 2), 22.7]; bone(B_PARCEL + i, mul(move(...p), rotZ(u < 0.86 ? 0.75 : 0))); }
            for (let i = 0; i < 5; i++) { const x = [-84, -60, -19, -40, -98][i], y = [60, 44, 55, 67, 68][i], z = [-52, -20, -34, -60, -10][i], g = glow[G_BALLOON]; bone(B_BALLOON + i, g < 0.02 ? gone : mul(move(x + Math.sin(time * 0.05 + i * 2) * 7, y * smooth(0, 1, g) + Math.sin(time * 0.3 + i) * 1.4, z), size(1.05))); }
            const now = new Date(), min = now.getUTCMinutes() + now.getUTCSeconds() / 60, hour = now.getUTCHours() % 12 + min / 60;
            const face = (a, z) => mul(move(TOWER[0], 36.2, TOWER[1] + z), rotZ(-a * TAU)); bone(B_HOUR, face(hour / 12, 7.35)); bone(B_MIN, face(min / 60, 7.55));
            bone(B_STAR, mul(move(-44, ground(-44, 0) + 36.4, 0), rotY(Math.sin(time * 0.7) * 0.5)));
        }
        let wheel = 0.26; const R_G = new Float32Array(24);

        // ---- one frame ----
        // still: { f: framebuffer, fine } for a picture without markers, or nothing for the page's canvas
        function draw(still) {
            const g = R, out = still ? still.f : null; let draws = 0, tris = 0;
            drawText();
            const fine = still ? still.fine : quality > 1, view = [W, H, 1 / cam.tv, 26 / cssH * cam.tv];
            const use = (p, vp, flip = 1) => {
                gl.useProgram(p.p); const u = p.u;
                if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, vp); if (u.uEye) gl.uniform3fv(u.uEye, cam.eye); if (u.uFlash) gl.uniform3fv(u.uFlash, flash); if (u.uPop) gl.uniform4fv(u.uPop, pop);
                if (u.uView) gl.uniform4fv(u.uView, view); if (u.uMood) gl.uniform4f(u.uMood, mood * (1 + pulse * 0.25), mood * 0.75 + 0.25, mix(2.6, 1, Math.sqrt(clamp(S.windows / 900))), 0); if (u.uT) gl.uniform1f(u.uT, time % 3600); if (u.uWin) gl.uniform1f(u.uWin, S.windows);
                if (u.uWave) gl.uniform1f(u.uWave, wave); if (u.uMaster) gl.uniform1f(u.uMaster, master * (1 + pulse * 0.7)); if (u.uHover) gl.uniform1f(u.uHover, hover); if (u.uG) gl.uniform1fv(u.uG, R_G); if (u.uB) gl.uniform4fv(u.uB, bones);
                if (u.uFlip) gl.uniform1f(u.uFlip, flip); if (u.uFine) gl.uniform1f(u.uFine, fine ? 1 : 0); if (u.uF) { gl.uniform4fv(u.uF, burstData); }
                if (u.uPick) { if (still) gl.uniform3f(u.uPick, -1, 0, 0); else gl.uniform3fv(u.uPick, pick); }
                if (u.uAir) gl.uniform1f(u.uAir, still ? 0 : veil.a * 0.55); // no deep shade under trees that are gone
                if (u.uShow) { gl.uniform4f(u.uShow, show.on * (calm ? 0.6 : 1), show.n, 0, 0); if (u.uActs) gl.uniform4fv(u.uActs, show.acts); if (u.uRing) gl.uniform4fv(u.uRing, show.ring); if (u.uTint) gl.uniform3fv(u.uTint, show.tint); }
                if (u.uSh) { gl.uniformMatrix4fv(u.uSh, false, g.sunM); gl.uniform1i(u.uLight, 0); gl.uniform1i(u.uAO, 1); gl.uniform1i(u.uShadow, 2); }
            };
            const put = (v, type, n, each) => { gl.bindVertexArray(v); if (each) gl.drawArraysInstanced(type, 0, n, each); else gl.drawArrays(type, 0, n); draws++; tris += each ? each * 2 : type === gl.TRIANGLES ? n / 3 : 0; };
            let high = 0; bursts.forEach((b, i) => { burstData.set(b.d, i * 12); if (b.t > -1.3 && b.t < 5) high = i + 1; });
            const live = high * PER, burning = high > 0;

            gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
            gl.bindFramebuffer(gl.FRAMEBUFFER, g.lightF); gl.viewport(0, 0, g.ls, g.ls); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
            use(g.spill); gl.uniform1f(g.spill.u.uScale, g.scale); put(g.lightV, gl.TRIANGLE_STRIP, 4, T.lightCount);
            if (burning) { use(g.bspill); gl.uniform1f(g.bspill.u.uScale, g.scale); put(g.none, gl.TRIANGLE_STRIP, 4, high); }
            gl.bindFramebuffer(gl.FRAMEBUFFER, out); gl.viewport(0, 0, W, H);
            gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, g.shadow); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.ao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.light);

            gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clearDepth(1); gl.clearStencil(0); gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
            const { x, y, z } = cam.v, th = cam.th, tv = cam.tv;
            const heaven = (up) => {
                use(g.sky, cam.vp); const u = g.sky.u, k = [z[0], z[1], z[2]].map((q, i) => -q - x[i] * shift[0] * th - y[i] * shift[1] * tv), f = (v, s) => [v[0] * s, v[1] * s * up, v[2] * s];
                gl.uniform3fv(u.uX, f(x, th)); gl.uniform3fv(u.uY, f(y, tv)); gl.uniform3fv(u.uZ, f(k, 1)); gl.uniform1f(u.uAurora, aurora); put(g.none, gl.TRIANGLES, 3);
            };
            const world = (vp, flip) => {
                use(g.mesh, vp, flip); gl.uniform1f(g.mesh.u.uVeil, 0);
                if (still || veil.a <= 0) put(g.still.v, gl.TRIANGLES, g.still.n);
                else {
                    let from = 0; const part = (a, b) => { if (b > a) { gl.drawArrays(gl.TRIANGLES, a, b - a); draws++; tris += (b - a) / 3; } }, list = veil.list.slice().sort((a, b) => a.v0 - b.v0);
                    gl.bindVertexArray(g.still.v); for (const o of list) { part(from, o.v0); from = o.v1; } part(from, g.still.n);
                    if (veil.a < 1) { gl.uniform1f(g.mesh.u.uVeil, veil.a); for (const o of list) part(o.v0, o.v1); gl.uniform1f(g.mesh.u.uVeil, 0); }
                }
                put(g.moving.v, gl.TRIANGLES, g.moving.n);
                if (g.cars.some((c, j) => c && carPos[j]) && R_G[G_CARS] > 0) {
                    use(g.car, vp, flip); gl.uniform1i(g.car.u.uPaint, 3); gl.activeTexture(gl.TEXTURE3);
                    g.cars.forEach((c, j) => { if (!c || !carPos[j]) return; gl.bindTexture(gl.TEXTURE_2D, c.t); gl.uniform3fv(g.car.u.uSecond, c.second); gl.uniform4fv(g.car.u.uM, bones.subarray((B_CAR + j) * 12, (B_CAR + j + 1) * 12)); put(c.v, gl.TRIANGLES, c.n); });
                    gl.activeTexture(gl.TEXTURE0); use(g.mesh, vp, flip); gl.uniform1f(g.mesh.u.uVeil, 0);
                }
                if (flip > 0) put(g.far.v, gl.TRIANGLES, g.far.n);
                use(g.win, vp, flip); put(g.winV, gl.TRIANGLE_STRIP, 4, GOAL);
                gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, g.text); use(g.panel, vp, flip); gl.uniform1i(g.panel.u.uText, 3); gl.uniform1f(g.panel.u.uGlow, 1 + pulse * 0.5); put(g.panelV, gl.TRIANGLES, 18); gl.activeTexture(gl.TEXTURE0);
            };
            const lights = (vp, flip) => {
                gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
                use(g.glow, vp, flip); put(g.lightV, gl.TRIANGLE_STRIP, 4, T.lightCount);
                if (burning) { gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(g.burst, vp, flip); put(g.none, gl.TRIANGLE_STRIP, 4, live); }
                if (show.on > 0.01) { gl.blendFunc(gl.ONE, gl.ONE); use(g.beam, vp, flip); gl.uniform4fv(g.beam.u.uL, beams); put(g.none, gl.TRIANGLE_STRIP, 4, 8); }
                gl.disable(gl.BLEND); gl.depthMask(true);
            };
            if (fine) { // the ice mirrors the town: drawn upside down where the ice is, then the depth starts again
                const mvp = mul(cam.vp, [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * ICE, 0, 1]);
                gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.colorMask(false, false, false, false); gl.depthMask(false);
                use(g.mesh, cam.vp); put(g.water.v, gl.TRIANGLES, g.water.n);
                gl.colorMask(true, true, true, true); gl.depthMask(true); gl.stencilFunc(gl.EQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
                heaven(-1); gl.clear(gl.DEPTH_BUFFER_BIT); world(mvp, -1); lights(mvp, -1);
                gl.disable(gl.STENCIL_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
            }
            world(cam.vp, 1);
            if (fine) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
            use(g.ice, cam.vp); put(g.water.v, gl.TRIANGLES, g.water.n); gl.disable(gl.BLEND);
            // the sky goes last, only where nothing else is
            gl.depthMask(false); heaven(1);
            lights(cam.vp, 1);
            gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
            if (!still && win && mode !== "dark") {
                const i = win.k * 12, w = T.wins; use(g.rim, cam.vp); if (win.deep) gl.disable(gl.DEPTH_TEST); // the snow drifts over a few
                win.in = Math.min(1, (win.in || 0) + frameTime * 1.2); gl.uniform4f(g.rim.u.uP, w[i], w[i + 1], w[i + 2], smooth(0.4, 1, win.in)); gl.uniform4f(g.rim.u.uQ, w[i + 4], w[i + 5], w[i + 6], w[i + 7]);
                gl.uniform3fv(g.rim.u.uCol, mine.some((m) => m.k === win.k) ? [1, 0.36, 0.62] : [1, 0.78, 0.42]); put(g.none, gl.TRIANGLE_STRIP, 4, 1); gl.enable(gl.DEPTH_TEST);
            }
            if (!still && mine.length) { use(g.star, cam.vp); gl.uniform4fv(g.star.u.uS, starAt); gl.uniform1f(g.star.u.uSize, 17 * H / cssH); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); put(g.none, gl.TRIANGLE_STRIP, 4, Math.min(32, mine.length)); gl.blendFunc(gl.ONE, gl.ONE); }
            if (S.flakes !== false) for (const [span, n] of [[90, low ? 500 : 1500], [230, low ? 400 : 1100]]) { use(g.snow, cam.vp); const f = [-z[0], -z[1], -z[2]]; gl.uniform3fv(g.snow.u.uAt, mad(cam.eye, f, span * 0.52)); gl.uniform1f(g.snow.u.uSpan, span); put(g.snowV, gl.POINTS, n); }
            gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
            perf.draws = draws; perf.tris = Math.round(tris);
        }

        function step(now) {
            raf = 0; if (!running || dead) return;
            raf = requestAnimationFrame(step);
            if (lost || document.hidden) return;
            const gap = now - last; if (last && gap < (soft ? 45 : 11.5)) return; // no need for more than about 75 a second
            last = now;
            if (gap > 0 && gap < 400) {
                perf.fps = perf.fps ? mix(perf.fps, 1000 / gap, 0.06) : 1000 / gap;
                if (++perf.n > 40 && !perf.settled) {
                    perf.sum += gap;
                    if (++perf.slow === 50) {
                        const avg = perf.sum / 50; perf.slow = perf.sum = 0;
                        // If even the lowest quality is no faster, the browser is holding the frame rate down, not the GPU.
                        if (perf.before && avg > perf.before * 0.88) { if (quality > 0) quality--; else { quality = perf.was; perf.settled = true; } perf.n = 0; resize(); }
                        else if (avg > (quality < 2 ? 36 : 25) && quality > 0) { perf.before = avg; perf.was = quality; quality -= quality === 3 && window.devicePixelRatio <= 1.25 ? 2 : 1; perf.n = 0; resize(); }
                        else perf.before = 0;
                    }
                }
            }
            if (cssW !== canvas.clientWidth || cssH !== canvas.clientHeight) resize();
            const dt = frameTime = clamp(gap / 1000, 0, 0.1); advance(dt); aim(dt); runStars(dt); if (show.on > 0) aimBeams(); draw();
        }
        function start() { if (dead || running) return; running = true; last = 0; perf.n = 0; resize(); if (!document.hidden) raf = requestAnimationFrame(step); }
        function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
        const onHide = () => { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; perf.n = 0; if (running && !document.hidden) raf = requestAnimationFrame(step); };
        const onLost = (e) => { e.preventDefault(); lost = true; R = null; };
        const onBack = () => { try { setup(); lost = false; last = 0; } catch (e) { console.warn("town", e); } };
        const onSize = () => resize();

        try { setup(); } catch (e) { console.warn("town", e); return null; }
        document.addEventListener("visibilitychange", onHide); canvas.addEventListener("webglcontextlost", onLost); canvas.addEventListener("webglcontextrestored", onBack); window.addEventListener("resize", onSize);
        resize(); advance(0.001); aim(0.001);

        const valid = (i) => i !== null && i !== undefined && i >= 0 && i < 8;
        const me = {
            set(o) {
                if (o.lit) S.lit = Array.from({ length: 8 }, (_, i) => !!o.lit[i]);
                if (o.windows !== undefined) S.windows = clamp(Math.floor(+o.windows || 0), 0, GOAL);
                if (o.step !== undefined) S.step = clamp(+o.step || 0, 0, 4);
                if (o.clock !== undefined) S.clock = String(o.clock === null ? "" : o.clock);
                if (o.locked !== undefined) S.locked = !!o.locked;
                if (o.flakes !== undefined) S.flakes = !!o.flakes;
            },
            focus(i) { const was = win; win = null; focused = valid(i) ? i : null; orbit = 0; zoomed = 1; if (was && pose) fly(); if (mode === "reveal" && focused !== null) { mode = "idle"; wave = 999; } },
            setInset(o) { inset = { left: +(o && o.left) || 0, right: +(o && o.right) || 0, top: +(o && o.top) || 0, bottom: +(o && o.bottom) || 0 }; },
            pick(cx, cy) {
                if (!cam || S.locked) return null;
                const b = canvas.getBoundingClientRect(), x = cx - b.left, y = cy - b.top; let best = null, score = 1;
                LAND.forEach((l, i) => l.hit.forEach((h) => {
                    const p = project([l.p[0] + h[0], ground(l.p[0], l.p[1]) + h[1], l.p[1] + h[2]]); if (p.w < 1) return;
                    const s = Math.hypot(p.x - x, p.y - y) / Math.max(24, h[3] * p.r * 1.08); if (s < score) { score = s; best = i; }
                }));
                return best;
            },
            hover(i) { hover = valid(i) ? i : -1; },
            anchor(i) {
                if (!cam || !valid(i)) return { x: 0, y: 0, visible: false };
                const l = LAND[i], h = l.hit[l.hit.length - 1], p = project([l.p[0] + (l.hit[0][0] + h[0]) / 2, ground(l.p[0], l.p[1]) + l.top, l.p[1]]);
                return { x: p.x, y: p.y, visible: p.w > 1 && p.x > -20 && p.x < cssW + 20 && p.y > -40 && p.y < cssH };
            },
            light(i) {
                if (!valid(i)) return; S.lit[i] = true; kick[i] = calm ? 0.4 : 1;
                const l = LAND[i], y = ground(l.p[0], l.p[1]), top = y + l.top - 6;
                burst(l.p[0] + l.hit[l.hit.length - 1][0], top, l.p[1] + 3, 0, l.col, 20, 0, 1.4); burst(l.p[0] + l.hit[0][0], y + 2, l.p[1] + 10, 4, l.col, 30, 0, 1); burst(l.p[0] + l.hit[0][0], top + 6, l.p[1] + 3, 1, 0xfff0c8, 17, 0.35, 0.8, top);
            },
            lightWindows(from, to) { from = clamp(from | 0, 0, GOAL); to = clamp(to | 0, 0, GOAL); if (to <= from) return; S.windows = Math.max(S.windows, to); pop = [from, to, 0, Math.min(2.5, (to - from) * 0.09)]; },
            scene(name) {
                if (!["idle", "dark", "reveal", "finale", "show"].includes(name)) return;
                if (mode === "reveal" || name === "reveal" || mode === "show") { due.length = 0; } mode = name; modeT = 0;
                if (name === "reveal") { wave = 0; master = 1; mood = Math.min(mood, 0.2); for (let i = 0; i < 16; i++) if (i !== G_CLOCK) glow[i] = 0; aurora = 0; nextRocket = 1; for (let i = 0; i < 9; i++) due.push([3.4 + i * 0.36, () => rocket(false)]); focused = win = flight = null; pan = { x: 0, z: 0 }; zoomed = 1; }
                if (name === "finale") nextRocket = 0;
                if (name === "dark") focused = win = flight = null;
                if (name === "show") { Object.assign(show, { n: 0, fired: 0, auto: 0.5, digits: false, crown: false, ring: [9, 9, 9, 9] }); nextRocket = 1; }
            },
            beat(s = 1) {
                pulse = Math.max(pulse, clamp(s, 0, 1.5) * (calm ? 0.35 : 1));
                const gap = time - show.ext; if (mode !== "show" || gap < 0.28) return; // faster beats only pulse
                if (gap < 1.2) show.per = clamp(mix(show.per, gap, 0.4), 0.3, 1); show.ext = time; tick(s);
            },
            firework,
            drag(dx, dy) { if (mode === "reveal" || !cam) return; if (focused !== null || win) { const most = win ? 0.12 : 0.5; orbit = clamp(orbit - dx * 0.004, -most, most); return; } const k = 2 * cam.tv * HOME.d * zoomed / cssH; pan.x -= dx * k; pan.z -= dy * k * 1.8; if (pose) { const w = wanted(); pose.x = w.x; pose.z = w.z; } },
            zoom(f) { if (f > 0) { const near = focused !== null || win; zoomed = clamp(zoomed / f, near ? 0.65 : 0.4, near ? 1.35 : 1.08); } },
            // The lit window under or near the pointer, as its number from 0.
            windowAt(cx, cy) {
                if (!cam || S.locked || mode === "dark" || mode === "reveal") return null;
                const r = canvas.getBoundingClientRect(), x = cx - r.left, y = cy - r.top, m = cam.vp, w = T.wins, near = [], size = cssH / (2 * cam.tv), hx = cssW / 2, hy = cssH / 2;
                if (x < 0 || y < 0 || x > cssW || y > cssH) return null;
                for (let k = 0, i = 0; k < S.windows; k++, i += 12) {
                    const a = w[i], b = w[i + 1], c = w[i + 2], q = m[3] * a + m[7] * b + m[11] * c + m[15]; if (q < 1) continue;
                    const dx = ((m[0] * a + m[4] * b + m[8] * c + m[12]) / q + 1) * hx - x, reach = 12 + size / q; if (dx > reach || dx < -reach) continue;
                    const dy = (1 - (m[1] * a + m[5] * b + m[9] * c + m[13]) / q) * hy - y; if (dy > reach || dy < -reach || !facing(i)) continue;
                    const e = cam.eye, turn = Math.abs((e[0] - a) * w[i + 4] + (e[2] - c) * w[i + 5]) / Math.hypot(e[0] - a, e[2] - c);
                    const d = Math.hypot(dx, dy), gap = Math.hypot(Math.max(0, Math.abs(dx) - w[i + 6] * 0.5 * turn * size / q), Math.max(0, Math.abs(dy) - w[i + 7] * 0.5 * size / q)); if (gap < 12) near.push([gap + d * 0.02, k]);
                }
                near.sort((a, b) => a[0] - b[0]);
                for (let i = 0; i < near.length && i < 10; i++) if (winSeen(near[i][1])) return near[i][1];
                return null;
            },
            // r: half the window's height on screen
            windowAnchor(k) {
                if (!cam || !known(k)) return { x: 0, y: 0, r: 0, visible: false };
                const i = k * 12, w = T.wins, p = project([w[i], w[i + 1], w[i + 2]]);
                return { x: p.x, y: p.y, r: w[i + 7] * 0.5 * p.r, visible: p.w > 1 && p.x > 0 && p.x < cssW && p.y > 0 && p.y < cssH && facing(i) && winSeen(k) };
            },
            mine(list) {
                const next = [...new Set(Array.isArray(list) ? list : [])].filter(known), old = mine.map((m) => m.k);
                if (next.join() === old.join()) return;
                const kept = next.map((k) => mine.find((m) => m.k === k) || { k, a: 0, y: 0, at: -1 }); mine.length = 0; mine.push(...kept); starAt.fill(0); paint([...old, ...next]);
            },
            focusWindow(k) {
                if (!known(k)) return me.focus(null);
                if (win && win.k === k) return;
                if (mode === "reveal" || mode === "dark") { mode = "idle"; modeT = 0; wave = 999; }
                focused = null; orbit = 0; zoomed = 1; win = { k }; if (pose) fly();
            },
            cars: driving,
            // The car of whoever drives car j: see carData in nsws_campaign.js. Null brings the plain one back.
            setCar(j, c) {
                if (dead || j > 3 || own[j] === c) return;
                own[j] = c; me.hold(); if (!R || lost) return;
                const old = R.cars[j]; if (old) { for (const [kind, x] of old.made) gl["delete" + kind](x); made = made.filter((m) => !old.made.includes(m)); }
                R.cars[j] = c && loadCar(c);
            },
            carAnchor(j) {
                const c = cam && carPos[j]; if (!c || !driving()) return { x: 0, y: 0, visible: false };
                const [at, up, s] = c, p = project(mad(at, up, 2.6)), q = mad(at, up, 1.2);
                return { x: p.x, y: p.y, visible: p.w > 1 && p.x > 0 && p.x < cssW && p.y > 0 && p.y < cssH && seen(q[0], q[1], q[2], s[0] * 0.8, s[2] * 0.8) };
            },
            // The town as it is now, from the default view, on a new canvas.
            snapshot(w, h) {
                const most = Math.min(4096, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 0); w = Math.round(w); h = Math.round(h);
                if (dead || lost || !R || !(w >= 16 && h >= 16 && w <= most && h <= most)) return null;
                const was = [W, H, cssW, cssH, cam, shift, hover, pulse, perf.draws, perf.tris], a = w / h, made2 = []; let pic = null;
                const store = (samples, format, at) => { const b = gl.createRenderbuffer(); made2.push(b); gl.bindRenderbuffer(gl.RENDERBUFFER, b); if (samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h); else gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b); };
                const many = gl.createFramebuffer(), one = gl.createFramebuffer();
                try {
                    hide(false); const marks = R_G.slice(G_MARK); R_G.fill(0, G_MARK);
                    gl.bindFramebuffer(gl.FRAMEBUFFER, many); store(Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gl.RGB8, gl.COLOR_ATTACHMENT0); store(Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT);
                    const good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
                    if (good) {
                        W = cssW = w; H = cssH = h; shift = [0, 0]; hover = -1; pulse = 0; cam = camera({ x: 0, y: 0, z: HOME.z, d: HOME.d, up: HOME.up, tv: clamp(0.54 / a, 0.28, 0.42) }, 0, HOME.pit, shift, a);
                        draw({ f: many, fine: !soft });
                    }
                    R_G.set(marks, G_MARK);
                    if (good) {
                        gl.bindFramebuffer(gl.FRAMEBUFFER, one); store(0, gl.RGB8, gl.COLOR_ATTACHMENT0);
                        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, many); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, one); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
                        const px = new Uint8Array(w * h * 4), row = w * 4; gl.bindFramebuffer(gl.FRAMEBUFFER, one); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
                        if (gl.getError() === gl.NO_ERROR && !gl.isContextLost()) {
                            pic = document.createElement("canvas"); pic.width = w; pic.height = h; const c = pic.getContext("2d"), img = c.createImageData(w, h);
                            for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
                            c.putImageData(img, 0, 0);
                        }
                    }
                } catch (e) { console.warn("town", e); pic = null; }
                if (veil.a > 0.5) hide(true);
                [W, H, cssW, cssH, cam, shift, hover, pulse, perf.draws, perf.tris] = was;
                gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null); gl.deleteFramebuffer(many); gl.deleteFramebuffer(one); for (const b of made2) gl.deleteRenderbuffer(b);
                return pic;
            },
            resize, start, stop,
            dispose() {
                if (dead) return; stop(); dead = true;
                document.removeEventListener("visibilitychange", onHide); canvas.removeEventListener("webglcontextlost", onLost); canvas.removeEventListener("webglcontextrestored", onBack); window.removeEventListener("resize", onSize);
                gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(null); for (const [kind, x] of made) gl["delete" + kind](x);
                made = []; R = null; due.length = 0; canvas.width = canvas.height = 1;
            },
            // What the page is about to do takes a moment: these frames say nothing about the graphics card.
            hold() { perf.n = perf.slow = perf.sum = 0; },
            stats: () => ({ fps: Math.round(perf.fps), draws: perf.draws, tris: perf.tris, low, quality, width: W, height: H, gpu }),
        };
        return me;
    }

    // Where a car stands at this point of the lap: both its axles are on the road, so it never digs into a bend or the loop.
    const AXLE = 1.45, LANE = 1.5, NOSE = 2.35;
    function carOn(road, d) {
        const on = (d, lane = LANE) => {
            d = (d + road.total) % road.total;
            let a = 0, b = road.length - 1; while (a < b) { const m = a + b + 1 >> 1; if (road[m].d <= d) a = m; else b = m - 1; }
            const f = road[a], n = road[(a + 1) % road.length], u = clamp((d - f.d) / Math.max(0.01, (a + 1 < road.length ? n.d : road.total) - f.d));
            return { p: mad(mix3(f.p, n.p, u), norm(mix3(f.s, n.s, u)), lane), u: norm(mix3(f.u, n.u, u)) };
        };
        const a = on(d - AXLE), b = on(d + AXLE), t = norm(sub(b.p, a.p)), m = norm(mix3(a.u, b.u, 0.5)), s = norm(cross(m, t)), up = cross(t, s);
        let at = mad(mix3(a.p, b.p, 0.5), up, 0.05), lift = 0;
        // inside the loop the road, which leans sideways there, comes up towards its bumpers
        if (Math.max(...[-NOSE, NOSE].map((e) => dot(sub(on(d + e).p, at), up))) > 0.05) for (let e = -3; e <= 3; e += 0.25) for (const w of [-1.35, 1.35]) {
            const q = sub(on(d + e, LANE + w).p, at);
            if (Math.abs(dot(q, t)) < NOSE + 0.1) lift = Math.max(lift, dot(q, up) - 0.16);
        }
        return { at: mad(at, up, lift), t, s, up };
    }

    window.__nswsCampaignTown = { create, warm: build, carOn };
})();

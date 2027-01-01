// Detail levels for very heavy tracks: a Better Editor block drawn far away loses the triangles nobody can see there, and
// one outside the picture isn't drawn. Drawing only: the blocks' places, the physics and everything that reads the track's
// own meshes (snow, the cinematic camera) stay as they are. main.bundle.js (detailParts) keeps those meshes in the scene,
// stops drawing them, and draws the meshes made here instead.
(function () {
    "use strict";

    // How far a surface may move (units), one level each. A level is used from where that is about a pixel.
    const ERRORS = [0.1, 0.25, 0.6, 1.5];
    const MIN_TRACK_TRIS = 6e5; // lighter tracks are left alone
    const MIN_TYPE_TRIS = 4e3; // a type and colour's triangles on the whole track
    const MIN_PART_TRIS = 100;
    // Without a graphics card the processor draws every triangle, so nearly every track and type gets levels.
    const SOFT = { track: 1e5, type: 1e3, part: 40, errors: [...ERRORS, 3] };
    // The paints that glow at night (nsws_nightlights.js: KEY_HEX and TINT_HEX), as the renderer has them.
    const LIGHTS = ["#ffd98a", "#ff3b30", "#35e06a", "#3d8bff"].map((h) => [1, 3, 5].map((i) => {
        const c = parseInt(h.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }));
    const MOVED = 4, TURNED = 0.1, ZOOMED = 0.03; // the camera's change before the parts are picked again

    // Slides corners onto neighbouring corners for as long as every surface a corner ever belonged to stays within the
    // error. Colour borders and open edges count as surfaces too, so paint keeps its shape and blocks still meet.
    // pos, col: three numbers per vertex. Returns the corner positions and, per error, [a, b, c, source triangle] runs.
    function simplifyMesh(pos, col, index, epsList, soft) {
        const ids = new Map(), P = [], cornerOf = new Int32Array(index.length);
        for (let i = 0; i < index.length; i++) {
            const j = 3 * index[i], k = Math.round(pos[j] * 2e3) + "," + Math.round(pos[j + 1] * 2e3) + "," + Math.round(pos[j + 2] * 2e3);
            let v = ids.get(k);
            if (void 0 === v) ids.set(k, v = P.length / 3), P.push(pos[j], pos[j + 1], pos[j + 2]);
            cornerOf[i] = v;
        }
        const nV = P.length / 3, T = [], src = [], color = [], colorIds = new Map();
        for (let t = 0; t < index.length; t += 3) {
            const a = cornerOf[t], b = cornerOf[t + 1], c = cornerOf[t + 2];
            if (a === b || b === c || a === c) continue;
            const j = 3 * index[t], k = col[j].toFixed(4) + "," + col[j + 1].toFixed(4) + "," + col[j + 2].toFixed(4);
            let m = colorIds.get(k);
            if (void 0 === m) colorIds.set(k, m = colorIds.size);
            T.push(a, b, c), src.push(t / 3), color.push(m);
        }
        const nT = src.length, dead = new Uint8Array(nT), tris = Array.from({ length: nV }, () => []), planes = Array.from({ length: nV }, () => []),
            faces = Array.from({ length: nV }, () => []); // the faces around each corner at the start: normal, size
        const normal = (a, b, c) => {
            const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2],
                vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2],
                x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
            return l > 1e-9 ? [x / l, y / l, z / l, l] : null;
        };
        const STRIPE = 6; // a line of paint still shows when it is this much thinner than a pixel, so its borders move less
        const addPlane = (v, x, y, z, w, k = 1) => {
            const L = planes[v];
            for (let i = 0; i < L.length; i += 5) {
                const d = L[i] * x + L[i + 1] * y + L[i + 2] * z, s = d < 0 ? -1 : 1;
                if (d * s > 0.999999 && Math.abs(L[i + 3] - s * w) < 1e-4 && L[i + 4] >= k) return;
            }
            L.push(x, y, z, w, k);
        };
        const edges = new Map(), ekey = (a, b) => (a < b ? a * nV + b : b * nV + a);
        for (let t = 0; t < nT; t++) {
            const v = [T[3 * t], T[3 * t + 1], T[3 * t + 2]], n = normal(...v);
            for (const a of v) tris[a].push(t);
            if (!n) continue;
            const w = -(n[0] * P[3 * v[0]] + n[1] * P[3 * v[0] + 1] + n[2] * P[3 * v[0] + 2]);
            for (const a of v) addPlane(a, n[0], n[1], n[2], w), faces[a].push(n[0], n[1], n[2], n[3]);
            for (let e = 0; e < 3; e++) {
                const k = ekey(v[e], v[(e + 1) % 3]), E = edges.get(k);
                E ? E.push(t) : edges.set(k, [t]);
            }
        }
        for (const [k, E] of edges) {
            if (E.length === 2 && color[E[0]] === color[E[1]]) continue;
            const strict = E.length > 1 ? STRIPE : 1, a = Math.floor(k / nV), b = k % nV, ex = P[3 * b] - P[3 * a], ey = P[3 * b + 1] - P[3 * a + 1], ez = P[3 * b + 2] - P[3 * a + 2];
            for (const t of E) {
                const n = normal(T[3 * t], T[3 * t + 1], T[3 * t + 2]);
                let x = ey * n[2] - ez * n[1], y = ez * n[0] - ex * n[2], z = ex * n[1] - ey * n[0];
                const l = Math.hypot(x, y, z);
                if (l < 1e-9) continue;
                x /= l, y /= l, z /= l;
                const w = -(x * P[3 * a] + y * P[3 * a + 1] + z * P[3 * a + 2]);
                addPlane(a, x, y, z, w, strict), addPlane(b, x, y, z, w, strict);
            }
        }
        const costOf = (u, v) => {
            const L = planes[u], x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
            let m = 0;
            for (let i = 0; i < L.length; i += 5) m = Math.max(m, L[i + 4] * Math.abs(L[i] * x + L[i + 1] * y + L[i + 2] * z + L[i + 3]));
            return m;
        };
        // Connected pieces: one much smaller than the allowed error (a bauble) may lose its shape, down to four triangles.
        const piece = new Int32Array(nV).map((_, i) => i), top = v => {
            for (; piece[v] !== v; ) v = piece[v] = piece[piece[v]];
            return v;
        };
        for (let t = 0; t < nT; t++) piece[top(T[3 * t])] = top(T[3 * t + 1]), piece[top(T[3 * t + 1])] = top(T[3 * t + 2]);
        const box = new Map(), left = new Int32Array(nV);
        for (let v = 0; v < nV; v++) {
            const r = top(v), b = box.get(r) ?? [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
            for (let k = 0; k < 3; k++) b[k] = Math.min(b[k], P[3 * v + k]), b[k + 3] = Math.max(b[k + 3], P[3 * v + k]);
            box.set(r, b);
        }
        for (let t = 0; t < nT; t++) left[top(T[3 * t])]++;
        const keep = left.map(n => Math.min(4, n)); // no piece vanishes: a thin truss ends as flat strips
        const loose = v => {
            const b = box.get(top(v));
            return Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 4;
        };
        const gone = new Uint8Array(nV), stamp = new Uint32Array(nV), heap = [];
        const push = h => {
            let i = heap.push(h) - 1;
            for (; i > 0; ) {
                const p = (i - 1) >> 1;
                if (heap[p][0] <= h[0]) break;
                heap[i] = heap[p], i = p;
            }
            heap[i] = h;
        };
        const pop = () => {
            const top = heap[0], h = heap.pop();
            if (heap.length) {
                let i = 0;
                for (;;) {
                    let c = 2 * i + 1;
                    if (c >= heap.length) break;
                    c + 1 < heap.length && heap[c + 1][0] < heap[c][0] && c++;
                    if (heap[c][0] >= h[0]) break;
                    heap[i] = heap[c], i = c;
                }
                heap[i] = h;
            }
            return top;
        };
        const maxEps = Math.max(...epsList);
        // Short edges first among equals, so flat areas don't turn into long needles.
        const offer = (u, v) => {
            const c = costOf(u, v);
            c <= maxEps && push([c + 1e-4 * Math.min(1, 0.01 * Math.hypot(P[3 * u] - P[3 * v], P[3 * u + 1] - P[3 * v + 1], P[3 * u + 2] - P[3 * v + 2])), c, u, v, stamp[u], stamp[v]]);
        };
        const around = u => {
            const s = new Set;
            for (const t of tris[u]) if (!dead[t]) for (let c = 0; c < 3; c++) T[3 * t + c] !== u && s.add(T[3 * t + c]);
            return s;
        };
        for (let u = 0; u < nV; u++) for (const v of around(u)) offer(u, v);
        const allowed = (u, v, free) => {
            let lost = 0;
            for (const t of tris[u]) {
                if (dead[t]) continue;
                const a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2];
                if (a === v || b === v || c === v) {
                    lost++;
                    continue;
                }
                const o = normal(a, b, c), n = normal(a === u ? v : a, b === u ? v : b, c === u ? v : c);
                if (!n || !free && o && o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < 0.5) return !1;
            }
            return left[top(u)] - lost >= keep[top(u)];
        };
        const out = [], levels = epsList.map((e, i) => [e, i]).sort((a, b) => a[0] - b[0]);
        // soft: a piece smaller than the error (about a pixel) goes, unless it is a light: those show from far away.
        const lit = new Set();
        if (soft) for (let t = 0; t < nT; t++) {
            const j = 3 * index[3 * src[t]];
            LIGHTS.some((c) => Math.abs(c[0] - col[j]) + Math.abs(c[1] - col[j + 1]) + Math.abs(c[2] - col[j + 2]) < 0.03) && lit.add(top(T[3 * t]));
        }
        const snap = (error) => {
            const r = [];
            for (let t = 0; t < nT; t++) dead[t] || soft && 4 * loose(T[3 * t]) < error && !lit.has(top(T[3 * t])) || r.push(T[3 * t], T[3 * t + 1], T[3 * t + 2], src[t]);
            return r;
        };
        let at = 0;
        for (; heap.length; ) {
            const h = pop();
            for (; at < levels.length && h[1] > levels[at][0]; ) out[levels[at][1]] = snap(levels[at][0]), at++;
            if (at >= levels.length) break;
            const u = h[2], v = h[3];
            if (gone[u] || gone[v] || stamp[u] !== h[4] || stamp[v] !== h[5]) continue;
            if (!allowed(u, v, h[6])) {
                const c = Math.max(h[1], loose(u));
                !h[6] && c <= maxEps && push([c, c, u, v, h[4], h[5], !0]);
                continue;
            }
            for (const t of tris[u]) {
                if (dead[t]) continue;
                for (let c = 0; c < 3; c++) T[3 * t + c] === u && (T[3 * t + c] = v);
                const a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2];
                a === b || b === c || a === c ? (dead[t] = 1, left[top(v)]--) : tris[v].push(t);
            }
            const L = planes[u];
            for (let i = 0; i < L.length; i += 5) addPlane(v, L[i], L[i + 1], L[i + 2], L[i + 3], L[i + 4]);
            gone[u] = 1, tris[u] = [], tris[v] = tris[v].filter(t => !dead[t]), stamp[v]++;
            for (const w of around(v)) offer(v, w), offer(w, v);
        }
        for (; at < levels.length; at++) out[levels[at][1]] = snap(levels[at][0]);
        return { P, faces, levels: out };
    }

    // A level's arrays. A corner is shaded like the surface that was around it (the faces within about 37 degrees of the new
    // one), so a pipe with fewer sides keeps its light and dark instead of showing flat facets. Runs in the worker.
    function levelArrays(P, faces, run, pos, col, index) {
        const ids = new Map(), outPos = [], outNor = [], outCol = [], outIndex = [];
        for (let i = 0; i < run.length; i += 4) {
            const a = 3 * run[i], b = 3 * run[i + 1], c = 3 * run[i + 2], j = 3 * index[3 * run[i + 3]];
            const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
            let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
            const l = Math.hypot(x, y, z);
            if (l < 1e-9) continue;
            x /= l, y /= l, z /= l;
            const paint = col[j].toFixed(4) + "," + col[j + 1].toFixed(4) + "," + col[j + 2].toFixed(4);
            for (const v of [a, b, c]) {
                const F = faces[v / 3];
                let nx = 0, ny = 0, nz = 0;
                for (let f = 0; f < F.length; f += 4) {
                    if (F[f] * x + F[f + 1] * y + F[f + 2] * z < 0.8) continue;
                    nx += F[f] * F[f + 3], ny += F[f + 1] * F[f + 3], nz += F[f + 2] * F[f + 3];
                }
                const s = Math.hypot(nx, ny, nz);
                s > 1e-9 ? (nx /= s, ny /= s, nz /= s) : (nx = x, ny = y, nz = z);
                const k = v + "," + Math.round(nx * 1e3) + "," + Math.round(ny * 1e3) + "," + Math.round(nz * 1e3) + "," + paint;
                let n = ids.get(k);
                if (void 0 === n) ids.set(k, n = outPos.length / 3), outPos.push(P[v], P[v + 1], P[v + 2]), outNor.push(nx, ny, nz), outCol.push(col[j], col[j + 1], col[j + 2]);
                outIndex.push(n);
            }
        }
        return { pos: Float32Array.from(outPos), nor: Float32Array.from(outNor), col: Float32Array.from(outCol), index: outPos.length / 3 > 65535 ? Uint32Array.from(outIndex) : Uint16Array.from(outIndex) };
    }

    function work(e) {
        const { id, geoms, errors, soft } = e.data;
        let out = [], from = 0, sent = performance.now();
        geoms.forEach(({ pos, col, index }, i) => {
            try {
                const { P, faces, levels } = simplifyMesh(pos, col, index, errors, soft);
                out.push(levels.map((run) => levelArrays(P, faces, run, pos, col, index)));
            } catch (err) {
                console.error("Detail levels:", err);
                out.push(null);
            }
            // The first ones save the most, so they don't wait for the rest (many seconds on a slow processor).
            const last = i === geoms.length - 1;
            if (!last && performance.now() - sent < 150) return;
            postMessage({ id, out, from, last });
            out = [], from = i + 1, sent = performance.now();
        });
    }

    let worker, lastId = 0;
    const jobs = new Map();
    function start() {
        if (void 0 !== worker) return worker;
        try {
            const url = URL.createObjectURL(new Blob(["const LIGHTS = " + JSON.stringify(LIGHTS) + ";\n" + simplifyMesh + "\n" + levelArrays + "\nonmessage = " + work], { type: "text/javascript" }));
            worker = new Worker(url);
            worker.onmessage = (e) => {
                const done = jobs.get(e.data.id);
                e.data.last && jobs.delete(e.data.id);
                done?.(e.data.out, e.data.from);
            };
            worker.onerror = () => {
                worker = null; // every part keeps its full mesh
                jobs.clear();
                waiting = [];
            };
        } catch {
            worker = null;
        }
        return worker;
    }

    const trisOf = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
    const levelsOf = new WeakMap(); // a part's geometry -> "pending" or [{ geometry, error }], the full mesh first

    // Makes the levels of these part geometries, then calls done. A level is kept only if it saves a fair share.
    // A track's meshes are often rebuilt while the worker is busy, so everyone waiting hears about every finished job.
    let waiting = [];
    function prepare(T, geometries, done, soft) {
        const todo = geometries.filter((g) => !levelsOf.has(g));
        if (!start()) return;
        const errors = soft ? SOFT.errors : ERRORS;
        if (todo.length || geometries.some((g) => "pending" === levelsOf.get(g))) waiting.push(done);
        if (!todo.length) return;
        for (const g of todo) levelsOf.set(g, "pending");
        const id = ++lastId;
        jobs.set(id, (out, from) => {
            out.forEach((made, i) => {
                const g = todo[from + i], list = [{ geometry: g, error: 0 }];
                made?.forEach((a, k) => {
                    if (!(a.index.length / 3 < 0.85 * trisOf(list[list.length - 1].geometry))) return;
                    const q = new T.BufferGeometry();
                    // A mesh can lose its last triangle (a thin truss): nothing is drawn of it that far away.
                    q.setAttribute("position", new T.BufferAttribute(a.pos, 3));
                    q.setAttribute("normal", new T.BufferAttribute(a.nor, 3));
                    q.setAttribute("color", new T.BufferAttribute(a.col, 3));
                    // one value for every part: tells the snow to go by the normals, not by these larger triangles
                    q.setAttribute("nswsFar", new T.InstancedBufferAttribute(new Float32Array([1]), 1, false, 1e6));
                    q.setIndex(new T.BufferAttribute(a.index, 1));
                    q.boundingBox = g.boundingBox;
                    q.boundingSphere = g.boundingSphere;
                    list.push({ geometry: q, error: errors[k] });
                });
                levelsOf.set(g, list);
            });
            const all = waiting;
            jobs.size || (waiting = []);
            for (const f of all) f();
        });
        worker.postMessage({
            id,
            soft,
            errors,
            geoms: todo.map((g) => {
                const pos = g.attributes.position.array;
                return { pos, col: g.attributes.color.array, index: g.index ? g.index.array : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) };
            }),
        });
    }

    // One part type and colour (or its flat ground shadows): a mesh per level, refilled as the camera moves.
    // matrices: one Matrix4 per part. spheres: [x, y, z, radius] each. stretch: how much longer a shadow is than its part.
    class Group {
        constructor(T, levels, material, matrices, spheres, ranks, { culled, stretch = 1, share }) {
            const n = matrices.length;
            this.spheres = spheres;
            this.culled = culled;
            this.stretch = stretch;
            this.ranks = ranks;
            this.matrices = new Float32Array(16 * n);
            matrices.forEach((m, i) => m.toArray(this.matrices, 16 * i));
            this.levels = levels.map(({ geometry, error }) => {
                const g = share(geometry);
                const mesh = new T.InstancedMesh(g, material, n);
                mesh.instanceMatrix.setUsage(T.DynamicDrawUsage ?? 35048);
                const rankAt = ranks ? new T.InstancedBufferAttribute(new Uint16Array(4 * n), 4) : null;
                rankAt && g.setAttribute("zfRanks", rankAt);
                mesh.frustumCulled = false;
                mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
                mesh.userData.nswsSnow = true; // snow and the cinematic camera read the track's own meshes
                mesh.count = 0;
                mesh.visible = false;
                return { mesh, geometry: g, error, rankAt, parts: new Int32Array(n).fill(-1), next: new Int32Array(n), from: 0 };
            });
        }
        get meshes() {
            return this.levels.map((l) => l.mesh);
        }
        pick(eye, planes, focal, view) {
            const { spheres: s, levels: L } = this;
            for (const l of L) l.from = l.error * focal * this.stretch, l.n = 0;
            for (let i = 0, j = 0; j < s.length; i++, j += 4) {
                const x = s[j], y = s[j + 1], z = s[j + 2], r = s[j + 3];
                const away = Math.sqrt((x - eye[0]) ** 2 + (y - eye[1]) ** 2 + (z - eye[2]) ** 2), d = away - r - MOVED;
                if (!(d < view.far && (d < view.fog || y + r - eye[1] > view.band * d))) continue;
                if (this.culled) {
                    const reach = -(r + MOVED + 2 + 0.15 * away);
                    let out = false;
                    for (let p = 0; p < 16 && !out; p += 4) out = planes[p] * x + planes[p + 1] * y + planes[p + 2] * z + planes[p + 3] < reach;
                    if (out) continue;
                }
                let k = L.length - 1;
                while (k > 0 && d < L[k].from) k--;
                L[k].next[L[k].n++] = i;
            }
            for (const l of L) {
                const { mesh, n } = l;
                let same = n === mesh.count;
                for (let i = 0; same && i < n; i++) same = l.parts[i] === l.next[i];
                mesh.visible = n > 0;
                if (same) continue;
                const to = mesh.instanceMatrix, at = l.rankAt;
                for (let i = 0; i < n; i++) {
                    const p = l.next[i];
                    for (let c = 0; c < 16; c++) to.array[16 * i + c] = this.matrices[16 * p + c];
                    if (at) for (let c = 0; c < 4; c++) at.array[4 * i + c] = this.ranks[4 * p + c];
                }
                mesh.count = n;
                [l.parts, l.next] = [l.next, l.parts];
                for (const a of [to, at])
                    if (a && n) a.clearUpdateRanges(), a.addUpdateRange(0, a.itemSize * n), a.needsUpdate = true;
            }
        }
        // Every level once, so their buffers go to the graphics card while the track loads.
        warm() {
            for (const l of this.levels) {
                if (l.mesh.count) continue;
                l.mesh.instanceMatrix.array.set(this.matrices.subarray(0, 16));
                l.mesh.instanceMatrix.needsUpdate = true;
                l.parts[0] = -1;
                l.mesh.count = 1;
                l.mesh.visible = true;
            }
        }
    }

    // view: { far, fog, band } as the track's distance culling has them. pixels: the error allowed on screen.
    function update(state, groups, camera, view, pixels, height) {
        null === camera.parent && camera.updateMatrixWorld();
        const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, was = state.detailAt;
        if (was && was.groups === groups && was.far === view.far && was.fog === view.fog && was.height === height && !was.warm) {
            let turned = 0;
            for (let i = 0; i < 11; i++) turned = Math.max(turned, Math.abs(e[i] - was.e[i]));
            if (turned < TURNED && Math.hypot(e[12] - was.e[12], e[13] - was.e[13], e[14] - was.e[14]) < MOVED && Math.abs(p[0] / was.p0 - 1) < ZOOMED && Math.abs(p[5] / was.p5 - 1) < ZOOMED) return;
        }
        const fresh = groups.filter((g) => !g.warmed), warm = fresh.length > 0;
        state.detailAt = { groups, far: view.far, fog: view.fog, height, warm, e: Array.from(e), p0: p[0], p5: p[5] };
        // The four side planes, facing in.
        const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements, planes = new Float64Array(16);
        for (let k = 0; k < 4; k++) {
            const a = k >> 1, s = k & 1 ? -1 : 1, q = [0, 1, 2, 3].map((c) => m[4 * c + 3] + s * m[4 * c + a]), l = Math.hypot(q[0], q[1], q[2]) || 1;
            for (let c = 0; c < 4; c++) planes[4 * k + c] = q[c] / l;
        }
        const eye = [e[12], e[13], e[14]], focal = (p[5] * height) / 2 / pixels;
        for (const g of groups) g.pick(eye, planes, focal, view);
        for (const g of fresh) g.warmed = true, g.warm();
    }

    self.NswsDetail = {
        // Which of a track's instanced parts get levels: [{ geometry, parts }] in, the heavy ones out, those that save the
        // most for the time they take first. soft: there is no graphics card.
        heavy(list, soft) {
            const min = soft ? SOFT : { track: MIN_TRACK_TRIS, type: MIN_TYPE_TRIS, part: MIN_PART_TRIS };
            const worth = ({ geometry, parts }) => parts.length / trisOf(geometry) ** 0.3;
            let all = 0;
            for (const { geometry, parts } of list) all += trisOf(geometry) * parts.length;
            return all < min.track ? [] : list.filter(({ geometry, parts }) => trisOf(geometry) >= min.part && trisOf(geometry) * parts.length >= min.type).sort((a, b) => worth(b) - worth(a));
        },
        // Without a graphics card: the small types that get their own meshes instead of being merged, so they can have
        // levels. list: [geometry, how many] each.
        apart(list) {
            let all = 0;
            for (const [g, n] of list) all += trisOf(g) * n;
            return new Set(all < SOFT.track ? [] : list.filter(([g, n]) => trisOf(g) >= SOFT.part && trisOf(g) * n >= SOFT.type).map(([g]) => g));
        },
        levels: (geometry) => (Array.isArray(levelsOf.get(geometry)) ? levelsOf.get(geometry) : null),
        prepare,
        Group,
        update,
    };
})();

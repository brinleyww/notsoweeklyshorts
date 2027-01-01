// Better Editor's effects inside the fast frame (tas-studio/src/fast/fx.ts, in tas-fast.wasm): what of the track, the car and the
// numbers of the script the track runs with it works from. Only for the scripts whose text is known to do those sums (KNOWN); with
// any other, and on a track with a checkpoint turned by 45 degrees, the script itself goes on doing them.
self.__tasFx = (() => {
    const KNOWN = new Set(['65f8b238', '433941ac', '2c32a703', 'b0709a9c', 'd3db2553']);
    const CARS = ['Stadium', 'Snow', 'Rally', 'Desert'], TURBOS = ['Turbo', 'Super', 'Ultra'], REACTORS = ['ReactorUp', 'ReactorDown', 'Reactor2Up', 'Reactor2Down'];
    const TYPES = ['', ...TURBOS, 'Roulette', ...REACTORS, 'ReactorOriented', 'Reactor2Oriented', 'Slow', 'Reset', 'ResetWheels', 'NoGrip', 'NoEngine', 'NoBrake', 'NoSteer', 'Cruise', 'Fragile', 'Bumper', 'Bumper2', 'CarStadium', 'CarSnow', 'CarRally', 'CarDesert', 'Water', 'Shallow'];
    const CELLS = 1 << 20, CURVES = 24, CURVE = 520;
    const hash = (s) => { let h = 2166136261; for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619); return (h >>> 0).toString(16); };
    const num = (x, or = 0) => (x == null ? or : typeof x === 'object' ? 1 : Number(x));
    const walk = (x, path) => { for (const k of path.split('.')) x = x?.[k]; return x; };
    const listOf = (module) => JSON.parse(new TextDecoder().decode(WebAssembly.Module.customSections(module, 'fx')[0]));

    /** The script's tables and this car of its, when the fast frame can do its sums; otherwise null. */
    function partsOf(TM, id) {
        const P = TM?.fxStep?.parts?.(), c = P?.cars.get(id);
        if (!c || !c.active || P.TEST || (!self.__tasFxAny && !KNOWN.has(hash(P.text)))) return null;
        if (c.gates?.length || c.zones.length > 4096 || Object.values(P.TYRES.table).filter((r) => r.slick).length > 1) return null;
        if (curvesOf(P).some((l) => l.length > 32) || Object.keys(P.VEHICLES).some((n) => !CARS.includes(n))) return null;
        if (P.PAGE_OVER) for (const l of c.cells.values()) if (l.over === P.PAGE_OVER) return null;
        return { P, c };
    }
    const curvesOf = (P) => [...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((u) => P.SURFACES[u]?.turn), ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((u) => P.SURFACES[u]?.turnFree), P.SLIDE_TECH.speed.low.best, P.SLIDE_TECH.speed.road.best, ...CARS.map((n) => P.VEHICLES[n]?.accel)].map((l) => l || []);
    function rowOf(P, t, i) {
        switch (t) {
            case 's': { const S = P.SURFACES[i], L = S?.turnLevel || [3, 8]; return { ...S, turnLo: Math.cos((L[1] * Math.PI) / 180), turnHi: Math.cos((L[0] * Math.PI) / 180) }; }
            case 'i': return i < 9 ? P.SURFACES[i]?.ice : i === 9 ? P.NOGRIP.ice : Object.values(P.TYRES.table).find((r) => r.slick)?.slick;
            case 't': { const T = P.TYRES.table; return i < 8 ? T[i] || T.road : [T.road, T.air, T.water][i - 8]; }
            case 'v': { const V = P.VEHICLES[CARS[i]]; return V && { ...V, rear: V.rearGrip || V.grip, dampIn: V.susp && (V.susp.dampIn ?? V.susp.damp), shed: P.TYRES.shed[CARS[i]] || 1, ices: V.ices.reduce((a, u) => a | (1 << u), 0) }; }
            case 'b': return P.TURBO[TURBOS[i]];
            case 'r': return P.REACTOR[REACTORS[i]];
            case 'p': return P.REACTOR_PLATES[TYPES[5 + i]];
            case 'k': return P.BUMPER[TYPES[20 + i]];
            case 'w': return [P.WATER.deep, P.WATER.shallow][i];
        }
    }

    class Fx {
        /** How many bytes it takes in the physics' memory. */
        static bytes(k, list, { c }) {
            return 64 + 8 * (list.size + 361 + 10 * (c.floors?.length ?? 0) + 6 * c.spawns.length) + CURVES * CURVE + k.fxRecord() + 8 + k.fxWork() + k.fxHash() + c.zones.length * k.fxZone() + CELLS;
        }
        /** memory: gives the bytes as they are now (growing makes new ones). */
        constructor(k, list, { P, c }, memory, base, sines) {
            Object.assign(this, { k, list, P, c, memory, D: null, I: null, U: null });
            const { D, U } = this.views(), Z = c.zones.length, floors = c.floors ?? [];
            let at = (base + 15) & ~15;
            const take = (bytes) => { const a = at; at = (at + bytes + 7) & ~7; return a; };
            const T = take(8 * list.size), curve = take(CURVES * CURVE), sine = take(8 * 361), zones = take(Z * k.fxZone()), fl = take(80 * floors.length), sp = take(48 * c.spawns.length), work = take(k.fxWork()), table = take(k.fxHash());
            this.R = take(k.fxRecord());
            this.at = this.from = at;
            this.end = at + CELLS - 64;
            U.fill(0, T, at);
            list.scalars.forEach(([path, or], i) => (D[(T >> 3) + i] = num(walk(P, path), or)));
            for (const t in list.rows) {
                const r = list.rows[t];
                for (let i = 0; i < r.n; i++) { const row = rowOf(P, t, i); for (const [path, n, or, off] of r.fields) for (let j = 0; j < n; j++) D[(T >> 3) + r.at + i * r.width + off + j] = num(n > 1 ? walk(row, path)?.[j] : walk(row, path), or); }
            }
            curvesOf(P).forEach((l, i) => { const a = curve + i * CURVE; this.I[a >> 2] = l.length; l.forEach(([x, y], j) => { D[(a >> 3) + 1 + 2 * j] = x; D[(a >> 3) + 2 + 2 * j] = y; }); });
            for (let i = 0; i <= 360; i++) D[(sine >> 3) + i] = sines[i % 360];
            c.zones.forEach((q, i) => this.zone(zones + i * k.fxZone(), q));
            floors.forEach((q, i) => D.set([...q.at, ...q.pos, ...q.quat], (fl + 80 * i) >> 3));
            c.spawns.forEach((g, i) => D.set([g.x, g.y, g.z, ...g.dir], (sp + 48 * i) >> 3));
            k.fxSetup(T, this.R, work, table, zones, Z, fl, floors.length, sp, c.spawns.length, curve, sine, c.walls.tris.length ? 1 : 0, c.mags?.tris.length ? 1 : 0);
            this.own = Object.fromEntries(list.own.map((n, i) => [n, (this.R >> 3) + i]));
            this.take(c);
        }
        views() { const b = this.memory().buffer; if (!this.D || this.D.buffer !== b) { this.D = new Float64Array(b); this.I = new Int32Array(b); this.U = new Uint8Array(b); } return this; }
        get(name) { return this.views().D[this.own[name]]; }

        zone(a, q) {
            const { D } = this, o = a >> 3, PAD = this.P.ZONE_PAD ?? 4;
            const box = (at, b) => { D.set([...b.min, ...b.max, b.obb ? 1 : 0], at); if (b.obb) D.set([...b.obb.c, ...b.obb.A.flatMap((v) => [...v]), ...b.obb.h], at + 7); };
            box(o, q);
            D.set([Math.max(0, TYPES.indexOf(q.type)), q.hold ? 1 : 0, q.surface ?? 0, q.surface != null ? 1 : 0, ...q.centre, ...q.fwd, ...q.right, ...q.up], o + 22);
            if (q.deck) { D.set([1, q.deck.height, ...q.deck.base], o + 38); box(o + 43, q.deck); }
            for (let n = 0; n < 3; n++) { D[o + 65 + 2 * n] = q.min[n] - PAD; D[o + 66 + 2 * n] = Math.max(q.max[n], n == 1 && q.surface != null ? q.surface : -Infinity) + PAD; }
        }

        /** The script's record of the car, as the fast frame keeps it. */
        take(c) {
            const { D, I, U } = this.views(), R = this.R, o = this.own, own = {}, P = this.P;
            for (const n in o) if (typeof c[n] === 'number' || typeof c[n] === 'boolean') own[n] = Number(c[n]);
            own.boost = c.boost ? 1 + TURBOS.findIndex((n) => P.TURBO[n].accel === c.boost.accel) : 0;
            own.reactor = c.reactor ? 1 + REACTORS.findIndex((n) => P.REACTOR[n].level === c.reactor.level && P.REACTOR[n].dir === c.reactor.dir) : 0;
            own.vehicle = CARS.indexOf(c.vehicle); own.cpVehicle = CARS.indexOf(c.cpVehicle);
            own.want = c.kickWant ? (c.kickWant.neo ? 1 : 2) : 0; own.wantSide = c.kickWant?.side ?? 0;
            own.hasPath = c.pathWas != null ? 1 : 0; own.hasWall = c.wallH != null ? 1 : 0; own.hasYaw = c.yawWas != null ? 1 : 0; own.hasSlip = c.slipWas != null ? 1 : 0; own.hasStock = c.stockGrip != null ? 1 : 0;
            own.hasState = c.lastState ? 1 : 0;
            if (c.ctl) own.hasCtl = 1, own.ctlDown = c.ctl.down ? 1 : 0, own.ctlLeft = c.ctl.left ? 1 : 0, own.ctlRight = c.ctl.right ? 1 : 0;
            if (c.susp0) own.hasSusp = 1, c.susp0.flat().forEach((v, i) => (own['susp' + i] = v));
            if (c.last) own.hasLast = 1, own.lastX = c.last.x, own.lastY = c.last.y, own.lastZ = c.last.z, own.lastVx = c.last.vx, own.lastVy = c.last.vy, own.lastVz = c.last.vz;
            if (c.hit) own.hasHit = 1, own.hitSx = c.hit.sx, own.hitSy = c.hit.sy, own.hitSz = c.hit.sz, own.hitVx = c.hit.vx, own.hitVy = c.hit.vy, own.hitVz = c.hit.vz, own.hitFrames = c.hit.frames, own.hitQuiet = c.hit.quiet;
            c.tyres.forEach((t, w) => { own['wet' + w] = t.wet; own['ice' + w] = t.ice; own['mud' + w] = t.mud; });
            const inside = [...c.inside].sort((a, b) => a - b);
            own.insideN = inside.length;
            U.fill(0, R, R + this.k.fxRecord());
            for (const n in own) D[o[n]] = own[n];
            const state = R + 8 * this.list.own.length;
            if (c.lastState) U.set(new Uint8Array(c.lastState).subarray(0, 236), state);
            inside.forEach((i, j) => (I[(state + 240 >> 2) + j] = i | ((TURBOS.indexOf(c.holds?.[i]) + 1) << 16)));
        }
        save() { return this.views().U.slice(this.R, this.R + this.k.fxUsed()); }
        load(own) { this.views().U.set(own, this.R); }

        /** What is at a cell, fetched once (fx.ts, fetch): 0 when nothing is. */
        need(kind, x, y, z) {
            if (kind < 0) { this.at = this.from; return 0; }
            const { P, c } = this;
            this.views();
            if (kind === 0) return this.cell(c.cells.get(P.cellKey(x, y, z)), x, y, z);
            if (kind === 4) {
                const PAD = P.ZONE_PAD ?? 4, CELL = P.ZONE_CELL ?? 20, far = (v) => Math.floor(v / CELL), here = [x, y, z], ids = [];
                c.zones.forEach((q, i) => { if (here.every((v, a) => far(q.min[a] - PAD) <= v && v <= far(Math.max(q.max[a], a == 1 && q.surface != null ? q.surface : -Infinity) + PAD))) ids.push(i); });
                const at = this.room(8 + 4 * ids.length);
                this.I[at >> 2] = ids.length; this.I.set(ids, (at >> 2) + 1);
                return at;
            }
            const M = [, c.walls, c.mags, c.tops][kind], ids = new Set();
            if (kind === 3) for (const t of M.cells.get(P.cellKey(x, 0, z)) ?? []) ids.add(t);
            else for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const t of M.cells.get(P.cellKey(x + i, y + j, z + k)) ?? []) ids.add(t);
            if (!ids.size) return 0;
            const at = this.room(8 + 72 * ids.size);
            this.I[at >> 2] = ids.size;
            let o = (at >> 3) + 1;
            for (const t of ids) for (let j = 0; j < 9; j++) this.D[o++] = M.tris[t * 9 + j];
            return at;
        }
        room(bytes) {
            if (bytes > this.end - this.from) throw new Error('too much in one place for the fast frame');
            if (this.at + bytes > this.end) { this.k.fxFlush(); this.at = this.from; }
            const at = this.at;
            this.at = (at + bytes + 7) & ~7;
            return at;
        }
        cell(l, x, y, z) {
            if (!l) return 0;
            const { P } = this, over = !!l.over && (!!l.stock || l.length > 1), one = over ? P.oneGround(l) : null, same = over ? one != null && !l.stock : !l.some((e) => e.r);
            if (same) { const at = this.room(16), e = over ? null : l.find((e) => e.u != null); this.I.set([0, over ? one : e ? e.u : -1], at >> 2); return at; }
            const key = P.cellKey(x, y, z), parts = l.map((e, i) => ({ e, boxes: e.r ? e.r.byCell?.get(key) ?? e.r.boxes : null, faces: over ? P.overFaces(l, i, x, y, z) : null }));
            const at = this.room(16 + 128 * l.length + parts.reduce((n, p) => n + 56 * (p.boxes?.length ?? 0) + (p.faces ? 8 * (p.faces.T.length + p.faces.B.length) : 0), 0)), { D, I } = this;
            I.set([l.length, one ?? -1, (l.stock ? 1 : 0) | (over ? 2 : 0), 0], at >> 2);
            let to = at + 16 + 128 * l.length;
            parts.forEach(({ e, boxes, faces }, i) => {
                const a = at + 16 + 128 * i;
                I.set([e.u ?? -1, boxes ? boxes.length + 1 : 0, 0, 0, 0, 0, 0, 0], a >> 2);
                if (boxes) { D.set([e.r.x, e.r.y, e.r.z, ...e.r.M], (a + 32) >> 3); I[(a + 8) >> 2] = to; for (const [lo, hi, u] of boxes) D.set([...lo, ...hi, u ?? 2], to >> 3), (to += 56); }
                if (faces) { I[(a + 12) >> 2] = faces.T.length / 9; I[(a + 16) >> 2] = to; D.set(faces.T, to >> 3); to += 8 * faces.T.length; I[(a + 20) >> 2] = to; D.set(faces.B, to >> 3); to += 8 * faces.B.length; }
            });
            return at;
        }
    }
    return { partsOf, listOf, hash, Fx };
})();

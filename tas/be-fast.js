// The speed-ups of Better Editor's own physics script (its repository's tm_runtime.js), for the versions older tracks are
// kept on: the same sums in the same order. Each group goes in only where all of its text is there, so another version
// runs as it is.
window.__tasBeFast = (() => {
    const GROUPS = {
        views: [
            [`new Uint32Array(heap.buffer)`,
`viewsOf(heap).U`],
            [`new Float32Array(heap.buffer)`,
`viewsOf(heap).F`],
            [`new Int32Array(heap.buffer)`,
`viewsOf(heap).I`],
            [`  const cars = new Map();
`,
`  let views = null;
  function viewsOf(heap) {
    const b = heap.buffer;
    return views && views.b === b ? views : (views = { b, U: new Uint32Array(b), I: new Int32Array(b), F: new Float32Array(b) });
  }
  const alike = (T) => {
    const all = {};
    for (const k in T) for (const n in T[k]) all[n] = undefined;
    for (const k in T) T[k] = { ...all, ...T[k] };
  };
  alike(SURFACES);
  alike(VEHICLES);
  alike(TYRES.table);

  const cars = new Map();
`],
        ],
        save: [
            [`    if (c && saved) Object.assign(c, structuredClone(saved));
`,
`    if (!c || !saved) return;
    Object.assign(c, structuredClone(saved));
    for (const n in VEHICLES) {
      if (c.vehicle === n) c.vehicle = n;
      if (c.cpVehicle === n) c.cpVehicle = n;
    }
`],
        ],
        tile: [
            [`    if (l.over && px != null) {
      const gaps = l.map((e) => (l.over === PAGE_OVER ? pageGap(e.span, px, py, pz) : faceGap(overTris(l, e, cx, cy, cz), px, py, pz))),
        near = Math.min(...gaps);
      if (near < Infinity) l = l.filter((e, i) => gaps[i] <= near + OVER.tie);
      else if (l.stock) return null;
    }
    for (const e of l) {
      if (!e.r) continue;
`,
`    let limit = null;
    if (l.over && px != null && (l.stock || l.length > 1)) {
      const one = car ? oneGround(l) : null;
      if (one != null && !l.stock) return one;
      let near = Infinity;
      for (let i = 0; i < l.length && !(one != null && near < Infinity); i++) near = Math.min(near, (cellGaps[i] = l.over === PAGE_OVER ? pageGap(l[i].span, px, py, pz) : faceGap(overFaces(l, i, cx, cy, cz), px, py, pz)));
      if (near < Infinity) {
        if (one != null) return one;
        limit = near + OVER.tie;
      } else if (l.stock) return null;
    }
    for (let i = 0; i < l.length; i++) {
      const e = l[i];
      if (!e.r || (limit != null && !(cellGaps[i] <= limit))) continue;
`],
            [`      for (const [a, b, u] of e.r.byCell?.get(k) ?? e.r.boxes) if (lx >= a[0] && lx <= b[0] && ly >= a[1] && ly <= b[1] && lz >= a[2] && lz <= b[2]) return u ?? 2;
    }
    for (const e of l) if (e.u != null) return e.u;
    return null;
`,
`      const boxes = e.r.byCell?.get(k) ?? e.r.boxes;
      for (let n = 0; n < boxes.length; n++) {
        const q = boxes[n],
          a = q[0],
          b = q[1];
        if (lx >= a[0] && lx <= b[0] && ly >= a[1] && ly <= b[1] && lz >= a[2] && lz <= b[2]) return q[2] ?? 2;
      }
    }
    for (let i = 0; i < l.length; i++) if (l[i].u != null && (limit == null || cellGaps[i] <= limit)) return l[i].u;
    return null;
`],
            [`  const cellAt = (cells, x, y, z, px, py, pz) => {
`,
`  const cellGaps = [];
  const carCell = (cells, k, at) => {
    const m = (cells.last ??= { k: new Float64Array(16).fill(NaN), l: [] });
    if (m.k[at] !== k) (m.k[at] = k), (m.l[at] = cells.get(k) || null);
    return m.l[at];
  };
  const oneGround = (l) => {
    if (l.one === undefined) {
      const u = l[0].u;
      l.one = u != null && l.every((e) => !e.r && e.u === u) ? u : null;
    }
    return l.one;
  };
  const cellAt = (cells, x, y, z, px, py, pz, car = false) => {
`],
            [`  function faceGap(T, x, y, z) {
    const t = OVER.touch;
    let best = Infinity;
    for (let i = 0; i < T.length; i += 9) {
      if (x < Math.min(T[i], T[i + 3], T[i + 6]) - t || x > Math.max(T[i], T[i + 3], T[i + 6]) + t) continue;
      if (y < Math.min(T[i + 1], T[i + 4], T[i + 7]) - t || y > Math.max(T[i + 1], T[i + 4], T[i + 7]) + t) continue;
      if (z < Math.min(T[i + 2], T[i + 5], T[i + 8]) - t || z > Math.max(T[i + 2], T[i + 5], T[i + 8]) + t) continue;
`,
`  function faceGap(faces, x, y, z) {
    const { T, B } = faces,
      t = OVER.touch;
    let best = Infinity;
    for (let i = 0, b = 0; i < T.length; i += 9, b += 6) {
      if (x < B[b] || x > B[b + 1] || z < B[b + 4] || z > B[b + 5] || y < B[b + 2] || y > B[b + 3]) continue;
`],
            [`  // How far (x, y, z) is from the nearest of the triangles T (9 numbers each), or Infinity past OVER.touch.
`,
`  function overFaces(l, i, cx, cy, cz) {
    const all = (l.faces ??= []),
      e = l[i];
    let f = all[i];
    if (f && f.e === e) return f;
    const T = overTris(l, e, cx, cy, cz),
      B = new Float64Array((T.length / 9) * 6),
      t = OVER.touch;
    for (let k = 0, b = 0; k < T.length; k += 9)
      for (let a = 0; a < 3; a++) {
        B[b++] = Math.min(T[k + a], T[k + a + 3], T[k + a + 6]) - t;
        B[b++] = Math.max(T[k + a], T[k + a + 3], T[k + a + 6]) + t;
      }
    return (all[i] = { e, T, B });
  }
`],
            [`    let l = cells.get(k);
    if (!l) return null;
`,
`    const l = car ? carCell(cells, k, (cx + 3 * cz + 5 * cy) & 15) : cells.get(k);
    if (!l) return null;
`],
            [`F[g + 6] - F[g + 2] * 0.1, F[g + 4], F[g + 5], F[g + 6]),`,
`F[g + 6] - F[g + 2] * 0.1, F[g + 4], F[g + 5], F[g + 6], true),`],
        ],
        zones: [
            [`    const cell = G.cells.get(Math.floor(x / ZONE_CELL) + ',' + Math.floor(y / ZONE_CELL) + ',' + Math.floor(z / ZONE_CELL)) || [];
`,
`    const cx = Math.floor(x / ZONE_CELL),
      cy = Math.floor(y / ZONE_CELL),
      cz = Math.floor(z / ZONE_CELL);
    if (G.cx !== cx || G.cy !== cy || G.cz !== cz) (G.last = G.cells.get(cx + ',' + cy + ',' + cz) || []), (G.cx = cx), (G.cy = cy), (G.cz = cz);
    const cell = G.last;
`],
            [`G = { all: zones.map((q, i) => i), always: [], cells: new Map() };`,
`G = { all: zones.map((q, i) => i), always: [], cells: new Map(), cx: null, cy: null, cz: null, last: null };`],
        ],
        reach: [
            [`      const i = near[k],
        q = c.zones[i],
`,
`      const i = near[k];
      if (!inside.has(i) && zoneFar(reach, i, x, y, z)) continue;
      const q = c.zones[i],
`],
            [`    const near = zoneList(c.zones, inside, x, y, z);
`,
`    const near = zoneList(c.zones, inside, x, y, z),
      reach = zoneReach(c.zones);
`],
            [`  function fxTouch(q, x, y, z, qx,`,
`  function zoneReach(zones) {
    let B = zones.reach;
    if (!B) {
      B = zones.reach = new Float64Array(zones.length * 6);
      zones.forEach((q, i) => {
        for (let a = 0; a < 3; a++) {
          B[i * 6 + a * 2] = q.min[a] - ZONE_PAD;
          B[i * 6 + a * 2 + 1] = Math.max(q.max[a], a == 1 && q.surface != null ? q.surface : -Infinity) + ZONE_PAD;
        }
      });
    }
    return B;
  }
  function zoneFar(B, i, x, y, z) {
    const b = i * 6;
    return x < B[b] || x > B[b + 1] || z < B[b + 4] || z > B[b + 5] || y < B[b + 2] || y > B[b + 3];
  }
  function fxTouch(q, x, y, z, qx,`],
        ],
        tyres: [
            [`        ices = !!V && V.ices.includes(u),`,
`        ices = !!(R.ice || R.freeze) && !!V && V.ices.includes(u),`],
        ],
        turn: [
            [`      const T = SURFACES[u].turn,
        Lv = SURFACES[u].turnLevel || [3, 8];
      if (!on[u] || !T || c.bug > 0) continue;
      const lo = Math.cos((Lv[1] * Math.PI) / 180),
        hi = Math.cos((Lv[0] * Math.PI) / 180),
`,
`      if (!on[u] || c.bug > 0) continue;
      const T = SURFACES[u].turn;
      if (!T) continue;
      const Lv = SURFACES[u].turnLevel || TURN_LEVEL,
        ends = (turnCos[u] ??= [Math.cos((Lv[1] * Math.PI) / 180), Math.cos((Lv[0] * Math.PI) / 180)]),
        lo = ends[0],
        hi = ends[1],
`],
            [`  function fxStep(carId, heap, stateBuffer) {
`,
`  const TURN_LEVEL = [3, 8],
    turnCos = [];
  function fxStep(carId, heap, stateBuffer) {
`],
        ],
        spin: [
            [`  function turnVelocity(F, v, ux, uy, uz, turn) {
    const c0 = Math.cos(-turn),
      s0 = Math.sin(-turn),
      x = F[v],
`,
`  function turnVelocity(F, v, ux, uy, uz, turn) {
    turnBy(F, v, ux, uy, uz, Math.cos(-turn), Math.sin(-turn));
  }
  function turnBy(F, v, ux, uy, uz, c0, s0) {
    const x = F[v],
`],
            [`    turnVelocity(F, v, ux, uy, uz, -a);
    turnBody(F, body, av, ux, uy, uz, a);
`,
`    const c0 = Math.cos(a),
      s0 = Math.sin(a);
    turnBy(F, v, ux, uy, uz, c0, s0);
    turnBodyBy(F, body, av, ux, uy, uz, c0, s0);
`],
            [`  function turnBody(F, body, av, ux, uy, uz, a) {
    turnVelocity(F, av, ux, uy, uz, -a);
    const c0 = Math.cos(a),
      s0 = Math.sin(a);
    for (const b of [(body + 4) >> 2, (body + 68) >> 2])
      for (let j = 0; j < 3; j++) {
`,
`  function turnBody(F, body, av, ux, uy, uz, a) {
    turnBodyBy(F, body, av, ux, uy, uz, Math.cos(a), Math.sin(a));
  }
  function turnBodyBy(F, body, av, ux, uy, uz, c0, s0) {
    turnBy(F, av, ux, uy, uz, c0, s0);
    for (let n = 0, b = (body + 4) >> 2; n < 2; n++, b += 16)
      for (let j = 0; j < 3; j++) {
`],
        ],
    };
    const PARTS = 'SURFACES VEHICLES TYRES TURBO REACTOR REACTOR_PLATES REACTOR_PICK REACTOR_AIR NOGRIP WATER AIR FLIGHT BUMPER BOUNCE MAGNET SLIDE SLIDE_DRIVE SLIDE_TECH ICE_BRAKE ICE_TOP TURN_BUILD BUG KICK OVER FX_BOX DECK_REACH ZONE_PAD ZONE_CELL G PAGE_OVER TEST cars cellKey oneGround overFaces';
    const CODE = 'fxControls suspension fxSkip fxStep settleSpawn turnVelocity turnBy turnCar turnBody turnBodyBy engineKeep speedKinds neoGround slippery lerpTable smooth clear cellAt carCell oneGround faceGap overFaces closestOnTri plasticNormal magnetNear iceTop zoneList zoneReach zoneFar zoneHas fxTouch boxesMeet bumperTouch groundPoints reactorPick cellKey carPointer';
    return (js) => {
        js = js.replace(/\r\n/g, "\n");
        for (const g of Object.values(GROUPS)) if (g.every(([a]) => js.includes(a))) for (const [a, b] of g) js = js.split(a).join(b);
        // The search's worker gives the car's state where the physics left it (view, bytes) in place of a copy of it.
        if (js.includes('  function fxStep(carId, heap, stateBuffer) {\n')) {
            js = js.replace('  function fxStep(carId, heap, stateBuffer) {\n', (m) => `  fxStep.inPlace = (id) => !cars.get(id)?.gates?.length;\n${m}`);
            js = js.split('new DataView(stateBuffer)').join('(stateBuffer.view ?? new DataView(stateBuffer))').split('new Uint8Array(stateBuffer)').join('(stateBuffer.bytes ?? new Uint8Array(stateBuffer))');
        }
        // Its tables, its cars, and the text of everything that makes its physics: the fast frame does the same sums itself where it knows the text (tas-fx.js).
        const all = (names) => names.split(' ').map((n) => `${n}: typeof ${n} == 'undefined' ? null : ${n}`).join(', ');
        js = js.replace('  function fxStep(carId, heap, stateBuffer) {\n', (m) => `  fxStep.parts = () => ({ ${all(PARTS)}, text: [Object.values({ ${all(CODE)} }), TYRES.heatOf, TYRES.row, TYRES.step, TYRES.factor].flat().join('\\n') });\n${m}`);
        // A saved car leaves out the track's magnet faces too: they are the track's, and never change.
        return js.replace(/const \{ (zones, cells(?:, \w+)*), \.\.\.own \} = c;/, (m, l) => (/\bmags\b/.test(l) ? m : `const { ${l}, mags, ...own } = c;`));
    };
})();

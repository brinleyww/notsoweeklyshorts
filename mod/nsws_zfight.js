// No z-fighting between track parts: the Better Editor's fix (BE tm_zfight.js) for the meshes races draw. Where faces of two
// parts lie in one plane the depth buffer can't tell which is in front. Each part gets a rank for each of nine ways its
// faces can look, and the block material draws a ranked face a hair closer per rank (upright ones: the loser a hair
// further). Drawing only. Keep the constants, the shader and the order in above() the same as the editor's, or the two show
// different winners.
// A part's ranks are three numbers of 3 x 4 bits (part.zfRanks, undefined when all are 0); main.bundle.js puts them in the
// "zfRanks" attribute, per instance or per vertex of a merged mesh. A mesh without the attribute reads 0.
(function () {
  'use strict';
  const CLOSE = 0.1; // ranks never bring a face forward by more than this, but for the last step far away
  const BACK = 0b100110011; // the ways whose losing face moves back instead

  const VERT_BODY = `#include <project_vertex>
    if (zfRanks != vec3(0.0)) {
      vec3 zfW = normal;
      #ifdef USE_INSTANCING
        zfW = mat3(instanceMatrix) * zfW;
      #endif
      zfW = normalize(zfW);
      int zfWay = abs(zfW.x) > 0.999 ? (zfW.x > 0.0 ? 0 : 1) : abs(zfW.y) > 0.999 ? (zfW.y > 0.0 ? 2 : 3) : abs(zfW.z) > 0.999 ? (zfW.z > 0.0 ? 4 : 5) : zfW.y > 0.1 ? 6 : zfW.y < -0.1 ? 7 : 8;
      float zfRank = float((ivec3(zfRanks + 0.5)[zfWay / 3] >> (4 * (zfWay % 3))) & 15);
      if (zfRank > 0.0) {
        vec3 zfN = normalize(transformedNormal);
        float zfOff = max(abs(dot(zfN, mvPosition.xyz)), 0.2);
        float zfSlope = (abs(zfN.x) / projectionMatrix[0][0] + abs(zfN.y) / projectionMatrix[1][1]) / zfOff;
        float zfMost = max(${CLOSE} * abs(projectionMatrix[3][2]) / zfOff, gl_Position.w * 1.6e-7);
        float zfShift = min(zfRank * (3e-5 + gl_Position.w * (2.4e-7 + 4e-6 * zfSlope)), zfMost);
        gl_Position.z += ((${BACK} >> zfWay) & 1) == 1 ? zfShift : -zfShift;
      }
    }`;

  // Before the other mods patch the material: they wrap this one.
  function patch(material) {
    const before = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      before && before.call(this, shader, renderer);
      if (!shader.vertexShader.includes('#include <project_vertex>')) return;
      shader.vertexShader = 'attribute vec3 zfRanks;\n' + shader.vertexShader.replace('#include <project_vertex>', VERT_BODY);
    };
    return material;
  }

  // Runs in a worker, from its own source: nothing outside it can be used here.
  // d: geoms [{pos, col, index}], tiles [flat x y z lists], and per part: geom, tile (indices into those), level, id, color,
  // axis, rot, at (x y z in tiles), mat (16 each). Returns 3 numbers per part, or null when no part has a rank.
  function rankParts(d) {
    const MAX = 15,
      WAYS = 9,
      ALL = (1 << WAYS) - 1,
      PLANES = 64, // planes looked at per mesh, the biggest ones
      FLAT = 0.004, // planes this close are one plane, in units (a tile is 5)
      AHEAD = 0.25, // to a far camera these are one too: there the one in front stays in front
      WIDE = 0.05, // faces must overlap by this much both ways
      TILE = 5,
      BACK = 0b100110011,
      { geom, tile, level, id, color, axis, rot, at, mat } = d,
      n = geom.length;
    const wayOf = (x, y, z) => (Math.abs(x) > 0.999 ? (x > 0 ? 0 : 1) : Math.abs(y) > 0.999 ? (y > 0 ? 2 : 3) : Math.abs(z) > 0.999 ? (z > 0 ? 4 : 5) : y > 0.1 ? 6 : y < -0.1 ? 7 : 8);

    // A mesh's flat faces, one entry per plane and colour.
    const planeLists = [];
    function planesOf(gi) {
      if (planeLists[gi]) return planeLists[gi];
      const { pos: P, col: C, index: I } = d.geoms[gi],
        count = I ? I.length : P.length / 3,
        by = new Map();
      for (let i = 0; i < count; i += 3) {
        const a = (I ? I[i] : i) * 3,
          b = (I ? I[i + 1] : i + 1) * 3,
          c = (I ? I[i + 2] : i + 2) * 3,
          ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2],
          vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        const len = Math.hypot(x, y, z);
        if (len < 1e-6) continue;
        ((x /= len), (y /= len), (z /= len));
        const dist = x * P[a] + y * P[a + 1] + z * P[a + 2],
          rgb = C ? (Math.round(C[a] * 255) << 16) | (Math.round(C[a + 1] * 255) << 8) | Math.round(C[a + 2] * 255) : 0,
          key = Math.round(x * 500) + ',' + Math.round(y * 500) + ',' + Math.round(z * 500) + ',' + Math.round(dist * 100) + ',' + rgb;
        let f = by.get(key);
        if (!f) by.set(key, (f = { x, y, z, d: dist, color: rgb, area: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
        f.area += len / 2;
        for (const k of [a, b, c])
          for (let j = 0; j < 3; j++) {
            f.lo[j] = Math.min(f.lo[j], P[k + j]);
            f.hi[j] = Math.max(f.hi[j], P[k + j]);
          }
      }
      return (planeLists[gi] = [...by.values()].sort((a, b) => b.area - a.area).slice(0, PLANES));
    }

    // Which faces of b, moved by e (b's frame to a's), lie in planes of a in another colour: a bit for each way to look
    // (turn: a's frame to the track's) in one of three groups: a's face just in front, b's, level.
    function meets(A, B, e, turn, same) {
      let ahead = 0,
        behind = 0,
        flat = 0;
      for (const g of B) {
        const x = e[0] * g.x + e[4] * g.y + e[8] * g.z,
          y = e[1] * g.x + e[5] * g.y + e[9] * g.z,
          z = e[2] * g.x + e[6] * g.y + e[10] * g.z,
          dist = g.d + x * e[12] + y * e[13] + z * e[14];
        let lo = null,
          hi,
          way;
        for (const f of A) {
          if ((same && f.color == g.color) || Math.abs(f.d - dist) > AHEAD || f.x * x + f.y * y + f.z * z < 0.9999) continue;
          if (!lo) {
            ((lo = [0, 0, 0]), (hi = [0, 0, 0]));
            way = 1 << wayOf(turn[0] * x + turn[4] * y + turn[8] * z, turn[1] * x + turn[5] * y + turn[9] * z, turn[2] * x + turn[6] * y + turn[10] * z);
            for (let j = 0; j < 3; j++) {
              let mid = e[12 + j],
                half = 0;
              for (let k = 0; k < 3; k++) {
                mid += (e[k * 4 + j] * (g.lo[k] + g.hi[k])) / 2;
                half += (Math.abs(e[k * 4 + j]) * (g.hi[k] - g.lo[k])) / 2;
              }
              ((lo[j] = mid - half), (hi[j] = mid + half));
            }
          }
          let wide = 0,
            near = true;
          for (let j = 0; j < 3; j++) {
            const o = Math.min(f.hi[j], hi[j]) - Math.max(f.lo[j], lo[j]);
            if (o > WIDE) wide++;
            else if (o < -AHEAD) near = false;
          }
          if (!near || wide < 2) continue;
          if (Math.abs(f.d - dist) <= FLAT) flat |= way;
          else if (f.d > dist) ahead |= way;
          else behind |= way;
        }
      }
      // Each in front of the other somewhere: as if level.
      const both = ahead & behind;
      return (ahead & ~both) | ((behind & ~both) << WAYS) | (((flat & ~(ahead | behind)) | both) << (2 * WAYS));
    }

    // The same pair of parts, placed the same way to each other, comes back all over a track.
    const pairs = new Map();
    function overlap(p, q) {
      const key = geom[p] + '|' + geom[q] + '|' + rot[p] + '|' + axis[p] + '|' + rot[q] + '|' + axis[q] + '|' + (at[3 * q] - at[3 * p]) + '|' + (at[3 * q + 1] - at[3 * p + 1]) + '|' + (at[3 * q + 2] - at[3 * p + 2]) + '|' + (color[p] == color[q]);
      let r = pairs.get(key);
      if (r === undefined) {
        const a = mat.subarray(16 * p, 16 * p + 16),
          b = mat.subarray(16 * q, 16 * q + 16),
          e = new Float64Array(16);
        for (let j = 0; j < 3; j++) {
          for (let k = 0; k < 3; k++) e[k * 4 + j] = a[j * 4] * b[k * 4] + a[j * 4 + 1] * b[k * 4 + 1] + a[j * 4 + 2] * b[k * 4 + 2];
          e[12 + j] = a[j * 4] * (b[12] - a[12]) + a[j * 4 + 1] * (b[13] - a[13]) + a[j * 4 + 2] * (b[14] - a[14]);
        }
        r = meets(planesOf(geom[p]), planesOf(geom[q]), e, a, color[p] == color[q]);
        if (pairs.size > 200000) pairs.clear();
        pairs.set(key, r);
      }
      return r;
    }

    // Which of two level parts wins: never by the order they were placed.
    const place = (p) => (((2 * at[3 * p] + 4 * at[3 * p + 1] + 8 * at[3 * p + 2]) % 7) + 7) % 7;
    const above = (p, q) =>
      level[p] - level[q] || id[p] - id[q] || color[p] - color[q] || axis[p] - axis[q] || rot[p] - rot[q] || place(p) - place(q) || at[3 * p] - at[3 * q] || at[3 * p + 1] - at[3 * q + 1] || at[3 * p + 2] - at[3 * q + 2];

    // The tiles a part's drawn box reaches into past its own, from its own place.
    const boxes = [];
    function boxOf(gi) {
      if (boxes[gi]) return boxes[gi];
      const P = d.geoms[gi].pos,
        b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = 0; i < P.length; i += 3) for (let j = 0; j < 3; j++) ((b[j] = Math.min(b[j], P[i + j])), (b[j + 3] = Math.max(b[j + 3], P[i + j])));
      return (boxes[gi] = b);
    }
    // A clash of two far apart tiles only means a pair is looked at for nothing.
    const cellKey = (x, y, z) => (x + 32768) * 4294967296 + (y + 32768) * 65536 + z + 32768;
    const spreads = new Map();
    // [own tiles, tiles past them] as flat x y z lists, from the part's whole tile.
    function spreadOf(p) {
      const fine = [0, 1, 2].map((j) => at[3 * p + j] - Math.floor(at[3 * p + j])),
        key = geom[p] + '|' + tile[p] + '|' + rot[p] + '|' + axis[p] + '|' + fine;
      let out = spreads.get(key);
      if (out) return out;
      const own = [],
        past = [],
        have = new Set(),
        T = d.tiles[tile[p]];
      for (let i = 0; i < T.length; i += 3)
        for (let x = Math.floor(T[i] + fine[0]); x < T[i] + fine[0] + 1; x++)
          for (let y = Math.floor(T[i + 1] + fine[1]); y < T[i + 1] + fine[1] + 1; y++)
            for (let z = Math.floor(T[i + 2] + fine[2]); z < T[i + 2] + fine[2] + 1; z++) {
              const k = cellKey(x, y, z);
              if (!have.has(k)) (have.add(k), own.push(x, y, z));
            }
      const e = mat.subarray(16 * p, 16 * p + 16),
        b = boxOf(geom[p]),
        lo = [0, 0, 0],
        hi = [0, 0, 0];
      for (let j = 0; j < 3; j++) {
        let mid = fine[j] * TILE,
          half = 0;
        for (let k = 0; k < 3; k++) ((mid += (e[k * 4 + j] * (b[k] + b[k + 3])) / 2), (half += (Math.abs(e[k * 4 + j]) * (b[k + 3] - b[k])) / 2));
        ((lo[j] = Math.floor((mid - half + WIDE) / TILE)), (hi[j] = Math.floor((mid + half - WIDE) / TILE)));
      }
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) if (!have.has(cellKey(x, y, z))) past.push(x, y, z);
      spreads.set(key, (out = [own, past]));
      return out;
    }

    // hits[p]: the parts whose planes p shares, a bit per way for over it and WAYS higher for under it.
    const hits = new Array(n).fill(null),
      cells = new Map(),
      seen = new Int32Array(n).fill(-1);
    let any = false;
    const pair = (p, q) => {
      // a wins where the two are level. Always asked that way round, as the overlap of boxes in a's frame is not quite that in b's.
      const [a, b] = above(p, q) >= 0 ? [p, q] : [q, p],
        o = overlap(a, b);
      if (!o) return;
      const over = (o & ALL) | (o >> (2 * WAYS)),
        under = (o >> WAYS) & ALL;
      (hits[a] ??= new Map()).set(b, over | (under << WAYS));
      (hits[b] ??= new Map()).set(a, under | (over << WAYS));
      any = true;
    };
    for (let p = 0; p < n; p++) {
      if (geom[p] < 0) continue;
      const x0 = Math.floor(at[3 * p]), y0 = Math.floor(at[3 * p + 1]), z0 = Math.floor(at[3 * p + 2]);
      seen[p] = p;
      for (const list of spreadOf(p))
        for (let i = 0; i < list.length; i += 3) {
          const k = cellKey(x0 + list[i], y0 + list[i + 1], z0 + list[i + 2]),
            there = cells.get(k);
          if (!there) {
            cells.set(k, [p]);
            continue;
          }
          for (const q of there) if (seen[q] != p) ((seen[q] = p), pair(p, q));
          there.push(p);
        }
    }
    if (!any) return null;

    // Ranks for one way to look: one above the highest part it lies over, the lower ones first (for the ways in BACK over and
    // under change places). Parts over each other in a ring are taken out as groups (Tarjan) and put in the order of above().
    const ranks = new Uint8Array(n * WAYS),
      no = new Int32Array(n), // when the walk came to it, 0 not yet
      low = new Float64Array(n); // the first one it leads back to, Infinity once it is ranked
    for (let way = 0; way < WAYS; way++) {
      const back = (BACK >> way) & 1,
        over = 1 << (back ? way + WAYS : way);
      no.fill(0);
      low.fill(0);
      let count = 0;
      const open = [],
        path = [];
      const enter = (p) => ((no[p] = low[p] = ++count), open.push(p), path.push([p, hits[p].entries()]));
      const rank = (p) => {
        let r = 0;
        for (const [q, hit] of hits[p]) if (hit & over && low[q] == Infinity) r = Math.max(r, ranks[q * WAYS + way] + 1);
        low[p] = Infinity;
        ranks[p * WAYS + way] = Math.min(r, MAX);
      };
      for (let first = 0; first < n; first++) {
        if (!hits[first] || no[first]) continue;
        enter(first);
        walk: while (path.length) {
          const [p, rest] = path[path.length - 1];
          for (let e = rest.next(); !e.done; e = rest.next()) {
            const [q, hit] = e.value;
            if (!(hit & over) || low[q] == Infinity) continue;
            if (!no[q]) {
              enter(q);
              continue walk;
            }
            low[p] = Math.min(low[p], low[q]);
          }
          path.pop();
          if (path.length) {
            const up = path[path.length - 1][0];
            low[up] = Math.min(low[up], low[p]);
          }
          if (low[p] != no[p]) continue;
          const group = open.splice(open.lastIndexOf(p));
          if (group.length > 1) group.sort(back ? (a, b) => above(b, a) : above);
          group.forEach(rank);
        }
      }
    }
    const out = new Uint16Array(3 * n);
    for (let p = 0; p < n; p++) for (let k = 0; k < 3; k++) out[3 * p + k] = ranks[p * WAYS + 3 * k] | (ranks[p * WAYS + 3 * k + 1] << 4) | (ranks[p * WAYS + 3 * k + 2] << 8);
    return out;
  }

  // Signs and gates over roads, roads over planes and wall track, those over blocks, scenery under everything.
  const LEVELS = [5, 4, 4, 4, 3, 1, 2, 1, 5];
  function levelOf(category) {
    if (category < 9) return LEVELS[category] ?? 2;
    const family = self.TM_DATA?.families?.[category - 9];
    return family == 'Scenery' ? 0 : family == 'RoadKit' ? 4 : 3;
  }

  function inputOf(parts, meshOf) {
    const n = parts.length,
      geoms = [],
      geomAt = new Map(),
      tiles = [],
      tileAt = new Map(),
      d = {
        geoms,
        tiles,
        geom: new Int32Array(n),
        tile: new Int32Array(n),
        level: new Int32Array(n),
        id: new Int32Array(n),
        color: new Int32Array(n),
        axis: new Int32Array(n),
        rot: new Float64Array(n),
        at: new Float64Array(3 * n),
        mat: new Float64Array(16 * n),
      };
    for (let i = 0; i < n; i++) {
      const p = parts[i],
        c = p.type.configuration,
        g = meshOf(p)?.geometry;
      let k = geomAt.get(g);
      if (k === undefined) {
        const a = g?.attributes,
          ok = a?.position?.array && !a.position.isInterleavedBufferAttribute && a.position.itemSize == 3;
        geomAt.set(g, (k = ok ? geoms.length : -1));
        ok && geoms.push({ pos: a.position.array, col: a.color?.itemSize == 3 && a.color.array instanceof Float32Array ? a.color.array : null, index: g.index?.array ?? null });
      }
      d.geom[i] = k;
      let turns = tileAt.get(c);
      turns || tileAt.set(c, (turns = new Map()));
      const turn = p.rotation + '|' + p.rotationAxis;
      let t = turns.get(turn);
      if (t === undefined) {
        const list = [];
        c.tiles.rotated(p.rotation, p.rotationAxis).forEach((x, y, z) => list.push(x, y, z));
        turns.set(turn, (t = tiles.push(list) - 1));
      }
      d.tile[i] = t;
      d.level[i] = levelOf(c.category);
      d.id[i] = c.id;
      d.color[i] = p.color;
      d.axis[i] = p.rotationAxis;
      d.rot[i] = p.rotation;
      d.at.set([p.x, p.y, p.z], 3 * i);
      d.mat.set(p.matrix.elements, 16 * i);
    }
    return d;
  }

  let worker,
    jobId = 0;
  const jobs = new Map();
  function now(job) {
    let out = null;
    try {
      out = rankParts(job.d);
    } catch (e) {
      console.error(e);
    }
    job.done(out);
  }
  // Works out the parts' ranks in a worker, then calls done(numbers), 3 per part, or done(null) when nothing overlaps.
  // meshOf(part): the mesh it is drawn from.
  function rank(parts, meshOf, done) {
    const job = { d: inputOf(parts, meshOf), done };
    if (worker === undefined)
      try {
        const src = 'const rankParts = ' + rankParts + ';\nonmessage = (e) => { let out = null, error = null; try { out = rankParts(e.data.d) } catch (x) { error = String((x && x.stack) || x) } postMessage({ id: e.data.id, out, error }, out ? [out.buffer] : []) }';
        worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        worker.onmessage = (e) => {
          const j = jobs.get(e.data.id);
          jobs.delete(e.data.id);
          e.data.error && console.error('z-fighting:', e.data.error);
          j?.done(e.data.out);
        };
        worker.onerror = () => {
          worker = null;
          const left = [...jobs.values()];
          jobs.clear();
          left.forEach(now);
        };
      } catch {
        worker = null;
      }
    if (!worker) return now(job);
    jobs.set(++jobId, job);
    worker.postMessage({ id: jobId, d: job.d });
  }

  // For a merged mesh, 4 numbers per vertex (the last one spare, for alignment): the ranks of the part from vertex v on.
  function fill(out, v, count, ranks) {
    for (let i = v; i < v + count; i++) ((out[4 * i] = ranks[0]), (out[4 * i + 1] = ranks[1]), (out[4 * i + 2] = ranks[2]));
  }

  self.NswsZfight = { patch, rank, fill };
})();

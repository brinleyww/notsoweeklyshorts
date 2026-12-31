// Better Editor's block file (models/tm_blocks.bin, about 85 MB) ahead of time. While the menus are idle it downloads in
// the background a piece at a time, into the Cache Storage entry races already read (main.bundle.js __nswsTM
// cachedBlocks), and the editor's frame asks this page for the file (BE tm_runtime.js fromParent, mod/nsws_editor.js),
// so opening the editor or a Build Off waits at most for what is still missing. Before that the editor's own files go into
// its frame's cache (BE prefetch.html, started by __nswsEditor.warm).
// Races, replays, loading screens and the open editor pause it; a long pause lets go of the download, which picks up from
// the last whole piece by Range. Pieces live in "nsws-be-prefetch" until the file is whole.
(function () {
    "use strict";
    const DEFAULT_BASE = "https://brinleyww.github.io/Better-Editor-PT/";
    const CHUNK = 4 << 20;
    const WHOLE = "nsws-be-blocks";
    const PARTS = "nsws-be-prefetch";
    const STALL_MS = 30000;
    // The menu's own late loads (car bodies, music) go first.
    const START_AFTER_MS = 20000;
    const TICK_MS = 2000;
    // Paused this long, the download lets go of its connection.
    const DROP_AFTER_MS = 20000;
    // In the background it takes at most this share of the line, measured over the first MEASURE bytes it reads flat out.
    const SHARE = 0.5;
    const MEASURE = 2 << 20;
    const MIN_RATE = 128;
    const MAX_FAILS = 4;

    const wholeKey = (m) => location.origin + "/" + WHOLE + "/" + m.hash + "-" + m.bytes;
    const partsDir = (m) => location.origin + "/" + PARTS + "/" + m.hash + "-" + m.bytes + "/";
    const pieces = (m) => Math.ceil(m.bytes / CHUNK);
    const pieceSize = (m, i) => Math.min(CHUNK, m.bytes - i * CHUNK);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // main.bundle.js swaps window.fetch while a race loads the file (__nswsTM cachedBlocks), and that hook asks this file.
    const fetch = window.fetch.bind(window);

    // Where the file comes from: Better Editor's site, or the NSWS Worker's mirror of it on networks that block github.io
    // (the editor's "other way in"; switched here too after downloads from github.io failed).
    let useMirror = false;
    const mirrorBase = () => (window.__nswsApiBase ? window.__nswsApiBase + "be/" : null);
    function pickBase() {
        const mirror = mirrorBase();
        if (mirror && (useMirror || window.__nswsEditor?.usesMirror?.())) return mirror;
        return window.__nswsTM?.base || DEFAULT_BASE;
    }

    // The file's hash and size, from the top of tm_parts.js (its first line names them).
    let meta = null;
    async function readMeta(base, fresh) {
        if (meta && !fresh) return meta;
        const D = self.TM_DATA;
        if (!fresh && D?.hash && D.binBytes) return (meta = { hash: D.hash, bytes: D.binBytes });
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), STALL_MS);
        try {
            const r = await fetch(base + "tm_parts.js", { cache: "no-store", headers: { Range: "bytes=0-4095" }, signal: ctrl.signal });
            if (!r.ok || !r.body) throw new Error("tm_parts.js: " + r.status);
            const reader = r.body.getReader();
            const dec = new TextDecoder();
            let text = "";
            for (;;) {
                const { done, value } = await reader.read();
                if (value) text += dec.decode(value, { stream: true });
                const m = /"hash":"([0-9a-f]+)","binBytes":(\d+)/.exec(text);
                if (m) {
                    reader.cancel().catch(() => {});
                    return (meta = { hash: m[1], bytes: Number(m[2]) });
                }
                if (done || text.length > 65536) break;
            }
            reader.cancel().catch(() => {});
            throw new Error("tm_parts.js doesn't name the block file");
        } finally {
            clearTimeout(timer);
        }
    }

    async function hasWhole(m) {
        try {
            return !!(await (await caches.open(WHOLE)).match(wholeKey(m)));
        } catch {
            return false;
        }
    }

    // Racing, watching, loading something or in the editor: the background download waits.
    let menuAt = 0;
    function idle() {
        if (!menuAt || Date.now() - menuAt < START_AFTER_MS || navigator.onLine === false) return false;
        if (window.__nswsEditorCovering) return false;
        return !document.querySelector(".game-ui, .loading-screen-ui, .menu-ui.loading-screen");
    }

    // Not on data saver, a slow line or a phone's mobile data.
    function lineOk() {
        const c = navigator.connection;
        if (!c) return true;
        return !c.saveData && c.type !== "cellular" && !/^(slow-2g|2g|3g)$/.test(c.effectiveType || "");
    }

    async function roomFor(m) {
        try {
            const e = await navigator.storage?.estimate?.();
            return !e || !e.quota || e.quota - (e.usage || 0) > 3 * m.bytes;
        } catch {
            return true;
        }
    }

    // One download at a time. job.urgent: someone is waiting on it (the editor, a race), so it runs flat out.
    let job = null;
    function start(m, base, urgent) {
        if (job && job.key === wholeKey(m)) {
            if (urgent) job.urgent = true;
            return job;
        }
        if (job) job.cancel = true;
        const j = { key: wholeKey(m), m, base, urgent, cancel: false, got: 0, listeners: new Set() };
        j.promise = run(j).finally(() => {
            if (job === j) job = null;
        });
        job = j;
        return j;
    }

    const emit = (j) => {
        for (const f of j.listeners)
            try {
                f(j.got, j.m.bytes);
            } catch {}
    };

    // Resolves true once the whole file is in Cache Storage, null when the background download let go (paused).
    async function run(j) {
        const m = j.m;
        const parts = await caches.open(PARTS);
        const dir = partsDir(m);
        const stamp = dir + "stamp";
        for (const k of await parts.keys()) if (!k.url.startsWith(dir)) await parts.delete(k);
        const n = pieces(m);
        let have = 0;
        while (have < n && (await parts.match(dir + have))) have++;
        // The site's deploy time when the pieces were downloaded: a new deploy means start again.
        let since = (await parts.match(stamp).then((r) => r?.text()).catch(() => null)) || null;
        j.got = Math.min(m.bytes, have * CHUNK);
        emit(j);
        while (have < n) {
            const out = await pull(j, parts, have, since);
            if (out.restart) {
                for (const k of await parts.keys()) await parts.delete(k);
                have = 0;
                since = null;
                j.got = 0;
                continue;
            }
            if (out.since && out.since !== since) {
                since = out.since;
                await parts.put(stamp, new Response(since));
            }
            have = out.have;
            if (out.paused) return null;
        }
        const blobs = [];
        for (let i = 0; i < n; i++) {
            const b = await parts.match(dir + i).then((r) => r?.blob());
            if (!b || b.size !== pieceSize(m, i)) {
                await parts.delete(dir + i);
                throw new Error("A stored piece of the block file was damaged");
            }
            blobs.push(b);
        }
        // tm_parts.js's hash is the start of the file's SHA-256 (BE tools/blocks/build.js): pieces from two deploys, or a
        // damaged one, never reach the races or the editor.
        const file = new Blob(blobs);
        if (crypto.subtle) {
            const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
            const hex = [...digest.subarray(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
            if (hex !== m.hash) {
                await caches.delete(PARTS).catch(() => {});
                throw new Error("The block file didn't match its hash");
            }
        }
        const whole = await caches.open(WHOLE);
        // Older files go first: room for this one.
        for (const k of await whole.keys()) if (k.url !== j.key) await whole.delete(k);
        await whole.put(j.key, new Response(file, { headers: { "Content-Type": "application/octet-stream" } }));
        await caches.delete(PARTS).catch(() => {});
        return true;
    }

    // Downloads from piece `from` to the end, storing each whole piece. A server without Range (or an older mirror)
    // sends the file from the top, and the pieces already stored are skipped.
    async function pull(j, parts, from, since) {
        const m = j.m;
        const n = pieces(m);
        const dir = partsDir(m);
        const offset = from * CHUNK;
        const ctrl = new AbortController();
        let stall = 0;
        const arm = () => {
            clearTimeout(stall);
            stall = setTimeout(() => ctrl.abort(), STALL_MS);
        };
        arm();
        try {
            const r = await fetch(j.base + "models/tm_blocks.bin", {
                headers: offset ? { Range: "bytes=" + offset + "-" } : {},
                cache: "no-store",
                priority: j.urgent ? "high" : "low",
                signal: ctrl.signal,
            });
            if (!r.ok || !r.body) throw new Error("tm_blocks.bin: " + r.status);
            const modified = r.headers.get("last-modified");
            if (offset && since && modified && modified !== since) {
                ctrl.abort();
                // Deployed again since the first pieces: the file may have changed under them.
                meta = null;
                const now = await readMeta(j.base, true);
                if (now.hash !== m.hash || now.bytes !== m.bytes) throw new Error("The block file changed");
                return { restart: true };
            }
            let skip = r.status === 206 ? 0 : offset;
            const reader = r.body.getReader();
            let i = from;
            let buf = new Uint8Array(pieceSize(m, i));
            let fill = 0;
            // The background's pace: bytes per ms, once measured; the clock restarts after every pause.
            let rate = 0;
            let paceFrom = performance.now();
            let paced = 0;
            for (;;) {
                const { done, value } = await reader.read();
                arm();
                if (j.cancel) {
                    ctrl.abort();
                    return { have: i, paused: true, since: modified };
                }
                if (done) break;
                let v = value;
                if (skip) {
                    const s = Math.min(skip, v.length);
                    skip -= s;
                    v = v.subarray(s);
                }
                while (v.length) {
                    const take = Math.min(v.length, buf.length - fill);
                    buf.set(v.subarray(0, take), fill);
                    fill += take;
                    v = v.subarray(take);
                    j.got += take;
                    if (fill < buf.length) continue;
                    if (i === from && modified) await parts.put(dir + "stamp", new Response(modified));
                    await parts.put(dir + i, new Response(buf));
                    if (++i >= n) {
                        ctrl.abort();
                        emit(j);
                        return { have: i, since: modified };
                    }
                    buf = new Uint8Array(pieceSize(m, i));
                    fill = 0;
                }
                emit(j);
                if (j.urgent) continue;
                // Bytes stop being read until the average is back down to the pace; the line fills the socket's buffer
                // meanwhile, then the server waits.
                paced += value.length;
                const spent = performance.now() - paceFrom;
                if (!rate && paced >= MEASURE) {
                    rate = Math.max(MIN_RATE, (paced / Math.max(1, spent)) * SHARE);
                    paceFrom = performance.now();
                    paced = 0;
                } else if (rate) {
                    const ahead = paced / rate - spent;
                    if (ahead > 20) {
                        clearTimeout(stall);
                        await sleep(Math.min(ahead, 5000));
                        arm();
                    }
                }
                if (!idle() || !lineOk()) {
                    clearTimeout(stall);
                    const pausedAt = Date.now();
                    while (!j.urgent && !j.cancel && (!idle() || !lineOk())) {
                        if (Date.now() - pausedAt > DROP_AFTER_MS) {
                            ctrl.abort();
                            return { have: i, paused: true, since: modified };
                        }
                        await sleep(500);
                    }
                    paceFrom = performance.now();
                    paced = 0;
                    arm();
                }
            }
            if (i < n) throw new Error("The block file was cut short");
            return { have: i, since: modified };
        } finally {
            clearTimeout(stall);
        }
    }

    // The whole file for someone waiting on it (the editor's frame, a race): from Cache Storage, or downloaded now from
    // where the background download got to. hash/bytes: the file the caller's tm_parts.js names; null when this page
    // can't get that one (the caller downloads it itself).
    async function get({ hash, bytes, base, onProgress } = {}) {
        if (!self.caches) return null;
        let b = base || pickBase();
        let m = await readMeta(b);
        if ((hash && hash !== m.hash) || (bytes && bytes !== m.bytes)) m = await readMeta(b, true);
        if ((hash && hash !== m.hash) || (bytes && bytes !== m.bytes)) return null;
        const read = async () => {
            const r = await (await caches.open(WHOLE)).match(wholeKey(m));
            const buf = r ? await r.arrayBuffer() : null;
            return buf?.byteLength === m.bytes ? buf : null;
        };
        const cached = await read();
        if (cached) return cached;
        for (let tries = 0; tries < 2; tries++) {
            const j = start(m, b, true);
            if (onProgress) {
                j.listeners.add(onProgress);
                onProgress(j.got, m.bytes);
            }
            try {
                if (await j.promise) return await read();
            } catch (e) {
                console.warn("[BE blocks]", e);
                const mirror = mirrorBase();
                // The other way in: the NSWS Worker's mirror.
                if (!mirror || b === mirror) throw e;
                useMirror = true;
                b = mirror;
            } finally {
                j.listeners.delete(onProgress);
            }
        }
        return null;
    }

    // ---- The background ----
    let busy = false;
    let finished = false;
    let filesDone = false;
    let fails = 0;
    let nextTry = 0;
    async function tick() {
        // Never ahead of time on phones: joining and checking the pieces takes the whole file in memory, which can close the
        // page, and with the pieces stored it would try again after every reload. The editor still downloads it when opened.
        if (window.__nswsPhone) return;
        if (!menuAt) {
            if (document.querySelector(".menu-ui:not(.loading-screen)")) menuAt = Date.now();
            return;
        }
        const ok = idle() && lineOk() && self.caches;
        const ed = window.__nswsEditor;
        // The editor's own files first (small), then the block file.
        if (!filesDone) {
            const done = ed?.warm?.(!!ok);
            if (done === true || !ed?.warm) filesDone = true;
            else return;
        }
        if (!ok || busy || finished || job || Date.now() < nextTry) return;
        busy = true;
        let base = null;
        try {
            base = pickBase();
            const m = await readMeta(base);
            if ((await hasWhole(m)) || !(await roomFor(m))) {
                finished = true;
                return;
            }
            // One tab downloads in the background; another open NSWS tab waits (and finds the file in the cache later).
            const run = () => start(m, base, false).promise;
            const out = navigator.locks ? await navigator.locks.request("nsws-be-blocks", { ifAvailable: true }, (lock) => (lock ? run() : "busy")) : await run();
            if (out === true) finished = true;
            else if (out === "busy") nextTry = Date.now() + 60000;
        } catch (e) {
            console.warn("[BE blocks]", e);
            fails++;
            // The other way in at once, as the editor does; after that, longer waits between tries.
            if (mirrorBase() && base !== mirrorBase() && !useMirror) {
                useMirror = true;
                nextTry = Date.now() + 3000;
            } else nextTry = Date.now() + 30000 * fails;
            if (fails >= MAX_FAILS) finished = true;
        } finally {
            busy = false;
        }
    }
    setInterval(() => tick().catch((e) => console.warn("[BE blocks]", e)), TICK_MS);

    window.__nswsBEBlocks = {
        get,
        // For tests and the debug panel.
        state: () => ({ menuAt, idle: idle(), lineOk: lineOk(), filesDone, finished, fails, meta, job: job && { got: job.got, bytes: job.m.bytes, urgent: job.urgent, base: job.base } }),
    };
})();

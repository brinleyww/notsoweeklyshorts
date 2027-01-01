// Tripwires for TAS tools, savestates and edited game files. Nothing here stops a player: what it sees goes to the
// owner's Race Control (PROXY.md, "Tripwires"), and a run's own findings ride on its upload as nswsTrip=<codes>.
(function () {
    const API = window.__nswsApiBase;
    if (!API || !window.crypto?.subtle || !window.fetch) return;

    const HEX64 = /^[0-9a-f]{64}$/;
    const NATIVE = /\{\s*\[native code\]\s*\}\s*$/;
    const FILES = ["index.html", "main.bundle.js", "simulation_worker.bundle.js", "polytrack_physics.wasm", "polytrack_physics_packed.wasm", "mod/nsws_guard.js",
        "mod/nsws_macro.js", "mod/nsws_practice.js", "mod/nsws_tracks.js", "mod/nsws_traffic.js"];
    const FILES_AFTER_MS = 8000;
    const SCAN_AFTER_MS = 3000, SCAN_EVERY_MS = 30000;
    const SEND_AFTER_MS = 4000;
    // Every global the site makes matches this; a new one that doesn't would be read as outside code.
    const OWN_GLOBAL = /^(__nsws|__bw_|__clip|__get[A-Z]|__PolyFX$|__THREE__$|THREE$|TM$|webpackChunk|NightLights$|Capacitor$|DisableDevtool$|electron$|recordingClass$)/;
    const TAS_NAME = /TAS|[Tt]as[A-Z_]|PTSESSION|PP6/;
    const OBFUSCATED = /^_0x[0-9a-f]{3,6}$/;
    // The game's own internals: outside code that names them is reaching into the race.
    const GAME_WORDS = /numberOfFrames|controlCar|getControls|submitLeaderboard|userControls|getRecording|startCar|__getPlayerState|nswsPractice|tasSaveState|tasLoadState|tasStep|livePlayback|uploadArmed/;
    const TAS_TEXT = /\bTAS\b|__PTAS|PTSESSION|BrowserTAS|tasSaveState|livePlayback/;
    const TAS_FILE = /(^|[^a-z])tas([^a-z]|$)/i;
    const EXTENSION = /^(chrome|moz|safari-web|ms-browser)-extension:/;
    // Extensions with no part in the race replace these on ordinary players: reported, but no run is tagged for them.
    const SOFT_NATIVES = new Set(["XMLHttpRequest.open", "XMLHttpRequest.send", "open"]);
    const OWN_CLASS = { Worker: /^class NswsWorker extends NativeWorker\b/, WebSocket: /^class WebSocket extends Native\b/ };

    // A race clock keeps to the wall clock within ~1%, even with the CPU slowed 6x, so these sit far out.
    const LATE_FRAMES = 1500, LATE_GAP_MS = 500;
    const REWIND_FRAMES = 30;
    const SKIP_MS = 1500;
    const PAUSED_FRAMES = 1000;
    // Gaps longer than RATIO_GAP_MS (a hidden tab draws nothing) stay out of the ratio.
    const SLOW_RATIO = 0.85, FAST_RATIO = 1.05, RATIO_MIN_MS = 3000, RATIO_GAP_MS = 1000;
    const NOKEYS_TOGGLES = 20, NOKEYS_SHARE = 0.3;

    // A blank frame's toString and globals are the browser's own, whatever this page's copies have been turned into.
    let realmToString = Function.prototype.toString, baseNames = new Set();
    try {
        const frame = document.createElement("iframe");
        frame.style.display = "none";
        frame.setAttribute("aria-hidden", "true");
        (document.body || document.documentElement).appendChild(frame);
        realmToString = frame.contentWindow.Function.prototype.toString;
        baseNames = new Set(Object.getOwnPropertyNames(frame.contentWindow));
        frame.remove();
    } catch (e) {}
    const source = (fn) => {
        try {
            return realmToString.call(fn);
        } catch (e) {
            return "";
        }
    };
    const isNative = (fn) => typeof fn === "function" && NATIVE.test(source(fn));
    const read = (get) => {
        try {
            return get();
        } catch (e) {
            return undefined;
        }
    };
    const earlyWorker = window.Worker;

    // ---- Findings ----

    // Race findings are one row per kind and track (a TAS can load thousands of savestates); page findings one per detail.
    const found = new Map();
    const pageCodes = new Set();
    let sendTimer = 0;
    function note(kind, detail, track) {
        const key = track ? kind + "|" + track : kind + "|" + detail;
        const row = found.get(key) ?? found.set(key, { k: kind, tr: track || null, n: 0, sent: 0 }).get(key);
        row.d = String(detail).slice(0, 600);
        row.n++;
        if (!sendTimer) sendTimer = setTimeout(send, SEND_AFTER_MS);
    }
    function pageFinding(kind, detail, soft) {
        soft || pageCodes.add(kind);
        note(kind, detail, null);
    }

    // ---- Browser functions ----

    // A class of the site's own (Worker, WebSocket) may stand over the browser's, which must still be native under it.
    function chainOk(ctor, own) {
        for (let f = ctor, i = 0; typeof f === "function" && i < 6; f = Object.getPrototypeOf(f), i++) {
            if (isNative(f)) return true;
            if (!own?.test(source(f))) return false;
        }
        return false;
    }
    function methodOk(ctor, name, own) {
        for (let f = ctor, i = 0; typeof f === "function" && i < 6; f = Object.getPrototypeOf(f), i++) {
            if (isNative(f)) {
                const d = Object.getOwnPropertyDescriptor(f.prototype, name);
                return !d || isNative(d.value);
            }
            if (!own?.test(source(f))) return false;
        }
        return false;
    }
    // What the owner's log shows: the outside link under (or over) the site's own class.
    function outsider(ctor, own) {
        for (let f = ctor, i = 0; typeof f === "function" && i < 6; f = Object.getPrototypeOf(f), i++) {
            if (isNative(f)) return Object.getOwnPropertyDescriptor(f.prototype ?? {}, "postMessage")?.value ?? f;
            if (!own?.test(source(f))) return f;
        }
        return ctor;
    }
    const CHECKS = [
        ["Worker", () => isNative(earlyWorker) ? outsider(window.Worker, OWN_CLASS.Worker) : earlyWorker, () => isNative(earlyWorker) && chainOk(window.Worker, OWN_CLASS.Worker)],
        ["Worker.postMessage", () => outsider(window.Worker, OWN_CLASS.Worker), () => methodOk(window.Worker, "postMessage", OWN_CLASS.Worker)],
        ["WebSocket", () => outsider(window.WebSocket, OWN_CLASS.WebSocket), () => chainOk(window.WebSocket, OWN_CLASS.WebSocket)],
        ["requestAnimationFrame", () => window.requestAnimationFrame],
        ["performance.now", () => performance.now, () => isNative(performance.now) && isNative(Performance.prototype.now)],
        ["Date.now", () => Date.now],
        ["setTimeout", () => window.setTimeout],
        ["setInterval", () => window.setInterval],
        ["addEventListener", () => window.addEventListener, () => isNative(window.addEventListener) && isNative(EventTarget.prototype.addEventListener)],
        ["dispatchEvent", () => EventTarget.prototype.dispatchEvent],
        ["KeyboardEvent", () => window.KeyboardEvent],
        ["Function.toString", () => Function.prototype.toString],
        ["WebAssembly.instantiate", () => WebAssembly.instantiate],
        ["WebAssembly.instantiateStreaming", () => WebAssembly.instantiateStreaming, () => !("instantiateStreaming" in WebAssembly) || isNative(WebAssembly.instantiateStreaming)],
        ["getGamepads", () => navigator.getGamepads, () => !("getGamepads" in navigator) || isNative(navigator.getGamepads)],
        ["XMLHttpRequest.open", () => XMLHttpRequest.prototype.open],
        ["XMLHttpRequest.send", () => XMLHttpRequest.prototype.send],
        ["MessagePort.postMessage", () => MessagePort.prototype.postMessage],
        ["open", () => window.open],
    ];
    const replacedSeen = new Set();
    function checkNatives() {
        const bad = CHECKS.filter(([, get, ok]) => !read(ok ?? (() => isNative(get()))));
        const fresh = bad.filter(([name]) => !replacedSeen.has(name));
        if (!fresh.length) return;
        fresh.forEach(([name]) => replacedSeen.add(name));
        pageFinding("natives", "replaced browser globals: " + bad.map(([name]) => name).join(", ") + "\n"
            + fresh.slice(0, 3).map(([name, get]) => [name, snippet(read(get))])
                .filter(([, text], i, all) => all.findIndex(([, t]) => t === text) === i)
                .map(([name, text]) => name + ": " + text).join("\n"), bad.every(([name]) => SOFT_NATIVES.has(name)));
    }

    // ---- Globals ----

    const flat = (text, n) => text.replace(/\s+/g, " ").slice(0, n);
    function snippet(v) {
        if (typeof v === "function") return flat(source(v), 160);
        if (v && typeof v === "object") {
            const keys = read(() => Object.keys(v).slice(0, 8)) ?? [];
            return "{ " + keys.map((k) => {
                const x = read(() => v[k]);
                return k + (typeof x === "function" ? ": " + flat(source(x), 70) : "");
            }).join(", ") + " }";
        }
        return typeof v;
    }
    function textOf(v) {
        if (typeof v === "function") return source(v);
        if (!v || typeof v !== "object" || v instanceof Node) return "";
        let text = "";
        for (const k of (read(() => Object.keys(v)) ?? []).slice(0, 30)) {
            const x = read(() => v[k]);
            text += k + " " + (typeof x === "function" ? source(x).slice(0, 4000) : "") + "\n";
        }
        return text;
    }
    const globalsSeen = new Set();
    function scanGlobals() {
        const foreign = Object.getOwnPropertyNames(window).filter((n) => !baseNames.has(n) && !OWN_GLOBAL.test(n) && !/^\d+$/.test(n));
        const hits = [];
        let kind = "code";
        for (const name of foreign) {
            const text = textOf(read(() => window[name]));
            if (TAS_NAME.test(name) || TAS_TEXT.test(text)) kind = "tas";
            else if (!OBFUSCATED.test(name) && !GAME_WORDS.test(text)) continue;
            hits.push(name);
        }
        const fresh = hits.filter((n) => !globalsSeen.has(n));
        if (!fresh.length) return;
        fresh.forEach((n) => globalsSeen.add(n));
        const listed = [...hits, ...foreign.filter((n) => !hits.includes(n))].slice(0, 30);
        pageFinding(kind, "Page scripts: " + listed.join(" \u00b7 ") + "\n" + fresh.slice(0, 6).map((n) => n + ": " + snippet(read(() => window[n]))).join("\n"));
    }

    // ---- Scripts put on the page ----

    // The site's own TAS studio; the same name from anywhere else still counts.
    const scriptsSeen = new Set([new URL("./mod/nsws_tas.js", document.baseURI).href]);
    function lookAtScript(node) {
        if (!(node instanceof HTMLScriptElement)) return;
        const src = node.src || "";
        if (src) {
            const tas = TAS_TEXT.test(src) || TAS_FILE.test(src.split("/").pop());
            if (scriptsSeen.has(src) || !tas && !EXTENSION.test(src)) return;
            scriptsSeen.add(src);
            pageFinding(tas ? "tas" : "ext", "script " + src.slice(0, 200), !tas);
            return;
        }
        const text = node.textContent || "";
        if (!TAS_TEXT.test(text) && !GAME_WORDS.test(text)) return;
        const head = flat(text.trim(), 160);
        if (scriptsSeen.has(head)) return;
        scriptsSeen.add(head);
        pageFinding(TAS_TEXT.test(text) ? "tas" : "code", "inline script: " + head);
    }
    function watchScripts() {
        const look = (list) => {
            for (const n of list) {
                lookAtScript(n);
                if (n.querySelectorAll && n.firstElementChild) for (const s of n.querySelectorAll("script")) lookAtScript(s);
            }
        };
        const observer = new MutationObserver((records) => records.forEach((r) => look(r.addedNodes)));
        for (const target of [document.documentElement, document.head, document.body]) target && observer.observe(target, { childList: true });
        look(document.scripts);
        for (const entry of performance.getEntriesByType?.("resource") ?? []) {
            if (!EXTENSION.test(entry.name) || scriptsSeen.has(entry.name)) continue;
            scriptsSeen.add(entry.name);
            const tas = TAS_FILE.test(entry.name.split("/").pop());
            pageFinding(tas ? "tas" : "ext", "loaded " + entry.name.slice(0, 200), !tas);
        }
    }

    // ---- Game files: the Worker compares these with what the site serves ----

    let fileHashes = null, filesSent = false;
    async function hashFiles() {
        const out = {};
        for (const file of FILES) {
            try {
                const r = await fetch(new URL(file, document.baseURI), { cache: "force-cache", credentials: "same-origin" });
                if (!r.ok) continue;
                const digest = await crypto.subtle.digest("SHA-256", await r.arrayBuffer());
                out[file] = Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
            } catch (e) {}
        }
        fileHashes = out;
        send();
    }

    // ---- Races (solo, records on, not practice) ----

    let race = null;
    let humanCount = 0, touchUsed = false;
    const runCodes = new Map(), runCodesByFrames = new Map();
    function newCar(car, track, practice, solo) {
        race = solo && !practice && car ? {
            car, track: typeof track === "string" ? track : null, started: false, f: 0, t: 0, wall: 0, frames: 0, pausedFrames: 0,
            paused: false, codes: new Set(), human: humanCount, pad: false, done: false,
        } : null;
    }
    function raceFinding(code, detail) {
        race.codes.add(code);
        note(code, detail, race.track);
    }
    const secs = (frames) => (frames / 1000).toFixed(1) + " s";
    function sampleRace() {
        const r = race;
        if (!r || r.done) return;
        let frames, started, finished, paused;
        try {
            frames = r.car.getTime().numberOfFrames;
            started = r.car.hasStarted();
            finished = r.car.hasFinished();
            paused = !!r.car.isPaused;
        } catch (e) {
            race = null;
            return;
        }
        const now = performance.now();
        if (window.__nswsGamepad?.recent?.()) r.pad = true;
        if (!started) {
            r.started = false;
        } else if (!r.started) {
            r.started = true;
            if (frames > LATE_FRAMES && r.t && now - r.t < LATE_GAP_MS) raceFinding("late", "car already " + secs(frames) + " into the run on its first update");
        } else {
            const df = frames - r.f, dw = now - r.t;
            if (df < -REWIND_FRAMES) raceFinding("rewind", "race clock went back from " + secs(r.f) + " to " + secs(frames));
            else if (df - dw > SKIP_MS) raceFinding("skip", "race clock jumped " + secs(df) + " in " + secs(dw));
            else if (df > 0 && paused && r.paused) r.pausedFrames += df;
            else if (df >= 0 && !paused && !r.paused && dw < RATIO_GAP_MS) {
                r.wall += dw;
                r.frames += df;
            }
        }
        r.f = frames;
        r.t = now;
        r.paused = paused;
        if (started && finished) finish(r);
    }
    function toggles(car) {
        const text = read(() => car.getRecording()?.inputsText?.()) ?? "";
        let last = "", n = 0;
        for (const line of text.split("\n")) {
            const keys = (line.split(",")[1] ?? "").replace(/[^wasd]/g, "");
            for (const k of "wasd") last.includes(k) !== keys.includes(k) && n++;
            last = keys;
        }
        return n;
    }
    function finish(r) {
        r.done = true;
        if (r.pausedFrames > PAUSED_FRAMES) raceFinding("paused", "race clock moved " + secs(r.pausedFrames) + " while the game was paused");
        if (r.wall >= RATIO_MIN_MS) {
            const ratio = r.frames / r.wall, what = "race clock ran at " + ratio.toFixed(2) + "x real time over " + secs(r.wall);
            if (ratio < SLOW_RATIO) raceFinding("slow", what);
            else if (ratio > FAST_RATIO) raceFinding("fast", what);
        }
        if (!touchUsed && !r.pad && !window.__nswsGamepad?.recent?.()) {
            const n = toggles(r.car), human = humanCount - r.human;
            if (n >= NOKEYS_TOGGLES && human < n * NOKEYS_SHARE) raceFinding("nokeys", n + " key changes in the run, " + human + " real presses on the page");
        }
        const at = read(() => r.car.getFinishTime()?.numberOfFrames);
        if (Number.isSafeInteger(at)) {
            r.track && runCodes.set(r.track + "|" + at, [...r.codes]);
            runCodesByFrames.set(at, [...r.codes]);
        }
        if (r.codes.size) send();
    }
    const human = (e) => {
        e.isTrusted && !e.repeat && humanCount++;
    };
    addEventListener("keydown", human, true);
    addEventListener("keyup", human, true);
    addEventListener("pointerdown", (e) => {
        human(e);
        e.isTrusted && e.pointerType === "touch" && (touchUsed = true);
    }, true);
    addEventListener("touchstart", (e) => e.isTrusted && (touchUsed = true), true);
    (function frame() {
        sampleRace();
        requestAnimationFrame(frame);
    })();

    // ---- Sending ----

    function profile() {
        try {
            const slot = parseInt(localStorage.getItem("polytrack_v5_prod_user_slot") ?? "0", 10);
            const p = JSON.parse(localStorage.getItem("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)));
            return p && HEX64.test(p.token) ? p : null;
        } catch (e) {
            return null;
        }
    }
    function send(closing) {
        clearTimeout(sendTimer);
        sendTimer = 0;
        const p = profile();
        if (!p) return;
        const ev = [...found.values()].filter((r) => r.n > r.sent).slice(0, 20);
        const files = !filesSent && fileHashes;
        if (!ev.length && !files) return;
        const body = {
            t: p.token, nk: typeof p.nickname === "string" ? p.nickname.slice(0, 64) : null,
            b: document.baseURI.replace(/[?#].*$/, "").replace(/[^/]*$/, ""),
            ev: ev.map((r) => ({ k: r.k, d: r.d, tr: r.tr, n: r.n - r.sent })),
        };
        if (files) body.fh = files;
        if (window.electron) body.app = 1;
        const marks = ev.map((r) => [r, r.n]);
        const done = () => {
            for (const [r, n] of marks) r.sent = Math.max(r.sent, n);
            if (files) filesSent = true;
        };
        const text = JSON.stringify(body);
        if (closing && navigator.sendBeacon) {
            navigator.sendBeacon(API + "nsws/guard", new Blob([text], { type: "text/plain" })) && done();
            return;
        }
        fetch(API + "nsws/guard", { method: "POST", headers: { "Content-Type": "text/plain" }, body: text, credentials: "omit", keepalive: true })
            .then((r) => r.ok && done(), () => {});
    }

    function scan() {
        checkNatives();
        scanGlobals();
    }
    try {
        watchScripts();
    } catch (e) {}
    setTimeout(scan, SCAN_AFTER_MS);
    setInterval(scan, SCAN_EVERY_MS);
    setTimeout(() => (window.requestIdleCallback ?? setTimeout)(() => hashFiles()), FILES_AFTER_MS);
    addEventListener("pagehide", () => [...found.values()].some((r) => r.n > r.sent) && send(true));

    window.__nswsGuard = {
        newCar,
        // What one finished run (board id + finish frame) and this page turned up; its upload carries them.
        tag(track, frames) {
            scan();
            const codes = new Set([...(runCodes.get(track + "|" + frames) ?? runCodesByFrames.get(frames) ?? []), ...pageCodes]);
            const session = window.__nswsTraffic?.session;
            return (codes.size ? "&nswsTrip=" + [...codes].join(".") : "") + (session ? "&nswsS=" + session : "");
        },
    };
})();

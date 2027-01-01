// The TAS tool's page (tas.html): the site's own game with hwadz's PolyTrack TAS (the other files in this folder) on top,
// inside a sandboxed frame made by mod/nsws_tas.js. This file runs first. The frame has no storage and may not reach the
// leaderboards, so it stands in for both: storage is a copy the host hands over, and the few things the game reads from
// the server (boards, replays, older Better Editor versions) are asked of the host, which looks at every request.
(() => {
    "use strict";
    const SITE = new URL("../", document.currentScript.src).href;
    // .invalid never resolves, so a request that slipped past the stand-ins below goes nowhere.
    const API = "https://tas.invalid/";
    const KEPT = /^(tas-|polytrack_v5_prod_(settings|key_bindings)$)/;

    if (window.parent.parent === window.parent || self.origin !== "null") {
        document.body.textContent = "This page opens from the TAS button in Not So Weekly Shorts.";
        return;
    }

    let port = null;
    let asked = 0;
    const waiting = new Map();
    const tell = (type, more) => port.postMessage({ type, ...more });
    const ask = (type, more) =>
        new Promise((resolve, reject) => {
            waiting.set(++asked, { resolve, reject });
            tell(type, { ...more, n: asked });
        });

    // ---- Storage ----
    function storage(start, onSet) {
        const all = new Map(Object.entries(start));
        const own = {
            getItem: (k) => all.get(String(k)) ?? null,
            setItem(k, v) {
                all.set((k = String(k)), (v = String(v)));
                onSet?.(k, v);
            },
            removeItem(k) {
                all.delete((k = String(k)));
                onSet?.(k, null);
            },
            clear: () => all.clear(),
            key: (i) => [...all.keys()][i] ?? null,
        };
        return new Proxy(own, {
            get: (t, k) => (k === "length" ? all.size : typeof k === "string" && !(k in t) ? all.get(k) : t[k]),
            set: (t, k, v) => (own.setItem(k, v), true),
            has: (t, k) => k in t || all.has(k),
            deleteProperty: (t, k) => (own.removeItem(k), true),
            ownKeys: () => [...all.keys()],
            getOwnPropertyDescriptor: (t, k) => (all.has(k) ? { value: all.get(k), writable: true, enumerable: true, configurable: true } : undefined),
        });
    }

    // ---- Requests ----
    const realFetch = window.fetch.bind(window);
    const apiGet = (path, range) => ask("get", { path, range });
    function fetchFor(input, init = {}) {
        const url = new URL(typeof input === "string" ? input : input.url ?? String(input), SITE).href;
        if (String(init.method ?? input.method ?? "GET").toUpperCase() !== "GET") return Promise.reject(new TypeError("The TAS tool sends nothing."));
        if (!url.startsWith(API)) return realFetch(url, { ...init, credentials: "omit" });
        const range = new Headers(init.headers ?? input.headers ?? {}).get("range");
        return apiGet(url.slice(API.length), range).then((r) => new Response(r.body, { status: r.status, headers: r.headers }));
    }
    const RealXHR = window.XMLHttpRequest;
    class FrameXHR extends RealXHR {
        #path = null;
        #no = false;
        open(method, url, async = true) {
            const full = new URL(url, SITE).href;
            this.#no = String(method).toUpperCase() !== "GET";
            this.#path = full.startsWith(API) ? full.slice(API.length) : null;
            super.open("GET", this.#no || this.#path !== null ? "blob:null/none" : full, async);
        }
        send() {
            if (this.#no || this.#path === null) return super.send();
            apiGet(this.#path, null).then(
                (r) => {
                    if (r.status !== 200) return super.send();
                    const url = URL.createObjectURL(new Blob([r.body]));
                    super.open("GET", url, true);
                    super.send();
                    setTimeout(() => URL.revokeObjectURL(url), 60000);
                },
                () => super.send()
            );
        }
    }
    const refuse = (what) =>
        class {
            constructor() {
                throw new Error("No " + what + " in the TAS tool.");
            }
        };

    // A script or file of an older Better Editor version comes through the host and gets an address of its own here.
    const blobs = new Map();
    // Better Editor's tables and cars, for the graphics card's copy of its physics (tas-studio/src/gpu/fx.ts).
    const FX = "cars SURFACES VEHICLES TURBO REACTOR REACTOR_PICK REACTOR_AIR NOGRIP WATER TYRES AIR FLIGHT BUMPER BOUNCE MAGNET SLIDE ICE_BRAKE TURN_BUILD BUG ICE_TOP SLIDE_DRIVE SLIDE_TECH KICK OVER FX_BOX G overTris".split(" ");
    const opened = (js) => {
        js = window.__tasBeFast(js);
        const at = js.search(/\r?\n  return \{(?![\s\S]*\n  return \{)/);
        return at < 0 ? js : js.slice(0, at) + "\n  return {\n    __tas: () => ({ " + FX.map((n) => `${n}: typeof ${n} === "undefined" ? undefined : ${n}`).join(", ") + " })," + js.slice(js.indexOf("{", at) + 1);
    };
    const blobOf = (url) => {
        if (!blobs.has(url))
            blobs.set(url, apiGet(url.slice(API.length), null).then((r) => {
                if (r.status !== 200) throw new Error("Couldn't load " + url.slice(API.length));
                return URL.createObjectURL(new Blob([/\/tm_runtime\.js/.test(url) ? opened(new TextDecoder().decode(r.body)) : r.body], { type: "text/javascript" }));
            }));
        return blobs.get(url);
    };
    const scriptSrc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, "src");
    Object.defineProperty(HTMLScriptElement.prototype, "src", {
        ...scriptSrc,
        set(url) {
            if (!String(url).startsWith(API)) return scriptSrc.set.call(this, url);
            blobOf(String(url)).then((u) => scriptSrc.set.call(this, u), () => this.dispatchEvent(new Event("error")));
        },
    });

    // Every picture is another site's to a page without an origin. Asked for like this, the game may draw with it.
    const imageSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    Object.defineProperty(HTMLImageElement.prototype, "src", {
        ...imageSrc,
        set(url) {
            if (!/^(data|blob):/.test(url)) this.crossOrigin = "anonymous";
            imageSrc.set.call(this, url);
        },
    });

    // ---- Workers ----
    // A page without an origin can't start a worker from the site's address, so each starts from a few lines here that read
    // the real script, with addresses worked out from the site.
    const WORKER = (entry) => `"use strict";
(() => {
    const SITE = ${JSON.stringify(SITE)}, files = {};
    const full = (u) => { const f = new URL(u, SITE).href; return files[f] ?? f; };
    const load = self.importScripts.bind(self), get = self.fetch.bind(self), open = XMLHttpRequest.prototype.open;
    self.importScripts = (...all) => load(...all.map(full));
    self.fetch = (u, init) => (init?.method && init.method !== "GET" ? Promise.reject(new TypeError("The TAS tool sends nothing.")) : get(full(u?.url ?? u), { ...init, credentials: "omit" }));
    XMLHttpRequest.prototype.open = function (method, url, async = true) { return open.call(this, "GET", String(method).toUpperCase() === "GET" ? full(url) : "blob:null/none", async); };
    self.WebSocket = undefined;
    // The game swaps its workers' Math for a slow, deterministic one. The AI's engine keeps the browser's.
    self.__tasMath = {};
    for (const k of Object.getOwnPropertyNames(Math)) self.__tasMath[k] = Math[k];
    self.addEventListener("message", (e) => {
        if (!e.data?.__tasFiles) return;
        e.stopImmediatePropagation();
        Object.assign(files, e.data.__tasFiles);
    });
    importScripts(${JSON.stringify(entry)});
})();`;
    const starters = new Map();
    const RealWorker = window.Worker;
    class FrameWorker extends RealWorker {
        #held = null;
        #has = new Set();
        constructor(url, options) {
            const full = new URL(url, SITE).href;
            if (!full.startsWith("blob:") && !starters.has(full)) starters.set(full, URL.createObjectURL(new Blob([WORKER(full)], { type: "text/javascript" })));
            super(starters.get(full) ?? full, options);
        }
        postMessage(message, transfer) {
            if (message?.trackParts) self.__tasParts = message.trackParts;
            const base = message?.nswsTMBase;
            if (typeof base === "string" && base.startsWith(API) && !this.#has.has(base)) {
                this.#has.add(base);
                const urls = ["tm_parts.js", "tm_runtime.js"].map((f) => base + f + (message.nswsTMQuery || ""));
                const mine = (this.#held ??= []);
                mine.push([message, transfer]);
                Promise.all(urls.map(blobOf)).then((got) => super.postMessage({ __tasFiles: Object.fromEntries(urls.map((u, i) => [u, got[i]])) }), (e) => console.warn(e)).then(() => {
                    this.#held = null;
                    for (const [m, t] of mine) super.postMessage(m, t ?? []);
                });
                return;
            }
            if (this.#held) this.#held.push([message, transfer]);
            else super.postMessage(message, transfer ?? []);
        }
    }

    // ---- The tool's own window (tas/window/): docked at the right, with the game beside it ----
    const panel = (() => {
        const realWidth = Object.getOwnPropertyDescriptor(window, "innerWidth").get.bind(window);
        const MIN = 380, GAME = 480;
        let box = null, handle = null, chan = null;
        let wanted = null, early = [], on = false, taken = 0, later = 0;
        const hear = { editor: [], brute: [], ai: [] };
        const kept = (k) => localStorage.getItem("tas-dock-" + k);
        // The game sizes itself by this.
        Object.defineProperty(window, "innerWidth", { get: () => realWidth() - taken, configurable: true });

        const width = () => {
            const all = realWidth(), w = +kept("width") || Math.min(560, Math.max(420, all * 0.3));
            return Math.round(Math.min(Math.max(w, MIN), Math.max(all - GAME, Math.min(all, MIN))));
        };
        function place(soon) {
            const w = width();
            if (box) box.style.width = w + "px";
            if (handle) handle.hidden = !box || on;
            clearTimeout(later);
            if (soon) later = setTimeout(give, 60);
            else give();
        }
        // The game gets what the panel leaves, unless that is too little to play in: then the panel covers it.
        function give() {
            const w = box && on && realWidth() - width() >= GAME - 60 ? width() : 0;
            if (w === taken) return;
            taken = w;
            document.documentElement.style.setProperty("--tas-dock", w + "px");
            window.dispatchEvent(new Event("resize"));
        }
        function drag(e) {
            if (e.button) return;
            e.preventDefault();
            const from = width(), x = e.clientX, edge = e.currentTarget;
            edge.setPointerCapture(e.pointerId);
            box.classList.add("moving");
            const move = (m) => {
                localStorage.setItem("tas-dock-width", String(Math.max(MIN, from + x - m.clientX)));
                place(true);
            };
            edge.addEventListener("pointermove", move);
            edge.addEventListener("lostpointercapture", () => {
                box?.classList.remove("moving");
                edge.removeEventListener("pointermove", move);
                place();
            }, { once: true });
        }
        const style = document.createElement("style");
        style.textContent = `
body{position:absolute;left:0;top:0;width:calc(100% - var(--tas-dock,0px))!important;height:100%;overflow:hidden;}
#tas-panel{position:fixed;z-index:50;top:0;right:0;bottom:0;box-sizing:border-box;background:#171f45;border-left:2px solid #0b1030;pointer-events:auto;}
#tas-panel.off{visibility:hidden;}
#tas-panel>iframe{display:block;width:100%;height:100%;border:0;}
#tas-panel.moving>iframe{pointer-events:none;}
#tas-panel>.edge{position:absolute;z-index:1;top:0;bottom:0;left:-7px;width:12px;cursor:ew-resize;touch-action:none;}
#tas-panel>.edge::after{content:"";position:absolute;top:0;bottom:0;left:5px;width:3px;background:#ffdd33;opacity:0;transition:opacity .12s;}
#tas-panel>.edge:hover::after,#tas-panel.moving>.edge::after{opacity:1;}
#tas-handle{position:fixed;z-index:50;right:0;top:45%;padding:18px 9px;border:0;border-radius:4px 0 0 4px;background:#ffdd33;color:#131a3a;font:18px/1 ForcedSquare,sans-serif;font-style:normal;writing-mode:vertical-rl;cursor:pointer;pointer-events:auto;}
#tas-handle:hover{background:#ffe974;}
#tas-handle[hidden]{display:none;}`;
        document.head.appendChild(style);

        function build() {
            box = document.createElement("div");
            box.id = "tas-panel";
            box.className = "off";
            const frame = document.createElement("iframe");
            frame.title = "TAS tools";
            frame.src = SITE + "tas/window/window.html";
            const edge = document.createElement("div");
            edge.className = "edge";
            edge.title = "Drag to resize. Double-click for the usual size";
            edge.addEventListener("pointerdown", drag);
            edge.addEventListener("dblclick", () => (localStorage.removeItem("tas-dock-width"), place()));
            box.append(frame, edge);
            handle = document.createElement("button");
            handle.id = "tas-handle";
            handle.textContent = "TAS tools";
            handle.title = "Show the tools";
            handle.addEventListener("click", () => show(true));
            document.body.append(box, handle);
            const hello = (e) => {
                if (e.source !== frame.contentWindow || e.data !== "tas-window") return;
                window.removeEventListener("message", hello);
                chan = new MessageChannel();
                chan.port1.onmessage = (m) => take(m.data);
                const mine = {};
                for (const k of Object.keys(localStorage)) if (k.startsWith("tas-")) mine[k] = localStorage.getItem(k);
                frame.contentWindow.postMessage({ tas: "start", storage: mine }, "*", [chan.port2]);
            };
            window.addEventListener("message", hello);
        }
        // Whether its bruteforce part shows: that puts the boxes in the game, which go while the panel is hidden.
        let boxes = false;
        function show(yes) {
            on = yes;
            localStorage.setItem("tas-dock-hidden", yes ? "" : "1");
            box.classList.toggle("off", !yes);
            for (const fn of hear.brute) fn({ type: "shown", on: yes && boxes });
            place();
            if (!yes) window.focus();
        }
        function take(m) {
            if (m.ready) {
                if (wanted) chan.port1.postMessage({ show: wanted });
                for (const q of early) chan.port1.postMessage(q);
                early = null;
            } else if (m.to) {
                if (m.to === "brute" && m.msg?.type === "shown") m.msg.on = (boxes = m.msg.on) && on;
                for (const fn of hear[m.to]) fn(m.msg);
            } else if (m.set) m.value == null ? localStorage.removeItem(m.set) : localStorage.setItem(m.set, m.value);
            else if (m.focusGame) window.focus();
            else if (m.hide) show(false);
            else if (m.key) window.dispatchEvent(new KeyboardEvent(m.key.type === "keyup" ? "keyup" : "keydown", { ...m.key, bubbles: true, cancelable: true }));
            else if (m.copy != null) tell("copy", { text: m.copy });
            else if (m.file) ask("file", m.file).then((name) => chan?.port1.postMessage({ n: m.n, name }), () => chan?.port1.postMessage({ n: m.n, name: null }));
        }
        function close() {
            if (!box) return;
            chan?.port1.close();
            box.remove();
            handle.remove();
            box = handle = chan = wanted = null;
            on = boxes = false;
            early = [];
            place();
            for (const k in hear) for (const fn of hear[k]) fn({ type: "closed" });
            window.focus();
        }
        window.addEventListener("resize", () => box && place());
        return {
            /** With a track open: the panel as it was left, shown or hidden. */
            enter() {
                if (!box) build();
                show(!kept("hidden"));
            },
            open(part) {
                wanted = part;
                if (!box) build();
                else if (!early) chan.port1.postMessage({ show: part });
                if (!on) show(true);
                box.querySelector("iframe").focus();
            },
            shown: () => on,
            send: (to, msg) => box && (early ? early.push({ to, msg }) : chan.port1.postMessage({ to, msg })),
            on: (to, fn) => hear[to].push(fn),
            close,
        };
    })();

    // ---- The game ----
    // The site's scripts the game needs to draw and drive its tracks, in the order index.html has them. What goes to the
    // server, plays music or opens menus of its own stays out.
    const BEFORE = ["mod/nsws_zfight.js", "mod/nsws_detail.js", "mod/nsws_nightlights.js", "mod/polyfx_runtime.js", "mod/nsws_crate_parts.js", "mod/nsws_crates.js", "mod/nsws_rocket.js", "mod/nsws_tracks.js", "mod/nsws_be_blocks.js", "mod/nsws_checkpoints.js"];
    const TOOL = ["tas/tas-inputs.js", "tas/tas-lane.js", "tas/tas-telemetry.js", "tas/tas-lines.js", "tas/tas-brute-core.js", "tas/tas-brute.js", "tas/tas-game.js", "tas/tas-lab.js"];
    const load = (src) =>
        new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.async = false;
            s.onload = resolve;
            s.onerror = () => reject(new Error("Couldn't load " + src));
            s.src = SITE + src;
            document.head.appendChild(s);
        });

    // ---- The track list's own buttons: Settings (the main menu, where the game has it, never shows here) and the
    // player's custom tracks, which the host keeps.
    const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text ?? "" });
    function topButtons(list) {
        const bar = list.querySelector(".search-bar-container")?.parentNode;
        if (!bar || bar.querySelector(".tas-top")) return;
        const button = (icon, text, run) => {
            const b = make("button", "button tas-top");
            b.append(Object.assign(new Image(), { className: "button-icon", src: "images/" + icon + ".svg" }), " " + text);
            b.addEventListener("click", run);
            bar.appendChild(b);
        };
        button("load", "My tracks", () => myTracks());
        button("settings", "Settings", () => {
            list.classList.add("hidden");
            document.querySelector(".nsws-mb-settings")?.click();
            const own = [...document.querySelectorAll(".settings-menu-ui h3")].find((e) => e.textContent === "TAS");
            own?.scrollIntoView();
        });
    }
    async function openTrack(t) {
        if (t.mode && t.mode !== "normal") window.__nswsTracks.registerModes([{ trackId: t.trackId, mode: t.mode }]);
        if (t.code.startsWith("PolyTrackBE")) await window.__nswsTM.ensure(t.code);
        const d = window.__nswsTrackHooks.parse(t.code);
        if (!d) throw new Error("That track's code can't be read.");
        const data = d.trackData ?? d;
        const id = data.getId();
        mine.set(id, t);
        if (!window.__nswsTrackHooks.openTrack({ name: t.name || "Track", author: t.author || null, lastModified: null }, data, id)) throw new Error("That track didn't open.");
    }
    const mine = new Map();
    self.__tasReopen = (id) => mine.has(id) && openTrack(mine.get(id)).catch((e) => window.TAS.toast(e.message));
    async function myTracks() {
        document.querySelector(".tas-mine")?.remove();
        const box = make("div", "tas-mine");
        const head = make("div", "head");
        const find = Object.assign(make("input"), { type: "search", placeholder: "Search your custom tracks" });
        const x = make("button", "button", "Close");
        const list = make("div", "list");
        const shut = () => box.remove();
        x.addEventListener("click", shut);
        box.addEventListener("keydown", (e) => {
            if (e.code === "Escape") shut();
            e.stopPropagation();
        });
        head.append(find, x);
        box.append(head, list);
        document.getElementById("ui").appendChild(box);
        find.focus();
        list.textContent = "Loading...";
        const all = await ask("tracks").catch(() => []);
        const draw = () => {
            const q = find.value.trim().toLowerCase();
            const rows = all.filter((t) => (t.name + " " + t.author).toLowerCase().includes(q));
            list.replaceChildren(...rows.map((t) => {
                const b = make("button", "button", t.name || "Untitled");
                if (t.author) b.append(make("small", "", t.author));
                b.addEventListener("click", async () => {
                    shut();
                    try {
                        await openTrack(await ask("track", { id: t.id }));
                    } catch (e) {
                        window.TAS.toast(e.message, 4000);
                    }
                });
                return b;
            }));
            if (!rows.length) list.append(make("p", "", all.length ? "No track has that name." : "No custom tracks yet. Add some under Custom Tracks in the main menu, and they show here."));
        };
        find.addEventListener("input", draw);
        draw();
    }
    const TOP_CSS = `
.tas-top{flex-shrink:0;}
#ui .button.tas-open{font-size:32px;line-height:1.2;white-space:nowrap;}
#ui .button.tas-open>img{width:30px;height:30px;margin:0 10px -4px 0;}
#ui .button.tas-open.busy{opacity:.6;pointer-events:none;}
.tas-mine{position:fixed;inset:64px 0 0 0;z-index:20;display:flex;flex-direction:column;gap:10px;padding:16px max(16px,calc(50% - 420px));background:var(--surface-color);color:var(--text-color);pointer-events:auto;}
.tas-mine>.head{display:flex;gap:10px;}
.tas-mine input{flex:1;min-width:0;padding:0 14px;border:0;font:inherit;font-size:22px;color:inherit;background:var(--surface-tertiary-color);}
.tas-mine .button{margin:0;}
.tas-mine>.list{flex:1;overflow:auto;display:flex;flex-direction:column;gap:6px;}
.tas-mine>.list>.button{display:flex;justify-content:space-between;align-items:center;flex-shrink:0;width:calc(100% - 12px);text-align:left;}
.tas-mine small{font-size:16px;opacity:.7;}`;

    // What the tool does on this site that it didn't do in its own app.
    function adapt() {
        const TAS = window.TAS;
        const page = TAS.trackPage;
        TAS.trackPage = function (ctx) {
            const from = self.__tasPage;
            self.__tasTrack = ctx.trackId;
            ctx.play.style.display = ctx.watch.style.display = "none";
            page.call(this, { ...ctx, trackData: from?.trackData, type: from?.type });
            const b = ctx.root.querySelector(".tas-open");
            // Where the game's Play button was.
            if (b && b.parentNode !== ctx.play.parentNode) {
                b.className = ctx.play.className + " tas-open";
                ctx.play.before(b);
            }
            if (b && window.__nswsRocketTrack?.(ctx.trackId)) {
                b.disabled = true;
                b.title = "The TAS tool can't do Rocket League tracks yet";
            }
        };
        // Closing the Replay Editor goes back to the track it was on.
        self.__tasClosed = () => {
            const id = self.__tasTrack;
            panel.close();
            const until = Date.now() + 15000;
            const look = () => {
                if (document.querySelector(".track-selection-ui:not(.hidden)")) {
                    if (id) window.__nswsOpenTrack?.(id) || self.__tasReopen?.(id);
                } else if (Date.now() < until) setTimeout(look, 50);
            };
            setTimeout(look, 50);
        };
        self.__tasExit = () => tell("close");
        document.head.appendChild(Object.assign(document.createElement("style"), { textContent: TOP_CSS }));
        new MutationObserver(() => {
            const list = document.querySelector(".track-selection-ui");
            if (list) topButtons(list);
        }).observe(document.getElementById("ui"), { childList: true, subtree: true });
        // Better Editor turns gates by 45 degrees too.
        const K = window.TASBruteCore;
        const square = K.partBox;
        K.partBox = (p) => {
            if (Number.isInteger(p.rotation)) return square(p);
            const q = self.__tasQuat(p.rotation, p.rotationAxis);
            const turn = (v) => K.rotate([q.x, q.y, q.z, q.w], v);
            const B = K.newBox();
            B.c = turn(p.detector.center).map((v, i) => v + [p.x, p.y, p.z][i] * 5);
            B.u = [turn([1, 0, 0]), turn([0, 1, 0]), turn([0, 0, 1])];
            B.e = p.detector.size.map((v) => Math.abs(v) / 2);
            return K.fixBox(B);
        };
        const lane = TAS.laneFor;
        TAS.laneFor = function (k) {
            window.__tasWorkerName = "tas-lane";
            try {
                return lane.call(this, k);
            } finally {
                window.__tasWorkerName = null;
            }
        };
    }

    async function start(s) {
        const define = (name, value) => Object.defineProperty(window, name, { value, configurable: true, writable: true });
        const put = (k, v) => KEPT.test(k) && tell("keep", { key: k, value: v });
        define("localStorage", storage(s.storage, put));
        define("sessionStorage", storage({}));
        define("caches", undefined);
        define("indexedDB", { open: () => { throw new Error("No database in the TAS tool."); } });
        Object.defineProperty(document, "cookie", { get: () => "", set() {}, configurable: true });
        define("fetch", fetchFor);
        define("XMLHttpRequest", FrameXHR);
        define("WebSocket", refuse("sockets"));
        define("EventSource", refuse("sockets"));
        define("RTCPeerConnection", refuse("calls"));
        define("Worker", FrameWorker);
        navigator.sendBeacon = () => false;
        Object.defineProperty(navigator, "locks", { value: undefined });
        self.__tasHost = { tell, ask, panel, device: s.device };
        window.tasBridge = {
            openEditor: () => panel.open("inputs"),
            send: (m) => panel.send("editor", m),
            onMessage: (fn) => panel.on("editor", fn),
            openBrute: () => panel.open("brute"),
            sendBrute: (m) => panel.send("brute", m),
            onBruteMessage: (fn) => panel.on("brute", fn),
        };
        await load("mod/nsws_config.js");
        window.__nswsApiBase = API;
        window.__nswsLoadedVersion = Promise.resolve("");
        document.head.appendChild(Object.assign(document.createElement("style"), { textContent: "#nsws-subtitle,.menu-ui>.logo,.menu-ui>.info,.menu-ui>.discord-link,.menu-ui .main-buttons-container,.menu-ui .button-bar{display:none!important;}" }));
        self.TAS = {};
        for (const src of BEFORE) load(src).catch((e) => console.warn(e.message));
        for (const src of TOOL.slice(0, -1)) load(src).catch(failed);
        load(TOOL.at(-1)).then(adapt).catch(failed);
        load("main.bundle.js").then(() => tell("up")).catch(failed);
    }
    const failed = (e) => tell("failed", { text: e.message });

    window.addEventListener("message", function hello(e) {
        if (e.source !== window.parent.parent || e.data?.nswsTas !== "port") return;
        window.removeEventListener("message", hello);
        port = e.ports[0];
        port.onmessage = ({ data: m }) => {
            if (m.type === "start") return void start(m).catch(failed);
            const w = waiting.get(m.n);
            if (!w) return;
            waiting.delete(m.n);
            "error" in m ? w.reject(new Error(m.error)) : w.resolve(m.value);
        };
        tell("ready");
    });
    window.parent.parent.postMessage({ nswsTas: "hello" }, "*");
})();

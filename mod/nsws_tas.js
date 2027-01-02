// The TAS button in the main menu. It opens tas.html (the site's game with hwadz's PolyTrack TAS on it, see tas/frame.js)
// in a full-screen frame that is sandboxed without allow-same-origin: it can't read the player's token or storage, and its
// own rules keep it from the leaderboards. What it needs from here it asks for over one channel, and take() below is all
// it can get: boards and replays to read, older Better Editor files, its own settings kept, text files saved, and clips
// saved with a tool-assisted mark (see clip). No run comes back to the game, so none can reach a leaderboard.
(function () {
    "use strict";

    const KEEP = "nswsTas:";
    const MAX_KEPT = 1.5e6;
    const MAX_FILE = 20e6;
    const HEADER = "# Tool-assisted run, made with PolyTrack TAS in Not So Weekly Shorts. Not a leaderboard run.";
    // A line of the tool's key files: "1200,wd", "tap 100 200 a 5 5", a note, or nothing.
    const KEY_LINE = /^\s*(?:tap[\d\s,wasdrone-]+|\d{1,7}\s*,\s*(?:none|-|[wasdr\s]*))?\s*(?:#.{0,300})?$/i;
    const SHARED = ["polytrack_v5_prod_settings", "polytrack_v5_prod_key_bindings"];
    // What the game may copy from this browser: how it looks and draws. Never the profile's token (see snapshot).
    const COPIED = /^(_polyfx|_prism|_nswsDevicePreset$|_nswsAllowUltra$|_nswsSoftware|polytrack_v5_prod_(migrated|user_slot|is_music_enabled|unlocked_car_styles|selected_track_tab)$|nswsBEPhysics$|_clipKeyBind$)/;

    let current = null;

    const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
    const read = (k) => {
        try {
            return localStorage.getItem(k);
        } catch {
            return null;
        }
    };
    const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");

    // ---- What the frame starts with ----
    // Settings changed in the tool stay in the tool: its copy is used until the game's own change, and then only the
    // tool's own rows (TAS...) of it are.
    function settings(key) {
        const now = read(key);
        let kept = null;
        try {
            kept = JSON.parse(read(KEEP + key));
        } catch {}
        if (typeof kept?.own !== "string") return now;
        if (kept.from === now) return kept.own;
        try {
            const mine = JSON.parse(kept.own).filter((r) => /^TAS/.test(r[0]));
            return JSON.stringify([...JSON.parse(now ?? "[]").filter((r) => !/^TAS/.test(r[0])), ...mine]);
        } catch {
            return now;
        }
    }
    function profile() {
        const slot = parseInt(read("polytrack_v5_prod_user_slot") ?? "0", 10) || 0;
        let me = null;
        try {
            me = JSON.parse(read("polytrack_v5_prod_user_" + slot));
        } catch {}
        return { slot, me };
    }
    async function snapshot(c) {
        const out = { _nswsAutoStarted: "1" };
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (COPIED.test(k)) out[k] = localStorage.getItem(k);
            else if (k.startsWith(KEEP + "tas-")) out[k.slice(KEEP.length)] = localStorage.getItem(k);
        }
        for (const k of SHARED) {
            const v = settings(k);
            if (v != null) out[k] = v;
        }
        const { slot, me } = profile();
        // The player's name and car with a made-up token.
        const fake = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
        c.fake = await sha(fake);
        c.real = typeof me?.token === "string" ? await sha(me.token) : null;
        if (me) {
            out["polytrack_v5_prod_user_" + slot] = JSON.stringify({ token: fake, nickname: clean(me.nickname, 60), countryCode: me.countryCode ?? null, carStyle: me.carStyle, isVerifier: false });
            const records = "polytrack_v5_prod_record_" + slot + "_default_";
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k.startsWith(records)) continue;
                try {
                    const r = JSON.parse(localStorage.getItem(k));
                    if (r.tokenHash === c.real) out[k] = JSON.stringify({ ...r, tokenHash: c.fake });
                } catch {}
            }
        }
        return out;
    }

    // ---- What it may read from the server ----
    const ID = /^[0-9A-Za-z_-]{1,128}$/;
    const BE_FILE = /^be(?:@[0-9a-f]{7,40})?\/(?:[\w-]+\/)*[\w-]+\.(?:js|json|bin|png|webp|svg)(?:\?p=\d{1,6})?$/;
    const count = (v, max) => (/^\d{1,9}$/.test(v ?? "") ? Math.min(+v, max) : 0);
    const text = (status, body) => ({ status, headers: { "content-type": "application/json" }, body });
    const NO = text(403, "null");

    async function get(c, path, range) {
        const API = window.__nswsApiBase;
        if (typeof path !== "string" || path.length > 4000 || !API) return NO;
        if (BE_FILE.test(path)) {
            const r = await fetch(API + path, { credentials: "omit", headers: typeof range === "string" && /^bytes=\d+-\d*$/.test(range) ? { Range: range } : {} });
            const headers = {};
            for (const h of ["content-type", "content-range", "content-length", "etag"]) if (r.headers.get(h)) headers[h] = r.headers.get(h);
            return { status: r.status, headers, body: await r.arrayBuffer() };
        }
        const u = new URL(path, "https://x.invalid/");
        const q = u.searchParams;
        const track = q.get("trackId") ?? "";
        const me = c.real && q.get("userTokenHash") === c.fake ? "&userTokenHash=" + c.real : "";
        let to = null;
        switch (u.pathname) {
            case "/v6/leaderboard":
                if (ID.test(track)) to = "v6/leaderboard?version=0.6.2&trackId=" + track + "&skip=" + count(q.get("skip"), 1e6) + "&amount=" + count(q.get("amount"), 500) + "&onlyVerified=" + (q.get("onlyVerified") === "true") + window.__nswsTrackQuery(track) + me;
                break;
            case "/v6/leaderboardUserEntry":
                if (ID.test(track) && me) to = "v6/leaderboardUserEntry?version=0.6.2&trackId=" + track + me + "&onlyVerified=false" + window.__nswsTrackQuery(track);
                break;
            case "/nsws/tracks/board":
                if (ID.test(track)) to = "nsws/tracks/board?trackId=" + track + "&skip=" + count(q.get("skip"), 1e6) + "&amount=" + count(q.get("amount"), 500) + me;
                break;
            case "/v6/recordings":
            case "/nsws/tracks/board/recordings": {
                const ids = (q.get("ids") ?? "").split(",").filter((x) => /^\d{1,16}$/.test(x)).map(Number);
                // Only runs from a board it was shown, and not the live week's: those stay secret until the week ends.
                if (!ids.length || ids.length > 20 || ids.some((id) => !c.seen.get(id))) return NO;
                to = (u.pathname === "/v6/recordings" ? "v6/recordings?version=0.6.2&ids=" : "nsws/tracks/board/recordings?ids=") + ids.join(",");
            }
        }
        if (!to) return NO;
        const r = await fetch(API + to, { credentials: "omit" });
        if (!r.ok) return text(r.status, "null");
        const body = await r.json();
        if (track) {
            const secret = !!window.__nswsIsCurrentWeek?.(track) && body?.owner !== true;
            const show = (e, mine) => Number.isSafeInteger(e?.id) && c.seen.set(e.id, mine || !(secret || e.hidden));
            for (const e of Array.isArray(body?.entries) ? body.entries : []) {
                const mine = !!c.real && e.userId === c.real;
                show(e, mine);
                if (mine) e.userId = c.fake;
            }
            show(body?.userEntry ?? (u.pathname === "/v6/leaderboardUserEntry" ? body : null), true);
        }
        return text(200, JSON.stringify(body));
    }

    // ---- What it may hand over ----
    function save(name, data, type = "text/plain") {
        const url = URL.createObjectURL(new Blob([data], { type }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    function keysText(t) {
        if (typeof t !== "string" || t.length > MAX_FILE) return null;
        const lines = t.split(/\r\n|\r|\n/).filter((l) => l.trim() !== HEADER);
        return lines.every((l) => KEY_LINE.test(l)) ? HEADER + "\n" + lines.join("\n") : null;
    }
    function brainText(t) {
        try {
            const j = JSON.parse(t);
            if (j?.nswsBrain !== 1 || !/^[A-Za-z0-9+/=]+$/.test(j.w) || !Number.isSafeInteger(j.hidden) || !Number.isFinite(j.every)) return null;
            return JSON.stringify({ nswsBrain: 1, hidden: j.hidden, every: j.every, w: j.w });
        } catch {
            return null;
        }
    }
    function file(m) {
        const brain = m.kind === "brain";
        const t = typeof m.text === "string" && m.text.length <= MAX_FILE ? (brain ? brainText(m.text) : keysText(m.text)) : null;
        if (t === null) {
            window.__nswsMessageBox?.show(brain ? "That training couldn't be saved." : "Only inputs without mistakes can be saved. Fix the marked lines first.", "Ok", null);
            return null;
        }
        const name = clean(m.name, 80).replace(/[^\w .()-]/g, "_").replace(/(\.txt|\.nswsbrain)?$/, brain ? ".nswsbrain" : ".txt");
        save(name, t);
        return name;
    }
    // A run as a clip. The frame gives only key presses, a length, a track and a car: the recording is built here and the
    // mark is put on here, in the player's name, which the clip's code carries and renaming a clip doesn't touch.
    const MARK = " (TAS)";
    const marked = (name) => typeof name === "string" && name.endsWith(MARK);
    function markText(names) {
        const n = names.filter(marked).length;
        return !n ? null : n === names.length ? "Tool-assisted run, not a leaderboard run" : "Includes a tool-assisted run, not a leaderboard run";
    }
    window.__nswsTasMark = {
        is: marked,
        text: markText,
        // The line over a replay with such a run in it.
        show(ui, names) {
            const t = markText(names);
            if (t) ui.appendChild(Object.assign(document.createElement("div"), { className: "nsws-tas-mark", textContent: t }));
        },
    };
    async function clip(c, m) {
        const Recording = window.__clipRecordingClass;
        const max = Recording?.maxFrames;
        const keys = {};
        let n = 0;
        for (const k of ["up", "right", "down", "left", "reset"]) {
            const list = m.keys?.[k];
            if (!Array.isArray(list) || (n += list.length) > 1e5) return "bad";
            if (!list.every((t, i) => Number.isSafeInteger(t) && t >= 0 && t <= max && (!i || t > list[i - 1]))) return "bad";
            keys[k] = list.slice();
        }
        if (!n) return "empty";
        if (!Number.isSafeInteger(m.frames) || m.frames < 1 || m.frames > max || !/^[0-9a-f]{64}$/.test(m.trackId)) return "bad";
        if (window.__nswsTasClosed?.(m.trackId)) return "bad";
        if (typeof m.carStyle !== "string" || !/^[\w-]{0,200}$/.test(m.carStyle)) return "bad";
        const code = c.code;
        if (code) window.__nswsTracks?.keepClipTrack?.(m.trackId, () => code).catch(() => {});
        const nickname = (clean(profile().me?.nickname, 60).trim() || "Anonymous") + MARK;
        const saved = await window.__nswsSaveClip({ recording: new Recording(keys).serialize(), frames: m.frames, trackId: m.trackId, carStyle: m.carStyle, nickname });
        return saved === true ? "saved" : saved || "failed";
    }
    function keep(key, value) {
        if (typeof key !== "string" || key.length > 200) return;
        try {
            if (SHARED.includes(key)) {
                if (typeof value === "string" && value.length < 2e5) localStorage.setItem(KEEP + key, JSON.stringify({ from: read(key), own: value }));
            } else if (key.startsWith("tas-")) {
                if (value === null) localStorage.removeItem(KEEP + key);
                else if (typeof value === "string" && value.length <= MAX_KEPT) localStorage.setItem(KEEP + key, value);
            }
        } catch (e) {
            console.warn(e);
        }
    }

    function take(c, m) {
        if (c !== current || !m || typeof m !== "object") return;
        const answer = (p) => Promise.resolve(p).then(
            (value) => c === current && c.port.postMessage({ n: m.n, value }, value?.body instanceof ArrayBuffer ? [value.body] : []),
            (e) => c === current && c.port.postMessage({ n: m.n, error: clean(e?.message || "It didn't load", 200) })
        );
        switch (m.type) {
            case "get":
                return answer(c.busy < 24 ? (c.busy++, get(c, m.path, m.range).finally(() => c.busy--)) : NO);
            case "keep":
                return keep(m.key, m.value);
            case "file":
                return answer(file(m));
            case "copy": {
                const t = keysText(m.text);
                if (t !== null) navigator.clipboard.writeText(t).catch((e) => console.warn(e));
                return;
            }
            case "clip":
                return answer(c.clipping ? "busy" : ((c.clipping = true), clip(c, m).finally(() => (c.clipping = false))));
            case "tracks":
                return answer(tracks());
            case "track":
                return answer(track(String(m.id)).then((t) => ((c.code = t?.code ?? null), t && { id: String(m.id), code: t.code, mode: t.mode, name: clean(t.name, 80), author: clean(t.author, 60) })));
            case "import":
                return answer(c.importing ? { tracks: [], error: "Still reading the last one." } : ((c.importing = true), bring(m.text).finally(() => (c.importing = false))));
            case "forget":
                return answer(/^here:/.test(m.id) ? here("readwrite", (s) => s.delete(m.id)).then(() => true) : false);
            case "up":
                c.up = true;
                c.host.querySelector("p").remove();
                return;
            case "failed":
                close();
                window.__nswsMessageBox?.show("The TAS tool didn't load. " + clean(m.text, 200), "Ok", null);
                return;
            case "close":
                close();
        }
    }
    // ---- Custom tracks ----
    // The player's own (only read), and ones brought in from the tool, which stay in this browser in a list of the tool's own.
    const PIC = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]{1,400000}$/;
    const MOST = 200;
    async function here(mode, run) {
        const db = await new Promise((resolve, reject) => {
            const r = indexedDB.open("nsws-tas-tracks", 1);
            r.onupgradeneeded = () => r.result.createObjectStore("tracks", { keyPath: "id" });
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
        });
        try {
            return await new Promise((resolve, reject) => {
                const r = run(db.transaction("tracks", mode).objectStore("tracks"));
                r.onsuccess = () => resolve(r.result);
                r.onerror = () => reject(r.error);
            });
        } finally {
            db.close();
        }
    }
    async function tracks() {
        const own = (await window.__nswsTracks?.list?.()) ?? [];
        const brought = (await here("readonly", (s) => s.getAll()).catch(() => [])).sort((a, b) => b.added - a.added);
        const say = (t, more) => ({ id: String(t.id), name: clean(t.name, 80), author: clean(t.author, 60), thumb: [t.image, t.thumb].find((p) => typeof p === "string" && PIC.test(p)) ?? null, ...more });
        return [...brought.map((t) => say(t, { here: true })), ...own.filter((t) => t.mode !== "rocket").map((t) => say(t))];
    }
    const track = async (id) => (/^here:/.test(id) ? here("readonly", (s) => s.get(id)) : window.__nswsTracks?.get(id)) ?? null;
    async function bring(given) {
        const T = window.__nswsTracks;
        if (!T || typeof given !== "string" || given.length > MAX_FILE) return { tracks: [], error: "That can't be read." };
        const r = await T.importText(given);
        const out = { tracks: [], failed: r.failed.length, error: r.failed[0]?.error ?? (r.club ? "That's a club's code, not a track's." : "There's no track code or link in that.") };
        const miss = (why) => (out.failed++, (out.error = why));
        let room = MOST - (await here("readonly", (s) => s.count()));
        for (const t of r.tracks) {
            const info = await T.parseAsync(t.code);
            if (!info.ok) miss(info.error);
            else if (t.mode === "rocket") miss("The TAS tool can't do Rocket League tracks yet.");
            else {
                const id = "here:" + (await sha(info.code)).slice(0, 32), had = await here("readonly", (s) => s.getKey(id));
                if (!had && room-- <= 0) miss("The tool keeps " + MOST + " imported tracks at most. Remove some first.");
                else {
                    await here("readwrite", (s) => s.put({ id, code: info.code, mode: t.mode ?? "normal", name: info.name, author: info.author, image: typeof t.image === "string" && PIC.test(t.image) ? t.image : null, added: Date.now() }));
                    out.tracks.push(id);
                }
            }
        }
        return out;
    }

    // ---- The frame ----
    const style = document.createElement("style");
    style.textContent = `
.nsws-tas-mark{position:absolute;left:0;right:0;top:14px;text-align:center;font-size:20px;color:#fff;text-shadow:0 0 4px #000,0 1px 2px #000;pointer-events:none;}
body:has(#nsws-tas) .clip-saved-notification{z-index:2147483001;}
#nsws-tas{position:fixed;inset:0;z-index:2147483000;background:#192042;}
#nsws-tas>i{display:none!important;}
#nsws-tas>p{position:absolute;inset:0;margin:auto;height:1.4em;text-align:center;font-size:28px;color:var(--text-color,#fff);}
#nsws-tas>iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;}
body:has(#nsws-tas) .device-preset-ui,body:has(#nsws-tas) #nsws-cuppa,body:has(#nsws-tas) #nsws-chat,body:has(#nsws-tas) #nsws-chat-toast{display:none!important;}`;
    document.head.appendChild(style);
    // The game's own keys stay off while the tool is up, wherever the focus went.
    for (const type of ["keydown", "keyup", "keypress"])
        window.addEventListener(type, (e) => {
            if (!current) return;
            e.stopImmediatePropagation();
            if (type === "keydown") inner(current.frame)?.focus();
        }, true);

    // The tool sits in a frame within a frame: a page's rules can't keep it from going to another address, only those of
    // the page around it can, and these let nothing but tas.html be shown.
    const inner = (frame) => frame.contentWindow?.[0];
    const around = (url) => `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; frame-src ${url}"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block;overflow:hidden}</style><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="TAS" src="${url}"></iframe>`;

    function open() {
        if (current) return;
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.setAttribute("referrerpolicy", "no-referrer");
        frame.title = "TAS";
        const host = document.createElement("div");
        host.id = "nsws-tas";
        host.append(Object.assign(document.createElement("p"), { textContent: "Loading TAS..." }), frame);
        // What the menu's pop-ups look for before they show: they wait until this is closed.
        host.append(Object.assign(document.createElement("i"), { className: "nt-host" }));
        const c = (current = { frame, host, port: null, busy: 0, seen: new Map(), covering: !!window.__nswsEditorCovering, up: false });
        const start = snapshot(c);
        start.catch(() => {});
        const hello = (e) => {
            if (e.source !== inner(frame) || e.origin !== "null" || e.data?.nswsTas !== "hello") return;
            window.removeEventListener("message", hello);
            const ch = new MessageChannel();
            c.port = ch.port1;
            c.port.onmessage = (m) => {
                if (m.data?.type !== "ready") return take(c, m.data);
                start.then((storage) => c === current && c.port.postMessage({ type: "start", storage, clock: (window.__nswsCampaign?.now() ?? Date.now()) - Date.now() }), (x) => take(c, { type: "failed", text: x?.message }));
            };
            inner(frame).postMessage({ nswsTas: "port" }, "*", [ch.port2]);
        };
        window.addEventListener("message", hello);
        c.off = () => window.removeEventListener("message", hello);
        // The frame loads once. A second load means it went somewhere else.
        let loads = 0;
        frame.addEventListener("load", () => ++loads > 1 && close());
        frame.srcdoc = around(new URL("tas.html", location.href.split(/[?#]/)[0]).href);
        document.body.appendChild(host);
        window.__nswsEditorCovering = true;
        window.__nswsMainMenu?.hide();
        window.addEventListener("beforeunload", leaving);
        frame.addEventListener("load", () => inner(frame)?.focus(), { once: true });
    }
    const leaving = (e) => current?.up && e.preventDefault();
    function close() {
        if (!current) return;
        const c = current;
        current = null;
        c.off();
        c.port?.close();
        c.host.remove();
        window.__nswsEditorCovering = c.covering;
        window.__nswsMainMenu?.show();
        window.removeEventListener("beforeunload", leaving);
    }

    window.__nswsTas = { open, close, isOpen: () => !!current };
})();

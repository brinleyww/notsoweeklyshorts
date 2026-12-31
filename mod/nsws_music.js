// Music player: the game's songs, the player's own files (kept by mod/nsws_video_audio.js) and YouTube links, in
// playlists. The stock theme stays the default song; main.bundle.js calls frame() from its music update and keeps the
// theme silent whenever frame() returns true.
(function () {
    "use strict";

    const STORE = "nsws_music";
    const GAME = "game";
    const ALL = "all";
    // The stock theme plays at 0.25 of the music volume; these come out about as loud as it.
    const SONG_GAIN = 0.4;
    const YT_GAIN = 0.4;
    const RESTART_AFTER_S = 3;
    const TOAST_MS = 4000;
    const YT_MIN = { w: 256, h: 200 }; // YouTube's terms: the video stays on screen, at least 200 x 200
    const KEYS = [
        { id: "toggle", label: "Play / pause", store: "_nswsMusicToggleKeyBind", code: "KeyM" },
        { id: "next", label: "Next song", store: "_nswsMusicNextKeyBind", code: "Period" },
        { id: "prev", label: "Previous song", store: "_nswsMusicPrevKeyBind", code: "Comma" },
    ];
    const REPEATS = ["off", "all", "one"];
    const CSS = `
#nsws-music{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.7);}
#nsws-music *{box-sizing:border-box;}
#nsws-music>.box{display:flex;flex-direction:column;width:min(900px,96vw);height:min(640px,92vh);background:var(--surface-color);color:var(--text-color);border-top:4px solid #7272c2;}
#nsws-music .top{display:flex;align-items:center;gap:12px;padding:10px 20px;background:var(--surface-secondary-color);}
#nsws-music .top>h1{margin:0 auto 0 0;font-size:32px;font-weight:normal;}
#nsws-music .button{margin:0;font-size:18px;padding:5px 12px;white-space:nowrap;}
#nsws-music .button.on{box-shadow:inset 0 -3px 0 #7272c2;}
#nsws-music .mid{display:flex;flex:1;min-height:0;}
#nsws-music .side{display:flex;flex-direction:column;gap:4px;width:210px;flex-shrink:0;padding:12px;overflow-y:auto;background:var(--surface-secondary-color);}
#nsws-music .side>p{margin:10px 0 2px;padding-bottom:3px;font-size:16px;font-style:italic;opacity:.6;border-bottom:1px solid rgba(255,255,255,.6);}
#nsws-music .side>.button{text-align:left;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;}
#nsws-music .main{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;}
#nsws-music .head{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 16px 8px;}
#nsws-music .head>h2{margin:0 auto 0 0;font-size:24px;font-weight:normal;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#nsws-music .form{display:none;flex-wrap:wrap;align-items:center;gap:8px;padding:0 16px 10px;}
#nsws-music .form.show{display:flex;}
#nsws-music .form>input{flex:1;min-width:160px;font:inherit;font-size:18px;padding:5px 8px;color:var(--text-color);background:#192042;border:1px solid rgba(255,255,255,.3);outline:none;}
#nsws-music .form>input:focus{border-color:#7272c2;}
#nsws-music .form>p{flex-basis:100%;margin:0;font-size:15px;opacity:.65;}
#nsws-music .form>p.bad{color:#f88;opacity:1;}
#nsws-music .rows{flex:1;min-height:0;overflow-y:auto;padding:0 16px 8px;}
#nsws-music .row{display:flex;align-items:center;gap:8px;min-height:38px;border-bottom:1px solid rgba(255,255,255,.12);}
#nsws-music .row>.song{display:flex;align-items:baseline;gap:10px;flex:1;min-width:0;padding:6px 4px;font:inherit;font-size:19px;color:inherit;text-align:left;background:none;border:0;cursor:pointer;}
#nsws-music .row>.song:hover>b,#nsws-music .row>.song:focus-visible>b{text-decoration:underline;}
#nsws-music .row>.song>b{font-weight:normal;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#nsws-music .row>.song>i{font-style:normal;font-size:15px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#nsws-music .row.cur>.song>b{color:#b3b3ff;}
#nsws-music .row>span{font-size:15px;opacity:.55;white-space:nowrap;}
#nsws-music .row>select{max-width:120px;font:inherit;font-size:15px;padding:3px 4px;color:var(--text-color);background:#112052;border:0;}
#nsws-music .row>.button{font-size:15px;padding:3px 9px;}
#nsws-music .empty{padding:18px 4px;font-size:18px;opacity:.65;}
#nsws-music .bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:10px 16px;background:var(--surface-secondary-color);}
#nsws-music .now{flex:1 1 180px;min-width:0;}
#nsws-music .now>b,#nsws-music .now>i{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:normal;font-style:normal;}
#nsws-music .now>b{font-size:20px;}
#nsws-music .now>i{font-size:15px;opacity:.6;}
#nsws-music .ctl{display:flex;gap:4px;}
#nsws-music .seek{display:flex;align-items:center;gap:10px;flex:1 1 100%;font-size:15px;line-height:18px;}
#nsws-music .seek>span{min-width:38px;opacity:.7;}
#nsws-music .seek>span:last-child{text-align:right;}
#nsws-music .seek>input{flex:1;}
#nsws-music .vol{display:flex;align-items:center;gap:10px;font-size:15px;line-height:18px;}
#nsws-music .vol>input{width:110px;}
#nsws-music input[type=range]{-webkit-appearance:none;appearance:none;min-width:0;height:18px;margin:0;padding:0;background:none;border:0;outline:none;cursor:pointer;}
#nsws-music input[type=range]:disabled{opacity:.4;cursor:default;}
#nsws-music input[type=range]::-webkit-slider-runnable-track{height:6px;margin:0;background:#112052;border:0;border-radius:0;}
#nsws-music input[type=range]::-moz-range-track{height:6px;background:#112052;border:0;border-radius:0;}
#nsws-music input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:18px;margin:-6px 0 0;background:#7272c2;border:0;border-radius:0;box-shadow:none;}
#nsws-music input[type=range]::-moz-range-thumb{width:12px;height:18px;background:#7272c2;border:0;border-radius:0;}
#nsws-music input[type=range]:focus-visible::-webkit-slider-thumb{background:#8f8ff0;}
#nsws-music .keys{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:8px 16px;font-size:15px;border-top:1px solid rgba(255,255,255,.12);}
#nsws-music .keys>label{display:flex;align-items:center;gap:6px;}
#nsws-music .keys .button{font-size:15px;padding:3px 9px;}
#nsws-music .note{flex-shrink:0;margin:0;padding:6px 16px 8px;font-size:14px;opacity:.55;}
@media (max-width:640px){
#nsws-music .mid{flex-direction:column;}
#nsws-music .side{flex-direction:row;width:auto;overflow-x:auto;overflow-y:hidden;padding:8px;}
#nsws-music .side>p{display:none;}
#nsws-music .keys{display:none;}
}
#nsws-music-toast{position:fixed;left:50%;bottom:calc(86px * max(.6,var(--ui-scale-factor,1)));z-index:9000;transform:translateX(-50%);max-width:min(560px,90vw);padding:6px 16px;font-size:20px;color:#fff;background:rgba(17,32,82,.9);border-bottom:3px solid #7272c2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;opacity:0;transition:opacity .3s ease;}
#nsws-music-toast.show{opacity:1;}
#nsws-music-yt{position:fixed;z-index:9999;display:none;flex-direction:column;width:${YT_MIN.w}px;background:#112052;box-shadow:0 2px 12px rgba(0,0,0,.6);}
#nsws-music-yt.show{display:flex;}
#nsws-music-yt>.grip{display:flex;align-items:center;justify-content:space-between;height:22px;padding:0 8px;font-size:14px;color:#fff;cursor:move;touch-action:none;user-select:none;}
#nsws-music-yt>.grip>i{font-style:normal;opacity:.6;}
#nsws-music-yt>.view{height:${YT_MIN.h}px;}
#nsws-music-yt.drag>.view{pointer-events:none;}
#nsws-music-yt iframe{display:block;width:100%;height:100%;border:0;}
`;

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function button(text, onClick, cls) {
        const b = el("button", "button" + (cls ? " " + cls : ""), text);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    function clock(s) {
        if (!Number.isFinite(s) || s < 0) return "";
        s = Math.round(s);
        const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600);
        return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s % 60).padStart(2, "0");
    }

    // ---------- what is kept on this device ----------

    function load() {
        let s = null;
        try {
            s = JSON.parse(localStorage.getItem(STORE));
        } catch (e) {}
        s = s && typeof s === "object" ? s : {};
        const text = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
        return {
            links: (Array.isArray(s.links) ? s.links : []).filter((l) => l && /^ytl?:[\w-]{10,64}$/.test(l.id)).map((l) => ({ id: l.id, name: text(l.name, 120) || "YouTube", by: text(l.by, 80) })),
            playlists: (Array.isArray(s.playlists) ? s.playlists : []).filter((p) => p && typeof p.id === "string" && Array.isArray(p.items)).map((p) => ({ id: p.id, name: text(p.name, 40) || "Playlist", items: p.items.filter((x) => typeof x === "string") })),
            cur: typeof s.cur === "string" ? s.cur : GAME,
            ctx: typeof s.ctx === "string" ? s.ctx : ALL,
            shuffle: s.shuffle === true,
            repeat: REPEATS.includes(s.repeat) ? s.repeat : "all",
            volume: Number.isFinite(s.volume) ? Math.min(1, Math.max(0, s.volume)) : 1,
            ytPos: s.ytPos && Number.isFinite(s.ytPos.x) && Number.isFinite(s.ytPos.y) ? { x: s.ytPos.x, y: s.ytPos.y } : null,
        };
    }

    const state = load();

    function save() {
        try {
            localStorage.setItem(STORE, JSON.stringify(state));
        } catch (e) {}
    }

    const library = () => window.__nswsVideoAudio?.library ?? null;

    // id -> { id, name, by, duration, kind: game | preset | file | yt | ytlist }, in the order All songs lists them.
    let songs = new Map([[GAME, { id: GAME, name: "PolyTrack theme", by: "The game's own music, on a loop", kind: "game" }]]);

    async function refresh() {
        const list = [songs.get(GAME)];
        const lib = library();
        if (lib) {
            for (const s of lib.presets()) list.push({ id: s.id, name: s.name, by: s.by, duration: s.duration, kind: "preset" });
            try {
                for (const s of await lib.list()) list.push({ id: s.id, name: s.name, by: "Your file", duration: s.duration, kind: "file" });
            } catch (e) {}
        }
        for (const l of state.links) list.push({ id: l.id, name: l.name, by: l.by || "YouTube", kind: l.id.startsWith("ytl:") ? "ytlist" : "yt" });
        songs = new Map(list.map((s) => [s.id, s]));
    }

    function playlist(id) {
        return state.playlists.find((p) => p.id === id) ?? null;
    }

    function listOf(ctx) {
        const pl = ctx === ALL ? null : playlist(ctx);
        return pl ? pl.items.filter((id) => songs.has(id)) : [...songs.keys()];
    }

    // ---------- playing ----------

    let enabled = false; // the menu's Music switch, once the game has loaded
    let paused = false;
    let active = null; // "file" | "yt"; null while the stock theme is the song
    let token = 0;
    let fails = 0;
    let level = 0, master = 0;
    let game = null;
    let order = null;

    const wanted = () => enabled && !paused;

    const audioEl = new Audio();
    audioEl.preload = "auto";
    let revoke = null;
    let gain = null, routed = false, lastGain = -1;

    // Through the game's own master volume, which also goes quiet while the tab is hidden.
    function route() {
        if (routed || !game?.context || !game.destinationMaster) return;
        routed = true;
        try {
            const src = game.context.createMediaElementSource(audioEl);
            gain = game.context.createGain();
            gain.gain.value = 0;
            src.connect(gain);
            gain.connect(game.destinationMaster);
            audioEl.volume = 1;
        } catch (e) {
            gain = null;
        }
    }

    function setLevels() {
        if (active === "file") {
            route();
            const want = SONG_GAIN * level * (gain ? 1 : master);
            if (want === lastGain) return;
            lastGain = want;
            if (gain) gain.gain.setTargetAtTime(want, 0, .1);
            else audioEl.volume = Math.min(1, want);
        } else if (active === "yt") yt.volume(YT_GAIN * level * master);
    }

    // force: ask again even when nothing changed (the browser may have refused the first time).
    function apply(force) {
        const want = wanted();
        if (active === "file") {
            if (want && audioEl.paused && audioEl.src) audioEl.play().catch(() => {});
            else if (!want && !audioEl.paused) audioEl.pause();
        } else audioEl.pause();
        yt.apply(active === "yt" && want, force);
    }

    // The song after (dir 1) or before (-1) the current one. The stock theme loops by itself, so it is never
    // stepped onto: it only plays when picked.
    function queue() {
        const ids = listOf(state.ctx).filter((id) => id !== GAME);
        if (!state.shuffle) return ids;
        if (!order || order.length !== ids.length || !ids.every((id) => order.includes(id))) {
            order = ids.slice();
            for (let i = order.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [order[i], order[j]] = [order[j], order[i]];
            }
            const at = order.indexOf(state.cur);
            if (at > 0) order.unshift(order.splice(at, 1)[0]);
        }
        return order;
    }

    function step(dir, auto) {
        if (auto && state.repeat === "one") return start(state.cur);
        let q = queue();
        if (!q.length) return;
        const at = q.indexOf(state.cur);
        let next = at < 0 ? (dir > 0 ? 0 : q.length - 1) : at + dir;
        if (next >= q.length) {
            if (auto && state.repeat === "off") {
                paused = true;
                apply();
                paint();
                return;
            }
            if (state.shuffle) {
                order = null;
                q = queue();
            }
            next = 0;
        }
        if (next < 0) next = q.length - 1;
        start(q[next]);
    }

    function userStep(dir) {
        if (active === "yt" && yt.stepInside(dir)) return;
        if (dir < 0 && position()[0] > RESTART_AFTER_S) return seek(0);
        fails = 0;
        step(dir, false);
    }

    function failed(song, why) {
        if (++fails <= queue().length) step(1, false);
        else {
            paused = true;
            apply();
            paint();
        }
        toast(why || "Couldn't play " + song.name);
    }

    async function start(id, quiet) {
        const song = songs.get(id);
        if (!song) return;
        const my = ++token;
        state.cur = id;
        save();
        audioEl.pause();
        if (song.kind !== "yt" && song.kind !== "ytlist") yt.stop();
        active = song.kind === "game" ? null : song.kind === "yt" || song.kind === "ytlist" ? "yt" : "file";
        lastGain = -1;
        if (!quiet) {
            paused = false;
            toast("♪ " + song.name + (song.kind === "preset" && song.by ? " · " + song.by : ""));
        }
        describe(song);
        paint();
        if (active === "yt") return yt.play(song, my);
        if (active !== "file") return;
        try {
            const src = await library()?.source(id);
            if (my !== token) return src?.revoke();
            if (!src) throw new Error("gone");
            revoke?.();
            revoke = src.revoke;
            audioEl.src = src.url;
            setLevels();
            apply();
        } catch (e) {
            if (my === token) failed(song);
        }
    }

    audioEl.addEventListener("ended", () => active === "file" && step(1, true));
    audioEl.addEventListener("playing", () => fails = 0);
    audioEl.addEventListener("error", () => {
        const song = songs.get(state.cur);
        if (active === "file" && audioEl.src && song) failed(song);
    });

    function toggle() {
        paused = !paused;
        apply();
        paint();
    }

    function position() {
        if (active === "file") return [audioEl.currentTime || 0, audioEl.duration];
        if (active === "yt") return yt.position();
        return [0, NaN];
    }

    function seek(t) {
        if (active === "file") audioEl.currentTime = t;
        else if (active === "yt") yt.seek(t);
    }

    // Called every frame by the game's music update. True keeps the stock theme silent.
    function frame(audio, on, volume, masterVolume) {
        game = audio;
        level = volume * state.volume;
        master = masterVolume;
        if (on !== enabled) {
            enabled = on;
            apply();
        }
        if (active) setLevels();
        return active != null || paused;
    }

    // Browsers hold sound back until the first click or key; whatever was asked for before starts then.
    {
        const types = ["pointerdown", "keydown", "touchend"];
        const go = () => {
            types.forEach((t) => window.removeEventListener(t, go, true));
            apply(true);
        };
        types.forEach((t) => window.addEventListener(t, go, true));
    }

    function describe(song) {
        if (!navigator.mediaSession || typeof MediaMetadata !== "function") return;
        try {
            navigator.mediaSession.metadata = new MediaMetadata({ title: song.name, artist: song.kind === "preset" ? song.by || "" : "", album: "Not So Weekly Shorts" });
        } catch (e) {}
    }

    if (navigator.mediaSession) {
        const on = (name, fn) => {
            try {
                navigator.mediaSession.setActionHandler(name, fn);
            } catch (e) {}
        };
        on("nexttrack", () => userStep(1));
        on("previoustrack", () => userStep(-1));
        on("play", () => paused && toggle());
        on("pause", () => paused || toggle());
    }

    // ---------- YouTube ----------

    const yt = (() => {
        let api = null, player = null, ready = false, box = null, view = null, title = null;
        let song = null, want = false, lastVolume = -1, inList = false;

        function loadApi() {
            return api ??= new Promise((ok, fail) => {
                if (window.YT?.Player) return ok();
                const before = window.onYouTubeIframeAPIReady;
                window.onYouTubeIframeAPIReady = () => {
                    before?.();
                    ok();
                };
                const s = el("script");
                s.src = "https://www.youtube.com/iframe_api";
                s.onerror = () => {
                    api = null;
                    s.remove();
                    fail(new Error("YouTube didn't load"));
                };
                document.head.appendChild(s);
            });
        }

        function place() {
            const w = box.offsetWidth || YT_MIN.w, h = box.offsetHeight || YT_MIN.h + 22;
            const p = state.ytPos ?? { x: innerWidth - w - 16, y: Math.round(innerHeight * .28) };
            box.style.left = Math.max(0, Math.min(innerWidth - w, p.x)) + "px";
            box.style.top = Math.max(0, Math.min(innerHeight - h, p.y)) + "px";
        }

        function mount() {
            if (box) return;
            addStyle();
            box = el("div");
            box.id = "nsws-music-yt";
            const grip = el("div", "grip");
            title = el("span", null, "YouTube");
            grip.append(title, el("i", null, "drag to move"));
            view = el("div", "view");
            view.appendChild(el("div"));
            box.append(grip, view);
            document.body.appendChild(box);
            let from = null;
            grip.addEventListener("pointerdown", (e) => {
                from = { x: e.clientX - box.offsetLeft, y: e.clientY - box.offsetTop };
                grip.setPointerCapture(e.pointerId);
                box.classList.add("drag");
            });
            grip.addEventListener("pointermove", (e) => {
                if (!from) return;
                state.ytPos = { x: e.clientX - from.x, y: e.clientY - from.y };
                place();
            });
            const drop = () => {
                if (!from) return;
                from = null;
                box.classList.remove("drag");
                save();
            };
            grip.addEventListener("pointerup", drop);
            grip.addEventListener("pointercancel", drop);
            window.addEventListener("resize", () => box.classList.contains("show") && place());
            // A click on the video moves the keyboard into YouTube's frame; the game needs it back to drive.
            window.addEventListener("blur", () => setTimeout(() => {
                if (document.activeElement?.tagName !== "IFRAME" || !box.contains(document.activeElement)) return;
                document.activeElement.blur();
                window.focus();
            }, 0));
        }

        function show(on) {
            if (!box) return;
            box.classList.toggle("show", on);
            if (on) place();
        }

        function cue() {
            const id = song.id.slice(song.id.indexOf(":") + 1);
            inList = song.kind === "ytlist";
            lastVolume = -1;
            setLevels();
            if (inList) player[want ? "loadPlaylist" : "cuePlaylist"]({ list: id, listType: "playlist", index: 0 });
            else player[want ? "loadVideoById" : "cueVideoById"](id);
        }

        function lastOfList() {
            const list = inList ? player.getPlaylist?.() : null;
            return !list?.length || player.getPlaylistIndex() >= list.length - 1;
        }

        function onState(e) {
            if (active !== "yt") return;
            if (e.data === 1) {
                fails = 0;
                const name = player.getVideoData?.()?.title;
                title.textContent = name || "YouTube";
                if (!enabled) return player.pauseVideo();
                // Played or paused with YouTube's own button.
                if (paused) {
                    paused = false;
                    want = true;
                }
                paint();
            } else if (e.data === 2) {
                if (enabled && !paused && want) {
                    paused = true;
                    want = false;
                    paint();
                }
            } else if (e.data === 0 && lastOfList()) step(1, true);
        }

        function onError() {
            if (active !== "yt") return;
            if (inList && !lastOfList()) return player.nextVideo();
            failed(song, song.name + " can't be played outside YouTube");
        }

        return {
            async play(s, my) {
                song = s;
                want = wanted();
                mount();
                title.textContent = s.name;
                try {
                    await loadApi();
                } catch (e) {
                    if (my === token) failed(s, "Couldn't reach YouTube");
                    return;
                }
                if (my !== token) return;
                show(true);
                if (ready) return cue();
                player ??= new window.YT.Player(view.firstChild, {
                    width: "100%",
                    height: "100%",
                    host: "https://www.youtube-nocookie.com",
                    playerVars: { playsinline: 1, rel: 0, origin: location.origin },
                    events: {
                        onReady: () => {
                            ready = true;
                            if (active === "yt") cue();
                        },
                        onStateChange: onState,
                        onError,
                    },
                });
            },
            apply(on, force) {
                if (on === want && !(force && on)) return;
                want = on;
                if (!ready || active !== "yt") return;
                if (on) player.playVideo();
                else player.pauseVideo();
            },
            stop() {
                want = false;
                if (ready) player.stopVideo();
                show(false);
            },
            volume(v) {
                const n = Math.round(100 * Math.min(1, Math.max(0, v)));
                if (!ready || n === lastVolume) return;
                lastVolume = n;
                player.setVolume(n);
            },
            position() {
                return ready ? [player.getCurrentTime?.() || 0, player.getDuration?.() || NaN] : [0, NaN];
            },
            seek(t) {
                if (ready) player.seekTo(t, true);
            },
            // Next and previous move inside a YouTube playlist until it runs out.
            stepInside(dir) {
                if (!ready || !inList) return false;
                const list = player.getPlaylist?.();
                const at = player.getPlaylistIndex?.() ?? 0;
                if (!list?.length || (dir > 0 ? at >= list.length - 1 : at <= 0)) return false;
                if (dir > 0) player.nextVideo();
                else player.previousVideo();
                return true;
            },
            nowTitle: () => (active === "yt" && ready && player.getVideoData?.()?.title) || null,
        };
    })();

    // A video link is one song. A playlist link is one entry that plays the whole playlist.
    function parseLink(text) {
        let u;
        try {
            u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : "https://" + text.trim());
        } catch (e) {
            return null;
        }
        const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
        if (!["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) return null;
        const list = u.searchParams.get("list");
        let video = host === "youtu.be" ? u.pathname.slice(1).split("/")[0] : u.searchParams.get("v") || /^\/(?:shorts|embed|live)\/([^/?]+)/.exec(u.pathname)?.[1];
        if (video && !/^[\w-]{11}$/.test(video)) video = null;
        if (video) return { id: "yt:" + video, url: "https://www.youtube.com/watch?v=" + video };
        if (list && /^[\w-]{10,64}$/.test(list)) return { id: "ytl:" + list, url: "https://www.youtube.com/playlist?list=" + list };
        return null;
    }

    async function addLink(text) {
        const link = parseLink(text);
        if (!link) throw new Error("That isn't a YouTube video or playlist link.");
        if (songs.has(link.id)) return link.id;
        let name = link.id.startsWith("ytl:") ? "YouTube playlist" : "YouTube video", by = "";
        let res = null;
        try {
            res = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(link.url));
        } catch (e) {}
        if (res?.status === 401 || res?.status === 403) throw new Error("That video doesn't allow playing outside YouTube.");
        if (res?.status === 404 || res?.status === 400) throw new Error("YouTube has no video or public playlist at that link.");
        if (res?.ok) {
            try {
                const info = await res.json();
                if (typeof info.title === "string" && info.title) name = info.title.slice(0, 120);
                if (typeof info.author_name === "string") by = info.author_name.slice(0, 80);
            } catch (e) {}
        }
        state.links.push({ id: link.id, name, by });
        save();
        await refresh();
        return link.id;
    }

    async function removeSong(id) {
        const song = songs.get(id);
        if (!song || (song.kind !== "file" && song.kind !== "yt" && song.kind !== "ytlist")) return;
        if (song.kind === "file") await library()?.remove(id);
        else state.links = state.links.filter((l) => l.id !== id);
        for (const p of state.playlists) p.items = p.items.filter((x) => x !== id);
        const wasCurrent = state.cur === id;
        save();
        await refresh();
        if (wasCurrent) {
            if (queue().length) step(1, false);
            else start(GAME, true);
        }
    }

    // ---------- small things on screen ----------

    function addStyle() {
        if (document.getElementById("nsws-music-style")) return;
        const style = el("style");
        style.id = "nsws-music-style";
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    let toastEl = null, toastTimer = 0;
    function toast(text) {
        addStyle();
        if (!toastEl) {
            toastEl = el("div");
            toastEl.id = "nsws-music-toast";
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = text;
        toastEl.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove("show"), TOAST_MS);
    }

    const keyOf = (k) => {
        try {
            return localStorage.getItem(k.store) || k.code;
        } catch (e) {
            return k.code;
        }
    };

    function typing() {
        let a = document.activeElement;
        while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
        if (!a) return false;
        if (a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable) return true;
        return a.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "color", "file"].includes(a.type);
    }

    window.addEventListener("keydown", (e) => {
        if (e.repeat || !enabled || window.__nswsKeyBindCapturing || typing()) return;
        const matches = window.__nswsKeyBindings?.matches;
        if (!matches) return;
        const hit = KEYS.find((k) => matches(e, keyOf(k)));
        if (!hit) return;
        if (hit.id === "toggle") {
            toggle();
            toast(paused ? "Music paused" : "♪ " + (songs.get(state.cur)?.name ?? "Music"));
        } else userStep(hit.id === "next" ? 1 : -1);
    });

    // ---------- the Music window ----------

    let overlay = null, paint = () => {};

    function onKey(e) {
        if (e.key !== "Escape" && e.code !== "Escape") return;
        if (window.__nswsKeyBindCapturing) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
    }

    function close() {
        if (!overlay) return;
        clearInterval(overlay.timer);
        overlay.remove();
        overlay = null;
        paint = () => {};
        window.removeEventListener("keydown", onKey, true);
    }

    function open() {
        if (overlay) return;
        addStyle();
        overlay = el("div");
        overlay.id = "nsws-music";
        const view = overlay;
        let shown = state.ctx === ALL || playlist(state.ctx) ? state.ctx : ALL;
        let form = null; // { kind: "link" | "new" | "rename", then }

        const box = el("div", "box");
        const top = el("div", "top");
        top.append(el("h1", null, "Music"), button("✕", close));
        const side = el("div", "side");
        const main = el("div", "main");
        const head = el("div", "head");
        const formRow = el("div", "form");
        const input = el("input");
        input.type = "text";
        const hint = el("p");
        const rows = el("div", "rows");
        const note = el("p", "note", "Files you add stay in this browser and are never uploaded. YouTube songs play in YouTube's own small player, which has to stay on screen.");
        const filePick = el("input");
        filePick.type = "file";
        filePick.accept = "audio/*";
        filePick.multiple = true;
        filePick.style.display = "none";
        main.append(head, formRow, rows, note, filePick);
        const mid = el("div", "mid");
        mid.append(side, main);

        const now = el("div", "now");
        const nowName = el("b"), nowBy = el("i");
        now.append(nowName, nowBy);
        const playBtn = button("Play", toggle);
        const ctl = el("div", "ctl");
        ctl.append(button("Previous", () => userStep(-1)), playBtn, button("Next", () => userStep(1)));
        const shuffleBtn = button("Shuffle", () => {
            state.shuffle = !state.shuffle;
            order = null;
            save();
            paint();
        });
        const repeatBtn = button("", () => {
            state.repeat = REPEATS[(REPEATS.indexOf(state.repeat) + 1) % REPEATS.length];
            save();
            paint();
        });
        const vol = el("label", "vol", "Volume");
        const volRange = el("input");
        volRange.type = "range";
        volRange.min = "0";
        volRange.max = "1";
        volRange.step = "0.01";
        volRange.value = String(state.volume);
        volRange.addEventListener("input", () => {
            state.volume = parseFloat(volRange.value);
            save();
        });
        vol.appendChild(volRange);
        const seekRow = el("div", "seek");
        const at = el("span"), total = el("span");
        const seekRange = el("input");
        seekRange.type = "range";
        seekRange.min = "0";
        seekRange.step = "any";
        let dragging = false;
        seekRange.addEventListener("input", () => dragging = true);
        seekRange.addEventListener("change", () => {
            dragging = false;
            seek(parseFloat(seekRange.value));
        });
        seekRow.append(at, seekRange, total);
        const bar = el("div", "bar");
        bar.append(now, ctl, shuffleBtn, repeatBtn, vol, seekRow);

        const keys = el("div", "keys");
        keys.appendChild(el("span", null, "Keys"));
        for (const k of KEYS) {
            const label = el("label", null, k.label);
            const b = el("button", "button");
            b.type = "button";
            if (window.__nswsKeyBindings?.bind) {
                window.__nswsKeyBindings.bind(b, () => keyOf(k), (binding) => {
                    try {
                        localStorage.setItem(k.store, binding);
                    } catch (e) {}
                });
            } else b.textContent = keyOf(k);
            label.appendChild(b);
            keys.appendChild(label);
        }

        box.append(top, mid, bar, keys);
        overlay.appendChild(box);

        function showForm(kind, placeholder, text, value, then) {
            form = { kind, then };
            input.placeholder = placeholder;
            input.value = value || "";
            hint.className = "";
            hint.textContent = text;
            formRow.classList.add("show");
            input.focus();
        }

        function hideForm() {
            form = null;
            formRow.classList.remove("show");
        }

        async function submit() {
            if (!form || !input.value.trim()) return;
            const mine = form;
            hint.className = "";
            try {
                await mine.then(input.value.trim());
                if (form === mine) hideForm();
                paintAll();
            } catch (e) {
                if (form !== mine) return;
                hint.className = "bad";
                hint.textContent = e.message || "That didn't work.";
            }
        }

        const okBtn = button("Ok", submit);
        formRow.append(input, okBtn, button("Cancel", hideForm), hint);
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") submit();
        });

        function newPlaylist(firstSong) {
            showForm("new", "Playlist name", firstSong ? "A new playlist with this song in it." : "", "", (name) => {
                const pl = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.slice(0, 40), items: firstSong ? [firstSong] : [] };
                state.playlists.push(pl);
                save();
                if (!firstSong) shown = pl.id;
            });
        }

        filePick.addEventListener("change", async () => {
            const files = [...filePick.files];
            filePick.value = "";
            const lib = library();
            if (!lib || !files.length) return;
            let bad = 0;
            formRow.classList.remove("show");
            head.querySelector("h2").textContent = "Adding " + files.length + (files.length === 1 ? " file..." : " files...");
            for (const f of files) {
                try {
                    const song = await lib.add(f);
                    const pl = playlist(shown);
                    if (pl && !pl.items.includes(song.id)) pl.items.push(song.id);
                } catch (e) {
                    bad++;
                }
            }
            save();
            await refresh();
            if (overlay !== view) return;
            paintAll();
            if (bad) toast(bad === 1 ? "1 file isn't music this browser can play" : bad + " files aren't music this browser can play");
        });

        function paintSide() {
            side.textContent = "";
            const item = (id, name) => {
                const b = button(name, () => {
                    shown = id;
                    hideForm();
                    paintAll();
                }, shown === id ? "on" : "");
                b.title = name;
                side.appendChild(b);
            };
            item(ALL, "All songs");
            side.appendChild(el("p", null, "Playlists"));
            for (const p of state.playlists) item(p.id, p.name);
            side.appendChild(button("New playlist", () => newPlaylist(null)));
        }

        function paintHead() {
            head.textContent = "";
            const pl = playlist(shown);
            const ids = listOf(shown);
            const title = el("h2", null, pl ? pl.name : "All songs");
            head.appendChild(title);
            if (ids.length > 1 || (ids.length === 1 && ids[0] !== GAME)) {
                head.appendChild(button("Play", () => {
                    state.ctx = shown;
                    order = null;
                    fails = 0;
                    const q = queue();
                    if (q.length) start(q[0]);
                }));
            }
            head.appendChild(button("Add files", () => filePick.click()));
            head.appendChild(button("Add YouTube link", () => showForm("link", "https://www.youtube.com/watch?v=...", "A video link adds one song. A playlist link (youtube.com/playlist?list=...) adds the whole playlist as one entry.", "", async (text) => {
                const id = await addLink(text);
                const target = playlist(shown);
                if (target && !target.items.includes(id)) {
                    target.items.push(id);
                    save();
                }
            })));
            if (pl) {
                head.appendChild(button("Rename", () => showForm("rename", "Playlist name", "", pl.name, (name) => {
                    pl.name = name.slice(0, 40);
                    save();
                })));
                head.appendChild(confirmButton("Delete", () => {
                    state.playlists = state.playlists.filter((p) => p !== pl);
                    if (state.ctx === pl.id) state.ctx = ALL;
                    order = null;
                    shown = ALL;
                    save();
                    paintAll();
                }));
            }
        }

        // A second click within a few seconds does it.
        function confirmButton(text, act) {
            let armed = 0;
            const b = button(text, () => {
                if (Date.now() < armed) return act();
                armed = Date.now() + 3000;
                b.textContent = "Sure?";
                setTimeout(() => b.isConnected && (b.textContent = text), 3000);
            });
            return b;
        }

        function paintRows() {
            rows.textContent = "";
            const pl = playlist(shown);
            const ids = listOf(shown);
            if (!ids.length) {
                rows.appendChild(el("div", "empty", "Nothing in this playlist yet. Add songs from All songs, or add files or a YouTube link here."));
                return;
            }
            for (const id of ids) {
                const song = songs.get(id);
                const row = el("div", "row" + (state.cur === id && state.ctx === shown ? " cur" : ""));
                row.dataset.id = id;
                const play = el("button", "song");
                play.type = "button";
                play.append(el("b", null, song.name), el("i", null, song.by || ""));
                play.addEventListener("click", () => {
                    state.ctx = shown;
                    order = null;
                    fails = 0;
                    start(id);
                });
                row.appendChild(play);
                row.appendChild(el("span", null, song.kind === "ytlist" ? "playlist" : song.kind === "yt" ? "YouTube" : song.kind === "game" ? "loops" : clock(song.duration)));
                if (song.kind !== "game") {
                    if (pl) {
                        row.appendChild(button("Remove", () => {
                            pl.items = pl.items.filter((x) => x !== id);
                            order = null;
                            save();
                            paintAll();
                        }));
                    } else {
                        const pick = el("select");
                        pick.title = "Add to a playlist";
                        pick.append(new Option("Add to...", ""), ...state.playlists.map((p) => new Option(p.name, p.id)), new Option("New playlist", "+"));
                        pick.addEventListener("change", () => {
                            const target = playlist(pick.value);
                            if (pick.value === "+") newPlaylist(id);
                            else if (target && !target.items.includes(id)) {
                                target.items.push(id);
                                save();
                                toast("Added to " + target.name);
                            } else if (target) toast("Already in " + target.name);
                            pick.value = "";
                        });
                        row.appendChild(pick);
                        if (song.kind !== "preset") row.appendChild(confirmButton("Delete", () => removeSong(id).then(() => overlay === view && paintAll())));
                    }
                }
                rows.appendChild(row);
            }
        }

        function paintBar() {
            const song = songs.get(state.cur) ?? songs.get(GAME);
            const inner = song.kind === "ytlist" ? yt.nowTitle() : null;
            nowName.textContent = inner || song.name;
            nowBy.textContent = inner ? song.name : song.kind === "game" ? "PolyTrack" : song.by || "";
            playBtn.textContent = paused ? "Play" : "Pause";
            playBtn.classList.toggle("on", !paused);
            shuffleBtn.classList.toggle("on", state.shuffle);
            repeatBtn.textContent = "Repeat: " + { off: "Off", all: "All", one: "One" }[state.repeat];
            repeatBtn.classList.toggle("on", state.repeat !== "off");
            nowBy.title = enabled ? "" : "Music is switched off on the main menu";
            if (!enabled) nowBy.textContent = "Music is off (the note button on the main menu)";
            for (const row of rows.children) row.classList?.toggle("cur", row.dataset.id === state.cur && state.ctx === shown);
            paintSeek();
        }

        function paintSeek() {
            const [t, d] = position();
            const known = Number.isFinite(d) && d > 0;
            seekRange.disabled = !known;
            seekRange.max = known ? String(d) : "1";
            if (!dragging) seekRange.value = known ? String(t) : "0";
            at.textContent = known ? clock(t) : "";
            total.textContent = known ? clock(d) : "";
        }

        function paintAll() {
            if (overlay !== view) return;
            if (shown !== ALL && !playlist(shown)) shown = ALL;
            paintSide();
            paintHead();
            paintRows();
            paintBar();
        }

        paint = paintBar;
        overlay.timer = setInterval(paintBar, 500);
        overlay.addEventListener("pointerdown", (e) => {
            if (e.target === overlay) close();
        });
        for (const type of ["keydown", "keyup", "keypress"]) overlay.addEventListener(type, (e) => e.stopPropagation());
        document.body.appendChild(overlay);
        window.addEventListener("keydown", onKey, true);
        paintAll();
        refresh().then(paintAll);
    }

    function mountButton(b) {
        b.innerHTML = '<img src="images/play.svg"> ';
        b.append("Music");
        b.title = "Pick songs, make playlists, add your own music";
    }

    refresh().then(() => {
        if (state.ctx !== ALL && !playlist(state.ctx)) state.ctx = ALL;
        if (state.cur !== GAME && songs.has(state.cur)) start(state.cur, true);
        else state.cur = GAME;
    });

    window.__nswsMusic = { open, mountButton, frame, paused: () => paused, keys: () => KEYS.map(keyOf) };
})();

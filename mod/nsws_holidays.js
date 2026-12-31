// The holidays, December 2026: menu colours and lights, the Holidays panel, a Santa hat for your car, bells on the menu buttons,
// and the New Year countdown. Snow itself is mod/nsws_snow.js. It all turns itself off when the season ends.
(function () {
    "use strict";
    const FROM = Date.UTC(2026, 11, 1);
    const UNTIL = Date.UTC(2027, 0, 5);
    const SONG = "2Ax_EIb1zks";
    const SONG_NAME = "TheFatRat - Xenogenesis";
    const NAME_MS = 7000; // how long the song's name shows
    const SONG_MARK = 61; // the second of the song that lands on midnight
    const YEAR = 2027;
    const KEY = "nsws_holidays";
    const CARD_MS = 24 * 3600e3 * 40;
    const CHIP_MS = 10 * 60e3; // from here the countdown shows in races too
    const PARTY_MS = 75e3; // fireworks after midnight

    // Local testing only: ?newyear=90 puts midnight 90 seconds after the page loads.
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    const testIn = local ? parseFloat(new URLSearchParams(location.search).get("newyear")) : NaN;
    const MIDNIGHT = Number.isFinite(testIn) ? Date.now() + testIn * 1000 : Date.UTC(YEAR, 0, 1);

    const DEFAULTS = { all: true, drive: true, snow: "auto", detail: "auto", flakes: true, ui: true, hat: true, theme: true, music: true, count: true, song: true };
    let state = { ...DEFAULTS };
    try {
        state = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
    } catch (e) {}
    const save = () => {
        try {
            localStorage.setItem(KEY, JSON.stringify(state));
        } catch (e) {}
    };

    // ---------- the right time ----------

    // Player clocks can be minutes off, and the song has to land on the second. The site's own answers carry the server's
    // time, in whole seconds: each one says "the true time is within this second", and a few of them together narrow it to
    // about a tenth. A clock that already agrees with all of them is left alone.
    let offset = 0;
    const now = () => Date.now() + offset;
    let checkedAt = -1e12;
    async function checkClock() {
        checkedAt = performance.now();
        let lo = -Infinity, hi = Infinity;
        for (let i = 0; i < 9; i++) {
            const sent = Date.now();
            let date;
            try {
                const res = await fetch("manifest.json?clock=" + sent, { method: "HEAD", cache: "no-store" });
                date = Date.parse(res.headers.get("Date"));
            } catch (e) {
                return;
            }
            const got = Date.now();
            if (Number.isFinite(date) && got - sent < 1500) {
                const a = Math.max(lo, date - got), b = Math.min(hi, date + 1000 - sent);
                if (a <= b) [lo, hi] = [a, b];
            }
            // spread over the second, so each answer cuts at another place
            await new Promise((r) => setTimeout(r, 137 + 111 * (i % 3)));
        }
        if (Number.isFinite(lo) && Number.isFinite(hi)) offset = lo <= 0 && hi >= 0 ? 0 : (lo + hi) / 2;
    }

    const inSeason = () => now() >= FROM && now() < UNTIL;
    // `all` is the main menu's switch: off leaves nothing of the holidays, whatever the panel says.
    const dressed = () => state.all && inSeason();
    const left = () => MIDNIGHT - now();

    // ---------- small helpers ----------

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }
    const pad = (n) => String(n).padStart(2, "0");
    function clockText(ms) {
        const s = Math.max(0, Math.ceil(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
        if (d) return d + (d === 1 ? " day " : " days ") + pad(h) + ":" + pad(m) + ":" + pad(s % 60);
        return h ? h + ":" + pad(m) + ":" + pad(s % 60) : m + ":" + pad(s % 60);
    }
    // Several observers watch the whole page, so text is only written when it changes.
    const setText = (node, text) => node.textContent !== text && (node.textContent = text);
    const setClass = (node, name, on) => node.classList.contains(name) !== on && node.classList.toggle(name, on);

    const RED = "#d8323c", GOLD = "#f0b232";
    const CSS = `
:root.nsws-holidays{--surface-color:#1d4a3c;--surface-secondary-color:#173a30;--surface-tertiary-color:#102a23;--surface-transparent-color:rgba(29,74,60,.5);--button-color:#0e2b23;--button-hover-color:#9c2831;--button-active-color:#0a1f19;}
.menu-ui>.logo{position:relative;}
.nsws-hol-hat{position:absolute;pointer-events:none;display:none;}
.nsws-hol-lights{position:absolute;left:0;top:0;width:100%;height:46px;overflow:hidden;pointer-events:none;display:none;}
.nsws-holidays .nsws-hol-hat,.nsws-holidays .nsws-hol-lights{display:block;}
body:has(.track-info-ui,.game-ui,.settings-menu-ui,.customization-ui,.track-selection-ui:not(.hidden)) :is(.nsws-hol-hat,.nsws-hol-lights,.nsws-hol-card,.nsws-hol-switch){display:none;}
.logo.hidden~.nsws-hol-hat{display:none;}
.nsws-hol-lights>svg{position:absolute;left:0;top:0;height:46px;}
.nsws-hol-lights g{animation:nsws-hol-blink 2.4s ease-in-out infinite;}
.nsws-hol-lights g:nth-of-type(2){animation-delay:-.6s;}
.nsws-hol-lights g:nth-of-type(3){animation-delay:-1.2s;}
.nsws-hol-lights g:nth-of-type(4){animation-delay:-1.8s;}
@keyframes nsws-hol-blink{0%,100%{opacity:1;}50%{opacity:.38;}}
@media (prefers-reduced-motion:reduce){.nsws-hol-lights g{animation:none;}}
.button.nsws-hol-card{position:absolute;left:calc(20px + var(--safe-area-horizontal,0px));top:108px;margin:0;padding:8px 26px 9px 16px;text-align:left;pointer-events:auto;box-shadow:inset 0 -3px ${GOLD};}
.button.nsws-hol-switch{position:absolute;left:calc(20px + var(--safe-area-horizontal,0px));top:54px;margin:0;padding:8px 22px 9px 16px;font-size:21px;white-space:nowrap;pointer-events:auto;box-shadow:inset 0 -3px ${RED};}
.button.nsws-hol-switch.off{box-shadow:inset 0 -3px rgba(255,255,255,.35);}
@media (max-width:760px) and (orientation:portrait){.button.nsws-hol-switch{left:50%;top:350px;font-size:38px;padding:14px 34px 16px 28px;margin-left:-215px;}}
.nsws-hol-switch>img{height:1em;margin-right:9px;vertical-align:-.12em;}
.nsws-hol-card>small{display:block;font-size:15px;opacity:.75;}
.nsws-hol-card>span{display:block;font-size:26px;line-height:1.15;font-variant-numeric:tabular-nums;white-space:nowrap;}
#nsws-hol-count{position:fixed;left:50%;top:8px;z-index:9990;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;pointer-events:none;color:#fff;text-align:center;font-style:italic;text-shadow:0 2px 0 #112052,0 0 6px rgba(0,0,0,.7);}
#nsws-hol-count.show{display:flex;}
#nsws-hol-count>small{font-size:16px;}
#nsws-hol-count>b{font-weight:normal;font-size:26px;line-height:1.05;font-variant-numeric:tabular-nums;}
#nsws-hol-count.minute>b{font-size:58px;}
#nsws-hol-count.ten>b{font-size:112px;color:${GOLD};}
#nsws-hol-count.done>b{font-size:min(84px,9vw);color:${GOLD};}
#nsws-hol-count.done>small{font-size:22px;}
#nsws-hol-count.pop>b{animation:nsws-hol-pop .9s ease-out;}
@keyframes nsws-hol-pop{0%{transform:scale(1.35);opacity:.4;}18%{transform:scale(1);opacity:1;}100%{transform:scale(.94);opacity:.85;}}
#nsws-hol-song{position:fixed;left:0;top:0;z-index:9991;width:320px;height:180px;transform-origin:0 0;opacity:0;pointer-events:none;}
#nsws-hol-playing{position:fixed;left:50%;bottom:calc(86px * max(.6,var(--ui-scale-factor,1)));z-index:9992;transform:translateX(-50%);max-width:min(560px,90vw);padding:6px 16px;font-size:20px;color:#fff;background:rgba(17,32,82,.9);border-bottom:3px solid #7272c2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;opacity:0;transition:opacity .3s ease;}
#nsws-hol-playing.show{opacity:1;}
#nsws-hol-song iframe{display:block;width:100%;height:100%;border:0;}
#nsws-hol{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);}
#nsws-hol *{box-sizing:border-box;}
#nsws-hol>.box{display:flex;flex-direction:column;width:min(660px,96vw);max-height:94vh;background:var(--surface-color);color:var(--text-color);border-top:4px solid ${RED};outline:none;}
#nsws-hol .top{display:flex;align-items:center;padding:10px 20px;background:var(--surface-secondary-color);}
#nsws-hol .top>h1{margin:0 auto 0 0;font-size:30px;font-weight:normal;}
#nsws-hol .button{margin:0;font-size:17px;padding:6px 14px;pointer-events:auto;}
#nsws-hol .body{overflow-y:auto;padding:6px 20px 18px;pointer-events:auto;}
#nsws-hol h2{margin:14px 0 2px;padding-bottom:3px;font-size:15px;font-weight:normal;font-style:italic;color:rgba(255,255,255,.65);border-bottom:1px solid #fff;}
#nsws-hol .line{display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:46px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.1);font-size:17px;}
#nsws-hol .line small{display:block;margin-top:2px;font-size:13px;line-height:1.3;color:rgba(255,255,255,.65);}
#nsws-hol .line>.right{flex-shrink:0;display:flex;font-size:20px;font-variant-numeric:tabular-nums;}
#nsws-hol .button.on{box-shadow:inset 0 -3px ${RED};background-color:var(--button-hover-color);}
.nsws-hol-note{margin:0;padding:0;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;background-color:rgba(10,18,20,.6);border:none;pointer-events:auto;}
.nsws-hol-note::backdrop{background-color:transparent;}
.nsws-hol-note>div{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);box-sizing:border-box;width:560px;max-width:calc(100% - 20px);max-height:calc(100% - 20px);overflow-y:auto;padding:24px 10px 10px;background-color:var(--surface-color);color:var(--text-color);text-align:center;}
.nsws-holidays .nsws-hol-note>div{padding-top:58px;}
.nsws-hol-note h2{margin:0 0 12px;font-size:42px;line-height:1.05;font-weight:normal;}
.nsws-hol-note .text{margin:0 0 10px;padding:16px 20px;background-color:var(--surface-secondary-color);text-align:left;font-size:21px;line-height:1.3;}
.nsws-hol-note p{margin:0 0 12px;}
.nsws-hol-note p:last-child{margin:0;text-align:right;opacity:.75;}
.nsws-hol-note .button{margin:0;min-width:200px;}
@media (max-height:460px){.nsws-hol-note h2{font-size:30px;margin-bottom:8px;}.nsws-hol-note .text{font-size:17px;padding:10px 14px;}.nsws-hol-note p{margin-bottom:8px;}}
@media (max-width:560px){#nsws-hol .line{flex-wrap:wrap;}#nsws-hol .top{padding:8px 12px;}}
`;

    // ---------- the menu ----------

    let menu = null, lights = null, hat = null, card = null, master = null;
    const buttons = new Set();

    const HAT_SVG = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 92"><path fill="#a81f2a" d="M22 70C28 34 50 10 78 10c18 0 30 12 32 34l-14 2c-2-8-6-12-12-12 6 10 10 22 12 36z"/><path fill="${RED}" d="M22 70C28 34 50 10 78 10c8 0 15 2 20 7-14-2-24 6-20 18 6 10 10 21 12 35z"/><circle cx="105" cy="52" r="11" fill="#fff"/><rect x="12" y="64" width="92" height="20" rx="10" fill="#fff"/><path fill="#d3deee" d="M14 78h88a10 10 0 0 1-8 6H22a10 10 0 0 1-8-6z"/></svg>`);

    function lightsSvg(w) {
        const span = 150, colors = [RED, "#35c46a", GOLD, "#4d9bff"], groups = colors.map(() => "");
        let wire = "M0 6", n = 0;
        for (let x = 0; x < w; x += span) {
            wire += `Q${x + span / 2} 34 ${x + span} 6`;
            for (const t of [0.14, 0.38, 0.62, 0.86]) {
                const px = x + span * t, py = 6 + 56 * t * (1 - t), i = n++ % 4;
                groups[i] += `<circle cx="${px}" cy="${py + 9}" r="13" fill="${colors[i]}" opacity=".22"/><path d="M${px - 3.5} ${py}h7v5h-7z" fill="#0b1f19"/><ellipse cx="${px}" cy="${py + 11}" rx="5" ry="8" fill="${colors[i]}"/><ellipse cx="${px - 1.5}" cy="${py + 8}" rx="1.4" ry="2.6" fill="#fff" opacity=".7"/>`;
            }
        }
        return `<svg width="${w}" height="46" viewBox="0 0 ${w} 46"><path d="${wire}" fill="none" stroke="#0b1f19" stroke-width="2.5"/>${groups.map((g) => `<g>${g}</g>`).join("")}</svg>`;
    }

    function drawLights() {
        // the game scales its menu to the window, so its own width counts, not the window's
        lights.innerHTML = lightsSvg(Math.max(320, menu.offsetWidth || innerWidth));
    }

    function placeHat() {
        const logo = menu?.querySelector(".logo");
        if (!hat) return;
        // a window over the menu took the logo away: the hat goes with it
        hat.style.visibility = logo?.offsetWidth ? "" : "hidden";
        if (!logo?.offsetWidth) return;
        // on the bend of the S, tilted with it
        const w = logo.offsetWidth * 0.115;
        hat.style.width = w + "px";
        hat.style.left = logo.offsetLeft + logo.offsetWidth * 0.022 + "px";
        hat.style.top = logo.offsetTop - w * 0.5 + "px";
        hat.style.transform = "rotate(-24deg)";
    }

    function dressMenu() {
        const found = document.querySelector(".menu-ui");
        if (!found || found === menu) return;
        menu = found;
        lights = el("div", "nsws-hol-lights");
        hat = el("img", "nsws-hol-hat");
        hat.src = HAT_SVG;
        hat.alt = "";
        card = el("button", "button nsws-hol-card");
        card.append(el("small"), el("span"));
        card.addEventListener("click", () => {
            window.__nswsUIClick?.();
            open();
        });
        master = el("button", "button nsws-hol-switch");
        const flake = el("img");
        flake.src = "images/snowflake.svg";
        flake.alt = "";
        master.append(flake, el("span"));
        master.addEventListener("click", () => {
            window.__nswsUIClick?.();
            setAll(!everything());
        });
        paintMaster();
        menu.append(lights, hat);
        menu.append(master, card);
        // The game takes the logo out of the menu and puts it back.
        const sized = new ResizeObserver(placeHat);
        const watchLogo = () => {
            sized.disconnect();
            const logo = menu.querySelector(".logo");
            logo && sized.observe(logo);
            placeHat();
        };
        new MutationObserver(watchLogo).observe(menu, { childList: true });
        watchLogo();
        new ResizeObserver(drawLights).observe(menu);
    }

    addEventListener("resize", () => setTimeout(placeHat, 250));

    // ---------- the panel ----------

    let view = null;
    const snowMode = () => (state.snow === "off" ? "off" : "3d");
    // The one switch for everything the holidays add while driving.
    const inRace = () => !!document.querySelector(".game-ui"),
        quiet = () => !state.all || (!state.drive && inRace());

    // The panel's own switches. The big one turns on every one of them, also those turned off there before.
    const PARTS = ["drive", "flakes", "hat", "count", "theme", "ui", "music", "song"];
    const everything = () => state.all && state.snow !== "off" && PARTS.every((k) => state[k]);

    function paintMaster() {
        if (!master) return;
        setText(master.lastChild, "Holiday effects: " + (!state.all ? "Off" : everything() ? "On" : "Some on"));
        setClass(master, "off", !state.all);
        // The Holiday Campaign goes on after the season and follows it too.
        master.style.display = inSeason() || window.__nswsCampaign?.active() ? "" : "none";
    }
    function setAll(on) {
        state.all = on;
        if (on) {
            for (const k of PARTS) state[k] = true;
            if (state.snow === "off") state.snow = "3d";
        }
        save();
        apply();
        slow();
        render();
        dispatchEvent(new Event("nsws-holidays"));
    }

    function apply() {
        const on = dressed();
        paintMaster();
        setClass(document.documentElement, "nsws-holidays", on && state.theme);
        window.NswsSnow?.set({ mode: on && state.drive ? snowMode() : "off", flakes: on && state.drive && state.flakes, detail: state.detail });
        window.NswsUiSnow?.set({ menu: on && state.ui, race: on && state.ui && state.drive, flakes: state.flakes });
    }

    function choice(title, note, options, value, set) {
        const row = el("div", "line"), left = el("div", null, title), right = el("div", "right");
        if (note) left.appendChild(el("small", null, note));
        for (const [v, label] of options) {
            const b = el("button", "button" + (v === value ? " on" : ""), label);
            b.addEventListener("click", () => {
                window.__nswsUIClick?.();
                set(v);
                save();
                apply();
                render();
            });
            right.appendChild(b);
        }
        row.append(left, right);
        return row;
    }
    const toggle = (title, note, key) => choice(title, note, [[false, "Off"], [true, "On"]], state[key], (v) => (state[key] = v));

    function render() {
        if (!view) return;
        const { body } = view, at = body.scrollTop;
        body.textContent = "";
        body.appendChild(choice("All holiday effects", "The button on the main menu does the same. Below you can turn off single things.", [[false, "Off"], [true, "On"]],
            state.all ? everything() || null : false, setAll));
        if (!state.all) return;
        body.appendChild(el("h2", null, "New Year"));
        const row = el("div", "line"), when = el("div", null, left() > 0 ? YEAR + " starts in" : "Happy New Year!");
        when.appendChild(el("small", null, "Midnight UTC, the same moment for everyone. For you: " + new Date(MIDNIGHT - offset).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })));
        const time = el("div", "right", left() > 0 ? clockText(left()) : "");
        view.time = time;
        row.append(when, time);
        body.appendChild(row);
        body.appendChild(toggle("Play the New Year song", SONG_NAME + " starts 61 seconds before midnight, so 1:01 of the song is " + YEAR + ". It needs the game's music on.", "song"));
        body.appendChild(el("h2", null, "While driving"));
        body.appendChild(toggle("Holiday effects while driving", "Off leaves races as they always were: no snow, ice, Santa hat or countdown.", "drive"));
        if (state.drive) {
            body.appendChild(choice("Snow on the track", "Builds up the longer you drive, and your tyres press it down. Water freezes over until you go through it. It never changes how the car drives.", [["off", "Off"], ["3d", "On"]], snowMode(), (v) => (state.snow = v)));
            if (snowMode() !== "off") body.appendChild(choice("Snow detail", "Lower is lighter on your device. Auto picks for you.", [["auto", "Auto"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]], state.detail, (v) => (state.detail = v)));
            body.appendChild(toggle("Falling snow", null, "flakes"));
            body.appendChild(toggle("Santa hat on your car", "Only you see it.", "hat"));
            body.appendChild(toggle("Countdown in races", "Shows at the top of the screen for the last 10 minutes.", "count"));
        }
        body.appendChild(el("h2", null, "Menu"));
        body.appendChild(toggle("Holiday menu", "Colours, lights and the hat on the logo.", "theme"));
        body.appendChild(toggle("Snow on buttons and panels", "Piles up in the menus and on the race display. Brush it off with the cursor, or press and drag along it to roll a snowball and throw it.", "ui"));
        body.appendChild(toggle("Holiday bells", "Every button you point at plays the next note of a carol, instead of the usual menu song.", "music"));
        body.scrollTop = at;
    }

    function onKey(e) {
        if (e.key !== "Escape" && e.code !== "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
    }
    function close() {
        if (!view) return;
        view.overlay.remove();
        removeEventListener("keydown", onKey, true);
        view = null;
    }
    function open() {
        if (view) return;
        const overlay = el("div"), box = el("div", "box"), top = el("div", "top"), body = el("div", "body");
        overlay.id = "nsws-hol";
        box.tabIndex = -1;
        const x = el("button", "button", "✕");
        x.addEventListener("click", () => {
            window.__nswsUIClick?.();
            close();
        });
        top.append(el("h1", null, "Holidays"), x);
        box.append(top, body);
        overlay.appendChild(box);
        overlay.addEventListener("pointerdown", (e) => e.target === overlay && close());
        for (const type of ["keydown", "keyup", "keypress"]) overlay.addEventListener(type, (e) => e.stopPropagation());
        document.body.appendChild(overlay);
        addEventListener("keydown", onKey, true);
        box.focus();
        view = { overlay, body, time: null };
        render();
    }

    // ---------- the song ----------

    // YouTube's player, started and then nudged until its own clock reads what ours says it should.
    const song = (() => {
        let box = null, note = null, said = null, player = null, ready = false, phase = "idle", level = 0, sentLevel = -1, lag = 0.12;
        let seen = -1, errors = [], fixes = 0, fixedAt = 0, playAt = 0, on = false, why = null, reloads = 0, stuckAt = 0, aliveAt = 0;
        // YouTube can load and then never play a note (a school's filter does that): then it doesn't hold the stage.
        // Around midnight it is given less time, so the drop is never silent for long.
        const wanted = () => (now() - MIDNIGHT) / 1000 + SONG_MARK;
        const alive = () => performance.now() - aliveAt < (Math.abs(wanted() - SONG_MARK) < 8 ? 1500 : 4000);
        const heard = () => navigator.userActivation?.hasBeenActive ?? true;

        function loadApi() {
            return new Promise((ok, fail) => {
                if (window.YT?.Player) return ok();
                const before = window.onYouTubeIframeAPIReady;
                window.onYouTubeIframeAPIReady = () => {
                    before?.();
                    ok();
                };
                const s = el("script");
                s.src = "https://www.youtube.com/iframe_api";
                s.onerror = fail;
                document.head.appendChild(s);
            });
        }

        function setup() {
            phase = "loading";
            box = el("div");
            box.id = "nsws-hol-song";
            box.inert = true;
            box.appendChild(el("div"));
            note = el("div");
            note.id = "nsws-hol-playing";
            note.setAttribute("role", "status");
            document.body.append(box, note);
            // A click on the video moves the keyboard into YouTube's frame; the game needs it back to drive.
            addEventListener("blur", giveBack);
            loadApi().then(() => {
                if (phase !== "loading") return;
                player = new window.YT.Player(box.firstChild, {
                    width: "100%",
                    height: "100%",
                    host: "https://www.youtube-nocookie.com",
                    videoId: SONG,
                    playerVars: { playsinline: 1, controls: 0, rel: 0, origin: location.origin },
                    events: {
                        onReady() {
                            ready = true;
                            player.mute();
                            if (phase === "loading") phase = "ready";
                        },
                        onStateChange(e) {
                            if (e.data === 0 && !(player.getCurrentTime() < player.getDuration() - 3)) stop("ended");
                        },
                        // 5 is the player tripping over itself: load it again where the song should be by now. The rest mean the video
                        // can't be shown here at all.
                        onError(e) {
                            if (e.data !== 5 || reloads >= 6) return stop("error " + e.data);
                            if (phase === "playing") return reload();
                            reloads++;
                            player.cueVideoById(SONG);
                        },
                    },
                });
            }, () => stop("blocked"));
        }
        const giveBack = () => setTimeout(() => {
            if (!box?.contains(document.activeElement)) return;
            document.activeElement.blur();
            window.focus();
        }, 0);

        function stop(reason) {
            if (phase === "over") return;
            why = reason;
            phase = "over";
            removeEventListener("blur", giveBack);
            try {
                player?.destroy();
            } catch (e) {}
            box?.remove();
            note?.remove();
            box = note = player = null;
        }

        // The video is a small picture: in the menu's bottom bar, or in the bottom corner of the dark town. It hides in a
        // race and under a panel.
        let placedAt = 0;
        function place() {
            if (performance.now() - placedAt < 200) return;
            placedAt = performance.now();
            const town = document.getElementById("nsws-camp");
            let x, y, h, under;
            if (town) {
                h = 54;
                x = innerWidth - h * 16 / 9 - 16;
                y = innerHeight - h - (town.querySelector(".drop") ? 14 : 112);
                under = town.querySelector(".drop") || !town.querySelector(".side") && !town.classList.contains("quiet") ? town : null;
            } else {
                const more = document.querySelector(".button-bar .nsws-more-btn"), r = more?.getBoundingClientRect();
                if (r?.width) {
                    h = r.height;
                    x = r.left - h * 16 / 9 - 8;
                    y = r.top;
                    under = more.closest(".button-bar");
                    const left = Math.max(0, ...[...under.children].filter((b) => b !== more).map((b) => b.getBoundingClientRect().right));
                    if (left > x - 4) {
                        x = r.right - h * 16 / 9;
                        y = under.getBoundingClientRect().top - h - 6;
                    }
                    const top = document.elementFromPoint(r.left + r.width / 2, r.top + h / 2);
                    if (!top || !under.contains(top)) under = null;
                }
            }
            box.style.opacity = under && level > 0 && seen >= 0 ? 1 : 0;
            if (under) box.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) scale(${h / 180})`;
        }

        // What plays is named for a moment, the way the music player does it.
        function announce() {
            const say = !on || !(level > 0) || seen < 0 ? said : heard() ? "name" : "click";
            if (say === said) return;
            said = say;
            const mine = note;
            mine.textContent = say === "name" ? "♪ Now playing: " + SONG_NAME : "Click anywhere for sound";
            mine.classList.add("show");
            if (say === "name") setTimeout(() => mine.classList.remove("show"), NAME_MS);
        }

        // Load the video again where the song should be by now.
        function reload() {
            reloads++;
            playAt = fixedAt = stuckAt = performance.now();
            seen = -1;
            errors = [];
            fixes = 0;
            player.loadVideoById({ videoId: SONG, startSeconds: Math.max(0, wanted() + 0.8) });
        }

        function follow() {
            const at = player.getCurrentTime?.() ?? 0, t = performance.now(), now = player.getPlayerState?.();
            if (now !== 3) stuckAt = t;
            else if (t - stuckAt > 2500 && reloads < 6) return reload(); // loading for too long
            if (now === 3) return;
            if (now !== 1) {
                // Asked to play and nothing happened (a browser holding sound back): muted always may.
                if (t - playAt > 1500) {
                    playAt = t;
                    player.mute();
                    sentLevel = -1;
                    player.playVideo();
                }
                return;
            }
            aliveAt = t;
            // The player's time arrives in steps; only a step that just came in is worth reading.
            if (at === seen) return;
            seen = at;
            errors.push(at - wanted());
            if (errors.length < 4) return;
            const e = errors.slice().sort((a, b) => a - b)[errors.length >> 1];
            errors = [];
            const allowed = Math.abs(e) > 1 || (fixes < 5 && Math.abs(e) > 0.07 && left() > 6000);
            if (!allowed || t - fixedAt < 1500) return;
            // How late a jump lands is learned from the last one.
            if (fixes && Math.abs(e) < 1) lag = Math.min(1.5, Math.max(0, lag - e));
            fixes++;
            fixedAt = t;
            player.seekTo(Math.max(0, wanted() + lag), true);
        }

        return {
            // The game's own volume, every frame of its music update. True: everything else goes quiet.
            level(isOn, v) {
                on = isOn;
                level = v;
                return phase === "playing" && on && alive();
            },
            tick() {
                if (phase === "over") return;
                const t = wanted();
                if (phase === "idle") {
                    if (t > -25 && t < SONG_MARK + 60 && state.song && state.all && on) setup();
                    return;
                }
                if (!state.song || !state.all) return stop("off");
                if (phase === "ready" && t >= -lag) {
                    phase = "playing";
                    playAt = aliveAt = performance.now();
                    if (t > 1) player.seekTo(t + lag, true);
                    player.playVideo();
                }
                if (phase !== "playing" || !ready) return;
                const n = heard() && on && alive() ? Math.round(100 * Math.min(1, level)) : 0;
                if (n !== sentLevel) {
                    sentLevel = n;
                    n ? (player.unMute(), player.setVolume(n)) : player.mute();
                }
                follow();
                if (note) announce();
                if (box) place();
            },
            silent: () => (phase === "playing" || phase === "loading") && wanted() > 4 && !alive(),
            state: () => ({ phase, why, reloads, on, at: player?.getCurrentTime?.(), wanted: wanted(), fixes, lag, level: sentLevel, player: player?.getPlayerState?.() }),
        };
    })();

    // ---------- the countdown ----------

    let count = null, lastSecond = null, nextBurst = 0, partied = false;
    function paintCount() {
        const ms = left(), show = state.count && !quiet() && ms <= CHIP_MS && ms > -12e3;
        if (!count) {
            if (!show) return;
            count = el("div");
            count.id = "nsws-hol-count";
            count.append(el("small"), el("b"));
            document.body.appendChild(count);
        }
        setClass(count, "show", show);
        if (!show) return;
        const [label, big] = count.children, s = Math.ceil(ms / 1000);
        if (s === lastSecond) return;
        lastSecond = s;
        const done = ms <= 0, pop = s <= 10 && s > 0;
        setText(label, done ? "Happy New Year!" : YEAR + " in");
        setText(big, done ? String(YEAR) : s <= 60 ? String(s) : clockText(ms));
        setClass(count, "minute", s <= 60 && s > 10);
        setClass(count, "ten", pop);
        setClass(count, "done", done);
        setClass(count, "pop", false);
        if (pop || s === 0) {
            void count.offsetWidth;
            count.classList.add("pop");
        }
    }

    function party() {
        const ms = left();
        if (ms > 0 || ms < -PARTY_MS) return;
        const t = performance.now();
        if (!partied) {
            partied = true;
            if (!quiet()) for (let i = 0; i < 6; i++) window.NswsSnow?.firework();
            nextBurst = t + 700;
        }
        if (t < nextBurst) return;
        nextBurst = t + 380 + 500 * Math.random();
        if (!quiet()) window.NswsSnow?.firework();
    }

    function slow() {
        if (document.visibilityState !== "visible") return;
        dressMenu();
        const ms = left();
        if (card) {
            // the Holiday Campaign's bar counts down to the same moment
            setClass(card, "hidden", !dressed() || ms > CARD_MS || (ms > 0 && !!document.querySelector(".nsws-mb-campaign")));
            setText(card.firstChild, ms > 0 ? YEAR + " starts in" : "Happy New Year!");
            setText(card.lastChild, ms > 0 ? clockText(ms) : String(YEAR));
        }
        if (view?.time && ms > 0) setText(view.time, clockText(ms));
        // again near the end, so a laptop that slept is right too
        const age = performance.now() - checkedAt;
        if (inSeason() && ms > 100e3 && age > (ms < 3600e3 ? 600e3 : 3 * 3600e3)) checkClock();
    }

    let fast = 0;
    function tickFast() {
        paintCount();
        song.tick();
        party();
    }
    function pace() {
        const near = left() < 95e3 && left() > -15 * 60e3 && inSeason();
        if (near && !fast) fast = setInterval(tickFast, 50);
        if (!near && fast) {
            clearInterval(fast);
            fast = 0;
        }
        if (!near) paintCount();
    }

    // ---------- the hat on the car ----------

    // A bent cone with a fur trim and a bobble, about as wide as the cockpit.
    let hatGeometry = null;
    function makeHat(T) {
        if (hatGeometry) return hatGeometry;
        const pos = [], col = [], index = [];
        const ring = (cx, cy, cz, r, tilt, color, sides = 12) => {
            const first = pos.length / 3;
            for (let i = 0; i < sides; i++) {
                const a = (i / sides) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
                pos.push(cx + x, cy + z * Math.sin(tilt), cz + z * Math.cos(tilt));
                col.push(...color);
            }
            return first;
        };
        const join = (a, b, sides = 12) => {
            for (let i = 0; i < sides; i++) {
                const j = (i + 1) % sides;
                index.push(a + i, b + i, a + j, a + j, b + i, b + j);
            }
        };
        const red = [0.62, 0.03, 0.05], white = [0.85, 0.87, 0.9];
        // the cloth: up, then over to the back
        let last = null;
        [[0, 0, 0.27, 0], [0.12, 0, 0.24, 0], [0.24, -0.02, 0.19, 0.2], [0.34, -0.08, 0.14, 0.6], [0.39, -0.18, 0.1, 1.1], [0.37, -0.28, 0.06, 1.6]].forEach(([y, z, r, tilt]) => {
            const n = ring(0, y, z, r, tilt, red);
            if (last != null) join(last, n);
            last = n;
        });
        const ball = (cx, cy, cz, r, flat) => {
            let was = null;
            for (let k = 0; k <= 6; k++) {
                const a = (k / 6) * Math.PI, n = ring(cx, cy - Math.cos(a) * r * flat, cz, Math.max(0.001, Math.sin(a) * r), 0, white);
                if (was != null) join(was, n);
                was = n;
            }
        };
        ball(0, 0, 0, 0.33, 0.2);
        ball(0, 0.34, -0.33, 0.085, 1);
        hatGeometry = new T.BufferGeometry();
        hatGeometry.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3));
        hatGeometry.setAttribute("color", new T.BufferAttribute(new Float32Array(col), 3));
        hatGeometry.setIndex(index);
        hatGeometry.computeVertexNormals();
        return hatGeometry;
    }

    // Top of the body near its middle, in the body's own frame.
    const roofs = new WeakMap();
    function roofOf(T, body) {
        const geometries = [];
        body.updateMatrixWorld(true);
        const inverse = new T.Matrix4().copy(body.matrixWorld).invert(), v = new T.Vector3();
        body.traverse((o) => o.isMesh && o.geometry?.attributes?.position && !o.userData.nswsHat && geometries.push(o));
        const key = geometries[0]?.geometry;
        if (!key) return null;
        if (roofs.has(key)) return roofs.get(key);
        let best = null;
        for (const o of geometries) {
            const p = o.geometry.attributes.position, m = new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
            for (let i = 0; i < p.count; i++) {
                v.fromBufferAttribute(p, i).applyMatrix4(m);
                if (Math.abs(v.x) < 0.6 && Math.abs(v.z) < 0.9 && (!best || v.y > best.y + 0.01)) best = { y: v.y, z: v.z };
            }
        }
        roofs.set(key, best);
        return best;
    }

    // From the car's own update, for the car the player drives.
    function car(owner, body, manager) {
        const T = window.__nswsTHREE, want = state.drive && state.hat && dressed();
        let h = owner.__holHat;
        if (h && (!want || h.parent !== body)) {
            h.removeFromParent();
            manager.removeMaterial(h.material);
            h.material.dispose();
            h = owner.__holHat = null;
        }
        if (h || !want || !T) return;
        const roof = roofOf(T, body);
        if (!roof) return;
        const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
        manager.addMaterial(material);
        h = owner.__holHat = new T.Mesh(makeHat(T), material);
        h.userData.nswsHat = true;
        h.castShadow = h.receiveShadow = true;
        h.position.set(0, roof.y + 0.02, roof.z);
        body.add(h);
    }

    // ---------- the note ----------

    // Shown once to everyone, on the main menu. It takes the visit's one menu prompt (nsws_video_prompt.js and
    // nsws_discord_invite.js wait for the next).
    const NOTE_KEY = "nsws_holidays_note";
    const NOTE = [
        "Thank you for playing Not So Weekly Shorts this year, and to everyone who raced, built tracks and sent in ideas.",
        "The Holiday Campaign opens the moment 2027 starts, at midnight UTC: 8 tracks, for 30 days.",
        "Until then, enjoy the snow. Have a great holiday and a happy new year!",
        "brinleyww",
    ];
    let noteSeen = window.top !== window;
    try {
        noteSeen ||= !!localStorage.getItem(NOTE_KEY);
    } catch (e) {
        noteSeen = true; // it could never be remembered as read
    }
    let idleSince = 0;
    function offerNote() {
        if (noteSeen || window.__nswsMenuPromptShown || !dressed() || left() < 5 * 60e3) return;
        const buttonsBox = document.querySelector(".menu-ui > .main-buttons-container");
        const idle = document.visibilityState === "visible" && buttonsBox?.offsetParent && !buttonsBox.classList.contains("hidden") && !view &&
            !document.querySelector("dialog[open], #nsws-update-bg, #nsws-tutorial, #nsws-tour, #nsws-wrapped, .device-preset-ui, #nrc-overlay, #nmc-overlay, #nsws-editor:not(.hidden), .nt-host:not([hidden])");
        if (!idle) return void (idleSince = 0);
        idleSince ||= performance.now();
        if (performance.now() - idleSince < 700) return;
        noteSeen = window.__nswsMenuPromptShown = true;
        const dialog = el("dialog", "nsws-hol-note"), box = el("div"), text = el("div", "text"), ok = el("button", "button", "Happy holidays!");
        dialog.setAttribute("aria-label", "Happy holidays");
        for (const line of NOTE) text.appendChild(el("p", null, line));
        const string = el("div", "nsws-hol-lights");
        string.innerHTML = lightsSvg(560);
        box.append(string, el("h2", null, "Happy holidays!"), text, ok);
        dialog.appendChild(box);
        dialog.addEventListener("close", () => {
            try {
                localStorage.setItem(NOTE_KEY, "1");
            } catch (e) {}
            dialog.remove();
        });
        ok.addEventListener("click", () => {
            window.__nswsUIClick?.();
            dialog.close();
        });
        for (const type of ["keydown", "keyup", "keypress"]) dialog.addEventListener(type, (e) => e.stopPropagation());
        document.body.appendChild(dialog);
        dialog.showModal();
        ok.focus();
    }

    // ---------- start ----------

    const style = el("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    window.__nswsHolidays = {
        active: inSeason,
        effects: () => state.all,
        now,
        open,
        mountButton(b) {
            const img = el("img");
            img.src = "images/snowflake.svg";
            img.alt = "";
            b.append(img, el("span", null, " Holidays"));
            buttons.add(b);
        },
        car,
        // The game's audio (context and volumes), for mod/nsws_wrapped.js.
        audio: () => heard,
        level: song.level,
        // The player turned the New Year song off: nothing else plays in its place.
        songRefused: () => !state.song || !state.all,
        // It was wanted, but YouTube is out of reach.
        songFailed: () => state.song && state.all && (song.silent() || song.state().phase === "over"),
        // Every frame of the game's music update, with whether the menu's theme would play. True: it stays quiet, and the
        // buttons play a carol instead (mod/nsws_holiday_music.js).
        bells(audio, menuOn, volume) {
            heard = audio;
            const ring = menuOn && state.music && dressed() && !!window.__nswsHolidayMusic;
            window.__nswsHolidayMusic?.set(ring ? audio : null, volume);
            return ring;
        },
        ...(local && { test: { song: song.state, clock: () => offset, left } }),
    };
    let heard = null;
    apply();
    setInterval(() => {
        apply();
        if (!inSeason()) {
            close();
            for (const b of buttons) b.remove();
            buttons.clear();
        }
    }, 5000);
    setInterval(() => {
        slow();
        pace();
        try {
            offerNote();
        } catch (e) {
            // the game shows an error screen for anything thrown, and a greeting isn't worth that
            console.warn("[Holidays] note:", e);
        }
    }, 250);
})();

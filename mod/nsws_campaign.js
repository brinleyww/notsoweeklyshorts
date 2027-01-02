// The Holiday Campaign, January 2027: 8 tracks shown as landmarks of a dark town that the players light up. This file is
// the main menu's bar, the full-screen town with its panels, and the drop (countdown, trailer, reveal). The town's own
// drawing is mod/nsws_campaign_town.js. It all turns itself off when the event ends. Keep the dates, goal and tracks in
// step with proxy/src/campaign.js and the week's entry in main.bundle.js.
(function () {
    "use strict";
    if (window.top !== window) return;
    const WEEK = 1225, GOAL = 2027, PER_TRACK = 3;
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    // Local testing only: ?campaign=90 opens the event 90 seconds after the page loads, -60 a minute before it.
    const testIn = local ? parseFloat(new URLSearchParams(location.search).get("campaign")) : NaN;
    const FROM = Number.isFinite(testIn) ? Date.now() + testIn * 1000 : Date.UTC(2027, 0, 1);
    const UNTIL = Number.isFinite(testIn) ? FROM + 30 * 86400e3 : Date.UTC(2027, 0, 31);
    // A device clock that is off, corrected by the server's answer (the holidays' own check is finer while it runs).
    let clockOff = 0;
    const now = () => {
        const t = Date.now(), fine = window.__nswsHolidays?.now?.() ?? t;
        return fine !== t ? fine : t + clockOff;
    };
    const live = () => now() >= FROM && now() < UNTIL, over = () => now() >= UNTIL;

    const TIERS = ["Easy", "Easy", "Medium", "Medium", "Hard", "Hard", "Challenge", "Challenge"];
    const TRACKS = [];
    const STEPS = [[250, "The train starts running"], [750, "Balloons over the village"], [1400, "Northern lights"], [2027, "The whole town is lit"]];
    const TAGS = [["frontrow", "drop"], ["jolly", (i) => i % 2 === 0], ["midnight", (i) => i % 2 === 1], ["lamplighter", null]];

    // The trailer is one bar per track at the tempo of the New Year song and of audio/holiday-drop.mp3.
    const BAR = 240 / 145;
    const LEAD = 4 * BAR, TRAILER = 8 * BAR;
    const SONG = { url: "audio/holiday-drop.mp3", loopStart: 17 * BAR, loopEnd: 25 * BAR };
    const VIDEO = "videos/holiday-drop.mp4";
    // 2026 played back before the drop: two bars of tape running backwards, then a shot of every week.
    // [week, seconds into the video, the track it shows]
    const REWIND = 8 * BAR, REWIND_AT = -10.3 - REWIND, REWIND_SONG = "audio/holiday-rewind.mp3", REWIND_VIDEO = "videos/holiday-rewind.mp4";
    const YEAR = [
        [1, 3.3167, "speeeedddd", "June"],
        [2, 3.7167, "Twisty Twasty", "June"],
        [3, 4.1333, "playable mapart", "July"],
        [4, 4.9667, "Monster Truck Stadium", "July"],
        [5, 5.8, "Cliff Climbing", "July"],
        [6, 6.6167, "The Stars", "August"],
        [7, 7.0333, "Drifts and Lifts", "September"],
        [8, 7.45, "my attempt at decor", "September"],
        [9, 7.8667, "iluvtrees", "October"],
        [10, 8.2833, "OneDrift", "October"],
        [11, 9.1, "Flying Dreams", "October"],
        [12, 9.9333, "Icy Precision", "November"],
        [13, 10.7667, "tech-nique", "November"],
        [14, 11.5833, "Blue Winter World", "December"],
        [15, 12.4167, "HolyDay", "December"],
    ];
    const MONTHS = ["December", "November", "October", "September", "August", "July", "June"];
    const DARK_MS = 61e3; // the countdown takes over an idle main menu from here
    const SEEN = "nsws_campaign_drop", TOWN = "nsws_campaign_town";
    const calm = matchMedia("(prefers-reduced-motion:reduce)");

    // ---------- small helpers ----------

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }
    function button(text, onClick, className) {
        const b = el("button", "button" + (className ? " " + className : ""), text);
        b.addEventListener("click", () => {
            window.__nswsUIClick?.();
            onClick(b);
        });
        return b;
    }
    const setText = (node, text) => node && node.textContent !== text && (node.textContent = text);
    const setClass = (node, name, on) => node && node.classList.contains(name) !== on && node.classList.toggle(name, on);
    const pad = (n) => String(n).padStart(2, "0");
    const plural = (n, one, many) => n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
    const store = {
        get(k) {
            try {
                return localStorage.getItem(k);
            } catch (e) {
                return null;
            }
        },
        set(k, v) {
            try {
                localStorage.setItem(k, v);
            } catch (e) {}
        },
    };
    function parts(ms) {
        const s = Math.max(0, Math.ceil(ms / 1000));
        return { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60, all: s };
    }
    const clockText = (p) => pad(p.h) + ":" + pad(p.m) + ":" + pad(p.s);
    function leftText(ms) {
        const p = parts(ms);
        return (p.d ? plural(p.d, "day", "days") + " " : "") + clockText(p);
    }
    // What fits on the town's clock: days while there are any, then the time.
    function towerText(ms) {
        const p = parts(ms);
        return p.d ? p.d + "D " + pad(p.h) + ":" + pad(p.m) : p.h ? clockText(p) : p.all > 60 ? p.m + ":" + pad(p.s) : String(p.all);
    }
    function timeText(frames) {
        const m = Math.floor(frames / 60000), s = (frames % 60000) / 1000;
        return m ? m + ":" + s.toFixed(3).padStart(6, "0") : s.toFixed(3);
    }

    function tracks() {
        if (TRACKS.length) return TRACKS;
        const list = window.__nswsTracksForWeek?.(WEEK) ?? [];
        list.forEach((t, i) => TRACKS.push({ ...t, i, tier: TIERS[i] }));
        return TRACKS;
    }
    const indexOf = (id) => tracks().findIndex((t) => t.id === id);
    const bestOf = (id) => {
        try {
            return window.__nswsPersonalBest?.(id) ?? null;
        } catch (e) {
            return null;
        }
    };

    // ---------- the town's numbers ----------

    // lit: windows everyone has lit. mine: this player's, per track.
    const town = { lit: 0, players: 0, recent: [], reached: [], finishers: [], at: 0, known: false };
    let mine = null, mineFor = null;
    // Who lit each window, in order: [name, track].
    const names = [];
    try {
        const saved = JSON.parse(store.get(TOWN) || "null");
        if (saved && Number.isFinite(saved.lit)) Object.assign(town, { lit: saved.lit, reached: saved.reached ?? [], known: true });
    } catch (e) {}

    let asking = null;
    function askTown(maxAge = 45e3) {
        if (asking || Date.now() - town.at < maxAge || !window.__nswsApiBase) return asking ?? Promise.resolve();
        const sent = Date.now();
        return asking = fetch(window.__nswsApiBase + "nsws/campaign", { signal: AbortSignal.timeout?.(15e3) })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
            .then((d) => {
                if (!Number.isFinite(d?.lit)) return;
                town.at = Date.now();
                const off = d.now - (sent + town.at) / 2;
                clockOff = Number.isFinite(off) && Math.abs(off) > 1500 ? off : 0;
                town.known = true;
                // A reply from just before an upload must not put a window out again.
                town.lit = Math.max(d.lit, town.lit);
                town.players = d.players ?? 0;
                town.recent = Array.isArray(d.recent) ? d.recent : [];
                town.reached = Array.isArray(d.reached) ? d.reached : [];
                town.finishers = (d.tracks ?? []).map((t) => t.finishers ?? 0);
                store.set(TOWN, JSON.stringify({ lit: town.lit, reached: town.reached }));
                refresh();
            })
            .catch(() => {
                town.at = Date.now() - 30e3;
            })
            .finally(() => (asking = null));
    }
    let asking2 = null, namesAt = 0;
    function askNames(maxAge = 60e3) {
        if (asking2 || names.length >= Math.min(GOAL, town.lit) || Date.now() - namesAt < maxAge || !window.__nswsApiBase) return;
        const from = names.length;
        asking2 = fetch(window.__nswsApiBase + "nsws/campaign/windows?from=" + from, { signal: AbortSignal.timeout?.(15e3) })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
            .then((d) => d?.from === names.length && Array.isArray(d.names) && names.push(...d.names))
            .catch(() => {})
            .finally(() => {
                namesAt = Date.now();
                asking2 = null;
            });
    }
    const myWindows = () => (mine && mineFor === window.__nswsAccounts?.profileToken?.() && Array.isArray(mine.windows) ? mine.windows : []);
    async function askMine() {
        const token = window.__nswsAccounts?.profileToken?.();
        if (!token) return;
        try {
            const d = await window.__nswsAccounts.call("campaign/me", { userToken: token });
            if (window.__nswsAccounts.profileToken() !== token || !Array.isArray(d?.tracks)) return;
            mine = d;
            mineFor = token;
            // The count everybody shares can trail by a minute; a window of yours is proof of at least that many.
            town.lit = Math.max(town.lit, ...(Array.isArray(d.windows) ? d.windows : []));
            refresh();
        } catch (e) {}
    }
    const myTrack = (i) => (mine && mineFor === window.__nswsAccounts?.profileToken?.() ? mine.tracks[i] : null) ?? null;
    // Your time counts while the server can't be asked.
    const finished = (i) => myTrack(i)?.finished ?? (live() && bestOf(tracks()[i]?.id) != null);
    const lightsOn = (i) => Math.min(PER_TRACK, myTrack(i)?.lights ?? (finished(i) ? 1 : 0));
    const myLights = () => tracks().reduce((n, t, i) => n + lightsOn(i), 0);
    const step = () => STEPS.filter(([at]) => town.lit >= at).length;

    // ---------- style ----------

    const CSS = `
.button.nsws-mb-campaign{position:relative;display:block;padding:0;overflow:hidden;pointer-events:auto;text-align:left;background:#0b1430;box-shadow:inset 0 -3px #f0b232;color:#fff;}
.button.nsws-mb-campaign:hover,.button.nsws-mb-campaign:focus-visible{background:#152250;}
.button.nsws-mb-campaign.plain{background:var(--button-color);}
.button.nsws-mb-campaign.plain:hover,.button.nsws-mb-campaign.plain:focus-visible{background:var(--button-hover-color);}
.nsws-mb-campaign.plain>canvas{display:none;}
.nsws-mb-campaign.plain>div{align-items:center;padding-top:0;}
.nsws-mb-campaign>canvas{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;}
.nsws-mb-campaign>div{position:absolute;inset:0;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:calc(var(--s) * .07) calc(var(--s) * .2) 0 calc(var(--s) * .16);text-shadow:0 1px 2px #0b1430,0 0 6px #0b1430;}
.nsws-mb-campaign b{display:block;font-weight:normal;font-size:calc(var(--s) * .235);line-height:1.1;white-space:nowrap;}
.nsws-mb-campaign small{display:block;font-size:calc(var(--s) * .14);line-height:1.25;white-space:nowrap;}
.nsws-mb-campaign .r{text-align:right;font-variant-numeric:tabular-nums;}
.nsws-mb-campaign .r b{font-size:calc(var(--s) * .235);}
.nsws-mb-campaign.button-spawn{animation:button-spawn .5s ease-out forwards;opacity:0;}

#nsws-camp{position:fixed;inset:0;z-index:9950;overflow:hidden;background:#050a1c;color:#fff;font-style:italic;pointer-events:auto;user-select:none;-webkit-user-select:none;--navy:#112052;--navy2:#0c1738;--line:rgba(255,255,255,.14);}
#nsws-camp *{box-sizing:border-box;}
#nsws-camp .button{margin:0;pointer-events:auto;background-color:#1a2b66;}
#nsws-camp .button:hover,#nsws-camp .button:focus-visible{background-color:#2c4390;}
#nsws-camp .button.main{background-color:#334b9c;box-shadow:inset 0 -3px #f0b232;}
#nsws-camp>canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab;outline:none;}
#nsws-camp>canvas.over{cursor:pointer;}
#nsws-camp>canvas.drag{cursor:grabbing;}
#nsws-camp .head{position:absolute;left:calc(22px + var(--safe-area-horizontal,0px));top:14px;pointer-events:none;text-shadow:0 2px 4px rgba(3,7,22,.9);}
#nsws-camp .head h1{margin:0;font-size:38px;font-weight:normal;line-height:1.05;}
#nsws-camp .head p{margin:2px 0 0;font-size:19px;font-variant-numeric:tabular-nums;}
#nsws-camp .tools{position:absolute;right:calc(16px + var(--safe-area-horizontal,0px));top:14px;display:flex;gap:8px;z-index:4;}
#nsws-camp .tools .button{font-size:19px;padding:7px 16px;}
#nsws-camp .tools .button.on{box-shadow:inset 0 -3px #fff;}
#nsws-camp .foot{position:absolute;left:calc(22px + var(--safe-area-horizontal,0px));right:calc(22px + var(--safe-area-horizontal,0px));bottom:14px;pointer-events:none;text-shadow:0 1px 3px #030716;}
#nsws-camp .foot .row{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;font-size:18px;}
#nsws-camp .foot .big{font-size:27px;line-height:1.1;font-variant-numeric:tabular-nums;}
#nsws-camp .foot .you{text-align:right;}
#nsws-camp .meter{position:relative;height:16px;margin:6px 0 0;background:rgba(6,11,32,.8);clip-path:polygon(5px 0,100% 0,calc(100% - 5px) 100%,0 100%);}
#nsws-camp .meter>i{position:absolute;left:0;top:0;bottom:0;width:0;background:#ffc861;transition:width 1.2s ease-out;}
#nsws-camp .meter>b{position:absolute;top:0;bottom:0;width:2px;background:#fff;opacity:.75;}
#nsws-camp .marks{position:relative;height:18px;font-size:14px;}
#nsws-camp .marks>span{position:absolute;top:1px;transform:translateX(-100%);white-space:nowrap;opacity:.8;}
#nsws-camp .marks>span.done{opacity:1;color:#ffd98a;}
#nsws-camp .news{height:20px;margin-bottom:4px;font-size:15px;opacity:.85;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
#nsws-camp .tag{position:absolute;left:0;top:0;padding:4px 14px 5px;border:0;background:rgba(12,23,56,.86);color:#fff;font:inherit;font-size:16px;line-height:1.12;text-align:center;white-space:nowrap;cursor:pointer;pointer-events:auto;clip-path:polygon(6px 0,100% 0,calc(100% - 6px) 100%,0 100%);will-change:transform;}
#nsws-camp .tag small{display:block;font-size:13px;opacity:.75;font-variant-numeric:tabular-nums;}
#nsws-camp .tag.lit small{opacity:1;color:#ffd98a;}
#nsws-camp .tag:hover,#nsws-camp .tag:focus-visible,#nsws-camp .tag.on{background:#2c4390;outline:none;}
#nsws-camp :is(.head,.foot,.strip,.tools){transition:opacity .6s;}
#nsws-camp.showing :is(.head,.foot,.strip){opacity:0;}
#nsws-camp.showing .tools:not(:hover,:focus-within){opacity:.3;}
#nsws-camp .tip{position:absolute;left:0;top:0;z-index:2;padding:4px 12px 5px;background:#fff;color:#112052;font-size:16px;line-height:1.15;text-align:center;white-space:nowrap;pointer-events:none;clip-path:polygon(5px 0,100% 0,calc(100% - 5px) 100%,0 100%);will-change:transform;}
#nsws-camp .tip.mine{background:#ffd3e2;}
#nsws-camp .tip small{display:block;font-size:13px;opacity:.75;}
#nsws-camp .car{position:absolute;left:0;top:0;font-size:13px;line-height:1;white-space:nowrap;pointer-events:none;opacity:.9;text-shadow:0 1px 2px #030716,0 0 4px #030716;will-change:transform;}
#nsws-camp .foot .you .button{margin:0 0 5px;font-size:16px;padding:5px 14px;}
#nsws-camp .card{display:block;width:100%;height:auto;margin:0 0 10px;background:#0a1230;aspect-ratio:16/9;}
#nsws-camp .side .row2{display:flex;gap:8px;flex-wrap:wrap;}
#nsws-camp .side .row2 .button{font-size:17px;padding:8px 14px;}
#nsws-camp .side{position:absolute;right:calc(16px + var(--safe-area-horizontal,0px));top:66px;bottom:118px;width:372px;display:flex;flex-direction:column;background:var(--navy);z-index:3;box-shadow:0 6px 30px rgba(0,0,0,.45);animation:nsws-camp-in .22s ease-out;}
@keyframes nsws-camp-in{from{transform:translateX(30px);opacity:0;}to{transform:none;opacity:1;}}
#nsws-camp .side .bar{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;background:var(--navy2);}
#nsws-camp .side .bar h2{flex:1;margin:0;font-size:24px;font-weight:normal;line-height:1.1;overflow-wrap:anywhere;}
#nsws-camp .side .bar .button{font-size:17px;padding:5px 12px;}
#nsws-camp .side .body{flex:1;overflow-y:auto;padding:12px 16px;font-size:17px;}
#nsws-camp .side .do{display:flex;gap:8px;padding:10px 16px 14px;}
#nsws-camp .side .do .button{flex:1;font-size:19px;padding:10px 8px;}
#nsws-camp .side .do .button.main{flex:1.35;font-size:24px;}
#nsws-camp .pic{position:relative;height:150px;margin:-12px -16px 10px;background:#0a1230 center/cover;}
#nsws-camp .pic>span{position:absolute;left:0;bottom:0;padding:3px 16px 3px;background:var(--navy);clip-path:polygon(0 0,100% 0,calc(100% - 7px) 100%,0 100%);}
#nsws-camp .kv{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums;}
#nsws-camp .kv>span:first-child{opacity:.75;}
#nsws-camp .side h3{margin:14px 0 2px;font-size:16px;font-weight:normal;opacity:.75;}
#nsws-camp .side p{margin:4px 0 10px;line-height:1.3;}
#nsws-camp .lamps{display:inline-flex;gap:5px;}
#nsws-camp .lamps>i{width:15px;height:20px;background:#0a1230;box-shadow:inset 0 0 0 2px #40549f;}
#nsws-camp .lamps>i.on{background:linear-gradient(#26356f,#26356f) center/2px 100% no-repeat,linear-gradient(#26356f,#26356f) center/100% 2px no-repeat,#ffc861;box-shadow:inset 0 0 0 2px #26356f;}
#nsws-camp .nsws-medal-badge{margin:8px 0 0;}
#nsws-camp .run{display:grid;grid-template-columns:44px 1fr auto;gap:8px;padding:5px 0;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums;}
#nsws-camp .run>:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#nsws-camp .run.me{color:#ffd98a;}
#nsws-camp .prize{padding:10px 0;border-bottom:1px solid var(--line);}
#nsws-camp .prize .line{display:flex;align-items:center;justify-content:space-between;gap:10px;font-variant-numeric:tabular-nums;}
#nsws-camp .prize small{display:block;margin-top:5px;font-size:15px;line-height:1.3;opacity:.8;}
#nsws-camp .strip{display:none;}
#nsws-camp .wait{position:absolute;left:0;right:0;bottom:15%;text-align:center;pointer-events:none;text-shadow:0 2px 5px #030716;}
#nsws-camp .wait b{display:block;font-weight:normal;font-size:min(40px,7vw);line-height:1.1;}
#nsws-camp .wait span{display:block;margin-top:6px;font-size:min(21px,4.4vw);padding:0 14px;}
#nsws-camp .wait .button{margin-top:12px;font-size:18px;}
#nsws-camp .list{position:absolute;inset:74px 0 118px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;padding:0 22px;align-content:start;}
#nsws-camp .list .button{height:130px;padding:0;background-size:cover;background-position:center;text-align:left;position:relative;}
#nsws-camp .list .button span{position:absolute;left:0;right:0;bottom:0;padding:5px 14px;background:rgba(12,23,56,.88);font-size:17px;}
#nsws-camp.quiet :is(.head,.tools,.foot,.tag,.side,.strip,.wait,.list,.tip,.car){display:none;}
#nsws-camp .cheer,#nsws-camp-toast{width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;}
#nsws-camp .cheer{position:absolute;left:50%;top:15%;transform:translateX(-50%);padding:12px 34px 14px;background:var(--navy);box-shadow:inset 0 -3px #ffc861;text-align:center;clip-path:polygon(9px 0,100% 0,calc(100% - 9px) 100%,0 100%);font-size:19px;z-index:5;animation:nsws-camp-cheer 5s ease-out forwards;pointer-events:none;}
#nsws-camp .cheer b{display:block;font-weight:normal;font-size:30px;line-height:1.15;}
@keyframes nsws-camp-cheer{0%{opacity:0;transform:translateX(-50%) translateY(-14px);}6%,88%{opacity:1;transform:translateX(-50%);}100%{opacity:0;transform:translateX(-50%);}}

#nsws-camp .drop{position:absolute;inset:0;z-index:6;pointer-events:none;}
#nsws-camp .drop>video,#nsws-camp .drop>.still{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;background:#000 center/cover;}
#nsws-camp .drop>.on{display:block;}
#nsws-camp .drop>.still.on{animation:nsws-camp-push 1.66s linear;}
@keyframes nsws-camp-push{from{transform:scale(1.02);}to{transform:scale(1.14);}}
#nsws-camp .drop .name{position:absolute;left:calc(5vw + var(--safe-area-horizontal,0px));bottom:9vh;text-shadow:0 2px 0 rgba(0,0,0,.7),0 0 4px rgba(0,0,0,.6),0 0 14px rgba(0,0,0,.6);}
#nsws-camp .drop .name b{display:block;font-weight:normal;font-size:min(8.2vw,104px);line-height:1;max-width:88vw;}
#nsws-camp .drop .name span{display:block;font-size:min(4vw,40px);line-height:1.2;}
#nsws-camp .drop .name.hit{animation:nsws-camp-hit .3s cubic-bezier(.1,.9,.3,1);}
@keyframes nsws-camp-hit{from{transform:translateX(-46px);opacity:0;}to{transform:none;opacity:1;}}
#nsws-camp .drop .big{position:absolute;left:0;right:0;bottom:7vh;text-align:center;font-size:min(23vw,36vh,330px);line-height:.95;text-shadow:0 6px 0 rgba(0,0,0,.4);font-variant-numeric:tabular-nums;}
#nsws-camp .drop .big.hit{animation:nsws-camp-num .95s ease-out;}
@keyframes nsws-camp-num{0%{transform:scale(1.5);opacity:.2;}14%{transform:none;opacity:1;}100%{transform:scale(.93);opacity:.9;}}
#nsws-camp .drop .big small{display:block;font-size:.2em;line-height:1.3;text-shadow:0 3px 0 rgba(0,0,0,.4);}
#nsws-camp .drop .title{position:absolute;left:0;right:0;bottom:8vh;text-align:center;text-shadow:0 4px 0 rgba(0,0,0,.45),0 0 18px rgba(0,0,0,.4);animation:nsws-camp-hit .5s cubic-bezier(.1,.9,.3,1);}
#nsws-camp .drop .title b{display:block;font-weight:normal;font-size:min(11vw,132px);line-height:1;}
#nsws-camp .drop .title span{display:block;margin-top:8px;font-size:min(4.4vw,34px);}
#nsws-camp .drop .flash{position:absolute;inset:0;background:#fff;opacity:0;}
#nsws-camp .skip{position:absolute;right:calc(16px + var(--safe-area-horizontal,0px));top:14px;z-index:7;font-size:18px;padding:7px 16px;opacity:.8;}
#nsws-camp .gift{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:rgba(5,10,28,.45);}
#nsws-camp .gift .box{padding:0;border:0;background:none;cursor:pointer;pointer-events:auto;animation:nsws-camp-sway 2.6s ease-in-out infinite;transform-origin:50% 92%;outline:none;}
#nsws-camp .gift .box:is(:hover,:focus-visible) svg{filter:brightness(1.12);}
#nsws-camp .gift svg{display:block;width:min(300px,56vw,46vh);height:auto;overflow:visible;}
#nsws-camp .gift svg .lid{transition:transform .5s cubic-bezier(.1,.8,.3,1),opacity .5s;transform-origin:50% 40%;}
#nsws-camp .gift.open svg .lid{transform:translateY(-190px) rotate(-24deg);opacity:0;}
#nsws-camp .gift.open{pointer-events:none;opacity:0;transition:opacity .45s .25s;}
#nsws-camp .gift p{margin:0;font-size:min(30px,6vw);text-align:center;text-shadow:0 2px 5px #030716;}
@keyframes nsws-camp-sway{0%,60%,100%{transform:rotate(0);}68%{transform:rotate(-5deg);}76%{transform:rotate(5deg);}84%{transform:rotate(-4deg);}92%{transform:rotate(2deg);}}

body.nsws-camp-on #nsws-hol-count,body.nsws-camp-on #nsws-disclaimer{display:none!important;}
#nsws-camp-toast{position:fixed;left:50%;bottom:16%;z-index:9900;transform:translateX(-50%);padding:9px 28px 11px;background:#112052;color:#fff;box-shadow:inset 0 -3px #ffc861;clip-path:polygon(7px 0,100% 0,calc(100% - 7px) 100%,0 100%);font-style:italic;font-size:19px;text-align:center;pointer-events:none;opacity:0;transition:opacity .25s;}
#nsws-camp-toast.show{opacity:1;}
#nsws-camp-toast b{display:block;font-weight:normal;font-size:24px;}

@media (max-width:1100px){#nsws-camp .marks>span:not(.next){display:none;}}
@media (orientation:portrait){
#nsws-camp .strip{display:flex;position:absolute;left:0;right:0;bottom:140px;gap:6px;overflow-x:auto;padding:0 14px 4px;pointer-events:auto;scrollbar-width:none;}
#nsws-camp .strip .button{flex:0 0 auto;font-size:15px;padding:7px 14px;white-space:nowrap;}
#nsws-camp .strip .button.lit{box-shadow:inset 0 -3px #ffc861;}
#nsws-camp:has(.side) .strip{display:none;}
}
@media (max-height:480px){#nsws-camp .side .pic{height:58px;}}
@media (max-width:760px),(max-height:560px){
#nsws-camp .head{top:10px;left:calc(14px + var(--safe-area-horizontal,0px));}
#nsws-camp .head h1{font-size:25px;}
#nsws-camp .head p{font-size:15px;}
#nsws-camp .tools{top:10px;right:calc(10px + var(--safe-area-horizontal,0px));gap:5px;}
#nsws-camp .tools .button{font-size:15px;padding:6px 10px;}
#nsws-camp .foot .big{font-size:20px;}
#nsws-camp .foot .row{font-size:14px;}
#nsws-camp .foot{bottom:8px;left:calc(14px + var(--safe-area-horizontal,0px));right:calc(14px + var(--safe-area-horizontal,0px));}
#nsws-camp .marks,#nsws-camp .news{display:none;}
#nsws-camp .meter{height:10px;}
#nsws-camp .side{top:52px;bottom:70px;}
#nsws-camp .pic{height:96px;}
#nsws-camp .tag{font-size:14px;padding:3px 10px 4px;}
#nsws-camp .side .do{padding:8px 12px 10px;}
#nsws-camp .cheer,#nsws-camp-toast{padding:9px 22px 11px;font-size:15px;}
#nsws-camp .cheer b,#nsws-camp-toast b{font-size:22px;}
}
@media (max-width:760px) and (orientation:portrait){
#nsws-camp .head h1{font-size:23px;}
#nsws-camp .tools{top:78px;left:14px;right:auto;}
#nsws-camp .tools .x{position:fixed;right:10px;top:10px;}
#nsws-camp .side{left:0;right:0;top:auto;bottom:0;width:auto;max-height:62%;}
#nsws-camp .side .bar h2{font-size:21px;}
#nsws-camp .strip{bottom:96px;}
#nsws-camp .list{top:122px;}
#nsws-camp .foot .you .button{margin-bottom:3px;font-size:14px;padding:4px 10px;}
}
@media (prefers-reduced-motion:reduce){#nsws-camp .gift .box,#nsws-camp .drop>.still.on,#nsws-camp .drop .name.hit,#nsws-camp .drop .big.hit,#nsws-camp .side{animation:none;}#nsws-camp .meter>i{transition:none;}}
`;

    // ---------- the menu bar ----------

    // A strip of the town: as many of its windows are lit as in the real one.
    const bars = new Set();
    let skyline = null;
    function makeSkyline() {
        let seed = 2027;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
        const houses = [], windows = [];
        // village on the left, city on the right, the clock tower between them; x and widths in heights of the bar
        for (let x = -0.1; x < 9; ) {
            const u = x / 9, city = u > 0.54, w = city ? 0.26 + rnd() * 0.26 : 0.4 + rnd() * 0.3, h = city ? 0.2 + rnd() * 0.26 : 0.13 + rnd() * 0.09;
            houses.push({ x, w, h, roof: city ? 0 : 0.11 + rnd() * 0.06 });
            const cols = city ? 3 : 2, rows = city ? Math.floor(h / 0.1) : 1;
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) windows.push({ x: x + (w * (c + 0.5)) / cols, y: city ? 0.05 + r * 0.1 : h * 0.42, order: rnd(), s: city ? 0.045 : 0.06 });
            x += w + (city ? 0.02 : 0.1 + rnd() * 0.14);
        }
        windows.sort((a, b) => a.order - b.order);
        return { houses, windows };
    }
    function drawBar(canvas) {
        const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
        if (!w || !h) return;
        const on = live() ? Math.min(1, town.lit / GOAL) : 0, key = [w, h, dpr, Math.round(on * 400)].join();
        if (canvas.dataset.key === key) return;
        canvas.dataset.key = key;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        const c = canvas.getContext("2d");
        c.scale(dpr, dpr);
        skyline ??= makeSkyline();
        const X = (x) => (x / 9) * w, W = (x) => x * h * 0.9;
        c.fillStyle = "#24356e";
        for (const b of skyline.houses) {
            const x = X(b.x), bw = Math.max(4, X(b.w)), top = h - b.h * h;
            c.fillRect(x, top, bw, b.h * h);
            if (b.roof) {
                c.fillStyle = "#c9d6f2";
                c.beginPath();
                c.moveTo(x - 3, top);
                c.lineTo(x + bw / 2, top - b.roof * h);
                c.lineTo(x + bw + 3, top);
                c.fill();
                c.fillStyle = "#24356e";
            }
        }
        const lit = Math.round(skyline.windows.length * on);
        skyline.windows.forEach((p, i) => {
            c.fillStyle = i < lit ? "#ffc861" : "#131f4a";
            const s = Math.max(2, W(p.s));
            c.fillRect(X(p.x) - s / 2, h - p.y * h - s, s, s * 1.2);
        });
    }
    function paintBar(b) {
        const [canvas, text] = b.children, [l, r] = text.children, ms = live() ? UNTIL - now() : FROM - now();
        setText(l.firstChild, "Holiday Campaign");
        const show = nextShow() - now(), festive = dressed();
        setClass(b, "plain", !festive);
        setText(l.lastChild, live() && festive && show < 3 * 60e3 ? "Fireworks show in " + shortText(show) : live() ? plural(Math.min(GOAL, town.lit), "window", "windows").replace(/ /, " / " + GOAL.toLocaleString("en-US") + " ") + " lit" : ms < 12 * HOUR ? "Be here live for a role" : "8 tracks, 30 days");
        setText(r.firstChild, leftText(ms));
        setText(r.lastChild, live() ? "left" : "until it opens");
        if (festive) drawBar(canvas);
    }
    function menuBar(click) {
        if (over() || tracks().length !== 8) return null;
        const b = el("button", "button nsws-mb-campaign"), text = el("div"), l = el("div"), r = el("div", "r");
        for (const side of [l, r]) side.append(el("b"), el("small"));
        l.classList.add("l");
        text.append(l, r);
        b.append(el("canvas"), text);
        b.addEventListener("click", () => {
            click?.();
            if (view || b.disabled) return;
            // The first town takes a moment to build: the click is answered first.
            b.disabled = true;
            requestAnimationFrame(() => setTimeout(() => {
                b.disabled = false;
                if (!view) live() && !store.get(SEEN) ? openGift() : open();
            }, 0));
        });
        bars.clear();
        bars.add(b);
        paintBar(b);
        new ResizeObserver(() => paintBar(b)).observe(b);
        askTown(5 * 60e3);
        return b;
    }

    // ---------- the screen ----------

    let view = null; // { root, canvas, town, tags, side, drop, ... }
    let pending = null; // what the last upload lit, shown when the town opens again
    let preview = false; // the owner looking around early

    const isOpen = () => !!view;
    const mode = () => (live() || preview ? "live" : "locked");

    function build() {
        if (view) return view;
        const root = el("div"), canvas = el("canvas");
        root.id = "nsws-camp";
        root.tabIndex = -1;
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-label", "Holiday Campaign");
        canvas.setAttribute("aria-hidden", "true");
        root.append(canvas);
        document.body.appendChild(root);
        document.body.classList.add("nsws-camp-on");
        let scene = null;
        try {
            scene = window.__nswsCampaignTown?.create(canvas, { low: matchMedia("(pointer:coarse)").matches, reducedMotion: calm.matches }) ?? null;
        } catch (e) {
            console.warn("[Campaign] town:", e);
        }
        view = { root, canvas, scene, since: performance.now(), tags: [], side: null, pick: null, raf: 0, back: document.activeElement };
        const v = view;
        const head = el("div", "head"), foot = el("div", "foot"), tools = el("div", "tools"), strip = el("div", "strip");
        v.title = el("h1", null, "Holiday Campaign");
        v.left = el("p");
        v.showLine = el("p", "show");
        head.append(v.title, v.left, v.showLine);
        v.rankBtn = button("Ranking", () => showSide("rank"));
        v.prizeBtn = button("Rewards", () => showSide("prizes"));
        v.cardBtn = button("Postcard", () => showSide("card"));
        const x = button("Back", close, "x");
        tools.append(v.rankBtn, v.prizeBtn, ...(scene?.snapshot ? [v.cardBtn] : []), x);
        v.news = el("div", "news");
        const row = el("div", "row"), all = el("div"), you = el("div", "you");
        v.big = el("div", "big");
        v.next = el("div");
        all.append(v.big, v.next);
        v.you = el("div");
        v.mineBtn = button("Find my windows", nextOfMine);
        v.mineBtn.style.display = "none";
        you.append(v.mineBtn, v.you);
        row.append(all, you);
        const meter = el("div", "meter"), marks = el("div", "marks");
        v.fill = el("i");
        meter.append(v.fill);
        v.marks = STEPS.map(([at, what]) => {
            const m = el("b"), label = el("span", null, at.toLocaleString("en-US") + ": " + what.toLowerCase());
            m.style.left = label.style.left = (at / GOAL) * 100 + "%";
            if (at < 400) label.style.cssText = "left:0;transform:none";
            if (at < GOAL) meter.append(m);
            marks.append(label);
            return label;
        });
        foot.append(v.news, row, meter, marks);
        root.append(head, foot, strip, tools);
        v.head = head;
        v.foot = foot;
        v.strip = strip;
        v.tools = tools;
        for (const type of ["keydown", "keyup", "keypress"]) root.addEventListener(type, (e) => e.stopPropagation());
        addEventListener("keydown", onKey, true);
        addEventListener("keyup", swallow, true);
        steer(v);
        layoutMode();
        root.focus({ preventScroll: true });
        scene?.start();
        const frame = () => {
            if (view !== v) return;
            v.raf = requestAnimationFrame(frame);
            v.drop?.tick();
            hourly();
            placeTags();
            placeTip();
            placeCars();
        };
        v.raf = requestAnimationFrame(frame);
        return v;
    }

    // The locked town has no names in it yet; the open one has a label over each landmark.
    function layoutMode() {
        const v = view, on = mode() === "live";
        if (v.mode === on) return;
        v.mode = on;
        for (const t of v.tags) t.remove();
        v.tags = [];
        v.wait?.remove();
        v.wait = v.list = null;
        v.root.querySelector(".list")?.remove();
        v.strip.textContent = "";
        for (const b of [v.rankBtn, v.prizeBtn, v.cardBtn]) b.style.display = on ? "" : "none";
        v.showLine.style.display = on && v.scene && dressed() ? "" : "none";
        v.foot.style.display = on ? "" : "none";
        if (on) {
            if (!v.scene) {
                v.list = el("div", "list");
                v.root.append(v.list);
            }
            tracks().forEach((t, i) => {
                const pick = () => select(i);
                if (v.list) {
                    const b = button(null, pick);
                    b.append(el("span", null, t.name + " (" + t.tier + ")"));
                    b.style.backgroundImage = `url("${t.thumb}")`;
                    v.list.append(b);
                } else {
                    const tag = el("button", "tag");
                    tag.append(el("span", null, t.name), el("small"));
                    tag.addEventListener("click", () => {
                        window.__nswsUIClick?.();
                        pick();
                    });
                    tag.addEventListener("pointerenter", () => v.scene?.hover?.(i));
                    tag.addEventListener("pointerleave", () => v.scene?.hover?.(null));
                    v.root.insertBefore(tag, v.foot);
                    v.tags.push(tag);
                }
                v.strip.append(button(t.name, pick));
            });
        } else {
            v.wait = el("div", "wait");
            v.wait.append(el("b", null, "Opens when 2027 starts"), el("span", null, "Midnight UTC, the same moment for everyone. For you: " +
                new Date(FROM).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })), el("span", null, "8 tracks, from easy to challenge. 30 days."));
            v.root.append(v.wait);
            // The owner's times make the first day's medals, so they can race before it opens.
            window.__nswsOwner?.check?.().then((ok) => {
                if (!ok || !v.wait || view !== v) return;
                v.wait.append(button("Open early (owner)", () => {
                    preview = true;
                    layoutMode();
                    sync();
                    askMine();
                }));
            }, () => {});
        }
        paintNumbers();
        sync();
    }

    // New answers, unless the drop or a window being lit is on screen: those end with a sync of their own.
    function refresh() {
        paintNumbers();
        if (view && !view.drop && !view.gift && !view.held) sync();
    }

    // What the scene shows, from what is known.
    function sync(extra) {
        const v = view;
        if (!v?.scene) return;
        const on = mode() === "live", ms = live() ? UNTIL - now() : FROM - now();
        v.scene.set({ lit: tracks().map((t, i) => on && finished(i)), windows: on ? Math.min(GOAL, town.lit) : 0, step: on ? step() : 0, clock: towerText(ms), locked: !on, ...extra });
        v.scene.mine?.(on ? myWindows().filter((n) => n !== v.fresh).map((n) => n - 1) : []);
    }

    function paintNumbers() {
        for (const b of bars) b.isConnected && paintBar(b);
        const v = view;
        if (!v) return;
        const on = mode() === "live", lit = Math.min(GOAL, town.lit), n = myLights(), at = step();
        setText(v.left, (live() ? leftText(UNTIL - now()) + " left" : leftText(FROM - now()) + " to go"));
        if (!on) return;
        setText(v.big, lit.toLocaleString("en-US") + " / " + GOAL.toLocaleString("en-US") + " windows lit");
        setText(v.next, at < STEPS.length ? (STEPS[at][0] - lit).toLocaleString("en-US") + " more: " + STEPS[at][1].toLowerCase() : "The players lit the whole town");
        setText(v.you, n ? "You lit " + n + " of your " + 8 * PER_TRACK : "Finish a track to light your first window");
        v.mineBtn.style.display = v.scene?.focusWindow && myWindows().length ? "" : "none";
        v.fill.style.width = (lit / GOAL) * 100 + "%";
        v.marks.forEach((m, i) => (setClass(m, "done", i < at), setClass(m, "next", i === Math.min(at, 3))));
        tracks().forEach((t, i) => {
            const best = bestOf(t.id), done = finished(i), tag = v.tags[i];
            if (tag) {
                setText(tag.lastChild, done && best != null ? timeText(best) : done ? "Finished" : t.tier);
                setClass(tag, "lit", done);
            }
            setClass(v.strip.children[i], "lit", done);
        });
        if (v.side?.kind === "prizes") showSide("prizes", true);
        if (v.side?.lamps) v.side.lamps.replaceWith((v.side.lamps = lamps(lightsOn(v.pick))));
    }

    const seenNews = { i: -1, at: 0 };
    function paintNews() {
        const v = view, list = town.recent.filter((r) => r?.name && indexOf(r.track) >= 0);
        if (!v || !list.length || Date.now() - seenNews.at < 4500) return;
        seenNews.at = Date.now();
        seenNews.i = (seenNews.i + 1) % list.length;
        const r = list[seenNews.i];
        setText(v.news, r.name + " lit a window on " + tracks()[indexOf(r.track)].name);
    }

    function placeTags() {
        const v = view;
        if (!v.scene || !v.tags.length || v.root.classList.contains("quiet")) return;
        const w = innerWidth, sideLeft = v.side && w > 760 ? v.side.node.getBoundingClientRect().left : w;
        const same = v.around?.w === w && v.around.h === innerHeight;
        if (!same || performance.now() - v.around.at > 1000) {
            const rect = (node) => {
                const b = node.getBoundingClientRect();
                return { x: b.left, y: b.top, w: b.width, h: b.height };
            };
            v.around = { w, h: innerHeight, at: performance.now(), boxes: [rect(v.title), rect(v.left), rect(v.showLine), ...[...v.tools.children].map(rect)].filter((b) => b.w) };
            if (!same) for (const t of v.tags) t._w = null;
        }
        const taken = v.around.boxes.slice();
        v.tags.forEach((tag, i) => {
            const a = v.scene.anchor(i);
            const show = a.visible && a.x > 10 && a.x < sideLeft - 10 && (!v.side || v.pick === i) && v.at == null && !v.show;
            if (tag.style.display === "none" ? show : !show) tag.style.display = show ? "" : "none";
            if (!show) return;
            tag._w ??= tag.offsetWidth;
            tag._h ??= tag.offsetHeight;
            const x = Math.max(6, Math.min(sideLeft - tag._w - 6, a.x - tag._w / 2));
            let y = Math.max(4, a.y - 46);
            // Below whatever is in the way: the title, the buttons or a label placed before.
            for (let n = 0; n < 4; n++) {
                const hit = taken.find((b) => x < b.x + b.w + 3 && x + tag._w > b.x - 3 && y < b.y + b.h + 3 && y + tag._h > b.y - 3);
                if (!hit) break;
                y = hit.y + hit.h + 3.5;
            }
            taken.push({ x, y, w: tag._w, h: tag._h });
            tag.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        });
    }

    // The label on a window: whose it is. `k` counts from 0.
    function tip(k, pinned) {
        const v = view;
        if (!v || (v.tip && v.tip.k === k && v.tip.pinned === !!pinned)) return;
        if (!pinned && v.tip?.pinned) return;
        v.tip?.node.remove();
        v.tip = null;
        if (k == null) return;
        const own = myWindows().includes(k + 1), who = names[k];
        if (!own && !who) return;
        const node = el("div", "tip" + (own ? " mine" : "")), t = tracks()[own && !who ? -1 : who?.[1]];
        node.append(own ? "Your window" : who[0], el("small", null, "Window " + (k + 1).toLocaleString("en-US") + (t ? ", " + t.name : "")));
        v.root.insertBefore(node, v.foot);
        v.tip = { k, node, pinned: !!pinned, w: node.offsetWidth, h: node.offsetHeight };
    }
    function placeTip() {
        const v = view, t = v?.tip;
        if (!t || !v.scene?.windowAnchor) return;
        const a = v.scene.windowAnchor(t.k), show = a.visible || (t.pinned && a.x > 0 && a.x < innerWidth && a.y > 0 && a.y < innerHeight);
        if (t.node.style.display === "none" ? show : !show) t.node.style.display = show ? "" : "none";
        if (show) t.node.style.transform = `translate(${Math.max(4, Math.min(innerWidth - t.w - 4, a.x - t.w / 2)).toFixed(1)}px,${Math.max(4, a.y - t.h - (v.at != null ? (a.r || 20) * 1.25 + 10 : 14)).toFixed(1)}px)`;
    }
    // The camera goes to one window and back. null: back.
    function goTo(k) {
        const v = view;
        if (!v?.scene?.focusWindow) return;
        const was = v.at;
        if (k != null && v.show) endShow();
        v.at = k;
        if (k == null) {
            if (was == null) return;
            tip(null, true);
            v.scene.focusWindow(null);
            v.scene.focus(v.pick);
            return;
        }
        v.scene.focusWindow(k);
        v.tip?.node.remove();
        v.tip = null;
        tip(k, true);
    }
    function nextOfMine() {
        const v = view, list = myWindows();
        if (!list.length || v.held) return;
        showSide(null);
        v.turn = ((v.turn ?? -1) + 1) % list.length;
        goTo(list[v.turn] - 1);
    }

    // ---------- the cars in town ----------

    // A player's own car for the town: its triangles with their colours, sized to stay inside one lane.
    const CAR_W = 2.55, CAR_L = 4.7, carShapes = new Map();
    // The pixels of a part that has a picture instead of a colour.
    function pixels(map) {
        const img = map?.image, c = document.createElement("canvas");
        if (!img?.width) return null;
        c.width = Math.min(256, img.width);
        c.height = Math.min(256, img.height);
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(img, 0, 0, c.width, c.height);
        const d = x.getImageData(0, 0, c.width, c.height).data;
        return (u, v) => {
            const px = Math.min(c.width - 1, Math.floor((u - Math.floor(u)) * c.width)), t = v - Math.floor(v), py = Math.min(c.height - 1, Math.floor((map.flipY ? 1 - t : t) * c.height));
            return d.subarray((py * c.width + px) * 4, (py * c.width + px) * 4 + 4);
        };
    }
    function carData(scene, body, low) {
        const holder = scene.children.find((o) => o.isGroup && o.children.some((c) => c.isMesh));
        if (!holder) return null;
        scene.updateMatrixWorld(true);
        const parts = [], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        let image = null, second = [0, 0, 0], count = 0;
        holder.traverse((o) => {
            const light = low && body && o.geometry === body.geometry, g = light ? low.geometry : o.geometry, pos = g?.attributes.position;
            for (let q = o; q; q = q.parent) if (!q.visible) return;
            if (!o.isMesh || !pos || !g.attributes.normal) return;
            const worn = [].concat(o.material), from = light ? low.material : o.material, all = light ? [].concat(from).map((m) => worn.find((p) => p.name === m.name) ?? m) : worn;
            const n = (g.index ?? pos).count, groups = Array.isArray(from) ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
            for (const q of groups) {
                const m = all[q.materialIndex], end = Math.min(n, q.start + q.count);
                if (!m || m.visible === false || (m.transparent && m.opacity < 0.1)) continue;
                let painted = false;
                if (m.name === "Main" && Object.prototype.hasOwnProperty.call(m, "onBeforeCompile")) {
                    const now = { uniforms: {}, vertexShader: "", fragmentShader: "", defines: {} };
                    m.onBeforeCompile(now, null);
                    const c = now.uniforms.carColorSecondary?.value;
                    image ??= now.uniforms.carColorPattern?.value?.image ?? null;
                    if (c && image) (painted = true), (second = [c.x, c.y, c.z].map((v) => v * v)); // squared, as the town's shader does with the rest
                }
                parts.push({ o, g, m, from: q.start, to: end, painted });
                count += end - q.start;
            }
        });
        if (!count) return null;
        const data = new ArrayBuffer(count * 40), f = new Float32Array(data), b = new Uint8Array(data);
        let k = 0;
        const pictures = new Map();
        for (const { o, g, m, from, to, painted } of parts) {
            const e = o.matrixWorld.elements, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
            const color = [m.color?.r ?? 0.5, m.color?.g ?? 0.5, m.color?.b ?? 0.5].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255));
            if (m.map && !pictures.has(m.map)) pictures.set(m.map, pixels(m.map));
            const look = U && pictures.get(m.map), corner = (i) => (g.index ? g.index.getX(i) : i), base = color.slice();
            let gone = false;
            for (let i = from; i < to; i++, k++) {
                if (look && (i - from) % 3 === 0) {
                    const t = [corner(i), corner(i + 1), corner(i + 2)], c = look((U.getX(t[0]) + U.getX(t[1]) + U.getX(t[2])) / 3, (U.getY(t[0]) + U.getY(t[1]) + U.getY(t[2])) / 3);
                    gone = c[3] / 255 < (m.alphaTest || (m.transparent ? 0.1 : 0));
                    for (let r = 0; r < 3; r++) color[r] = (base[r] * c[r]) / 255;
                }
                if (gone) {
                    k--;
                    continue;
                }
                const v = g.index ? g.index.getX(i) : i, x = P.getX(v), y = P.getY(v), z = P.getZ(v), a = N.getX(v), c = N.getY(v), d = N.getZ(v), at = k * 10;
                for (let r = 0; r < 3; r++) {
                    const w = e[r] * x + e[4 + r] * y + e[8 + r] * z + e[12 + r];
                    f[at + r] = w;
                    f[at + 3 + r] = e[r] * a + e[4 + r] * c + e[8 + r] * d;
                    lo[r] = Math.min(lo[r], w);
                    hi[r] = Math.max(hi[r], w);
                }
                f[at + 6] = U ? U.getX(v) : 0;
                f[at + 7] = U ? U.getY(v) : 0;
                b.set(color, k * 40 + 32);
                b[k * 40 + 36] = painted ? 255 : 0;
                b[k * 40 + 37] = m.name === "BrakeLight" ? 200 : 0;
            }
        }
        const size = Math.min(CAR_W / (hi[0] - lo[0]), CAR_L / (hi[2] - lo[2]));
        for (let i = 0; i < k; i++) for (let r = 0; r < 3; r++) f[i * 10 + r] = (f[i * 10 + r] - (r === 1 ? lo[1] : (lo[r] + hi[r]) / 2)) * size;
        const paint = document.createElement("canvas");
        paint.width = paint.height = image ? (window.__nswsPhone ? 256 : 512) : 1;
        if (image) paint.getContext("2d").drawImage(image, 0, 0, paint.width, paint.height);
        return { data: k < count ? data.slice(0, k * 40) : data, second, paint };
    }
    // Some bodies have a few hundred thousand triangles: corners closer than `step` become one, and what has no area left goes.
    async function trimCar(car) {
        const f = new Float32Array(car.data), whole = new Uint32Array(car.data), count = f.length / 10, at = (v, step) => Math.round((v + 8) / step);
        let kept = count, until = performance.now() + 6;
        for (let step = count > 150000 ? 0.045 : 0.03; kept > 90000 && step < 0.3; step *= 1.5) {
            const seen = new Set(), cell = (i) => (at(f[i * 10], step) * 2048 + at(f[i * 10 + 1], step)) * 2048 + at(f[i * 10 + 2], step);
            let to = 0;
            for (let i = 0; i < kept; i += 3) {
                if (i % 1500 === 0 && performance.now() > until) {
                    await new Promise((ok) => setTimeout(ok, 4));
                    until = performance.now() + 6;
                }
                let a = cell(i), b = cell(i + 1), c = cell(i + 2);
                if (a === b || b === c || a === c) continue;
                if (a > b) [a, b] = [b, a];
                if (b > c) [b, c] = [c, b];
                if (a > b) [a, b] = [b, a];
                const key = a + "," + b + "," + c;
                if (seen.has(key)) continue;
                seen.add(key);
                whole.copyWithin(to * 10, i * 10, (i + 3) * 10);
                for (let q = to * 10; q < (to + 3) * 10; q += 10) for (let r = 0; r < 3; r++) f[q + r] = at(f[q + r], step) * step - 8;
                to += 3;
            }
            kept = to;
        }
        if (kept < count) car.data = car.data.slice(0, kept * 40);
        return car;
    }
    let shaping = Promise.resolve();
    function carShape(style) {
        if (!carShapes.has(style)) {
            if (carShapes.size > 16) carShapes.delete(carShapes.keys().next().value);
            const made = shaping.then(async () => {
                // Until its body is loaded the game draws a car with the default one. Phones don't load the others for this.
                if (!window.__nswsCarScene || (await window.__nswsCarBodyReady?.(style, 20000, !window.__nswsPhone)) === false) return null;
                let found = null;
                view?.scene?.hold?.();
                await window.__nswsCarScene(style, (...args) => (found = carData(...args)));
                return found && trimCar(found);
            }).catch((e) => (console.warn("[Campaign] car:", e), null));
            shaping = made;
            carShapes.set(style, made);
            made.then((c) => c || setTimeout(() => carShapes.delete(style), 30e3)); // then it's tried again
        }
        return carShapes.get(style);
    }
    function profile() {
        try {
            return window.__nswsCup?.services?.().profiles?.getCurrentUserProfile?.() ?? null;
        } catch (e) {
            return null;
        }
    }
    // Windows lit before the server kept the car with them: it's on the track's leaderboard, if only one there has that name.
    const boardCars = new Map(), boardPages = new Map();
    function carOnBoard({ track, name }) {
        const key = track + name;
        if (!boardCars.has(key)) {
            boardCars.set(key, null);
            if (!boardPages.has(track)) boardPages.set(track, Promise.resolve().then(() => window.__nswsTrackBoard.page(track, 0, 500)));
            boardPages.get(track).then((d) => {
                const same = d.entries.filter((e) => e.nickname === name);
                boardCars.set(key, same.length === 1 ? same[0].carStyle?.serialize?.() ?? null : null);
            }).catch(() => {
                boardPages.delete(track);
                setTimeout(() => boardCars.delete(key), 60e3);
            });
        }
        return boardCars.get(key);
    }
    function carOf(r) {
        if (r.car) return r.car;
        if (r.name === "Anonymous") return null;
        const mine = nickname() === r.name ? profile()?.carStyle?.serialize?.() : null;
        return (typeof mine === "string" && mine) || carOnBoard(r);
    }
    // Who drives which car. Whoever is still among the newest keeps theirs, and a name changes together with the car under it.
    function dressCars(drivers) {
        const v = view, seats = (v.seats ??= [null, null, null, null]), free = drivers.filter((r) => !seats.some((s) => s?.name === r.name));
        for (let j = 0; j < 4; j++) {
            const had = seats[j], r = j >= drivers.length ? null : drivers.find((d) => d.name === had?.name) ?? free.shift();
            if (!r) {
                if (had) (seats[j] = null), v.scene.setCar?.(j, null);
                continue;
            }
            const style = carOf(r);
            if (had?.name === r.name && had.style === style && (had.shown || performance.now() < had.again)) continue;
            const seat = (seats[j] = { name: r.name, style, shown: false, again: performance.now() + 40e3, was: had?.shown ? had.name : had?.was });
            const put = (c) => {
                if (view !== v || seats[j] !== seat) return;
                v.scene?.setCar?.(j, c);
                seat.was = null;
                seat.named = !!c || !window.__nswsPhone;
                seat.shown = !!c || !style;
            };
            if (style) carShape(style).then(put);
            else put(null);
        }
    }

    // The cars in town are driven by whoever lit the newest windows.
    function placeCars() {
        const v = view, n = v?.scene?.cars?.() ?? 0, on = v.mode && !v.drop && !v.show && v.at == null && v.pick == null && innerWidth > 760;
        const drivers = [];
        for (const r of town.recent) if (r?.name && drivers.length < n && !drivers.some((d) => d.name === r.name)) drivers.push(r);
        if (n && v.mode && !v.drop && performance.now() > (v.dressAt ?? 0)) {
            v.dressAt = performance.now() + 1000;
            dressCars(drivers);
        }
        const who = on ? (v.seats ?? []).slice(0, n).map((s) => (s ? s.was ?? (s.named ? s.name : "") : "")) : [];
        v.cars ??= [];
        while (v.cars.length > who.length) v.cars.pop().remove();
        while (v.cars.length < who.length) {
            const c = el("span", "car");
            v.root.insertBefore(c, v.foot);
            v.cars.push(c);
        }
        who.forEach((name, j) => {
            const c = v.cars[j], a = v.scene.carAnchor(j);
            if (c.textContent !== name) {
                c.textContent = name;
                c._w = c.offsetWidth;
            }
            if (c.style.display === "none" ? a.visible : !a.visible) c.style.display = a.visible ? "" : "none";
            if (a.visible) c.style.transform = `translate(${(a.x - c._w / 2).toFixed(1)}px,${(a.y - 20).toFixed(1)}px)`;
        });
    }

    // ---------- the hourly show ----------

    // On every full hour, by the server's clock, so everybody in town sees the same fireworks at the same time.
    const HOUR = 3600e3;
    const nextShow = () => (Math.floor(now() / HOUR) + 1) * HOUR;
    const shortText = (ms) => {
        const s = Math.max(0, Math.ceil(ms / 1000));
        return Math.floor(s / 60) + ":" + pad(s % 60);
    };
    function hourly() {
        const v = view, hour = Math.floor(now() / HOUR);
        v.hour ??= hour;
        if (v.show) {
            const beat = Math.floor((performance.now() - v.show.at) / (BAR * 250));
            if (beat !== v.show.beat) {
                v.show.beat = beat;
                if (beat < 48) v.scene?.beat(beat % 4 ? 0.45 : 0.9);
                else endShow();
            }
        }
        if (hour === v.hour) return;
        v.hour = hour;
        if (v.drop || v.gift || !v.mode || !v.scene || !dressed() || v.side?.loading || !live() || now() - hour * HOUR > 4000 || now() - FROM < 60e3) return;
        startShow();
    }
    function endShow() {
        view.show = null;
        setClass(view.root, "showing", false);
    }
    function startShow() {
        const v = view, here = new Date(now()), newYear = here.getMonth() === 0 && here.getDate() === 1 && here.getHours() === 0 && here.getFullYear() === 2027;
        goTo(null);
        showSide(null);
        song.start("show");
        v.scene?.scene("show");
        v.show = { at: performance.now(), beat: -1 };
        setClass(v.root, "showing", true);
        cheer(newYear ? "Happy New Year!" : "Fireworks show", newYear ? "It just turned 2027 where you are" : "Every hour, for everyone in town at once");
    }
    function cheer(big, small) {
        view.root.querySelector(".cheer")?.remove();
        const c = el("div", "cheer");
        c.append(el("b", null, big), small);
        view.root.append(c);
        setTimeout(() => c.remove(), 5000);
    }

    function inset() {
        const v = view;
        if (!v?.scene) return;
        const tall = innerHeight > innerWidth, portrait = tall && innerWidth <= 760, s = v.side?.node;
        v.scene.setInset({ left: 0, top: tall ? 106 : 0, right: s && !portrait ? s.offsetWidth + 16 : 0, bottom: s && portrait ? s.offsetHeight : portrait ? 140 : tall && !s ? 180 : 70 });
    }

    function steer(v) {
        const c = v.canvas, touches = new Map();
        let moved = 0, spread = 0;
        c.addEventListener("pointerdown", (e) => {
            touches.set(e.pointerId, [e.clientX, e.clientY]);
            if (touches.size === 1) moved = 0;
            spread = 0;
            c.setPointerCapture?.(e.pointerId);
        });
        c.addEventListener("pointermove", (e) => {
            const was = touches.get(e.pointerId);
            if (!was) {
                const over = v.tags.length && v.at == null ? v.scene?.pick(e.clientX, e.clientY) ?? null : null;
                v.scene?.hover(over);
                const k = v.mode && !v.drop && !v.gift && !v.show && v.at == null ? v.scene?.windowAt?.(e.clientX, e.clientY) ?? null : null;
                tip(k);
                setClass(c, "over", over != null);
                return;
            }
            const dx = e.clientX - was[0], dy = e.clientY - was[1];
            touches.set(e.pointerId, [e.clientX, e.clientY]);
            moved += Math.hypot(dx, dy);
            if (touches.size === 2) {
                const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
                if (spread) v.scene?.zoom(d / spread);
                spread = d;
            } else if (moved > 6) {
                setClass(c, "drag", true);
                v.scene?.drag(dx, dy);
            }
        });
        const up = (e) => {
            if (!touches.delete(e.pointerId)) return;
            setClass(c, "drag", false);
            if (e.type === "pointerup" && moved <= 6 && !touches.size && v.tags.length && !v.drop) {
                const i = v.at == null ? v.scene?.pick(e.clientX, e.clientY) ?? null : null;
                const k = i == null && v.at == null ? v.scene?.windowAt?.(e.clientX, e.clientY) ?? null : null;
                if (i != null) {
                    window.__nswsUIClick?.();
                    select(i);
                } else if (v.at != null) goTo(null);
                else if (k != null && e.pointerType !== "mouse") {
                    tip(k);
                    clearTimeout(v.tipOff);
                    v.tipOff = setTimeout(() => view === v && !v.tip?.pinned && tip(null), 3500);
                } else if (v.side) showSide(null);
            }
        };
        c.addEventListener("pointerup", up);
        c.addEventListener("pointercancel", up);
        c.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && tip(null));
        c.addEventListener("wheel", (e) => {
            e.preventDefault();
            v.scene?.zoom(Math.exp(-e.deltaY * 0.0012));
        }, { passive: false });
    }

    const typing = (n) => !!n?.matches?.("input,textarea,select,[contenteditable=true]");
    const swallow = (e) => {
        if (view && !document.querySelector("dialog[open]")) e.stopImmediatePropagation();
    };
    // The main menu is still there underneath, so Tab goes round inside the town.
    function tabAround(back) {
        const all = [...view.root.querySelectorAll("button")].filter((b) => !b.disabled && b.offsetParent && getComputedStyle(b).visibility !== "hidden");
        const at = all.indexOf(document.activeElement);
        if (!all.length || (at >= 0 && at !== (back ? 0 : all.length - 1))) return false;
        all[back ? all.length - 1 : 0].focus();
        return true;
    }
    function onKey(e) {
        // a window opened over the town keeps its own keys
        if (!view || typing(e.composedPath()[0]) || document.querySelector("dialog[open],.message-box-ui")) return;
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (e.key === "Escape") {
            e.preventDefault();
            if (view.gift) close();
            else if (view.drop) view.drop.skip();
            else if (view.at != null) goTo(null);
            else if (view.side) showSide(null);
            else close();
        } else if (step && !view.drop && !view.gift && view.mode) {
            e.preventDefault();
            select(((view.pick ?? (step > 0 ? -1 : 8)) + step + 8) % 8);
        } else if (e.key !== "Tab" && e.key !== "Enter" && e.key !== " " && !(e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key))) e.preventDefault();
        else if (e.key === "Tab" && tabAround(e.shiftKey)) e.preventDefault();
        else if (e.key === "Enter" || e.key === " " || e.key === "Tab") return void e.stopPropagation();
        else return;
        e.stopImmediatePropagation();
    }

    // ---------- the side panel ----------

    function select(i) {
        goTo(null);
        view.pick = i;
        showSide("track");
        view.scene?.focus(i);
    }

    function showSide(kind, quiet) {
        const v = view;
        if (v.side && v.side.kind === kind && kind !== "track" && !quiet) kind = null;
        const at = quiet ? v.side?.node.querySelector(".body")?.scrollTop : 0;
        if (kind && v.show) endShow();
        const from = v.side?.node.contains(document.activeElement) && !kind ? v.tags[v.pick] ?? { rank: v.rankBtn, prizes: v.prizeBtn, card: v.cardBtn }[v.side.kind] : null;
        v.side?.node.remove();
        v.side?.url && URL.revokeObjectURL(v.side.url);
        v.side = null;
        if (kind !== "track") {
            if (v.pick != null) v.scene?.focus(null);
            v.pick = null;
        }
        v.tags.forEach((t, i) => setClass(t, "on", v.pick === i));
        setClass(v.rankBtn, "on", kind === "rank");
        setClass(v.prizeBtn, "on", kind === "prizes");
        setClass(v.cardBtn, "on", kind === "card");
        if (kind) goTo(null);
        if (kind) {
            const node = el("div", "side"), bar = el("div", "bar"), body = el("div", "body");
            if (quiet) node.style.animation = "none";
            v.side = { kind, node, body };
            const title = el("h2", null, kind === "track" ? tracks()[v.pick].name : kind === "rank" ? "Ranking" : kind === "card" ? "Postcard" : "Rewards");
            bar.append(title, button("✕", () => showSide(null)));
            node.append(bar, body);
            v.root.append(node);
            (kind === "track" ? fillTrack : kind === "rank" ? fillRank : kind === "card" ? fillCard : fillPrizes)(v.side);
            if (at) body.scrollTop = at;
        }
        from?.focus({ preventScroll: true });
        inset();
    }

    const kv = (name, value) => {
        const row = el("div", "kv");
        const side = el("span");
        side.append(value);
        row.append(el("span", null, name), side);
        return row;
    };
    function lamps(n) {
        const box = el("span", "lamps");
        for (let i = 0; i < PER_TRACK; i++) box.append(el("i", i < n ? "on" : ""));
        box.setAttribute("aria-label", n + " of " + PER_TRACK);
        return box;
    }
    function runRow(rank, name, right, me) {
        const row = el("div", "run" + (me ? " me" : ""));
        row.append(el("span", null, "#" + rank), el("span", null, name), el("span", null, right));
        return row;
    }

    function fillTrack(side) {
        const i = view.pick, t = tracks()[i], { node, body } = side, best = bestOf(t.id);
        const pic = el("div", "pic");
        pic.style.backgroundImage = `url("${t.thumb}")`;
        pic.append(el("span", null, t.tier));
        const rank = el("span", null, "…");
        body.append(pic, kv("By", t.author), kv("Your time", best != null ? timeText(best) : "None yet"), kv("Your place", rank), kv("Windows you lit", (side.lamps = lamps(lightsOn(i)))));
        const medal = el("div");
        body.append(medal);
        window.__nswsRenderMedalBadge?.(medal, t.id, best != null ? best / 1000 : null);
        const list = el("div");
        body.append(el("h3", null, "Fastest runs"), list);
        const doing = el("div", "do"), race = button("Race", async (b) => {
            if (b.disabled) return;
            b.disabled = side.loading = true;
            b.textContent = "Loading…";
            let ok = false;
            try {
                ok = await window.__nswsRaceListed(t.id, () => view?.side === side);
            } catch (e) {
                console.warn("[Campaign] race:", e);
            }
            if (ok) return close(true);
            if (view?.side !== side) return;
            b.disabled = side.loading = false;
            b.textContent = "Race";
            window.__nswsMessageBox?.show("Failed to load track", "Ok", null);
        }, "main");
        doing.append(race, button("Leaderboard and replays", () => {
            close(true);
            window.__nswsOpenTrack?.(t.id);
        }));
        node.append(doing);
        race.focus({ preventScroll: true });
        loadBoard(t.id).then((d) => {
            if (view?.side !== side) return;
            const me = d.userEntry;
            setText(rank, me ? "#" + me.position.toLocaleString("en-US") + " of " + d.total.toLocaleString("en-US") : d.total ? "Nobody has a place until they finish. " + plural(d.total, "run", "runs") + " so far" : "Be the first to finish");
            if (!me) setText(rank, d.total ? "None yet, of " + d.total.toLocaleString("en-US") : "Nobody has finished it yet");
            d.entries.slice(0, 5).forEach((e, n) => list.append(runRow(n + 1, e.nickname, timeText(e.time.numberOfFrames), e.isSelf)));
            if (!d.entries.length) list.append(el("p", null, "No runs yet. Be the first."));
            // Driven on another device: the run comes here, as the track's own page does it.
            if (me && best == null) window.__nswsTrackBoard.restore?.(t.id)?.then?.((ok) => ok && view?.side === side && !side.loading && (paintNumbers(), showSide("track", true)), () => {});
            // A time from before the event, or one whose upload failed, still counts: send it now. So does one that
            // is on the board but never lit its window.
            const owed = me && myTrack(i)?.finished === false && !resent.has(t.id);
            if (owed) resent.add(t.id);
            if (live()) window.__nswsTrackBoard?.sync?.(t.id, owed ? null : me)?.then?.((r) => r && boards.delete(t.id), () => {});
        }, () => {
            if (view?.side !== side) return;
            setText(rank, "Couldn't load");
            list.append(el("p", null, "The leaderboard couldn't be loaded."));
        });
    }

    const boards = new Map(), resent = new Set();
    function loadBoard(id) {
        const had = boards.get(id);
        if (had && Date.now() - had.at < 20e3) return had.data;
        const data = Promise.resolve().then(() => window.__nswsTrackBoard.page(id, 0, 5));
        boards.set(id, { at: Date.now(), data });
        data.catch(() => boards.delete(id));
        return data;
    }

    function fillRank(side) {
        const { body } = side, me = (window.__nswsTrackBoard?.profile?.()?.nickname ?? "").trim();
        body.append(el("p", null, "Points for your place on each of the 8 tracks, added up."));
        const list = el("div");
        list.append(el("p", null, "Loading…"));
        body.append(list);
        Promise.resolve().then(() => window.__nswsStandingsLive(WEEK)).then(({ sorted }) => {
            if (view?.side !== side) return;
            list.textContent = "";
            if (!sorted.length) list.append(el("p", null, "Nobody has finished a track yet."));
            const mineAt = sorted.findIndex(([name]) => name === me);
            sorted.slice(0, 50).forEach(([name, points], n) => list.append(runRow(n + 1, name, points.toLocaleString("en-US"), n === mineAt)));
            if (mineAt >= 50) list.append(runRow(mineAt + 1, me, sorted[mineAt][1].toLocaleString("en-US"), true));
        }, () => {
            if (view?.side !== side) return;
            list.textContent = "";
            list.append(el("p", null, "The ranking couldn't be loaded."));
        });
    }

    function fillPrizes(side) {
        const { body } = side, owned = window.__nswsTags?.state?.()?.owned ?? [], got = new Set([...owned, ...(mine?.tags ?? [])]);
        body.append(el("p", null, "Roles you can only earn before the event ends. You keep them for good, and wear them from Garage → Roles."));
        for (const [id, which] of TAGS) {
            const tag = window.__nswsTags?.catalog?.find((t) => t.id === id), done = typeof which === "function" ? tracks().filter((t, i) => which(i) && finished(i)).length : 0;
            const box = el("div", "prize"), line = el("div", "line");
            line.append(window.__nswsTags?.chip?.(id) ?? el("span", null, tag?.label ?? id), el("span", null, got.has(id) ? "Yours" : which === "drop" ? "At the opening" : which ? done + " / 4" : Math.min(GOAL, town.lit).toLocaleString("en-US") + " / " + GOAL.toLocaleString("en-US")));
            box.append(line, el("small", null, tag?.need ?? ""));
            body.append(box);
        }
        body.append(el("h3", null, "The town"));
        STEPS.forEach(([at, what], i) => {
            const when = town.reached[i];
            body.append(kv(what, town.lit >= at ? (when ? new Date(when).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "Done") : at.toLocaleString("en-US") + " windows"));
        });
        body.append(el("p", null, "Your first finish on a track lights a window, and so do your next two better times on it."));
    }

    // ---------- the postcard ----------

    function nickname() {
        try {
            const slot = parseInt(localStorage.getItem("polytrack_v5_prod_user_slot") ?? "0", 10);
            const nick = JSON.parse(localStorage.getItem("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)))?.nickname;
            return typeof nick === "string" ? nick.trim() : "";
        } catch (e) {
            return "";
        }
    }
    const picture = (src) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
    async function drawCard() {
        const W = 1920, H = 1080, town3d = view.scene?.snapshot?.(W, H);
        if (!town3d) return null;
        const c = el("canvas"), x = c.getContext("2d"), n = myLights(), done = tracks().filter((t, i) => finished(i)).length;
        c.width = W;
        c.height = H;
        x.drawImage(town3d, 0, 0, W, H);
        const logo = await picture("images/logo.svg");
        await document.fonts?.ready;
        x.fillStyle = "#112052";
        x.beginPath();
        x.moveTo(0, H - 190);
        x.lineTo(W, H - 190);
        x.lineTo(W, H);
        x.lineTo(0, H);
        x.fill();
        x.fillStyle = "#f0b232";
        x.fillRect(0, H - 190, W, 6);
        const write = (text, px, left, y, align = "left", alpha = 1) => {
            x.globalAlpha = alpha;
            x.fillStyle = "#fff";
            x.textAlign = align;
            x.textBaseline = "alphabetic";
            for (x.font = `italic ${px}px ForcedSquare, Arial, sans-serif`; x.measureText(text).width > W * 0.6 && px > 20; ) x.font = `italic ${--px}px ForcedSquare, Arial, sans-serif`;
            x.fillText(text, left, y);
            x.globalAlpha = 1;
        };
        const name = nickname();
        write(n ? (name ? name + " lit " : "I lit ") + plural(n, "window", "windows") : "The holiday town", 68, 56, H - 100);
        write((n ? done + " of 8 landmarks. " : "") + Math.min(GOAL, town.lit).toLocaleString("en-US") + " of " + GOAL.toLocaleString("en-US") + " windows lit by everyone", 34, 56, H - 44, "left", 0.85);
        const lh = 104, lw = logo?.naturalWidth ? lh * (logo.naturalWidth / logo.naturalHeight) : 0;
        if (lw) x.drawImage(logo, W - 56 - lw, H - 172, lw, lh);
        write("Holiday Campaign, " + new Date(now()).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }), 30, W - 56, H - 30, "right", 0.85);
        return new Promise((resolve) => c.toBlob(resolve, "image/png"));
    }
    function fillCard({ body }) {
        const frame = el("img", "card"), row = el("div", "row2"), note = el("p", null, myLights() ? "Your windows shine in the town with your name on them. Send it to a friend." : "The town as it is right now. Finish a track and one of the windows gets your name.");
        frame.alt = "";
        body.append(frame, row, note);
        const v = view, side = v.side;
        // after the panel has been painted: the picture takes a moment
        setTimeout(async () => {
            let blob = null;
            try {
                blob = view === v && (await drawCard());
            } catch (e) {
                console.warn("[Campaign] postcard:", e);
            }
            if (view !== v || v.side !== side) return;
            if (!blob) return setText(note, "This device couldn't draw the postcard.");
            const url = (side.url = URL.createObjectURL(blob)), file = "holiday-town.png";
            frame.src = url;
            frame.alt = "Your postcard";
            if (navigator.clipboard?.write && window.ClipboardItem) row.append(button("Copy image", () => navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).then(
                () => setText(note, "Copied! Paste it into Discord or a chat."), () => setText(note, "Your browser wouldn't copy the image. Save it instead."))));
            row.append(button("Save image", () => {
                const a = el("a");
                a.href = url;
                a.download = file;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setText(note, "Saved.");
            }));
            const share = new File([blob], file, { type: "image/png" });
            if (navigator.canShare?.({ files: [share] }) && matchMedia("(pointer:coarse)").matches) row.append(button("Share", () => navigator.share({ files: [share] }).catch(() => {})));
        }, 60);
    }

    // ---------- opening and closing ----------

    function open(trackId) {
        if (over()) return;
        const v = build(), i = trackId ? indexOf(trackId) : -1, news = pending;
        turnedDown = false;
        pending = null;
        setClass(v.root, "quiet", false);
        v.scene?.scene("idle");
        askTown(news ? 0 : 20e3);
        askMine();
        if (mode() === "live" && i >= 0) {
            v.pick = i;
            showSide("track");
            v.scene?.focus(i);
        }
        if (news) celebrate(news);
        else sync();
        paintNumbers();
        inset();
    }

    // Shows what the race just did to the town, from how it was before.
    function celebrate(n) {
        const v = view, from = Math.max(0, Math.min(GOAL, n.lit - n.lights)), to = Math.min(GOAL, n.lit);
        const crossed = STEPS.find(([at]) => from < at && n.lit >= at);
        const was = tracks().map((t, i) => finished(i) && !(n.first && i === n.i));
        v.held = true;
        v.fresh = n.window;
        goTo(null);
        sync({ lit: was, windows: from, step: STEPS.filter(([at]) => from >= at).length });
        setTimeout(() => {
            if (view !== v) return;
            if (n.first) v.scene?.light(n.i);
            if (to > from) v.scene?.lightWindows(from, to);
            bell(0);
            setTimeout(() => bell(4), 130);
            setTimeout(() => bell(7), 260);
            cheer(n.first ? tracks()[n.i].name + " is lit" : "You lit another window", n.window ? "Window " + n.window.toLocaleString("en-US") + " of " + GOAL.toLocaleString("en-US") + " has your name on it now" : "The town already has all its windows lit");
            setTimeout(() => {
                v.held = false;
                v.fresh = null;
                if (view !== v) return;
                sync();
                // then over to the window that is theirs now, and back
                if (!n.window || crossed || v.pick !== n.i && v.pick != null || v.drop || v.show) return;
                goTo(n.window - 1);
                setTimeout(() => view === v && v.at === n.window - 1 && goTo(null), 5200);
            }, n.first ? 2600 : 1200);
        }, 900);
        if (crossed) setTimeout(() => {
            if (view !== v) return;
            if (v.show) {
                if (crossed[0] !== GOAL) return;
                endShow();
            }
            goTo(null);
            if (v.pick === n.i && !v.side?.loading) showSide(null);
            cheer(crossed[1], crossed[0].toLocaleString("en-US") + " windows lit");
            v.scene?.scene(crossed[0] === GOAL ? "finale" : "idle");
        }, 3200);
    }

    // The main menu is still there underneath. `leaving`: a race or a track's page opens instead.
    function close(leaving) {
        const v = view;
        if (!v) return;
        view = null;
        cancelAnimationFrame(v.raf);
        v.drop?.end();
        song.stop(0.4);
        removeEventListener("keydown", onKey, true);
        removeEventListener("keyup", swallow, true);
        try {
            v.scene?.dispose();
        } catch (e) {
            console.warn("[Campaign] town:", e);
        }
        v.root.remove();
        document.body.classList.remove("nsws-camp-on");
        if (leaving !== true) v.back?.isConnected && v.back.focus?.({ preventScroll: true });
    }

    // ---------- the song ----------

    let audio = null, audioLevel = 0, audioOn = false;
    const song = (() => {
        let buffer = null, loading = null, node = null, gain = null, startedAt = 0, kind = null, before = null, intro = null;
        const get = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("HTTP " + r.status)))).then((b) => audio.context.decodeAudioData(b));
        function load() {
            if (buffer || loading || !audio?.context) return loading ?? Promise.resolve(buffer);
            return loading = get(SONG.url).then((b) => (buffer = b), (e) => {
                loading = null;
                throw e;
            });
        }
        // The part under the rewind, only fetched by those who are about to see it.
        const loadIntro = () => (before || !audio?.context ? Promise.resolve(before) : (loadIntro.busy ??= get(REWIND_SONG).then((b) => (before = b), (e) => {
            loadIntro.busy = null;
            throw e;
        })));
        // from is seconds into the drop song. Below 0 the rewind's music leads up to it.
        function start(what, from) {
            if (!buffer || !audio?.context || !audio.destinationMaster) return false;
            stop(0.05);
            const ctx = audio.context;
            gain = ctx.createGain();
            gain.gain.value = 0;
            kind = what;
            gain.gain.linearRampToValueAtTime(level(), ctx.currentTime + (what === "bed" ? 1.5 : 0.02));
            node = ctx.createBufferSource();
            node.buffer = buffer;
            node.loop = true;
            node.loopStart = SONG.loopStart;
            node.loopEnd = SONG.loopEnd;
            node.connect(gain).connect(audio.destinationMaster);
            const lead = 0.06;
            if (from < 0) {
                startedAt = ctx.currentTime + lead - from;
                if (before) playIntro(startedAt - REWIND, REWIND + from, gain);
                node.start(startedAt, 0);
                return true;
            }
            node.start(ctx.currentTime + lead, from ? from + lead : what === "drop" ? 0 : what === "show" ? LEAD : SONG.loopStart);
            startedAt = ctx.currentTime + lead - (from ? from + lead : 0);
            return true;
        }
        function playIntro(at, skip, out) {
            intro = audio.context.createBufferSource();
            intro.buffer = before;
            intro.connect(out);
            intro.start(at + skip, skip);
        }
        // Before midnight, with YouTube out of reach: the rewind has its music, then the bells count down.
        function alone(from) {
            if (!before || node || intro || !audio?.context || !audio.destinationMaster) return;
            const ctx = audio.context, g = ctx.createGain();
            g.gain.value = level();
            g.connect(audio.destinationMaster);
            playIntro(ctx.currentTime + 0.05 - from, from, g);
            const mine = intro;
            mine.follow = () => g.gain.setTargetAtTime(level(), ctx.currentTime, 0.15);
            mine.stopAll = () => {
                g.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
                mine.stop(ctx.currentTime + 0.5);
            };
            mine.onended = () => {
                g.disconnect();
                if (intro === mine) intro = null;
            };
        }
        function stopAlone() {
            intro?.stopAll?.();
            intro = null;
        }
        const level = () => (audioOn ? audioLevel * (view?.drop || view?.show ? 1 : 0.7) : 0);
        function stop(fade) {
            stopAlone();
            if (!node) return;
            const n = node, g = gain, ctx = audio?.context;
            node = gain = kind = null;
            if (!ctx) return;
            g.gain.cancelScheduledValues(ctx.currentTime);
            g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3 + 0.001);
            n.stop(ctx.currentTime + fade + 0.05);
            setTimeout(() => g.disconnect(), fade * 1000 + 300);
        }
        return {
            load, loadIntro, alone, start, stop,
            playing: () => !!node,
            leading: () => !!intro,
            // seconds since the drop song began, by the sound card's clock
            time: () => (node && kind === "drop" ? audio.context.currentTime - startedAt : null),
            follow() {
                intro?.follow?.();
                if (gain && audio?.context) gain.gain.setTargetAtTime(level(), audio.context.currentTime, 0.15);
            },
        };
    })();

    function bell(semis) {
        const ctx = audio?.context;
        if (!ctx || !audioOn || !(audioLevel > 0) || ctx.state !== "running") return;
        const t = ctx.currentTime, out = ctx.createGain();
        out.gain.value = 0.25 * audioLevel;
        out.connect(audio.destinationMaster);
        for (const [ratio, peak, hold] of [[1, 0.4, 1.6], [2.756, 0.1, 0.5], [5.4, 0.04, 0.2]]) {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = 1046.5 * Math.pow(2, semis / 12) * ratio;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(peak, t + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0004, t + hold);
            o.connect(g).connect(out);
            o.start(t);
            o.stop(t + hold + 0.02);
        }
        setTimeout(() => out.disconnect(), 2000);
    }

    // Every frame of the game's music update. True: the menu's theme and the holiday bells stay quiet.
    let bedAt = 0;
    function audioFrame(a, on, volume) {
        audio = a;
        audioOn = on;
        audioLevel = volume;
        if (!view) return false;
        // Holiday effects turned off: the town is quiet too, but a present the player opens still plays.
        if (!dressed() && !view.drop && !view.gift) {
            song.stop(0.4);
            return false;
        }
        song.follow();
        // the town's own quiet music, once the drop is over
        if (on && !view.drop && !view.gift && view.mode && !song.playing() && performance.now() - bedAt > 4000 && a.context?.state === "running") {
            bedAt = performance.now();
            song.load().then(() => view && !view.drop && !view.gift && !song.playing() && song.start("bed"), () => {});
        }
        return true;
    }

    // ---------- the drop ----------

    function preload(url = VIDEO) {
        const v = document.createElement("video");
        v.muted = true;
        v.playsInline = true;
        v.preload = "auto";
        v.src = url;
        v.load();
        return v;
    }

    // One timeline for both ways in. clock() is seconds since the countdown hit zero (midnight), or since the song began;
    // the rewind runs before that, from start seconds on. again() starts the clock at zero.
    function startDrop({ clock, video, rewind, midnight, start = -REWIND, again }) {
        const v = build(), box = el("div", "drop"), flash = el("div", "flash"), name = el("div", "name"), title = el("b"), sub = el("span"), big = el("div", "big");
        setClass(v.root, "quiet", true);
        name.append(title, sub);
        name.style.display = big.style.display = "none";
        const still = el("div", "still");
        video.className = "";
        rewind.className = "";
        box.append(rewind, video, still, name, big, flash);
        const skip = button("Skip", () => v.drop?.skip(), "skip");
        v.root.append(box, skip);
        v.scene?.scene("dark");
        let shot = -1, beatAt = -99, phase = "wait", bar = -1, useVideo = null, second = null, back = null, seen = null;
        const show = (node, on) => (node.style.display = on ? "" : "none");
        const hit = (node) => {
            node.classList.remove("hit");
            void node.offsetWidth;
            node.classList.add("hit");
        };
        const boom = (power) => {
            v.scene?.beat(power);
            if (calm.matches) return;
            flash.animate([{ opacity: 0.75 * power }, { opacity: 0 }], { duration: 420, easing: "ease-out" });
        };
        const number = (text, small) => {
            big.textContent = text;
            if (small) big.append(el("small", null, small));
            show(big, true);
            hit(big);
        };
        const play = (node, at) => {
            node.currentTime = at;
            node.play().catch(() => (useVideo = false));
            node.className = "on";
        };
        const keepUp = (node, at, t) => {
            if (!useVideo || Math.abs(node.currentTime - at) <= 0.12 || t - beatAt <= 0.5 || node.seeking) return;
            beatAt = t;
            node.currentTime = at + 0.03;
        };
        function endRewind() {
            rewind.pause();
            rewind.className = still.className = "";
            show(name, false);
            show(big, false);
            back = "over";
            shot = -1;
            beatAt = -99;
        }
        // at: seconds into the rewind
        function rewinding(at) {
            if (back !== "on") {
                back = "on";
                useVideo = !calm.matches && rewind.readyState >= 3 && !rewind.error;
                if (useVideo) play(rewind, at);
                v.scene?.set({ clock: "2026" });
                if (midnight && audioOn && audio?.context?.state === "running" && !song.playing() && window.__nswsHolidays?.songFailed?.()) song.alone(at);
            }
            keepUp(rewind, at, at);
            const k = YEAR.findLastIndex(([, from]) => at >= from - 0.008);
            if (k < 0) {
                const text = "2026", small = MONTHS[Math.min(MONTHS.length - 1, Math.floor((at / YEAR[0][1]) * MONTHS.length))];
                if (seen === small) return;
                seen = small;
                big.textContent = text;
                big.append(el("small", null, small));
                show(big, true);
                return;
            }
            if (k === shot) return;
            shot = k;
            const [week, , track, month] = YEAR[k];
            if (big.style.display !== "none") show(big, false), boom(0.45);
            if (!useVideo) {
                const thumb = window.__nswsTracksForWeek?.(week)?.find((t) => t.name.replace(/^\d+ - /, "") === track)?.thumb;
                still.className = "still";
                void still.offsetWidth;
                still.style.backgroundImage = thumb ? `url("${thumb}")` : "";
                still.className = "still on";
            }
            title.textContent = "Week " + week;
            sub.textContent = month;
            show(name, true);
            hit(name);
        }
        function finale() {
            phase = "reveal";
            video.pause();
            video.className = still.className = "";
            show(name, false);
            show(big, false);
            store.set(SEEN, "1");
            layoutMode();
            sync();
            boom(1);
            v.scene?.scene("reveal");
            const t = el("div", "title");
            t.append(el("b", null, "Holiday Campaign"), el("span", null, "8 tracks, 30 days, one dark town. Every finish lights it up."));
            box.append(t);
        }
        const drop = {
            tick() {
                const t = clock();
                if (t == null) return;
                // Midnight has the New Year song. Without it (turned off, or YouTube out of reach) our own takes over.
                if (midnight && t > 0.1 && t < LEAD + TRAILER && audioOn && audio?.context?.state === "running" && !song.playing() && !window.__nswsHolidays?.songRefused?.()) song.start("drop", t);
                if (midnight && t >= LEAD + TRAILER && phase !== "trailer" && phase !== "reveal") {
                    // The tab was away for all of it: the present brings it back.
                    drop.end();
                    return openGift();
                }
                if (t < 0) {
                    const at = t - start;
                    if (at >= 0 && at < REWIND && back !== "over") return rewinding(at);
                    if (back === "on") endRewind();
                    if (!midnight) return;
                    const s = Math.ceil(-t);
                    if (s === second) return;
                    second = s;
                    v.scene?.set({ clock: s > 60 ? towerText(s * 1000) : String(s) });
                    if (s <= 10) {
                        number(String(s));
                        bell(s > 3 ? 0 : 7);
                        v.scene?.beat(0.25);
                    }
                    return;
                }
                if (back === "on") endRewind();
                if (t < LEAD) {
                    const b = Math.floor(t / BAR);
                    if (b === bar) return;
                    bar = b;
                    const first = phase !== "lead";
                    phase = "lead";
                    if (midnight) {
                        if (first) {
                            number("2027", "Happy New Year!");
                            boom(1);
                            v.scene?.set({ clock: "2027" });
                        }
                        v.scene?.firework(b ? 5 : 12);
                    } else {
                        v.scene?.set({ clock: String(4 - b) });
                        number(String(4 - b));
                        v.scene?.beat(0.2 + b * 0.15);
                    }
                    return;
                }
                if (t < LEAD + TRAILER) {
                    const at = t - LEAD, k = Math.min(7, Math.floor(at / BAR));
                    if (phase !== "trailer") {
                        phase = "trailer";
                        show(big, false);
                        useVideo = video.readyState >= 3 && !video.error;
                        if (useVideo) play(video, at);
                    }
                    keepUp(video, at, t);
                    if (k !== shot) {
                        shot = k;
                        const tr = tracks()[k];
                        if (!useVideo) {
                            still.className = "still";
                            void still.offsetWidth;
                            still.style.backgroundImage = `url("${tr.thumb}")`;
                            still.className = "still on";
                        }
                        title.textContent = tr.name;
                        sub.textContent = tr.tier;
                        show(name, true);
                        hit(name);
                        boom(0.45);
                    }
                    return;
                }
                if (phase !== "reveal") finale();
                else if (t > LEAD + TRAILER + 6.5) drop.done();
            },
            skip() {
                // The first press only passes the rewind: what comes after it is the drop.
                if (back === "on") {
                    endRewind();
                    song.stop(0.2);
                    return again?.();
                }
                if (now() < FROM) return close();
                store.set(SEEN, "1");
                drop.done(true);
            },
            done(skipped) {
                if (v.drop !== drop) return;
                drop.end();
                if (skipped) song.stop(0.6);
                layoutMode();
                open();
                (v.tags[0] ?? v.root).focus?.({ preventScroll: true });
            },
            end() {
                v.drop = null;
                for (const n of [video, rewind]) {
                    n.pause();
                    n.removeAttribute("src");
                    n.load();
                }
                box.remove();
                skip.remove();
            },
        };
        v.drop = drop;
        return drop;
    }

    const GIFT = `<svg viewBox="0 0 300 290" aria-hidden="true"><path fill="#7d1822" d="M150 290 38 246V126l112 40z"/><path fill="#b3222e" d="m150 290 112-44V126l-112 40z"/><path fill="#e3e9f8" d="m82 263-25-10V133l25 9zM218 263l25-10V133l-25 9z" opacity="0"/><path fill="#cfd8ef" d="m108 273-28-11V141l28 10z"/><path fill="#fff" d="m192 273 28-11V141l-28 10z"/><g class="lid"><path fill="#8f1c27" d="M150 178 26 134v-32l124 44z"/><path fill="#c92835" d="m150 178 124-44v-32l-124 44z"/><path fill="#e2414d" d="M150 146 26 102l124-42 124 42z"/><path fill="#cfd8ef" d="m110 164-32-11v-32l32 11z"/><path fill="#fff" d="m190 164 32-11v-32l-32 11z"/><path fill="#fff" d="m78 121 124-43 32 11-124 43z"/><path fill="#dfe6f7" d="M222 121 98 78 66 89l124 43z"/><path fill="#fff" d="M150 92 92 72 78 26l40-8 32 46z"/><path fill="#cfd8ef" d="m150 92 58-20 14-46-40-8-32 46z"/><path fill="#eef2fc" d="m134 96 16-34 16 34-16 8z"/></g></svg>`;

    // The first visit after the event opened. A click is also what lets the browser play sound.
    function openGift() {
        if (view?.gift) return;
        const v = build();
        setClass(v.root, "quiet", true);
        v.scene?.scene("dark");
        v.scene?.set({ clock: "" });
        const video = preload(), rewind = preload(REWIND_VIDEO), gift = el("div", "gift"), box = el("button", "box"), later = button("Later", () => close(), "skip");
        box.innerHTML = GIFT;
        box.setAttribute("aria-label", "Open the present");
        gift.append(box, el("p", null, "Something came for you. Open it!"));
        v.root.append(gift, later);
        v.gift = gift;
        due = false;
        box.focus({ preventScroll: true });
        song.load().catch(() => {});
        song.loadIntro().catch(() => {});
        box.addEventListener("click", async () => {
            if (gift.classList.contains("open")) return;
            window.__nswsUIClick?.();
            gift.classList.add("open");
            later.remove();
            const t0 = performance.now();
            try {
                audio?.context?.state === "suspended" && audio.context.resume?.();
                await Promise.race([Promise.allSettled([song.load(), song.loadIntro()]), new Promise((r) => setTimeout(r, 2500))]);
            } catch (e) {}
            if (view !== v) return;
            const wait = 350 - (performance.now() - t0);
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            if (view !== v) return;
            setTimeout(() => gift.remove(), 600);
            v.gift = null;
            let sound, began;
            const go = (from) => {
                sound = audioOn && audio?.context?.state === "running" && song.start("drop", from);
                began = performance.now() - from * 1000;
            };
            go(-REWIND);
            startDrop({ clock: () => (sound ? song.time() : null) ?? (performance.now() - began) / 1000, video, rewind, again: () => go(0) });
        });
        window.__nswsMenuPromptShown = true;
    }

    // ---------- when it happens ----------

    // Anything lying over the middle of the menu that takes clicks, such as the Competitions window.
    function covered() {
        const n = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        return !!n && n !== document.body && n !== document.documentElement && n.tagName !== "CANVAS" && !n.closest("#ui");
    }
    function menuIdle() {
        const m = document.querySelector(".menu-ui > .main-buttons-container");
        if (window.__nswsCupApp?.inCup?.() || covered()) return false;
        return document.visibilityState === "visible" && !typing(document.activeElement) && !!m?.offsetParent && !m.classList.contains("hidden") &&
            !document.querySelector("dialog[open], .message-box-ui, #nsws-update-bg, #nsws-tutorial, #nsws-tour, .device-preset-ui, #nrc-overlay, #nmc-overlay, #nsws-hol, #nsws-wrapped, #nsws-changelog, #nsws-bingo, #nsws-share, #nsws-feedback, #nsws-grind, #nsws-crate, #nsws-profile, #nsws-music, #nsws-ref, #nsws-chat-lightbox, .nc-modal, #nsws-editor:not(.hidden), .nt-host:not([hidden])") &&
            !["nsws-standings-overlay"].some((id) => document.getElementById(id)?.style.display === "flex");
    }

    // With the holiday effects turned off nothing opens by itself. The present is there when the player opens the campaign.
    const dressed = () => window.__nswsHolidays?.effects?.() !== false;
    let midnightDone = now() >= FROM, countVideo = null, yearVideo = null, turnedDown = false, idleSince = 0, told = false, wasLive = live(), due = false, racing = 0, warm = false;
    function countdown() {
        const ms = FROM - now();
        if (midnightDone || ms > DARK_MS || document.visibilityState !== "visible") return;
        if (ms <= 0) midnightDone = true;
        if (view?.drop || turnedDown) return;
        if (!dressed()) return;
        // In a race, a cup or a menu: nothing gets interrupted. The present waits on the main menu.
        if (!view && (ms < 1500 || !menuIdle())) return;
        if (view && !view.mode && ms < 0) return;
        const video = countVideo ?? preload();
        const rewind = yearVideo ?? preload(REWIND_VIDEO);
        countVideo = yearVideo = null;
        window.__nswsMenuPromptShown = true;
        song.load().catch(() => {});
        if (!window.__nswsHolidays?.songRefused?.()) song.loadIntro().catch(() => {});
        const v = build();
        if (v.side) showSide(null);
        startDrop({ clock: () => (now() - FROM) / 1000, video, rewind, midnight: true, start: REWIND_AT });
        const end = v.drop.end;
        v.drop.end = () => {
            if (now() < FROM) turnedDown = true;
            end();
        };
    }

    function toast(big, small) {
        let t = document.getElementById("nsws-camp-toast");
        if (!t) {
            t = el("div");
            t.id = "nsws-camp-toast";
            document.body.appendChild(t);
        }
        t.textContent = "";
        t.append(el("b", null, big), small);
        void t.offsetWidth;
        t.classList.add("show");
        clearTimeout(t._t);
        t._t = setTimeout(() => t.classList.remove("show"), 6000);
    }

    // FRONT ROW, for everyone on the site when it opens, whatever they are doing there. The requests are spread out so they
    // don't all land at once, and the news waits until the drop is over.
    let here = false;
    function frontRow() {
        const t = now() - FROM;
        if (here || t < 0 || t > 2 * 60e3) return;
        here = true;
        setTimeout(askFrontRow, 1500 + Math.random() * 14e3);
    }
    async function askFrontRow() {
        const tags = window.__nswsTags, token = tags?.profileToken?.(), reply = token ? await tags.api("campaign/here", { userToken: token }) : null;
        if (reply?.status !== 200) {
            if (now() - FROM < 7 * 60e3) setTimeout(askFrontRow, 10e3 + Math.random() * 20e3);
            return;
        }
        const tell = () => (view?.drop || view?.gift ? setTimeout(tell, 1000) : tags.profileToken() === token && tags.apply(reply.data));
        tell();
    }

    // The server's answer to a run on one of the tracks.
    function uploaded(trackId, c) {
        const i = indexOf(trackId);
        if (i < 0 || !c) return;
        boards.delete(trackId);
        const lights = c.lights > 0 ? c.lights : 0;
        if (Number.isFinite(c.lit)) town.lit = Math.max(town.lit, c.lit);
        const known = myTrack(i);
        if (known) {
            known.finished = true;
            known.lights = Math.max(known.lights ?? 0, c.mine ?? 0);
            if (c.window > 0 && Array.isArray(mine.windows) && !mine.windows.includes(c.window)) mine.windows.push(c.window);
        }
        if (lights) {
            pending = { i, lights: lights + (pending?.i === i ? pending.lights : 0), lit: c.lit, window: c.window || null, first: !!c.firstFinish || (pending?.i === i && pending.first) };
            if (view) {
                const n = pending;
                pending = null;
                celebrate(n);
            } else toast(c.firstFinish ? "You lit " + tracks()[i].name : "You lit a window", c.window ? "Window " + c.window.toLocaleString("en-US") + " of " + GOAL.toLocaleString("en-US") + " in the town" : "The town already has all its windows lit");
            window.__nswsTags?.refresh?.()?.catch?.(() => {});
            if (view?.side?.kind === "track" && view.pick === i && !view.side.loading) showSide("track", true);
        }
        paintNumbers();
    }

    function tick() {
        if (over()) {
            for (const b of bars) b.remove();
            bars.clear();
            if (view) close();
            return;
        }
        if (document.visibilityState !== "visible") return;
        frontRow();
        for (const b of bars) b.isConnected && paintBar(b);
        // A cup can start its race from under the town.
        racing = view && document.querySelector(".game-ui") ? racing + 1 : 0;
        if (racing > 1) return close(true);
        const ms = FROM - now();
        // The town's model is built in small steps while the menu has nothing else to do, so opening it is quick.
        if (!warm && !view && ms < 3600e3 && menuIdle()) {
            warm = true;
            const low = matchMedia("(pointer:coarse)").matches, make = window.__nswsCampaignTown?.warm;
            const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 30));
            const go = safe(() => {
                if (view || !make) return;
                if (document.querySelector(".game-ui")) return void (warm = false);
                if (!make(low, performance.now() + 6)) idle(go, { timeout: 1000 });
            });
            idle(go, { timeout: 4000 });
        }
        // A device clock that ran ahead was only corrected after the page had loaded.
        if (ms > 0) wasLive = midnightDone = false;
        if (ms > 0 && ms < 5 * 60e3 && !countVideo && dressed() && menuIdle()) {
            countVideo = preload();
            yearVideo = preload(REWIND_VIDEO);
        }
        if (live() && !wasLive) {
            wasLive = true;
            midnightDone = true;
            town.at = 0;
            // Whatever was shown before midnight, the present still gets its turn.
            due = !view?.gift;
            if (view && !view.drop && !view.gift) store.get(SEEN) || view.mode ? layoutMode() : openGift();
            else if (!view && !told) {
                told = true;
                if (dressed() && document.querySelector(".game-ui")) toast("The Holiday Campaign is open", "It's waiting on the main menu");
            }
        }
        if (view) {
            if (!view.drop && !view.gift) {
                setText(view.left, live() ? leftText(UNTIL - now()) + " left" : leftText(ms) + " to go");
                const show = nextShow() - now();
                if (view.mode && live()) setText(view.showLine, view.show ? "Fireworks show now" : "Fireworks show in " + shortText(show));
                view.scene?.set({ flakes: dressed(), clock: live() && dressed() && show < 60e3 ? String(Math.ceil(show / 1000)) : towerText(live() ? UNTIL - now() : ms) });
            }
            if (view.mode) {
                // Every open town counts against the server's free daily requests, so one left open asks less often.
                askTown(performance.now() - view.since < 10 * 60e3 ? 120e3 : 6 * 60e3);
                paintNews();
                askNames();
            }
        } else if (live() && !store.get(SEEN) && (due || !window.__nswsMenuPromptShown) && dressed() && menuIdle()) {
            idleSince ||= performance.now();
            if (performance.now() - idleSince > 900) openGift();
        } else idleSince = 0;
    }

    const style = el("style");
    style.id = "nsws-camp-style";
    style.textContent = CSS;
    document.head.appendChild(style);
    const safe = (f) => () => {
        try {
            f();
        } catch (e) {
            // the game shows an error screen for anything thrown
            console.warn("[Campaign]", e);
        }
    };
    setInterval(safe(tick), 500);
    setInterval(safe(countdown), 100);
    addEventListener("resize", () => view && (view.scene?.resize(), view.tags.forEach((t) => (t._w = null)), inset()));
    window.addEventListener("nsws-holidays", () => bars.forEach((b) => b.isConnected && paintBar(b)));
    window.addEventListener("nsws-account", () => view && paintNumbers());

    window.__nswsCampaign = {
        week: WEEK,
        now,
        open,
        menuBar,
        uploaded,
        active: () => !over(),
        live,
        owns: (id) => !over() && (live() || preview) && indexOf(id) >= 0,
        covers: () => isOpen(),
        dropping: () => !!view?.drop || !!view?.gift,
        audio: audioFrame,
        ...(local && { test: { town, names, view: () => view, show: startShow, goTo, gift: openGift, song, setMine: (m) => ((mine = m), (mineFor = window.__nswsAccounts?.profileToken?.()), sync(), paintNumbers()) } }),
    };
})();

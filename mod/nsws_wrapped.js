// 2026 Wrapped: the player's car drives one road through the year, and every stop is something by the roadside with one of
// their numbers on it. The numbers are one answer a day from the Worker (nsws/wrapped/me) and the site's own files in
// data/wrapped26. Drawn with the game's three.js on a canvas of its own; without WebGL it is plain slides.
(function () {
    "use strict";
    if (window.top !== window) return;
    const YEAR = 2026;
    const UNTIL = Date.UTC(YEAR + 1, 0, 31);
    const DATA = "data/wrapped26/";
    const CACHE = "nsws_wrapped26:", SEEN = "nsws_wrapped26_seen";
    const DAY = 86400e3;
    const SITE = "notweeklyshorts.github.io";
    const GOLD = "#f0b232", NAVY = "#112052", RED = "#d8323c";
    const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    // Local testing only, as in mod/nsws_holidays.js: ?newyear=90 ends the year 90 seconds after the page loads.
    const testIn = local ? parseFloat(new URLSearchParams(location.search).get("newyear")) : NaN;
    const YEAR_END = Number.isFinite(testIn) ? Date.now() + testIn * 1000 : Date.UTC(YEAR + 1, 0, 1);
    const now = () => window.__nswsHolidays?.now?.() ?? Date.now();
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
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k;
    const smooth = (a, b, v) => {
        const k = clamp((v - a) / (b - a), 0, 1);
        return k * k * k * (k * (k * 6 - 15) + 10);
    };
    const num = (n) => Math.round(n).toLocaleString("en-US");
    const plural = (n, one, many) => num(n) + " " + (Math.round(n) === 1 ? one : many);
    const ordinal = (n) => num(n) + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
    function spent(seconds) {
        const s = Math.floor(seconds), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
        return h ? num(h) + " h" + (m && h < 100 ? " " + m + " min" : "") : m ? m + " min" : s + " s";
    }
    function lap(frames) {
        const m = Math.floor(frames / 60000), s = (frames % 60000) / 1000;
        return m ? m + ":" + s.toFixed(3).padStart(6, "0") : s.toFixed(3);
    }
    const dayText = (ms) => {
        const d = new Date(ms);
        return MONTHS[d.getUTCMonth()] + " " + d.getUTCDate() + (d.getUTCFullYear() === YEAR ? "" : ", " + d.getUTCFullYear());
    };
    const keyDay = (key) => dayText(Date.parse(key + "T12:00:00Z"));
    // "3 - maze" is the week's third track.
    const plain = (name) => String(name ?? "").replace(/^\s*(?:CM|NY|\d+)\s*-\s*/, "").trim() || String(name ?? "");

    // ---------- the numbers ----------

    const token = () => window.__nswsAccounts?.profileToken?.() ?? null;
    function profile() {
        try {
            return window.__nswsCup?.services?.().profiles?.getCurrentUserProfile?.() ?? null;
        } catch (e) {
            return null;
        }
    }
    function nickname() {
        const p = profile();
        if (typeof p?.nickname === "string") return p.nickname.trim();
        try {
            const slot = parseInt(store.get("polytrack_v5_prod_user_slot") ?? "0", 10);
            return String(JSON.parse(store.get("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)))?.nickname ?? "").trim();
        } catch (e) {
            return "";
        }
    }
    async function sha(text) {
        const bits = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
        return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
    }
    // The key the year's files use for a player, as the Worker gives it: made here when the Worker can't be asked.
    const ownKey = async (t) => (await sha("wrapped26:" + (await sha(t)))).slice(0, 12);

    const getJson = (url) => fetch(url, { signal: AbortSignal.timeout?.(12e3) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))));

    async function askMe(t) {
        const slot = CACHE + (await sha("slot:" + t)).slice(0, 12);
        let kept = null;
        try {
            kept = JSON.parse(store.get(slot) || "null");
        } catch (e) {}
        const good = kept?.d?.year === YEAR, fresh = good && now() - kept.at < DAY && now() >= kept.at;
        // Runs from the last evening can reach the server hours after the year is over: a final answer is asked for once more.
        if (good && kept.d.final ? fresh || kept.at > YEAR_END + DAY : fresh && now() < YEAR_END) return { me: kept.d, late: "" };
        try {
            const late = new Promise((_, fail) => setTimeout(() => fail(new Error("too slow")), 12e3));
            const d = await Promise.race([window.__nswsAccounts.call("wrapped/me", { userToken: t }), late]);
            if (d?.year !== YEAR) throw new Error("not an answer");
            store.set(slot, JSON.stringify({ at: now(), d }));
            return { me: d, late: "" };
        } catch (e) {
            return { me: good ? kept.d : null, late: e?.status === 503 || e?.status === 429 ? "The server is too busy right now" : "The server didn't answer" };
        }
    }

    // What this device has counted itself, in the shape of the Worker's answer.
    function fromHere() {
        let s = null;
        try {
            s = window.__nswsGrind?.stats?.();
        } catch (e) {}
        // With driving from the new year in it, it no longer says what 2026 was.
        if (Object.keys(s?.d ?? {}).some((d) => d > YEAR + "-12-31")) return null;
        const rows = Object.entries(s?.t ?? {}).filter(([, e]) => e.a > 0 || e.t > 0);
        if (!rows.length) return null;
        const sum = (k) => rows.reduce((n, [, e]) => n + (e[k] ?? 0), 0);
        const days = Object.entries(s.d ?? {}).filter(([d, v]) => d.startsWith(YEAR + "-") && v > 0).sort((a, b) => b[1] - a[1]);
        const called = (id, e) => trackOf(id)?.name ?? e.n ?? null;
        let stubborn = null, climb = null;
        for (const [id, e] of rows) {
            const h = (e.h ?? []).filter((p) => Array.isArray(p) && p[1] > 0), name = called(id, e);
            if (!name) continue;
            for (let i = 1; i < h.length; i++) {
                const n = h[i][2] - h[i - 1][2];
                if (n > (stubborn?.attempts ?? 0)) stubborn = { id, name, attempts: n, seconds: h[i][3] - h[i - 1][3], best: h[i][1] };
            }
            const gain = h.length > 1 ? h[0][1] - h[h.length - 1][1] : 0;
            if (gain > (climb ? climb.first - climb.last : 0)) climb = { id, name, first: h[0][1], last: h[h.length - 1][1], pbs: h.length };
        }
        return {
            since: s.since ?? null, seconds: sum("t"), attempts: sum("a"), finishes: sum("f"), resets: sum("r"), respawns: sum("s"), pbs: sum("p"), tracks: rows.length,
            attemptsTop: null, days: days.length ? { n: days.length, best: days[0], streak: 0 } : null,
            top: rows.filter(([id, e]) => called(id, e)).sort((a, b) => (b[1].t ?? 0) - (a[1].t ?? 0)).slice(0, 5)
                .map(([id, e]) => ({ id, name: called(id, e), seconds: e.t ?? 0, attempts: e.a ?? 0, finishes: e.f ?? 0, resets: e.r ?? 0, best: e.b ?? null })),
            stubborn, climb,
        };
    }

    // Weekly tracks by id, for their pictures and names.
    let weekly = null;
    function trackOf(id) {
        if (!weekly) {
            weekly = new Map();
            for (let w = 15; w > 0; w--) for (const t of window.__nswsTracksForWeek?.(w) ?? []) {
                if (t.contentId && !weekly.has(t.contentId)) weekly.set(t.contentId, { ...t, week: w });
            }
            for (let w = 15; w > 0; w--) for (const t of window.__nswsTracksForWeek?.(w) ?? []) weekly.set(t.id, { ...t, week: w });
        }
        return weekly.get(id) ?? null;
    }

    async function load() {
        const t = token();
        const files = getJson(DATA + "index.json").catch(() => null);
        const answer = t ? await askMe(t).catch(() => ({ me: null, late: "The server didn't answer" })) : { me: null, late: "" };
        let { me } = answer;
        const key = me?.key ?? (t ? await ownKey(t).catch(() => null) : null);
        const [index, shard] = await Promise.all([files, key ? getJson(DATA + key[0] + ".json").catch(() => null) : null]);
        const boards = shard?.[key] ?? null;
        const here = me ? null : fromHere();
        return {
            name: (me?.name !== "Anonymous" && me?.name) || nickname(), me: me ?? (here ? { year: YEAR, grind: here } : null), index, boards,
            final: me ? !!me.final : now() >= YEAR_END, late: me ? "" : answer.late,
            // Kept from before midnight, because the server can't be asked now.
            old: me && !me.final && now() >= YEAR_END ? answer.late : "",
        };
    }

    // ---------- the stops ----------

    const MIN_TYPE = [
        // name, how far past its line the player is (1 is on it), the reason
        ["The perfectionist", (g) => (g.attempts >= 100 && g.finishes ? g.attempts / g.finishes / 12 : 0), (g) => num(g.attempts / g.finishes) + " attempts for every finish"],
        ["The one-track mind", (g) => (g.tracks >= 3 && g.seconds >= 3600 && g.top?.[0] ? g.top[0].seconds / g.seconds / 0.4 : 0), (g) => Math.round((100 * g.top[0].seconds) / g.seconds) + "% of your time went into " + plain(g.top[0].name)],
        ["The explorer", (g) => g.tracks / 50, (g) => "You drove " + num(g.tracks) + " different tracks"],
        ["The marathon driver", (g) => (g.days?.best?.[1] ?? 0) / 18000, (g) => spent(g.days.best[1]) + " of driving in one day"],
        ["The regular", (g) => (g.days?.n ?? 0) / 32, (g) => "You drove on " + num(g.days.n) + " different days"],
        ["The closer", (g) => (g.attempts >= 40 ? g.finishes / g.attempts / 0.35 : 0), (g) => "You finished " + Math.round((100 * g.finishes) / g.attempts) + "% of the runs you started"],
        ["The PB hunter", (g) => g.pbs / 100, (g) => num(g.pbs) + " personal bests"],
        ["The reset button", (g) => (g.attempts >= 100 ? g.resets / g.attempts / 0.9 : 0), (g) => num(g.resets) + " resets in " + num(g.attempts) + " runs"],
    ];
    function typeOf(d) {
        const g = d.me?.grind, places = d.boards?.p ?? [];
        if (d.me?.wrs > 0) return { name: "The record holder", why: (d.final ? "You ended the year with " : "You hold ") + plural(d.me.wrs, "world record", "world records"), since: null };
        if (g?.attempts > 0) {
            const best = MIN_TYPE.map(([name, score, why]) => ({ name, score: score(g) || 0, why })).sort((a, b) => b.score - a.score)[0];
            if (best.score >= 1) return { name: best.name, why: best.why(g), since: g.since };
        }
        const weeks = new Set(places.map((p) => d.index?.boards?.[p[0]]?.week)).size;
        if (weeks >= 10) return { name: "The season ticket", why: "On the boards in " + weeks + " different weeks", since: null };
        if (g?.attempts >= 10) return { name: "The Sunday driver", why: plural(g.attempts, "run", "runs") + ", no rush", since: g.since };
        if (places.length) return { name: "The visitor", why: "On " + plural(places.length, "board", "boards") + " in " + plural(weeks, "week", "weeks"), since: null };
        return null;
    }

    const faster = (ms) => lap(ms) + (ms < 60000 ? " s" : "") + " faster";

    function plan(d) {
        const stops = [], me = d.me, g = me?.grind, site = d.index?.site;
        const add = (kind, title, lines, more) => stops.push({ kind, title, lines: lines.filter(Boolean), ...more });
        // The server only knows when somebody came if that was after October 10. The oldest run still on a board can be older.
        const first = d.boards?.first > 0 ? d.boards.first : null;
        const joined = me?.joined ? "On NSWS since " + dayText(Math.min(me.joined, first ?? me.joined)) : first ? "On the boards since " + dayText(first) : null;
        // The Worker has no name for a track nobody told it.
        const called = (t) => plain(t?.name || trackOf(t?.id)?.name || "");
        const phrase = d.final ? "this was your " + YEAR : "this is your " + YEAR + " so far";
        add("start", d.name || "Hello", [phrase, joined], { name: d.name, phrase, joined });
        if (me?.hours >= 0.1) {
            const best = g?.days?.best, whole = Math.floor(me.hours / 24);
            const facts = [
                me.hoursTop > 0 && me.hoursTop <= 50 ? "Top " + me.hoursTop + "% of players" : null,
                whole > 1 ? "That is more than " + whole + " full days" : null,
                best?.[1] >= 60 ? "Biggest day: " + keyDay(best[0]) + ", " + spent(best[1]) + " driven" : null,
            ].filter(Boolean);
            if (facts.length < 3 && g?.days?.n > 4) facts.push("You drove on " + num(g.days.n) + " days" + (g.days.streak > 2 ? ", " + num(g.days.streak) + " in a row" : ""));
            const since = /driven|You drove/.test(facts.join()) ? "Hours since October 14, days since " + dayText(g.since) : "Counted since October 14";
            const unit = me.hours < 1 ? "minutes" : me.hours < 1.05 ? "hour" : "hours", value = me.hours < 1 ? me.hours * 60 : me.hours;
            const show = (n) => (value < 10 && me.hours >= 1.05 ? n.toFixed(1) : num(n));
            add("time", show(value) + " " + unit + " on NSWS", [...facts, since], { value, unit, show, facts, since });
        }
        const since = g?.since ? "Counted since " + dayText(g.since) : null;
        if (g?.attempts > 0) add("runs", "You started " + plural(g.attempts, "run", "runs"), [g.finishes > 0 ? "You finished " + num(g.finishes) : null, g.resets > 0 ? plural(g.resets, "reset", "resets") : null, since], { attempts: g.attempts, finishes: g.finishes, resets: g.resets, since });
        const top = (g?.top ?? []).map((t) => ({ ...t, name: called(t) })).filter((t) => t.seconds >= 60 && t.name);
        if (top.length) add("tracks", "Your most driven track: " + plain(top[0].name), [spent(top[0].seconds) + ", " + plural(top[0].attempts, "attempt", "attempts"), ...top.slice(1).map((t, i) => i + 2 + ". " + plain(t.name) + ", " + spent(t.seconds))], { top, since });
        if (g?.stubborn?.attempts >= 20 && called(g.stubborn)) add("wall", num(g.stubborn.attempts) + " attempts for one PB", ["On " + called(g.stubborn), lap(g.stubborn.best) + " in the end", since], { ...g.stubborn, name: called(g.stubborn), since });
        if (g?.climb && g.climb.first > g.climb.last && called(g.climb)) add("climb", faster(g.climb.first - g.climb.last), ["On " + called(g.climb), "From " + lap(g.climb.first) + " to " + lap(g.climb.last), g.climb.pbs > 1 ? num(g.climb.pbs) + " PBs" : null, since], { ...g.climb, name: called(g.climb), since });
        const p = (d.boards?.p ?? []).filter((e) => d.index?.boards?.[e[0]]);
        if (p.length) {
            const best = p.reduce((a, b) => (b[1] < a[1] ? b : a)), tens = p.filter((e) => e[1] <= 10).length;
            const weeks = [...new Set(p.map((e) => d.index.boards[e[0]].week))].sort((a, b) => a - b), of = Math.max(...d.index.boards.map((b) => b.week));
            const same = p.filter((e) => e[1] === best[1]).length;
            const held = me?.wrs > 0 ? plural(me.wrs, "world record", "world records") + (d.final ? " as the year ended" : " right now") : null;
            const played = "Weeks 1 to " + of + ": you were in " + (weeks.length === of ? "all of them" : num(weeks.length));
            const where = same > 1 ? "on " + num(same) + " tracks" : "on " + plain(d.index.boards[best[0]].name);
            add("places", "Best place: " + ordinal(best[1]), [where, "Ranked on " + plural(p.length, "track", "tracks"), tens ? plural(tens, "top 10", "top 10s") : null, held, played],
                { best: best[1], where, ranked: p.length, tens, wrs: me?.wrs ?? 0, held, played, weeks, of });
        }
        const r = d.boards?.rival;
        if (r?.name && r.both > 0) add("rival", r.name, ["You met on " + plural(r.both, "track", "tracks"), "You won " + num(r.ahead)], { rival: r.name, both: r.both, won: r.ahead, lost: Math.max(0, r.both - r.ahead), you: d.name || "You" });
        const type = typeOf(d);
        if (type) add("type", type.name, [type.why, type.since ? "Counted since " + dayText(type.since) : null], type);
        if (site) {
            const t = me?.together, last = Math.max(...d.index.boards.map((b) => b.week));
            const rows = [[site.tracks, "tracks in " + site.weeks + " weeks"], [site.players, "players in weeks 1 to " + last], [site.runs, "best times on their boards"], t?.hours > 0 ? [t.hours, "hours since October 14"] : null, t?.attempts > 0 ? [t.attempts, "runs since October 30"] : null, [site.updates, "updates"]].filter((x) => x?.[0] > 0).slice(0, 5);
            add("together", "Everybody together", rows.map(([n, what]) => num(n) + " " + what), { rows });
        }
        const facts = [], time = stops.find((x) => x.kind === "time");
        const count = (n, one, many) => facts.push([num(n), n === 1 ? one : many]);
        if (time) facts.push([time.show(time.value), time.unit]);
        if (g?.attempts > 0) count(g.attempts, "run started", "runs started");
        if (g?.finishes > 0) facts.push([num(g.finishes), "finished"]);
        if (p.length) facts.push([ordinal(Math.min(...p.map((e) => e[1]))), "best place"]), count(p.length, "track ranked on", "tracks ranked on");
        if (me?.wrs > 0) count(me.wrs, "world record", "world records");
        else if (g?.pbs > 0) count(g.pbs, "personal best", "personal bests");
        else if (me?.bingos > 0) count(me.bingos, "bingo", "bingos");
        const end = now() >= YEAR_END ? "Happy New Year!" : "See you in " + (YEAR + 1) + "!";
        add("finish", end, [], { end, facts: facts.slice(0, 6), type: type?.name ?? null, name: d.name, final: d.final });
        return stops;
    }

    // ---------- shapes ----------

    let T = null; // the game's three.js, there once the game has drawn a frame

    const rgb = (hex, k = 1) => [((hex >> 16) & 255) / 255 * k, ((hex >> 8) & 255) / 255 * k, (hex & 255) / 255 * k];
    const blend = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
    function dice(seed) {
        let s = seed >>> 0 || 1;
        return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296);
    }
    function hash(x, z) {
        let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    function noise(x, z) {
        const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
        return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
    }

    // Coloured triangles gathered into one mesh. Everything is added in the frame set with at().
    class Shape {
        constructor() {
            this.p = [];
            this.c = [];
            this.m = new T.Matrix4();
            this.v = new T.Vector3();
        }
        at(x, y, z, turn, draw, size = 1) {
            const was = this.m;
            this.m = was.clone().multiply(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), turn), new T.Vector3(size, size, size)));
            draw(this);
            this.m = was;
            return this;
        }
        tilt(axis, angle, draw) {
            const was = this.m;
            this.m = was.clone().multiply(new T.Matrix4().makeRotationAxis(new T.Vector3(...axis), angle));
            draw(this);
            this.m = was;
        }
        point(a) {
            const v = this.v.set(a[0], a[1], a[2]).applyMatrix4(this.m);
            this.p.push(v.x, v.y, v.z);
        }
        tri(a, b, c, col) {
            this.point(a);
            this.point(b);
            this.point(c);
            for (let i = 0; i < 3; i++) this.c.push(col[0], col[1], col[2]);
        }
        quad(a, b, c, d, col) {
            this.tri(a, b, c, col);
            this.tri(a, c, d, col);
        }
        // x and z are the middle, y is the underside
        box(x, y, z, w, h, d, col, top = col) {
            const a = x - w / 2, b = x + w / 2, e = z - d / 2, f = z + d / 2, t = y + h;
            this.quad([a, y, f], [b, y, f], [b, t, f], [a, t, f], col);
            this.quad([b, y, e], [a, y, e], [a, t, e], [b, t, e], col);
            this.quad([b, y, f], [b, y, e], [b, t, e], [b, t, f], col);
            this.quad([a, y, e], [a, y, f], [a, t, f], [a, t, e], col);
            this.quad([a, t, f], [b, t, f], [b, t, e], [a, t, e], top);
            this.quad([a, y, e], [b, y, e], [b, y, f], [a, y, f], col);
        }
        // a round post or a cone standing at x, y, z
        post(x, y, z, r0, r1, h, n, col, top = col) {
            const ring = (r, yy) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.2832) * r, yy, z + Math.sin((i / n) * 6.2832) * r]);
            const a = ring(r0, y), b = ring(r1, y + h);
            for (let i = 0; i < n; i++) {
                const j = (i + 1) % n;
                if (r1 > 0.001) this.quad(a[j], a[i], b[i], b[j], col);
                else this.tri(a[j], a[i], b[i], col);
                if (r1 > 0.001) this.tri([x, y + h, z], b[j], b[i], top);
                this.tri([x, y, z], a[i], a[j], col);
            }
        }
        ball(x, y, z, r, col, flat = 1, n = 7, bumps = 0, seed = 1) {
            const rows = Math.max(3, Math.round(n * 0.6)), rnd = dice(seed * 7919 + 13), grid = [];
            for (let i = 0; i <= rows; i++) {
                const a = (i / rows) * Math.PI, line = [];
                for (let j = 0; j < n; j++) {
                    const b = ((j + (i % 2) * 0.5) / n) * 6.2832, k = r * (1 + (i && i < rows ? (rnd() - 0.5) * bumps : 0));
                    line.push([x + Math.sin(a) * Math.cos(b) * k, y - Math.cos(a) * k * flat, z + Math.sin(a) * Math.sin(b) * k]);
                }
                grid.push(line);
            }
            const tint = Array.isArray(col[0]) ? (i) => col[Math.min(col.length - 1, Math.floor((i / rows) * col.length))] : () => col;
            for (let i = 0; i < rows; i++) for (let j = 0; j < n; j++) {
                const k = (j + 1) % n, a = grid[i][j], b = grid[i][k], c = grid[i + 1][k], d = grid[i + 1][j];
                if (i % 2) {
                    if (i) this.tri(a, c, b, tint(i));
                    if (i < rows - 1) this.tri(a, d, c, tint(i));
                } else {
                    if (i) this.tri(a, d, b, tint(i));
                    if (i < rows - 1) this.tri(b, d, c, tint(i));
                }
            }
        }
        beam(a, b, r, col) {
            const A = new T.Vector3(...a), B = new T.Vector3(...b), dir = B.clone().sub(A), len = dir.length();
            const was = this.m, turn = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
            this.m = was.clone().multiply(new T.Matrix4().compose(A, turn, new T.Vector3(1, 1, 1)));
            this.box(0, 0, 0, r, len, r, col);
            this.m = was;
        }
        geometry() {
            const p = new Float32Array(this.p), n = new Float32Array(p.length);
            for (let i = 0; i < p.length; i += 9) {
                const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
                const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
                for (let k = 0; k < 9; k += 3) {
                    n[i + k] = x / l;
                    n[i + k + 1] = y / l;
                    n[i + k + 2] = z / l;
                }
            }
            const g = new T.BufferGeometry();
            g.setAttribute("position", new T.BufferAttribute(p, 3));
            g.setAttribute("normal", new T.BufferAttribute(n, 3));
            g.setAttribute("color", new T.BufferAttribute(new Float32Array(this.c), 3));
            this.p = this.c = null;
            return g;
        }
    }

    // Digits as slanted blocks, like the game's own lettering: which of the seven bars each one has.
    const BARS = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg" };
    function digits(s, text, x, y, z, h, col, side, bulbs) {
        const w = h * 0.58, t = h * 0.19, gap = h * 0.17, lean = 0.2, d = h * 0.2;
        let at = x - (text.length * (w + gap) - gap) / 2;
        for (const ch of text) {
            const bar = (x0, y0, x1, y1) => {
                const p = (px, py, pz) => [at + px + (py - h / 2) * lean, y + py, z + pz];
                const a = p(x0, y0, d), b = p(x1, y0, d), c = p(x1, y1, d), e = p(x0, y1, d), A = p(x0, y0, 0), B = p(x1, y0, 0), C = p(x1, y1, 0), E = p(x0, y1, 0);
                s.quad(a, b, c, e, col);
                s.quad(B, A, E, C, side);
                s.quad(b, B, C, c, side);
                s.quad(A, a, e, E, side);
                s.quad(e, c, C, E, side);
                s.quad(A, B, b, a, side);
                if (!bulbs) return;
                const long = Math.max(x1 - x0, y1 - y0), n = Math.max(1, Math.round(long / (h * 0.145)));
                for (let i = 0; i < n; i++) {
                    const k = (i + 0.5) / n, flat = x1 - x0 > y1 - y0;
                    bulbs(...p(flat ? mix(x0, x1, k) : (x0 + x1) / 2, flat ? (y0 + y1) / 2 : mix(y0, y1, k), d + h * 0.03));
                }
            };
            for (const b of BARS[ch] ?? "") {
                if (b === "a") bar(0, h - t, w, h);
                if (b === "g") bar(b === "g" && /[17]/.test(ch) ? w - t : 0, h / 2 - t / 2, w, h / 2 + t / 2);
                if (b === "d") bar(0, 0, w, t);
                if (b === "b") bar(w - t, h / 2, w, h);
                if (b === "c") bar(w - t, 0, w, h / 2);
                if (b === "f") bar(0, h / 2, t, h);
                if (b === "e") bar(0, 0, t, h / 2);
            }
            at += w + gap;
        }
    }

    // ---------- writing on boards ----------

    // Size and slant like the game's own text. Shrinks to fit the width.
    function write(c, text, x, y, px, { max = Infinity, align = "center", color = "#fff", shade } = {}) {
        c.textAlign = align;
        c.textBaseline = "alphabetic";
        const font = (n) => (c.font = `italic ${n}px ForcedSquare, Arial, sans-serif`);
        font(px);
        const wide = c.measureText(text).width;
        if (wide > max) font((px = Math.max(6, (px * max) / wide)));
        if (shade) {
            c.fillStyle = shade;
            c.fillText(text, x + px * 0.05, y + px * 0.06);
        }
        c.fillStyle = color;
        c.fillText(text, x, y);
        return px;
    }
    function checks(c, x, y, w, h, n, a = "#fff", b = "#10131c") {
        const s = h / n;
        for (let i = 0; i * s < w; i++) for (let j = 0; j < n; j++) {
            c.fillStyle = (i + j) % 2 ? a : b;
            c.fillRect(x + i * s, y + j * s, Math.min(s, w - i * s) + 0.5, s + 0.5);
        }
    }
    const pictures = new Map();
    function picture(src) {
        if (!pictures.has(src)) pictures.set(src, new Promise((ok) => {
            const img = new Image();
            img.onload = () => ok(img);
            img.onerror = () => ok(null);
            img.src = src;
        }));
        return pictures.get(src);
    }
    function cover(c, img, x, y, w, h) {
        const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), sw = w / k, sh = h / k;
        c.imageSmoothingQuality = "high";
        c.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
    }

    // ---------- the year ----------

    // Where along the road (0 to 1) which month it is: 5.8 is late June, 12 is midnight on New Year's Eve.
    const CALENDAR = [[0, 5.8], [0.1, 6.55], [0.2, 7.6], [0.3, 8.7], [0.4, 9.88], [0.5, 10.35], [0.6, 10.8], [0.7, 11.2], [0.8, 11.5], [0.9, 11.75], [1, 11.99]];
    function monthAt(u) {
        u = clamp(u, 0, 1);
        const i = Math.min(CALENDAR.length - 2, Math.floor(u * 10)), [a, x] = CALENDAR[i], [b, y] = CALENDAR[i + 1];
        return mix(x, y, (u - a) / (b - a));
    }
    // month, sky above, sky at the horizon, sun colour and strength, light from the sky and the ground, night 0-1, sun's height and side
    const LIGHT = [
        [5.8, 0x2673dc, 0xbfe4ff, 0xfff3dc, 1.2, 0xa9c8f5, 0x8c9a5e, 0, 0.75, -0.6],
        [6.55, 0x1c6fe0, 0xc6ebff, 0xfff6e4, 1.3, 0xa9cdf8, 0x93a066, 0, 0.95, -0.45],
        [7.6, 0x3a86df, 0xffe3b4, 0xffe2ae, 1.25, 0xb4c4e6, 0xa39a5c, 0, 0.62, -0.7],
        [8.7, 0x4b7cc4, 0xffc288, 0xffbf74, 1.25, 0xb0add0, 0x9a7c4c, 0.1, 0.4, -0.85],
        [9.88, 0x251c52, 0xe5713c, 0xff8a4e, 0.62, 0x7566ae, 0x50406a, 0.82, 0.3, -0.9],
        [10.35, 0x5d7ba4, 0xd3d6d8, 0xf3ead8, 0.8, 0xa5b4c8, 0x7d7a6c, 0.12, 0.5, -0.7],
        [10.8, 0x7fa0c8, 0xe6edf4, 0xffffff, 0.86, 0xb0c4de, 0xa5b0bc, 0, 0.55, -0.6],
        [11.2, 0x1d3d86, 0x9cb8e4, 0xc6d8ff, 0.55, 0x7f9cdc, 0x6c80b0, 0.62, 0.5, -0.6],
        [11.5, 0x14265f, 0x5f7cc6, 0xa9c0ff, 0.5, 0x6884cc, 0x5468a0, 0.86, 0.6, -0.5],
        [11.99, 0x0a1440, 0x42549e, 0x9fb6ff, 0.46, 0x5f7ac4, 0x4c5e96, 1, 0.7, -0.4],
    ].map(([m, top, low, sun, power, sky, ground, night, up, side]) => ({ m, v: [...rgb(top), ...rgb(low), ...rgb(sun), power, ...rgb(sky), ...rgb(ground), night, up, side] }));
    function along(list, m, out) {
        let i = 0;
        while (i < list.length - 2 && list[i + 1].m < m) i++;
        const a = list[i], b = list[i + 1], k = clamp((m - a.m) / (b.m - a.m), 0, 1);
        for (let j = 0; j < a.v.length; j++) out[j] = mix(a.v[j], b.v[j], k);
        return out;
    }
    const GRASS = [[5.8, 0x5fae38], [6.55, 0x66b43a], [7.6, 0x8fb040], [8.7, 0xa8963e], [9.88, 0x6a6038], [10.35, 0x7f7c58], [10.62, 0xb4bcb6], [10.85, 0xe4ebf5], [12, 0xe2eafa]].map(([m, c]) => ({ m, v: rgb(c) }));
    const LEAVES = [[5.8, 0x3f9433], [6.55, 0x379030], [7.6, 0x6b9c33], [8.7, 0xd0812b], [9.88, 0xb0441f], [10.2, 0x8c3a22]].map(([m, c]) => ({ m, v: rgb(c) }));
    const snowy = (m) => smooth(10.5, 10.85, m);

    const HALF = 5.4; // half the road's width

    // The road: straight and level around each stop, turning and rolling in between.
    function makeRoad(count) {
        const GAP = count > 6 ? 122 : 176, PRE = 90, last = PRE + (count - 1) * GAP, end = last + 230, BACK = 0;
        const turns = [0, 0.2, -0.1, 0.2, -0.16, 0.1, -0.2, 0.06, -0.14, 0.12, -0.08, 0.1], humps = [3.4, -2.2, 4.4, 2.6, -2.6, 4, 3, -2, 3.6, 2.4, 3];
        const x = [0], y = [0], z = [-PRE], turn = [0];
        const heading = (s) => {
            const g = (s - PRE) / GAP, i = clamp(Math.floor(g), 0, count - 2);
            if (g <= 0) return turns[0];
            return mix(turns[i % 12], turns[(i + 1) % 12], smooth(0.24, 0.8, g - i));
        };
        const height = (s) => {
            const g = (s - PRE) / GAP, i = Math.floor(g);
            if (g <= 0 || i >= count - 1) return 0;
            return humps[i % 11] * Math.sin(Math.PI * smooth(0.2, 0.82, g - i)) ** 2;
        };
        for (let s = 1; s <= end; s++) {
            const h = heading(s - 0.5);
            x.push(x[s - 1] + Math.sin(h));
            z.push(z[s - 1] + Math.cos(h));
            y.push(height(s));
            turn.push(heading(s));
        }
        const back = new Float32Array(Math.ceil(z[end] + PRE) + 1); // the road's length at each metre of z
        for (let i = 0, s = 0; i < back.length; i++) {
            while (s < end - 1 && z[s + 1] < i - PRE) s++;
            back[i] = s + clamp((i - PRE - z[s]) / (z[s + 1] - z[s]), 0, 1);
        }
        const read = (a, s) => {
            s = clamp(s, 0, end - 1.001);
            const i = Math.floor(s);
            return mix(a[i], a[i + 1], s - i);
        };
        return {
            GAP, PRE, BACK, last, end, count,
            stop: (i) => PRE + i * GAP,
            at: (s) => ({ x: read(x, s), y: read(y, s), z: read(z, s), turn: read(turn, s) }),
            u: (s) => clamp((s - PRE) / (last - PRE), 0, 1),
            month: (s) => (s >= last ? 12 : monthAt((s - PRE) / (last - PRE))),
            // Where a spot is seen from the road: how far along, and how far to the right.
            near(px, pz) {
                const i = clamp(pz + PRE, 0, back.length - 1.001), s0 = read(back, i), a = read(turn, s0), dx = px - read(x, s0);
                return { s: clamp(s0 + dx * Math.sin(a) + (pz + PRE > back.length - 1 ? pz + PRE - back.length + 1 : 0) + Math.min(0, pz + PRE), -200, end + 400), lat: -dx * Math.cos(a) };
            },
        };
    }

    // ---------- the world ----------

    const POINT_VERT = `
attribute vec3 tint; attribute vec3 kind; // size, blinking, only at night
uniform float uTime, uScale, uNight; varying vec3 vC; varying float vF;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  float on = mix(1.0, 0.55 + 0.45 * sin(uTime * (1.6 + kind.y * 2.0) + position.x * 3.1 + position.z * 1.7), step(0.001, kind.y));
  vC = tint * on * mix(1.0, 0.12 + 0.88 * uNight, kind.z);
  vF = exp(-0.0042 * -p.z);
  gl_Position = projectionMatrix * p;
  gl_PointSize = clamp(uScale * kind.x / -p.z, 0.0, 240.0);
}`;
    const POINT_FRAG = `
varying vec3 vC; varying float vF;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.2) * 0.55 + smoothstep(0.34, 0.2, d) * 0.9;
  gl_FragColor = vec4(vC * a * vF, 1.0);
}`;
    const FALL_VERT = `
attribute vec3 rnd; uniform vec3 uAt; uniform float uTime, uScale, uSnow, uLeaf; varying vec3 vC; varying float vA, vT;
void main() {
  float leaf = step(rnd.z, uLeaf * 0.5);
  vec3 span = vec3(90.0, 44.0, 90.0), v = vec3(0.6 + leaf, -mix(2.2, 3.4, rnd.x) - leaf, 0.4);
  vec3 q = position * span + v * uTime + vec3(sin(uTime * (0.7 + rnd.x) + rnd.y * 6.0), 0.0, cos(uTime * 0.6 + rnd.x * 6.0)) * (0.8 + leaf * 1.6);
  q = mod(q - uAt + span * 0.5, span) - span * 0.5 + uAt;
  vec4 p = viewMatrix * vec4(q, 1.0);
  vA = max(leaf * step(0.02, uLeaf), step(rnd.z, uSnow)) * smoothstep(0.6, 4.0, -p.z) * smoothstep(48.0, 30.0, -p.z);
  vC = mix(vec3(0.95, 0.97, 1.0), mix(vec3(0.85, 0.42, 0.12), vec3(0.8, 0.62, 0.16), rnd.y), leaf);
  vT = leaf * (uTime * (2.0 + rnd.y * 3.0) + rnd.x * 6.0);
  gl_Position = projectionMatrix * p;
  gl_PointSize = vA > 0.0 ? clamp(uScale * mix(0.16, 0.42, leaf) / -p.z, 1.5, 40.0) : 0.0;
}`;
    const FALL_FRAG = `
varying vec3 vC; varying float vA, vT;
void main() {
  vec2 q = gl_PointCoord - 0.5; float c = cos(vT), s = sin(vT); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (vT != 0.0) q.y *= 2.2;
  float a = smoothstep(0.5, 0.36, length(q)) * vA;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vC, a * 0.9);
}`;
    // Seen from behind only, and drawn a little closer than it is: the body around a light must not cut into its glow.
    const GLOW_VERT = `
varying vec2 vU; varying float vF;
void main() {
  mat4 m = modelViewMatrix;
  #ifdef USE_INSTANCING
  m = m * instanceMatrix;
  #endif
  vec4 p = m * vec4(position, 1.0);
  vF = exp(0.0042 * p.z) * smoothstep(0.1, 0.65, dot(normalize(mat3(m) * vec3(0.0, 0.0, -1.0)), normalize(-p.xyz)));
  vU = uv;
  gl_Position = projectionMatrix * p;
  vec4 q = projectionMatrix * vec4(p.xy, p.z + 0.3, 1.0);
  gl_Position.z = q.z / q.w * gl_Position.w;
}`;
    const GLOW_FRAG = `
uniform sampler2D uMap; uniform float uPower; varying vec2 vU; varying float vF;
void main() {
  float a = texture2D(uMap, vU).r * uPower * vF;
  gl_FragColor = vec4(vec3(1.0, 0.1, 0.05) * a, a * 0.8);
}`;
    const POOL_VERT = `attribute vec3 tint; attribute vec2 uv2; uniform float uNight; varying vec3 vC; varying vec2 vU;
void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vU = uv2; vC = tint * uNight * exp(-0.0042 * -p.z); gl_Position = projectionMatrix * p; }`;
    const POOL_FRAG = `varying vec3 vC; varying vec2 vU; void main() { float d = max(0.0, 1.0 - length(vU)); gl_FragColor = vec4(vC * d * d, 1.0); }`;
    const SKY_VERT = `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`;
    const SKY_FRAG = `
uniform vec3 uTop, uLow, uSun, uDir, uMoon; uniform float uNight, uGlow; varying vec3 vD;
float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vD); float up = max(d.y, 0.0);
  vec3 c = mix(uLow, uTop, pow(smoothstep(-0.02, 0.62, up), 0.72));
  float s = max(dot(d, uDir), 0.0);
  c += uSun * (pow(s, 6.0) * 0.16 + pow(s, 60.0) * 0.35) * (1.0 - uNight * 0.7);
  c = mix(c, vec3(1.0, 0.98, 0.9), smoothstep(0.9988, 0.9992, s) * (1.0 - uNight));
  vec3 cell = floor(d * 130.0), f = fract(d * 130.0) - 0.5; float star = h(cell);
  c += step(0.9925, star) * smoothstep(0.42, 0.05, length(f)) * uNight * smoothstep(0.06, 0.3, up) * (0.4 + 0.6 * h(cell + 1.0));
  float m = dot(d, uMoon);
  c += vec3(0.5, 0.56, 0.7) * pow(max(m, 0.0), 90.0) * 0.4 * uNight;
  c = mix(c, vec3(0.95, 0.94, 0.86) - 0.12 * smoothstep(0.35, 0.65, h(floor(d * 46.0))), smoothstep(0.9981, 0.9984, m) * smoothstep(0.35, 0.7, uNight));
  vec3 a = vec3(d.x * 3.0 + sin(d.z * 5.0) * 0.5, d.y, 0.0);
  c += uGlow * vec3(0.1, 0.75, 0.5) * smoothstep(0.12, 0.3, up) * smoothstep(0.62, 0.3, up) * (0.45 + 0.55 * sin(a.x * 4.0 + sin(a.x * 9.0))) * 0.4;
  gl_FragColor = vec4(c, 1.0);
}`;

    // What stands along the road between the stops, by month. Each is drawn at the origin.
    const WOOD = rgb(0x6b4a2e), WHITE = rgb(0xf2f5fa), SNOW = rgb(0xeef4ff), PINE = rgb(0x1f5c3c), STEEL = rgb(0x8d97a8), DARK = rgb(0x20283a), REDC = rgb(0xd8323c), GOLDC = rgb(0xf0b232), CONCRETE = rgb(0x9aa0a8);
    function pine(s, h, snow, col = PINE) {
        s.post(0, 0, 0, h * 0.05, h * 0.04, h * 0.2, 5, WOOD);
        for (let i = 0; i < 3; i++) {
            const y = h * (0.14 + i * 0.24), r = h * (0.27 - i * 0.07), t = h * (0.4 - i * 0.04);
            s.post(0, y, 0, r, 0.001, t, 7, blend(col, rgb(0x0c2a24), 0.25 - i * 0.12));
            if (snow > 0.3) s.post(0, y + t * 0.42, 0, r * 0.62, 0.001, t * 0.6, 7, SNOW);
        }
    }
    function leafy(s, h, col, seed) {
        s.post(0, 0, 0, h * 0.06, h * 0.045, h * 0.5, 5, WOOD);
        s.ball(0, h * 0.66, 0, h * 0.3, [blend(col, [0, 0, 0], 0.28), col, blend(col, [1, 1, 0.6], 0.14)], 0.92, 7, 0.24, seed);
        s.ball(h * 0.17, h * 0.52, h * 0.08, h * 0.19, [blend(col, [0, 0, 0], 0.24), col], 0.9, 6, 0.24, seed + 3);
    }
    function bare(s, h, seed) {
        const rnd = dice(seed);
        s.post(0, 0, 0, h * 0.05, h * 0.02, h * 0.7, 5, rgb(0x4d3b30));
        for (let i = 0; i < 6; i++) {
            const a = i * 1.9 + rnd(), y = h * (0.3 + i * 0.07), l = h * (0.34 - i * 0.03);
            s.beam([0, y, 0], [Math.cos(a) * l, y + l * 0.9, Math.sin(a) * l], h * 0.022, rgb(0x4d3b30));
        }
    }
    function rock(s, r, seed, snow) {
        s.ball(0, r * 0.3, 0, r, snow > 0.4 ? [rgb(0x7f8a9c), rgb(0x95a0b2), SNOW] : [rgb(0x74797e), rgb(0x8d9298), rgb(0xa2a7ab)], 0.72, 6, 0.5, seed);
    }
    function pumpkin(s, r, lamp) {
        for (let i = 0; i < 7; i++) {
            const a = (i / 7) * 6.2832;
            s.at(Math.cos(a) * r * 0.42, r * 0.72, Math.sin(a) * r * 0.42, a, () => s.ball(0, 0, 0, r * 0.66, i % 2 ? rgb(0xe8761c) : rgb(0xd9640f), 1.12, 5));
        }
        s.post(0, r * 1.35, 0, r * 0.16, r * 0.1, r * 0.4, 5, rgb(0x4b6b2a));
        const face = rgb(0xffd25a), z = r * 1.1;
        s.tri([-r * 0.55, r * 0.8, z], [-r * 0.18, r * 0.8, z], [-r * 0.36, r * 1.12, z], face);
        s.tri([r * 0.18, r * 0.8, z], [r * 0.55, r * 0.8, z], [r * 0.36, r * 1.12, z], face);
        s.quad([-r * 0.5, r * 0.6, z], [-r * 0.3, r * 0.36, z], [r * 0.3, r * 0.36, z], [r * 0.5, r * 0.6, z], face);
        lamp?.(0, r * 0.75, r * 1.25, [1, 0.5, 0.12], r * 2.6, 0.8);
    }
    function present(s, w, col, bow) {
        s.box(0, 0, 0, w, w * 0.8, w, col);
        s.box(0, w * 0.8, 0, w * 1.08, w * 0.18, w * 1.08, col);
        s.box(0, 0, 0, w * 0.2, w * 1, w * 1.1, bow);
        s.box(0, 0, 0, w * 1.1, w * 1, w * 0.2, bow);
        s.ball(-w * 0.16, w * 1.08, 0, w * 0.17, bow, 0.7, 5);
        s.ball(w * 0.16, w * 1.08, 0, w * 0.17, bow, 0.7, 5);
    }
    function cane(s, h) {
        const pts = [];
        for (let i = 0; i <= 8; i++) pts.push([0, (h * 0.72 * i) / 8, 0]);
        for (let i = 1; i <= 6; i++) pts.push([h * 0.17 * (1 - Math.cos((i / 6) * 3.3)), h * 0.72 + h * 0.19 * Math.sin((i / 6) * 3.3), 0]);
        for (let i = 1; i < pts.length; i++) s.beam(pts[i - 1], pts[i], h * (i % 2 ? 0.085 : 0.075), i % 2 ? REDC : WHITE);
    }
    function snowman(s) {
        s.ball(0, 0.8, 0, 1, SNOW, 0.95, 8);
        s.ball(0, 2.1, 0, 0.72, SNOW, 0.95, 8);
        s.ball(0, 3.1, 0, 0.5, SNOW, 1, 8);
        s.post(0, 3.42, 0, 0.62, 0.62, 0.08, 8, DARK);
        s.post(0, 3.5, 0, 0.4, 0.38, 0.55, 8, DARK);
        s.tilt([1, 0, 0], Math.PI / 2, () => s.post(0, 0.42, -3.1, 0.11, 0.001, 0.55, 5, rgb(0xf07a1c)));
        s.box(0, 2.6, 0, 1.05, 0.2, 1.05, REDC);
    }
    function house(s, w, col, lamp, snow, seed) {
        const h = w * 0.62, d = w * 0.8, r = w * 0.5, roof = snow > 0.4 ? SNOW : rgb(0x8a3b30), warm = rgb(0xffd27a), eave = 0.35;
        s.box(0, 0, 0, w, h, d, col);
        s.tri([-w / 2, h, d / 2], [w / 2, h, d / 2], [0, h + r, d / 2], col);
        s.tri([w / 2, h, -d / 2], [-w / 2, h, -d / 2], [0, h + r, -d / 2], col);
        const a = w / 2 + eave, y = h - eave, e = d / 2 + eave;
        for (const k of [1, -1]) {
            const p = [[k * a, y, e], [k * a, y, -e], [0, h + r, -e], [0, h + r, e]], q = p.map(([px, py, pz]) => [px, py + 0.35, pz]);
            k > 0 ? s.quad(q[0], q[1], q[2], q[3], roof) : s.quad(q[1], q[0], q[3], q[2], roof);
            k > 0 ? s.quad(p[0], q[0], q[3], p[3], roof) : s.quad(q[0], p[0], p[3], q[3], roof);
            k > 0 ? s.quad(p[1], p[0], p[3], p[2], WOOD) : s.quad(p[0], p[1], p[2], p[3], WOOD);
        }
        s.box(w * 0.26, h + r * 0.3, -d * 0.2, w * 0.12, r * 0.8, w * 0.12, rgb(0x6d4a42), snow > 0.4 ? SNOW : rgb(0x6d4a42));
        s.box(0, 0, d / 2, w * 0.2, h * 0.62, 0.12, rgb(0x5a2f22));
        for (const x of [-0.31, 0.31]) {
            s.box(x * w, h * 0.34, d / 2, w * 0.2, h * 0.36, 0.1, warm);
            lamp(x * w, h * 0.52, d / 2 + 0.3, [1, 0.72, 0.32], w * 0.42, 0.75);
        }
        for (const z of [-0.2, 0.2]) for (const k of [-1, 1]) s.box((k * w) / 2, h * 0.34, z * d, 0.1, h * 0.36, w * 0.17, warm);
        if (snow > 0.4) for (let i = 0; i <= 8; i++) {
            const k = i / 8, x = mix(-a, a, k);
            lamp(x, y + (h + r - y) * (1 - Math.abs(x) / a) - 0.05, e + 0.1, [[1, 0.25, 0.2], [0.25, 1, 0.4], [1, 0.75, 0.2], [0.35, 0.6, 1]][(i + seed) % 4], 0.62, 0.5);
        }
    }
    function balloon(s, r, a, b) {
        const n = 10, rows = 7, ring = (i) => {
            const k = i / rows, y = -Math.cos(k * Math.PI) * r, w = Math.sin(k * Math.PI) * r * (k < 0.5 ? 0.72 + k * 0.56 : 1);
            return Array.from({ length: n }, (_, j) => [Math.cos((j / n) * 6.2832) * w, y * (k < 0.5 ? 1.25 : 1), Math.sin((j / n) * 6.2832) * w]);
        };
        for (let i = 0; i < rows; i++) {
            const p = ring(i), q = ring(i + 1);
            for (let j = 0; j < n; j++) {
                const k = (j + 1) % n;
                s.quad(p[k], p[j], q[j], q[k], j % 2 ? a : b);
            }
        }
        s.box(0, -r * 1.75, 0, r * 0.36, r * 0.28, r * 0.36, WOOD);
        for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) s.beam([x * r * 0.16, -r * 1.48, z * r * 0.16], [x * r * 0.24, -r * 1.12, z * r * 0.24], r * 0.03, WOOD);
    }
    function cloud(s, r, seed, col) {
        const rnd = dice(seed);
        for (let i = 0; i < 5; i++) s.ball((i - 2) * r * 0.62, rnd() * r * 0.2, (rnd() - 0.5) * r * 0.7, r * (0.52 + 0.3 * rnd() - Math.abs(i - 2) * 0.1), [blend(col, [0.6, 0.68, 0.82], 0.35), col, col], 0.72, 7, 0.2, seed + i);
    }
    // A loop of the game's own road, red and white at the edges.
    function loop(s, r, w, col) {
        const n = 26, shift = w * 1.3;
        const at = (i, x) => {
            const a = (i / n) * 6.2832;
            return [x + (i / n - 0.5) * shift, r + 0.4 - Math.cos(a) * r, Math.sin(a) * r];
        };
        for (let i = 0; i < n; i++) {
            const edge = i % 2 ? REDC : WHITE;
            for (const [x0, x1, c] of [[-w / 2, -w / 2 + 0.6, edge], [-w / 2 + 0.6, w / 2 - 0.6, col], [w / 2 - 0.6, w / 2, edge]]) {
                s.quad(at(i, x0), at(i + 1, x0), at(i + 1, x1), at(i, x1), c);
                s.quad(at(i, x1), at(i + 1, x1), at(i + 1, x0), at(i, x0), blend(c, [0.2, 0.24, 0.34], 0.5));
            }
        }
        for (const k of [-1, 1]) s.beam([k * w * 1.05, 0, 0], [k * w * 0.62, r * 2 + 0.4, 0], 0.7, CONCRETE);
        s.beam([-w * 0.7, r * 2 + 0.7, 0], [w * 0.7, r * 2 + 0.7, 0], 0.7, CONCRETE);
    }
    function lampPost(s, lamp, pool, snow) {
        s.post(0, 0, 0, 0.16, 0.1, 6.2, 5, DARK);
        s.beam([0, 6.1, 0], [-1.5, 6.5, 0], 0.13, DARK);
        s.box(-1.7, 6.35, 0, 0.9, 0.2, 0.5, DARK, snow > 0.4 ? SNOW : DARK);
        lamp(-1.7, 6.2, 0, [1, 0.8, 0.45], 2.6, 0);
        pool(-2.4, 0.12, 0, 7.5, [0.55, 0.4, 0.17]);
    }

    // stops: what plan() gave. tall: the screen is upright, so boards are narrower and higher. Everything the player reads is
    // made in the frame of its stop: x to the right, y up, z back towards the camera, the car at the origin.
    function makeWorld(stops, tall, car, other) {
        const road = makeRoad(Math.max(stops.length, 2)), group = new T.Group(), rnd = dice(20260621);
        const made = [], keep = (x) => (made.push(x), x);
        const lit = keep(new T.MeshLambertMaterial({ vertexColors: true }));
        const chunks = new Map(), CHUNK = 122;
        const chunk = (z) => {
            const k = Math.floor(z / CHUNK);
            if (!chunks.has(k)) chunks.set(k, new Shape());
            return chunks.get(k);
        };
        const lamps = { p: [], c: [], k: [] }, pools = { p: [], c: [], u: [] };
        const place = new T.Vector3(), boards = [];
        let little = null;
        // Lamps and light on the ground, in the frame the shape is in.
        const lampIn = (s) => (x, y, z, col, size, blink = 0, always = 0) => {
            place.set(x, y, z).applyMatrix4(s.m);
            lamps.p.push(place.x, place.y, place.z);
            lamps.c.push(...col);
            lamps.k.push(size * s.m.getMaxScaleOnAxis(), blink, always ? 0 : 1);
            return lamps.k.length / 3 - 1;
        };
        const poolIn = (s) => (x, y, z, r, col) => {
            const q = [[-1, 1], [1, 1], [1, -1], [-1, 1], [1, -1], [-1, -1]];
            for (const [a, b] of q) {
                place.set(x + a * r, y, z + b * r).applyMatrix4(s.m);
                pools.p.push(place.x, place.y, place.z);
                pools.c.push(...col);
                pools.u.push(a, b);
            }
        };

        // ---- the land ----

        const lakeAt = (s, lat) => {
            const m = road.month(s);
            return smooth(6.05, 6.3, m) * smooth(7.55, 7.2, m) * smooth(-26, -44, lat);
        };
        let level = 0; // of the water: under the road, wherever it dips
        for (let i = 0; i < road.end; i += 4) if (lakeAt(i, -60) > 0.01) for (const e of [-50, 0, 50]) level = Math.min(level, road.at(clamp(i + e, 0, road.end)).y);
        level -= 1.5;
        function ground(px, pz) {
            const { s, lat } = road.near(px, pz), a = Math.abs(lat), y = road.at(s).y;
            const hills = smooth(40, 150, a) * (8 + 34 * noise(px / 62 + 7, pz / 62) ** 1.6) + smooth(120, 230, a) * 26 * noise(px / 38, pz / 38 + 9);
            const lumps = smooth(13, 30, a) * (noise(px / 11, pz / 11) - 0.4) * 1.5;
            const lake = lakeAt(s, lat);
            return { s, lat, y: mix(y + hills + lumps, level - 4.5, lake) - (a < 12 ? 0.85 : 0.12), lake };
        }
        // The height of the ground as drawn, in flat pieces, with the road's own edge over it.
        const drawn = [];
        function landY(x, z) {
            const j = clamp(Math.floor((z + 150) / 9), 0, drawn.length - 2), i0 = Math.floor((x + 270 - (j % 2) * 4.5) / 9), { s, lat } = road.near(x, z), edge = Math.abs(lat);
            let y = -1e9;
            for (let i = Math.max(0, i0 - 1); i <= Math.min(drawn[0].length - 2, i0 + 1); i++) {
                const a = drawn[j][i], b = drawn[j][i + 1], c = drawn[j + 1][i], d = drawn[j + 1][i + 1];
                for (const [p, q, r] of j % 2 ? [[a, d, b], [a, c, d]] : [[a, c, b], [b, c, d]]) {
                    const k = (q[2] - r[2]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[2] - r[2]), u = ((q[2] - r[2]) * (x - r[0]) + (r[0] - q[0]) * (z - r[2])) / k, v = ((r[2] - p[2]) * (x - r[0]) + (p[0] - r[0]) * (z - r[2])) / k;
                    if (u > -1e-6 && v > -1e-6 && u + v < 1.000001) y = Math.max(y, u * p[1] + v * q[1] + (1 - u - v) * r[1]);
                }
            }
            return edge < 14 ? Math.max(y, road.at(s).y + mix(0.1, -0.75, clamp((edge - HALF - 0.8) / (13.2 - HALF), 0, 1))) : y;
        }
        {
            const C = 9, x0 = -270, zEnd = road.at(road.last).z + 340, nx = 62, nz = Math.ceil((zEnd + 150) / C), rows = drawn;
            for (let j = 0; j <= nz; j++) {
                const row = [];
                for (let i = 0; i <= nx; i++) {
                    const x = x0 + i * C + (j % 2) * C * 0.5, z = -150 + j * C, g = ground(x, z);
                    row.push([x, g.y, z, g]);
                }
                rows.push(row);
            }
            const col = [0, 0, 0], land = new Map();
            const face = (a, b, c) => {
                const g = a[3], lat = Math.abs(g.lat);
                const m = road.month(g.s), steep = Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1]);
                along(GRASS, m, col);
                const k = hash(a[0] * 3, a[2] * 5 + b[0]), shade = 0.9 + 0.17 * k;
                let q = [col[0] * shade, col[1] * shade, col[2] * shade];
                const snow = snowy(m);
                if (steep > 5.5 && lat > 40) q = blend(q, snow > 0.5 ? rgb(0x8c9ab4) : rgb(0x8d8a80), smooth(5, 9, steep) * 0.8);
                if (g.lake > 0.02) q = blend(q, rgb(0xe8d59a), smooth(0.02, 0.3, g.lake));
                const key = Math.floor(a[2] / CHUNK);
                if (!land.has(key)) land.set(key, new Shape());
                land.get(key).tri(a, b, c, q);
            };
            for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
                const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
                if (Math.min(Math.abs(a[3].lat), Math.abs(d[3].lat)) > 235) continue;
                if (j % 2) {
                    face(a, d, b);
                    face(a, c, d);
                } else {
                    face(a, c, b);
                    face(b, c, d);
                }
            }
            for (const s of land.values()) {
                const mesh = new T.Mesh(keep(s.geometry()), lit);
                mesh.receiveShadow = true;
                group.add(mesh);
            }
        }
        // water beside July's stretch
        let water = null;
        {
            const at = [], s = new Shape();
            for (let i = 0; i < road.end; i += 4) lakeAt(i, -60) > 0.01 && at.push(i);
            if (at.length) {
                const a = road.at(at[0]), b = road.at(at[at.length - 1]), z0 = a.z - 40, z1 = b.z + 40, x1 = Math.max(a.x, b.x) + 240, x0 = Math.min(a.x, b.x);
                const C = 13;
                for (let z = z0; z < z1; z += C) for (let x = x0; x < x1; x += C) {
                    const k = hash(x * 7, z * 3), q = blend(rgb(0x2b8fd6), rgb(0x55b4ea), k);
                    s.quad([x, level, z + C], [x + C, level, z + C], [x + C, level, z], [x, level, z], q);
                }
                water = new T.Mesh(keep(s.geometry()), lit);
                water.receiveShadow = true;
                group.add(water);
            }
        }

        // ---- the road ----

        const on = (s, lat, up = 0) => {
            const p = road.at(s);
            return [p.x - Math.cos(p.turn) * lat, p.y + up, p.z + Math.sin(p.turn) * lat];
        };
        {
            const TAR = rgb(0x3a4256), TAR2 = rgb(0x363d50), LINE = rgb(0xf1f4fa), STEP = 4;
            for (let s = 0; s < road.end - STEP; s += STEP) {
                const g = chunk(road.at(s).z), m = road.month(s), snow = snowy(m), i = Math.round(s / STEP), e = s + STEP;
                const strip = (l, r, y, col, y2 = y) => g.quad(on(s, l, y), on(s, r, y2), on(e, r, y2), on(e, l, y), col);
                // in halves: where the road bends and climbs at once, a whole piece would cut through the line on it
                strip(-HALF, 0, 0, i % 2 ? TAR : TAR2);
                strip(0, HALF, 0, i % 2 ? TAR : TAR2);
                strip(-HALF, -HALF + 0.32, 0.04, LINE);
                strip(HALF - 0.32, HALF, 0.04, LINE);
                if (i % 3 === 0) strip(-0.13, 0, 0.04, LINE), strip(0, 0.13, 0.04, LINE);
                // kerbs: red and white where the road bends
                const bend = Math.abs(road.at(e + 6).turn - road.at(s - 6).turn), kerb = bend > 0.012 ? (i % 2 ? REDC : LINE) : blend(rgb(0xb9c0cc), SNOW, snow);
                strip(-HALF - 0.8, -HALF, 0.12, kerb);
                strip(HALF, HALF + 0.8, 0.12, kerb);
                strip(-HALF, -HALF + 0.02, 0.12, kerb, 0);
                strip(HALF - 0.02, HALF, 0, kerb, 0.12);
                along(GRASS, m, place.a ??= [0, 0, 0]);
                const v = [...place.a].map((c) => c * (0.97 + 0.05 * (i % 2)));
                g.quad(on(s, -14, -0.75), on(s, -HALF - 0.8, 0.1), on(e, -HALF - 0.8, 0.1), on(e, -14, -0.75), v);
                g.quad(on(s, HALF + 0.8, 0.1), on(s, 14, -0.75), on(e, 14, -0.75), on(e, HALF + 0.8, 0.1), v);
            }
        }

        // ---- things by the road ----

        const stopNear = (s) => {
            const i = clamp(Math.round((s - road.PRE) / road.GAP), 0, stops.length - 1);
            return s - road.stop(i);
        };
        // kept free around each stop: what is shown there, and the camera's view of it
        const clear = (s, lat) => {
            const d = stopNear(s);
            return d > -46 && d < 44 && lat > -36 && lat < 36;
        };
        function put(s, lat, draw, turn = rnd() * 6.28, sink = 0.1) {
            const p = on(s, lat), g = ground(p[0], p[2]);
            if (g.lake > 0.35 || clear(s, lat)) return false;
            const shape = chunk(p[2]);
            shape.at(p[0], g.y - sink, p[2], turn, (q) => draw(q, lampIn(q), poolIn(q)));
            return true;
        }
        const pickLight = () => [[1, 0.3, 0.22], [0.3, 1, 0.42], [1, 0.78, 0.25], [0.4, 0.65, 1], [1, 0.45, 0.8]][Math.floor(rnd() * 5)];
        for (let s = -60; s < road.end + 60; s += 2.6) {
            const m = road.month(s), snow = snowy(m), side = rnd() < 0.5 ? -1 : 1, far = rnd(), lat = side * (12 + 120 * far ** 1.7), what = rnd(), seed = Math.floor(rnd() * 1e6);
            if (what < 0.6) {
                const h = 6 + rnd() * 6;
                if (rnd() < 0.32 + snow * 0.6) put(s, lat, (q, lamp) => {
                    pine(q, h * 1.25, snow);
                    if (m > 11.15 && far < 0.5 && rnd() < 0.55) for (let i = 0; i < 16; i++) {
                        const y = h * 1.25 * (0.2 + 0.7 * (i / 16)), r = h * 0.33 * (1.02 - i / 16) + 0.15, a = i * 2.4;
                        lamp(Math.cos(a) * r, y, Math.sin(a) * r, pickLight(), 0.75, 0.6);
                    }
                });
                else if (m < 10.1) put(s, lat, (q) => leafy(q, h, along(LEAVES, m + (rnd() - 0.5) * 0.5, [0, 0, 0]).slice(), seed));
                else put(s, lat, (q) => bare(q, h, seed));
            } else if (what < 0.72) put(s, lat, (q) => rock(q, 0.8 + rnd() * 1.8, seed, snow));
            else if (what < 0.82) m < 8.4 ? put(s, side * (9.5 + far * 26), (q) => {
                const c = [WHITE, GOLDC, rgb(0xe86aa0), rgb(0x7a8cf0)][seed % 4];
                for (let i = 0; i < 9; i++) {
                    const x = rnd() * 4 - 2, z = rnd() * 4 - 2, h = 0.4 + rnd() * 0.4;
                    q.box(x, 0, z, 0.1, h, 0.1, rgb(0x5aa83a));
                    q.ball(x, h, z, 0.24, c, 0.7, 5);
                }
            }) : m < 9.4 ? put(s, side * (16 + far * 26), (q) => q.tilt([0, 0, 1], Math.PI / 2, () => q.post(0.9, 0, -1, 1.1, 1.1, 1.6, 10, rgb(0xd2a13f), rgb(0xe6bd62)))) :
                m < 10.12 ? put(s, side * (11 + far * 22), (q, lamp) => pumpkin(q, 0.7 + rnd() * 0.9, lamp), side * -0.8) :
                m > 11 ? put(s, side * (12 + far * 24), (q, lamp) => {
                    if (rnd() < 0.3) snowman(q);
                    else if (rnd() < 0.5) cane(q, 4.4);
                    else present(q, 1.6 + rnd() * 1.4, [REDC, rgb(0x2f9e58), rgb(0x3f6fd8), rgb(0x8c55d0)][Math.floor(rnd() * 4)], GOLDC);
                }, side > 0 ? 3.7 : 2.6) : 0;
            else if (what < 0.9 && m > 11.05) put(s, side * (30 + far * 46), (q, lamp) => house(q, 8 + rnd() * 4, [rgb(0x9c4a3c), rgb(0x496a94), rgb(0xb98a4e), rgb(0x56745c)][seed % 4], lamp, snow, seed), side > 0 ? Math.PI * 0.62 + Math.PI * 0.75 : Math.PI * 0.62);
        }
        // close to the road, so the speed shows: small markers in the day, lamp posts at night
        for (let s = 20; s < road.end; s += 13) {
            const d = stopNear(s), m = road.month(s), night = m > 9.6 && m < 10.15 || m > 11.02;
            if (Math.abs(d) < 30) continue;
            for (const side of [-1, 1]) {
                const p = on(s, side * 7.6), turn = road.at(s).turn;
                chunk(p[2]).at(p[0], p[1], p[2], turn + (side > 0 ? Math.PI : 0), (q) => {
                    if (night) {
                        if ((Math.round(s / 13) + (side > 0 ? 1 : 0)) % 2) lampPost(q, lampIn(q), poolIn(q), snowy(m));
                        return;
                    }
                    q.box(0, -0.5, 0, 0.24, 1.6, 0.24, WHITE);
                    q.box(0, 0.72, 0, 0.27, 0.22, 0.27, REDC);
                });
            }
        }
        // clouds, balloons and hills of light far up
        for (let i = 0; i < 46; i++) {
            const s = rnd() * road.end, m = road.month(s), side = rnd() < 0.5 ? -1 : 1, p = on(s, side * (40 + rnd() * 170), 42 + rnd() * 46);
            if (m > 11.6 && i % 3) continue;
            chunk(p[2]).at(...p, rnd() * 6, (q) => cloud(q, 8 + rnd() * 9, i + 3, m > 10.2 && m < 11 ? rgb(0xdde3ea) : WHITE));
        }
        const floats = [];
        for (const [u, side, up, r, a, b] of [[0.035, 1, 34, 7, 0xd8323c, 0xf2f5fa], [0.075, -1, 46, 8, 0x4d9bff, 0xf2f5fa], [0.16, -1, 38, 7, 0xf0b232, 0xf2f5fa], [0.26, 1, 50, 8, 0x35a05a, 0xf2f5fa], [0.93, -1, 44, 8, 0xd8323c, 0x35a05a]]) {
            const s = new Shape(), p = on(road.PRE + u * (road.last - road.PRE) + 40, side * 62, up);
            balloon(s, r, rgb(a), rgb(b));
            const mesh = new T.Mesh(keep(s.geometry()), lit);
            mesh.position.set(...p);
            group.add(mesh);
            floats.push([mesh, p[1], floats.length]);
        }

        // ---- between the stops ----

        const gates = [], mid = (u) => {
            // moved to where the car is at speed
            const s = road.PRE + u * (road.last - road.PRE), i = clamp(Math.floor((s - road.PRE) / road.GAP), 0, stops.length - 2), d = s - road.stop(i);
            return road.stop(i) + clamp(d, 50, road.GAP - 38);
        };
        const spotAt = (s, lat, draw, turn = 0, up = 0) => {
            const p = on(s, lat), g = chunk(p[2]);
            g.at(p[0], p[1] + up, p[2], road.at(s).turn + Math.PI + turn, (q) => draw(q, lampIn(q), poolIn(q)));
        };
        // Every month starts at a checkpoint.
        for (let month = 6; month <= 11 && stops.length > 1; month++) {
            let u = 0;
            while (u < 1 && monthAt(u) < month - 0.0001) u += 0.002;
            const s = mid(u), name = MONTHS[month], p = on(s, 0), turn = road.at(s).turn + Math.PI;
            chunk(p[2]).at(p[0], p[1], p[2], turn, (q) => {
                const lamp = lampIn(q);
                for (const x of [-1, 1]) for (let i = 0; i < 9; i++) q.box(x * (HALF + 1.4), i * 0.9 - 0.4, 0, 0.9, 0.9, 0.9, i % 2 ? WHITE : REDC);
                for (let i = 0; i < 15; i++) q.box((i - 7) * 0.906, 7.7, 0, 0.906, 0.9, 0.9, i % 2 ? REDC : WHITE);
                for (const x of [-1, 1]) lamp(x * (HALF + 1.4), 8.9, 0, [1, 0.4, 0.35], 1.8, 0);
            });
            const glass = new T.Mesh(keep(new T.PlaneGeometry(HALF * 2 + 1.9, 7.3)), keep(new T.MeshBasicMaterial({ color: new T.Color().setRGB(0.95, 0.25, 0.32), transparent: true, opacity: 0.2, depthWrite: false, side: T.DoubleSide })));
            glass.position.set(p[0], p[1] + 4.05, p[2]);
            glass.rotation.y = turn;
            group.add(glass);
            const b = makeBoard(HALF * 2 + 1.2, 2.5, (c, W, H) => {
                c.fillStyle = NAVY;
                c.fillRect(0, 0, W, H);
                c.fillStyle = GOLD;
                c.fillRect(0, H * 0.93, W, H * 0.07);
                write(c, name, W / 2, H * 0.72, H * 0.72, { max: W * 0.92 });
            });
            b.mesh.position.set(p[0], p[1] + 9.95, p[2]);
            b.mesh.rotation.y = turn;
            const hold = chunk(p[2]);
            hold.at(p[0], p[1], p[2], turn, (q) => q.box(0, 8.6, -0.2, HALF * 2 + 1.5, 2.75, 0.2, DARK));
            group.add(b.mesh);
            gates.push({ s, glass, lit: 0 });
        }
        // Things from the year, each in its month
        if (stops.length > 1) {
            const by = (u, side) => [road.PRE + u * (road.last - road.PRE), side];
            const some = stops.length > 6;
            const show = (u, lat, draw, turn = 0) => {
                const [s] = by(u), i = clamp(Math.floor((s - road.PRE) / road.GAP), 0, stops.length - 2);
                spotAt(road.stop(i) + clamp(s - road.stop(i), 56, road.GAP - 46), lat, draw, turn);
            };
            show(0.05, 20, (q) => loop(q, 9.5, 5, rgb(0x3f6fd8)), 1.1);
            show(0.15, -17, (q) => {
                for (let i = 0; i < 4; i++) q.at(i * 5 - 8, -0.6, (i % 2) * 5, i, () => {
                    q.post(0, 0, 0, 0.09, 0.09, 3.2, 5, WHITE);
                    for (let j = 0; j < 8; j++) {
                        const a = (j / 8) * 6.2832, b = ((j + 1) / 8) * 6.2832;
                        q.tri([Math.cos(b) * 2.2, 2.9, Math.sin(b) * 2.2], [Math.cos(a) * 2.2, 2.9, Math.sin(a) * 2.2], [0, 3.7, 0], j % 2 ? WHITE : [REDC, rgb(0x3f6fd8), GOLDC, rgb(0x35a05a)][i]);
                        q.tri([Math.cos(a) * 2.2, 2.9, Math.sin(a) * 2.2], [Math.cos(b) * 2.2, 2.9, Math.sin(b) * 2.2], [0, 3.6, 0], blend(WHITE, [0.4, 0.4, 0.5], 0.4));
                    }
                });
                q.ball(9, 0.3, 4, 0.9, [REDC, WHITE, rgb(0x3f6fd8), WHITE], 1, 8);
            });
            if (some) show(0.27, -26, (q) => loop(q, 12, 5.5, rgb(0xe08a2c)), -1);
            // week 11 was Rocket League: a goal and its ball
            if (some) show(0.45, 17, (q, lamp) => {
                const net = rgb(0xe8763a), w = 13, h = 6.4, d = 5;
                for (const x of [-w / 2, w / 2]) {
                    q.beam([x, 0, 0], [x, h, 0], 0.5, net);
                    q.beam([x, h, 0], [x, 0, -d], 0.2, WHITE);
                }
                q.beam([-w / 2, h, 0], [w / 2, h, 0], 0.5, net);
                for (let i = 0; i <= 13; i++) q.beam([-w / 2 + (i * w) / 13, h, 0], [-w / 2 + (i * w) / 13, 0, -d], 0.06, WHITE);
                for (let i = 1; i < 6; i++) q.beam([-w / 2, h * (1 - i / 6), (-d * i) / 6], [w / 2, h * (1 - i / 6), (-d * i) / 6], 0.06, WHITE);
                q.ball(1.6, 3.1, 7, 3, [rgb(0xb9c2cf), rgb(0xe3e8f0), rgb(0xb9c2cf), rgb(0xe3e8f0)], 1, 9);
                for (const x of [-w / 2, w / 2]) lamp(x, h + 0.6, 0, [1, 0.5, 0.2], 2.4, 0);
            }, 0.7);
            show(0.85, -21, (q, lamp, pool) => {
                pine(q, 25, 0.1, rgb(0x1d6b42));
                for (let i = 0; i < 90; i++) {
                    const k = i / 90, y = 4 + k * 19, r = 6.6 * (1 - k) + 0.5, a = i * 0.72;
                    lamp(Math.cos(a) * r, y, Math.sin(a) * r, pickLight(), 1.15, 0.7);
                }
                q.at(0, 25.4, 0, 0, () => {
                    for (let i = 0; i < 5; i++) {
                        const a = (i / 5) * 6.2832 + Math.PI / 2, b = a + 0.63, c = a - 0.63;
                        for (const z of [0.4, -0.4]) z > 0
                            ? (q.tri([0, 0, z], [Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0], [Math.cos(b) * 0.8, Math.sin(b) * 0.8, 0], GOLDC), q.tri([0, 0, z], [Math.cos(c) * 0.8, Math.sin(c) * 0.8, 0], [Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0], GOLDC))
                            : (q.tri([0, 0, z], [Math.cos(b) * 0.8, Math.sin(b) * 0.8, 0], [Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0], GOLDC), q.tri([0, 0, z], [Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0], [Math.cos(c) * 0.8, Math.sin(c) * 0.8, 0], GOLDC));
                    }
                });
                lamp(0, 25.4, 0, [1, 0.8, 0.3], 9, 0);
                pool(0, 0.35, 0, 15, [0.4, 0.3, 0.16]);
                for (let i = 0; i < 7; i++) q.at(Math.cos(i * 0.9) * 6.5, 0, Math.sin(i * 0.9) * 6.5, i, () => present(q, 1.6 + (i % 3) * 0.5, [REDC, rgb(0x3f6fd8), rgb(0x2f9e58)][i % 3], GOLDC));
            });
        }

        // ---- the stops themselves ----

        function makeBoard(w, h, paint, { res = tall ? 58 : 64, cut = false, glow = 1 } = {}) {
            const c = el("canvas"), k = Math.min(res, 1600 / Math.max(w, h));
            c.width = Math.round(w * k);
            c.height = Math.round(h * k);
            const x = c.getContext("2d"), texture = keep(new T.Texture(c));
            texture.anisotropy = 8;
            const material = keep(new T.MeshBasicMaterial({ map: texture, side: T.FrontSide, ...(cut && { alphaTest: 0.5 }) }));
            material.color.setRGB(glow, glow, glow);
            const mesh = new T.Mesh(keep(new T.PlaneGeometry(w, h)), material);
            const b = {
                mesh, was: -1,
                draw(p) {
                    if (p === b.was) return;
                    b.was = p;
                    x.setTransform(1, 0, 0, 1, 0, 0);
                    x.clearRect(0, 0, c.width, c.height);
                    paint(x, c.width, c.height, p, b);
                    texture.needsUpdate = true;
                },
            };
            b.draw(0);
            boards.push(b);
            return b;
        }
        const places = stops.map((stop, i) => {
            const at = road.stop(i), p = road.at(at), frame = new T.Matrix4().makeRotationY(p.turn + Math.PI).setPosition(p.x, p.y, p.z);
            const shape = chunk(p.z), was = shape.m, live = [], ticks = [];
            const it = {
                stop, at, frame, i, x: 0, focus: [], yaw: 0, pitch: 0.07, fov: tall ? 58 : 48, seconds: 1.15,
                board(w, h, x, y, z, turn, paint, more = {}) {
                    const b = makeBoard(w, h, paint, more);
                    const m = shape.m.clone().multiply(new T.Matrix4().makeRotationY(turn).setPosition(x, y + h / 2, z));
                    if (more.lean) m.multiply(new T.Matrix4().makeRotationX(more.lean));
                    m.decompose(b.mesh.position, b.mesh.quaternion, b.mesh.scale);
                    group.add(b.mesh);
                    if (more.live !== false) live.push(b);
                    else b.draw(1);
                    return b;
                },
                // A board with its frame and two posts, standing on the ground.
                sign(w, h, x, z, turn, paint, more = {}) {
                    const { legs = 1.2, rim = DARK, thick = 0.3 } = more;
                    shape.at(x, 0, z, turn, (q) => {
                        q.box(0, legs - 0.2, -thick / 2 - 0.02, w + 0.4, h + 0.4, thick, rim);
                        for (const k of [-1, 1]) q.box(k * w * 0.36, -1.4, -thick / 2 - 0.02, 0.32, legs + 1.4, 0.26, rim);
                        it.board(w, h, 0, legs, 0.02, 0, paint, more);
                    });
                },
                mesh(geometry, material) {
                    const m = new T.Mesh(keep(geometry), material ?? lit);
                    m.castShadow = true;
                    group.add(m);
                    return m;
                },
                // n of one car. most: triangles for all the cars of this stop together, all: how many those are.
                crowd(n, of, all = n) {
                    const shape = of && oneShape(of, clamp((matchMedia("(pointer:coarse)").matches ? 90000 : 300000) / all, 700, 6000));
                    const m = new T.InstancedMesh(shape?.geometry ?? (little ??= keep(smallCar())), shape?.materials ?? lit, n);
                    keep(m);
                    m.castShadow = m.receiveShadow = true;
                    m.frustumCulled = false;
                    m.applyMatrix4(frame);
                    group.add(m);
                    it.crowds.push(m);
                    return m;
                },
                // the brake lights of those cars
                glows(n, of) {
                    const glow = of && lampGlow(of);
                    if (!glow) return null;
                    const m = new T.InstancedMesh(glow.geometry, keep(glowMaterial(glow, { value: 0.45 })), n);
                    keep(m);
                    m.frustumCulled = false;
                    m.renderOrder = 3;
                    m.applyMatrix4(frame);
                    group.add(m);
                    it.crowds.push(m);
                    return m;
                },
                tick: (f) => ticks.push(f),
                // corners of what has to be in the picture
                land(x, z) {
                    place.set(x, 0, z).applyMatrix4(frame);
                    return landY(place.x, place.z) - p.y;
                },
                // a car standing on the ground there: its height, and q turned to lie on it
                stand(x, z, turn, size, q) {
                    const c = Math.cos(turn), d = Math.sin(turn), l = 1.25 * size, w = 0.8 * size, h = (a, b) => it.land(x + d * a + c * b, z + c * a - d * b);
                    const [k, m, n, o] = [h(l, w), h(l, -w), h(-l, w), h(-l, -w)], front = new T.Vector3(d * 2 * l, (k + m - n - o) / 2, c * 2 * l).normalize(), side = new T.Vector3(c * 2 * w, (k + n - m - o) / 2, -d * 2 * w), up = front.clone().cross(side).normalize();
                    q.setFromRotationMatrix(new T.Matrix4().makeBasis(up.clone().cross(front), up, front));
                    return (k + m + n + o) / 4 + 0.02;
                },
                see(...pts) {
                    it.focus.push(...pts);
                },
                seeBox(x, z, w, h, turn = 0, y = 0) {
                    const c = Math.cos(turn), s = Math.sin(turn);
                    for (const a of [-w / 2, w / 2]) for (const b of [y, y + h]) it.focus.push([x + a * c, b, z - a * s]);
                },
                update(t, dt, k) {
                    for (const b of live) b.draw(k);
                    for (const f of ticks) f(t, dt, k);
                },
                group, keep, lit, shape, lamp: null, pool: null, tall, car: null, own: car, other, crowds: [], month: road.month(at),
            };
            shape.m = frame.clone();
            it.lamp = lampIn(shape);
            it.pool = poolIn(shape);
            // the car, and a little ahead of it
            it.car = [[-1.2, 0, 2.6], [1.2, 0, 2.6], [-1.2, 1.4, -2.4], [1.2, 1.4, -2.4]];
            BUILD[stop.kind](it, stop, shape);
            shape.m = was;
            return it;
        });

        // ---- into the scene ----

        for (const s of chunks.values()) {
            if (!s.p.length) continue;
            const mesh = new T.Mesh(keep(s.geometry()), lit);
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
        }
        const uniforms = { uTime: { value: 0 }, uScale: { value: 700 }, uNight: { value: 0 } };
        const lampGeo = keep(new T.BufferGeometry());
        lampGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(lamps.p), 3));
        lampGeo.setAttribute("tint", new T.BufferAttribute(new Float32Array(lamps.c), 3));
        lampGeo.setAttribute("kind", new T.BufferAttribute(new Float32Array(lamps.k), 3));
        const lampMesh = new T.Points(lampGeo, keep(new T.ShaderMaterial({ vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, uniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending })));
        lampMesh.frustumCulled = false;
        lampMesh.renderOrder = 3;
        group.add(lampMesh);
        if (pools.p.length) {
            const g = keep(new T.BufferGeometry());
            g.setAttribute("position", new T.BufferAttribute(new Float32Array(pools.p), 3));
            g.setAttribute("tint", new T.BufferAttribute(new Float32Array(pools.c), 3));
            g.setAttribute("uv2", new T.BufferAttribute(new Float32Array(pools.u), 2));
            const mesh = new T.Mesh(g, keep(new T.ShaderMaterial({ vertexShader: POOL_VERT, fragmentShader: POOL_FRAG, uniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
            mesh.frustumCulled = false;
            mesh.renderOrder = 2;
            group.add(mesh);
        }
        for (const it of places) it.update(0, 0, 0);
        for (const it of places) it.setLamp = (i, col) => {
            lampGeo.attributes.tint.setXYZ(i, ...col);
            lampGeo.attributes.tint.needsUpdate = true;
        };
        return {
            group, road, places, gates, floats, uniforms, lampGeo, tall, ground, on,
            dispose() {
                group.removeFromParent();
                for (const x of made) x.dispose?.();
                made.length = 0;
            },
        };
    }

    // A small car like the game's, for when the player's own can't be shown.
    function smallCar(paint = [1, 1, 1]) {
        const s = new Shape(), dark = [0.07, 0.08, 0.1], grey = [0.42, 0.44, 0.5];
        const body = [[-0.5, 0.34, 1.75], [0.5, 0.34, 1.75], [0.62, 0.36, -1.7], [-0.62, 0.36, -1.7]], roof = [[-0.34, 0.62, 1.5], [0.34, 0.62, 1.5], [0.56, 0.92, -1.6], [-0.56, 0.92, -1.6]];
        s.quad(roof[0], roof[1], roof[2], roof[3], paint);
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            s.quad(body[i], body[j], roof[j], roof[i], paint);
        }
        s.quad(body[3], body[2], body[1], body[0], dark);
        s.box(0, 0.8, -0.35, 0.62, 0.36, 1, dark);
        s.box(0, 1.06, -1.6, 1.5, 0.09, 0.42, paint);
        s.box(0, 0.24, 1.72, 1.4, 0.08, 0.4, paint);
        for (const [x, z, r, w] of [[0.82, 1.25, 0.36, 0.34], [-0.82, 1.25, 0.36, 0.34], [0.86, -1.3, 0.42, 0.42], [-0.86, -1.3, 0.42, 0.42]]) {
            s.beam([x * 0.5, r, z], [x, r, z], 0.1, grey);
            s.at(x + w / 2, r, z, 0, () => s.tilt([0, 0, 1], Math.PI / 2, () => s.post(0, 0, 0, r, r, w, 8, dark, grey)));
        }
        return s.geometry();
    }

    // ---------- what stands at each stop ----------

    const out = (k) => 1 - (1 - k) ** 3; // fast, then settling
    const cream = "#f4efe2", ink = "#141a2b";
    function navyBoard(c, W, H, line = GOLD) {
        c.fillStyle = NAVY;
        c.fillRect(0, 0, W, H);
        c.fillStyle = line;
        c.fillRect(0, H * 0.96, W, H * 0.04);
    }
    // A strip of lamps along the top of something, shining down on it.
    function topLamps(s, it, w, y, z, n = 3) {
        for (let i = 0; i < n; i++) {
            const x = ((i + 0.5) / n - 0.5) * w;
            s.beam([x, y, z - 0.2], [x, y + 0.5, z + 1.3], 0.12, DARK);
            s.box(x, y + 0.4, z + 1.4, 0.8, 0.22, 0.5, DARK);
            it.lamp(x, y + 0.35, z + 1.5, [1, 0.86, 0.6], 1.7, 0);
        }
        it.pool(0, 0.1, z + 3, w * 0.62, [0.4, 0.32, 0.18]);
    }
    const checkLine = (s, z, rows = 2) => {
        const n = 12, w = (HALF * 2) / n;
        for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
            const x = -HALF + i * w, a = z - j * w;
            s.quad([x, 0.08, a], [x + w, 0.08, a], [x + w, 0.08, a - w], [x, 0.08, a - w], (i + j) % 2 ? WHITE : rgb(0x10131c));
        }
    };
    function flag(s, x, z, h, col, w = 1.7) {
        s.post(x, -0.2, z, 0.1, 0.07, h + 0.2, 5, STEEL);
        s.tri([x, h, z], [x, h - w * 0.72, z], [x + w, h - w * 0.36, z], col);
        s.tri([x, h, z], [x + w, h - w * 0.36, z], [x, h - w * 0.72, z], col);
    }
    function cup(s, x, y, z, k) {
        s.at(x, y, z, 0, () => {
            s.box(0, 0, 0, 1, 0.35, 1, DARK);
            s.post(0, 0.35, 0, 0.32, 0.14, 0.55, 8, GOLDC);
            s.post(0, 0.9, 0, 0.28, 0.78, 1.15, 8, GOLDC, rgb(0xb67f18));
            for (const e of [-1, 1]) {
                s.beam([e * 0.6, 1.85, 0], [e * 1.12, 1.75, 0], 0.13, GOLDC);
                s.beam([e * 1.12, 1.8, 0], [e * 0.95, 1.3, 0], 0.13, GOLDC);
                s.beam([e * 0.95, 1.32, 0], [e * 0.4, 1.12, 0], 0.13, GOLDC);
            }
        }, k);
    }
    // How many each model stands for, so a crowd of them stays a crowd and not thousands.
    function perModel(n, most) {
        for (const u of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]) if (n / u <= most) return u;
        return Math.ceil(n / most);
    }

    // The car waits on the side where something stands, so both fit in the picture.
    const lane = (it, x) => {
        it.x = x;
        it.car = it.car.map(([a, b, c]) => [a + x, b, c]);
    };
    // Where the middle of something wide goes, so it ends beside the road and not on it.
    const beside = (wide, turn, deep = 0) => HALF + 1.5 + (wide / 2) * Math.cos(turn) + deep * Math.abs(Math.sin(turn));

    const BUILD = {
        start(it, stop, s) {
            const { tall } = it, z = -15, w = tall ? 13 : 17, h = tall ? 7 : 5, y = 5.6, post = w / 2 + 0.6;
            for (const x of [-post, post]) {
                for (let i = 0; i < Math.ceil((y + h) / 1.2) + 1; i++) s.box(x, i * 1.2 - 0.6, z, 1.2, 1.2, 1.2, i % 2 ? WHITE : REDC);
                flag(s, x, z, y + h + 5, GOLDC, 2.4);
            }
            s.box(0, y - 0.25, z - 0.3, w + 0.4, h + 0.5, 0.7, DARK);
            it.board(w, h, 0, y, z + 0.1, 0, (c, W, H) => {
                navyBoard(c, W, H);
                checks(c, 0, 0, W, H * 0.1, 2);
                if (tall) {
                    const parts = stop.name ? [stop.name, stop.phrase.replace(/ so far$/, ""), / so far$/.test(stop.phrase) ? "so far" : null].filter(Boolean) : [stop.phrase[0].toUpperCase() + stop.phrase.slice(1)];
                    parts.forEach((t, i) => write(c, t, W / 2, H * (stop.joined ? 0.88 : 1) * (parts.length > 2 ? [0.42, 0.67, 0.88] : [0.5, 0.8])[i], H * (i ? 0.2 : 0.27), { max: W * 0.92, color: i ? "#fff" : GOLD }));
                    // no room for the green sign beside the road
                    if (stop.joined) write(c, stop.joined, W / 2, H * 0.92, H * 0.1, { max: W * 0.92, color: "rgba(255,255,255,.8)" });
                } else if (stop.name) {
                    write(c, stop.name, W / 2, H * 0.52, H * 0.38, { max: W * 0.92, color: GOLD });
                    write(c, stop.phrase, W / 2, H * 0.83, H * 0.24, { max: W * 0.92 });
                } else write(c, stop.phrase[0].toUpperCase() + stop.phrase.slice(1), W / 2, H * 0.68, H * 0.34, { max: W * 0.92 });
            }, { live: false });
            digits(s, "2026", 0, y + h + 0.3, z - 0.4, tall ? 4.15 : 4.6, GOLDC, rgb(0xa8741a), (x, a, b) => it.lamp(x, a, b, [1, 0.85, 0.5], 0.5, 0.4));
            if (stop.joined && !tall) {
                const [a, b] = [stop.joined.replace(/ since .*/, " since"), stop.joined.replace(/.* since /, "")];
                it.sign(6.4, 2.9, 11.2, -9, -0.3, (c, W, H) => {
                    c.fillStyle = "#1f7a45";
                    c.fillRect(0, 0, W, H);
                    c.strokeStyle = "#fff";
                    c.lineWidth = H * 0.035;
                    c.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H * 0.88);
                    write(c, a, W / 2, H * 0.4, H * 0.23, { max: W * 0.84 });
                    write(c, b, W / 2, H * 0.78, H * 0.34, { max: W * 0.86 });
                }, { live: false, legs: 1.1, rim: WHITE });
            }
            // the start lights go green when the car leaves
            s.box(0, y - 1.35, z + 0.2, 7.2, 1.15, 0.5, DARK);
            const red = [1, 0.12, 0.1], ids = [-2.8, -1.4, 0, 1.4, 2.8].map((x) => {
                s.ball(x, y - 0.78, z + 0.42, 0.4, rgb(0x2a0c10), 1, 8);
                return it.lamp(x, y - 0.78, z + 0.95, red, 2.1, 0, 1);
            });
            let green = null;
            it.leave = (gone) => {
                if (green === gone) return;
                green = gone;
                for (const i of ids) it.setLamp(i, gone ? [0.15, 1, 0.3] : red);
            };
            checkLine(s, -2.9);
            for (const x of [-1, 1]) for (let i = 0; i < 5; i++) s.at(x * (HALF + 3.4 + (i % 2) * 0.4), -0.1, -4 - i * 2.6, 0, () => {
                for (let j = 0; j < 3; j++) s.post(0, j * 0.42, 0, 0.72, 0.72, 0.4, 9, [REDC, WHITE, DARK][j]);
            });
            it.see([-post - 0.6, 0, z], [post + 0.6, y + h + 5.1, z], ...it.car);
            it.pitch = 0.02;
            it.yaw = tall ? 0 : 0.06;
        },

        time(it, stop, s) {
            const { tall } = it, turn = tall ? -0.62 : -0.36, z = tall ? -14 : -19, R = tall ? 5.6 : 5.8, lines = stop.facts, w = tall ? 13 : 16, side = tall ? 0 : R + 0.5, whole = w + side * 2, x = beside(whole + 0.6, turn, 1.5);
            const h = lines.length ? (tall ? 1.7 : 2.3) * lines.length + (tall ? 1.3 : 1.7) : 1.6, up = tall ? h + 0.6 + R : R + 1.4;
            lane(it, tall ? 1 : 2);
            s.at(x, 0, z, turn, () => {
                s.box(side, -1, -1.5, w + 0.6, h + 1.5, 3, rgb(0x4a5168), rgb(0x6b748e));
                if (!tall) s.box(-w / 2, -1, -1.2, 5, 2.2, 3, rgb(0x4a5168), rgb(0x6b748e));
                it.board(w, h, side, 0.25, 0.04, 0, (c, W, H) => {
                    c.fillStyle = "#39415a";
                    c.fillRect(0, 0, W, H);
                    const n = lines.length, row = H / (n + 0.75);
                    lines.forEach((t, i) => write(c, t, W / 2, row * (i + 0.86), row * 0.72, { max: W * 0.94, color: i ? "#fff" : GOLD }));
                    write(c, stop.since, W / 2, H * 0.94, Math.min(row * 0.42, H * 0.3), { max: W * 0.9, color: "rgba(255,255,255,.72)" });
                }, { live: false });
                // the stopwatch
                s.at(tall ? 0 : -w / 2, up, -0.4, 0, () => {
                    s.tilt([1, 0, 0], Math.PI / 2, () => {
                        s.post(0, -1, 0, R + 0.55, R + 0.55, 1.6, 28, GOLDC, rgb(0xd99a22));
                        s.post(0, 0.6, 0, R + 0.2, R + 0.2, 0.12, 28, rgb(0xfff0c4));
                    });
                    for (const [a, l, r] of [[0, 1.9, 0.75], [0.62, 1.2, 0.5], [-0.62, 1.2, 0.5]]) s.tilt([0, 0, 1], a, () => {
                        s.post(0, R + 0.3, 0, r * 0.55, r * 0.55, l * 0.6, 8, STEEL);
                        s.post(0, R + 0.3 + l * 0.5, 0, r, r, l * 0.5, 10, a ? REDC : GOLDC);
                    });
                    it.board(R * 2, R * 2, 0, -R, 0.76, 0, (c, W, H, p) => {
                        const r = W / 2, turnBy = Math.PI * 2 * out(p) * 3;
                        c.fillStyle = cream;
                        c.beginPath();
                        c.arc(r, r, r * 0.995, 0, 7);
                        c.fill();
                        c.lineCap = "butt";
                        c.strokeStyle = GOLD;
                        c.lineWidth = r * 0.13;
                        c.beginPath();
                        c.arc(r, r, r * 0.86, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * out(p));
                        c.stroke();
                        for (let i = 0; i < 60; i++) {
                            const a = (i / 60) * Math.PI * 2, big = i % 5 === 0;
                            c.strokeStyle = ink;
                            c.lineWidth = r * (big ? 0.03 : 0.012);
                            c.beginPath();
                            c.moveTo(r + Math.sin(a) * r * 0.96, r - Math.cos(a) * r * 0.96);
                            c.lineTo(r + Math.sin(a) * r * (big ? 0.8 : 0.87), r - Math.cos(a) * r * (big ? 0.8 : 0.87));
                            c.stroke();
                        }
                        c.strokeStyle = RED;
                        c.lineWidth = r * 0.045;
                        c.beginPath();
                        c.moveTo(r + Math.sin(turnBy) * r * 0.66, r - Math.cos(turnBy) * r * 0.66);
                        c.lineTo(r + Math.sin(turnBy) * r * 0.95, r - Math.cos(turnBy) * r * 0.95);
                        c.stroke();
                        write(c, stop.show(stop.value * out(p)), r * 0.98, r * 1.13, r * 0.74, { max: r * 1.3, color: ink });
                        write(c, stop.unit, r * 0.98, r * 1.45, r * 0.27, { color: ink });
                    }, { cut: true });
                });
                it.seeBox(x, z, whole, up + R + 2, turn);
                it.see(...it.car);
            });
            it.yaw = tall ? 0.66 : 0.24;
            it.seconds = 1.3;
        },

        runs(it, stop, s) {
            const { tall } = it, unit = perModel(stop.attempts, tall ? 80 : 170), n = Math.max(1, Math.round(stop.attempts / unit)), done = stop.finishes > 0 ? Math.max(1, Math.round(stop.finishes / unit)) : 0;
            const X = tall ? 3.75 : 15, Z = tall ? 0 : -20, size = tall ? 1 : 1.15, up = tall ? 4.6 : 5.4, W0 = tall ? 7.1 : 18, H0 = tall ? 4.8 : 7.2;
            const [broad, height, long] = (it.own ? it.own.box.max.toArray().map((v, i) => v - (i === 1 ? 0 : it.own.box.min.getComponent(i))) : [2, 1, 4]).map((v) => v * size), wide = tall ? 3.5 - Math.max(0, long - 3.8) / 2 : 8.4;
            // On an upright screen both halves stand on one side of the road, turned to the camera together.
            const turn = tall ? 0.62 : 0, cx = tall ? -beside(14.8, turn, 2) : 0, cz = tall ? -15 : 0, cos = Math.cos(turn), sin = Math.sin(turn);
            const put = (a, b) => [cx + a * cos + b * sin, cz - a * sin + b * cos];
            tall && lane(it, -1);
            // the pile: each car lies on what is already there
            const at = [], rnd = dice(99), floor = new Map(), key = (x, z) => Math.round(x / 2) + "," + Math.round(z / 2);
            for (let i = 0; i < n; i++) {
                let x = 0, z = 0, y = 1e9;
                // rolls to the lowest of a few places, so it stays a heap and not a tower
                for (let j = 0; j < 7; j++) {
                    const r = Math.min(wide, 1.6 + 0.72 * Math.sqrt(n)) * Math.sqrt(rnd()) * (1 - (tall ? 0.25 : 0.5) * (i / n)), a = rnd() * 6.2832, px = -X + Math.cos(a) * r, pz = Z + Math.sin(a) * r * 0.62;
                    let h = 0;
                    for (const [dx, dz] of [[0, 0], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) h = Math.max(h, floor.get(key(px + dx, pz + dz)) ?? 0);
                    if (h < y) [x, y, z] = [px, h, pz];
                }
                floor.set(key(x, z), y + (tall ? 0.62 : 0.8));
                const loose = y > 0 ? 0.5 : 0.06;
                const [wx, wz] = put(x, z), tip = [(rnd() - 0.5) * loose, rnd() * 6.28, (rnd() - 0.5) * loose], over = y > 0 && rnd() < 0.2;
                at.push({ x: wx, y: y + it.land(wx, wz) + 0.02 + (over ? 0.95 * size : 0), z: wz, q: new T.Quaternion().setFromEuler(new T.Euler(tip[0], tip[1], tip[2] + (over ? Math.PI : 0))), flip: 0, from: 10 + rnd() * 6, start: 0.01 + (i / n) * 0.72 });
            }
            const cars = it.crowd(n, it.own, n + done), park = done ? it.crowd(done, it.own, done * 3) : null, real = !!it.own?.shapes, m = new T.Matrix4(), v = new T.Vector3(), one = new T.Vector3(size, size, size), col = new T.Color();
            const paint = it.own?.color ?? [0.95, 0.75, 0.2];
            // the real car has its own paint: only a little darker here and there
            for (let i = 0; i < n; i++) cars.setColorAt(i, real ? col.setScalar(0.72 + 0.28 * rnd()) : col.setRGB(...blend(paint, [0.45, 0.47, 0.52], 0.25 + 0.5 * rnd())));
            // Wide: a car park. Upright: a rack, tidy beside the heap.
            const per = tall ? 3 : Math.max(4, Math.min(6, Math.ceil(Math.sqrt(done * 2)))), deep = Math.max(2, Math.ceil(done / 18)), floors = tall ? Math.ceil(done / (3 * deep)) : 1, storey = Math.max(1.65, height + 0.4), lot = tall ? long + 0.25 : Math.max(4.6, long + 0.7);
            const q0 = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), turn - (tall ? 0.2 : 0.35));
            for (let i = 0; i < done; i++) {
                park.setColorAt(i, real ? col.setScalar(1) : col.setRGB(...paint));
                const y = tall ? Math.floor(i / (3 * deep)) : 0, row = Math.floor(i / per) - y * deep, [px, pz] = put(X + ((i % per) - (per - 1) / 2) * (tall ? 2.3 : Math.max(2.7, broad + 0.5)), Z + (tall ? 1.6 - row * lot : 4 - row * lot));
                m.compose(v.set(px, tall ? y * storey + 0.3 : it.stand(px, pz, turn - 0.35, size, q0), pz), q0, one);
                park.setMatrixAt(i, m);
            }
            if (tall && done) s.at(...((p) => [p[0], 0, p[1]])(put(X, Z + 1.6 - ((deep - 1) * lot) / 2)), turn, () => {
                for (let i = 0; i < floors; i++) s.box(0, i * storey + 0.12, 0, 7.2, 0.16, deep * lot + 0.4, STEEL);
                for (const e of [-1, 1]) for (const g of [-1, 1]) s.box(e * 3.74, -1, g * ((deep * lot) / 2 + 0.06), 0.24, floors * storey + 1.4, 0.24, DARK);
            });
            let settled = false;
            it.tick((t, dt, k) => {
                if (settled && k >= 1) return;
                for (let i = 0; i < n; i++) {
                    const c = at[i], f = clamp((k - c.start) / 0.26, 0, 1), fall = c.from * (1 - f * f);
                    m.compose(v.set(c.x, c.y + fall, c.z), c.q, f <= 0 ? one.set(0, 0, 0) : one.set(size, size, size));
                    cars.setMatrixAt(i, m);
                }
                one.set(size, size, size);
                cars.instanceMatrix.needsUpdate = true;
                if (park) park.count = Math.ceil(done * smooth(0.45, 1, k));
                settled = k >= 1;
            });
            const big = (c, W, H, n, what, small, color) => {
                write(c, num(n), W / 2, H * (small ? 0.5 : 0.58), H * (tall ? 0.42 : 0.5), { max: W * 0.92, color });
                write(c, what, W / 2, H * (small ? 0.73 : 0.85), H * 0.2, { max: W * 0.92 });
                small && write(c, small, W / 2, H * 0.9, H * 0.12, { max: W * (tall ? 0.8 : 0.92), color: "rgba(255,255,255,.8)" });
            };
            const note = unit > 1 ? "one car = " + num(unit) + " runs" : null, few = n < 45, since = stop.since?.replace("Counted since", "since");
            const high = Math.max(up, ...at.map((c) => c.y + 2)) + (height > 2 ? height - 1.1 : 0);
            const back = Math.max(0, Math.ceil(done / per) - 3) * lot, sign = (w, h, a, b, t, ...more) => it.sign(w, h, ...put(a, b), turn + t, ...more), rack = floors * storey + 0.9;
            sign(W0, H0, -X, Z - (tall ? 3.6 : 7), tall ? 0 : 0.2, (c, W, H, k) => {
                navyBoard(c, W, H, RED);
                big(c, W, H, stop.attempts * out(k), "runs started" + (since && !done ? " " + since : ""), note, "#fff");
            }, { legs: high });
            if (done) {
                sign(tall ? W0 : W0 * 0.8, H0, X, Z - (tall ? 3.6 : 7 + back), tall ? 0 : -0.2, (c, W, H, k) => {
                    navyBoard(c, W, H);
                    big(c, W, H, stop.finishes * out(clamp(k * 1.6 - 0.6, 0, 1)), "finished", stop.since, GOLD);
                }, { legs: tall ? rack : 3.4 });
                if (!tall) for (const e of [-1, 1]) flag(s, X + e * W0 * 0.45 + (e > 0 ? 1.6 : 0.6), Z - 5 - (e < 0 ? 4 + back : 0), e < 0 ? 14 : 12.4, e < 0 ? WHITE : GOLDC, 2);
            }
            if (stop.resets > 0) sign(tall ? 6.6 : few ? 6.4 : 8.6, few || tall ? 2 : 2.7, tall ? -X : few ? -11.5 : -13.5, Z + (tall ? 4.6 : few ? 10.5 : 8), tall ? 0 : 0.24, (c, W, H) => {
                c.fillStyle = "#e2a52a";
                c.fillRect(0, 0, W, H);
                c.save();
                c.beginPath();
                c.rect(0, 0, W, H * 0.16);
                c.clip();
                c.fillStyle = ink;
                for (let i = -1; i < 20; i++) {
                    c.beginPath();
                    c.moveTo(i * H * 0.32, H * 0.16);
                    c.lineTo(i * H * 0.32 + H * 0.16, H * 0.16);
                    c.lineTo(i * H * 0.32 + H * 0.32, 0);
                    c.lineTo(i * H * 0.32 + H * 0.16, 0);
                    c.fill();
                }
                c.restore();
                write(c, plural(stop.resets, "reset", "resets"), W / 2, H * 0.76, H * 0.48, { max: W * 0.9, color: ink });
            }, { live: false, legs: 0.7 });
            if (tall) {
                it.seeBox(cx, cz, 15.2, Math.max(high, done ? rack : 0) + H0 + 0.6, turn);
                if (stop.resets > 0) it.see(((p) => [p[0], 1, p[1]])(put(-X - 3.7, Z + 4.6)));
                it.see(...it.car);
                it.yaw = -0.66;
            } else it.see([-X - W0 / 2, 0, Z - 6], [-X - W0 / 2, high + H0 + 0.4, Z - 6], [X + W0 * 0.42, 0, Z - 6], ...(done ? [[X + (per / 2) * Math.max(2.7, broad + 0.5) + 0.4, 0, Z + 4]] : []), ...(stop.resets > 0 ? [[few ? -14.9 : -18, 0.5, Z + (few ? 10.5 : 8)]] : []), ...it.car);
            it.pitch = tall ? 0.07 : 0.09;
            it.seconds = 1.7;
        },

        tracks(it, stop, s) {
            const { tall } = it, best = stop.top[0], more = stop.top.slice(1, 5), turn = tall ? 0.62 : 0.34, z = tall ? -14 : -19;
            const w = tall ? 13.4 : 16.5, h = tall ? 9.6 : 10, small = tall ? 2.7 : 2.2, cols = tall ? 2 : 1, rows = Math.ceil(more.length / cols), legs = tall ? 0.9 + rows * (small + 0.4) : 1.5, cap = tall ? 0.36 : 0.31;
            const list = tall || !more.length ? 0 : 9.4, whole = w + (list && list + 0.6), mid = (whole - w) / 2, x = -beside(whole + 0.7, turn);
            lane(it, tall ? -1 : -2);
            const show = (board, t) => {
                const src = trackOf(t.id)?.thumb;
                src && picture(src).then((img) => {
                    board.img = img;
                    const k = board.was;
                    board.was = -1;
                    board.draw(k);
                });
            };
            s.at(x, 0, z, turn, () => {
                s.box(mid, legs - 0.3, -0.42, w + 0.7, h + 0.6, 0.6, DARK);
                for (const e of [-1, 0, 1]) s.post(mid + e * w * 0.38, -1.2, -0.7, 0.34, 0.34, legs + 1.4, 7, STEEL);
                const main = it.board(w, h, mid, legs, 0, 0, (c, W, H, p, me) => {
                    const ribbon = stop.since ? (tall ? 0.9 : 0.76) : tall ? 0.52 : 0.42;
                    c.fillStyle = "#28346a";
                    c.fillRect(0, 0, W, H);
                    me.img && cover(c, me.img, 0, 0, W, H * (1 - cap));
                    c.fillStyle = NAVY;
                    c.fillRect(0, H * (1 - cap), W, H * cap);
                    c.fillStyle = GOLD;
                    c.fillRect(0, H * (1 - cap), W, H * 0.014);
                    c.beginPath();
                    c.moveTo(0, 0);
                    c.lineTo(W * ribbon, 0);
                    c.lineTo(W * ribbon - H * 0.05, H * 0.125);
                    c.lineTo(0, H * 0.125);
                    c.fill();
                    write(c, "Most driven" + (stop.since ? stop.since.replace("Counted", "") : ""), W * 0.03, H * 0.094, H * 0.086, { align: "left", color: ink, max: W * (ribbon - 0.08) });
                    write(c, plain(best.name), W * 0.04, H * (1 - cap * 0.52), H * cap * 0.42, { align: "left", max: W * 0.92 });
                    write(c, spent(best.seconds * out(p)) + ", " + plural(best.attempts * out(p), "attempt", "attempts"), W * 0.04, H * (1 - cap * 0.13), H * cap * 0.3, { align: "left", max: W * 0.92, color: GOLD });
                });
                show(main, best);
                s.at(mid, 0, 0, 0, () => topLamps(s, it, w, legs + h + 0.2, 0));
                const sw = tall ? w / cols - 0.35 : list;
                if (list) for (const e of [-1, 1]) s.box(-(whole - list) / 2 + e * list * 0.36, -1.2, -0.5, 0.4, legs + 1.4 + h * 0.9, 0.3, DARK);
                more.forEach((t, i) => {
                    const cx = tall ? ((i % cols) - (cols - 1) / 2) * (w / cols) : -(whole - list) / 2, y = tall ? legs - 0.45 - (small + 0.35) * (Math.floor(i / cols) + 1) : legs + h - small - i * (small + 0.4);
                    s.box(cx, y - 0.1, -0.3, sw + 0.2, small + 0.2, 0.3, DARK);
                    const b = it.board(sw, small, cx, y, 0, 0, (c, W, H, p, me) => {
                        c.fillStyle = tall ? "#28346a" : NAVY;
                        c.fillRect(0, 0, W, H);
                        const left = tall ? W * 0.04 : W * 0.34, max = tall ? W * 0.92 : W * 0.63;
                        me.img && (tall ? cover(c, me.img, 0, 0, W, H * 0.6) : cover(c, me.img, 0, 0, W * 0.31, H));
                        if (tall) {
                            c.fillStyle = NAVY;
                            c.fillRect(0, H * 0.5, W, H * 0.5);
                        }
                        write(c, i + 2 + ". " + plain(t.name), left, H * (tall ? 0.71 : 0.45), H * (tall ? 0.2 : 0.34), { align: "left", max });
                        write(c, spent(t.seconds), left, H * (tall ? 0.93 : 0.84), H * (tall ? 0.19 : 0.3), { align: "left", max, color: GOLD });
                    }, { live: false, res: 80 });
                    show(b, t);
                });
            });
            it.seeBox(x, z, whole + 0.6, legs + h + (tall ? 0.6 : 1.4), turn);
            it.see(...it.car);
            it.yaw = tall ? -0.66 : -0.2;
        },

        // Every attempt is a mark on the wall. The last one got it.
        wall(it, stop, s) {
            const { tall } = it, w = tall ? 14 : 23, h = tall ? 14.5 : 10.5, turn = tall ? -0.62 : -0.24, x = beside(w, turn, 1.4), z = tall ? -14 : -19;
            lane(it, tall ? 1 : 2.2);
            const each = perModel(stop.attempts, 1000), marks = Math.ceil(stop.attempts / each);
            let base = null;
            const ground = (W, H) => {
                base = el("canvas");
                base.width = W;
                base.height = H;
                const c = base.getContext("2d"), rnd = dice(5);
                c.fillStyle = "#5b606b";
                c.fillRect(0, 0, W, H);
                for (let i = 0; i < 900; i++) {
                    c.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.05)";
                    c.fillRect(rnd() * W, rnd() * H, rnd() * W * 0.03, rnd() * W * 0.02);
                }
                c.strokeStyle = "rgba(0,0,0,.28)";
                c.lineWidth = W * 0.003;
                for (let i = 1; i < 4; i++) {
                    c.beginPath();
                    c.moveTo((i * W) / 4, 0);
                    c.lineTo((i * W) / 4, H);
                    c.stroke();
                }
            };
            s.at(x, 0, z, turn, () => {
                s.box(0, -1, -0.75, w, h + 1, 1.4, rgb(0x6d7380), rgb(0x8a909c));
                for (let i = 0; i < 7; i++) s.box(-w / 2 + (i + 0.5) * (w / 7), h, -0.75, w / 7 - 0.5, 0.5 + (i % 3) * 0.28, 1.4, rgb(0x6d7380));
                it.board(w, h, 0, 0, 0, 0, (c, W, H, p) => {
                    if (!base) ground(W, H);
                    c.drawImage(base, 0, 0);
                    const n = Math.round(marks * out(p)), big = H * (tall ? 0.16 : 0.24), pad = W * 0.04;
                    const px = write(c, num(stop.attempts * out(p)), pad, H * (tall ? 0.165 : 0.24), big, { align: "left" });
                    c.font = `italic ${px}px ForcedSquare, Arial, sans-serif`;
                    const wide = c.measureText(num(stop.attempts)).width + pad * 1.6;
                    write(c, tall ? "attempts" : "attempts for one PB", wide, H * (tall ? 0.165 : 0.24), big * (tall ? 0.62 : 0.56), { align: "left", max: W - wide - pad });
                    if (tall) write(c, "for one PB on", pad, H * 0.235, H * 0.052, { align: "left", color: "rgba(255,255,255,.85)" });
                    write(c, tall ? plain(stop.name) : "on " + plain(stop.name), pad, H * (tall ? 0.3 : 0.345), H * (tall ? 0.062 : 0.088), { align: "left", max: W - pad * 2, color: "#ffd98a" });
                    // fives: four strokes and one across
                    const top = H * (tall ? 0.34 : 0.4), high = H * (tall ? 0.855 : 0.83) - top, groups = Math.ceil(marks / 5);
                    let cols = 1;
                    for (; cols < 200; cols++) if ((Math.ceil(groups / cols) * ((W - pad * 2) / cols) * 0.92) <= high) break;
                    cols = Math.max(cols, tall ? 5 : 9);
                    const gw = (W - pad * 2) / cols, gh = gw * 0.92, sw = gw * 0.17;
                    c.lineCap = "round";
                    c.lineWidth = Math.max(1.5, gw * 0.055);
                    for (let i = 0; i < n; i++) {
                        const g = Math.floor(i / 5), j = i % 5, gx = pad + (g % cols) * gw, gy = top + Math.floor(g / cols) * gh, wob = hash(i, 3) - 0.5, last = i === marks - 1;
                        c.strokeStyle = last ? "#ffcf4a" : "rgba(244,246,250,.9)";
                        if (last) c.lineWidth *= 2;
                        c.beginPath();
                        if (j < 4) {
                            c.moveTo(gx + sw * (j + 0.9) + wob * sw * 0.4, gy + gh * 0.12);
                            c.lineTo(gx + sw * (j + 0.7) - wob * sw * 0.4, gy + gh * 0.8);
                        } else {
                            c.moveTo(gx + sw * 0.15, gy + gh * (0.68 + wob * 0.1));
                            c.lineTo(gx + sw * 4.6, gy + gh * (0.24 + wob * 0.1));
                        }
                        c.stroke();
                    }
                    if (p > 0.9) write(c, lap(stop.best) + " in the end", W - pad, H * 0.955, H * (tall ? 0.062 : 0.1), { align: "right", color: "#ffcf4a", max: W * 0.7 });
                    if (each > 1) write(c, "one mark = " + each, pad * 1.9, H * 0.955, H * (tall ? 0.032 : 0.05), { align: "left", color: "rgba(255,255,255,.75)" });
                });
                topLamps(s, it, w, h + 0.8, 0, tall ? 3 : 4);
                const lamp = it.lamp;
                for (const [px, pz, r] of [[-w / 2 + 0.3, 1.3, 0.62], [w / 2 + 1.9, 0.4, 1.5], [w / 2 + 3.6, 1.8, 0.9]]) if (it.month > 9.4 && it.month < 10.2) s.at(px, -0.1, pz, 0.1, () => pumpkin(s, r, lamp));
            });
            it.seeBox(x, z, w, h + 1.6, turn);
            it.see(...it.car);
            it.yaw = tall ? 0.66 : 0.16;
            it.seconds = 1.7;
        },

        climb(it, stop, s) {
            const { tall, own } = it, n = clamp(stop.pbs || 2, 2, tall ? 7 : 9), turn = tall ? 0.62 : 0.28, z = tall ? -14 : -19, w = tall ? 13.6 : 21, x = -beside(w, turn, 1), hi = 6.4, lo = 2.3;
            // The first and the last step are as wide as a car and carry the times. The ones between share the rest.
            const end = Math.max(w / n, tall ? 4.9 : 5.2), mid = n > 2 ? (w - end * 2) / (n - 2) : 0;
            const from = (i) => -w / 2 + (i ? end + (i - 1) * mid : 0), wide = (i) => (i && i < n - 1 ? mid : end), centre = (i) => from(i) + wide(i) / 2;
            lane(it, tall ? -1 : -2);
            const top = (i) => mix(hi, lo, out(i / (n - 1)) * 0.6 + (i / (n - 1)) * 0.4);
            s.at(x, 0, z, turn, () => {
                for (let i = 0; i < n; i++) s.box(centre(i), -1, -1.8, wide(i) - 0.1, top(i) + 1, 3.6, i === n - 1 ? GOLDC : i % 2 ? rgb(0x3f6fd8) : rgb(0x315bbb), i === n - 1 ? rgb(0xffd98a) : rgb(0x7ea2f0));
                const bw = tall ? 13.6 : 15, bh = tall ? 5.4 : 5, bx = tall ? 0 : w / 2 - bw / 2, y = tall ? hi + 3.6 : 7.8;
                for (const e of [-1, 1]) s.box(bx + e * bw * 0.4, -1, -4.95, 0.4, y + 1.6, 0.4, DARK);
                s.box(bx, y - 0.2, -4.4, bw + 0.5, bh + 0.4, 0.35, DARK);
                it.board(bw, bh, bx, y, -4.19, 0, (c, W, H, p) => {
                    navyBoard(c, W, H);
                    const d = (stop.first - stop.last) * out(p);
                    write(c, p < 1 ? faster(Math.round(d)) : faster(stop.first - stop.last), W / 2, H * 0.47, H * 0.38, { max: W * 0.92, color: GOLD });
                    write(c, "on " + plain(stop.name), W / 2, H * 0.7, H * 0.19, { max: W * 0.92 });
                    if (stop.pbs > 1) write(c, "in " + num(stop.pbs) + " PBs", W / 2, H * 0.9, H * 0.15, { max: W * 0.92, color: "rgba(255,255,255,.8)" });
                });
                // the plates sit on their own step, the same gap all round
                const plate = (i, text, small) => {
                    const pw = Math.min(wide(i) - 0.1, 5.4) - 0.5, ph = 1.8;
                    s.box(centre(i), top(i) - 0.25 - ph - 0.1, 0.02, pw + 0.2, ph + 0.2, 0.1, DARK);
                    it.board(pw, ph, centre(i), top(i) - 0.25 - ph, 0.09, 0, (c, W, H) => {
                        c.fillStyle = NAVY;
                        c.fillRect(0, 0, W, H);
                        write(c, small, W / 2, H * 0.33, H * 0.26, { color: "rgba(255,255,255,.8)" });
                        write(c, text, W / 2, H * 0.84, H * 0.52, { max: W * 0.92, color: i ? GOLD : "#fff" });
                    }, { live: false });
                };
                plate(0, lap(stop.first), "First");
                plate(n - 1, lap(stop.last), "Now");
                topLamps(s, it, bw, y + bh + 0.2, -4.2);
                // The player's car jumps from the first time to the last.
                const box = own?.box ?? new T.Box3(new T.Vector3(-1, 0, -1.9), new T.Vector3(1, 1, 1.9)), long = box.max.z - box.min.z, size = Math.min(1.15, (end - 0.5) / long, 3.3 / (box.max.x - box.min.x));
                const car = own?.group ? twin(own) : null, body = car?.group ?? it.mesh(smallCar([0.95, 0.75, 0.2]));
                if (car) it.group.add(body);
                const base = s.m.clone(), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), k3 = new T.Vector3(size, size, size), off = ((box.max.z + box.min.z) / 2) * size;
                const X = centre(n - 1) - centre(0), drop = top(n - 1) - top(0), up = tall ? 2.6 : 2.4, spin = new T.Quaternion(), roll = new T.Euler();
                it.tick((t, dt, k) => {
                    const u = clamp((k - 0.14) / 0.66, 0, 1), land = clamp((k - 0.8) / 0.2, 0, 1), back = clamp(k / 0.14, 0, 1);
                    const y = top(0) + drop * u + 4 * up * u * (1 - u) + (land > 0 ? Math.abs(Math.sin(land * Math.PI * 2)) * 0.3 * (1 - land) : 0) + 0.02;
                    const nose = Math.atan2(drop + 4 * up * (1 - 2 * u), X) * smooth(0, 0.16, u) * smooth(1, 0.8, u) - 0.05 * Math.sin(back * Math.PI);
                    // turned about its middle, so its low end would go into the step
                    const tip = (Math.abs(Math.sin(nose)) * long * size) / 2 * smooth(0.45, 0.15, u);
                    m.compose(v.set(centre(0) + X * u - off * Math.cos(nose), y + tip - off * Math.sin(nose), -1.8), q.setFromEuler(e.set(-nose, Math.PI / 2, 0, "YXZ")), k3).premultiply(base);
                    m.decompose(body.position, body.quaternion, body.scale);
                    car?.wheels.forEach((o) => o.mesh.quaternion.copy(spin.setFromEuler(roll.set(((X * u) / (0.33 * size)) % 6.2832, 0, 0))).multiply(o.q));
                });
                it.see(...[[-w / 2, 0], [w / 2, 0], [-w / 2, tall ? y + bh + 1 : hi + 2], [w / 2, y + bh + 1]].map(([a, b]) => [x + a * Math.cos(turn), b, z - a * Math.sin(turn)]), ...it.car);
            });
            it.yaw = tall ? -0.66 : -0.18;
            it.seconds = 1.7;
        },

        places(it, stop, s) {
            const { tall } = it, turn = tall ? -0.62 : -0.3, z = tall ? -14 : -19, bw = tall ? 4.7 : 6.6;
            const blocks = [stop.tens > 0 ? [num(stop.tens), stop.tens === 1 ? "top 10" : "top 10s", 5.4, "#2b49a8", stop.tens] : null, [ordinal(stop.best), "best place", 8.2, "#b8231f", 0], [num(stop.ranked), stop.ranked === 1 ? "track" : "tracks", 4.4, "#2b49a8", stop.ranked]].filter(Boolean);
            const w = bw * blocks.length, base = tall ? 3.5 : 2.7, x = beside(w + 1.4, turn, 1.4);
            lane(it, tall ? 1 : 2);
            s.at(x, 0, z, turn, () => {
                s.box(0, -1, -1.6, w + 1.4, base + 1, 6, rgb(0x36405e), SNOW);
                it.board(w + 1, base - 0.3, 0, 0.12, 1.43, 0, (c, W, H) => {
                    c.fillStyle = "#1b2440";
                    c.fillRect(0, 0, W, H);
                    write(c, stop.held ?? ordinal(stop.best) + " " + stop.where, W / 2, H * 0.42, H * 0.34, { max: W * 0.94, color: GOLD });
                    write(c, stop.played, W / 2, H * 0.86, H * 0.3, { max: W * 0.94 });
                }, { live: false });
                blocks.forEach(([big, what, h, col, count], i) => {
                    const cx = (i - (blocks.length - 1) / 2) * bw;
                    s.box(cx, base, -1.6, bw - 0.1, h, 4.4, rgb(parseInt(col.slice(1), 16), 0.8), SNOW);
                    it.board(bw - 0.4, h - 0.3, cx, base + 0.1, 0.63, 0, (c, W, H, p) => {
                        c.fillStyle = col;
                        c.fillRect(0, 0, W, H);
                        const mid = H / 2, size = Math.min(W * 0.5, H * 0.56);
                        write(c, count ? num(count * out(p)) : big, W / 2, mid + size * 0.2, size, { max: W * 0.9 });
                        write(c, what, W / 2, mid + size * 0.2 + W * 0.2, W * 0.165, { max: W * 0.92 });
                    });
                });
                const centre = (blocks.findIndex((b) => b[1] === "best place") - (blocks.length - 1) / 2) * bw, up = base + 8.2;
                if (stop.wrs > 0 || stop.best <= 3) {
                    const n = Math.min(3, Math.max(1, stop.wrs));
                    for (let i = 0; i < n; i++) cup(s, centre + (i - (n - 1) / 2) * (tall ? 1.55 : 2), up, -1.4, tall ? 0.8 : 1);
                    it.lamp(centre, up + 1.8, 0.4, [1, 0.8, 0.35], 4.5, 0.2);
                } else flag(s, centre, -1.6 + 0, up + 4, GOLDC, 2.4);
                // one flag a week, gold where the player has a time
                const wide = Math.max(w, 12) + 3;
                for (let i = 1; i <= stop.of; i++) {
                    const fx = ((i - 0.5) / stop.of - 0.5) * wide, on = stop.weeks.includes(i);
                    s.at(fx + 1.4, 0, -6.5, 0, () => flag(s, 0, 0, on ? 13.4 : 11.6, on ? GOLDC : rgb(0x59668a), 1.25));
                    if (on) it.lamp(fx + 1.4, 13.6, -6.5, [1, 0.82, 0.45], 1.3, 0.3);
                }
                for (const e of [-1, 1]) it.lamp(e * (w / 2 + 1.6), 0.9, 2.4, [1, 0.85, 0.6], 3, 0);
                it.pool(0, 0.12, 3, 11, [0.42, 0.34, 0.2]);
                it.see(...[[-w / 2 - 0.8, 0], [w / 2 + 0.8, 0], [-w / 2, 13.6], [w / 2, 13.6]].map(([a, b]) => [x + a * Math.cos(turn), b, z - a * Math.sin(turn)]), ...it.car);
            });
            it.yaw = tall ? 0.66 : 0.18;
        },

        // One block for every track that was won.
        rival(it, stop, s) {
            const { tall } = it, turn = tall ? 0.62 : 0.26, z = tall ? -14 : -19, tw = tall ? 5.4 : 5.8, gap = tall ? 7 : 9.6, most = Math.max(stop.won, stop.lost, 1), unit = Math.min(1.1, (tall ? 8.4 : 7.6) / most), base = 3;
            const bw = tall ? 6.8 : 9, bh = tall ? 4 : 3.7, x = -beside(gap + bw, turn, 1.1);
            s.at(x, 0, z, turn, () => {
                s.box(0, -1, -1.2, gap + bw, base + 1, 4.6, rgb(0x36405e), SNOW);
                it.board(gap + bw - 0.4, base - 0.6, 0, 0.3, 1.13, 0, (c, W, H) => {
                    c.fillStyle = "#1b2440";
                    c.fillRect(0, 0, W, H);
                    write(c, "You met on " + plural(stop.both, "track", "tracks"), W / 2, H * 0.7, H * 0.6, { max: W * 0.94 });
                }, { live: false });
                for (const [side, n, name, a, b, css] of [[-1, stop.won, stop.you, rgb(0xf0b232), rgb(0xd3941c), GOLD], [1, stop.lost, stop.rival, rgb(0xd8323c), rgb(0xb3242e), RED]]) {
                    const h = Math.max(0.25, n * unit), tower = new Shape(), cx = (side * gap) / 2;
                    for (let i = 0; i < Math.max(1, n); i++) tower.box(0, i * unit, 0, tw, Math.max(0.06, unit < 0.4 ? unit : unit - 0.1), 3.2, n ? (i % 2 ? b : a) : STEEL);
                    const mesh = it.mesh(tower.geometry());
                    s.m.clone().multiply(new T.Matrix4().makeTranslation(cx, base, -1.2)).decompose(mesh.position, mesh.quaternion, mesh.scale);
                    const board = it.board(bw, bh, cx, base + h + 0.35, 0.3, 0, (c, W, H, p) => {
                        navyBoard(c, W, H, css);
                        write(c, num(n * out(p)), W / 2, H * 0.55, H * 0.5, { color: css === RED ? "#ff8d86" : GOLD });
                        write(c, name, W / 2, H * 0.85, H * 0.25, { max: W * 0.92 });
                    });
                    const plate = new Shape();
                    plate.box(0, -bh / 2 - 0.2, -0.3, bw + 0.4, bh + 0.4, 0.5, DARK, SNOW);
                    plate.box(0, -bh / 2 - 0.5, -0.5, 1, 0.5, 1, DARK);
                    const back = it.mesh(plate.geometry()), y = board.mesh.position.y;
                    back.quaternion.copy(board.mesh.quaternion);
                    it.tick((t, dt, k) => {
                        const up = Math.max(0.001, out(k));
                        mesh.scale.y = up;
                        board.mesh.position.y = y - h * (1 - up);
                        back.position.copy(board.mesh.position);
                    });
                }
                it.pool(0, 0.12, 3, 12, [0.42, 0.32, 0.22]);
                const high = base + most * unit + bh + 0.8, w = gap + bw;
                it.see(...[[-w / 2, 0], [w / 2, 0], [-w / 2, high], [w / 2, high]].map(([a, b]) => [x + a * Math.cos(turn), b, z - a * Math.sin(turn)]), ...(tall ? [[-3.8, 0, 2.6], [-3.8, 1.4, -2.4], [1.6, 0, 2], [1.6, 1.4, -2.6]] : [[-4.4, 0, 2.6], [-1.2, 1.4, -2.4], [3.8, 0, 0]]));
            });
            it.x = tall ? -2.6 : -2.8;
            it.rivalAt = [tall ? 0.6 : 2.4, tall ? -0.4 : -0.8];
            it.yaw = tall ? -0.66 : -0.16;
            it.seconds = 1.4;
        },

        // A number plate with the kind of driver on it.
        type(it, stop, s) {
            const { tall } = it, w = tall ? 14 : 20, h = tall ? 6.4 : 6.6, turn = tall ? -0.62 : -0.28, x = beside(w + 0.9, turn), z = tall ? -14 : -19, legs = tall ? 5.6 : 4.8, name = stop.name.replace(/^The /, "").replace(/^./, (c) => c.toUpperCase());
            lane(it, tall ? 1 : 2);
            s.at(x, 0, z, turn, () => {
                for (const e of [-1, 1]) s.post(e * w * 0.4, -1, -0.8, 0.36, 0.36, legs + h + 1.6, 7, DARK);
                s.box(0, legs - 0.45, -0.5, w + 0.9, h + 0.9, 0.5, rgb(0x20283a), SNOW);
                it.board(w, h, 0, legs, 0, 0, (c, W, H) => {
                    c.fillStyle = "#f6f7f2";
                    c.fillRect(0, 0, W, H);
                    c.strokeStyle = "#1a2136";
                    c.lineWidth = H * 0.03;
                    c.strokeRect(H * 0.045, H * 0.045, W - H * 0.09, H * 0.91);
                    const e = tall ? 0 : W * 0.115;
                    c.fillStyle = "#1f47b8";
                    if (tall) c.fillRect(H * 0.06, H * 0.06, W - H * 0.12, H * 0.2);
                    else c.fillRect(H * 0.06, H * 0.06, e, H * 0.88);
                    if (tall) write(c, "NSWS 2026", W / 2, H * 0.205, H * 0.13, {});
                    else {
                        write(c, "NSWS", H * 0.06 + e / 2, H * 0.42, H * 0.15, { max: e * 0.86 });
                        write(c, "2026", H * 0.06 + e / 2, H * 0.62, H * 0.15, { max: e * 0.86, color: "#ffd98a" });
                    }
                    const mid = e + (W - e) / 2 + (tall ? 0 : H * 0.03);
                    /^The /.test(stop.name) && write(c, "The", mid, H * (tall ? 0.45 : 0.3), H * (tall ? 0.15 : 0.18), { color: "#4a5474" });
                    write(c, name, mid, H * (tall ? 0.8 : 0.76), H * (tall ? 0.34 : 0.46), { max: (W - e) * 0.86, color: ink });
                }, { live: false });
                const rw = w * (tall ? 1 : 0.86), rh = tall ? 3.4 : 2.9;
                s.box(0, legs - 0.9 - rh - 0.2, -0.45, rw + 0.4, rh + 0.4, 0.4, DARK, SNOW);
                it.board(rw, rh, 0, legs - 0.9 - rh, -0.2, 0, (c, W, H) => {
                    navyBoard(c, W, H);
                    write(c, stop.why, W / 2, H * (stop.since ? 0.5 : 0.62), H * 0.36, { max: W * 0.94, color: GOLD });
                    stop.since && write(c, "Counted since " + dayText(stop.since), W / 2, H * 0.83, H * 0.2, { max: W * 0.9, color: "rgba(255,255,255,.8)" });
                }, { live: false });
                for (const a of [-1, 1]) for (const b of [0.12, 0.88]) s.tilt([1, 0, 0], Math.PI / 2, () => s.post(a * w * 0.44, 0, -(legs + h * b), 0.26, 0.26, 0.16, 8, STEEL));
                const n = tall ? 13 : 17;
                for (let i = 0; i <= n; i++) for (const y of [legs - 0.4, legs + h + 0.4]) it.lamp((i / n - 0.5) * (w + 0.7), y, 0.2, i % 2 ? [1, 0.8, 0.4] : [1, 0.42, 0.34], 1.1, 0.8, 1);
                for (let i = 1; i < 6; i++) for (const e of [-1, 1]) it.lamp(e * (w / 2 + 0.35), legs - 0.4 + (i / 6) * (h + 0.8), 0.2, i % 2 ? [1, 0.42, 0.34] : [1, 0.8, 0.4], 1.1, 0.8, 1);
                it.pool(0, 0.12, 3, 11, [0.42, 0.32, 0.2]);
            });
            it.seeBox(x, z, w + 1, legs + h + 0.8, turn);
            it.see(...it.car);
            it.yaw = tall ? 0.66 : 0.18;
        },

        // The drive-in, with everybody there.
        together(it, stop, s) {
            const { tall } = it, rows = stop.rows, w = tall ? 15.5 : 25, h = tall ? 15.5 : 13.6, legs = tall ? 3.8 : 4, turn = tall ? 0.62 : 0.26, x = -beside(w + 1, turn), z = tall ? -23 : -31;
            lane(it, tall ? -1 : -2);
            s.at(x, 0, z, turn, () => {
                s.box(0, legs - 0.5, -0.8, w + 1, h + 1, 1.2, rgb(0x20283a), SNOW);
                for (const e of [-0.42, -0.14, 0.14, 0.42]) s.box(e * w, -1.5, -1, 0.7, legs + 1.5, 0.7, DARK);
                it.board(w, h, 0, legs, 0, 0, (c, W, H, p) => {
                    c.fillStyle = "#f2efe6";
                    c.fillRect(0, 0, W, H);
                    const pad = W * 0.05, head = H * (tall ? 0.12 : 0.17), row = (H - head - H * 0.05) / rows.length;
                    write(c, "Everybody together", pad, head * 0.84, head * 0.62, { align: "left", max: W - pad * 2, color: "#1f47b8" });
                    rows.forEach(([n, what], i) => {
                        const k = out(clamp(p * (rows.length * 0.55 + 1) - i * 0.55, 0, 1));
                        if (!k) return;
                        const y = head + row * (i + 0.78), size = Math.min(row * 0.88, H * 0.16);
                        if (tall) {
                            write(c, num(n * k), pad, y - row * 0.22, size * 0.66, { align: "left", max: W * 0.9, color: ink });
                            write(c, what, pad, y + row * 0.1, size * 0.36, { align: "left", max: W * 0.9, color: "#4a5474" });
                        } else {
                            write(c, num(n * k), W * 0.37, y, size, { align: "right", max: W * 0.33, color: ink });
                            write(c, what, W * 0.4, y, size * 0.62, { align: "left", max: W * 0.56, color: "#4a5474" });
                        }
                    });
                }, { glow: 0.97 });
            });
            const rnd = dice(41), n = tall ? 34 : 54, cars = it.crowd(n, it.other), glows = it.glows(n, it.other), m = new T.Matrix4(), col = new T.Color(), q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI + turn), v = new T.Vector3(), one = new T.Vector3(1.1, 1.1, 1.1), per = tall ? 6 : 10;
            const colors = [[0.9, 0.24, 0.26], [0.95, 0.76, 0.22], [0.28, 0.5, 0.95], [0.25, 0.72, 0.4], [0.94, 0.95, 0.98], [0.62, 0.36, 0.86], [0.95, 0.5, 0.18]], c = Math.cos(turn), d = Math.sin(turn);
            for (let i = 0; i < n; i++) {
                const a = ((i % per) - (per - 1) / 2) * 2.9 + (Math.floor(i / per) % 2) * 1.1, b = 5 + Math.floor(i / per) * 4.6, px = x + a * c + b * d, pz = z - a * d + b * c;
                if (px > -HALF - 2.4) {
                    m.makeScale(0, 0, 0);
                    cars.setMatrixAt(i, m);
                    glows?.setMatrixAt(i, m);
                    cars.setColorAt(i, col.setRGB(1, 1, 1));
                    continue;
                }
                m.compose(v.set(px, it.stand(px, pz, Math.PI + turn, 1.1, q), pz), q, one);
                cars.setMatrixAt(i, m);
                cars.setColorAt(i, col.setRGB(...colors[Math.floor(rnd() * 7)]));
                if (glows) glows.setMatrixAt(i, m);
                else for (const e of [-1, 1]) it.lamp(...v.set(e * 0.45, 0.8, -1.76).applyMatrix4(m).toArray(), [1, 0.12, 0.08], 0.75, 0);
            }
            it.pool(x + 6 * d, 0.14, z + 6 * c, w * 0.75, [0.34, 0.36, 0.42]);
            it.seeBox(x, z, w + 1, legs + h + 0.8, turn);
            it.see(...it.car);
            it.yaw = tall ? -0.66 : -0.18;
            it.pitch = 0.09;
            it.seconds = 2;
        },

        finish(it, stop, s) {
            const { tall } = it, z = -15, y = 6.2, w = 16, post = w / 2 + 0.5;
            for (const x of [-post, post]) {
                for (let i = 0; i < 9; i++) s.box(x, i - 0.6, z, 1.2, 1, 1.2, i % 2 ? WHITE : rgb(0x10131c));
                it.lamp(x, 9, z, [1, 0.85, 0.5], 4, 0);
            }
            s.box(0, y - 0.2, z - 0.3, w + 0.4, 2.8, 0.7, DARK, SNOW);
            it.board(w, 2.4, 0, y, z + 0.1, 0, (c, W, H) => {
                checks(c, 0, 0, W, H, 4);
                c.fillStyle = NAVY;
                c.fillRect(W * 0.12, H * 0.12, W * 0.76, H * 0.76);
                write(c, stop.end, W / 2, H * 0.68, H * 0.5, { max: W * 0.7 });
            }, { live: false });
            digits(s, "2027", 0, y + 2.9, z - 0.4, tall ? 5.5 : 7.4, rgb(0xff9a3c, 1.9), rgb(0xa8501c), (x, a, b) => it.lamp(x, a, b, [1, 0.86, 0.5], 2, 0.35, 1));
            checkLine(s, -3, 4);
            for (const e of [-1, 1]) for (let i = 0; i < 3; i++) s.at(e * (HALF + 3 + i * 1.9), 0, -9 - i * 2, i, () => i < 2 ? present(s, 1.9 - i * 0.3, [REDC, rgb(0x3f6fd8)][i], GOLDC) : cane(s, 4.6));
            it.pool(0, 0.1, z + 5, 15, [0.5, 0.38, 0.18]);
            it.see([-post - 0.4, 0, z], [post + 0.4, y + (tall ? 8.8 : 10.8), z], ...it.car);
            it.pitch = -0.02;
        },
    };

    // ---------- the player's own car ----------

    const WHEEL = 0.33;
    let Renderer = null;
    const WHITE_CAR = "AAAAAP_______xMTE2ZmZg"; // the default car with white paint, for everybody else's
    // The game draws every car for its lists in a small scene of its own. Asked for one, it lets us look at that scene through
    // the snow's hook, and the car in it is copied: shape, paint and all. Nothing of the game's is changed.
    async function borrowCar(style) {
        const snow = window.NswsSnow;
        // Until its body is loaded the game draws a car with the default one.
        await window.__nswsCarBodyReady?.(style, 15000);
        const was = snow?.frame;
        if (!was) return null;
        let found = null, image = "";
        const look = function (m, renderer, scene) {
            T ??= window.__nswsTHREE ?? null;
            Renderer ??= renderer?.constructor ?? null;
            if (renderer?.domElement && !renderer.domElement.isConnected) found = scene; // the picture's canvas is never in the page, the game's is
            return was.apply(this, arguments);
        };
        snow.frame = look;
        try {
            if (style != null && window.__nswsCarThumb) image = await Promise.race([window.__nswsCarThumb(style), new Promise((ok) => setTimeout(ok, 2500))]);
            for (let i = 0; i < 40 && !Renderer; i++) await new Promise((ok) => setTimeout(ok, 25));
            return found && window.__nswsTHREE ? copyCar(found, await solid(image)) : null;
        } catch (e) {
            console.warn("[Wrapped] car:", e);
            return null;
        } finally {
            if (snow.frame === look) snow.frame = was;
        }
    }
    // The picture, or "" when nothing was drawn in it (seen where multisampling and Prism don't go together).
    async function solid(src) {
        const img = src && (await picture(src)), c = el("canvas"), x = c.getContext("2d");
        if (!img) return "";
        c.width = c.height = 40;
        x.drawImage(img, 0, 0, 40, 40);
        return x.getImageData(0, 0, 40, 40).data.some((v, i) => i % 4 === 3 && v) ? src : "";
    }
    function copyCar(scene, image) {
        T = window.__nswsTHREE;
        const holder = scene.children.find((o) => o.isGroup && o.children.some((c) => c.isMesh));
        if (!holder) return null;
        const made = [], car = new T.Group(), wheels = [], brakes = [];
        const fixed = (v) => (v?.isTexture ? copyTexture(v) : v?.clone ? v.clone() : v);
        const copyTexture = (t) => {
            const c = t.clone();
            c.needsUpdate = true;
            made.push(c);
            return c;
        };
        function material(m) {
            const c = m.clone();
            made.push(c);
            c.name = m.name;
            for (const k of ["map", "alphaMap", "emissiveMap"]) if (c[k]) c[k] = copyTexture(c[k]);
            if (Object.prototype.hasOwnProperty.call(m, "onBeforeCompile")) {
                // The paint sits in uniforms the next car drawn there will change: this car keeps the values of now.
                const now = { uniforms: {}, vertexShader: "", fragmentShader: "", defines: {} }, kept = {};
                m.onBeforeCompile.call(m, now, null);
                for (const [k, u] of Object.entries(now.uniforms)) kept[k] = { value: fixed(u?.value) };
                c.onBeforeCompile = (shader, renderer) => {
                    m.onBeforeCompile.call(m, shader, renderer);
                    Object.assign(shader.uniforms, kept);
                };
                c.customProgramCacheKey = () => "wrapped " + m.name + m.customProgramCacheKey();
                if (kept.carColorSecondary && !car.userData.color) car.userData.color = [m.color, kept.carColorSecondary.value].map((v) => [v.r, v.g, v.b]).sort((a, b) => Math.max(...b) - Math.max(...a))[0];
            } else {
                // Many of one car in different paints: only the paint takes the colour, not the tyres.
                c.onBeforeCompile = (shader) => {
                    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "");
                };
                c.customProgramCacheKey = () => "wrapped plain";
            }
            if (m.name === "BrakeLight") brakes.push(c);
            return c;
        }
        const cache = new Map();
        const copyMaterial = (m) => (Array.isArray(m) ? m.map(copyMaterial) : cache.get(m) ?? (cache.set(m, material(m)), cache.get(m)));
        function shape(g) {
            const c = new T.BufferGeometry();
            for (const [k, v] of Object.entries(g.attributes)) c.setAttribute(k, v);
            if (g.index) c.setIndex(g.index);
            for (const q of g.groups) c.addGroup(q.start, q.count, q.materialIndex);
            made.push(c);
            return c;
        }
        function copy(o, into) {
            if (!o.visible) return;
            let node = into;
            if (o.isMesh && o.geometry) {
                node = new T.Mesh(shape(o.geometry), copyMaterial(o.material));
                if (o.matrixAutoUpdate) node.position.copy(o.position), node.quaternion.copy(o.quaternion), node.scale.copy(o.scale);
                else o.matrix.decompose(node.position, node.quaternion, node.scale);
                node.castShadow = true;
                node.renderOrder = o.renderOrder;
                into.add(node);
                if (into === car && o.matrixAutoUpdate && Math.abs(o.position.x) > 0.3 && Math.abs(o.position.z) > 0.5) wheels.push({ mesh: node, q: node.quaternion.clone(), front: o.position.z > 0 });
            }
            for (const c of o.children) copy(c, node);
        }
        for (const o of holder.children) copy(o, car);
        const low = Math.min(...wheels.map((w) => {
            w.mesh.geometry.computeBoundingBox();
            const b = w.mesh.geometry.boundingBox;
            return w.mesh.position.y - Math.max(b.max.y, b.max.z);
        }), 1e9);
        for (const o of car.children) o.position.y -= low < 5 ? low : 0;
        const box = new T.Box3().setFromObject(car), v = [new T.Vector3(), new T.Vector3(), new T.Vector3()], n = new T.Vector3(), lights = [];
        // the faces of its brake lights that look back, for their glow
        car.traverse((o) => {
            const g = o.geometry, all = [].concat(o.material ?? []);
            for (const q of g?.groups ?? []) if (all[q.materialIndex]?.name === "BrakeLight") for (let i = q.start; i + 2 < q.start + q.count; i += 3) {
                v.forEach((p, k) => p.fromBufferAttribute(g.attributes.position, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
                const [a, b, c] = v;
                if (Math.min(a.z, b.z, c.z) < 0 && n.copy(b).sub(a).cross(c.clone().sub(a)).normalize().z < -0.2) lights.push(v.map((p) => p.toArray()));
            }
        });
        const c = car.userData.color ?? [0.7, 0.7, 0.7], top = Math.max(...c, 0.05);
        return { group: car, wheels, brakes, image, box, lights, made, shapes: new Map(), color: c.map((v) => clamp((v / top) ** 0.7 * 0.92, 0.08, 0.95)), dispose: () => made.forEach((x) => x.dispose()) };
    }
    // Its brake lights, blurred: a card right behind them, one for each depth they are at. Every body has them in another shape.
    function lampGlow(car) {
        if (car.glow !== undefined || !car.lights?.length) return car.glow ?? null;
        const PX = 40, PAD = 0.5, layers = [];
        for (const f of [...car.lights].sort((a, b) => Math.min(...a.map((p) => p[2])) - Math.min(...b.map((p) => p[2])))) {
            const z = Math.min(...f.map((p) => p[2]));
            let l = layers.at(-1);
            if (!l || z - l.z > 0.3) layers.push((l = { z, deep: z, faces: [], x0: 9, x1: -9, y0: 9, y1: -9 }));
            l.faces.push(f);
            l.deep = Math.max(l.deep, ...f.map((p) => p[2]));
            for (const [x, y] of f) (l.x0 = Math.min(l.x0, x)), (l.x1 = Math.max(l.x1, x)), (l.y0 = Math.min(l.y0, y)), (l.y1 = Math.max(l.y1, y));
        }
        let W = 0, H = 0;
        for (const l of layers) {
            l.w = Math.ceil((l.x1 - l.x0 + PAD * 2) * PX);
            l.h = Math.ceil((l.y1 - l.y0 + PAD * 2) * PX);
            l.top = H;
            W = Math.max(W, l.w);
            H += l.h;
        }
        const data = new Uint8Array(W * H * 4), pos = [], uv = [], body = [], three = [], deep = Math.max(...layers.map((l) => l.deep)), v = new T.Vector3(), inv = car.group.matrixWorld.clone().invert(), m = new T.Matrix4();
        car.group.traverse((o) => {
            const p = o.geometry?.attributes.position, x = o.geometry?.index;
            if (!p) return;
            m.multiplyMatrices(inv, o.matrixWorld);
            for (let i = 0, n = (x ?? p).count; i + 2 < n; i += 3) {
                let back = false;
                for (let k = 0; k < 3; k++) {
                    v.fromBufferAttribute(p, x ? x.getX(i + k) : i + k).applyMatrix4(m);
                    three[k * 3] = v.x;
                    three[k * 3 + 1] = v.y;
                    three[k * 3 + 2] = v.z;
                    back ||= v.z < deep;
                }
                if (back) body.push(...three);
            }
        });
        for (const l of layers) {
            const { w, h, top } = l, shape = new Float32Array(w * h), front = new Float32Array(w * h).fill(9), at = (p) => [(p[0] - l.x0 + PAD) * PX, (p[1] - l.y0 + PAD) * PX, p[2]];
            // only what isn't behind other parts of the car
            for (let i = 0; i < body.length; i += 9) if (Math.min(body[i + 2], body[i + 5], body[i + 8]) < l.deep) fill(w, h, at(body.slice(i, i + 3)), at(body.slice(i + 3, i + 6)), at(body.slice(i + 6, i + 9)), (k, z) => z < front[k] && (front[k] = z));
            for (const f of l.faces) fill(w, h, ...f.map(at), (k, z) => z < front[k] + 0.04 && (shape[k] = 1));
            if (!shape.some((v) => v)) continue;
            l.near = blur(shape, w, h, 2);
            l.wide = blur(shape, w, h, 5);
        }
        const most = (k) => layers.reduce((a, l) => l[k]?.reduce((a, v) => Math.max(a, v), a) ?? a, 0.01), top1 = most("near"), top2 = most("wide");
        for (const { x0, y0, z: back, w, h, top, near, wide } of layers) {
            if (!near) continue;
            for (let i = 0; i < w * h; i++) {
                const X = i % w, Y = (i - X) / w, edge = smooth(0, 7, Math.min(X, w - 1 - X, Y, h - 1 - Y));
                data[((top + Y) * W + X) * 4] = 255 * edge * Math.min(1, (0.45 * near[i]) / top1 + (0.55 * wide[i]) / top2);
            }
            const a = [x0 - PAD, y0 - PAD], b = [a[0] + w / PX, a[1] + h / PX], z = back - 0.03;
            for (const [i, k] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
                pos.push(i ? b[0] : a[0], k ? b[1] : a[1], z);
                uv.push((i ? w - 0.5 : 0.5) / W, (top + (k ? h - 0.5 : 0.5)) / H);
            }
        }
        if (!pos.length) return (car.glow = null);
        const map = new T.DataTexture(data, W, H), geometry = new T.BufferGeometry();
        map.minFilter = map.magFilter = T.LinearFilter;
        map.needsUpdate = true;
        geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3));
        geometry.setAttribute("uv", new T.BufferAttribute(new Float32Array(uv), 2));
        car.made.push(map, geometry);
        return (car.glow = { map, geometry });
    }
    // Every point of the grid in a triangle (corners in grid units and depth), at least the one its middle is in.
    function fill(w, h, a, b, c, dot) {
        const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.floor(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.floor(Math.max(a[1], b[1], c[1])));
        if (x0 > x1 || y0 > y1) return;
        const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        let any = false;
        if (d) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const px = x + 0.5 - a[0], py = y + 0.5 - a[1], u = (px * (c[1] - a[1]) - (c[0] - a[0]) * py) / d, v = ((b[0] - a[0]) * py - px * (b[1] - a[1])) / d;
            if (u >= 0 && v >= 0 && u + v <= 1) dot(y * w + x, a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])), (any = true);
        }
        const mx = Math.floor((a[0] + b[0] + c[0]) / 3), my = Math.floor((a[1] + b[1] + c[1]) / 3);
        if (!any && mx >= 0 && my >= 0 && mx < w && my < h) dot(my * w + mx, (a[2] + b[2] + c[2]) / 3);
    }
    // Three box blurs, close to a gaussian.
    function blur(from, w, h, r) {
        let a = from;
        for (let pass = 0; pass < 3; pass++) for (const [n, m, step, line] of [[w, h, 1, w], [h, w, w, 1]]) {
            const b = new Float32Array(a.length);
            for (let j = 0; j < m; j++) {
                let sum = 0;
                for (let i = -r; i < n; i++) {
                    if (i + r < n) sum += a[j * line + (i + r) * step];
                    if (i - r - 1 >= 0) sum -= a[j * line + (i - r - 1) * step];
                    if (i >= 0) b[j * line + i * step] = sum / (2 * r + 1);
                }
            }
            a = b;
        }
        return a;
    }
    const glowMaterial = (glow, uPower) => new T.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms: { uMap: { value: glow.map }, uPower }, transparent: true, premultipliedAlpha: true, depthWrite: false, side: T.DoubleSide });
    // Another of the same car, sharing its shape and paint.
    function twin(car) {
        const group = car.group.clone();
        return { group, wheels: car.wheels.map((w) => ({ ...w, mesh: group.children[car.group.children.indexOf(w.mesh)], turn: null, e: null })) };
    }
    // The car as one shape with a list of materials, to draw a lot of it. Some bodies have 200,000 triangles: above `most`,
    // near points are joined until it fits, and the wheels become ten-sided.
    function oneShape(car, most) {
        if (!car.shapes) return null;
        most = Math.round(most);
        if (car.shapes.has(most)) return car.shapes.get(most);
        const parts = new Map(), v = new T.Vector3(), n = new T.Vector3(), nm = new T.Matrix3();
        const into = (m) => {
            const key = m.name + (m.color?.getHex() ?? "");
            if (!parts.has(key)) parts.set(key, { m, p: [], n: [], u: [] });
            return parts.get(key);
        };
        const count = (g) => (g.index ?? g.attributes.position).count / 3;
        const wheels = new Map(car.wheels.map((w) => [w.mesh, w])), rolling = car.wheels.reduce((a, w) => a + count(w.mesh.geometry), 0);
        const low = rolling > most * 0.3, SIDES = 10;
        let body = 0;
        car.group.traverse((o) => (body += o.isMesh && !wheels.has(o) ? count(o.geometry) : 0));
        const room = Math.max(300, most - (low ? car.wheels.length * SIDES * 12 : rolling));
        const tris = body > room ? [] : null;
        function wheel(o, at, mats) {
            const g = o.geometry;
            g.boundingBox ?? g.computeBoundingBox();
            const b = g.boundingBox, R = Math.max(b.max.y - b.min.y, b.max.z - b.min.z) / 2, cy = (b.max.y + b.min.y) / 2, cz = (b.max.z + b.min.z) / 2;
            const ring = (r, x) => Array.from({ length: SIDES }, (_, i) => [x, cy + r * R * Math.cos((i / SIDES) * 6.2832), cz + r * R * Math.sin((i / SIDES) * 6.2832)]);
            const mat = (re) => mats.find((m) => re.test(m.name)) ?? mats[0], tri = (m, ...p) => {
                if (at.determinant() > 0) p.reverse();
                const q = into(m), [a, b2, c] = p.map((k) => new T.Vector3(...k).applyMatrix4(at));
                n.copy(b2).sub(a).cross(v.copy(c).sub(a)).normalize();
                for (const k of [a, b2, c]) q.p.push(k.x, k.y, k.z), q.n.push(n.x, n.y, n.z), q.u.push(0, 0);
            };
            const quad = (m, a, b2, c, d) => (tri(m, a, b2, c), tri(m, a, c, d)), tyre = mat(/tire/i), rim = mat(/rim/i), hub = mat(/metal/i);
            const [L, R1, l, r1, hl, hr] = [ring(1, b.min.x), ring(1, b.max.x), ring(0.64, mix(b.min.x, b.max.x, 0.05)), ring(0.64, mix(b.min.x, b.max.x, 0.95)), ring(0.18, mix(b.min.x, b.max.x, 0.02)), ring(0.18, mix(b.min.x, b.max.x, 0.98))];
            for (let i = 0; i < SIDES; i++) {
                const j = (i + 1) % SIDES;
                quad(tyre, L[i], R1[i], R1[j], L[j]);
                quad(tyre, R1[i], r1[i], r1[j], R1[j]);
                quad(tyre, L[j], l[j], l[i], L[i]);
                quad(rim, r1[i], hr[i], hr[j], r1[j]);
                quad(rim, l[j], hl[j], hl[i], l[i]);
                tri(hub, hr[i], [b.max.x, cy, cz], hr[j]);
                tri(hub, hl[j], [b.min.x, cy, cz], hl[i]);
            }
        }
        (function each(o, up) {
            o.updateMatrix();
            const at = up.clone().multiply(o === car.group ? new T.Matrix4() : o.matrix);
            if (o.isMesh) {
                const g = o.geometry, mats = [].concat(o.material), { position, normal, uv } = g.attributes, all = count(g) * 3;
                if (low && wheels.has(o)) wheel(o, at, mats);
                else {
                    nm.getNormalMatrix(at);
                    for (const q of g.groups.length ? g.groups : [{ start: 0, count: all, materialIndex: 0 }]) {
                        const to = into(mats[q.materialIndex] ?? mats[0]);
                        const few = tris && !wheels.has(o), p = few ? [] : to.p, u = few ? [] : to.u;
                        for (let i = q.start; i < Math.min(all, q.start + q.count); i++) {
                            const k = g.index ? g.index.getX(i) : i;
                            v.fromBufferAttribute(position, k).applyMatrix4(at);
                            p.push(v.x, v.y, v.z);
                            uv ? u.push(uv.getX(k), uv.getY(k)) : u.push(0, 0);
                            if (few) continue;
                            normal ? n.fromBufferAttribute(normal, k).applyMatrix3(nm).normalize() : n.set(0, 1, 0);
                            to.n.push(n.x, n.y, n.z);
                        }
                        few && tris.push({ to, p, u });
                    }
                }
            }
            for (const c of o.children) each(c, at);
        })(car.group, new T.Matrix4());
        const no = new Map();
        for (const { to } of tris ?? []) no.has(to) || no.set(to, no.size * 2 ** 31); // each material's points by themselves, or paint and trim tear each other
        if (tris) next: for (let cell = Math.max(0.05, 0.012 * Math.sqrt(body / room)); ; cell *= 1.3) {
            const spots = new Map(), id = (p, i) => (Math.round(p[i] / cell) + 512) * 1048576 + (Math.round(p[i + 1] / cell) + 512) * 1024 + Math.round(p[i + 2] / cell) + 512;
            for (const { to, p } of tris) for (let i = 0; i < p.length; i += 3) {
                const k = id(p, i) + no.get(to), s = spots.get(k);
                s ? (s[0] += p[i], s[1] += p[i + 1], s[2] += p[i + 2], s[3]++) : spots.set(k, [p[i], p[i + 1], p[i + 2], 1, spots.size]);
            }
            const seen = new Set(), left = [];
            for (const { to, p, u } of tris) for (let i = 0; i < p.length; i += 9) {
                const k = [0, 3, 6].map((j) => spots.get(id(p, i + j) + no.get(to)));
                if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue;
                const [a, b, c] = k.map((s) => s[4]).sort((a, b) => a - b), same = (a * spots.size + b) * spots.size + c;
                if (seen.has(same)) continue;
                seen.add(same);
                left.push([to, k, u, (i / 3) * 2]);
                if (left.length > room && cell < 0.5) continue next;
            }
            const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
            for (const [to, k, u, i] of left) {
                [a, b, c].forEach((q, j) => {
                    const s = k[j];
                    q.set(s[0] / s[3], s[1] / s[3], s[2] / s[3]);
                });
                n.copy(b).sub(a).cross(v.copy(c).sub(a)).normalize();
                for (const q of [a, b, c]) to.p.push(q.x, q.y, q.z), to.n.push(n.x, n.y, n.z);
                for (let j = 0; j < 6; j++) to.u.push(u[i + j]);
            }
            break;
        }
        const geometry = new T.BufferGeometry(), used = [...parts.values()].filter((q) => q.p.length), join = (k) => {
            const out = new Float32Array(used.reduce((a, q) => a + q[k].length, 0));
            let at = 0;
            for (const q of used) out.set(q[k], at), (at += q[k].length);
            return out;
        };
        let start = 0;
        used.forEach((q, i) => (geometry.addGroup(start, q.p.length / 3, i), (start += q.p.length / 3)));
        geometry.setAttribute("position", new T.BufferAttribute(join("p"), 3));
        geometry.setAttribute("normal", new T.BufferAttribute(join("n"), 3));
        geometry.setAttribute("uv", new T.BufferAttribute(join("u"), 2));
        // Their own materials: one shared with the single car would be set up again every time the two take turns.
        const materials = used.map(({ m }) => {
            const c = m.clone();
            c.onBeforeCompile = m.onBeforeCompile;
            c.customProgramCacheKey = m.customProgramCacheKey;
            return c;
        }), shape = { geometry, materials, tris: start / 3 };
        car.made.push(geometry, ...materials);
        car.shapes.set(most, shape);
        return shape;
    }
    function plainCar(color) {
        const group = new T.Group(), g = smallCar(color), m = new T.MeshLambertMaterial({ vertexColors: true }), mesh = new T.Mesh(g, m);
        mesh.castShadow = true;
        mesh.scale.setScalar(1.05);
        group.add(mesh);
        const box = new T.Box3().setFromObject(group), made = [g, m], z = box.min.z - 0.02, lights = [-0.45, 0.45].flatMap((x) => [[[x - 0.12, 0.56, z], [x + 0.12, 0.56, z], [x + 0.12, 0.66, z]], [[x - 0.12, 0.56, z], [x + 0.12, 0.66, z], [x - 0.12, 0.66, z]]]);
        return { group, wheels: [], brakes: [], image: "", box, lights, made, color, dispose: () => made.forEach((x) => x.dispose()) };
    }

    // ---------- the drive ----------

    // How far along a drive the car is: off the line hard, flat out, and onto the brakes without rolling past.
    const DRIVE = (() => {
        const n = 240, at = [0];
        for (let i = 1; i <= n; i++) {
            const u = (i - 0.5) / n;
            at.push(at[i - 1] + Math.min(1, (u / 0.34) ** 1.25) * smooth(1, 0.5, u) ** 0.8);
        }
        return at.map((v) => v / at[n]);
    })();
    const driven = (u) => {
        const i = clamp(u, 0, 1) * 240, k = Math.min(239, Math.floor(i));
        return mix(DRIVE[k], DRIVE[k + 1], i - k);
    };

    const RISE = `
attribute vec3 dir; attribute vec2 slot; uniform vec4 uBurst[10]; uniform vec3 uTint[10]; uniform float uTime, uScale; varying vec3 vC;
void main() {
  int i = int(slot.x + 0.5); vec4 b = uBurst[i]; float life = 1.7 + fract(dir.x * 37.0) * 0.6, lag = slot.y, t = uTime - b.w - lag * 0.03;
  float up = clamp(t / 0.7, 0.0, 1.0), k = max(0.0, t - 0.7);
  vec3 at = vec3(b.x, b.y - 26.0 * (1.0 - up) * (1.0 - up), b.z) + dir * 13.0 * (1.0 - exp(-3.0 * k)) - vec3(0.0, 2.8 * k * k, 0.0);
  float a = t < 0.0 || k > life ? 0.0 : t < 0.7 ? 0.10 : pow(1.0 - k / life, 1.3) * (0.8 + 0.2 * sin(k * 30.0 + dir.y * 40.0));
  a *= 1.0 - lag * 0.13;
  vC = mix(uTint[i], vec3(1.0), 0.5 * exp(-4.0 * k)) * a;
  vec4 p = modelViewMatrix * vec4(at, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = a > 0.0 ? clamp(uScale * (1.15 - lag * 0.13) * (1.0 - 0.45 * clamp(k / life, 0.0, 1.0)) / -p.z, 1.5, 24.0) : 0.0;
}`;
    const RISE_FRAG = `varying vec3 vC; void main() { float d = 1.0 - 2.0 * length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC * max(0.0, d) * 1.5, 1.0); }`;
    const DUST = `attribute vec4 puff; uniform float uScale; varying float vA; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vA = puff.y; gl_Position = projectionMatrix * p; gl_PointSize = puff.y > 0.0 ? clamp(uScale * puff.x / -p.z, 0.0, 200.0) : 0.0; }`;
    const DUST_FRAG = `uniform vec3 uTint; varying float vA; void main() { float d = 1.0 - 2.0 * length(gl_PointCoord - 0.5); if (d < 0.0) discard; gl_FragColor = vec4(uTint, vA * smoothstep(0.0, 0.7, d)); }`;

    // Everything drawn. on: { arrive(i), leave(i), late() }. Null when there is no WebGL to draw with.
    function makeScene(canvas, car, rival, on) {
        if (!T || !Renderer) return null;
        const coarse = matchMedia("(pointer:coarse)").matches, soft = !!window.__nswsSoftwareGL;
        // 3 everything, 2 fewer pixels, 1 no shadows either, 0 fewer pixels still. Goes down when frames are late.
        let quality = soft ? 0 : coarse ? 2 : 3, renderer;
        try {
            renderer = new Renderer({ canvas, antialias: !soft, powerPreference: "high-performance", alpha: false });
        } catch (e) {
            console.warn("[Wrapped] WebGL:", e);
            return null;
        }
        renderer.outputColorSpace = "srgb-linear"; // like the game: colours go to the screen as they are
        renderer.shadowMap.type = T.PCFSoftShadowMap;
        const scene = new T.Scene(), camera = new T.PerspectiveCamera(50, 1, 0.3, 1400), fog = (scene.fog = new T.Fog(0xffffff, 90, 420));
        const sun = new T.DirectionalLight(0xffffff, 3), sky = new T.HemisphereLight(0xffffff, 0xffffff, 2);
        scene.add(sun, sun.target, sky);
        const own = [], keep = (x) => (own.push(x), x);
        const skyU = Object.fromEntries(["uTop", "uLow", "uSun", "uDir", "uMoon"].map((k) => [k, { value: new T.Vector3() }]));
        skyU.uNight = { value: 0 };
        skyU.uGlow = { value: 0 };
        const dome = new T.Mesh(keep(new T.SphereGeometry(900, 24, 16)), keep(new T.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: skyU, side: T.BackSide, depthWrite: false })));
        dome.frustumCulled = false;
        dome.renderOrder = -1;
        scene.add(dome);

        const points = (n, attrs, vert, frag, uniforms, extra) => {
            const g = keep(new T.BufferGeometry());
            for (const [k, size, f] of attrs) {
                const a = new Float32Array(n * size);
                for (let i = 0; i < n; i++) f && a.set(f(i), i * size);
                g.setAttribute(k, new T.BufferAttribute(a, size));
            }
            const m = new T.Points(g, keep(new T.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthWrite: false, ...extra })));
            m.frustumCulled = false;
            scene.add(m);
            return m;
        };
        const rnd = dice(77);
        const fallU = { uAt: { value: new T.Vector3() }, uTime: { value: 0 }, uScale: { value: 700 }, uSnow: { value: 0 }, uLeaf: { value: 0 } };
        const fall = points(1400, [["position", 3, () => [rnd(), rnd(), rnd()]], ["rnd", 3, () => [rnd(), rnd(), rnd()]]], FALL_VERT, FALL_FRAG, fallU, {});
        fall.renderOrder = 4;
        const SLOTS = 10, TRAIL = 7, SPARKS = 64, PER = TRAIL * SPARKS, riseU = { uTime: { value: 0 }, uScale: { value: 700 }, uBurst: { value: Array.from({ length: SLOTS }, () => new T.Vector4(0, -999, 0, -99)) }, uTint: { value: Array.from({ length: SLOTS }, () => new T.Vector3(1, 1, 1)) } };
        const rise = points(SLOTS * PER, [["position", 3], ["dir", 3, (i) => {
            const n = Math.floor((i % PER) / TRAIL), y = 1 - (2 * (n + 0.5)) / SPARKS, a = n * 2.39996, r = Math.sqrt(1 - y * y), k = 0.84 + 0.16 * hash(n, Math.floor(i / PER));
            return [Math.cos(a) * r * k, y * k, Math.sin(a) * r * k];
        }], ["slot", 2, (i) => [Math.floor(i / PER), i % TRAIL]]], RISE, RISE_FRAG, riseU, { blending: T.AdditiveBlending });
        rise.renderOrder = 5;
        const PUFFS = 70, dustU = { uScale: { value: 700 }, uTint: { value: new T.Vector3(1, 1, 1) } }, puffs = Array.from({ length: PUFFS }, () => ({ life: 0 }));
        const dust = points(PUFFS, [["position", 3], ["puff", 4]], DUST, DUST_FRAG, dustU, {});
        let nextPuff = 0;

        car ??= plainCar([0.95, 0.72, 0.18]);
        const seat = new T.Group(), lean = new T.Group();
        lean.add(car.group);
        seat.add(lean);
        scene.add(seat);
        // the glow of the brake lights, and the light on the road in front
        const carLampU = { uTime: { value: 0 }, uScale: { value: 700 }, uNight: { value: 0 } };
        const brakePower = { value: 0 }, glow = lampGlow(car);
        if (glow) {
            const m = new T.Mesh(glow.geometry, keep(glowMaterial(glow, brakePower)));
            m.frustumCulled = false;
            m.renderOrder = 3;
            lean.add(m);
        }
        const beamGeo = keep(new T.BufferGeometry());
        beamGeo.setAttribute("position", new T.BufferAttribute(new Float32Array([-6, 0.1, 1, 6, 0.1, 1, 6, 0.1, 25, -6, 0.1, 1, 6, 0.1, 25, -6, 0.1, 25]), 3));
        beamGeo.setAttribute("tint", new T.BufferAttribute(new Float32Array(18).fill(0.5), 3));
        beamGeo.setAttribute("uv2", new T.BufferAttribute(new Float32Array([-1, -0.35, 1, -0.35, 1, 1, -1, -0.35, 1, 1, -1, 1]), 2));
        const beam = new T.Mesh(beamGeo, keep(new T.ShaderMaterial({ vertexShader: POOL_VERT, fragmentShader: POOL_FRAG, uniforms: carLampU, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 })));
        beam.renderOrder = 2;
        seat.add(beam);
        const rivalSeat = new T.Group();
        rivalSeat.visible = false;
        // A car in red, as on the other player's side of the sign.
        const red = rival && oneShape(rival, 6000), shown = red && new T.InstancedMesh(red.geometry, red.materials, 1);
        if (shown) {
            own.push(shown);
            shown.setMatrixAt(0, new T.Matrix4());
            shown.setColorAt(0, new T.Color(0.86, 0.13, 0.16));
            shown.castShadow = true;
            shown.frustumCulled = false;
            rivalSeat.add(shown);
        }
        scene.add(rivalSeat);

        // ---- state ----

        let world = null, at = 0, drive = null, arrived = 0, time = 0, W = 0, H = 0, cssW = 0, cssH = 0, inset = { right: 0, bottom: 0 }, intro = null;
        let raf = 0, last = 0, dead = false, lost = false, spin = 0, gas = false, pitch = 0, roll = 0, speed = 0, was = 0, next = 0, blink = 0;
        const poses = new Map(), perf = { n: 0, sum: 0, slow: 0, fps: 0 }, lv = [], lv2 = new T.Vector3(), eye = new T.Vector3(), look = new T.Vector3();

        function resize() {
            cssW = canvas.clientWidth || innerWidth;
            cssH = canvas.clientHeight || innerHeight;
            const dpr = Math.min(devicePixelRatio || 1, quality === 3 ? 2 : quality === 2 ? 1.5 : 1), most = quality === 3 ? 2560 * 1440 : quality === 2 ? 1920 * 1080 : 1280 * 720;
            const k = dpr * (quality === 0 ? 0.62 : 1) * Math.min(1, Math.sqrt(most / (cssW * cssH * dpr * dpr)));
            renderer.setPixelRatio(1);
            renderer.setSize(Math.max(1, Math.round(cssW * k)), Math.max(1, Math.round(cssH * k)), false);
            W = canvas.width;
            H = canvas.height;
            const shadow = quality > 1;
            if (renderer.shadowMap.enabled !== shadow || sun.castShadow !== shadow) {
                renderer.shadowMap.enabled = sun.castShadow = shadow;
                scene.traverse((o) => o.material && [].concat(o.material).forEach((m) => (m.needsUpdate = true)));
            }
            const size = quality === 3 ? 2048 : 1024;
            if (sun.shadow.mapSize.width !== size) {
                sun.shadow.mapSize.set(size, size);
                sun.shadow.map?.dispose();
                sun.shadow.map = null;
            }
            Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 44, bottom: -44, near: 1, far: 190 });
            sun.shadow.camera.updateProjectionMatrix();
            sun.shadow.normalBias = 0.09;
            sun.shadow.bias = -0.0004;
            poses.clear();
            fall.geometry.setDrawRange(0, quality === 3 ? 1400 : quality === 2 ? 800 : 350);
        }

        // The camera's place at a stop: from its side, as near as shows everything that has to be seen between the buttons.
        function poseOf(i) {
            if (poses.has(i)) return poses.get(i);
            const it = world.places[i], a = cssW / cssH, tv = Math.tan((it.fov * Math.PI) / 360), th = tv * a;
            const low = cssH < 480, top = (low ? 40 : 62) / cssH, bottom = (low ? 40 : cssW < 700 ? 88 : 78) / cssH;
            const up = tv * (1 - 2 * top), down = tv * (1 - 2 * Math.max(bottom, inset.bottom / cssH * (i === world.places.length - 1 ? 1 : 0) + 0.02));
            const right = th * (0.95 - 2 * (i === world.places.length - 1 ? inset.right / cssW : 0)), left = th * 0.95;
            const pose = fit(it, it.focus, it.yaw, it.pitch, it.fov, up, down, left, right, a < 0.85 ? 0.66 : 0.62);
            poses.set(i, pose);
            return pose;
        }
        // up, down, left, right: how much of the view may be used, as tangents.
        function fit(it, focus, yaw, tilt, fov, up, down, left, right, rest) {
            const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(tilt), cp = Math.cos(tilt);
            const f = [sy * cp, -sp, -cy * cp], r = [cy, 0, sy], u = [sy * sp, cp, -cy * sp];
            const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
            let x1 = -1e9, x2 = 1e9, y1 = -1e9, y2 = 1e9;
            for (const p of focus) {
                const px = dot(p, r), py = dot(p, u), pz = dot(p, f);
                x1 = Math.max(x1, px - right * pz);
                x2 = Math.min(x2, px + left * pz);
                y1 = Math.max(y1, py - up * pz);
                y2 = Math.min(y2, py + down * pz);
            }
            const ez = Math.min((x2 - x1) / (right + left), (y2 - y1) / (up + down));
            const ex = (x1 + right * ez + x2 - left * ez) / 2, low = y2 - down * ez, high = y1 + up * ez;
            // spare height goes above, so the car stays near the bottom
            const ey = mix(high, low, rest);
            const e = [0, 1, 2].map((k) => r[k] * ex + u[k] * ey + f[k] * ez);
            if (e[1] < 1.1) e[1] = 1.1;
            const p = new T.Vector3(...e).applyMatrix4(it.frame), q = new T.Vector3(e[0] + f[0] * 30, e[1] + f[1] * 30, e[2] + f[2] * 30).applyMatrix4(it.frame);
            const g = world.ground(p.x, p.z);
            if (p.y < g.y + 1) p.y = g.y + 1;
            return { eye: p, look: q, fov, r: new T.Vector3(...r).transformDirection(it.frame) };
        }
        function chase(s, dir, v) {
            const tall = cssW / cssH < 0.85, lat = laneAt(s) * 0.5, a = world.on(s - 8.6 - v * 0.016, lat, 3.1), b = world.on(s + 12, lat * 0.5, 1.5);
            return { eye: new T.Vector3(...a), look: new T.Vector3(...b), fov: (tall ? 74 : 60) + Math.min(24, v * 0.17) };
        }
        const laneAt = (s) => {
            const g = clamp((s - world.road.PRE) / world.road.GAP, 0, world.places.length - 1), i = Math.min(world.places.length - 1, Math.floor(g)), j = Math.min(world.places.length - 1, i + 1);
            return mix(world.places[i].x, world.places[j].x, smooth(0.1, 0.9, g - i));
        };

        // ---- each frame ----

        let s = 0;
        function advance(dt) {
            time += dt;
            const wasS = s;
            if (drive) {
                drive.t += dt * drive.rate;
                const u = clamp(drive.t / drive.seconds, 0, 1);
                s = mix(drive.a, drive.b, driven(u));
                if (u >= 1) {
                    at = drive.to;
                    drive = null;
                    if (arrived == null) arrived = 0;
                } else if (u > 0.72 && arrived == null) arrived = 0; // the number starts while the car is still braking
            } else s = world.road.stop(at);
            // from the table, not from the frames: a late frame must not throw the camera back
            const u0 = drive ? clamp(drive.t / drive.seconds, 0, 1) : 0, v = drive ? ((drive.b - drive.a) * (driven(u0 + 0.004) - driven(u0 - 0.004)) * 125 * Math.min(1.6, drive.rate)) / drive.seconds : 0;
            const a = dt > 0.001 ? (v - was) / dt : 0;
            was = mix(was, v, Math.min(1, dt * 14));
            speed = v;
            const p = world.road.at(s), ahead = world.road.at(s + 3), lat = laneAt(s), bend = (world.road.at(s + 5).turn - world.road.at(s - 2).turn) / 7, xyz = world.on(s, lat, 0.03);
            seat.position.set(...xyz);
            seat.rotation.set(0, p.turn, 0);
            const slope = Math.atan2(ahead.y - world.road.at(s - 1).y, 4);
            pitch = mix(pitch, clamp(-a * 0.0011, -0.05, 0.06) - slope, Math.min(1, dt * 9));
            roll = mix(roll, clamp(-bend * v * 0.09, -0.09, 0.09), Math.min(1, dt * 7));
            lean.rotation.set(pitch, 0, roll);
            lean.position.y = Math.abs(v) > 1 ? Math.sin(time * 41) * 0.008 : Math.sin(time * 23) * 0.003;
            spin += (v * dt) / WHEEL;
            const steer = clamp(bend * 14, -0.4, 0.4);
            for (const w of car.wheels) {
                const q = w.turn ??= new T.Quaternion(), e = w.e ??= new T.Euler(0, 0, 0, "YXZ");
                w.mesh.quaternion.copy(q.setFromEuler(e.set(spin % 6.2832, w.front ? steer : 0, 0))).multiply(w.q);
            }
            const braking = !drive || (drive.b < drive.a ? a > 8 : a < -8);
            gas = !braking;
            for (const m of car.brakes) m.emissive?.setRGB(braking ? 0.9 : 0.12, 0, 0);
            brakePower.value = mix(brakePower.value, braking ? 0.8 : 0.22, dt > 0.001 ? Math.min(1, dt * 18) : 1);
            // dust behind the wheels
            const fast = Math.abs(v), m = world.road.month(s);
            if (quality > 0 && fast > 14 && dt > 0) for (let i = 0; i < 2; i++) {
                const q = puffs[nextPuff++ % PUFFS], b = world.on(s - 1.6 - Math.random() * v * dt, lat + (i ? 0.8 : -0.8), 0.2);
                Object.assign(q, { life: 1, x: b[0], y: b[1], z: b[2], vx: (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 3, size: 0.7 });
            }
            const dp = dust.geometry.attributes.position, df = dust.geometry.attributes.puff;
            puffs.forEach((q, i) => {
                if (q.life > 0) {
                    q.life -= dt * 1.5;
                    q.x += q.vx * dt;
                    q.y += q.vy * dt;
                    q.z += q.vz * dt;
                    q.size += dt * 3.4;
                }
                dp.setXYZ(i, q.x ?? 0, q.y ?? 0, q.z ?? 0);
                df.setXYZW(i, q.size ?? 0, Math.max(0, q.life) * 0.42, 0, 0);
            });
            dp.needsUpdate = df.needsUpdate = true;
            const snow = snowy(m), night = lv[16] ?? 0;
            dustU.uTint.value.set(...blend([0.72, 0.68, 0.58], [0.95, 0.97, 1], snow).map((c) => c * (1 - night * 0.45)));
            for (const g of world.gates) {
                if ((wasS - g.s) * (s - g.s) < 0) {
                    g.lit = 1;
                    on.gate?.();
                }
                if (g.lit > 0) g.lit = Math.max(0, g.lit - dt * 1.6);
                // clear when the camera goes through, or the whole picture would flash
                g.glass.material.opacity = (0.2 + g.lit * 0.42) * smooth(5, 19, camera.position.distanceTo(g.glass.position));
                g.glass.material.color.setRGB(mix(0.95, 0.3, g.lit), mix(0.25, 1, g.lit), mix(0.32, 0.5, g.lit));
            }
            for (const [mesh, y, i] of world.floats) mesh.position.y = y + Math.sin(time * 0.4 + i * 2) * 1.4;
            world.places[0].leave?.(at > 0 || (drive && drive.to > 0));
            if (arrived != null) arrived += dt;
            const near = world.places[drive && arrived == null ? drive.from : drive ? drive.to : at];
            const k = arrived == null ? 1 : calm.matches ? 1 : clamp(arrived / near.seconds, 0, 1);
            if (quality > 0 || k >= 1 || ++next % 3 === 0) near.update(time, dt, k);
            if (arrived != null && !calm.matches) on.count?.(k, near);
            for (const j of [at - 1, at + 1]) if (!drive && world.places[j] && arrived > near.seconds && !world.places[j].reset) {
                world.places[j].update(time, 0, 0);
                world.places[j].reset = true;
            }
            near.reset = false;
            for (const p of world.places) for (const m of p.crowds) m.visible = Math.abs(p.at - s) < world.road.GAP * 1.6;
            const r = world.places.find((x) => x.rivalAt);
            rivalSeat.visible = !!(rival && r);
            if (rivalSeat.visible) {
                const q = world.road.at(r.at), spot = world.on(r.at - r.rivalAt[1], r.rivalAt[0], 0.03);
                rivalSeat.position.set(...spot);
                rivalSeat.rotation.y = q.turn;
            }
        }
        function aim(dt) {
            let pose;
            if (drive) {
                const u = clamp(drive.t / drive.seconds, 0, 1), a = poseOf(drive.from), b = poseOf(drive.to), c = chase(s, 1, Math.max(0, speed));
                const from = smooth(0, 0.36, u), to = smooth(0.46, 1, u);
                // The next stop's view travels with the car until the car is there, so the car never leaves the picture.
                const goal = world.on(drive.b, laneAt(drive.b)), rest = lv2.set(seat.position.x - goal[0], seat.position.y - goal[1], seat.position.z - goal[2]);
                const beye = b.eye.clone().add(rest), blook = b.look.clone().addScaledVector(rest, 0.55);
                eye.copy(a.eye).lerp(c.eye, from).lerp(beye, to);
                look.copy(a.look).lerp(c.look, from).lerp(blook, to);
                eye.y = Math.max(eye.y, world.ground(eye.x, eye.z).y + 1.2);
                pose = { fov: mix(mix(a.fov, c.fov, from), b.fov, to) };
            } else {
                const a = poseOf(at);
                eye.copy(a.eye);
                look.copy(a.look);
                pose = a;
                if (!calm.matches) {
                    const k = smooth(0, 1.6, arrived ?? 0);
                    eye.addScaledVector(a.r, Math.sin(time * 0.42) * 0.22 * k);
                    eye.y += Math.sin(time * 0.31) * 0.09 * k;
                }
            }
            if (intro != null) {
                intro += dt / 1.9;
                const k = 1 - smooth(0, 1, intro);
                eye.y += k * 26;
                eye.z -= k * 16;
                if (intro >= 1) intro = null;
            }
            camera.position.copy(eye);
            camera.up.set(0, 1, 0);
            camera.lookAt(look);
            if (drive && !calm.matches) camera.rotateZ(clamp(roll * 0.5, -0.05, 0.05));
            camera.fov = pose.fov;
            camera.aspect = cssW / cssH;
            camera.updateProjectionMatrix();
        }
        function shade() {
            const ahead = drive ? s + 14 : s, m = world.road.month(clamp(ahead, world.road.PRE, world.road.last));
            along(LIGHT, m, lv);
            const [tr, tg, tb, lr, lg, lb, sr, sg, sb, power, hr, hg, hb, gr, gg, gb, night, up, side] = lv, K = Math.PI;
            fog.color.setRGB(lr, lg, lb);
            sun.color.setRGB(sr, sg, sb);
            sun.intensity = power * K * 0.74;
            sky.color.setRGB(hr, hg, hb);
            sky.groundColor.setRGB(gr, gg, gb);
            sky.intensity = K * mix(0.76, 0.86, night);
            const turn = world.road.at(s).turn, d = new T.Vector3(side * 0.9, up, -0.55).normalize().applyAxisAngle(camera.up, turn);
            const t = drive ? seat.position : lv2.copy(seat.position).lerp(look, 0.3);
            sun.target.position.copy(t);
            sun.position.copy(t).addScaledVector(d, 90);
            skyU.uTop.value.set(tr, tg, tb);
            skyU.uLow.value.set(lr, lg, lb);
            skyU.uSun.value.set(sr, sg, sb);
            skyU.uDir.value.set(-0.45, Math.max(0.16, up * 0.45), 0.86).normalize().applyAxisAngle(camera.up, turn);
            skyU.uMoon.value.set(0.66, 0.36, 0.72).normalize();
            skyU.uNight.value = night;
            skyU.uGlow.value = smooth(11.55, 11.8, m);
            const px = (H / 2) / Math.tan((camera.fov * Math.PI) / 360);
            for (const u of [world.uniforms, carLampU, riseU, fallU, dustU]) {
                if (u.uTime) u.uTime.value = u === riseU ? time : time % 1000;
                u.uScale.value = px;
                if (u.uNight) u.uNight.value = night;
            }
            fallU.uAt.value.copy(camera.position);
            fallU.uSnow.value = smooth(10.5, 11.3, m) * 0.95;
            fallU.uLeaf.value = smooth(8.1, 8.6, m) * smooth(10.6, 10.1, m) * 0.55;
        }
        const TINTS = [[1, 0.35, 0.3], [1, 0.82, 0.35], [0.35, 0.9, 0.5], [0.45, 0.65, 1], [1, 0.5, 0.85], [0.95, 0.95, 1]];
        let slot = 0;
        function firework(x, y) {
            const it = world.places[world.places.length - 1], p = new T.Vector3(x ?? (Math.random() - 0.5) * 70, y ?? 20 + Math.random() * 17, -46 - Math.random() * 30).applyMatrix4(it.frame);
            riseU.uBurst.value[slot % SLOTS].set(p.x, p.y, p.z, time);
            riseU.uTint.value[slot % SLOTS].set(...TINTS[slot % 6]);
            slot++;
            if (x != null || slot < 9) on.firework?.(); // the first ones, then only those asked for
        }
        function draw() {
            dome.position.copy(camera.position);
            renderer.render(scene, camera);
        }
        function step(t) {
            raf = 0;
            if (dead) return;
            raf = requestAnimationFrame(step);
            if (lost || document.hidden || !world) return;
            const gap = t - last;
            if (last && gap < (soft ? 45 : 6)) return;
            last = t;
            if (gap > 0 && gap < 400 && !soft) {
                perf.fps = perf.fps ? mix(perf.fps, 1000 / gap, 0.06) : 1000 / gap;
                if (++perf.n > 30 && !perf.settled) {
                    perf.sum += gap;
                    if (++perf.slow === 40) {
                        const avg = perf.sum / 40;
                        perf.slow = perf.sum = 0;
                        // No faster at a lower quality: the browser holds the frame rate down, not the GPU.
                        if (perf.before && avg > perf.before * 0.88) {
                            if (quality > 0) quality--;
                            else {
                                quality = perf.was;
                                perf.settled = true;
                            }
                            perf.n = 0;
                            resize();
                        } else if (avg > (quality < 2 ? 34 : 24) && quality > 0) {
                            perf.before = avg;
                            perf.was = quality--;
                            perf.n = 0;
                            resize();
                        } else perf.before = 0;
                    }
                }
            }
            if (cssW !== canvas.clientWidth || cssH !== canvas.clientHeight) resize();
            const dt = clamp(gap / 1000, 0, 0.05);
            frame(dt);
        }
        function frame(dt) {
            const moving = !!drive, to = drive?.to;
            advance(dt);
            if (at === world.places.length - 1 && !drive && world.places.length > 1 && time > blink) {
                firework();
                blink = time + (calm.matches ? 1.6 : 0.55 + Math.random() * 0.6);
            }
            aim(dt);
            shade();
            draw();
            on.speed?.(Math.abs(speed), moving, gas);
            if (moving && !drive) on.arrive(to);
        }
        const onLost = (e) => {
            e.preventDefault();
            lost = true;
            on.speed?.(0, false);
        }, onBack = () => (lost = false), onHide = () => {
            last = 0;
            if (document.hidden) on.speed?.(0, false);
        };
        canvas.addEventListener("webglcontextlost", onLost);
        canvas.addEventListener("webglcontextrestored", onBack);
        document.addEventListener("visibilitychange", onHide);
        resize();

        return {
            // The same place in another world: the numbers came in, or the screen was turned.
            show(w, i) {
                world?.dispose();
                world = w;
                scene.add(w.group);
                poses.clear();
                at = i;
                drive = null;
                s = w.road.stop(i);
                was = 0;
                arrived = 0;
                for (const p of w.places) p.reset = false;
            },
            start() {
                last = 0;
                if (!raf) raf = requestAnimationFrame(step);
            },
            intro: () => calm.matches || (intro = 0),
            go(to) {
                if (drive || to === at || !world.places[to]) return false;
                if (calm.matches) {
                    at = to;
                    s = world.road.stop(to);
                    arrived = 0;
                    aim(0);
                    on.arrive(to);
                    return true;
                }
                const back = to < at, d = Math.abs(to - at) * world.road.GAP;
                drive = { from: at, to, a: world.road.stop(at), b: world.road.stop(to), t: 0, rate: 1, seconds: back ? 1.1 : d > 150 ? 1.8 : 1.7 };
                arrived = null;
                intro = null;
                return true;
            },
            hurry: () => drive && (drive.rate = 6),
            settle: () => (arrived = 99),
            counting: () => arrived != null && arrived < world.places[at].seconds,
            driving: () => !!drive,
            inset(o) {
                inset = { right: 0, bottom: 0, ...o };
                poses.clear();
            },
            firework,
            at: () => at,
            tall: () => cssW / cssH < 0.85,
            resize,
            // The car and what is behind it, for the card.
            picture(w, h) {
                const p = world.places[world.places.length - 1], c = new T.PerspectiveCamera(58, w / h, 0.3, 1400), place = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(p.frame);
                const size = renderer.getSize(new T.Vector2()), out = el("canvas");
                out.width = w;
                out.height = h;
                if (drive || at !== world.places.length - 1) return null;
                seat.position.copy(place(-0.6, 0.03, 6.4));
                seat.rotation.y += Math.PI - 0.62;
                beam.visible = false;
                const tv = Math.tan((58 * Math.PI) / 360), th = (tv * w) / h, pose = fit(p, [[-11.8, 9, -15], [11.2, p.focus[1][1], -15], [-3.4, 0, 7], [1.8, 0, 7]], 0.16, -0.13, 58, tv * 0.93, tv * 0.9, th * 0.96, th * 0.8, 0.9);
                c.position.copy(pose.eye);
                c.lookAt(pose.look);
                for (let i = 0; i < 4; i++) {
                    const b = riseU.uBurst.value[(slot + i) % SLOTS], q = place([-30, -12, 12, 34][i], [30, 38, 33, 27][i], -52);
                    b.set(q.x, q.y, q.z, time - 1.25);
                    riseU.uTint.value[(slot + i) % SLOTS].set(...TINTS[i]);
                }
                const scale = (h / 2) / Math.tan((58 * Math.PI) / 360);
                for (const u of [world.uniforms, carLampU, riseU, fallU, dustU]) u.uScale.value = scale;
                dome.position.copy(c.position);
                renderer.setSize(w, h, false);
                renderer.render(scene, c);
                out.getContext("2d").drawImage(canvas, 0, 0);
                renderer.setSize(size.x, size.y, false);
                beam.visible = true;
                seat.rotation.y -= Math.PI - 0.62;
                seat.position.set(...world.on(s, laneAt(s), 0.03));
                shade();
                draw();
                return out;
            },
            // For looking at one moment while testing.
            still(u) {
                if (raf) cancelAnimationFrame(raf);
                raf = 0;
                if (u && drive) drive.t = u * drive.seconds;
                frame(0.0001);
            },
            quality(q) {
                quality = q;
                perf.settled = true;
                resize();
            },
            stats: () => ({ fps: Math.round(perf.fps), quality, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, W, H, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, s: Math.round(s), speed: Math.round(speed) }),
            dispose() {
                dead = true;
                if (raf) cancelAnimationFrame(raf);
                canvas.removeEventListener("webglcontextlost", onLost);
                canvas.removeEventListener("webglcontextrestored", onBack);
                document.removeEventListener("visibilitychange", onHide);
                world?.dispose();
                for (const x of own) x.dispose();
                car.dispose();
                rival?.dispose();
                sun.shadow.map?.dispose();
                renderer.dispose();
                renderer.forceContextLoss?.();
                canvas.width = canvas.height = 1;
            },
        };
    }

    // ---------- sounds ----------

    // At the player's effect volume: the game's own engine and tyres for a drive, a tick while a number counts.
    const sound = (() => {
        let engine = null, tickAt = 0;
        const audio = () => {
            const a = window.__nswsHolidays?.audio?.();
            return a?.context?.state === "running" && a.destinationSfx ? a : null;
        };
        function note(freq, long, peak, type = "triangle", delay = 0) {
            const a = audio();
            if (!a) return;
            const c = a.context, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
            o.type = type;
            o.frequency.value = freq;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(peak, t + 0.005);
            g.gain.exponentialRampToValueAtTime(0.0003, t + long);
            o.connect(g).connect(a.destinationSfx);
            o.start(t);
            o.stop(t + long + 0.02);
            o.onended = () => g.disconnect();
        }
        function start() {
            const a = audio();
            if (engine || !a) return;
            const c = a.context, sum = c.createGain(), all = [];
            const loop = (name, rate, from) => {
                const b = a.getBuffer?.(name);
                if (!b) return null;
                const n = c.createBufferSource(), g = c.createGain();
                n.buffer = b;
                n.loop = true;
                n.playbackRate.value = rate;
                g.gain.value = 0;
                n.connect(g).connect(sum);
                n.start(0, from % b.duration);
                all.push(n);
                return { rate: n.playbackRate, gain: g.gain };
            };
            const motor = loop("engine", 0.7, 2 * Math.random()), tyres = [0, 1, 2, 3].map((i) => loop("tires", 0.3, (i / 4) * 3.5 + 0.25 * Math.random())).filter(Boolean);
            if (!all.length) return;
            sum.gain.value = 0.5; // in a race it is heard from the camera behind the car
            sum.connect(a.destinationSfx);
            engine = { c, sum, all, motor, tyres };
        }
        function stop() {
            if (!engine) return;
            const e = engine, t = e.c.currentTime;
            engine = null;
            e.sum.gain.setTargetAtTime(0, t, 0.12);
            for (const n of e.all) n.stop(t + 0.8);
            setTimeout(() => e.sum.disconnect(), 1000);
        }
        return {
            start, stop,
            // As the game sets them for a car on the road. A drive here reaches 500 km/h, where the tyres drown out the engine: this is a race's speed.
            speed(v, moving, gas) {
                if (!engine) return;
                v *= 0.45;
                const { c, motor, tyres } = engine, t = c.currentTime, turning = 0.7 + Math.cbrt(v / WHEEL) / 3, rate = gas ? turning : Math.max(0.7, turning / 2), roll = Math.min(3, (v * 3.6) / 110);
                motor?.rate.setTargetAtTime(rate, t, 0.05);
                motor?.gain.setTargetAtTime(moving ? Math.min(0.285, rate / 14) : 0, t, 0.05);
                for (const n of tyres) {
                    n.rate.setTargetAtTime(0.3 + Math.min(0.4, (v * 3.6) / 800), t, 0.15);
                    n.gain.setTargetAtTime(moving ? roll / 10.5 : 0, t, 0.15);
                }
            },
            tick(k) {
                const t = performance.now();
                if (k >= 1 || t - tickAt < 55 + 90 * k) return;
                tickAt = t;
                note(520 + 420 * k, 0.05, 0.05, "square");
            },
            land() {
                note(392, 0.5, 0.12);
                note(587.3, 0.6, 0.11, "triangle", 0.07);
                note(784, 0.8, 0.1, "triangle", 0.14);
            },
            gate() {
                note(988, 0.22, 0.05);
                note(1319, 0.35, 0.05, "triangle", 0.06);
            },
            firework() {
                const a = audio();
                if (!a) return;
                const c = a.context, t = c.currentTime + 0.72, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), b = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate), d = b.getChannelData(0);
                for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
                n.buffer = b;
                f.type = "lowpass";
                f.frequency.value = 420 + Math.random() * 300;
                g.gain.value = 0.16;
                n.connect(f).connect(g).connect(a.destinationSfx);
                n.start(t);
                n.onended = () => g.disconnect();
            },
        };
    })();

    // ---------- the page ----------

    const CSS = `
#nsws-wrapped{position:fixed;inset:0;z-index:9950;overflow:hidden;background:#0b1430;color:#fff;font-style:italic;pointer-events:auto;user-select:none;-webkit-user-select:none;outline:none;}
#nsws-wrapped *{box-sizing:border-box;}
#nsws-wrapped>canvas{position:absolute;inset:0;width:100%;height:100%;outline:none;touch-action:manipulation;cursor:pointer;}
#nsws-wrapped .button{margin:0;pointer-events:auto;background-color:#1a2b66;}
#nsws-wrapped .button:hover,#nsws-wrapped .button:focus-visible{background-color:#2c4390;}
#nsws-wrapped .button.main{background-color:#334b9c;box-shadow:inset 0 -3px ${GOLD};}
#nsws-wrapped .top{position:absolute;left:calc(16px + var(--safe-area-horizontal,0px));right:calc(16px + var(--safe-area-horizontal,0px));top:12px;display:flex;align-items:center;gap:14px;pointer-events:none;}
#nsws-wrapped .top>b{font-weight:normal;font-size:22px;white-space:nowrap;text-shadow:0 2px 4px rgba(3,7,22,.9);}
#nsws-wrapped .top .button{font-size:18px;padding:6px 14px;}
#nsws-wrapped .ticks{flex:1;display:flex;gap:5px;max-width:620px;margin:0 auto;}
#nsws-wrapped .ticks>i{flex:1;height:7px;background:rgba(8,14,38,.62);transform:skewX(-20deg);overflow:hidden;}
#nsws-wrapped .ticks>i::after{content:"";display:block;height:100%;background:${GOLD};transform:scaleX(0);transform-origin:0 50%;transition:transform .5s ease-out;}
#nsws-wrapped .ticks>i.on::after{transform:none;}
#nsws-wrapped .bar{position:absolute;left:calc(16px + var(--safe-area-horizontal,0px));right:calc(16px + var(--safe-area-horizontal,0px));bottom:max(16px,env(safe-area-inset-bottom));display:flex;align-items:center;justify-content:space-between;gap:12px;pointer-events:none;}
#nsws-wrapped .bar .button{font-size:24px;padding:9px 24px 11px;}
#nsws-wrapped .bar .button.main{padding:9px 40px 11px;}
#nsws-wrapped .bar>span{margin:0 auto;padding:7px 18px 8px;font-size:17px;line-height:1.25;text-align:center;background:rgba(13,24,64,.82);}
#nsws-wrapped .bar>span:empty{visibility:hidden;}
#nsws-wrapped .gone{visibility:hidden;}
#nsws-wrapped .veil{position:absolute;inset:0;background:#0b1430;pointer-events:none;transition:opacity .5s;}
#nsws-wrapped .veil.off{opacity:0;}
#nsws-wrapped .say{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
#nsws-wrapped .end{position:absolute;right:calc(16px + var(--safe-area-horizontal,0px));top:64px;bottom:20px;width:min(440px,40vw);display:flex;flex-direction:column;justify-content:center;gap:10px;pointer-events:none;animation:nsws-wrap-in .35s ease-out;}
#nsws-wrapped .end>div{padding:14px;background:rgba(17,32,82,.94);pointer-events:auto;box-shadow:inset 0 3px ${GOLD};max-height:100%;overflow-y:auto;}
@keyframes nsws-wrap-in{from{transform:translateX(24px);opacity:0;}to{transform:none;opacity:1;}}
#nsws-wrapped .end img{display:block;width:100%;aspect-ratio:1200/675;background:#0b1430;}
#nsws-wrapped .end p{margin:8px 0;font-size:16px;line-height:1.3;min-height:21px;}
#nsws-wrapped .end .row{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
#nsws-wrapped .end .button{font-size:18px;padding:9px 8px;width:100%;}
#nsws-wrapped.plain .ticks>i{background:rgba(255,255,255,.16);}
#nsws-wrapped.plain>canvas{display:none;}
#nsws-wrapped .slide{position:absolute;inset:70px 7vw 96px;display:flex;flex-direction:column;justify-content:center;gap:10px;font-size:min(5vw,30px);line-height:1.25;border-left:8px solid ${GOLD};padding-left:5vw;}
#nsws-wrapped .slide>b{font-weight:normal;font-size:min(10vw,84px);line-height:1.05;overflow-wrap:anywhere;}
#nsws-wrapped .slide>small{font-size:min(4vw,20px);opacity:.75;}
#nsws-wrapped .slide>img{position:absolute;right:0;bottom:0;width:min(40vw,240px);}
#nsws-wrapped.plain:has(.end) .slide{right:calc(min(440px,40vw) + 40px);}
#nsws-wrapped.plain:has(.end) .slide>img{display:none;}
body.nsws-wrap-on #nsws-hol-count{left:calc(16px + var(--safe-area-horizontal,0px));top:46px;transform:scale(.72);transform-origin:0 0;}
body.nsws-wrap-on #nsws-disclaimer{display:none!important;}
@media (min-width:1000px){body.nsws-wrap-on #nsws-tags-toast{bottom:14px;}}
@media (min-width:1500px) and (min-height:850px){
#nsws-wrapped .top>b{font-size:29px;}
#nsws-wrapped .top .button{font-size:24px;padding:8px 20px;}
#nsws-wrapped .ticks{max-width:900px;}
#nsws-wrapped .ticks>i{height:9px;}
#nsws-wrapped .bar .button{font-size:32px;padding:12px 32px 14px;}
#nsws-wrapped .bar .button.main{padding:12px 52px 14px;}
#nsws-wrapped .bar>span{font-size:23px;}
#nsws-wrapped .end{width:600px;}
#nsws-wrapped .end p{font-size:21px;}
#nsws-wrapped .end .button{font-size:24px;padding:12px 10px;}
}
@media (max-width:760px),(max-height:480px){
#nsws-wrapped .top{top:8px;gap:9px;left:calc(10px + var(--safe-area-horizontal,0px));right:calc(10px + var(--safe-area-horizontal,0px));}
#nsws-wrapped .top>b{font-size:17px;}
#nsws-wrapped .top .button{font-size:16px;padding:5px 12px;}
#nsws-wrapped .ticks{gap:3px;}
#nsws-wrapped .bar{bottom:max(10px,env(safe-area-inset-bottom));}
#nsws-wrapped .bar .button{font-size:20px;padding:8px 18px 10px;}
#nsws-wrapped .bar .button.main{padding:8px 34px 10px;}
#nsws-wrapped .bar>span{font-size:14px;padding:6px 12px 7px;}
#nsws-wrapped .bar>.gone{display:none;}
#nsws-wrapped .bar>span:not(:first-child){margin:0 12px 0 0;}
#nsws-wrapped .bar>.main{margin-left:auto;}
}
@media (max-height:480px){#nsws-wrapped .end{top:44px;bottom:8px;width:min(400px,46vw);}#nsws-wrapped .end>div{padding:8px;display:grid;}#nsws-wrapped .end img{width:min(100%,46vh * 1.78);margin:0 auto;}#nsws-wrapped .end p{margin:3px 0;font-size:13px;min-height:17px;}#nsws-wrapped .end .button{font-size:15px;padding:6px 4px;}#nsws-wrapped .end .row{gap:5px;}}
@media (max-aspect-ratio:85/100){
#nsws-wrapped .end{left:10px;right:10px;top:auto;bottom:10px;width:auto;max-height:58%;}
#nsws-wrapped .end>div{padding:10px;}
#nsws-wrapped .end img{width:min(100%,37vh);margin:0 auto;}
#nsws-wrapped.plain:has(.end) .slide{right:7vw;bottom:56%;}
@keyframes nsws-wrap-in{from{transform:translateY(24px);opacity:0;}to{transform:none;opacity:1;}}
}
@media (prefers-reduced-motion:reduce){#nsws-wrapped .end{animation:none;}#nsws-wrapped .ticks>i::after{transition:none;}}
.button.nsws-wrap-open{position:absolute;left:calc(20px + var(--safe-area-horizontal,0px));top:104px;margin:0;padding:8px 22px 9px 16px;font-size:21px;white-space:nowrap;pointer-events:auto;box-shadow:inset 0 -3px ${GOLD};}
.button.nsws-wrap-open.alone{top:54px;}
.nsws-wrap-open>small{display:inline-block;margin-left:10px;padding:1px 9px 2px;font-size:15px;vertical-align:.1em;background:${GOLD};color:#141a2b;transform:skewX(-12deg);}
.nsws-wrap-open:not(.alone)~.nsws-hol-card{top:154px;}
body:has(.track-info-ui,.game-ui,.settings-menu-ui,.customization-ui,.track-selection-ui:not(.hidden)) .nsws-wrap-open{display:none;}
@media (max-width:760px) and (orientation:portrait){.button.nsws-wrap-open{left:50%;top:440px;font-size:38px;padding:14px 34px 16px 28px;margin-left:-215px;}.button.nsws-wrap-open.alone{top:350px;}.nsws-wrap-open>small{font-size:26px;}}
`;

    let view = null;
    const shown = () => now() < UNTIL;

    async function open() {
        if (view || !shown()) return;
        const root = el("div"), canvas = el("canvas");
        root.id = "nsws-wrapped";
        root.tabIndex = -1;
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-label", YEAR + " Wrapped");
        canvas.setAttribute("aria-hidden", "true");
        const v = (view = { root, canvas, scene: null, stops: [], at: 0, tall: null, waiting: false, ready: false, note: "", back: document.activeElement, url: null, end: null, timer: 0 });
        const top = el("div", "top"), bar = el("div", "bar");
        v.ticks = el("div", "ticks");
        v.ticks.setAttribute("aria-hidden", "true");
        top.append(el("b", null, YEAR + " Wrapped"), v.ticks, button("Close", close));
        v.prev = button("Back", () => go(-1));
        v.hint = el("span");
        v.next = button("Next", () => go(1), "main");
        bar.append(v.prev, v.hint, v.next);
        v.veil = el("div", "veil");
        v.say = el("div", "say");
        v.say.setAttribute("aria-live", "polite");
        v.bar = bar;
        root.append(canvas, v.veil, bar, top, v.say);
        document.body.append(root);
        document.body.classList.add("nsws-wrap-on");
        window.__nswsMenuPromptShown = true; // no other prompt pops up over it on this visit
        store.set(SEEN, "1");
        paintEntry();
        for (const type of ["keydown", "keyup", "keypress"]) root.addEventListener(type, (e) => e.stopPropagation());
        addEventListener("keydown", onKey, true);
        addEventListener("keyup", swallow, true);
        canvas.addEventListener("click", (e) => {
            const last = v.stops.length > 1 && v.at === v.stops.length - 1;
            if (!last) return go(1);
            v.scene?.firework((e.clientX / innerWidth - 0.5) * 70, 50 - (e.clientY / innerHeight) * 34);
        });
        root.focus({ preventScroll: true });

        const numbers = load();
        // Only the first stop until the numbers are in: it is the same in the full year.
        v.stops = plan({ name: nickname(), me: null, index: null, boards: null, final: now() >= YEAR_END }).slice(0, 1);
        paint();
        const style = profile()?.carStyle?.serialize?.() ?? "";
        const car = await borrowCar(style);
        if (view !== v) return void car?.dispose?.();
        const rival = car && (await borrowCar(WHITE_CAR));
        if (view !== v) return void [car, rival].forEach((c) => c?.dispose?.());
        await document.fonts?.load?.("italic 20px ForcedSquare").catch(() => {});
        if (view !== v) return void [car, rival].forEach((c) => c?.dispose?.());
        v.car = car;
        v.other = rival;
        try {
            v.scene = makeScene(canvas, car, rival, {
                arrive: () => {
                    sound.stop();
                    paint();
                },
                gate: sound.gate,
                firework: sound.firework,
                count: (k, it) => {
                    if (it.stop.kind === "start" || it.stop.kind === "finish" || k <= 0) return;
                    if (k < 1) sound.tick(k);
                    else if (v.landed !== it) {
                        v.landed = it;
                        sound.land();
                    }
                },
                speed: sound.speed,
            });
        } catch (e) {
            console.warn("[Wrapped] scene:", e);
        }
        if (v.scene) {
            // The menu underneath isn't seen: as under the track editor, the game doesn't draw it meanwhile.
            v.covering = !window.__nswsEditorCovering;
            if (v.covering) window.__nswsEditorCovering = true;
            build();
            v.scene?.start();
            v.scene?.intro();
        } else setClass(root, "plain", true);
        setClass(v.veil, "off", true);
        paint();
        addEventListener("resize", turned);

        const d = await numbers.catch(() => null);
        if (view !== v) return;
        v.d = d ?? { name: nickname(), me: null, index: null, boards: null, final: now() >= YEAR_END, late: "The server didn't answer" };
        v.stops = plan(v.d);
        v.ready = true;
        v.note = v.d.late ? (v.stops.length > 3 ? v.d.late + (v.d.index ? ". This is from the public boards and this device." : ". This is only from this device.") : v.d.late + ", so your own numbers are missing. Try again later.") : v.d.old ? v.d.old + ". These are your numbers from before midnight. Try again later." : "";
        build();
        paint();
        if (v.waiting) {
            v.waiting = false;
            go(1);
        }
    }

    function build() {
        const v = view;
        if (!v?.scene) return;
        v.tall = v.scene.tall();
        try {
            v.scene.show(makeWorld(v.stops.length > 1 ? v.stops : [v.stops[0], { kind: "finish", title: "", lines: [], facts: [], final: false }], v.tall, v.car, v.other), v.at);
        } catch (e) {
            // The game shows its error screen for anything thrown. Slides say the same.
            console.warn("[Wrapped] world:", e);
            v.scene.dispose();
            v.scene = null;
            uncover(v);
            setClass(v.root, "plain", true);
        }
    }
    function uncover(v) {
        if (v.covering) window.__nswsEditorCovering = false;
        v.covering = false;
    }
    let turning = 0;
    function turned() {
        clearTimeout(turning);
        turning = setTimeout(() => {
            if (!view?.scene) return;
            // Boards are made for one way up. The other way up needs its own.
            if (view.scene.tall() !== view.tall && !view.scene.driving()) {
                build();
                view.scene.settle();
            }
            insets();
        }, 220);
    }
    function insets() {
        const v = view;
        if (!v?.scene) return;
        const r = v.end?.getBoundingClientRect(), box = v.end?.firstChild.getBoundingClientRect();
        v.scene.inset(!r ? {} : v.scene.tall() ? { bottom: innerHeight - box.top + 6 } : { right: innerWidth - r.left + 6 });
    }

    function go(by) {
        const v = view;
        if (!v) return;
        if (v.scene?.driving()) return void v.scene.hurry();
        if (by > 0 && !v.ready) {
            v.waiting = true;
            return paint();
        }
        const to = v.at + by;
        if (to < 0 || to >= v.stops.length) return;
        if (v.end) endPanel(false);
        v.at = to;
        if (v.scene) {
            if (!calm.matches) sound.start();
            v.scene.go(to);
        }
        paint();
    }

    function paint() {
        const v = view;
        if (!v) return;
        const n = v.stops.length, moving = !!v.scene?.driving(), last = v.ready && v.at === n - 1;
        while (v.ticks.children.length > Math.max(n, 1)) v.ticks.lastChild.remove();
        while (v.ticks.children.length < Math.max(n, 1)) v.ticks.append(el("i"));
        v.ticks.style.visibility = v.ready ? "" : "hidden";
        [...v.ticks.children].forEach((t, i) => setClass(t, "on", i <= v.at));
        setClass(v.prev, "gone", v.at === 0 || last);
        setClass(v.next, "gone", last);
        setText(v.next, v.waiting ? "Loading" : v.at === 0 ? "Drive" : "Next");
        setText(v.hint, last || moving ? "" : v.waiting ? "Getting your numbers" : v.at === 0 ? v.note || (v.scene ? (matchMedia("(pointer:coarse)").matches ? "Tap to drive" : innerWidth < 700 ? "Press Space" : "Click or press Space to drive through your year") : "") : "");
        const stop = v.stops[v.at];
        if (!moving && stop && v.said !== stop) {
            v.said = stop;
            setText(v.say, [stop.title, ...stop.lines].join(". "));
        }
        if (!v.scene && v.root.classList.contains("plain")) slide(stop);
        if (last && !moving && !v.end) {
            clearTimeout(v.timer);
            v.timer = setTimeout(() => view === v && v.at === v.stops.length - 1 && !v.scene?.driving() && endPanel(true), v.scene ? 1500 : 0);
        }
    }

    // Without WebGL: the same words, one stop at a time.
    function slide(stop) {
        const v = view;
        v.slide?.remove();
        v.slide = el("div", "slide");
        v.slide.append(el("b", null, stop.title));
        stop.lines.forEach((t) => v.slide.append(el(/^Counted since/.test(t) ? "small" : "span", null, t)));
        if (v.car?.image || v.thumb) {
            const img = el("img");
            img.src = v.car?.image || v.thumb;
            img.alt = "";
            v.slide.append(img);
        } else if (window.__nswsCarThumb && !v.asked) {
            v.asked = true;
            Promise.resolve(window.__nswsCarThumb(profile()?.carStyle?.serialize?.() ?? "")).then(solid).then((src) => {
                v.thumb = src;
                if (view === v) slide(v.stops[v.at]);
            }, () => {});
        }
        v.root.insertBefore(v.slide, v.bar);
    }

    // ---------- the card at the end ----------

    async function drawCard() {
        const v = view, W = 1200, H = 675, c = el("canvas"), x = c.getContext("2d"), stop = v.stops[v.stops.length - 1];
        c.width = W;
        c.height = H;
        const shot = v.scene?.picture(640, H), logo = await picture("images/logo.svg");
        if (shot) x.drawImage(shot, 0, 0);
        else {
            x.fillStyle = "#17306f";
            x.fillRect(0, 0, W, H);
            x.fillStyle = "#e2eafa";
            x.fillRect(0, H * 0.72, W, H * 0.28);
            const src = v.car?.image || v.thumb, car = src && (await picture(src));
            car && x.drawImage(car, 40, 190, 440, 440);
            write(x, String(YEAR), 300, car ? 190 : 340, 150, { color: GOLD, max: 460 });
        }
        // a slanted navy board on the right, the car on the left
        x.fillStyle = "#13245c";
        x.beginPath();
        x.moveTo(W * 0.52, 0);
        x.lineTo(W, 0);
        x.lineTo(W, H);
        x.lineTo(W * 0.445, H);
        x.fill();
        x.strokeStyle = GOLD;
        x.lineWidth = 7;
        x.beginPath();
        x.moveTo(W * 0.52, 0);
        x.lineTo(W * 0.445, H);
        x.stroke();
        const L = W * 0.545, R = W - 44;
        write(x, stop.name || "My " + YEAR, L, 84, 56, { align: "left", max: R - L });
        write(x, YEAR + " Wrapped" + (stop.final ? "" : ", so far"), L, 124, 28, { align: "left", color: GOLD });
        const type = stop.type;
        type && write(x, type, L - 8, 182, 40, { align: "left", max: R - L });
        const facts = stop.facts, y0 = type ? 262 : 220, row = Math.min(112, (H - 116 - y0) / Math.max(1, Math.ceil(facts.length / 2) - 0.35));
        facts.forEach(([n, what], i) => {
            const px = L - 14 - Math.floor(i / 2) * 11 + (i % 2) * (R - L + 14) * 0.5, y = y0 + Math.floor(i / 2) * row;
            write(x, n, px, y + 18, 58, { align: "left", max: 252, color: GOLD });
            write(x, what, px, y + 50, 28, { align: "left", max: 252 });
        });
        if (!facts.length) write(x, "See you on the road.", L - 10, 280, 34, { align: "left", max: R - L });
        const lh = 46, lw = logo?.naturalWidth ? lh * (logo.naturalWidth / logo.naturalHeight) : 0;
        if (lw) x.drawImage(logo, L - 52, H - 62, lw, lh);
        write(x, SITE, R, H - 30, 26, { align: "right", color: "rgba(255,255,255,.9)" });
        return c;
    }
    function endPanel(on) {
        const v = view;
        if (!on) {
            v.end?.remove();
            v.end = null;
            v.url && URL.revokeObjectURL(v.url);
            v.url = null;
            return v.scene?.inset({});
        }
        const end = (v.end = el("div", "end")), box = el("div"), img = el("img"), note = el("p", null, "Drawing your card"), row = el("div", "row");
        img.alt = "Your " + YEAR + " card";
        box.append(img, note, row);
        end.append(box);
        v.root.append(end);
        insets();
        const again = button("Watch again", () => {
            endPanel(false);
            v.at = 0;
            v.scene?.show(makeWorld(v.stops, v.tall, v.car, v.other), 0);
            v.scene?.intro();
            paint();
            v.next.focus({ preventScroll: true });
        });
        const camp = window.__nswsCampaign?.open && now() < UNTIL ? button("Holiday Campaign", () => {
            close();
            window.__nswsCampaign.open();
        }, "main") : null;
        row.append(...[camp, again].filter(Boolean));
        v.root.focus({ preventScroll: true }); // not a button: Space is still being pressed
        requestAnimationFrame(() => setTimeout(async () => {
            let blob = null;
            try {
                const c = view === v && v.end === end && (await drawCard());
                blob = c && (await new Promise((ok) => c.toBlob(ok, "image/png")));
            } catch (e) {
                console.warn("[Wrapped] card:", e);
            }
            if (view !== v || v.end !== end) return;
            if (!blob) {
                img.remove();
                return setText(note, "This device couldn't draw the card.");
            }
            const file = "nsws-" + YEAR + "-wrapped.png";
            img.src = v.url = URL.createObjectURL(blob);
            setText(note, stopNote(v));
            const save = button("Save card", () => {
                const a = el("a");
                a.href = v.url;
                a.download = file;
                document.body.append(a);
                a.click();
                a.remove();
                setText(note, "Saved.");
            });
            const share = new File([blob], file, { type: "image/png" });
            const send = navigator.canShare?.({ files: [share] }) && matchMedia("(pointer:coarse)").matches
                ? button("Share", () => navigator.share({ files: [share] }).catch(() => {}))
                : navigator.clipboard?.write && window.ClipboardItem ? button("Copy card", () => navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).then(
                    () => setText(note, "Copied. Paste it into Discord or a chat."), () => setText(note, "Your browser wouldn't copy it. Save it instead."))) : null;
            row.prepend(...[send, save].filter(Boolean));
            insets();
        }, 80));
    }
    const stopNote = (v) => (v.stops[v.stops.length - 1].facts.length ? "Your year on one card." : v.d.late ? v.d.late + ", so your numbers are missing." : v.d.final ? "You have no runs from " + YEAR + "." : "Come back when you have a few runs behind you.");

    // ---------- keys, closing ----------

    const buttonsOf = (v) => [...v.root.querySelectorAll("button")].filter((b) => b.offsetParent && getComputedStyle(b).visibility !== "hidden");
    function onKey(e) {
        const v = view;
        if (!v || document.querySelector("dialog[open],.message-box-ui")) return;
        if (e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key)) return;
        const here = document.activeElement, own = v.root.contains(here) && here.tagName === "BUTTON", press = e.key === "Enter" || e.key === " " || e.code === "Space";
        if (press && own && here !== v.next) return void e.stopPropagation();
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "Escape") return close();
        if (e.key === "Tab") {
            const all = buttonsOf(v), i = all.indexOf(here);
            all[(i + (e.shiftKey ? -1 + (i < 0 ? 1 : 0) : 1) + all.length) % all.length]?.focus();
        } else if ((press || e.key === "ArrowRight") && !e.repeat) go(1);
        else if (e.key === "ArrowLeft" && !e.repeat) go(-1);
    }
    function swallow(e) {
        if (!view || document.querySelector("dialog[open],.message-box-ui")) return;
        const here = document.activeElement;
        // a focused button is pressed by the key coming up
        if ((e.key === " " || e.key === "Enter") && view.root.contains(here) && here.tagName === "BUTTON" && here !== view.next) return void e.stopPropagation();
        e.preventDefault();
        e.stopImmediatePropagation();
    }
    function close() {
        const v = view;
        if (!v) return;
        view = null;
        clearTimeout(v.timer);
        removeEventListener("keydown", onKey, true);
        removeEventListener("keyup", swallow, true);
        removeEventListener("resize", turned);
        sound.stop();
        uncover(v);
        try {
            v.scene ? v.scene.dispose() : v.car?.dispose();
        } catch (e) {
            console.warn("[Wrapped] closing:", e);
        }
        v.url && URL.revokeObjectURL(v.url);
        // three keeps the canvas of every renderer it made. What hangs on the canvas must not hold this visit's world.
        v.root.remove();
        for (const k of Object.keys(v)) if (k !== "back") v[k] = null;
        document.body.classList.remove("nsws-wrap-on");
        v.back?.isConnected && v.back.focus?.({ preventScroll: true });
    }

    // ---------- the main menu's button ----------

    let entry = null, home = null;
    function paintEntry() {
        const menu = document.querySelector(".menu-ui");
        if (!shown()) {
            entry?.remove();
            entry = null;
            return;
        }
        if (!menu) return;
        if (!entry || home !== menu || !entry.isConnected) {
            entry?.remove();
            home = menu;
            entry = button(YEAR + " Wrapped", () => open(), "nsws-wrap-open");
            menu.append(entry);
        }
        // Under the holiday switch while there is one. The countdown card comes after both.
        const master = menu.querySelector(".nsws-hol-switch"), card = menu.querySelector(".nsws-hol-card");
        if (card && entry.nextSibling !== card) menu.insertBefore(entry, card);
        setClass(entry, "alone", !master || master.style.display === "none");
        const fresh = !store.get(SEEN), badge = entry.querySelector("small");
        if (fresh && !badge) entry.append(el("small", null, "New"));
        if (!fresh) badge?.remove();
    }

    const style = el("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    window.__nswsWrapped = {
        open, close,
        isOpen: () => !!view,
        active: shown,
        ...(local && { test: { view: () => view, plan, typeOf, load, go, types: MIN_TYPE } }),
    };
    setInterval(paintEntry, 500);
})();

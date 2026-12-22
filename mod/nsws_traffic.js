// Site traffic for the owner dashboard, the owner's anti-cheat track sync, and the notice
// shown when a run fails the anti-cheat. Beats carry random ids, the nickname and what the
// player is doing; never the account token, only a one-way hash of it.
(function () {
    const API = window.__nswsApiBase;
    if (!API || !window.fetch || !window.crypto || !crypto.getRandomValues) return;

    // sha256("nsws-owner:" + token); the Worker checks the same hash before sending any stats.
    const OWNER_HASH = "965911be14a967812d548ebc4dd604e6d1a16601ffa26dc995532628fd0b6a6a";
    const VISITOR_KEY = "nsws_visitor";
    const BEAT_VISIBLE_S = 60;
    const MAX_GAP_S = 1800;
    const MIN_GAP_MS = 15000;
    // A longer gap between samples means the tab was frozen or the machine slept.
    const MAX_SAMPLE_S = 5;
    const TRACK_ID = /^[0-9a-f]{64}$/;
    const TRACK_EVENTS = { attempts: 0, finishes: 1, uploads: 2 };

    const randomHex = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
    const sessionId = randomHex(16);
    let visitorId = null;
    try {
        visitorId = localStorage.getItem(VISITOR_KEY);
    } catch {}
    if (!/^[0-9a-f]{32}$/.test(visitorId || "")) {
        visitorId = randomHex(16);
        try {
            localStorage.setItem(VISITOR_KEY, visitorId);
        } catch {}
    }

    function readProfile() {
        try {
            const slot = parseInt(localStorage.getItem("polytrack_v5_prod_user_slot") ?? "0", 10);
            return JSON.parse(localStorage.getItem("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)));
        } catch {
            return null;
        }
    }

    // sha256("nsws-online:" + token), so one account open in several browsers counts once online.
    let accountKey = null;
    let hashedToken = null;
    function refreshAccountKey() {
        const token = readProfile()?.token;
        if (token === hashedToken) return;
        hashedToken = token;
        accountKey = null;
        if (typeof token !== "string" || !TRACK_ID.test(token) || !crypto.subtle) return;
        crypto.subtle.digest("SHA-256", new TextEncoder().encode("nsws-online:" + token)).then((digest) => {
            if (hashedToken === token) accountKey = Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
        }, () => {});
    }
    refreshAccountKey();

    let runtime = 0;
    let focus = 0;
    let driving = 0;
    let events = {};
    let tracks = {};
    let seq = 0;
    let sentNick = null;
    let currentTrack = null;
    let seenAnn = null;
    let lastSample = performance.now();
    let lastBeat = -Infinity;
    // Only a tab that is shown beats. A hidden one sends nothing: once the gap its last beat promised
    // runs out the server counts it as away (still online) until it says goodbye on close. It beats
    // again as soon as it is shown. The beat reply stretches the gap when the site is busy (nv).
    let visibleGap = BEAT_VISIBLE_S;
    let promised = BEAT_VISIBLE_S;

    function currentState() {
        if (document.querySelector(".editor-ui")) return "editor";
        if (document.querySelector(".preview-toolbar-ui")) return "watch";
        if (document.querySelector(".game-ui")) return "race";
        if (document.querySelector(".customization-ui")) return "garage";
        return "menu";
    }

    function sample() {
        const now = performance.now();
        const seconds = Math.min((now - lastSample) / 1000, MAX_SAMPLE_S);
        lastSample = now;
        if (!(seconds > 0) || document.visibilityState === "hidden") return;
        runtime += seconds;
        if (document.hasFocus()) {
            focus += seconds;
            if (currentState() === "race") driving += seconds;
        }
    }

    function beat(end) {
        sample();
        const state = currentState();
        const body = {
            s: sessionId,
            v: visitorId,
            n: seq++,
            rt: Math.round(runtime * 10) / 10,
            ft: Math.round(focus * 10) / 10,
            dt: Math.round(driving * 10) / 10,
            nx: visibleGap,
            st: state,
            tk: state === "race" ? currentTrack : null,
            ev: events,
            tr: tracks,
        };
        if (accountKey) body.a = accountKey;
        refreshAccountKey();
        if (end) body.end = 1;
        if (seenAnn) body.an = seenAnn;
        const watching = window.__nswsAnnounce?.watching?.();
        if (watching) body.pl = watching;
        if (body.n === 0 && document.referrer) {
            try {
                const host = new URL(document.referrer).host;
                if (host && host !== location.host) body.ref = host;
            } catch {}
        }
        const nick = readProfile()?.nickname;
        if (typeof nick === "string" && nick !== sentNick) body.nick = nick;

        const sent = { runtime, focus, driving, events, tracks, seenAnn };
        const asked = performance.now();
        runtime = focus = driving = 0;
        seenAnn = null;
        events = {};
        tracks = {};
        lastBeat = performance.now();
        promised = body.nx;
        // Counts the server didn't store go out again with the next beat, unless the page is going away.
        const keep = () => {
            if (end) return;
            runtime += sent.runtime;
            focus += sent.focus;
            driving += sent.driving;
            seenAnn = seenAnn || sent.seenAnn;
            for (const [k, v] of Object.entries(sent.events)) events[k] = (events[k] || 0) + v;
            for (const [k, v] of Object.entries(sent.tracks)) {
                const t = tracks[k] || (tracks[k] = [0, 0, 0]);
                for (let i = 0; i < 3; i++) t[i] += v[i];
            }
        };
        fetch(API + "nsws/beat", {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: JSON.stringify(body),
            keepalive: true,
            credentials: "omit",
        }).then((response) => {
            if (response.status === 403) {
                response.json().then((data) => {
                    if (data?.banned) showBanned(data.until, data.reason);
                }, () => {});
            }
            if (!response.ok) return;
            if (body.nick) sentNick = body.nick;
            if (response.status === 200) {
                response.json().then((data) => {
                    if (data?.busy) {
                        keep();
                        if (sentNick === body.nick) sentNick = null;
                        window.__nswsBusy?.fromData(data);
                    } else if (Number.isSafeInteger(data?.online)) {
                        window.__nswsBusy?.clear();
                    }
                    if (data && "ann" in data) window.__nswsAnnounce?.receive(data.ann, asked);
                    if (data?.pv) window.__nswsAnnounce?.pollUpdate?.(data.pv);
                    if (data?.ct) {
                        // The first reply can come before mod/nsws_clubtag.js has run, which reads this when it starts.
                        window.__nswsClubTagsAt = data.ct;
                        window.__nswsClubTag?.heard(data.ct);
                    }
                    if (Number.isSafeInteger(data?.nv) && data.nv >= BEAT_VISIBLE_S) visibleGap = Math.min(data.nv, MAX_GAP_S);
                    if (!Number.isSafeInteger(data?.online)) return;
                    window.__nswsPlayersOnline = data.online;
                    window.__nswsPlayersAway = Number.isSafeInteger(data.away) ? data.away : 0;
                    window.dispatchEvent(new CustomEvent("nsws-players-online", { detail: data.online }));
                }, () => {});
            }
        }).catch(keep);
    }

    // The Worker is what actually refuses a banned player's uploads and profile changes; this tells them once
    // per visit, in the game's own message box, and they can close it and keep playing.
    let bannedShown = false;
    async function showBanned(until, reason, account) {
        if (bannedShown || await ownerToken()) return;
        bannedShown = true;
        const when = until ? " until " + new Date(until).toLocaleString() : "";
        const text = ["You're banned from Not So Weekly Shorts.", reason,
            account ? "This account is banned" + when + "."
                : "This network's address is banned" + when + ". Everyone on it is affected, so if you share it (a school or a workplace), the ban may not be about you.",
            "You can still play, but your times won't upload or show on any leaderboard, and you can't use the chat, change your name or country, or delete or replace your profile."]
            .filter(Boolean).join("\n\n");
        for (let tries = 0; tries < 120; tries++) {
            const box = window.__nswsMessageBox;
            if (box && !box.isOpen) return box.show(text, "Ok", null);
            await new Promise((done) => setTimeout(done, 1000));
        }
    }

    // A run (or a Custom Tracks time) the Worker refused because the player is banned. The PB stays on this device.
    let lastBanToast = 0;
    window.__nswsUploadRefused = (text) => {
        let data = null;
        try {
            data = JSON.parse(text);
        } catch {}
        if (!data?.banned || Date.now() - lastBanToast < 15000) return;
        lastBanToast = Date.now();
        const note = document.createElement("div");
        note.textContent = "You're banned, so this time wasn't uploaded. It's still saved on this device.";
        note.style.cssText = "position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:10003;" +
            "background:var(--surface-color,#28346a);color:#fff;padding:12px 22px;font-size:18px;" +
            "clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);box-shadow:0 8px 24px rgba(0,0,0,.4);pointer-events:none;";
        document.body.appendChild(note);
        setTimeout(() => note.remove(), 6000);
        showBanned(data.until, data.reason, data.account);
    };

    // Account bans, as the last refer/me reply (mod/nsws_tags.js) gave them, by token prefix. Kept so a banned
    // profile stays locked (no rename, no delete) before that reply comes in, and while it's not the one in use.
    const ACCOUNT_BANS_KEY = "_nswsAccountBans";
    function accountBans() {
        try {
            const all = JSON.parse(localStorage.getItem(ACCOUNT_BANS_KEY)) || {};
            for (const [who, ban] of Object.entries(all)) if (ban.until && ban.until <= Date.now()) delete all[who];
            return all;
        } catch {
            return {};
        }
    }

    window.__nswsAccountBan = {
        receive(token, ban) {
            if (typeof token !== "string" || !TRACK_ID.test(token)) return;
            const all = accountBans();
            if (ban) all[token.slice(0, 12)] = { until: ban.until ?? null, chat: !!ban.chat, reason: ban.reason ?? null, ip: !!ban.ip };
            else delete all[token.slice(0, 12)];
            try {
                localStorage.setItem(ACCOUNT_BANS_KEY, JSON.stringify(all));
            } catch {}
            if (readProfile()?.token !== token) return;
            if (ban && !ban.chat) showBanned(ban.until, ban.reason, !ban.ip);
        },
        // { until, chat, reason } or null.
        of(token) {
            return typeof token === "string" && TRACK_ID.test(token) ? accountBans()[token.slice(0, 12)] ?? null : null;
        },
    };
    window.__nswsIsProfileBanned = (token) => !!window.__nswsAccountBan.of(token);

    function tick() {
        sample();
        if (document.visibilityState === "hidden") return;
        if (performance.now() - lastBeat >= Math.min(promised, visibleGap) * 1000) beat(false);
    }

    setInterval(tick, 1000);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "hidden") tick();
    });
    window.addEventListener("pagehide", () => beat(true));
    window.addEventListener("pageshow", (e) => {
        if (e.persisted) {
            lastSample = performance.now();
            beat(false);
        }
    });

    window.__nswsTraffic = {
        session: sessionId,
        event(name, track) {
            events[name] = (events[name] || 0) + 1;
            // The weekly bingo (mod/nsws_bingo.js) counts the same things.
            window.dispatchEvent(new CustomEvent("nsws-traffic", { detail: { name, track: typeof track === "string" ? track : null } }));
            if (typeof track !== "string" || !TRACK_ID.test(track) || !(name in TRACK_EVENTS)) return;
            const t = tracks[track] || (tracks[track] = [0, 0, 0]);
            t[TRACK_EVENTS[name]]++;
            if (name === "attempts") currentTrack = track;
        },
        seen(id) {
            seenAnn = id;
        },
        // Resolves to { votes, choice } (the vote that stands), or rejects with { status, error, votes }.
        async vote(id, choice) {
            const response = await fetch(API + "nsws/poll", {
                method: "POST",
                headers: { "Content-Type": "text/plain" },
                body: JSON.stringify({ v: visitorId, id, c: choice }),
                credentials: "omit",
                cache: "no-store",
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !Array.isArray(data?.votes)) throw { status: response.status, error: data?.error, votes: data?.votes };
            return data;
        },
        // Resolves to { likes, liked }, or rejects with { status, error, likes }.
        async like(id, on) {
            const response = await fetch(API + "nsws/like", {
                method: "POST",
                headers: { "Content-Type": "text/plain" },
                body: JSON.stringify({ v: visitorId, id, on }),
                credentials: "omit",
                cache: "no-store",
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !Number.isSafeInteger(data?.likes)) throw { status: response.status, error: data?.error, likes: data?.likes };
            return data;
        },
        // The beat reply carries the same online count Race Control shows.
        refreshOnline() {
            if (performance.now() - lastBeat >= MIN_GAP_MS * visibleGap / BEAT_VISIBLE_S) beat(false);
        },
    };

    // Driving time and attempts on each track since the player's last PB there, sent with the next PB for the
    // owner's Check run sheet. The page's word, so a cheat can fake it; most won't think to.
    const DRIVE_KEY = "_nswsDrive";
    const DRIVE_FLUSH_MS = 5000;
    const DRIVE_MAX_GAP_MS = 250;
    let drives = null;
    let driveLast = 0;
    let driveSaved = 0;
    const drivePending = new Map();

    function driveOf(track) {
        if (!drives) {
            try {
                drives = JSON.parse(localStorage.getItem(DRIVE_KEY)) || {};
            } catch {
                drives = {};
            }
        }
        return (drives[track] ??= { ms: 0, tries: 0 });
    }

    function driveSave() {
        driveSaved = performance.now();
        try {
            if (drives) localStorage.setItem(DRIVE_KEY, JSON.stringify(drives));
        } catch {}
    }

    window.addEventListener("pagehide", driveSave);
    window.addEventListener("nsws-traffic", (e) => {
        if (e.detail?.name === "attempts" && e.detail.track) driveOf(e.detail.track).tries++;
    });

    Object.assign(window.__nswsTraffic, {
        drive(track) {
            const now = performance.now();
            const gap = now - driveLast;
            driveLast = now;
            if (gap < DRIVE_MAX_GAP_MS) driveOf(track).ms += gap;
            if (now - driveSaved > DRIVE_FLUSH_MS) driveSave();
        },
        drivePb(track) {
            const d = driveOf(track);
            drivePending.set(track, { ms: Math.round(d.ms), tries: d.tries });
            delete drives[track];
            driveSave();
        },
        driveTag(track) {
            const d = drivePending.get(track);
            return d ? "&nswsDriven=" + d.ms + "&nswsTries=" + d.tries : "";
        },
    });

    async function ownerToken() {
        const token = readProfile()?.token;
        if (typeof token !== "string" || !TRACK_ID.test(token) || !crypto.subtle) return null;
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nsws-owner:" + token));
        const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
        return hash === OWNER_HASH ? token : null;
    }

    function ownerPost(path, token, extra) {
        return fetch(API + "nsws/" + path, {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: JSON.stringify({ token, ...extra }),
            credentials: "omit",
            cache: "no-store",
        });
    }

    // The Worker can't decrypt or build tracks itself, so the owner's game sends each
    // Not So Weekly Shorts track's physics data the first time it is missing there.
    let syncing = null;
    function syncTracks(force) {
        if (syncing) return syncing;
        syncing = (async () => {
            const token = await ownerToken();
            if (!token || !window.__nswsTrackCheckData || !window.__nswsTracksForWeek) return { synced: 0, total: 0 };
            const status = await ownerPost("anticheat", token, {});
            if (!status.ok) throw new Error("HTTP " + status.status);
            const have = new Set((await status.json()).tracks.map((t) => t.id));
            const ids = [...new Set((window.__nswsWeeks || []).flatMap((w) => window.__nswsTracksForWeek(w.week).map((t) => t.id)))]
                .filter((id) => force || !have.has(id));
            let synced = 0;
            // One track per request keeps each one well inside the Worker's CPU limit.
            for (const id of ids) {
                const track = await window.__nswsTrackCheckData(id).catch(() => null);
                if (!track) continue;
                const response = await ownerPost("anticheat/tracks", token, { tracks: [track] });
                if (response.ok) synced++;
            }
            return { synced, total: ids.length };
        })().finally(() => {
            syncing = null;
        });
        return syncing;
    }

    // The Worker notes each NSWS board's first place when it serves the board (for the NSWS King tag),
    // so boards nobody opens would never count; the owner's page opens every one now and then.
    const WR_SWEEP_KEY = "_nswsWrSweep";
    const WR_SWEEP_MS = 12 * 3600_000;
    async function sweepWrs() {
        if (!window.__nswsTracksForWeek || !window.__nswsTrackQuery) return;
        const tracks = (window.__nswsWeeks || []).flatMap((w) => window.__nswsTracksForWeek(w.week));
        const ids = [...new Set(tracks.map((t) => t.id))];
        // WRs on maps no longer in any week (one swapped out) stop counting. The authors say who wears FAN FAVORITE.
        const authors = Object.fromEntries(tracks.filter((t) => typeof t.author === "string").map((t) => [t.id, t.author]));
        const token = await ownerToken();
        if (token) await ownerPost("wrs/keep", token, { tracks: ids, authors }).catch(() => {});
        let last = 0;
        try {
            last = Number(localStorage.getItem(WR_SWEEP_KEY)) || 0;
        } catch {}
        if (Date.now() - last < WR_SWEEP_MS) return;
        try {
            localStorage.setItem(WR_SWEEP_KEY, String(Date.now()));
        } catch {}
        for (const id of ids) {
            await fetch(API + "v6/leaderboard?version=0.6.2&trackId=" + id + "&skip=0&amount=1&onlyVerified=false" + window.__nswsTrackQuery(id),
                { credentials: "omit", cache: "no-store" }).catch(() => {});
        }
    }

    let autoSynced = false;
    let panelScript = null;
    window.__nswsOwner = {
        check: () => ownerToken().then((token) => {
            window.__nswsOwner.proof = token ? "&nswsOwner=" + encodeURIComponent(token) : "";
            if (token && !autoSynced) {
                autoSynced = true;
                setTimeout(() => syncTracks(false).catch(() => {}).then(sweepWrs), 4000);
            }
            return !!token;
        }, () => false),
        syncTracks,
        token: ownerToken,
        // For a community board's request: the owner's reply also says which runs were set on a steering wheel.
        proof: "",
        api: API,
        async loadPanel() {
            if (!(await ownerToken())) return false;
            if (!panelScript) {
                panelScript = new Promise((resolve, reject) => {
                    const script = document.createElement("script");
                    script.src = "mod/nsws_owner.js";
                    script.onload = resolve;
                    script.onerror = () => {
                        panelScript = null;
                        reject(new Error("Failed to load the owner dashboard"));
                    };
                    document.head.appendChild(script);
                });
            }
            await panelScript;
            return true;
        },
        async open() {
            if (await window.__nswsOwner.loadPanel()) window.__nswsOwnerPanel.open();
        },
        checkRun(run) {
            window.__nswsOwner.loadPanel().then((ok) => ok && window.__nswsOwnerPanel.checkRun(run)).catch(() => {});
        },
    };

    let lastNotice = 0;
    window.__nswsRunRejected = () => {
        if (Date.now() - lastNotice < 15000) return;
        lastNotice = Date.now();
        const note = document.createElement("div");
        note.textContent = "This run failed the anti-cheat check, so it wasn't uploaded.";
        note.style.cssText = "position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:10003;" +
            "background:var(--surface-color,#28346a);color:#fff;padding:12px 22px;font-size:18px;" +
            "clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);box-shadow:0 8px 24px rgba(0,0,0,.4);pointer-events:none;";
        document.body.appendChild(note);
        setTimeout(() => note.remove(), 6000);
    };

    beat(false);
})();

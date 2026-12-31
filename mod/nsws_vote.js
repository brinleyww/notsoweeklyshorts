// Best track of the week. A player with a time on every track of a week can vote for its best one, and
// change that vote whenever they like from the week's heading in the Play menu. The track with the most
// votes (every one of them on a tie) wears a star on its tile for everyone. The Worker keeps the votes
// (PROXY.md "Best track votes").
(function () {
    if (window.__nswsVote || window.top !== window) return;

    const API = window.__nswsApiBase;
    const RESULTS_KEY = "_nswsVoteResults";
    const RESULTS_MS = 5 * 60_000;
    const ASKED_KEY = "_nswsVoteAsked";
    const TICK_MS = 1000;
    const MENU_IDLE_MS = 1500;

    const CSS = `
.nsws-vote{margin:0;padding:0;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;background-color:rgba(20,20,30,.5);border:none;pointer-events:auto;}
.nsws-vote::backdrop{background-color:transparent;}
.nsws-vote>div{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;margin:0;padding:10px;width:560px;max-width:calc(100% - 20px);max-height:calc(100% - 20px);box-sizing:border-box;background-color:var(--surface-color,#28346a);color:var(--text-color,#fff);}
.nsws-vote p{margin:0 0 10px 0;padding:10px;background-color:var(--surface-secondary-color,#212b58);font-size:26px;line-height:1.05;text-align:center;overflow-wrap:break-word;}
.nsws-vote .list{flex:1;min-height:0;overflow-y:auto;margin:0 0 10px 0;}
.nsws-vote .row{display:flex;align-items:center;gap:12px;width:100%;margin:0 0 4px 0;padding:6px 12px 6px 6px;box-sizing:border-box;border:none;border-left:4px solid transparent;background-color:var(--surface-secondary-color,#212b58);color:inherit;font:inherit;text-align:left;cursor:pointer;}
.nsws-vote .row:hover:not(:disabled){background-color:#334b77;}
.nsws-vote .row.picked{border-left-color:#8f8ff0;background-color:#334b77;}
.nsws-vote .row:disabled{cursor:default;}
.nsws-vote .row.unplayed{opacity:.5;}
.nsws-vote .row img{flex-shrink:0;width:72px;height:48px;object-fit:contain;}
.nsws-vote .row .what{flex:1;min-width:0;}
.nsws-vote .row .name{font-size:24px;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nsws-vote .row .by{margin-top:2px;font-size:17px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nsws-vote .row .count{flex-shrink:0;font-size:22px;white-space:nowrap;}
.nsws-vote .row .count.star{color:#ffd54a;}
.nsws-vote .note{margin:0 0 10px 0;min-height:20px;font-size:19px;line-height:1.1;text-align:center;opacity:.85;}
.nsws-vote .note.bad{color:#ff8f8f;opacity:1;}
.nsws-vote .btns{display:flex;justify-content:space-between;gap:10px;}
.nsws-vote .btns .button{min-width:140px;margin:0;}
.nsws-vote .btns .button.main::after{border-bottom:3px solid #8f8ff0;}
.nsws-vote .btns .button:disabled{opacity:.45;pointer-events:none;}
.nsws-star{display:inline-block;width:1em;height:1em;background:#ffd54a;clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);vertical-align:-.12em;}
.nsws-vote-line{display:inline-flex;align-items:center;gap:6px;margin-left:18px;font-size:22px;vertical-align:middle;color:#ffd54a;cursor:pointer;pointer-events:auto;}
.nsws-vote-line.locked{color:inherit;opacity:.6;}
.track-selection-ui .track>.nsws-vote-star{position:absolute;left:22px;top:54px;font-size:30px;filter:drop-shadow(0 0 3px #000);pointer-events:none;}
`;

    let results = null;
    let resultsAt = 0;
    let resultsLoad = null;
    let mine = {};
    let account = false;
    let view = null;
    let afterFinish = null;
    let menuSince = 0;

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function star() {
        return el("span", "nsws-star");
    }

    function weeks() {
        const live = window.__nswsCurrentWeek;
        return (window.__nswsWeeks || []).filter((w) => !w.event && w.week <= live && tracksOf(w.week).length > 1);
    }

    function tracksOf(week) {
        return window.__nswsTracksForWeek?.(week) ?? [];
    }

    function weekName(week) {
        return (window.__nswsWeeks || []).find((w) => w.week === week)?.label || "Week " + week;
    }

    function played(track) {
        return window.__nswsPersonalBest?.(track.id) != null;
    }

    function playedAll(week) {
        const tracks = tracksOf(week);
        return tracks.length > 1 && tracks.every(played);
    }

    function trackName(week, id) {
        return tracksOf(week).find((t) => t.id === id)?.name ?? null;
    }

    function votesText(n) {
        return n === 1 ? "1 vote" : n + " votes";
    }

    function asked() {
        try {
            const saved = JSON.parse(localStorage.getItem(ASKED_KEY));
            return Array.isArray(saved) ? saved : [];
        } catch {
            return [];
        }
    }

    function markAsked(week) {
        try {
            localStorage.setItem(ASKED_KEY, JSON.stringify([...new Set([...asked(), week])]));
        } catch {}
    }

    function setResults(weeksData) {
        if (!weeksData || typeof weeksData !== "object") return;
        results = weeksData;
        resultsAt = Date.now();
        try {
            localStorage.setItem(RESULTS_KEY, JSON.stringify({ at: resultsAt, weeks: weeksData }));
        } catch {}
        paint();
        if (view) fill();
    }

    function loadResults(force) {
        if (!API) return Promise.resolve();
        if (!force && Date.now() - resultsAt < RESULTS_MS) return Promise.resolve();
        resultsLoad ??= fetch(API + "nsws/vote/results", { credentials: "omit" })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (data?.weeks) setResults(data.weeks);
                // A Worker without voting, or one that can't answer now: don't ask again for a while.
                else resultsAt = Date.now();
            })
            .catch(() => {
                resultsAt = Date.now();
            })
            .finally(() => {
                resultsLoad = null;
            });
        return resultsLoad;
    }

    // Results from before stars only name one track.
    function starsOf(week) {
        const w = results?.[week];
        const ids = w?.stars ?? (w?.star ? [w.star] : []);
        return new Set(ids.filter((id) => tracksOf(week).some((t) => t.id === id)));
    }

    function lineText(week) {
        const tracks = tracksOf(week);
        const done = tracks.filter(played).length;
        const voted = trackName(week, mine[week]);
        if (voted) return { text: "Your vote: " + voted, title: "Change your vote for the best track of " + weekName(week) };
        if (done === tracks.length) return { text: "Vote for the best track", title: "Pick the best track of " + weekName(week) };
        return { text: "Play all " + tracks.length + " to vote (" + done + "/" + tracks.length + ")", title: "Finish every track of " + weekName(week) + " to vote for its best one", locked: true };
    }

    // Runs every second, so the page is only touched when something changed.
    function paint() {
        const menu = document.querySelector(".track-selection-ui:not(.hidden)");
        if (!menu) return;
        const titles = [...menu.querySelectorAll(".group-title")];
        const starred = new Map();
        for (const w of weeks()) {
            const names = new Set([weekName(w.week), ...(w.parts || []).map((p) => p.label)]);
            const title = titles.find((t) => names.has(t.firstChild?.textContent?.trim()));
            if (title) {
                const { text, title: tip, locked } = lineText(w.week);
                let line = title.querySelector(".nsws-vote-line");
                if (!line) {
                    line = el("span", "nsws-vote-line");
                    line.addEventListener("click", (e) => {
                        e.stopPropagation();
                        window.__nswsUIClick?.();
                        open(w.week, false);
                    });
                    title.appendChild(line);
                }
                if (line.dataset.text !== text) {
                    line.dataset.text = text;
                    line.textContent = "";
                    line.append(star(), text);
                    line.title = tip;
                    line.classList.toggle("locked", !!locked);
                }
            }
            const ids = starsOf(w.week);
            for (const id of ids) starred.set(id, ids.size > 1);
        }
        for (const tile of menu.querySelectorAll(".track[data-nsws-track]")) {
            const has = tile.querySelector(":scope > .nsws-vote-star");
            const want = starred.has(tile.dataset.nswsTrack);
            if (want) {
                if (!has) {
                    const badge = el("span", "nsws-vote-star");
                    badge.appendChild(star());
                    tile.appendChild(badge);
                }
                const tip = starred.get(tile.dataset.nswsTrack) ? "Tied for the best track of its week" : "Voted the best track of its week";
                if (tile.title !== tip) tile.title = tip;
            } else if (has) {
                has.remove();
                tile.removeAttribute("title");
            }
        }
    }

    function fill() {
        const { week, list, note, vote, later } = view;
        const tracks = tracksOf(week);
        const can = playedAll(week);
        const current = mine[week] ?? null;
        const tally = current ? results?.[week] : null;
        const best = current ? starsOf(week) : new Set();
        list.textContent = "";
        for (const t of tracks) {
            const row = el("button", "row");
            row.type = "button";
            if (!played(t)) row.classList.add("unplayed");
            if (view.picked === t.id) row.classList.add("picked");
            row.disabled = !can || view.busy;
            if (t.thumb) {
                const img = el("img");
                img.alt = "";
                img.src = t.thumb;
                row.appendChild(img);
            }
            const what = el("div", "what");
            what.appendChild(el("div", "name", t.name));
            what.appendChild(el("div", "by", !played(t) ? "Not played yet" : t.author ? "by " + t.author : ""));
            row.appendChild(what);
            // Counts stay hidden until the player has voted, so nobody just follows the leader.
            if (tally) {
                const count = el("div", "count" + (best.has(t.id) ? " star" : ""));
                if (best.has(t.id)) count.append(star(), " ");
                count.append(votesText(tally.votes?.[t.id] ?? 0));
                row.appendChild(count);
            }
            row.addEventListener("click", () => {
                window.__nswsUIClick?.();
                view.picked = t.id;
                view.error = null;
                fill();
            });
            list.appendChild(row);
        }
        const done = tracks.filter(played).length;
        note.classList.toggle("bad", !!view.error);
        note.textContent = view.error
            ?? (!can ? "Finish every track of this week to vote (" + done + "/" + tracks.length + " played)."
                : view.saved ? "Vote saved. You can change it any time from the week's heading in the Play menu."
                : current ? "You can change your vote any time."
                : "You can change your vote later from the week's heading in the Play menu.");
        later.textContent = view.ask && !view.saved ? "Not now" : "Close";
        vote.textContent = current ? "Change vote" : "Vote";
        vote.disabled = !can || view.busy || !view.picked || view.picked === current;
    }

    function errorText(status, data, week) {
        if (status === 409 && data?.error === "unplayed") {
            const names = (data.missing ?? []).map((id) => trackName(week, id)).filter(Boolean);
            return "The leaderboard has no time from you on " + (names.length ? names.join(", ") : "every track") + ". Finish it again while online, then vote.";
        }
        if (status === 409) return "Voting on this week isn't open.";
        if (status === 403 && data?.error === "banned") return "You're banned, so you can't vote.";
        if (status === 429) return "Too many votes from here. Try again in a few minutes.";
        if (status === 404 || status === 403) return "Voting isn't switched on yet.";
        return "Couldn't reach the server. Try again in a moment.";
    }

    async function cast() {
        const { week, picked } = view;
        const token = window.__nswsTags?.profileToken?.();
        if (!token) {
            view.error = "You need a profile to vote.";
            return fill();
        }
        view.busy = true;
        view.error = null;
        fill();
        let status = 0;
        let data = null;
        try {
            const res = await fetch(API + "nsws/vote/cast", {
                method: "POST",
                credentials: "omit",
                headers: { "Content-Type": "text/plain" },
                body: JSON.stringify({ userToken: token, week, track: picked }),
            });
            status = res.status;
            data = await res.json().catch(() => null);
        } catch {}
        if (!view || view.week !== week) return;
        view.busy = false;
        if (status === 200 && data?.votes) {
            mine = data.votes;
            view.saved = true;
            setResults(data.weeks);
            // The saved account state carries the votes too, for the next visit.
            window.__nswsTags?.refresh?.().catch(() => {});
        } else {
            view.error = errorText(status, data, week);
        }
        fill();
    }

    function onKey(e) {
        if (e.key !== "Escape" && e.code !== "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
    }

    function close() {
        if (!view) return;
        const { dialog } = view;
        view = null;
        window.removeEventListener("keydown", onKey, true);
        if (dialog.open) dialog.close();
        dialog.remove();
    }

    function open(week, ask) {
        if (view || !tracksOf(week).length) return;
        const dialog = el("dialog", "nsws-vote");
        const box = el("div");
        dialog.appendChild(box);
        box.appendChild(el("p", null, ask
            ? "You've played every track of " + weekName(week) + ". Which one is the best?"
            : "Best track of " + weekName(week)));
        const list = el("div", "list");
        const note = el("div", "note");
        const btns = el("div", "btns");
        const later = el("button", "button");
        const vote = el("button", "button main", "Vote");
        btns.append(later, vote);
        box.append(list, note, btns);
        view = { week, ask, dialog, list, note, vote, later, picked: mine[week] ?? null, busy: false, error: null, saved: false };
        later.addEventListener("click", () => {
            window.__nswsUIClick?.();
            close();
        });
        vote.addEventListener("click", () => {
            window.__nswsUIClick?.();
            cast();
        });
        dialog.addEventListener("cancel", (e) => {
            e.preventDefault();
            close();
        });
        dialog.addEventListener("click", (e) => {
            if (e.target === dialog) close();
        });
        window.addEventListener("keydown", onKey, true);
        fill();
        document.body.appendChild(dialog);
        dialog.showModal();
        loadResults(true);
    }

    function menuIdle() {
        if (document.visibilityState !== "visible") return false;
        const main = document.querySelector(".menu-ui > .main-buttons-container");
        const mainUp = main && !main.classList.contains("hidden") && main.offsetParent;
        if (!mainUp && !document.querySelector(".track-selection-ui:not(.hidden)")) return false;
        return !document.querySelector("dialog[open], #nsws-camp, #nsws-wrapped, #nsws-tutorial, #nsws-tour, .device-preset-ui, #nrc-overlay, #nmc-overlay, #nsws-editor:not(.hidden), .nt-host:not([hidden])");
    }

    function wantsAsk(week) {
        return week != null && account && mine[week] == null && playedAll(week) && !asked().includes(week);
    }

    // The popup: once per week and browser, back on a menu after the run that finished the week's last
    // track, or on a later visit for the week in progress.
    function maybeAsk() {
        if (view) return;
        if (!menuIdle()) {
            menuSince = 0;
            return;
        }
        menuSince ||= Date.now();
        if (Date.now() - menuSince < MENU_IDLE_MS) return;
        let week = null;
        if (wantsAsk(afterFinish)) week = afterFinish;
        else if (!window.__nswsMenuPromptShown && wantsAsk(window.__nswsCurrentWeek)) week = window.__nswsCurrentWeek;
        afterFinish = null;
        if (week == null) return;
        window.__nswsMenuPromptShown = true;
        markAsked(week);
        open(week, true);
    }

    function onAccount(state) {
        if (!state || typeof state !== "object") return;
        account = true;
        if (state.votes && typeof state.votes === "object" && !view?.busy) mine = { ...state.votes };
    }

    try {
        const saved = JSON.parse(localStorage.getItem(RESULTS_KEY));
        if (saved?.weeks && Number.isFinite(saved.at)) {
            results = saved.weeks;
            resultsAt = saved.at;
        }
    } catch {}

    window.addEventListener("nsws-account", (e) => onAccount(e.detail));
    window.addEventListener("nsws-finish", (e) => {
        const week = window.__nswsTrackWeekMap?.[e.detail?.track];
        if (weeks().some((w) => w.week === week)) afterFinish = week;
    });
    onAccount(window.__nswsTags?.state?.());

    const style = el("style");
    style.id = "nsws-vote-style";
    style.textContent = CSS;
    document.head.appendChild(style);

    setInterval(() => {
        if (document.querySelector(".track-selection-ui:not(.hidden)")) loadResults(false);
        paint();
        maybeAsk();
    }, TICK_MS);

    window.__nswsVote = { open: (week = window.__nswsCurrentWeek) => open(week, false), results: () => results, mine: () => ({ ...mine }) };
})();

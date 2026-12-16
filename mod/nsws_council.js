// The Mapping Council's board: every track players sent with Submit to Weekly Shorts, with each member's review,
// the council's own talk, the messages with the player and the week plan. Loaded by nsws_submsgs.js only for
// accounts with the council role (and the owner); the Worker checks the token again on every request.
(function () {
    if (window.__nswsCouncilBoard) return;

    const ACCENT = "#7272c2";
    const LIT = "#8f8ff0";
    const GOOD = "#96ff96";
    const BAD = "#ff9a9a";
    const GOLD = "#ffc94a";
    const FILTERS = [["new", "New"], ["shortlist", "Shortlist"], ["changes", "Changes asked"], ["planned", "Planned"], ["rejected", "Rejected"], ["all", "All"]];
    const STATUS = { new: "New", shortlist: "Shortlisted", changes: "Changes asked", planned: "Planned", rejected: "Rejected" };
    const SORTS = [["new", "Newest"], ["old", "Oldest"], ["yes", "Most yes votes"], ["few", "Fewest reviews"], ["score", "Best marks"]];
    const MODES = { normal: "Normal", rocket: "Rocket League", royale: "Royale" };
    const VERDICTS = [["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]];
    // Keep in step with SCORES in proxy/src/trackhub.js.
    const SCORES = [["flow", "Flow", "How well it drives at speed"], ["scenery", "Scenery", "How it looks"], ["fun", "Fun", "Would players grind it for a week"], ["fresh", "Fresh", "How new it feels next to past weeks"]];
    const EMPTY = {
        new: "No new tracks. Players send them with Submit to Weekly Shorts in the track editor.",
        shortlist: "Nothing shortlisted yet.",
        changes: "No track is waiting on changes from its builder.",
        planned: "Nothing planned yet.",
        rejected: "Nothing rejected.",
        all: "Nobody has sent a track yet.",
    };
    // Maps in a week, for the map number picker.
    const PLAN_MAPS = 5;
    // Planning or rejecting with fewer reviews than this asks for a second press.
    const QUORUM = 2;
    const CODES_KEPT = 12;
    const PULSE_MS = 45_000;
    const MAX_TEXT = 500;
    // Add all rejected tracks goes to this club (https://notweeklyshorts.github.io/?club=7NUE4M).
    const REJECT_CLUB = "7NUE4M";
    const REJECT_CAMPAIGN = "Rejected tracks";

    const CSS = `
#nmc-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.75);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}
#nmc-overlay *{box-sizing:border-box;}
.nmc-panel{width:min(1320px,97vw);height:min(900px,95vh);background:var(--surface-color);color:var(--text-color);display:flex;flex-direction:column;overflow:hidden;border-top:4px solid ${ACCENT};}
.nmc-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 20px 10px;background:var(--surface-secondary-color);flex-shrink:0;}
.nmc-head h1{margin:0;font-size:30px;font-weight:400;}
.nmc-who{margin-right:auto;font-size:13px;color:rgba(255,255,255,.55);max-width:46%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nmc-head .button{font-size:18px;padding:6px 16px;margin:0;}
.nmc-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:0 20px 10px;background:var(--surface-secondary-color);flex-shrink:0;border-bottom:1px solid rgba(255,255,255,.08);}
.nmc-seg{display:flex;flex-wrap:wrap;gap:3px;}
.nmc-seg .button{margin:0;font-size:14px;padding:5px 11px;background:var(--surface-tertiary-color);}
.nmc-seg .button.on{background:var(--button-hover-color);box-shadow:inset 0 -2px 0 ${LIT};}
.nmc-seg .button:disabled,.nmc-acts .button:disabled,.nmc-line .button:disabled{opacity:.5;pointer-events:none;}
.nmc-bar select{margin:0;padding:5px 8px;border:none;outline:none;background:var(--surface-tertiary-color);color:var(--text-color);font:inherit;font-size:14px;}
.nmc-note{flex-shrink:0;padding:8px 20px;font-size:15px;background:var(--surface-tertiary-color);line-height:1.35;}
.nmc-main{flex:1;min-height:0;display:flex;}
.nmc-list{flex:0 0 42%;min-width:0;overflow-y:auto;border-right:1px solid rgba(255,255,255,.08);scrollbar-color:${ACCENT} #223;}
.nmc-detail{flex:1;min-width:0;overflow-y:auto;padding:16px 20px 26px;scrollbar-color:${ACCENT} #223;}
.nmc-empty{padding:36px 20px;text-align:center;color:rgba(255,255,255,.45);font-size:15px;line-height:1.4;}
.nmc-row{display:block;width:100%;margin:0;padding:9px 14px 9px 16px;border:none;border-bottom:1px solid rgba(255,255,255,.06);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;}
.nmc-row:hover{background:rgba(255,255,255,.04);}
.nmc-row.sel{background:rgba(114,114,194,.2);box-shadow:inset 3px 0 0 ${LIT};}
.nmc-row .a{display:flex;justify-content:space-between;gap:10px;font-size:17px;}
.nmc-row .a>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nmc-row .a>span:last-child{flex-shrink:0;font-size:14px;color:rgba(255,255,255,.7);}
.nmc-row .b{display:flex;justify-content:space-between;gap:10px;margin-top:3px;font-size:13px;color:rgba(255,255,255,.5);}
.nmc-row .b>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nmc-row .b>span:last-child{flex-shrink:0;}
.nmc-row .flags{display:flex;flex-wrap:wrap;gap:8px;margin-top:3px;font-size:12px;color:${GOLD};}
.nmc-row .flags .dim{color:rgba(255,255,255,.5);}
.nmc-yes{color:${GOOD};}.nmc-no{color:${BAD};}.nmc-maybe{color:${GOLD};}.nmc-dim{color:rgba(255,255,255,.5);}
.st-planned{color:${GOOD};}.st-rejected{color:rgba(255,255,255,.45);}.st-shortlist{color:${LIT};}.st-changes{color:${GOLD};}
.nmc-detail h2{margin:0;font-size:26px;font-weight:400;overflow-wrap:anywhere;}
.nmc-meta{margin:4px 0 0;font-size:14px;color:rgba(255,255,255,.6);line-height:1.4;}
.nmc-sec{margin:20px 0 10px;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,.35);font-size:14px;font-style:italic;color:rgba(255,255,255,.6);display:flex;justify-content:space-between;gap:10px;}
.nmc-quote{margin:10px 0 0;padding:9px 12px;background:var(--surface-tertiary-color);font-size:15px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere;}
.nmc-quote b{display:block;margin-bottom:3px;font-size:12px;font-weight:400;color:rgba(255,255,255,.55);}
.nmc-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;align-items:center;}
.nmc-acts .button{margin:0;font-size:16px;padding:6px 14px;}
.nmc-acts .button.main{box-shadow:inset 0 -3px 0 ${LIT};}
.nmc-acts .button.armed{color:${GOLD};box-shadow:inset 0 -3px 0 ${GOLD};}
.nmc-acts .button.armed.del{color:${BAD};box-shadow:inset 0 -3px 0 ${BAD};}
.nmc-info{font-size:13px;color:rgba(255,255,255,.55);line-height:1.35;}
.nmc-line{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:15px;}
.nmc-line>label,.nmc-line>.lab{flex:0 0 120px;color:rgba(255,255,255,.75);}
.nmc-line>.lab small{display:block;font-size:11px;color:rgba(255,255,255,.4);}
.nmc-line .nmc-seg{margin-left:auto;}
.nmc-line input[type=checkbox]{margin:0 0 0 auto;width:18px;height:18px;accent-color:${ACCENT};}
.nmc-in{display:flex;gap:6px;margin-top:8px;}
.nmc-in input,.nmc-in textarea{flex:1;min-width:0;margin:0;padding:7px 12px;border:none;outline:none;background:var(--surface-tertiary-color);color:var(--text-color);font:inherit;font-size:16px;user-select:text;box-shadow:inset 0 -2px 0 transparent;resize:vertical;}
.nmc-in input:focus,.nmc-in textarea:focus{box-shadow:inset 0 -2px 0 ${LIT};}
.nmc-in input.small{flex:0 0 96px;}
.nmc-in .button{margin:0;font-size:16px;padding:6px 14px;align-self:flex-start;}
.nmc-rev{padding:8px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:15px;line-height:1.35;}
.nmc-rev .top{display:flex;justify-content:space-between;gap:10px;}
.nmc-rev .marks{font-size:13px;color:rgba(255,255,255,.6);}
.nmc-rev .text{margin-top:3px;white-space:pre-wrap;overflow-wrap:anywhere;}
.nmc-talk{max-height:280px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;}
.nmc-talk>div{max-width:86%;padding:7px 11px;background:var(--surface-tertiary-color);font-size:15px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere;align-self:flex-start;}
.nmc-talk>div.me{align-self:flex-end;box-shadow:inset -3px 0 0 ${LIT};}
.nmc-talk>div.them{box-shadow:inset 3px 0 0 ${GOLD};}
.nmc-talk>div.log{max-width:100%;padding:1px 0;background:none;font-size:13px;font-style:italic;color:rgba(255,255,255,.5);}
.nmc-talk b{display:block;margin-bottom:2px;font-size:12px;font-weight:400;color:rgba(255,255,255,.55);}
.nmc-maps .button{max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nmc-maps .button.taken{color:rgba(255,255,255,.6);}
@media (max-width:860px){.nmc-main{flex-direction:column;}.nmc-list{flex:0 0 38%;border-right:none;border-bottom:1px solid rgba(255,255,255,.15);}.nmc-who{display:none;}}
`;

    const ui = {
        overlay: null, filter: "new", sort: "new", todo: false, weeks: new Set(), all: null, stamp: null, members: [], me: null,
        pick: null, details: new Map(), codes: new Map(), drafts: new Map(), note: "", error: null, busy: false, ticket: 0,
        arm: null, armTimer: 0, resume: null, pulse: 0, stale: false,
    };

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    const tracks = () => window.__nswsTracks;
    const num = (n) => Number(n || 0).toLocaleString();
    const tracksText = (n) => num(n) + (n === 1 ? " track" : " tracks");

    function when(at) {
        if (!at) return "";
        const d = new Date(at), mins = (Date.now() - at) / 60_000;
        if (mins < 1) return "just now";
        if (mins < 60) return Math.floor(mins) + " min ago";
        if (mins < 1440) return Math.floor(mins / 60) + " h ago";
        if (mins < 1440 * 14) return Math.floor(mins / 1440) + " d ago";
        return d.toLocaleDateString();
    }

    function stamp(at) {
        return at ? new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
    }

    function sizeText(n) {
        if (!n) return "";
        if (n < 1024) return n + " B";
        if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
        return (n / 1048576).toFixed(1) + " MB";
    }

    async function post(path, extra) {
        const T = tracks();
        const token = T?.user?.().token;
        if (!T?.api || !token) throw new Error("Your profile isn't ready yet. Try again in a moment.");
        return T.api("nsws/tracks/council/" + path, { token, ...extra });
    }

    const problem = (err) => (typeof err === "string" ? err : err?.message || "Couldn't do that. Try again in a moment.");

    // ---- data ----

    async function loadList() {
        const ticket = ++ui.ticket;
        try {
            const data = await post("submissions", {});
            if (ticket !== ui.ticket) return;
            ui.all = Array.isArray(data?.submissions) ? data.submissions : [];
            ui.stamp = data?.stamp ?? null;
            ui.members = Array.isArray(data?.members) ? data.members : [];
            ui.me = data?.me || null;
            ui.error = null;
            if (ui.pick && !ui.all.some((s) => s.id === ui.pick)) ui.pick = null;
        } catch (err) {
            if (ticket !== ui.ticket) return;
            ui.error = err;
        }
        label();
        render();
    }

    async function loadDetail(id, quiet) {
        try {
            keep(id, await post("submission/" + id, {}));
        } catch (err) {
            if (!quiet) ui.details.set(id, { error: problem(err) });
        }
        label();
        if (!ui.overlay) return;
        renderList();
        if (ui.pick === id) renderDetail();
    }

    // Every write answers with the submission as it is now.
    function keep(id, data) {
        if (!data?.submission) return;
        ui.details.set(id, data);
        const row = ui.all?.find((s) => s.id === id);
        if (!row) return;
        Object.assign(row, data.submission);
        const mine = data.reviews.find((r) => r.me);
        Object.assign(row, {
            yes: 0, maybe: 0, no: 0, reviews: data.reviews.length, reviewers: data.reviews.map((r) => r.nickname), mine: mine?.verdict ?? null, mineRev: mine?.rev ?? null,
            msgs: data.messages.length, replies: 0, notes: data.notes.filter((n) => n.kind === "note").length, unread: false,
        });
        let sum = 0, marks = 0;
        for (const r of data.reviews) {
            row[r.verdict]++;
            for (const v of Object.values(r.scores || {})) {
                sum += v;
                marks++;
            }
        }
        row.score = marks ? Math.round((sum / marks) * 10) / 10 : null;
    }

    // The track's own code and mode: submissions are NSWS Track codes (older ones are plain PolyTrack codes).
    // Fetched once per version, as soon as its row is opened, so Play and Copy don't wait.
    function trackOf(s) {
        const key = s.id + ":" + (s.rev || 1);
        let job = ui.codes.get(key);
        if (job) return job;
        job = (async () => {
            const code = (await post("submission/" + s.id + "/code", {}))?.code;
            if (typeof code !== "string" || !code) throw "That submission has no track code.";
            if (code.startsWith("NSWSPack1")) {
                if (!tracks()?.readPack) throw "Custom tracks haven't loaded yet. Try again in a moment.";
                const first = (await tracks().readPack(code))?.tracks?.[0];
                if (!first) throw "That submission's NSWS Track code couldn't be read.";
                return { code: first.code, mode: first.mode || s.mode || "normal", nsws: code };
            }
            return { code, mode: s.mode || "normal", nsws: null };
        })();
        ui.codes.set(key, job);
        while (ui.codes.size > CODES_KEPT) ui.codes.delete(ui.codes.keys().next().value);
        job.catch(() => {
            if (ui.codes.get(key) === job) ui.codes.delete(key);
        });
        return job;
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {}
        const area = el("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch {}
        area.remove();
        return ok;
    }

    // ---- list ----

    function counts() {
        const n = { new: 0, shortlist: 0, changes: 0, planned: 0, rejected: 0, all: 0 };
        for (const s of ui.all || []) {
            n.all++;
            if (n[s.status] != null) n[s.status]++;
        }
        return n;
    }

    // A review written for an older version no longer counts as done.
    const reviewed = (s) => !!s.mine && (s.mineRev || 1) >= (s.rev || 1);
    const undecided = (s) => s.status === "new" || s.status === "shortlist";

    function byPlan(a, b) {
        return (a.week ?? 1e9) - (b.week ?? 1e9) || (a.slot ?? 1e9) - (b.slot ?? 1e9) || (b.created || 0) - (a.created || 0);
    }

    function rows() {
        if (!ui.all) return null;
        let list = ui.filter === "all" ? ui.all.slice() : ui.all.filter((s) => s.status === ui.filter);
        if (ui.todo) list = list.filter((s) => !reviewed(s));
        if (ui.filter === "planned") return (ui.weeks.size ? list.filter((s) => ui.weeks.has(s.week || 0)) : list).sort(byPlan);
        const newest = (a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0);
        if (ui.sort === "old") list.sort((a, b) => -newest(a, b));
        else if (ui.sort === "yes") list.sort((a, b) => b.yes - a.yes || a.no - b.no || newest(a, b));
        else if (ui.sort === "few") list.sort((a, b) => a.reviews - b.reviews || -newest(a, b));
        else if (ui.sort === "score") list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || newest(a, b));
        else list.sort(newest);
        return list;
    }

    function statusText(s) {
        if (s.status === "planned" && s.week) return "Week " + s.week + (s.slot ? ", map " + s.slot : "");
        return STATUS[s.status] || s.status || "";
    }

    function tally(s) {
        const box = el("span");
        if (!s.reviews) {
            box.textContent = "no reviews";
            box.className = "nmc-dim";
            return box;
        }
        box.append(el("span", "nmc-yes", s.yes + " yes"), document.createTextNode(" / "), el("span", "nmc-maybe", s.maybe + " maybe"), document.createTextNode(" / "), el("span", "nmc-no", s.no + " no"));
        return box;
    }

    function renderList() {
        const list = ui.listBox;
        const scroll = list.scrollTop;
        list.textContent = "";
        const shown = rows();
        if (ui.error && !shown) {
            list.appendChild(el("div", "nmc-empty", ui.error.status === 403 ? "This profile isn't on the Mapping Council, so the board stays closed." : "Couldn't load the submissions. " + problem(ui.error) + " Press Refresh."));
            return;
        }
        if (!shown) {
            list.appendChild(el("div", "nmc-empty", "Loading..."));
            return;
        }
        if (!shown.length) {
            list.appendChild(el("div", "nmc-empty", ui.todo ? "Nothing here is waiting for your review." : EMPTY[ui.filter] || EMPTY.all));
            return;
        }
        for (const s of shown) {
            const row = el("button", "nmc-row" + (s.id === ui.pick ? " sel" : ""));
            row.type = "button";
            row.dataset.id = s.id;
            const a = el("div", "a");
            a.append(el("span", null, s.name || "Untitled"), el("span", "st-" + s.status, statusText(s)));
            const b = el("div", "b");
            b.append(el("span", null, [s.author ? "by " + s.author : "", "sent by " + (s.nickname || "someone"), MODES[s.mode] || "Normal", when(s.updated || s.created)].filter(Boolean).join(" - ")), tally(s));
            row.append(a, b);
            const flags = el("div", "flags");
            if (s.replies) flags.appendChild(el("span", null, s.replies === 1 ? "player replied" : s.replies + " player replies"));
            if (s.unread) flags.appendChild(el("span", null, "new council talk"));
            if ((s.rev || 1) > 1) flags.appendChild(el("span", s.mine && !reviewed(s) ? null : "dim", "version " + s.rev + (s.mine && !reviewed(s) ? ": review it again" : "")));
            if (s.claim) flags.appendChild(el("span", "dim", s.claim.me ? "you're testing it" : s.claim.name + " is testing it"));
            if (undecided(s) && !s.mine) flags.appendChild(el("span", "dim", "needs your review"));
            else if (s.mine) flags.appendChild(el("span", "dim", "you said " + s.mine));
            if (flags.childNodes.length) row.appendChild(flags);
            row.addEventListener("click", () => pick(s.id));
            list.appendChild(row);
        }
        list.scrollTop = scroll;
    }

    function pick(id) {
        if (ui.busy) return;
        ui.pick = id;
        ui.note = "";
        ui.arm = null;
        ui.stale = false;
        const s = ui.all?.find((x) => x.id === id);
        if (s) {
            trackOf(s).catch(() => {});
            loadDetail(id, ui.details.has(id));
        }
        render();
        ui.detailBox.scrollTop = 0;
        ui.listBox.querySelector(".nmc-row.sel")?.scrollIntoView({ block: "nearest" });
    }

    // When the open submission leaves the list on screen, the one after it opens.
    function pickAfter(before, at) {
        const left = before.filter((_, i) => i !== at);
        const next = at >= 0 ? left[Math.min(at, left.length - 1)] : null;
        ui.pick = next ? next.id : null;
        ui.arm = null;
        if (next) {
            trackOf(next).catch(() => {});
            loadDetail(next.id, true);
        }
        return next;
    }

    // ---- head ----

    function label() {
        const n = (ui.all || []).filter((s) => undecided(s) && !reviewed(s)).length + (ui.all || []).filter((s) => s.replies).length;
        window.__nswsCouncil?.count?.(n);
    }

    function renderHead() {
        const n = counts();
        ui.whoBox.textContent = ui.members.length ? "Council: " + ui.members.join(", ") : "";
        ui.whoBox.title = ui.whoBox.textContent;
        const seg = ui.filterBox;
        seg.textContent = "";
        for (const [key, text] of FILTERS) {
            const b = el("button", "button" + (ui.filter === key ? " on" : ""), ui.all && key !== "all" && n[key] ? text + " (" + num(n[key]) + ")" : text);
            b.disabled = ui.busy;
            b.addEventListener("click", () => {
                if (ui.filter === key) return;
                ui.filter = key;
                ui.note = "";
                ui.arm = null;
                if (!(rows() || []).some((s) => s.id === ui.pick)) ui.pick = null;
                render();
            });
            seg.appendChild(b);
        }
        const tools = ui.toolsBox;
        tools.textContent = "";
        const todo = el("button", "button" + (ui.todo ? " on" : ""), "Needs my review");
        todo.title = "Only tracks you haven't reviewed, or that got a new version since your review.";
        todo.disabled = ui.busy;
        todo.addEventListener("click", () => {
            ui.todo = !ui.todo;
            if (!(rows() || []).some((s) => s.id === ui.pick)) ui.pick = null;
            render();
        });
        const todoSeg = el("div", "nmc-seg");
        todoSeg.appendChild(todo);
        tools.appendChild(todoSeg);
        if (ui.filter === "planned") {
            if (n.planned || ui.weeks.size) weekPicker(tools);
        } else {
            const sort = el("select");
            sort.title = "Order";
            for (const [key, text] of SORTS) {
                const o = el("option", null, text);
                o.value = key;
                sort.appendChild(o);
            }
            sort.value = ui.sort;
            sort.addEventListener("change", () => {
                ui.sort = sort.value;
                renderList();
            });
            tools.appendChild(sort);
        }
        if (ui.filter === "rejected" && n.rejected && ui.me?.owner) {
            const seg2 = el("div", "nmc-seg");
            const b = el("button", "button", "Add all " + num(n.rejected) + " to the club campaign");
            b.title = "Puts every rejected track into the campaign \"" + REJECT_CAMPAIGN + "\" of club " + REJECT_CLUB + " (then \"" + REJECT_CAMPAIGN + " 2\" and on, 25 tracks each). Tracks already there are skipped.";
            b.disabled = ui.busy;
            b.addEventListener("click", () => act("Getting the tracks...", addRejectedToClub));
            seg2.appendChild(b);
            tools.appendChild(seg2);
        }
        ui.noteBox.textContent = ui.note || "";
        ui.noteBox.hidden = !ui.note;
    }

    // Click a week to see only it, more weeks to add them, All weeks to see everything again.
    function weekPicker(tools) {
        const count = new Map();
        for (const s of ui.all || []) if (s.status === "planned") count.set(s.week || 0, (count.get(s.week || 0) || 0) + 1);
        for (const w of ui.weeks) if (!count.has(w)) count.set(w, 0);
        const box = el("div", "nmc-seg");
        const change = (run) => {
            run();
            if (!(rows() || []).some((s) => s.id === ui.pick)) ui.pick = null;
            render();
        };
        const all = el("button", "button" + (ui.weeks.size ? "" : " on"), "All weeks");
        all.addEventListener("click", () => ui.weeks.size && change(() => ui.weeks.clear()));
        box.appendChild(all);
        for (const [w, c] of [...count].sort((a, b) => (a[0] || 1e9) - (b[0] || 1e9))) {
            const b = el("button", "button" + (ui.weeks.has(w) ? " on" : ""), (w ? "Week " + w : "No week") + " (" + num(c) + ")");
            b.addEventListener("click", () => change(() => (ui.weeks.has(w) ? ui.weeks.delete(w) : ui.weeks.add(w))));
            box.appendChild(b);
        }
        tools.appendChild(box);
    }

    // ---- actions ----

    function working(text) {
        ui.note = text;
        ui.noteBox.textContent = text;
        ui.noteBox.hidden = !text;
    }

    async function act(text, run) {
        if (ui.busy) return;
        ui.busy = true;
        // Everything under the head is drawn again when the action ends.
        for (const b of ui.overlay?.querySelectorAll(".nmc-bar button, .nmc-main button") ?? []) b.disabled = true;
        working(text);
        try {
            ui.note = (await run()) || "";
        } catch (err) {
            ui.note = problem(err);
        }
        ui.busy = false;
        label();
        render();
    }

    // Buttons that need a second press: arm(key) is true on that second press.
    function arm(key) {
        clearTimeout(ui.armTimer);
        if (ui.arm === key) {
            ui.arm = null;
            return true;
        }
        ui.arm = key;
        ui.armTimer = setTimeout(() => {
            ui.arm = null;
            if (ui.overlay && !ui.busy) renderDetail();
        }, 5000);
        renderDetail();
        return false;
    }

    function draftOf(s, detail) {
        let d = ui.drafts.get(s.id);
        if (!d) {
            const plan = planDefault(s);
            d = { week: String(plan.week), slot: plan.slot, msg: "", talk: "", review: null };
            ui.drafts.set(s.id, d);
            while (ui.drafts.size > 40) ui.drafts.delete(ui.drafts.keys().next().value);
        }
        if (!d.review && detail?.reviews) {
            const mine = detail.reviews.find((r) => r.me);
            d.review = { verdict: mine?.verdict ?? null, scores: { ...(mine?.scores || {}) }, note: mine?.note || "", driven: !!mine?.driven };
        }
        return d;
    }

    function nextWeek() {
        let top = 0;
        for (const w of window.__nswsWeeks || []) {
            const n = Number(w.week);
            // Event pseudo weeks (like Halloween's 1031) aren't part of the weekly count.
            if (Number.isFinite(n) && n < 1000) top = Math.max(top, n);
        }
        return top + 1;
    }

    function lineup(week, except) {
        return (ui.all || []).filter((x) => x.status === "planned" && x.week === week && x.id !== except);
    }

    function freeSlot(week, except) {
        const taken = new Set(lineup(week, except).map((x) => x.slot));
        for (let n = 1; n <= PLAN_MAPS; n++) if (!taken.has(n)) return n;
        return null;
    }

    // A planned track keeps its week and map; another one gets the first free map from the coming week on.
    function planDefault(s) {
        if (s.status === "planned" && s.week) return { week: s.week, slot: s.slot ?? null };
        let week = nextWeek();
        for (let i = 0; i < 50 && freeSlot(week, s.id) == null; i++) week++;
        return { week, slot: freeSlot(week, s.id) };
    }

    async function setStatus(s, status, extra) {
        const before = rows() || [];
        const at = before.findIndex((x) => x.id === s.id);
        const d = ui.drafts.get(s.id);
        const text = (d?.msg || "").trim().slice(0, MAX_TEXT);
        const body = { status, week: null, slot: null, ...extra };
        if (status === "changes") body.message = text;
        else if (text) body.ownerNote = text;
        keep(s.id, await post("submission/" + s.id + "/status", body));
        if (d && text) d.msg = "";
        const gone = at >= 0 && !(rows() || []).some((x) => x.id === s.id);
        const next = gone ? pickAfter(before, at) : null;
        const name = s.name || "The track";
        const then = next ? " Next up: " + (next.name || "Untitled") + "." : "";
        if (status === "planned") return name + " is planned for week " + body.week + (body.slot ? ", map " + body.slot : "") + ". The player sees that in My submissions." + then;
        if (status === "rejected") return name + " was rejected." + (text ? " The player sees your note." : "") + then;
        if (status === "shortlist") return name + " is on the shortlist. The player sees \"In review\"." + then;
        if (status === "changes") return "Asked " + (s.nickname || "the player") + " for changes. They can send a new version from the editor's Submit window." + then;
        return name + " is back in New." + then;
    }

    // Every rejected track into the club's campaign (then "... 2" and on, 25 each); ones already there are skipped.
    async function addRejectedToClub() {
        const clubs = window.__nswsClubs;
        if (!clubs?.fillCampaigns) throw "Clubs haven't loaded yet. Try again in a moment.";
        const list = (ui.all || []).filter((s) => s.status === "rejected").sort((a, b) => (a.created || 0) - (b.created || 0));
        if (!list.length) return "Nothing is rejected.";
        const got = new Array(list.length).fill(null);
        let done = 0, failed = 0, next = 0;
        const worker = async () => {
            while (next < list.length) {
                const i = next++;
                const s = list[i];
                try {
                    const t = await trackOf(s);
                    got[i] = { code: t.code, mode: t.mode, name: s.name || "", author: s.author || "", trackId: s.trackId || null };
                } catch {
                    failed++;
                }
                working("Getting the tracks (" + ++done + " of " + list.length + ")...");
            }
        };
        await Promise.all([worker(), worker(), worker()]);
        const r = await clubs.fillCampaigns({ code: REJECT_CLUB, base: REJECT_CAMPAIGN, tracks: got.filter(Boolean), progress: working });
        const bits = [r.added ? tracksText(r.added) + " added to " + r.club + " (" + r.saved.join(", ") + ")" : "Nothing new to add to " + r.club];
        if (r.dup) bits.push(tracksText(r.dup) + (r.dup === 1 ? " was" : " were") + " in the campaign already");
        if (r.big) bits.push(tracksText(r.big) + " too big for a campaign (1 MB at most)");
        if (r.full) bits.push(tracksText(r.full) + " left out: the club has 20 campaigns");
        if (failed) bits.push(tracksText(failed) + " couldn't be read");
        return bits.join(". ") + ".";
    }

    // ---- detail ----

    function section(text, side) {
        const h = el("div", "nmc-sec");
        h.append(el("span", null, text), el("span", null, side || ""));
        return h;
    }

    function button(text, cls, run) {
        const b = el("button", "button" + (cls ? " " + cls : ""), text);
        b.type = "button";
        b.disabled = ui.busy;
        b.addEventListener("click", () => {
            window.__nswsUIClick?.();
            run(b);
        });
        return b;
    }

    function segment(options, value, onPick) {
        const seg = el("div", "nmc-seg");
        for (const [key, text] of options) {
            const b = el("button", "button" + (value === key ? " on" : ""), text);
            b.type = "button";
            b.disabled = ui.busy;
            b.addEventListener("click", () => onPick(value === key ? null : key));
            seg.appendChild(b);
        }
        return seg;
    }

    function field(placeholder, value, onInput, onEnter, multiline) {
        const input = el(multiline ? "textarea" : "input");
        if (!multiline) input.type = "text";
        else input.rows = 2;
        input.placeholder = placeholder;
        input.maxLength = MAX_TEXT;
        input.spellcheck = true;
        input.value = value || "";
        input.disabled = ui.busy;
        input.addEventListener("input", () => onInput(input.value));
        for (const type of ["keydown", "keyup", "keypress"]) input.addEventListener(type, (e) => e.stopPropagation());
        if (onEnter) {
            input.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                    e.preventDefault();
                    onEnter();
                }
            });
        }
        return input;
    }

    function renderDetail() {
        const box = ui.detailBox;
        const typing = box.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) ? document.activeElement.dataset.k : null;
        const scroll = box.scrollTop;
        box.textContent = "";
        const s = ui.all?.find((x) => x.id === ui.pick);
        if (!s) {
            box.appendChild(el("div", "nmc-empty", ui.all?.length ? "Pick a track on the left. Up and down arrows move through the list." : ""));
            return;
        }
        const detail = ui.details.get(s.id);
        const d = draftOf(s, detail?.reviews ? detail : null);

        box.appendChild(el("h2", null, s.name || "Untitled track"));
        const meta = el("p", "nmc-meta", [s.author ? "by " + s.author : "", "sent by " + (s.nickname || "someone") + (s.userId12 ? " (" + s.userId12.slice(0, 8) + ")" : ""), stamp(s.created),
            MODES[s.mode] || "Normal", s.env != null && s.env !== "" ? "scenery " + s.env : "", sizeText(s.size)].filter(Boolean).join(" - "));
        box.appendChild(meta);
        const state = el("p", "nmc-meta");
        state.append(el("span", "st-" + s.status, statusText(s)));
        if ((s.rev || 1) > 1) state.append(document.createTextNode(" - version " + s.rev + ", sent " + when(s.updated)));
        if (ui.stale) {
            state.append(document.createTextNode(" - "));
            const again = el("a", null, "someone changed this, show it");
            again.href = "#";
            again.style.color = GOLD;
            again.addEventListener("click", (e) => {
                e.preventDefault();
                ui.stale = false;
                loadDetail(s.id, true);
            });
            state.append(again);
        }
        box.appendChild(state);
        if (s.note) {
            const quote = el("div", "nmc-quote");
            quote.append(el("b", null, "Note from " + (s.nickname || "the player")), document.createTextNode(s.note));
            box.appendChild(quote);
        }

        const acts = el("div", "nmc-acts");
        acts.appendChild(button("Play", "main", () => act("Getting the track...", async () => {
            if (!tracks()?.play) throw "Custom tracks haven't loaded yet. Try again in a moment.";
            const t = await trackOf(s);
            // Leaving the race comes back here, on this submission.
            ui.resume = true;
            close(true);
            let ok = false;
            try {
                ok = await tracks().play(t.code, { mode: t.mode, start: true, onExit: resume });
            } finally {
                if (!ok) resume();
            }
        })));
        acts.appendChild(button("Open in editor", null, () => act("Getting the track...", async () => {
            const editor = window.__nswsEditor;
            if (!editor?.open) throw "The track editor hasn't loaded yet. Try again in a moment.";
            const t = await trackOf(s);
            close();
            await editor.open({ id: null, code: t.code, kind: t.code.startsWith("PolyTrackBE") ? "be" : "stock", name: s.name || "", author: s.author || "", trackId: s.trackId || null, env: s.env ?? null, mode: t.mode, source: "import" });
        })));
        acts.appendChild(button("Copy code", null, () => act("Getting the code...", async () => {
            const t = await trackOf(s);
            const code = t.nsws || t.code;
            if (!(await copyText(code))) throw "Couldn't reach the clipboard. Try again with the page focused.";
            return (t.nsws ? "NSWS Track code copied, " + MODES[t.mode] + " mode included" : "Code copied") + " (" + sizeText(code.length) + "). Keep it inside the council: submitted tracks stay secret until their week.";
        })));
        acts.appendChild(button("Copy PolyTrack code", null, () => act("Getting the code...", async () => {
            const t = await trackOf(s);
            if (!(await copyText(t.code))) throw "Couldn't reach the clipboard. Try again with the page focused.";
            return (t.code.startsWith("PolyTrackBE") ? "Better Editor code copied; only the Better Editor and NSWS read it" : "PolyTrack code copied") + " (" + sizeText(t.code.length) + ")." + (t.mode !== "normal" ? " It plays in " + MODES[t.mode] + ", which a plain code doesn't keep." : "");
        })));
        acts.appendChild(button("Save to My Tracks", null, () => act("Saving...", async () => {
            if (!tracks()?.add) throw "Custom tracks haven't loaded yet. Try again in a moment.";
            const t = await trackOf(s);
            const saved = await tracks().add(t.code, { mode: t.mode, source: "import" });
            return "Saved \"" + (saved?.name || s.name || "the track") + "\" to My Tracks.";
        })));
        box.appendChild(acts);

        const claim = el("div", "nmc-acts");
        const held = s.claim;
        const claimCall = (on, take, done) => act("Saving...", async () => {
            keep(s.id, await post("submission/" + s.id + "/claim", { on, take }));
            return done;
        });
        if (!held) {
            claim.appendChild(button("I'm testing this one", null, () => claimCall(true, false, "The others now see that you're testing " + (s.name || "it") + ".")));
            claim.appendChild(el("span", "nmc-info", "Tells the council you've got it, so two members don't test the same track at once."));
        } else if (held.me) {
            claim.appendChild(button("Stop testing", null, () => claimCall(false, false, "You let go of " + (s.name || "it") + ".")));
            claim.appendChild(el("span", "nmc-info", "You've been testing this since " + when(held.at) + "."));
        } else {
            const key = "take:" + s.id;
            claim.appendChild(button(ui.arm === key ? "Press again to take over" : "Take over", ui.arm === key ? "armed" : null, () => arm(key) && claimCall(true, true, "You took over testing from " + held.name + ".")));
            if (ui.me?.owner) claim.appendChild(button("Clear", null, () => claimCall(false, false, "Cleared " + held.name + "'s claim.")));
            claim.appendChild(el("span", "nmc-info", held.name + " has been testing this since " + when(held.at) + "."));
        }
        box.appendChild(claim);

        if (!detail) {
            box.appendChild(el("div", "nmc-empty", "Loading reviews and messages..."));
            return;
        }
        if (detail.error) {
            box.appendChild(el("div", "nmc-empty", detail.error));
            return;
        }

        // Reviews.
        const waiting = ui.members.filter((m) => !detail.reviews.some((r) => r.nickname === m));
        box.appendChild(section("Reviews", detail.reviews.length ? s.yes + " yes, " + s.maybe + " maybe, " + s.no + " no" + (s.score != null ? " - marks " + s.score.toFixed(1) + " of 5" : "") : "none yet"));
        for (const r of detail.reviews) {
            const item = el("div", "nmc-rev");
            const top = el("div", "top");
            const who = el("span", null, (r.me ? "You" : r.nickname) + ": ");
            who.appendChild(el("span", "nmc-" + r.verdict, r.verdict === "yes" ? "Yes" : r.verdict === "no" ? "No" : "Maybe"));
            top.append(who, el("span", "nmc-dim", [r.driven ? "drove it" : "hasn't driven it", (r.rev || 1) < (s.rev || 1) ? "for version " + r.rev : "", when(r.at)].filter(Boolean).join(" - ")));
            item.appendChild(top);
            const marks = SCORES.filter(([key]) => r.scores?.[key]).map(([key, text]) => text + " " + r.scores[key]);
            if (marks.length) item.appendChild(el("div", "marks", marks.join(" - ")));
            if (r.note) item.appendChild(el("div", "text", r.note));
            box.appendChild(item);
        }
        if (waiting.length && detail.reviews.length) box.appendChild(el("p", "nmc-info", "Not reviewed yet by: " + waiting.join(", ") + "."));

        const rv = d.review;
        const verdictRow = el("div", "nmc-line");
        verdictRow.append(el("span", "lab", "Your verdict"), segment(VERDICTS, rv.verdict, (v) => {
            rv.verdict = v;
            renderDetail();
        }));
        box.appendChild(verdictRow);
        for (const [key, text, help] of SCORES) {
            const line = el("div", "nmc-line");
            const lab = el("span", "lab", text);
            lab.appendChild(el("small", null, help));
            line.append(lab, segment([1, 2, 3, 4, 5].map((n) => [n, String(n)]), rv.scores[key] ?? null, (v) => {
                if (v == null) delete rv.scores[key];
                else rv.scores[key] = v;
                renderDetail();
            }));
            box.appendChild(line);
        }
        const drove = el("label", "nmc-line");
        const check = el("input");
        check.type = "checkbox";
        check.checked = rv.driven;
        check.disabled = ui.busy;
        check.addEventListener("change", () => (rv.driven = check.checked));
        drove.append(el("span", "lab", "I drove it"), check);
        box.appendChild(drove);
        const saveReview = () => {
            if (!rv.verdict) {
                working("Pick Yes, Maybe or No first.");
                return;
            }
            act("Saving your review...", async () => {
                keep(s.id, await post("submission/" + s.id + "/review", { verdict: rv.verdict, scores: rv.scores, note: rv.note.trim().slice(0, MAX_TEXT), driven: rv.driven }));
                return "Your review of " + (s.name || "the track") + " is saved. The council sees it; the player doesn't.";
            });
        };
        const revIn = el("div", "nmc-in");
        const revNote = field("What you think of it (only the council sees this)", rv.note, (v) => (rv.note = v), null, true);
        revNote.dataset.k = "review";
        revIn.append(revNote, button(s.mine ? "Update review" : "Save review", "main", saveReview));
        box.appendChild(revIn);
        if (s.mine) {
            const undo = el("div", "nmc-acts");
            const key = "unreview:" + s.id;
            undo.appendChild(button(ui.arm === key ? "Press again to remove your review" : "Remove my review", ui.arm === key ? "armed" : null, () => arm(key) && act("Removing...", async () => {
                keep(s.id, await post("submission/" + s.id + "/review", { verdict: null }));
                d.review = null;
                return "Your review was removed.";
            })));
            box.appendChild(undo);
        }

        // The council's own talk and what was done.
        box.appendChild(section("Council talk", "only the council sees this"));
        if (detail.notes.length) {
            const talk = el("div", "nmc-talk");
            for (const n of detail.notes) {
                if (n.kind === "log") {
                    talk.appendChild(el("div", "log", (n.me ? "You" : n.nickname) + " " + n.text + " - " + stamp(n.at)));
                    continue;
                }
                const line = el("div", n.me ? "me" : null);
                line.append(el("b", null, (n.me ? "You" : n.nickname) + " - " + stamp(n.at)), document.createTextNode(n.text));
                talk.appendChild(line);
            }
            box.appendChild(talk);
            requestAnimationFrame(() => (talk.scrollTop = talk.scrollHeight));
        }
        const postNote = () => {
            const text = d.talk.trim().slice(0, MAX_TEXT);
            if (!text) return;
            act("Posting...", async () => {
                keep(s.id, await post("submission/" + s.id + "/note", { text }));
                d.talk = "";
                return "";
            });
        };
        const talkIn = el("div", "nmc-in");
        const talkInput = field("Say something to the council about this track", d.talk, (v) => (d.talk = v), postNote);
        talkInput.dataset.k = "talk";
        talkIn.append(talkInput, button("Post", null, postNote));
        box.appendChild(talkIn);

        // Messages with the player.
        box.appendChild(section("Messages with " + (s.nickname || "the player"), "they see \"Mapping Council\", not your name"));
        if (detail.messages.length) {
            const talk = el("div", "nmc-talk");
            for (const m of detail.messages) {
                const ours = m.who === "owner";
                const line = el("div", ours ? "me" : "them");
                line.append(el("b", null, (ours ? m.by || "Council" : s.nickname || "Player") + " - " + stamp(m.at) + (ours ? (m.seen ? " - seen" : " - not seen yet") : "")), document.createTextNode(m.text));
                talk.appendChild(line);
            }
            box.appendChild(talk);
            requestAnimationFrame(() => (talk.scrollTop = talk.scrollHeight));
        } else if (s.ownerNote) {
            const quote = el("div", "nmc-quote");
            quote.append(el("b", null, "Note they see under My submissions"), document.createTextNode(s.ownerNote));
            box.appendChild(quote);
        }
        const sendNow = () => {
            const text = d.msg.trim().slice(0, MAX_TEXT);
            if (!text) {
                box.querySelector('[data-k="msg"]')?.focus();
                return;
            }
            act("Sending...", async () => {
                keep(s.id, await post("submission/" + s.id + "/message", { text }));
                d.msg = "";
                return "Sent. " + (s.nickname || "The player") + " sees it the next time they open the site, and can reply.";
            });
        };
        const msgIn = el("div", "nmc-in");
        const msgInput = field(detail.messages.length ? "Write back to " + (s.nickname || "the player") : "Message or note for the player", d.msg, (v) => (d.msg = v), null, true);
        msgInput.dataset.k = "msg";
        const send = button("Send", null, sendNow);
        send.title = "Sends this to the player now. It pops up the next time they open the site, and they can reply.";
        msgIn.append(msgInput, send);
        box.appendChild(msgIn);
        box.appendChild(el("p", "nmc-info", "Send pops it up for the player. Left in the box, it goes along quietly as the note on the decision you make below; Ask for changes always sends it."));

        // Decision.
        box.appendChild(section("Decision", detail.reviews.length < QUORUM ? "only " + detail.reviews.length + " of " + QUORUM + " reviews so far" : ""));
        box.appendChild(planBox(s, d, detail));

        if (ui.me?.owner) {
            const danger = el("div", "nmc-acts");
            const key = "del:" + s.id;
            danger.appendChild(button(ui.arm === key ? "Press again to delete for good" : "Delete", ui.arm === key ? "armed del" : null, () => arm(key) && act("Deleting...", async () => {
                const before = rows() || [];
                const at = before.findIndex((x) => x.id === s.id);
                await post("submission/" + s.id + "/delete", {});
                ui.all = (ui.all || []).filter((x) => x.id !== s.id);
                ui.details.delete(s.id);
                const next = pickAfter(before, at);
                return "Deleted " + (s.name || "the submission") + "." + (next ? " Next up: " + (next.name || "Untitled") + "." : "");
            })));
            danger.appendChild(el("span", "nmc-info", "Only the owner can delete a submission, with its reviews and messages."));
            box.appendChild(danger);
        }
        box.scrollTop = scroll;
        if (typing) {
            const again = box.querySelector('[data-k="' + typing + '"]');
            if (again) {
                again.focus();
                // A number box has no selection to set.
                try {
                    again.setSelectionRange(again.value.length, again.value.length);
                } catch {}
            }
        }
    }

    // Week number, then a map number picked from the week's lineup (taken ones show their track).
    function planBox(s, d, detail) {
        const wrap = el("div");
        const weekRow = el("div", "nmc-in");
        weekRow.style.alignItems = "center";
        const weekInput = el("input", "small");
        weekInput.type = "number";
        weekInput.min = "1";
        weekInput.step = "1";
        weekInput.inputMode = "numeric";
        weekInput.value = d.week;
        weekInput.disabled = ui.busy;
        weekInput.dataset.k = "week";
        for (const type of ["keydown", "keyup", "keypress"]) weekInput.addEventListener(type, (e) => e.stopPropagation());
        const info = el("span", "nmc-info");
        weekRow.append(el("span", "nmc-info", "Week"), weekInput, info);
        const dyn = el("div");
        wrap.append(weekRow, dyn);
        const few = detail.reviews.length < QUORUM;

        const draw = () => {
            dyn.textContent = "";
            const week = parseInt(d.week, 10);
            const okWeek = week > 0 && week < 10000;
            const line = okWeek ? lineup(week, s.id) : [];
            const maps = el("div", "nmc-seg nmc-maps");
            const top = Math.max(PLAN_MAPS, d.slot || 0, ...line.map((x) => x.slot || 0));
            for (let n = 1; n <= top; n++) {
                const here = line.filter((x) => x.slot === n);
                const b = el("button", "button" + (d.slot === n ? " on" : "") + (here.length ? " taken" : ""), "Map " + n + (here.length ? ": " + (here[0].name || "Untitled") + (here.length > 1 ? " +" + (here.length - 1) : "") : ""));
                b.type = "button";
                b.title = here.length ? "Map " + n + " of week " + week + ": " + here.map((x) => x.name || "Untitled").join(", ") : "Map " + n + " is free";
                b.disabled = ui.busy || !okWeek;
                b.addEventListener("click", () => {
                    d.slot = d.slot === n ? null : n;
                    ui.arm = null;
                    draw();
                });
                maps.appendChild(b);
            }
            const none = el("button", "button" + (d.slot == null ? " on" : ""), "No number");
            none.type = "button";
            none.disabled = ui.busy || !okWeek;
            none.addEventListener("click", () => {
                d.slot = null;
                ui.arm = null;
                draw();
            });
            maps.appendChild(none);
            dyn.appendChild(maps);
            const loose = line.filter((x) => !x.slot);
            info.textContent = !okWeek ? "" : (line.length ? "Week " + week + " has " + tracksText(line.length) + " planned" : "Nothing planned for week " + week + " yet") + (loose.length ? "; without a map number: " + loose.map((x) => x.name || "Untitled").join(", ") : "") + ".";

            const row = el("div", "nmc-acts");
            const slot = d.slot ?? null;
            const clash = okWeek && slot ? line.filter((x) => x.slot === slot) : [];
            const planKey = "plan:" + s.id + ":" + week + ":" + slot;
            const planArmed = ui.arm === planKey;
            const why = clash.length ? "map " + slot + " has " + (clash[0].name || "a track") : few ? "only " + detail.reviews.length + (detail.reviews.length === 1 ? " review" : " reviews") : "";
            const plan = el("button", "button main" + (planArmed ? " armed" : ""), !okWeek ? "Plan for week..." : planArmed ? "Press again: " + why : "Plan for week " + week + (slot ? ", map " + slot : ""));
            plan.type = "button";
            plan.disabled = ui.busy;
            plan.addEventListener("click", () => {
                if (!okWeek) {
                    working("Type the week number first.");
                    weekInput.focus();
                    return;
                }
                if (why && ui.arm !== planKey) {
                    ui.arm = planKey;
                    draw();
                    return;
                }
                ui.arm = null;
                act("Saving...", () => setStatus(s, "planned", { week, slot }));
            });
            row.appendChild(plan);
            const other = (status, text, needsText, quorum) => {
                if (s.status === status) return;
                const key = status + ":" + s.id;
                const b = el("button", "button" + (ui.arm === key ? " armed" : ""), ui.arm === key ? "Press again: only " + detail.reviews.length + (detail.reviews.length === 1 ? " review" : " reviews") : text);
                b.type = "button";
                b.disabled = ui.busy;
                b.addEventListener("click", () => {
                    if (needsText && !d.msg.trim()) {
                        working("Write what the player should change in the message box first.");
                        wrap.parentNode?.querySelector('[data-k="msg"]')?.focus();
                        return;
                    }
                    if (quorum && few && ui.arm !== key) {
                        ui.arm = key;
                        draw();
                        return;
                    }
                    ui.arm = null;
                    act("Saving...", () => setStatus(s, status));
                });
                row.appendChild(b);
            };
            other("shortlist", "Shortlist");
            other("changes", "Ask for changes", true);
            other("rejected", "Reject", false, true);
            other("new", "Move back to New");
            dyn.appendChild(row);
        };

        weekInput.addEventListener("input", () => {
            d.week = weekInput.value;
            const w = parseInt(d.week, 10);
            // Another week starts on its first free map.
            if (w > 0 && w < 10000) d.slot = s.status === "planned" && s.week === w ? s.slot ?? null : freeSlot(w, s.id);
            ui.arm = null;
            draw();
        });
        draw();
        return wrap;
    }

    // ---- window ----

    function render() {
        if (!ui.overlay) return;
        renderHead();
        renderList();
        renderDetail();
    }

    function onKey(e) {
        if (!ui.overlay) return;
        const t = e.target;
        const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (typing) t.blur();
            else close();
            return;
        }
        if (typing || ui.busy || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return;
        const shown = rows();
        if (!shown?.length) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const at = shown.findIndex((s) => s.id === ui.pick);
        const to = at < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
        if (shown[to].id !== ui.pick) pick(shown[to].id);
    }

    // One row read per beat; the list is only asked for again when something changed.
    async function pulse() {
        if (!ui.overlay || ui.busy || document.visibilityState !== "visible" || ui.stamp == null) return;
        let now;
        try {
            now = (await post("pulse", {}))?.stamp;
        } catch {
            return;
        }
        if (now == null || now === ui.stamp || !ui.overlay || ui.busy) return;
        const shown = ui.pick;
        const typing = ui.detailBox.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
        const before = shown ? JSON.stringify(ui.all?.find((s) => s.id === shown) ?? null) : null;
        await loadList();
        if (!shown || ui.pick !== shown || before === JSON.stringify(ui.all?.find((s) => s.id === shown) ?? null)) return;
        if (typing) {
            ui.stale = true;
            return;
        }
        loadDetail(shown, true);
    }

    function ensureStyle() {
        if (document.getElementById("nmc-style")) return;
        const style = el("style");
        style.id = "nmc-style";
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    function open() {
        if (ui.overlay) return;
        ensureStyle();
        const overlay = el("div");
        overlay.id = "nmc-overlay";
        const panel = el("div", "nmc-panel");
        const head = el("div", "nmc-head");
        head.appendChild(el("h1", null, "Mapping Council"));
        ui.whoBox = el("span", "nmc-who");
        const refresh = el("button", "button", "Refresh");
        refresh.addEventListener("click", () => {
            if (ui.busy) return;
            ui.note = "";
            ui.details.clear();
            ui.stale = false;
            loadList().then(() => ui.pick && loadDetail(ui.pick, true));
        });
        const shut = el("button", "button nmc-close", "Close");
        shut.addEventListener("click", () => close());
        head.append(ui.whoBox, refresh, shut);
        const bar = el("div", "nmc-bar");
        ui.filterBox = el("div", "nmc-seg");
        ui.toolsBox = el("div");
        ui.toolsBox.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-left:auto;";
        bar.append(ui.filterBox, ui.toolsBox);
        ui.noteBox = el("div", "nmc-note");
        ui.noteBox.setAttribute("role", "status");
        const main = el("div", "nmc-main");
        ui.listBox = el("div", "nmc-list");
        ui.detailBox = el("div", "nmc-detail");
        main.append(ui.listBox, ui.detailBox);
        panel.append(head, bar, ui.noteBox, main);
        overlay.appendChild(panel);
        overlay.addEventListener("pointerdown", (e) => {
            if (e.target === overlay) close();
        });
        document.body.appendChild(overlay);
        ui.overlay = overlay;
        window.addEventListener("keydown", onKey, true);
        ui.pulse = setInterval(pulse, PULSE_MS);
        render();
        loadList().then(() => {
            const s = ui.pick && ui.all?.find((x) => x.id === ui.pick);
            if (s) {
                trackOf(s).catch(() => {});
                loadDetail(s.id, true);
            }
        });
    }

    function close(keepResume) {
        if (!ui.overlay) return;
        if (!keepResume) ui.resume = null;
        clearInterval(ui.pulse);
        clearTimeout(ui.armTimer);
        window.removeEventListener("keydown", onKey, true);
        ui.overlay.remove();
        ui.overlay = null;
        ui.busy = false;
        ui.arm = null;
    }

    function resume() {
        if (!ui.resume || ui.overlay) return;
        ui.resume = null;
        ui.note = "";
        open();
    }

    window.__nswsCouncilBoard = { open, close };
})();

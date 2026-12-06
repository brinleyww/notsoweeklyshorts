// Track records panel, after the Trackmania records plugin: your PB, rank, top %, and the medal times,
// on the left during solo races. Stacks under the grinding stats panel when that one is on the left too.
(function () {
    const TICK_MS = 500;
    const STALE_MS = 60000;
    const MEDALS = [
        { id: "author", label: "Author", color: "#8fe3ff" },
        { id: "gold", label: "Gold", color: "#ffd54a" },
        { id: "silver", label: "Silver", color: "#d9d9e3" },
        { id: "bronze", label: "Bronze", color: "#d08a4a" },
    ];

    const CSS = `
#nsws-rec-hud{position:fixed;left:14px;top:19vh;z-index:5;--k:1;--screen:1;display:grid;grid-template-columns:auto auto;column-gap:1.1em;width:max-content;min-width:11em;padding:.45em 1.35em .45em .8em;background:rgba(33,43,88,.82);color:#fff;font-family:ForcedSquare,Arial,sans-serif;font-size:calc(17px * var(--k) * var(--screen));font-style:italic;line-height:1.35;pointer-events:none;clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);font-variant-numeric:tabular-nums;}
#nsws-rec-hud:not(.show){display:none;}
#nsws-rec-hud>span{white-space:nowrap;text-align:right;}
#nsws-rec-hud>.k{text-align:left;color:#b3c1ff;}
#nsws-rec-hud>.top{grid-column:1/-1;text-align:left;font-size:.84em;color:rgba(255,255,255,.8);}
#nsws-rec-hud>.rule{grid-column:1/-1;height:1px;margin:.2em 0;background:rgba(255,255,255,.3);}
#nsws-rec-hud>.m{text-align:left;opacity:.55;}
#nsws-rec-hud>.m::before{content:"";display:inline-block;width:1em;height:1em;margin-right:.35em;background:var(--mi) center/contain no-repeat;vertical-align:-.16em;}
#nsws-rec-hud>.m.got{opacity:1;color:var(--m);}
#nsws-rec-hud>.mt{opacity:.55;}
#nsws-rec-hud>.mt.got{opacity:1;}
@media (max-width:700px),(max-height:480px){#nsws-rec-hud{--screen:.68;}}
`;

    let hud = null;
    let run = null;
    const cache = new Map();

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function runTime(seconds, digits = 3) {
        const frames = Math.round(seconds * 1000);
        const m = Math.floor(frames / 60000);
        const s = (frames % 60000) / 1000;
        return m ? m + ":" + s.toFixed(digits).padStart(digits + 3, "0") : s.toFixed(digits);
    }

    function enabled() {
        return window.__nswsSettingBoolean?.("RecordsPanel") !== false;
    }

    function visible() {
        return !!run && enabled() && !window.__nswsCupApp?.inCup?.() && !window.__nswsWatching?.()
            && !!document.querySelector(".game-ui:not(.hidden)") && !document.querySelector(".preview-toolbar-ui");
    }

    function localBest(track) {
        const frames = window.__nswsPersonalBest?.(track);
        return frames == null ? null : frames / 1000;
    }

    function load(track, force) {
        const old = cache.get(track);
        if (old && !force && Date.now() - old.at < STALE_MS) return;
        const data = { at: Date.now(), total: old?.total ?? null, position: old?.position ?? null, boardPb: old?.boardPb ?? null, medals: old?.medals };
        cache.set(track, data);
        const board = window.__nswsTrackBoard?.page?.(track, 0, 1);
        board?.then((b) => {
            data.total = b.total;
            data.position = b.userEntry?.position ?? null;
            data.boardPb = b.userEntry?.time?.time ?? null;
            paint();
        }, () => {});
        if (data.medals === undefined) {
            data.medals = null;
            (window.__nswsMedalTimes?.(track) ?? Promise.resolve(null)).then((m) => {
                data.medals = m;
                paint();
            });
        }
    }

    function newCar(track, name, solo) {
        if (!solo || window.__nswsCupApp?.inCup?.()) {
            run = null;
            paint();
            return;
        }
        run = { track, name: typeof name === "string" && name ? name : "Track" };
        if (enabled()) load(track, false);
        paint();
    }

    function place() {
        if (window.__nswsHud) return window.__nswsHud.stack();
        const grind = document.getElementById("nsws-grind-hud");
        let top = null;
        if (grind?.classList.contains("show") && grind.dataset.position !== "right") {
            const r = grind.getBoundingClientRect();
            if (r.height) top = r.bottom + 8;
        }
        const want = top == null ? "" : top + "px";
        if (hud.style.top !== want) hud.style.top = want;
    }

    function paint() {
        if (!hud) {
            if (!run) return;
            const style = el("style");
            style.textContent = CSS;
            document.head.appendChild(style);
            hud = el("div");
            hud.id = "nsws-rec-hud";
            document.body.appendChild(hud);
        }
        const show = visible();
        hud.classList.toggle("show", show);
        if (!show) return;
        place();
        const data = cache.get(run.track) ?? {};
        const pbs = [localBest(run.track), data.boardPb].filter((t) => t != null);
        const pb = pbs.length ? Math.min(...pbs) : null;
        const rows = [];
        rows.push(["k", "PB"], ["", pb == null ? "-" : runTime(pb)]);
        rows.push(["k", "Rank"], ["", data.position ? data.position.toLocaleString() + (data.total ? " / " + data.total.toLocaleString() : "") : data.total ? "- / " + data.total.toLocaleString() : "-"]);
        if (data.position && data.total) {
            const pct = (data.position / data.total) * 100;
            rows.push(["top", "Top " + (pct < 10 ? pct.toFixed(1) : Math.ceil(pct)) + "%"]);
        }
        if (data.medals) {
            rows.push(["rule", ""]);
            for (const m of MEDALS) {
                const t = data.medals[m.id];
                const got = pb != null && pb <= t + (m.id === "author" ? 0.001 : 0);
                rows.push(["m" + (got ? " got" : ""), m.label, m.color, m.id], ["mt" + (got ? " got" : ""), runTime(t, data.medals.hundredths && m.id !== "author" ? 2 : 3)]);
            }
        }
        const key = JSON.stringify(rows);
        if (hud.dataset.key === key) return;
        hud.dataset.key = key;
        hud.replaceChildren(...rows.map(([cls, text, color, medal]) => {
            const e = el("span", cls || null, text);
            if (color) e.style.setProperty("--m", color);
            if (medal) e.style.setProperty("--mi", 'url("images/medals/' + medal + '_small.svg")');
            return e;
        }));
    }

    window.addEventListener("nsws-new-pb", (e) => {
        const d = e.detail;
        if (!d?.track) return;
        paint();
        Promise.resolve(d.upload).catch(() => null).then(() => {
            if (run?.track === d.track) load(d.track, true);
            else cache.delete(d.track);
        });
    });

    setInterval(paint, TICK_MS);
    window.__nswsRecordsPanel = { newCar };
})();

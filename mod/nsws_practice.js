// Practice: a Practice button in a solo race's toolbar starts the same track as a practice race (category "practice":
// nothing saved or uploaded). There, K marks the car's spot and J drops the car back on it at the typed speed.
(function () {
    const TICK_MS = 250;
    const MAX_KMH = 1000;

    const CSS = `
#nsws-prac{position:fixed;left:14px;top:19vh;z-index:6;display:flex;flex-direction:column;gap:.35em;width:13em;padding:.55em 1.4em .65em .85em;background:rgba(33,43,88,.86);color:#fff;font-family:ForcedSquare,Arial,sans-serif;font-size:calc(17px * var(--screen,1));font-style:italic;clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);}
#nsws-prac:not(.show){display:none;}
#nsws-prac h3{margin:0;font-size:1.1em;font-weight:normal;}
#nsws-prac .sub{font-size:.78em;color:rgba(255,255,255,.7);margin-top:-.25em;}
#nsws-prac .row{display:flex;align-items:center;gap:.45em;}
#nsws-prac .row>span{flex:1;color:#b3c1ff;}
#nsws-prac .spot.set{color:#8fe38f;}
#nsws-prac input{width:4.2em;padding:.15em .3em;border:0;background:rgba(0,0,0,.35);color:#fff;font:inherit;font-style:normal;text-align:right;}
#nsws-prac button{display:flex;align-items:center;gap:.5em;padding:.3em .55em;border:0;background:rgba(255,255,255,.14);color:#fff;font:inherit;cursor:pointer;text-align:left;}
#nsws-prac button:hover{background:rgba(255,255,255,.26);}
#nsws-prac kbd{display:inline-block;min-width:1.2em;padding:0 .25em;background:rgba(0,0,0,.4);font-family:inherit;font-style:normal;text-align:center;}
#nsws-prac .msg{font-size:.8em;color:#ffd54a;min-height:1em;}
@media (max-width:700px),(max-height:480px){#nsws-prac{--screen:.72;}}
`;

    // The track a Practice button started, so a tutorial lesson (also a practice race) gets no panel.
    let started = null;
    // The latest solo race: what the Practice button starts.
    let solo = null;
    // The practice race's car and track.
    let live = null;
    // Marked spots by track id: the car body's pose and the speed it had.
    const spots = new Map();
    let panel = null, spotText = null, speedInput = null, msg = null, msgTimer = 0;

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function keyButton(key, text, onClick) {
        const b = el("button");
        b.append(el("kbd", null, key), text);
        b.addEventListener("click", (e) => {
            e.currentTarget.blur();
            window.__nswsUIClick?.();
            onClick();
        });
        return b;
    }

    function say(text) {
        if (!msg) return;
        msg.textContent = text;
        clearTimeout(msgTimer);
        msgTimer = setTimeout(() => { msg.textContent = ""; }, 2500);
    }

    function build() {
        if (panel) return;
        const style = el("style");
        style.textContent = CSS;
        document.head.append(style);
        panel = el("div");
        panel.id = "nsws-prac";
        const spotRow = el("div", "row");
        spotText = el("b", "spot");
        spotRow.append(el("span", null, "Spot"), spotText);
        const speedRow = el("div", "row");
        speedInput = el("input");
        speedInput.type = "number";
        speedInput.min = "0";
        speedInput.max = String(MAX_KMH);
        speedInput.step = "1";
        speedInput.value = "0";
        // Keys typed here are the box's, not the car's.
        for (const type of ["keydown", "keyup", "keypress"])
            speedInput.addEventListener(type, (e) => {
                if (e.key === "Escape") return;
                e.stopPropagation();
                if (type === "keydown" && e.key === "Enter") speedInput.blur();
            });
        speedRow.append(el("span", null, "Speed"), speedInput, el("small", null, "km/h"));
        msg = el("div", "msg");
        panel.append(el("h3", null, "Practice"), el("div", "sub", "Times aren't saved"), spotRow,
            keyButton("K", "Mark this spot", mark), speedRow, keyButton("J", "Drop in", drop), msg);
        document.body.append(panel);
    }

    function speedKmh() {
        const v = Math.round(Number(speedInput?.value));
        return Number.isFinite(v) ? Math.max(0, Math.min(MAX_KMH, v)) : 0;
    }

    function mark() {
        const r = live;
        if (!r) return;
        if (!r.car.hasStarted()) return say("Start driving first");
        const kmh = Math.round(Math.abs(r.car.getSpeedKmh()));
        r.car.nswsPractice("save").then((pose) => {
            if (live !== r || !pose) return;
            spots.set(r.track, { pose, kmh });
            speedInput.value = String(Math.min(MAX_KMH, kmh));
            say("Spot marked");
            paint(true);
        });
    }

    function drop() {
        const r = live;
        if (!r) return;
        const spot = spots.get(r.track);
        if (!spot) return say("Mark a spot first");
        if (!r.car.hasStarted()) return say("Start driving first");
        if (r.car.hasFinished()) return say("Restart first");
        r.car.nswsPractice("drop", spot.pose, speedKmh());
    }

    function typing(e) {
        const t = e.target;
        return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    }

    window.addEventListener("keydown", (e) => {
        if (!live || !panel?.classList.contains("show") || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
        if (e.code === "KeyK") mark();
        else if (e.code === "KeyJ") drop();
    });

    function inRace() {
        return !!document.querySelector(".game-ui:not(.hidden)") && !document.querySelector(".preview-toolbar-ui")
            && !window.__nswsWatching?.() && !window.__nswsCupApp?.inCup?.();
    }

    function startPractice() {
        const s = solo;
        if (!s) return;
        started = s.track;
        window.__nswsTutorial?.notLesson?.();
        if (!window.__nswsPractice?.(s.meta, s.data, null, [])) started = null;
    }

    function toolbarButton() {
        const bar = document.querySelector(".game-toolbar-ui .button-container");
        if (!bar || bar.querySelector(".nsws-practice-button")) return;
        const b = el("button", "button nsws-practice-button");
        b.innerHTML = '<img class="button-icon" src="images/checkpoint.svg"> ';
        b.append("Practice");
        b.title = "Drive this track in practice: mark a spot, then drop in there at any speed. Times aren't saved.";
        b.addEventListener("click", () => {
            window.__nswsUIClick?.();
            startPractice();
        });
        bar.append(b);
    }

    function paint(force) {
        if (solo && !live && inRace()) toolbarButton();
        if (!live) {
            panel?.classList.remove("show");
            return;
        }
        build();
        const show = inRace();
        panel.classList.toggle("show", show);
        if (!show && !force) return;
        const spot = spots.get(live.track);
        spotText.textContent = spot ? "Marked" : "Not marked";
        spotText.classList.toggle("set", !!spot);
    }

    function newCar(car, meta, data, practice, isSolo) {
        let track = null;
        try { track = data?.getId?.() ?? null; } catch (e) {}
        if (practice && track != null && track === started) {
            const again = live?.track === track;
            live = { car, track };
            solo = null;
            build();
            if (!again) speedInput.value = String(spots.get(track)?.kmh ?? 0);
        } else {
            live = null;
            started = null;
            solo = isSolo && !practice && track != null && data?.hasStartingPoint?.() ? { meta, data, track } : null;
        }
        paint(true);
    }

    setInterval(paint, TICK_MS);
    window.__nswsPracticeMode = { newCar };
})();

// Practice: a Practice button in a solo race's toolbar starts the same track as a practice race (category "practice":
// nothing saved or uploaded). There, K places a savestate where the car is, J drops the car back on the selected one at
// its speed, race time and checkpoints, with the camera it had, after a short wait that the clock doesn't count. U deletes
// it. Savestates show as green diamonds on the track.
(function () {
    const TICK_MS = 250;
    const MAX_SAVES = 50;
    const MARK_HEIGHT = 2.2;
    const FADE_FROM = 6, FADE_OVER = 14;
    // The wait after a drop, in physics frames (milliseconds of race time).
    const HOLD_MS = 1000;

    const CSS = `
#nsws-prac{position:fixed;left:14px;top:19vh;z-index:6;display:flex;flex-direction:column;gap:.35em;width:13em;padding:.55em 1.4em .65em .85em;background:rgba(33,43,88,.86);color:#fff;font-family:ForcedSquare,Arial,sans-serif;font-size:calc(17px * var(--screen,1));font-style:italic;clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);}
#nsws-prac:not(.show){display:none;}
#nsws-prac h3{margin:0;font-size:1.1em;font-weight:normal;}
#nsws-prac .sub{font-size:.78em;color:rgba(255,255,255,.7);margin-top:-.25em;}
#nsws-prac .row{display:flex;align-items:center;gap:.45em;}
#nsws-prac .row>span{flex:1;color:#b3c1ff;}
#nsws-prac button{display:flex;align-items:center;gap:.5em;padding:.3em .55em;border:0;background:rgba(255,255,255,.14);color:#fff;font:inherit;cursor:pointer;text-align:left;}
#nsws-prac button:hover{background:rgba(255,255,255,.26);}
#nsws-prac kbd{display:inline-block;min-width:1.2em;padding:0 .25em;background:rgba(0,0,0,.4);font-family:inherit;font-style:normal;text-align:center;}
#nsws-prac .list{display:flex;flex-direction:column;gap:2px;max-height:9.5em;overflow-y:auto;}
#nsws-prac .list:empty::before{content:"No savestates yet";font-size:.8em;color:rgba(255,255,255,.55);}
#nsws-prac .save{display:flex;align-items:center;gap:.5em;padding:.12em .45em;background:rgba(0,0,0,.22);font-size:.88em;cursor:pointer;}
#nsws-prac .save:hover{background:rgba(255,255,255,.12);}
#nsws-prac .save.sel{background:rgba(72,214,110,.35);}
#nsws-prac .save::before{content:"";width:.5em;height:.5em;background:#48d66e;transform:rotate(45deg);opacity:.55;}
#nsws-prac .save.sel::before{opacity:1;}
#nsws-prac .save>b{min-width:1.2em;font-weight:normal;color:#b3c1ff;}
#nsws-prac .save>.t{flex:1;font-variant-numeric:tabular-nums;}
#nsws-prac .save>i{color:rgba(255,255,255,.7);}
#nsws-prac .msg{font-size:.8em;color:#ffd54a;min-height:1em;}
#nsws-prac-ready{position:fixed;left:50%;top:30%;transform:translateX(-50%);z-index:6;padding:.35em 1.4em .45em;background:rgba(33,43,88,.86);color:#fff;font-family:ForcedSquare,Arial,sans-serif;font-size:calc(26px * var(--ui-scale-factor,1));font-style:italic;pointer-events:none;text-align:center;}
#nsws-prac-ready:not(.show){display:none;}
.time-announcer-ui>.nsws-share-row.nsws-prac-again{display:flex;justify-content:center;margin-top:18px;opacity:0;transition:opacity .4s ease-in-out;pointer-events:none;}
.time-announcer-ui>.nsws-share-row.nsws-prac-again.show{opacity:1;}
.time-announcer-ui>.nsws-share-row.nsws-prac-again.show>.button{pointer-events:auto;}
.time-announcer-ui>.nsws-share-row.nsws-prac-again>.button{margin:0;padding:6px 22px;font-size:26px;}
.nsws-prac-again>.button>img{width:22px;height:22px;margin-right:4px;vertical-align:-3px;pointer-events:none;}
#nsws-prac-ready>i{display:block;height:4px;margin-top:.3em;background:#48d66e;transform-origin:left;}
#nsws-prac-ready.show>i{animation:nsws-prac-ready var(--hold) linear forwards;}
@keyframes nsws-prac-ready{to{transform:scaleX(0);}}
@media (max-width:700px),(max-height:480px){#nsws-prac{--screen:.72;}}
`;

    // The track a Practice button started, so a tutorial lesson (also a practice race) gets no panel.
    let started = null;
    // The latest solo race: what the Practice button starts.
    let solo = null;
    // The practice race's car and track.
    let live = null;
    // Savestates by track id: { list: [{ pose, kmh, cam }], sel }. pose is the car body's (from the sim), cam its look.
    const saves = new Map();
    // Best practice finish this session, by track id.
    const best = new Map();
    let panel = null, listEl = null, msg = null, msgTimer = 0, listKey = "";
    // "Get ready" while a dropped car waits, and when the wait ends.
    let readyEl = null, holdUntil = 0, readyTimer = 0;
    // The diamonds: a group in the race's scene, rebuilt when the list changes.
    let marks = null, marksKey = "";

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

    function current() {
        return live ? saves.get(live.track) ?? null : null;
    }

    function selected() {
        const s = current();
        return s ? s.list[s.sel] ?? null : null;
    }

    function build() {
        if (panel) return;
        const style = el("style");
        style.textContent = CSS;
        document.head.append(style);
        panel = el("div");
        panel.id = "nsws-prac";
        listEl = el("div", "list");
        msg = el("div", "msg");
        const keys = el("div", "row");
        const del = keyButton("U", "Delete", remove);
        keys.append(keyButton("K", "Save", place), del);
        panel.append(el("h3", null, "Practice"), el("div", "sub", "Times aren't saved"), keys, listEl,
            keyButton("J", "Drop in", drop), msg);
        document.body.append(panel);
    }

    // Race time from physics frames (milliseconds), as the game's timer shows it.
    function raceTime(frames) {
        const m = Math.floor(frames / 60000);
        const s = ((frames % 60000) / 1000).toFixed(3);
        return m ? m + ":" + s.padStart(6, "0") : s;
    }

    function place() {
        const r = live;
        if (!r) return;
        if (!r.car.hasStarted()) return say("Start driving first");
        if (r.car.hasFinished()) return say("Restart first");
        if (performance.now() < holdUntil) return say("Wait for the drop");
        const kmh = Math.round(Math.abs(r.car.getSpeedKmh()));
        r.car.nswsPractice("save").then((res) => {
            if (live !== r || !res) return;
            let s = saves.get(r.track);
            if (!s) saves.set(r.track, s = { list: [], sel: -1 });
            if (s.list.length >= MAX_SAVES) return say("That's " + MAX_SAVES + " savestates: delete one first");
            // hud: Better Editor's effect chips and wheel jets for the car (the physics keeps its own copy in clock.tm).
            s.list.push({ pose: res.pose, clock: res.clock, kmh, cam: r.car.nswsCamera?.() ?? null, hud: window.TM?.hud?.save?.(r.car) ?? null });
            s.sel = s.list.length - 1;
            say("Savestate " + s.list.length + " placed");
            paint(true);
        });
    }

    function remove() {
        const s = current();
        if (!s || !s.list.length) return say("No savestate to delete");
        s.list.splice(s.sel, 1);
        s.sel = s.list.length - 1;
        paint(true);
    }

    function choose(i) {
        const s = current();
        if (!s || !s.list[i]) return;
        s.sel = i;
        paint(true);
    }

    function drop() {
        const r = live;
        if (!r) return;
        const save = selected();
        if (!save) return say("Press K to place a savestate");
        if (!r.car.hasStarted()) return say("Start driving first");
        if (r.car.hasFinished()) return say("Restart first");
        const kmh = save.kmh;
        holdUntil = performance.now() + HOLD_MS;
        r.car.nswsPractice("drop", save.pose, kmh, save.clock, HOLD_MS).then((res) => {
            if (live !== r || !res) return;
            r.car.nswsCameraOnArrival?.(save.cam, save.cam?.at ?? res.pose.slice(12, 15), kmh, save.clock?.tm?.vehicle, save.hud);
            ready();
        });
    }

    function ready() {
        if (!readyEl) {
            readyEl = el("div");
            readyEl.id = "nsws-prac-ready";
            readyEl.style.setProperty("--hold", HOLD_MS + "ms");
            readyEl.append("Get ready", el("i"));
            document.body.append(readyEl);
        }
        // Restart the bar's animation.
        readyEl.classList.remove("show");
        void readyEl.offsetWidth;
        readyEl.classList.add("show");
        clearTimeout(readyTimer);
        readyTimer = setTimeout(() => readyEl.classList.remove("show"), HOLD_MS);
    }

    function typing(e) {
        const t = e.target;
        return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    }

    window.addEventListener("keydown", (e) => {
        if (!live || !panel?.classList.contains("show") || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
        if (e.code === "KeyK") place();
        else if (e.code === "KeyJ") drop();
        else if (e.code === "KeyU") remove();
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
        // The solo race's ghosts come along; they go back in time with the car at every drop.
        if (!window.__nswsPractice?.(s.meta, s.data, null, window.__nswsRaceGhosts?.() ?? [])) started = null;
    }

    function toolbarButton() {
        const bar = document.querySelector(".game-toolbar-ui .button-container");
        if (!bar || bar.querySelector(".nsws-practice-button")) return;
        const b = el("button", "button nsws-practice-button");
        b.innerHTML = '<img class="button-icon" src="images/checkpoint.svg"> ';
        b.append("Practice");
        b.title = "Drive this track in practice: place savestates, then drop back in at any of them. Times aren't saved.";
        b.addEventListener("click", () => {
            window.__nswsUIClick?.();
            startPractice();
        });
        bar.append(b);
    }

    function dropMarks() {
        if (!marks) return;
        marks.removeFromParent();
        marks.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
        marks = null;
        marksKey = "";
    }

    // A tall octahedron: its faces, or its edges as line pairs (this three.js build has neither geometry).
    function diamond(T, r, edges) {
        const top = [0, r * 1.45, 0], bottom = [0, -r * 1.45, 0];
        const ring = [[r, 0, 0], [0, 0, r], [-r, 0, 0], [0, 0, -r]];
        const v = [];
        for (let i = 0; i < 4; i++) {
            const a = ring[i], b = ring[(i + 1) % 4];
            if (edges) v.push(...a, ...b, ...a, ...top, ...a, ...bottom);
            else v.push(...top, ...b, ...a, ...bottom, ...a, ...b);
        }
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.BufferAttribute(new Float32Array(v), 3));
        return g;
    }

    function paintMarks(show) {
        const T = window.__nswsTHREE;
        const scene = live?.car.object3D?.parent;
        const s = current();
        if (!T || !scene || !s?.list.length) return dropMarks();
        const key = s.sel + ":" + s.list.length + ":" + s.list.map((v) => v.cam?.at.join(",")).join(";");
        if (marks && marks.parent === scene && marksKey === key) {
            marks.visible = show;
            return;
        }
        dropMarks();
        marks = new T.Group();
        marks.name = "nsws-practice-savestates";
        s.list.forEach((save, i) => {
            const at = save.cam?.at ?? [save.pose[12], save.pose[13], save.pose[14]];
            const on = i === s.sel;
            const size = on ? .55 : .42;
            const fill = new T.MeshBasicMaterial({ color: on ? 0x48d66e : 0x2f8a49, transparent: true, opacity: 0, depthWrite: false, fog: false });
            const line = new T.LineBasicMaterial({ color: on ? 0xd8ffe2 : 0x9fdcb0, transparent: true, opacity: 0, fog: false });
            const gem = new T.Mesh(diamond(T, size, false), fill);
            const edges = new T.LineSegments(diamond(T, size, true), line);
            gem.add(edges);
            gem.position.set(at[0], at[1] + MARK_HEIGHT, at[2]);
            gem.renderOrder = edges.renderOrder = 5;
            const spin = i * .7;
            // Fades out up close, so the one you drop in under doesn't fill the screen.
            gem.onBeforeRender = edges.onBeforeRender = (renderer, scene, camera) => {
                gem.rotation.y = spin + performance.now() / 700;
                const near = Math.max(0, Math.min(1, (camera.position.distanceTo(gem.position) - FADE_FROM) / FADE_OVER));
                fill.opacity = (on ? .85 : .55) * near;
                line.opacity = (on ? 1 : .6) * near;
            };
            marks.add(gem);
        });
        marks.visible = show;
        scene.add(marks);
        marksKey = key;
    }

    function paintList() {
        const s = current();
        const key = live.track + "|" + (s ? s.sel + ":" + s.list.length : "");
        if (key === listKey) return;
        listKey = key;
        listEl.replaceChildren(...(s?.list ?? []).map((v, i) => {
            const row = el("div", "save" + (i === s.sel ? " sel" : ""));
            row.append(el("b", null, String(i + 1)), el("span", "t", v.clock ? raceTime(v.clock.frames) : "-"), el("i", null, v.kmh + " km/h" + (v.clock?.tm?.vehicle && v.clock.tm.vehicle != "Stadium" ? ", " + v.clock.tm.vehicle : "")));
            row.addEventListener("click", () => {
                window.__nswsUIClick?.();
                choose(i);
            });
            return row;
        }));
        listEl.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
    }

    function paint(force) {
        if (solo && !live && inRace()) toolbarButton();
        if (!live) {
            panel?.classList.remove("show");
            readyEl?.classList.remove("show");
            dropMarks();
            return;
        }
        build();
        const show = inRace();
        panel.classList.toggle("show", show);
        paintMarks(show);
        if (!show && !force) return;
        paintList();
    }

    function newCar(car, meta, data, practice, isSolo) {
        let track = null;
        try { track = data?.getId?.() ?? null; } catch (e) {}
        holdUntil = 0;
        readyEl?.classList.remove("show");
        if (practice && track != null && track === started) {
            live = { car, track };
            solo = null;
            build();
            listKey = "";
        } else {
            live = null;
            started = null;
            solo = isSolo && !practice && track != null && data?.hasStartingPoint?.() ? { meta, data, track } : null;
        }
        paint(true);
    }

    // A practice run on this track finished: the session's best before it, and the finish panel's "Play regular" row.
    function finish(track, time) {
        if (!live || live.track !== track || time == null) return null;
        const prev = best.get(track) ?? null;
        if (prev == null || time.lessThan(prev)) best.set(track, time);
        return {
            best: prev,
            panel(host) {
                if (!host) return;
                const row = el("div", "nsws-share-row nsws-prac-again");
                const b = el("button", "button");
                const img = el("img");
                img.src = "images/play.svg";
                img.alt = "";
                b.append(img, " Play regular");
                // Never take focus: Enter and Space are driving keys.
                b.addEventListener("mousedown", (e) => e.preventDefault());
                b.tabIndex = -1;
                b.addEventListener("click", (e) => {
                    e.stopPropagation();
                    window.__nswsUIClick?.();
                    window.__nswsPlayRegular?.(track);
                });
                row.appendChild(b);
                host.appendChild(row);
                setTimeout(() => row.classList.add("show"), 1200);
            },
        };
    }

    setInterval(paint, TICK_MS);
    window.__nswsPracticeMode = { newCar, finish };
})();

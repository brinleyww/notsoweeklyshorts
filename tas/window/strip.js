// The timeline over the key list: which keys are held around the replay's moment. Drag it to move through the run.
(() => {
    "use strict";
    const c = document.getElementById("strip"), E = window.TASEditor, I = window.TASInputs;
    const COLOR = { w: "#7fd1ff", a: "#ffb86b", s: "#ff8fab", d: "#b6ff7b", r: "#ffef6b" };
    const RULER = 22;
    let span = 4000, queued = false, from = null, changes = [], held = null;
    const now = () => E.state.replay.t ?? 0;

    function draw() {
        queued = false;
        const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio || 1;
        if (!w) return;
        if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) (c.width = Math.round(w * r)), (c.height = Math.round(h * r));
        if (from !== E.state.parsed) changes = I.expand((from = E.state.parsed).items);
        const g = c.getContext("2d");
        g.setTransform(r, 0, 0, r, 0, 0);
        g.clearRect(0, 0, w, h);
        const t0 = (held ? held.t : now()) - span / 2, x = (t) => ((t - t0) / span) * w;
        const keys = changes.some((k) => k.bits & 16) ? ["w", "a", "s", "d", "r"] : ["w", "a", "s", "d"];
        const tall = (h - RULER - 6) / keys.length;
        g.textBaseline = "middle";
        keys.forEach((k, i) => {
            g.fillStyle = i % 2 ? "#0e1433" : "#131a40";
            g.fillRect(0, RULER + i * tall, w, tall);
        });
        const step = [100, 250, 500, 1000, 2000, 5000, 10000].find((s) => (s / span) * w > 62) ?? 20000;
        g.font = "12px system-ui, sans-serif";
        g.textAlign = "center";
        for (let t = Math.max(0, Math.ceil(t0 / step) * step); t < t0 + span; t += step) {
            g.fillStyle = "#26316a";
            g.fillRect(Math.round(x(t)), RULER - 4, 1, h);
            g.fillStyle = "#96a3d6";
            g.fillText((t / 1000).toFixed(step < 1000 ? 2 : 0) + " s", x(t), RULER / 2);
        }
        const first = Math.max(0, I.changeIndexAt(changes, t0));
        keys.forEach((k, i) => {
            const bit = I.BIT[k], y = RULER + i * tall + 2;
            g.fillStyle = COLOR[k];
            for (let j = first; j < changes.length && changes[j].t < t0 + span; j++) {
                if (!(changes[j].bits & bit)) continue;
                const a = changes[j].t;
                while (j + 1 < changes.length && changes[j + 1].bits & bit) j++;
                const b = changes[j + 1]?.t ?? t0 + span;
                g.fillRect(x(a), y, Math.max(1.5, x(b) - x(a) - 1), tall - 4);
            }
        });
        g.font = "15px ForcedSquare, system-ui, sans-serif";
        keys.forEach((k, i) => {
            const y = RULER + (i + 0.5) * tall;
            g.fillStyle = "#171f45";
            g.fillRect(0, y - tall / 2, 26, tall);
            g.fillStyle = COLOR[k];
            g.fillText(k.toUpperCase(), 13, y + 1);
        });
        if (t0 < 0) {
            g.fillStyle = "rgba(14,20,51,.8)";
            g.fillRect(26, RULER, x(0) - 26, h);
        }
        g.fillStyle = "#ffdd33";
        g.fillRect(w / 2 - 1, RULER - 6, 2, h);
        g.beginPath();
        g.moveTo(w / 2 - 6, RULER - 9);
        g.lineTo(w / 2 + 6, RULER - 9);
        g.lineTo(w / 2, RULER - 1);
        g.fill();
    }
    const redraw = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(draw);
    };

    let sent = 0;
    const seek = (t) => {
        held.t = Math.max(0, t);
        redraw();
        clearTimeout(held.timer);
        const go = () => ((sent = performance.now()), window.tasBridge.send({ type: "seek", t: Math.round(held.t) }));
        performance.now() - sent > 30 ? go() : (held.timer = setTimeout(go, 30));
    };
    c.addEventListener("pointerdown", (e) => {
        if (e.button || !E.state.car) return;
        c.setPointerCapture(e.pointerId);
        held = { t: now(), from: now(), x: e.clientX, moved: false };
    });
    c.addEventListener("pointermove", (e) => {
        if (!held) return;
        const d = e.clientX - held.x;
        if (!held.moved && Math.abs(d) < 3) return;
        held.moved = true;
        seek(held.from - (d / c.clientWidth) * span);
    });
    c.addEventListener("pointerup", (e) => {
        if (held && !held.moved) seek(held.from + ((e.clientX - c.getBoundingClientRect().left) / c.clientWidth - 0.5) * span);
    });
    c.addEventListener("lostpointercapture", () => {
        setTimeout(() => ((held = null), redraw()), 80);
    });
    c.addEventListener("wheel", (e) => {
        e.preventDefault();
        span = Math.min(30000, Math.max(400, span * (e.deltaY > 0 ? 1.2 : 1 / 1.2)));
        redraw();
    }, { passive: false });
    new ResizeObserver(redraw).observe(c);
    document.fonts.ready.then(redraw);
    window.TASStrip = { redraw };
    redraw();
})();

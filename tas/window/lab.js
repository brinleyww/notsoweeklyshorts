// What this site adds to the TAS window: the AI driver's part, and the CPU and GPU limits of the bruteforce. What they
// work on lives in the game window (tas/tas-lab.js, built from tas-studio/src/page/).
(() => {
    "use strict";
    const $ = (id) => document.getElementById(id);
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? "", textContent: text ?? "" });
    const bridge = window.tasAiBridge, W = window.TASWindow;
    const count = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : Math.round(n).toLocaleString("en-US"));
    const secs = (ms) => (ms / 1000).toFixed(3);
    let state = null;
    let timer = 0;
    const send = (m) => bridge.send(m);

    // ---- Settings: [key, name, lowest, highest, step, what it does]
    const DRIVE = [
        ["hidden", "Brain size", [[64, "Small"], [96, "Medium"], [160, "Large"]], "Neurons a layer. Larger learns more and slower"],
        ["every", "Decides every (ms)", 5, 100, 5, "Shorter is finer control, and slower to learn"],
        ["long", "Practice drives (s)", 1, 60, 1, "How long a practice drive that starts part of the way in lasts"],
        ["lost", "Lost when off by (m)", 3, 200, 1, "How far off the way a practice drive may go before it ends"],
        ["fresh", "Share from the start", 0.05, 1, 0.05, "Share of practice drives that start at the track's start"],
    ];
    const LEARN = [
        ["batch", "Decisions a turn", 1000, 5e5, 1000],
        ["gpuBatch", "On the graphics card", 1000, 1e6, 1000],
        ["passes", "Passes over them", 1, 20, 1],
        ["parts", "Parts per pass", 1, 64, 1],
        ["rate", "Learning rate", 1e-5, 1e-2, 1e-5],
        ["clip", "Clip", 0.05, 0.5, 0.01, "How far one turn may change its driving"],
        ["entropy", "Curiosity", 0, 0.1, 0.001, "Reward for trying different keys (entropy)"],
        ["gamma", "Looks ahead (gamma)", 0.9, 0.999, 0.001],
        ["lambda", "Smoothing (lambda)", 0.5, 1, 0.01],
    ];
    const DEFAULTS = { batch: 12000, gpuBatch: 48000, passes: 4, parts: 32, rate: 6e-4, clip: 0.2, entropy: 0.004, gamma: 0.993, lambda: 0.95 };
    const fields = new Map();
    const change = (part, key, value) => {
        if (!state) return;
        part ? (state.prefs[part][key] = value) : (state.prefs[key] = value);
        clearTimeout(timer);
        timer = setTimeout(push, 120);
    };
    const push = () => {
        clearTimeout(timer);
        timer = 0;
        send({ type: "set", prefs: state.prefs });
    };
    const field = (to, [key, name, lo, hi, step, title]) => {
        const label = el("label", "", name);
        label.htmlFor = "ai-" + key;
        let box;
        if (Array.isArray(lo)) {
            box = el("select");
            title = hi;
            for (const [v, t] of lo) box.append(Object.assign(el("option", "", t), { value: v }));
            box.addEventListener("change", () => change("set", key, +box.value));
        } else {
            box = Object.assign(el("input"), { type: "number", min: lo, max: hi, step });
            box.addEventListener("input", () => box.value !== "" && Number.isFinite(+box.value) && +box.value >= lo && +box.value <= hi && change("set", key, +box.value));
            box.addEventListener("blur", paint);
        }
        box.id = "ai-" + key;
        label.title = box.title = title ?? "";
        to.append(label, box);
        fields.set(key, box);
    };
    for (const f of DRIVE) field($("aiDrive"), f);
    for (const f of LEARN) field($("aiLearn"), f);
    $("aiDefaults").addEventListener("click", () => {
        if (!state) return;
        Object.assign(state.prefs.set, DEFAULTS);
        push();
        paint();
    });
    const sliders = [["bCpu", "brute", "cpu"], ["bGpuLoad", "brute", "gpuLoad"], ["aThreads", "ai", "threads"], ["aCpu", "ai", "cpu"], ["aGpuLoad", "ai", "gpuLoad"]];
    for (const [id, part, key] of sliders)
        $(id).addEventListener("input", () => {
            change(part, key, +$(id).value);
            paint();
        });
    for (const [id, part] of [["bGpu", "brute"], ["aGpu", "ai"]])
        $(id).addEventListener("change", () => {
            change(part, "gpu", $(id).checked);
            paint();
        });
    $("aiCopy").addEventListener("change", () => change("set", "copy", $("aiCopy").checked));
    $("aiLive").addEventListener("change", () => change(null, "live", $("aiLive").checked));

    // ---- The AI driver
    const own = () => document.querySelector("input[name=aiFrom]:checked").value === "own";
    const start = () => {
        if (timer) push();
        send({ type: "start", own: own() });
    };
    $("aiStart").addEventListener("click", start);
    $("aiStop").addEventListener("click", () => send({ type: "stop" }));
    $("aiBest").addEventListener("click", () => {
        const r = best();
        if (r) send({ type: "apply", n: r.n });
    });
    $("aiSave").addEventListener("click", () => send({ type: "save" }));
    $("aiForget").addEventListener("click", () => send({ type: "forget" }));
    $("aiOpen").addEventListener("click", async () => {
        const f = await bridge.openFile(".nswsbrain,.json");
        if (f?.error) note(f.error);
        else if (f) send({ type: "brain", text: f.text });
    });
    document.addEventListener("keydown", (e) => {
        if (W.view !== "ai" || !state?.coach) return;
        if (e.ctrlKey && e.key === "Enter" && !state.coach.going) start();
        else if (e.key === "Escape" && state.coach.going) send({ type: "stop" });
        else return;
        e.preventDefault();
    });
    let noted = "";
    const note = (text) => {
        noted = text;
        paint();
        setTimeout(() => noted === text && ((noted = ""), paint()), 7000);
    };
    const best = () => (state?.results ?? []).filter((r) => !r.start).reduce((a, r) => (!a || (r.finish >= 0 ? a.finish < 0 || r.finish < a.finish : a.finish < 0 && r.along > a.along) ? r : a), null);

    function paint() {
        if (!state) return;
        const p = state.prefs, c = state.coach, gpu = !!state.gpu;
        $("aThreads").max = state.cores;
        for (const [id, part, key] of sliders) {
            $(id).value = p[part][key];
            $(id).nextElementSibling.textContent = key === "threads" ? p.ai.threads : p[part][key] + "%";
        }
        for (const [id, part] of [["bGpu", "brute"], ["aGpu", "ai"]]) {
            $(id).disabled = !gpu;
            $(id).checked = gpu && p[part].gpu;
            const load = $(id === "bGpu" ? "bGpuLoad" : "aGpuLoad");
            load.disabled = !gpu || !p[part].gpu;
            load.classList.toggle("off", load.disabled);
        }
        for (const s of document.querySelectorAll(".gpu")) {
            s.textContent = gpu ? "Use the graphics card (" + state.gpu + ")" : "This browser can't use a graphics card";
            s.title = s.textContent;
        }
        window.TASPowerSay?.();
        $("aPowerSay").textContent = power(p.ai.threads, p.ai);
        for (const [key, box] of fields) {
            if (box !== document.activeElement) box.value = p.set[key];
            box.disabled = !!c?.going;
        }
        $("aiCopy").checked = p.set.copy;
        $("aiLive").checked = p.live;
        for (const e of document.querySelectorAll("input[name=aiFrom], #aiCopy, #aThreads, #aGpu")) e.disabled = !!c?.going || (e.id === "aGpu" && !gpu) || (e.id === "aiCopy" && own());
        $("aiCar").textContent = state.car ? (state.car.name === "TAS" ? "your TAS" : state.car.name) + (state.car.finish === null ? " (does not finish)" : " " + secs(state.car.finish)) : "none";

        const f = state.feed;
        $("feedHint").textContent = !f ? "" : f.note || (f.tries ? "Graphics card: " + count(f.tries) + " tries" + (f.going ? ", " + count(f.rate) + " a second" : "") : f.going ? "Getting the graphics card ready…" : "");

        $("aiStart").disabled = !c || c.going;
        $("aiStart").textContent = c?.learned && !c.going ? "Keep training" : "Start training";
        $("aiStop").disabled = !c?.going;
        $("aiBest").disabled = !best();
        $("aiSave").disabled = !c?.learned;
        $("aiForget").disabled = !c?.learned;
        $("aiOpen").disabled = !c || c.going;
        $("paneAi").classList.toggle("fresh", !(c?.chart?.length > 1) && !state.results.length);
        say(c);
        log();
        if (W.view === "ai") chart(c?.chart ?? []);
    }
    const power = (threads, p) => threads + (threads === 1 ? " thread" : " threads") + ", " + p.cpu + "%" + (state.gpu && p.gpu ? ", graphics card " + p.gpuLoad + "%" : "");
    let bruteThreads = 0;
    window.TASPowerSay = (n) => {
        bruteThreads = n ?? bruteThreads;
        if (state && bruteThreads) $("bPowerSay").textContent = power(bruteThreads, state.prefs.brute);
    };
    function say(c) {
        const out = [], t = c?.last, gap = (ms) => (c.par >= 0 ? " (" + (ms <= c.par ? "−" : "+") + secs(Math.abs(ms - c.par)) + " s)" : "");
        const line = (cls, ...bits) => {
            const d = el("div", cls);
            d.append(...bits.map((b, i) => (i % 2 ? el("b", "", b) : b)));
            out.push(d);
        };
        if (noted) line("bad", noted);
        if (c?.note) line(c.going ? "" : "bad", c.note);
        if (c?.gpuNote) line("", c.gpuNote);
        if (!t && !c?.note && !noted) line("", "A small neural network drives the track over and over and learns what gets it further, sooner. It works on this computer only.");
        if (t?.phase === "copy") line("", "Copying the run: presses the same keys ", (t.right * 100).toFixed(0) + "%", " of the time");
        else if (t) {
            line("", "Turn ", String(t.turn), ": ", t.finished + " of " + t.episodes, " drives reached the finish, at ", (t.pace * 100).toFixed(0) + "%", c.par >= 0 ? " of the run's pace" : " of the pace it was guessed at");
            line("", count(t.decisions) + " decisions on ", c.crew + (c.crew === 1 ? " thread" : " threads") + (c.onGpu ? " and the GPU" : ""), ", ", count(t.speed * 1000), " physics frames a second, ", t.speed.toFixed(0) + "×", " real time");
        }
        if (c?.solo) c.solo.finish >= 0 ? line("", "By itself it drives the whole track in ", secs(c.solo.finish), gap(c.solo.finish)) : line("", "By itself it gets ", c.solo.along.toFixed(0) + " m", " from the start");
        $("aiSay").replaceChildren(...out);
    }
    let logged = "";
    function log() {
        const top = best(), key = state.results.length + ":" + (state.results.at(-1)?.n ?? "") + ":" + (top?.n ?? "");
        if (key === logged) return;
        logged = key;
        const box = $("aiLog"), down = box.scrollTop + box.clientHeight > box.scrollHeight - 30;
        box.replaceChildren(...state.results.map((r) => {
            const d = el("div", r.start ? "start" : r === top ? "gold" : "");
            d.textContent = r.start
                ? "Your TAS from before"
                : r.finish >= 0 ? "Finish " + secs(r.finish) : "Gets " + r.along.toFixed(0) + " m";
            if (!r.start) d.append(el("small", "", "After " + (r.at / 1000).toFixed(0) + " s. " + (r.from ? "The AI drives from " + secs(r.from) : "The AI drives all of it")));
            d.title = "Put this on the TAS car";
            d.addEventListener("click", () => send({ type: "apply", n: r.n }));
            return d;
        }));
        if (!state.results.length) box.append(el("div", "info", "Its best runs show here. Click one to put it on the TAS car."));
        if (down) box.scrollTop = box.scrollHeight;
    }
    function chart(all) {
        const c = $("aiChart"), r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, g = c.getContext("2d");
        if (!w) return;
        c.width = w * r;
        c.height = h * r;
        g.scale(r, r);
        g.font = "12px system-ui, sans-serif";
        g.fillStyle = "#8a97ca";
        if (all.length < 2) return void g.fillText("Its pace shows here once it practises", 10, 22);
        const hi = Math.max(1.05, ...all.map((t) => t[0])), y = (v) => h - 6 - (Math.max(0, v) / hi) * (h - 24), x = (i) => (i / (all.length - 1)) * w;
        g.fillStyle = "rgba(107,241,120,.2)";
        all.forEach((t, i) => g.fillRect(x(i), h - t[1] * (h - 24), w / all.length + 1, t[1] * (h - 24)));
        g.strokeStyle = "#5465ab";
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(0, y(1));
        g.lineTo(w, y(1));
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = "#bac5ee";
        g.fillText("the run's pace", 6, y(1) - 5);
        g.fillText("green is how many finish", w - g.measureText("green is how many finish").width - 6, h - 8);
        g.strokeStyle = "#ffdd33";
        g.lineWidth = 2;
        g.beginPath();
        all.forEach((t, i) => (i ? g.lineTo(x(i), y(t[0])) : g.moveTo(x(i), y(t[0]))));
        g.stroke();
    }

    bridge.onMessage((m) => {
        if (m.type === "note") return note(m.text);
        if (m.type !== "state") return;
        const mine = timer && state?.prefs;
        state = m;
        if (mine) state.prefs = mine;
        W.detached("ai", !m.open);
        paint();
    });
    W.onView((v) => v === "ai" && paint());
    new ResizeObserver(() => state && paint()).observe($("aiChart"));
    send({ type: "hello" });
})();

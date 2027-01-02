// The bruteforce's settings on every track, and presets of them and of the AI driver's. What belongs to one run stays
// with its track: Start, End and Check, the place picked for an objective, and when each input may be used.
(() => {
    "use strict";
    const ALL = "tas-v1-brute-all", OWN = "tas-presets", MAX = 30;
    const OF_THE_RUN = ["S", "E", "C", "aims"];
    const copy = (o) => JSON.parse(JSON.stringify(o));
    const read = (key) => {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch {
            return null;
        }
    };
    const shared = (s) => {
        const out = copy(s);
        for (const k of OF_THE_RUN) delete out[k];
        // not picked: these follow each run
        if (out.picked === false) delete out.objective, delete out.times;
        if (Array.isArray(out.inputs)) for (const r of out.inputs) r.ranges = "";
        return out;
    };
    const same = (a, b) => (a && b && typeof a === "object" && typeof b === "object" ? [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k])) : a === b);

    const READY = [
        ["Starting settings", "As on your first day here. The objective follows your run", {}],
        ["Beat my time", "The whole run for a sooner finish, part by part", { picked: true, objective: "finish", times: "full", auto: true }],
        ["Polish the run", "Small timing changes only, nothing new pressed", { picked: true, objective: "finish", times: "full", mode: "timing", shift: [1, 6], per: [1, 2] }],
        ["Try big changes", "Longer presses and bigger moves, 8 searches side by side", { insert: [5, 150], shift: [1, 60], per: [1, 5], populations: 8 }],
        ["Top speed", "The most speed at the check time", { picked: true, objective: "speed", times: "last" }],
        ["Fewest inputs", "Takes inputs out while the time stays close", { picked: true, objective: "finish", times: "full", mode: "lis", lis: 80 }],
    ].map(([name, say, set], i) => ({ id: "r" + i, name, say, set }));

    const own = () => {
        const l = read(OWN);
        return Array.isArray(l) ? l.filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && p.brute) : [];
    };
    const named = (v) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 30);
    const lab = () => {
        const p = window.TASLab?.prefs;
        return p ? copy(p) : null;
    };

    window.TASPresets = {
        /** A track's settings `mine` with everything that is not about its run from `all`. */
        join(all, mine) {
            const out = { ...mine, ...shared(all) };
            for (const k of OF_THE_RUN) out[k] = mine[k];
            if (Array.isArray(out.inputs)) for (const r of out.inputs) r.ranges = mine.inputs?.find?.((x) => x.keys === r.keys)?.ranges || "";
            return out;
        },
        last: () => read(ALL),
        keep(settings) {
            try {
                localStorage.setItem(ALL, JSON.stringify(shared(settings)));
            } catch {}
        },
        list(settings, defaults) {
            const now = shared(settings), is = (s) => same(s, now);
            return [
                ...READY.map((p) => ({ id: p.id, name: p.name, say: p.say, on: is(shared({ ...defaults, ...p.set })) })),
                ...own().map((p) => ({ id: p.id, name: p.name, own: true, on: is(shared({ ...defaults, ...p.brute })) && (!p.lab || same(p.lab, lab())) })),
            ];
        },
        /** The bruteforce's part of a preset; the AI driver's and the limits change here. */
        use(id) {
            const ready = READY.find((p) => p.id === id);
            if (ready) return copy(ready.set);
            const p = own().find((x) => x.id === id);
            if (p?.lab) window.TASLab?.hear({ type: "set", prefs: copy(p.lab) });
            return p ? copy(p.brute) : null;
        },
        change(m, settings) {
            const l = own(), i = l.findIndex((p) => p.id === m.id), name = named(m.name);
            if (m.op === "save" && name) {
                const at = l.findIndex((p) => p.name === name), p = { id: at >= 0 ? l[at].id : "p" + Date.now().toString(36), name, brute: shared(settings), lab: lab() };
                if (at >= 0) l[at] = p;
                else if (l.length < MAX) l.push(p);
                else return "There is room for " + MAX + " presets. Delete one first.";
            } else if (m.op === "name" && i >= 0 && name) l[i].name = name;
            else if (m.op === "delete" && i >= 0) l.splice(i, 1);
            else return "";
            try {
                localStorage.setItem(OWN, JSON.stringify(l));
            } catch {
                return "It could not be saved.";
            }
            return "";
        },
    };
})();

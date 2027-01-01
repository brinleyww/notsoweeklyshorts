// What the original app's preload gave its TAS window, over a channel to the page it floats on (tas/frame.js), then the
// window's own scripts. The window has no storage of its own either.
(() => {
    "use strict";
    const SCRIPTS = ["../tas-inputs.js", "../tas-brute-core.js", "window.js", "editor.js", "brute.js", "lab.js"];
    window.addEventListener("message", function hello(e) {
        if (e.source !== window.parent || e.data?.tas !== "start") return;
        window.removeEventListener("message", hello);
        const port = e.ports[0];
        const all = new Map(Object.entries(e.data.storage));
        Object.defineProperty(window, "localStorage", {
            value: {
                getItem: (k) => all.get(k) ?? null,
                setItem: (k, v) => (all.set(k, String(v)), port.postMessage({ set: k, value: String(v) })),
                removeItem: (k) => (all.delete(k), port.postMessage({ set: k, value: null })),
            },
        });
        const hear = { editor: [], brute: [], ai: [], show: [] };
        const saving = new Map();
        let n = 0;
        port.onmessage = ({ data: m }) => {
            if (m.show) for (const fn of hear.show) fn(m.show);
            else if (m.to) for (const fn of hear[m.to]) fn(m.msg);
            else if (saving.has(m.n)) saving.get(m.n)(m.name), saving.delete(m.n);
        };
        const channel = (to) => ({ send: (msg) => port.postMessage({ to, msg }), onMessage: (fn) => hear[to].push(fn) });
        const saveFile = (name, text, kind) => new Promise((ok) => (saving.set(++n, ok), port.postMessage({ file: { name, text, kind }, n })));
        const openFile = (accept = ".txt,.csv,.tas,text/plain") =>
            new Promise((ok) => {
                const i = document.createElement("input");
                i.type = "file";
                i.accept = accept;
                i.addEventListener("cancel", () => ok(null));
                i.addEventListener("change", async () => {
                    const f = i.files[0];
                    if (!f) return ok(null);
                    if (f.size > 20e6) return ok({ error: "That file is too big" });
                    try {
                        ok({ name: f.name, text: await f.text() });
                    } catch {
                        ok({ error: "That file couldn't be read" });
                    }
                });
                i.click();
            });
        window.tasBridge = { ...channel("editor"), focusGame: () => port.postMessage({ focusGame: 1 }), saveFile, openFile };
        window.tasBruteBridge = channel("brute");
        window.tasAiBridge = { ...channel("ai"), saveFile, openFile };
        // "On top" has no meaning here: this window floats on the game.
        document.getElementById("onTop").closest("label").remove();
        document.head.appendChild(Object.assign(document.createElement("div"), { hidden: true, innerHTML: '<input type="checkbox" id="onTop">' }));
        window.tasWindow = { setOnTop() {}, onShow: (fn) => hear.show.push(fn), argv: () => [], log: (t) => console.log(t) };
        try {
            Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => port.postMessage({ copy: String(text) }) } });
        } catch {}
        SCRIPTS.forEach((src, i) => {
            const s = document.createElement("script");
            s.async = false;
            s.src = src;
            if (i === SCRIPTS.length - 1) s.onload = () => port.postMessage({ ready: 1 });
            document.body.appendChild(s);
        });
        port.start();
    });
    window.parent.postMessage("tas-window", "*");
})();

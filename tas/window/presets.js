// The Presets list at the top of the TAS window. The presets themselves are kept in the game's frame (tas/tas-presets.js).
(() => {
    "use strict";
    const $ = (id) => document.getElementById(id);
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? "", textContent: text ?? "" });
    const bridge = window.tasBruteBridge, menu = $("presets"), ready = $("presetsReady"), own = $("presetsOwn"), box = $("presetName");
    let list = [], editing = "", sure = "";
    const send = (op, more) => bridge.send({ type: "preset", op, ...more });

    function row(p) {
        const line = el("div", "preset" + (p.on ? " on" : ""));
        if (p.id === editing) {
            const i = Object.assign(el("input"), { type: "text", maxLength: 30, value: p.name });
            const done = (keep) => {
                if (editing !== p.id) return;
                editing = "";
                if (keep && i.value.trim() && i.value.trim() !== p.name) send("name", { id: p.id, name: i.value });
                paint();
            };
            i.addEventListener("keydown", (e) => {
                e.stopPropagation();
                if (e.key === "Enter" || e.key === "Escape") done(e.key === "Enter");
            });
            i.addEventListener("blur", () => done(true));
            line.append(i);
            requestAnimationFrame(() => i.select());
            return line;
        }
        const use = el("button", "use");
        use.append(el("span", "", p.name));
        if (p.say) use.append(el("small", "", p.say));
        use.title = p.own ? "Bruteforce, AI driver and computer use, as you saved them" : p.say;
        if (p.on) use.setAttribute("aria-current", "true");
        use.addEventListener("click", () => {
            send("use", { id: p.id });
            menu.open = false;
        });
        line.append(use);
        if (!p.own) return line;
        const name = el("button", "side", "Rename"), del = el("button", "side", sure === p.id ? "Delete it?" : "Delete");
        name.addEventListener("click", () => {
            editing = p.id;
            paint();
        });
        del.addEventListener("click", () => {
            if (sure !== p.id) sure = p.id;
            else {
                sure = "";
                send("delete", { id: p.id });
            }
            paint();
        });
        line.append(name, del);
        return line;
    }
    function paint() {
        ready.replaceChildren(...list.filter((p) => !p.own).map(row));
        const mine = list.filter((p) => p.own);
        own.replaceChildren(...(mine.length ? mine.map(row) : [el("p", "none", "Nothing saved yet. Name your settings below to keep them.")]));
        $("presetSave").disabled = !box.value.trim();
        $("presetSave").textContent = mine.some((p) => p.name === box.value.trim()) ? "Replace" : "Save";
    }
    const save = () => {
        if (!box.value.trim()) return;
        send("save", { name: box.value });
        box.value = "";
        paint();
    };
    $("presetSave").addEventListener("click", save);
    box.addEventListener("input", paint);
    box.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") save();
        else if (e.key === "Escape") menu.open = false;
    });
    menu.addEventListener("toggle", () => {
        sure = editing = "";
        if (menu.open) send("list");
        paint();
    });
    bridge.onMessage((m) => {
        if (m.type !== "presets") return;
        list = m.list;
        $("presetWhy").textContent = m.why;
        if (!editing) paint();
    });
})();

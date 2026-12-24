// A controller or steering wheel seen for the first time: on the main menu, asks whether to set it up, and Yes opens Settings
// at that section (Controller, or Steering wheel). Asked once per device, by the name the browser gives it. Browsers show a
// device only after one of its buttons is pressed (or a wheel is turned), so it is looked for every second too.
(function () {
    if (!navigator.getGamepads) return;
    const KEY = "_nswsPadAsked";
    let asked = [];
    try {
        asked = JSON.parse(localStorage.getItem(KEY)) || [];
    } catch (e) {}
    if (!Array.isArray(asked)) asked = [];
    function remember(id) {
        asked = [...asked.filter(a => a !== id), id].slice(-20);
        try {
            localStorage.setItem(KEY, JSON.stringify(asked));
        } catch (e) {}
    }
    const queue = [];
    let open = null;

    // "G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)" -> "G29 Driving Force Racing Wheel".
    const nameOf = pad => pad.id.replace(/\([^)]*\)/g, " ").replace(/\b(STANDARD GAMEPAD|Vendor: \w+|Product: \w+)\b/gi, " ").replace(/\s+/g, " ").trim() || "A device";
    function kindOf(pad) {
        if (window.__nswsWheel?.isWheel(pad)) return "wheel";
        return pad.mapping === "standard" ? "controller" : "other";
    }

    function look() {
        for (const pad of navigator.getGamepads()) {
            if (!pad?.connected || asked.includes(pad.id) || queue.some(q => q.id === pad.id) || open?.id === pad.id) continue;
            queue.push({ id: pad.id, name: nameOf(pad), kind: kindOf(pad) });
        }
        if (!open && queue.length && quiet()) show(queue.shift());
    }
    // Only on the main menu, with nothing else open over it.
    function quiet() {
        const settings = document.querySelector(".nsws-mb-settings");
        if (!settings?.offsetParent) return false;
        if (document.querySelector("dialog[open], .message-box-ui, #nsws-editor:not(.hidden)")) return false;
        const r = settings.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!top && settings.contains(top);
    }

    const TEXT = {
        wheel: ["Steering wheel connected", "Set it up now? Settings opens at Steering wheel, where you can check the pedals and how far to turn for full steering.", "Steering wheel"],
        controller: ["Controller connected", "Set it up now? Settings opens at Controller, where you can change the buttons and how the stick steers.", "Controller"],
        other: ["Game device connected", "If it's a steering wheel or pedals, set it up now? Settings opens at Steering wheel.", "Steering wheel"]
    };
    function show(d) {
        const [title, body, section] = TEXT[d.kind];
        const box = document.createElement("div");
        box.id = "nsws-padsetup";
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.style.cssText = "position:fixed;inset:0;z-index:100600;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);";
        const card = document.createElement("div");
        card.style.cssText = "width:min(520px,calc(100vw - 32px));padding:22px 24px;background:var(--surface-color,#28346a);color:var(--text-color,#fff);box-shadow:0 8px 30px rgba(0,0,0,.5);";
        const icon = document.createElement("div");
        icon.style.cssText = "width:44px;height:44px;margin-bottom:8px;color:" + (d.kind === "controller" ? "#c6b3ff" : "#8fe3ff") + ";";
        icon.innerHTML = (d.kind === "controller" ? window.__nswsStick?.ICON : window.__nswsWheelIcon) ?? "";
        icon.firstElementChild?.setAttribute("style", "width:100%;height:100%;display:block");
        const h = document.createElement("h2");
        h.textContent = title;
        h.style.cssText = "margin:0 0 6px;font-size:26px;";
        const who = document.createElement("p");
        who.textContent = d.name;
        who.style.cssText = "margin:0 0 10px;font-size:16px;opacity:.75;";
        const p = document.createElement("p");
        p.textContent = body;
        p.style.cssText = "margin:0 0 18px;font-size:18px;line-height:1.35;";
        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:10px;justify-content:flex-end;";
        const button = (text, yes) => {
            const b = document.createElement("button");
            b.className = "button";
            b.textContent = text;
            b.style.cssText = "margin:0;padding:8px 22px;font-size:20px;";
            b.addEventListener("click", () => close(yes));
            return b;
        };
        const no = button("Not now", false), yes = button("Yes", true);
        row.append(no, yes);
        card.append(icon, h, who, p, row);
        box.appendChild(card);
        document.body.appendChild(box);
        open = d;
        const onKey = e => {
            if (e.code !== "Escape") return;
            e.preventDefault();
            e.stopImmediatePropagation();
            close(false);
        };
        addEventListener("keydown", onKey, true);
        setTimeout(() => yes.focus(), 0);
        function close(go) {
            removeEventListener("keydown", onKey, true);
            box.remove();
            remember(d.id);
            open = null;
            if (go) openSettings(section);
        }
    }

    // Settings from the main menu, with a section opened and scrolled to its heading, which flashes.
    function openSettings(section) {
        document.querySelector(".nsws-mb-settings")?.click();
        const start = performance.now();
        (function find() {
            const h = [...document.querySelectorAll("h3")].find(h => h.textContent === section && h.offsetParent);
            if (!h) return void (performance.now() - start < 4000 && setTimeout(find, 100));
            h.getAttribute("aria-expanded") === "false" && h.click();
            h.scrollIntoView({ block: "start" });
            h.animate([{ background: "rgba(143,227,255,.45)" }, { background: "transparent" }], { duration: 1800, easing: "ease-out" });
        })();
    }

    addEventListener("gamepadconnected", look);
    setInterval(look, 1000);
    window.__nswsPadSetup = {
        // Ask again about every device.
        forget() {
            asked = [];
            try {
                localStorage.removeItem(KEY);
            } catch (e) {}
        },
        openSettings
    };
})();

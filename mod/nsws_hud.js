// Keeps the in-race panels tidy: one scale with the game's own HUD, one left column without overlaps, and the panels
// nobody reads at speed (grinding stats, records, chat) fade while the car is moving.
(() => {
    "use strict";

    const TICK_MS = 200;
    const FAST_KMH = 30, SLOW_KMH = 12; // fade above FAST, back below SLOW; between the two nothing changes
    const FADE_AFTER_MS = 1200, SHOW_AFTER_MS = 400;
    const MIN_FIT = .6;
    const COLUMN = ["nsws-grind-hud", "nsws-rec-hud", "nsws-prac"];

    const CSS = `
body #nsws-grind-hud,body #nsws-rec-hud,body #nsws-prac{--screen:calc(max(.6,var(--ui-scale-factor,1)) * var(--nsws-hud-fit,1));left:calc(20px * var(--ui-scale-factor,1));}
body #nsws-grind-hud[data-position="right"]{left:auto;right:calc(20px * var(--ui-scale-factor,1));}
#nsws-grind-hud,#nsws-rec-hud,#nsws-chat{transition:opacity .5s ease;}
body.nsws-hud-calm :is(#nsws-grind-hud,#nsws-rec-hud){opacity:.3;}
body.nsws-hud-calm #nsws-chat:not(:hover):not(:focus-within){opacity:.3;}
`;

    const setting = () => window.__nswsSettingBoolean?.("HudFade") !== false;

    function shown(el) {
        return !!el && el.classList.contains("show") && el.offsetHeight > 0;
    }

    // What the left column must stay above: the live input display, else the game's bottom bar.
    function floor() {
        let y = innerHeight;
        for (const e of document.querySelectorAll(".game-ui:not(.hidden) > .input-visualizer-ui.live, .game-ui:not(.hidden) > .checkpoint-ui:not(.up):not(.hidden), .game-ui:not(.hidden) > .timer-ui:not(.up):not(.hidden) > div")) {
            const r = e.getBoundingClientRect();
            if (r.height && r.left < innerWidth * .3) y = Math.min(y, r.top);
        }
        return y;
    }

    let fit = 1;

    function stack() {
        const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale-factor")) || 1;
        const gap = Math.round(8 * scale);
        const start = Math.round(innerHeight * .19);
        const column = COLUMN.map((id) => document.getElementById(id)).filter((el) => shown(el) && el.dataset.position !== "right");
        if (column.length) {
            // Heights at fit 1, from what they are now.
            const natural = column.reduce((sum, el) => sum + el.offsetHeight / fit, 0);
            const room = floor() - gap - start - gap * (column.length - 1);
            const want = Math.round(Math.max(MIN_FIT, Math.min(1, room / natural)) * 50) / 50;
            if (want !== fit) {
                fit = want;
                document.documentElement.style.setProperty("--nsws-hud-fit", String(fit));
            }
        }
        let top = start;
        for (const el of column) {
            const px = top + "px";
            if (el.style.top !== px) el.style.top = px;
            top += el.offsetHeight + gap;
        }
        const grind = document.getElementById("nsws-grind-hud");
        if (grind && grind.dataset.position === "right" && grind.style.top) grind.style.top = "";
    }

    let calm = false, since = 0, pending = null;

    function moving() {
        if (!document.querySelector(".game-ui:not(.hidden)") || document.querySelector(".pause-screen-ui")) return false;
        if (window.__nswsWatching?.()) return false;
        let car = null;
        try { car = window.__getPlayerState?.() ?? null; } catch (e) {}
        if (!car || !car.hasStarted?.() || car.hasFinished?.()) return false;
        const speed = Math.abs(car.getSpeedKmh?.() ?? 0);
        return speed >= FAST_KMH ? true : speed <= SLOW_KMH ? false : null;
    }

    function fade(now) {
        const state = setting() ? moving() : false;
        const want = state == null ? calm : state;
        if (want === calm) {
            pending = null;
            return;
        }
        if (pending !== want) {
            pending = want;
            since = now;
        }
        if (now - since < (want ? FADE_AFTER_MS : SHOW_AFTER_MS)) return;
        calm = want;
        pending = null;
        document.body.classList.toggle("nsws-hud-calm", calm);
    }

    function tick() {
        stack();
        fade(performance.now());
    }

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    setInterval(tick, TICK_MS);
    window.addEventListener("resize", stack);
    window.__nswsHud = { stack };
})();

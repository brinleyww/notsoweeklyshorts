// Holiday snow on the menus and the race display: it settles on top of buttons and panels, and falls off where you point.
// Each piece of UI gets one small canvas next to it, painted only while its snow is growing. mod/nsws_holidays.js turns it on.
(function () {
    "use strict";
    const MENU = ".menu-ui .main-buttons-container>.button,.menu-ui>.button-bar,.nsws-hol-card,.track-selection-ui .track>.button,#nsws-hol>.box";
    const RACE = ".game-ui>.checkpoint-ui,.speedometer-ui>.box,.timer-ui .time,.game-toolbar-ui .button-container>.button";
    const STEP = 4; // css pixels between two heights
    const LIP = 5; // how far it can hang over the edge
    const FULL_AFTER = 80; // seconds
    const MOST = 60; // piles at once
    const still = !!window.matchMedia?.("(prefers-reduced-motion:reduce)").matches;

    let on = { menu: false, race: false, flakes: false };
    const piles = new Map(); // element -> pile
    let sky = null;

    const style = document.createElement("style");
    style.textContent = `
.nsws-ui-snow{position:absolute;margin:0;padding:0;pointer-events:none;animation:nsws-ui-snow-in .5s;}
@keyframes nsws-ui-snow-in{from{opacity:0;}}
.timer-ui>div>canvas.nsws-ui-snow{z-index:0;}
.timer-ui>div:has(>.nsws-ui-snow)>:not(.time):not(.nsws-ui-snow){position:relative;z-index:1;}
.nsws-ui-clump{position:fixed;z-index:9997;pointer-events:none;border-radius:50%;background:#e9f1f8;}
.nsws-ui-sky{position:absolute;inset:0;overflow:hidden;pointer-events:none;}
.nsws-ui-sky>i{position:absolute;top:-12px;border-radius:50%;background:#fff;animation:nsws-ui-fall linear infinite;}
@keyframes nsws-ui-fall{to{transform:translate(var(--drift),calc(100vh + 24px));}}
body:has(.track-info-ui,.game-ui,.settings-menu-ui,.customization-ui,.track-selection-ui:not(.hidden)) .nsws-ui-sky{display:none;}
`;
    document.head.appendChild(style);

    // Smooth bumps, different for every pile.
    function bumps(seed) {
        const at = (i) => {
            const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
            return v - Math.floor(v);
        };
        const wave = (x) => {
            const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f);
            return at(i) * (1 - t) + at(i + 1) * t;
        };
        return (x) => 0.62 * wave(x / 46) + 0.38 * wave(x / 15 + 90);
    }

    function measure(el, pile) {
        const w = el.offsetWidth;
        if (w !== pile.w) {
            // slanted buttons: the top edge starts and ends where their shape does
            const top = getComputedStyle(el).clipPath.match(/^polygon\(([\d.]+)px 0(?:px|%)?, (?:calc\(100% - ([\d.]+)px\)|100%)/);
            pile.from = top ? +top[1] : 0;
            pile.to = w - (top ? +(top[2] ?? 0) : 0);
            const n = Math.max(2, Math.round((pile.to - pile.from) / STEP) + 1);
            pile.w = w;
            pile.max = pile.race ? (el.matches(".time") ? 4 : 7) : w > 180 ? 13 : 10;
            pile.off = new Float32Array(n);
            pile.canvas.style.width = w + "px";
            pile.canvas.style.height = pile.max + 2 + LIP + "px";
            pile.stale = true;
        }
        const x = el.offsetLeft + "px", y = el.offsetTop - pile.max - 2 + "px";
        if (pile.x !== x) pile.canvas.style.left = pile.x = x;
        if (pile.y !== y) pile.canvas.style.top = pile.y = y;
    }

    function paint(pile) {
        const { canvas, off, from, to, max, bump } = pile, n = off.length, base = max + 2, h = base + LIP;
        const k = Math.min(2, window.devicePixelRatio || 1) * pile.zoom, pw = Math.ceil(pile.w * k), ph = Math.ceil(h * k);
        if (canvas.width !== pw || canvas.height !== ph) (canvas.width = pw), (canvas.height = ph);
        const c = canvas.getContext("2d"), dx = (to - from) / (n - 1), tall = [];
        c.setTransform(k, 0, 0, k, 0, 0);
        c.clearRect(0, 0, pile.w, h);
        for (let i = 0; i < n; i++) {
            const x = i * dx, end = Math.min(1, Math.min(x, to - from - x) / 16);
            tall.push(max * pile.grown * (0.3 + 0.7 * bump(x)) * Math.sqrt(Math.max(0, 1 - (1 - end) ** 2)) * (1 - off[i]));
        }
        c.beginPath();
        c.moveTo(from, base);
        for (let i = 0; i < n; i++) {
            const x = from + i * dx, next = i < n - 1 ? (tall[i] + tall[i + 1]) / 2 : tall[i];
            c.quadraticCurveTo(x, base - tall[i], i < n - 1 ? x + dx / 2 : x, base - next);
        }
        // the underside hangs over the edge a little, more where there is more
        for (let i = n - 1; i >= 0; i--) c.lineTo(from + i * dx, base + Math.min(LIP - 0.5, (tall[i] / max) * LIP * (0.25 + 1.1 * bump(i * dx + 500))));
        c.closePath();
        const shade = c.createLinearGradient(0, base - max * pile.grown, 0, base + LIP);
        shade.addColorStop(0, "#f6fafd");
        shade.addColorStop(0.55, "#dfeaf4");
        shade.addColorStop(1, "#a9c1d8");
        c.fillStyle = shade;
        c.fill();
        pile.stale = false;
    }

    function add(el, race) {
        const canvas = document.createElement("canvas");
        canvas.className = "nsws-ui-snow";
        canvas.setAttribute("aria-hidden", "true");
        // some is there already: nobody waits in a menu for a minute
        const pile = { canvas, race, w: 0, grown: race ? 0.15 : 0.4, bump: bumps(Math.random() * 100), at: performance.now(), zoom: 1 };
        measure(el, pile);
        pile.zoom = Math.max(0.5, Math.min(2, el.getBoundingClientRect().width / pile.w || 1));
        // the element's own shape would cut the snow off, so it goes next to it
        el.parentNode.appendChild(canvas);
        piles.set(el, pile);
        paint(pile);
    }

    function drop(el, pile) {
        pile.canvas.remove();
        piles.delete(el);
    }

    function look() {
        if (document.visibilityState !== "visible") return;
        const race = !!document.querySelector(".game-ui"), wanted = race ? on.race : on.menu;
        const seen = new Set();
        if (wanted) {
            for (const el of document.querySelectorAll(race ? RACE + ",#nsws-hol>.box" : MENU)) {
                if (seen.size >= MOST) break;
                if (!el.offsetWidth) continue;
                const r = el.getBoundingClientRect();
                if (r.bottom < -40 || r.top > innerHeight + 40 || r.top < 6) continue; // no room above it
                seen.add(el);
                piles.has(el) || add(el, race);
            }
        }
        const now = performance.now();
        for (const [el, pile] of piles) {
            if (!seen.has(el) || pile.canvas.parentNode !== el.parentNode) {
                drop(el, pile);
                continue;
            }
            measure(el, pile);
            const dt = Math.min(5, (now - pile.at) / 1000) / FULL_AFTER;
            pile.at = now;
            let growing = pile.grown < 1;
            pile.grown = Math.min(1, pile.grown + dt);
            for (let i = 0; i < pile.off.length; i++) if (pile.off[i] > 0) (pile.off[i] = Math.max(0, pile.off[i] - dt * 2)), (growing = true);
            pile.due = (pile.due ?? 0) + (growing ? 1 : 0);
            // a pixel takes seconds to grow
            if (pile.stale || pile.due >= 3) (pile.due = 0), paint(pile);
        }
        snowfall(!race && on.menu && on.flakes);
    }

    // Knocks the snow off around x (window pixels), or all of it.
    function shake(el, x, all) {
        const pile = piles.get(el);
        if (!pile || pile.race) return;
        const r = el.getBoundingClientRect(), scale = r.width / pile.w || 1, n = pile.off.length, dx = (pile.to - pile.from) / (n - 1);
        const mid = (x - r.left) / scale - pile.from, reach = 34;
        let lost = 0;
        for (let i = 0; i < n; i++) {
            const d = Math.abs(i * dx - mid) / reach, off = all ? 0.92 : 0.95 * Math.max(0, 1 - d * d);
            if (off <= pile.off[i] + 0.05) continue;
            lost += (off - pile.off[i]) * pile.grown;
            pile.off[i] = off;
        }
        if (lost < 1.5) return;
        paint(pile);
        if (still) return;
        const wide = all ? r.width : reach * 2 * scale, left = all ? r.left : Math.max(r.left, x - reach * scale);
        for (let i = Math.min(all ? 16 : 7, Math.ceil(lost)); i > 0; i--) {
            const clump = document.createElement("i"), size = 3 + Math.random() * 5;
            clump.className = "nsws-ui-clump";
            clump.style.width = clump.style.height = size + "px";
            clump.style.left = Math.min(r.right - size, left + Math.random() * wide) + "px";
            clump.style.top = r.top - size + "px";
            document.body.appendChild(clump);
            const fall = 50 + Math.random() * 70, side = (Math.random() - 0.5) * 30;
            clump.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${side}px,${fall}px) scale(.5)`, opacity: 0 }], { duration: 450 + Math.random() * 350, easing: "cubic-bezier(.4,0,.9,.6)" }).onfinish = () => clump.remove();
        }
    }
    const target = (e) => {
        for (let n = e.target; n?.parentNode; n = n.parentNode) if (piles.has(n)) return n;
        return null;
    };
    document.addEventListener("pointerover", (e) => {
        if (!piles.size) return;
        const el = target(e);
        if (el?.matches(".button") && !el.contains(e.relatedTarget)) shake(el, e.clientX);
    }, { passive: true });
    document.addEventListener("pointerdown", (e) => {
        const el = piles.size && target(e);
        el && el.matches(".button") && shake(el, e.clientX, true);
    }, { passive: true, capture: true });

    // Flakes over the main menu, moved by the browser's own animations.
    function snowfall(want) {
        const menu = want && !still ? document.querySelector(".menu-ui") : null;
        if (sky && sky.parentNode !== menu) (sky.remove(), (sky = null));
        if (!menu || sky) return;
        sky = document.createElement("div");
        sky.className = "nsws-ui-sky";
        sky.setAttribute("aria-hidden", "true");
        for (let i = 0; i < 34; i++) {
            const flake = document.createElement("i"), size = 2 + Math.random() * 4, takes = 9 + (6 - size) * 3 + Math.random() * 4;
            flake.style.width = flake.style.height = size + "px";
            flake.style.left = Math.random() * 104 - 4 + "%";
            flake.style.opacity = 0.35 + Math.random() * 0.45;
            flake.style.setProperty("--drift", 20 + Math.random() * 70 + "px");
            flake.style.animationDuration = takes + "s";
            flake.style.animationDelay = -Math.random() * takes + "s";
            sky.appendChild(flake);
        }
        menu.appendChild(sky);
    }

    let timer = 0;
    window.NswsUiSnow = {
        set(options) {
            on = { ...on, ...options };
            const run = on.menu || on.race;
            if (run && !timer) timer = setInterval(safely, 500);
            else if (!run && timer) (timer = clearInterval(timer) ?? 0), safely();
        },
        stats: () => ({ on, piles: [...piles.values()].map((p) => [p.canvas.parentNode?.className ?? "", p.w, +p.grown.toFixed(2)]), sky: !!sky }),
        // for tests
        grow(v) {
            for (const p of piles.values()) (p.grown = v), paint(p);
        },
    };
    function safely() {
        try {
            look();
        } catch (e) {
            // the game shows an error screen for anything thrown
            console.warn("[Holidays] UI snow:", e);
            on = { menu: false, race: false, flakes: false };
            timer = clearInterval(timer) ?? 0;
        }
    }
})();

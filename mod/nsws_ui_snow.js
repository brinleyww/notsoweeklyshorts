// Holiday snow on the menus and the race display: it settles on top of buttons and panels, brushes off where
// the cursor touches it, and rolls up into snowballs to throw.
// Each piece of UI gets one small canvas next to it, painted only while its snow is growing. mod/nsws_holidays.js turns it on.
(function () {
    "use strict";
    const MENU = ".menu-ui .main-buttons-container>.button,.menu-ui>.button-bar,.nsws-hol-card,.track-selection-ui .track>.button,#nsws-hol>.box";
    const RACE = ".game-ui>.checkpoint-ui,.speedometer-ui>.box,.timer-ui .time,.game-toolbar-ui .button-container>.button";
    const STEP = 4; // css pixels between two heights
    const ROOM = 14; // above a full pile, for snowballs that land on it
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
.nsws-ui-ball{position:fixed;left:0;top:0;z-index:9997;pointer-events:none;will-change:transform;filter:drop-shadow(0 3px 4px rgba(0,10,30,.4));}
.nsws-ui-grab,.nsws-ui-grab *{cursor:grab !important;}
.nsws-ui-hold,.nsws-ui-hold *{cursor:grabbing !important;}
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
            pile.canvas.style.height = pile.max + ROOM + LIP + "px";
            pile.stale = true;
        }
        const x = el.offsetLeft + "px", y = el.offsetTop - pile.max - ROOM + "px";
        if (pile.x !== x) pile.canvas.style.left = pile.x = x;
        if (pile.y !== y) pile.canvas.style.top = pile.y = y;
    }

    function paint(pile) {
        const { canvas, off, from, to, max, bump } = pile, n = off.length, base = max + ROOM, h = base + LIP;
        const k = Math.min(2, window.devicePixelRatio || 1) * pile.zoom, pw = Math.ceil(pile.w * k), ph = Math.ceil(h * k);
        if (canvas.width !== pw || canvas.height !== ph) (canvas.width = pw), (canvas.height = ph);
        const c = canvas.getContext("2d"), dx = (to - from) / (n - 1), tall = (pile.tall = []), full = (pile.full = []);
        c.setTransform(k, 0, 0, k, 0, 0);
        c.clearRect(0, 0, pile.w, h);
        for (let i = 0; i < n; i++) {
            const x = i * dx, end = Math.min(1, Math.min(x, to - from - x) / 16);
            full.push(max * pile.grown * (0.3 + 0.7 * bump(x)) * Math.sqrt(Math.max(0, 1 - (1 - end) ** 2)));
            tall.push(Math.min(base - 1, full[i] * (1 - off[i])));
        }
        c.beginPath();
        c.moveTo(from, base);
        for (let i = 0; i < n; i++) {
            const x = from + i * dx, next = i < n - 1 ? (tall[i] + tall[i + 1]) / 2 : tall[i];
            c.quadraticCurveTo(x, base - tall[i], i < n - 1 ? x + dx / 2 : x, base - next);
        }
        // the underside hangs over the edge a little, more where there is more
        for (let i = n - 1; i >= 0; i--) c.lineTo(from + i * dx, base + Math.min(LIP - 0.5, Math.min(1, tall[i] / max) * LIP * (0.25 + 1.1 * bump(i * dx + 500))));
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
            // what was brushed off fills up again, and what landed on it settles
            for (let i = 0; i < pile.off.length; i++) {
                const o = pile.off[i];
                if (o) (pile.off[i] = o > 0 ? Math.max(0, o - dt * 2) : Math.min(0, o + dt * 2)), (growing = true);
            }
            pile.due = (pile.due ?? 0) + (growing ? 1 : 0);
            // a pixel takes seconds to grow
            if (pile.stale || pile.due >= 3) (pile.due = 0), paint(pile);
        }
        snowfall(!race && on.menu && on.flakes);
    }

    // ---------- hands on the snow ----------

    function crumbs(count, x, y, wide, size = 4) {
        if (still) return;
        for (let i = Math.min(16, count); i > 0; i--) {
            const crumb = document.createElement("i"), d = size * (0.6 + Math.random() * 0.9);
            crumb.className = "nsws-ui-clump";
            crumb.style.width = crumb.style.height = d + "px";
            crumb.style.left = x + (Math.random() - 0.5) * wide - d / 2 + "px";
            crumb.style.top = y - d / 2 + "px";
            document.body.appendChild(crumb);
            const fall = 40 + Math.random() * 70, side = (Math.random() - 0.5) * 40;
            crumb.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${side}px,${fall}px) scale(.5)`, opacity: 0 }], { duration: 450 + Math.random() * 350, easing: "cubic-bezier(.4,0,.9,.6)" }).onfinish = () => crumb.remove();
        }
    }

    // Where a pile is on the screen now. Its snow is measured from the element's top edge up.
    function place(el, pile) {
        const r = el.getBoundingClientRect(), k = r.width / pile.w || 1, n = pile.off.length;
        return { el, pile, k, left: r.left + pile.from * k, right: r.left + pile.to * k, top: r.top, step: ((pile.to - pile.from) / (n - 1)) * k };
    }
    const places = () => [...piles].filter(([, p]) => !p.race && p.tall).map(([el, p]) => place(el, p));
    const heightAt = (q, x) => q.pile.tall[Math.round((x - q.left) / q.step)] * q.k || 0;

    // Is a circle at x, y in the snow?
    function touches(q, x, y, radius) {
        if (y - radius > q.top + 3 || y + radius < q.top - (q.pile.max + ROOM) * q.k || x + radius < q.left || x - radius > q.right) return false;
        const a = Math.max(0, Math.ceil((x - radius - q.left) / q.step)), b = Math.min(q.pile.off.length - 1, Math.floor((x + radius - q.left) / q.step));
        for (let i = a; i <= b; i++) {
            const d = q.left + i * q.step - x, tall = q.pile.tall[i] * q.k;
            if (tall > 1 && y + Math.sqrt(radius * radius - d * d) > q.top - tall) return true;
        }
        return false;
    }

    // Takes away the snow a circle reaches, and what lay on top of it. Gives back how much, in square pixels.
    function carve(q, x, y, radius) {
        if (!touches(q, x, y, radius)) return 0;
        const { off, full, tall } = q.pile;
        let taken = 0;
        for (let i = 0; i < off.length; i++) {
            const d = q.left + i * q.step - x;
            if (Math.abs(d) >= radius || full[i] < 0.3) continue;
            const stays = Math.max(0, q.top - y - Math.sqrt(radius * radius - d * d)) / q.k;
            if (stays >= tall[i]) continue;
            taken += (tall[i] - stays) * q.k * q.step;
            tall[i] = stays;
            off[i] = 1 - stays / full[i];
        }
        if (taken) q.pile.stale = true;
        return taken;
    }

    // Snow lands on a pile, in a heap.
    function heap(q, x, amount, wide) {
        const { off, full, tall, max } = q.pile, share = [];
        let sum = 0;
        for (let i = 0; i < off.length; i++) {
            const d = (q.left + i * q.step - x) / wide;
            share.push(full[i] < 0.5 ? 0 : Math.exp(-2 * d * d));
            sum += share[i];
        }
        if (!sum) return;
        for (let i = 0; i < off.length; i++) {
            if (share[i] < 0.01) continue;
            const t = tall[i] + (amount * share[i]) / sum / q.step / q.k, more = ROOM - 2;
            tall[i] = t > max ? max + more * Math.tanh((t - max) / more) : t; // rounded off where the canvas ends
            off[i] = 1 - tall[i] / full[i];
        }
        paint(q.pile);
    }

    const repaint = (list) => list.forEach((q) => q.pile.stale && paint(q.pile));

    // ---------- how a snowball looks ----------

    // Lumps on a ball, looked up by direction on the six faces of a cube: height, and which way it slopes.
    const FACE = 48;
    let lumps = null;
    function makeLumps() {
        const hash = (x, y, z) => {
            const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
            return v - Math.floor(v);
        };
        const mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
        const noise = (x, y, z) => {
            const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z), u = ease(x - a), v = ease(y - b), w = ease(z - c);
            const row = (j, k) => mix(hash(a, b + j, c + k), hash(a + 1, b + j, c + k), u);
            return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
        };
        const high = (x, y, z) => 0.55 * noise(x * 2.1 + 9, y * 2.1, z * 2.1) + 0.3 * noise(x * 4.7, y * 4.7 + 5, z * 4.7) + 0.15 * noise(x * 11, y * 11, z * 11 + 3);
        lumps = new Float32Array(6 * FACE * FACE * 4);
        for (let f = 0, o = 0; f < 6; f++)
            for (let v = 0; v < FACE; v++)
                for (let u = 0; u < FACE; u++, o += 4) {
                    const a = ((u + 0.5) / FACE) * 2 - 1, b = ((v + 0.5) / FACE) * 2 - 1, side = f & 1 ? -1 : 1;
                    const d = f < 2 ? [side, a, b] : f < 4 ? [a, side, b] : [a, b, side], l = Math.hypot(...d), [x, y, z] = d.map((n) => n / l);
                    const h = high(x, y, z), e = 0.03;
                    lumps[o] = h;
                    lumps[o + 1] = (high(x + e, y, z) - h) / e;
                    lumps[o + 2] = (high(x, y + e, z) - h) / e;
                    lumps[o + 3] = (high(x, y, z + e) - h) / e;
                }
    }

    const SUN = [-0.42, -0.72, 0.55]; // from the top left, towards you
    function shadeBall(b) {
        lumps || makeLumps();
        const k = Math.min(2, window.devicePixelRatio || 1), size = Math.ceil(BIGGEST * 2.2 * k), { node, m } = b;
        if (node.width !== size) {
            node.width = node.height = size;
            node.style.width = node.style.height = size / k + "px";
            b.image = null;
        }
        const c = node.getContext("2d"), image = (b.image ??= c.createImageData(size, size)), px = image.data;
        px.fill(0);
        const R = b.r * k, mid = size / 2, from = Math.max(0, Math.floor(mid - R - 1)), to = Math.min(size, Math.ceil(mid + R + 1));
        // the light as the turned ball sees it
        const lx = m[0] * SUN[0] + m[3] * SUN[1] + m[6] * SUN[2], ly = m[1] * SUN[0] + m[4] * SUN[1] + m[7] * SUN[2], lz = m[2] * SUN[0] + m[5] * SUN[1] + m[8] * SUN[2];
        for (let j = from; j < to; j++) {
            for (let i = from; i < to; i++) {
                const sx = (i + 0.5 - mid) / R, sy = (j + 0.5 - mid) / R, d2 = sx * sx + sy * sy;
                if (d2 > 1.05) continue;
                const sz = Math.sqrt(Math.max(0.0004, 1 - d2));
                const x = m[0] * sx + m[3] * sy + m[6] * sz, y = m[1] * sx + m[4] * sy + m[7] * sz, z = m[2] * sx + m[5] * sy + m[8] * sz;
                const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
                let f, u, v;
                if (ax >= ay && ax >= az) (f = x < 0 ? 1 : 0), (u = y / ax), (v = z / ax);
                else if (ay >= az) (f = y < 0 ? 3 : 2), (u = x / ay), (v = z / ay);
                else (f = z < 0 ? 5 : 4), (u = x / az), (v = y / az);
                const o = 4 * ((f * FACE + Math.min(FACE - 1, ((v + 1) * 0.5 * FACE) | 0)) * FACE + Math.min(FACE - 1, ((u + 1) * 0.5 * FACE) | 0));
                const h = lumps[o], bump = 0.2, nx = x - bump * lumps[o + 1], ny = y - bump * lumps[o + 2], nz = z - bump * lumps[o + 3];
                // lumps show in the outline too
                const alpha = (0.93 + 0.13 * h - Math.sqrt(d2)) * R + 0.5;
                if (alpha <= 0) continue;
                const sun = (nx * lx + ny * ly + nz * lz) / Math.sqrt(nx * nx + ny * ny + nz * nz);
                // light goes a little way into snow, so the dark side starts late and stays blue
                let l = Math.max(0, (sun + 0.35) / 1.35);
                l = 0.2 + 0.8 * l * (0.72 + 0.5 * h);
                const back = sy > 0 ? sy * sy * 0.1 : 0, q = 4 * (j * size + i);
                px[q] = 120 + 142 * l + 255 * back * 0.5;
                px[q + 1] = 150 + 110 * l + 255 * back * 0.65;
                px[q + 2] = 190 + 70 * l + 255 * back * 0.7;
                px[q + 3] = 255 * Math.min(1, alpha);
            }
        }
        c.putImageData(image, 0, 0);
        b.drawn = b.r;
        b.half = size / k / 2;
    }

    // Turns the ball by an angle round an axis: `m` is where its own axes point.
    function turnBall(b, ax, ay, az) {
        const angle = Math.hypot(ax, ay, az);
        if (angle < 0.0005) return;
        const x = ax / angle, y = ay / angle, z = az / angle, c = Math.cos(angle), s = Math.sin(angle), t = 1 - c, m = b.m, n = [];
        const q = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) n.push(q[i * 3] * m[j] + q[i * 3 + 1] * m[3 + j] + q[i * 3 + 2] * m[6 + j]);
        b.m = n;
        b.drawn = -1;
    }

    // ---------- how it moves ----------

    const BRUSH = 6, GRAVITY = 1900, BIGGEST = 42;
    let ball = null; // the one in your hand
    let spare = 0; // brushed snow not dropped as crumbs yet
    const balls = new Set();
    const radiusOf = (amount) => Math.min(BIGGEST, 1.15 * Math.sqrt(amount / Math.PI));
    function makeBall(x, y) {
        const node = document.createElement("canvas");
        node.className = "nsws-ui-ball";
        node.setAttribute("aria-hidden", "true");
        document.body.appendChild(node);
        const b = { node, x, y, vx: 0, vy: 0, amount: 0, r: 0, m: [1, 0, 0, 0, 1, 0, 0, 0, 1], drawn: -1, sink: null, shed: 0 };
        balls.add(b);
        return b;
    }
    function dropBall(b) {
        b.node.remove();
        balls.delete(b);
        if (ball === b) ball = null;
    }
    function roll(b, dx, dy, dt) {
        // mostly along the edge you see from the side, tilted a little so the front of the ball moves as well
        const r = Math.max(9, b.r);
        turnBall(b, (-0.7 * dy) / r, (0.55 * dx) / r, (0.8 * dx) / r);
        // it grows into its size instead of jumping
        b.r += (radiusOf(b.amount) - b.r) * (1 - Math.exp(-14 * dt));
    }
    function drawBall(b) {
        if (Math.abs(b.drawn - b.r) > 0.12) shadeBall(b);
        const s = b.sink ? b.sink.t : 0;
        b.node.style.transform = `translate(${b.x - b.half}px,${b.y - b.half + s * b.r * 0.9}px) scale(${1 + 0.25 * s},${1 - 0.75 * s})`;
        b.node.style.opacity = s > 0.6 ? (1 - s) / 0.4 : 1;
    }

    // Everything moves once per frame, however often the mouse reports.
    let pointer = null, brushed = null, frameId = 0, frameAt = 0;
    function wake() {
        if (frameId) return;
        frameAt = performance.now();
        frameId = requestAnimationFrame(frame);
    }
    function frame(at) {
        frameId = 0;
        const dt = Math.max(0.001, Math.min(0.04, (at - frameAt) / 1000));
        frameAt = at;
        try {
            const list = places();
            if (ball) carry(ball, list, dt);
            else if (pointer) brush(list);
            for (const b of [...balls]) if (b !== ball) b.sink ? sink(b, list, dt) : fall(b, list, dt);
            repaint(list);
        } catch (e) {
            console.warn("[Holidays] UI snow:", e);
            for (const b of [...balls]) dropBall(b);
        }
        if (balls.size) wake();
    }

    function sweep(list, from, to, radius, each) {
        const steps = Math.min(80, Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4)));
        for (let s = 1; s <= steps; s++) {
            const x = from.x + ((to.x - from.x) * s) / steps, y = from.y + ((to.y - from.y) * s) / steps;
            for (const q of list) {
                const got = carve(q, x, y, radius());
                got && each(got);
            }
        }
    }

    // In the hand: it follows the cursor with a little weight, heavier as it grows.
    function carry(b, list, dt) {
        const pull = 1 - Math.exp(-(40 - 0.4 * b.r) * dt), from = { x: b.x, y: b.y };
        b.x += (pointer.x - b.x) * pull;
        b.y += (pointer.y - b.y) * pull;
        const dx = b.x - from.x, dy = b.y - from.y, was = b.amount;
        sweep(list.filter((q) => reachable(q.el, b.over)), from, b, () => Math.max(BRUSH + 2, b.r * 0.9), (got) => (b.amount += got));
        const k = 1 - Math.exp(-22 * dt);
        b.vx += (dx / dt - b.vx) * k;
        b.vy += (dy / dt - b.vy) * k;
        roll(b, dx, dy, dt);
        // a few crumbs come loose while it picks up snow
        b.shed += b.amount - was;
        if (b.shed > 260) crumbs(2, b.x, b.y + b.r * 0.7, b.r, 3), (b.shed = 0);
        drawBall(b);
    }

    function brush(list) {
        const from = brushed ?? pointer;
        brushed = { ...pointer };
        const near = list.filter((q) => reachable(q.el, pointer.over));
        sweep(near, from, pointer, () => BRUSH, (got) => (spare += got));
        if (spare > 25) crumbs(Math.min(5, Math.floor(spare / 25)), pointer.x, pointer.y, 12, 3.5), (spare %= 25);
        setCursor(!pointer.touch && near.some((q) => touches(q, pointer.x, pointer.y, 11)) ? "nsws-ui-grab" : "");
    }

    function fall(b, list, dt) {
        const was = b.y + b.r * 0.7;
        b.vy += GRAVITY * dt;
        const dx = b.vx * dt, dy = (b.vy - (GRAVITY * dt) / 2) * dt;
        b.x += dx;
        b.y += dy;
        roll(b, dx, 0, dt);
        if (b.x < b.r || b.x > innerWidth - b.r) (b.x = Math.max(b.r, Math.min(innerWidth - b.r, b.x))), (b.vx *= -0.35);
        const low = b.y + b.r * 0.7;
        const on = b.vy > 0 && list.find((q) => b.x > q.left && b.x < q.right && was <= q.top + 3 && low >= q.top - heightAt(q, b.x));
        if (on) {
            const hard = Math.min(1, Math.hypot(b.vx * 0.5, b.vy) / 1500);
            b.y = on.top - heightAt(on, b.x) - b.r * 0.6;
            b.sink = { el: on.el, t: 0, takes: 0.32 - 0.2 * hard, wide: Math.max(10, b.r * (1.1 + 0.8 * hard)), left: b.amount * (0.95 - 0.35 * hard) };
            crumbs(Math.round(3 + hard * 13), b.x, b.y + b.r * 0.5, b.r * 2.2, 3 + b.r / 9);
        } else if (b.y - b.r > innerHeight) return dropBall(b);
        drawBall(b);
    }

    // Landed: the ball goes down into the heap it makes.
    function sink(b, list, dt) {
        const s = b.sink, q = list.find((p) => p.el === s.el), before = s.t;
        s.t = Math.min(1, s.t + dt / s.takes);
        if (!q) return dropBall(b);
        heap(q, b.x, s.left * (s.t - before), s.wide);
        if (s.t >= 1) return dropBall(b);
        drawBall(b);
    }

    // Snow under a window or another screen can't be reached.
    const SCREEN = "dialog,#nsws-hol,.menu-ui";
    const reachable = (el, over) => over?.id === "screen" || over === document.documentElement || !!over?.closest && (over.contains(el) || over.closest(SCREEN) === el.closest(SCREEN));

    let cursor = "";
    function setCursor(name) {
        if (name === cursor) return;
        cursor && document.documentElement.classList.remove(cursor);
        name && document.documentElement.classList.add(name);
        cursor = name;
    }
    function move(e) {
        if (!piles.size && !ball) return void (pointer = brushed = null);
        if (ball && e.pointerId !== ball.pointer) return;
        pointer = { x: e.clientX, y: e.clientY, over: e.target, touch: e.pointerType === "touch" };
        wake();
    }
    function down(e) {
        if (e.button || ball) return;
        const x = e.clientX, y = e.clientY, touch = e.pointerType === "touch", reach = touch ? 18 : 11;
        // one in the air can be caught
        let b = [...balls].find((c) => !c.sink && Math.hypot(c.x - x, c.y - y) < c.r + 12);
        const list = b ? [] : places().filter((q) => reachable(q.el, e.target) && touches(q, x, y, reach));
        if (b || list.length) {
            b ??= makeBall(x, y);
            for (const q of list) b.amount += carve(q, x, y, reach);
            repaint(list);
            Object.assign(b, { pointer: e.pointerId, over: e.target, vx: 0, vy: 0 });
            ball = b;
            pointer = { x, y, over: e.target, touch };
            setCursor("nsws-ui-hold");
            return wake();
        }
        // pressing a button jolts all of its snow off
        const el = piles.size && [...piles.keys()].find((n) => n.contains(e.target));
        if (!el || !el.matches(".button") || piles.get(el).race) return;
        const q = place(el, piles.get(el));
        let lost = 0;
        q.pile.off.forEach((o, i) => ((lost += q.pile.tall[i]), (q.pile.off[i] = Math.max(o, 0.92))));
        paint(q.pile);
        if (lost > 20) crumbs(14, (q.left + q.right) / 2, q.top - 3, q.right - q.left);
    }
    let noClick = 0;
    function up(e) {
        if (!ball || e.pointerId !== ball.pointer) return;
        const b = ball, fast = Math.hypot(b.vx, b.vy), most = 2300;
        ball = null;
        brushed = null;
        setCursor("");
        // rolling a ball over a button isn't pressing it
        if (e.type === "pointerup") noClick = performance.now() + 80;
        if (e.type === "pointercancel") b.vx = b.vy = 0;
        else if (fast > most) (b.vx *= most / fast), (b.vy *= most / fast);
        if (radiusOf(b.amount) < 3) return void dropBall(b);
        wake();
    }
    const safe = (f) => (e) => {
        try {
            f(e);
        } catch (err) {
            console.warn("[Holidays] UI snow:", err);
        }
    };
    addEventListener("pointermove", safe(move), { passive: true, capture: true });
    addEventListener("pointerdown", safe(down), { passive: true, capture: true });
    addEventListener("pointerup", safe(up), { passive: true, capture: true });
    addEventListener("pointercancel", safe(up), { passive: true, capture: true });
    addEventListener("click", (e) => {
        if (performance.now() > noClick) return;
        noClick = 0;
        e.stopPropagation();
        e.preventDefault();
    }, true);
    addEventListener("dragstart", (e) => ball && e.preventDefault(), true);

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
        stats: () => ({ on, piles: [...piles.values()].map((p) => [p.canvas.parentNode?.className ?? "", p.w, +p.grown.toFixed(2)]), sky: !!sky, balls: [...balls].map((b) => [Math.round(b.x), Math.round(b.y), +b.r.toFixed(1)]) }),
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

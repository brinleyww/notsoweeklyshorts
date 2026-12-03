// Green timer: the LiveSplit-style session timer streamers keep on screen. A title bar, big green digits and a
// Previous Segment row; a key ends the current segment. It counts real time up or down, keeps its value across
// reloads, and is set from Settings -> Gameplay.
(function () {
    const KEY = "nsws_green_timer";
    const SPLIT_KEY = "_greenTimerSplitKeyBind";
    const DEFAULT_SPLIT_KEY = "Numpad1";
    const DEFAULT_TITLE = "Time";
    const TICK_MS = 100;
    const SAVE_MS = 5000;
    // A longer gap between ticks means the computer slept, not that time was played.
    const MAX_GAP_MS = 90000;
    // The widget is 157 units wide and a unit is .2vh at scale 1, so its width is this share of the screen height.
    const BASE_WIDTH = 157 * .002;
    const MIN_SCALE = .5, MAX_SCALE = 4;

    // Sizes are in --u, one pixel of the 157 px wide LiveSplit layout this copies.
    const CSS = `
.nsws-green-timer{--k:1;--u:calc(var(--k) * .2vh);position:fixed;z-index:5;width:calc(157 * var(--u));background:#0f0f0f;color:#fff;font-family:"Segoe UI",Arial,sans-serif;font-weight:700;font-style:normal;line-height:1;white-space:nowrap;cursor:grab;touch-action:none;user-select:none;}
.nsws-green-timer.dragging{cursor:grabbing;}
.nsws-green-timer *{font-family:inherit;font-weight:inherit;font-style:inherit;}
.nsws-green-timer.hidden,.nsws-green-timer .hidden{display:none;}
.nsws-green-timer>div{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;padding:0 calc(3 * var(--u));}
.nsws-green-timer>.title,.nsws-green-timer>.prev{height:calc(13 * var(--u));font-size:calc(9.5 * var(--u));text-shadow:calc(.6 * var(--u)) calc(.6 * var(--u)) calc(.5 * var(--u)) rgba(0,0,0,.7);}
.nsws-green-timer>.title{background:linear-gradient(#3361d0,#1d4595 55%,#1b3870 82%,#172034 93%,#0a0d17);}
.nsws-green-timer>.title>.name{overflow:hidden;text-overflow:ellipsis;}
.nsws-green-timer>.prev{background:#161615;}
.nsws-green-timer>.clock{height:calc(31 * var(--u));justify-content:flex-end;padding-right:calc(2 * var(--u));}
.nsws-green-timer .digits{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:calc(39 * var(--u));font-variant-numeric:tabular-nums;letter-spacing:calc(-.4 * var(--u));background:linear-gradient(#6ae283 18%,#3fcb62 50%,#25aa46 84%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(calc(.7 * var(--u)) calc(.7 * var(--u)) 0 rgba(0,40,0,.8));}
.nsws-green-timer.paused .digits{background-image:linear-gradient(#c4c4c4 18%,#9a9a9a 50%,#7a7a7a 84%);filter:drop-shadow(calc(.7 * var(--u)) calc(.7 * var(--u)) 0 rgba(0,0,0,.8));}
.nsws-green-timer.done .digits{animation:nsws-green-timer-done .5s steps(1) 6;}
@keyframes nsws-green-timer-done{50%{background-image:linear-gradient(#fff,#fff);}}
.setting.nsws-green-timer-controls .button-wrapper{display:flex;align-items:center;}
.setting.nsws-green-timer-controls .value{margin:0 14px 8px;color:#3fcb62;font-size:38px;text-align:right;font-variant-numeric:tabular-nums;}
.setting.nsws-green-timer-controls .value.paused{color:#9a9a9a;}
.setting.nsws-green-timer-controls input{box-sizing:border-box;width:7em;height:48px;margin:0 6px 8px;padding:0 10px;border:none;background:rgba(0,0,0,.35);color:#fff;font-family:inherit;font-size:28px;text-align:center;}
`;

    // ms: the timer; base: what Reset goes back to; mark: the timer when the current segment began;
    // prev: how long the last segment took, or null before the first split.
    // x, y: where it was dragged to, as fractions of the room left on screen (1, 0 = top right).
    // k: the scale it was resized to; null until then, when the old Size setting still decides.
    let state = { ms: 0, base: 0, active: true, mark: 0, prev: null, title: DEFAULT_TITLE, x: 1, y: 0, k: null };
    try {
        const saved = JSON.parse(localStorage.getItem(KEY));
        if (saved && Number.isFinite(saved.ms)) {
            state = {
                ms: saved.ms,
                base: Number.isFinite(saved.base) ? saved.base : 0,
                active: saved.active !== false,
                mark: Number.isFinite(saved.mark) ? saved.mark : saved.ms,
                prev: Number.isFinite(saved.prev) ? saved.prev : null,
                title: typeof saved.title === "string" ? saved.title : DEFAULT_TITLE,
                x: Number.isFinite(saved.x) ? saved.x : 1,
                y: Number.isFinite(saved.y) ? saved.y : 0,
                k: Number.isFinite(saved.k) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, saved.k)) : null,
            };
        }
    } catch (e) {}

    let hud = null, controls = null, last = performance.now(), lastSave = last;

    function addStyle() {
        if (document.getElementById("nsws-green-timer-style")) return;
        const style = document.createElement("style");
        style.id = "nsws-green-timer-style";
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    function save() {
        lastSave = performance.now();
        try {
            localStorage.setItem(KEY, JSON.stringify(state));
        } catch (e) {}
    }

    function splitKey() {
        try {
            return localStorage.getItem(SPLIT_KEY) || DEFAULT_SPLIT_KEY;
        } catch (e) {
            return DEFAULT_SPLIT_KEY;
        }
    }

    function setting(name, fallback) {
        return window.__nswsSetting?.(name) ?? fallback;
    }

    function enabled(name) {
        return window.__nswsSettingBoolean?.(name) === true;
    }

    // LiveSplit's format: 1:58, then 1:02:03 from an hour on.
    function format(ms) {
        const n = Math.floor(Math.abs(ms) / 1000), h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), s = n % 60;
        return (ms <= -1000 ? "-" : "") + (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
    }

    // "1:30:00", "45:00" (minutes:seconds) or "90" (minutes); null when it isn't a time.
    function parse(text) {
        const t = text.trim(), negative = t.startsWith("-");
        const parts = t.replace(/^-/, "").split(":");
        if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
        const [a, b, c] = parts.map(Number);
        const seconds = parts.length === 3 ? a * 3600 + b * 60 + c : parts.length === 2 ? a * 60 + b : a * 60;
        return (negative ? -1 : 1) * seconds * 1000;
    }

    function inRace() {
        return !!document.querySelector(".game-ui:not(.hidden)");
    }

    function running() {
        if (!state.active) return false;
        const racing = inRace();
        // A paused run (the Pause key, Space by default) stops the timer too: its "Paused" screen is up, or the
        // race's menu is open.
        if (racing && (document.querySelector(".pause-screen-ui") || window.__getPlayerState?.()?.isPaused === true)) return false;
        return racing || setting("GreenTimerPause", "true") !== "true";
    }

    // The room around the timer, in pixels: a small margin kept from each screen edge.
    function room() {
        const margin = innerHeight * .015;
        return { margin, w: Math.max(1, innerWidth - hud.offsetWidth - 2 * margin), h: Math.max(1, innerHeight - hud.offsetHeight - 2 * margin) };
    }

    function place() {
        const { margin, w, h } = room();
        // Never dragged: under the CPS counter, which has the same corner.
        const cps = state.x === 1 && state.y === 0 ? document.querySelector("#_nsws-cps:not(.hidden)")?.getBoundingClientRect() : null;
        const left = Math.round(margin + state.x * w) + "px", top = Math.round(cps?.height ? cps.bottom + margin / 2 : margin + state.y * h) + "px";
        if (hud.style.left !== left) hud.style.left = left;
        if (hud.style.top !== top) hud.style.top = top;
    }

    function makeDraggable() {
        let grab = null;
        // Which corner the pointer is on, as [right, bottom] booleans, or null away from the corners.
        const cornerAt = (e, box) => {
            const reach = Math.max(10, Math.min(box.width, box.height) * .22);
            const right = e.clientX > box.right - reach, bottom = e.clientY > box.bottom - reach;
            return (right || e.clientX < box.left + reach) && (bottom || e.clientY < box.top + reach) ? [right, bottom] : null;
        };
        const setLeftTop = (left, top) => {
            const { margin, w, h } = room();
            state.x = Math.min(1, Math.max(0, (left - margin) / w));
            state.y = Math.min(1, Math.max(0, (top - margin) / h));
            place();
        };
        hud.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const box = hud.getBoundingClientRect(), corner = cornerAt(e, box);
            grab = { x: e.clientX - box.left, y: e.clientY - box.top };
            // Resizing keeps the opposite corner where it is.
            if (corner) grab.resize = { right: corner[0], bottom: corner[1], x: corner[0] ? box.left : box.right, y: corner[1] ? box.top : box.bottom, slack: corner[0] ? box.right - e.clientX : e.clientX - box.left };
            hud.setPointerCapture(e.pointerId);
            hud.classList.add("dragging");
        });
        hud.addEventListener("pointermove", (e) => {
            if (!grab) {
                const corner = cornerAt(e, hud.getBoundingClientRect());
                hud.style.cursor = corner ? (corner[0] === corner[1] ? "nwse-resize" : "nesw-resize") : "";
                return;
            }
            const r = grab.resize;
            if (!r) return setLeftTop(e.clientX - grab.x, e.clientY - grab.y);
            const width = (r.right ? e.clientX - r.x : r.x - e.clientX) + r.slack;
            state.k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, width / (BASE_WIDTH * innerHeight)));
            hud.style.setProperty("--k", state.k);
            setLeftTop(r.right ? r.x : r.x - hud.offsetWidth, r.bottom ? r.y : r.y - hud.offsetHeight);
        });
        const drop = () => {
            if (!grab) return;
            grab = null;
            hud.classList.remove("dragging");
            save();
        };
        hud.addEventListener("pointerup", drop);
        hud.addEventListener("pointercancel", drop);
        hud.addEventListener("click", (e) => e.stopPropagation());
    }

    function div(className, ...children) {
        const node = document.createElement("div");
        node.className = className;
        node.append(...children);
        return node;
    }

    function span(className, text) {
        const node = document.createElement("span");
        node.className = className;
        node.textContent = text;
        return node;
    }

    function setText(node, text) {
        if (node.textContent !== text) node.textContent = text;
    }

    function build() {
        addStyle();
        hud = div("nsws-green-timer");
        hud.name = span("name", "");
        hud.digits = span("digits", "");
        hud.prev = span("value", "");
        hud.titleRow = div("title", hud.name, span("dash", "–"));
        hud.prevRow = div("prev", span("name", "Previous Segment"), hud.prev);
        hud.append(hud.titleRow, div("clock", hud.digits), hud.prevRow);
        hud.digits.addEventListener("animationend", () => hud.classList.remove("done"));
        document.body.appendChild(hud);
        makeDraggable();
    }

    function paint() {
        const on = enabled("GreenTimer");
        const text = format(state.ms), paused = !running();
        if (on && !hud) build();
        if (hud) {
            hud.classList.toggle("hidden", !on || !!window.__PolyFX?.photo?.active || !!controls?.isConnected);
            hud.classList.toggle("paused", paused);
            const k = String(state.k ?? ({ small: .75, large: 1.5 })[setting("GreenTimerSize", "medium")] ?? 1);
            if (hud.style.getPropertyValue("--k") !== k) hud.style.setProperty("--k", k);
            hud.titleRow.classList.toggle("hidden", !enabled("GreenTimerTitle"));
            hud.prevRow.classList.toggle("hidden", !enabled("GreenTimerSegments"));
            setText(hud.name, state.title);
            setText(hud.digits, text);
            setText(hud.prev, state.prev == null ? "–" : format(state.prev));
            if (!hud.classList.contains("hidden")) place();
        }
        if (controls?.isConnected) {
            setText(controls.value, text);
            controls.value.classList.toggle("paused", paused);
            controls.toggle.textContent = state.active ? "Pause" : "Start";
        }
    }

    function tick() {
        const now = performance.now(), gap = now - last;
        last = now;
        if (enabled("GreenTimer") && running() && gap < MAX_GAP_MS) {
            const before = state.ms;
            state.ms += setting("GreenTimerCount", "up") === "down" ? -gap : gap;
            if (before > 0 && state.ms <= 0) hud?.classList.add("done");
            if (now - lastSave > SAVE_MS) save();
        }
        paint();
    }

    // Ends the current segment: Previous Segment shows how long it took and the next one starts.
    function split() {
        state.prev = Math.abs(state.ms - state.mark);
        state.mark = state.ms;
        save();
        paint();
    }

    function restart(ms) {
        state.ms = state.mark = ms;
        state.prev = null;
    }

    addEventListener("keydown", (e) => {
        if (e.repeat || window.__nswsKeyBindCapturing || !enabled("GreenTimer") || !enabled("GreenTimerSegments") || !running()) return;
        if (e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
        if (window.__nswsKeyBindings?.matches(e, splitKey())) split();
    });

    function button(text, onClick) {
        const b = document.createElement("button");
        b.className = "button";
        b.textContent = text;
        if (onClick) {
            b.addEventListener("click", () => {
                onClick();
                save();
                paint();
            });
        }
        return b;
    }

    function row(label, extraClass, ...children) {
        const p = document.createElement("p");
        p.textContent = label;
        return div("setting " + extraClass, p, div("button-wrapper", ...children));
    }

    function textInput(placeholder, maxLength, onEnter) {
        const input = document.createElement("input");
        input.type = "text";
        input.placeholder = placeholder;
        input.maxLength = maxLength;
        // Keeps typing away from the game's own key handlers (Escape would close Settings).
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") onEnter();
        });
        return input;
    }

    // The timer's own rows at the end of its Settings section: title text, split key, the value with Start/Pause
    // and Reset, and Set.
    function mountControls(host) {
        addStyle();
        const title = textInput(DEFAULT_TITLE, 24, () => title.blur());
        title.value = state.title;
        title.addEventListener("input", () => {
            state.title = title.value;
            save();
        });
        const key = button("");
        window.__nswsKeyBindings?.bind(key, splitKey, (binding) => {
            try {
                localStorage.setItem(SPLIT_KEY, binding);
            } catch (e) {}
        });
        const value = span("value", "");
        const toggle = button("Pause", () => state.active = !state.active);
        const reset = button("Reset", () => restart(state.base));
        const input = textInput("h:mm:ss", 10, () => set.click());
        const set = button("Set", () => {
            const ms = parse(input.value);
            if (ms == null) return;
            state.base = ms;
            restart(ms);
            input.value = "";
        });
        const timerRow = row("Timer", "nsws-green-timer-controls", value, toggle, reset);
        host.append(
            row("Title text", "nsws-green-timer-controls", title),
            row("Split key", "key-binding", key),
            timerRow,
            row("Set timer to", "nsws-green-timer-controls", input, set));
        controls = Object.assign(timerRow, { value, toggle });
        paint();
    }

    setInterval(tick, TICK_MS);
    addEventListener("pagehide", save);

    window.__nswsGreenTimer = { mountControls, key: splitKey };
})();

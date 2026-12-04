// Keyboard macro and auto clicker detection. Nobody is locked out: a hit tags this race session's leaderboard uploads
// (nswsMacro=<reason>), and the Worker, which also checks the run's own inputs (proxy/src/macro.js), lists them under
// Suspicious runs for the owner. A page can't see whether input was injected, so this only judges timing. The limits sit
// far past the most machine-like real runs on the boards (PROXY.md, "Macro flags").
(function () {
    const MAX_GAP_MS = 1000, HISTORY = 60;
    const SPEED_TAPS = 20, SPEED_MS = 40;
    const CLICK_SPEED_TAPS = 60, CLICK_SPEED_MS = 10;
    const TINY_HOLD_MS = 5, TINY_HOLDS = 8;
    // A 125 Hz keyboard snaps a steady finger onto an 8 ms grid, so a lower share than this can catch a person.
    const SAME_TAPS = 30, SAME_MS = 1.5, SAME_SHARE = 0.9;
    const STEADY_TAPS = 40, STEADY_SD_MS = 1.5;
    // One input off for this long is a key repeat sent as a release and press, not a tap.
    const NO_RELEASE_MS = 1;
    const LATE_EVENT_MS = 200, STALL_MS = 250;
    const SCRIPT_KEYS = 8;
    const REPLAY_TOGGLES = 30, REPLAY_MEDIAN_MS = 4, REPLAY_P90_MS = 12, REPLAY_KEPT = 6;
    const DRIVE_BINDS = [0, 1, 2, 3];

    const mean = w => w.reduce((a, b) => a + b, 0) / w.length;
    function sameShare(w) {
        let best = 0;
        for (const c of w) {
            let n = 0;
            for (const x of w) Math.abs(x - c) <= SAME_MS && n++;
            best = Math.max(best, n);
        }
        return best / w.length;
    }
    // Trimmed, so one hitch can't hide a metronome.
    function steadySd(w) {
        const cut = Math.floor(w.length / 10), t = [...w].sort((a, b) => a - b).slice(cut, w.length - cut), m = mean(t);
        return Math.sqrt(t.reduce((a, b) => a + (b - m) ** 2, 0) / t.length);
    }

    function judge(s, click) {
        const g = s.gaps, n = g.length;
        if (click) {
            if (n >= CLICK_SPEED_TAPS && mean(g.slice(-CLICK_SPEED_TAPS)) < CLICK_SPEED_MS) return "click";
        } else {
            if (n >= SPEED_TAPS && mean(g.slice(-SPEED_TAPS)) < SPEED_MS) return "speed";
            if (s.tiny >= TINY_HOLDS) return "hold";
        }
        if (n >= SAME_TAPS && sameShare(g.slice(-SAME_TAPS)) >= SAME_SHARE) return "metronome";
        if (n >= STEADY_TAPS && steadySd(g.slice(-STEADY_TAPS)) <= STEADY_SD_MS) return "metronome";
        return null;
    }

    const inputs = new Map();
    const inputOf = id => inputs.get(id) ?? inputs.set(id, { down: false, downAt: 0, upAt: -1e9, pressAt: null, gaps: [], tiny: 0 }).get(id);
    const forget = () => inputs.clear();

    function press(id, at, click) {
        const s = inputOf(id);
        // A pointer's release can be lost outside the window.
        if (s.down && !click) return;
        s.down = true;
        // Stays down as far as the streak goes, so its hold keeps growing.
        if (at - s.upAt <= NO_RELEASE_MS) return;
        s.downAt = at;
        if (null != s.pressAt) {
            const gap = at - s.pressAt;
            if (gap > MAX_GAP_MS) s.gaps = [], s.tiny = 0;
            else s.gaps.push(gap), s.gaps.length > HISTORY && s.gaps.shift();
        }
        s.pressAt = at;
        const reason = judge(s, click);
        reason && flag(reason);
    }
    function release(id, at, click) {
        const s = inputOf(id);
        if (!s.down) return;
        s.down = false;
        s.upAt = at;
        s.tiny = at - s.downAt <= TINY_HOLD_MS ? s.tiny + 1 : 0;
        if (!click && s.tiny >= TINY_HOLDS) flag("hold");
    }

    // Attempts on a track, kept until the page closes. Each is a key's toggle times since the attempt's first toggle.
    const attempts = new Map();
    let attempt = null, wasStarted = false;
    function newAttempt() {
        if (attempt && attempt.count >= REPLAY_TOGGLES && null != attempt.track) {
            const kept = attempts.get(attempt.track) ?? attempts.set(attempt.track, []).get(attempt.track);
            kept.push(attempt);
            kept.length > REPLAY_KEPT && kept.shift();
        }
        attempt = null;
    }
    function matches(a, b) {
        const devs = [];
        for (const [code, times] of a.keys) {
            const other = b.keys.get(code);
            if (!other) continue;
            for (let i = 0, n = Math.min(times.length, other.length); i < n; i++) devs.push(times[i] - other[i]);
        }
        if (devs.length < REPLAY_TOGGLES) return false;
        devs.sort((x, y) => x - y);
        const shift = devs[devs.length >> 1], abs = devs.map(d => Math.abs(d - shift)).sort((x, y) => x - y);
        return abs[abs.length >> 1] <= REPLAY_MEDIAN_MS && abs[Math.floor(abs.length * 0.9)] <= REPLAY_P90_MS;
    }
    function noteToggle(code, at) {
        const state = window.__getPlayerState?.();
        const started = !!state?.hasStarted?.();
        wasStarted && !started && newAttempt();
        wasStarted = started;
        if (!attempt) attempt = { track: window.__getCurrentTrack?.()?.getId?.()?.toString?.() ?? null, t0: at, count: 0, keys: new Map() };
        const times = attempt.keys.get(code) ?? attempt.keys.set(code, []).get(code);
        times.push(at - attempt.t0);
        attempt.count++;
        if (attempt.count >= REPLAY_TOGGLES && attempt.count % 10 === 0) {
            for (const old of attempts.get(attempt.track) ?? []) {
                if (matches(attempt, old)) return flag("replay");
            }
        }
    }

    // ---- Flagging ----

    let controls = null;
    // Set in a race session and cleared when the next one starts; every upload until then carries it.
    let flagged = null;
    function flag(reason) {
        forget();
        if (flagged) return;
        flagged = reason;
        console.warn("Macro check: " + reason + " (this session's uploads are flagged for review)");
    }
    // Where the old 5 minute lockout kept its end time.
    try {
        localStorage.removeItem("_nswsMacroLock");
    } catch (e) {}

    // ---- Input ----

    const typing = e => e.target instanceof Element && e.target.matches("input,textarea,select,[contenteditable],[contenteditable] *");
    function isDriveKey(code) {
        const s = window.__nswsKeyBindings?.settings?.();
        return !!s && DRIVE_BINDS.some(b => s.getKeyBindings(b)?.some(k => k && (k === code || k.endsWith("+" + code))));
    }
    let scripted = 0;
    addEventListener("keydown", e => {
        if (!controls || !e.code || typing(e)) return;
        if (!e.isTrusted) {
            e.repeat || !isDriveKey(e.code) || ++scripted < SCRIPT_KEYS || flag("script");
            return;
        }
        if (e.repeat) return;
        if (performance.now() - e.timeStamp > LATE_EVENT_MS) return void forget();
        noteToggle(e.code, e.timeStamp);
        press("key:" + e.code, e.timeStamp, false);
    }, true);
    addEventListener("keyup", e => {
        if (!e.isTrusted || !e.code) return;
        if (controls && !typing(e)) noteToggle(e.code, e.timeStamp);
        release("key:" + e.code, e.timeStamp, false);
    }, true);
    addEventListener("pointerdown", e => {
        if (!e.isTrusted || typing(e)) return;
        if (performance.now() - e.timeStamp > LATE_EVENT_MS) return void forget();
        press("ptr:" + e.pointerType + ":" + e.button, e.timeStamp, true);
    }, true);
    addEventListener("pointerup", e => {
        e.isTrusted && release("ptr:" + e.pointerType + ":" + e.button, e.timeStamp, true);
    }, true);
    addEventListener("blur", forget);
    addEventListener("pagehide", forget);
    document.addEventListener("visibilitychange", forget);
    // A freeze delivers everything pressed during it at once, which looks like impossible speed.
    let frameAt = 0;
    (function frame(t) {
        frameAt && t - frameAt > STALL_MS && forget();
        frameAt = t;
        requestAnimationFrame(frame);
    })(0);

    window.__nswsMacro = {
        controls(c) {
            controls = c;
            scripted = 0;
            flagged = null;
            newAttempt();
            wasStarted = false;
            forget();
        },
        controlsGone(c) {
            c === controls && (controls = null, newAttempt());
        },
        locked: () => false,
        // Workers from before flagging answered a flagged upload with 423.
        refused() {},
        tag: () => flagged ? "&nswsMacro=" + flagged : ""
    };
})();

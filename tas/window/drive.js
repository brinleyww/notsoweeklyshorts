// "Drive" in the inputs part: the watched car driven by you, in slow motion (the game's side is tas/tas-drive.js).
(() => {
    "use strict";
    const $ = (id) => document.getElementById(id);
    const bridge = window.tasBridge, E = window.TASEditor;
    const send = (what, more) => bridge.send({ type: "drive", do: what, ...more });
    const NAMES = { forward: "Forward", left: "Left", back: "Backward", right: "Right", reset: "Reset to checkpoint", save: "Stop and keep", restart: "Restart the drive" };
    let asking = null, state = null;

    function start(where) {
        if (!E.state.car) return;
        if (E.ta.value !== E.state.car.applied) E.actions.apply();
        send("start", { where });
        bridge.focusGame();
    }
    $("driveEnd").addEventListener("click", () => start("end"));
    $("driveHere").addEventListener("click", () => start("here"));
    $("driveKeep").addEventListener("click", () => send("stop", { keep: true }));
    $("driveDrop").addEventListener("click", () => send("stop"));
    $("driveUndo").addEventListener("click", () => send("undo"));
    $("driveOwn").addEventListener("click", () => send("key"));
    const speed = $("driveSpeed");
    const shown = () => ($("driveSpeedSay").textContent = speed.value + "%");
    speed.addEventListener("input", () => {
        shown();
        send("speed", { speed: +speed.value });
    });
    speed.addEventListener("change", () => {
        speed.blur();
        if (state?.phase) bridge.focusGame();
    });

    window.addEventListener("keydown", (e) => {
        if (!asking) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code && e.code !== "Escape") send("key", { name: asking, code: e.code });
        asking = null;
        if (state) paint(state);
    }, true);

    function paint(s) {
        state = s;
        const on = !!s.phase, label = Object.fromEntries(s.keys.map((k) => [k.name, k.label]));
        if (document.activeElement !== speed) speed.value = s.speed;
        shown();
        for (const id of ["driveEnd", "driveHere"]) $(id).hidden = on;
        for (const id of ["driveKeep", "driveDrop"]) $(id).hidden = !on;
        $("driveUndo").hidden = !s.undo;
        $("driveOwn").hidden = !s.own;
        $("driveHint").textContent = (on ? { wait: "Taking the car there…", ready: "The car waits. Press a key to drive.", going: "You are driving.", finished: "Finished. Keep it or restart." }[s.phase] + " " : "")
            + label.save + " saves, " + label.restart + " restarts.";
        $("driveKeys").replaceChildren(...["forward", "left", "back", "right", "reset", "save", "restart"].flatMap((name) => {
            const text = document.createElement("span"), b = document.createElement("button");
            text.textContent = NAMES[name];
            b.textContent = asking === name ? "Press a key…" : label[name];
            b.addEventListener("click", () => ((asking = asking === name ? null : name), paint(state)));
            return [text, b];
        }));
    }
    bridge.onMessage((m) => {
        if (m.type === "drive") paint(m);
        $("drive").classList.toggle("none", !E.state.car);
    });
})();

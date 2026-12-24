// The menu's holiday bells: pointing at a new button plays the next note of a carol. Jingle Bells, Deck the Halls and
// Auld Lang Syne (all long in the public domain), one after the other.
(function () {
    "use strict";
    const SEMIS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const midi = (s) => SEMIS[s[0]] + (s[1] === "#" ? 1 : 0) + 12 * (+s.slice(-1) + 1);

    // note:beats. The buttons set the pace, so only the notes count.
    const JINGLE = `E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2
        E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4`;
    const DECK_A = "G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 ";
    const DECK = DECK_A + DECK_A + "D5:1.5 E5:.5 F5:1 D5:1 E5:1.5 F5:.5 G5:1 D5:1 E5:.5 F#5:.5 G5:1 A5:.5 B5:.5 C6:1 B5:1 A5:1 G5:2 " +
        "G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5:1 D5:1 C5:2";
    const AULD = "C5:1.5 C5:.5 C5:1 E5:1 D5:1.5 C5:.5 D5:1 E5:1 C5:1.5 C5:.5 E5:1 G5:1 A5:3 A5:1 G5:1.5 E5:.5 E5:1 C5:1 D5:1.5 C5:.5 D5:1 E5:1 C5:1.5 A4:.5 A4:1 G4:1 C5:4";
    const NOTES = [JINGLE, DECK, AULD].flatMap((tune) => tune.trim().split(/\s+/).map((n) => midi(n.split(":")[0]) + 12));

    let audio = null, volume = 0, next = 0, last = null, rangAt = 0;

    function bell(n) {
        const ctx = audio.context, t = ctx.currentTime, f = hz(n), out = ctx.createGain();
        out.gain.value = 0.32 * volume;
        out.connect(audio.destinationMaster);
        // the strike's overtones die away before the note does
        for (const [ratio, type, peak, hold] of [[1, "sine", 0.34, 1.6], [0.5, "sine", 0.12, 1.2], [2.756, "sine", 0.09, 0.55], [5.4, "sine", 0.035, 0.2], [2, "triangle", 0.05, 0.4]]) {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = type;
            o.frequency.value = f * ratio;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(peak, t + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0004, t + hold);
            o.connect(g).connect(out);
            o.start(t);
            o.stop(t + hold + 0.02);
        }
        setTimeout(() => out.disconnect(), 2000);
    }

    document.addEventListener("pointerover", (e) => {
        const button = e.target.closest?.("button, .button");
        if (!button || button === last || button.disabled) return;
        last = button;
        // Before the first click the browser holds sound back; notes asked for then would all ring at once later.
        if (!audio || !(volume > 0) || audio.context?.state !== "running" || !audio.destinationMaster) return;
        const now = performance.now();
        if (now - rangAt < 45) return;
        rangAt = now;
        bell(NOTES[next]);
        next = (next + 1) % NOTES.length;
    }, { capture: true, passive: true });

    window.__nswsHolidayMusic = {
        // The game's audio while the bells may ring, null while they may not.
        set(a, v) {
            audio = a;
            volume = v;
        },
        state: () => ({ on: !!audio, volume, next, sound: audio?.context?.state }),
    };
})();

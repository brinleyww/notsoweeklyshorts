// The menu's holiday music: Jingle Bells, Deck the Halls and Auld Lang Syne (all long in the public domain) on bells,
// written as notes and rendered once into a buffer that loops, so there is no sound file to download.
(function () {
    "use strict";
    const BPM = 116, BEAT = 60 / BPM, RATE = 32000;
    const SEMIS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const midi = (s) => SEMIS[s[0]] + (s[1] === "#" ? 1 : 0) + 12 * (+s.slice(-1) + 1);

    // note:beats, "-" rests. Four beats a bar.
    const JINGLE = `E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2
        E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4`;
    const DECK_A = "G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2 ";
    const DECK = DECK_A + DECK_A + "D5:1.5 E5:.5 F5:1 D5:1 E5:1.5 F5:.5 G5:1 D5:1 E5:.5 F#5:.5 G5:1 A5:.5 B5:.5 C6:1 B5:1 A5:1 G5:2 " +
        "G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5:1 D5:1 C5:2";
    const AULD = "C5:1.5 C5:.5 C5:1 E5:1 D5:1.5 C5:.5 D5:1 E5:1 C5:1.5 C5:.5 E5:1 G5:1 A5:3 A5:1 G5:1.5 E5:.5 E5:1 C5:1 D5:1.5 C5:.5 D5:1 E5:1 C5:1.5 A4:.5 A4:1 G4:1 C5:4";
    // two chords a bar, or one
    const CHORDS = `C C C C F C D G C C C C F C G C | C C G/C G/C C C G/C G/C G C/G D/G G C C F/C G/C | C G C F C G F/G C`.split("|").map((p) => p.trim().split(/\s+/));
    const TRIADS = { C: [48, 52, 55], D: [50, 54, 57], F: [53, 57, 60], G: [43, 47, 50] };

    const TAIL = 2; // seconds a bar rings on
    let impulse = null, hissing = null;

    // One bar's notes ([time, kind, ...]) as sound. A graph with every note of the medley in it takes half a minute to
    // render, since each one costs time for the whole length; a bar at a time is quick.
    function renderBar(notes) {
        const ctx = new OfflineAudioContext(2, Math.ceil((4 * BEAT + TAIL) * RATE), RATE);
        const out = ctx.createGain();
        out.gain.value = 0.42;
        out.connect(ctx.destination);
        // a short bright room
        if (!impulse) {
            impulse = ctx.createBuffer(2, RATE * 1.3, RATE);
            for (let c = 0; c < 2; c++) {
                const d = impulse.getChannelData(c);
                for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2);
            }
            hissing = ctx.createBuffer(1, RATE, RATE);
            const n = hissing.getChannelData(0);
            for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
        }
        const room = ctx.createConvolver();
        room.buffer = impulse;
        const wet = ctx.createGain();
        wet.gain.value = 0.16;
        room.connect(wet).connect(out);

        const tone = (t, f, type, peak, hold, pan, send) => {
            const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
            o.type = type;
            o.frequency.value = f;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(peak, t + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0004, t + hold);
            p.pan.value = pan;
            o.connect(g).connect(p).connect(out);
            if (send) p.connect(room);
            o.start(t);
            o.stop(t + hold + 0.02);
        };
        const bell = (t, n, loud, pan) => {
            const f = hz(n);
            tone(t, f, "sine", 0.34 * loud, 1.3, pan, true);
            tone(t, f * 2.756, "sine", 0.1 * loud, 0.55, pan, true);
            tone(t, f * 5.4, "sine", 0.045 * loud, 0.2, pan, true);
            tone(t, f * 2, "triangle", 0.06 * loud, 0.4, pan, false);
        };
        const hiss = (t, freq, q, peak, hold, pan) => {
            const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
            s.buffer = hissing;
            f.type = "bandpass";
            f.frequency.value = freq;
            f.Q.value = q;
            g.gain.setValueAtTime(peak, t);
            g.gain.exponentialRampToValueAtTime(0.0004, t + hold);
            p.pan.value = pan;
            s.connect(f).connect(g).connect(p).connect(out);
            s.start(t, Math.random() * 0.5, hold + 0.05);
        };
        const kick = (t) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.setValueAtTime(130, t);
            o.frequency.exponentialRampToValueAtTime(44, t + 0.1);
            g.gain.setValueAtTime(0.55, t);
            g.gain.exponentialRampToValueAtTime(0.0004, t + 0.24);
            o.connect(g).connect(out);
            o.start(t);
            o.stop(t + 0.26);
        };

        const play = { tone, bell, hiss, kick };
        for (const [t, kind, ...rest] of notes) play[kind](t, ...rest);
        return ctx.startRendering();
    }

    function score() {
        const bars = [];
        const put = (t, kind, ...rest) => {
            const i = Math.floor(t / (4 * BEAT) + 1e-6);
            (bars[i] ??= []).push([Math.max(0, t - i * 4 * BEAT), kind, ...rest]);
        };
        let bar = 0;
        [JINGLE, DECK, AULD].forEach((tune, part) => {
            const start = bar * 4 * BEAT, quiet = part === 2;
            let beat = 0;
            for (const token of tune.trim().split(/\s+/)) {
                const [name, length] = token.split(":"), n = midi(name), t = start + beat * BEAT;
                put(t, "bell", n + (quiet ? 0 : 12), quiet ? 1 : 0.8, 0.12);
                put(t, "bell", n, 0.7, -0.12);
                beat += +length;
            }
            CHORDS[part].forEach((pair, i) => {
                const halves = pair.includes("/") ? pair.split("/") : [pair, pair], at = start + i * 4 * BEAT;
                halves.forEach((name, h) => {
                    const c = TRIADS[name], t = at + h * 2 * BEAT;
                    put(t, "tone", hz(c[0] - 12), "triangle", 0.42, 0.75, 0, false);
                    put(t + BEAT, "tone", hz(c[0] - (h ? 5 : 12)), "triangle", 0.3, 0.5, 0, false);
                    for (let k = 0; k < 4; k++) put(t + (k * BEAT) / 2, "tone", hz(c[[0, 1, 2, 1][k]] + 12), "triangle", 0.085, 0.3, k % 2 ? 0.45 : -0.45, true);
                });
                for (let k = 0; k < 8; k++) {
                    // sleigh bells
                    const t = at + (k * BEAT) / 2;
                    put(t, "hiss", 7800, 5, k % 2 ? 0.1 : 0.2, 0.09, 0.3);
                    put(t + 0.012, "hiss", 5600, 9, k % 2 ? 0.05 : 0.11, 0.12, 0.3);
                }
                if (quiet) return;
                for (const k of [0, 2]) put(at + k * BEAT, "kick");
                for (const k of [1, 3]) put(at + k * BEAT, "hiss", 1900, 0.8, 0.2, 0.13, -0.05);
            });
            bar += CHORDS[part].length;
        });
        return bars;
    }

    async function render() {
        const bars = score(), step = Math.round(4 * BEAT * RATE), all = new AudioBuffer({ numberOfChannels: 2, length: step * bars.length, sampleRate: RATE });
        for (let i = 0; i < bars.length; i++) {
            const part = await renderBar(bars[i]);
            for (let c = 0; c < 2; c++) {
                const from = part.getChannelData(c), to = all.getChannelData(c);
                // the last bars ring on over the first, so the loop has no gap
                for (let k = 0, at = i * step; k < from.length; k++, at++) to[at % to.length] += from[k];
            }
        }
        let peak = 0.001;
        for (let c = 0; c < 2; c++) for (const v of all.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
        for (let c = 0; c < 2; c++) {
            const d = all.getChannelData(c);
            for (let i = 0; i < d.length; i++) d[i] *= 0.9 / peak;
        }
        return all;
    }

    let rendered = null;
    let started = false;
    // The buffer once it is rendered, null until then.
    window.__nswsHolidayMusic = {
        buffer() {
            if (!started) {
                started = true;
                // A browser that can't do it keeps the stock theme.
                const go = () => Promise.resolve().then(render).then((b) => (rendered = b), () => (rendered = undefined));
                window.requestIdleCallback ? requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 500);
            }
            return rendered;
        },
    };
})();

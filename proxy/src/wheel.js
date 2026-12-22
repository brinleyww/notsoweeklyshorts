// Runs driven with a steering wheel. The page turns the wheel's angle into taps and holds (mod/nsws_wheel.js) and saves
// the angle in the recording, as one more channel after the physics version (Recording.wheelChannel in main.bundle.js).
// Those taps look like a macro, so the macro and input checks leave out steering, but only when the presses are what
// that wheel would have made. Accelerate and brake are always judged.
// A controller's stick steers the same way and is saved as a wheel whose full steering is STICK_FULL (no wheel setting can
// be that number), so it is checked just as a wheel is; `stick` tells the two apart.

const DRIVING_AND_ROCKET = 12;
const RIGHT = 1;
const LEFT = 3;
// As in mod/nsws_wheel.js: the default dead zone, and the turn from which the key is simply held.
const DEAD = 3;
const HOLD_AT = 0.93;
const WINDOW_MS = 1000;
const STEP_MS = 250;
const SAMPLE_MS = 10;
// How far the presses may be from the wheel, as a share of all the steering in the run.
const MAX_OFF = 0.35;
// Or in ms per second, for a run that hardly steers: the smallest turns still tap a tenth of the time.
const MAX_OFF_MS = 100;
const MAX_BYTES = 4_000_000;
// As window.__nswsStick.FULL in mod/nsws_wheel.js.
export const STICK_FULL = 501;
export const STEERING_CHANNELS = new Set([RIGHT, LEFT]);

function readChannels(raw) {
    const out = [];
    for (let at = 0; at + 3 <= raw.length;) {
        const n = raw[at] | raw[at + 1] << 8 | raw[at + 2] << 16;
        at += 3;
        if (at + 3 * n > raw.length) return null;
        const deltas = new Array(n);
        for (let i = 0; i < n; i++, at += 3) deltas[i] = raw[at] | raw[at + 1] << 8 | raw[at + 2] << 16;
        out.push(deltas);
    }
    return out;
}

function toggles(deltas) {
    let t = 0;
    return deltas.map((d) => t += d);
}

// ms the key was down between a and b.
function heldIn(times, a, b) {
    let ms = 0;
    for (let i = 0; i < times.length && times[i] < b; i += 2) ms += Math.max(0, Math.min(b, times[i + 1] ?? b) - Math.max(a, times[i]));
    return ms;
}

function turnOf(deg, full) {
    if (Math.abs(deg) <= DEAD) return 0;
    const d = Math.min(1, (Math.abs(deg) - DEAD * 0.6) / Math.max(1, full - DEAD * 0.6));
    return Math.sign(deg) * (d >= HOLD_AT ? 1 : d);
}

// null: no wheel or steering stick in this recording. ok: the steering is what it makes. off: how far from it (0 = exactly).
// stick: a controller's stick, not a wheel.
export function wheelIn(raw) {
    const channels = readChannels(raw);
    const wheel = channels?.[DRIVING_AND_ROCKET + 1];
    if (!wheel || wheel.length < 2) return null;
    const full = wheel[0];
    const points = [];
    let t = 0;
    for (let i = 1; i < wheel.length; i++) points.push([t += wheel[i] >>> 12, (wheel[i] & 4095) - 2048]);
    const right = toggles(channels[RIGHT]), left = toggles(channels[LEFT]);
    const end = Math.max(points[points.length - 1][0], right[right.length - 1] ?? 0, left[left.length - 1] ?? 0);
    const stick = full === STICK_FULL;
    if (!(full >= 20 && full <= 900) || end > 1_200_000) return { ok: false, off: 1, points: points.length, stick };

    // want[i]: the summed turn over the first i samples.
    const want = [0];
    for (let at = 0, p = 0; at <= end + SAMPLE_MS; at += SAMPLE_MS) {
        while (p + 1 < points.length && points[p + 1][0] <= at) p++;
        const [t0, d0] = points[p], next = points[p + 1];
        const deg = !next || at <= t0 ? d0 : d0 + (next[1] - d0) * (at - t0) / (next[0] - t0);
        want.push(want[want.length - 1] + turnOf(deg, full) * SAMPLE_MS);
    }
    let apart = 0, all = 0, windows = 0;
    for (let a = 0; a === 0 || a + WINDOW_MS <= end; a += STEP_MS) {
        const b = Math.min(end, a + WINDOW_MS);
        const pressed = heldIn(right, a, b) - heldIn(left, a, b);
        const asked = want[Math.min(want.length - 1, Math.round(b / SAMPLE_MS))] - want[Math.round(a / SAMPLE_MS)];
        windows++;
        apart += Math.abs(pressed - asked);
        all += Math.max(Math.abs(pressed), Math.abs(asked));
    }
    const off = all ? apart / all : 0;
    return { ok: off <= MAX_OFF || apart / windows <= MAX_OFF_MS, off: Math.round(off * 100) / 100, points: points.length, stick };
}

export async function wheelOf(recording) {
    try {
        const bytes = Uint8Array.from(atob(recording.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
        const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
        const parts = [];
        let size = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > MAX_BYTES) {
                await reader.cancel();
                return null;
            }
            parts.push(value);
        }
        const raw = new Uint8Array(size);
        let at = 0;
        for (const p of parts) {
            raw.set(p, at);
            at += p.length;
        }
        return wheelIn(raw);
    } catch {
        return null;
    }
}

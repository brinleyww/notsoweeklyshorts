// 2026 Wrapped (PROXY.md "2026 Wrapped"): a player's year in numbers, for mod/nsws_wrapped.js. Accounts keeps the rows;
// this is the arithmetic. Nothing here may count driving from 2027.
export const YEAR = 2026;
export const YEAR_END = Date.UTC(2027, 0, 1);
const LAST_DAY = "2026-12-31";
const DAY_MS = 86_400_000;

// The site's totals and the "top N%" steps come from one scan of every account, kept this long. The first scan after the
// year ends is made at once, and once a scan was made FINAL_AFTER_MS after the end, there are no more.
export const SITE_TTL_MS = 6 * 3600_000;
export const FINAL_AFTER_MS = 3 * DAY_MS;
// Fewer players than this and a "top N%" says nothing.
const TOP_MIN_PLAYERS = 20;
const TOP_TRACKS = 5;

export function yearOver(now = Date.now()) {
    return now >= YEAR_END;
}

export async function wrappedKey(userId) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("wrapped26:" + userId));
    return Array.from(new Uint8Array(digest).subarray(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The part of a grind/sync batch driven in 2026. Days are the player's own dates, so a batch with no 2027 day in it is all
// 2026, even one from Hawaii or one sent days later. In a mixed one, only tracks last driven before the end are surely
// 2026. Null when there is nothing of 2026 in it.
export function batchOf2026(add) {
    const tracks = Object.entries(add?.t ?? {});
    const days = Object.keys(add?.d ?? {});
    const old = days.filter((day) => day <= LAST_DAY);
    if (days.length ? old.length === days.length : tracks.every(([, e]) => e?.l < YEAR_END)) return add;
    const t = Object.fromEntries(tracks.filter(([, e]) => e?.l < YEAR_END));
    if (!old.length && !Object.keys(t).length) return null;
    return { t, d: Object.fromEntries(old.map((day) => [day, add.d[day]])) };
}

const round = (seconds) => Math.round(seconds);

export function grindSums(grind) {
    const sums = { seconds: 0, attempts: 0, finishes: 0, resets: 0, respawns: 0, pbs: 0, tracks: 0 };
    for (const row of Object.values(grind.t ?? {})) {
        sums.seconds += row.t ?? 0;
        sums.attempts += row.a ?? 0;
        sums.finishes += row.f ?? 0;
        sums.resets += row.r ?? 0;
        sums.respawns += row.s ?? 0;
        sums.pbs += row.p ?? 0;
        if (row.a) sums.tracks++;
    }
    sums.seconds = round(sums.seconds);
    return sums;
}

function daysOf(grind) {
    const days = Object.keys(grind.d ?? {}).filter((day) => day <= LAST_DAY && grind.d[day] > 0).sort();
    let best = null;
    let streak = 0;
    let run = 0;
    let before = null;
    for (const day of days) {
        const at = Date.parse(day);
        run = at - before === DAY_MS ? run + 1 : 1;
        before = at;
        streak = Math.max(streak, run);
        if (!best || grind.d[day] > best[1]) best = [day, grind.d[day]];
    }
    return best && { n: days.length, best: [best[0], round(best[1])], streak };
}

// A track's PBs, only those that beat every one before (two devices can each have had their own best).
function realPbs(row) {
    let best = Infinity;
    return (row.h ?? []).filter((pb) => pb[1] < best && ((best = pb[1]), true));
}

// What a grind row comes to, for the player's own page: small enough to keep beside the row once the year is over.
// Null when the row holds no attempt.
export function grindSummary(grind) {
    const sums = grindSums(grind);
    if (!sums.attempts) return null;
    let stubborn = null;
    let climb = null;
    const rows = Object.entries(grind.t).map(([id, row]) => ({ id, name: row.n ?? "", row }));
    for (const { id, name, row } of rows) {
        const pbs = realPbs(row);
        for (let i = 1; i < pbs.length; i++) {
            // Once a long list is cut, what is between its first PB and its second is gone.
            if (i === 1 && (row.p ?? 0) > row.h.length) continue;
            const attempts = pbs[i][2] - pbs[i - 1][2];
            const seconds = round(pbs[i][3] - pbs[i - 1][3]);
            if (attempts > 1 && seconds >= 0 && attempts > (stubborn?.attempts ?? 0)) stubborn = { id, name, attempts, seconds, best: pbs[i][1] };
        }
        if (pbs.length < 2) continue;
        const [first, last] = [pbs[0][1], pbs[pbs.length - 1][1]];
        if (first - last > (climb ? climb.first - climb.last : 0)) climb = { id, name, first, last, pbs: Math.max(row.p ?? 0, pbs.length) };
    }
    const top = rows.filter(({ row }) => row.a).sort((a, b) => (b.row.t ?? 0) - (a.row.t ?? 0)).slice(0, TOP_TRACKS)
        .map(({ id, name, row }) => ({ id, name, seconds: round(row.t ?? 0), attempts: row.a, finishes: row.f ?? 0, resets: row.r ?? 0, best: row.b ?? null }));
    return { since: grind.since, ...sums, days: daysOf(grind) ?? { n: 0, best: null, streak: 0 }, top, stubborn, climb };
}

// The page counts these itself, so a made-up row must not move everybody's totals: driving can't take longer than the time
// the Worker saw the account on the site (some slack: a beat can get lost), nor an attempt less than half a second.
export function believable(sums, playSeconds) {
    return sums.seconds <= playSeconds * 1.5 + 3600 && sums.attempts <= sums.seconds * 2 + 20
        && sums.finishes <= sums.attempts + 20 && sums.resets <= sums.attempts + 20;
}

// [the least that is in the top 1%, in the top 2%, ... in the top 100%], null where that is less than one player, or null
// altogether with too few players.
export function topSteps(values) {
    if (values.length < TOP_MIN_PLAYERS) return null;
    const sorted = values.slice().sort((a, b) => b - a);
    return Array.from({ length: 100 }, (_, i) => sorted[Math.floor(sorted.length * (i + 1) / 100) - 1] ?? null);
}

export function topPercent(steps, value) {
    if (!steps || !(value > 0)) return null;
    const at = steps.findIndex((least) => least != null && value >= least);
    return at < 0 ? 100 : at + 1;
}

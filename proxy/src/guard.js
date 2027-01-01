// Tripwires (PROXY.md, "Tripwires"): what mod/nsws_guard.js reports, and what an upload says about the tab it came from.
// Everything here only informs the owner.

import PAST_FILES from "./past_files.js";

const HEX64 = /^[0-9a-f]{64}$/;
const HEX16 = /^[0-9a-f]{16}$/;

// Must match FILES in mod/nsws_guard.js.
export const GUARD_FILES = new Set(["index.html", "main.bundle.js", "simulation_worker.bundle.js", "polytrack_physics.wasm", "polytrack_physics_packed.wasm",
    "mod/nsws_guard.js", "mod/nsws_macro.js", "mod/nsws_practice.js", "mod/nsws_tracks.js", "mod/nsws_traffic.js"]);
const PAST = new Set(Object.entries(PAST_FILES).flatMap(([file, hashes]) => hashes.split(" ").map((h) => file + "|" + h)));
// A version of the file from the repo's history: a page on an old cached copy.
export const pastFile = (file, hash) => PAST.has(file + "|" + hash);
// Extensions that have nothing to do with the race (grammar checkers, request loggers) set these off on ordinary players.
// Race Control lists them as notes; they flag no run. mod/nsws_guard.js and mod/nsws_owner.js hold the same list.
const SOFT_NATIVES = new Set(["XMLHttpRequest.open", "XMLHttpRequest.send", "open"]);
export function softTrip(kind, detail) {
    if (kind === "ext") return true;
    if (kind !== "natives") return false;
    const names = /^replaced browser globals: (.*)$/m.exec(detail ?? "")?.[1].split(", ");
    return !!names && names.every((n) => SOFT_NATIVES.has(n));
}
// One row per kind and track: a TAS can load thousands of savestates on one track.
export const RACE_KINDS = new Set(["late", "rewind", "skip", "paused", "slow", "fast", "nokeys"]);
const PAGE_KINDS = new Set(["tas", "code", "natives", "ext"]);
// What a page may put on an upload (nswsTrip=a.b.c).
export const TRIP_CODES = new Set([...RACE_KINDS, ...PAGE_KINDS]);
export const GUARD_EVENTS_MAX = 20;
export const MAX_GUARD_BODY = 16384;

export function readGuardReport(text) {
    let b;
    try {
        b = JSON.parse(text);
    } catch {
        return null;
    }
    if (!b || typeof b !== "object" || !HEX64.test(b.t ?? "")) return null;
    const events = [];
    for (const e of Array.isArray(b.ev) ? b.ev.slice(0, GUARD_EVENTS_MAX) : []) {
        if (!e || !TRIP_CODES.has(e.k) || typeof e.d !== "string") continue;
        const track = HEX64.test(e.tr ?? "") ? e.tr : null;
        if (RACE_KINDS.has(e.k) && !track) continue;
        events.push({ k: e.k, d: e.d.slice(0, 600), tr: RACE_KINDS.has(e.k) ? track : null, n: Number.isSafeInteger(e.n) ? Math.min(Math.max(e.n, 1), 10_000) : 1 });
    }
    let files = null;
    if (b.fh && typeof b.fh === "object") {
        files = Object.entries(b.fh).filter(([f, h]) => GUARD_FILES.has(f) && HEX16.test(h ?? "")).slice(0, GUARD_FILES.size);
    }
    let base = null;
    try {
        base = typeof b.b === "string" && b.b.length <= 300 ? new URL(b.b) : null;
    } catch {}
    return { token: b.t, nickname: typeof b.nk === "string" ? b.nk.slice(0, 64) : null, events, files, base, app: b.app === 1 };
}

// Browser and version, system, and "desktop app" when it is one.
export function guardClient(request, app) {
    const ua = request.headers.get("User-Agent") || "";
    const m = ua.match(/(Edg|OPR|Firefox|SamsungBrowser|Chrome|CriOS|Version)\/(\d+)/);
    const name = { Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung", CriOS: "Chrome", Version: "Safari" }[m?.[1]] ?? m?.[1] ?? "Other";
    const os = /CrOS/.test(ua) ? "ChromeOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS"
        : /Windows/.test(ua) ? "Windows" : /Macintosh|Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other";
    const parts = [m ? name + " " + m[2] : name, os];
    if (app || /Electron\//.test(ua)) parts.push("desktop app");
    if (/HeadlessChrome/.test(ua)) parts.push("headless");
    return parts.join(" \u00b7 ");
}

export async function hex(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function fileHash(buffer) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The row an event lands in for its player.
export async function tripKey(e) {
    if (RACE_KINDS.has(e.k)) return e.k + "|" + e.tr;
    if (e.k === "files" && e.ref) return e.k + "|" + e.ref;
    return e.k + "|" + (await hex(e.k + "|" + e.d)).slice(0, 16);
}

export function readTripCodes(value) {
    if (typeof value !== "string" || value.length > 200) return null;
    // "ext" still comes from pages cached before it became a note.
    const codes = [...new Set(value.split("."))].filter((c) => TRIP_CODES.has(c) && c !== "ext");
    return codes.length ? codes : null;
}

// Adds an upload's tripwires to the run's flags, so it shows under Suspicious runs.
export function withTrip(flags, trip) {
    if (!trip.page && !trip.site) return flags;
    let f = {};
    try {
        f = flags ? JSON.parse(flags) : {};
    } catch {}
    if (trip.page) f.trip = trip.page.join(",");
    if (trip.site) f.site = trip.site;
    return JSON.stringify(f);
}

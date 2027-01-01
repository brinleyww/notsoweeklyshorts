// NSWS leaderboard proxy; PROXY.md explains what it hides and why. Never log request
// URLs or bodies: both can carry a player's userToken, which is an account secret.

import { TrafficStats, readBeat, readAnnouncement, readVote, readLike, describeClient, IP_BANS_KEY, IP_BAN_DAYS, TYPED_IP_BAN, readBanReason, ipBanEntry, userBanEntry } from "./traffic.js";
import { AntiCheat, RunChecker, SNAPSHOT_KEY, REVERT_ID_BASE } from "./anticheat.js";
import { macroReason, MACRO_REASONS, recordingProblem } from "./macro.js";
import { inputFlags } from "./inputflags.js";
import { wheelOf } from "./wheel.js";
import { readGuardReport, guardClient, tripKey, readTripCodes, withTrip, pastFile, MAX_GUARD_BODY } from "./guard.js";
import { ChatRoom } from "./chat.js";
import { Accounts, nameKey } from "./accounts.js";
import { HALLOWEEN } from "./halloween.js";
import { CAMPAIGN, CAMPAIGN_PAYLOAD, CAMPAIGN_RECENT_SHOWN, campaignTrack, emptyTown } from "./campaign.js";
import { LobbyRoom, LobbyDirectory, LOBBY_CODE } from "./lobby.js";
import { SocketBridge } from "./bridge.js";
import { censor, findSlurs } from "./chatfilter.js";
import { describeCup, CARD_W, CARD_H } from "./cupcard.js";
import { TrackHub, ASSET_ID, ASSET_THUMB_MAX } from "./trackhub.js";
import { sniffImage, moderate as moderateImage } from "./chatmedia.js";
import { Feedback, MAX_FEEDBACK_BODY } from "./feedback.js";
import { CrateStats, CRATES_PREFIX, handleCrates } from "./crates.js";
import { handleDiscord, DISCORD_PREFIX, DISCORD_POSTS } from "./discord.js";

export { TrafficStats, AntiCheat, RunChecker, ChatRoom, Accounts, LobbyRoom, LobbyDirectory, SocketBridge, TrackHub, Feedback, CrateStats };

const DEFAULT_UPSTREAM = "https://vps.kodub.com";
const DEFAULT_UPSTREAM_ORIGIN = "https://www.kodub.com";
const DEFAULT_ALLOWED_ORIGINS = ["https://brinleyww.github.io"];
const DEFAULT_VERSION = "0.6.2";

// Only these path prefixes are forwarded, so the Worker can't be used as an
// open relay to arbitrary hosts.
const ALLOWED_PREFIXES = ["/v6/"];

// A shared cup link: /c/RW7EW, and /c/RW7EW/card.png, the picture under it. Chat apps run no
// scripts, so the Worker is the only place that can say what a cup link is about; the page itself
// just sends a player on to the site. SHARE_SITE is the copy of the site they land on.
const CUP_LINK = /^\/c\/([A-Za-z0-9]{5})(\/card\.png)?$/;
const DEFAULT_SHARE_SITE = "https://notweeklyshorts.github.io/";
// Cup pages an address may ask for in a minute. A link is read once or twice when it is posted,
// so this is only here to stop someone sweeping the codes for open cups.
const CUP_LINK_LIMIT = 40;
const CUP_LINK_WINDOW_MS = 60_000;

// Edge cache TTLs (seconds) for passed-through GETs; anything unlisted is never cached.
// Never add an endpoint whose URL carries a userToken, such as `user`.
const CACHE_TTL = {
    "/v6/recordings": 3600, // recordings are addressed by immutable id
};

// Upstream refuses to return more than this many entries per request.
const PAGE_SIZE = 500;
// How far into a leaderboard the Worker reads to find banned players and the
// caller's own entry. Community boards are a few hundred runs, so they are read
// whole. Official tracks can have far larger boards; past what is read there,
// ranks are corrected only for the bans found in the part that was read.
const SCAN_LIMIT_COMMUNITY = 5000;
const SCAN_LIMIT_OTHER = PAGE_SIZE;
const BOARD_TTL_MS = 10_000;
const BOARD_CACHE_MAX = 64;
// Shorter than this, TRACK_SALT could be guessed, so it is ignored.
const MIN_SALT_LENGTH = 16;
const OWNER_KEY_PREFIX = "nsws-owner:";
const TRAFFIC_PREFIX = "/nsws/";
const MAX_TRAFFIC_BODY = 4096;
const MAX_CHAT_BODY = 6144;
// A chat upload: the 10 MB file plus a small header (see ChatRoom.upload).
const MAX_CHAT_UPLOAD = 10 * 1024 * 1024 + 4096;
// Big tracks reach ~470 KB; the stored payload must stay under Durable Object SQLite's 2 MB value limit.
const MAX_TRACK_SYNC_BODY = 1_500_000;
const MAX_ACCOUNT_BODY = 400_000;
// How long a Worker instance reuses a board's anti-cheat verdicts. Any entry it hasn't
// seen yet is always classified at once.
const ANTICHEAT_TTL_MS = 120_000;
const TRACK_WEEKS_TTL_MS = 10 * 60_000;
// Once Cloudflare refuses Durable Object calls (the free plan's daily limits), this instance stops
// making them for a while and tells pages to come back later, instead of every page retrying.
const DO_LIMIT_PAUSE_MS = 10 * 60_000;
const DO_LIMIT_RETRY_S = 600;
// Cloudflare resets those limits at 00:00 UTC but lifted the block about 14 minutes later.
const DO_LIMIT_LIFT_MS = 15 * 60_000;
const DO_LIMIT_LATE_MS = 3 * 3600_000;
// How long an instance reuses the anti-cheat snapshot it read from KV (see AntiCheat.saveSnapshot).
const SNAPSHOT_TTL_MS = 5 * 60_000;
// Every instance rereads the ban list from KV this often; each read counts against the free plan's 100k a day.
const IP_BANS_TTL_MS = 2 * 60_000;
// These routes check the owner's key themselves, so the owner can always lift a ban from a banned network.
const OWNER_ROUTE = /^\/nsws\/(live|stats|anticheat|announce|tagadmin|ipban|feedback\/admin|crates\/admin)(\/|$)/;
// A track the list doesn't have yet (a new week) is looked up again after this long.
const TRACK_WEEKS_RETRY_MS = 60_000;
const VOTE_RESULTS_TTL_MS = 30_000;
// The page asks every 2 minutes. Shorter, and with players spread over many instances nearly every read is an object call.
const CAMPAIGN_TTL_MS = 60_000;
const CAMPAIGN_ENDED_TTL_MS = 10 * 60_000;
const CAMPAIGN_RETRY_MS = [2000, 10_000];
const CAMPAIGN_NAMES_WAIT_MS = 15_000;
const WR_SEEN_MAX = 2000;
// KV (FALLBACK): [{from, to}] spells in which this Worker refused uploads for the daily limits. A run the
// page kept and sent later counts as set when it says only if that moment is inside one of them, give or
// take the slack (the run was finished a little before its upload was refused).
const OUTAGES_KEY = "upload-outages";
const OUTAGES_MAX = 60;
const ACHIEVED_SLACK_MS = 10 * 60_000;
const LATE_CACHE_S = 300;
const PROFILE_CACHE_S = 120;
const TAG_COUNTS_CACHE_S = 3600;
const TAG_COUNTS_KEY = new Request("https://nsws-tag-counts.invalid/");
// Official and Kodub community places, PROFILE_RUNS_MAX boards a call: two upstream reads a board, under the
// free plan's 50 subrequests.
const PROFILE_RUNS_MAX = 20;
const PROFILE_RUNS_CACHE_S = 600;
const BOARD_TOTAL_TTL_MS = 10 * 60_000;
// The profile window's board reads may sit in the viewer's own browser this long.
const PROFILE_BOARD_LIVE_S = 120;
const PROFILE_BOARD_ENDED_S = 900;
const PROFILE_IP_LIMIT = 60;
const PROFILE_IP_WINDOW_MS = 60_000;

// Track ids, user tokens and token hashes are all 64 lowercase hex characters.
const HEX64 = /^[0-9a-f]{64}$/;

// Headers we must not pass upstream: hop-by-hop, Cloudflare-injected, our own
// site's cookies, and the Origin/Referer pair we replace ourselves.
const STRIP_REQUEST_HEADERS = new Set([
    "host", "origin", "referer", "cookie", "connection", "keep-alive",
    "transfer-encoding", "upgrade-insecure-requests", "content-length",
]);

class BadRequest extends Error {}

class UpstreamError extends Error {
    constructor(status) {
        super("Upstream answered " + status);
        this.status = status;
    }
}

// A list var may be a TOML array, a JSON array string, or a comma-separated string.
function listVar(value, fallback) {
    if (value == null || value === "") return fallback;
    if (Array.isArray(value)) return value.map(String);
    const text = String(value).trim();
    if (text.startsWith("[")) {
        try {
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed)) return parsed.map(String);
        } catch {
            /* not JSON - read it as comma-separated */
        }
    }
    return text.split(",").map((s) => s.trim()).filter(Boolean);
}

function intVar(value) {
    if (value == null || value === "") return null;
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
}

function normalizeNickname(name) {
    return String(name ?? "").trim().toLowerCase();
}

function hashSet(value) {
    return new Set(listVar(value, []).map((h) => h.trim().toLowerCase()).filter((h) => HEX64.test(h)));
}

let warnedShortSalt = false;

function readConfig(env) {
    const salt = typeof env.TRACK_SALT === "string" ? env.TRACK_SALT : "";
    if (salt && salt.length < MIN_SALT_LENGTH && !warnedShortSalt) {
        warnedShortSalt = true;
        console.warn("TRACK_SALT is shorter than " + MIN_SALT_LENGTH + " characters and is being ignored");
    }
    return {
        upstream: env.UPSTREAM || DEFAULT_UPSTREAM,
        upstreamOrigin: env.UPSTREAM_ORIGIN || DEFAULT_UPSTREAM_ORIGIN,
        allowedOrigins: listVar(env.ALLOWED_ORIGINS, DEFAULT_ALLOWED_ORIGINS),
        banned: new Set(listVar(env.BANNED_NICKNAMES, []).map(normalizeNickname)),
        // userIds of accounts banned outright (not chat only); set per request.
        bannedUsers: new Set(),
        publicNicknames: new Set(listVar(env.PUBLIC_NICKNAMES, []).map(normalizeNickname)),
        currentWeek: intVar(env.CURRENT_WEEK),
        hiddenFromWeek: intVar(env.HIDDEN_FROM_WEEK),
        trackSalt: salt.length >= MIN_SALT_LENGTH ? salt : null,
        ownerKeys: hashSet(env.OWNER_KEY_HASHES),
        // The owner's public userId (sha256 of the token), whose runs may come from anywhere.
        ownerUserIds: [...hashSet(env.OWNER_USER_IDS)],
        // Ids of runs the anti-cheat hides on this request's board; set per request.
        blocked: null,
        // blocked came from fallbackBlocked, not a fresh anti-cheat answer.
        blockedFallback: false,
        // The request carries the owner's key in nswsOwner; set per request.
        owner: false,
    };
}

// Hidden from a board: a banned player, or a run the anti-cheat hasn't passed.
function isBanned(entry, cfg) {
    return cfg.banned.has(normalizeNickname(entry.nickname)) || cfg.bannedUsers.has(entry.userId) || (cfg.blocked?.has(entry.id) ?? false);
}

function isAllowedOrigin(origin, cfg) {
    return !!origin && (cfg.allowedOrigins.includes(origin) || cfg.allowedOrigins.includes("*"));
}

// Opening a proxy URL in a tab (from the network panel, a copied link, ...) is
// a navigation. The game only ever calls the API with XHR/fetch/WebSocket.
function isNavigation(request) {
    const mode = request.headers.get("Sec-Fetch-Mode");
    const dest = request.headers.get("Sec-Fetch-Dest");
    return mode === "navigate" || mode === "nested-navigate"
        || dest === "document" || dest === "iframe" || dest === "frame";
}

function corsHeaders(origin) {
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
    };
}

const BLANK_PAGE = '<!doctype html><html style="background:#000"><head><meta name="color-scheme" content="dark"><title></title></head><body style="margin:0;background:#000"></body></html>';

function forbidden() {
    return new Response(BLANK_PAGE, {
        status: 403,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
}

function plain(status, text, origin) {
    return new Response(text, {
        status,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(origin) },
    });
}

function json(data, origin, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            // These replies can hold the caller's own entry; no cache may hand
            // them to anyone else.
            "Cache-Control": "no-store",
            ...corsHeaders(origin),
        },
    });
}

function withCors(response, origin) {
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(origin))) headers.set(key, value);
    // The upstream's own CORS/cookie headers are meaningless to our callers.
    headers.delete("set-cookie");
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

function errorResponse(err, origin) {
    if (err instanceof BadRequest) return plain(400, "Bad request", origin);
    if (err instanceof UpstreamError) {
        return err.status >= 400 && err.status < 500
            ? plain(err.status, "Upstream refused the request", origin)
            : plain(502, "Upstream unreachable", origin);
    }
    noteDoError(err);
    console.error("leaderboard proxy error:", err && err.message);
    return plain(502, "Upstream unreachable", origin);
}

function upstreamRequestHeaders(request, upstreamOrigin) {
    const headers = new Headers();
    for (const [key, value] of request.headers) {
        const name = key.toLowerCase();
        if (STRIP_REQUEST_HEADERS.has(name)) continue;
        if (name.startsWith("cf-") || name.startsWith("x-forwarded-")) continue;
        headers.set(key, value);
    }
    headers.set("Origin", upstreamOrigin);
    headers.set("Referer", upstreamOrigin + "/");
    return headers;
}

const encoder = new TextEncoder();
let saltKey = null;

function hex(buffer) {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

// The game's userTokenHash is the SHA-256 of the token, as hex.
async function sha256Hex(text) {
    return hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

// A home IPv6 connection holds a whole /64 and can hop around inside it, so that counts as one address.
function ipScope(ip) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) return mapped[1];
    if (!ip.includes(":")) return ip;
    const [head, tail] = ip.toLowerCase().split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const zeros = tail === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill("0");
    return [...left, ...zeros, ...right].slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

async function ipHash(ip) {
    return (await sha256Hex("nsws-chat-ip:" + ipScope(ip || ""))).slice(0, 16);
}

function readIp(text) {
    const ip = typeof text === "string" ? text.trim() : "";
    const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (v4) return v4.slice(1).every((part) => Number(part) <= 255) ? ip : null;
    return /^[0-9a-f:.]{2,45}$/i.test(ip) && ip.split(":").length >= 3 && ip.split("::").length <= 2 ? ip : null;
}

let ipBanList = null;

async function currentIpBans(env) {
    if (!env.FALLBACK) return {};
    if (!ipBanList || Date.now() - ipBanList.at > IP_BANS_TTL_MS) {
        const kept = ipBanList?.bans ?? {};
        ipBanList = { at: Date.now(), bans: kept };
        const read = await env.FALLBACK.get(IP_BANS_KEY, "json").catch((err) => {
            console.error("ban list unavailable:", err && err.message);
            return kept;
        });
        ipBanList.bans = read ?? {};
    }
    return ipBanList.bans;
}

// { until, reason } (until null = for good) if this request's address is banned, otherwise null.
async function ipBanOf(request, env) {
    const bans = await currentIpBans(env);
    const ip = request.headers.get("CF-Connecting-IP");
    if (!ip || !Object.keys(bans).length) return null;
    const entry = bans[await ipHash(ip)];
    if (entry === undefined) return null;
    const [until, reason = null] = Array.isArray(entry) ? entry : [entry];
    if (until && until <= Date.now()) return null;
    return { until: until || null, reason };
}

// Every name seen on a banned address leaves the boards while the ban lasts. PUBLIC_NICKNAMES set the medal
// times, so they stay even if the owner once played from that address.
async function hideIpBannedNames(cfg, env) {
    for (const [key, entry] of Object.entries(await currentIpBans(env))) {
        if (HEX64.test(key)) {
            // An account ban: its names too, since locked standings and late runs only carry names.
            if (entry.chat || (entry.until && entry.until <= Date.now())) continue;
            cfg.bannedUsers.add(key);
            for (const name of (entry.names ?? []).map(normalizeNickname)) cfg.banned.add(name);
            continue;
        }
        if (!Array.isArray(entry) || (entry[0] && entry[0] <= Date.now())) continue;
        for (const name of (entry[2] ?? []).map(normalizeNickname)) if (!cfg.publicNicknames.has(name)) cfg.banned.add(name);
        // The accounts behind those names, so a new name doesn't bring them back.
        for (const [userId, via, ...names] of entry[3] ?? []) {
            if (cfg.publicNicknames.has(normalizeNickname(via)) || cfg.ownerUserIds.includes(userId)) continue;
            cfg.bannedUsers.add(userId);
            for (const name of names.map(normalizeNickname)) if (!cfg.publicNicknames.has(name)) cfg.banned.add(name);
        }
    }
}

// { until, chat, reason, nick } (until null = for good) if this account is banned, otherwise null.
async function accountBanOf(userId, env) {
    if (!HEX64.test(userId ?? "")) return null;
    const entry = (await currentIpBans(env))[userId];
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || (entry.until && entry.until <= Date.now())) return null;
    return { until: entry.until || null, chat: !!entry.chat, reason: entry.reason ?? null, nick: entry.nick ?? entry.names?.[0] ?? null };
}

// A banned account keeps the name it was banned under.
function renameRefused(ban, nickname) {
    return !!ban && !!ban.nick && nameKey(nickname) !== nameKey(ban.nick);
}

// A banned address can still play: reads and the game's own calls go through, and the upload, profile
// and track routes refuse what a ban covers further on. Chat, cups and anything that publishes stay closed.
const BANNED_POSTS = new Set(["/v6/leaderboard", "/v6/user", "/nsws/beat", "/nsws/macro", "/nsws/crates/sync",
    ...["names/check", "names/claim", "clips/list", "clips/get", "clips/add", "clips/view", "clips/rename", "clips/delete",
        "refer/me", "tags/equip", "bingo/mark", "bingo/reset", "grind/sync", "presets/list", "presets/save", "presets/rename",
        "presets/delete", "presets/get", "presets/accept", "campaign/me", "campaign/here", "wrapped/me"].map((p) => TRAFFIC_PREFIX + p),
    ...["board/submit", "played", "favourite", "stats", "campaign/get", "club/get", "club/mine",
        "library/list", "library/codes", "library/put", "library/delete"].map((p) => "/nsws/tracks/" + p), ...DISCORD_POSTS]);

function playsWhileBanned(request, url) {
    if ((request.headers.get("Upgrade") || "").toLowerCase() === "websocket") return false;
    if (/^\/nsws\/(chat|cup|sock)(\/|$)/.test(url.pathname)) return false;
    if (request.method === "GET" || request.method === "HEAD") return true;
    return request.method === "POST" && BANNED_POSTS.has(url.pathname);
}

// A full ban on this account, or on the address it's playing from.
async function uploadBanOf(userId, env, cfg) {
    if (cfg.ipBan) return cfg.ipBan;
    const ban = await accountBanOf(userId, env);
    return ban && !ban.chat ? ban : null;
}

function bannedUpload(ban, origin) {
    return json({ banned: true, account: !ban.ip, until: ban.until, reason: ban.reason, error: "You're banned, so your times aren't uploaded." }, origin, 403);
}

// Same shape as a real track id, but nobody without TRACK_SALT can work it out.
// The week is part of it, so claiming the wrong week for a track only ever
// reaches an empty board.
async function hiddenTrackId(salt, week, trackId) {
    if (saltKey?.salt !== salt) {
        const key = await crypto.subtle.importKey(
            "raw", encoder.encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
        saltKey = { salt, key };
    }
    return hex(await crypto.subtle.sign("HMAC", saltKey.key, encoder.encode(`nsws-week-${week}:${trackId}`)));
}

// The limited events' pseudo weeks: above any real one, but never secret, no crown and no best-track vote.
function isEventWeek(week) {
    return week === HALLOWEEN.week || week === CAMPAIGN.week;
}

// The campaign's boards before it starts: only the owner has driven its tracks, and his times stay secret until then.
function campaignClosed(track, owner) {
    return track.week === CAMPAIGN.week && !owner && Date.now() < CAMPAIGN.from;
}

async function trackContext(cfg, trackId, weekParam) {
    if (!HEX64.test(trackId ?? "")) throw new BadRequest();
    // The page adds nswsWeek for Not So Weekly Shorts tracks only.
    const week = /^[1-9][0-9]{0,3}$/.test(weekParam ?? "") ? Number(weekParam) : null;
    return {
        trackId,
        week,
        secret: week != null && cfg.currentWeek != null && week >= cfg.currentWeek && !isEventWeek(week),
        hiddenId: week != null && cfg.trackSalt && cfg.hiddenFromWeek != null && week >= cfg.hiddenFromWeek
            ? await hiddenTrackId(cfg.trackSalt, week, trackId)
            : null,
    };
}

function intParam(value, min, max) {
    if (value == null || !/^[0-9]{1,16}$/.test(value)) throw new BadRequest();
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw new BadRequest();
    return n;
}

function readOptions(params) {
    return {
        version: params.get("version") || DEFAULT_VERSION,
        onlyVerified: params.get("onlyVerified") === "true" ? "true" : "false",
    };
}

// Whose own entry to report, if anyone's.
async function callerHash(params, track) {
    const token = params.get("userToken");
    if (token && HEX64.test(token)) return sha256Hex(token);
    // The hash on its own is public, so for a week still in progress it can't be
    // taken as "this is me" - it would hand out anyone's time.
    if (track.secret) return null;
    const claimed = params.get("userTokenHash");
    return claimed && HEX64.test(claimed) ? claimed : null;
}

// Only the owner's key proves ownership: OWNER_KEY_HASHES holds sha256(OWNER_KEY_PREFIX + token),
// which, unlike the plain token hash, is not anyone's public userId. The owner gets
// past every restriction here; nobody else gets any exception.
async function isOwner(token, cfg) {
    if (!cfg.ownerKeys.size || typeof token !== "string" || !HEX64.test(token)) return false;
    return cfg.ownerKeys.has(await sha256Hex(OWNER_KEY_PREFIX + token));
}

// For a request from outside the allowed sites (another tool or site, or a tab):
// it is let through only if it carries the owner's key, as nswsOwner, as the userToken
// of a read, or as the userToken of an upload.
async function carriesOwnerKey(request, url, cfg) {
    if (cfg.owner || await isOwner(url.searchParams.get("userToken"), cfg)) return true;
    if (request.method !== "POST") return false;
    const length = Number(request.headers.get("Content-Length"));
    if (length > 2_000_000) return false;
    const form = new URLSearchParams(await request.clone().text());
    return isOwner(form.get("userToken"), cfg);
}

async function fetchUpstreamJson(cfg, request, path, params) {
    const target = new URL(path, cfg.upstream);
    for (const [key, value] of Object.entries(params)) target.searchParams.set(key, String(value));
    let response;
    try {
        response = await fetch(target.toString(), {
            headers: upstreamRequestHeaders(request, cfg.upstreamOrigin),
        });
    } catch {
        throw new UpstreamError(502);
    }
    if (!response.ok) throw new UpstreamError(response.status);
    return response.json();
}

async function fetchBoard(cfg, request, trackId, read, limit) {
    const entries = [];
    for (;;) {
        const data = await fetchUpstreamJson(cfg, request, "/v6/leaderboard", {
            version: read.version,
            trackId,
            skip: entries.length,
            amount: PAGE_SIZE,
            onlyVerified: read.onlyVerified,
        });
        if (!data || !Number.isSafeInteger(data.total) || !Array.isArray(data.entries)) {
            throw new UpstreamError(502);
        }
        entries.push(...data.entries);
        if (data.entries.length < PAGE_SIZE || entries.length >= data.total) {
            return { total: data.total, entries, complete: true };
        }
        if (entries.length >= limit) return { total: data.total, entries, complete: false };
    }
}

// Boards are the same for every caller until they are filtered and hidden per
// request, so each Worker instance keeps the last copy for a few seconds.
// Only finished data is kept: a pending fetch belongs to the request that
// started it and must not be awaited by another one.
const boards = new Map();

async function loadBoard(cfg, request, trackId, read, limit, fresh) {
    const key = [cfg.upstream, trackId, read.version, read.onlyVerified, limit].join("|");
    const hit = boards.get(key);
    if (!fresh && hit && Date.now() - hit.at < BOARD_TTL_MS) return hit.board;
    const board = await fetchBoard(cfg, request, trackId, read, limit);
    boards.delete(key);
    boards.set(key, { at: Date.now(), board });
    if (boards.size > BOARD_CACHE_MAX) boards.delete(boards.keys().next().value);
    return board;
}

// A hidden week still shows the runs that were set under the real id before
// it was hidden: one entry per player, whichever run is faster.
function mergeBoards(real, hidden) {
    const best = new Map();
    for (const entry of real.entries.concat(hidden.entries)) {
        const key = typeof entry.userId === "string" && entry.userId ? entry.userId : "#" + entry.id;
        const kept = best.get(key);
        if (!kept || entry.frames < kept.frames) best.set(key, entry);
    }
    const entries = [...best.values()].sort(tieOrder());
    const complete = real.complete && hidden.complete;
    return { total: complete ? entries.length : real.total + hidden.total, entries, complete };
}

// The board as this track's players see it, banned players still included.
async function loadView(cfg, request, track, read, fresh = false) {
    const limit = track.week != null ? SCAN_LIMIT_COMMUNITY : SCAN_LIMIT_OTHER;
    if (!track.hiddenId) return loadBoard(cfg, request, track.trackId, read, limit, fresh);
    const [real, hidden] = await Promise.all([
        loadBoard(cfg, request, track.trackId, read, limit, fresh),
        loadBoard(cfg, request, track.hiddenId, read, limit, fresh),
    ]);
    return mergeBoards(real, hidden);
}

function bannedCount(entries, cfg) {
    let n = 0;
    for (const entry of entries) if (isBanned(entry, cfg)) n++;
    return n;
}

// Rank of a player's run counting only players who aren't banned. A banned
// player still gets a rank for their own run - it is only ever shown to them,
// and without their own entry the game would keep uploading the run again.
function rankOf(view, hash, cfg) {
    const index = view.entries.findIndex((e) => e.userId === hash);
    if (index < 0) return null;
    return { entry: view.entries[index], position: index + 1 - bannedCount(view.entries.slice(0, index), cfg) };
}

// An upstream position on an unmerged board, minus the banned players above it.
function withoutBannedAbove(view, position, cfg) {
    if (!Number.isSafeInteger(position) || position <= 0) return position;
    return position - bannedCount(view.entries.slice(0, position - 1), cfg);
}

function filteredTotal(view, cfg) {
    const banned = bannedCount(view.entries, cfg);
    return view.complete ? view.entries.length - banned : Math.max(0, view.total - banned);
}

async function ownEntry(cfg, request, track, read, view, hash) {
    if (view.cleared?.has(hash)) return { position: 1, frames: 1, verifiedState: 0, id: 1, cleared: true };
    const rank = rankOf(view, hash, cfg);
    if (rank) {
        const { entry, position } = rank;
        const own = { position, frames: entry.frames, verifiedState: entry.verifiedState, id: entry.id };
        if (entry.reverted) own.reverted = true;
        if (entry.noReplay) own.noReplay = true;
        return own;
    }
    if (view.complete || track.hiddenId) return null;
    // Further down a big board than was read: ask upstream, then take off the
    // banned players found in the part that was read - they are all ahead.
    const data = await fetchUpstreamJson(cfg, request, "/v6/leaderboardUserEntry", {
        version: read.version,
        trackId: track.trackId,
        userTokenHash: hash,
        onlyVerified: read.onlyVerified,
    });
    if (!data || typeof data !== "object" || !Number.isSafeInteger(data.position)) return null;
    return { ...data, position: Math.max(1, data.position - bannedCount(view.entries, cfg)) };
}

// Page rows past what was read (big official boards only). Assumes no banned
// player sits between the end of the read and this page.
async function readPastScan(cfg, request, track, read, rawSkip, count) {
    const data = await fetchUpstreamJson(cfg, request, "/v6/leaderboard", {
        version: read.version,
        trackId: track.trackId,
        skip: rawSkip,
        amount: Math.min(PAGE_SIZE, count + cfg.banned.size + cfg.bannedUsers.size),
        onlyVerified: read.onlyVerified,
    });
    const entries = data && Array.isArray(data.entries) ? data.entries : [];
    return entries.filter((e) => !isBanned(e, cfg)).slice(0, count);
}

// Someone else's run on a week still in progress: keep who they are and where
// they rank; drop the time, the recording id (so their ghost can't be fetched)
// and when it was set. PUBLIC_NICKNAMES keep their time - the medals' Author
// Time is read from it - but not their recording.
function shield(entry, position, callerHashValue, cfg) {
    if (callerHashValue && entry.userId === callerHashValue) return entry;
    const isPublic = cfg.publicNicknames.has(normalizeNickname(entry.nickname));
    return {
        id: -position,
        userId: "",
        nickname: entry.nickname,
        countryCode: entry.countryCode ?? null,
        carStyle: entry.carStyle,
        // A stand-in that still passes the game's checks and sorts in rank order.
        frames: isPublic ? entry.frames : position,
        verifiedState: entry.verifiedState,
        hidden: !isPublic,
    };
}

// Medal times from MEDAL_FORMULA_FROM_WEEK on (PROXY.md "Medal times"). On a week's first day the owner's run is
// the Author Time and Gold/Silver/Bronze are 5/10/20% slower, as every earlier week works. After that, once the
// track has MEDAL_MIN_PLAYERS, each medal is retaken once a day as the time at its share of the board, so about 5%
// of players hold Author, 10% Gold, 20% Silver and 40% Bronze (twice as many each step down). A retake never makes a
// medal slower, and the last times stay for good once the week ends.
const MEDAL_FORMULA_FROM_WEEK = 14;
const MEDAL_SHARES = [0.05, 0.15, 0.35, 0.75];
const MEDAL_AUTHOR_MULTIPLIERS = [1, 1.05, 1.1, 1.2];
// Until this many players are left after the outliers, the owner's times stay. The Author Time is never the
// record itself (rank 2 at least).
const MEDAL_MIN_PLAYERS = 30;
const MEDAL_DAY_MS = 24 * 3600_000;
const MEDAL_KV_RETRY_MS = 5 * 60_000;
const weekStartKey = (week) => "week-start:" + week;
const medalsKey = (week, trackId) => "medals:" + week + ":" + trackId;
const medalKv = new Map();
const medalDay = (value) => (value == null ? -1 : typeof value === "object" ? value.day ?? 0 : 0);

function rememberMedalKv(key, entry) {
    medalKv.delete(key);
    medalKv.set(key, entry);
    if (medalKv.size > BOARD_CACHE_MAX) medalKv.delete(medalKv.keys().next().value);
}

// KV reads count against the free plan's 100k a day, so a value `keep` accepts is never read again. A value this
// instance wrote itself is checked once more: KV's value wins unless it is from an earlier day.
async function readMedalKv(env, key, keep, fresh = false) {
    const hit = medalKv.get(key);
    if (hit && !fresh && ((keep(hit.value) && !hit.own) || Date.now() - hit.at < MEDAL_KV_RETRY_MS)) return { ok: true, value: hit.value };
    try {
        const stored = await env.FALLBACK.get(key, "json");
        const own = !!hit?.own && medalDay(stored) < medalDay(hit.value);
        const value = own ? hit.value : stored;
        rememberMedalKv(key, { at: Date.now(), value, own });
        return { ok: true, value };
    } catch (err) {
        console.error("medal times unavailable:", err && err.message);
        return { ok: false, value: hit?.value ?? null };
    }
}

function writeMedalKv(env, ctx, key, value) {
    rememberMedalKv(key, { at: Date.now(), value, own: true });
    ctx.waitUntil(env.FALLBACK.put(key, JSON.stringify(value)).catch((err) => console.error("medal times not saved:", err && err.message)));
}

// The first time this Worker serves week N as the current week counts as its release.
async function weekStart(env, ctx, week) {
    const read = await readMedalKv(env, weekStartKey(week), (v) => v != null);
    if (!read.ok || read.value != null) return read.value;
    const now = Date.now();
    writeMedalKv(env, ctx, weekStartKey(week), now);
    return now;
}

// Runs far slower than most (a crash-filled first try) leave the field before the shares are taken: anything over
// Q3 x (Q3/Q1)^1.5, a Tukey fence on log times. On weeks 2-12 that left out about 8% of runs.
function withoutOutliers(ranked) {
    const at = (p) => ranked[Math.floor((ranked.length - 1) * p)].frames;
    const q1 = at(0.25);
    const q3 = at(0.75);
    const fence = q3 * Math.pow(q3 / q1, 1.5);
    return ranked.filter((e) => e.frames <= fence);
}

// Frames for [author, gold, silver, bronze], or null when there are none yet. `ranked` is the board as players see it.
async function medalTimes(env, ctx, cfg, track, view, ranked) {
    const authorRun = ranked.find((e) => cfg.ownerUserIds.includes(e.userId));
    const byAuthor = authorRun ? { frames: MEDAL_AUTHOR_MULTIPLIERS.map((m) => Math.floor(authorRun.frames * m)), author: true } : null;
    // The Holiday Campaign is never CURRENT_WEEK, so its own dates say when it was released and when it ended.
    const campaign = track.week === CAMPAIGN.week;
    if (campaign && !campaignTrack(track.trackId)) return null;
    if (!env.FALLBACK || (!campaign && (cfg.currentWeek == null || track.week > cfg.currentWeek))) return byAuthor;
    let day = null;
    if (campaign ? Date.now() < CAMPAIGN.until : track.week === cfg.currentWeek) {
        const start = campaign ? CAMPAIGN.from : await weekStart(env, ctx, track.week);
        if (start == null) return byAuthor;
        day = Math.floor((Date.now() - start) / MEDAL_DAY_MS);
        if (day < 1) return byAuthor;
    }
    // During the week a day's times are kept that day. Once it ends they are never worked out again: the last ones
    // stay, or the owner's if the track never reached MEDAL_MIN_PLAYERS.
    const keep = (v) => (day == null ? v != null : v?.day === day);
    const key = medalsKey(track.week, track.trackId);
    const saved = await readMedalKv(env, key, keep);
    if (day == null || keep(saved.value) || !saved.ok) return saved.value ?? byAuthor;
    const field = ranked.length ? withoutOutliers(ranked) : ranked;
    if (!view.complete || cfg.blockedFallback || field.length < MEDAL_MIN_PLAYERS) return saved.value ?? byAuthor;
    // Once a day only, so ask KV itself first: another instance may have just retaken them.
    const latest = await readMedalKv(env, key, keep, true);
    if (keep(latest.value) || !latest.ok) return latest.value ?? byAuthor;
    let last = 0;
    const frames = MEDAL_SHARES.map((share, i) => {
        last = Math.max(last, Math.ceil(field.length * share) - 1, i === 0 ? 1 : 0);
        return Math.min(field[last].frames, latest.value?.frames?.[i] ?? Infinity);
    });
    const value = { frames, day, players: field.length, left: ranked.length - field.length, setAt: Date.now() };
    writeMedalKv(env, ctx, key, value);
    return value;
}

// Every nickname the boards hand out goes through the chat's slur filter. Bans and name
// matching use the raw name, so this is only ever applied on the way out.
function censorNames(value) {
    if (Array.isArray(value)) return value.map(censorNames);
    if (!value || typeof value !== "object") return value;
    const out = { ...value };
    if (typeof out.nickname === "string") out.nickname = censor(out.nickname);
    if (out.entry && typeof out.entry === "object") out.entry = censorNames(out.entry);
    return out;
}

let doLimitedUntil = 0;

function doLimited() {
    return Date.now() < doLimitedUntil;
}

function noteDoError(err) {
    if (/free tier|exceeded allowed/i.test(err?.message ?? "")) doLimitedUntil = Date.now() + DO_LIMIT_PAUSE_MS;
}

// When the daily limits are expected to lift, for pages to tell players. Still refused soon after the
// reset means Cloudflare is late lifting yesterday's block (10-30: past 00:40), not a new day used up.
function limitLiftsAt() {
    const now = Date.now();
    const today = now - (now % 86_400_000) + DO_LIMIT_LIFT_MS;
    if (now < today) return today;
    if (now < today + DO_LIMIT_LATE_MS) return now + DO_LIMIT_RETRY_S * 1000;
    return today + 86_400_000;
}

function busy(origin) {
    return json({ error: "busy", retry: DO_LIMIT_RETRY_S, until: limitLiftsAt() }, origin, 503);
}

// Until when this instance has already written the outage it is in.
let outageNotedUntil = 0;

function noteUploadOutage(env, ctx) {
    const now = Date.now();
    if (!env.FALLBACK || now < outageNotedUntil) return;
    const to = limitLiftsAt();
    outageNotedUntil = to;
    ctx.waitUntil((async () => {
        const list = (await env.FALLBACK.get(OUTAGES_KEY, "json")) ?? [];
        if (list.some((o) => o.from <= now && now <= o.to)) return;
        list.push({ from: now, to });
        await env.FALLBACK.put(OUTAGES_KEY, JSON.stringify(list.slice(-OUTAGES_MAX)));
    })().catch((err) => {
        outageNotedUntil = 0;
        console.error("outage note failed:", err && err.message);
    }));
}

// The page's nswsAchievedAt (ms) if it falls in a noted outage, else null: the run then counts from its upload.
async function achievedAt(env, value) {
    if (!env.FALLBACK || !/^[0-9]{13}$/.test(value ?? "")) return null;
    const at = Number(value);
    if (at > Date.now()) return null;
    const list = await env.FALLBACK.get(OUTAGES_KEY, "json").catch(() => null);
    return Array.isArray(list) && list.some((o) => o.from - ACHIEVED_SLACK_MS <= at && at <= o.to) ? at : null;
}

function antiCheat(env) {
    return env.ANTICHEAT ? env.ANTICHEAT.get(env.ANTICHEAT.idFromName("global")) : null;
}

// One instance: each replay is its own call, so an upload waits behind at most one
// background replay, and only one copy of the physics is in memory.
function runChecker(env) {
    return env.RUN_CHECKER.get(env.RUN_CHECKER.idFromName("main"));
}

function accounts(env) {
    return env.ACCOUNTS ? env.ACCOUNTS.get(env.ACCOUNTS.idFromName("global")) : null;
}

// "userId|name" pairs this instance has already passed on, so a busy board isn't re-sent.
const seenNames = new Set();

function observeNames(env, ctx, entries) {
    const stub = accounts(env);
    if (!stub || doLimited() || !entries.length) return;
    const fresh = [];
    for (const e of entries) {
        if (!HEX64.test(e?.userId ?? "") || typeof e.nickname !== "string") continue;
        const pair = e.userId + "|" + e.nickname;
        if (seenNames.has(pair)) continue;
        seenNames.add(pair);
        fresh.push({ userId: e.userId, nickname: e.nickname });
    }
    if (seenNames.size > 50_000) seenNames.clear();
    if (fresh.length) ctx.waitUntil(stub.observeNames(fresh).catch(() => {}));
}

// track id -> { at, known: Set of classified ids, blocked: Set }
const verdicts = new Map();

// track id -> week, from the anti-cheat's synced tracks, so a made-up nswsWeek on some other
// board can't count towards the NSWS King.
let trackWeeks = null;

async function knownWeek(env, trackId) {
    const saved = (await verdictSnapshot(env))?.weeks?.[trackId];
    if (Number.isSafeInteger(saved)) return saved;
    const stale = !trackWeeks || Date.now() - trackWeeks.at > TRACK_WEEKS_TTL_MS;
    const missing = trackWeeks && !trackWeeks.map.has(trackId) && Date.now() - trackWeeks.at > TRACK_WEEKS_RETRY_MS;
    if (stale || missing) {
        const anti = antiCheat(env);
        if (!anti) return null;
        trackWeeks = { at: Date.now(), map: new Map(await anti.trackWeeks()) };
    }
    return trackWeeks.map.get(trackId) ?? null;
}

// track id -> the first place this instance last passed to Accounts.
const wrSeen = new Map();

function noteWr(env, ctx, track, entry) {
    const stub = accounts(env);
    if (!stub || doLimited() || isEventWeek(track.week)) return;
    const holder = HEX64.test(entry?.userId ?? "") ? entry : null;
    const key = holder ? holder.userId + "|" + holder.frames + "|" + holder.nickname : "";
    if (wrSeen.get(track.trackId) === key) return;
    wrSeen.set(track.trackId, key);
    if (wrSeen.size > WR_SEEN_MAX) wrSeen.delete(wrSeen.keys().next().value);
    // Accounts already had this holder when the snapshot was saved.
    const snap = snapshot?.data;
    if (snap?.wrs && snap.weeks?.[track.trackId] === track.week
        && (snap.wrs[track.trackId] ?? "") === (holder ? holder.userId + "|" + holder.frames : "")) return;
    ctx.waitUntil((async () => {
        if (await knownWeek(env, track.trackId) !== track.week) return;
        const { retags } = await stub.noteWrs([{
            track: track.trackId, week: track.week,
            userId: holder?.userId ?? null, nickname: holder?.nickname ?? "", frames: holder?.frames ?? 0,
        }]);
        for (const retag of retags ?? []) await chatRetag(env, retag);
    })().catch((err) => {
        wrSeen.delete(track.trackId);
        console.error("WR note failed:", err && err.message);
    }));
}

let snapshot = null;

async function verdictSnapshot(env) {
    if (!env.FALLBACK) return null;
    if (!snapshot || Date.now() - snapshot.at > SNAPSHOT_TTL_MS) {
        snapshot = { at: Date.now(), data: null };
        snapshot.data = await env.FALLBACK.get(SNAPSHOT_KEY, "json").catch((err) => {
            console.error("anti-cheat snapshot unavailable:", err && err.message);
            return null;
        });
    }
    return snapshot.data;
}

// While the anti-cheat can't be reached: this instance's last verdicts, then the snapshot in KV.
// A run newer than both was never checked, so it stays hidden until the anti-cheat is back.
// A board neither has seen counts as all legacy, as it would on its first anti-cheat visit.
async function fallbackBlocked(env, cfg, track, view) {
    const saved = (await verdictSnapshot(env))?.tracks?.[track.trackId];
    const hit = verdicts.get(track.trackId);
    if (!saved && !hit) return null;
    const owners = new Set(cfg.ownerUserIds);
    const blocked = new Set([...(hit?.blocked ?? []), ...(saved?.blocked ?? [])]);
    const holds = new Set(saved?.holds ?? []);
    const bans = new Set(saved?.bans ?? []);
    const ok = new Set(saved?.ok ?? []);
    const top = saved?.top ?? 0;
    cfg.reverts = saved?.reverts ?? hit?.reverts ?? null;
    for (const e of view.entries) {
        if (bans.has(e.userId) && !owners.has(e.userId)) blocked.add(e.id);
        if (!Number.isSafeInteger(e.id) || e.id <= 0 || owners.has(e.userId) || hit?.known.has(e.id)) continue;
        if (holds.has(e.userId + "|" + e.frames) || holds.has("#" + e.id)) blocked.add(e.id);
        else if (e.id > top && !ok.has(e.id)) blocked.add(e.id);
    }
    cfg.blockedFallback = true;
    return blocked;
}

// The anti-cheat's verdicts as of the last snapshot, when it had already seen every run on this board.
// A newer run, or a board it hasn't saved, needs the anti-cheat itself (null).
async function snapshotBlocked(env, cfg, track, view) {
    const saved = (await verdictSnapshot(env))?.tracks?.[track.trackId];
    if (!saved) return null;
    const owners = new Set(cfg.ownerUserIds);
    const hidden = new Set(saved.blocked);
    const holds = new Set(saved.holds);
    const bans = new Set(saved.bans ?? []);
    const ok = new Set(saved.ok);
    const blocked = new Set();
    for (const e of view.entries) {
        if (!Number.isSafeInteger(e.id) || e.id <= 0 || owners.has(e.userId)) continue;
        if (e.id > saved.top && !ok.has(e.id)) return null;
        if (hidden.has(e.id) || bans.has(e.userId) || holds.has(e.userId + "|" + e.frames) || holds.has("#" + e.id)) blocked.add(e.id);
    }
    cfg.reverts = saved.reverts ?? null;
    return blocked;
}

// A hidden run stays on Kodub as the player's best, so the board shows their previous PB in its place,
// or nothing when they have none (view.cleared: the page then forgets its copy of the hidden run).
function applyReverts(view, reverts) {
    if (!reverts?.length) return view;
    const byHidden = new Map(reverts.map((r) => [r[0], r]));
    if (!view.entries.some((e) => byHidden.has(e.id))) return view;
    const cleared = new Set();
    const entries = [];
    for (const e of view.entries) {
        const r = byHidden.get(e.id);
        if (!r) entries.push(e);
        else if (r[1] == null) cleared.add(e.userId);
        else entries.push({ ...e, id: r[1], frames: r[2], reverted: true, ...(r[3] ? {} : { noReplay: true }) });
    }
    entries.sort(view.order ?? tieOrder());
    return { ...view, entries, cleared, total: view.total - cleared.size };
}

// Equal times go to whoever set theirs first. Kodub's run ids go up with every upload, and a reverted PB
// shows its old run's id past REVERT_ID_BASE. A run set during an outage and uploaded after it sorts by where
// the anti-cheat placed it (tie id, then when it was set).
function tieOrder(late) {
    const keys = new Map((late ?? []).map(([id, tie, at]) => [id, [tie, at]]));
    const key = (e) => {
        const id = e.id >= REVERT_ID_BASE ? e.id - REVERT_ID_BASE : e.id;
        return keys.get(id) ?? [id, Infinity];
    };
    return (a, b) => {
        if (a.frames !== b.frames) return a.frames - b.frames;
        const ka = key(a);
        const kb = key(b);
        return ka[0] - kb[0] || ka[1] - kb[1] || 0;
    };
}

async function orderTies(env, track, view) {
    const late = track.week != null ? (await verdictSnapshot(env))?.tracks?.[track.trackId]?.late : null;
    const order = tieOrder(late);
    return { ...view, entries: view.entries.slice().sort(order), order };
}

// An ended week's runs that were set during an outage and uploaded after it, for the page to add to standings
// locked before they arrived (it keeps those set before the lock).
async function handleLate(url, env, cfg, origin) {
    const week = Number(url.searchParams.get("week"));
    const tracks = {};
    const snap = Number.isSafeInteger(week) && cfg.currentWeek != null && week < cfg.currentWeek
        ? await verdictSnapshot(env) : null;
    for (const [id, saved] of Object.entries(snap?.tracks ?? {})) {
        if ((snap.weeks?.[id] ?? week) !== week || !saved.late?.length) continue;
        const blocked = new Set(saved.blocked);
        const runs = saved.late
            .filter(([runId, , , nickname, , runWeek]) => runWeek === week && !blocked.has(runId) && !cfg.banned.has(normalizeNickname(nickname)))
            .map(([, tie, at, nickname, frames]) => ({ nickname: censor(nickname), frames, at, tie }));
        if (runs.length) tracks[id] = runs;
    }
    // Locked standings are static files, so the page takes banned names out itself. Names in them were censored.
    const banned = [...new Set([...cfg.banned].flatMap((name) => [name, normalizeNickname(censor(name))]))];
    return new Response(JSON.stringify({ week, tracks, banned }), {
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=" + LATE_CACHE_S,
            ...corsHeaders(origin),
        },
    });
}

// The account part of a player's profile window (mod/nsws_profile.js); the page reads the boards itself.
// Every viewer of one player gets the same answer, so it is cached per name and costs the Accounts object
// one call per name every PROFILE_CACHE_S at most.
async function handleProfile(url, env, cfg, origin, ctx) {
    const nick = (url.searchParams.get("nick") ?? "").slice(0, 100);
    if (!nick.trim() || !accounts(env) || profileBanned(cfg, nick)) return json({ found: false }, origin);
    const cacheKey = profileCacheKey("profile", nick);
    const hit = await cacheMatch(cacheKey);
    if (hit) return withCors(hit, origin);
    return withCors((await lookUpProfile(env, nick, ctx)).response, origin);
}

function profileBanned(cfg, nick) {
    const banned = new Set([...cfg.banned].flatMap((name) => [name, normalizeNickname(censor(name))]));
    return banned.has(normalizeNickname(nick));
}

const profileCacheKey = (kind, nick, rest = "") => new Request("https://nsws-" + kind + ".invalid/" + encodeURIComponent(normalizeNickname(nick)) + rest);

async function cacheMatch(key) {
    try {
        return await caches.default.match(key);
    } catch {
        return null;
    }
}

const YT_FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=UCrY9nxsPlYHFjLAIGbA363g";
const YT_LATEST_MS = 10 * 60 * 1000;
const YT_FAILED_MS = 60 * 1000;
let ytLatest = { at: 0, ms: 0, data: null };

// Newest upload (video or short) on the NSWS channel. The feed has no CORS headers, so the page asks here.
// Kept in memory per isolate: the Cache API does nothing on workers.dev.
async function handleLatestVideo(origin) {
    if (Date.now() - ytLatest.at > ytLatest.ms) {
        let latest = null;
        try {
            const res = await fetch(YT_FEED, { headers: { "User-Agent": "Mozilla/5.0" } });
            if (res.ok) latest = latestUpload(await res.text());
        } catch {}
        ytLatest = latest || !ytLatest.data
            ? { at: Date.now(), ms: latest ? YT_LATEST_MS : YT_FAILED_MS, data: latest }
            : { ...ytLatest, at: Date.now(), ms: YT_FAILED_MS };
    }
    return new Response(JSON.stringify({ latest: ytLatest.data }), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300", ...corsHeaders(origin) },
    });
}

function latestUpload(xml) {
    let best = null;
    for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
        const id = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(entry)?.[1];
        const published = Date.parse(/<published>([^<]+)<\/published>/.exec(entry)?.[1] ?? "");
        if (!id || !Number.isFinite(published) || (best && best.published >= published)) continue;
        best = { id, short: entry.includes("youtube.com/shorts/" + id), published };
    }
    return best;
}

function cachedJson(data, seconds) {
    return new Response(JSON.stringify(data), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=" + seconds },
    });
}

// One Accounts call answers both the public profile and, kept inside Cloudflare's cache only, whose it is.
async function lookUpProfile(env, nick, ctx) {
    const { userId = null, ...profile } = await accounts(env).publicProfile(nick, true);
    const response = cachedJson(profile, PROFILE_CACHE_S);
    // A found account with no userId is an Accounts object still on the code before a deploy: don't keep that.
    ctx.waitUntil(Promise.all([
        caches.default.put(profileCacheKey("profile", nick), response.clone()),
        profile.found && !userId ? null : caches.default.put(profileCacheKey("profile-owner", nick), cachedJson({ userId }, PROFILE_RUNS_CACHE_S)),
    ]).catch(() => {}));
    return { response, userId };
}

async function profileOwner(env, nick, ctx) {
    const hit = await cacheMatch(profileCacheKey("profile-owner", nick));
    if (hit) return (await hit.json()).userId ?? null;
    return (await lookUpProfile(env, nick, ctx)).userId;
}

// track id -> { at, total }
const boardTotals = new Map();

async function boardTotal(cfg, request, trackId) {
    const hit = boardTotals.get(trackId);
    if (hit && Date.now() - hit.at < BOARD_TOTAL_TTL_MS) return hit.total;
    const data = await fetchUpstreamJson(cfg, request, "/v6/leaderboard", { version: DEFAULT_VERSION, trackId, skip: 0, amount: 1, onlyVerified: "false" });
    if (!Number.isSafeInteger(data?.total)) throw new UpstreamError(502);
    boardTotals.delete(trackId);
    boardTotals.set(trackId, { at: Date.now(), total: data.total });
    if (boardTotals.size > 400) boardTotals.delete(boardTotals.keys().next().value);
    return data.total;
}

// A player's place on official and Kodub community boards, which are far too big for the page to read whole.
// Positions are Kodub's own.
async function handleProfileRuns(request, url, env, cfg, origin, ctx) {
    const nick = (url.searchParams.get("nick") ?? "").slice(0, 100);
    const ids = [...new Set((url.searchParams.get("tracks") ?? "").split(","))].filter((id) => HEX64.test(id)).sort();
    if (!ids.length || ids.length > PROFILE_RUNS_MAX) return plain(400, "Bad tracks", origin);
    if (!nick.trim() || !accounts(env) || profileBanned(cfg, nick)) return json({ found: false }, origin);
    const cacheKey = profileCacheKey("profile-runs", nick, "/" + ids.join(","));
    const hit = await cacheMatch(cacheKey);
    if (hit) return withCors(hit, origin);
    const userId = await profileOwner(env, nick, ctx);
    if (!userId) return withCors(cachedJson({ found: false }, PROFILE_CACHE_S), origin);
    const runs = {};
    const failed = [];
    await Promise.all(ids.map(async (trackId) => {
        try {
            const [entry, total] = await Promise.all([
                fetchUpstreamJson(cfg, request, "/v6/leaderboardUserEntry", { version: DEFAULT_VERSION, trackId, userTokenHash: userId, onlyVerified: "false" }),
                boardTotal(cfg, request, trackId),
            ]);
            runs[trackId] = Number.isSafeInteger(entry?.position) ? { position: entry.position, frames: Number.isSafeInteger(entry.frames) ? entry.frames : null, total } : null;
        } catch {
            failed.push(trackId);
        }
    }));
    const response = cachedJson({ found: true, runs, failed }, failed.length ? 30 : PROFILE_RUNS_CACHE_S);
    if (!failed.length) ctx.waitUntil(caches.default.put(cacheKey, response.clone()).catch(() => {}));
    return withCors(response, origin);
}

// ip -> { at, n }: one instance's count of profile calls from an address, so a script can't walk every name.
const profileCallers = new Map();

function profileLimited(request) {
    const ip = request.headers.get("CF-Connecting-IP") || "";
    const now = Date.now();
    const hit = profileCallers.get(ip);
    if (!hit || now - hit.at > PROFILE_IP_WINDOW_MS) {
        if (profileCallers.size > 5000) profileCallers.clear();
        profileCallers.set(ip, { at: now, n: 1 });
        return false;
    }
    return ++hit.n > PROFILE_IP_LIMIT;
}

// Runs on the board the snapshot hasn't seen; everything when there is no snapshot of it.
async function unseenRuns(env, track, entries) {
    const saved = (await verdictSnapshot(env))?.tracks?.[track.trackId];
    return saved ? entries.filter((e) => !(e.id <= saved.top)) : entries;
}

async function blockedRuns(env, cfg, track, view) {
    const anti = antiCheat(env);
    if (!anti || track.week == null) return null;
    const hit = verdicts.get(track.trackId);
    const known = hit && view.entries.every((e) => hit.known.has(e.id));
    if (known && (Date.now() - hit.at < ANTICHEAT_TTL_MS || doLimited())) {
        cfg.reverts = hit.reverts;
        return hit.blocked;
    }
    if (doLimited()) return fallbackBlocked(env, cfg, track, view);
    const saved = await snapshotBlocked(env, cfg, track, view);
    if (saved) return saved;
    const entries = view.entries.map((e) => ({ id: e.id, userId: e.userId, frames: e.frames, nickname: e.nickname }));
    const verdict = await anti.classify(track.trackId, track.week, entries, cfg.ownerUserIds);
    const blocked = new Set(verdict.blocked);
    cfg.reverts = verdict.reverts;
    verdicts.delete(track.trackId);
    verdicts.set(track.trackId, { at: Date.now(), known: new Set(view.entries.map((e) => e.id)), blocked, reverts: verdict.reverts });
    if (verdicts.size > BOARD_CACHE_MAX) verdicts.delete(verdicts.keys().next().value);
    return blocked;
}

async function handleLeaderboard(request, url, env, cfg, origin, ctx) {
    const params = url.searchParams;
    const track = await trackContext(cfg, params.get("trackId"), params.get("nswsWeek"));
    const skip = intParam(params.get("skip"), 0, Number.MAX_SAFE_INTEGER);
    const amount = intParam(params.get("amount"), 1, PAGE_SIZE);
    const read = readOptions(params);
    const hash = await callerHash(params, track);
    const owner = cfg.owner || await isOwner(params.get("userToken"), cfg);
    if (campaignClosed(track, owner)) return json({ total: 0, entries: [], userEntry: null, medals: null }, origin);

    const stored = await orderTies(env, track, await loadView(cfg, request, track, read));
    if (track.week != null) observeNames(env, ctx, await unseenRuns(env, track, stored.entries));
    // If the anti-cheat is unreachable the board still loads, filtered by its last verdicts.
    cfg.blocked = await blockedRuns(env, cfg, track, stored).catch((err) => {
        noteDoError(err);
        console.error("anti-cheat unavailable:", err && err.message);
        return fallbackBlocked(env, cfg, track, stored);
    });
    const view = applyReverts(stored, cfg.reverts);
    const ranked = view.entries.filter((e) => !isBanned(e, cfg));
    if (skip === 0 && cfg.blocked && !cfg.blockedFallback && read.version === DEFAULT_VERSION && read.onlyVerified === "false") noteWr(env, ctx, track, ranked[0]);
    let page = ranked.slice(skip, skip + amount);
    if (!view.complete && !track.hiddenId && page.length < amount) {
        const rawSkip = Math.max(skip, ranked.length) + (view.entries.length - ranked.length);
        page = page.concat(await readPastScan(cfg, request, track, read, rawSkip, amount - page.length));
    }
    if (track.secret && !owner) page = page.map((entry, i) => shield(entry, skip + i + 1, hash, cfg));

    const body = {
        total: filteredTotal(view, cfg),
        entries: censorNames(page),
        userEntry: hash ? censorNames(await ownEntry(cfg, request, track, read, view, hash)) : null,
    };
    if (owner && track.secret) body.owner = true;
    if (track.week != null && track.week >= MEDAL_FORMULA_FROM_WEEK && track.week !== HALLOWEEN.week
        && read.version === DEFAULT_VERSION && read.onlyVerified === "false") {
        body.medals = await medalTimes(env, ctx, cfg, track, view, ranked).catch((err) => {
            console.error("medal times failed:", err && err.message);
            return undefined;
        });
    }
    // Only the owner's reply says which runs are flagged, so no one else can read it from the network panel.
    if (owner && track.week != null && !doLimited()) {
        const marks = await antiCheat(env)?.ownerMarks(track.trackId).catch(() => null);
        if (marks) {
            // A hidden run's stand-in shows as REVERT_ID_BASE + its own id.
            const own = (id) => id >= REVERT_ID_BASE ? id - REVERT_ID_BASE : id;
            body.flagged = page.map((e) => e.id).filter((id) => marks.flagged.includes(id));
            body.wheel = page.map((e) => e.id).filter((id) => marks.wheel.includes(own(id)));
            body.stick = page.map((e) => e.id).filter((id) => marks.stick?.includes(own(id)));
        }
    }
    const response = json(body, origin);
    // The profile window reads every board; its copy may stay in this caller's browser (the reply can hold their own entry).
    const live = track.secret || (track.week === CAMPAIGN.week && Date.now() < CAMPAIGN.until);
    if (params.get("nswsProfile") === "1") response.headers.set("Cache-Control", "private, max-age=" + (live ? PROFILE_BOARD_LIVE_S : PROFILE_BOARD_ENDED_S));
    return response;
}

async function handleUserEntry(request, url, env, cfg, origin) {
    const params = url.searchParams;
    const track = await trackContext(cfg, params.get("trackId"), params.get("nswsWeek"));
    const hash = await callerHash(params, track);
    if (!hash || campaignClosed(track, cfg.owner || await isOwner(params.get("userToken"), cfg))) return json(null, origin);
    const read = readOptions(params);
    const stored = await orderTies(env, track, await loadView(cfg, request, track, read));
    const reverts = track.week != null ? (await verdictSnapshot(env))?.tracks?.[track.trackId]?.reverts : null;
    return json(censorNames(await ownEntry(cfg, request, track, read, applyReverts(stored, reverts), hash)), origin);
}

function postUpstream(request, cfg, path, body) {
    return fetch(new URL(path, cfg.upstream).toString(), {
        method: "POST",
        headers: upstreamRequestHeaders(request, cfg.upstreamOrigin),
        body,
        redirect: "manual",
    });
}

// Replaces one field of a form body and leaves every other byte as it came, so
// the recording and car style reach upstream exactly as the game encoded them.
function replaceFormValue(body, name, value) {
    return body.split("&").map((part) => (part.split("=", 1)[0] === name ? name + "=" + value : part)).join("&");
}

// Where the run lands on the board as it stood just before it was sent,
// counting only players who aren't banned. Upstream keeps each player's best
// run, and a run tying someone else's ranks behind it.
function recountPositions(before, hash, frames, upstreamPrevious, cfg) {
    const rank = rankOf(before, hash, cfg);
    const best = rank ? Math.min(frames, rank.entry.frames) : frames;
    let ahead = 0;
    for (const e of before.entries) if (e.userId !== hash && !isBanned(e, cfg) && e.frames <= best) ahead++;
    const positions = { newPosition: ahead + 1 };
    if (rank) positions.previousPosition = rank.position;
    // No earlier run: keep upstream's "unranked" value (0) or its "last place".
    else if (upstreamPrevious > 0) positions.previousPosition = filteredTotal(before, cfg) + 1;
    return positions;
}

// A new run makes the kept copies of its board stale.
function forgetBoards(...trackIds) {
    for (const key of boards.keys()) {
        if (trackIds.some((id) => id && key.includes("|" + id + "|"))) boards.delete(key);
    }
    for (const id of trackIds) verdicts.delete(id);
}

// "address|what" -> { at, n }, per instance: a brake on scripts that make up a new account for every request, which
// no per-account limit sees. The numbers leave room for a classroom on one address.
const writeHits = new Map();

function writeFlood(request, what, max, windowMs = 600_000) {
    const ip = request.headers.get("CF-Connecting-IP");
    if (!ip) return false;
    const key = ipScope(ip) + "|" + what;
    const now = Date.now();
    if (writeHits.size > 20_000) writeHits.clear();
    const hit = writeHits.get(key);
    if (!hit || now - hit.at > windowMs) {
        writeHits.set(key, { at: now, n: 1 });
        return false;
    }
    return ++hit.n > max;
}

// What one address may ask of the API: [path, group, per 10 minutes, per UTC day]; the first match counts. Past either,
// its calls are refused here, before they cost a Durable Object request or a row, until the window or the day ends.
// Held per Worker instance. The numbers leave room for a classroom on one address.
const CALL_LIMITS = [
    [/^\/nsws\/beat$/, "beat", 600, 8000],
    [/^\/nsws\/chat$/, "chat", 300, 3000],
    [/^\/nsws\/chat\/poll$/, "chat/poll", 4000, 25_000],
    [/^\/nsws\/chat\/send$/, "chat/send", 1500, 8000],
    [/^\/nsws\/chat\/upload$/, "chat/upload", 200, 1500],
    [/^\/nsws\/chat\/file\//, "chat/file", 3000, 15_000],
    [/^\/nsws\/sock\/open$/, "sock/open", 300, 3000],
    // A cup on a network that holds streams back sends several of these a second for each player.
    [/^\/nsws\/sock\//, "sock", Infinity, 40_000],
    [/^\/nsws\/device\/status$/, "device/status", 1500, 6000],
    [/^\/nsws\/crates\//, "crates", 900, 6000],
    [/^\/nsws\/tracks\/asset/, "assets", 4000, 20_000],
    [/^\/nsws\/([a-z-]+)/, null, 1000, 6000],
    [/^\/v6\//, "v6", 4000, 25_000],
];
const RUNS_PER_10_MIN = 300;
const RUNS_PER_DAY = 2000;
// Everything together, so an address at several limits still leaves the day's 100,000 requests to the other players.
const CALLS_PER_DAY = 40_000;
const callHits = new Map();

function countCall(key, per10, perDay, now) {
    const day = Math.floor(now / 86_400_000);
    let hit = callHits.get(key);
    if (hit?.day !== day) callHits.set(key, hit = { day, today: 0, at: now, n: 0 });
    if (now - hit.at >= 600_000) {
        hit.at = now;
        hit.n = 0;
    }
    if (hit.today >= perDay) return (day + 1) * 86_400_000 - now;
    if (hit.n >= per10) return hit.at + 600_000 - now;
    hit.n++;
    hit.today++;
    return 0;
}

// How long (ms) this address has to wait before this call, or 0.
function callWait(request, path) {
    const ip = request.headers.get("CF-Connecting-IP");
    if (!ip) return 0;
    const now = Date.now();
    if (callHits.size > 20_000) {
        const day = Math.floor(now / 86_400_000);
        for (const [key, hit] of callHits) if (hit.day !== day || now - hit.at > 3600_000) callHits.delete(key);
        if (callHits.size > 20_000) callHits.clear();
    }
    const scope = ipScope(ip) + "|";
    if (path === "/v6/leaderboard" && request.method === "POST") {
        return countCall(scope + "runs", RUNS_PER_10_MIN, RUNS_PER_DAY, now);
    }
    for (const [pattern, group, per10, perDay] of CALL_LIMITS) {
        const m = pattern.exec(path);
        if (m) return countCall(scope + (group ?? m[1]), per10, perDay, now) || countCall(scope + "all", Infinity, CALLS_PER_DAY, now);
    }
    return 0;
}

function tooMany(request, path, wait) {
    if (/^\/nsws\/cup\/(host|join|mux)$/.test(path)) return socketRefusal("IpLimit");
    const minutes = Math.ceil(wait / 60_000);
    const when = minutes < 60 ? minutes + (minutes === 1 ? " minute" : " minutes") : Math.round(minutes / 60) + (minutes < 90 ? " hour" : " hours");
    const retry = Math.ceil(wait / 1000);
    const origin = request.headers.get("Origin") || "*";
    if (path === "/nsws/sock/open") return json({ refused: "IpLimit" }, origin);
    const response = json({ error: "Too many requests from your network. Try again in " + when + ".", retry }, origin, 429);
    response.headers.set("Retry-After", String(retry));
    return response;
}

const ACCOUNT_WRITES_PER_10_MIN = {
    "names/claim": 100, "clips/add": 200, "clips/share": 60, "clips/view": 600, "refer/redeem": 30, "presets/save": 200,
    "presets/share": 60, "presets/accept": 200, "bingo/mark": 400, "bingo/reset": 60, "blocks/set": 300, "tags/buy": 100,
    "wrapped/me": 200, "campaign/here": 600, "device/offer": 60,
};

// Cup chat rooms one address may open in ten minutes; each new code is a Durable Object of its own.
const CUP_CHATS_PER_IP = 30;
const cupChatHits = new Map();

function cupChatFlood(ip, code) {
    if (!ip) return false;
    const now = Date.now();
    if (cupChatHits.size > 5000) cupChatHits.clear();
    let hit = cupChatHits.get(ip);
    if (!hit || now - hit.at > 600_000) cupChatHits.set(ip, hit = { at: now, codes: new Set() });
    hit.codes.add(code);
    return hit.codes.size > CUP_CHATS_PER_IP;
}

// Adds what the macro checks saw to the run's flags, so it shows under Suspicious runs.
function withMacro(flags, macro) {
    if (!macro.upload && !macro.page) return flags;
    let f = {};
    try {
        f = flags ? JSON.parse(flags) : {};
    } catch {}
    if (macro.upload) f.macro = macro.upload;
    if (macro.page) f.pageMacro = macro.page;
    return JSON.stringify(f);
}

// Tripwire reports from mod/nsws_guard.js (PROXY.md, "Tripwires"). Only the owner sees them; nobody is stopped.
const GUARD_PER_IP_10_MIN = 30;
const guardHits = new Map();
// "file|hash" pairs a site is known to have served; the rest go to AntiCheat.checkFiles.
const knownFiles = new Set();

function guardFlood(ip) {
    if (!ip) return false;
    const now = Date.now();
    if (guardHits.size > 5000) guardHits.clear();
    const hit = guardHits.get(ip);
    if (!hit || now - hit.at > 600_000) {
        guardHits.set(ip, { at: now, n: 1 });
        return false;
    }
    return ++hit.n > GUARD_PER_IP_10_MIN;
}

async function handleGuard(request, env, cfg, origin, text) {
    const report = readGuardReport(text);
    if (!report) return plain(400, "Bad request", origin);
    const events = report.events;
    // The page's own address isn't the site the browser says it is on: a copy run from disk, or a forged Origin.
    const site = report.base && report.base.origin === origin ? report.base.href : null;
    if (report.base && !site) {
        const at = /^https?:$/.test(report.base.protocol) ? report.base.origin : report.base.protocol + "//";
        events.push({ k: "host", d: "page at " + at + " reached the API as " + origin, tr: null, n: 1 });
    }
    const unknown = site && report.files ? report.files.filter(([f, h]) => !knownFiles.has(f + "|" + h) && !pastFile(f, h)) : [];
    // Only reports that reach AntiCheat count against an address (a school shares one).
    if (!events.length && !unknown.length) return json({ ok: true }, origin);
    if (guardFlood(request.headers.get("CF-Connecting-IP"))) return json({ error: "slow down" }, origin, 429);
    if (await isOwner(report.token, cfg)) return json({ ok: true }, origin);
    const anti = antiCheat(env);
    if (!anti) return json({ ok: true }, origin);
    if (doLimited()) return busy(origin);
    if (unknown.length) {
        const result = await anti.checkFiles(site, unknown);
        if (knownFiles.size > 2000) knownFiles.clear();
        for (const [f, h] of result.known) knownFiles.add(f + "|" + h);
        for (const m of result.mismatched) {
            events.push({ k: "files", d: m.file + ": " + m.hash + " (site serves " + m.served + ")", tr: null, n: 1, ref: m.file + "|" + m.hash });
        }
    }
    if (!events.length) return json({ ok: true }, origin);
    for (const e of events) e.dkey = await tripKey(e);
    await anti.trip({ userId: await sha256Hex(report.token), nickname: report.nickname, client: guardClient(request, report.app), site: new URL(origin).host, events });
    return json({ ok: true }, origin);
}

// An upload should come from an open tab of the site (TrafficStats.onSite). Null when it did or when that can't be told.
const QUICK_SLACK_MS = 60_000;
async function siteCheck(env, request, token, sessionId, frames, achieved) {
    if (!env.TRAFFIC || doLimited()) return null;
    try {
        const account = (await sha256Hex("nsws-online:" + token)).slice(0, 32);
        const sid = /^[0-9a-f]{32}$/.test(sessionId ?? "") ? sessionId : null;
        const at = await env.TRAFFIC.get(env.TRAFFIC.idFromName("global")).onSite(account, sid, request.headers.get("CF-Connecting-IP"));
        if (!at.on) return at.capped ? null : sid ? "nobeat" : "offsite";
        // A queued run (nswsAchievedAt) was set before this tab opened.
        if (achieved == null && Date.now() - at.start + QUICK_SLACK_MS < frames) return "quick";
        return null;
    } catch (err) {
        noteDoError(err);
        return null;
    }
}

// Pages from before macros stopped locking players out still report here. Nothing is kept and nobody is locked.
async function handleMacroReport(request, env, cfg, origin) {
    return json({ left: 0 }, origin);
}

function antiCheatRejected(origin) {
    return plain(422, "Run failed the anti-cheat check", origin);
}

function effortParam(value) {
    return /^[0-9]{1,12}$/.test(value ?? "") ? Number(value) : null;
}

// A reverted player's run that doesn't beat the hidden one. Kodub would drop it, so it stays here.
async function revertedUpload(request, env, cfg, origin, track, read, anti, run) {
    let shown = await loadView(cfg, request, track, read).catch(() => null);
    if (shown) {
        cfg.blocked = await blockedRuns(env, cfg, track, shown).catch(() => null);
        shown = applyReverts(shown, cfg.reverts);
    }
    const id = await anti.heldRun(run);
    const wheel = id != null ? await wheelOf(run.keep) : null;
    if (wheel) await anti.noteWheel(id - REVERT_ID_BASE, track.trackId, wheel.ok, wheel.stick).catch(() => {});
    if (id != null) await refreshVerdicts(env, anti, track.trackId);
    const rank = shown ? rankOf(shown, run.userId, cfg) : null;
    const newPosition = shown?.complete ? recountPositions(shown, run.userId, run.frames, 0, cfg).newPosition : rank?.position ?? 1;
    return json({ uploadId: id ?? rank?.entry.id ?? null, previousPosition: rank?.position ?? 0, newPosition }, origin);
}

async function handleRevertRecordings(request, url, env, cfg, origin) {
    const ids = (url.searchParams.get("ids") ?? "").split(",").map(Number);
    const others = ids.filter((id) => !(id >= REVERT_ID_BASE));
    const upstream = others.length
        ? await fetchUpstreamJson(cfg, request, "/v6/recordings", { version: url.searchParams.get("version") ?? DEFAULT_VERSION, ids: others.join(",") })
        : [];
    const kept = await antiCheat(env)?.revertRecordings(ids.filter((id) => id >= REVERT_ID_BASE).map((id) => id - REVERT_ID_BASE)) ?? {};
    let next = 0;
    return json(ids.map((id) => (id >= REVERT_ID_BASE ? kept[id - REVERT_ID_BASE] ?? null : upstream?.[next++] ?? null)), origin);
}

async function handleSubmit(request, url, env, cfg, origin, ctx) {
    const raw = await request.text();
    const form = new URLSearchParams(raw);
    const trackId = form.get("trackId") ?? "";
    const token = form.get("userToken") ?? "";
    const frames = Number(form.get("frames"));
    // The checks below read the first value of a field; Kodub must never be handed a second one to read instead.
    if (["trackId", "userToken", "frames", "recording", "nickname", "carStyle"].some((name) => form.getAll(name).length > 1)) throw new BadRequest();
    // Not a submission this Worker understands: forward it as it came.
    if (!HEX64.test(trackId) || !HEX64.test(token) || !Number.isSafeInteger(frames)) {
        return withCors(await postUpstream(request, cfg, url.pathname, raw), origin);
    }

    const track = await trackContext(cfg, trackId, url.searchParams.get("nswsWeek"));
    const hash = await sha256Hex(token);
    observeNames(env, ctx, [{ userId: hash, nickname: form.get("nickname") }]);
    const ownerUpload = cfg.owner || await isOwner(token, cfg);
    const uploadBan = ownerUpload ? null : await uploadBanOf(hash, env, cfg);
    if (uploadBan) return bannedUpload(uploadBan, origin);
    const campaign = track.week === CAMPAIGN.week;
    if (campaignClosed(track, ownerUpload)) return json({ error: "closed", opens: CAMPAIGN.from }, origin, 409);
    const read = readOptions(form);
    let body = track.hiddenId ? replaceFormValue(raw, "trackId", track.hiddenId) : raw;
    const uploadNick = form.get("nickname");
    if (typeof uploadNick === "string" && censor(uploadNick) !== uploadNick) body = replaceFormValue(body, "nickname", censor(uploadNick));

    // Upstream reports positions on the board it stored the run on, counting
    // banned players (and, for a hidden week, missing the runs still under the
    // real id). The board from just before the run lets both be recounted the
    // way the leaderboard shows them.
    // Runs on these boards are replayed first; a run that doesn't really finish on the
    // time it claims never reaches Kodub.
    const anti = track.week != null && !ownerUpload ? antiCheat(env) : null;
    let check = null;
    if (anti && doLimited()) {
        noteUploadOutage(env, ctx);
        return busy(origin);
    }
    if (anti) {
        const recording = form.get("recording") ?? "";
        const nickname = (form.get("nickname") ?? "").slice(0, 64);
        const key = await sha256Hex(trackId + "|" + frames + "|" + recording);
        const prep = await anti.prepareSubmit(trackId, key, hash);
        if (prep.rejected) return antiCheatRejected(origin);
        // A macro only flags the run for the owner (Suspicious runs); it still uploads.
        const pageMacro = url.searchParams.get("nswsMacro");
        const macro = { upload: await macroReason(recording), page: MACRO_REASONS.has(pageMacro) ? pageMacro : null };
        const onSite = siteCheck(env, request, token, url.searchParams.get("nswsS"), frames, url.searchParams.get("nswsAchievedAt"));
        let state = "pending";
        const payload = prep.payload ?? (campaign && campaignTrack(trackId) ? CAMPAIGN_PAYLOAD : null);
        if (payload) {
            const result = await runChecker(env).check(payload, recording, frames);
            if (!result.valid) {
                await anti.reject({ key, track: trackId, week: track.week, userId: hash, nickname, frames, reason: result.reason, recording });
                return antiCheatRejected(origin);
            }
            state = "valid";
        }
        const carStyle = (form.get("carStyle") ?? "").slice(0, 256);
        const effort = { drivenMs: effortParam(url.searchParams.get("nswsDriven")), tries: effortParam(url.searchParams.get("nswsTries")) };
        if (prep.revert && state === "valid" && frames >= prep.revert.hidden_frames) {
            return revertedUpload(request, env, cfg, origin, track, read, anti,
                { track: trackId, week: track.week, userId: hash, nickname, frames, keep: recording, carStyle, ...effort });
        }
        await anti.expect({ track: trackId, userId: hash, frames, state });
        const trip = { page: readTripCodes(url.searchParams.get("nswsTrip")), site: await onSite };
        check = { recording, nickname, state, carStyle, effort, macro, trip, banned: prep.banned };
    }

    let before = await loadView(cfg, request, track, read).catch(() => null);
    if (before) {
        cfg.blocked = await blockedRuns(env, cfg, track, before).catch(() => null);
        before = applyReverts(before, cfg.reverts);
    }
    // Once Kodub has the run, a player closing the tab mustn't cut off what follows: the page won't send it again.
    const sent = sendRun(request, url, env, cfg, origin, ctx, { form, body, track, trackId, hash, frames, anti, check, before, campaign, ownerUpload });
    ctx.waitUntil(sent.catch(() => {}));
    return sent;
}

async function sendRun(request, url, env, cfg, origin, ctx, run) {
    const { form, body, track, trackId, hash, frames, anti, check, before, campaign, ownerUpload } = run;
    const response = await postUpstream(request, cfg, url.pathname, body);
    forgetBoards(track.trackId, track.hiddenId);
    const text = await response.text();
    let result = null;
    try {
        result = JSON.parse(text);
    } catch {
        /* not JSON - handed back untouched below */
    }
    // A referred player's first upload to an NSWS board is what earns their referrer the point.
    let played = null;
    if (response.ok && track.week != null) {
        played = accounts(env)?.uploaded(hash).catch(() => null) ?? null;
        if (played) ctx.waitUntil(played);
    }
    // The owner sees which runs were set on a steering wheel or steering stick, their own too (those skip the anti-cheat).
    if (response.ok && track.week != null && !doLimited()) {
        const uploadId = typeof result === "number" ? result : result?.uploadId;
        const wheel = Number.isSafeInteger(uploadId) && uploadId > 0 ? await wheelOf(form.get("recording") ?? "") : null;
        if (wheel) ctx.waitUntil(antiCheat(env)?.noteWheel(uploadId, trackId, wheel.ok, wheel.stick).catch(() => {}));
    }
    let achieved = null;
    if (check && response.ok) {
        const uploadId = typeof result === "number" ? result : result?.uploadId;
        achieved = await achievedAt(env, url.searchParams.get("nswsAchievedAt"));
        await anti.confirm({
            track: trackId, week: track.week, uploadId, userId: hash, nickname: check.nickname, frames,
            state: check.state, recording: check.state === "pending" ? check.recording : null,
            achieved,
            keep: check.recording, carStyle: check.carStyle, ...check.effort, played: await played,
            flags: withTrip(withMacro(await inputFlags(check.recording, frames, check.effort).catch(() => null), check.macro), check.trip),
            macro: !!(check.macro.upload || check.macro.page || check.trip.page || check.trip.site),
        });
        if (track.week === HALLOWEEN.week && trackId === HALLOWEEN.horsemanTrack && check.state === "valid"
            && HALLOWEEN.horsemanFrames != null && frames <= HALLOWEEN.horsemanFrames) {
            ctx.waitUntil(accounts(env)?.beatHorseman(hash).catch(() => {}));
        }
    }
    // A run nobody else will see lights no window: hidden, banned, or only waiting to be checked.
    let windows = null;
    if (campaign && response.ok && campaignTrack(trackId) && (ownerUpload || (check?.state === "valid" && !check.banned))) {
        const id = typeof result === "number" ? result : result?.uploadId ?? null;
        const nickname = (form.get("nickname") ?? "").slice(0, 64);
        if (!isBanned({ id, userId: hash, nickname }, cfg)) {
            windows = await campaignUpload(env, ctx, { userId: hash, nickname, track: trackId, frames, run: id, achieved, owner: ownerUpload, car: form.get("carStyle") });
        }
    }
    if (!response.ok || !result || typeof result !== "object" || !Number.isSafeInteger(result.newPosition)) {
        return new Response(text, {
            status: response.status,
            headers: {
                "Content-Type": response.headers.get("Content-Type") || "text/plain; charset=utf-8",
                "Cache-Control": "no-store",
                ...corsHeaders(origin),
            },
        });
    }

    if (before?.complete) {
        const positions = recountPositions(before, hash, frames, result.previousPosition, cfg);
        result.newPosition = positions.newPosition;
        if (Number.isSafeInteger(result.previousPosition) && positions.previousPosition != null) {
            result.previousPosition = positions.previousPosition;
        }
    } else if (before && !track.hiddenId) {
        // Only part of a big board was read: take off the banned players found in it.
        result.newPosition = withoutBannedAbove(before, result.newPosition, cfg);
        result.previousPosition = withoutBannedAbove(before, result.previousPosition, cfg);
    }
    if (windows) result.campaign = windows;
    return json(result, origin);
}

// { at, town }: the Holiday Campaign's counters as this instance last had them.
let campaignSeen = null;
// Whose windows this instance knows, in order, the count it last had an answer at, and when it may ask again.
const windowsSeen = { list: [], lit: 0, retry: 0 };

// The run is already on the board and the page won't send it again, so a refused call (the object restarting) is
// tried again after the reply. The same run twice lights one window all the same.
async function campaignUpload(env, ctx, run) {
    const light = async () => {
        const lit = await accounts(env)?.campaignRun(run);
        if (lit) campaignSeen = { at: Date.now(), town: lit.town };
        return lit?.reply ?? null;
    };
    try {
        return await light();
    } catch (err) {
        noteDoError(err);
        console.error("campaign window not saved:", err && err.message);
        ctx.waitUntil((async () => {
            for (const wait of CAMPAIGN_RETRY_MS) {
                await new Promise((resolve) => setTimeout(resolve, wait));
                try {
                    return await light();
                } catch {}
            }
        })());
        return null;
    }
}

async function campaignTown(env) {
    const now = Date.now();
    if (now < CAMPAIGN.from) return emptyTown();
    const ttl = now < CAMPAIGN.until ? CAMPAIGN_TTL_MS : CAMPAIGN_ENDED_TTL_MS;
    if (campaignSeen && (now - campaignSeen.at < ttl || doLimited())) return campaignSeen.town;
    if (doLimited() || !accounts(env)) return null;
    // Requests that come in meanwhile get the old counts instead of asking too.
    const old = campaignSeen;
    if (old) campaignSeen = { at: now, town: old.town };
    try {
        const town = await accounts(env).campaignTown();
        // An upload may have brought newer counts meanwhile.
        if (!campaignSeen || town.lit >= campaignSeen.town.lit) campaignSeen = { at: Date.now(), town };
        return campaignSeen.town;
    } catch (err) {
        noteDoError(err);
        console.error("campaign unavailable:", err && err.message);
        return old?.town ?? null;
    }
}

// GET /nsws/campaign: the town for everybody. now is the clock the page counts down with, so nothing may keep the reply.
async function handleCampaign(env, cfg, origin) {
    const town = await campaignTown(env);
    if (!town) return doLimited() ? busy(origin) : json({ error: "unavailable" }, origin, 503);
    const boards = town.recent.length ? (await verdictSnapshot(env))?.tracks : null;
    const shown = town.recent.filter((w) => !isBanned({ id: w.run, userId: w.user, nickname: w.nick }, cfg)
        && !boards?.[w.track]?.blocked?.includes(w.run) && !boards?.[w.track]?.bans?.includes(w.user));
    return json({
        now: Date.now(), from: CAMPAIGN.from, until: CAMPAIGN.until, goal: CAMPAIGN.goal, steps: CAMPAIGN.steps,
        lit: town.lit, players: town.players, reached: town.reached,
        tracks: CAMPAIGN.tracks.map((t) => ({ id: t.id, finishers: town.finishers[t.id] ?? 0 })),
        recent: shown.slice(0, CAMPAIGN_RECENT_SHOWN).map((w) => ({ name: censor(w.nick) || "Anonymous", track: w.track, at: w.at, car: w.car })),
    }, origin);
}

// Windows never change hands, so only the new ones are asked for, once each time the count has gone up.
async function campaignWindows(env, lit) {
    const seen = windowsSeen;
    const from = seen.list.length;
    if (Math.min(lit, CAMPAIGN.goal) <= from || lit <= seen.lit || Date.now() < seen.retry || doLimited() || !accounts(env)) return seen.list;
    // Requests that come in meanwhile get the names there are, unless there are none yet. Only for a while: the request
    // asking may be cut off before it has them.
    if (from) seen.retry = Date.now() + CAMPAIGN_NAMES_WAIT_MS;
    try {
        const rows = await accounts(env).campaignWindows(from);
        rows.forEach(([userId, nickname, name, track], i) => (seen.list[from + i] = { userId, nickname, track, shown: [name, track] }));
        seen.lit = Math.max(seen.lit, lit);
        seen.retry = 0;
    } catch (err) {
        noteDoError(err);
        console.error("campaign windows unavailable:", err && err.message);
        seen.retry = Date.now() + CAMPAIGN_NAMES_WAIT_MS;
    }
    return seen.list;
}

// GET /nsws/campaign/windows?from=N: whose windows N + 1 and up are.
async function handleCampaignWindows(url, env, cfg, origin) {
    const value = url.searchParams.get("from") ?? "";
    const from = Number(value);
    if (!/^[0-9]{1,4}$/.test(value) || from > CAMPAIGN.goal) return plain(400, "Bad request", origin);
    const town = await campaignTown(env);
    const list = town && await campaignWindows(env, town.lit);
    if (!list || (town.lit && !list.length)) return doLimited() ? busy(origin) : json({ error: "unavailable" }, origin, 503);
    const boards = (await verdictSnapshot(env))?.tracks;
    const bans = CAMPAIGN.tracks.map((t) => new Set(boards?.[t.id]?.bans));
    return json({
        from,
        names: list.slice(from).map((w) => (isBanned(w, cfg) || bans[w.track]?.has(w.userId) ? ["Anonymous", w.track] : w.shown)),
    }, origin);
}

async function passThrough(request, url, cfg, origin, ctx) {
    const target = new URL(cfg.upstream);
    target.pathname = url.pathname;
    target.search = url.search;

    // Multiplayer signalling (/v6/multiplayer/host, /v6/multiplayer/join) is
    // a WebSocket upgrade: forward it untouched and hand back the 101 as-is.
    // A 101 response cannot be cloned or have headers appended.
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
        return fetch(new Request(target.toString(), {
            method: request.method,
            headers: upstreamRequestHeaders(request, cfg.upstreamOrigin),
            body: request.body,
        }));
    }

    const ttl = request.method === "GET" ? CACHE_TTL[url.pathname] : undefined;
    // Key on the URL alone. CORS headers are added per-request afterwards,
    // so a response cached for one origin is still correct for the next.
    const cacheKey = ttl ? new Request(target.toString(), { method: "GET" }) : null;

    if (cacheKey) {
        // A broken or unavailable cache must never take the proxy down with
        // it, so every cache operation falls open to the upstream fetch.
        try {
            const hit = await caches.default.match(cacheKey);
            if (hit) return withCors(hit, origin);
        } catch {
            /* cache unavailable - fall through and fetch upstream */
        }
    }

    let response;
    try {
        response = await fetch(target.toString(), {
            method: request.method,
            headers: upstreamRequestHeaders(request, cfg.upstreamOrigin),
            body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
            redirect: "manual",
        });
    } catch {
        return plain(502, "Upstream unreachable", origin);
    }

    if (cacheKey && response.status === 200) {
        const headers = new Headers(response.headers);
        headers.delete("set-cookie");
        headers.set("Cache-Control", `public, max-age=${ttl}`);
        const cacheable = new Response(response.body, {
            status: 200,
            statusText: response.statusText,
            headers,
        });
        ctx.waitUntil(caches.default.put(cacheKey, cacheable.clone()).catch(() => {}));
        return withCors(cacheable, origin);
    }

    return withCors(response, origin);
}

// The game syncs the profile from here at startup, so this is where most players' names are seen.
async function handleUserRead(request, url, env, cfg, origin, ctx) {
    const response = await passThrough(request, url, cfg, origin, ctx);
    const token = url.searchParams.get("userToken") ?? "";
    if (response.ok && HEX64.test(token)) {
        const [user, userId] = await Promise.all([response.clone().json().catch(() => null), sha256Hex(token)]);
        observeNames(env, ctx, [{ userId, nickname: user?.nickname }]);
    }
    return response;
}

// A profile save may only take a name nobody else holds. A player who already had the
// name upstream before it was registered to someone else keeps it.
async function handleUserUpdate(request, url, env, cfg, origin) {
    const raw = await request.text();
    const form = new URLSearchParams(raw);
    const token = form.get("userToken") ?? "";
    const nickname = form.get("nickname");
    if (nickname != null && findSlurs(nickname).length) return json({ nicknameBlocked: true }, origin, 422);
    // 409 makes the game put the old name and country back, as for a taken name. A banned player may still change their car.
    const ban = HEX64.test(token) ? cfg.ipBan ?? await accountBanOf(await sha256Hex(token), env) : null;
    if (ban) {
        if (nickname != null && renameRefused(ban, nickname)) return json({ nicknameTaken: true, banned: true }, origin, 409);
        const current = await fetchUpstreamJson(cfg, request, "/v6/user", { version: form.get("version") || DEFAULT_VERSION, userToken: token }).catch(() => null);
        const moved = !current
            || (nickname != null && nameKey(current.nickname) !== nameKey(nickname))
            || (form.get("countryCode") || null) !== (current.countryCode || null);
        if (moved) return json({ nicknameTaken: true, banned: true }, origin, 409);
        return withCors(await postUpstream(request, cfg, url.pathname, raw), origin);
    }
    const stub = accounts(env);
    if (stub && HEX64.test(token) && nickname != null && !doLimited()) {
        let taken = false;
        try {
            taken = !(await stub.claimName(await sha256Hex(token), nickname)).available;
        } catch (err) {
            noteDoError(err);
            console.error("accounts unavailable:", err && err.message);
        }
        if (taken) {
            const current = await fetchUpstreamJson(cfg, request, "/v6/user", {
                version: form.get("version") || DEFAULT_VERSION,
                userToken: token,
            }).catch(() => null);
            if (nameKey(current?.nickname) !== nameKey(nickname)) return json({ nicknameTaken: true }, origin, 409);
        }
    }
    return withCors(await postUpstream(request, cfg, url.pathname, raw), origin);
}

const ACCOUNT_PATHS = new Set(["names/check", "names/claim", "clips/list", "clips/get", "clips/add", "clips/view",
    "clips/rename", "clips/delete", "clips/share", "share/get", "refer/me", "refer/redeem", "tags/buy", "tags/equip", "bingo/mark", "bingo/reset", "grind/sync",
    "presets/list", "presets/save", "presets/rename", "presets/delete", "presets/share", "presets/get", "presets/accept",
    "blocks/list", "blocks/set", "campaign/me", "campaign/here", "wrapped/me",
    "device/offer", "device/take", "device/done", "device/status"]);
const HEX32 = /^[0-9a-f]{32}$/;

// The chat only learns about a tag change here, so its players' next messages show the new tag.
async function chatRetag(env, retag) {
    if (!env.CHAT || !retag?.uids?.length) return;
    try {
        await env.CHAT.get(env.CHAT.idFromName("global")).retag(retag.uids, retag.tag);
    } catch (err) {
        console.error("chat retag failed:", err && err.message);
    }
}

// Sent as text/plain JSON, like the chat, so no preflight is needed. Everything but opening
// a shared link needs the player's token; the account is its hash.
async function handleAccounts(request, url, env, fromSite, origin, ipBan) {
    if (!fromSite) return forbidden();
    const path = url.pathname.slice(TRAFFIC_PREFIX.length);
    if (!ACCOUNT_PATHS.has(path)) return plain(404, "Not found", origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "POST") return plain(405, "Method not allowed", origin);
    const stub = accounts(env);
    if (!stub) return plain(503, "Accounts are off", origin);
    const text = await readSmallBody(request, MAX_ACCOUNT_BODY);
    if (text == null) return plain(413, "Too large", origin);
    let body;
    try {
        body = JSON.parse(text);
    } catch {
        return plain(400, "Bad request", origin);
    }
    if (path === "share/get") {
        const share = await stub.getShare(body?.id);
        return share ? json(share, origin) : plain(404, "Not found", origin);
    }
    if (path === "presets/get") {
        const preset = await stub.getPresetShare(body?.code);
        return preset ? json(preset, origin) : plain(404, "Not found", origin);
    }
    if (path === "device/take") {
        // Few enough tries that nobody finds someone's code by guessing.
        if (writeFlood(request, path, 40)) return plain(429, "Too many requests", origin);
        const sent = await stub.takeDevice(body?.id);
        return sent ? json(sent, origin) : plain(404, "Not found", origin);
    }
    if (!HEX64.test(body?.userToken ?? "")) return plain(400, "Bad request", origin);
    if (ACCOUNT_WRITES_PER_10_MIN[path] && writeFlood(request, path, ACCOUNT_WRITES_PER_10_MIN[path])) return plain(429, "Too many requests", origin);
    const userId = await sha256Hex(body.userToken);
    let result;
    switch (path) {
        case "names/check":
        case "names/claim":
            if (ipBan || renameRefused(await accountBanOf(userId, env), body.nickname)) result = { available: false, banned: true };
            else result = path === "names/check" ? await stub.checkName(userId, body.nickname) : await stub.claimName(userId, body.nickname);
            break;
        case "clips/list": result = { clips: await stub.listClips(userId) }; break;
        case "clips/get": result = await stub.getClip(userId, body.id); break;
        case "clips/add": result = await stub.addClip(userId, body.clip); break;
        case "clips/rename": result = await stub.renameClip(userId, body.id, body.name); break;
        case "clips/delete": result = await stub.deleteClip(userId, body.id); break;
        case "clips/share": result = await stub.shareClip(userId, body.code); break;
        case "clips/view": result = await stub.recordView(userId, body.key); break;
        case "refer/me": {
            // The chat's uid for this browser, derived the same way the ChatRoom does.
            const uid = HEX32.test(body.v ?? "") ? (await sha256Hex("nsws-chat:" + body.v)).slice(0, 16) : null;
            const { state, linked, blocks } = await stub.refState(userId, uid);
            await chatRetag(env, linked);
            const accountBan = await accountBanOf(userId, env);
            if (accountBan && linked) await env.CHAT?.get(env.CHAT.idFromName("global")).blockUser(userId, linked.uids, accountBan.until, accountBan.chat, accountBan.reason);
            const ban = accountBan && !accountBan.chat ? accountBan : ipBan ?? accountBan;
            result = ban ? { ...state, blocks, ban: { until: ban.until, chat: ban.chat, reason: ban.reason, ip: !!ban.ip } } : { ...state, blocks };
            break;
        }
        case "refer/redeem": {
            const ip = (await sha256Hex("nsws-refer-ip:" + (request.headers.get("CF-Connecting-IP") || ""))).slice(0, 16);
            result = await stub.redeem(userId, body.code, ip);
            break;
        }
        case "bingo/mark":
        case "bingo/reset": {
            // Pages from before rounds send none; their squares mean other things, so they mark nothing.
            const round = body.round ?? -1;
            const marked = path === "bingo/mark" ? await stub.markBingo(userId, body.week, round, body.squares) : await stub.resetBingo(userId, body.week, round);
            result = marked.error ? marked : marked.state;
            break;
        }
        case "grind/sync": result = await stub.syncGrind(userId, body.id, body.add); break;
        case "presets/list": result = await stub.listPresets(userId); break;
        case "presets/save": result = await stub.savePreset(userId, body.slot, body.name, body.data); break;
        case "presets/rename": result = await stub.renamePreset(userId, body.kind, body.slot, body.name); break;
        case "presets/delete": result = await stub.deletePreset(userId, body.kind, body.slot); break;
        case "presets/share": result = await stub.sharePreset(userId, body.kind, body.slot); break;
        case "presets/accept": result = await stub.acceptPreset(userId, body.code, body.slot); break;
        case "device/offer": result = await stub.offerDevice(userId, body.id, body.data); break;
        case "device/done": result = await stub.deviceDone(userId, body.id, body.device); break;
        case "device/status": result = await stub.deviceStatus(userId, body.id); break;
        case "campaign/me": result = await stub.campaignMe(userId); break;
        case "campaign/here": result = await stub.campaignHere(userId); break;
        case "wrapped/me": result = await stub.wrappedMe(userId); break;
        case "blocks/list": result = { blocks: await stub.listBlocks(userId) }; break;
        case "blocks/set": result = await stub.setBlock(userId, { ref: body.ref, uid: body.uid, nick: body.nick, kind: body.kind ?? null }); break;
        case "tags/buy":
        case "tags/equip": {
            const changed = path === "tags/buy" ? await stub.buyTag(userId, body.tag) : await stub.equipTag(userId, body.tag ?? null);
            if (changed.error) {
                result = changed;
                break;
            }
            await chatRetag(env, changed.retag);
            result = changed.state;
            break;
        }
    }
    if (result == null) return plain(404, "Not found", origin);
    if (result.error === "code" || result.error === "expired" || result.error === "self" || result.error === "already" || result.error === "mutual"
        || result.error === "points" || result.error === "locked" || result.error === "closed" || result.error === "missing" || result.error === "blocks" || result.error === "limit") {
        return json({ error: result.error }, origin, 409);
    }
    if (result.error === "bad") return plain(400, "Bad request", origin);
    if (result.error === "full") return plain(507, "Too many clips", origin);
    if (result.error === "busy") return plain(429, "Too many links", origin);
    return json(result, origin);
}

// A week's boards as the anti-cheat has them. track: one the caller expects in the list, so a week synced a
// moment ago is read again.
async function weekTracks(env, week, track) {
    const age = trackWeeks ? Date.now() - trackWeeks.at : Infinity;
    if (age > TRACK_WEEKS_TTL_MS || (trackWeeks.map.get(track) !== week && age > TRACK_WEEKS_RETRY_MS)) {
        const anti = antiCheat(env);
        if (!anti) return [];
        trackWeeks = { at: Date.now(), map: new Map(await anti.trackWeeks()) };
    }
    return [...trackWeeks.map].filter(([, w]) => w === week).map(([id]) => id);
}

async function hasRun(cfg, request, week, trackId, userId) {
    const ids = [trackId];
    if (cfg.trackSalt && cfg.hiddenFromWeek != null && week >= cfg.hiddenFromWeek) ids.unshift(await hiddenTrackId(cfg.trackSalt, week, trackId));
    for (const id of ids) {
        const entry = await fetchUpstreamJson(cfg, request, "/v6/leaderboardUserEntry", { version: DEFAULT_VERSION, trackId: id, userTokenHash: userId, onlyVerified: "false" });
        if (Number.isSafeInteger(entry?.position)) return true;
    }
    return false;
}

let voteResults = null;

// Best track of the week (PROXY.md "Best track votes"): GET vote/results for everyone, POST vote/cast with a token.
async function handleVote(request, url, env, cfg, origin, ctx) {
    const stub = accounts(env);
    if (!stub) return plain(503, "Accounts are off", origin);
    const path = url.pathname.slice(TRAFFIC_PREFIX.length);
    if (path === "vote/results" && request.method === "GET") {
        if (!voteResults || Date.now() - voteResults.at > VOTE_RESULTS_TTL_MS) voteResults = { at: Date.now(), weeks: await stub.voteResults() };
        return withCors(cachedJson({ weeks: voteResults.weeks }, 30), origin);
    }
    if (path !== "vote/cast") return plain(404, "Not found", origin);
    if (request.method !== "POST") return plain(405, "Method not allowed", origin);
    const text = await readSmallBody(request, MAX_ACCOUNT_BODY);
    let body = null;
    try {
        body = JSON.parse(text);
    } catch {}
    const week = body?.week;
    if (!HEX64.test(body?.userToken ?? "") || !HEX64.test(body.track ?? "") || !Number.isSafeInteger(week)) return plain(400, "Bad request", origin);
    if (week < 1 || isEventWeek(week) || (cfg.currentWeek != null && week > cfg.currentWeek)) return json({ error: "closed" }, origin, 409);
    if (writeFlood(request, "vote/cast", 60)) return plain(429, "Too many requests", origin);
    const userId = await sha256Hex(body.userToken);
    if (cfg.ipBan || await accountBanOf(userId, env)) return json({ error: "banned" }, origin, 403);
    const tracks = await weekTracks(env, week, body.track);
    let result = await stub.castVote(userId, week, body.track, tracks, false);
    if (result.check) {
        const played = await Promise.all(result.check.map((id) => hasRun(cfg, request, week, id, userId)));
        const missing = result.check.filter((_, i) => !played[i]);
        if (missing.length) return json({ error: "unplayed", missing }, origin, 409);
        result = await stub.castVote(userId, week, body.track, tracks, true);
    }
    if (result.error) return plain(400, "Bad request", origin);
    const { retags, ...reply } = result;
    for (const retag of retags ?? []) await chatRetag(env, retag);
    voteResults = { at: Date.now(), weeks: reply.weeks };
    return json(reply, origin);
}

async function readSmallBody(request, limit) {
    const length = Number(request.headers.get("Content-Length"));
    if (length > limit) return null;
    const text = await request.text();
    return text.length > limit ? null : text;
}

// A track as the owner's game builds it for the physics check.
function readTrackSync(t) {
    const p = t?.payload;
    const v = p?.mountainVertices;
    const o = p?.mountainOffset;
    if (!HEX64.test(t?.id ?? "") || !Number.isSafeInteger(t.week)) return null;
    // A Better Editor track: this simulation has none of its blocks, so its runs are taken as they come.
    if (p?.trusted === "be") return { id: t.id, week: t.week, payload: { trusted: "be", physics: Number.isSafeInteger(p.physics) ? p.physics : null } };
    if (typeof p?.trackData !== "string" || !p.trackData || !Array.isArray(v) || v.length > 200_000) return null;
    if (!v.every(Number.isFinite) || ![o?.x, o?.y, o?.z].every(Number.isFinite)) return null;
    return { id: t.id, week: t.week, payload: { trackData: p.trackData, mountainVertices: v, mountainOffset: { x: o.x, y: o.y, z: o.z } } };
}

async function handleTraffic(request, url, env, cfg, origin, ctx) {
    if (request.method !== "POST") return plain(405, "Method not allowed", origin);
    if (!env.TRAFFIC) return plain(503, "Traffic stats are off", origin);
    const stub = env.TRAFFIC.get(env.TRAFFIC.idFromName("global"));
    const syncing = url.pathname === TRAFFIC_PREFIX + "anticheat/tracks";
    const keeping = url.pathname === TRAFFIC_PREFIX + "wrs/keep";
    const guarding = url.pathname === TRAFFIC_PREFIX + "guard";
    const text = await readSmallBody(request, syncing || keeping ? MAX_TRACK_SYNC_BODY : guarding ? MAX_GUARD_BODY : MAX_TRAFFIC_BODY);
    if (text == null) return plain(413, "Too large", origin);
    if (guarding) return handleGuard(request, env, cfg, origin, text);

    if (url.pathname === TRAFFIC_PREFIX + "beat") {
        const beat = readBeat(text);
        if (!beat) return plain(400, "Bad request", origin);
        const client = describeClient(request);
        const connectingIp = request.headers.get("CF-Connecting-IP");
        const meta = { ...client, site: new URL(origin).host, ip: connectingIp, ipKey: connectingIp ? await ipHash(connectingIp) : null };
        // The reply carries how many people are on the site, which the chat shows, and the
        // owner's live announcement.
        let reply = null;
        if (!doLimited()) {
            try {
                reply = await stub.beat(beat, meta);
            } catch (err) {
                noteDoError(err);
                console.error("traffic beat failed:", err && err.message);
            }
        }
        if (reply) return json({ online: reply.online ?? null, away: reply.away ?? null, ann: reply.ann ?? null, pv: reply.pv ?? null, nv: reply.nv ?? null, ct: reply.ct ?? null }, origin);
        // Nothing was stored, so the page keeps this beat's counts for the next one, and leaves any
        // announcement or poll it is showing alone.
        return json(doLimited() ? { busy: true, nv: DO_LIMIT_RETRY_S, until: limitLiftsAt() } : { busy: true, nv: null }, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "poll") {
        const vote = readVote(text);
        if (!vote) return plain(400, "Bad request", origin);
        if (doLimited()) return busy(origin);
        const result = await stub.vote(vote.visitor, vote.id, vote.choice, request.headers.get("CF-Connecting-IP"));
        if (result.error) return json(result, origin, result.error === "busy" ? 429 : 409);
        return json(result, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "like") {
        const like = readLike(text);
        if (!like) return plain(400, "Bad request", origin);
        if (doLimited()) return busy(origin);
        const result = await stub.like(like.visitor, like.id, like.on, request.headers.get("CF-Connecting-IP"));
        if (result.error) return json(result, origin, result.error === "busy" ? 429 : 409);
        return json(result, origin);
    }

    let body;
    try {
        body = JSON.parse(text);
    } catch {
        return plain(400, "Bad request", origin);
    }
    if (!(await isOwner(body?.token, cfg))) return plain(403, "Forbidden", origin);
    if (url.pathname === TRAFFIC_PREFIX + "live") return json(await stub.liveStats(), origin);
    if (url.pathname === TRAFFIC_PREFIX + "stats") {
        return json(await stub.stats(String(body.range ?? "day"), Number(body.tz) || 0), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "ipban" || url.pathname.startsWith(TRAFFIC_PREFIX + "ipban/")) {
        return handleIpBans(request, url, env, cfg, stub, body, origin);
    }
    const anti = antiCheat(env);
    if (url.pathname.startsWith(TRAFFIC_PREFIX + "anticheat") && !anti) return plain(503, "Anti-cheat is off", origin);
    if (url.pathname === TRAFFIC_PREFIX + "anticheat") return json(await anti.summary(), origin);
    if (syncing) {
        if (!Array.isArray(body.tracks) || body.tracks.length > 2) return plain(400, "Bad request", origin);
        const tracks = body.tracks.map(readTrackSync);
        if (tracks.some((t) => !t)) return plain(400, "Bad request", origin);
        return json(await anti.putTracks(tracks), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "announce/list") return json(await stub.announcements(), origin);
    if (url.pathname === TRAFFIC_PREFIX + "announce") {
        const announcement = readAnnouncement(body);
        if (!announcement) return plain(400, "Bad request", origin);
        const result = await stub.announce(announcement);
        await chatBroadcast(env, { t: "ann", a: result.current });
        return json(result, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "announce/close-poll") {
        if (!Number.isSafeInteger(body.id)) return plain(400, "Bad request", origin);
        return json(await stub.closePoll(body.id), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "announce/stop") {
        const result = await stub.stopAnnouncement();
        if (result.stopped != null) await chatBroadcast(env, { t: "ann-stop", id: result.stopped });
        return json(result, origin);
    }
    if (keeping) {
        const accountsStub = accounts(env);
        if (!accountsStub) return plain(503, "Accounts are off", origin);
        const result = await accountsStub.keepWrs(body.tracks, body.authors);
        if (result.error) return plain(400, "Bad request", origin);
        for (const retag of result.retags) await chatRetag(env, retag);
        return json({ dropped: result.dropped }, origin);
    }
    if (url.pathname.startsWith(TRAFFIC_PREFIX + "tagadmin")) {
        const accountsStub = accounts(env);
        if (!accountsStub) return plain(503, "Accounts are off", origin);
        const sub = url.pathname.slice((TRAFFIC_PREFIX + "tagadmin").length);
        if (sub === "") return json(await accountsStub.tagOverview(), origin);
        if (sub === "/lookup") {
            const found = await accountsStub.lookupTags(body.nickname, body.userId);
            return found.error ? plain(404, "Not found", origin) : json(found, origin);
        }
        if (sub === "/search") return json(await accountsStub.searchPlayers(body.query), origin);
        if (sub === "/grant" || sub === "/bonus") {
            const changed = sub === "/grant"
                ? await accountsStub.grantTag(body.userId, body.tag, body.on === true)
                : await accountsStub.addBonus(body.userId, body.amount);
            if (changed.error) return plain(400, "Bad request", origin);
            await chatRetag(env, changed.retag);
            return json({ state: changed.state, granted: changed.granted }, origin);
        }
        return plain(404, "Not found", origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/lobby") {
        if (!Number.isSafeInteger(body.id)) return plain(400, "Bad request", origin);
        return json(await anti.lobbyVerdict(body.id, body.verdict), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/lobby/all") return json(await anti.lobbyVerifyAll(), origin);
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/lobby/run") {
        if (!Number.isSafeInteger(body.id)) return plain(400, "Bad request", origin);
        const run = await anti.lobbyRecording(body.id);
        return run ? json(run, origin) : plain(404, "Not found", origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/unflag") {
        if (!Number.isSafeInteger(body.id)) return plain(400, "Bad request", origin);
        return json(await anti.unflag(body.id), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/trips/forget") {
        if (!HEX64.test(body.userId ?? "")) return plain(400, "Bad request", origin);
        return json(await anti.forgetTrips(body.userId), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/scanflags") return json(await anti.scanFlags(), origin);
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/approve") {
        if (!Number.isSafeInteger(body.id)) return plain(400, "Bad request", origin);
        const result = await anti.approve(body.id);
        await refreshVerdicts(env, anti, result.track);
        return json(result, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/hide") {
        const week = Number.isSafeInteger(body.week) ? body.week : null;
        if (!Number.isSafeInteger(body.id) || body.id <= 0 || !Number.isSafeInteger(body.frames) || !HEX64.test(body.track ?? "") || week == null) {
            return plain(400, "Bad request", origin);
        }
        if (cfg.ownerUserIds.includes(body.userId)) return json({ ok: false, reason: "owner" }, origin);
        const nickname = typeof body.nickname === "string" ? body.nickname.slice(0, 64) : null;
        const userId = HEX64.test(body.userId ?? "") ? body.userId : null;
        const result = await anti.hide(body.track, week, { id: body.id, userId, nickname, frames: body.frames });
        await refreshVerdicts(env, anti, body.track);
        return json(result, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/ban") {
        if (!HEX64.test(body.track ?? "") || !HEX64.test(body.userId ?? "")) return plain(400, "Bad request", origin);
        if (cfg.ownerUserIds.includes(body.userId)) return json({ ok: false, reason: "owner" }, origin);
        const nickname = typeof body.nickname === "string" ? body.nickname.slice(0, 64) : null;
        const result = await anti.banFromTrack(body.track, body.userId, nickname, body.on === true);
        await refreshVerdicts(env, anti, body.track);
        return json(result, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/inspect") {
        if (!Number.isSafeInteger(body.id) || !HEX64.test(body.track ?? "")) return plain(400, "Bad request", origin);
        const userId = HEX64.test(body.userId ?? "") ? body.userId : null;
        const [run, player] = await Promise.all([
            anti.inspect(body.id, body.track, userId),
            userId ? accounts(env)?.playerFacts(userId).catch(() => null) ?? null : null,
        ]);
        return json({ ...run, wheel: run.recording ? await wheelOf(run.recording) : null, player, owner: cfg.ownerUserIds.includes(userId) }, origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/runs") {
        if (!HEX64.test(body.track ?? "") || !HEX64.test(body.userId ?? "")) return plain(400, "Bad request", origin);
        return json(await anti.playerRuns(body.track, body.userId), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "anticheat/reject/run") {
        if (typeof body.key !== "string") return plain(400, "Bad request", origin);
        return json({ recording: await anti.rejectRecording(body.key) }, origin);
    }
    return plain(404, "Not found", origin);
}

async function handleIpBans(request, url, env, cfg, stub, body, origin) {
    const sub = url.pathname.slice((TRAFFIC_PREFIX + "ipban").length);
    const chat = env.CHAT?.get(env.CHAT.idFromName("global"));
    if (sub === "") return json(await stub.ipBans(), origin);
    if (sub === "/lookup") {
        const nickname = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 64) : "";
        if (!nickname) return plain(400, "Bad request", origin);
        return json(await stub.ipLookup(nickname), origin);
    }
    if (sub === "/ban") {
        if (!IP_BAN_DAYS.includes(body.days)) return plain(400, "Bad request", origin);
        const typed = body.ip != null ? readIp(body.ip) : null;
        if (body.ip != null && !typed) return plain(400, "Bad request", origin);
        const hash = typed ? await ipHash(typed) : body.hash;
        if (!/^[0-9a-f]{16}$/.test(hash ?? "")) return plain(400, "Bad request", origin);
        if (hash === await ipHash(request.headers.get("CF-Connecting-IP"))) return json({ error: "self" }, origin);
        const until = body.days ? Date.now() + body.days * 86_400_000 : null;
        const who = typed ? TYPED_IP_BAN : typeof body.who === "string" ? body.who.slice(0, 64) : null;
        const reason = readBanReason(body.reason);
        const result = await stub.banIp(hash, until, who, reason);
        await chat?.blockIp(hash, until);
        const saved = result.bans.find((b) => b.hash === hash);
        if (ipBanList) ipBanList.bans = { ...ipBanList.bans, [hash]: ipBanEntry(until, reason, saved?.names, saved?.users) };
        return json(result, origin);
    }
    if (sub === "/user/lookup") {
        const accountsStub = accounts(env);
        if (!accountsStub) return plain(503, "Accounts are off", origin);
        let userId = typeof body.userId === "string" ? body.userId.trim().toLowerCase() : null;
        const nickname = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 64) : "";
        if (!HEX64.test(userId ?? "")) {
            if (!nickname) return plain(400, "Bad request", origin);
            userId = (await accountsStub.lookupTags(nickname, null))?.userId ?? null;
        }
        // The addresses its names opened the site from, so the same search can IP ban too.
        const target = userId ? await accountsStub.banTarget(userId) : null;
        const addresses = await stub.ipLookupNames(target ? [...new Set([...target.names, ...(nickname ? [nickname] : [])])] : [nickname]);
        const found = target ? { userId, nickname: target.nickname, names: target.names, chats: target.uids.length } : null;
        return json({ found, addresses }, origin);
    }
    if (sub === "/user/ban") {
        if (!IP_BAN_DAYS.includes(body.days) || !HEX64.test(body.userId ?? "")) return plain(400, "Bad request", origin);
        if (cfg.ownerUserIds.includes(body.userId)) return json({ error: "self" }, origin);
        const accountsStub = accounts(env);
        if (!accountsStub) return plain(503, "Accounts are off", origin);
        const target = await accountsStub.banTarget(body.userId);
        const until = body.days ? Date.now() + body.days * 86_400_000 : null;
        const chatOnly = body.chat === true;
        const reason = readBanReason(body.reason);
        const result = await stub.banUser(body.userId, until, chatOnly, target.nickname, reason, target.names);
        await chat?.blockUser(body.userId, target.uids, until, chatOnly, reason);
        const saved = result.users.find((b) => b.userId === body.userId);
        if (ipBanList && saved) ipBanList.bans = { ...ipBanList.bans, [body.userId]: userBanEntry(saved) };
        return json(result, origin);
    }
    if (sub === "/user/unban") {
        if (!HEX64.test(body.userId ?? "")) return plain(400, "Bad request", origin);
        const result = await stub.unbanUser(body.userId);
        await chat?.unblockUser(body.userId);
        if (ipBanList) {
            const { [body.userId]: lifted, ...rest } = ipBanList.bans;
            ipBanList.bans = rest;
        }
        return json(result, origin);
    }
    if (sub === "/unban") {
        if (!/^[0-9a-f]{16}$/.test(body.hash ?? "")) return plain(400, "Bad request", origin);
        const result = await stub.unbanIp(body.hash);
        await chat?.unblockIp(body.hash);
        if (ipBanList) {
            const { [body.hash]: lifted, ...rest } = ipBanList.bans;
            ipBanList.bans = rest;
        }
        return json(result, origin);
    }
    return plain(404, "Not found", origin);
}

// The owner changed a verdict: save it now rather than at the next cron. Other instances still read their
// copy of the snapshot until it expires (SNAPSHOT_TTL_MS).
async function refreshVerdicts(env, anti, trackId) {
    if (trackId) verdicts.delete(trackId);
    await anti.saveSnapshot().catch((err) => console.error("anti-cheat snapshot failed:", err && err.message));
    snapshot = null;
}

// Players with the chat open hear about announcements straight away; everyone else on their next beat.
async function chatBroadcast(env, data) {
    if (!env.CHAT) return;
    try {
        await env.CHAT.get(env.CHAT.idFromName("global")).announce(data);
    } catch (err) {
        console.error("chat announce failed:", err && err.message);
    }
}

// Where a socket goes: { ns, name, path, headers } (a Durable Object namespace, the instance and the
// request it gets), or { refused } with the error a page reads. Shared by the WebSocket routes below
// and the HTTPS fallback (handleSockets), so both take the same checks and limits.
async function chatTarget(url, connectingIp) {
    // ?cup=CODE is that cup's own chat room (src/chat.js), used by the Competitions panel.
    const cup = String(url.searchParams.get("cup") || "").toUpperCase();
    if (cup && !LOBBY_CODE.test(cup)) return { refused: "BadRequest" };
    if (cup && cupChatFlood(connectingIp, cup)) return { refused: "IpLimit" };
    const ip = await ipHash(connectingIp);
    const headers = { "X-Chat-Ip": ip };
    if (cup) headers["X-Chat-Cup"] = cup;
    return { ns: "CHAT", name: cup ? "cup:" + cup : "global", cup: cup || null, path: "nsws/chat" + url.search, headers };
}

async function cupTarget(url, env, role, connectingIp) {
    if (!env.LOBBY || !env.LOBBY_DIR) return { refused: "ServerUnavailable" };
    let code = String(url.searchParams.get("code") || "").trim().toUpperCase();
    // An organizer whose matchmaking socket dropped asks for its own code back (lobby.js reclaim).
    const reclaim = role === "host" ? String(url.searchParams.get("reclaim") || "").trim().toUpperCase() : "";
    if (role === "host" && LOBBY_CODE.test(reclaim)) {
        code = reclaim;
    } else if (role === "host") {
        const ip = (await sha256Hex("nsws-lobby-ip:" + (connectingIp || ""))).slice(0, 16);
        code = await env.LOBBY_DIR.get(env.LOBBY_DIR.idFromName("global")).reserve(ip);
        if (!code) return { refused: "IpLimit" };
    } else if (!LOBBY_CODE.test(code)) {
        return { refused: "ExpiredInvite" };
    }
    const headers = { "X-Cup-Code": code, "X-Cup-Role": role };
    if (role === "host" && reclaim === code) headers["X-Cup-Reclaim"] = "1";
    return { ns: "LOBBY", name: code, cup: code, path: "nsws/cup/" + role + url.search, headers };
}

function connectSocket(env, request, target) {
    const headers = new Headers(request.headers);
    // The rooms trust these, so none may arrive from the client: a main-chat socket sent with its own
    // X-Chat-Cup would be treated as a cup room (organizer mutes, and the alarm that empties the room).
    for (const name of [...headers.keys()]) if (/^x-(chat|cup)-/i.test(name)) headers.delete(name);
    for (const [k, v] of Object.entries(target.headers)) headers.set(k, v);
    return env[target.ns].get(env[target.ns].idFromName(target.name)).fetch(new Request(request, { headers }));
}

// Browsers send the page's Origin on a WebSocket upgrade too, so only the site can open the chat.
// /chat is the WebSocket. /chat/poll and /chat/send are the same chat over plain HTTPS, for
// networks whose firewall blocks WebSockets; the page sends them as text/plain so no preflight
// is needed.
async function handleChat(request, url, env, fromSite, origin) {
    // Uploaded images load in plain <img> tags, which send no Origin. Their ids are hashes, so only
    // someone who saw one in the chat can ask for it.
    const file = /^\/nsws\/chat\/file\/([0-9a-f]{32})$/.exec(url.pathname);
    if (file && request.method === "GET") {
        if (!env.CHAT) return new Response("Not found", { status: 404 });
        if (doLimited()) return new Response("Busy", { status: 503, headers: { "Cache-Control": "no-store" } });
        try {
            const range = request.headers.get("Range");
            return await env.CHAT.get(env.CHAT.idFromName("global")).fetch(new Request("https://chat.internal/nsws/chat/file/" + file[1], { headers: range ? { Range: range } : {} }));
        } catch (err) {
            noteDoError(err);
            return new Response("Busy", { status: 503, headers: { "Cache-Control": "no-store" } });
        }
    }
    if (!fromSite) return forbidden();
    if (url.pathname === TRAFFIC_PREFIX + "chat/upload") {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
        if (request.method !== "POST") return plain(405, "Method not allowed", origin);
        if (!env.CHAT) return plain(503, "Chat is off", origin);
        if (Number(request.headers.get("Content-Length")) > MAX_CHAT_UPLOAD) return plain(413, "Too large", origin);
        const body = await request.arrayBuffer();
        if (body.byteLength > MAX_CHAT_UPLOAD) return plain(413, "Too large", origin);
        if (doLimited()) return busy(origin);
        const ip = await ipHash(request.headers.get("CF-Connecting-IP"));
        let reply;
        try {
            reply = await env.CHAT.get(env.CHAT.idFromName("global")).fetch(new Request("https://chat.internal/nsws/chat/upload", {
                method: "POST", headers: { "X-Chat-Ip": ip }, body,
            }));
        } catch (err) {
            noteDoError(err);
            console.error("chat upload error:", err && err.message);
            return doLimited() ? busy(origin) : plain(500, "Upload failed", origin);
        }
        return new Response(reply.body, {
            status: reply.status,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(origin) },
        });
    }
    const isSocket = url.pathname === TRAFFIC_PREFIX + "chat";
    if (isSocket && (request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return forbidden();
    if (!isSocket && url.pathname !== TRAFFIC_PREFIX + "chat/poll" && url.pathname !== TRAFFIC_PREFIX + "chat/send") {
        return plain(404, "Not found", origin);
    }
    if (!isSocket && request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (!env.CHAT) return plain(503, "Chat is off", origin);
    if (doLimited()) return isSocket ? plain(503, "Chat is busy", origin) : busy(origin);
    if (isSocket) {
        const target = await chatTarget(url, request.headers.get("CF-Connecting-IP"));
        if (target.refused) return plain(404, "Not found", origin);
        try {
            return await connectSocket(env, request, target);
        } catch (err) {
            noteDoError(err);
            return plain(503, "Chat is busy", origin);
        }
    }
    const ip = await ipHash(request.headers.get("CF-Connecting-IP"));
    const room = env.CHAT.get(env.CHAT.idFromName("global"));
    if (request.method !== "POST") return plain(405, "Method not allowed", origin);
    const text = await readSmallBody(request, MAX_CHAT_BODY);
    if (text == null) return plain(413, "Too large", origin);
    let reply;
    try {
        reply = await room.fetch(new Request(url.toString(), { method: "POST", headers: { "X-Chat-Ip": ip }, body: text }));
    } catch (err) {
        noteDoError(err);
        console.error("chat error:", err && err.message);
        return doLimited() ? busy(origin) : plain(500, "Chat failed", origin);
    }
    return new Response(reply.body, {
        status: reply.status,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(origin) },
    });
}

// A refusal the game can read: a failed WebSocket handshake only ever shows as a bare close.
function socketRefusal(error) {
    const pair = new WebSocketPair();
    pair[1].accept();
    pair[1].send(JSON.stringify({ type: "error", error }));
    pair[1].close(4029, "Refused");
    return new Response(null, { status: 101, webSocket: pair[0] });
}

// Competitions (src/lobby.js). /cup/list is the public cup list. The sockets stand in for Kodub's
// matchmaking server and for WebRTC: /cup/host (a new cup code), /cup/join?code= and /cup/mux?code=
// (the relayed data channels). Only the site can use them.
async function handleCup(request, url, env, fromSite, origin, cfg) {
    if (!fromSite) return forbidden();
    if (doLimited() && request.method !== "OPTIONS") {
        const upgrade = (request.headers.get("Upgrade") || "").toLowerCase() === "websocket";
        return upgrade ? socketRefusal("ServerUnavailable") : busy(origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "cup/list") {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
        if (!env.LOBBY_DIR) return plain(503, "Competitions are off", origin);
        if (request.method !== "GET") return plain(405, "Method not allowed", origin);
        return json(await env.LOBBY_DIR.get(env.LOBBY_DIR.idFromName("global")).list(), origin);
    }
    if (url.pathname === TRAFFIC_PREFIX + "cup/info") {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
        if (!env.LOBBY) return plain(503, "Competitions are off", origin);
        const code = String(url.searchParams.get("code") || "").trim().toUpperCase();
        if (!LOBBY_CODE.test(code)) return json({ cup: null }, origin);
        if (cupLinkFlood(request.headers.get("CF-Connecting-IP"))) return json({ error: "slow down" }, origin, 429);
        return json({ cup: await env.LOBBY.get(env.LOBBY.idFromName(code)).info() }, origin);
    }
    const role = { "cup/host": "host", "cup/join": "join", "cup/mux": "mux" }[url.pathname.slice(TRAFFIC_PREFIX.length)];
    if (!role) return plain(404, "Not found", origin);
    if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return forbidden();
    const target = await cupTarget(url, env, role, request.headers.get("CF-Connecting-IP"));
    if (target.refused) return socketRefusal(target.refused);
    return connectSocket(env, request, target);
}

// The HTTPS fallback for sockets (src/bridge.js, mod/nsws_socket.js). /sock/open opens one of the
// page's sockets on its cup's SocketBridge; /sock/down and /sock/up carry the traffic. All three are
// site only and text/plain or binary POSTs, so no CORS preflight is needed. The Worker never reads
// /down or /up bodies: they stream straight to and from the bridge, so a busy cup costs it no CPU.
const SOCK_SID = /^[0-9a-f]{32}$/;
const MAX_SOCK_PATH = 512;

async function handleSockets(request, url, env, fromSite, origin) {
    if (!fromSite) return forbidden();
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "POST") return plain(405, "Method not allowed", origin);
    if (!env.BRIDGE) return plain(503, "Sockets over HTTPS are off", origin);
    if (doLimited()) return url.pathname.endsWith("/open") ? json({ refused: "ServerUnavailable" }, origin) : busy(origin);
    const sid = url.searchParams.get("sid") || "";
    const cup = String(url.searchParams.get("b") || "").toUpperCase();
    if (!SOCK_SID.test(sid)) return plain(400, "Bad request", origin);
    const op = url.pathname.slice((TRAFFIC_PREFIX + "sock/").length);
    if (op === "open") {
        const ch = Number(url.searchParams.get("ch"));
        const text = await readSmallBody(request, MAX_SOCK_PATH);
        if (text == null || !Number.isSafeInteger(ch)) return plain(400, "Bad request", origin);
        const target = await sockTarget(text, env, request.headers.get("CF-Connecting-IP"));
        if (target.refused) return json({ refused: target.refused }, origin);
        const bridge = env.BRIDGE.get(env.BRIDGE.idFromName(target.cup));
        const result = await bridge.open(sid, ch, { ns: target.ns, name: target.name, path: target.path, headers: target.headers });
        return json(result.refused ? result : { b: target.cup }, origin);
    }
    if (op !== "down" && op !== "up") return plain(404, "Not found", origin);
    if (!LOBBY_CODE.test(cup)) return plain(400, "Bad request", origin);
    const bridge = env.BRIDGE.get(env.BRIDGE.idFromName(cup));
    const inner = new URL("https://bridge.internal/" + op + url.search);
    const res = await bridge.fetch(new Request(inner.toString(), {
        method: "POST",
        body: op === "up" ? request.body : null,
        duplex: "half",
    }));
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(corsHeaders(origin))) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
}

// ---- Shared cup links (/c/<code>) ----

const cupLinkHits = new Map();

function cupLinkFlood(ip) {
    if (!ip) return false;
    const now = Date.now();
    if (cupLinkHits.size > 2000) cupLinkHits.clear();
    const seen = cupLinkHits.get(ip);
    if (!seen || now - seen.at > CUP_LINK_WINDOW_MS) {
        cupLinkHits.set(ip, { at: now, count: 1 });
        return false;
    }
    return ++seen.count > CUP_LINK_LIMIT;
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The page a cup link opens. A player is sent straight on to the site; a chat app stops at the meta
// tags, which is the whole point of the page. It never says more about a cup than its join card
// does, and whoever has the link can open that card anyway.
async function handleCupLink(request, url, env, code, wantsCard) {
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed", null);
    const site = ((typeof env.SHARE_SITE === "string" && env.SHARE_SITE) || DEFAULT_SHARE_SITE).replace(/\/*$/, "/");
    const open = new URL(site);
    open.search = "";
    open.hash = "";
    open.searchParams.set("cup", code);
    const here = url.origin + "/c/" + code;
    const flooded = cupLinkFlood(request.headers.get("CF-Connecting-IP"));

    // A cup that can't be looked up (the daily Durable Object limits, or a swept code) reads as one
    // that has ended, which is what an old link looks like anyway.
    let info = null;
    let drawn = false;
    if (env.LOBBY && LOBBY_CODE.test(code) && !doLimited() && !flooded) {
        try {
            const room = env.LOBBY.get(env.LOBBY.idFromName(code));
            if (wantsCard) {
                const png = await room.card(code, site);
                return new Response(png, {
                    headers: {
                        "Content-Type": "image/png",
                        "Cache-Control": "public, max-age=300",
                        "Content-Length": String(png.byteLength),
                    },
                });
            }
            info = await room.info();
            drawn = true;
        } catch (err) {
            noteDoError(err);
            console.error("cup link error:", err && err.message);
            if (wantsCard) return plain(503, "No card", null);
        }
    } else if (wantsCard) {
        return plain(503, "No card", null);
    }

    const cup = describeCup(code, info);
    const description = cup.lines.filter(Boolean).map(escapeHtml).join("&#10;");
    const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(cup.title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta name="description" content="${description}">
<meta name="theme-color" content="${cup.color}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Cuppa · Not So Weekly Shorts">
<meta property="og:title" content="${escapeHtml(cup.title)}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${escapeHtml(here)}">
<meta property="og:image" content="${escapeHtml(drawn ? here + "/card.png" : site + "images/og.png")}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${CARD_W}">
<meta property="og:image:height" content="${CARD_H}">
<meta property="og:image:alt" content="${escapeHtml(cup.title)} on Not So Weekly Shorts">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${escapeHtml(open.toString())}">
<meta http-equiv="refresh" content="0;url=${escapeHtml(open.toString())}">
<style>html{color-scheme:dark}body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#192042;color:#e6ebff;font:16px/1.5 system-ui,sans-serif;text-align:center}a{color:#ffc94a}</style>
</head>
<body>
<p>Opening <b>${escapeHtml(cup.name)}</b> on Not So Weekly Shorts…<br><a href="${escapeHtml(open.toString())}">Open the cup</a></p>
<script>location.replace(${JSON.stringify(open.toString())})</script>
</body>
</html>`;
    return new Response(page, {
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": info ? "public, max-age=60" : "public, max-age=30",
            "Referrer-Policy": "no-referrer",
        },
    });
}

// ---- Custom tracks: packs, clubs, campaigns and Mapping Council submissions (src/trackhub.js) ----

const FEEDBACK_PREFIX = "/nsws/feedback/";

// Main-menu feedback (src/feedback.js): players send, only the owner reads.
async function handleFeedback(request, url, env, cfg, fromSite, requestOrigin) {
    const path = url.pathname.slice(FEEDBACK_PREFIX.length);
    const admin = path.startsWith("admin/");
    if (!fromSite && !admin) return forbidden();
    const origin = requestOrigin || "*";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "POST") return json({ error: "Method not allowed." }, origin, 405);
    if (!env.FEEDBACK) return json({ error: "Feedback isn't switched on for this server yet." }, origin, 503);
    if (doLimited()) return busy(origin);
    const box = env.FEEDBACK.get(env.FEEDBACK.idFromName("global"));

    if (admin) {
        const text = await readSmallBody(request, 4096);
        let body = null;
        try {
            body = JSON.parse(text || "{}");
        } catch {}
        if (!cfg.owner && !(await isOwner(body?.token, cfg))) return json({ error: "Only the owner can do that." }, origin, 403);
        const reply = (result) => json(result.error ? { error: result.error } : result, origin, result.error ? result.status || 400 : 200);
        if (path === "admin/list") return reply(await box.list({ before: body.before }));
        if (path === "admin/unseen") return reply(await box.unseen());
        let m;
        if ((m = /^admin\/delete\/([0-9A-Za-z]{12})$/.exec(path))) return reply(await box.remove({ id: m[1] }));
        if ((m = /^admin\/message\/([0-9A-Za-z]{12})$/.exec(path))) return reply(await box.adminMessage({ id: m[1], text: body.text }));
        if ((m = /^admin\/file\/([0-9A-Za-z]{12}-[0-2])$/.exec(path))) {
            const file = await box.fetch(new Request("https://feedback.internal/file/" + m[1]));
            return new Response(file.body, {
                status: file.status,
                headers: { "Content-Type": file.headers.get("Content-Type") || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", ...corsHeaders(origin) },
            });
        }
        return json({ error: "Not found." }, origin, 404);
    }

    // Messages between the owner and the player on a piece of feedback.
    if (path === "inbox" || path === "mine" || path === "seen" || path === "reply") {
        let body = null;
        try {
            body = JSON.parse((await readSmallBody(request, 4096)) || "null");
        } catch {}
        if (!HEX64.test(body?.token ?? "")) return json({ error: "Your profile couldn't be read. Reload the page and try again." }, origin, 400);
        const userId = await sha256Hex(body.token);
        const reply = (result) => json(result.error ? { error: result.error } : result, origin, result.error ? result.status || 400 : 200);
        if (path === "inbox") return reply(await box.inbox({ userId }));
        if (path === "mine") return reply(await box.mine({ userId }));
        if (path === "seen") return reply(await box.seenBy({ userId, id: body.id }));
        if (await accountBanOf(userId, env)) return json({ error: "You can't reply while you're banned from the chat.", banned: true }, origin, 403);
        return reply(await box.reply({ userId, id: body.id, text: body.text }));
    }

    if (path !== "send") return json({ error: "Not found." }, origin, 404);
    if (Number(request.headers.get("Content-Length")) > MAX_FEEDBACK_BODY) return json({ error: "Each file has to be under 10 MB." }, origin, 413);
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > MAX_FEEDBACK_BODY || buffer.byteLength < 4) return json({ error: "Each file has to be under 10 MB." }, origin, 413);
    const headLength = new DataView(buffer).getUint32(0);
    let head = null;
    try {
        if (headLength <= 16000) head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, Math.min(headLength, buffer.byteLength - 4))));
    } catch {}
    const token = head?.token;
    if (!HEX64.test(token ?? "")) return json({ error: "Your profile couldn't be read. Reload the page and try again." }, origin, 400);
    const userId = await sha256Hex(token);
    const owner = await isOwner(token, cfg);
    if (!owner && await accountBanOf(userId, env)) {
        return json({ error: "You can't send feedback while you're banned from the chat.", banned: true }, origin, 403);
    }
    const c = describeClient(request);
    const client = [c.browser + " on " + c.os, c.device, c.country].filter(Boolean).join(", ");
    const reply = await box.fetch(new Request("https://feedback.internal/send", {
        method: "POST",
        headers: {
            "X-User": userId,
            "X-Ip": await ipHash(request.headers.get("CF-Connecting-IP")),
            "X-Visitor": typeof head.visitor === "string" ? head.visitor : "",
            "X-Client": client,
            "X-Owner": owner ? "1" : "",
        },
        body: buffer,
    }));
    return new Response(reply.body, {
        status: reply.status,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(origin) },
    });
}

const TRACKS_PREFIX = "/nsws/tracks/";
// A shared track pack: /t/<ID>. Like a cup link, it is the unfurl page for chat apps.
const PACK_LINK = /^\/t\/([0-9A-Za-z]{10})$/;

// The Better Editor's site through this Worker, for networks that block its github.io address. The site only
// switches to it after github.io fails, so this sees little traffic.
const BE_SITE = "https://brinleyww.github.io/Better-Editor-PT/";
const BE_KEEP_HEADERS = ["content-type", "etag", "last-modified", "cache-control", "content-range", "accept-ranges"];

// Old physics: the runtime files of a Better Editor commit, for replaying runs driven before a physics change.
const BE_RAW = "https://raw.githubusercontent.com/brinleyww/Better-Editor-PT/";
const BE_REF_FILES = { "tm_parts.js": "text/javascript; charset=utf-8", "tm_runtime.js": "text/javascript; charset=utf-8", "models/tm_blocks.bin": "application/octet-stream" };
async function handleBeRefMirror(request, url) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Max-Age": "86400" } });
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed", "*");
    const m = /^\/be@([0-9a-f]{40})\/(.+)$/.exec(url.pathname);
    const type = m && BE_REF_FILES[m[2]];
    if (!type) return plain(404, "Not found", "*");
    const upstream = await fetch(BE_RAW + m[1] + "/" + m[2], { method: request.method, cf: { cacheEverything: true, cacheTtl: 2_592_000 } });
    if (!upstream.ok) return plain(upstream.status === 404 ? 404 : 502, "That Better Editor version couldn't be read", "*");
    return new Response(upstream.body, { headers: { "Access-Control-Allow-Origin": "*", "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" } });
}

// Better Editor's physics.json: the current physics version, and a commit that still has each older one.
const BE_PHYSICS_TTL = 60_000;
let bePhysicsCache = null;
async function bePhysics(fresh = false) {
    const now = Date.now();
    if (!fresh && bePhysicsCache && now - bePhysicsCache.at < BE_PHYSICS_TTL) return bePhysicsCache;
    let version = bePhysicsCache?.version ?? 1;
    let old = bePhysicsCache?.old ?? {};
    try {
        const r = await fetch(BE_SITE + "physics.json" + (fresh ? "?t=" + now : ""), { cf: { cacheTtl: fresh ? -1 : 60 } });
        if (r.status === 404) {
            version = 1;
            old = {};
        } else if (r.ok) {
            const j = await r.json();
            if (Number.isSafeInteger(j?.version) && j.version > 0) {
                version = j.version;
                old = {};
                for (const [k, v] of Object.entries(j.old ?? {})) if (/^\d+$/.test(k) && /^[0-9a-f]{40}$/.test(v)) old[k] = v;
            }
        }
    } catch (err) {
        console.error("physics.json:", err && err.message);
    }
    bePhysicsCache = { at: now, version, old };
    return bePhysicsCache;
}

async function handleBeMirror(request, url) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Allow-Headers": "Range", "Access-Control-Max-Age": "86400" } });
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed", "*");
    if (url.pathname === "/be") return Response.redirect(url.origin + "/be/" + url.search, 301);
    const rest = url.pathname.slice(4);
    // An escaped slash could still climb out of Better-Editor-PT once GitHub decodes it.
    if (rest.split("/").some((p) => p === ".." || p === ".") || rest.includes("\\") || /%(2f|5c)/i.test(rest)) return plain(400, "Bad path", "*");
    const headers = {};
    // Range: the page's background download of the block file picks up where it stopped (mod/nsws_be_blocks.js).
    for (const h of ["if-none-match", "if-modified-since", "range"]) if (request.headers.get(h)) headers[h] = request.headers.get(h);
    const upstream = await fetch(BE_SITE + rest + url.search, { method: request.method, headers, redirect: "follow" });
    const out = new Headers({ "Access-Control-Allow-Origin": "*" });
    for (const h of BE_KEEP_HEADERS) if (upstream.headers.get(h)) out.set(h, upstream.headers.get(h));
    return new Response(upstream.body, { status: upstream.status, headers: out });
}
// A 4 MB pack or campaign plus the JSON around it.
const MAX_TRACKS_BODY = 4_400_000;
const MAX_TRACKS_SMALL_BODY = 16_384;
const BIG_TRACK_PATHS = new Set(["pack", "campaign/save", "submit", "submissions/update", "library/put", "board/submit", "clip-track/put", "assets/publish", "assets/update"]);
// Reads an address may make in a minute; only there to stop sweeps of club codes and ids.
const TRACK_READS_PER_MIN = 60;
// Packs never change, so an instance keeps the small ones it has read.
const PACK_CACHE_MAX = 64;
const PACK_CACHE_CHARS = 300_000;

const trackReadHits = new Map();
const packCache = new Map();

function trackHub(env) {
    return env.TRACKHUB ? env.TRACKHUB.get(env.TRACKHUB.idFromName("global")) : null;
}

function trackReadFlood(ip) {
    if (!ip) return false;
    const now = Date.now();
    if (trackReadHits.size > 2000) trackReadHits.clear();
    const seen = trackReadHits.get(ip);
    if (!seen || now - seen.at > 60_000) {
        trackReadHits.set(ip, { at: now, count: 1 });
        return false;
    }
    return ++seen.count > TRACK_READS_PER_MIN;
}

function keepPack(key, value) {
    if (packCache.size >= PACK_CACHE_MAX) packCache.delete(packCache.keys().next().value);
    packCache.set(key, value);
}

const CLUB_TAGS_CACHE_S = 120;
const clubTagsKey = (version) => new Request("https://nsws-club-tags.invalid/v1" + (version ? "/" + version : ""));
// Cached by this data centre only, so elsewhere a club's change shows within CLUB_DISCOVER_CACHE_S.
const CLUB_DISCOVER_CACHE_S = 120;
const clubDiscoverKey = () => new Request("https://nsws-club-discover.invalid/v1");

// Listed clubs for the Discover tab; one read serves everyone, and the page searches and sorts it itself.
async function clubDiscover(env, cfg, hub, ctx, origin, ip) {
    const hit = await cacheMatch(clubDiscoverKey());
    if (hit) return withCors(hit, origin);
    if (trackReadFlood(ip)) return json({ error: "Too many requests. Wait a minute and try again." }, origin, 429);
    const { clubs, at } = await hub.discoverClubs();
    const shown = clubs.filter((c) => !cfg.bannedUsers.has(c.ownerUser) && !cfg.banned.has(normalizeNickname(c.ownerName)))
        .map(({ ownerUser, ...club }) => club);
    const response = cachedJson({ clubs: shown, at }, CLUB_DISCOVER_CACHE_S);
    ctx.waitUntil(caches.default.put(clubDiscoverKey(), response.clone()).catch(() => {}));
    return withCors(response, origin);
}

function forgetClubDiscover(ctx) {
    ctx.waitUntil(caches.default.delete(clubDiscoverKey()).catch(() => {}));
}

// Called once a change is stored, so a list read for the new version can't be from before it.
async function clubTagsChanged(env) {
    if (!env.TRAFFIC) return;
    try {
        const v = await env.TRAFFIC.get(env.TRAFFIC.idFromName("global")).clubTagsChanged();
        await chatBroadcast(env, { t: "ctags", v });
    } catch (err) {
        noteDoError(err);
        console.error("club tag notice failed:", err && err.message);
    }
}

// Nickname -> worn club tag, with the names read from Accounts now, so a rename carries the tag and nobody can put one on another name.
async function clubTags(url, env, cfg, hub, ctx, origin) {
    const v = Number(url.searchParams.get("v"));
    // A version from the future would get a list cached from before the change it stands for.
    const key = clubTagsKey(Number.isSafeInteger(v) && v > 0 && v <= Date.now() + 5000 ? v : 0);
    const hit = await cacheMatch(key);
    if (hit) return withCors(hit, origin);
    const worn = await hub.wornTags();
    const stub = accounts(env);
    const names = worn.length && stub ? await stub.currentNames(worn.map((w) => w[0])) : [];
    const tagOf = new Map(worn);
    const tags = {};
    for (const [userId, nickname] of names) {
        if (cfg.bannedUsers.has(userId) || cfg.banned.has(normalizeNickname(nickname))) continue;
        tags[nickname] = tagOf.get(userId);
    }
    const response = cachedJson({ tags }, CLUB_TAGS_CACHE_S);
    ctx.waitUntil(caches.default.put(key, response.clone()).catch(() => {}));
    return withCors(response, origin);
}

// The Mapping Council: accounts holding the council role (Race Control > Roles), plus the owner. Kept a minute, so an
// open board doesn't ask Accounts on every request and a role taken away stops working within that minute.
const COUNCIL_TTL_MS = 60_000;
const councilSeen = new Map();
let councilRoll = null;

async function councilWho(token, env, cfg) {
    if (!HEX64.test(token ?? "")) return null;
    const userId = await sha256Hex(token);
    const kept = councilSeen.get(userId);
    if (kept && kept.until > Date.now()) return kept.who;
    const owner = cfg.owner || (await isOwner(token, cfg));
    const found = await accounts(env)?.councilMember(userId);
    const who = owner || found?.member ? { userId, nickname: found?.nickname || (owner ? "Owner" : "Council member"), owner: !!owner } : null;
    if (councilSeen.size > 200) councilSeen.clear();
    councilSeen.set(userId, { who, until: Date.now() + COUNCIL_TTL_MS });
    return who;
}

async function councilNames(env) {
    if (councilRoll && councilRoll.until > Date.now()) return councilRoll.names;
    const names = ((await accounts(env)?.councilMembers()) ?? []).map((m) => m.nickname);
    councilRoll = { names, until: Date.now() + COUNCIL_TTL_MS };
    return names;
}

async function handleCouncil(request, path, body, hub, env, cfg, origin, reply) {
    const who = await councilWho(body.token, env, cfg);
    if (!who) return json({ error: "Only the Mapping Council can open this." }, origin, 403);
    if (path === "council/pulse") return reply(await hub.councilPulse());
    if (path === "council/submissions") {
        const [list, members] = await Promise.all([hub.councilList(who), councilNames(env)]);
        return reply({ ...list, members, me: { nickname: who.nickname, owner: who.owner } });
    }
    const m = /^council\/submission\/([0-9A-Za-z]{12})(?:\/(code|review|note|claim|status|message|delete))?$/.exec(path);
    if (!m) return reply(null);
    const id = m[1];
    switch (m[2]) {
        case undefined: return reply(await hub.councilDetail(who, id));
        case "code": return reply(await hub.councilCode(id));
        case "review": return reply(await hub.councilReview(who, id, { verdict: body.verdict, scores: body.scores, note: body.note, driven: body.driven === true }));
        case "note": return reply(await hub.councilNote(who, id, { text: body.text }));
        case "claim": return reply(await hub.councilClaim(who, id, { on: body.on === true, take: body.take === true }));
        case "status": return reply(await hub.councilStatus(who, id, { status: body.status, week: body.week, slot: body.slot, ownerNote: body.ownerNote, message: body.message }));
        case "message": return reply(await hub.councilMessage(who, id, { text: body.text }));
        case "delete": return who.owner ? reply(await hub.councilDelete(id)) : json({ error: "Only the owner can delete a submission." }, origin, 403);
    }
    return reply(null);
}

// The credits name everyone on the Mapping Council.
async function handleCouncilCredits(request, env, origin) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "GET") return json({ error: "Method not allowed." }, origin, 405);
    const res = json({ members: await councilNames(env) }, origin);
    res.headers.set("Cache-Control", "public, max-age=300");
    return res;
}

async function handleTracks(request, url, env, cfg, fromSite, requestOrigin, ctx) {
    const path = url.pathname.slice(TRACKS_PREFIX.length);
    // An asset's picture is an <img>, which sends no Origin; it is public and cached, so it works from anywhere.
    const picture = request.method === "GET" && /^asset\/[0-9A-Za-z]{9}\/thumb$/.test(path);
    if (!fromSite && !picture) return forbidden();
    const origin = requestOrigin || "*";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "GET" && request.method !== "POST") return json({ error: "Method not allowed." }, origin, 405);
    const hub = trackHub(env);
    if (!hub) return json({ error: "Custom tracks aren't switched on for this server yet." }, origin, 503);
    if (doLimited()) return busy(origin);
    const reply = (result, missing = "Not found.") => {
        if (result == null) return json({ error: missing }, origin, 404);
        if (result.error) return json({ error: result.error }, origin, result.status || 400);
        return json(result, origin);
    };
    const replyTags = ({ tagsChanged, ...result }) => {
        if (tagsChanged) ctx.waitUntil(clubTagsChanged(env));
        return reply(result);
    };

    let body = {};
    if (request.method === "POST") {
        const text = await readSmallBody(request, BIG_TRACK_PATHS.has(path) ? MAX_TRACKS_BODY : MAX_TRACKS_SMALL_BODY);
        if (text == null) return json({ error: "That's too much to send at once." }, origin, 413);
        try {
            body = text ? JSON.parse(text) : {};
        } catch {
            body = null;
        }
        if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Bad request." }, origin, 400);
    }

    if (path.startsWith("council/")) {
        if (request.method !== "POST") return json({ error: "Method not allowed." }, origin, 405);
        return handleCouncil(request, path, body, hub, env, cfg, origin, reply);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "";
    if (request.method === "GET" && (path === "assets" || path.startsWith("asset/"))) return assetRead(path, url, hub, ip, ctx, origin);
    if (request.method === "GET") {
        if (path === "club/discover") return clubDiscover(env, cfg, hub, ctx, origin, ip);
        if (trackReadFlood(ip)) return json({ error: "Too many requests. Wait a minute and try again." }, origin, 429);
        let m;
        if ((m = /^pack\/([0-9A-Za-z]{10})$/.exec(path))) {
            let pack = packCache.get("p:" + m[1]) ?? null;
            if (!pack) {
                pack = await hub.getPack(m[1]);
                if (pack && pack.pack.length <= PACK_CACHE_CHARS) keepPack("p:" + m[1], pack);
            }
            return reply(pack, "That track link doesn't exist.");
        }
        // Better Editor boards, in the shapes the game reads from Kodub's leaderboard and recordings.
        if (path === "board") {
            const ph = await bePhysics();
            const board = await hub.beBoard({ trackId: url.searchParams.get("trackId"), skip: url.searchParams.get("skip"), amount: url.searchParams.get("amount"), userId: url.searchParams.get("userTokenHash"), physics: ph.version, view: Number(url.searchParams.get("physics")) });
            if (Array.isArray(board?.older)) for (const o of board.older) o.ref = ph.old[o.physics] ?? null;
            if (Array.isArray(board?.entries)) board.entries = board.entries.filter((e) => !isBanned(e, cfg));
            // Only the owner's reply says which runs were set on a steering wheel or steering stick.
            if (cfg.owner && board?.entries?.length) {
                const wheel = [], stick = [];
                for (const r of await hub.beKept(board.entries.map((e) => e.id))) {
                    const w = await wheelOf(r.recording);
                    if (w) (w.stick ? stick : wheel).push(r.id);
                }
                board.wheel = wheel;
                board.stick = stick;
            }
            return reply(board);
        }
        if (path === "board/recordings") {
            return reply(await hub.beRecordings(String(url.searchParams.get("ids") ?? "").split(",").filter(Boolean)));
        }
        // A clip's track, for a player watching the clip without having it.
        if (path === "clip-track") {
            return reply(await hub.clipTrackGet({ trackId: url.searchParams.get("trackId"), skip: url.searchParams.get("skip") }), "That clip's track isn't kept on the server.");
        }
        if (path === "club/tags") return clubTags(url, env, cfg, hub, ctx, origin);
        if ((m = /^club\/([0-9A-Za-z]{6}|[0-9A-Za-z]{12})$/.exec(path))) {
            const club = await hub.getClub(m[1]);
            return reply(club && { club }, "No club has that code.");
        }
        return reply(null);
    }

    const token = typeof body.token === "string" ? body.token : body.userToken;
    const userId = HEX64.test(token ?? "") ? await sha256Hex(token) : null;
    const ipKey = (await sha256Hex("nsws-tracks-ip:" + ipScope(ip))).slice(0, 16);
    if (path === "pack") {
        return reply(await hub.putPack({ pack: body.pack, name: body.name, count: body.count, names: body.names, ipKey, userId }));
    }
    // Someone previewing a club by its code may have no profile yet.
    if (path === "campaign/get") {
        if (trackReadFlood(ip)) return json({ error: "Too many requests. Wait a minute and try again." }, origin, 429);
        return reply(await hub.getCampaign({ userId, clubId: body.clubId, campaignId: body.campaignId, code: body.code }), "That campaign doesn't exist any more.");
    }
    if (!userId) return json({ error: "Your profile couldn't be read. Reload the page and try again." }, origin, 400);
    const nickname = body.nickname;
    const clubId = body.clubId;
    if (/^(club\/(create|update|delete|role|join|leave)|campaign\/(save|delete))$/.test(path)) forgetClubDiscover(ctx);
    switch (path) {
        case "board/submit": {
            const ban = await uploadBanOf(userId, env, cfg);
            if (ban) return bannedUpload(ban, origin);
            // Runs are kept on the physics they were driven on; a page loaded before a physics change can't add to the new board.
            const physics = Number.isSafeInteger(body.physics) ? body.physics : 1;
            let ph = await bePhysics();
            if (physics !== ph.version) ph = await bePhysics(true);
            if (physics < ph.version) return json({ error: "Better Editor's physics changed since this page loaded. Press Ctrl+F5, then drive again to set a time." }, origin, 409);
            if (physics > ph.version + 1) return json({ error: "Bad physics version." }, origin, 400);
            if (await recordingProblem(body.recording, body.frames)) return json({ error: "That run couldn't be read, so it wasn't saved." }, origin, 400);
            return reply(await hub.beSubmit({ userId, ipKey, nickname, countryCode: body.countryCode, carStyle: body.carStyle, trackId: body.trackId, frames: body.frames, recording: body.recording, physics }));
        }
        case "played": return reply(await hub.played({ userId, ipKey, trackId: body.trackId }));
        case "favourite": return reply(await hub.favourite({ userId, ipKey, trackId: body.trackId, on: body.on === true }));
        case "stats": return reply(await hub.trackStats({ userId, trackId: body.trackId }));
        case "clip-track/put": return reply(await hub.clipTrackPut({ userId, ipKey, trackId: body.trackId, code: body.code, mode: body.mode }));
        case "club/create": return reply(await hub.createClub({ userId, ipKey, nickname, name: body.name, tag: body.tag, description: body.description, listed: body.listed === true }));
        case "club/get": {
            if (trackReadFlood(ip)) return json({ error: "Too many requests. Wait a minute and try again." }, origin, 429);
            const club = await hub.getClub(body.code ?? clubId, userId);
            return reply(club && { club }, "No club has that code.");
        }
        case "club/join": return reply(await hub.joinClub({ userId, ipKey, nickname, code: body.code }));
        case "club/leave": return replyTags(await hub.leaveClub({ userId, clubId }));
        case "club/wear": return replyTags(await hub.wearTag({ userId, clubId: body.clubId ?? null }));
        case "club/mine": return reply(await hub.myClubs({ userId }));
        case "club/members": return reply(await hub.members({ userId, clubId }));
        case "club/update": return replyTags(await hub.updateClub({ userId, clubId, name: body.name, tag: body.tag, description: body.description, newCode: body.newCode === true, listed: typeof body.listed === "boolean" ? body.listed : undefined }));
        case "club/role": return replyTags(await hub.setRole({ userId, clubId, member: body.member, role: body.role }));
        case "club/delete": return replyTags(await hub.deleteClub({ userId, clubId }));
        case "campaign/save": return reply(await hub.saveCampaign({ userId, ipKey, clubId, campaignId: body.campaignId ?? null, name: body.name, tracks: body.tracks }));
        case "campaign/delete": return reply(await hub.deleteCampaign({ userId, clubId, campaignId: body.campaignId }));
        case "submit": return reply(await hub.submit({
            userId, ipKey, nickname, code: body.code, mode: body.mode, name: body.name, author: body.author,
            trackId: body.trackId, env: body.env, note: body.note,
        }));
        case "submissions/update": return reply(await hub.submissionUpdate({
            userId, ipKey, id: body.id, code: body.code, mode: body.mode, name: body.name, author: body.author,
            trackId: body.trackId, env: body.env, note: body.note,
        }));
        case "submissions/mine": return reply(await hub.mySubmissions({ userId }));
        case "submissions/inbox": return reply(await hub.subInbox({ userId }));
        case "submissions/seen": return reply(await hub.subSeen({ userId, id: body.id }));
        case "submissions/reply": {
            if (await accountBanOf(userId, env)) return json({ error: "You can't reply while you're banned from the chat.", banned: true }, origin, 403);
            return reply(await hub.subReply({ userId, id: body.id, text: body.text }));
        }
        case "library/list": return reply(await hub.libraryList({ userId }));
        case "library/codes": return reply(await hub.libraryCodes({ userId, ids: body.ids }));
        case "library/put": return reply(await hub.libraryPut({ userId, ipKey, tracks: body.tracks }));
        case "library/delete": return reply(await hub.libraryDelete({ userId, ids: body.ids }));
    }
    if (path.startsWith("assets/")) return assetWrite(path, body, { env, cfg, hub, ctx, origin, token, userId, ipKey, nickname, reply });
    return reply(null);
}

// ---- Public assets (Better Editor block groups, src/trackhub.js) ----

const ASSET_LIST_CACHE_S = 60;
const ASSET_CACHE_S = 600;
const ASSET_THUMB_CACHE_S = 7 * 86400;
const ASSET_READS_PER_MIN = 400;
const assetReadHits = new Map();
const assetKey = (what) => new Request("https://nsws-assets.invalid/" + what);

function assetReadFlood(ip) {
    if (!ip) return false;
    const now = Date.now();
    if (assetReadHits.size > 2000) assetReadHits.clear();
    const seen = assetReadHits.get(ip);
    if (!seen || now - seen.at > 60_000) {
        assetReadHits.set(ip, { at: now, count: 1 });
        return false;
    }
    return ++seen.count > ASSET_READS_PER_MIN;
}

// The list, one asset's blocks and its picture. All three are the same for everyone, so they come out of
// Cloudflare's cache when they can; only a miss counts against the reader's per-minute limit.
async function assetRead(path, url, hub, ip, ctx, origin) {
    let m = null;
    let key;
    if (path === "assets") key = assetKey("list");
    else if ((m = /^asset\/([0-9A-Za-z]{9})(\/thumb)?$/.exec(path))) key = assetKey(m[2] ? "thumb/" + m[1] + "/" + (Number(url.searchParams.get("v")) || 1) : "a/" + m[1]);
    else return json({ error: "Not found." }, origin, 404);
    const hit = await cacheMatch(key);
    if (hit) return withCors(hit, origin);
    if (assetReadFlood(ip)) return json({ error: "Too many requests. Wait a minute and try again." }, origin, 429);
    let response;
    if (path === "assets") response = cachedJson(await hub.assetList(), ASSET_LIST_CACHE_S);
    else if (!m[2]) {
        const found = await hub.assetGet(m[1]);
        if (!found) return json({ error: "That asset was deleted." }, origin, 404);
        response = cachedJson(found, ASSET_CACHE_S);
    } else {
        const pic = await hub.assetThumb(m[1]);
        const d = pic && /^data:(image\/(?:jpeg|png|webp));base64,(.*)$/.exec(pic.data);
        if (!d) return json({ error: "No picture." }, origin, 404);
        response = new Response(Uint8Array.from(atob(d[2]), (c) => c.charCodeAt(0)), {
            headers: { "Content-Type": d[1], "Cache-Control": "public, max-age=" + ASSET_THUMB_CACHE_S, "X-Content-Type-Options": "nosniff" },
        });
    }
    ctx.waitUntil(caches.default.put(key, response.clone()).catch(() => {}));
    return withCors(response, origin);
}

// The list and the blocks are cached by this data centre only, so elsewhere a change shows within ASSET_LIST_CACHE_S.
function forgetAsset(ctx, id) {
    ctx.waitUntil(Promise.all([caches.default.delete(assetKey("list")), id ? caches.default.delete(assetKey("a/" + id)) : null]).catch(() => {}));
}

// A picture as the page sends it (a data: URL), checked like a chat image: it must really be a small JPEG, PNG or
// WebP, and Workers AI must find nothing in it that the chat would refuse. Returns { data } or { error }.
async function assetPicture(value, env, owner) {
    if (typeof value !== "string" || value.length > ASSET_THUMB_MAX) return { error: "That picture is too big. Pick a smaller one." };
    const d = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!d) return { error: "That picture couldn't be read." };
    let bytes;
    try {
        bytes = Uint8Array.from(atob(d[1]), (c) => c.charCodeAt(0));
    } catch {
        return { error: "That picture couldn't be read." };
    }
    const info = sniffImage(bytes);
    if (!info || info.animated || info.w > 1024 || info.h > 1024) return { error: "The picture has to be a still image up to 1024 x 1024." };
    if (!owner) {
        if (!env.AI) return { error: "Pictures can't be checked right now, so assets can't be published. Try again later." };
        let verdict;
        try {
            verdict = await moderateImage(env.AI, bytes, info);
        } catch {
            return { error: "Your picture couldn't be checked just now. Try again in a minute." };
        }
        if (!verdict.ok) return { error: "That picture can't be used (" + verdict.why + "). Pick another one." };
    }
    return { data: "data:" + info.type + ";base64," + d[1] };
}

async function assetWrite(path, body, { env, cfg, hub, ctx, origin, token, userId, ipKey, nickname, reply }) {
    const owner = cfg.owner || (await isOwner(token, cfg));
    const id = typeof body.id === "string" ? body.id : "";
    switch (path) {
        case "assets/me": return reply(await hub.assetMe({ userId, owner }));
        case "assets/like": return reply(await hub.assetLike({ userId, ipKey, id, on: body.on === true }));
        case "assets/use": return reply(await hub.assetUse({ userId, ipKey, id }));
        case "assets/delete": {
            const out = await hub.assetDelete({ userId, owner, id });
            if (!out.error) forgetAsset(ctx, id);
            return reply(out);
        }
        case "assets/publish":
        case "assets/update": {
            if (!owner) {
                const ban = await uploadBanOf(userId, env, cfg);
                if (ban) return json({ banned: true, error: "You're banned, so you can't publish assets." }, origin, 403);
            }
            if (path === "assets/update" && !ASSET_ID.test(id)) return json({ error: "That asset was deleted." }, origin, 404);
            let thumb = null;
            if (body.thumb != null && body.thumb !== "") {
                thumb = await assetPicture(body.thumb, env, owner);
                if (thumb.error) return json({ error: thumb.error }, origin, 400);
            }
            const out = path === "assets/publish"
                ? await hub.assetPublish({ userId, ipKey, nickname, owner, name: body.name, description: body.description, tags: body.tags, kw: body.kw, parts: body.parts, dims: body.dims, thumb })
                : await hub.assetUpdate({ userId, owner, id, name: body.name, description: body.description, tags: body.tags, thumb });
            if (out.error) return json({ error: out.error, wait: out.wait, id: out.id }, origin, out.status || 400);
            forgetAsset(ctx, out.asset?.id);
            return json(out, origin);
        }
    }
    return reply(null);
}

// The page a track link opens: the pack's name and first tracks for chat apps, then on to the site.
async function handlePackLink(request, url, env, id) {
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed", null);
    const site = ((typeof env.SHARE_SITE === "string" && env.SHARE_SITE) || DEFAULT_SHARE_SITE).replace(/\/*$/, "/");
    const open = new URL(site);
    open.search = "";
    open.hash = "";
    open.searchParams.set("tracks", id);
    const here = url.origin + "/t/" + id;
    let info = packCache.get("i:" + id) ?? null;
    let looked = !!info;
    const hub = trackHub(env);
    if (!info && hub && !doLimited() && !cupLinkFlood(request.headers.get("CF-Connecting-IP"))) {
        try {
            info = await hub.packInfo(id);
            looked = true;
            if (info) keepPack("i:" + id, info);
        } catch (err) {
            noteDoError(err);
            console.error("track link error:", err && err.message);
        }
    }
    let title = "Custom tracks";
    let description = "Open these custom tracks on Not So Weekly Shorts.";
    if (info) {
        const count = info.count;
        const names = info.names ?? [];
        title = info.name || (count === 1 && names[0]) || count + " custom tracks";
        const list = names.join(", ") + (count > names.length && names.length ? " and " + (count - names.length) + " more" : "");
        description = (count === 1 ? "1 custom track" : count + " custom tracks") + " for Not So Weekly Shorts" + (list ? ": " + list : ".");
    } else if (looked) {
        title = "Track link not found";
        description = "This track link doesn't exist.";
    }
    const target = escapeHtml(open.toString());
    const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta name="description" content="${escapeHtml(description)}">
<meta name="theme-color" content="#28346a">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Not So Weekly Shorts">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(here)}">
<meta property="og:image" content="${escapeHtml(site + "images/og.png")}">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="${target}">
<meta http-equiv="refresh" content="0;url=${target}">
<style>html{color-scheme:dark}body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#192042;color:#e6ebff;font:16px/1.5 system-ui,sans-serif;text-align:center}a{color:#8f8ff0}</style>
</head>
<body>
<p>Opening <b>${escapeHtml(title)}</b> on Not So Weekly Shorts...<br><a href="${target}">Open the tracks</a></p>
<script>location.replace(${JSON.stringify(open.toString())})</script>
</body>
</html>`;
    return new Response(page, {
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": info ? "public, max-age=300" : "public, max-age=30",
            "Referrer-Policy": "no-referrer",
        },
    });
}

// A socket path the page asks for, checked like the WebSocket routes check theirs. Only the cup
// sockets and cup chats can be carried (the main chat has its own HTTPS fallback in src/chat.js).
async function sockTarget(text, env, connectingIp) {
    let url;
    try {
        url = new URL(String(text).trim(), "https://socket.internal/");
    } catch {
        return { refused: "BadRequest" };
    }
    const role = { "/nsws/cup/host": "host", "/nsws/cup/join": "join", "/nsws/cup/mux": "mux" }[url.pathname];
    if (role) return cupTarget(url, env, role, connectingIp);
    if (url.pathname === "/nsws/chat" && url.searchParams.get("cup")) {
        if (!env.CHAT) return { refused: "ServerUnavailable" };
        return chatTarget(url, connectingIp);
    }
    return { refused: "BadRequest" };
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const cfg = readConfig(env);
        cfg.owner = await isOwner(url.searchParams.get("nswsOwner"), cfg);
        url.searchParams.delete("nswsOwner");

        // A shared cup link. It is opened from chat apps and address bars, so unlike the API it
        // takes no Origin and no key.
        const cupLink = CUP_LINK.exec(url.pathname);
        if (cupLink) {
            try {
                return await handleCupLink(request, url, env, cupLink[1].toUpperCase(), !!cupLink[2]);
            } catch (err) {
                noteDoError(err);
                console.error("cup link error:", err && err.message);
                return plain(500, "Cup links failed", null);
            }
        }
        if (url.pathname.startsWith("/be@")) {
            try {
                return await handleBeRefMirror(request, url);
            } catch (err) {
                console.error("editor version mirror error:", err && err.message);
                return plain(502, "The editor mirror failed", "*");
            }
        }
        if (url.pathname === "/be" || url.pathname.startsWith("/be/")) {
            try {
                return await handleBeMirror(request, url);
            } catch (err) {
                console.error("editor mirror error:", err && err.message);
                return plain(502, "The editor mirror failed", "*");
            }
        }
        const packLink = PACK_LINK.exec(url.pathname);
        if (packLink) {
            try {
                return await handlePackLink(request, url, env, packLink[1]);
            } catch (err) {
                noteDoError(err);
                console.error("track link error:", err && err.message);
                return plain(500, "Track links failed", null);
            }
        }

        if (request.method !== "OPTIONS" && !OWNER_ROUTE.test(url.pathname)) {
            const ban = await ipBanOf(request, env);
            if (ban && !(await carriesOwnerKey(request, url, cfg))) {
                if (!playsWhileBanned(request, url)) return json({ banned: true, until: ban.until, reason: ban.reason }, request.headers.get("Origin") || "*", 403);
                cfg.ipBan = { until: ban.until, chat: false, reason: ban.reason, ip: true };
            }
            await hideIpBannedNames(cfg, env);
            const wait = cfg.owner ? 0 : callWait(request, url.pathname);
            if (wait) return tooMany(request, url.pathname, wait);
        }

        if (url.pathname.startsWith(TRAFFIC_PREFIX)) {
            const requestOrigin = request.headers.get("Origin");
            const fromSite = !isNavigation(request) && isAllowedOrigin(requestOrigin, cfg);
            if (url.pathname === TRAFFIC_PREFIX + "youtube/latest" && request.method === "GET") {
                if (!fromSite) return forbidden();
                return handleLatestVideo(requestOrigin);
            }
            if (url.pathname === TRAFFIC_PREFIX + "chat" || url.pathname.startsWith(TRAFFIC_PREFIX + "chat/")) {
                return handleChat(request, url, env, fromSite, requestOrigin);
            }
            if (url.pathname.startsWith(TRAFFIC_PREFIX + "sock/")) {
                try {
                    return await handleSockets(request, url, env, fromSite, requestOrigin);
                } catch (err) {
                    noteDoError(err);
                    console.error("sock error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Sockets failed", requestOrigin);
                }
            }
            if (url.pathname.startsWith(TRAFFIC_PREFIX + "cup/")) {
                try {
                    return await handleCup(request, url, env, fromSite, requestOrigin, cfg);
                } catch (err) {
                    noteDoError(err);
                    console.error("cup error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Competitions failed", requestOrigin);
                }
            }
            if (url.pathname.startsWith(DISCORD_PREFIX)) {
                if (fromSite && doLimited() && request.method !== "OPTIONS") return busy(requestOrigin);
                try {
                    return await handleDiscord(request, url, env, {
                        stub: accounts(env), json, plain, forbidden, corsHeaders, sha256Hex, readSmallBody, chatRetag, fromSite, origin: requestOrigin, cfg,
                    });
                } catch (err) {
                    noteDoError(err);
                    console.error("discord error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Discord linking failed", requestOrigin);
                }
            }
            if (url.pathname === "/nsws/macro" && request.method === "POST") {
                if (!fromSite) return plain(403, "Forbidden", requestOrigin);
                if (doLimited()) return busy(requestOrigin);
                try {
                    return await handleMacroReport(request, env, cfg, requestOrigin);
                } catch (err) {
                    noteDoError(err);
                    console.error("macro error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Macro report failed", requestOrigin);
                }
            }
            if (url.pathname.startsWith(TRACKS_PREFIX)) {
                const origin = requestOrigin || "*";
                try {
                    return await handleTracks(request, url, env, cfg, fromSite, requestOrigin, ctx);
                } catch (err) {
                    noteDoError(err);
                    console.error("tracks error:", err && err.message);
                    return doLimited() ? busy(origin) : json({ error: "Something went wrong on the server. Try again in a moment." }, origin, 500);
                }
            }
            if (url.pathname.startsWith(CRATES_PREFIX)) {
                const origin = requestOrigin || "*";
                if (request.method === "POST" && writeFlood(request, "crates", 900)) return json({ error: "Too many requests. Try again in a few minutes." }, origin, 429);
                try {
                    return await handleCrates(request, url, env, ctx, {
                        fromSite, origin: requestOrigin, forbidden, corsHeaders, json, withCors, cachedJson, doLimited, busy, readSmallBody, sha256Hex, HEX64,
                        isOwner: async (token) => cfg.owner || (await isOwner(token, cfg)),
                    });
                } catch (err) {
                    noteDoError(err);
                    console.error("crates error:", err && err.message);
                    return doLimited() ? busy(origin) : json({ error: "Something went wrong on the server. Try again in a moment." }, origin, 500);
                }
            }
            if (url.pathname.startsWith(FEEDBACK_PREFIX)) {
                const origin = requestOrigin || "*";
                try {
                    return await handleFeedback(request, url, env, cfg, fromSite, requestOrigin);
                } catch (err) {
                    noteDoError(err);
                    console.error("feedback error:", err && err.message);
                    return doLimited() ? busy(origin) : json({ error: "Something went wrong on the server. Try again in a moment." }, origin, 500);
                }
            }
            if (url.pathname === "/nsws/council") {
                try {
                    return await handleCouncilCredits(request, env, requestOrigin || "*");
                } catch (err) {
                    noteDoError(err);
                    return json({ members: [] }, requestOrigin || "*", 503);
                }
            }
            if (url.pathname === TRAFFIC_PREFIX + "campaign" || url.pathname === TRAFFIC_PREFIX + "campaign/windows") {
                if (!fromSite) return forbidden();
                if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(requestOrigin) });
                if (request.method !== "GET") return plain(405, "Method not allowed", requestOrigin);
                return url.pathname.endsWith("/windows") ? handleCampaignWindows(url, env, cfg, requestOrigin) : handleCampaign(env, cfg, requestOrigin);
            }
            if (/^\/nsws\/(names|clips|share|refer|tags|bingo|grind|presets|blocks|campaign|wrapped|device)\//.test(url.pathname)) {
                if (fromSite && doLimited() && request.method !== "OPTIONS") return busy(requestOrigin);
                try {
                    return await handleAccounts(request, url, env, fromSite, requestOrigin, cfg.ipBan ?? null);
                } catch (err) {
                    noteDoError(err);
                    console.error("accounts error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Accounts failed", requestOrigin);
                }
            }
            if (url.pathname.startsWith(TRAFFIC_PREFIX + "vote/")) {
                if (!fromSite) return forbidden();
                if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(requestOrigin) });
                if (doLimited()) return busy(requestOrigin);
                try {
                    return await handleVote(request, url, env, cfg, requestOrigin, ctx);
                } catch (err) {
                    noteDoError(err);
                    console.error("vote error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(err instanceof UpstreamError ? 502 : 500, "Vote failed", requestOrigin);
                }
            }
            if (url.pathname === TRAFFIC_PREFIX + "late" && request.method === "GET") {
                if (!fromSite) return forbidden();
                return handleLate(url, env, cfg, requestOrigin);
            }
            if (url.pathname === TRAFFIC_PREFIX + "tag-counts" && request.method === "GET") {
                if (!fromSite) return forbidden();
                const hit = await cacheMatch(TAG_COUNTS_KEY);
                if (hit) return withCors(hit, requestOrigin);
                if (doLimited() || !accounts(env)) return busy(requestOrigin);
                try {
                    const response = cachedJson({ counts: await accounts(env).tagCounts() }, TAG_COUNTS_CACHE_S);
                    ctx.waitUntil(caches.default.put(TAG_COUNTS_KEY, response.clone()).catch(() => {}));
                    return withCors(response, requestOrigin);
                } catch (err) {
                    noteDoError(err);
                    console.error("tag counts error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Tag counts failed", requestOrigin);
                }
            }
            if ((url.pathname === TRAFFIC_PREFIX + "profile" || url.pathname === TRAFFIC_PREFIX + "profile-runs") && request.method === "GET") {
                if (!fromSite) return forbidden();
                if (doLimited()) return busy(requestOrigin);
                if (profileLimited(request)) return json({ error: "slow down" }, requestOrigin, 429);
                try {
                    if (url.pathname.endsWith("-runs")) return await handleProfileRuns(request, url, env, cfg, requestOrigin, ctx);
                    return await handleProfile(url, env, cfg, requestOrigin, ctx);
                } catch (err) {
                    noteDoError(err);
                    console.error("profile error:", err && err.message);
                    return doLimited() ? busy(requestOrigin) : plain(500, "Profile failed", requestOrigin);
                }
            }
            // Owner endpoints check the owner's key themselves, so they work from anywhere.
            if (!fromSite && ["beat", "poll", "like", "guard"].some((p) => url.pathname === TRAFFIC_PREFIX + p)) return forbidden();
            const origin = requestOrigin || "*";
            if (request.method === "OPTIONS") {
                return new Response(null, { status: 204, headers: corsHeaders(origin) });
            }
            try {
                return await handleTraffic(request, url, env, cfg, origin, ctx);
            } catch (err) {
                noteDoError(err);
                console.error("traffic error:", err && err.message);
                return doLimited() ? busy(origin) : plain(500, "Traffic stats failed", origin);
            }
        }

        if (!ALLOWED_PREFIXES.some((p) => url.pathname.startsWith(p))) {
            // Not an API path. If assets are bound, let the site handle it.
            if (env.ASSETS) return env.ASSETS.fetch(request);
            return new Response("Not found", { status: 404 });
        }

        // The API is only for the game on our own site. Opening a proxy URL in
        // a tab sends no Origin, and another site sends its own - both get 403,
        // and without CORS headers a page on another site can't read it anyway.
        // The owner's key is the one exception.
        const requestOrigin = request.headers.get("Origin");
        const fromSite = !isNavigation(request) && isAllowedOrigin(requestOrigin, cfg);
        if (request.method === "OPTIONS") {
            if (!fromSite && !requestOrigin) return forbidden();
            // A preflight carries no key; the request that follows is checked in full.
            return new Response(null, { status: 204, headers: corsHeaders(requestOrigin) });
        }
        if (!fromSite && !(await carriesOwnerKey(request, url, cfg))) return forbidden();
        const origin = requestOrigin || "*";

        try {
            if (url.pathname === "/v6/leaderboard") {
                if (request.method === "GET") return await handleLeaderboard(request, url, env, cfg, origin, ctx);
                if (request.method === "POST") return await handleSubmit(request, url, env, cfg, origin, ctx);
            } else if (url.pathname === "/v6/leaderboardUserEntry" && request.method === "GET") {
                return await handleUserEntry(request, url, env, cfg, origin);
            } else if (url.pathname === "/v6/recordings" && request.method === "GET" && /(^|,)[0-9]{15}/.test(url.searchParams.get("ids") ?? "")) {
                return await handleRevertRecordings(request, url, env, cfg, origin);
            } else if (url.pathname === "/v6/user") {
                if (request.method === "GET") return await handleUserRead(request, url, env, cfg, origin, ctx);
                if (request.method === "POST") return await handleUserUpdate(request, url, env, cfg, origin);
            }
        } catch (err) {
            const response = errorResponse(err, origin);
            if (request.method === "POST" && url.pathname === "/v6/leaderboard" && doLimited()) noteUploadOutage(env, ctx);
            return response;
        }

        return passThrough(request, url, cfg, origin, ctx);
    },

    // Every few minutes (wrangler.toml): the anti-cheat saves its verdicts to KV if they changed,
    // for leaderboards to keep their filter while Durable Objects are refused.
    async scheduled(event, env, ctx) {
        const anti = antiCheat(env);
        if (!anti || !env.FALLBACK) return;
        ctx.waitUntil((async () => {
            const stub = new Date(event.scheduledTime).getUTCMinutes() % 15 < 5 ? accounts(env) : null;
            const wrs = stub ? await stub.wrKeys().catch(() => null) : null;
            await anti.saveSnapshot(wrs);
        })().catch((err) => console.error("anti-cheat snapshot failed:", err && err.message)));
    },
};

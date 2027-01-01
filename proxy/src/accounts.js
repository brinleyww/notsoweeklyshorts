// Accounts: who holds each nickname, every account's clips, and shared clip links. One
// Durable Object ("global"). An account is the game's userId, the SHA-256 of its private
// token; the token itself is never stored.

import { DurableObject } from "cloudflare:workers";
import { censor, findSlurs } from "./chatfilter.js";
import { HALLOWEEN, halloweenLive } from "./halloween.js";
import { CAMPAIGN, CAMPAIGN_RECENT_KEPT, campaignLive, campaignTrack, DROP_TAG, dropLive, emptyTown } from "./campaign.js";
import {
    FINAL_AFTER_MS, SITE_TTL_MS, YEAR, YEAR_END, batchOf2026, believable, grindSummary, grindSums, topPercent, topSteps, wrappedKey, yearOver,
} from "./wrapped.js";

const MAX_NICK = 100;
const MAX_CLIP_NAME = 100;
const MAX_CLIP_CODE = 300_000;
const MAX_CLIPS = 1000;
const SHARES_PER_HOUR = 30;
// Watching the same clip again within this long doesn't count as another view.
const VIEW_GAP_MS = 30_000;
// Clips one account's views are counted on; past it, new clips' views aren't stored.
const MAX_VIEW_ROWS = 3000;
const SHARE_ID = /^[A-Za-z0-9]{10}$/;
const CLIP_ID = /^[0-9a-f]{16}$/;
const HEX64 = /^[0-9a-f]{64}$/;
// A shorter list means the page's week list didn't load, not that the maps are gone.
const MIN_KEPT_TRACKS = 20;
// Votes a week needs before one of its tracks gets the star.
const VOTE_STAR_MIN = 3;
// Votes the most voted track of a week needs before its builders wear FAN FAVORITE.
const FAN_FAVORITE_MIN = 10;
// How long the list of FAN FAVORITE holders is kept when no vote comes in (a builder may claim their name meanwhile).
const FANS_TTL_MS = 5 * 60_000;
// The rows of `lists` are worked out from their tables again after this long.
const LIST_TTL_MS = 86_400_000;
const MAX_AUTHOR = 200;
const MAX_KEPT_TRACKS = 5000;
const TAG_COUNTS_MS = 6 * 3600_000;
const DISCORD_STATE = /^[A-Za-z0-9]{32}$/;
const DISCORD_STATE_MS = 15 * 60_000;
const DEVICE_ID = /^[0-9a-f]{32}$/;
const DEVICE_LINK_MS = 10 * 60_000;
const DEVICE_DATA_MAX = 3000;
const DEVICE_NAME = /^[A-Za-z0-9 ()]{1,40}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const SHARE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
// Names that compare equal: case, width variants and spacing are ignored, so "Bob",
// "BOB" and "B o b" are one name.
const IGNORED_IN_NAMES = /[\p{Cc}\p{Cf}\p{Z}\s]/gu;
// The game's own fallback for an empty nickname, which everyone may use.
const SHARED_NAMES = new Set(["", "anonymous"]);
const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REF_CODE = /^[A-HJ-NP-Z2-9]{8}$/;
// Codes one address may use in a day, and how many of them for the same player (a school shares one address).
const REF_IP_PER_DAY = 10;
const REF_IP_SAME_PER_DAY = 3;
const RECENT_REFERRALS = 5;
const CHAT_UID = /^[0-9a-f]{16}$/;
const BLOCK_KINDS = { block: 1, ignore: 2 };
const MAX_BLOCKS = 500;
const BLOCK_REF = /^[0-9a-z]{12}$/;
const VISITOR = /^[0-9a-f]{32}$/;
// The weekly bingo card is 5x5 with a free centre. The card itself is made on the page
// (mod/nsws_bingo.js); the Worker only keeps which squares are marked, as a bitmask.
const BINGO_SIZE = 5;
const BINGO_FREE = 1 << 12;
const BINGO_FULL = (1 << 25) - 1;
const BINGO_LINES = (() => {
    const lines = [];
    const bit = (r, c) => 1 << (r * BINGO_SIZE + c);
    for (let i = 0; i < BINGO_SIZE; i++) {
        let row = 0;
        let col = 0;
        for (let j = 0; j < BINGO_SIZE; j++) {
            row |= bit(i, j);
            col |= bit(j, i);
        }
        lines.push(row, col);
    }
    let down = 0;
    let up = 0;
    for (let i = 0; i < BINGO_SIZE; i++) {
        down |= bit(i, i);
        up |= bit(i, BINGO_SIZE - 1 - i);
    }
    lines.push(down, up);
    return lines;
})();
const BINGO_HISTORY = 12;
// A card takes real driving to fill, so a new one can't be asked for sooner than this after the last.
const BINGO_ROUND_MIN_MS = 10 * 60_000;
const MAX_BONUS = 10_000;
const TOP_RECRUITERS = 5;
const SEARCH_RESULTS = 12;
// Every visit shows the top recruiters, and counting them scans every referral.
const TOP_TTL_MS = 60_000;

// Keep in step with TAGS in mod/nsws_tags.js, which draws them. "referred" belongs to anyone
// who redeemed a code, "milestone" to anyone with that many confirmed referrals, "hours" to anyone
// who has played that long, "bingo" to anyone with that many bingos in all, "blackout" to anyone who
// marked a whole card, "king" to the one player holding the most WRs, "shop" is bought with referral
// points, and "grant" only the owner hands out. "favorite" belongs to whoever built a week's most voted track
// (see fanFavorites). "haunted" belongs to anyone with a bingo on the Halloween
// card, "pumpkin" to both sides of a referral made during the event. "discord" to anyone whose linked
// Discord account has been seen in the NSWS server. "campaign" ones are earned in the Holiday Campaign (campaignTags).
export const TAGS = {
    king: { kind: "king" },
    bingo: { kind: "bingo", bingos: 1 },
    dauber: { kind: "bingo", bingos: 5 },
    fullhouse: { kind: "bingo", bingos: 15 },
    jackpot: { kind: "bingo", bingos: 30 },
    cardshark: { kind: "bingo", bingos: 60 },
    blackout: { kind: "blackout" },
    firstlaps: { kind: "hours", hours: 1 },
    regular: { kind: "hours", hours: 5 },
    grinder: { kind: "hours", hours: 10 },
    veteran: { kind: "hours", hours: 25 },
    roadwarrior: { kind: "hours", hours: 50 },
    centurion: { kind: "hours", hours: 100 },
    lifer: { kind: "hours", hours: 250 },
    referred: { kind: "referred" },
    recruiter: { kind: "milestone", referrals: 5 },
    ambassador: { kind: "milestone", referrals: 15 },
    hypetrain: { kind: "milestone", referrals: 30 },
    rookie: { kind: "shop", cost: 1 },
    pitcrew: { kind: "shop", cost: 2 },
    drifter: { kind: "shop", cost: 3 },
    nitro: { kind: "shop", cost: 4 },
    ghost: { kind: "shop", cost: 5 },
    apex: { kind: "shop", cost: 6 },
    turbo: { kind: "shop", cost: 8 },
    photofinish: { kind: "shop", cost: 10 },
    legend: { kind: "shop", cost: 15 },
    spectrum: { kind: "shop", cost: 20 },
    winner: { kind: "grant" },
    sweep: { kind: "grant" },
    builder: { kind: "grant" },
    youtuber: { kind: "grant" },
    author: { kind: "grant" },
    og: { kind: "grant" },
    cupchamp: { kind: "grant" },
    council: { kind: "grant" },
    favorite: { kind: "favorite" },
    haunted: { kind: "haunted" },
    pumpkin: { kind: "pumpkin" },
    horseman: { kind: "grant" },
    frontrow: { kind: "grant" },
    jolly: { kind: "campaign", side: "cm" },
    midnight: { kind: "campaign", side: "ny" },
    lamplighter: { kind: "campaign" },
    discord: { kind: "discord" },
};

// Settings presets: 3 own slots (kind 0) and 3 slots for presets others shared (kind 1).
// data = { s: game settings by name, k: key bindings by name, x: the mod's own stored settings };
// the page checks every value against what its Settings screen offers before using it.
const PRESET_SLOTS = 3;
const PRESET_NAME_MAX = 24;
const PRESET_DATA_MAX = 16_000;
const PRESET_CODE = /^[A-HJ-NP-Za-km-z2-9]{8}$/;
const PRESET_SHARES_PER_HOUR = 20;
const PRESET_KEY = /^[A-Za-z0-9_]{1,48}$/;
const PRESET_PARTS = { s: [160, 40], k: [80, 60], x: [40, 1000] };

function presetName(value) {
    const name = text(value, 200).replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, PRESET_NAME_MAX);
    return name ? censor(name) : null;
}

function presetData(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out = {};
    for (const [part, [maxEntries, maxLength]] of Object.entries(PRESET_PARTS)) {
        const source = value[part];
        out[part] = {};
        if (source == null) continue;
        if (typeof source !== "object" || Array.isArray(source)) return null;
        const entries = Object.entries(source);
        if (entries.length > maxEntries) return null;
        for (const [key, v] of entries) {
            if (!PRESET_KEY.test(key)) return null;
            if (part === "k") {
                if (!Array.isArray(v) || v.length !== 2 || !v.every((b) => b === null || (typeof b === "string" && b.length <= maxLength))) return null;
            } else if (typeof v !== "string" || v.length > maxLength) return null;
            out[part][key] = v;
        }
    }
    const json = JSON.stringify(out);
    return json.length <= PRESET_DATA_MAX ? json : null;
}

function presetSlot(value) {
    return Number.isInteger(value) && value >= 0 && value < PRESET_SLOTS ? value : null;
}

// campaign_players.sides: a side of the town with every track finished. The bit stays, so a tag is kept for good.
const CAMPAIGN_SIDES = { cm: 1, ny: 2 };
const CAMPAIGN_TAGS = Object.keys(TAGS).filter((id) => TAGS[id].kind === "campaign");
// campaign_windows keeps this many windows a row. The object leaves memory after seconds without a call, so the whole list
// is read again and again: at a row a window that would be a million rows on a busy day.
const WINDOW_BLOCK = 100;
// Censored here, once a window: all 2,027 names at once would be too much for one Worker request.
const windowRow = (userId, nick, track) => [userId, nick, censor(nick) || "Anonymous", track];

const GRIND_BATCH = /^[0-9a-f]{16}$/;
const GRIND_DAY = /^\d{4}-\d{2}-\d{2}$/;
const GRIND_IDS = 32;
const GRIND_TRACKS = 500;
const GRIND_DAYS = 70;
const GRIND_PBS = 24;
// Names were first kept on 2026-10-04 and everybody already on a board was taken in within days, so an account seen by then
// is older than anything here can tell.
const NAMES_KNOWN_FROM = Date.UTC(2026, 9, 10);
// bingo.y26: a card's bingos at the end of 2026, plus this for each blackout.
const Y26_BLACKOUT = 1e6;
const GRIND_MAX = 1e8;
const GRIND_SECONDS = ["t", "fs"];
const GRIND_COUNTS = ["a", "f", "r", "s", "p"];

function grindNumber(value) {
    return typeof value === "number" && value >= 0 && value <= GRIND_MAX;
}

// A track's h is its PBs: [unix seconds, frames, attempts by then, seconds driven by then]. The first
// PB stays when the list is cut, so the whole climb can still be drawn.
function mergeGrindPbs(row, pbs) {
    if (!Array.isArray(pbs) || pbs.length > GRIND_PBS) return false;
    if (!pbs.every((pb) => Array.isArray(pb) && pb.length === 4 && grindNumber(pb[0] / 100) && grindNumber(pb[1]) && grindNumber(pb[2]) && grindNumber(pb[3]))) return false;
    const all = [...(row.h ?? []), ...pbs].sort((a, b) => a[0] - b[0]);
    row.h = all.length > GRIND_PBS ? [all[0], ...all.slice(1 - GRIND_PBS)] : all;
    return true;
}

// False leaves grind half changed, so the caller must not save it. Returns whether add was valid.
function mergeGrind(grind, add) {
    if (typeof add !== "object" || Array.isArray(add)) return false;
    const tracks = Object.entries(add.t ?? {});
    const days = Object.entries(add.d ?? {});
    if (tracks.length > GRIND_TRACKS || days.length > GRIND_DAYS) return false;
    const latest = Date.now() + 86_400_000;
    for (const [id, e] of tracks) {
        if (!HEX64.test(id) || typeof e !== "object" || e === null) return false;
        const row = grind.t[id] ?? (grind.t[id] = {});
        for (const key of GRIND_SECONDS) {
            const value = e[key] ?? 0;
            if (!grindNumber(value)) return false;
            if (value) row[key] = Math.round(((row[key] ?? 0) + value) * 10) / 10;
        }
        for (const key of GRIND_COUNTS) {
            const value = e[key] ?? 0;
            if (!grindNumber(value) || !Number.isSafeInteger(value)) return false;
            if (value) row[key] = (row[key] ?? 0) + value;
        }
        if (e.b != null) {
            if (!Number.isSafeInteger(e.b) || e.b <= 0) return false;
            row.b = Math.min(row.b ?? Infinity, e.b);
        }
        if (e.l != null) {
            if (!grindNumber(e.l / 1e5) || e.l > latest) return false;
            row.l = Math.max(row.l ?? 0, e.l);
        }
        if (e.o === true) row.o = true;
        if (typeof e.n === "string") row.n = e.n.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 60);
        if (e.h != null && !mergeGrindPbs(row, e.h)) return false;
    }
    for (const [day, seconds] of days) {
        if (!GRIND_DAY.test(day) || !grindNumber(seconds)) return false;
        grind.d[day] = Math.round(((grind.d[day] ?? 0) + seconds) * 10) / 10;
    }
    const kept = Object.keys(grind.d).sort().slice(-GRIND_DAYS);
    grind.d = Object.fromEntries(kept.map((day) => [day, grind.d[day]]));
    const ids = Object.keys(grind.t);
    if (ids.length > GRIND_TRACKS) {
        ids.sort((a, b) => (grind.t[a].l ?? 0) - (grind.t[b].l ?? 0));
        for (const id of ids.slice(0, ids.length - GRIND_TRACKS)) delete grind.t[id];
    }
    return true;
}

function isTag(id) {
    return typeof id === "string" && Object.hasOwn(TAGS, id);
}

function isGrant(id) {
    return isTag(id) && TAGS[id].kind === "grant";
}

export function nameKey(nickname) {
    return String(nickname ?? "").normalize("NFKC").toLowerCase().replace(IGNORED_IN_NAMES, "");
}

function text(value, max) {
    return typeof value === "string" ? value.slice(0, max) : "";
}

function randomId(length, alphabet) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

async function sha256Hex(value) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function liveWeek(env) {
    const n = Number(env.CURRENT_WEEK);
    return Number.isSafeInteger(n) ? n : null;
}

// Rows, columns and diagonals all marked; the free centre always counts.
export function bingoLines(marks) {
    const m = marks | BINGO_FREE;
    return BINGO_LINES.filter((line) => (m & line) === line).length;
}

export class Accounts extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        this.sql.exec(`CREATE TABLE IF NOT EXISTS names (
            name_key TEXT PRIMARY KEY, user_id TEXT NOT NULL, nickname TEXT NOT NULL, at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS names_user ON names(user_id)");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS clips (
            user_id TEXT NOT NULL, id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL,
            player TEXT NOT NULL, track TEXT NOT NULL, frames INTEGER NOT NULL, created INTEGER NOT NULL,
            code TEXT NOT NULL, PRIMARY KEY (user_id, id), UNIQUE (user_id, key))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS shares (
            id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, at INTEGER NOT NULL, code TEXT NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS shares_user ON shares(user_id, at)");
        // Views belong to the run (the clip's key), so every copy of a shared clip adds to the same count.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS views (
            key TEXT NOT NULL, user_id TEXT NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL,
            PRIMARY KEY (key, user_id))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS ref_codes (
            user_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, at INTEGER NOT NULL)`);
        this.sql.exec("CREATE TABLE IF NOT EXISTS ref_expired (code TEXT PRIMARY KEY, at INTEGER NOT NULL)");
        // A referral only earns its referrer a point once the new player uploads a run on an NSWS
        // track (confirmed), so a stack of empty profiles is worth nothing. ip is a hash.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS referrals (
            referred TEXT PRIMARY KEY, referrer TEXT NOT NULL, at INTEGER NOT NULL, ip TEXT NOT NULL, confirmed INTEGER)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS referrals_ip ON referrals(ip, at)");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS tag_bought (
            user_id TEXT NOT NULL, tag TEXT NOT NULL, cost INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, tag))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS tag_grants (
            user_id TEXT NOT NULL, tag TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, tag))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS tag_profile (
            user_id TEXT PRIMARY KEY, equipped TEXT, bonus INTEGER NOT NULL DEFAULT 0)`);
        // The chat knows a player only by the hash of their random visitor id (uid); the page
        // links it to the account so the chat can show the account's tag without its token.
        this.sql.exec("CREATE TABLE IF NOT EXISTS chat_links (uid TEXT PRIMARY KEY, user_id TEXT NOT NULL, at INTEGER NOT NULL)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS chat_links_user ON chat_links(user_id)");
        // Focused seconds on the site, credited in batches by TrafficStats from its beats.
        this.sql.exec("CREATE TABLE IF NOT EXISTS playtime (user_id TEXT PRIMARY KEY, seconds REAL NOT NULL)");
        // Marked squares of each weekly bingo card (bit = row * 5 + column). A player who has a bingo
        // can start a new card for the same week: round goes up, and the old card's bingos and
        // blackout move into banked / banked_full.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS bingo (
            user_id TEXT NOT NULL, week INTEGER NOT NULL, marks INTEGER NOT NULL, at INTEGER NOT NULL,
            round INTEGER NOT NULL DEFAULT 0, banked INTEGER NOT NULL DEFAULT 0, banked_full INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (user_id, week)) WITHOUT ROWID`);
        const bingoColumns = this.sql.exec("PRAGMA table_info(bingo)").toArray().map((c) => c.name);
        if (!bingoColumns.includes("round")) {
            // The first cards (v9.50) had other squares, so their marks mean nothing on today's
            // cards: bank their bingos and start everyone on a clean card.
            this.sql.exec("ALTER TABLE bingo ADD COLUMN round INTEGER NOT NULL DEFAULT 0");
            this.sql.exec("ALTER TABLE bingo ADD COLUMN banked INTEGER NOT NULL DEFAULT 0");
            this.sql.exec("ALTER TABLE bingo ADD COLUMN banked_full INTEGER NOT NULL DEFAULT 0");
            for (const row of this.sql.exec("SELECT user_id, week, marks FROM bingo").toArray()) {
                this.sql.exec("UPDATE bingo SET banked = ?, banked_full = ?, marks = ? WHERE user_id = ? AND week = ?",
                    bingoLines(row.marks), (row.marks | BINGO_FREE) === BINGO_FULL ? 1 : 0, BINGO_FREE, row.user_id, row.week);
            }
        }
        if (!bingoColumns.includes("started")) this.sql.exec("ALTER TABLE bingo ADD COLUMN started INTEGER");
        // First place on each NSWS board, as the Worker last served it (noteWrs).
        this.sql.exec(`CREATE TABLE IF NOT EXISTS wrs (
            track TEXT PRIMARY KEY, week INTEGER NOT NULL, user_id TEXT NOT NULL, nickname TEXT NOT NULL,
            frames INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID`);
        // Boards taken out of every week (a map swapped out), whose WRs no longer count (keepWrs).
        this.sql.exec("CREATE TABLE IF NOT EXISTS wr_dropped (track TEXT PRIMARY KEY) WITHOUT ROWID");
        // Every board in a week, as the owner's page last sent it (keepWrs). wr_dropped only has boards that had a WR.
        this.sql.exec("CREATE TABLE IF NOT EXISTS wr_kept (track TEXT PRIMARY KEY) WITHOUT ROWID");
        this.sql.exec("CREATE TABLE IF NOT EXISTS tag_counts (id INTEGER PRIMARY KEY CHECK (id = 0), at INTEGER NOT NULL, data TEXT NOT NULL)");
        // The one NSWS King. before only holds a tag for a King crowned when the crown was still put
        // on for them; they get it back when they lose the crown.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS wr_king (
            id INTEGER PRIMARY KEY CHECK (id = 0), user_id TEXT NOT NULL, since INTEGER NOT NULL, before TEXT)`);
        // Grinding stats, one JSON row per account so a sync costs one row however many tracks it has.
        this.sql.exec("CREATE TABLE IF NOT EXISTS grind (user_id TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS presets (
            user_id TEXT NOT NULL, kind INTEGER NOT NULL, slot INTEGER NOT NULL, name TEXT NOT NULL, author TEXT,
            data TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, kind, slot)) WITHOUT ROWID`);
        // A link keeps its own copy, so it still gives what was shared after the slot changes.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS preset_shares (
            id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, name TEXT NOT NULL,
            author TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS preset_shares_user ON preset_shares(user_id, at)");
        // One Discord account per NSWS account and the other way round. The OAuth tokens are only kept
        // until the player is seen in the server (in_guild), to look again after they join.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS discord_links (
            user_id TEXT PRIMARY KEY, discord_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, in_guild INTEGER NOT NULL,
            at INTEGER NOT NULL, checked INTEGER NOT NULL, access TEXT, refresh TEXT, expires INTEGER) WITHOUT ROWID`);
        this.sql.exec("CREATE TABLE IF NOT EXISTS discord_states (state TEXT PRIMARY KEY, user_id TEXT NOT NULL, back TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID");
        // A profile on its way to the player's other device (mod/nsws_devices.js). id and the key to data both come from the
        // code the player types, which never reaches the Worker. data is gone once read. state: 0 waiting, 1 read, 2 in use.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS device_links (
            id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE, data TEXT, state INTEGER NOT NULL, device TEXT, at INTEGER NOT NULL) WITHOUT ROWID`);
        // Chat blocks and ignores. target is the other account's userId, or "c:" + a chat id with no account.
        // ref names the row to the page, which never sees the userId.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS chat_blocks (
            user_id TEXT NOT NULL, target TEXT NOT NULL, kind INTEGER NOT NULL, nick TEXT NOT NULL, ref TEXT NOT NULL,
            at INTEGER NOT NULL, PRIMARY KEY (user_id, target)) WITHOUT ROWID`);
        // One vote per account and week for the week's best track; a new vote replaces it.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS track_votes (
            user_id TEXT NOT NULL, week INTEGER NOT NULL, track TEXT NOT NULL, at INTEGER NOT NULL,
            PRIMARY KEY (user_id, week)) WITHOUT ROWID`);
        // Accounts the Worker found a run from on every track of the week, so changing a vote isn't checked again.
        this.sql.exec("CREATE TABLE IF NOT EXISTS vote_played (user_id TEXT NOT NULL, week INTEGER NOT NULL, PRIMARY KEY (user_id, week)) WITHOUT ROWID");
        // Each week track's author line from the owner's page, which says who built it.
        this.sql.exec("CREATE TABLE IF NOT EXISTS track_authors (track TEXT PRIMARY KEY, author TEXT NOT NULL) WITHOUT ROWID");
        // Holiday Campaign. One row a player (runs: { track id: [best frames, windows lit] }, windows: their numbers) and one
        // for the whole town, so neither an upload nor a read ever counts rows.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS campaign_players (
            user_id TEXT PRIMARY KEY, runs TEXT NOT NULL, lights INTEGER NOT NULL, sides INTEGER NOT NULL,
            windows TEXT NOT NULL) WITHOUT ROWID`);
        this.sql.exec("CREATE TABLE IF NOT EXISTS campaign_town (id INTEGER PRIMARY KEY CHECK (id = 0), data TEXT NOT NULL)");
        // Whose window each number is, in order: [[userId, the name it was lit under, track (its place in CAMPAIGN.tracks)], ...].
        this.sql.exec("CREATE TABLE IF NOT EXISTS campaign_windows (block INTEGER PRIMARY KEY, data TEXT NOT NULL)");
        // 2026 Wrapped. y26 is how the row stood when 2026 ended, written along with its first change after that; null means it
        // hasn't changed since. Seconds, bingos (see Y26_BLACKOUT) and a grindSummary ("null" for nothing in 2026).
        // All three came together, so one look (bingo's, above) is enough: this runs each time the object starts again.
        if (!bingoColumns.includes("y26")) {
            ctx.storage.transactionSync(() => {
                this.sql.exec("ALTER TABLE playtime ADD COLUMN y26 REAL");
                this.sql.exec("ALTER TABLE grind ADD COLUMN y26 TEXT");
                this.sql.exec("ALTER TABLE bingo ADD COLUMN y26 INTEGER");
            });
        }
        // id 0: the last scan of everybody (wrappedSite). id 1: { userId: WRs held } as 2026 ended (keepWrs2026).
        this.sql.exec("CREATE TABLE IF NOT EXISTS wrapped_site (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)");
        // Ready-made copies of what several whole tables hold (wrs, votes, authors, recruits, fans). This object leaves memory
        // after a few idle seconds, so the tables would be read again a couple of thousand times a day.
        this.sql.exec("CREATE TABLE IF NOT EXISTS lists (k TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL) WITHOUT ROWID");
        this.wrs2026 = null;
        this.fans = null;
        this.votes = null;
        this.authors = null;
        this.recruits = null;
        this.tally = null;
        this.top = null;
        this.wrs = null;
        this.king = null;
        this.town = null;
        this.windows = null;
    }

    // add: counts the page hasn't sent yet, under a batch id; a batch resent after a lost reply counts once.
    // No add is a plain read.
    syncGrind(userId, id, add) {
        const row = this.sql.exec("SELECT data, y26 FROM grind WHERE user_id = ?", userId).toArray()[0];
        const text = row?.data;
        const fresh = () => (text ? JSON.parse(text) : { since: null, t: {}, d: {}, ids: [] });
        const grind = fresh();
        if (add != null && !grind.ids.includes(id)) {
            if (!GRIND_BATCH.test(id ?? "") || !mergeGrind(grind, add)) return { error: "bad" };
            grind.since ??= Date.now();
            grind.ids = [...grind.ids, id].slice(-GRIND_IDS);
            let y26 = row?.y26 ?? null;
            const old = y26 == null && yearOver() ? batchOf2026(add) : add;
            if (old !== add) {
                const then = fresh();
                if (old) mergeGrind(then, old);
                then.since ??= YEAR_END - 1;
                y26 = JSON.stringify(grindSummary(then));
            }
            this.sql.exec(`INSERT INTO grind (user_id, data, y26) VALUES (?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, y26 = excluded.y26`, userId, JSON.stringify(grind), y26);
        }
        const { ids, ...stats } = grind;
        return { grind: stats };
    }

    // A ready-made list, or null when there is none or it is due to be worked out again.
    list(k, ttl = LIST_TTL_MS) {
        const row = this.sql.exec("SELECT at, data FROM lists WHERE k = ?", k).toArray()[0];
        return row && Date.now() - row.at < ttl ? { at: row.at, data: JSON.parse(row.data) } : null;
    }

    // rebuilt: worked out from the tables just now, not only brought up to date.
    saveList(k, data, rebuilt = false) {
        this.sql.exec(`INSERT INTO lists (k, at, data) VALUES (?, ?, ?)
            ON CONFLICT(k) DO UPDATE SET data = excluded.data${rebuilt ? ", at = excluded.at" : ""}`, k, Date.now(), JSON.stringify(data));
    }

    dropList(k) {
        this.sql.exec("DELETE FROM lists WHERE k = ?", k);
    }

    // Every WR row, kept in memory: boards are read all the time and almost never change their leader.
    // Anything that changes wrs, wr_king, wr_dropped or wr_kept calls saveWrs after.
    wrTable() {
        const saved = this.wrs ? null : this.list("wrs")?.data;
        if (saved) {
            this.wrs = new Map(saved.wrs.map((r) => [r.track, r]));
            this.king = saved.king;
            this.dropped = new Set(saved.dropped);
            this.kept = saved.kept && new Set(saved.kept);
        } else if (!this.wrs) {
            this.wrs = new Map();
            for (const r of this.sql.exec("SELECT track, week, user_id, nickname, frames, at FROM wrs")) this.wrs.set(r.track, r);
            this.king = this.sql.exec("SELECT user_id, since, before FROM wr_king WHERE id = 0").toArray()[0] ?? null;
            this.dropped = new Set(this.sql.exec("SELECT track FROM wr_dropped").toArray().map((r) => r.track));
            const kept = this.sql.exec("SELECT track FROM wr_kept").toArray().map((r) => r.track);
            this.kept = kept.length ? new Set(kept) : null;
            this.saveWrs(true);
        }
        return this.wrs;
    }

    saveWrs(rebuilt = false) {
        this.saveList("wrs", { wrs: [...this.wrs.values()], king: this.king, dropped: [...this.dropped], kept: this.kept && [...this.kept] }, rebuilt);
    }

    wrCount(userId) {
        let n = 0;
        for (const w of this.wrTable().values()) if (w.user_id === userId) n++;
        return n;
    }

    kingId() {
        this.wrTable();
        return this.king?.user_id ?? null;
    }

    kingInfo() {
        const userId = this.kingId();
        if (!userId) return null;
        let nickname = this.nicknameOf(userId);
        if (!nickname) for (const w of this.wrs.values()) if (w.user_id === userId) nickname = w.nickname;
        return { nickname: censor(nickname || "Unknown"), wrs: this.wrCount(userId), since: this.king.since };
    }

    // "userId|frames" of every WR holder, for the leaderboards' snapshot (see AntiCheat.saveSnapshot).
    wrKeys() {
        const keys = {};
        for (const [track, w] of this.wrTable()) keys[track] = w.user_id + "|" + w.frames;
        return keys;
    }

    // entries: [{ track, week, userId, nickname, frames }], userId null for a board with nobody on it.
    // The Worker only sends tracks the anti-cheat knows, with their real week. Returns chat retags.
    noteWrs(entries) {
        if (!Array.isArray(entries)) return { error: "bad" };
        const table = this.wrTable();
        const touched = new Set();
        const now = Date.now();
        let changed = false;
        this.ctx.storage.transactionSync(() => {
            for (const e of entries) {
                if (!HEX64.test(e?.track ?? "") || !Number.isSafeInteger(e.week) || this.dropped.has(e.track)) continue;
                const old = table.get(e.track);
                if (!HEX64.test(e.userId ?? "")) {
                    if (!old) continue;
                    this.keepWrs2026();
                    this.sql.exec("DELETE FROM wrs WHERE track = ?", e.track);
                    table.delete(e.track);
                    touched.add(old.user_id);
                    changed = true;
                    continue;
                }
                const nickname = text(e.nickname, MAX_NICK);
                const frames = Number.isSafeInteger(e.frames) ? e.frames : 0;
                if (old && old.user_id === e.userId && old.frames === frames && old.nickname === nickname && old.week === e.week) continue;
                this.keepWrs2026();
                // at is when this player took the record, so a faster run of their own keeps it.
                const row = { track: e.track, week: e.week, user_id: e.userId, nickname, frames, at: old?.user_id === e.userId ? old.at : now };
                this.sql.exec(`INSERT INTO wrs (track, week, user_id, nickname, frames, at) VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(track) DO UPDATE SET week = excluded.week, user_id = excluded.user_id, nickname = excluded.nickname,
                        frames = excluded.frames, at = excluded.at`,
                    row.track, row.week, row.user_id, row.nickname, row.frames, row.at);
                table.set(e.track, row);
                changed = true;
                if (old?.user_id !== e.userId) {
                    touched.add(e.userId);
                    if (old) touched.add(old.user_id);
                }
            }
        });
        const retags = touched.size ? this.crown(touched) : [];
        if (changed) this.saveWrs();
        return { retags };
    }

    // tracks: every board still in a week, from the owner's page. WRs on any other board stop counting and
    // aren't noted again, so an old link to a swapped-out map can't bring one back. authors: { track: author line },
    // left as it was when the page sends none. Returns chat retags.
    keepWrs(tracks, authors) {
        if (!Array.isArray(tracks) || tracks.length < MIN_KEPT_TRACKS || tracks.length > MAX_KEPT_TRACKS || !tracks.every((t) => HEX64.test(t))) {
            return { error: "bad" };
        }
        const keep = new Set(tracks);
        const table = this.wrTable();
        const fans = this.fanFavorites();
        const named = this.keepAuthors(authors, keep);
        if (keep.size !== this.kept?.size || tracks.some((t) => !this.kept.has(t))) {
            this.ctx.storage.transactionSync(() => {
                this.sql.exec("DELETE FROM wr_kept");
                for (const t of keep) this.sql.exec("INSERT INTO wr_kept (track) VALUES (?)", t);
            });
            this.kept = keep;
            this.tally = null;
            this.dropList("fans");
            this.saveWrs();
        }
        const back = [...this.dropped].filter((t) => keep.has(t));
        const gone = [...table.values()].filter((w) => !keep.has(w.track));
        if (!back.length && !gone.length) return { dropped: 0, retags: named ? this.fanRetags(fans) : [] };
        const touched = new Set();
        this.tally = null;
        this.ctx.storage.transactionSync(() => {
            for (const t of back) {
                this.sql.exec("DELETE FROM wr_dropped WHERE track = ?", t);
                this.dropped.delete(t);
            }
            if (gone.length) this.keepWrs2026();
            for (const w of gone) {
                this.sql.exec("DELETE FROM wrs WHERE track = ?", w.track);
                this.sql.exec("INSERT OR IGNORE INTO wr_dropped (track) VALUES (?)", w.track);
                table.delete(w.track);
                this.dropped.add(w.track);
                touched.add(w.user_id);
            }
        });
        const retags = touched.size ? this.crown(touched) : [];
        this.saveWrs();
        return { dropped: gone.length, retags: [...retags, ...this.fanRetags(fans)] };
    }

    // Saves the author lines if they differ from the stored ones; true when they did.
    keepAuthors(authors, keep) {
        if (!authors || typeof authors !== "object" || Array.isArray(authors)) return false;
        const lines = new Map();
        for (const [track, author] of Object.entries(authors)) {
            const line = text(author, MAX_AUTHOR).trim();
            if (keep.has(track) && line) lines.set(track, line);
        }
        const stored = this.trackAuthors();
        if (stored.size === lines.size && [...stored].every(([track, author]) => lines.get(track) === author)) return false;
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("DELETE FROM track_authors");
            for (const [track, author] of lines) this.sql.exec("INSERT INTO track_authors (track, author) VALUES (?, ?)", track, author);
        });
        this.authors = lines;
        this.saveList("authors", [...lines]);
        return true;
    }

    trackAuthors() {
        if (this.authors) return this.authors;
        const saved = this.list("authors")?.data;
        this.authors = new Map(saved ?? this.sql.exec("SELECT track, author FROM track_authors").toArray().map((r) => [r.track, r.author]));
        if (!saved) this.saveList("authors", [...this.authors], true);
        return this.authors;
    }

    // Accounts wearing FAN FAVORITE: whoever built the most voted track of any week, once that track has
    // FAN_FAVORITE_MIN votes. Tracks tied at the top all count, and the role goes when the track is passed.
    fanFavorites() {
        const tally = this.voteResults();
        if (!this.fans) {
            const saved = this.list("fans", FANS_TTL_MS);
            if (saved) this.fans = { tally, at: saved.at, ids: new Set(saved.data) };
        }
        if (this.fans?.tally === tally && Date.now() - this.fans.at < FANS_TTL_MS) return this.fans.ids;
        const authors = this.trackAuthors();
        const ids = new Set();
        for (const w of Object.values(tally)) {
            const top = Math.max(0, ...Object.values(w.votes));
            if (top < FAN_FAVORITE_MIN) continue;
            for (const [track, n] of Object.entries(w.votes)) {
                if (n === top && authors.has(track)) for (const id of this.builders(authors.get(track))) ids.add(id);
            }
        }
        this.fans = { tally, at: Date.now(), ids };
        this.saveList("fans", [...ids], true);
        return ids;
    }

    // The accounts an author line names. It is free text: one player's name, or several joined by
    // ",", "&", "+" or "and" ("Forty, Shovelfish, Hero"), sometimes with a note in brackets.
    builders(author) {
        const find = (name) => {
            const key = nameKey(text(name, MAX_NICK));
            return SHARED_NAMES.has(key) ? null : this.holder(key);
        };
        const whole = find(author);
        if (whole) return [whole];
        const found = new Set();
        for (const part of author.split(/\s*(?:,|&|\+|\band\b)\s*/i)) {
            const id = find(part) ?? find(part.replace(/\([^)]*\)/g, ""));
            if (id) found.add(id);
        }
        return [...found];
    }

    // Chat retags for accounts that got or lost FAN FAVORITE since before. One who lost it takes it off.
    fanRetags(before) {
        this.fans = null;
        this.dropList("fans");
        const after = this.fanFavorites();
        const moved = [...before].filter((id) => !after.has(id)).concat([...after].filter((id) => !before.has(id)));
        for (const id of moved) if (!after.has(id) && this.tagProfile(id).equipped === "favorite") this.setEquipped(id, null);
        return moved.map((id) => ({ uids: this.chatUids(id), tag: this.chatTagOf(id) })).filter((r) => r.uids.length);
    }

    votesOf(userId) {
        return Object.fromEntries(this.sql.exec("SELECT week, track FROM track_votes WHERE user_id = ?", userId).toArray().map((r) => [r.week, r.track]));
    }

    // { week: { track: [votes, when the last one came] } } over every vote, also for boards no longer in a week.
    voteCounts() {
        this.votes ??= this.list("votes")?.data;
        if (!this.votes) {
            this.votes = {};
            for (const r of this.sql.exec("SELECT week, track, COUNT(*) AS n, MAX(at) AS last FROM track_votes GROUP BY week, track")) {
                (this.votes[r.week] ??= {})[r.track] = [r.n, r.last];
            }
            this.saveList("votes", this.votes, true);
        }
        return this.votes;
    }

    // { week: { votes: { track: n }, total, star, stars } }. Once the week has VOTE_STAR_MIN votes, every track tied
    // for the most votes is in stars. star is one of them (the first to get there) for pages from before stars.
    voteResults() {
        if (this.tally) return this.tally;
        this.wrTable();
        const weeks = {};
        const last = {};
        for (const [week, tracks] of Object.entries(this.voteCounts())) {
            for (const [track, [n, at]] of Object.entries(tracks)) {
                if (this.dropped.has(track) || (this.kept && !this.kept.has(track))) continue;
                const w = weeks[week] ??= { votes: {}, total: 0, star: null };
                w.votes[track] = n;
                w.total += n;
                last[track] = at;
            }
        }
        for (const w of Object.values(weeks)) {
            if (w.total < VOTE_STAR_MIN) continue;
            for (const [track, n] of Object.entries(w.votes)) {
                const top = w.star ? w.votes[w.star] : 0;
                if (n > top || (n === top && last[track] < last[w.star])) w.star = track;
            }
            w.stars = Object.keys(w.votes).filter((track) => w.votes[track] === w.votes[w.star]);
        }
        return this.tally = weeks;
    }

    // tracks: the week's boards, from the Worker (the anti-cheat's list). played: the Worker found a run from this
    // account on each of them. Without it an account voting for the first time gets { check } back: the boards to look at.
    castVote(userId, week, track, tracks, played) {
        if (!HEX64.test(userId ?? "") || !Number.isSafeInteger(week) || !Array.isArray(tracks)) return { error: "bad" };
        this.wrTable();
        // A map swapped out of the week stays in the anti-cheat's list, so only boards still in a week count.
        const live = tracks.filter((t) => HEX64.test(t) && !this.dropped.has(t) && (!this.kept || this.kept.has(t)));
        if (live.length < 2 || !live.includes(track)) return { error: "bad" };
        const fans = this.fanFavorites();
        if (!this.sql.exec("SELECT 1 FROM vote_played WHERE user_id = ? AND week = ?", userId, week).toArray().length) {
            if (played !== true) return { check: live };
            this.sql.exec("INSERT OR IGNORE INTO vote_played (user_id, week) VALUES (?, ?)", userId, week);
        }
        const counts = this.voteCounts();
        const before = this.sql.exec("SELECT track FROM track_votes WHERE user_id = ? AND week = ?", userId, week).toArray()[0]?.track;
        const now = Date.now();
        this.sql.exec("INSERT OR REPLACE INTO track_votes (user_id, week, track, at) VALUES (?, ?, ?, ?)", userId, week, track, now);
        if (before && before !== track) {
            // When the track left behind got its last vote is only in the table.
            this.votes = null;
            this.dropList("votes");
        } else {
            const board = counts[week] ??= {};
            board[track] = [(board[track]?.[0] ?? 0) + (before ? 0 : 1), now];
            this.saveList("votes", counts);
        }
        this.tally = null;
        return { votes: this.votesOf(userId), weeks: this.voteResults(), retags: this.fanRetags(fans) };
    }

    // Most WRs wins. A tie keeps the current King; with no King among the tied, whoever got there first.
    crown(touched) {
        const counts = new Map();
        const reached = new Map();
        for (const w of this.wrTable().values()) {
            counts.set(w.user_id, (counts.get(w.user_id) ?? 0) + 1);
            reached.set(w.user_id, Math.max(reached.get(w.user_id) ?? 0, w.at));
        }
        const current = this.king?.user_id ?? null;
        let best = current && counts.has(current) ? current : null;
        for (const [id, n] of counts) {
            const top = best ? counts.get(best) : 0;
            if (n > top || (n === top && best !== current && reached.get(id) < reached.get(best))) best = id;
        }
        const retags = new Set(best && touched.has(best) ? [best] : []);
        if (best !== current) {
            this.ctx.storage.transactionSync(() => {
                if (current) {
                    const before = this.king.before;
                    if (this.tagProfile(current).equipped === "king") this.setEquipped(current, isTag(before) ? before : null);
                    retags.add(current);
                }
                if (best) {
                    this.king = { user_id: best, since: Date.now(), before: null };
                    this.sql.exec("INSERT OR REPLACE INTO wr_king (id, user_id, since, before) VALUES (0, ?, ?, ?)",
                        best, this.king.since, this.king.before);
                    retags.add(best);
                } else {
                    this.king = null;
                    this.sql.exec("DELETE FROM wr_king WHERE id = 0");
                }
            });
        }
        return [...retags].map((userId) => ({ uids: this.chatUids(userId), tag: this.chatTagOf(userId) })).filter((r) => r.uids.length);
    }

    // The tag as the chat stores it; the King's carries their WR count ("king:7").
    chatTagOf(userId) {
        const equipped = this.tagProfile(userId).equipped;
        if (!equipped || !this.ownedTags(userId).has(equipped)) return null;
        return equipped === "king" ? "king:" + this.wrCount(userId) : equipped;
    }

    hoursOf(userId) {
        return (this.sql.exec("SELECT seconds FROM playtime WHERE user_id = ?", userId).toArray()[0]?.seconds ?? 0) / 3600;
    }

    // Every card's marks, newest first, with the bingo count over all of them.
    bingoOf(userId) {
        const cards = this.sql.exec("SELECT week, marks, round, banked, banked_full FROM bingo WHERE user_id = ? ORDER BY week DESC", userId).toArray();
        let total = 0;
        let blackouts = 0;
        for (const c of cards) {
            total += c.banked + bingoLines(c.marks);
            blackouts += c.banked_full + ((c.marks | BINGO_FREE) === BINGO_FULL ? 1 : 0);
        }
        return {
            live: liveWeek(this.env), total, blackouts,
            cards: cards.slice(0, BINGO_HISTORY).map((c) => ({ week: c.week, round: c.round, banked: c.banked, marks: c.marks | BINGO_FREE })),
        };
    }

    bingoRow(userId, week) {
        return this.sql.exec("SELECT marks, round, started, banked, banked_full, y26 FROM bingo WHERE user_id = ? AND week = ?", userId, week).toArray()[0] ?? null;
    }

    // What a change to a card leaves in y26: nothing until the year is over.
    bingoY26(row) {
        if (row?.y26 != null || !yearOver()) return row?.y26 ?? null;
        if (!row) return 0;
        return row.banked + bingoLines(row.marks) + Y26_BLACKOUT * (row.banked_full + ((row.marks | BINGO_FREE) === BINGO_FULL ? 1 : 0));
    }

    bingoOpen(week) {
        const live = liveWeek(this.env);
        if (week === HALLOWEEN.week) return halloweenLive();
        return live != null && week >= live && week <= live + 1;
    }

    // Squares are only marked on the live week's card (or the next week's, between a site push and
    // the Worker's CURRENT_WEEK bump), so old cards stay as they were. Marks for an older round of
    // the card (another tab, a slow request) are dropped; the reply tells the page the round.
    markBingo(userId, week, round, squares) {
        if (!Number.isSafeInteger(week) || !Number.isSafeInteger(round) || !Array.isArray(squares) || squares.length > 25) return { error: "bad" };
        if (!this.bingoOpen(week)) return { error: "closed" };
        let add = 0;
        for (const i of squares) {
            if (!Number.isSafeInteger(i) || i < 0 || i >= 25) return { error: "bad" };
            add |= 1 << i;
        }
        const row = this.bingoRow(userId, week);
        if (round === (row?.round ?? 0)) {
            this.sql.exec(`INSERT INTO bingo (user_id, week, marks, at, started, y26) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, week) DO UPDATE SET marks = marks | excluded.marks, at = excluded.at, y26 = excluded.y26`,
                userId, week, add | BINGO_FREE, Date.now(), Date.now(), this.bingoY26(row));
        }
        return this.changed(userId);
    }

    // A new card for the same week, once this one has a bingo. Its bingos (and blackout) are kept.
    resetBingo(userId, week, round) {
        if (!Number.isSafeInteger(week) || !Number.isSafeInteger(round)) return { error: "bad" };
        if (!this.bingoOpen(week)) return { error: "closed" };
        const row = this.bingoRow(userId, week);
        if (!row || row.round !== round || bingoLines(row.marks) < 1) return { error: "locked" };
        if (row.started && Date.now() - row.started < BINGO_ROUND_MIN_MS) return { error: "locked" };
        this.sql.exec(`UPDATE bingo SET banked = banked + ?, banked_full = banked_full + ?, marks = ?, round = round + 1, at = ?
            , started = ?, y26 = ? WHERE user_id = ? AND week = ?`,
            bingoLines(row.marks), (row.marks | BINGO_FREE) === BINGO_FULL ? 1 : 0, BINGO_FREE, Date.now(), Date.now(), this.bingoY26(row), userId, week);
        return this.changed(userId);
    }

    // entries: [visitorId, seconds]. A visitor counts for the account its browser is linked to
    // (chat_links, set on every visit).
    async playByAccount(entries) {
        const perUser = new Map();
        for (const entry of entries) {
            const [visitor, seconds] = Array.isArray(entry) ? entry : [];
            if (!VISITOR.test(visitor ?? "") || !(seconds > 0)) continue;
            const uid = (await sha256Hex("nsws-chat:" + visitor)).slice(0, 16);
            const userId = this.sql.exec("SELECT user_id FROM chat_links WHERE uid = ?", uid).toArray()[0]?.user_id;
            if (userId) perUser.set(userId, (perUser.get(userId) ?? 0) + seconds);
        }
        return perUser;
    }

    async creditPlay(entries) {
        if (!Array.isArray(entries)) return { error: "bad" };
        const perUser = await this.playByAccount(entries);
        this.ctx.storage.transactionSync(() => {
            for (const [userId, seconds] of perUser) {
                this.sql.exec(`INSERT INTO playtime (user_id, seconds, y26) VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET seconds = seconds + excluded.seconds,
                        y26 = CASE WHEN y26 IS NULL AND excluded.y26 IS NOT NULL THEN seconds ELSE y26 END`, userId, seconds, yearOver() ? 0 : null);
            }
        });
        return { ok: true, accounts: perUser.size };
    }

    // Lifts each account to the total given, and never lowers one.
    async restorePlay(entries) {
        if (!Array.isArray(entries)) return { error: "bad" };
        const perUser = await this.playByAccount(entries);
        this.ctx.storage.transactionSync(() => {
            for (const [userId, seconds] of perUser) {
                this.sql.exec(`INSERT INTO playtime (user_id, seconds, y26) VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET seconds = MAX(seconds, excluded.seconds),
                        y26 = CASE WHEN y26 IS NULL AND excluded.y26 IS NOT NULL THEN seconds ELSE y26 END`, userId, seconds, yearOver() ? 0 : null);
            }
        });
        return { ok: true, accounts: perUser.size };
    }

    nicknameOf(userId) {
        return this.sql.exec("SELECT nickname FROM names WHERE user_id = ? ORDER BY at DESC LIMIT 1", userId).toArray()[0]?.nickname ?? null;
    }

    // [userId, current nickname] for each account that has claimed a name.
    currentNames(userIds) {
        const ids = [...new Set((Array.isArray(userIds) ? userIds : []).filter((id) => HEX64.test(id ?? "")))];
        const latest = new Map();
        for (let i = 0; i < ids.length; i += 90) {
            const part = ids.slice(i, i + 90);
            const rows = this.sql.exec(`SELECT user_id, nickname, at FROM names WHERE user_id IN (${part.map(() => "?").join(",")})`, ...part).toArray();
            for (const r of rows) {
                if (!latest.has(r.user_id) || r.at > latest.get(r.user_id).at) latest.set(r.user_id, r);
            }
        }
        return [...latest.values()].map((r) => [r.user_id, r.nickname]);
    }

    // Every account keeps one code for good, so a link posted anywhere keeps working.
    // ref_expired holds the codes that ran out while codes still changed every 10 minutes.
    refCode(userId) {
        const row = this.sql.exec("SELECT code FROM ref_codes WHERE user_id = ?", userId).toArray()[0];
        if (row) return row.code;
        let code;
        do code = randomId(8, REF_ALPHABET);
        while (this.sql.exec("SELECT 1 FROM ref_codes WHERE code = ? UNION ALL SELECT 1 FROM ref_expired WHERE code = ?", code, code)
            .toArray().length);
        this.sql.exec("INSERT INTO ref_codes (user_id, code, at) VALUES (?, ?, ?)", userId, code, Date.now());
        return code;
    }

    recentReferrals(userId) {
        return this.sql.exec(
            "SELECT referred, confirmed FROM referrals WHERE referrer = ? AND confirmed IS NOT NULL ORDER BY confirmed DESC LIMIT ?",
            userId, RECENT_REFERRALS,
        ).toArray().map((r) => ({ nickname: this.nicknameOf(r.referred) || "A friend", at: r.confirmed }));
    }

    referralCounts(userId) {
        const row = this.sql.exec(
            `SELECT COUNT(confirmed) AS confirmed, COUNT(*) - COUNT(confirmed) AS pending,
                COUNT(CASE WHEN confirmed IS NOT NULL AND at >= ? AND at < ? THEN 1 END) AS pumpkin FROM referrals WHERE referrer = ?`,
            HALLOWEEN.from, HALLOWEEN.until, userId,
        ).one();
        return { confirmed: row.confirmed, pending: row.pending, pumpkin: row.pumpkin };
    }

    tagProfile(userId) {
        return this.sql.exec("SELECT equipped, bonus FROM tag_profile WHERE user_id = ?", userId).toArray()[0] ?? { equipped: null, bonus: 0 };
    }

    // Every tag this account may wear right now.
    ownedTags(userId, counts = this.referralCounts(userId), hours = this.hoursOf(userId), bingo = this.bingoOf(userId)) {
        const owned = new Set();
        const joined = this.sql.exec("SELECT at, confirmed FROM referrals WHERE referred = ?", userId).toArray()[0];
        if (joined) owned.add("referred");
        for (const [id, tag] of Object.entries(TAGS)) {
            if (tag.kind === "milestone" && counts.confirmed >= tag.referrals) owned.add(id);
            if (tag.kind === "hours" && hours >= tag.hours) owned.add(id);
            if (tag.kind === "bingo" && bingo.total >= tag.bingos) owned.add(id);
            if (tag.kind === "blackout" && bingo.blackouts > 0) owned.add(id);
        }
        if (this.kingId() === userId) owned.add("king");
        const card = bingo.cards.find((c) => c.week === HALLOWEEN.week);
        if (card && card.banked + bingoLines(card.marks) > 0) owned.add("haunted");
        if (counts.pumpkin > 0 || (joined?.confirmed != null && joined.at >= HALLOWEEN.from && joined.at < HALLOWEEN.until)) owned.add("pumpkin");
        for (const r of this.sql.exec("SELECT tag FROM tag_bought WHERE user_id = ?", userId)) if (isTag(r.tag)) owned.add(r.tag);
        for (const r of this.sql.exec("SELECT tag FROM tag_grants WHERE user_id = ?", userId)) if (isGrant(r.tag)) owned.add(r.tag);
        if (this.discordOf(userId)?.inGuild) owned.add("discord");
        if (this.fanFavorites().has(userId)) owned.add("favorite");
        for (const id of this.campaignTags(this.campaignPlayer(userId))) owned.add(id);
        return owned;
    }

    discordOf(userId) {
        const row = this.sql.exec("SELECT name, in_guild FROM discord_links WHERE user_id = ?", userId).toArray()[0];
        return row ? { name: row.name, inGuild: !!row.in_guild } : null;
    }

    // A sign-in through Discord carries only state back, so state is what says whose account it was.
    discordStart(userId, state, back) {
        const now = Date.now();
        this.sql.exec("DELETE FROM discord_states WHERE user_id = ? OR at < ?", userId, now - DISCORD_STATE_MS);
        this.sql.exec("INSERT INTO discord_states (state, user_id, back, at) VALUES (?, ?, ?, ?)", state, userId, back, now);
        return { ok: true };
    }

    discordTake(state) {
        if (!DISCORD_STATE.test(state ?? "")) return null;
        const row = this.sql.exec("SELECT user_id, back, at FROM discord_states WHERE state = ?", state).toArray()[0];
        if (!row) return null;
        this.sql.exec("DELETE FROM discord_states WHERE state = ?", state);
        return Date.now() - row.at < DISCORD_STATE_MS ? { userId: row.user_id, back: row.back } : null;
    }

    // tokens: { access, refresh, expires } while the player isn't in the server yet. A Discord account
    // linked to another NSWS account before moves here, and that account loses the tag.
    discordSave(userId, discordId, name, inGuild, tokens) {
        const retags = [];
        const before = this.sql.exec("SELECT user_id FROM discord_links WHERE discord_id = ? AND user_id != ?", String(discordId), userId).toArray()[0]?.user_id;
        this.ctx.storage.transactionSync(() => {
            if (before) this.sql.exec("DELETE FROM discord_links WHERE user_id = ?", before);
            const keep = inGuild ? null : tokens;
            const now = Date.now();
            this.sql.exec(`INSERT OR REPLACE INTO discord_links (user_id, discord_id, name, in_guild, at, checked, access, refresh, expires)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, userId, String(discordId), text(name, 64), inGuild ? 1 : 0, now, now,
                keep?.access ?? null, keep?.refresh ?? null, keep?.expires ?? null);
        });
        if (before) retags.push(this.changed(before).retag);
        const changed = this.changed(userId);
        retags.push(changed.retag);
        return { state: changed.state, retags };
    }

    discordTokens(userId) {
        const row = this.sql.exec("SELECT in_guild, checked, access, refresh, expires FROM discord_links WHERE user_id = ?", userId).toArray()[0];
        if (!row) return null;
        return { inGuild: !!row.in_guild, checked: row.checked, access: row.access, refresh: row.refresh, expires: row.expires };
    }

    // After a look at the server: tokens are the refreshed ones, if Discord gave new ones.
    discordChecked(userId, inGuild, tokens) {
        if (!this.discordOf(userId)) return { error: "missing" };
        if (inGuild) {
            this.sql.exec("UPDATE discord_links SET in_guild = 1, checked = ?, access = NULL, refresh = NULL, expires = NULL WHERE user_id = ?", Date.now(), userId);
        } else if (tokens) {
            this.sql.exec("UPDATE discord_links SET checked = ?, access = ?, refresh = ?, expires = ? WHERE user_id = ?",
                Date.now(), tokens.access, tokens.refresh, tokens.expires, userId);
        } else {
            this.sql.exec("UPDATE discord_links SET checked = ? WHERE user_id = ?", Date.now(), userId);
        }
        return this.changed(userId);
    }

    discordUnlink(userId) {
        this.sql.exec("DELETE FROM discord_links WHERE user_id = ?", userId);
        if (this.tagProfile(userId).equipped === "discord") this.setEquipped(userId, null);
        return this.changed(userId);
    }

    // How many accounts own each tag, by the same rules as ownedTags. It reads whole tables, so it is
    // worked out at most once every TAG_COUNTS_MS and saved in one row.
    tagCounts() {
        const saved = this.sql.exec("SELECT at, data FROM tag_counts WHERE id = 0").toArray()[0];
        if (saved && Date.now() - saved.at < TAG_COUNTS_MS) return JSON.parse(saved.data);
        const owners = Object.fromEntries(Object.keys(TAGS).map((id) => [id, new Set()]));
        const confirmed = new Map();
        for (const r of this.sql.exec("SELECT referred, referrer, at, confirmed FROM referrals")) {
            owners.referred.add(r.referred);
            if (r.confirmed == null) continue;
            confirmed.set(r.referrer, (confirmed.get(r.referrer) ?? 0) + 1);
            if (r.at >= HALLOWEEN.from && r.at < HALLOWEEN.until) owners.pumpkin.add(r.referrer).add(r.referred);
        }
        const bingo = new Map();
        for (const r of this.sql.exec("SELECT user_id, week, marks, banked, banked_full FROM bingo")) {
            const b = bingo.get(r.user_id) ?? { total: 0, blackouts: 0 };
            const lines = r.banked + bingoLines(r.marks);
            b.total += lines;
            b.blackouts += r.banked_full + ((r.marks | BINGO_FREE) === BINGO_FULL ? 1 : 0);
            bingo.set(r.user_id, b);
            if (r.week === HALLOWEEN.week && lines > 0) owners.haunted.add(r.user_id);
        }
        const hours = this.sql.exec("SELECT user_id, seconds FROM playtime").toArray();
        for (const [id, tag] of Object.entries(TAGS)) {
            if (tag.kind === "milestone") for (const [userId, n] of confirmed) if (n >= tag.referrals) owners[id].add(userId);
            if (tag.kind === "hours") for (const r of hours) if (r.seconds / 3600 >= tag.hours) owners[id].add(r.user_id);
            if (tag.kind === "bingo") for (const [userId, b] of bingo) if (b.total >= tag.bingos) owners[id].add(userId);
            if (tag.kind === "blackout") for (const [userId, b] of bingo) if (b.blackouts > 0) owners[id].add(userId);
        }
        if (this.kingId()) owners.king.add(this.kingId());
        for (const r of this.sql.exec("SELECT user_id, tag FROM tag_bought")) if (isTag(r.tag)) owners[r.tag].add(r.user_id);
        for (const r of this.sql.exec("SELECT user_id, tag FROM tag_grants")) if (isGrant(r.tag)) owners[r.tag].add(r.user_id);
        for (const id of this.fanFavorites()) owners.favorite.add(id);
        for (const r of this.sql.exec("SELECT user_id FROM discord_links WHERE in_guild = 1")) owners.discord.add(r.user_id);
        for (const r of this.sql.exec("SELECT user_id, lights, sides FROM campaign_players")) for (const id of this.campaignTags(r)) owners[id].add(r.user_id);
        const counts = Object.fromEntries(Object.entries(owners).map(([id, set]) => [id, set.size]));
        this.sql.exec("INSERT OR REPLACE INTO tag_counts (id, at, data) VALUES (0, ?, ?)", Date.now(), JSON.stringify(counts));
        return counts;
    }

    topRecruiters() {
        if (this.top && Date.now() - this.top.at < TOP_TTL_MS) return this.top.list;
        this.recruits ??= this.list("recruits")?.data;
        if (!this.recruits) {
            this.recruits = this.sql.exec(
                `SELECT referrer, COUNT(*) AS n, MIN(confirmed) AS first FROM referrals WHERE confirmed IS NOT NULL
                GROUP BY referrer ORDER BY n DESC, first LIMIT ?`, TOP_RECRUITERS,
            ).toArray().map((r) => [r.referrer, r.n]);
            this.saveList("recruits", this.recruits, true);
        }
        const list = this.recruits.map(([referrer, n]) => ({ nickname: this.nicknameOf(referrer) || "Unknown", referrals: n }));
        this.top = { at: Date.now(), list };
        return list;
    }

    tagState(userId) {
        const counts = this.referralCounts(userId);
        const profile = this.tagProfile(userId);
        const spent = this.sql.exec("SELECT COALESCE(SUM(cost), 0) AS n FROM tag_bought WHERE user_id = ?", userId).one().n;
        const hours = this.hoursOf(userId);
        const bingo = this.bingoOf(userId);
        const owned = this.ownedTags(userId, counts, hours, bingo);
        const by = this.sql.exec("SELECT referrer FROM referrals WHERE referred = ?", userId).toArray()[0]?.referrer;
        return {
            code: this.refCode(userId),
            now: Date.now(),
            hours,
            bingo,
            wrs: this.wrCount(userId),
            king: this.kingInfo(),
            recent: this.recentReferrals(userId),
            referrals: counts.confirmed,
            pending: counts.pending,
            bonus: profile.bonus,
            spent,
            points: counts.confirmed + profile.bonus - spent,
            owned: [...owned],
            equipped: profile.equipped && owned.has(profile.equipped) ? profile.equipped : null,
            referredBy: by ? { nickname: this.nicknameOf(by) || "a player" } : null,
            top: this.topRecruiters(),
            discord: this.discordOf(userId),
            votes: this.votesOf(userId),
        };
    }

    chatUids(userId) {
        return this.sql.exec("SELECT uid FROM chat_links WHERE user_id = ?", userId).toArray().map((r) => r.uid);
    }

    // The page calls this on every visit. linked tells the Worker the chat should re-read the tag.
    refState(userId, uid) {
        let linked = false;
        if (CHAT_UID.test(uid ?? "")) {
            const row = this.sql.exec("SELECT user_id FROM chat_links WHERE uid = ?", uid).toArray()[0];
            if (row?.user_id !== userId) {
                this.sql.exec("INSERT OR REPLACE INTO chat_links (uid, user_id, at) VALUES (?, ?, ?)", uid, userId, Date.now());
                linked = true;
            }
        }
        const state = this.tagState(userId);
        return { state, linked: linked ? { uids: [uid], tag: this.chatTagOf(userId) } : null, blocks: this.listBlocks(userId) };
    }

    // The people this account blocked or ignored, with the chat ids and name the chat knows them by now.
    listBlocks(userId) {
        return this.sql.exec("SELECT target, kind, nick, ref, at FROM chat_blocks WHERE user_id = ? ORDER BY at DESC", userId).toArray().map((r) => {
            const guest = r.target.startsWith("c:");
            return {
                ref: r.ref,
                kind: r.kind === BLOCK_KINDS.block ? "block" : "ignore",
                nick: (guest ? null : this.nicknameOf(r.target)) || r.nick,
                uids: guest ? [r.target.slice(2)] : this.chatUids(r.target),
                at: r.at,
            };
        });
    }

    // Who a block points at: the account behind the chat id, else the account holding the name, else the bare chat id.
    blockTarget(uid, nick) {
        const byChat = CHAT_UID.test(uid ?? "") ? this.chatUser(uid) : null;
        if (byChat) return byChat;
        const key = nameKey(text(nick, MAX_NICK));
        const byName = SHARED_NAMES.has(key) ? null : this.holder(key);
        if (byName) return byName;
        return CHAT_UID.test(uid ?? "") ? "c:" + uid : null;
    }

    // kind "block", "ignore", or null to undo. A row is found again by ref, or by uid / nick.
    setBlock(userId, { ref, uid, nick, kind }) {
        let target = null;
        if (BLOCK_REF.test(ref ?? "")) target = this.sql.exec("SELECT target FROM chat_blocks WHERE user_id = ? AND ref = ?", userId, ref).toArray()[0]?.target ?? null;
        target ??= this.blockTarget(uid, nick);
        if (!target) return { error: "missing" };
        if (target === userId) return { error: "self" };
        if (kind == null) {
            this.sql.exec("DELETE FROM chat_blocks WHERE user_id = ? AND target = ?", userId, target);
            return { blocks: this.listBlocks(userId) };
        }
        const code = BLOCK_KINDS[kind];
        if (!code) return { error: "bad" };
        const row = this.sql.exec("SELECT kind, ref FROM chat_blocks WHERE user_id = ? AND target = ?", userId, target).toArray()[0];
        if (row?.kind === code) return { blocks: this.listBlocks(userId) };
        if (!row && this.sql.exec("SELECT COUNT(*) AS n FROM chat_blocks WHERE user_id = ?", userId).one().n >= MAX_BLOCKS) return { error: "blocks" };
        const name = (target.startsWith("c:") ? null : this.nicknameOf(target)) || text(nick, MAX_NICK).trim() || "Guest";
        this.sql.exec(`INSERT INTO chat_blocks (user_id, target, kind, nick, ref, at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, target) DO UPDATE SET kind = excluded.kind, nick = excluded.nick, at = excluded.at`,
            userId, target, code, name, row?.ref ?? randomId(12, "0123456789abcdefghijklmnopqrstuvwxyz"), Date.now());
        return { blocks: this.listBlocks(userId) };
    }

    // For a whisper: "blocked" if the recipient blocked the sender, "ignored" if they ignored them,
    // "mine" if the sender blocked the recipient, otherwise null.
    whisperBlock(senderUid, nickname) {
        const key = nameKey(text(nickname, MAX_NICK));
        const to = SHARED_NAMES.has(key) ? null : this.holder(key);
        if (!to || !CHAT_UID.test(senderUid ?? "")) return null;
        const from = this.chatUser(senderUid);
        if (from) {
            const mine = this.sql.exec("SELECT kind FROM chat_blocks WHERE user_id = ? AND target = ?", from, to).toArray()[0];
            if (mine?.kind === BLOCK_KINDS.block) return "mine";
        }
        const theirs = this.sql.exec("SELECT kind FROM chat_blocks WHERE user_id = ? AND target IN (?, ?)", to, from ?? "", "c:" + senderUid).toArray();
        if (theirs.some((r) => r.kind === BLOCK_KINDS.block)) return "blocked";
        return theirs.length ? "ignored" : null;
    }

    redeem(userId, code, ipHash) {
        code = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (!REF_CODE.test(code)) return { error: "code" };
        const row = this.sql.exec("SELECT user_id FROM ref_codes WHERE code = ?", code).toArray()[0];
        if (!row) {
            return this.sql.exec("SELECT 1 FROM ref_expired WHERE code = ?", code).toArray().length ? { error: "expired" } : { error: "code" };
        }
        const referrer = row.user_id;
        if (referrer === userId) return { error: "self" };
        if (this.sql.exec("SELECT 1 FROM referrals WHERE referred = ?", userId).toArray().length) return { error: "already" };
        if (this.sql.exec("SELECT 1 FROM referrals WHERE referred = ? AND referrer = ?", referrer, userId).toArray().length) {
            return { error: "mutual" };
        }
        if (ipHash) {
            const since = Date.now() - 86_400_000;
            const used = this.sql.exec("SELECT COUNT(*) AS n, COUNT(CASE WHEN referrer = ? THEN 1 END) AS same FROM referrals WHERE ip = ? AND at > ?",
                referrer, ipHash, since).one();
            if (used.n >= REF_IP_PER_DAY || used.same >= REF_IP_SAME_PER_DAY) return { error: "limit" };
        }
        this.sql.exec("INSERT INTO referrals (referred, referrer, at, ip, confirmed) VALUES (?, ?, ?, ?, NULL)",
            userId, referrer, Date.now(), ipHash);
        return { ok: true, referrer: this.nicknameOf(referrer) || "a player", state: this.tagState(userId) };
    }

    // Called by the Worker after an upload to an NSWS board: the upload confirms a referral.
    uploaded(userId) {
        const cursor = this.sql.exec("UPDATE referrals SET confirmed = ? WHERE referred = ? AND confirmed IS NULL", Date.now(), userId);
        if (cursor.rowsWritten > 0) {
            this.top = null;
            this.recruits = null;
            this.dropList("recruits");
        }
        return Math.round(this.hoursOf(userId) * 3600);
    }

    // For the owner's Check run sheet.
    playerFacts(userId) {
        return {
            nickname: this.nicknameOf(userId),
            hours: this.hoursOf(userId),
            wrs: this.wrCount(userId),
            names: this.sql.exec("SELECT nickname FROM names WHERE user_id = ? ORDER BY at DESC LIMIT 10", userId).toArray().map((r) => r.nickname),
        };
    }

    // What anyone may see on a player's profile window, found by exact nickname. No userId or token.
    // withOwner adds the account's userId, for the Worker's own use; it never goes to the page.
    publicProfile(nickname, withOwner = false) {
        const key = nameKey(text(nickname, MAX_NICK));
        const userId = SHARED_NAMES.has(key) ? null : this.holder(key);
        if (!userId) return { found: false };
        const counts = this.referralCounts(userId);
        const hours = this.hoursOf(userId);
        const bingo = this.bingoOf(userId);
        const owned = this.ownedTags(userId, counts, hours, bingo);
        const equipped = this.tagProfile(userId).equipped;
        const wrs = this.wrCount(userId);
        const joined = this.sql.exec("SELECT MIN(at) AS at FROM names WHERE user_id = ?", userId).one().at;
        const grindText = this.sql.exec("SELECT data FROM grind WHERE user_id = ?", userId).toArray()[0]?.data;
        let grind = null;
        if (grindText) {
            const g = JSON.parse(grindText);
            grind = { since: g.since, seconds: 0, attempts: 0, finishes: 0, tracks: 0 };
            for (const row of Object.values(g.t ?? {})) {
                grind.seconds += row.t ?? 0;
                grind.attempts += row.a ?? 0;
                grind.finishes += row.f ?? 0;
                grind.tracks++;
            }
            grind.seconds = Math.round(grind.seconds);
        }
        return {
            found: true,
            nickname: censor(this.nicknameOf(userId) || nickname),
            tag: equipped && owned.has(equipped) ? (equipped === "king" ? "king:" + wrs : equipped) : null,
            owned: Object.keys(TAGS).filter((id) => owned.has(id)),
            hours: Math.round(hours * 10) / 10,
            bingos: bingo.total,
            blackouts: bingo.blackouts,
            wrs,
            king: this.kingId() === userId,
            referrals: counts.confirmed,
            joined,
            grind,
            ...(withOwner ? { userId } : {}),
        };
    }

    // For an account ban: who holds the account now, every name it held, and the chat ids linked to it.
    banTarget(userId) {
        const { nickname, names } = this.playerFacts(userId);
        for (const w of this.wrTable().values()) if (w.user_id === userId && !names.includes(w.nickname)) names.push(w.nickname);
        return { nickname: nickname || names[0] || null, names, uids: this.chatUids(userId) };
    }

    // The accounts seen with these names, as [userId, the name that found it, its other names], so an IP ban
    // keeps hiding them under a new name.
    accountsNamed(names) {
        const found = new Map();
        for (const name of Array.isArray(names) ? names : []) {
            const key = nameKey(text(name, MAX_NICK));
            const userId = SHARED_NAMES.has(key) ? null : this.holder(key);
            if (!userId || found.has(userId)) continue;
            found.set(userId, [userId, name, ...this.playerFacts(userId).names.filter((n) => n !== name)]);
        }
        return [...found.values()];
    }

    chatUser(uid) {
        if (!CHAT_UID.test(uid ?? "")) return null;
        return this.sql.exec("SELECT user_id FROM chat_links WHERE uid = ?", uid).toArray()[0]?.user_id ?? null;
    }

    // A chat whisper's recipient (src/chat.js): the account holding the name now and its chat ids, newest first.
    whisperTarget(nickname) {
        const key = nameKey(text(nickname, MAX_NICK));
        const userId = SHARED_NAMES.has(key) ? null : this.holder(key);
        if (!userId) return null;
        const uids = this.sql.exec("SELECT uid FROM chat_links WHERE user_id = ? ORDER BY at DESC LIMIT 20", userId).toArray().map((r) => r.uid);
        return { nickname: this.nicknameOf(userId) || text(nickname, MAX_NICK), uids };
    }

    setEquipped(userId, tag) {
        this.sql.exec(`INSERT INTO tag_profile (user_id, equipped, bonus) VALUES (?, ?, 0)
            ON CONFLICT(user_id) DO UPDATE SET equipped = excluded.equipped`, userId, tag);
    }

    changed(userId) {
        const state = this.tagState(userId);
        return { state, retag: { uids: this.chatUids(userId), tag: this.chatTagOf(userId) } };
    }

    // Bought tags are kept for good; the player puts them on.
    buyTag(userId, tag) {
        if (!isTag(tag) || TAGS[tag].kind !== "shop") return { error: "bad" };
        const state = this.tagState(userId);
        if (!state.owned.includes(tag)) {
            if (state.points < TAGS[tag].cost) return { error: "points" };
            this.sql.exec("INSERT INTO tag_bought (user_id, tag, cost, at) VALUES (?, ?, ?, ?)", userId, tag, TAGS[tag].cost, Date.now());
        }
        return this.changed(userId);
    }

    equipTag(userId, tag) {
        if (tag != null && !isTag(tag)) return { error: "bad" };
        if (tag != null && !this.ownedTags(userId).has(tag)) return { error: "locked" };
        this.setEquipped(userId, tag);
        return this.changed(userId);
    }

    // The tag the chat shows next to this visitor's messages, or null.
    // For the chat: the tag this chat id's account wears, and whether the name it sends is held by another account.
    chatWho(uid, nickname) {
        if (!CHAT_UID.test(uid ?? "")) return { tag: null, taken: false };
        const userId = this.chatUser(uid);
        const key = nameKey(text(nickname, MAX_NICK));
        const holder = SHARED_NAMES.has(key) ? null : this.holder(key);
        return { tag: userId ? this.chatTagOf(userId) : null, taken: holder != null && holder !== userId };
    }

    chatTag(uid) {
        if (!CHAT_UID.test(uid ?? "")) return null;
        const userId = this.sql.exec("SELECT user_id FROM chat_links WHERE uid = ?", uid).toArray()[0]?.user_id;
        return userId ? this.chatTagOf(userId) : null;
    }

    // Owner tools, found by account or by exact nickname (names are unique to one account).
    lookupTags(nickname, userId) {
        if (HEX64.test(userId ?? "")) {
            const current = this.nicknameOf(userId);
            if (!current) return { error: "missing" };
            return { userId, nickname: current, granted: this.grantsOf(userId), state: this.tagState(userId) };
        }
        const key = nameKey(text(nickname, MAX_NICK));
        if (SHARED_NAMES.has(key)) return { error: "missing" };
        const row = this.sql.exec("SELECT user_id, nickname FROM names WHERE name_key = ?", key).toArray()[0];
        if (!row) return { error: "missing" };
        return { userId: row.user_id, nickname: row.nickname, granted: this.grantsOf(row.user_id), state: this.tagState(row.user_id) };
    }

    // Owner search over every name an account has been seen with, compared like nameKey.
    // Best first: the whole name, then names starting with the query, containing it, and
    // finally holding its letters in order ("ckd" finds "Cookedbyapringle"). One or two letters
    // in order match nearly everyone, so that last step waits for a third.
    searchPlayers(query) {
        const q = nameKey(text(query, MAX_NICK));
        if (!q) return { results: [] };
        const esc = (s) => s.replace(/[\\%_]/g, (c) => "\\" + c);
        const loose = [...q].length >= 3 ? "%" + [...q].map(esc).join("%") + "%" : "%" + esc(q) + "%";
        const rows = this.sql.exec(
            `SELECT user_id, nickname, CASE WHEN name_key = ? THEN 0 WHEN name_key LIKE ? ESCAPE '\\' THEN 1
                WHEN name_key LIKE ? ESCAPE '\\' THEN 2 ELSE 3 END AS rank
            FROM names WHERE name_key LIKE ? ESCAPE '\\' ORDER BY rank, length(name_key), at DESC LIMIT 300`,
            q, esc(q) + "%", "%" + esc(q) + "%", loose,
        ).toArray();
        const seen = new Map();
        for (const r of rows) {
            if (seen.size >= SEARCH_RESULTS) break;
            if (!seen.has(r.user_id)) seen.set(r.user_id, r);
        }
        return {
            results: [...seen.values()].map((r) => {
                const nickname = this.nicknameOf(r.user_id) || r.nickname;
                const equipped = this.tagProfile(r.user_id).equipped;
                return {
                    userId: r.user_id, nickname, matched: r.nickname,
                    equipped: isTag(equipped) ? equipped : null, granted: this.grantsOf(r.user_id),
                };
            }),
        };
    }

    grantsOf(userId) {
        return this.sql.exec("SELECT tag FROM tag_grants WHERE user_id = ?", userId).toArray().map((r) => r.tag).filter(isGrant);
    }

    grantTag(userId, tag, on) {
        if (!HEX64.test(userId ?? "") || !isTag(tag) || TAGS[tag].kind !== "grant") return { error: "bad" };
        if (on) this.sql.exec("INSERT OR IGNORE INTO tag_grants (user_id, tag, at) VALUES (?, ?, ?)", userId, tag, Date.now());
        else this.sql.exec("DELETE FROM tag_grants WHERE user_id = ? AND tag = ?", userId, tag);
        return { ...this.changed(userId), granted: this.grantsOf(userId) };
    }

    // Mapping Council: the accounts holding the council role open the map submission board and are named in the credits.
    councilMember(userId) {
        if (!HEX64.test(userId ?? "")) return null;
        const held = this.sql.exec("SELECT 1 AS x FROM tag_grants WHERE user_id = ? AND tag = 'council'", userId).toArray().length > 0;
        return { member: held, nickname: this.nicknameOf(userId) };
    }

    councilMembers() {
        return this.sql.exec("SELECT user_id, at FROM tag_grants WHERE tag = 'council' ORDER BY at LIMIT 100").toArray()
            .map((r) => ({ userId: r.user_id, nickname: this.nicknameOf(r.user_id) || "Unknown", at: r.at }));
    }

    // Only the Worker calls this, for a run the anti-cheat passed.
    beatHorseman(userId) {
        if (!HEX64.test(userId ?? "") || !halloweenLive()) return;
        this.sql.exec("INSERT OR IGNORE INTO tag_grants (user_id, tag, at) VALUES (?, 'horseman', ?)", userId, Date.now());
    }

    // The town's counters, with the userId behind each of its newest windows: for the Worker only, never for the page.
    campaignTown() {
        return this.town ??= JSON.parse(this.sql.exec("SELECT data FROM campaign_town WHERE id = 0").toArray()[0]?.data ?? "null") ?? emptyTown();
    }

    campaignPlayer(userId) {
        const row = this.sql.exec("SELECT runs, lights, sides, windows FROM campaign_players WHERE user_id = ?", userId).toArray()[0];
        return row ? { runs: JSON.parse(row.runs), lights: row.lights, sides: row.sides, windows: JSON.parse(row.windows) }
            : { runs: {}, lights: 0, sides: 0, windows: [] };
    }

    // Windows from + 1 and up as [userId, name, name to show, track], for the Worker only. The whole list is read once and
    // then kept; an object that has just restarted answers a Worker that only misses the newest from those rows alone.
    campaignWindows(from) {
        const read = (after) => {
            const block = Math.floor(after / WINDOW_BLOCK);
            return this.sql.exec("SELECT data FROM campaign_windows WHERE block >= ? ORDER BY block", block).toArray()
                .flatMap((r) => JSON.parse(r.data)).slice(after - block * WINDOW_BLOCK).map((w) => windowRow(...w));
        };
        if (!this.windows && from > 0) return read(from);
        this.windows ??= read(0);
        return this.windows.slice(from);
    }

    // jolly / midnight: every track of that side finished. lamplighter: anyone with a window in a town that reached the goal.
    campaignTags({ lights, sides }) {
        if (!lights) return [];
        return CAMPAIGN_TAGS.filter((id) => (TAGS[id].side ? sides & CAMPAIGN_SIDES[TAGS[id].side] : this.campaignTown().lit >= CAMPAIGN.goal));
    }

    // FRONT ROW: the page says so itself while the drop is on, and its regular beats say it too (sawDropVisitors), for
    // pages that were already open before this role existed.
    campaignHere(userId) {
        if (!dropLive()) return { error: "closed" };
        this.sql.exec("INSERT OR IGNORE INTO tag_grants (user_id, tag, at) VALUES (?, ?, ?)", userId, DROP_TAG, Date.now());
        return this.tagState(userId);
    }

    // Only TrafficStats calls this, some minutes after the drop, with the visitors whose beats came in during it.
    async sawDropVisitors(visitors) {
        const users = await this.playByAccount(visitors.map((v) => [v, 1]));
        for (const userId of users.keys()) this.sql.exec("INSERT OR IGNORE INTO tag_grants (user_id, tag, at) VALUES (?, ?, ?)", userId, DROP_TAG, Date.now());
        return users.size;
    }

    // Lights one window for a player on each of these tracks, which the caller has checked they are owed.
    lightWindows(userId, player, tracks, nickname, run, now, car = null) {
        const town = structuredClone(this.campaignTown());
        const nick = text(nickname, MAX_NICK);
        const lit = [];
        for (const track of tracks) {
            const mine = player.runs[track];
            if (player.lights === 0) town.players++;
            if (mine[1] === 0) town.finishers[track] = (town.finishers[track] ?? 0) + 1;
            mine[1]++;
            player.lights++;
            town.lit++;
            // The town has no window past the goal.
            if (town.lit <= CAMPAIGN.goal) {
                player.windows.push(town.lit);
                lit.push([town.lit, CAMPAIGN.tracks.findIndex((t) => t.id === track)]);
            }
            CAMPAIGN.steps.forEach((step, i) => {
                if (town.lit >= step) town.reached[i] ??= now;
            });
            town.recent.unshift({ user: userId, nick, track, at: now, run: Number.isSafeInteger(run) ? run : null, ...(/^[\w-]{1,256}$/.test(car ?? "") && { car }) });
        }
        town.recent.length = Math.min(town.recent.length, CAMPAIGN_RECENT_KEPT);
        for (const [side, bit] of Object.entries(CAMPAIGN_SIDES)) {
            if (CAMPAIGN.tracks.every((t) => t.side !== side || player.runs[t.id]?.[1] > 0)) player.sides |= bit;
        }
        this.ctx.storage.transactionSync(() => {
            this.saveCampaignPlayer(userId, player);
            this.sql.exec("INSERT INTO campaign_town (id, data) VALUES (0, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data", JSON.stringify(town));
            for (const [n, index] of lit) {
                this.sql.exec(`INSERT INTO campaign_windows (block, data) VALUES (?, json_array(json(?)))
                    ON CONFLICT(block) DO UPDATE SET data = json_insert(data, '$[#]', json_extract(excluded.data, '$[0]'))`,
                    Math.floor((n - 1) / WINDOW_BLOCK), JSON.stringify([userId, nick, index]));
            }
        });
        this.town = town;
        this.windows?.push(...lit.map(([, index]) => windowRow(userId, nick, index)));
    }

    saveCampaignPlayer(userId, player) {
        this.sql.exec(`INSERT INTO campaign_players (user_id, runs, lights, sides, windows) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET runs = excluded.runs, lights = excluded.lights, sides = excluded.sides, windows = excluded.windows`,
            userId, JSON.stringify(player.runs), player.lights, player.sides, JSON.stringify(player.windows));
    }

    // Only the Worker calls this, for a run on a campaign track the anti-cheat passed. A window is lit by the first finish
    // and by each improvement after it, up to CAMPAIGN.perTrack; the same or a slower time again lights nothing.
    // achieved: when a run that waited out a server outage was really set, so one set in the last hours still counts.
    // owner: may drive before the start (day 1's medals come from those runs). Such a run lights nothing yet: see campaignMe.
    // Null when the run doesn't count for the campaign.
    campaignRun({ userId, nickname, track, frames, run = null, achieved = null, owner = false, car = null }) {
        if (!HEX64.test(userId ?? "") || !campaignTrack(track) || !Number.isSafeInteger(frames) || frames < 1) return null;
        const now = Date.now();
        const early = now < CAMPAIGN.from;
        if (early ? !owner : !campaignLive(now) && !(achieved != null && campaignLive(achieved))) return null;
        const player = this.campaignPlayer(userId);
        const tags = this.campaignTags(player);
        const mine = player.runs[track];
        const better = !mine || frames < mine[0];
        if (early) {
            if (better) {
                player.runs[track] = [frames, mine?.[1] ?? 0];
                this.saveCampaignPlayer(userId, player);
            }
            return null;
        }
        const lights = (better || mine[1] === 0) && (mine?.[1] ?? 0) < CAMPAIGN.perTrack ? 1 : 0;
        if (lights) {
            player.runs[track] = [Math.min(frames, mine?.[0] ?? frames), mine?.[1] ?? 0];
            this.lightWindows(userId, player, [track], nickname, run, now, car);
        }
        const town = this.campaignTown();
        return {
            reply: {
                lights, lit: town.lit, mine: player.runs[track][1], firstFinish: !!lights && player.runs[track][1] === 1,
                window: lights && town.lit <= CAMPAIGN.goal ? town.lit : null,
                tags: this.campaignTags(player).filter((id) => !tags.includes(id)),
            },
            town,
        };
    }

    // A player's own part of the campaign. The owner's runs from before the start light their windows here, the first time
    // the owner looks once it has begun, so the town is dark for everybody at midnight.
    campaignMe(userId) {
        const player = this.campaignPlayer(userId);
        const owed = campaignLive() ? CAMPAIGN.tracks.map((t) => t.id).filter((id) => player.runs[id]?.[1] === 0) : [];
        if (owed.length) this.lightWindows(userId, player, owed, this.nicknameOf(userId) || "Anonymous", null, Date.now());
        const tracks = CAMPAIGN.tracks.map((t) => {
            const lights = player.runs[t.id]?.[1] ?? 0;
            return { finished: lights > 0, lights };
        });
        const done = (side) => CAMPAIGN.tracks.filter((t, i) => t.side === side && tracks[i].finished).length;
        return { tracks, lights: player.lights, cm: done("cm"), ny: done("ny"), tags: this.campaignTags(player), windows: player.windows };
    }

    // Called before any change to the WR table: the first one after the year ends saves who held how many.
    keepWrs2026() {
        if (this.wrs2026 || !yearOver()) return;
        const saved = this.sql.exec("SELECT data FROM wrapped_site WHERE id = 1").toArray()[0]?.data;
        this.wrs2026 = {};
        if (saved) this.wrs2026 = JSON.parse(saved);
        else {
            for (const w of this.wrTable().values()) this.wrs2026[w.user_id] = (this.wrs2026[w.user_id] ?? 0) + 1;
            this.sql.exec("INSERT INTO wrapped_site (id, at, data) VALUES (1, ?, ?)", Date.now(), JSON.stringify(this.wrs2026));
        }
    }

    // The whole site's 2026 and the steps for "top N%". One row read, or one scan of playtime and grind (a row an account
    // each) every SITE_TTL_MS, and none any more some days after the year ended.
    wrappedSite() {
        const now = Date.now();
        const saved = this.sql.exec("SELECT at, data FROM wrapped_site WHERE id = 0").toArray()[0];
        if (saved && (saved.at >= YEAR_END + FINAL_AFTER_MS || (now - saved.at < SITE_TTL_MS && yearOver(saved.at) === yearOver(now)))) return JSON.parse(saved.data);
        const play = new Map();
        for (const r of this.sql.exec("SELECT user_id, COALESCE(y26, seconds) AS seconds FROM playtime")) if (r.seconds > 0) play.set(r.user_id, r.seconds);
        const together = { players: play.size, hours: 0, attempts: 0, finishes: 0, resets: 0 };
        for (const seconds of play.values()) together.hours += seconds / 3600;
        together.hours = Math.round(together.hours);
        const attempts = [];
        for (const r of this.sql.exec("SELECT user_id, data, y26 FROM grind")) {
            const sums = r.y26 == null ? grindSums(JSON.parse(r.data)) : JSON.parse(r.y26);
            if (!sums?.attempts || !believable(sums, play.get(r.user_id) ?? 0)) continue;
            attempts.push(sums.attempts);
            for (const what of ["attempts", "finishes", "resets"]) together[what] += sums[what];
        }
        const site = { together, hours: topSteps([...play.values()]), attempts: topSteps(attempts) };
        this.sql.exec("INSERT OR REPLACE INTO wrapped_site (id, at, data) VALUES (0, ?, ?)", now, JSON.stringify(site));
        return site;
    }

    // A player's 2026 (PROXY.md "2026 Wrapped"). Only their own numbers and the whole site's totals.
    async wrappedMe(userId) {
        const key = await wrappedKey(userId);
        const site = this.wrappedSite();
        const play = this.sql.exec("SELECT COALESCE(y26, seconds) AS seconds FROM playtime WHERE user_id = ?", userId).toArray()[0]?.seconds ?? 0;
        const row = this.sql.exec("SELECT data, y26 FROM grind WHERE user_id = ?", userId).toArray()[0];
        const grind = row ? (row.y26 == null ? grindSummary(JSON.parse(row.data)) : JSON.parse(row.y26)) : null;
        if (grind) grind.attemptsTop = topPercent(site.attempts, grind.attempts);
        let bingos = 0;
        let blackouts = 0;
        for (const card of this.sql.exec("SELECT marks, banked, banked_full, y26 FROM bingo WHERE user_id = ?", userId)) {
            const lines = card.y26 ?? card.banked + bingoLines(card.marks) + Y26_BLACKOUT * (card.banked_full + ((card.marks | BINGO_FREE) === BINGO_FULL ? 1 : 0));
            bingos += lines % Y26_BLACKOUT;
            blackouts += Math.floor(lines / Y26_BLACKOUT);
        }
        this.keepWrs2026();
        const seen = [
            this.sql.exec("SELECT MIN(at) AS at FROM names WHERE user_id = ?", userId).one().at,
            this.sql.exec("SELECT at FROM ref_codes WHERE user_id = ?", userId).toArray()[0]?.at,
            grind?.since,
        ].filter((at) => at != null);
        const joined = Math.min(...seen);
        return {
            year: YEAR,
            final: yearOver(),
            key,
            name: censor(this.nicknameOf(userId) || "Anonymous") || "Anonymous",
            joined: joined >= NAMES_KNOWN_FROM && joined < YEAR_END ? joined : null,
            hours: Math.round(play / 360) / 10,
            hoursTop: topPercent(site.hours, play),
            wrs: yearOver() ? this.wrs2026[userId] ?? 0 : this.wrCount(userId),
            bingos,
            blackouts,
            votes: this.sql.exec("SELECT COUNT(*) AS n FROM track_votes WHERE user_id = ? AND at < ?", userId, YEAR_END).one().n,
            grind,
            together: site.together,
        };
    }

    addBonus(userId, amount) {
        if (!HEX64.test(userId ?? "") || !Number.isSafeInteger(amount) || Math.abs(amount) > MAX_BONUS) return { error: "bad" };
        this.sql.exec(`INSERT INTO tag_profile (user_id, equipped, bonus) VALUES (?, NULL, ?)
            ON CONFLICT(user_id) DO UPDATE SET bonus = MAX(-${MAX_BONUS}, MIN(${MAX_BONUS}, bonus + excluded.bonus))`, userId, amount);
        return { ...this.changed(userId), granted: this.grantsOf(userId) };
    }

    tagOverview() {
        const grants = this.sql.exec("SELECT user_id, tag, at FROM tag_grants WHERE tag != ? ORDER BY at DESC LIMIT 500", DROP_TAG).toArray()
            .filter((r) => isTag(r.tag))
            .map((r) => ({ userId: r.user_id, nickname: this.nicknameOf(r.user_id) || "Unknown", tag: r.tag, at: r.at }));
        const totals = this.sql.exec("SELECT COUNT(*) AS all_, COUNT(confirmed) AS confirmed FROM referrals").one();
        const bought = this.sql.exec("SELECT tag, COUNT(*) AS n FROM tag_bought GROUP BY tag ORDER BY n DESC").toArray();
        return {
            grants,
            top: this.sql.exec(
                `SELECT referrer, COUNT(confirmed) AS n, COUNT(*) AS total FROM referrals GROUP BY referrer
                ORDER BY n DESC, total DESC LIMIT 20`,
            ).toArray().map((r) => ({ nickname: this.nicknameOf(r.referrer) || "Unknown", referrals: r.n, pending: r.total - r.n })),
            referrals: totals.all_,
            confirmed: totals.confirmed,
            bought: bought.filter((r) => isTag(r.tag)).map((r) => ({ tag: r.tag, count: r.n })),
        };
    }

    holder(key) {
        return this.sql.exec("SELECT user_id FROM names WHERE name_key = ?", key).toArray()[0]?.user_id ?? null;
    }

    available(userId, nickname) {
        const key = nameKey(nickname);
        if (SHARED_NAMES.has(key)) return true;
        const holder = this.holder(key);
        return holder == null || holder === userId;
    }

    // Names are held to the chat's slur filter (chatfilter.js) as well as being unique.
    checkName(userId, nickname) {
        nickname = text(nickname, MAX_NICK);
        if (findSlurs(nickname).length) return { available: false, blocked: true };
        return { available: this.available(userId, nickname) };
    }

    // Taking a new name gives up every name the account held before.
    claimName(userId, nickname) {
        nickname = text(nickname, MAX_NICK);
        if (findSlurs(nickname).length) return { available: false, blocked: true };
        if (!this.available(userId, nickname)) return { available: false };
        const key = nameKey(nickname);
        this.sql.exec("DELETE FROM names WHERE user_id = ? AND name_key != ?", userId, key);
        this.top = null;
        if (!SHARED_NAMES.has(key)) {
            this.sql.exec("INSERT OR REPLACE INTO names (name_key, user_id, nickname, at) VALUES (?, ?, ?, ?)",
                key, userId, nickname, Date.now());
        }
        return { available: true };
    }

    // Names seen in use upstream (leaderboards, profiles, uploads) are kept for whoever was
    // seen with them first, so existing players keep theirs. Nothing is given up here: a
    // board can still show a name its player has since changed.
    observeNames(list) {
        if (!Array.isArray(list)) return;
        const now = Date.now();
        for (const item of list.slice(0, 10_000)) {
            const userId = item?.userId;
            const nickname = text(item?.nickname, MAX_NICK);
            const key = nameKey(nickname);
            if (!HEX64.test(userId ?? "") || SHARED_NAMES.has(key)) continue;
            this.sql.exec("INSERT OR IGNORE INTO names (name_key, user_id, nickname, at) VALUES (?, ?, ?, ?)",
                key, userId, nickname, now);
        }
    }

    // Views count everyone but the account asking, so a player's own replays don't add up.
    listClips(userId) {
        return this.sql.exec(
            `SELECT c.id, c.key, c.name, c.player, c.track, c.frames, c.created,
                (SELECT COUNT(*) FROM views v WHERE v.key = c.key AND v.user_id != c.user_id) AS people,
                (SELECT COALESCE(SUM(v.count), 0) FROM views v WHERE v.key = c.key AND v.user_id != c.user_id) AS views
            FROM clips c WHERE c.user_id = ? ORDER BY c.created, c.id`, userId,
        ).toArray().map((r) => ({
            id: r.id, key: r.key, name: r.name, playerName: r.player, trackId: r.track, frames: r.frames, createdAt: r.created,
            people: r.people, views: r.views,
        }));
    }

    recordView(userId, key) {
        if (!HEX64.test(String(key))) return { error: "bad" };
        const now = Date.now();
        const row = this.sql.exec("SELECT last FROM views WHERE key = ? AND user_id = ?", key, userId).toArray()[0];
        if (!row) {
            if (this.sql.exec("SELECT COUNT(*) AS n FROM views WHERE user_id = ?", userId).one().n >= MAX_VIEW_ROWS) return { ok: true };
            this.sql.exec("INSERT INTO views (key, user_id, count, last) VALUES (?, ?, 1, ?)", key, userId, now);
        }
        else if (now - row.last >= VIEW_GAP_MS) this.sql.exec("UPDATE views SET count = count + 1, last = ? WHERE key = ? AND user_id = ?", now, key, userId);
        return { ok: true };
    }

    getClip(userId, id) {
        const row = this.sql.exec("SELECT name, code FROM clips WHERE user_id = ? AND id = ?", userId, String(id)).toArray()[0];
        return row ? { name: row.name, code: row.code } : null;
    }

    // An identical recording already in the account is not stored twice.
    addClip(userId, clip) {
        const key = text(clip?.key, 64);
        const code = text(clip?.code, MAX_CLIP_CODE + 1);
        const frames = clip?.frames;
        if (!HEX64.test(key) || !code.startsWith("ClipsBrin") || code.length > MAX_CLIP_CODE) return { error: "bad" };
        if (!Number.isSafeInteger(frames) || frames < 1) return { error: "bad" };
        const existing = this.sql.exec("SELECT id FROM clips WHERE user_id = ? AND key = ?", userId, key).toArray()[0];
        if (existing) return { id: existing.id, duplicate: true };
        const count = this.sql.exec("SELECT COUNT(*) AS n FROM clips WHERE user_id = ?", userId).one().n;
        if (count >= MAX_CLIPS) return { error: "full" };
        const id = randomId(16, "0123456789abcdef");
        const created = Number.isSafeInteger(clip.createdAt) && clip.createdAt > 0 ? clip.createdAt : Date.now();
        this.sql.exec(
            "INSERT INTO clips (user_id, id, key, name, player, track, frames, created, code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            userId, id, key, text(clip.name, MAX_CLIP_NAME) || "Clip", text(clip.playerName, MAX_NICK),
            text(clip.trackId, 64), frames, created, code,
        );
        return { id, duplicate: false };
    }

    renameClip(userId, id, name) {
        name = text(name, MAX_CLIP_NAME).trim();
        if (!CLIP_ID.test(String(id)) || !name) return { ok: false };
        this.sql.exec("UPDATE clips SET name = ? WHERE user_id = ? AND id = ?", name, userId, id);
        return { ok: true };
    }

    deleteClip(userId, id) {
        this.sql.exec("DELETE FROM clips WHERE user_id = ? AND id = ?", userId, String(id));
        return { ok: true };
    }

    // A link holds its own copy of the clip, so it keeps working after the clip is renamed
    // or deleted. Sharing the same clip again gives the same link.
    async shareClip(userId, code) {
        code = text(code, MAX_CLIP_CODE + 1);
        if (!code.startsWith("ClipsBrin") || code.length > MAX_CLIP_CODE) return { error: "bad" };
        const hash = await sha256Hex(code);
        const existing = this.sql.exec("SELECT id FROM shares WHERE hash = ?", hash).toArray()[0];
        if (existing) return { id: existing.id };
        const recent = this.sql.exec("SELECT COUNT(*) AS n FROM shares WHERE user_id = ? AND at > ?",
            userId, Date.now() - 3_600_000).one().n;
        if (recent >= SHARES_PER_HOUR) return { error: "busy" };
        let id;
        do id = randomId(10, SHARE_ALPHABET);
        while (this.sql.exec("SELECT 1 FROM shares WHERE id = ?", id).toArray().length);
        this.sql.exec("INSERT INTO shares (id, hash, user_id, at, code) VALUES (?, ?, ?, ?, ?)", id, hash, userId, Date.now(), code);
        return { id };
    }

    getShare(id) {
        if (!SHARE_ID.test(String(id))) return null;
        const row = this.sql.exec("SELECT code FROM shares WHERE id = ?", id).toArray()[0];
        return row ? { code: row.code } : null;
    }

    // One code an account: a new one ends the last.
    offerDevice(userId, id, data) {
        if (!DEVICE_ID.test(String(id)) || typeof data !== "string" || data.length > DEVICE_DATA_MAX || !BASE64.test(data)) return { error: "bad" };
        const now = Date.now();
        this.sql.exec("DELETE FROM device_links WHERE user_id = ? OR at < ?", userId, now - DEVICE_LINK_MS);
        if (this.sql.exec("SELECT 1 FROM device_links WHERE id = ?", id).toArray().length) return { error: "taken" };
        this.sql.exec("INSERT INTO device_links (id, user_id, data, state, device, at) VALUES (?, ?, ?, 0, NULL, ?)", id, userId, data, now);
        return { ms: DEVICE_LINK_MS };
    }

    takeDevice(id) {
        if (!DEVICE_ID.test(String(id))) return null;
        const row = this.sql.exec("SELECT data FROM device_links WHERE id = ? AND state = 0 AND at > ?", id, Date.now() - DEVICE_LINK_MS).toArray()[0];
        if (!row) return null;
        this.sql.exec("UPDATE device_links SET data = NULL, state = 1 WHERE id = ?", id);
        return { data: row.data };
    }

    // The other device says the profile is in use there. Only it and the sender know both the account and the id.
    deviceDone(userId, id, device) {
        this.sql.exec("UPDATE device_links SET state = 2, device = ? WHERE id = ? AND user_id = ? AND state = 1",
            DEVICE_NAME.test(String(device)) ? device : null, String(id), userId);
        return { ok: true };
    }

    deviceStatus(userId, id) {
        const row = this.sql.exec("SELECT state, device FROM device_links WHERE id = ? AND user_id = ? AND (state > 0 OR at > ?)",
            String(id), userId, Date.now() - DEVICE_LINK_MS).toArray()[0];
        return row ? { state: ["waiting", "read", "done"][row.state], device: row.device } : { state: "gone" };
    }

    listPresets(userId) {
        const own = Array(PRESET_SLOTS).fill(null), shared = Array(PRESET_SLOTS).fill(null);
        for (const r of this.sql.exec("SELECT kind, slot, name, author, data, at FROM presets WHERE user_id = ?", userId)) {
            const list = r.kind === 1 ? shared : own;
            if (r.slot < PRESET_SLOTS) list[r.slot] = { name: r.name, author: r.author, data: JSON.parse(r.data), at: r.at };
        }
        return { own, shared };
    }

    savePreset(userId, slot, name, data) {
        slot = presetSlot(slot);
        name = presetName(name);
        data = presetData(data);
        if (slot == null || !name || !data) return { error: "bad" };
        this.sql.exec(`INSERT INTO presets (user_id, kind, slot, name, author, data, at) VALUES (?, 0, ?, ?, NULL, ?, ?)
            ON CONFLICT(user_id, kind, slot) DO UPDATE SET name = excluded.name, data = excluded.data, at = excluded.at`,
            userId, slot, name, data, Date.now());
        return this.listPresets(userId);
    }

    renamePreset(userId, kind, slot, name) {
        slot = presetSlot(slot);
        name = presetName(name);
        if (slot == null || !name || (kind !== 0 && kind !== 1)) return { error: "bad" };
        this.sql.exec("UPDATE presets SET name = ? WHERE user_id = ? AND kind = ? AND slot = ?", name, userId, kind, slot);
        return this.listPresets(userId);
    }

    deletePreset(userId, kind, slot) {
        slot = presetSlot(slot);
        if (slot == null || (kind !== 0 && kind !== 1)) return { error: "bad" };
        this.sql.exec("DELETE FROM presets WHERE user_id = ? AND kind = ? AND slot = ?", userId, kind, slot);
        return this.listPresets(userId);
    }

    // Sharing the same preset again gives the same link. A shared-with-me preset keeps its author.
    async sharePreset(userId, kind, slot) {
        slot = presetSlot(slot);
        if (slot == null || (kind !== 0 && kind !== 1)) return { error: "bad" };
        const row = this.sql.exec("SELECT name, author, data FROM presets WHERE user_id = ? AND kind = ? AND slot = ?", userId, kind, slot).toArray()[0];
        if (!row) return null;
        const author = row.author || censor(this.nicknameOf(userId) || "A player");
        const hash = await sha256Hex(JSON.stringify([row.name, author, row.data]));
        const existing = this.sql.exec("SELECT id FROM preset_shares WHERE hash = ?", hash).toArray()[0];
        if (existing) return { code: existing.id };
        const recent = this.sql.exec("SELECT COUNT(*) AS n FROM preset_shares WHERE user_id = ? AND at > ?",
            userId, Date.now() - 3_600_000).one().n;
        if (recent >= PRESET_SHARES_PER_HOUR) return { error: "busy" };
        let id;
        do id = randomId(8, SHARE_ALPHABET);
        while (this.sql.exec("SELECT 1 FROM preset_shares WHERE id = ?", id).toArray().length);
        this.sql.exec("INSERT INTO preset_shares (id, hash, user_id, name, author, data, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            id, hash, userId, row.name, author, row.data, Date.now());
        return { code: id };
    }

    getPresetShare(code) {
        if (!PRESET_CODE.test(String(code))) return null;
        const row = this.sql.exec("SELECT name, author, data FROM preset_shares WHERE id = ?", code).toArray()[0];
        return row ? { name: row.name, author: row.author, data: JSON.parse(row.data) } : null;
    }

    acceptPreset(userId, code, slot) {
        slot = presetSlot(slot);
        if (slot == null || !PRESET_CODE.test(String(code))) return { error: "bad" };
        const row = this.sql.exec("SELECT name, author, data FROM preset_shares WHERE id = ?", code).toArray()[0];
        if (!row) return null;
        this.sql.exec(`INSERT INTO presets (user_id, kind, slot, name, author, data, at) VALUES (?, 1, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, kind, slot) DO UPDATE SET name = excluded.name, author = excluded.author, data = excluded.data, at = excluded.at`,
            userId, slot, row.name, row.author, row.data, Date.now());
        return this.listPresets(userId);
    }
}

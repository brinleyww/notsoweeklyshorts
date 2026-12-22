// TrackHub: shared track packs (?tracks= and /t/ links), clubs and their campaigns, and the
// tracks players send to the Mapping Council. One Durable Object ("global"). An account is the
// game's userId, the SHA-256 of its private token, worked out by the Worker; no token reaches here.
// Every method answers either its result or { status, error } with a sentence for the player.

import { DurableObject } from "cloudflare:workers";
import { moderate } from "./chatfilter.js";

export const PACK_ID = /^[0-9A-Za-z]{10}$/;
export const HUB_ID = /^[0-9A-Za-z]{12}$/;
const CLUB_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const HEX64 = /^[0-9a-f]{64}$/;
const MEMBER_REF = /^[0-9a-f]{12,64}$/;
const PACK_TEXT = /^NSWSPack1[A-Za-z0-9_-]+=*$/;
const TAG = /^[A-Za-z0-9]{1,5}$/;
const MODES = new Set(["normal", "rocket", "royale"]);
// shortlist: the council likes it but hasn't given it a week. changes: the player was asked for a new version.
const STATUSES = new Set(["new", "shortlist", "changes", "planned", "rejected"]);
const VERDICTS = new Set(["yes", "maybe", "no"]);
const SCORES = ["flow", "scenery", "fun", "fresh"];
const ROLE_ORDER = "CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END";

// Characters; pack codes and track codes are ASCII, so also bytes.
const MAX_PACK = 4_000_000;
const PACK_TRACKS = 50;
const PACKS_PER_DAY = 30;
// SQLite in a Durable Object refuses any value over 2 MB, so long texts are split across rows.
const CHUNK = 900_000;
const MAX_NICK = 24;
const MAX_CLUB_NAME = 32;
const MAX_DESCRIPTION = 300;
const MAX_TRACK_NAME = 64;
const MAX_AUTHOR = 32;
const MAX_ENV = 32;
const MAX_CAMPAIGN_NAME = 40;
const OWNED_MAX = 3;
const JOINED_MAX = 20;
const CAMPAIGNS_MAX = 20;
const CAMPAIGN_TRACKS = 25;
const MAX_CAMPAIGN_CODE = 1_000_000;
const MAX_CAMPAIGN_TOTAL = 4_000_000;
const MEMBERS_LIST = 500;
// Clubs in the Discover list, and the characters of track names and authors kept per club for search.
const DISCOVER_MAX = 1000;
const DISCOVER_WORDS = 600;
const CLUBS_PER_DAY = 5;
const WEARS_PER_DAY = 60;
const JOINS_PER_DAY = 60;
const CLUB_EDITS_PER_DAY = 200;
const MAX_SUBMISSION = 2_000_000;
const MAX_NOTE = 500;
const SUBMITS_PER_DAY = 3;
const SUBMITS_WAITING = 10;
const MY_SUBMISSIONS = 50;
const SUB_THREAD = 60;
const SUB_REPLIES_IN_A_ROW = 3;
const SUB_REPLIES_PER_DAY = 20;
const ADMIN_LIST = 1000;
const SUB_UPDATES_PER_DAY = 5;
const COUNCIL_NOTES = 200;
const COUNCIL_NOTES_PER_DAY = 300;
// A claim nobody renewed stops counting, so a forgotten one never blocks a track.
const CLAIM_MS = 3 * 86_400_000;
const MAX_SLOT = 99;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
// Storage is counted in bytes too: what one address may store a day (links, campaigns, submissions),
// what all of a club's campaigns may hold, and how long a link nobody opens is kept.
const BYTES_PER_DAY = 30_000_000;
const CLUB_BYTES_MAX = 8_000_000;
const PACK_IDLE_MS = 180 * DAY_MS;
const LIB_ID = /^[A-Za-z0-9_-]{6,24}$/;
const LIB_TRACKS = 500;
const LIB_BYTES = 30_000_000;
// As big as a track a pack can carry, so a track that came in a pack can still be kept on the account.
const LIB_CODE_MAX = 4_000_000;
const LIB_BATCH = 20;
// Characters of codes in one library/codes reply; the client asks again for the ones left out.
const LIB_CODES_REPLY = 8_000_000;
// Room for a track's own picture (mod/nsws_tracks.js keeps it under 20 KB).
const LIB_META_MAX = 26_000;

// Better Editor boards (Kodub can't check their blocks). Run ids sit above Kodub's, so the game's recordings
// request can tell the two apart (main.bundle.js getRecordings).
const BE_RUN_BASE = 8_000_000_000_000_000;
// The game's Recording.maxFrames; one entry over it makes the game throw away the whole board page.
const BE_MAX_FRAMES = 5_999_999;
const BE_MAX_RECORDING = 1_000_000;
const BE_RUNS_PER_DAY = 300;
const MAX_BOARD_PAGE = 100;
const FAVS_PER_DAY = 300;
const PLAYS_PER_DAY = 1000;
// Clip tracks: the code of a custom track a clip was driven on, so anyone can watch the clip without having the track.
// This hub can't read track codes, so it keeps a few candidates per track and the page checks the id of what it gets.
const CLIP_TRACK_CANDIDATES = 3;
const CLIP_TRACK_MAX = LIB_CODE_MAX;
const CLIP_TRACKS_PER_DAY = 200;

// Public assets: groups of blocks (a tree, a house) players publish from the Better Editor and anyone can place.
export const ASSET_ID = /^[0-9A-Za-z]{9}$/;
export const ASSET_PUBLISH_GAP_MS = 30 * 60_000;
const ASSET_PARTS_MAX = 5000;
const ASSET_SPAN = 1024;
const ASSET_NAME_MAX = 40;
const ASSET_DESC_MAX = 300;
const ASSET_TAGS = 8;
const ASSET_TAG_MAX = 20;
const ASSET_KW_MAX = 400;
// A data: URL; the page makes 256 x 256 JPEGs of about 15 KB.
export const ASSET_THUMB_MAX = 90_000;
// A shared network (a school) may hold many players; each still waits 30 minutes between assets.
const ASSETS_PER_IP_DAY = 30;
const ASSET_LIKES_PER_DAY = 300;
const ASSET_USES_PER_DAY = 600;
const ASSET_EDITS_PER_DAY = 60;
const ASSET_LIST_MAX = 5000;

const fail = (status, error) => ({ status, error });

function randomString(length, alphabet) {
    const limit = 256 - (256 % alphabet.length);
    let out = "";
    while (out.length < length) {
        for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
            if (b < limit && out.length < length) out += alphabet[b % alphabet.length];
        }
    }
    return out;
}

async function sha256Hex(value) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const nick = (value) => moderate(value, MAX_NICK) || "Player";
const modeOf = (value) => (MODES.has(value) ? value : "normal");
const trackIdOf = (value) => (typeof value === "string" && HEX64.test(value) ? value : null);

// moderate() folds line breaks into spaces, so a description is cleaned a line at a time.
function cleanLines(value, max) {
    if (typeof value !== "string") return "";
    const lines = value.slice(0, max * 2).split(/\r?\n/).slice(0, 8).map((line) => moderate(line, max));
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

function cleanTag(value) {
    if (value == null || value === "") return { tag: "" };
    if (typeof value !== "string" || !TAG.test(value.trim())) return fail(400, "A club tag is 1 to 5 letters or digits.");
    const tag = value.trim();
    return moderate(tag, 5) === tag ? { tag } : fail(400, "That club tag isn't allowed.");
}

export class TrackHub extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        this.sql.exec(`CREATE TABLE IF NOT EXISTS packs (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
            count INTEGER NOT NULL, names TEXT NOT NULL, created INTEGER NOT NULL, size INTEGER NOT NULL, opened INTEGER)`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS blobs (kind TEXT NOT NULL, ref TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL,
            PRIMARY KEY (kind, ref, seq))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS clubs (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, tag TEXT NOT NULL,
            description TEXT NOT NULL, owner_id TEXT NOT NULL, owner_name TEXT NOT NULL, created INTEGER NOT NULL,
            member_count INTEGER NOT NULL, campaign_count INTEGER NOT NULL)`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS members (club_id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
            joined INTEGER NOT NULL, PRIMARY KEY (club_id, user_id))`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS members_user ON members(user_id)");
        // listed: the owner shows the club in Discover, where anyone can see its code and join.
        try {
            this.sql.exec("SELECT listed FROM clubs LIMIT 0");
        } catch {
            this.sql.exec("ALTER TABLE clubs ADD COLUMN listed INTEGER NOT NULL DEFAULT 0");
        }
        this.sql.exec("CREATE INDEX IF NOT EXISTS clubs_listed ON clubs(listed, member_count)");
        // The one club whose tag each player shows before their name and on their car.
        this.sql.exec("CREATE TABLE IF NOT EXISTS worn_tags (user_id TEXT PRIMARY KEY, club_id TEXT NOT NULL, at INTEGER NOT NULL)");
        // summary: the tracks' [{name, author, mode, trackId}] as JSON, so a club page never reads the codes.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, name TEXT NOT NULL,
            created INTEGER NOT NULL, updated INTEGER NOT NULL, summary TEXT NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS campaigns_club ON campaigns(club_id, created)");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS campaign_tracks (campaign_id TEXT NOT NULL, pos INTEGER NOT NULL, code TEXT NOT NULL,
            mode TEXT NOT NULL, name TEXT NOT NULL, author TEXT NOT NULL, track_id TEXT, PRIMARY KEY (campaign_id, pos))`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, nickname TEXT NOT NULL,
            name TEXT NOT NULL, author TEXT NOT NULL, track_id TEXT, env TEXT NOT NULL, mode TEXT NOT NULL, note TEXT NOT NULL,
            created INTEGER NOT NULL, status TEXT NOT NULL, week INTEGER, owner_note TEXT NOT NULL, size INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS subs_user ON submissions(user_id, status)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS subs_status ON submissions(status, created)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS subs_created ON submissions(created)");
        // slot: the map number a planned track gets in its week (week 12, map 5).
        try {
            this.sql.exec("SELECT slot FROM submissions LIMIT 0");
        } catch {
            this.sql.exec("ALTER TABLE submissions ADD COLUMN slot INTEGER");
        }
        // Messages between the Mapping Council and a submission's player (who "owner" is the council). seen: the other side has read it.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS sub_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, sub_id TEXT NOT NULL, user_id TEXT NOT NULL,
            who TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS sub_msgs_sub ON sub_msgs(sub_id, id)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS sub_msgs_unseen ON sub_msgs(user_id, who, seen)");
        // claim_*: the council member testing the track right now. rev: 2 and up once the player has sent a new version.
        for (const [col, type] of [["claim_id", "TEXT"], ["claim_name", "TEXT"], ["claim_at", "INTEGER"], ["rev", "INTEGER NOT NULL DEFAULT 1"], ["updated", "INTEGER"]]) {
            try {
                this.sql.exec(`SELECT ${col} FROM submissions LIMIT 0`);
            } catch {
                this.sql.exec(`ALTER TABLE submissions ADD COLUMN ${col} ${type}`);
            }
        }
        // by_name: the council member who wrote it; players only ever see "Mapping Council".
        try {
            this.sql.exec("SELECT by_name FROM sub_msgs LIMIT 0");
        } catch {
            this.sql.exec("ALTER TABLE sub_msgs ADD COLUMN by_name TEXT");
        }
        // One review per council member and submission. rev: the version it was written for.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS sub_reviews (sub_id TEXT NOT NULL, user_id TEXT NOT NULL, nickname TEXT NOT NULL, verdict TEXT NOT NULL,
            scores TEXT NOT NULL, note TEXT NOT NULL, driven INTEGER NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (sub_id, user_id))`);
        // The council's own talk about a submission (kind "note") and what was done to it (kind "log"). Players never see it.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS sub_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, sub_id TEXT NOT NULL, user_id TEXT NOT NULL,
            nickname TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS sub_notes_sub ON sub_notes(sub_id, id)");
        // The last sub_notes id each member has seen on a submission.
        this.sql.exec("CREATE TABLE IF NOT EXISTS sub_reads (user_id TEXT NOT NULL, sub_id TEXT NOT NULL, last INTEGER NOT NULL, PRIMARY KEY (user_id, sub_id))");
        // Goes up with every change to a submission, so an open board asks for the list again only when it moved.
        this.sql.exec("CREATE TABLE IF NOT EXISTS sub_stamp (id INTEGER PRIMARY KEY CHECK (id = 0), n INTEGER NOT NULL)");
        // Daily counters for the rate limits, keyed like "pack:ip:<hash>". Day = UTC days since 1970.
        this.sql.exec("CREATE TABLE IF NOT EXISTS limits (day INTEGER NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, key))");
        // Each account's My Tracks; the code is in blobs (kind "l", ref "<user_id>:<id>").
        this.sql.exec(`CREATE TABLE IF NOT EXISTS library (user_id TEXT NOT NULL, id TEXT NOT NULL, meta TEXT NOT NULL, size INTEGER NOT NULL,
            updated INTEGER NOT NULL, PRIMARY KEY (user_id, id))`);
        // One best run per player on each Better Editor track and physics version (Better Editor's physics.json): a physics
        // change starts a new board, and the older ones stay readable.
        const beRuns = (name) => `CREATE TABLE IF NOT EXISTS ${name} (id INTEGER PRIMARY KEY AUTOINCREMENT, track_id TEXT NOT NULL, user_id TEXT NOT NULL,
            nickname TEXT NOT NULL, country TEXT, car_style TEXT NOT NULL, frames INTEGER NOT NULL, created INTEGER NOT NULL,
            recording TEXT NOT NULL, physics INTEGER NOT NULL DEFAULT 1, UNIQUE (track_id, user_id, physics))`;
        this.sql.exec(beRuns("be_runs"));
        this.sql.exec("CREATE TABLE IF NOT EXISTS be_counts (track_id TEXT NOT NULL, physics INTEGER NOT NULL, runs INTEGER NOT NULL, PRIMARY KEY (track_id, physics))");
        try {
            this.sql.exec("SELECT physics FROM be_runs LIMIT 0");
        } catch {
            ctx.storage.transactionSync(() => {
                this.sql.exec(beRuns("be_runs_v2"));
                this.sql.exec(`INSERT INTO be_runs_v2 (id, track_id, user_id, nickname, country, car_style, frames, created, recording, physics)
                    SELECT id, track_id, user_id, nickname, country, car_style, frames, created, recording, 1 FROM be_runs`);
                this.sql.exec("DROP TABLE be_runs");
                this.sql.exec("ALTER TABLE be_runs_v2 RENAME TO be_runs");
                this.sql.exec("INSERT OR REPLACE INTO be_counts (track_id, physics, runs) SELECT track_id, 1, COUNT(*) FROM be_runs GROUP BY track_id");
            });
        }
        this.sql.exec("CREATE INDEX IF NOT EXISTS be_runs_physics ON be_runs(track_id, physics, frames, created)");
        // Who played and who favourited each custom track; track_stats keeps the counts so reading them is one row.
        this.sql.exec("CREATE TABLE IF NOT EXISTS track_players (track_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (track_id, user_id))");
        this.sql.exec("CREATE TABLE IF NOT EXISTS track_favs (track_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (track_id, user_id))");
        this.sql.exec("CREATE TABLE IF NOT EXISTS track_stats (track_id TEXT PRIMARY KEY, players INTEGER NOT NULL, favs INTEGER NOT NULL, runs INTEGER NOT NULL)");
        // Clip tracks; each code is in blobs (kind "c", ref "<track_id>:<hash>"). clip_track_users says which candidate each
        // account sent, so a code many players had beats one a single account made up.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS clip_tracks (track_id TEXT NOT NULL, hash TEXT NOT NULL, mode TEXT NOT NULL, size INTEGER NOT NULL,
            created INTEGER NOT NULL, used INTEGER NOT NULL, uploaders INTEGER NOT NULL, PRIMARY KEY (track_id, hash))`);
        this.sql.exec("CREATE TABLE IF NOT EXISTS clip_track_users (track_id TEXT NOT NULL, user_id TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (track_id, user_id))");
        // Public assets. The blocks are in blobs (kind "a"), the picture too (kind "ai", a data: URL); thumb counts picture
        // changes, so its address changes with it. kw: words from the blocks' names, for search. dims: "x,y,z" in tiles.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, author TEXT NOT NULL, name TEXT NOT NULL,
            description TEXT NOT NULL, tags TEXT NOT NULL, kw TEXT NOT NULL, parts INTEGER NOT NULL, dims TEXT NOT NULL, hash TEXT NOT NULL,
            created INTEGER NOT NULL, updated INTEGER NOT NULL, uses INTEGER NOT NULL, likes INTEGER NOT NULL, thumb INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS assets_user ON assets(user_id, created)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS assets_hash ON assets(hash)");
        this.sql.exec("CREATE TABLE IF NOT EXISTS asset_likes (asset_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (asset_id, user_id))");
        this.sql.exec("CREATE INDEX IF NOT EXISTS asset_likes_user ON asset_likes(user_id)");
        this.sql.exec("CREATE TABLE IF NOT EXISTS asset_uses (asset_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (asset_id, user_id))");
        this.sql.exec("CREATE INDEX IF NOT EXISTS asset_uses_user ON asset_uses(user_id)");
        // When each account last published, so deleting an asset doesn't skip the wait.
        this.sql.exec("CREATE TABLE IF NOT EXISTS asset_published (user_id TEXT PRIMARY KEY, at INTEGER NOT NULL)");
        this.prunedDay = -1;
    }

    first(query, ...args) {
        return this.sql.exec(query, ...args).toArray()[0] ?? null;
    }

    // ---- rate limits ----

    overLimit(keys, max) {
        const day = Math.floor(Date.now() / DAY_MS);
        return keys.some((key) => (this.first("SELECT n FROM limits WHERE day = ? AND key = ?", day, key)?.n ?? 0) >= max);
    }

    countHit(keys, by = 1) {
        const day = Math.floor(Date.now() / DAY_MS);
        if (this.prunedDay !== day) {
            this.sql.exec("DELETE FROM limits WHERE day < ?", day);
            this.pruneIdlePacks();
            this.prunedDay = day;
        }
        for (const key of keys) this.sql.exec("INSERT INTO limits (day, key, n) VALUES (?, ?, ?) ON CONFLICT (day, key) DO UPDATE SET n = n + ?", day, key, by, by);
    }

    overBytes(ipKey, size) {
        const day = Math.floor(Date.now() / DAY_MS);
        return (this.first("SELECT n FROM limits WHERE day = ? AND key = ?", day, "bytes:ip:" + ipKey)?.n ?? 0) + size > BYTES_PER_DAY;
    }

    pruneIdlePacks() {
        const ids = this.sql.exec("SELECT id FROM packs WHERE COALESCE(opened, created) < ? LIMIT 500", Date.now() - PACK_IDLE_MS).toArray();
        for (const { id } of ids) {
            this.dropBlob("p", id);
            this.sql.exec("DELETE FROM packs WHERE id = ?", id);
        }
    }

    // ---- long texts ----

    putBlob(kind, ref, text) {
        for (let at = 0, seq = 0; at < text.length; at += CHUNK, seq++) {
            this.sql.exec("INSERT INTO blobs (kind, ref, seq, data) VALUES (?, ?, ?, ?)", kind, ref, seq, text.slice(at, at + CHUNK));
        }
    }

    getBlob(kind, ref) {
        return this.sql.exec("SELECT data FROM blobs WHERE kind = ? AND ref = ? ORDER BY seq", kind, ref).toArray().map((r) => r.data).join("");
    }

    dropBlob(kind, ref) {
        this.sql.exec("DELETE FROM blobs WHERE kind = ? AND ref = ?", kind, ref);
    }

    freshId(table, column, length, alphabet) {
        for (;;) {
            const id = randomString(length, alphabet);
            if (!this.first(`SELECT 1 AS x FROM ${table} WHERE ${column} = ?`, id)) return id;
        }
    }

    // ---- packs ----

    async putPack({ pack, name, count, names, ipKey, userId }) {
        if (typeof pack !== "string" || !pack.startsWith("NSWSPack1")) return fail(400, "That isn't an NSWS track pack.");
        if (pack.length > MAX_PACK) return fail(413, "Those tracks are too big to share as one link (4 MB at most).");
        if (!PACK_TEXT.test(pack)) return fail(400, "That isn't an NSWS track pack.");
        const hash = await sha256Hex(pack);
        const known = this.first("SELECT id FROM packs WHERE hash = ?", hash);
        if (known) return { id: known.id };
        const keys = ["pack:ip:" + ipKey];
        if (userId) keys.push("pack:u:" + userId);
        if (this.overLimit(keys, PACKS_PER_DAY) || this.overBytes(ipKey, pack.length)) return fail(429, "You've made a lot of track links today. Try again tomorrow, or share a pack code instead.");
        const tracks = Math.max(1, Math.min(PACK_TRACKS, Math.floor(Number(count)) || 1));
        const shown = (Array.isArray(names) ? names : []).slice(0, 5).map((n) => moderate(n, MAX_TRACK_NAME)).filter(Boolean);
        const id = this.freshId("packs", "id", 10, ID_ALPHABET);
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("INSERT INTO packs (id, hash, name, count, names, created, size) VALUES (?, ?, ?, ?, ?, ?, ?)",
                id, hash, moderate(name, MAX_TRACK_NAME), tracks, JSON.stringify(shown), Date.now(), pack.length);
            this.putBlob("p", id, pack);
            this.countHit(keys);
            this.countHit(["bytes:ip:" + ipKey], pack.length);
        });
        return { id };
    }

    packInfo(id) {
        if (!PACK_ID.test(id ?? "")) return null;
        const row = this.first("SELECT id, name, count, names, created FROM packs WHERE id = ?", id);
        return row ? { id: row.id, name: row.name, count: row.count, names: JSON.parse(row.names), created: row.created } : null;
    }

    getPack(id) {
        const info = this.packInfo(id);
        if (!info) return null;
        const now = Date.now();
        // At most one write a day per link keeps it from expiring.
        this.sql.exec("UPDATE packs SET opened = ? WHERE id = ? AND COALESCE(opened, created) < ?", now, info.id, now - DAY_MS);
        return { id: info.id, pack: this.getBlob("p", info.id), name: info.name, count: info.count, created: info.created };
    }

    // ---- clubs ----

    member(clubId, userId) {
        return this.first("SELECT user_id, name, role, joined FROM members WHERE club_id = ? AND user_id = ?", clubId, userId);
    }

    memberships(userId) {
        return this.first("SELECT COUNT(*) AS joined, COALESCE(SUM(role = 'owner'), 0) AS owned FROM members WHERE user_id = ?", userId);
    }

    clubView(club, role) {
        const campaigns = this.sql.exec("SELECT id, name, created, updated, summary FROM campaigns WHERE club_id = ? ORDER BY created LIMIT ?",
            club.id, CAMPAIGNS_MAX).toArray().map((c) => ({ id: c.id, name: c.name, created: c.created, updated: c.updated, tracks: JSON.parse(c.summary) }));
        const view = {
            id: club.id, code: club.code, name: club.name, tag: club.tag, description: club.description,
            ownerId: club.owner_id.slice(0, 12), ownerName: club.owner_name, created: club.created,
            memberCount: club.member_count, campaignCount: club.campaign_count, listed: !!club.listed, campaigns,
        };
        if (role !== undefined) view.role = role;
        return view;
    }

    clubById(clubId) {
        return HUB_ID.test(clubId ?? "") ? this.first("SELECT * FROM clubs WHERE id = ?", clubId) : null;
    }

    // A club and the caller's place in it, or a failure when the caller's role isn't one of `roles`.
    clubFor(userId, clubId, roles, refusal) {
        const club = this.clubById(clubId);
        if (!club) return { error: fail(404, "That club doesn't exist any more.") };
        const me = this.member(club.id, userId);
        if (!me) return { error: fail(403, "You aren't in that club.") };
        if (roles && !roles.includes(me.role)) return { error: fail(403, refusal) };
        return { club, me };
    }

    // By invite code, or by club id for members only (a new code locks out everyone else).
    getClub(ref, userId) {
        const text = String(ref ?? "").trim();
        const club = HUB_ID.test(text) ? this.clubById(text) : CLUB_CODE.test(text.toUpperCase()) ? this.first("SELECT * FROM clubs WHERE code = ?", text.toUpperCase()) : null;
        if (!club) return null;
        if (HUB_ID.test(text) && !(userId && this.member(club.id, userId))) return null;
        return this.clubView(club, userId ? (this.member(club.id, userId)?.role ?? null) : undefined);
    }

    createClub({ userId, ipKey, nickname, name, tag, description, listed }) {
        const clubName = moderate(name, MAX_CLUB_NAME);
        if (!clubName) return fail(400, "Give the club a name.");
        const cleanedTag = cleanTag(tag);
        if (cleanedTag.error) return cleanedTag;
        const { joined, owned } = this.memberships(userId);
        if (owned >= OWNED_MAX) return fail(409, `You already own ${OWNED_MAX} clubs. Delete one or hand it to someone else first.`);
        if (joined >= JOINED_MAX) return fail(409, `You're in ${JOINED_MAX} clubs already. Leave one first.`);
        const keys = ["club:ip:" + ipKey, "club:u:" + userId];
        if (this.overLimit(keys, CLUBS_PER_DAY)) return fail(429, "You've made a lot of clubs today. Try again tomorrow.");
        const now = Date.now();
        const owner = nick(nickname);
        const club = {
            id: this.freshId("clubs", "id", 12, ID_ALPHABET), code: this.freshId("clubs", "code", 6, CODE_ALPHABET),
            name: clubName, tag: cleanedTag.tag, description: cleanLines(description, MAX_DESCRIPTION),
            owner_id: userId, owner_name: owner, created: now, member_count: 1, campaign_count: 0, listed: listed === true ? 1 : 0,
        };
        this.ctx.storage.transactionSync(() => {
            this.sql.exec(`INSERT INTO clubs (id, code, name, tag, description, owner_id, owner_name, created, member_count, campaign_count, listed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`, club.id, club.code, club.name, club.tag, club.description, userId, owner, now, club.listed);
            this.sql.exec("INSERT INTO members (club_id, user_id, name, role, joined) VALUES (?, ?, ?, 'owner', ?)", club.id, userId, owner, now);
            this.countHit(keys);
        });
        return { club: this.clubView(club, "owner") };
    }

    joinClub({ userId, ipKey, nickname, code }) {
        const keys = ["join:ip:" + ipKey];
        if (this.overLimit(keys, JOINS_PER_DAY)) return fail(429, "Too many join attempts today. Try again tomorrow.");
        this.countHit(keys);
        const text = String(code ?? "").trim().toUpperCase().replace(/[\s-]/g, "");
        const club = CLUB_CODE.test(text) ? this.first("SELECT * FROM clubs WHERE code = ?", text) : null;
        if (!club) return fail(404, "No club has that code. Check it, or ask for a new invite.");
        const me = this.member(club.id, userId);
        if (me) return { club: this.clubView(club, me.role) };
        if (this.memberships(userId).joined >= JOINED_MAX) return fail(409, `You're in ${JOINED_MAX} clubs already. Leave one to join another.`);
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("INSERT INTO members (club_id, user_id, name, role, joined) VALUES (?, ?, ?, 'member', ?)", club.id, userId, nick(nickname), Date.now());
            this.sql.exec("UPDATE clubs SET member_count = member_count + 1 WHERE id = ?", club.id);
        });
        club.member_count++;
        return { club: this.clubView(club, "member") };
    }

    leaveClub({ userId, clubId }) {
        const { club, me, error } = this.clubFor(userId, clubId);
        if (error) return error;
        if (me.role === "owner") return fail(409, "The owner can't leave. Hand the club to another member or delete it.");
        let tagsChanged = false;
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("DELETE FROM members WHERE club_id = ? AND user_id = ?", club.id, userId);
            this.sql.exec("UPDATE clubs SET member_count = MAX(0, member_count - 1) WHERE id = ?", club.id);
            tagsChanged = this.sql.exec("DELETE FROM worn_tags WHERE user_id = ? AND club_id = ?", userId, club.id).rowsWritten > 0;
        });
        return { ok: true, tagsChanged };
    }

    wornClub(userId) {
        return this.first(`SELECT w.club_id, c.tag FROM worn_tags w JOIN clubs c ON c.id = w.club_id
            JOIN members m ON m.club_id = w.club_id AND m.user_id = w.user_id WHERE w.user_id = ?`, userId);
    }

    myClubs({ userId }) {
        const clubs = this.sql.exec(`SELECT c.id, c.code, c.name, c.tag, m.role, c.member_count, c.campaign_count FROM members m
            JOIN clubs c ON c.id = m.club_id WHERE m.user_id = ? ORDER BY m.joined LIMIT ?`, userId, JOINED_MAX + OWNED_MAX).toArray();
        const worn = this.wornClub(userId);
        return {
            clubs: clubs.map((c) => ({ id: c.id, code: c.code, name: c.name, tag: c.tag, role: c.role, memberCount: c.member_count, campaignCount: c.campaign_count })),
            wearing: worn?.tag ? worn.club_id : null
        };
    }

    // clubId null takes the tag off.
    wearTag({ userId, clubId }) {
        const keys = ["wear:u:" + userId];
        if (this.overLimit(keys, WEARS_PER_DAY)) return fail(429, "You've changed your club tag a lot today. Try again tomorrow.");
        this.countHit(keys);
        if (clubId == null) {
            const tagsChanged = this.sql.exec("DELETE FROM worn_tags WHERE user_id = ?", userId).rowsWritten > 0;
            return { wearing: null, tag: null, tagsChanged };
        }
        const { club, error } = this.clubFor(userId, clubId);
        if (error) return error;
        if (!club.tag) return fail(409, "This club has no tag yet. Its owner can add one in Settings.");
        const tagsChanged = this.wornClub(userId)?.tag !== club.tag;
        this.sql.exec("INSERT OR REPLACE INTO worn_tags (user_id, club_id, at) VALUES (?, ?, ?)", userId, club.id, Date.now());
        return { wearing: club.id, tag: club.tag, tagsChanged };
    }

    // Every worn tag with the full account id, for the Worker to put current names on; never sent to a page as is.
    wornTags() {
        return this.sql.exec(`SELECT w.user_id, c.tag FROM worn_tags w JOIN clubs c ON c.id = w.club_id
            JOIN members m ON m.club_id = w.club_id AND m.user_id = w.user_id WHERE c.tag != '' LIMIT 20000`).toArray()
            .map((r) => [r.user_id, r.tag]);
    }

    members({ userId, clubId }) {
        const { club, error } = this.clubFor(userId, clubId);
        if (error) return error;
        const rows = this.sql.exec(`SELECT user_id, name, role, joined FROM members WHERE club_id = ? ORDER BY ${ROLE_ORDER}, joined LIMIT ?`,
            club.id, MEMBERS_LIST).toArray();
        return { members: rows.map((m) => ({ userId: m.user_id.slice(0, 12), name: m.name, role: m.role, joined: m.joined })) };
    }

    // Every listed club, the same for everyone (the Worker caches it). ownerUser is for the Worker's ban check only.
    discoverClubs() {
        const rows = this.sql.exec(`SELECT id, code, name, tag, description, owner_id, owner_name, created, member_count, campaign_count
            FROM clubs WHERE listed = 1 ORDER BY member_count DESC LIMIT ?`, DISCOVER_MAX).toArray();
        const byId = new Map();
        for (const c of rows) {
            byId.set(c.id, {
                id: c.id, code: c.code, name: c.name, tag: c.tag, description: c.description, ownerName: c.owner_name,
                ownerUser: c.owner_id, created: c.created, active: c.created, memberCount: c.member_count,
                campaignCount: c.campaign_count, campaigns: [], words: new Set(),
            });
        }
        if (byId.size) {
            const camps = this.sql.exec(`SELECT club_id, name, updated, summary FROM campaigns
                WHERE club_id IN (SELECT id FROM clubs WHERE listed = 1) ORDER BY created`).toArray();
            for (const camp of camps) {
                const club = byId.get(camp.club_id);
                if (!club) continue;
                club.campaigns.push(camp.name);
                club.active = Math.max(club.active, camp.updated);
                let tracks = [];
                try { tracks = JSON.parse(camp.summary); } catch {}
                for (const t of Array.isArray(tracks) ? tracks : []) {
                    if (t?.name) club.words.add(t.name);
                    if (t?.author) club.words.add(t.author);
                }
            }
        }
        const clubs = [...byId.values()].map(({ words, ...club }) => ({ ...club, words: [...words].join("\n").slice(0, DISCOVER_WORDS) }));
        return { clubs, at: Date.now() };
    }

    updateClub({ userId, clubId, name, tag, description, newCode, listed }) {
        const { club, error } = this.clubFor(userId, clubId, ["owner"], "Only the club's owner can change it.");
        if (error) return error;
        if (name !== undefined) {
            club.name = moderate(name, MAX_CLUB_NAME);
            if (!club.name) return fail(400, "Give the club a name.");
        }
        let tagsChanged = false;
        if (tag !== undefined) {
            const cleaned = cleanTag(tag);
            if (cleaned.error) return cleaned;
            tagsChanged = club.tag !== cleaned.tag && !!this.first("SELECT 1 FROM worn_tags WHERE club_id = ? LIMIT 1", club.id);
            club.tag = cleaned.tag;
        }
        if (description !== undefined) club.description = cleanLines(description, MAX_DESCRIPTION);
        if (newCode === true) club.code = this.freshId("clubs", "code", 6, CODE_ALPHABET);
        if (typeof listed === "boolean") club.listed = listed ? 1 : 0;
        this.sql.exec("UPDATE clubs SET name = ?, tag = ?, description = ?, code = ?, listed = ? WHERE id = ?",
            club.name, club.tag, club.description, club.code, club.listed ? 1 : 0, club.id);
        return { club: this.clubView(club, "owner"), tagsChanged };
    }

    setRole({ userId, clubId, member, role }) {
        const { club, error } = this.clubFor(userId, clubId, ["owner"], "Only the club's owner can change roles.");
        if (error) return error;
        if (!["admin", "member", "kick", "owner"].includes(role)) return fail(400, "Unknown role.");
        const ref = String(member ?? "").toLowerCase();
        if (!MEMBER_REF.test(ref)) return fail(400, "Pick a member first.");
        // Member ids are shown as the first 12 hex digits, so a prefix range finds the full one.
        const found = this.sql.exec("SELECT user_id, name, role FROM members WHERE club_id = ? AND user_id >= ? AND user_id < ? LIMIT 2",
            club.id, ref, ref + "g").toArray();
        if (found.length !== 1) return fail(404, "That player isn't in the club any more.");
        const target = found[0];
        if (target.user_id === userId) return fail(400, "You can't change your own role.");
        let tagsChanged = false;
        if (role === "kick") {
            this.ctx.storage.transactionSync(() => {
                this.sql.exec("DELETE FROM members WHERE club_id = ? AND user_id = ?", club.id, target.user_id);
                this.sql.exec("UPDATE clubs SET member_count = MAX(0, member_count - 1) WHERE id = ?", club.id);
                tagsChanged = this.sql.exec("DELETE FROM worn_tags WHERE user_id = ? AND club_id = ?", target.user_id, club.id).rowsWritten > 0;
            });
        } else if (role === "owner") {
            if (this.memberships(target.user_id).owned >= OWNED_MAX) return fail(409, `${target.name} already owns ${OWNED_MAX} clubs.`);
            this.ctx.storage.transactionSync(() => {
                this.sql.exec("UPDATE members SET role = 'owner' WHERE club_id = ? AND user_id = ?", club.id, target.user_id);
                this.sql.exec("UPDATE members SET role = 'admin' WHERE club_id = ? AND user_id = ?", club.id, userId);
                this.sql.exec("UPDATE clubs SET owner_id = ?, owner_name = ? WHERE id = ?", target.user_id, target.name, club.id);
            });
        } else {
            this.sql.exec("UPDATE members SET role = ? WHERE club_id = ? AND user_id = ?", role, club.id, target.user_id);
        }
        return { ok: true, tagsChanged };
    }

    deleteClub({ userId, clubId }) {
        const { club, error } = this.clubFor(userId, clubId, ["owner"], "Only the club's owner can delete it.");
        if (error) return error;
        let tagsChanged = false;
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("DELETE FROM campaign_tracks WHERE campaign_id IN (SELECT id FROM campaigns WHERE club_id = ?)", club.id);
            this.sql.exec("DELETE FROM campaigns WHERE club_id = ?", club.id);
            this.sql.exec("DELETE FROM members WHERE club_id = ?", club.id);
            tagsChanged = this.sql.exec("DELETE FROM worn_tags WHERE club_id = ?", club.id).rowsWritten > 0;
            this.sql.exec("DELETE FROM clubs WHERE id = ?", club.id);
        });
        return { ok: true, tagsChanged };
    }

    // ---- campaigns ----

    saveCampaign({ userId, ipKey, clubId, campaignId, name, tracks }) {
        const { club, error } = this.clubFor(userId, clubId, ["owner", "admin"], "Only the club's owner and admins can change campaigns.");
        if (error) return error;
        const title = moderate(name, MAX_CAMPAIGN_NAME);
        if (!title) return fail(400, "Give the campaign a name.");
        if (!Array.isArray(tracks)) return fail(400, "The campaign's track list is missing.");
        if (tracks.length > CAMPAIGN_TRACKS) return fail(400, `A campaign holds up to ${CAMPAIGN_TRACKS} tracks.`);
        let total = 0;
        const list = [];
        for (const t of tracks) {
            const code = typeof t?.code === "string" ? t.code.trim() : "";
            if (!code.startsWith("PolyTrack")) return fail(400, "One of the tracks isn't a PolyTrack code.");
            if (code.length > MAX_CAMPAIGN_CODE) return fail(413, "One of the tracks is too big for a campaign (1 MB at most).");
            total += code.length;
            if (total > MAX_CAMPAIGN_TOTAL) return fail(413, "These tracks are too big for one campaign (4 MB at most).");
            list.push({ code, mode: modeOf(t.mode), name: moderate(t.name, MAX_TRACK_NAME) || "Untitled", author: moderate(t.author, MAX_AUTHOR), trackId: trackIdOf(t.trackId) });
        }
        let campaign;
        if (campaignId != null) {
            campaign = HUB_ID.test(campaignId) ? this.first("SELECT id, created FROM campaigns WHERE id = ? AND club_id = ?", campaignId, club.id) : null;
            if (!campaign) return fail(404, "That campaign was deleted.");
        } else if (club.campaign_count >= CAMPAIGNS_MAX) {
            return fail(409, `A club holds up to ${CAMPAIGNS_MAX} campaigns.`);
        }
        const others = this.first(`SELECT COALESCE(SUM(LENGTH(code)), 0) AS n FROM campaign_tracks
            WHERE campaign_id IN (SELECT id FROM campaigns WHERE club_id = ? AND id != ?)`, club.id, campaign?.id ?? "").n;
        if (others + total > CLUB_BYTES_MAX) return fail(413, "This club's campaigns are full (8 MB of tracks at most). Delete a campaign or use smaller tracks.");
        const keys = ["camp:u:" + userId, "camp:ip:" + ipKey];
        if (this.overLimit(keys, CLUB_EDITS_PER_DAY) || this.overBytes(ipKey, total)) return fail(429, "You've saved a lot of campaigns today. Try again tomorrow.");
        const now = Date.now();
        const id = campaign?.id ?? this.freshId("campaigns", "id", 12, ID_ALPHABET);
        const created = campaign?.created ?? now;
        const summary = JSON.stringify(list.map(({ name: n, author, mode, trackId }) => ({ name: n, author, mode, trackId })));
        this.ctx.storage.transactionSync(() => {
            if (campaign) {
                this.sql.exec("DELETE FROM campaign_tracks WHERE campaign_id = ?", id);
                this.sql.exec("UPDATE campaigns SET name = ?, updated = ?, summary = ? WHERE id = ?", title, now, summary, id);
            } else {
                this.sql.exec("INSERT INTO campaigns (id, club_id, name, created, updated, summary) VALUES (?, ?, ?, ?, ?, ?)", id, club.id, title, now, now, summary);
                this.sql.exec("UPDATE clubs SET campaign_count = campaign_count + 1 WHERE id = ?", club.id);
            }
            list.forEach((t, pos) => this.sql.exec("INSERT INTO campaign_tracks (campaign_id, pos, code, mode, name, author, track_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                id, pos, t.code, t.mode, t.name, t.author, t.trackId));
            this.countHit(keys);
            this.countHit(["bytes:ip:" + ipKey], total);
        });
        return { campaign: { id, clubId: club.id, name: title, created, updated: now, tracks: list } };
    }

    deleteCampaign({ userId, clubId, campaignId }) {
        const { club, error } = this.clubFor(userId, clubId, ["owner", "admin"], "Only the club's owner and admins can delete campaigns.");
        if (error) return error;
        const campaign = HUB_ID.test(campaignId ?? "") ? this.first("SELECT id FROM campaigns WHERE id = ? AND club_id = ?", campaignId, club.id) : null;
        if (!campaign) return fail(404, "That campaign was already deleted.");
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("DELETE FROM campaign_tracks WHERE campaign_id = ?", campaign.id);
            this.sql.exec("DELETE FROM campaigns WHERE id = ?", campaign.id);
            this.sql.exec("UPDATE clubs SET campaign_count = MAX(0, campaign_count - 1) WHERE id = ?", club.id);
        });
        return { ok: true };
    }

    // Members, or anyone holding the club's current invite code.
    getCampaign({ userId, clubId, campaignId, code }) {
        if (!HUB_ID.test(clubId ?? "") || !HUB_ID.test(campaignId ?? "")) return null;
        const club = this.clubById(clubId);
        if (!club) return null;
        const byCode = typeof code === "string" && code.trim().toUpperCase() === club.code;
        if (!byCode && !(userId && this.member(club.id, userId))) return fail(403, "You aren't in that club. Ask for its new code.");
        const c = this.first("SELECT id, club_id, name, created, updated FROM campaigns WHERE id = ? AND club_id = ?", campaignId, clubId);
        if (!c) return null;
        const tracks = this.sql.exec("SELECT code, mode, name, author, track_id FROM campaign_tracks WHERE campaign_id = ? ORDER BY pos", c.id).toArray()
            .map((t) => ({ code: t.code, mode: t.mode, name: t.name, author: t.author, trackId: t.track_id }));
        return { campaign: { id: c.id, clubId: c.club_id, name: c.name, created: c.created, updated: c.updated, tracks } };
    }

    // ---- Mapping Council submissions ----

    subTouch() {
        this.sql.exec("INSERT INTO sub_stamp (id, n) VALUES (0, 1) ON CONFLICT (id) DO UPDATE SET n = n + 1");
    }

    submit({ userId, ipKey, nickname, code, mode, name, author, trackId, env, note }) {
        const text = typeof code === "string" ? code.trim() : "";
        // Submissions are NSWS Track codes (they keep the mode); plain PolyTrack codes still work.
        if (!text.startsWith("NSWSPack1") && !text.startsWith("PolyTrack")) return fail(400, "That isn't a track code.");
        if (text.length > MAX_SUBMISSION) return fail(413, "That track is too big to send (2 MB at most).");
        const waiting = this.first("SELECT COUNT(*) AS n FROM submissions WHERE user_id = ? AND status = 'new'", userId).n;
        if (waiting >= SUBMITS_WAITING) return fail(409, `You have ${SUBMITS_WAITING} tracks waiting for the Mapping Council already. Wait until some are looked at.`);
        const keys = ["sub:ip:" + ipKey, "sub:u:" + userId];
        if (this.overLimit(keys, SUBMITS_PER_DAY) || this.overBytes(ipKey, text.length)) return fail(429, `You can send ${SUBMITS_PER_DAY} tracks a day. Try again tomorrow.`);
        // One an hour: per account from its last submission, per address per clock hour.
        const now = Date.now(),
            hour = Math.floor(now / HOUR_MS),
            hourKey = "subh:ip:" + ipKey + ":" + hour,
            last = this.first("SELECT MAX(created) AS t FROM submissions WHERE user_id = ?", userId)?.t ?? 0,
            wait = Math.max(last + HOUR_MS - now, this.overLimit([hourKey], 1) ? (hour + 1) * HOUR_MS - now : 0);
        if (wait > 0) {
            const mins = Math.ceil(wait / 60_000);
            return fail(429, `You can submit one track an hour. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
        }
        const id = this.freshId("submissions", "id", 12, ID_ALPHABET);
        this.ctx.storage.transactionSync(() => {
            this.sql.exec(`INSERT INTO submissions (id, user_id, nickname, name, author, track_id, env, mode, note, created, status, week, owner_note, size)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', NULL, '', ?)`, id, userId, nick(nickname), moderate(name, MAX_TRACK_NAME) || "Untitled",
                moderate(author, MAX_AUTHOR), trackIdOf(trackId), moderate(env, MAX_ENV), modeOf(mode), cleanLines(note, MAX_NOTE), Date.now(), text.length);
            this.putBlob("s", id, text);
            this.countHit([...keys, hourKey]);
            this.countHit(["bytes:ip:" + ipKey], text.length);
            this.subTouch();
        });
        return { ok: true, id };
    }

    // A new version of a track that is still waiting, or that the council asked changes for. Reviews stay, marked with
    // the version they were written for.
    submissionUpdate({ userId, ipKey, id, code, mode, name, author, trackId, env, note }) {
        const row = HUB_ID.test(id ?? "") ? this.first("SELECT id, status, rev, nickname FROM submissions WHERE id = ? AND user_id = ?", id, userId) : null;
        if (!row) return fail(404, "That submission isn't there any more.");
        if (row.status !== "new" && row.status !== "changes") return fail(409, "That submission has been decided, so it can't be changed any more.");
        const text = typeof code === "string" ? code.trim() : "";
        if (!text.startsWith("NSWSPack1") && !text.startsWith("PolyTrack")) return fail(400, "That isn't a track code.");
        if (text.length > MAX_SUBMISSION) return fail(413, "That track is too big to send (2 MB at most).");
        if (text === this.getBlob("s", row.id)) return fail(409, "That's the same track the Mapping Council already has.");
        const keys = ["subupd:u:" + userId];
        if (this.overLimit(keys, SUB_UPDATES_PER_DAY) || this.overBytes(ipKey, text.length)) return fail(429, `You can send ${SUB_UPDATES_PER_DAY} new versions a day. Try again tomorrow.`);
        const rev = (row.rev || 1) + 1, now = Date.now(), why = cleanLines(note, MAX_NOTE);
        this.ctx.storage.transactionSync(() => {
            this.sql.exec(`UPDATE submissions SET name = ?, author = ?, track_id = ?, env = ?, mode = ?, size = ?, rev = ?, updated = ?, status = 'new',
                claim_id = NULL, claim_name = NULL, claim_at = NULL WHERE id = ?`, moderate(name, MAX_TRACK_NAME) || "Untitled", moderate(author, MAX_AUTHOR),
                trackIdOf(trackId), moderate(env, MAX_ENV), modeOf(mode), text.length, rev, now, row.id);
            this.dropBlob("s", row.id);
            this.putBlob("s", row.id, text);
            this.subLog(row.id, { userId, nickname: row.nickname }, "sent version " + rev + (why ? ": " + why : ""));
            this.countHit(keys);
            this.countHit(["bytes:ip:" + ipKey], text.length);
        });
        return { ok: true, id: row.id, rev };
    }

    // ---- track stats ----

    bumpStats(trackId, column, by) {
        this.sql.exec("INSERT INTO track_stats (track_id, players, favs, runs) VALUES (?, 0, 0, 0) ON CONFLICT (track_id) DO NOTHING", trackId);
        this.sql.exec(`UPDATE track_stats SET ${column} = MAX(0, ${column} + ?) WHERE track_id = ?`, by, trackId);
    }

    played({ userId, ipKey, trackId }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        const keys = ["play:ip:" + ipKey, "play:u:" + userId];
        if (this.overLimit(keys, PLAYS_PER_DAY)) return fail(429, "Too many tracks played today.");
        this.ctx.storage.transactionSync(() => {
            if (this.sql.exec("INSERT INTO track_players (track_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING", trackId, userId).rowsWritten > 0) {
                this.bumpStats(trackId, "players", 1);
                this.countHit(keys);
            }
        });
        return { ok: true };
    }

    favourite({ userId, ipKey, trackId, on }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        const keys = ["fav:ip:" + ipKey, "fav:u:" + userId];
        if (this.overLimit(keys, FAVS_PER_DAY)) return fail(429, "Too many favourites today. Try again tomorrow.");
        this.ctx.storage.transactionSync(() => {
            const changed = on
                ? this.sql.exec("INSERT INTO track_favs (track_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING", trackId, userId).rowsWritten
                : this.sql.exec("DELETE FROM track_favs WHERE track_id = ? AND user_id = ?", trackId, userId).rowsWritten;
            if (changed > 0) this.bumpStats(trackId, "favs", on ? 1 : -1);
            this.countHit(keys);
        });
        return this.trackStats({ userId, trackId });
    }

    trackStats({ userId, trackId }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        const s = this.first("SELECT players, favs FROM track_stats WHERE track_id = ?", trackId);
        const mine = userId ? !!this.first("SELECT 1 AS x FROM track_favs WHERE track_id = ? AND user_id = ?", trackId, userId) : false;
        return { players: s?.players ?? 0, favourites: s?.favs ?? 0, favourite: mine };
    }

    // ---- clip tracks ----

    async clipTrackPut({ userId, ipKey, trackId, code, mode }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        code = typeof code === "string" ? code.trim() : "";
        if (!code.startsWith("PolyTrack") || code.length > CLIP_TRACK_MAX) return fail(400, "That track can't be kept with its clips (4 MB at most).");
        const hash = (await sha256Hex(code)).slice(0, 32);
        const mine = this.first("SELECT hash FROM clip_track_users WHERE track_id = ? AND user_id = ?", trackId, userId);
        if (mine?.hash === hash && this.first("SELECT 1 AS x FROM clip_tracks WHERE track_id = ? AND hash = ?", trackId, hash)) return { ok: true };
        const keys = ["cliptrack:ip:" + ipKey, "cliptrack:u:" + userId];
        if (this.overLimit(keys, CLIP_TRACKS_PER_DAY)) return fail(429, "Too many clip tracks today. Try again tomorrow.");
        const known = this.first("SELECT 1 AS x FROM clip_tracks WHERE track_id = ? AND hash = ?", trackId, hash);
        let evict = null;
        if (!known) {
            const rows = this.sql.exec("SELECT hash, uploaders FROM clip_tracks WHERE track_id = ? ORDER BY uploaders ASC, used ASC", trackId).toArray();
            if (rows.length >= CLIP_TRACK_CANDIDATES) {
                // Only a code that a single account vouches for gives way; one others had too stays.
                if (rows[0].uploaders > 1) return { ok: true, kept: false };
                evict = rows[0].hash;
            }
            if (this.overBytes(ipKey, code.length)) return fail(429, "That's a lot of tracks for one day. Try again tomorrow.");
        }
        const now = Date.now();
        this.ctx.storage.transactionSync(() => {
            if (evict) {
                this.dropBlob("c", trackId + ":" + evict);
                this.sql.exec("DELETE FROM clip_tracks WHERE track_id = ? AND hash = ?", trackId, evict);
                this.sql.exec("DELETE FROM clip_track_users WHERE track_id = ? AND hash = ?", trackId, evict);
            }
            if (!known) {
                this.sql.exec("INSERT INTO clip_tracks (track_id, hash, mode, size, created, used, uploaders) VALUES (?, ?, ?, ?, ?, ?, 0)",
                    trackId, hash, modeOf(mode), code.length, now, now);
                this.putBlob("c", trackId + ":" + hash, code);
                this.countHit(["bytes:ip:" + ipKey], code.length);
            }
            if (mine && mine.hash !== evict) this.sql.exec("UPDATE clip_tracks SET uploaders = MAX(0, uploaders - 1) WHERE track_id = ? AND hash = ?", trackId, mine.hash);
            this.sql.exec("INSERT INTO clip_track_users (track_id, user_id, hash) VALUES (?, ?, ?) ON CONFLICT (track_id, user_id) DO UPDATE SET hash = excluded.hash",
                trackId, userId, hash);
            this.sql.exec("UPDATE clip_tracks SET uploaders = uploaders + 1 WHERE track_id = ? AND hash = ?", trackId, hash);
            this.countHit(keys);
        });
        return { ok: true, kept: true };
    }

    // The skip-th candidate, most vouched for first; the page asks for the next one when a code isn't the clip's track.
    clipTrackGet({ trackId, skip }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        const at = Math.max(0, Math.min(CLIP_TRACK_CANDIDATES, Math.floor(Number(skip)) || 0));
        const rows = this.sql.exec("SELECT hash, mode, used FROM clip_tracks WHERE track_id = ? ORDER BY uploaders DESC, created ASC", trackId).toArray();
        const row = rows[at];
        if (!row) return null;
        const now = Date.now();
        if (row.used < now - DAY_MS) this.sql.exec("UPDATE clip_tracks SET used = ? WHERE track_id = ? AND hash = ?", now, trackId, row.hash);
        return { code: this.getBlob("c", trackId + ":" + row.hash), mode: row.mode, more: rows.length > at + 1 };
    }

    // ---- Better Editor leaderboards (same shapes as Kodub's leaderboard, recordings and upload replies) ----

    bePosition(trackId, physics, run) {
        return 1 + this.first("SELECT COUNT(*) AS n FROM be_runs WHERE track_id = ? AND physics = ? AND (frames < ? OR (frames = ? AND created < ?))", trackId, physics, run.frames, run.frames, run.created).n;
    }

    // physics: the current version; view: an older one to read instead. older lists the older boards that have runs.
    beBoard({ trackId, skip, amount, userId, physics, view }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        skip = Math.max(0, Math.min(1_000_000, Math.floor(Number(skip)) || 0));
        amount = Math.max(1, Math.min(MAX_BOARD_PAGE, Math.floor(Number(amount)) || 20));
        const v = Number.isSafeInteger(view) && view > 0 && view < physics ? view : physics;
        const total = this.first("SELECT runs FROM be_counts WHERE track_id = ? AND physics = ?", trackId, v)?.runs ?? 0;
        const entries = total && skip < total
            ? this.sql.exec("SELECT id, user_id, nickname, country, car_style, frames FROM be_runs WHERE track_id = ? AND physics = ? ORDER BY frames, created LIMIT ? OFFSET ?", trackId, v, amount, skip)
                .toArray()
                .map((r) => ({ id: BE_RUN_BASE + r.id, userId: r.user_id, nickname: r.nickname, frames: r.frames, carStyle: r.car_style, verifiedState: 0, countryCode: r.country ?? null }))
            : [];
        let userEntry = null;
        if (total && HEX64.test(userId ?? "")) {
            const mine = this.first("SELECT id, frames, created FROM be_runs WHERE track_id = ? AND user_id = ? AND physics = ?", trackId, userId, v);
            if (mine) userEntry = { position: this.bePosition(trackId, v, mine), frames: mine.frames, id: BE_RUN_BASE + mine.id };
        }
        const older = this.sql.exec("SELECT physics, runs FROM be_counts WHERE track_id = ? AND physics < ? AND runs > 0 ORDER BY physics DESC LIMIT 20", trackId, physics)
            .toArray()
            .map((r) => ({ physics: r.physics, total: r.runs }));
        return { total, entries, userEntry, physics: v, current: physics, older };
    }

    // The recordings behind one page of a board, for the owner's steering wheel marks.
    beKept(ids) {
        return ids.slice(0, MAX_BOARD_PAGE).map((id) => ({ id, recording: this.first("SELECT recording FROM be_runs WHERE id = ?", id - BE_RUN_BASE)?.recording ?? "" }));
    }

    beRecordings(ids) {
        return (Array.isArray(ids) ? ids : []).slice(0, 10).map((id) => {
            const n = Number(id) - BE_RUN_BASE;
            const r = Number.isSafeInteger(n) && n > 0 ? this.first("SELECT recording, frames, car_style FROM be_runs WHERE id = ?", n) : null;
            return r ? { recording: r.recording, verifiedState: 0, frames: r.frames, carStyle: r.car_style } : null;
        });
    }

    beSubmit({ userId, ipKey, nickname, countryCode, carStyle, trackId, frames, recording, physics }) {
        if (!HEX64.test(trackId ?? "")) return fail(400, "Bad track.");
        if (!Number.isSafeInteger(physics) || physics < 1) return fail(400, "Bad physics version.");
        if (!Number.isSafeInteger(frames) || frames <= 0 || frames > BE_MAX_FRAMES) return fail(400, "Bad time.");
        if (typeof recording !== "string" || !recording || recording.length > BE_MAX_RECORDING) return fail(413, "That run is too big.");
        if (typeof carStyle !== "string" || !carStyle || carStyle.length > 400) return fail(400, "Bad car.");
        const country = typeof countryCode === "string" && /^[A-Za-z]{2}$/.test(countryCode) ? countryCode : null;
        const keys = ["berun:ip:" + ipKey, "berun:u:" + userId];
        if (this.overLimit(keys, BE_RUNS_PER_DAY) || this.overBytes(ipKey, recording.length)) return fail(429, "Too many runs sent today. Try again tomorrow.");
        const old = this.first("SELECT id, frames, created FROM be_runs WHERE track_id = ? AND user_id = ? AND physics = ?", trackId, userId, physics);
        if (old && old.frames <= frames) {
            const p = this.bePosition(trackId, physics, old);
            return { uploadId: BE_RUN_BASE + old.id, previousPosition: p, newPosition: p };
        }
        const before = old ? this.bePosition(trackId, physics, old) : 0;
        const now = Date.now();
        let id = old?.id;
        this.ctx.storage.transactionSync(() => {
            if (old) {
                this.sql.exec("UPDATE be_runs SET nickname = ?, country = ?, car_style = ?, frames = ?, created = ?, recording = ? WHERE id = ?", nick(nickname), country, carStyle, frames, now, recording, old.id);
            } else {
                id = this.sql.exec("INSERT INTO be_runs (track_id, user_id, nickname, country, car_style, frames, created, recording, physics) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
                    trackId, userId, nick(nickname), country, carStyle, frames, now, recording, physics).one().id;
                this.sql.exec("INSERT INTO be_counts (track_id, physics, runs) VALUES (?, ?, 1) ON CONFLICT (track_id, physics) DO UPDATE SET runs = runs + 1", trackId, physics);
            }
            this.countHit(keys);
            this.countHit(["bytes:ip:" + ipKey], recording.length);
        });
        return { uploadId: BE_RUN_BASE + id, previousPosition: before, newPosition: this.bePosition(trackId, physics, { frames, created: now }) };
    }

    libraryList({ userId }) {
        const rows = this.sql.exec("SELECT id, meta, size, updated FROM library WHERE user_id = ? LIMIT ?", userId, LIB_TRACKS).toArray();
        let used = 0;
        const tracks = rows.map((r) => {
            used += r.size;
            let meta = {};
            try {
                meta = JSON.parse(r.meta);
            } catch {}
            return { ...meta, id: r.id, updated: r.updated };
        });
        return { tracks, used, maxBytes: LIB_BYTES, maxTracks: LIB_TRACKS };
    }

    libraryCodes({ userId, ids }) {
        if (!Array.isArray(ids) || ids.length > LIB_BATCH) return fail(400, "Bad request.");
        const codes = {};
        let chars = 0;
        for (const id of ids) {
            if (typeof id !== "string" || !LIB_ID.test(id)) continue;
            const row = this.first("SELECT size FROM library WHERE user_id = ? AND id = ?", userId, id);
            if (!row) continue;
            // Twenty big codes in one reply would pass what a Durable Object can answer (32 MiB).
            if (chars && chars + row.size > LIB_CODES_REPLY) break;
            chars += row.size;
            codes[id] = this.getBlob("l", userId + ":" + id);
        }
        return { codes };
    }

    libraryPut({ userId, ipKey, tracks }) {
        if (!Array.isArray(tracks) || !tracks.length || tracks.length > LIB_BATCH) return fail(400, "Bad request.");
        const usage = this.first("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM library WHERE user_id = ?", userId);
        let count = usage.n, bytes = usage.bytes, newMeta = 0;
        const rows = [];
        const missing = [];
        for (const t of tracks) {
            if (!t || typeof t.id !== "string" || !LIB_ID.test(t.id)) return fail(400, "Bad request.");
            const old = this.first("SELECT size FROM library WHERE user_id = ? AND id = ?", userId, t.id);
            const code = typeof t.code === "string" ? t.code.trim() : null;
            if (code != null && (!code.startsWith("PolyTrack") || code.length > LIB_CODE_MAX)) return fail(400, "One of those tracks can't be saved to your account (4 MB at most).");
            // A meta-only update for a track another device deleted; the client sends it again with its code.
            if (code == null && !old) {
                missing.push(t.id);
                continue;
            }
            const meta = JSON.stringify(t.meta && typeof t.meta === "object" ? t.meta : {});
            if (meta.length > LIB_META_MAX) return fail(400, "Bad request.");
            if (!old) {
                count++;
                newMeta += meta.length;
            }
            if (code != null) bytes += code.length - (old?.size ?? 0);
            rows.push({ id: t.id, code, meta, size: code != null ? code.length : old.size, updated: Number.isSafeInteger(t.updated) ? t.updated : Date.now() });
        }
        if (count > LIB_TRACKS) return fail(409, `Your account holds ${LIB_TRACKS} tracks at most. Delete some first.`);
        if (bytes > LIB_BYTES) return fail(409, "Your account's track space is full (30 MB). Delete some tracks first.");
        // Only growth counts, so saving the same track again and again from the editor never runs out.
        const fresh = Math.max(0, bytes - usage.bytes) + newMeta;
        if (fresh && this.overBytes(ipKey, fresh)) return fail(429, "That's a lot of tracks for one day. Try again tomorrow.");
        this.ctx.storage.transactionSync(() => {
            for (const r of rows) {
                this.sql.exec(`INSERT INTO library (user_id, id, meta, size, updated) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT (user_id, id) DO UPDATE SET meta = excluded.meta, size = excluded.size, updated = excluded.updated`,
                    userId, r.id, r.meta, r.size, r.updated);
                if (r.code != null) {
                    this.dropBlob("l", userId + ":" + r.id);
                    this.putBlob("l", userId + ":" + r.id, r.code);
                }
            }
            if (fresh) this.countHit(["bytes:ip:" + ipKey], fresh);
        });
        return { ok: true, used: bytes, missing };
    }

    libraryDelete({ userId, ids }) {
        if (!Array.isArray(ids) || ids.length > LIB_BATCH) return fail(400, "Bad request.");
        this.ctx.storage.transactionSync(() => {
            for (const id of ids) {
                if (typeof id !== "string" || !LIB_ID.test(id)) continue;
                this.sql.exec("DELETE FROM library WHERE user_id = ? AND id = ?", userId, id);
                this.dropBlob("l", userId + ":" + id);
            }
        });
        return { ok: true };
    }

    mySubmissions({ userId }) {
        const rows = this.sql.exec("SELECT id, name, mode, status, week, slot, created, owner_note, rev FROM submissions WHERE user_id = ? ORDER BY created DESC LIMIT ?",
            userId, MY_SUBMISSIONS).toArray();
        const talk = new Set(this.sql.exec("SELECT DISTINCT sub_id FROM sub_msgs WHERE user_id = ?", userId).toArray().map((m) => m.sub_id));
        return { submissions: rows.map((s) => ({
            id: s.id, name: s.name, mode: s.mode, status: s.status, week: s.week, slot: s.slot ?? null, created: s.created, ownerNote: s.owner_note, rev: s.rev || 1,
            messages: talk.has(s.id) ? this.subThread(s.id) : [],
        })) };
    }

    // ---- messages on a submission ----

    subThread(subId) {
        const rows = this.sql.exec("SELECT who, text, at, seen FROM sub_msgs WHERE sub_id = ? ORDER BY id DESC LIMIT ?", subId, SUB_THREAD).toArray();
        return rows.reverse().map((m) => ({ who: m.who, text: m.text, at: m.at, seen: !!m.seen }));
    }

    // Submissions with a council message this player hasn't opened yet; the page asks when it loads.
    subInbox({ userId }) {
        const ids = this.sql.exec("SELECT DISTINCT sub_id FROM sub_msgs WHERE user_id = ? AND who = 'owner' AND seen = 0 LIMIT 5", userId).toArray();
        const threads = [];
        for (const { sub_id } of ids) {
            const s = this.first("SELECT id, name, status, week, slot FROM submissions WHERE id = ? AND user_id = ?", sub_id, userId);
            if (s) threads.push({ id: s.id, name: s.name, status: s.status, week: s.week, slot: s.slot ?? null, messages: this.subThread(s.id) });
        }
        return { threads, submitter: threads.length > 0 || !!this.first("SELECT 1 AS x FROM submissions WHERE user_id = ? LIMIT 1", userId) };
    }

    subSeen({ userId, id }) {
        if (HUB_ID.test(id ?? "")) this.sql.exec("UPDATE sub_msgs SET seen = 1 WHERE sub_id = ? AND user_id = ? AND who = 'owner' AND seen = 0", id, userId);
        return { ok: true };
    }

    subReply({ userId, id, text }) {
        const row = HUB_ID.test(id ?? "") ? this.first("SELECT id FROM submissions WHERE id = ? AND user_id = ?", id, userId) : null;
        if (!row) return fail(404, "That submission isn't there any more.");
        const body = cleanLines(text, MAX_NOTE);
        if (!body) return fail(400, "Write a reply first.");
        const last = this.sql.exec("SELECT who FROM sub_msgs WHERE sub_id = ? ORDER BY id DESC LIMIT ?", row.id, SUB_REPLIES_IN_A_ROW).toArray();
        if (!last.some((m) => m.who === "owner")) {
            return fail(429, last.length ? "The Mapping Council hasn't answered your last replies yet. Wait for an answer." : "You can reply once the Mapping Council has written to you.");
        }
        const keys = ["subreply:user:" + userId];
        if (this.overLimit(keys, SUB_REPLIES_PER_DAY)) return fail(429, "That's enough replies for today. Try again tomorrow.");
        this.countHit(keys);
        this.sql.exec("INSERT INTO sub_msgs (sub_id, user_id, who, text, at) VALUES (?, ?, 'player', ?, ?)", row.id, userId, body, Date.now());
        this.sql.exec("UPDATE sub_msgs SET seen = 1 WHERE sub_id = ? AND who = 'owner' AND seen = 0", row.id);
        this.subTouch();
        return { messages: this.subThread(row.id) };
    }

    // ---- the Mapping Council's board ----
    // who = { userId, nickname, owner }, worked out by the Worker from the member's token.

    subLog(subId, who, text) {
        this.sql.exec("INSERT INTO sub_notes (sub_id, user_id, nickname, kind, text, at) VALUES (?, ?, ?, 'log', ?, ?)", subId, who.userId, nick(who.nickname), text, Date.now());
        this.subTouch();
    }

    subRow(id) {
        return HUB_ID.test(id ?? "") ? this.first("SELECT * FROM submissions WHERE id = ?", id) : null;
    }

    councilPulse() {
        return { stamp: this.first("SELECT n FROM sub_stamp WHERE id = 0")?.n ?? 0 };
    }

    // Everything the board's list shows, without codes or texts.
    councilList(who) {
        const rows = this.sql.exec("SELECT * FROM submissions ORDER BY created DESC LIMIT ?", ADMIN_LIST).toArray();
        const talk = new Map();
        for (const m of this.sql.exec("SELECT sub_id, COUNT(*) AS n, SUM(who = 'player' AND seen = 0) AS unread FROM sub_msgs GROUP BY sub_id").toArray()) talk.set(m.sub_id, m);
        const reviews = new Map();
        for (const r of this.sql.exec("SELECT sub_id, user_id, nickname, verdict, scores, rev FROM sub_reviews").toArray()) {
            let t = reviews.get(r.sub_id);
            if (!t) reviews.set(r.sub_id, (t = { yes: 0, maybe: 0, no: 0, n: 0, sum: 0, marks: 0, by: [], mine: null, mineRev: null }));
            if (t[r.verdict] != null) t[r.verdict]++;
            t.n++;
            t.by.push(r.nickname);
            for (const v of Object.values(readScores(r.scores))) {
                t.sum += v;
                t.marks++;
            }
            if (r.user_id === who.userId) {
                t.mine = r.verdict;
                t.mineRev = r.rev;
            }
        }
        const notes = new Map();
        for (const n of this.sql.exec("SELECT sub_id, COUNT(*) AS n, MAX(id) AS top FROM sub_notes WHERE kind = 'note' GROUP BY sub_id").toArray()) notes.set(n.sub_id, n);
        const read = new Map();
        for (const r of this.sql.exec("SELECT sub_id, last FROM sub_reads WHERE user_id = ?", who.userId).toArray()) read.set(r.sub_id, r.last);
        return {
            ...this.councilPulse(),
            submissions: rows.map((s) => {
                const t = reviews.get(s.id), n = notes.get(s.id);
                return {
                    ...submissionView(s), msgs: talk.get(s.id)?.n ?? 0, replies: talk.get(s.id)?.unread ?? 0,
                    yes: t?.yes ?? 0, maybe: t?.maybe ?? 0, no: t?.no ?? 0, reviews: t?.n ?? 0, reviewers: t?.by ?? [],
                    score: t?.marks ? Math.round((t.sum / t.marks) * 10) / 10 : null, mine: t?.mine ?? null, mineRev: t?.mineRev ?? null,
                    notes: n?.n ?? 0, unread: !!n && n.top > (read.get(s.id) ?? 0), claim: claimView(s, who),
                };
            }),
        };
    }

    // One submission with its reviews, the council's talk and the messages with the player. Opening it has read them.
    councilDetail(who, id) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        const reviews = this.sql.exec("SELECT user_id, nickname, verdict, scores, note, driven, rev, at FROM sub_reviews WHERE sub_id = ? ORDER BY at", row.id).toArray();
        const notes = this.sql.exec("SELECT id, user_id, nickname, kind, text, at FROM sub_notes WHERE sub_id = ? ORDER BY id DESC LIMIT ?", row.id, COUNCIL_NOTES).toArray().reverse();
        const top = notes.length ? notes[notes.length - 1].id : 0;
        if (top) this.sql.exec("INSERT INTO sub_reads (user_id, sub_id, last) VALUES (?, ?, ?) ON CONFLICT (user_id, sub_id) DO UPDATE SET last = MAX(last, excluded.last)", who.userId, row.id, top);
        if (this.first("SELECT 1 AS x FROM sub_msgs WHERE sub_id = ? AND who = 'player' AND seen = 0 LIMIT 1", row.id)) {
            this.sql.exec("UPDATE sub_msgs SET seen = 1 WHERE sub_id = ? AND who = 'player' AND seen = 0", row.id);
            this.subTouch();
        }
        const messages = this.sql.exec("SELECT who, text, at, seen, by_name FROM sub_msgs WHERE sub_id = ? ORDER BY id DESC LIMIT ?", row.id, SUB_THREAD).toArray().reverse();
        return {
            submission: { ...submissionView(row), claim: claimView(row, who) },
            reviews: reviews.map((r) => ({
                nickname: r.nickname, verdict: r.verdict, scores: readScores(r.scores), note: r.note, driven: !!r.driven, rev: r.rev, at: r.at, me: r.user_id === who.userId,
            })),
            notes: notes.map((n) => ({ id: n.id, nickname: n.nickname, kind: n.kind, text: n.text, at: n.at, me: n.user_id === who.userId })),
            messages: messages.map((m) => ({ who: m.who, text: m.text, at: m.at, seen: !!m.seen, by: m.by_name ?? null })),
        };
    }

    councilCode(id) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        return { code: this.getBlob("s", row.id), rev: row.rev || 1 };
    }

    // A member's own review; sending no verdict takes it back.
    councilReview(who, id, { verdict, scores, note, driven }) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        if (verdict == null || verdict === "") {
            this.sql.exec("DELETE FROM sub_reviews WHERE sub_id = ? AND user_id = ?", row.id, who.userId);
        } else {
            if (!VERDICTS.has(verdict)) return fail(400, "Pick Yes, Maybe or No.");
            const marks = {};
            for (const key of SCORES) {
                const v = Number(scores?.[key]);
                if (Number.isInteger(v) && v >= 1 && v <= 5) marks[key] = v;
            }
            this.sql.exec(`INSERT INTO sub_reviews (sub_id, user_id, nickname, verdict, scores, note, driven, rev, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (sub_id, user_id) DO UPDATE SET nickname = excluded.nickname, verdict = excluded.verdict, scores = excluded.scores,
                note = excluded.note, driven = excluded.driven, rev = excluded.rev, at = excluded.at`,
                row.id, who.userId, nick(who.nickname), verdict, JSON.stringify(marks), cleanLines(String(note ?? ""), MAX_NOTE), driven ? 1 : 0, row.rev || 1, Date.now());
        }
        this.subTouch();
        return this.councilDetail(who, row.id);
    }

    councilNote(who, id, { text }) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        const body = cleanLines(String(text ?? ""), MAX_NOTE);
        if (!body) return fail(400, "Write something first.");
        const keys = ["cnote:u:" + who.userId];
        if (this.overLimit(keys, COUNCIL_NOTES_PER_DAY)) return fail(429, "That's a lot of notes for one day. Try again tomorrow.");
        this.countHit(keys);
        this.sql.exec("INSERT INTO sub_notes (sub_id, user_id, nickname, kind, text, at) VALUES (?, ?, ?, 'note', ?, ?)", row.id, who.userId, nick(who.nickname), body, Date.now());
        this.subTouch();
        return this.councilDetail(who, row.id);
    }

    // "I'm testing this one": one member at a time, so two don't do the same work. take replaces someone else's claim.
    councilClaim(who, id, { on, take }) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        const held = claimView(row, who);
        if (on) {
            if (held && !held.me && !take) return fail(409, held.name + " is already testing this one.");
            this.sql.exec("UPDATE submissions SET claim_id = ?, claim_name = ?, claim_at = ? WHERE id = ?", who.userId, nick(who.nickname), Date.now(), row.id);
            if (!held?.me) this.subLog(row.id, who, held ? "took over testing from " + held.name : "is testing it");
        } else if (held) {
            if (!held.me && !who.owner) return fail(403, "Only " + held.name + " can let go of it.");
            this.sql.exec("UPDATE submissions SET claim_id = NULL, claim_name = NULL, claim_at = NULL WHERE id = ?", row.id);
            this.subLog(row.id, who, held.me ? "stopped testing it" : "cleared " + held.name + "'s claim");
        }
        this.subTouch();
        return this.councilDetail(who, row.id);
    }

    // ownerNote is the quiet note under My submissions; message also pops up for the player, who can answer it.
    councilStatus(who, id, { status, week, slot, ownerNote, message }) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        if (!STATUSES.has(status)) return fail(400, "Unknown status.");
        let planned = row.week;
        if (week !== undefined) {
            if (week === null || week === "") planned = null;
            else if (Number.isInteger(Number(week)) && Number(week) >= 1 && Number(week) <= 9999) planned = Number(week);
            else return fail(400, "The week must be a whole number.");
        }
        let map = row.slot ?? null;
        if (slot !== undefined) {
            if (slot === null || slot === "") map = null;
            else if (Number.isInteger(Number(slot)) && Number(slot) >= 1 && Number(slot) <= MAX_SLOT) map = Number(slot);
            else return fail(400, `The map number must be a whole number from 1 to ${MAX_SLOT}.`);
        }
        if (status !== "planned") planned = null;
        if (planned == null) map = null;
        if (status === "planned" && planned == null) return fail(400, "A planned track needs a week.");
        const told = cleanLines(String(message ?? ""), MAX_NOTE);
        if (status === "changes" && !told) return fail(400, "Tell the player what to change first.");
        const note = told || (ownerNote === undefined ? row.owner_note : cleanLines(String(ownerNote ?? ""), MAX_NOTE));
        const same = status === row.status && planned === row.week && map === (row.slot ?? null);
        const done = status === "planned" || status === "rejected";
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("UPDATE submissions SET status = ?, week = ?, slot = ?, owner_note = ? WHERE id = ?", status, planned, map, note, row.id);
            if (done) this.sql.exec("UPDATE submissions SET claim_id = NULL, claim_name = NULL, claim_at = NULL WHERE id = ?", row.id);
            if (told) this.addCouncilMessage(row, who, told);
            if (!same) {
                this.subLog(row.id, who, status === "planned" ? "planned it for week " + planned + (map ? ", map " + map : "")
                    : status === "rejected" ? "rejected it" : status === "shortlist" ? "shortlisted it"
                    : status === "changes" ? "asked the player for changes" : "moved it back to New");
            }
            this.subTouch();
        });
        return this.councilDetail(who, row.id);
    }

    addCouncilMessage(row, who, body) {
        this.sql.exec("INSERT INTO sub_msgs (sub_id, user_id, who, text, at, by_name) VALUES (?, ?, 'owner', ?, ?, ?)", row.id, row.user_id, body, Date.now(), nick(who.nickname));
        this.sql.exec("UPDATE sub_msgs SET seen = 1 WHERE sub_id = ? AND who = 'player' AND seen = 0", row.id);
    }

    councilMessage(who, id, { text }) {
        const row = this.subRow(id);
        if (!row) return fail(404, "That submission was deleted.");
        const body = cleanLines(String(text ?? ""), MAX_NOTE);
        if (!body) return fail(400, "Write a message first.");
        this.addCouncilMessage(row, who, body);
        this.sql.exec("UPDATE submissions SET owner_note = ? WHERE id = ?", body, row.id);
        this.subTouch();
        return this.councilDetail(who, row.id);
    }

    councilDelete(id) {
        if (!HUB_ID.test(id ?? "")) return fail(404, "That submission was already deleted.");
        this.ctx.storage.transactionSync(() => {
            for (const table of ["sub_msgs", "sub_reviews", "sub_notes", "sub_reads"]) this.sql.exec(`DELETE FROM ${table} WHERE sub_id = ?`, id);
            this.sql.exec("DELETE FROM submissions WHERE id = ?", id);
            this.dropBlob("s", id);
            this.subTouch();
        });
        return { ok: true };
    }


    // ---- public assets ----

    // Every asset's details (no blocks, no picture): the page searches and sorts them itself, and the Worker keeps
    // this reply in Cloudflare's cache for a minute, so browsing costs one read of the table a minute.
    assetList() {
        const rows = this.sql.exec(`SELECT id, author, name, description, tags, kw, parts, dims, created, updated, uses, likes, thumb
            FROM assets ORDER BY created DESC LIMIT ?`, ASSET_LIST_MAX).toArray();
        return { assets: rows.map(assetView), at: Date.now() };
    }

    assetGet(id) {
        if (!ASSET_ID.test(id ?? "")) return null;
        const row = this.first("SELECT * FROM assets WHERE id = ?", id);
        if (!row) return null;
        return { asset: assetView(row), parts: this.getBlob("a", id) };
    }

    assetThumb(id) {
        if (!ASSET_ID.test(id ?? "")) return null;
        const data = this.getBlob("ai", id);
        return data ? { data } : null;
    }

    assetMe({ userId, owner }) {
        const ids = (q) => this.sql.exec(q, userId).toArray().map((r) => r.id);
        const last = owner ? null : this.first("SELECT at FROM asset_published WHERE user_id = ?", userId)?.at;
        return {
            owner: !!owner,
            mine: ids("SELECT id FROM assets WHERE user_id = ? ORDER BY created DESC"),
            liked: ids("SELECT asset_id AS id FROM asset_likes WHERE user_id = ?"),
            used: ids("SELECT asset_id AS id FROM asset_uses WHERE user_id = ?"),
            wait: last ? Math.max(0, last + ASSET_PUBLISH_GAP_MS - Date.now()) : 0,
            gap: ASSET_PUBLISH_GAP_MS,
        };
    }

    // thumb: { data } (a data: URL the Worker already checked) or null for none.
    // dims: the tiles the blocks cover as the editor counts them; the block positions alone stand in without it.
    async assetPublish({ userId, ipKey, nickname, owner, name, description, tags, kw, parts, dims, thumb }) {
        const blocks = cleanAssetParts(parts);
        if (blocks.error) return blocks;
        const title = moderate(name, ASSET_NAME_MAX);
        if (!title) return fail(400, "Give your asset a name.");
        if (!thumb?.data) return fail(400, "Add a picture of your asset.");
        if (!owner) {
            const last = this.first("SELECT at FROM asset_published WHERE user_id = ?", userId)?.at ?? 0;
            const wait = last + ASSET_PUBLISH_GAP_MS - Date.now();
            if (wait > 0) return { status: 429, error: "You can publish one asset every 30 minutes. Try again in " + minutes(wait) + ".", wait };
            if (this.overLimit(["asset:ip:" + ipKey], ASSETS_PER_IP_DAY)) return fail(429, "Too many assets were published from your network today. Try again tomorrow.");
        }
        const hash = (await sha256Hex(blocks.json)).slice(0, 32);
        const same = this.first("SELECT id, name FROM assets WHERE hash = ?", hash);
        if (same) return { status: 409, error: "Those exact blocks are already in the library as “" + same.name + "”.", id: same.id };
        const id = this.freshId("assets", "id", 9, ID_ALPHABET);
        const now = Date.now();
        this.ctx.storage.transactionSync(() => {
            this.sql.exec(`INSERT INTO assets (id, user_id, author, name, description, tags, kw, parts, dims, hash, created, updated, uses, likes, thumb)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1)`, id, userId, nick(nickname), title, cleanLines(description, ASSET_DESC_MAX),
                JSON.stringify(cleanAssetTags(tags)), cleanKeywords(kw), blocks.count, cleanDims(dims) ?? blocks.dims, hash, now, now);
            this.putBlob("a", id, blocks.json);
            this.putBlob("ai", id, thumb.data);
            this.sql.exec("INSERT INTO asset_published (user_id, at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET at = excluded.at", userId, now);
            if (!owner) this.countHit(["asset:ip:" + ipKey]);
        });
        return { asset: assetView(this.first("SELECT * FROM assets WHERE id = ?", id)), wait: owner ? 0 : ASSET_PUBLISH_GAP_MS };
    }

    // The uploader (or the owner) changes the name, description, tags or picture; the blocks stay as published.
    assetUpdate({ userId, owner, id, name, description, tags, thumb }) {
        const row = ASSET_ID.test(id ?? "") ? this.first("SELECT * FROM assets WHERE id = ?", id) : null;
        if (!row) return fail(404, "That asset was deleted.");
        if (row.user_id !== userId && !owner) return fail(403, "Only the player who published this asset can change it.");
        if (!owner && this.overLimit(["asset-edit:u:" + userId], ASSET_EDITS_PER_DAY)) return fail(429, "Too many changes today. Try again tomorrow.");
        const title = name === undefined ? row.name : moderate(name, ASSET_NAME_MAX);
        if (!title) return fail(400, "Give your asset a name.");
        const desc = description === undefined ? row.description : cleanLines(description, ASSET_DESC_MAX);
        const tagText = tags === undefined ? row.tags : JSON.stringify(cleanAssetTags(tags));
        const pic = thumb?.data ? row.thumb + 1 : row.thumb;
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("UPDATE assets SET name = ?, description = ?, tags = ?, thumb = ?, updated = ? WHERE id = ?", title, desc, tagText, pic, Date.now(), id);
            if (thumb?.data) {
                this.dropBlob("ai", id);
                this.putBlob("ai", id, thumb.data);
            }
            this.countHit(["asset-edit:u:" + userId]);
        });
        return { asset: assetView(this.first("SELECT * FROM assets WHERE id = ?", id)) };
    }

    assetLike({ userId, ipKey, id, on }) {
        if (!ASSET_ID.test(id ?? "") || !this.first("SELECT 1 AS x FROM assets WHERE id = ?", id)) return fail(404, "That asset was deleted.");
        const keys = ["asset-like:ip:" + ipKey, "asset-like:u:" + userId];
        if (this.overLimit(keys, ASSET_LIKES_PER_DAY)) return fail(429, "Too many likes today. Try again tomorrow.");
        this.ctx.storage.transactionSync(() => {
            const changed = on
                ? this.sql.exec("INSERT INTO asset_likes (asset_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING", id, userId).rowsWritten
                : this.sql.exec("DELETE FROM asset_likes WHERE asset_id = ? AND user_id = ?", id, userId).rowsWritten;
            if (changed > 0) this.sql.exec("UPDATE assets SET likes = MAX(0, likes + ?) WHERE id = ?", on ? 1 : -1, id);
            this.countHit(keys);
        });
        const row = this.first("SELECT likes, uses FROM assets WHERE id = ?", id);
        return { likes: row.likes, uses: row.uses, liked: !!on };
    }

    // A player placed the asset in a track; each account counts once.
    assetUse({ userId, ipKey, id }) {
        if (!ASSET_ID.test(id ?? "") || !this.first("SELECT 1 AS x FROM assets WHERE id = ?", id)) return fail(404, "That asset was deleted.");
        const keys = ["asset-use:ip:" + ipKey, "asset-use:u:" + userId];
        if (this.overLimit(keys, ASSET_USES_PER_DAY)) return { ok: true };
        this.ctx.storage.transactionSync(() => {
            if (this.sql.exec("INSERT INTO asset_uses (asset_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING", id, userId).rowsWritten > 0) {
                this.sql.exec("UPDATE assets SET uses = uses + 1 WHERE id = ?", id);
                this.countHit(keys);
            }
        });
        const row = this.first("SELECT likes, uses FROM assets WHERE id = ?", id);
        return { ok: true, likes: row.likes, uses: row.uses };
    }

    // The uploader, or the owner (moderation).
    assetDelete({ userId, owner, id }) {
        const row = ASSET_ID.test(id ?? "") ? this.first("SELECT user_id FROM assets WHERE id = ?", id) : null;
        if (!row) return { ok: true };
        if (row.user_id !== userId && !owner) return fail(403, "Only the player who published this asset can delete it.");
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("DELETE FROM assets WHERE id = ?", id);
            this.sql.exec("DELETE FROM asset_likes WHERE asset_id = ?", id);
            this.sql.exec("DELETE FROM asset_uses WHERE asset_id = ?", id);
            this.dropBlob("a", id);
            this.dropBlob("ai", id);
        });
        return { ok: true };
    }
}

const minutes = (ms) => {
    const m = Math.max(1, Math.ceil(ms / 60_000));
    return m + (m === 1 ? " minute" : " minutes");
};

function assetView(a) {
    let tags = [];
    try {
        tags = JSON.parse(a.tags);
    } catch {}
    return {
        id: a.id, name: a.name, author: a.author, description: a.description, tags, kw: a.kw, parts: a.parts,
        dims: a.dims.split(",").map(Number), created: a.created, updated: a.updated, uses: a.uses, likes: a.likes, thumb: a.thumb,
    };
}

// [[id, x, y, z, rotation, axis, color, checkpointOrder|null], ...] -> the canonical JSON, the count and the size in tiles.
function cleanAssetParts(parts) {
    if (!Array.isArray(parts) || parts.length === 0) return fail(400, "Select some blocks first.");
    if (parts.length > ASSET_PARTS_MAX) return fail(413, "An asset can hold " + ASSET_PARTS_MAX + " blocks at most.");
    const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
    const out = [];
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const p of parts) {
        if (!Array.isArray(p) || p.length < 7 || p.length > 8) return fail(400, "Those blocks couldn't be read.");
        const [id, x, y, z, r, axis, color] = p;
        const cp = p[7] ?? null;
        if (!int(id, 0, 65535) || !int(x, -ASSET_SPAN, ASSET_SPAN) || !int(y, -ASSET_SPAN, ASSET_SPAN) || !int(z, -ASSET_SPAN, ASSET_SPAN)
            || !int(r, 0, 3) || !int(axis, 0, 5) || !int(color, 0, 65535) || (cp !== null && !int(cp, 0, 65535))) {
            return fail(400, "Those blocks couldn't be read.");
        }
        out.push(cp === null ? [id, x, y, z, r, axis, color] : [id, x, y, z, r, axis, color, cp]);
        [x, y, z].forEach((v, i) => {
            lo[i] = Math.min(lo[i], v);
            hi[i] = Math.max(hi[i], v);
        });
    }
    return { json: JSON.stringify(out), count: out.length, dims: hi.map((h, i) => h - lo[i] + 1).join(",") };
}

function cleanDims(d) {
    return Array.isArray(d) && d.length === 3 && d.every((v) => Number.isSafeInteger(v) && v >= 1 && v <= 4 * ASSET_SPAN) ? d.join(",") : null;
}

function cleanAssetTags(tags) {
    if (!Array.isArray(tags)) return [];
    const seen = new Set();
    for (const t of tags.slice(0, ASSET_TAGS * 2)) {
        const tag = moderate(String(t ?? "").replace(/^#/, ""), ASSET_TAG_MAX).toLowerCase().trim();
        if (tag && !seen.has(tag)) seen.add(tag);
        if (seen.size >= ASSET_TAGS) break;
    }
    return [...seen];
}

function cleanKeywords(kw) {
    if (typeof kw !== "string") return "";
    const words = new Set(kw.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 1 && w.length < 24));
    return [...words].join(" ").slice(0, ASSET_KW_MAX);
}

function readScores(text) {
    try {
        const o = JSON.parse(text);
        const out = {};
        for (const key of SCORES) if (Number.isInteger(o?.[key])) out[key] = o[key];
        return out;
    } catch {
        return {};
    }
}

function claimView(s, who) {
    if (!s.claim_id || !(Date.now() - (s.claim_at || 0) < CLAIM_MS)) return null;
    return { name: s.claim_name || "Someone", at: s.claim_at, me: s.claim_id === who.userId };
}

function submissionView(s) {
    return {
        id: s.id, name: s.name, author: s.author, trackId: s.track_id, env: s.env, mode: s.mode, note: s.note,
        nickname: s.nickname, userId12: s.user_id.slice(0, 12), created: s.created, status: s.status, week: s.week,
        slot: s.slot ?? null, ownerNote: s.owner_note, size: s.size, rev: s.rev || 1, updated: s.updated ?? null,
    };
}

// Anti-cheat for Not So Weekly Shorts boards (PROXY.md, "Anti-cheat"). A run shows only if
// the game's own physics, replaying its inputs, crosses every checkpoint and the finish on
// the frame it claims, and only if it reached Kodub through this proxy. Runs already on a
// board the first time it is seen here ("legacy") stay up while they are checked once in
// the background. The owner's runs skip every check.

import { DurableObject } from "cloudflare:workers";
import physicsModule from "./sim/physics.wasm";
import mathModule from "./sim/math.wasm";
import initData from "./sim/init.bin";
import { Simulator, readInit } from "./sim/run-check.js";
import { recordingProblem } from "./macro.js";
import { inputFlags } from "./inputflags.js";
import { fileHash, pastFile, softTrip } from "./guard.js";

const CHECK_BATCH = 8;
// 5 Kodub reads at once. Kodub refuses more than about 10 ids in one read.
const SCAN_RUNS = 5 * CHECK_BATCH;
// A new name when a flag rule is added, so the next scan goes over every run again.
const FLAG_SCAN_KEY = "flag-scan-2";
const RETRY_MS = 60_000;
const LOG_LIMIT = 60;
// The Workers KV key (binding FALLBACK) for the verdicts the Worker uses while Cloudflare refuses
// Durable Object calls. Valid runs newer than this are listed by id, so a run the proxy passed
// shortly before the limit still shows.
export const SNAPSHOT_KEY = "anticheat-verdicts";
const SNAPSHOT_OK_WINDOW_MS = 2 * 86_400_000;
// Kodub deletes a player's run when they beat it, so a reverted PB only exists here. Boards show one as
// this plus its run id, which /v6/recordings answers from here.
export const REVERT_ID_BASE = 2 ** 48;
// Runs stored here and never on Kodub: set by a reverted player, slower than the hidden run Kodub still holds.
const HELD_RUN_BASE = 1e12;
const RECORDINGS_PER_PLAYER = 50;
const REJECT_RECORDINGS = 60;
const TRIP_ROWS_PER_PLAYER = 60;
const TRIP_LIST = 300;
// A run's flags name the tripwires its player set off this recently.
const TRIP_RECENT_MS = 7 * 86_400_000;
const SERVED_TTL_MS = 60_000;

function hex(buffer) {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export class RunChecker extends DurableObject {
    async check(track, recording, frames) {
        if (track?.trusted === "be") {
            const problem = await recordingProblem(recording, frames);
            return problem ? { valid: false, reason: problem } : { valid: true };
        }
        this.simulator ??= new Simulator(physicsModule, mathModule, readInit(initData));
        return this.simulator.check(track, recording, frames);
    }
}

export class AntiCheat extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        // track id -> { cutoff, runs: Map(id -> { state, source }), passes: Map("user|frames" -> state) }
        this.boards = new Map();
        this.payloads = new Map();
        // Tracks already in snap_dirty since this object woke.
        this.dirty = new Set();
        ctx.blockConcurrencyWhile(async () => {
            this.migrate();
            await this.recheckRocket();
            await this.clearFirstRunFlags();
        });
    }

    migrate() {
        this.sql.exec("CREATE TABLE IF NOT EXISTS macro_locks (user_id TEXT PRIMARY KEY, until INTEGER NOT NULL) WITHOUT ROWID");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS tracks (
            id TEXT PRIMARY KEY, week INTEGER, payload TEXT NOT NULL, updated INTEGER NOT NULL)`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS boards (
            track TEXT PRIMARY KEY, week INTEGER, cutoff INTEGER NOT NULL, seen INTEGER NOT NULL)`);
        // state: valid | invalid | pending. source: proxy | legacy | outside | approved | lobby | owner.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS runs (
            id INTEGER PRIMARY KEY, track TEXT NOT NULL, week INTEGER, user_id TEXT, nickname TEXT,
            frames INTEGER, state TEXT NOT NULL, source TEXT NOT NULL, reason TEXT, at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS runs_track ON runs(track)");
        // Runs this proxy let through, recorded before they are sent so a board read can't
        // mistake them for outside uploads.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS passes (
            track TEXT NOT NULL, user_id TEXT NOT NULL, frames INTEGER NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL,
            PRIMARY KEY (track, user_id, frames)) WITHOUT ROWID`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS rejects (
            key TEXT PRIMARY KEY, track TEXT, week INTEGER, user_id TEXT, nickname TEXT, frames INTEGER,
            reason TEXT, first INTEGER NOT NULL, last INTEGER NOT NULL, attempts INTEGER NOT NULL)`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS queue (
            qid INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER, track TEXT NOT NULL, week INTEGER,
            user_id TEXT, nickname TEXT, frames INTEGER NOT NULL, recording TEXT, added INTEGER NOT NULL)`);
        // Personal bests once held from cups for the owner to review (no longer added). state: review |
        // verified | hidden; hidden ones stay off the boards.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS lobby_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT, upload_id INTEGER, track TEXT NOT NULL, week INTEGER,
            user_id TEXT, nickname TEXT, frames INTEGER NOT NULL, lobby TEXT, car_style TEXT, recording TEXT,
            state TEXT NOT NULL DEFAULT 'review', at INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS lobby_runs_state ON lobby_runs(state, at)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS lobby_runs_track ON lobby_runs(track)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS runs_state_at ON runs(state, at)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS rejects_last ON rejects(last)");
        // top: the newest run id seen on the board. A run above it was never checked.
        try {
            this.sql.exec("ALTER TABLE boards ADD COLUMN top INTEGER");
            this.sql.exec("UPDATE boards SET top = (SELECT MAX(id) FROM runs WHERE runs.track = boards.track)");
        } catch {
            /* already added */
        }
        // achieved: when a run that waited out a server outage on the player's device was really set.
        // tie_id: where it sorts among equal times, in place of its own (later) upload id.
        // uploaded: when a run came through this proxy; NULL for runs from before this column.
        try {
            this.sql.exec("ALTER TABLE runs ADD COLUMN achieved INTEGER");
            this.sql.exec("ALTER TABLE runs ADD COLUMN tie_id INTEGER");
            this.sql.exec("ALTER TABLE runs ADD COLUMN uploaded INTEGER");
        } catch {
            /* already added */
        }
        this.sql.exec("CREATE INDEX IF NOT EXISTS runs_achieved ON runs(achieved) WHERE achieved IS NOT NULL");
        // driven_ms, tries: what the player's page says it took since their last PB on the track.
        // played_s: their total time on the site when the run was uploaded.
        try {
            this.sql.exec("ALTER TABLE runs ADD COLUMN driven_ms INTEGER");
            this.sql.exec("ALTER TABLE runs ADD COLUMN tries INTEGER");
            this.sql.exec("ALTER TABLE runs ADD COLUMN played_s INTEGER");
        } catch {
            /* already added */
        }
        // flags: why inputflags.js flagged the run. NULL = not flagged, "" = the owner cleared it.
        try {
            this.sql.exec("ALTER TABLE runs ADD COLUMN flags TEXT");
        } catch {
            /* already added */
        }
        this.sql.exec("CREATE INDEX IF NOT EXISTS runs_flagged ON runs(track) WHERE flags != ''");
        // Runs set on a steering wheel (wheel.js). ok: 0 when the steering isn't what that wheel would have pressed.
        this.sql.exec("CREATE TABLE IF NOT EXISTS wheel_runs (id INTEGER PRIMARY KEY, track TEXT NOT NULL, ok INTEGER NOT NULL)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS wheel_runs_track ON wheel_runs(track)");
        // stick: 1 for a controller's stick that steered like a wheel.
        try {
            this.sql.exec("ALTER TABLE wheel_runs ADD COLUMN stick INTEGER NOT NULL DEFAULT 0");
        } catch {
            /* already added */
        }
        try {
            this.sql.exec("ALTER TABLE rejects ADD COLUMN recording TEXT");
        } catch {
            /* already added */
        }
        this.sql.exec("CREATE INDEX IF NOT EXISTS rejects_kept ON rejects(last) WHERE recording IS NOT NULL");
        this.sql.exec("CREATE INDEX IF NOT EXISTS rejects_user ON rejects(user_id)");
        this.sql.exec(`CREATE TABLE IF NOT EXISTS run_recordings (
            track TEXT NOT NULL, user_id TEXT NOT NULL, id INTEGER NOT NULL, recording TEXT NOT NULL, car_style TEXT,
            PRIMARY KEY (track, user_id, id)) WITHOUT ROWID`);
        // hidden_id: the run Kodub still holds as the player's best. run_id: what shows in its place; NULL = no earlier PB.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS reverts (
            track TEXT NOT NULL, user_id TEXT NOT NULL, hidden_id INTEGER NOT NULL, hidden_frames INTEGER NOT NULL,
            run_id INTEGER, frames INTEGER, has_recording INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (track, user_id)) WITHOUT ROWID`);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS track_bans (
            track TEXT NOT NULL, user_id TEXT NOT NULL, nickname TEXT, at INTEGER NOT NULL, PRIMARY KEY (track, user_id)) WITHOUT ROWID`);
        this.migrateTallies();
        // Each board's part of the KV snapshot, rebuilt only when that board changes ("" in snap_dirty =
        // the track weeks). Rebuilding all of them on every cron read the whole runs table each time.
        const fresh = !this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'snap_tracks'").toArray().length;
        this.sql.exec("CREATE TABLE IF NOT EXISTS snap_tracks (track TEXT PRIMARY KEY, part TEXT NOT NULL) WITHOUT ROWID");
        this.sql.exec("CREATE TABLE IF NOT EXISTS snap_dirty (track TEXT PRIMARY KEY) WITHOUT ROWID");
        // Tripwires (PROXY.md): one row per player and finding (dkey, see guard.js tripKey). ref: "file|hash" for files.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS tripwires (
            user_id TEXT NOT NULL, dkey TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT, track TEXT, ref TEXT, nickname TEXT,
            client TEXT, site TEXT, first INTEGER NOT NULL, last INTEGER NOT NULL, n INTEGER NOT NULL,
            PRIMARY KEY (user_id, dkey)) WITHOUT ROWID`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS tripwires_last ON tripwires(last)");
        // Hashes of game files a site has served (guard.js fileHash), so a page on an older or newer version isn't flagged.
        this.sql.exec("CREATE TABLE IF NOT EXISTS site_files (hash TEXT NOT NULL, file TEXT NOT NULL, first INTEGER NOT NULL, PRIMARY KEY (hash, file)) WITHOUT ROWID");
        if (fresh) {
            this.sql.exec(`INSERT OR IGNORE INTO snap_dirty (track) SELECT track FROM boards UNION SELECT DISTINCT track FROM runs
                WHERE state != 'valid' OR achieved IS NOT NULL UNION SELECT DISTINCT track FROM lobby_runs UNION SELECT ''`);
        }
    }

    touch(track) {
        if (this.dirty.has(track)) return;
        this.dirty.add(track);
        this.sql.exec("INSERT OR IGNORE INTO snap_dirty (track) VALUES (?)", track);
    }

    // Once (2026-10-28): week 11's Rocket League runs failed when the page saved the wrong physics version or none, which
    // the checker now tries past. Its failed board runs are checked again and its refused uploads may be sent again.
    async recheckRocket() {
        if (await this.ctx.storage.get("recheck-rocket-1")) return;
        this.sql.exec(`INSERT INTO queue (run_id, track, week, user_id, nickname, frames, recording, added)
            SELECT id, track, week, user_id, nickname, frames, NULL, ? FROM runs
            WHERE week = 11 AND state = 'invalid' AND reason = 'no-finish'`, Date.now());
        this.sql.exec("DELETE FROM rejects WHERE week = 11 AND reason = 'no-finish'");
        await this.ctx.storage.put("recheck-rocket-1", true);
        await this.kick();
    }

    // Flags set before first runs were let off.
    async clearFirstRunFlags() {
        if (await this.ctx.storage.get("first-run-flags-1")) return;
        this.sql.exec(`UPDATE runs SET flags = NULL WHERE flags != '' AND user_id IS NOT NULL AND NOT EXISTS
            (SELECT 1 FROM runs p WHERE p.track = runs.track AND p.user_id = runs.user_id AND p.id < runs.id)`);
        await this.ctx.storage.put("first-run-flags-1", true);
    }

    // A player's first finish on a track is never flagged: no tries and little driving time are normal then.
    // Only asked for a run that set off a flag, so a clean upload reads nothing more.
    firstOnTrack(track, userId, id) {
        if (!userId) return false;
        return !this.sql.exec("SELECT 1 FROM runs WHERE track = ? AND user_id = ? AND id < ? LIMIT 1", track, userId, id).toArray().length;
    }

    // The dashboard's totals. Counting the tables on every refresh read every row each time, which
    // used up the free plan's daily reads, so triggers keep the counts instead.
    migrateTallies() {
        const fresh = !this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tallies'").toArray().length;
        const bump = (key, by) => `INSERT INTO tallies (k, n) VALUES (${key}, ${by}) ON CONFLICT(k) DO UPDATE SET n = n + excluded.n;`;
        const run = (row) => `'run|' || ${row}.source || '|' || ${row}.state`;
        const lobby = (row) => `'lobby|' || ${row}.state`;
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("CREATE TABLE IF NOT EXISTS tallies (k TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID");
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS runs_tally_add AFTER INSERT ON runs BEGIN ${bump(run("NEW"), 1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS runs_tally_move AFTER UPDATE OF source, state ON runs
                WHEN OLD.source IS NOT NEW.source OR OLD.state IS NOT NEW.state BEGIN ${bump(run("OLD"), -1)} ${bump(run("NEW"), 1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS runs_tally_drop AFTER DELETE ON runs BEGIN ${bump(run("OLD"), -1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS rejects_tally_add AFTER INSERT ON rejects BEGIN
                ${bump("'rejects'", 1)} ${bump("'reject_attempts'", "NEW.attempts")} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS rejects_tally_attempts AFTER UPDATE OF attempts ON rejects BEGIN
                ${bump("'reject_attempts'", "NEW.attempts - OLD.attempts")} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS rejects_tally_drop AFTER DELETE ON rejects BEGIN
                ${bump("'rejects'", -1)} ${bump("'reject_attempts'", "-OLD.attempts")} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS boards_tally_add AFTER INSERT ON boards BEGIN ${bump("'boards'", 1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS boards_tally_drop AFTER DELETE ON boards BEGIN ${bump("'boards'", -1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS lobby_tally_add AFTER INSERT ON lobby_runs BEGIN ${bump(lobby("NEW"), 1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS lobby_tally_move AFTER UPDATE OF state ON lobby_runs
                WHEN OLD.state IS NOT NEW.state BEGIN ${bump(lobby("OLD"), -1)} ${bump(lobby("NEW"), 1)} END`);
            this.sql.exec(`CREATE TRIGGER IF NOT EXISTS lobby_tally_drop AFTER DELETE ON lobby_runs BEGIN ${bump(lobby("OLD"), -1)} END`);
            // Cup PBs go straight on the boards now; any still waiting from the old review go up.
            this.sql.exec("UPDATE lobby_runs SET state = 'verified', recording = NULL, at = ? WHERE state = 'review'", Date.now());
            if (!fresh) return;
            this.sql.exec("INSERT INTO tallies (k, n) SELECT 'run|' || source || '|' || state, COUNT(*) FROM runs GROUP BY source, state");
            this.sql.exec("INSERT INTO tallies (k, n) SELECT 'lobby|' || state, COUNT(*) FROM lobby_runs GROUP BY state");
            this.sql.exec("INSERT INTO tallies (k, n) SELECT 'rejects', COUNT(*) FROM rejects");
            this.sql.exec("INSERT INTO tallies (k, n) SELECT 'reject_attempts', COALESCE(SUM(attempts), 0) FROM rejects");
            this.sql.exec("INSERT INTO tallies (k, n) SELECT 'boards', COUNT(*) FROM boards");
        });
    }

    board(track, week, entries) {
        let board = this.boards.get(track);
        if (board) return board;
        let row = this.sql.exec("SELECT cutoff, top FROM boards WHERE track = ?", track).toArray()[0];
        if (!row) {
            // Everything on the board the first time it is seen here counts as legacy.
            const cutoff = entries.reduce((max, e) => (Number.isSafeInteger(e.id) && e.id > max ? e.id : max), 0);
            this.sql.exec("INSERT OR IGNORE INTO boards (track, week, cutoff, seen) VALUES (?, ?, ?, ?)", track, week, cutoff, Date.now());
            row = this.sql.exec("SELECT cutoff, top FROM boards WHERE track = ?", track).one();
        }
        board = { cutoff: row.cutoff, top: Math.max(row.cutoff, row.top ?? 0), runs: new Map(), passes: new Map(), holds: new Set(), bans: new Set(), reverts: this.revertRows(track) };
        for (const b of this.sql.exec("SELECT user_id FROM track_bans WHERE track = ?", track)) board.bans.add(b.user_id);
        for (const r of this.sql.exec("SELECT id, state, source FROM runs WHERE track = ?", track)) {
            board.runs.set(r.id, { state: r.state, source: r.source });
        }
        for (const p of this.sql.exec("SELECT user_id, frames, state FROM passes WHERE track = ?", track)) {
            board.passes.set(p.user_id + "|" + p.frames, p.state);
        }
        for (const h of this.sql.exec("SELECT user_id, frames, upload_id FROM lobby_runs WHERE track = ? AND state != 'verified'", track)) {
            for (const key of this.holdKeys(h)) board.holds.add(key);
        }
        this.boards.set(track, board);
        return board;
    }

    // [hidden run id, id to show or null, frames, has a recording], leaving out players banned from the track.
    revertRows(track) {
        return this.sql.exec(`SELECT hidden_id, run_id, frames, has_recording FROM reverts WHERE track = ?
            AND user_id NOT IN (SELECT user_id FROM track_bans WHERE track = ?)`, track, track).toArray()
            .map((r) => [r.hidden_id, r.run_id == null ? null : REVERT_ID_BASE + r.run_id, r.frames, r.has_recording]);
    }

    saveRun(track, week, entry, state, source, reason, uploaded = null, effort = {}) {
        // An upsert, not INSERT OR REPLACE: a replace deletes the old row without firing the tally trigger.
        this.sql.exec(`INSERT INTO runs (id, track, week, user_id, nickname, frames, state, source, reason, at, uploaded, driven_ms, tries, played_s)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET track = excluded.track, week = excluded.week, user_id = excluded.user_id,
                nickname = excluded.nickname, frames = excluded.frames, state = excluded.state, source = excluded.source,
                reason = excluded.reason, at = excluded.at, uploaded = COALESCE(runs.uploaded, excluded.uploaded),
                driven_ms = COALESCE(excluded.driven_ms, runs.driven_ms), tries = COALESCE(excluded.tries, runs.tries),
                played_s = COALESCE(excluded.played_s, runs.played_s)`,
            entry.id, track, week, entry.userId ?? null, entry.nickname ?? null, entry.frames, state, source, reason ?? null, Date.now(), uploaded,
            effort.drivenMs ?? null, effort.tries ?? null, effort.played ?? null);
        this.touch(track);
        const run = { state, source };
        this.boards.get(track)?.runs.set(entry.id, run);
        return run;
    }

    enqueue(runId, track, week, entry, recording) {
        this.sql.exec(`INSERT INTO queue (run_id, track, week, user_id, nickname, frames, recording, added)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            runId, track, week, entry.userId ?? null, entry.nickname ?? null, entry.frames, recording ?? null, Date.now());
    }

    // Ids of the entries on this board that must not be shown, and the reverted PBs to show in their place.
    async classify(track, week, entries, ownerUserIds) {
        const owners = new Set(ownerUserIds);
        const board = this.board(track, week, entries);
        const blocked = [];
        let queued = false;
        for (const e of entries) {
            if (!Number.isSafeInteger(e.id) || e.id <= 0 || owners.has(e.userId)) continue;
            let run = board.runs.get(e.id);
            if (!run) {
                const pass = board.passes.get(e.userId + "|" + e.frames);
                if (pass) {
                    run = this.saveRun(track, week, e, pass, "proxy");
                } else if (e.id <= board.cutoff) {
                    run = this.saveRun(track, week, e, "pending", "legacy");
                    this.enqueue(e.id, track, week, e, null);
                    queued = true;
                } else {
                    run = this.saveRun(track, week, e, "invalid", "outside", "not-uploaded-here");
                }
            }
            const held = board.holds.has(e.userId + "|" + e.frames) || board.holds.has("#" + e.id);
            if (held || board.bans.has(e.userId) || run.state === "invalid" || (run.state === "pending" && run.source !== "legacy")) blocked.push(e.id);
        }
        const top = entries.reduce((max, e) => (Number.isSafeInteger(e.id) && e.id > max ? e.id : max), board.top);
        if (top > board.top) {
            board.top = top;
            this.sql.exec("UPDATE boards SET top = ? WHERE track = ?", top, track);
            this.touch(track);
        }
        if (queued) await this.kick();
        return { blocked, reverts: board.reverts };
    }

    // Saved to KV when it has changed: per board, the newest run seen, the runs to hide, the lobby holds,
    // and valid runs newer than the newest seen; each track's week; and the WR holders Accounts knows
    // (wrs, passed in by the Worker's cron). Leaderboards read it first, and fall back on it while
    // Durable Objects are refused.
    async saveSnapshot(wrs) {
        this.wrsText ??= (await this.ctx.storage.get("snapshotWrs")) ?? "{}";
        if (wrs && typeof wrs === "object") {
            const text = JSON.stringify(wrs);
            if (text !== this.wrsText) {
                this.wrsText = text;
                await this.ctx.storage.put("snapshotWrs", text);
                this.touch("");
            }
        }
        if (!this.env.FALLBACK) return { saved: false };
        // Taken off the list before anything is awaited, so a change made meanwhile marks its track again.
        const dirty = this.sql.exec("DELETE FROM snap_dirty RETURNING track").toArray().map((r) => r.track);
        if (!dirty.length) return { saved: false };
        this.dirty.clear();
        try {
            for (const track of dirty) if (track) this.snapshotPart(track);
            const tracks = {};
            for (const r of this.sql.exec("SELECT track, part FROM snap_tracks")) tracks[r.track] = JSON.parse(r.part);
            const weeks = Object.fromEntries((await this.trackWeeks()).map(([id, week]) => [id, week]));
            const wrsSaved = JSON.parse(this.wrsText);
            const body = JSON.stringify({ tracks, weeks, wrs: wrsSaved });
            const hash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)));
            if (hash === await this.ctx.storage.get("snapshotHash")) return { saved: false };
            await this.env.FALLBACK.put(SNAPSHOT_KEY, JSON.stringify({ at: Date.now(), tracks, weeks, wrs: wrsSaved }));
            await this.ctx.storage.put("snapshotHash", hash);
            return { saved: true, bytes: body.length };
        } catch (err) {
            for (const track of dirty) this.touch(track);
            throw err;
        }
    }

    // One board's part: the newest run seen, the runs to hide, the lobby holds, valid runs newer than
    // the newest seen, and runs set during an outage and uploaded after it ([id, tie id, achieved,
    // nickname, frames, week]).
    snapshotPart(track) {
        const board = this.sql.exec("SELECT MAX(cutoff, COALESCE(top, 0)) AS top FROM boards WHERE track = ?", track).toArray()[0];
        const part = { top: board?.top ?? 0, blocked: [], holds: [], ok: [] };
        const okSince = Date.now() - SNAPSHOT_OK_WINDOW_MS;
        for (const r of this.sql.exec("SELECT id, week, nickname, frames, state, source, at, achieved, tie_id FROM runs WHERE track = ?", track)) {
            if (r.state === "invalid" || (r.state === "pending" && r.source !== "legacy")) part.blocked.push(r.id);
            else if (r.state === "valid" && r.at > okSince && r.id > part.top) part.ok.push(r.id);
            if (r.achieved != null && r.state !== "invalid") {
                (part.late ??= []).push([r.id, r.tie_id ?? r.id, r.achieved, r.nickname ?? "", r.frames, r.week]);
            }
        }
        for (const r of this.sql.exec("SELECT user_id, frames, upload_id FROM lobby_runs WHERE track = ? AND state IN ('review', 'hidden')", track)) {
            part.holds.push(...this.holdKeys(r));
        }
        const reverts = this.revertRows(track);
        if (reverts.length) part.reverts = reverts;
        const bans = this.sql.exec("SELECT user_id FROM track_bans WHERE track = ?", track).toArray().map((r) => r.user_id);
        if (bans.length) part.bans = bans;
        const empty = !board && !part.blocked.length && !part.ok.length && !part.holds.length && !part.late && !bans.length;
        if (empty) this.sql.exec("DELETE FROM snap_tracks WHERE track = ?", track);
        else this.sql.exec("INSERT INTO snap_tracks (track, part) VALUES (?, ?) ON CONFLICT(track) DO UPDATE SET part = excluded.part", track, JSON.stringify(part));
    }

    payload(track) {
        if (this.payloads.has(track)) return this.payloads.get(track);
        const row = this.sql.exec("SELECT payload FROM tracks WHERE id = ?", track).toArray()[0];
        const payload = row ? JSON.parse(row.payload) : null;
        if (payload) this.payloads.set(track, payload);
        return payload;
    }

    // Before a submission is checked: a run already rejected is refused without replaying it.
    async prepareSubmit(track, key, userId) {
        const rejected = this.sql.exec("SELECT 1 FROM rejects WHERE key = ?", key).toArray().length > 0;
        if (rejected) {
            this.sql.exec("UPDATE rejects SET attempts = attempts + 1, last = ? WHERE key = ?", Date.now(), key);
            return { rejected: true, payload: null };
        }
        const revert = this.sql.exec("SELECT hidden_frames, frames FROM reverts WHERE track = ? AND user_id = ?", track, userId ?? "").toArray()[0] ?? null;
        const banned = this.sql.exec("SELECT 1 FROM track_bans WHERE track = ? AND user_id = ?", track, userId ?? "").toArray().length > 0;
        return { rejected: false, payload: this.payload(track), revert, banned };
    }

    async reject(r) {
        const now = Date.now();
        this.sql.exec(`INSERT INTO rejects (key, track, week, user_id, nickname, frames, reason, first, last, attempts, recording)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1, last = excluded.last`,
            r.key, r.track, r.week, r.userId, r.nickname, r.frames, r.reason, now, now, r.recording ?? null);
        this.sql.exec(`UPDATE rejects SET recording = NULL WHERE recording IS NOT NULL AND last <
            (SELECT last FROM rejects WHERE recording IS NOT NULL ORDER BY last DESC LIMIT 1 OFFSET ?)`, REJECT_RECORDINGS);
    }

    keepRecording(track, userId, id, recording, carStyle) {
        if (!userId || !recording) return;
        this.sql.exec(`INSERT INTO run_recordings (track, user_id, id, recording, car_style) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(track, user_id, id) DO UPDATE SET recording = excluded.recording, car_style = excluded.car_style`,
            track, userId, id, recording, carStyle ?? null);
        this.sql.exec(`DELETE FROM run_recordings WHERE track = ? AND user_id = ? AND id <=
            (SELECT id FROM run_recordings WHERE track = ? AND user_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)`,
            track, userId, track, userId, RECORDINGS_PER_PLAYER);
    }


    // Called before the run is sent upstream. state is "valid", or "pending" when the track
    // hasn't been synced yet and the run will be checked once it is.
    async expect(r) {
        this.sql.exec(`INSERT INTO passes (track, user_id, frames, state, at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(track, user_id, frames) DO UPDATE SET state = excluded.state, at = excluded.at`,
            r.track, r.userId, r.frames, r.state, Date.now());
        this.boards.get(r.track)?.passes.set(r.userId + "|" + r.frames, r.state);
    }

    async confirm(r) {
        const entry = { id: r.uploadId, userId: r.userId, nickname: r.nickname, frames: r.frames };
        // Upstream can answer an upload with a run it already has, which must not put a hidden run back up.
        if (this.sql.exec("SELECT 1 FROM runs WHERE id = ? AND source = 'owner'", r.uploadId ?? 0).toArray().length) return;
        if (Number.isSafeInteger(r.uploadId) && r.uploadId > 0) {
            const now = Date.now();
            this.saveRun(r.track, r.week, entry, r.state, "proxy", null, now, r);
            let flags = r.flags;
            const trips = this.recentTrips(r.userId);
            if (trips.length) {
                let f = {};
                try {
                    f = flags ? JSON.parse(flags) : {};
                } catch {}
                f.tw = trips.join(",");
                flags = JSON.stringify(f);
            }
            // A macro or a tripwire is flagged even on a first finish.
            if (flags && (r.macro || trips.length || !this.firstOnTrack(r.track, r.userId, r.uploadId))) this.sql.exec("UPDATE runs SET flags = ? WHERE id = ?", flags, r.uploadId);
            this.keepRecording(r.track, r.userId, r.uploadId, r.keep, r.carStyle);
            // Beat the hidden run: Kodub dropped it, so there is nothing left to stand in for.
            const gone = this.sql.exec("DELETE FROM reverts WHERE track = ? AND user_id = ? AND hidden_id != ?", r.track, r.userId ?? "", r.uploadId);
            if (gone.rowsWritten > 0) {
                this.boards.delete(r.track);
                this.touch(r.track);
            }
            if (Number.isSafeInteger(r.achieved) && r.achieved < now) this.backdate(r, now);
        }
        if (r.state === "pending") {
            this.enqueue(Number.isSafeInteger(r.uploadId) ? r.uploadId : null, r.track, r.week, entry, r.recording);
            await this.kick();
        }
    }

    // A run uploaded late but set at r.achieved goes ahead of every equal time set after it. Upload ids only
    // grow with time, so it takes the place of the earliest such run (tie_id) and orders by achieved within it.
    backdate(r, now) {
        const row = this.sql.exec(`SELECT MIN(COALESCE(tie_id, id)) AS tie FROM runs WHERE track = ? AND frames = ?
            AND id != ? AND COALESCE(user_id, '') != ? AND state != 'invalid' AND COALESCE(achieved, uploaded, 0) > ?`,
            r.track, r.frames, r.uploadId, r.userId ?? "", r.achieved).one();
        const tie = Number.isSafeInteger(row.tie) && row.tie < r.uploadId ? row.tie : r.uploadId;
        this.sql.exec("UPDATE runs SET achieved = ?, tie_id = ? WHERE id = ?", r.achieved, tie, r.uploadId);
        this.touch(r.track);
    }

    async kick() {
        if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 100);
    }

    async fetchRecordings(ids) {
        const found = new Map();
        if (!ids.length) return found;
        const upstream = this.env.UPSTREAM || "https://vps.kodub.com";
        const origin = this.env.UPSTREAM_ORIGIN || "https://www.kodub.com";
        const url = new URL("/v6/recordings", upstream);
        url.searchParams.set("version", "0.6.2");
        url.searchParams.set("ids", ids.join(","));
        const response = await fetch(url.toString(), { headers: { Origin: origin, Referer: origin + "/" } });
        if (!response.ok) throw new Error("recordings " + response.status);
        const list = await response.json();
        if (!Array.isArray(list)) throw new Error("recordings: not a list");
        ids.forEach((id, i) => found.set(id, typeof list[i]?.recording === "string" ? list[i].recording : null));
        return found;
    }

    finish(item, result) {
        this.touch(item.track);
        const state = result.valid ? "valid" : "invalid";
        if (item.run_id != null) {
            this.sql.exec("UPDATE runs SET state = ?, reason = ?, at = ? WHERE id = ?", state, result.reason ?? null, Date.now(), item.run_id);
            const run = this.boards.get(item.track)?.runs.get(item.run_id);
            if (run) run.state = state;
        }
        if (item.user_id) {
            if (result.valid) {
                this.sql.exec("UPDATE passes SET state = 'valid' WHERE track = ? AND user_id = ? AND frames = ?", item.track, item.user_id, item.frames);
            } else {
                this.sql.exec("DELETE FROM passes WHERE track = ? AND user_id = ? AND frames = ?", item.track, item.user_id, item.frames);
            }
            const passes = this.boards.get(item.track)?.passes;
            const key = item.user_id + "|" + item.frames;
            if (passes?.has(key)) result.valid ? passes.set(key, "valid") : passes.delete(key);
        }
        this.sql.exec("DELETE FROM queue WHERE qid = ?", item.qid);
    }

    async alarm() {
        const items = this.sql.exec(`SELECT * FROM queue WHERE track IN (SELECT id FROM tracks)
            ORDER BY qid LIMIT ?`, CHECK_BATCH).toArray();
        if (!items.length) return;
        let recordings;
        try {
            recordings = await this.fetchRecordings(items.filter((i) => i.recording == null && i.run_id != null).map((i) => i.run_id));
        } catch (err) {
            console.error("anti-cheat: fetching recordings failed:", err && err.message);
            await this.ctx.storage.setAlarm(Date.now() + RETRY_MS);
            return;
        }
        const checker = this.env.RUN_CHECKER.get(this.env.RUN_CHECKER.idFromName("main"));
        for (const item of items) {
            const recording = item.recording ?? recordings.get(item.run_id) ?? null;
            const result = recording == null
                ? { valid: false, reason: "no-recording" }
                : await checker.check(this.payload(item.track), recording, item.frames);
            this.finish(item, result);
        }
        await this.ctx.storage.setAlarm(Date.now() + 50);
    }

    // [track id, week] for every synced NSWS track.
    async trackWeeks() {
        this.weeks ??= this.sql.exec("SELECT id, week FROM tracks").toArray().map((r) => [r.id, r.week]);
        return this.weeks;
    }

    async putTracks(tracks) {
        const now = Date.now();
        this.weeks = null;
        this.touch("");
        for (const t of tracks) {
            this.sql.exec(`INSERT INTO tracks (id, week, payload, updated) VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET week = excluded.week, payload = excluded.payload, updated = excluded.updated`,
                t.id, t.week, JSON.stringify(t.payload), now);
            this.payloads.delete(t.id);
        }
        await this.kick();
        return { stored: tracks.length };
    }

    holdKeys(row) {
        const keys = [];
        if (row.user_id) keys.push(row.user_id + "|" + row.frames);
        if (row.upload_id != null) keys.push("#" + row.upload_id);
        return keys;
    }

    unhold(row) {
        this.touch(row.track);
        const holds = this.boards.get(row.track)?.holds;
        if (holds) for (const key of this.holdKeys(row)) holds.delete(key);
    }

    async lobbyRecording(id) {
        const row = this.sql.exec("SELECT track, nickname, frames, car_style, recording FROM lobby_runs WHERE id = ?", id).toArray()[0];
        return row?.recording ? { track: row.track, nickname: row.nickname, frames: row.frames, carStyle: row.car_style, recording: row.recording } : null;
    }

    // "verified" keeps the run up; "hidden" takes it off the boards like a failed replay.
    async lobbyVerdict(id, verdict) {
        const row = this.sql.exec("SELECT * FROM lobby_runs WHERE id = ?", id).toArray()[0];
        if (!row || (verdict !== "verified" && verdict !== "hidden")) return { ok: false };
        this.sql.exec("UPDATE lobby_runs SET state = ?, recording = NULL, at = ? WHERE id = ?", verdict, Date.now(), id);
        this.touch(row.track);
        if (verdict === "verified") this.unhold(row);
        if (verdict === "hidden") {
            if (row.upload_id != null) {
                this.saveRun(row.track, row.week, { id: row.upload_id, userId: row.user_id, nickname: row.nickname, frames: row.frames },
                    "invalid", "lobby", "owner-hidden");
            }
            if (row.user_id) {
                this.sql.exec("DELETE FROM passes WHERE track = ? AND user_id = ? AND frames = ?", row.track, row.user_id, row.frames);
                this.boards.get(row.track)?.passes.delete(row.user_id + "|" + row.frames);
            }
        }
        return { ok: true };
    }

    // Every lobby PB still waiting, not only the ones the dashboard lists.
    async lobbyVerifyAll() {
        const rows = this.sql.exec("SELECT * FROM lobby_runs WHERE state = 'review'").toArray();
        if (!rows.length) return { verified: 0 };
        this.sql.exec("UPDATE lobby_runs SET state = 'verified', recording = NULL, at = ? WHERE state = 'review'", Date.now());
        for (const row of rows) this.unhold(row);
        return { verified: rows.length };
    }

    // Any run on a board, whatever its checks said; Allow undoes it. The player drops back to their best
    // run left. A run still waiting for its replay is taken out of the queue, or a pass would put it back up.
    async hide(track, week, entry) {
        const shown = entry.id >= REVERT_ID_BASE;
        const id = shown ? entry.id - REVERT_ID_BASE : entry.id;
        this.saveRun(track, week, { ...entry, id }, "invalid", "owner", "owner-picked");
        this.sql.exec("DELETE FROM queue WHERE run_id = ?", id);
        if (entry.userId) {
            this.sql.exec("DELETE FROM passes WHERE track = ? AND user_id = ? AND frames = ?", track, entry.userId, entry.frames);
            const held = this.sql.exec("SELECT hidden_id, hidden_frames FROM reverts WHERE track = ? AND user_id = ?", track, entry.userId).toArray()[0];
            if (shown && held) this.reseat(track, entry.userId, held.hidden_id, held.hidden_frames);
            else if (!shown) this.reseat(track, entry.userId, id, entry.frames);
        }
        this.boards.delete(track);
        return { ok: true };
    }

    reseat(track, userId, hiddenId, hiddenFrames) {
        const best = this.sql.exec(`SELECT id, frames FROM runs WHERE track = ? AND user_id = ? AND id != ? AND frames > ?
            AND (state = 'valid' OR (state = 'pending' AND source = 'legacy')) ORDER BY frames, id LIMIT 1`, track, userId, hiddenId, hiddenFrames).toArray()[0];
        const kept = best && this.sql.exec("SELECT 1 FROM run_recordings WHERE track = ? AND user_id = ? AND id = ?", track, userId, best.id).toArray().length ? 1 : 0;
        this.sql.exec(`INSERT INTO reverts (track, user_id, hidden_id, hidden_frames, run_id, frames, has_recording) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(track, user_id) DO UPDATE SET hidden_id = excluded.hidden_id, hidden_frames = excluded.hidden_frames,
                run_id = excluded.run_id, frames = excluded.frames, has_recording = excluded.has_recording`,
            track, userId, hiddenId, hiddenFrames, best?.id ?? null, best?.frames ?? null, kept);
        this.touch(track);
    }

    // A reverted player's run slower than the hidden one: Kodub would keep the hidden run and drop this, so it
    // is stored here. Answers null for anything that isn't a new best.
    async heldRun(r) {
        const revert = this.sql.exec("SELECT * FROM reverts WHERE track = ? AND user_id = ?", r.track, r.userId).toArray()[0];
        if (!revert || r.frames <= revert.hidden_frames || (revert.frames != null && r.frames >= revert.frames)) return null;
        const last = this.sql.exec("SELECT MAX(id) AS id FROM runs WHERE id >= ?", HELD_RUN_BASE).one().id;
        const id = (last ?? HELD_RUN_BASE) + 1;
        this.saveRun(r.track, r.week, { id, userId: r.userId, nickname: r.nickname, frames: r.frames }, "valid", "held", null, Date.now(), r);
        this.keepRecording(r.track, r.userId, id, r.keep, r.carStyle);
        this.reseat(r.track, r.userId, revert.hidden_id, revert.hidden_frames);
        this.boards.delete(r.track);
        return REVERT_ID_BASE + id;
    }

    // A reverted PB's replay, for /v6/recordings. Only runs standing in on a board: the rest of the table
    // includes the live week's runs, which stay secret.
    async revertRecordings(ids) {
        const found = {};
        for (const id of ids) {
            const row = this.sql.exec(`SELECT k.recording, k.car_style, v.frames FROM reverts v JOIN run_recordings k
                ON k.track = v.track AND k.user_id = v.user_id AND k.id = v.run_id WHERE v.run_id = ?`, id).toArray()[0];
            if (row) found[id] = { recording: row.recording, frames: row.frames, verifiedState: 0, carStyle: row.car_style ?? "" };
        }
        return found;
    }

    // The owner's input export: a run kept here, else whatever Kodub still has.
    async runRecording(id) {
        const runId = id >= REVERT_ID_BASE ? id - REVERT_ID_BASE : id;
        const run = this.sql.exec("SELECT track, user_id FROM runs WHERE id = ?", runId).toArray()[0];
        const kept = run && this.sql.exec("SELECT recording FROM run_recordings WHERE track = ? AND user_id = ? AND id = ?", run.track, run.user_id ?? "", runId).toArray()[0];
        if (kept) return kept.recording;
        if (runId >= HELD_RUN_BASE) return null;
        return (await this.fetchRecordings([runId])).get(runId) ?? null;
    }

    // Everything kept for one player on one track, for the owner's Compare runs. Only read when asked for.
    async playerRuns(track, userId) {
        return {
            kept: this.sql.exec("SELECT id, recording, car_style FROM run_recordings WHERE track = ? AND user_id = ?", track, userId).toArray(),
            rejected: this.sql.exec("SELECT frames, reason, last, recording FROM rejects WHERE user_id = ? AND track = ? AND recording IS NOT NULL", userId, track).toArray(),
        };
    }

    async rejectRecording(key) {
        return this.sql.exec("SELECT recording FROM rejects WHERE key = ?", key).toArray()[0]?.recording ?? null;
    }

    async banFromTrack(track, userId, nickname, on) {
        if (on) {
            this.sql.exec(`INSERT INTO track_bans (track, user_id, nickname, at) VALUES (?, ?, ?, ?)
                ON CONFLICT(track, user_id) DO UPDATE SET nickname = excluded.nickname, at = excluded.at`, track, userId, nickname, Date.now());
        } else {
            this.sql.exec("DELETE FROM track_bans WHERE track = ? AND user_id = ?", track, userId);
        }
        this.boards.delete(track);
        this.touch(track);
        return { ok: true };
    }

    // What the owner's Check run sheet shows about one run and its player.
    async inspect(id, track, userId) {
        const runId = id >= REVERT_ID_BASE ? id - REVERT_ID_BASE : id;
        const history = userId ? this.sql.exec(`SELECT id, frames, state, source, reason, at, uploaded, driven_ms, tries, played_s
            FROM runs WHERE track = ? AND user_id = ? ORDER BY frames, id LIMIT 60`, track, userId).toArray() : [];
        const rejects = userId ? this.sql.exec("SELECT track, frames, reason, last, attempts FROM rejects WHERE user_id = ? ORDER BY last DESC LIMIT 200", userId).toArray() : [];
        const hidden = userId ? this.sql.exec("SELECT COUNT(*) AS n FROM runs WHERE state = 'invalid' AND user_id = ?", userId).one().n : 0;
        const lobby = this.sql.exec("SELECT lobby, state FROM lobby_runs WHERE upload_id = ?", runId).toArray()[0] ?? null;
        const banned = userId ? this.sql.exec("SELECT 1 FROM track_bans WHERE track = ? AND user_id = ?", track, userId).toArray().length > 0 : false;
        const kept = userId ? this.sql.exec("SELECT 1 FROM run_recordings WHERE track = ? AND user_id = ? AND id = ?", track, userId, runId).toArray().length > 0 : false;
        const trips = userId ? this.markServed(this.sql.exec("SELECT * FROM tripwires WHERE user_id = ? ORDER BY last DESC", userId).toArray()) : [];
        return {
            runId, history, hidden, lobby, banned, kept, trips,
            recording: await this.runRecording(id).catch(() => null),
            run: this.sql.exec("SELECT * FROM runs WHERE id = ?", runId).toArray()[0] ?? null,
            rejects: { total: rejects.reduce((n, r) => n + r.attempts, 0), runs: rejects.length, thisTrack: rejects.filter((r) => r.track === track).length, latest: rejects[0] ?? null },
        };
    }

    // The owner's marks on a board: runs flagged for their inputs, and runs set on a steering wheel or steering stick.
    ownerMarks(track) {
        const ids = (sql) => this.sql.exec(sql, track).toArray().map((r) => r.id);
        return {
            flagged: ids("SELECT id FROM runs WHERE track = ? AND flags != ''"),
            wheel: ids("SELECT id FROM wheel_runs WHERE track = ? AND stick = 0"),
            stick: ids("SELECT id FROM wheel_runs WHERE track = ? AND stick = 1"),
        };
    }

    noteWheel(id, track, ok, stick = false) {
        this.sql.exec("INSERT OR REPLACE INTO wheel_runs (id, track, ok, stick) VALUES (?, ?, ?, ?)", id, track, ok ? 1 : 0, stick ? 1 : 0);
    }

    // Game files a page reported that no site has been seen serving: fetches that site's copy, past every cache, and
    // compares. Every hash fetched is kept, so pages still on an older version (or already on a newer one) pass.
    async checkFiles(base, files) {
        const known = [], mismatched = [];
        const now = Date.now();
        this.served ??= new Map();
        for (const [file, hash] of files) {
            if (this.sql.exec("SELECT 1 FROM site_files WHERE hash = ? AND file = ?", hash, file).toArray().length) {
                known.push([file, hash]);
                continue;
            }
            const at = base + file;
            let served = this.served.get(at);
            if (!served || now - served.at > SERVED_TTL_MS) {
                try {
                    const r = await fetch(at + "?nswsfiles=" + now, { headers: { "Cache-Control": "no-cache" } });
                    if (!r.ok) continue;
                    served = { hash: await fileHash(await r.arrayBuffer()), at: now };
                } catch {
                    continue;
                }
                this.served.set(at, served);
                this.sql.exec("INSERT OR IGNORE INTO site_files (hash, file, first) VALUES (?, ?, ?)", served.hash, file, now);
            }
            if (served.hash === hash) known.push([file, hash]);
            else mismatched.push({ file, hash, served: served.hash });
        }
        return { known, mismatched };
    }

    async trip(r) {
        const now = Date.now();
        let rows = this.sql.exec("SELECT COUNT(*) AS c FROM tripwires WHERE user_id = ?", r.userId).one().c;
        for (const e of r.events) {
            const exists = this.sql.exec("SELECT 1 FROM tripwires WHERE user_id = ? AND dkey = ?", r.userId, e.dkey).toArray().length > 0;
            if (!exists && rows >= TRIP_ROWS_PER_PLAYER) continue;
            if (!exists) rows++;
            this.sql.exec(`INSERT INTO tripwires (user_id, dkey, kind, detail, track, ref, nickname, client, site, first, last, n)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, dkey) DO UPDATE SET detail = excluded.detail, nickname = COALESCE(excluded.nickname, nickname),
                    client = excluded.client, site = excluded.site, last = excluded.last, n = MIN(n + excluded.n, 1000000)`,
                r.userId, e.dkey, e.k, e.d, e.tr ?? null, e.ref ?? null, r.nickname ?? null, r.client, r.site, now, now, e.n);
        }
        return { ok: true };
    }

    // A files row whose hash a site has since been seen serving was a page on another version, not an edit.
    markServed(rows) {
        for (const row of rows) {
            if (row.kind !== "files" || !row.ref) continue;
            const [file, hash] = row.ref.split("|");
            row.served = pastFile(file, hash) || this.sql.exec("SELECT 1 FROM site_files WHERE hash = ? AND file = ?", hash, file).toArray().length > 0;
        }
        return rows;
    }

    recentTrips(userId) {
        if (!userId) return [];
        const rows = this.sql.exec("SELECT kind, ref, detail FROM tripwires WHERE user_id = ? AND last > ?", userId, Date.now() - TRIP_RECENT_MS).toArray();
        return [...new Set(this.markServed(rows).filter((row) => !row.served && !softTrip(row.kind, row.detail)).map((row) => row.kind))];
    }

    async forgetTrips(userId) {
        this.sql.exec("DELETE FROM tripwires WHERE user_id = ?", userId);
        return { ok: true };
    }

    // The owner looked and it's fine. A run is only flagged once, so this stays.
    unflag(id) {
        this.sql.exec("UPDATE runs SET flags = '' WHERE id = ?", id);
        return { ok: true };
    }

    // Looks at the next few runs from before flags existed. The page calls this until done. Only a flagged run gets
    // a write, and the place is kept in one key, so a scan writes about one row a step however clean the runs are.
    async scanFlags() {
        const after = (await this.ctx.storage.get(FLAG_SCAN_KEY)) ?? 0;
        const rows = this.sql.exec("SELECT id, track, user_id, frames, flags, source, state, driven_ms, tries FROM runs WHERE id > ? ORDER BY id LIMIT ?", after, SCAN_RUNS).toArray();
        const todo = rows.filter((r) => r.flags == null && r.source !== "owner" && r.state !== "invalid" && r.id < HELD_RUN_BASE);
        const reads = [];
        for (let i = 0; i < todo.length; i += CHECK_BATCH) reads.push(this.fetchRecordings(todo.slice(i, i + CHECK_BATCH).map((r) => r.id)));
        const found = new Map((await Promise.all(reads)).flatMap((part) => [...part]));
        let flagged = 0;
        for (const r of todo) {
            const recording = found.get(r.id);
            const flags = recording ? await inputFlags(recording, r.frames, { drivenMs: r.driven_ms, tries: r.tries }).catch(() => "") : "";
            if (!flags || this.firstOnTrack(r.track, r.user_id, r.id)) continue;
            this.sql.exec("UPDATE runs SET flags = ? WHERE id = ?", flags, r.id);
            flagged++;
        }
        if (rows.length) await this.ctx.storage.put(FLAG_SCAN_KEY, rows[rows.length - 1].id);
        return { done: rows.length < SCAN_RUNS, scanned: rows.length, flagged };
    }

    async approve(id) {
        const row = this.sql.exec("SELECT track, user_id FROM runs WHERE id = ?", id).toArray()[0];
        if (!row) return { ok: false };
        this.sql.exec("UPDATE runs SET state = 'valid', source = 'approved', reason = NULL, at = ? WHERE id = ?", Date.now(), id);
        this.touch(row.track);
        this.sql.exec("DELETE FROM queue WHERE run_id = ?", id);
        for (const held of this.sql.exec("SELECT * FROM lobby_runs WHERE upload_id = ?", id).toArray()) this.unhold(held);
        this.sql.exec("UPDATE lobby_runs SET state = 'verified', recording = NULL WHERE upload_id = ?", id);
        const run = this.boards.get(row.track)?.runs.get(id);
        if (run) Object.assign(run, { state: "valid", source: "approved" });
        const revert = this.sql.exec("SELECT hidden_id, hidden_frames FROM reverts WHERE track = ? AND user_id = ?", row.track, row.user_id ?? "").toArray()[0];
        if (revert?.hidden_id === id) this.sql.exec("DELETE FROM reverts WHERE track = ? AND user_id = ?", row.track, row.user_id);
        else if (revert) this.reseat(row.track, row.user_id, revert.hidden_id, revert.hidden_frames);
        this.boards.delete(row.track);
        return { ok: true, track: row.track };
    }

    async summary() {
        const tracks = this.sql.exec("SELECT id, week, updated FROM tracks ORDER BY week, id").toArray();
        const tallies = new Map(this.sql.exec("SELECT k, n FROM tallies").toArray().map((r) => [r.k, r.n]));
        const counts = [];
        const lobbyCounts = [];
        for (const [k, n] of tallies) {
            const [kind, a, b] = k.split("|");
            if (n > 0 && kind === "run") counts.push({ source: a, state: b, n });
            if (n > 0 && kind === "lobby") lobbyCounts.push({ state: a, n });
        }
        const queue = this.sql.exec(`SELECT COUNT(*) AS n,
                COALESCE(SUM(CASE WHEN track IN (SELECT id FROM tracks) THEN 0 ELSE 1 END), 0) AS waiting
            FROM queue`).one();
        const rejects = this.sql.exec(`SELECT key, track, week, user_id, nickname, frames, reason, first, last, attempts,
            recording IS NOT NULL AS has_recording FROM rejects ORDER BY last DESC LIMIT ?`, LOG_LIMIT).toArray();
        const trackBans = this.sql.exec("SELECT track, user_id, nickname, at FROM track_bans ORDER BY at DESC LIMIT ?", LOG_LIMIT).toArray();
        const rejectTotals = { runs: tallies.get("rejects") ?? 0, attempts: tallies.get("reject_attempts") ?? 0 };
        const blocked = this.sql.exec(`SELECT id, track, week, user_id, nickname, frames, source, reason, at FROM runs
            WHERE state = 'invalid' ORDER BY at DESC LIMIT ?`, LOG_LIMIT).toArray();
        const boards = tallies.get("boards") ?? 0;
        const flagged = this.sql.exec(`SELECT id, track, week, user_id, nickname, frames, flags, uploaded, at FROM runs
            WHERE flags != '' AND state != 'invalid' ORDER BY at DESC LIMIT ?`, LOG_LIMIT).toArray();
        const lobby = this.sql.exec(`SELECT id, upload_id, track, week, user_id, nickname, frames, lobby, at FROM lobby_runs
            WHERE state = 'review' ORDER BY at DESC LIMIT ?`, LOG_LIMIT).toArray();
        const trips = this.markServed(this.sql.exec("SELECT * FROM tripwires ORDER BY last DESC LIMIT ?", TRIP_LIST).toArray());
        return { tracks, counts, queue, rejects, rejectTotals, blocked, flagged, boards, lobby, lobbyCounts, trackBans, trips };
    }
}

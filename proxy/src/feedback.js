// Feedback players send to the owner from the main menu: up to 200 words and a few images or videos.
// One instance ("global"). Only the owner reads it, through the admin routes in worker.js.

import { DurableObject } from "cloudflare:workers";

export const MAX_WORDS = 200;
export const MAX_FEEDBACK_CHARS = 2400;
export const MAX_FEEDBACK_FILES = 3;
// "Under 10 MB" as the page shows sizes (MB = 1024 * 1024).
export const MAX_FEEDBACK_FILE = 10 * 1024 * 1024 - 1;
export const MAX_FEEDBACK_BODY = MAX_FEEDBACK_FILES * MAX_FEEDBACK_FILE + 16384;
const MAX_NAME = 100;
const MAX_NICK = 32;
export const GAP_MS = 30 * 60_000;
// A whole school can share one address, so it gets a few more than one account does.
const PER_ADDRESS = 3;
const PER_DAY = 300;
// One address can't use up the whole day's box, or its file space.
const PER_ADDRESS_DAY = 12;
// SQLite refuses values over 2 MB.
const PART = 1_000_000;
// The free plan has 5 GB of Durable Object storage for everything.
const MAX_STORED = 1_000_000_000;
const LIST_PAGE = 30;
// Messages on a piece of feedback, like Race Control's on a submission.
export const MAX_MESSAGE = 500;
const THREAD = 60;
const REPLIES_IN_A_ROW = 3;
const REPLIES_PER_DAY = 20;
const INBOX = 5;
const MINE = 10;
const ID = /^[0-9A-Za-z]{12}$/;
const FILE_ID = /^[0-9A-Za-z]{12}-[0-2]$/;

export function wordCount(text) {
    return (String(text).trim().match(/\S+/g) ?? []).length;
}

// Keeps line breaks, unlike the chat's cleanText.
export function cleanFeedback(value) {
    if (typeof value !== "string") return "";
    return value.normalize("NFC")
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200c\u200e-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g, "")
        .replace(/(\p{M}{2})\p{M}+/gu, "$1")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function ascii(b, at, n) {
    return String.fromCharCode(...b.subarray(at, at + n));
}

// What an attachment is, from its bytes, or null if it isn't an image or video.
export function mediaType(b) {
    if (b.length < 12) return null;
    if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "image/png";
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a") return "image/gif";
    if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
    if (ascii(b, 4, 4) === "ftyp") {
        const brand = ascii(b, 8, 4);
        if (/^avi[fs]$/.test(brand)) return "image/avif";
        if (/^(heic|heix|mif1|msf1)$/.test(brand)) return "image/heic";
        if (brand === "qt  ") return "video/quicktime";
        if (/^M4[AB] /.test(brand)) return null;
        return "video/mp4";
    }
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
    return null;
}

// The upload body: a 4-byte big-endian header length, the header JSON, then each file's bytes in order.
export function readFeedbackBody(buffer) {
    const all = new Uint8Array(buffer);
    if (all.length < 4) return null;
    const headLength = new DataView(buffer).getUint32(0);
    if (headLength > 16000 || 4 + headLength > all.length) return null;
    let head;
    try {
        head = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + headLength)));
    } catch {
        return null;
    }
    if (!head || typeof head !== "object") return null;
    const sizes = Array.isArray(head.files) ? head.files.map((f) => f?.size) : [];
    if (sizes.length > MAX_FEEDBACK_FILES || !sizes.every((n) => Number.isSafeInteger(n) && n > 0)) return { head, error: "Bad request." };
    let at = 4 + headLength;
    const files = [];
    for (let i = 0; i < sizes.length; i++) {
        if (sizes[i] > MAX_FEEDBACK_FILE) return { head, error: "Each file has to be under 10 MB." };
        if (at + sizes[i] > all.length) return { head, error: "Bad request." };
        files.push({ name: String(head.files[i]?.name ?? "").replace(/^.*[\\/]/, "").slice(0, MAX_NAME), bytes: all.subarray(at, at + sizes[i]) });
        at += sizes[i];
    }
    if (at !== all.length) return { head, error: "Bad request." };
    return { head, files };
}

function randomId() {
    const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    const limit = 256 - (256 % alphabet.length);
    let out = "";
    while (out.length < 12) {
        for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < limit && out.length < 12) out += alphabet[b % alphabet.length];
    }
    return out;
}

const fail = (status, error, extra) => ({ status, error, ...extra });

function waitText(ms) {
    const mins = Math.max(1, Math.ceil(ms / 60_000));
    return `You can send feedback once every 30 minutes. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

export class Feedback extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        this.sql.exec(`CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, ip TEXT NOT NULL, nickname TEXT NOT NULL,
            text TEXT NOT NULL, client TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, files TEXT NOT NULL, size INTEGER NOT NULL)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS feedback_created ON feedback(created)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS feedback_unseen ON feedback(seen, created)");
        this.sql.exec("CREATE TABLE IF NOT EXISTS parts (fid TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (fid, part))");
        // When each account / browser / address last sent, for the 30-minute gap. Rows older than a day are dropped.
        this.sql.exec("CREATE TABLE IF NOT EXISTS senders (key TEXT PRIMARY KEY, at INTEGER NOT NULL, n INTEGER NOT NULL)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS senders_at ON senders(at)");
        // Running totals, so nothing has to add up the whole table: "bytes" stored, "day:<n>" sent that UTC day.
        this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)");
        // One row a message: who is "owner" or "player"; seen once the other side has read it.
        this.sql.exec(`CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, fb_id TEXT NOT NULL, user_id TEXT NOT NULL,
            who TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0)`);
        this.sql.exec("CREATE INDEX IF NOT EXISTS msgs_fb ON msgs(fb_id, id)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS msgs_user ON msgs(user_id, who, seen)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS msgs_unseen ON msgs(who, seen)");
        // "last" is the newest activity (the feedback or a message), so a reply brings old feedback back to the top.
        if (this.meta("schema") < 1) {
            this.ctx.storage.transactionSync(() => {
                this.sql.exec("ALTER TABLE feedback ADD COLUMN last INTEGER NOT NULL DEFAULT 0");
                this.sql.exec("UPDATE feedback SET last = created");
                this.sql.exec("INSERT INTO meta (k, v) VALUES ('schema', 1) ON CONFLICT (k) DO UPDATE SET v = 1");
            });
        }
        this.sql.exec("CREATE INDEX IF NOT EXISTS feedback_last ON feedback(last)");
        this.sql.exec("CREATE INDEX IF NOT EXISTS feedback_user ON feedback(user_id, last)");
    }

    first(query, ...args) {
        return this.sql.exec(query, ...args).toArray()[0] ?? null;
    }

    meta(k) {
        return this.first("SELECT v FROM meta WHERE k = ?", k)?.v ?? 0;
    }

    bump(k, by) {
        this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = v + ?", k, by, by);
    }

    // ms until this sender may send again (0 = now). An address may send PER_ADDRESS within one gap.
    waitFor(keys, now) {
        let wait = 0;
        for (const [key, max] of keys) {
            const row = this.first("SELECT at, n FROM senders WHERE key = ?", key);
            if (!row || now - row.at >= GAP_MS) continue;
            if (row.n >= max) wait = Math.max(wait, row.at + GAP_MS - now);
        }
        return wait;
    }

    async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/send") {
            const result = await this.send(request);
            return Response.json(result, { status: result.error ? result.status || 400 : 200 });
        }
        const m = /^\/file\/([0-9A-Za-z]{12}-[0-2])$/.exec(url.pathname);
        if (m) return this.file(m[1]);
        return new Response("Not found", { status: 404 });
    }

    async send(request) {
        const userId = request.headers.get("X-User") || "";
        const ip = request.headers.get("X-Ip") || "";
        const visitor = request.headers.get("X-Visitor") || "";
        const client = (request.headers.get("X-Client") || "").slice(0, 120);
        const read = readFeedbackBody(await request.arrayBuffer());
        if (!read) return fail(400, "Bad request.");
        if (read.error) return fail(400, read.error);
        const text = cleanFeedback(read.head.text);
        if (!text && !read.files.length) return fail(400, "Write something first.");
        if (wordCount(text) > MAX_WORDS) return fail(400, `Feedback can be up to ${MAX_WORDS} words.`);
        if (text.length > MAX_FEEDBACK_CHARS) return fail(400, "That's too long.");
        const nickname = cleanFeedback(String(read.head.nickname ?? "")).replace(/\s+/g, " ").slice(0, MAX_NICK) || "Player";

        const now = Date.now();
        const keys = [["u:" + userId, 1], ["i:" + ip, PER_ADDRESS]];
        if (/^[0-9a-f]{32}$/.test(visitor)) keys.push(["v:" + visitor, 1]);
        const wait = request.headers.get("X-Owner") ? 0 : this.waitFor(keys, now);
        if (wait) return fail(429, waitText(wait), { wait });
        const day = Math.floor(now / 86_400_000);
        if (this.meta("day:" + day) >= PER_DAY) return fail(429, "The feedback box is full for today. Try again tomorrow.");
        const ipDay = "ipd:" + day + ":" + ip;
        if (ip && !request.headers.get("X-Owner") && this.meta(ipDay) >= PER_ADDRESS_DAY) return fail(429, "That's a lot of feedback from your network today. Try again tomorrow.");

        const files = [];
        let size = 0;
        for (const f of read.files) {
            const type = mediaType(f.bytes);
            if (!type) return fail(400, `${f.name || "That file"} isn't an image or a video.`);
            files.push({ type, size: f.bytes.length, name: f.name });
            size += f.bytes.length;
        }
        if (size && this.meta("bytes") + size > MAX_STORED) return fail(507, "The feedback box has no room for files right now. Send it without them.");

        const id = randomId();
        this.ctx.storage.transactionSync(() => {
            read.files.forEach((f, i) => {
                for (let at = 0, part = 0; at < f.bytes.length; at += PART, part++) {
                    this.sql.exec("INSERT INTO parts (fid, part, data) VALUES (?, ?, ?)", id + "-" + i, part, f.bytes.slice(at, at + PART).buffer);
                }
            });
            this.sql.exec("INSERT INTO feedback (id, user_id, ip, nickname, text, client, created, files, size, last) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                id, userId, ip, nickname, text, client, now, JSON.stringify(files), size, now);
            for (const [key] of keys) {
                this.sql.exec(`INSERT INTO senders (key, at, n) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET
                    n = CASE WHEN ? - at >= ? THEN 1 ELSE n + 1 END, at = CASE WHEN ? - at >= ? THEN ? ELSE at END`, key, now, now, GAP_MS, now, GAP_MS, now);
            }
            if (size) this.bump("bytes", size);
            if (this.meta("day:" + day) === 0) this.sql.exec("DELETE FROM meta WHERE k LIKE 'day:%'");
            this.bump("day:" + day, 1);
            if (ip) this.bump(ipDay, 1);
            this.sql.exec("DELETE FROM meta WHERE k LIKE 'ipd:%' AND k NOT LIKE ?", "ipd:" + day + ":%");
            this.sql.exec("DELETE FROM senders WHERE at < ?", now - 86_400_000);
        });
        return { ok: true, next: now + GAP_MS };
    }

    // Newest activity first; listing marks the feedback and the players' replies in it read.
    list({ before }) {
        const rows = Number.isSafeInteger(before)
            ? this.sql.exec("SELECT * FROM feedback WHERE last < ? ORDER BY last DESC LIMIT ?", before, LIST_PAGE + 1).toArray()
            : this.sql.exec("SELECT * FROM feedback ORDER BY last DESC LIMIT ?", LIST_PAGE + 1).toArray();
        const more = rows.length > LIST_PAGE;
        const items = rows.slice(0, LIST_PAGE).map((r) => {
            const messages = this.thread(r.id);
            return {
                id: r.id,
                nickname: r.nickname,
                userId12: r.user_id.slice(0, 12),
                address: r.ip.slice(0, 8),
                text: r.text,
                client: r.client,
                created: r.created,
                last: r.last,
                seen: !!r.seen,
                files: JSON.parse(r.files).map((f, i) => ({ ...f, fid: r.id + "-" + i })),
                messages,
                replies: messages.filter((m) => m.who === "player" && !m.seen).length,
            };
        });
        for (const i of items) {
            if (!i.seen) this.sql.exec("UPDATE feedback SET seen = 1 WHERE id = ?", i.id);
            if (i.replies) this.sql.exec("UPDATE msgs SET seen = 1 WHERE fb_id = ? AND who = 'player' AND seen = 0", i.id);
        }
        return { items, more, unseen: this.unseen().unseen, stored: this.meta("bytes") };
    }

    unseen() {
        return { unseen: this.first("SELECT COUNT(*) AS n FROM feedback WHERE seen = 0").n + this.first("SELECT COUNT(*) AS n FROM msgs WHERE who = 'player' AND seen = 0").n };
    }

    thread(fbId) {
        const rows = this.sql.exec("SELECT who, text, at, seen FROM msgs WHERE fb_id = ? ORDER BY id DESC LIMIT ?", fbId, THREAD).toArray();
        return rows.reverse().map((m) => ({ who: m.who, text: m.text, at: m.at, seen: !!m.seen }));
    }

    adminMessage({ id, text }) {
        const row = ID.test(id ?? "") ? this.first("SELECT id, user_id FROM feedback WHERE id = ?", id) : null;
        if (!row) return fail(404, "That feedback was deleted.");
        const body = cleanFeedback(String(text ?? "")).slice(0, MAX_MESSAGE);
        if (!body) return fail(400, "Write a message first.");
        const now = Date.now();
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("INSERT INTO msgs (fb_id, user_id, who, text, at) VALUES (?, ?, 'owner', ?, ?)", row.id, row.user_id, body, now);
            this.sql.exec("UPDATE msgs SET seen = 1 WHERE fb_id = ? AND who = 'player' AND seen = 0", row.id);
            this.sql.exec("UPDATE feedback SET last = ?, seen = 1 WHERE id = ?", now, row.id);
        });
        return { messages: this.thread(row.id) };
    }

    // A player's feedback, for the page: the text it answers and the thread.
    view(r) {
        return { id: r.id, text: r.text, created: r.created, messages: this.thread(r.id) };
    }

    // Feedback with a message from the owner this player hasn't opened yet; the page asks when it loads.
    inbox({ userId }) {
        const ids = this.sql.exec("SELECT DISTINCT fb_id FROM msgs WHERE user_id = ? AND who = 'owner' AND seen = 0 LIMIT ?", userId, INBOX).toArray();
        const threads = [];
        for (const { fb_id } of ids) {
            const r = this.first("SELECT id, text, created FROM feedback WHERE id = ? AND user_id = ?", fb_id, userId);
            if (r) threads.push(this.view(r));
        }
        return { threads, sender: threads.length > 0 || !!this.first("SELECT 1 AS x FROM feedback WHERE user_id = ? LIMIT 1", userId) };
    }

    // The player's feedback that has messages, newest first.
    mine({ userId }) {
        const rows = this.sql.exec(`SELECT id, text, created FROM feedback WHERE user_id = ? AND id IN (SELECT fb_id FROM msgs WHERE user_id = ?)
            ORDER BY last DESC LIMIT ?`, userId, userId, MINE).toArray();
        return { threads: rows.map((r) => this.view(r)) };
    }

    seenBy({ userId, id }) {
        if (ID.test(id ?? "")) this.sql.exec("UPDATE msgs SET seen = 1 WHERE fb_id = ? AND user_id = ? AND who = 'owner' AND seen = 0", id, userId);
        return { ok: true };
    }

    reply({ userId, id, text }) {
        const row = ID.test(id ?? "") ? this.first("SELECT id FROM feedback WHERE id = ? AND user_id = ?", id, userId) : null;
        if (!row) return fail(404, "That feedback isn't there any more.");
        const body = cleanFeedback(String(text ?? "")).slice(0, MAX_MESSAGE);
        if (!body) return fail(400, "Write a reply first.");
        const last = this.sql.exec("SELECT who FROM msgs WHERE fb_id = ? ORDER BY id DESC LIMIT ?", row.id, REPLIES_IN_A_ROW).toArray();
        if (!last.some((m) => m.who === "owner")) {
            return fail(429, last.length ? "Race Control hasn't answered your last replies yet. Wait for an answer." : "You can reply once Race Control has written to you.");
        }
        const now = Date.now();
        const key = "rd:" + Math.floor(now / 86_400_000) + ":" + userId;
        if (this.meta(key) >= REPLIES_PER_DAY) return fail(429, "That's enough replies for today. Try again tomorrow.");
        this.ctx.storage.transactionSync(() => {
            this.sql.exec("DELETE FROM meta WHERE k LIKE 'rd:%' AND k NOT LIKE ?", "rd:" + Math.floor(now / 86_400_000) + ":%");
            this.bump(key, 1);
            this.sql.exec("INSERT INTO msgs (fb_id, user_id, who, text, at) VALUES (?, ?, 'player', ?, ?)", row.id, userId, body, now);
            this.sql.exec("UPDATE msgs SET seen = 1 WHERE fb_id = ? AND who = 'owner' AND seen = 0", row.id);
            this.sql.exec("UPDATE feedback SET last = ? WHERE id = ?", now, row.id);
        });
        return { messages: this.thread(row.id) };
    }

    file(fid) {
        if (!FILE_ID.test(fid)) return new Response("Not found", { status: 404 });
        const row = this.first("SELECT files FROM feedback WHERE id = ?", fid.slice(0, 12));
        const info = row ? JSON.parse(row.files)[Number(fid.slice(13))] : null;
        if (!info) return new Response("Not found", { status: 404 });
        const parts = this.sql.exec("SELECT data FROM parts WHERE fid = ? ORDER BY part", fid).toArray();
        const out = new Uint8Array(info.size);
        let at = 0;
        for (const p of parts) {
            const chunk = new Uint8Array(p.data);
            out.set(chunk, at);
            at += chunk.length;
        }
        return new Response(out, { headers: { "Content-Type": info.type } });
    }

    remove({ id }) {
        if (!ID.test(id ?? "")) return fail(404, "That feedback was already deleted.");
        const row = this.first("SELECT size FROM feedback WHERE id = ?", id);
        if (!row) return fail(404, "That feedback was already deleted.");
        this.ctx.storage.transactionSync(() => {
            for (let i = 0; i < MAX_FEEDBACK_FILES; i++) this.sql.exec("DELETE FROM parts WHERE fid = ?", id + "-" + i);
            this.sql.exec("DELETE FROM feedback WHERE id = ?", id);
            this.sql.exec("DELETE FROM msgs WHERE fb_id = ?", id);
            if (row.size) this.bump("bytes", -row.size);
        });
        return { ok: true };
    }
}

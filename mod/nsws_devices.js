// The main menu's account card and the Account screen (also in Garage, the Profile screen and the first-launch question):
// who you play as, and playing as the same profile on another device. The device that has the profile shows a code, as text, a QR and a link (#device=CODE). Both the code's id on the
// Worker and the key that encrypts the profile are worked out from the code, so the Worker can't read what it holds.
(function () {
    "use strict";
    // No 0 O 1 I L, and no B S Z, which look like 8 5 2 in the game's font. Those and 1 (like 7) are read as what they look like.
    const ALPHABET = "23456789ACDEFGHJKMNPQRTUVWXY";
    const LOOKALIKE = { B: "8", S: "5", Z: "2", 1: "7" };
    const CODE = new RegExp("^[" + ALPHABET + "]{8}$");
    const TOKEN = /^[0-9a-f]{64}$/;
    const ROUNDS = 200_000;
    const POLL_MS = 4000;
    const PAST_KEY = "nswsPastProfiles";
    const PAST_MAX = 3;
    const WELCOME_KEY = "nswsSignedIn";
    const QUEUE_KEY = "_nswsUploadQueue";
    const UNCLAIMED_KEY = "_nswsNameUnclaimed";
    const BACKUP_KEY = "_nswsBackupAsked";
    const RECORDS = "polytrack_v5_prod_record_";
    const GENERATED_NAME = /^[A-Z][a-z]+[A-Z][a-z]+\d\d$/;

    let linkCode = null;
    function readLink() {
        const m = /^#device=([^&]*)/i.exec(location.hash);
        if (!m) return false;
        history.replaceState(history.state, "", location.pathname + location.search);
        linkCode = m[1].toUpperCase();
        return true;
    }
    readLink();

    const store = {
        read(key) {
            try {
                return localStorage.getItem(key);
            } catch {
                return null;
            }
        },
        write(key, value) {
            try {
                null == value ? localStorage.removeItem(key) : localStorage.setItem(key, value);
            } catch {}
        }
    };
    const list = (key) => {
        try {
            const v = JSON.parse(store.read(key) || "[]");
            return Array.isArray(v) ? v : [];
        } catch {
            return [];
        }
    };

    // ---------- profiles ----------

    // { token, nickname, countryCode, carStyle } with the car as its saved text, or null when something is off.
    function cleanProfile(p) {
        if (!p || typeof p !== "object" || !TOKEN.test(p.token) || typeof p.nickname !== "string" || typeof p.carStyle !== "string") return null;
        const nickname = p.nickname.trim();
        if (!nickname || nickname.length > 100) return null;
        return { token: p.token, nickname, countryCode: /^[a-z]{2}$/.test(p.countryCode) ? p.countryCode : null, carStyle: p.carStyle };
    }
    function current() {
        const p = window.__nswsProfiles?.getCurrentUserProfile();
        return p ? { token: p.token, nickname: p.nickname, countryCode: p.countryCode ?? null, carStyle: p.carStyle.serialize() } : null;
    }
    const pastProfiles = () => list(PAST_KEY).map(cleanProfile).filter(Boolean).slice(0, PAST_MAX);
    const savePast = (profiles) => store.write(PAST_KEY, profiles.length ? JSON.stringify(profiles.slice(0, PAST_MAX)) : null);
    const banned = () => !!window.__nswsIsProfileBanned?.(current()?.token);

    // A new device's made-up profile that never finished a run isn't worth offering again.
    function used(profile) {
        try {
            return !GENERATED_NAME.test(profile.nickname) || Object.keys(localStorage).some((k) => k.startsWith(RECORDS));
        } catch {
            return true;
        }
    }

    const backedUp = (how) => store.write(BACKUP_KEY, how + ":" + Date.now());

    // Everything on the page belongs to the old account, so it reloads.
    function switchTo(profile) {
        const profiles = window.__nswsProfiles, slot = profiles.profileSlot, old = current(), before = pastProfiles();
        const Car = profiles.getCurrentUserProfile().carStyle.constructor;
        const put = (p) => profiles.createProfile(slot, p.token, p.nickname, p.countryCode, Car.deserializeSafe(p.carStyle));
        const past = before.filter((p) => p.token !== profile.token && p.token !== old.token);
        if (used(old)) past.unshift(old);
        savePast(past);
        try {
            profiles.deleteProfileSlot(slot);
            if (!put(profile) || profiles.getUserProfile(slot) == null || window.__nswsProfileToken() !== profile.token) throw new Error("Profile not saved");
        } catch (err) {
            // A banned profile can't be deleted, and the game has said so itself.
            if (window.__nswsProfileToken() !== old.token) put(old);
            savePast(before);
            throw err;
        }
        profiles.setProfileSlot(slot);
        store.write(QUEUE_KEY, null);
        store.write(UNCLAIMED_KEY, null);
        // It is on another device, or came from its key.
        backedUp("switched");
        try {
            sessionStorage.setItem(WELCOME_KEY, profile.nickname);
        } catch {}
        location.reload();
    }

    // ---------- codes ----------

    const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
    const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const pretty = (code) => code.slice(0, 4) + "-" + code.slice(4);

    function newCode() {
        let code = "";
        while (code.length < 8) {
            const b = crypto.getRandomValues(new Uint8Array(1))[0];
            if (b < 252) code += ALPHABET[b % 28];
        }
        return code;
    }
    async function keysOf(code) {
        const text = new TextEncoder();
        const base = await crypto.subtle.importKey("raw", text.encode(code), "PBKDF2", false, ["deriveBits"]);
        const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: text.encode("nsws-device-link"), iterations: ROUNDS }, base, 384));
        return { id: hex(bits.subarray(0, 16)), key: await crypto.subtle.importKey("raw", bits.subarray(16), "AES-GCM", false, ["encrypt", "decrypt"]) };
    }
    const call = (path, body) => window.__nswsAccounts.call("device/" + path, body);

    async function offer() {
        const profile = current();
        for (let attempt = 0; attempt < 3; attempt++) {
            const code = newCode(), { id, key } = await keysOf(code);
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(profile))));
            const data = new Uint8Array(iv.length + sealed.length);
            data.set(iv);
            data.set(sealed, iv.length);
            const answer = await call("offer", { userToken: profile.token, id, data: toBase64(data) });
            if (answer.ms) return { code, id, token: profile.token, until: Date.now() + answer.ms };
        }
        throw Object.assign(new Error("No free code"), { status: 0 });
    }
    async function take(code) {
        const { id, key } = await keysOf(code);
        const data = fromBase64((await call("take", { id })).data);
        const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.subarray(0, 12) }, key, data.subarray(12));
        const profile = cleanProfile(JSON.parse(new TextDecoder().decode(text)));
        if (!profile) throw Object.assign(new Error("Bad profile"), { status: 404 });
        return { profile, id };
    }

    // What the sending device calls this one.
    function deviceName() {
        const ua = navigator.userAgent || "";
        const has = (re) => re.test(ua);
        const kind = has(/iPhone|iPod/) ? "iPhone" : has(/iPad/) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iPad"
            : has(/Android/) ? (has(/Mobile/) ? "Android phone" : "Android tablet") : has(/CrOS/) ? "Chromebook" : has(/Windows/) ? "Windows PC"
            : has(/Mac/) ? "Mac" : has(/Linux/) ? "Linux PC" : "other device";
        const browser = has(/Electron/) ? "NSWS app" : has(/Edg/) ? "Edge" : has(/OPR|Opera/) ? "Opera" : has(/Firefox|FxiOS/) ? "Firefox" : has(/Chrome|CriOS/) ? "Chrome" : has(/Safari/) ? "Safari" : "";
        return kind + (browser ? " (" + browser + ")" : "");
    }

    // This copy of the site; the shared one when it isn't on the web (the code works on any of them).
    function siteUrl() {
        const local = location.protocol !== "https:";
        return local && window.__nswsShareBase && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? window.__nswsShareBase : location.origin + location.pathname.replace(/index\.html$/, "");
    }

    // ---------- QR: byte mode, error correction M, versions 1 to 10 ----------

    // Per version: error correction bytes a block, then [blocks, data bytes] groups.
    const QR_BLOCKS = [null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
    const QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
    const QR_MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
        (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2];

    function gfMul(a, b) {
        let r = 0;
        for (let i = 7; i >= 0; i--) {
            r = (r << 1) ^ ((r >>> 7) * 0x11d);
            if ((b >>> i) & 1) r ^= a;
        }
        return r;
    }
    function qrCorrection(data, n) {
        const poly = new Array(n).fill(0), out = new Array(n).fill(0);
        poly[n - 1] = 1;
        for (let i = 0, root = 1; i < n; i++, root = gfMul(root, 2))
            for (let j = 0; j < n; j++) poly[j] = gfMul(poly[j], root) ^ (poly[j + 1] ?? 0);
        for (const b of data) {
            const f = b ^ out.shift();
            out.push(0);
            poly.forEach((c, i) => (out[i] ^= gfMul(c, f)));
        }
        return out;
    }
    // Rows of booleans, true = dark.
    function qr(text) {
        const bytes = new TextEncoder().encode(text);
        const capacity = (v) => QR_BLOCKS[v].slice(1).reduce((n, [count, size]) => n + count * size, 0);
        let version = 1;
        while (version <= 10 && bytes.length * 8 + (version < 10 ? 12 : 20) > capacity(version) * 8) version++;
        if (version > 10) return null;
        const bits = [], push = (value, n) => {
            for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
        };
        push(4, 4);
        push(bytes.length, version < 10 ? 8 : 16);
        bytes.forEach((b) => push(b, 8));
        const room = capacity(version) * 8;
        push(0, Math.min(4, room - bits.length));
        while (bits.length % 8) bits.push(0);
        for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) push(pad, 8);
        const data = [];
        for (let i = 0; i < room; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));

        const [ecSize, ...groups] = QR_BLOCKS[version], blocks = [], out = [];
        let at = 0;
        for (const [count, size] of groups)
            for (let i = 0; i < count; i++) blocks.push(data.slice(at, (at += size)));
        const checks = blocks.map((b) => qrCorrection(b, ecSize));
        for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++) for (const b of blocks) i < b.length && out.push(b[i]);
        for (let i = 0; i < ecSize; i++) for (const c of checks) out.push(c[i]);

        const size = version * 4 + 17;
        const dark = Array.from({ length: size }, () => new Array(size).fill(false));
        const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
        const set = (x, y, on) => {
            dark[y][x] = !!on;
            fixed[y][x] = true;
        };
        for (let i = 0; i < size; i++) {
            set(6, i, i % 2 === 0);
            set(i, 6, i % 2 === 0);
        }
        for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
            for (let dy = -4; dy <= 4; dy++)
                for (let dx = -4; dx <= 4; dx++) {
                    const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
                    if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, d !== 2 && d !== 4);
                }
        const align = QR_ALIGN[version], last = align.length - 1;
        align.forEach((cx, i) => align.forEach((cy, j) => {
            if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }));
        const format = (mask) => {
            // 0 = level M.
            let rem = mask;
            for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
            const f = ((mask << 10) | rem) ^ 0x5412, bit = (i) => (f >>> i) & 1;
            for (let i = 0; i <= 5; i++) set(8, i, bit(i));
            set(8, 7, bit(6));
            set(8, 8, bit(7));
            set(7, 8, bit(8));
            for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
            for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
            for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
            set(8, size - 8, true);
        };
        format(0);
        if (version >= 7) {
            let rem = version;
            for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
            const v = (version << 12) | rem;
            for (let i = 0; i < 18; i++) {
                const a = size - 11 + (i % 3), b = Math.floor(i / 3);
                set(a, b, (v >>> i) & 1);
                set(b, a, (v >>> i) & 1);
            }
        }
        let n = 0;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let v = 0; v < size; v++)
                for (let j = 0; j < 2; j++) {
                    const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
                    if (!fixed[y][x] && n < out.length * 8) {
                        dark[y][x] = !!((out[n >>> 3] >>> (7 - (n & 7))) & 1);
                        n++;
                    }
                }
        }
        const flip = (mask) => {
            for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && QR_MASKS[mask](x, y) === 0) dark[y][x] = !dark[y][x];
        };
        const penalty = () => {
            let score = 0, count = 0;
            const line = (get) => {
                let run = 0, prev = null, row = "";
                for (let i = 0; i < size; i++) {
                    const c = get(i);
                    row += c ? 1 : 0;
                    run = c === prev ? run + 1 : 1;
                    prev = c;
                    if (run === 5) score += 3;
                    else if (run > 5) score++;
                }
                for (let i = 0; i + 11 <= size; i++) if (row.startsWith("10111010000", i) || row.startsWith("00001011101", i)) score += 40;
            };
            for (let i = 0; i < size; i++) {
                line((x) => dark[i][x]);
                line((y) => dark[y][i]);
                for (let x = 0; x < size; x++) {
                    count += dark[i][x];
                    if (i && x && dark[i][x] === dark[i - 1][x] && dark[i][x] === dark[i][x - 1] && dark[i][x] === dark[i - 1][x - 1]) score += 3;
                }
            }
            return score + Math.floor(Math.abs(count * 20 - size * size * 10) / (size * size)) * 10;
        };
        let best = 0, bestScore = Infinity;
        for (let mask = 0; mask < 8; mask++) {
            flip(mask);
            format(mask);
            const s = penalty();
            if (s < bestScore) [best, bestScore] = [mask, s];
            flip(mask);
        }
        flip(best);
        format(best);
        return dark;
    }
    function drawQr(text) {
        const canvas = el("canvas", "qr");
        const rows = qr(text);
        if (!rows) return null;
        const QUIET = 4, SCALE = 8;
        canvas.width = canvas.height = (rows.length + QUIET * 2) * SCALE;
        const g = canvas.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.fillStyle = "#000";
        rows.forEach((row, y) => row.forEach((on, x) => on && g.fillRect((x + QUIET) * SCALE, (y + QUIET) * SCALE, SCALE, SCALE)));
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "QR code");
        return canvas;
    }

    // ---------- the screen ----------

    const CSS = `
.nsws-acc{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:10px;box-sizing:border-box;border:none;background-color:rgba(20,20,30,.6);color:var(--text-color,#fff);pointer-events:auto;touch-action:auto;}
.nsws-acc[open]{display:flex;align-items:center;justify-content:center;}
.nsws-acc::backdrop{background-color:transparent;}
.nsws-acc>div{display:flex;flex-direction:column;box-sizing:border-box;width:720px;max-width:100%;max-height:100%;background-color:var(--surface-color,#28346a);border-top:4px solid #7272c2;outline:none;}
.nsws-acc h2{margin:0;padding:14px 20px 12px;font-size:36px;font-weight:normal;text-align:center;flex-shrink:0;}
.nsws-acc .body{min-height:0;overflow-y:auto;margin:0 10px;padding:4px 20px 16px;background-color:var(--surface-secondary-color,#212b58);}
.nsws-acc h3{margin:14px 0 8px;padding-bottom:4px;border-bottom:1px solid #fff;font-size:18px;font-weight:normal;opacity:.7;}
.nsws-acc p{margin:8px 0;font-size:20px;line-height:1.25;overflow-wrap:anywhere;}
.nsws-acc p.small{font-size:17px;opacity:.75;}
.nsws-acc p.bad{color:#ff9d9d;}
.nsws-acc p.good{color:#5f5;font-size:24px;}
.nsws-acc p:empty{display:none;}
.nsws-acc .row{display:flex;align-items:center;gap:10px;min-height:48px;}
.nsws-acc .row+.row{border-top:1px solid rgba(255,255,255,.12);}
.nsws-acc .row>p{flex:1;min-width:0;}
.nsws-acc .row>.button{flex-shrink:0;margin:0;font-size:20px;}
.nsws-acc .row>input[type="text"]{flex:1;min-width:0;box-sizing:border-box;padding:9px 12px;font-size:26px;user-select:text;-webkit-user-select:text;}
.nsws-acc .row>input[type="text"]:focus{box-shadow:inset 0 -3px 0 #7272c2;}
.nsws-acc .foot{display:flex;justify-content:space-between;gap:10px;padding:10px 20px 10px 10px;flex-shrink:0;}
.nsws-acc .foot>.button{margin:0;min-width:140px;font-size:22px;}
.nsws-acc .button.primary{box-shadow:inset 0 -3px 0 #7272c2;}
.nsws-acc .flag{height:.8em;margin-right:.35em;vertical-align:-.05em;}
.nsws-acc .share{display:flex;align-items:center;gap:24px;padding-top:14px;}
.nsws-acc .share>div{flex:1;min-width:0;}
.nsws-acc .qr{flex-shrink:0;width:230px;height:230px;image-rendering:pixelated;}
.nsws-acc .code{margin:2px 0 10px;font-size:50px;white-space:nowrap;letter-spacing:.04em;user-select:all;-webkit-user-select:all;}
.nsws-acc ol{margin:0;padding:0 0 0 26px;font-size:20px;}
.nsws-acc li{margin:7px 0;line-height:1.25;}
.nsws-acc .me{display:flex;align-items:center;gap:20px;padding-top:12px;}
.nsws-acc .me>img{flex-shrink:0;width:132px;height:132px;background-color:var(--surface-tertiary-color,#192042);}
.nsws-acc .me>div{flex:1;min-width:0;}
.nsws-acc .me .name{margin:0;font-size:34px;line-height:1.15;}
.nsws-acc .me .tag{display:flex;align-items:center;min-height:26px;margin:4px 0;}
.nsws-acc .me .tag:empty{display:none;}
.nsws-acc .me .acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;}
.nsws-acc .me .acts>.button{margin:0;font-size:20px;}
.nsws-acc .steps>li{margin:12px 0;}
.nsws-acc .steps .acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;}
.nsws-acc .steps .acts>.button{margin:0;font-size:20px;}
.nsws-acc .token{overflow-wrap:anywhere;margin:8px 0 0;font-size:17px;padding:10px;background-color:var(--surface-tertiary-color,#192042);user-select:all;-webkit-user-select:all;}
@media (max-width:640px){
.nsws-acc .share{flex-direction:column;gap:10px;}
.nsws-acc .row.tall{flex-direction:column;align-items:stretch;gap:4px;padding-bottom:6px;}
.nsws-acc .share>div{width:100%;}
.nsws-acc .code{text-align:center;font-size:44px;}
}
@media (max-width:640px),(max-height:480px){
.nsws-acc{padding:4px;}
.nsws-acc h2{font-size:25px;padding:8px 12px 7px;}
.nsws-acc .body{padding:2px 12px 10px;margin:0 6px;}
.nsws-acc h3{margin:9px 0 5px;font-size:15px;}
.nsws-acc p,.nsws-acc ol{font-size:16px;}
.nsws-acc p{margin:5px 0;}
.nsws-acc p.small{font-size:14px;}
.nsws-acc li{margin:4px 0;}
.nsws-acc .row{min-height:42px;}
.nsws-acc .row>.button,.nsws-acc .foot>.button{font-size:17px;}
.nsws-acc .foot{padding:6px 14px 6px 6px;}
.nsws-acc .foot>.button{min-width:0;}
.nsws-acc .row>input[type="text"]{font-size:20px;}
.nsws-acc .me{gap:12px;padding-top:8px;}
.nsws-acc .me>img{width:88px;height:88px;}
.nsws-acc .me .name{font-size:24px;}
.nsws-acc .me .acts{margin-top:6px;}
.nsws-acc .me .acts>.button,.nsws-acc .steps .acts>.button{font-size:17px;}
.nsws-acc .steps>li{margin:7px 0;}
.nsws-acc .token{font-size:14px;padding:7px 10px;}
}
@media (max-height:480px){
.nsws-acc .qr{width:170px;height:170px;}
.nsws-acc .code{font-size:36px;margin-bottom:4px;}
.nsws-acc .share{gap:16px;padding-top:8px;}
}
`;
    const CARD_CSS = `
.button.nsws-acc-card{position:absolute;right:calc(20px + var(--safe-area-horizontal,0px));top:54px;display:flex;align-items:center;gap:12px;max-width:min(290px,23%);margin:0;padding:7px 24px 8px 16px;text-align:left;pointer-events:auto;box-shadow:inset 0 -3px #7272c2;}
.nsws-acc-card>img{flex-shrink:0;width:58px;height:58px;margin:0;}
.nsws-acc-card>div{min-width:0;}
.nsws-acc-card small{display:block;font-size:15px;opacity:.75;}
.nsws-acc-card div>span{display:block;overflow:hidden;font-size:24px;line-height:1.3;white-space:nowrap;text-overflow:ellipsis;}
.nsws-acc-card .flag{height:.8em;margin:0 .35em 0 0;vertical-align:-.05em;}
.menu-ui:has(>.main-buttons-container.hidden)>.nsws-acc-card,body:has(.track-info-ui,.game-ui,.settings-menu-ui,.customization-ui,.track-selection-ui:not(.hidden)) .nsws-acc-card{display:none;}
@media (max-width:760px) and (orientation:portrait){
.button.nsws-acc-card{left:50%;right:auto;top:350px;width:430px;max-width:none;margin-left:-215px;padding:10px 34px 12px 24px;gap:20px;}
.menu-ui:has(>.nsws-hol-switch:not([style*="none"]),>.nsws-wrap-open)>.nsws-acc-card{top:440px;}
.menu-ui:has(>.nsws-hol-switch:not([style*="none"])):has(>.nsws-wrap-open)>.nsws-acc-card{top:530px;}
.nsws-acc-card>img{width:100px;height:100px;}
.nsws-acc-card small{font-size:26px;}
.nsws-acc-card div>span{font-size:38px;}
}
`;
    function addStyle(id, css) {
        if (document.getElementById(id)) return;
        const style = el("style", "", css);
        style.id = id;
        document.head.append(style);
    }
    function el(tag, className, ...children) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        node.append(...children.filter((c) => c != null));
        return node;
    }
    function button(label, onClick, className = "") {
        const b = el("button", "button " + className, label);
        b.type = "button";
        b.addEventListener("click", () => {
            window.__nswsUIClick?.();
            onClick(b);
        });
        return b;
    }
    function nameOf(profile) {
        const span = el("span", "");
        if (profile.countryCode) {
            const flag = el("img", "flag");
            flag.src = "images/countries/" + profile.countryCode + ".svg";
            flag.alt = "";
            span.append(flag);
        }
        span.append(profile.nickname);
        return span;
    }

    const PLACEHOLDER = "images/car_thumbnail_placeholder.png";
    let picture = { style: null, src: null };
    async function carPicture(style) {
        if (picture.style !== style) {
            const src = (async () => {
                await window.__nswsCarBodyReady?.(style, 20000);
                return window.__nswsCarThumb(style);
            })();
            picture = { style, src };
            src.catch(() => picture.src === src && (picture = { style: null, src: null }));
        }
        return picture.src;
    }
    function carImage(style) {
        const img = el("img", "");
        img.src = PLACEHOLDER;
        img.alt = "";
        carPicture(style).then((src) => src && (img.src = src)).catch(() => {});
        return img;
    }

    let dialog = null, box = null, onBack = null, onClosed = null, leave = null, onSwitch = null;
    // Goes up with every screen drawn, so an answer that arrives after the player moved on is dropped.
    let view = 0;

    function draw(title, body, foot, back) {
        view++;
        leave?.();
        leave = null;
        if (!dialog) {
            addStyle("nsws-acc-style", CSS);
            box = el("div", "");
            box.tabIndex = -1;
            dialog = el("dialog", "nsws-acc", box);
            // The game listens on the window: it gets no keys while this is open.
            for (const type of ["keydown", "keyup", "keypress"]) dialog.addEventListener(type, (e) => e.stopPropagation());
            dialog.addEventListener("cancel", (e) => {
                e.preventDefault();
                onBack();
            });
            document.body.append(dialog);
            dialog.showModal();
        }
        onBack = back;
        box.replaceChildren(el("h2", "", title), el("div", "body", ...body), el("div", "foot", ...foot));
        box.focus();
        return view;
    }
    function close(signedIn) {
        view++;
        leave?.();
        leave = null;
        dialog?.close();
        dialog?.remove();
        dialog = box = onBack = onSwitch = null;
        const done = onClosed;
        onClosed = null;
        if (!signedIn) done?.();
    }

    function problem(err, otherwise) {
        if (err?.status === 403) return "That isn't possible while you're banned.";
        if (err?.status === 429) return "Too many tries. Wait ten minutes, then try again.";
        if (err?.status === 404 && otherwise) return otherwise;
        return "Couldn't reach the server. Check your connection and try again.";
    }
    const GONE = "That code doesn't work. Codes work once and run out after 10 minutes, so get a new one on your other device.";

    function meCard(me) {
        const tag = el("div", "tag"), facts = el("p", "small");
        const fill = (state) => {
            const chip = state?.equipped ? window.__nswsTags?.chip(state.equipped) : null;
            tag.replaceChildren(...(chip ? [chip] : []));
            const bolts = window.__nswsCrates?.bolts(), parts = [];
            if (Number.isFinite(state?.hours)) parts.push((state.hours < 10 ? Math.floor(state.hours * 10) / 10 : Math.floor(state.hours)) + " h played");
            if (Number.isFinite(bolts)) parts.push(Math.floor(bolts).toLocaleString() + " Bolts");
            facts.textContent = parts.join(" \u00b7 ");
        };
        fill(window.__nswsTags?.state());
        window.__nswsTags?.refresh().then(fill).catch(() => {});
        const garage = document.querySelector(".menu-ui .nsws-mb-garage"), acts = el("div", "acts");
        if (window.__nswsProfile) acts.append(button("Your times", () => {
            close();
            window.__nswsProfile.open(me.nickname, { carStyle: me.carStyle, countryCode: me.countryCode });
        }));
        if (garage?.offsetWidth) acts.append(button("Change name or car", () => {
            close();
            garage.click();
        }));
        return el("div", "me", carImage(me.carStyle), el("div", "", el("p", "name", nameOf(me)), tag, facts, acts));
    }

    // full: also what this device can do with the profile it has. The first launch only asks for the code.
    let full = true, shareOnly = false;
    function home(text = "", error = "") {
        const me = current(), body = [];
        const field = el("input", "");
        field.type = "text";
        field.placeholder = "ACEK-2345";
        field.value = text;
        field.spellcheck = false;
        field.autocomplete = "off";
        field.setAttribute("autocapitalize", "characters");
        field.setAttribute("aria-label", "Code from your other device");
        const note = el("p", "bad", error);
        field.addEventListener("input", (e) => {
            note.textContent = "";
            if (e.inputType?.startsWith("delete") || field.selectionStart !== field.value.length) return;
            const plain = field.value.toUpperCase().replace(/[\s-]/g, "");
            if (plain.length >= 4 && plain.length <= 8 && /^[A-Z0-9]+$/.test(plain)) field.value = pretty(plain);
        });
        field.addEventListener("keydown", (e) => {
            if (e.key === "Enter") go.click();
        });
        const go = button("Continue", () => submit(field.value), full ? "" : "primary");

        if (full)
            body.push(
                meCard(me),
                el("h3", "", "Play on another device"),
                el("div", "row tall", el("p", "", "Get a code to play as this account on your phone or another computer too."), button("Use on another device", share, "primary"))
            );
        if (banned()) body.push(el("p", "small", "Your account is banned, so you can't change to another one here."));
        else {
            if (full) body.push(el("h3", "", "Already have an account on another device?"));
            else body.push(el("ol", "", el("li", "", "On the device you already play on, press Account on the main menu."), el("li", "", "Press \u201cUse on another device\u201d."), el("li", "", "Scan the QR with this device's camera, or type the code here. If you backed up your account, paste your account key instead:")));
            if (full) body.push(el("p", "small", "Press Account on that device's main menu, get a code there and type it here."));
            body.push(el("div", "row", field, go), note);
            const past = full ? pastProfiles().filter((p) => p.token !== me.token) : [];
            if (past.length) {
                body.push(el("h3", "", "Used on this device before"));
                for (const p of past)
                    body.push(el("div", "row", el("p", "", nameOf(p)), button("Remove", () => forget(p)), button("Switch back", () => confirm(p, null))));
            }
        }
        if (full) {
            body.push(el("h3", "", "Backup"));
            body.push(el("div", "row", el("p", "small", "Keep your account key somewhere safe. It gets your account back if this browser's data is deleted."), button("Back up account", () => backup(() => home()))));
        }
        draw("Account", body, [button("Back", () => close())], () => close());
        // On a phone the keyboard would cover the steps.
        if (!banned() && (error || (!full && !window.__nswsPhone))) field.focus();
    }

    function submit(raw) {
        const text = raw.trim(), token = /\b[0-9a-f]{64}\b/i.exec(text)?.[0].toLowerCase();
        const code = (/#device=([^&]*)/i.exec(text)?.[1] ?? text).toUpperCase().replace(/[\s-]/g, "").replace(/[BSZ1]/g, (c) => LOOKALIKE[c]);
        if (token) return restore(token);
        if (!code) return home(raw, "Type the code from your other device first.");
        if (!CODE.test(code)) return home(raw, "That isn't a code. A code is 8 letters and numbers, like ACEK-2345, and never has 0, O, I or L.");
        receive(code);
    }

    async function receive(code) {
        const at = draw("Account", [el("p", "", "Checking the code...")], [button("Cancel", () => home())], () => home());
        try {
            const { profile, id } = await take(code);
            if (at === view) confirm(profile, id);
        } catch (err) {
            if (at === view) home(pretty(code), problem(err, GONE));
        }
    }
    async function restore(token) {
        const at = draw("Account", [el("p", "", "Looking up the account...")], [button("Cancel", () => home())], () => home());
        try {
            const user = await window.__nswsGameApi.getUser(token);
            if (at !== view) return;
            if (!user) return home(token, "No account has that key. Check that you copied all of it.");
            confirm({ token, nickname: user.nickname, countryCode: user.countryCode, carStyle: user.carStyle.serialize() }, null);
        } catch {
            if (at === view) home(token, problem(null));
        }
    }

    function confirm(profile, id) {
        const me = current();
        if (profile.token === me.token) {
            if (id) call("done", { userToken: profile.token, id, device: deviceName() }).catch(() => {});
            draw("Account", [el("p", "", "This device already plays as ", nameOf(profile), ".")], [el("span", ""), button("Ok", () => close(), "primary")], () => close());
            return;
        }
        const waiting = list(QUEUE_KEY).length;
        const note = el("p", "bad", waiting ? (waiting === 1 ? "A time" : waiting + " times") + " you drove as " + me.nickname + " hasn't uploaded yet and would be lost. Wait for it to upload if you want to keep it." : "");
        const body = [el("p", "good", nameOf(profile)), el("p", "", "Your times, clips, custom tracks, car parts and tags come with your account. Settings and keys stay as they are on this device.")];
        if (used(me)) body.push(el("p", "", "This device plays as ", nameOf(me), " now. That account isn't deleted, and you can switch back to it on the Account screen."));
        body.push(note);
        const yes = button("Yes, play as this", async () => {
            yes.disabled = true;
            if (id) await Promise.race([call("done", { userToken: profile.token, id, device: deviceName() }).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
            onSwitch?.();
            try {
                switchTo(profile);
            } catch (err) {
                console.error(err);
                yes.disabled = false;
                note.textContent = "Couldn't save the account on this device. Nothing was changed.";
            }
        }, "primary");
        draw("Play as this account?", body, [button("Cancel", () => home()), yes], () => home());
    }

    function forget(profile) {
        draw("Remove " + profile.nickname + "?", [
            el("p", "", "This device forgets the account. If you don't play as it anywhere else and never saved its account key, you can't get it back.")
        ], [button("Cancel", () => home()), button("Remove", () => {
            savePast(pastProfiles().filter((p) => p.token !== profile.token));
            home();
        }, "primary")], () => home());
    }

    async function share() {
        full = true;
        const back = shareOnly ? () => close() : () => home();
        const at = draw("Use on another device", [el("p", "", "Getting a code...")], [button("Back", back)], back);
        let link;
        try {
            link = await offer();
        } catch (err) {
            if (at !== view) return;
            console.warn(err);
            draw("Use on another device", [el("p", "bad", problem(err))], [button("Back", back), button("Try again", share, "primary")], back);
            return;
        }
        if (at !== view) return;

        const url = siteUrl(), link_url = url + "#device=" + link.code;
        const left = el("p", "small");
        const copy = button("Copy link", async () => {
            let ok = true;
            try {
                await navigator.clipboard.writeText(link_url);
            } catch {
                ok = false;
            }
            copy.textContent = ok ? "Copied!" : "Couldn't copy";
            setTimeout(() => (copy.textContent = "Copy link"), 1500);
        });
        const code = el("p", "code", pretty(link.code));
        draw("Use on another device", [
            el("div", "share", drawQr(link_url), el("div", "",
                el("p", "small", "Scan this with your phone's camera, or:"),
                el("ol", "", el("li", "", "Open " + url.replace(/^https?:\/\//, "").replace(/\/$/, "") + " on the other device."), el("li", "", "Press Account on the main menu. On a new device, press \u201cI have an account\u201d."), el("li", "", "Type this code:")),
                code, left)),
            el("p", "small", "Only for your own devices. Anyone who uses this code gets your account.")
        ], [button("Back", back), copy], back);

        const mine = view;
        let polling = false, nextPoll = Date.now() + POLL_MS;
        const tick = async () => {
            if (mine !== view) return;
            const seconds = Math.ceil((link.until - Date.now()) / 1000);
            if (seconds <= 0) {
                draw("Use on another device", [el("p", "", "The code ran out without being used.")], [button("Back", back), button("New code", share, "primary")], back);
                return;
            }
            left.textContent = left.dataset.read ? "Your other device has the code. Press \u201cYes, play as this\u201d there." : "Works once, for " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
            if (polling || document.hidden || Date.now() < nextPoll) return;
            polling = true;
            const answer = await call("status", { userToken: link.token, id: link.id }).catch(() => null);
            polling = false;
            nextPoll = Date.now() + POLL_MS;
            if (mine !== view || !answer) return;
            if (answer.state === "read") left.dataset.read = "1";
            else if (answer.state === "done") {
                leave = null;
                clearInterval(timer);
                draw("Use on another device", [el("p", "good", "Done!"), el("p", "", "You now play as ", nameOf(current()), " on your " + (answer.device || "other device") + " too."),
                    el("p", "small", "Times you set on one show up on the other when you open the track there.")], [el("span", ""), button("Ok", () => close(), "primary")], () => close());
            }
        };
        const timer = setInterval(tick, 500);
        // The code still works after this screen is closed.
        leave = () => clearInterval(timer);
        tick();
    }

    function saveKeyFile(me) {
        const text = ["Not So Weekly Shorts account key for " + me.nickname, "", "Anyone with this key has your account, so keep this file to yourself.",
            "To get your account back: open " + siteUrl() + ", press Account on the main menu (\"I have an account\" in a new browser), paste the key and press Continue.", "", me.token].join("\r\n");
        const a = el("a", "");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
        a.download = "NSWS account key - " + (me.nickname.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "player") + ".txt";
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    function backup(back) {
        const me = current(), dots = "\u2022".repeat(64);
        const shown = el("p", "token", dots), done = button("Done", () => close());
        const reveal = (on) => {
            shown.textContent = on ? me.token : dots;
            show.textContent = on ? "Hide" : "Show key";
        };
        const show = button("Show key", () => reveal(shown.textContent === dots));
        const said = (b, label, text) => {
            b.textContent = text;
            setTimeout(() => (b.textContent = label), 2000);
        };
        const saved = (how) => {
            backedUp(how);
            done.classList.add("primary");
        };
        const copy = button("Copy key", async () => {
            try {
                await navigator.clipboard.writeText(me.token);
                said(copy, "Copy key", "Copied!");
                saved("copied");
            } catch {
                reveal(true);
                said(copy, "Copy key", "Couldn't copy");
            }
        }, "primary");
        const file = button("Save as a file", () => {
            saveKeyFile(me);
            said(file, "Save as a file", "Saved!");
            saved("saved");
        });
        draw("Back up your account", [
            el("ol", "steps",
                el("li", "", "Copy your account key, or save it as a file.", el("div", "acts", copy, file, show), shown),
                el("li", "", "Put it somewhere only you can see and that isn't just on this device, like a notes app, a password manager or your cloud storage."),
                el("li", "", "If you ever lose your account, press Account on the main menu, paste the key where the code goes and press Continue. In a new browser, press \u201cI have an account\u201d first.")),
            el("p", "small", "Anyone with this key has your account. Never send it to anyone, and never show it on a stream.")
        ], [button("Back", back), done], back);
    }

    // Asked once per browser. Only an answer counts, so leaving the page means being asked again.
    function askBackup() {
        const me = current();
        const ask = () => draw("Back up your account?", [
            el("div", "me", carImage(me.carStyle), el("div", "", el("p", "name", nameOf(me)), el("p", "small", "Saved in this browser"))),
            el("p", "", "If this browser's data gets cleared or something happens to this device, you could lose this account and everything on it. Your account key gets it back, so save a copy now."),
            el("p", "small", "You can also do this later: press Account on the main menu.")
        ], [button("Not now", () => close()), button("Show me how", () => backup(ask), "primary")], () => close());
        full = true;
        onClosed = () => store.read(BACKUP_KEY) ?? backedUp("later");
        ask();
    }

    // signIn: only ask for a code (a new player who already plays elsewhere). onClose runs when they back out, onSwitch
    // just before the page reloads as the other account.
    function open(options = {}) {
        if (!window.__nswsProfiles || !window.__nswsAccounts) return;
        full = !options.signIn;
        shareOnly = !!options.share;
        onClosed = options.onClose ?? null;
        onSwitch = options.onSwitch ?? null;
        options.share ? share() : home();
    }

    function openLink() {
        const code = linkCode;
        linkCode = null;
        // Someone new to this device who says no still gets their first-launch question.
        open({ onClose: () => window.__nswsFirstLaunchStart?.() });
        if (banned()) return;
        CODE.test(code) ? receive(code) : home("", GONE);
    }

    window.__nswsDevices = { open, qr };

    // ---------- the main menu's card ----------

    let card = null, cardKey = null;
    function paintCard() {
        const menu = document.querySelector(".menu-ui");
        if (!menu || !window.__nswsProfiles || !window.__nswsAccounts || !menu.querySelector(":scope>.main-buttons-container>.button")) return;
        if (card?.parentNode !== menu) {
            card?.remove();
            addStyle("nsws-acc-card-style", CARD_CSS);
            card = button("", () => open(), "nsws-acc-card");
            menu.append(card);
            cardKey = null;
        }
        if (document.hidden || !card.offsetWidth) return;
        const me = current(), key = me && JSON.stringify(me);
        if (!me || key === cardKey) return;
        cardKey = key;
        card.title = "Your account: " + me.nickname;
        card.replaceChildren(carImage(me.carStyle), el("div", "", el("small", "", "Account"), nameOf(me)));
    }
    setInterval(paintCard, 500);

    // ---------- the backup question ----------

    const IDLE_MS = 600;
    const COVERS = "dialog[open], .message-box-ui, #nsws-update-bg, #nsws-chat-ask, #nsws-camp, #nsws-hol, #nsws-wrapped, #nsws-tutorial, #nsws-tour, #nsws-changelog, #nsws-bingo, #nsws-share, #nsws-feedback, #nsws-grind, #nsws-crate, #nsws-profile, #nsws-music, #nsws-ref, .nc-modal, .device-preset-ui, #nrc-overlay, #nmc-overlay, #nsws-editor:not(.hidden), .nt-host:not([hidden])";
    function menuIdle() {
        const menu = document.querySelector(".menu-ui > .main-buttons-container");
        if (document.visibilityState !== "visible" || !menu?.offsetParent || menu.classList.contains("hidden")) return false;
        return !window.__nswsCupApp?.inCup?.() && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && !document.querySelector(COVERS);
    }
    function waitToAsk() {
        let since = 0;
        const timer = setInterval(() => {
            if (store.read(BACKUP_KEY)) return clearInterval(timer);
            if (!window.__nswsProfiles || !window.__nswsAccounts || !menuIdle()) return void (since = 0);
            since ||= Date.now();
            if (Date.now() - since < IDLE_MS) return;
            clearInterval(timer);
            // Someone who only just got here has nothing to lose yet: they're asked on a later visit.
            if (banned() || !used(current())) return;
            // No other question follows this one, but the campaign's present still does.
            if (store.read("nsws_campaign_drop")) window.__nswsMenuPromptShown = true;
            askBackup();
        }, 200);
    }
    if (window.top === window) waitToAsk();

    // Called when the menu first appears; true when it showed something.
    window.__nswsDevicesOnLoad = () => {
        if (linkCode != null) {
            openLink();
            return true;
        }
        let name = null;
        try {
            name = sessionStorage.getItem(WELCOME_KEY);
            sessionStorage.removeItem(WELCOME_KEY);
        } catch {}
        if (name == null) return false;
        full = true;
        draw("You're in", [el("p", "good", "You now play as " + name + " on this device."),
            el("p", "", "Your clips, custom tracks, car parts and tags are here. Your best time on a track shows up when you open that track.")],
            [el("span", ""), button("Ok", () => close(), "primary")], () => close());
        return true;
    };
    window.addEventListener("hashchange", () => {
        if (readLink() && window.__nswsProfiles && !document.querySelector("#ui .game-ui")) openLink();
    });
})();

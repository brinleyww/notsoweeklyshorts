// Messages from the Mapping Council about a track the player submitted: a box on the main menu the next time they
// open the site, with a reply. Only players who have submitted a track ask the server.
(function () {
    if (window.__nswsSubMsgs || window.top !== window) return;

    const HAS_KEY = "_nswsSubs";
    const AT_KEY = "_nswsSubsAt";
    const RECHECK_MS = 60 * 1000;
    const MENU_IDLE_MS = 1500;
    const MAX_TEXT = 500;
    const STATUS = { new: "Waiting for review", shortlist: "In review", changes: "Changes asked", planned: "Planned", rejected: "Not picked" };

    const CSS = `
.nsws-sm{margin:0;padding:0;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;background-color:rgba(20,20,30,.5);border:none;pointer-events:auto;color:var(--text-color,#fff);}
.nsws-sm::backdrop{background-color:transparent;}
.nsws-sm>div{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;margin:0;padding:10px;width:560px;max-width:calc(100% - 20px);max-height:calc(100% - 20px);box-sizing:border-box;background-color:var(--surface-color,#28346a);}
.nsws-sm h2{margin:0 0 10px 0;padding:10px;background-color:var(--surface-secondary-color,#212b58);font-size:26px;line-height:1.05;font-weight:400;text-align:center;}
.nsws-sm .about{margin:0 0 10px 0;display:flex;justify-content:space-between;gap:12px;font-size:17px;}
.nsws-sm .about span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nsws-sm .about span:last-child{flex-shrink:0;opacity:.7;}
.nsws-sm .about .planned{color:#96ff96;opacity:1;}
.nsws-sm .talk{flex:1;min-height:60px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;margin:0 0 10px 0;}
.nsws-sm .talk>div{max-width:85%;padding:9px 12px;background-color:var(--surface-secondary-color,#212b58);font-size:18px;line-height:1.3;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;}
.nsws-sm .talk>div.rc{align-self:flex-start;box-shadow:inset 3px 0 0 #f5c542;}
.nsws-sm .talk>div.me{align-self:flex-end;box-shadow:inset -3px 0 0 rgba(255,255,255,.4);}
.nsws-sm .talk>div.quote{opacity:.75;}
.nsws-sm .talk b{display:block;margin-bottom:3px;font-size:13px;font-weight:400;opacity:.6;}
.nsws-sm textarea{display:block;width:100%;height:76px;box-sizing:border-box;resize:none;margin:0 0 6px 0;padding:9px 12px;border:none;outline:none;background-color:var(--surface-tertiary-color,#192042);color:var(--text-color,#fff);font:inherit;font-size:18px;line-height:1.3;user-select:text;}
.nsws-sm .note{min-height:18px;margin:0 0 8px 0;font-size:15px;opacity:.75;}
.nsws-sm .note.bad{color:#ff9a9a;opacity:1;}
.nsws-sm .row{display:flex;justify-content:space-between;gap:10px;}
.nsws-sm .button{min-width:140px;margin:0;}
.nsws-sm .button:disabled{opacity:.5;pointer-events:none;}
`;

    const tracks = () => window.__nswsTracks;
    const token = () => tracks()?.user?.().token || null;

    function read(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function write(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {}
    }

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function menuIdle() {
        if (document.visibilityState !== "visible") return false;
        const menu = document.querySelector(".menu-ui > .main-buttons-container");
        if (!menu || menu.classList.contains("hidden") || !menu.offsetParent) return false;
        return !document.querySelector("dialog[open], #nsws-camp, #nsws-wrapped, #nsws-tutorial, #nsws-tour, .device-preset-ui, #nrc-overlay, #nmc-overlay, #nsws-editor:not(.hidden), .nt-host:not([hidden])");
    }

    function waitForMenu() {
        return new Promise((resolve) => {
            let since = 0;
            const tick = () => {
                if (!menuIdle()) since = 0;
                else if (!since) since = Date.now();
                else if (Date.now() - since >= MENU_IDLE_MS) return resolve();
                setTimeout(tick, 500);
            };
            tick();
        });
    }

    function statusText(t) {
        if (t.status === "planned" && t.week) return "Planned for week " + t.week + (t.slot ? ", map " + t.slot : "");
        return STATUS[t.status] || "";
    }

    function when(at) {
        const d = new Date(at);
        return d.toLocaleDateString() === new Date().toLocaleDateString() ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString();
    }

    // thread: { id, name, status, week, slot, messages: [{ who: "owner" | "player", text, at }] }
    function open(thread) {
        return talk({
            title: "The Mapping Council wrote to you",
            from: "Mapping Council",
            about: "About your track: " + (thread.name || "Untitled"),
            status: statusText(thread),
            good: thread.status === "planned",
            messages: thread.messages || [],
            reply: async (text) => {
                const answer = await tracks().api("nsws/tracks/submissions/reply", { token: token(), id: thread.id, text });
                return (thread.messages = Array.isArray(answer?.messages) ? answer.messages : (thread.messages || []).concat({ who: "player", text, at: Date.now() }));
            },
            seen: () => tracks().api("nsws/tracks/submissions/seen", { token: token(), id: thread.id }),
        });
    }

    // The message box, also used for feedback (mod/nsws_feedback.js). opts: { title?, about, status?, good?, quote?,
    // from?, messages, reply(text) -> messages, seen() } where an owner message is from (Race Control unless given) and a player's is "You".
    function talk(opts) {
        return new Promise((resolve) => {
            if (!document.getElementById("nsws-sm-style")) {
                const style = el("style");
                style.id = "nsws-sm-style";
                style.textContent = CSS;
                document.head.appendChild(style);
            }
            const dialog = el("dialog", "nsws-sm");
            const box = el("div");
            dialog.appendChild(box);
            for (const type of ["keydown", "keyup", "keypress"]) dialog.addEventListener(type, (e) => e.stopPropagation());

            const from = opts.from || "Race Control";
            box.appendChild(el("h2", null, opts.title || "Race Control wrote to you"));
            const about = el("div", "about");
            about.append(el("span", null, opts.about || ""), el("span", opts.good ? "planned" : null, opts.status || ""));
            box.appendChild(about);

            const talk = el("div", "talk");
            const bubble = (cls, label, at, text) => {
                const line = el("div", cls);
                line.append(el("b", null, label + " · " + when(at)), document.createTextNode(text));
                talk.appendChild(line);
            };
            const draw = (messages) => {
                talk.textContent = "";
                if (opts.quote?.text) bubble("me quote", "Your feedback", opts.quote.at, opts.quote.text);
                for (const m of messages) bubble(m.who === "owner" ? "rc" : "me", m.who === "owner" ? from : "You", m.at, m.text);
                requestAnimationFrame(() => (talk.scrollTop = talk.scrollHeight));
            };
            let messages = opts.messages || [];
            draw(messages);
            box.appendChild(talk);

            const input = el("textarea");
            input.maxLength = MAX_TEXT;
            input.placeholder = "Write a reply (optional)";
            input.spellcheck = true;
            const note = el("div", "note");
            const row = el("div", "row");
            const done = el("button", "button", "Close");
            const send = el("button", "button", "Send reply");
            row.append(done, send);
            box.append(input, note, row);

            const close = () => {
                if (dialog.open) dialog.close();
                dialog.remove();
                resolve();
            };
            dialog.addEventListener("close", close);
            dialog.addEventListener("cancel", (e) => {
                // Escape with a half-written reply would lose it.
                if (input.value.trim()) e.preventDefault();
            });
            done.addEventListener("click", () => {
                window.__nswsUIClick?.();
                close();
            });
            send.addEventListener("click", async () => {
                window.__nswsUIClick?.();
                const text = input.value.trim().slice(0, MAX_TEXT);
                if (!text) return input.focus();
                send.disabled = input.disabled = true;
                note.className = "note";
                note.textContent = "Sending...";
                try {
                    messages = await opts.reply(text);
                    draw(messages);
                    input.value = "";
                    note.textContent = "Sent. If " + (opts.from ? "the " + from : from) + " answers, it shows up the next time you open the site.";
                } catch (err) {
                    note.className = "note bad";
                    note.textContent = err?.message || "Couldn't send that. Try again in a moment.";
                }
                send.disabled = input.disabled = false;
            });

            document.body.appendChild(dialog);
            dialog.showModal();
            done.focus();
            if (messages.some((m) => m.who === "owner" && !m.seen)) Promise.resolve().then(opts.seen).catch(() => {});
        });
    }

    // Popups from here and from feedback take turns, each once the menu is idle.
    let queue = Promise.resolve();
    function later(run) {
        queue = queue.then(async () => {
            await waitForMenu();
            window.__nswsMenuPromptShown = true;
            await run();
        }).catch(() => {});
        return queue;
    }

    // "1": this browser's account has submitted a track. "0:<token start>": that account was asked and hasn't.
    const markSubmitter = () => write(HAS_KEY, "1");

    async function check() {
        const me = token();
        if (!me || !window.__nswsApiBase) return;
        const has = read(HAS_KEY);
        if (has === "0:" + me.slice(0, 8)) return;
        if (Date.now() - Number(read(AT_KEY) || 0) < RECHECK_MS) return;
        write(AT_KEY, String(Date.now()));
        let data;
        try {
            data = await tracks().api("nsws/tracks/submissions/inbox", { token: me });
        } catch {
            return;
        }
        if (data.submitter === false) return write(HAS_KEY, "0:" + me.slice(0, 8));
        markSubmitter();
        const threads = Array.isArray(data.threads) ? data.threads : [];
        if (!threads.length) return;
        await later(async () => {
            for (const t of threads) await open(t);
        });
    }

    window.__nswsSubMsgs = { open, talk, later, markSubmitter };

    // The Mapping Council's board (mod/nsws_council.js) loads only for accounts with the council role and the owner.
    let boardScript = null, councilButton = null, councilCount = 0;
    const onCouncil = () => !!window.__nswsTags?.state?.()?.owned?.includes("council");
    async function councilCan() {
        return onCouncil() || !!(await window.__nswsOwner?.check?.());
    }
    function councilPaint() {
        const b = councilButton;
        if (!b) return;
        councilCan().then((ok) => {
            b.style.display = ok ? "" : "none";
            b.lastChild.textContent = councilCount ? "Mapping Council (" + councilCount + ")" : "Mapping Council";
        }, () => {});
    }
    window.addEventListener("nsws-account", councilPaint);
    window.__nswsCouncil = {
        can: councilCan,
        // The main menu's button, shown once this account turns out to be on the council.
        button(b) {
            councilButton = b;
            councilPaint();
        },
        // Tracks waiting for this member's review plus unread player replies, from the open board.
        count(n) {
            councilCount = n;
            councilPaint();
        },
        async open() {
            if (!(await councilCan())) return;
            if (!boardScript) {
                boardScript = new Promise((resolve, reject) => {
                    const script = document.createElement("script");
                    script.src = "mod/nsws_council.js";
                    script.onload = resolve;
                    script.onerror = () => {
                        boardScript = null;
                        reject(new Error("Failed to load the Mapping Council board"));
                    };
                    document.head.appendChild(script);
                });
            }
            await boardScript;
            window.__nswsCouncilBoard.open();
        },
    };
    // The profile's token shows up a little after the page's scripts.
    let tries = 0;
    const start = () => {
        if (token()) return check();
        if (++tries < 90) setTimeout(start, 2000);
    };
    start();
})();

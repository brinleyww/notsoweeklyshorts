// The player's custom tracks in the TAS tool: the ones under Custom Tracks on the site, and ones brought in here by a code, a
// link or a file (the page around the tool keeps those, mod/nsws_tas.js; they stay on this device). Loaded by tas.html for tas/frame.js.
window.__tasMyTracks = (ask) => {
    "use strict";
    const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? "", textContent: text ?? "" });
    const icon = (name) => Object.assign(new Image(), { className: "button-icon", src: "images/" + name + ".svg", alt: "" });
    const button = (name, text, run, cls = "button") => {
        const b = make("button", cls);
        b.append(icon(name), " " + text);
        b.addEventListener("click", run);
        return b;
    };
    const ui = () => document.getElementById("ui");
    const listShown = () => !!document.querySelector(".track-selection-ui:not(.hidden)") && !document.querySelector(".track-info-ui");

    // wanted: the player is in My tracks, so it shows whenever the track list would.
    let box = null, parts = null, wanted = false, all = null, opening = null, busy = false;
    const opened = new Map();

    function place() {
        if (!box) return;
        const show = wanted && listShown();
        if (show === !box.hidden) return;
        box.hidden = !show;
        if (!show && !document.querySelector(".track-selection-ui:not(.hidden)")) importing(false);
        if (show) refresh();
    }
    function build() {
        box = make("div", "tas-mine");
        box.hidden = true;
        const bar = make("div", "bar"), search = make("div", "find"), find = Object.assign(make("input"), { type: "text", placeholder: "Search my tracks", spellcheck: false });
        find.setAttribute("aria-label", "Search my tracks");
        search.append(Object.assign(new Image(), { src: "images/search.svg", alt: "" }), find);
        const add = button("import", "Import track", () => importing(form.hidden));
        bar.append(button("back", "Back", close), search, add);

        const form = make("div", "import"), code = make("textarea"), row = make("div", "row"), note = make("p", "note"), go = button("checkmark", "Import", () => take(code.value));
        form.hidden = true;
        code.placeholder = "Paste a track code or a track link here";
        code.spellcheck = false;
        code.setAttribute("aria-label", "Track code or link");
        row.append(go, button("load", "Open a file", pick), button("cancel", "Cancel", () => importing(false)), note);
        form.append(code, row);
        code.addEventListener("paste", () => setTimeout(() => take(code.value)));
        code.addEventListener("input", () => say(""));
        find.addEventListener("input", draw);

        const list = make("div", "list");
        box.append(bar, form, list);
        box.addEventListener("dragover", (e) => e.preventDefault());
        box.addEventListener("drop", (e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) fromFile(f);
            else take(e.dataTransfer.getData("text"));
        });
        parts = { find, form, code, note, go, list };
        ui().appendChild(box);
    }
    // The game's keys rest while this shows; Escape goes back a step.
    window.addEventListener("keydown", (e) => {
        if (!box || box.hidden) return;
        e.stopImmediatePropagation();
        if (e.code === "Escape") {
            e.preventDefault();
            if (!parts.form.hidden) importing(false);
            else if (parts.find.value) (parts.find.value = ""), draw();
            else close();
        } else if (e.code === "Enter" && e.target === parts.code) {
            e.preventDefault();
            take(parts.code.value);
        }
    }, true);
    // A track's code pasted anywhere in the track list goes straight in.
    window.addEventListener("paste", (e) => {
        if (!listShown() || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
        const text = e.clipboardData?.getData("text") ?? "";
        if (!/PolyTrack|[?&]tracks=|\/t\/|NSWS/i.test(text)) return;
        open();
        importing(true);
        take(text);
    });

    function open() {
        if (!box) build();
        wanted = true;
        place();
    }
    function close() {
        wanted = false;
        importing(false);
        place();
    }
    function say(text, bad) {
        parts.note.textContent = text;
        parts.note.classList.toggle("bad", !!bad);
    }
    function importing(on) {
        if (!parts || busy) return;
        parts.form.hidden = !on;
        parts.code.value = "";
        say("");
        if (on) parts.code.focus();
    }

    async function pick() {
        const i = Object.assign(make("input"), { type: "file", accept: ".track,.txt,.json,text/plain" });
        i.addEventListener("change", () => i.files[0] && fromFile(i.files[0]));
        i.click();
    }
    async function fromFile(f) {
        importing(true);
        if (f.size > 20e6) return say("That file is too big for a track.", true);
        take(await f.text());
    }
    async function take(text) {
        if (busy) return;
        text = text.trim();
        if (!text) return say("Paste a code or a link first.", true);
        busy = true;
        parts.go.disabled = true;
        say("Reading...");
        let r = null;
        try {
            r = await ask("import", { text });
        } catch (e) {
            r = { tracks: [], error: e.message };
        }
        busy = false;
        parts.go.disabled = false;
        if (!r.tracks.length) return say(r.error || "There's no track in that.", true);
        importing(false);
        parts.find.value = "";
        await refresh();
        if (r.tracks.length === 1) openOne(r.tracks[0]);
        else window.TAS.toast(r.tracks.length + " tracks imported" + (r.failed ? ", " + r.failed + " couldn't be read" : ""), 4000);
    }

    async function refresh() {
        if (!all) parts.list.replaceChildren(make("p", "empty", "Loading..."));
        try {
            all = await ask("tracks");
        } catch {
            all ??= [];
        }
        draw();
    }
    function tile(t) {
        const cell = make("div", "track"), b = make("button", "button"), pic = new Image();
        pic.alt = "";
        pic.src = t.thumb || pictures.get(t.id) || "images/custom_tracks.jpg";
        pic.classList.toggle("plain", !t.thumb && !pictures.has(t.id));
        b.title = t.name;
        b.append(make("p", "name", t.name || "Untitled"), pic, make("p", "by", opening === t.id ? "Opening..." : t.author || " "));
        b.disabled = opening !== null;
        b.addEventListener("click", () => openOne(t.id));
        cell.append(b);
        if (t.here) {
            const x = make("button", "remove");
            x.title = "Remove this track from the TAS tool";
            x.append(Object.assign(new Image(), { src: "images/erase.svg", alt: "Remove" }));
            x.addEventListener("click", async () => {
                if (!x.classList.contains("sure")) {
                    x.classList.add("sure");
                    x.textContent = "Remove?";
                    return void setTimeout(draw, 3000);
                }
                await ask("forget", { id: t.id }).catch(() => {});
                refresh();
            });
            cell.append(x);
        }
        return cell;
    }
    const pictures = new Map();
    function draw() {
        const q = parts.find.value.trim().toLowerCase(), rows = all.filter((t) => (t.name + " " + t.author).toLowerCase().includes(q)), top = parts.list.scrollTop;
        if (!rows.length) {
            const none = make("div", "empty");
            none.append(make("h2", "", all.length ? "No track has that name" : "No tracks yet"));
            if (!all.length) none.append(make("p", "", "Import one with its code, or save tracks under Custom Tracks in the main menu. They show here."), button("import", "Import track", () => importing(true)));
            return parts.list.replaceChildren(none);
        }
        const group = (name, list) => (list.length ? [make("h2", "", name), ...list.map(tile)] : []), here = rows.filter((t) => t.here);
        parts.list.replaceChildren(...(here.length ? [...group("Imported here", here), ...group("My custom tracks", rows.filter((t) => !t.here))] : rows.map(tile)));
        parts.list.scrollTop = top;
    }

    async function openOne(id) {
        if (opening !== null) return;
        opening = id;
        draw();
        try {
            await show(await ask("track", { id }));
        } catch (e) {
            window.TAS.toast(e.message, 4000);
        }
        opening = null;
        place();
        if (!box.hidden) draw();
    }
    async function show(t) {
        if (!t) throw new Error("That track is gone.");
        if (t.code.startsWith("PolyTrackBE")) await window.__nswsTM.ensure(t.code);
        const d = window.__nswsTrackHooks.parse(t.code);
        if (!d) throw new Error("That track's code can't be read.");
        const data = d.trackData ?? d, id = data.getId();
        const closed = window.__nswsTasClosed(id);
        if (closed) throw new Error(closed);
        if (t.mode && t.mode !== "normal") window.__nswsTracks.registerModes([{ trackId: id, mode: t.mode }]);
        opened.set(id, t);
        try {
            if (t.id) pictures.set(t.id, data.createThumbnail().toDataURL());
        } catch {}
        if (!window.__nswsTrackHooks.openTrack({ name: t.name || "Track", author: t.author || null, lastModified: null }, data, id)) throw new Error("That track didn't open.");
    }

    document.head.appendChild(Object.assign(document.createElement("style"), { textContent: `
.tas-mine{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;color:var(--text-color);background:rgba(20,20,45,.8);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);pointer-events:auto;text-align:left;}
.tas-mine[hidden],.tas-mine [hidden]{display:none!important;}
body:has(.tas-mine:not([hidden])) .track-selection-ui{visibility:hidden;}
.tas-mine>.bar{display:flex;flex-shrink:0;background:var(--surface-color);}
.tas-mine>.bar>.button{margin:8px 12px;flex-shrink:0;}
.tas-mine .find{flex:1;min-width:0;display:flex;}
.tas-mine .find>img{width:24px;margin:8px -10px 8px 0;padding:0 16px;background:var(--button-hover-color);clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);}
.tas-mine .find>input{flex:1;min-width:0;margin:8px -10px;padding:0 20px;border:0;font:inherit;font-size:26px;color:inherit;background:var(--surface-tertiary-color);clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);}
.tas-mine .import{flex-shrink:0;padding:16px 60px;background:var(--surface-secondary-color);}
.tas-mine textarea{display:block;width:100%;height:96px;box-sizing:border-box;padding:12px 14px;border:0;resize:none;font:16px/1.4 ui-monospace,Consolas,monospace;color:inherit;background:var(--surface-tertiary-color);word-break:break-all;}
.tas-mine .row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px;}
.tas-mine .row>.button{margin:0;}
.tas-mine .note{margin:0 8px;font-size:22px;}
.tas-mine .note.bad{color:#ff9d9d;}
.tas-mine>.list{flex:1;overflow-y:auto;padding:20px 60px 40px;}
.tas-mine h2{margin:.5em .2em;font-size:40px;font-weight:normal;border-bottom:4px solid;border-image:linear-gradient(to right,var(--text-color),transparent) 1;}
.tas-mine .track{position:relative;display:inline-block;}
.tas-mine .track>.button{display:block;width:208px;margin:10px;padding:0;font-size:24px;}
.tas-mine .track p{margin:0;padding:4px 20px;min-height:1.25em;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:center;background:var(--surface-secondary-color);}
.tas-mine .track .by{font-size:20px;}
.tas-mine .track>.button>img{display:block;width:128px;height:128px;margin:0 auto;padding:20px 0;object-fit:contain;image-rendering:pixelated;filter:drop-shadow(0 0 3px #000);}
.tas-mine .track>.button>img.plain{image-rendering:auto;opacity:.6;}
.tas-mine .remove{position:absolute;top:50px;right:16px;padding:4px;border:0;line-height:0;font:inherit;font-size:18px;color:inherit;background:var(--button-color);cursor:pointer;opacity:0;}
.tas-mine .remove.sure{line-height:1.2;padding:2px 8px;background:#a33;}
.tas-mine .remove>img{height:20px;}
.tas-mine .track:hover .remove,.tas-mine .remove:focus-visible,.tas-mine .remove.sure{opacity:1;}
.tas-mine .empty{margin:80px auto;text-align:center;font-size:26px;}
.tas-mine .empty h2{border:0;}
@media (hover:none){.tas-mine .remove{opacity:1;}}
@media (max-width:800px){.tas-mine .import,.tas-mine>.list{padding-left:16px;padding-right:16px;}}` }));

    return { open, place, reopen: (id) => opened.has(id) && (show(opened.get(id)).catch((e) => window.TAS.toast(e.message)), true) };
};

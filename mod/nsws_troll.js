// The owner's /troll command in a cup's chat: joke effects on other players' screens. The chat room checks the
// owner's key and passes the effect on (ChatRoom.troll in proxy/src/chat.js); mod/nsws_chat.js calls run(). Everyone else in the cup sees it on that
// player's car: the chat calls seen(), and Cuppa (competitions/src/app.ts) calls drawCars() every frame.
// Only the picture is touched: driving, inputs and times are not, nothing flashes, and every effect ends by itself.
(function () {
    if (window.__nswsTroll) return;

    const Z = 100055; // over Cuppa, under the chat
    const GRIN = "\u{1F608}";
    const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

    let layer = null;
    let audio = null;
    const running = new Map(); // effect id -> its cleanup

    const CSS = `
#nsws-troll{position:fixed;inset:0;z-index:${Z};pointer-events:none;overflow:hidden;font-family:ForcedSquare,Arial,sans-serif;color:#fff;}
#nsws-troll>*{position:absolute;}
#nsws-troll .tag{left:50%;bottom:14%;transform:translateX(-50%);padding:6px 16px;background:rgba(26,32,66,.9);border-bottom:3px solid #f0b232;font-size:18px;white-space:nowrap;}
#nsws-troll .e{left:0;top:0;line-height:1;will-change:transform;}
#nsws-troll .big{left:0;right:0;top:24%;padding:14px 24px;background:rgba(26,32,66,.88);text-align:center;font-size:clamp(24px,5vw,56px);overflow-wrap:anywhere;}
#nsws-troll .big small{display:block;margin-top:4px;font-size:.45em;opacity:.8;}
#nsws-troll .update{inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#0063b1;font:24px "Segoe UI",Arial,sans-serif;text-align:center;}
#nsws-troll svg{inset:0;width:100%;height:100%;}
#nsws-troll-panel{position:fixed;z-index:100065;top:max(16px,env(safe-area-inset-top));right:16px;width:min(470px,calc(100vw - 32px));max-height:min(720px,calc(100vh - 32px));display:flex;flex-direction:column;box-sizing:border-box;background:#212b58;border-top:3px solid #f0b232;box-shadow:0 8px 30px rgba(0,0,0,.5);color:#fff;font:17px ForcedSquare,Arial,sans-serif;}
#nsws-troll-panel *{box-sizing:border-box;font-family:inherit;}
#nsws-troll-panel .top{display:flex;align-items:center;gap:10px;padding:10px 12px;font-size:21px;}
#nsws-troll-panel .top>span{flex:1;}
#nsws-troll-panel button{flex-shrink:0;min-height:34px;padding:4px 14px;border:0;background:#112052;color:#fff;font-size:16px;cursor:pointer;}
#nsws-troll-panel button:hover,#nsws-troll-panel button:focus-visible{background:#334b77;}
#nsws-troll-panel button.go{background:#f0b232;color:#1a2042;}
#nsws-troll-panel button.go:hover,#nsws-troll-panel button.go:focus-visible{background:#ffd06b;}
#nsws-troll-panel .status{min-height:22px;padding:0 12px 6px;font-size:15px;color:#ffdc85;}
#nsws-troll-panel button.done{background:#2e7d46;}
#nsws-troll-panel button.bad{background:#8a2f3b;}
#nsws-troll-panel .field{display:flex;align-items:center;gap:10px;padding:0 12px 8px;}
#nsws-troll-panel .field>span{width:52px;}
#nsws-troll-panel select,#nsws-troll-panel input{flex:1;min-width:0;height:34px;padding:0 8px;border:0;background:#151c3d;color:#fff;font-size:16px;}
#nsws-troll-panel .rows{overflow-y:auto;overscroll-behavior:contain;padding:0 12px 12px;}
#nsws-troll-panel .row{display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid rgba(255,255,255,.12);}
#nsws-troll-panel .row>div{flex:1;min-width:0;}
#nsws-troll-panel code{display:block;overflow-wrap:anywhere;user-select:text;}
#nsws-troll-panel small{display:block;opacity:.7;font-size:14px;}`;

    function addStyle() {
        if (document.getElementById("nsws-troll-style")) return;
        const style = document.createElement("style");
        style.id = "nsws-troll-style";
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    function add(tag, className, text) {
        if (!layer) {
            addStyle();
            layer = document.createElement("div");
            layer.id = "nsws-troll";
            document.body.appendChild(layer);
        }
        const el = document.createElement(tag);
        el.className = className;
        if (text != null) el.textContent = text;
        layer.appendChild(el);
        return el;
    }

    // Animates the game's picture without touching its styles, so nothing is left behind.
    function picture(frames, ms, options) {
        const animation = document.getElementById("screen")?.animate(frames, { duration: ms, ...options });
        return () => animation?.cancel();
    }

    // Eases into a look, holds it, and eases back out.
    // With less motion asked for, it is there at once and gone at once.
    const hold = (look, ms) => picture(reduced() ? [look, look] : [{}, { ...look, offset: 0.08 }, { ...look, offset: 0.92 }, {}], ms, { easing: "ease-in-out" });

    function emoji(e, size, frames, options) {
        const el = add("div", "e", e);
        el.style.fontSize = size + "px";
        el.animate(frames, { fill: "both", ...options });
        return el;
    }

    function honk() {
        try {
            audio ??= new AudioContext();
            audio.resume();
            for (const [at, length] of [[0, 0.16], [0.24, 0.5]]) {
                for (const pitch of [311, 392]) {
                    const t = audio.currentTime + at;
                    const osc = audio.createOscillator(), gain = audio.createGain();
                    osc.type = "sawtooth";
                    osc.frequency.value = pitch;
                    gain.gain.setValueAtTime(0, t);
                    gain.gain.linearRampToValueAtTime(0.05, t + 0.02);
                    gain.gain.setValueAtTime(0.05, t + length - 0.04);
                    gain.gain.linearRampToValueAtTime(0, t + length);
                    osc.connect(gain).connect(audio.destination);
                    osc.start(t);
                    osc.stop(t + length);
                }
            }
        } catch {}
    }

    function big(text, small) {
        const el = add("div", "big", text);
        const line = document.createElement("small");
        line.textContent = small ?? "";
        el.appendChild(line);
        return el;
    }

    // In a cup these are real things on the track (competitions/src/debris.ts, through seen()). Without a track to
    // fall on, or on a page that hasn't loaded that yet, emoji fall down the screen instead.
    const DROPS = new Set(["ducks", "cones", "balls", "potato", "record"]);
    const onTrack = () => !!window.__nswsTrollRain?.ready();
    function falling(e) {
        if (onTrack() || reduced()) return [];
        return Array.from({ length: 36 }, () => {
            const x = Math.random() * innerWidth, turn = Math.random() * 720 - 360;
            return emoji(e, 28 + Math.random() * 44,
                [{ transform: `translate(${x}px,-90px)` }, { transform: `translate(${x}px,${innerHeight + 90}px) rotate(${turn}deg)` }],
                { duration: 2500 + Math.random() * 2000, delay: Math.random() * 3300, easing: "ease-in" });
        });
    }

    // ms: how long it lasts. moves: left out for players who asked their system for less motion.
    // start(text) returns what to clean up: elements and functions.
    const EFFECTS = {
        flip: { help: "Upside-down game", ms: 7000, start: (_, ms) => [hold({ transform: "rotate(180deg)" }, ms)] },
        mirror: { help: "Left is right, right is left", ms: 8000, start: (_, ms) => [picture([{ transform: "scaleX(-1)" }, { transform: "scaleX(-1)" }], ms)] },
        drunk: {
            help: "The road won't stay still", ms: 10000, moves: true,
            start: (_, ms) => [picture([
                { transform: "none", filter: "none" },
                { transform: "rotate(7deg) scale(1.18)", filter: "blur(2px)" },
                { transform: "rotate(-8deg) scale(1.2)", filter: "blur(1px)" },
                { transform: "rotate(6deg) scale(1.16)", filter: "blur(3px)" },
                { transform: "rotate(-6deg) scale(1.18)", filter: "blur(1px)" },
                { transform: "none", filter: "none" },
            ], ms, { easing: "ease-in-out" })],
        },
        tiny: { help: "Game the size of a stamp", ms: 8000, start: (_, ms) => [hold({ transform: "scale(.3)" }, ms)] },
        potato: { help: "Potato graphics, and potatoes", ms: 9000, start: (_, ms) => [hold({ filter: "blur(5px) saturate(.5)" }, ms)] },
        disco: {
            help: "Slow rainbow colours", ms: 12000, moves: true,
            start: (_, ms) => [picture([{ filter: "hue-rotate(0deg) saturate(1.8)" }, { filter: "hue-rotate(720deg) saturate(1.8)" }], ms)],
        },
        oldtimey: { help: "It's 1920", ms: 10000, start: (_, ms) => [hold({ filter: "grayscale(1) sepia(.7) contrast(1.2)" }, ms)] },
        ducks: { help: "It rains ducks. Drive into them", ms: 8000, start: () => falling("\u{1F986}") },
        cones: { help: "It rains traffic cones", ms: 8000, start: () => falling("\u{1F6A7}") },
        balls: { help: "It rains bouncy beach balls", ms: 8000, start: () => falling("\u26BD") },
        fly: {
            help: "A fly on the screen", ms: 14000, moves: true,
            start: (_, ms) => {
                const frames = [];
                for (let i = 0; i < 16; i++) {
                    const at = `translate(${(0.15 + Math.random() * 0.7) * innerWidth}px,${(0.15 + Math.random() * 0.65) * innerHeight}px) rotate(${Math.random() * 360}deg)`;
                    // Walks somewhere, then sits there for a moment.
                    frames.push({ transform: at, offset: i / 16 }, { transform: at, offset: (i + 0.6) / 16 });
                }
                return [emoji("\u{1FAB0}", 46, frames, { duration: ms })];
            },
        },
        cat: {
            help: "A huge cat walks past", ms: 6500, moves: true,
            start: (_, ms) => {
                const size = Math.min(innerWidth, innerHeight) * 0.7, y = innerHeight - size * 1.1;
                const frames = Array.from({ length: 13 }, (_, i) => ({ transform: `translate(${innerWidth - (i / 12) * (innerWidth + size * 1.4)}px,${y - (i % 2) * 22}px)` }));
                return [emoji("\u{1F408}", size, frames, { duration: ms })];
            },
        },
        honk: { help: "HONK", ms: 2500, start: () => (honk(), [big("HONK HONK \u{1F4EF}")]) },
        crack: {
            help: "Cracked screen", ms: 7000,
            start: () => {
                const w = innerWidth, h = innerHeight, cx = w * (0.35 + Math.random() * 0.3), cy = h * (0.3 + Math.random() * 0.3);
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
                const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                const spokes = Array.from({ length: 13 }, (_, i) => {
                    const angle = ((i + Math.random() * 0.6) / 13) * Math.PI * 2;
                    return Array.from({ length: 7 }, (_, step) => {
                        const r = (step / 6) ** 1.6 * Math.max(w, h), a = angle + (Math.random() - 0.5) * 0.14;
                        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r].map(Math.round).join(" ");
                    });
                });
                const rings = [1, 2, 3].map((step) => "M" + spokes.map((s) => s[step]).join("L") + "Z");
                path.setAttribute("d", spokes.map((s) => "M" + s.join("L")).join("") + rings.join(""));
                path.setAttribute("fill", "none");
                path.setAttribute("stroke", "rgba(255,255,255,.8)");
                path.setAttribute("stroke-width", "2");
                svg.appendChild(path);
                add("div", "").replaceWith(svg);
                return [svg];
            },
        },
        update: {
            help: "Fake update screen", ms: 5000,
            start: () => {
                const el = add("div", "update", "Working on updates");
                const line = document.createElement("div");
                el.appendChild(line);
                let percent = 0;
                const tick = () => (line.textContent = percent + "% complete. Don't turn off your car.");
                tick();
                const timer = setInterval(() => {
                    percent = Math.min(99, percent + 9 + Math.floor(Math.random() * 12));
                    tick();
                }, 350);
                return [el, () => clearInterval(timer)];
            },
        },
        dq: { help: "Fake disqualification", ms: 4500, start: () => [big("DISQUALIFIED", "Reason: driving too well")] },
        record: { help: "Fake world record, and trophies", ms: 4500, start: () => [big("\u{1F3C6} NEW WORLD RECORD! \u{1F3C6}", "0.001 seconds")] },
        say: { help: "Your text across their screen", ms: 6000, text: true, start: (text) => [big(text || "...")] },
    };

    function end(id) {
        const parts = running.get(id);
        running.delete(id);
        for (const part of parts ?? []) typeof part === "function" ? part() : part.remove();
    }

    function stop() {
        for (const id of [...running.keys()]) end(id);
    }

    function run(id, text) {
        if (id === "stop") return stop();
        const effect = Object.hasOwn(EFFECTS, id) ? EFFECTS[id] : null;
        if (!effect || !document.body) return;
        end(id);
        const parts = effect.moves && reduced() ? [] : effect.start(typeof text === "string" ? text : "", effect.ms);
        const timer = setTimeout(() => {
            end(id);
            // The joke is always owned up to, so nobody believes a fake disqualification.
            end("tag");
            const tag = add("div", "tag", GRIN + " You got trolled by the owner");
            const gone = setTimeout(() => end("tag"), 2500);
            running.set("tag", [tag, () => clearTimeout(gone)]);
        }, effect.ms);
        running.set(id, [...parts, () => clearTimeout(timer)]);
    }

    // ---- The owner's list of commands, each with Use and Copy (the chat's grin button, or /troll alone) ----

    let list = null;

    async function copy(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {}
        const box = document.createElement("textarea");
        box.value = text;
        list.el.appendChild(box);
        box.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch {}
        box.remove();
        return ok;
    }

    function make(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text != null) el.textContent = text;
        return el;
    }

    function closePanel() {
        list?.el.remove();
        list = null;
    }

    // use(command) sends one; what the server answers comes back through reply().
    function openPanel(players, use) {
        closePanel();
        addStyle();
        const el = make("div");
        el.id = "nsws-troll-panel";
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-label", "Troll commands");
        // Typing here never drives the car; Esc closes only this.
        for (const type of ["keydown", "keyup", "keypress"]) el.addEventListener(type, (e) => {
            e.stopPropagation();
            if (type === "keydown" && e.key === "Escape") closePanel();
        });
        const top = make("div", "top");
        const close = make("button", "", "Close");
        close.type = "button";
        close.addEventListener("click", closePanel);
        // A click never takes the keyboard from the car.
        el.addEventListener("mousedown", (e) => {
            if (!e.target.closest("select, input, code")) e.preventDefault();
        });
        top.append(make("span", "", GRIN + " Troll commands"), close);

        const who = make("select"), say = make("input");
        say.maxLength = 120;
        say.value = "hello";
        const field = (label, control) => {
            const line = make("label", "field");
            line.append(make("span", "", label), control);
            return line;
        };
        const rows = make("div", "rows");
        const commands = [...Object.entries(EFFECTS), ["stop", { help: "End every effect" }]].map(([id, { help, text }]) => {
            const row = make("div", "row"), what = make("div"), code = make("code"), button = make("button", "", "Copy");
            button.type = "button";
            let timer = 0;
            const go = make("button", "go", "Use");
            go.type = "button";
            go.addEventListener("click", () => {
                reply("Sending...");
                use?.(code.textContent);
            });
            button.addEventListener("click", async () => {
                const ok = await copy(code.textContent);
                button.textContent = ok ? "Copied" : "Failed";
                button.className = ok ? "done" : "bad";
                clearTimeout(timer);
                timer = setTimeout(() => {
                    button.textContent = "Copy";
                    button.className = "";
                }, 1500);
            });
            what.append(code, make("small", "", help));
            row.append(what, go, button);
            rows.appendChild(row);
            return () => (code.textContent = "/troll " + id + " " + who.value + (text ? " " + (say.value.trim() || "hello") : ""));
        });
        const update = () => commands.forEach((write) => write());
        who.addEventListener("change", () => {
            update();
            who.blur();
        });
        say.addEventListener("keydown", (e) => e.key === "Enter" && say.blur());
        const status = make("div", "status");
        status.setAttribute("role", "status");
        say.addEventListener("input", update);
        el.append(top, field("Who", who), field("Say", say), status, rows);
        document.body.appendChild(el);
        list = { el, who, update, status };
        setPlayers(players);
    }

    function reply(text) {
        if (list) list.status.textContent = text;
    }

    // The cup's players, as the chat hears them; the one picked stays picked while they are here.
    function setPlayers(names) {
        if (!list) return;
        const { who, update } = list;
        const next = ["everyone", "everyone+me", ...new Set(names)];
        if (next.join("\n") === [...who.options].map((o) => o.value).join("\n")) return;
        const was = who.value;
        who.replaceChildren(...next.map((name) => new Option(name === "everyone" ? "Everyone else" : name === "everyone+me" ? "Everyone and me" : name, name)));
        who.value = next.includes(was) ? was : "everyone";
        update();
    }

    // ---- What everyone else sees: the trolled player's car ----

    // The sign over the car. say shows its text instead.
    const SIGNS = {
        flip: "\u{1F643}", mirror: "\u{1FA9E}", drunk: "\u{1F974}", tiny: "\u{1F90F}", potato: "\u{1F954}", disco: "\u{1FAA9}",
        oldtimey: "\u{1F4FD}\uFE0F", ducks: "\u{1F986}\u{1F986}\u{1F986}", cones: "\u{1F6A7}", balls: "\u26BD", fly: "\u{1FAB0}", cat: "\u{1F408}", honk: "HONK \u{1F4EF}", crack: "\u{1F4A5}",
        update: "Updating... 99%", dq: "DISQUALIFIED", record: "\u{1F3C6} 0.001 s",
    };
    const EASE_MS = 500;
    const nameKey = (name) => String(name).trim().toLowerCase();
    const trolled = new Map(); // player name -> Map(effect id -> { at, until, text })
    const drawn = new Map(); // car -> { sign, signKey, glow }

    function seen(id, text, names) {
        if (!Array.isArray(names)) return;
        const now = performance.now();
        const rain = window.__nswsTrollRain;
        if (id === "stop") rain?.stop(names);
        else if (DROPS.has(id) && onTrack()) rain.drop(id, names);
        for (const name of names) {
            const key = nameKey(name);
            if (id === "stop") trolled.delete(key);
            else if (Object.hasOwn(EFFECTS, id)) {
                if (!trolled.has(key)) trolled.set(key, new Map());
                const effects = trolled.get(key);
                effects.delete(id); // the newest one's sign shows
                effects.set(id, { at: now, until: now + EFFECTS[id].ms, text: typeof text === "string" ? text : "" });
            }
        }
    }

    function dropSign(look) {
        if (!look.sign) return;
        look.sign.removeFromParent();
        look.sign.geometry.dispose();
        look.sign.material.map.dispose();
        look.sign.material.dispose();
        look.sign = null;
    }

    // Built like the game's own name tags (main.bundle.js), and turned to the camera as it is drawn.
    function makeSign(T, text) {
        const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
        const font = "bold 64px ForcedSquare, Arial, sans-serif";
        g.font = font;
        canvas.width = Math.min(1600, Math.ceil(g.measureText(text).width) + 40);
        canvas.height = 96;
        g.fillStyle = "rgba(26,32,66,.8)";
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.font = font;
        g.fillStyle = "#ffdc85";
        g.fillText(text, 20, 70, canvas.width - 40);
        const map = new T.Texture(canvas);
        map.needsUpdate = true;
        const height = 0.6;
        const sign = new T.Mesh(new T.PlaneGeometry(height * canvas.width / canvas.height, height), new T.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
        sign.renderOrder = 2;
        sign.frustumCulled = false;
        sign.onBeforeRender = (_renderer, _scene, camera) => {
            sign.quaternion.setFromRotationMatrix(camera.matrixWorld);
            // Up close it stops growing, so a car alongside never fills the screen with its sign.
            const e = camera.matrixWorld.elements;
            sign.scale.setScalar(Math.min(1, Math.hypot(e[12] - sign.position.x, e[13] - sign.position.y, e[14] - sign.position.z) / 14));
            sign.updateMatrixWorld(true);
        };
        return sign;
    }

    function glow(car, color) {
        car.object3D.traverse((e) => {
            if (!e.isMesh) return;
            for (const m of Array.isArray(e.material) ? e.material : [e.material]) {
                if (!m.emissive?.isColor) continue;
                // The same saved colour as the bumper cars' glow (cupPulse), so the two never save each other's.
                m.userData.__nswsEmissive ??= m.emissive.clone();
                m.emissive.copy(m.userData.__nswsEmissive);
                if (color) m.emissive.lerp(color, 0.7);
            }
        });
    }

    function restore(car, look) {
        dropSign(look);
        const body = car.object3D;
        body.position.set(0, 0, 0);
        body.quaternion.set(0, 0, 0, 1);
        body.scale.set(1, 1, 1);
        if (look.glow) glow(car, null);
        drawn.delete(car);
    }

    // Moves the whole drawn car about its own place. Its state (where it is, what it hits) and its camera stay.
    function drawCar(T, car, effects, now) {
        let look = drawn.get(car);
        if (!look) drawn.set(car, (look = { sign: null, signKey: "", glow: false }));
        const at = car.getPosition(), turn = car.getQuaternion();
        const up = new T.Vector3(0, 1, 0).applyQuaternion(turn), ahead = new T.Vector3(0, 0, 1).applyQuaternion(turn);
        const spin = new T.Quaternion();
        const rotate = (axis, angle) => spin.premultiply(new T.Quaternion().setFromAxisAngle(axis, angle));
        let scale = 1, disco = false, last = null;
        for (const [id, effect] of effects) {
            last = [id, effect];
            const k = Math.max(0, Math.min(1, (now - effect.at) / EASE_MS, (effect.until - now) / EASE_MS));
            const t = (now - effect.at) / 1000;
            if (id === "flip") rotate(ahead, Math.PI * k);
            else if (id === "mirror") rotate(up, Math.PI * k); // drives backwards
            else if (id === "drunk") {
                rotate(ahead, 0.35 * k * Math.sin(t * 2.6));
                rotate(up, 0.45 * k * Math.sin(t * 1.9));
            } else if (id === "tiny") scale = 1 - 0.65 * k;
            else if (id === "disco") {
                disco = true;
                glow(car, new T.Color().setHSL((t / 6) % 1, 1, 0.5));
            }
        }
        if (look.glow && !disco) glow(car, null);
        look.glow = disco;
        // Turned about the middle of the car, shrunk towards the road.
        const pivot = at.clone().addScaledVector(up, scale < 1 ? -0.3 : 0.35);
        const body = car.object3D;
        body.quaternion.copy(spin);
        body.scale.setScalar(scale);
        body.position.copy(pivot).sub(pivot.clone().multiplyScalar(scale).applyQuaternion(spin));

        const [id, effect] = last;
        const text = id === "say" ? [...effect.text].slice(0, 40).join("") : SIGNS[id];
        if (look.signKey !== text || !look.sign) {
            dropSign(look);
            look.signKey = text;
            look.sign = makeSign(T, text);
            body.parent?.add(look.sign);
        }
        look.sign.visible = body.visible;
        look.sign.position.set(at.x, at.y + 2.7, at.z);
    }

    // players: the cup's, as { name, car }; car is null for one not on the track. Cuppa calls this each frame.
    function drawCars(players) {
        if (!trolled.size && !drawn.size) return;
        const T = window.__nswsTHREE;
        if (!T) return;
        const now = performance.now();
        for (const [name, effects] of trolled) {
            for (const [id, effect] of effects) if (now >= effect.until) effects.delete(id);
            if (!effects.size) trolled.delete(name);
        }
        const here = new Set();
        for (const { name, car } of players()) {
            const effects = car && trolled.get(nameKey(name));
            if (!effects) continue;
            here.add(car);
            drawCar(T, car, effects, now);
        }
        for (const [car, look] of [...drawn]) if (!here.has(car)) restore(car, look);
    }

    window.__nswsTroll = {
        seen,
        drawCars,
        openPanel,
        closePanel,
        togglePanel: (players, use) => (list ? closePanel() : openPanel(players, use)),
        reply,
        setPlayers,
        effects: Object.entries(EFFECTS).map(([id, { help, text }]) => ({ id, help, text: !!text })),
        run,
        stop,
    };
})();

// Checkpoint colours and checkpoint numbers while driving, for Not So Weekly Shorts' own game (races, replays and
// editor Tests run here, not in Better Editor's frame).
// Colours: Better Editor's editor saves a colour per checkpoint in the part's colour byte (BE1 codes only). 48 to 55 are
// the banner colours on ground that follows the environment, 56 to 79 the same eight on a fixed ground: 56 + (g - 1) * 8 + k
// for ground g (1 Summer, 2 Winter, 3 Desert) and banner k. Every checkpoint part gets a colour slot per banner (cpSlots,
// from the part's constructor in main.bundle.js and the simulation worker, which loads this file first) and hidden ones on
// Winter and Desert ground, and the track's meshes take the slot of the ground a checkpoint really has (cpSlot), so 56 to 79
// need none of their own. The colours and ids are Better Editor's (tm_runtime.js, CP_COLORS to cpSlot): keep them identical.
// Loaded before main.bundle.js, so the table is there when the stock parts are made.
// Numbers: the editor's white number in every checkpoint, also in races and replays when the Checkpoint numbers setting
// is on (main.bundle.js calls __nswsCpNums.show with the track scene after building it, and set when the setting changes).
(function () {
    "use strict";
    const CP_FIRST = 48;
    const srgb = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
    const linHex = (r, g, b) => "#" + [r, g, b].map((c) => srgb(c).toString(16).padStart(2, "0")).join("");
    const CP_COLORS = [
        ["Blue", 0.02, 0.16, 0.8],
        ["Cyan", 0.0, 0.5, 0.75],
        ["Green", 0.04, 0.55, 0.04],
        ["Lime", 0.32, 0.75, 0.0],
        ["Orange", 0.9, 0.17, 0.0],
        ["Purple", 0.3, 0.04, 0.75],
        ["Pink", 0.85, 0.12, 0.45],
        ["White", 0.8, 0.8, 0.8],
    ].map(([name, r, g, b], k) => ({ id: CP_FIRST + k, name, hex: linHex(r, g, b) }));
    // One set of banners for each ground: the environment's, Summer, Winter, Desert.
    const isCpColor = (c) => c >= CP_FIRST && c < CP_FIRST + 4 * CP_COLORS.length;
    // The banner's own id (48 to 55), or 0 for the yellow one.
    const cpBanner = (c) => (isCpColor(c) ? CP_FIRST + ((c - CP_FIRST) % CP_COLORS.length) : 0);
    // The ground's colour id: 0 follows the environment.
    const cpGround = (c) => (isCpColor(c) ? Math.floor((c - CP_FIRST) / CP_COLORS.length) : c);
    // Does a part with these colour slots (a Map) have this colour?
    const cpHas = (slots, c) => slots.has(cpBanner(c) || c);
    const CP_HIDDEN = 256;
    const hiddenId = (c, env) => CP_HIDDEN + (c - CP_FIRST) * 4 + env;
    // Colour ids of the environments' own colours: Summer 1, Winter 2, Desert 3.
    function cpSlots(slots, isCheckpoint) {
        if (!isCheckpoint || !Array.isArray(slots)) return slots;
        const env = new Map(slots.map((s) => [s.id, s])),
            base = env.get(1) ?? slots[0] ?? { colors: {} },
            out = slots.slice();
        for (const c of CP_COLORS) {
            const paint = { Checkpoint: c.hex, CpJoinBanner: c.hex };
            out.push({ id: c.id, colors: { ...base.colors, ...paint } });
            for (const e of [2, 3]) if (env.has(e)) out.push({ id: hiddenId(c.id, e), colors: { ...env.get(e).colors, ...paint } });
        }
        return out;
    }
    function cpSlot(color, envColor) {
        if (!isCpColor(color)) return color;
        const ground = cpGround(color) || envColor,
            banner = cpBanner(color);
        return ground == 2 || ground == 3 ? hiddenId(banner, ground) : banner;
    }
    self.__nswsCp = { CP_COLORS, isCpColor, cpBanner, cpGround, cpHas, cpSlots, cpSlot };
    if (typeof document == "undefined") return;

    // ---- Numbers while driving ----
    let on = false;
    const shown = new Map(); // track scene -> its meshes
    const looks = new Map(); // text -> { tex, w, h, base }
    const PX = 64; // canvas pixels per unit; the number is 4 units tall like the editor's (font size 4)
    function look(K, text) {
        let l = looks.get(text);
        if (l && l.T == K.THREE.Texture) return l;
        const c = document.createElement("canvas"),
            g = c.getContext("2d"),
            font = "bold " + 4 * PX + "px ForcedSquare, Arial, sans-serif";
        g.font = font;
        const w = Math.ceil(g.measureText(text).width) + PX;
        c.width = w;
        c.height = 5 * PX;
        g.font = font;
        g.fillStyle = "#fff";
        g.textAlign = "center";
        g.textBaseline = "alphabetic";
        g.fillText(text, w / 2, 4 * PX);
        const tex = new K.THREE.Texture(c);
        tex.needsUpdate = true;
        l = { T: K.THREE.Texture, tex, w: w / PX, h: 5, base: 4 };
        looks.set(text, l);
        return l;
    }
    function hide(track) {
        const list = shown.get(track);
        if (!list) return;
        shown.delete(track);
        for (const m of list) {
            m.parent?.remove(m);
            m.geometry.dispose();
            m.material.dispose();
        }
    }
    // One number for each joined checkpoint (Better Editor's expandable pieces), as the editor shows them.
    function show(track) {
        hide(track);
        const K = track?.__beCpKit?.();
        if (!K) return;
        let cps;
        try {
            cps = track.getCheckpoints();
        } catch (err) {
            console.warn("Checkpoint numbers:", err);
            return;
        }
        if (!cps.length) return;
        const T = K.THREE,
            list = [],
            flip = new T.Quaternion().setFromEuler(new T.Euler(0, Math.PI, 0));
        for (const n of self.TM?.joinLabels?.(cps) ?? cps) {
            const q = K.quat(n.rotation, n.rotationAxis),
                p = new T.Vector3(...n.detector.center).add(new T.Vector3(0, -1.3, 0)).applyQuaternion(q);
            p.add(new T.Vector3(n.x * K.partSize, n.y * K.partSize, n.z * K.partSize));
            const l = look(K, String(n.checkpointOrder + 1));
            for (const back of [false, true]) {
                const geo = new T.PlaneGeometry(l.w, l.h);
                geo.translate(0, l.h / 2 - (l.h - l.base), 0); // the canvas's baseline on the label's point
                const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map: l.tex, transparent: true, alphaTest: 0.5, depthWrite: false, toneMapped: false }));
                m.position.copy(p);
                m.quaternion.copy(q);
                back && m.quaternion.multiply(flip);
                m.visible = on;
                m.renderOrder = 5;
                m.name = "be-cp-number";
                K.scene.add(m);
                list.push(m);
            }
        }
        shown.set(track, list);
    }
    function set(v) {
        on = !!v;
        for (const list of shown.values()) for (const m of list) m.visible = on;
    }
    window.__nswsCpNums = { on: () => on, set, show, hide };
})();

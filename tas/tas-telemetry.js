/*
 * PolyTrack TAS — telemetry in the Replay Editor (ported from the Tweaks mod's telemetry panel).
 *
 * A panel on the right of the screen for the car you watch. Every value has a picture for reading at a
 * glance and an exact number next to it:
 *
 *   - speed (2 decimals), and the car's acceleration along and across itself (a g-circle);
 *   - the inputs, and the steering angle;
 *   - per wheel: suspension length and how far it is compressed, grip, and whether it touches the ground;
 *   - the car's attitude against the direction it is travelling: the total angle between the nose and
 *     the travel direction, and its yaw, pitch and roll parts;
 *   - the last checkpoint: this car's time there and every other car's, ordered by that time — earlier
 *     first, alphabetical on a tie — with each one's difference;
 *   - air time, wheels on the ground, top speed and distance so far, the last hit, rotation rate, position.
 *
 * The "Telemetry on/off" key (Settings → Controls → TAS) shows and hides it.
 *
 * Where the numbers come from: the physics sends the car's state for every simulated millisecond
 * (position, rotation, per-wheel suspension length and velocity, ground contact, skid info, steering,
 * inputs, checkpoint count). Velocity is not part of it, so it is taken from two positions 8 ms apart
 * (it agrees with the game's own speed to 0.01 %), rotation rate from two rotations, and acceleration
 * from two velocities 25 ms apart. Grip is the wheel's skid info (100 % = full grip, 0 % in the air),
 * suspension in centimetres, as in the game's own replay graphs.
 *
 * When a car's lane resumes from a save point (tas-lane.js), its frames after that point are simulated
 * again, so the running totals kept for them are cut back too (cut()).
 */
(function () {
  'use strict';

  // measured on world-record replays (the Tweaks mod's self-test, role physprobe)
  const SUSP_FREE = 0.12;          // m: a wheel's suspension length when it hangs free
  const WHEEL_RADIUS = 0.333;      // m
  const G = 9.81;                  // m/s² per g
  const W_VEL = 8;                 // ms between the two positions a velocity comes from
  const W_ACC = 25;                // ms between the two velocities an acceleration comes from
  const TEXT_MS = 66;              // how often the numbers are rewritten
  const DRAW_MS = 15;              // and the drawings: at most about 60 times a second
  const WHEEL_NAMES = ['FL', 'FR', 'RL', 'RR'];
  const RAD = 180 / Math.PI;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const fmtTime = (ms) => {
    if (ms == null || !isFinite(ms)) return '—';
    ms = Math.round(ms);
    const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, r = ms % 1000;
    return (m ? m + ':' + String(s).padStart(2, '0') : String(s)) + '.' + String(r).padStart(3, '0');
  };
  const signed = (v, d) => (v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : v > 0 ? '+' : '±') + Math.abs(v).toFixed(d));

  // ---------------------------------------------------------------- vectors
  /** (x, y, z) rotated by quaternion q. */
  function qrot(q, x, y, z) {
    const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
    return { x: ix * q.w - iw * q.x - iy * q.z + iz * q.y, y: iy * q.w - iw * q.y - iz * q.x + ix * q.z, z: iz * q.w - iw * q.z - ix * q.y + iy * q.x };
  }
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const scale = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
  const len = (a) => Math.hypot(a.x, a.y, a.z);
  const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  /** The car's own axes in the world: forward (+z), up (+y), left (+x). */
  const axesOf = (q) => ({ F: qrot(q, 0, 0, 1), U: qrot(q, 0, 1, 0), L: qrot(q, 1, 0, 0) });

  /** Velocity (m/s, world) between two states, or null when they are not a few ms apart on one run. */
  function velocity(a, b) {
    if (!a || !b) return null;
    const dt = (a.frames - b.frames) / 1000;
    if (!(dt > 0) || dt > 0.1) return null;
    const v = scale(sub(a.position, b.position), 1 / dt);
    return len(v) > 300 ? null : v;                       // over 1000 km/h: a teleport (a reset)
  }

  /** Angular velocity (rad/s, world) between two states. */
  function spin(a, b) {
    if (!a || !b) return null;
    const dt = (a.frames - b.frames) / 1000;
    if (!(dt > 0) || dt > 0.1) return null;
    const q1 = a.quaternion, q0 = b.quaternion;
    // q1 * conj(q0)
    let w = q1.w * q0.w + q1.x * q0.x + q1.y * q0.y + q1.z * q0.z;
    let x = -q1.w * q0.x + q1.x * q0.w - q1.y * q0.z + q1.z * q0.y;
    let y = -q1.w * q0.y + q1.y * q0.w - q1.z * q0.x + q1.x * q0.z;
    let z = -q1.w * q0.z + q1.z * q0.w - q1.x * q0.y + q1.y * q0.x;
    if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
    const s = Math.hypot(x, y, z);
    if (s < 1e-9) return { x: 0, y: 0, z: 0 };
    const angle = 2 * Math.atan2(s, w);
    return scale({ x, y, z }, angle / s / dt);
  }

  // ---------------------------------------------------------------- what a run did so far
  /** Distance, top speed, air time and hits, fed one state at a time in frame order. */
  class Tally {
    constructor() { this.reset(); }
    reset() {
      this.prev = null; this.dist = 0; this.top = 0;
      this.airSince = -1;                                 // frame the wheels last left the ground, -1 while on it
      this.lastAir = 0;                                   // ms, the last completed time in the air
      this.hitFrame = -1; this.hitSize = 0;
    }
    add(s) {
      const p = this.prev;
      if (p && s.frames === p.frames + 1 && s.hasStarted) {
        const d = len(sub(s.position, p.position));
        if (d < 1) this.dist += d;                        // a metre in a millisecond is a teleport, not driving
      }
      if (s.hasStarted && Math.abs(s.speedKmh) > this.top) this.top = Math.abs(s.speedKmh);
      const on = s.wheelContact[0] || s.wheelContact[1] || s.wheelContact[2] || s.wheelContact[3];
      if (on) {
        if (this.airSince >= 0) { this.lastAir = s.frames - this.airSince; this.airSince = -1; }
      } else if (this.airSince < 0 && s.hasStarted) this.airSince = s.frames;
      let hit = 0;
      for (const i of s.collisionImpulses) if (Math.abs(i) > hit) hit = Math.abs(i);
      if (hit > 1) { this.hitFrame = s.frames; this.hitSize = hit; }
      this.prev = s;
    }
  }

  /** The same, kept for every frame of a car so any moment of it can be looked at; it grows with the run and can be cut back. */
  class ReplayTally {
    constructor(entry) {
      this.entry = entry;
      this.cap = 0;
      this.grow(65536);
      this.done = 0;
      this.t = new Tally();
    }
    grow(cap) {
      const old = this.cap ? this : null;
      const n = { dist: new Float64Array(cap), top: new Float32Array(cap), airSince: new Int32Array(cap), lastAir: new Int32Array(cap), hitFrame: new Int32Array(cap), hitSize: new Float32Array(cap) };
      if (old) for (const k in n) n[k].set(old[k].subarray(0, this.done));
      Object.assign(this, n);
      this.cap = cap;
    }
    /** Frames after `frame` are being simulated again: forget what was worked out from them. */
    cut(frame) {
      if (this.done <= frame + 1) return;
      if (frame < 0) { this.done = 0; this.t.reset(); return; }
      this.done = frame + 1;
      const t = this.t;
      t.dist = this.dist[frame]; t.top = this.top[frame]; t.airSince = this.airSince[frame]; t.lastAir = this.lastAir[frame];
      t.hitFrame = this.hitFrame[frame]; t.hitSize = this.hitSize[frame];
      t.prev = this.entry.replay.getFrame(frame);
    }
    /** Reads the frames simulated since last time, for at most `ms` of this frame. */
    advance(ms) {
      const until = performance.now() + ms;
      const last = this.entry.replay.getLastFrame().numberOfFrames;
      while (this.done <= last) {
        const s = this.entry.replay.getFrame(this.done);
        if (!s) break;
        if (this.done >= this.cap) this.grow(this.cap * 2);
        this.t.add(s);
        const i = this.done, t = this.t;
        this.dist[i] = t.dist; this.top[i] = t.top; this.airSince[i] = t.airSince; this.lastAir[i] = t.lastAir;
        this.hitFrame[i] = t.hitFrame; this.hitSize[i] = t.hitSize;
        this.done++;
        if ((this.done & 127) === 0 && performance.now() > until) break;
      }
    }
    view(frame) {
      if (frame < 0 || frame >= this.done) return null;
      const a = this.airSince[frame], h = this.hitFrame[frame];
      return { dist: this.dist[frame], top: this.top[frame], air: a >= 0 ? frame - a : 0, lastAir: this.lastAir[frame],
        hitAgo: h >= 0 ? frame - h : null, hitSize: this.hitSize[frame] };
    }
  }

  /** Where a car's run finishes, from its own frames (a TAS car's "time" is how long it runs, not a finish). */
  function finishOf(e) {
    const s = e.replay.getFrame(e.replay.getLastFrame().numberOfFrames);
    return s && s.finishFrames != null ? s.finishFrames : null;
  }

  // ---------------------------------------------------------------- where the data comes from
  /** The Replay Editor: the watched car, and every other car in it. */
  class ReplaySource {
    constructor(api) { this.api = api; this.tallies = new Map(); }
    hud() { try { return this.api.hud(); } catch { return null; } }
    sync() {
      const cars = this.api.cars();
      if (!cars || !cars.length) return false;
      const e = cars[this.api.focus()];
      let t = this.tallies.get(e);
      if (!t) { t = new ReplayTally(e); this.tallies.set(e, t); }
      t.advance(2);
      return true;
    }
    cut(entry, frame) { const t = this.tallies.get(entry); if (t) t.cut(frame); }
    focus() {
      const e = this.api.cars()[this.api.focus()];
      const s = e.car.getCarState();
      if (!s) return null;
      const t = this.tallies.get(e);
      const cps = e.checkpointTimes.map((x) => x.numberOfFrames);
      return { name: e.settings.nickname || 'Car', state: s, at: (n) => (n >= 0 ? e.replay.getFrame(n) : null),
        tally: t ? t.view(s.frames) : null, cps, finish: s.finishFrames != null ? s.finishFrames : null, entry: e };
    }
    rivals() {
      const cars = this.api.cars(), k = this.api.focus();
      const out = [];
      cars.forEach((e, i) => {
        if (i === k) return;
        out.push({ name: e.settings.nickname || 'Car', cps: e.checkpointTimes.map((x) => x.numberOfFrames), finish: finishOf(e) });
      });
      return out;
    }
    checkpointCount() { try { return this.api.track().getTotalNumberOfCheckpointIndices(); } catch { return null; } }
    settings() { try { return this.api.settings(); } catch { return null; } }
  }

  // ---------------------------------------------------------------- measuring
  /** Everything the panel shows, for the watched car at its current frame. */
  function measure(f) {
    const s = f.state, n = s.frames;
    const m = { frame: n, speed: Math.abs(s.speedKmh), started: s.hasStarted, controls: s.controls, steering: s.steering * RAD,
      position: s.position, wheels: [], tally: f.tally };
    const ax = axesOf(s.quaternion);
    const s1 = f.at(n - W_VEL);
    const v = velocity(s, s1);
    m.v = v;
    if (v && len(v) > 1) {
      const sp = len(v), vf = dot(v, ax.F), vl = dot(v, ax.L), vu = dot(v, ax.U);
      m.total = Math.acos(clamp(vf / sp, -1, 1)) * RAD;
      m.yaw = Math.atan2(vl, vf) * RAD;                                  // + : nose right of the travel direction
      m.pitch = Math.atan2(-vu, Math.hypot(vf, vl)) * RAD;               // + : nose above it
      const nrm = scale(v, 1 / sp), up = { x: 0, y: 1, z: 0 };
      const a = sub(up, scale(nrm, dot(up, nrm))), b = sub(ax.U, scale(nrm, dot(ax.U, nrm)));
      if (len(a) > 0.05 && len(b) > 0.05) m.roll = Math.atan2(dot(cross(a, b), nrm), dot(a, b)) * RAD;   // + : right side down
      m.travel = { f: vf / sp, l: vl / sp, u: vu / sp };
    }
    const w = spin(s, s1);
    if (w) { m.yawRate = -dot(w, ax.U) * RAD; m.pitchRate = -dot(w, ax.L) * RAD; m.rollRate = dot(w, ax.F) * RAD; }
    const s2 = f.at(n - W_ACC), s3 = f.at(n - W_ACC - W_VEL);
    const v0 = velocity(s2, s3);
    if (v && v0) {
      const acc = scale(sub(v, v0), 1000 / (n - s2.frames));
      m.long = dot(acc, ax.F) / G;
      m.lat = -dot(acc, ax.L) / G;                                        // + : towards the car's right
    }
    let down = 0;
    for (let i = 0; i < 4; i++) {
      const on = !!s.wheelContact[i], L = s.wheelSuspensionLength[i], rot = s.wheelDeltaRotation[i];
      if (on) down++;
      const skidLimit = Math.pow(Math.min(1, Math.abs(rot) / 0.08), 3) * 0.5;    // the game draws skid marks below this
      m.wheels.push({ on, length: L, comp: (SUSP_FREE - L) / SUSP_FREE, vel: s.wheelSuspensionVelocity[i],
        grip: on ? s.wheelSkidInfo[i] : null, sliding: on && s.wheelSkidInfo[i] < skidLimit, spin: rot * 1000 * WHEEL_RADIUS * 3.6 });
    }
    m.down = down;
    return m;
  }

  /** The checkpoint table: the watched car's last checkpoint, and everyone's time there. */
  function standings(f, rivals, total) {
    const s = f.state, now = s.frames;
    const done = f.cps.filter((t) => t <= now).length;
    const finished = f.finish != null && f.finish <= now;
    const stage = finished ? { label: 'Finish', key: 'finish' } : done > 0 ? { label: 'Checkpoint ' + done + (total ? ' / ' + total : ''), key: done - 1 } : { label: 'Start', key: null };
    const mine = finished ? f.finish : done > 0 ? f.cps[done - 1] : null;
    const rows = [{ name: f.name, you: true, time: mine }];
    for (const r of rivals) {
      const t = stage.key === 'finish' ? r.finish : stage.key == null ? null : (r.cps[stage.key] != null ? r.cps[stage.key] : null);
      rows.push({ name: r.name, you: false, time: t, diff: mine != null && t != null ? mine - t : null });
    }
    // earlier first; a tie, or no time at all, goes alphabetical
    rows.sort((a, b) => {
      if (a.time != null && b.time != null && a.time !== b.time) return a.time - b.time;
      if ((a.time == null) !== (b.time == null)) return a.time == null ? 1 : -1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return { stage, mine, rows };
  }

  // ---------------------------------------------------------------- the panel
  const CSS = `
.tas-tm { position:absolute; left:0; top:0; z-index:1; width:286px; max-height:calc(100% - 16px); box-sizing:border-box; display:flex; flex-direction:column; overflow:hidden;
  background:#171f45f2; border-radius:6px; box-shadow:0 6px 24px #0007; color:#f3f5ff; font:13px/1.35 system-ui,"Segoe UI",sans-serif; font-style:normal; letter-spacing:0;
  text-align:left; text-shadow:none; pointer-events:auto; user-select:none; contain:layout paint; font-variant-numeric:tabular-nums; }
.tas-tm.hidden { display:none; }
.tas-tm * { font-family:inherit; font-style:normal; }
.tas-tm .hd { flex:none; display:flex; align-items:center; gap:8px; padding:0 4px 0 12px; height:34px; background:#212c62; cursor:grab; touch-action:none; }
.tas-tm.held .hd { cursor:grabbing; background:#33407f; }
.tas-tm.held { box-shadow:0 12px 36px #000a; }
.tas-tm .who { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; }
.tas-tm .clock { color:#ffdd33; font-weight:600; }
.tas-tm .hd button { all:unset; width:26px; height:26px; border-radius:3px; text-align:center; font-size:15px; line-height:26px; color:#c3cdf2; cursor:pointer; }
.tas-tm .hd button:hover { background:#4050a6; color:#fff; }
.tas-tm .body { overflow-y:auto; scrollbar-width:thin; scrollbar-color:#4b5aa6 transparent; }
.tas-tm .sec { padding:0 12px; border-top:1px solid #2c3873; }
.tas-tm .sec.first { border:none; padding:10px 12px; }
.tas-tm .cap { display:flex; align-items:center; gap:7px; height:28px; color:#96a3d6; font-size:12px; font-weight:600; cursor:pointer; }
.tas-tm .cap:hover { color:#fff; }
.tas-tm .cap::before { content:""; width:5px; height:5px; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:rotate(45deg) translate(-1px,-1px); }
.tas-tm .shut > .cap::before { transform:rotate(-45deg); }
.tas-tm .cap > span + span { margin-left:auto; color:#f3f5ff; font-weight:400; }
.tas-tm .in { padding-bottom:10px; }
.tas-tm .shut > .in { display:none; }
.tas-tm .row { display:flex; align-items:center; gap:12px; }
.tas-tm .lbl { color:#96a3d6; font-size:12px; }
.tas-tm .dim { color:#96a3d6; }
.tas-tm canvas { display:block; flex:none; }
.tas-tm .speed { font:34px/1 ForcedSquare,system-ui,sans-serif; font-style:normal; margin-bottom:4px; }
.tas-tm .speed small { font-size:14px; color:#96a3d6; margin-left:6px; }
.tas-tm .kv { display:grid; grid-template-columns:auto 1fr; gap:1px 8px; align-items:baseline; }
.tas-tm .kv.two { grid-template-columns:auto 1fr auto 1fr; column-gap:10px; }
.tas-tm .kv > .v { text-align:right; white-space:nowrap; }
.tas-tm .keys { display:grid; grid-template-columns:repeat(3,22px); grid-template-rows:repeat(2,20px); gap:3px; flex:none; }
.tas-tm .key { display:flex; align-items:center; justify-content:center; font-size:11px; border-radius:3px; background:#2c3873; color:#96a3d6; }
.tas-tm .key.on { background:#ffdd33; color:#131a3a; }
.tas-tm .key.up { grid-area:1/2; } .tas-tm .key.left { grid-area:2/1; } .tas-tm .key.down { grid-area:2/2; } .tas-tm .key.right { grid-area:2/3; } .tas-tm .key.reset { grid-area:1/3; }
.tas-tm .steer { flex:1; }
.tas-tm .steer > div:first-child { display:flex; justify-content:space-between; margin-bottom:6px; }
.tas-tm .bar { position:relative; height:8px; border-radius:4px; background:#0e1433; overflow:hidden; }
.tas-tm .bar > i { position:absolute; top:0; bottom:0; background:#ffdd33; }
.tas-tm .bar > b { position:absolute; left:50%; top:0; bottom:0; width:1px; background:#fff8; }
.tas-tm table { border-collapse:collapse; flex:1; }
.tas-tm td, .tas-tm th { padding:1px 0 1px 8px; white-space:nowrap; text-align:right; }
.tas-tm th { font-weight:400; font-size:12px; color:#96a3d6; }
.tas-tm td:first-child { text-align:left; padding-left:0; color:#c3cdf2; }
.tas-tm .slide { color:#ff7676; }
.tas-tm .air { color:#96a3d6; }
.tas-tm .angles { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; text-align:center; }
.tas-tm .angles canvas { margin:0 auto 2px; }
.tas-tm .cp { display:grid; grid-template-columns:14px 1fr auto 52px; column-gap:7px; padding:2px 5px; line-height:1.4; margin:0 -5px; border-radius:3px; align-items:center; }
.tas-tm .cp > span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tas-tm .cp > .t, .tas-tm .cp > .d { text-align:right; }
.tas-tm .cp.you { background:#33407f; }
.tas-tm .cp .d.slower { color:#ff7676; } .tas-tm .cp .d.faster { color:#6bf178; }
.tas-tm .cp .g { position:relative; grid-column:2/-1; height:3px; border-radius:2px; background:#0e1433; overflow:hidden; margin-bottom:2px; }
.tas-tm .cp .g > i { position:absolute; top:0; bottom:0; }
.tas-tm .cp .g > i.slower { right:50%; background:#ff7676; } .tas-tm .cp .g > i.faster { left:50%; background:#6bf178; }
.tas-tm .cp .g > b { position:absolute; left:50%; top:0; bottom:0; width:1px; background:#fff6; }
.tas-tm .cp.you .g, .tas-tm .none .g { display:none; }
`;

  /** Something remembered for next time: read it, or with a third value write it. */
  function keep(key, def, v) {
    try {
      if (v !== undefined) localStorage.setItem(key, JSON.stringify(v));
      else return JSON.parse(localStorage.getItem(key)) || def;
    } catch { }
    return def;
  }

  /** A text node that is only rewritten when its value changes. */
  class Field {
    constructor(parent, cls, text) { this.node = el('span', cls, text || ''); parent.appendChild(this.node); this.value = text || ''; }
    set(text) { if (text !== this.value) { this.value = text; this.node.textContent = text; } }
  }

  /** A small canvas drawn at the screen's pixel density. */
  function canvas(w, h) {
    const c = el('canvas');
    const k = Math.min(3, window.devicePixelRatio || 1);
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.style.width = w + 'px'; c.style.height = h + 'px';
    const g = c.getContext('2d');
    g.scale(k, k);
    return { c, g, w, h };
  }

  const gripColour = (grip) => {
    if (grip == null) return 'rgba(255,255,255,0.12)';
    const t = clamp(grip, 0, 1);
    return 'hsl(' + Math.round(t * 120) + ',75%,55%)';                 // red (no grip) → green (full)
  };

  class Panel {
    constructor(hud) {
      if (!document.getElementById('tas-tm-css')) { const st = el('style'); st.id = 'tas-tm-css'; st.textContent = CSS; document.head.appendChild(st); }
      const root = this.root = el('div', 'tas-tm');
      const hd = this.head = el('div', 'hd');
      hd.title = 'Drag to move it. Double-click to put it back';
      this.who = new Field(hd, 'who');
      this.clock = new Field(hd, 'clock');
      const shut = el('button', '', '\u00d7');
      shut.title = 'Hide telemetry. View, Telemetry panel brings it back';
      shut.addEventListener('click', () => TASTelemetry.close && TASTelemetry.close());
      hd.appendChild(shut);
      root.appendChild(hd);
      const body = el('div', 'body');
      root.appendChild(body);

      // a part with a name: a click on it folds it, and it stays so
      const folded = keep('tas-tm-folded', { rest: true });
      const part = (key, name) => {
        const sec = el('div', 'sec'), cap = el('div', 'cap'), inner = el('div', 'in');
        cap.appendChild(el('span', '', name));
        sec.classList.toggle('shut', !!folded[key]);
        cap.addEventListener('click', () => { folded[key] = sec.classList.toggle('shut'); keep('tas-tm-folded', null, folded); this.place(); });
        sec.append(cap, inner); body.appendChild(sec);
        return { cap, inner };
      };
      const list = (parent, cls) => { const kv = el('div', cls); parent.appendChild(kv); return (label) => { kv.appendChild(el('span', 'lbl', label)); return new Field(kv, 'v'); }; };

      // speed and how hard the car is pushed
      const mo = el('div', 'sec first row');
      const mv = el('div'); mv.style.flex = '1';
      const sp = el('div', 'speed');
      this.speed = new Field(sp, '');
      const u = el('small'); sp.appendChild(u);
      this.speedUnit = new Field(u, '');
      mv.appendChild(sp);
      let pair = list(mv, 'kv');
      this.fLong = pair('Forwards'); this.fLat = pair('Sideways');
      mo.appendChild(mv);
      this.gc = canvas(78, 78); this.gc.c.title = 'How hard the car speeds up, brakes and turns. Rings: 1, 2, 4 and 6 g'; mo.appendChild(this.gc.c);
      body.appendChild(mo);

      const ip = part('keys', 'Keys and steering').inner; ip.classList.add('row');
      const keys = el('div', 'keys');
      this.keys = {};
      for (const [k, t] of [['up', 'W'], ['left', 'A'], ['down', 'S'], ['right', 'D'], ['reset', 'R']]) { const n = el('span', 'key ' + k, t); keys.appendChild(n); this.keys[k] = n; }
      ip.appendChild(keys);
      const st = el('div', 'steer'), sl = el('div');
      sl.appendChild(el('span', 'lbl', 'Front wheels'));
      this.fSteer = new Field(sl, '');
      st.appendChild(sl);
      const bar = el('div', 'bar'); this.steerBar = el('i'); bar.appendChild(this.steerBar); bar.appendChild(el('b')); st.appendChild(bar);
      ip.appendChild(st);

      const cp = part('cps', 'Checkpoints');
      this.cpStage = new Field(cp.cap.firstChild, ''); this.cpTime = new Field(cp.cap, 't');
      cp.cap.firstChild.firstChild.remove();
      this.cpList = cp.inner;
      this.cpRows = [];

      const an = part('angle', 'Car against its direction').inner;
      const grid = el('div', 'angles');
      this.angle = {};
      for (const [k, label] of [['total', 'Slip'], ['yaw', 'Yaw'], ['pitch', 'Pitch'], ['roll', 'Roll']]) {
        const cell = el('div');
        const cv = canvas(46, 34); cell.appendChild(cv.c);
        const v = el('div', 'v'); cell.appendChild(v);
        cell.appendChild(el('div', 'lbl', label));
        this.angle[k] = { cv, f: new Field(v, '') };
        grid.appendChild(cell);
      }
      an.appendChild(grid);

      const whp = part('wheels', 'Wheels'), wh = whp.inner; wh.classList.add('row');
      this.fDown = new Field(whp.cap, '');
      this.car = canvas(56, 80); wh.appendChild(this.car.c);
      const tb = el('table');
      const head = el('tr');
      for (const h of ['', 'Spring', 'Pressed', 'Grip']) head.appendChild(el('th', null, h));
      tb.appendChild(head);
      this.wheelRows = WHEEL_NAMES.map((name) => {
        const tr = el('tr');
        tr.appendChild(el('td', null, name));
        const cells = [el('td'), el('td'), el('td')];
        for (const c of cells) tr.appendChild(c);
        tb.appendChild(tr);
        return { tr, susp: new Field(cells[0]), comp: new Field(cells[1]), grip: new Field(cells[2]), cls: '' };
      });
      wh.appendChild(tb);

      const ot = part('rest', 'More numbers').inner;
      pair = list(ot, 'kv');
      this.fTop = pair('Top speed'); this.fDist = pair('Distance driven');
      this.fAir = pair('In the air'); this.fHit = pair('Last hit');
      this.fYawRate = pair('Turning'); this.fPitchRate = pair('Pitching'); this.fRollRate = pair('Rolling');
      this.fPos = pair('Position');

      this.#drag();
      hud.appendChild(root);
      this.trail = [];
      this.room = new ResizeObserver(() => this.place());
      this.room.observe(hud); this.room.observe(root);
      this.place();
    }

    dispose() { this.room.disconnect(); this.root.remove(); }
    show(on) { this.root.classList.toggle('hidden', !on); }

    /** The room it can move in. With the tools hidden, their tab at the right edge stays clear. */
    free() {
      const hud = this.root.parentElement, host = window.__tasHost && window.__tasHost.panel, tab = host && host.shown && !host.shown() ? 36 : 0;
      return [hud.clientWidth - this.root.offsetWidth - 16 - tab, hud.clientHeight - this.root.offsetHeight - 16];
    }

    /** Where it was left, as a share of the free room (so it stays put when the game changes size); at first at the right, in the middle. */
    place() {
      const hud = this.root.parentElement;
      if (!hud || !this.root.offsetWidth) return;
      const at = this.at || keep('tas-tm-at', { x: 1, y: 0.45 }), [w, h] = this.free();
      this.root.style.transform = 'translate(' + Math.round(8 + clamp(at.x, 0, 1) * Math.max(0, w)) + 'px,' + Math.round(8 + clamp(at.y, 0, 1) * Math.max(0, h)) + 'px)';
    }
    #drag() {
      const hd = this.head, root = this.root;
      for (const t of ['pointerdown', 'mousedown', 'wheel', 'click', 'dblclick']) root.addEventListener(t, (e) => e.stopPropagation());
      hd.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        e.preventDefault();
        const hud = root.parentElement, box = root.getBoundingClientRect(), all = hud.getBoundingClientRect(), k = box.width / root.offsetWidth || 1;
        const dx = e.clientX - box.left, dy = e.clientY - box.top, [w, h] = this.free();
        hd.setPointerCapture(e.pointerId); root.classList.add('held');
        const move = (v) => {
          this.at = { x: w > 0 ? clamp(((v.clientX - dx - all.left) / k - 8) / w, 0, 1) : 0, y: h > 0 ? clamp(((v.clientY - dy - all.top) / k - 8) / h, 0, 1) : 0 };
          this.place();
        };
        const up = () => {
          hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
          root.classList.remove('held');
          if (this.at) keep('tas-tm-at', null, this.at);
        };
        hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
      });
      hd.addEventListener('dblclick', (e) => { if (e.target.closest('button')) return; this.at = { x: 1, y: 0.45 }; keep('tas-tm-at', null, this.at); this.place(); });
    }

    // ---- every frame: the drawings
    draw(m) {
      this.drawG(m); this.drawCar(m); this.drawAngles(m);
      const k = m.controls || {};
      for (const key in this.keys) this.keys[key].classList.toggle('on', !!k[key]);
      const st = clamp(m.steering / 30, -1, 1);                        // the bar's ends are ±30°
      const left = (st >= 0 ? 50 - st * 50 : 50).toFixed(1) + '%', width = (Math.abs(st) * 50).toFixed(1) + '%';
      if (left !== this.steerLeft) { this.steerLeft = left; this.steerBar.style.left = left; }
      if (width !== this.steerWidth) { this.steerWidth = width; this.steerBar.style.width = width; }
    }

    drawG(m) {
      // rings at 1, 2, 4 and 6 g on a square-root scale: everyday cornering keeps room to move, and the
      // 5 g of a fast banked turn still fits
      const { g, w, h } = this.gc, cx = w / 2, cy = h / 2, R = w / 2 - 2, full = 6;
      const radius = (gs) => Math.sqrt(Math.min(gs, full) / full) * R;
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
      for (const r of [1, 2, 4, 6]) { g.beginPath(); g.arc(cx, cy, radius(r), 0, 2 * Math.PI); g.stroke(); }
      g.beginPath(); g.moveTo(cx, 2); g.lineTo(cx, h - 2); g.moveTo(2, cy); g.lineTo(w - 2, cy); g.stroke();
      if (m.long == null) { this.trail.length = 0; return; }
      const mag = Math.hypot(m.lat, m.long), k = mag > 1e-6 ? radius(mag) / mag : 0;
      const x = cx + m.lat * k, y = cy - m.long * k;
      this.trail.push(x, y);
      if (this.trail.length > 40) this.trail.splice(0, 2);
      g.strokeStyle = 'rgba(255,255,255,0.3)'; g.beginPath();
      for (let i = 0; i < this.trail.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, this.trail[i], this.trail[i + 1]);
      g.stroke();
      g.fillStyle = '#fd3'; g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill();
    }

    drawCar(m) {
      const { g, w, h } = this.car;
      g.clearRect(0, 0, w, h);
      const bx = 14, by = 6, bw = w - 28, bh = h - 12;
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.rect(bx, by, bw, bh); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(bx + 4, by + 8); g.lineTo(bx + bw / 2, by + 2); g.lineTo(bx + bw - 4, by + 8); g.stroke();   // the nose
      const ww = 9, wh = 22;
      const spots = [[bx - ww - 2, by + 4], [bx + bw + 2, by + 4], [bx - ww - 2, by + bh - wh - 4], [bx + bw + 2, by + bh - wh - 4]];
      for (let i = 0; i < 4; i++) {
        const wd = m.wheels[i], [x, y] = spots[i];
        g.save();
        g.translate(x + ww / 2, y + wh / 2);
        if (i < 2) g.rotate(-m.steering / RAD);                           // front wheels follow the steering
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(-ww / 2, -wh / 2, ww, wh);
        const c = clamp(wd.comp, 0, 1);
        g.fillStyle = gripColour(wd.grip);
        g.fillRect(-ww / 2, wh / 2 - c * wh, ww, c * wh);                 // fill height: suspension compression
        g.setLineDash(wd.on ? [] : [2, 2]);
        g.strokeStyle = wd.sliding ? '#ff6b6b' : wd.on ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.35)';
        g.strokeRect(-ww / 2 + 0.5, -wh / 2 + 0.5, ww - 1, wh - 1);
        g.restore();
      }
    }

    drawAngles(m) {
      const ok = m.travel != null;
      // total: a dial from 0° (straight on) to 180° (backwards)
      {
        const { g, w, h } = this.angle.total.cv, cx = w / 2, cy = h - 4, R = 16;
        g.clearRect(0, 0, w, h);
        g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,0.12)';
        g.beginPath(); g.arc(cx, cy, R, Math.PI, 2 * Math.PI); g.stroke();
        if (ok) {
          const t = clamp(m.total / 180, 0, 1);
          g.strokeStyle = t < 0.1 ? '#6bf178' : t < 0.3 ? '#fd3' : '#ff6b6b';
          g.beginPath(); g.arc(cx, cy, R, Math.PI, Math.PI + t * Math.PI); g.stroke();
        }
      }
      // yaw from above, pitch from the side, roll from behind: the travel direction is the fixed arrow
      const view = (key, angle, draw) => {
        const { g, w, h } = this.angle[key].cv, cx = w / 2, cy = h / 2;
        g.clearRect(0, 0, w, h);
        g.strokeStyle = 'hsl(210, 100%, 65%)'; g.fillStyle = 'hsl(210, 100%, 65%)'; g.lineWidth = 1.5;
        draw.arrow(g, cx, cy, w, h);
        if (angle == null) return;
        g.save(); g.translate(cx, cy); g.rotate(angle / RAD);
        g.fillStyle = 'rgba(255,255,255,0.22)'; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1;
        draw.car(g);
        g.restore();
      };
      view('yaw', ok ? m.yaw : null, {
        arrow: (g, cx, cy, w, h) => { g.beginPath(); g.moveTo(cx, h - 2); g.lineTo(cx, 2); g.stroke(); g.beginPath(); g.moveTo(cx, 1); g.lineTo(cx - 3, 6); g.lineTo(cx + 3, 6); g.fill(); },
        car: (g) => { g.beginPath(); g.rect(-5, -11, 10, 22); g.fill(); g.stroke(); g.beginPath(); g.moveTo(-5, -6); g.lineTo(0, -11); g.lineTo(5, -6); g.stroke(); },
      });
      view('pitch', ok ? -m.pitch : null, {
        arrow: (g, cx, cy, w) => { g.beginPath(); g.moveTo(2, cy); g.lineTo(w - 2, cy); g.stroke(); g.beginPath(); g.moveTo(w - 1, cy); g.lineTo(w - 6, cy - 3); g.lineTo(w - 6, cy + 3); g.fill(); },
        car: (g) => { g.beginPath(); g.moveTo(-12, 3); g.lineTo(12, 3); g.lineTo(12, 0); g.lineTo(4, -2); g.lineTo(-4, -5); g.lineTo(-12, -4); g.closePath(); g.fill(); g.stroke();
          g.beginPath(); g.arc(-8, 4, 2.5, 0, 2 * Math.PI); g.arc(8, 4, 2.5, 0, 2 * Math.PI); g.stroke(); },
      });
      view('roll', ok && m.roll != null ? m.roll : null, {
        arrow: (g, cx, cy, w, h) => { g.setLineDash([2, 2]); g.beginPath(); g.moveTo(cx, h - 2); g.lineTo(cx, 2); g.stroke(); g.setLineDash([]); },
        car: (g) => { g.beginPath(); g.rect(-11, -5, 22, 8); g.fill(); g.stroke(); g.beginPath(); g.rect(-6, -10, 12, 5); g.stroke();
          g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(-13, 1, 4, 5); g.fillRect(9, 1, 4, 5); },
      });
    }

    // ---- a few times a second: the numbers
    text(m, f, cps) {
      const imperial = this.imperial;
      const spd = imperial ? m.speed / 1.609344 : m.speed;
      this.who.set(f.name);
      this.clock.set(fmtTime(m.frame));
      this.speed.set(spd.toFixed(2));
      this.speedUnit.set(imperial ? 'mph' : 'km/h');
      this.fLong.set(m.long == null ? '—' : signed(m.long, 2) + ' g');
      this.fLat.set(m.lat == null ? '—' : signed(m.lat, 2) + ' g');
      this.fYawRate.set(m.yawRate == null ? '—' : signed(m.yawRate, 0) + '°/s');
      this.fDown.set(m.down + ' of 4 on the ground');
      const sd = m.steering;
      this.fSteer.set(Math.abs(sd) < 0.05 ? '0.0°' : Math.abs(sd).toFixed(1) + '° ' + (sd > 0 ? 'L' : 'R'));
      for (let i = 0; i < 4; i++) {
        const wd = m.wheels[i], row = this.wheelRows[i];
        row.susp.set((wd.length * 100).toFixed(2) + ' cm');
        row.comp.set(Math.round(wd.comp * 100) + '%');
        row.grip.set(wd.grip == null ? (m.started ? 'air' : '—') : (wd.grip * 100).toFixed(1) + '%');
        const cls = wd.sliding ? 'slide' : wd.on || !m.started ? '' : 'air';
        if (cls !== row.cls) { row.cls = cls; row.tr.className = cls; }
      }
      const deg = (v) => (v == null ? '—' : signed(v, 1) + '°');
      this.angle.total.f.set(m.total == null ? '—' : m.total.toFixed(1) + '°');
      this.angle.yaw.f.set(deg(m.yaw));
      this.angle.pitch.f.set(deg(m.pitch));
      this.angle.roll.f.set(deg(m.roll));

      // checkpoints
      this.cpStage.set(cps.stage.label);
      this.cpTime.set(cps.mine == null ? '' : fmtTime(cps.mine));
      const rows = cps.rows;
      while (this.cpRows.length < rows.length) {
        const r = el('div', 'cp');
        const o = { node: r, rank: new Field(r, 'dim'), name: new Field(r), time: new Field(r, 't'), diff: new Field(r, 'd'), cls: '' };
        const gbar = el('span', 'g'); o.bar = el('i'); gbar.appendChild(o.bar); gbar.appendChild(el('b')); r.appendChild(gbar);
        this.cpList.appendChild(r); this.cpRows.push(o);
      }
      while (this.cpRows.length > rows.length) this.cpRows.pop().node.remove();
      const scaleMs = Math.max(100, ...rows.map((r) => (r.diff != null ? Math.abs(r.diff) : 0)));
      rows.forEach((r, i) => {
        const o = this.cpRows[i];
        const cls = 'cp' + (r.you ? ' you' : '') + (r.diff == null ? ' none' : '');
        if (cls !== o.cls) { o.cls = cls; o.node.className = cls; }
        o.rank.set(r.time != null ? String(i + 1) : '');
        o.name.set(r.name);
        o.time.set(r.time == null ? '—' : fmtTime(r.time));
        const slower = r.diff != null && r.diff > 0, faster = r.diff != null && r.diff < 0;
        o.diff.set(r.you ? '' : r.diff == null ? '' : (r.diff > 0 ? '+' : r.diff < 0 ? '−' : '±') + (Math.abs(r.diff) / 1000).toFixed(3));
        o.diff.node.className = 'd' + (slower ? ' slower' : faster ? ' faster' : '');
        o.bar.className = slower ? 'slower' : faster ? 'faster' : '';
        o.bar.style.width = r.diff == null || r.you ? '0' : (Math.min(1, Math.abs(r.diff) / scaleMs) * 50).toFixed(1) + '%';
      });

      // the rest
      const t = m.tally;
      this.fAir.set(!t ? '…' : t.air > 0 ? (t.air / 1000).toFixed(2) + ' s' : t.lastAir > 0 ? 'last ' + (t.lastAir / 1000).toFixed(2) + ' s' : '0.00 s');
      this.fHit.set(!t ? '…' : t.hitAgo == null ? '—' : Math.round(t.hitSize) + ' · ' + (t.hitAgo / 1000).toFixed(1) + ' s ago');
      this.fTop.set(!t ? '…' : (imperial ? (t.top / 1.609344).toFixed(1) + ' mph' : t.top.toFixed(1) + ' km/h'));
      this.fDist.set(!t ? '…' : imperial ? (t.dist / 1609.344).toFixed(3) + ' mi' : t.dist >= 1000 ? (t.dist / 1000).toFixed(3) + ' km' : t.dist.toFixed(1) + ' m');
      this.fPitchRate.set(m.pitchRate == null ? '—' : signed(m.pitchRate, 0) + '°/s');
      this.fRollRate.set(m.rollRate == null ? '—' : signed(m.rollRate, 0) + '°/s');
      const p = m.position;
      this.fPos.set(p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ', ' + p.z.toFixed(2));
    }
  }

  // ---------------------------------------------------------------- lifecycle
  const TASTelemetry = {
    ctx: null,                  // { src, panel }
    raf: 0,
    lastText: 0,
    lastDraw: 0,
    lastState: null,
    on: () => true,             // whether it shows (the TAS mod sets this from its preferences)

    /** Show it in a Replay Editor (api = the viewer's __tasApi()). */
    attach(api) {
      this.detach();
      this.ctx = { src: new ReplaySource(api), panel: null };
      this.last = null; this.lastState = null; this.lastText = 0; this.lastDraw = 0;
      const loop = () => { this.raf = requestAnimationFrame(loop); this.tick(); };
      this.raf = requestAnimationFrame(loop);
    },

    detach() {
      const c = this.ctx;
      if (!c) return;
      cancelAnimationFrame(this.raf);
      if (c.panel) c.panel.dispose();
      this.ctx = null;
    },

    /** A car's frames after `frame` are being simulated again (its lane resumed there). */
    cut(entry, frame) {
      if (this.ctx) this.ctx.src.cut(entry, frame);
      this.lastState = null;
    },

    tick() {
      const c = this.ctx;
      if (!c) return;
      try {
        if (!this.on()) { if (c.panel) c.panel.show(false); return; }
        if (!c.src.sync()) return;
        if (!c.panel) {
          const hud = c.src.hud();
          if (!hud) return;
          c.panel = new Panel(hud);
        }
        c.panel.show(true);
        const f = c.src.focus();
        if (!f) return;
        // redraw at most 60 times a second, and only when the car's state changed (nothing while paused)
        const now = performance.now();
        const fresh = f.state !== this.lastState;
        if (fresh && now - this.lastDraw >= DRAW_MS) {
          this.lastDraw = now;
          this.lastState = f.state;
          this.last = measure(f);
          c.panel.draw(this.last);
        }
        const m = this.last;
        if (!m) return;
        if (now - this.lastText >= TEXT_MS) {
          this.lastText = now;
          let imperial = false;
          try { imperial = c.src.settings().getSettingBoolean(c.src.api.settingEnum().ImperialUnitsEnabled); } catch { }
          c.panel.imperial = imperial;
          const cps = standings(f, c.src.rivals(), c.src.checkpointCount());
          this.lastStandings = cps;
          c.panel.text(m, f, cps);
        }
      } catch (e) {
        if (!this.warned) { this.warned = true; console.warn('[tas telemetry]', e); }
      }
    },
  };

  TASTelemetry.measure = measure;
  TASTelemetry.standings = standings;
  window.TASTelemetry = TASTelemetry;
})();

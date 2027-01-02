/*
 * Driving the watched car yourself, in slow motion, from any moment of its run. Part of the Replay Editor (tas-game.js
 * takes these in). The car waits at that moment in its own lane (tas-lane.js); from the first key on, each screen frame
 * asks the lane for the milliseconds that went by, with the keys held, so what you drive is simulated exactly as the
 * saved inputs will be.
 */
(function () {
  'use strict';
  const I = window.TASInputs;
  // [name, the game's own key for it, its bit]
  const KEYS = [['forward', 'VehicleAccelerate', 1], ['left', 'VehicleTurnLeft', 2], ['back', 'VehicleBrake', 4], ['right', 'VehicleTurnRight', 8],
    ['reset', 'VehicleCheckpointReset', 16], ['restart', 'VehicleStartReset', 0], ['save', null, 0]];
  const BEHIND = 150;     // ms of driving asked for and not back yet: past this the game waits for the physics
  const AFTER = 10000;    // room on the time bar past the car
  const secs = (ms) => (ms / 1000).toFixed(3) + ' s';

  window.TASDrive = {
    drive: null, driveUndo: null, driveEnd: null,

    drivePrefs() {
      const p = this.prefs.drive || {};
      return { speed: Math.max(5, Math.min(100, Math.round(Number(p.speed) || 25))), keys: p.keys && typeof p.keys === 'object' ? p.keys : {} };
    },
    driveIs(e, name) {
      const own = this.drivePrefs().keys[name];
      if (own) return e.code === own;
      const game = KEYS.find((k) => k[0] === name)[1];
      return game ? this.keyIs(e, game) : e.code === 'F8';
    },
    driveLabel(name) {
      const own = this.drivePrefs().keys[name], game = KEYS.find((k) => k[0] === name)[1];
      if (own) return window.__tasKeyName ? window.__tasKeyName(own) : own;
      return game ? this.keyLabel(game) : 'F8';
    },

    /** Where the TAS's inputs end: where the last drive was kept, or else its last line. */
    driveTasEnd(k) {
      const text = this.appliedText(k), e = this.driveEnd;
      if (e && e.k === k && e.text === text) return e.at;
      return I.parse(text).items.reduce((m, x) => Math.max(m, x.kind === 'tap' ? x.end : x.t), 0);
    },

    /** The watched car goes to `at` ('end', or 'here': the replay's time) and waits there for your first key. */
    startDrive(where) {
      if (!this.api || !this.session) return;
      const k = this.api.focus(), B = window.TASBrute, lab = window.TASLab;
      if (this.session.cars[k].draft != null) { this.toast('Apply or discard your edits first', 2500); return; }
      if (B && B.run && !B.run.finished) { this.toast('Stop the bruteforce first', 2500); return; }
      if (lab && lab.desk && lab.desk.coach.going) { this.toast('Stop the AI first', 2500); return; }
      const text = this.appliedText(k), built = this.build(text, 0);
      if (built.errors) { this.toast('This car\'s inputs have an error', 2500); return; }
      const from = where === 'end' ? this.driveTasEnd(k) : Math.round(this.api.time() * 1000), fin = this.finishOf(k);
      if (fin != null && from >= fin) { this.toast('The car has finished by then. Go back in the replay and drive from there', 3500); return; }
      const before = built.changes.filter((c) => c.t < from);
      this.drive = { k, from, text, before, channels: I.toChannels(before), rec: new window.__tasRecording(I.toChannels(before)), phase: '', driven: [], sent: 0, keys: 0, held: new Map(), owed: 0, clock: from, room: 0, last: 0 };
      this.driveAgain();
      window.focus();
    },
    /** Back to where the drive starts, everything driven since thrown away. */
    driveAgain() {
      const d = this.drive;
      Object.assign(d, { phase: 'wait', driven: [], sent: 0, owed: 0, clock: d.from, finish: null });
      this.driveRoom(d.from);
      this.laneFor(d.k).run(d.rec, d.channels, d.before, d.from);
      this.driveShow();
      this.driveSay();
    },
    driveRoom(at) {
      const d = this.drive;
      d.room = at + AFTER;
      this.api.setRun(d.k, d.rec, new window.__tasTime(d.room));
      this.layout();
    },
    /** The lane has the car at the start of the drive. */
    driveReady(lane) {
      const d = this.drive;
      if (!d || lane.k !== d.k || d.phase !== 'wait') return;
      d.phase = 'ready';
      this.api.cars()[d.k].__tasBusy = true;
      this.driveSay();
      if (d.keys) this.driveGo();
    },
    driveGo() {
      const d = this.drive;
      d.phase = 'going';
      d.last = performance.now();
      d.driven.push({ t: d.from, bits: d.keys });
      this.driveShow();
      this.driveSay();
    },

    /** Asks for the driving up to now, with the keys held until now. */
    driveUpTo(now) {
      const d = this.drive;
      if (!d || d.phase !== 'going') return;
      d.owed += Math.min(100, Math.max(0, now - d.last)) * this.drivePrefs().speed / 100;
      d.last = now;
      const back = this.api.cars()[d.k].replay.getLastFrame().numberOfFrames - d.from;
      if (d.sent - back > BEHIND) { d.owed = Math.min(d.owed, 1); return; }
      const n = Math.floor(d.owed);
      if (!n) return;
      d.owed -= n;
      d.sent += n;
      this.lanes.get(d.k).drive(d.keys, n);
    },
    driveKeys(bits) {
      const d = this.drive;
      if (bits === d.keys) return;
      this.driveUpTo(performance.now());
      d.keys = bits;
      if (d.phase === 'ready' && bits) this.driveGo();
      else if (d.phase === 'going') {
        const t = d.from + d.sent, l = d.driven[d.driven.length - 1];
        if (l.t === t) l.bits = bits; else d.driven.push({ t, bits });
        this.driveShow();
      }
    },
    /** Every screen frame: more driving, and the replay's clock right behind it. */
    driveTick() {
      const d = this.drive, now = performance.now(), rate = this.drivePrefs().speed / 100;
      const dt = Math.min(100, now - (d.tick || now));
      d.tick = now;
      if (d.phase !== 'going') {
        this.api.setPaused(true);
        this.api.seek((d.phase === 'finished' ? d.finish : d.from) / 1000);
        return;
      }
      this.driveUpTo(now);
      const last = this.api.cars()[d.k].replay.getLastFrame().numberOfFrames;
      if (last > d.room - AFTER / 2) this.driveRoom(last);
      const fin = this.finishOf(d.k);
      if (fin != null) {
        d.phase = 'finished'; d.finish = fin;
        this.fitBar(d.k, fin);
        this.api.seek(fin / 1000);
        this.driveSay();
        return;
      }
      // the viewer itself moves the clock on by this frame's time
      const step = dt * rate;
      d.clock = Math.max(d.clock, Math.min(d.clock + step, last), last - 40);
      this.api.setPaused(false);
      this.api.seek(Math.max(d.from, d.clock - step) / 1000);
    },

    /** Every key while driving. */
    driveKey(e, down) {
      const d = this.drive, k = KEYS.find((x) => x[2] && this.driveIs(e, x[0]));
      if (k) {
        if (down) d.held.set(e.code, k[2]); else d.held.delete(e.code);
        this.driveKeys([...d.held.values()].reduce((a, b) => a | b, 0));
      } else if (!down) return;
      else if (this.driveIs(e, 'save') || e.code === 'Escape') this.stopDrive(true);
      else if (this.driveIs(e, 'restart')) { if (!e.repeat) this.driveAgain(); }
      else if (this.keyIs(e, 'VehicleCockpitCamera') || this.keyIs(e, 'ToggleUI') || /^F\d/.test(e.code)) return false;
      e.preventDefault();
      return true;
    },
    driveLetGo() { const d = this.drive; if (d) { d.held.clear(); this.driveKeys(0); } },

    /** What the run's inputs are with the drive in them (live: so far, for the panel): the text before it stays as it is written. */
    driveText(live) {
      const d = this.drive;
      if (!d.driven.length && !live) return d.text;
      if (!live) this.driveUpTo(performance.now());
      const end = d.from + d.sent, want = d.before.slice();
      const add = (t, bits) => {
        if (want.length && want[want.length - 1].t === t) want.pop();
        if ((want.length ? want[want.length - 1].bits : 0) !== bits) want.push({ t, bits });
      };
      for (const c of d.driven) if (d.finish == null || c.t < d.finish) add(c.t, c.bits);
      if (d.finish == null && !live) add(end, 0);
      const gone = new Set(I.parse(d.text).items.filter((x) => (x.kind === 'tap' ? x.start : x.t) >= d.from).map((x) => x.line));
      const kept = d.text.split('\n').filter((_, i) => !gone.has(i + 1)).join('\n').replace(/\s+$/, '');
      const text = (kept ? kept + '\n' : '') + I.toText(want.slice(d.before.length));
      return I.sameChanges(I.expand(I.parse(text).items), want) ? text : I.toText(want);
    },
    driveShow() {
      const k = this.drive.k, s = this.session.cars[k], text = this.driveText(true);
      if (this.editorOpen) this.reply({ type: 'load', index: k, name: s.name, kind: s.kind, applied: text, text, original: s.kind === 'run' ? s.original : null });
    },
    /** The drive ends: kept in the car's inputs, or thrown away. */
    stopDrive(keep) {
      const d = this.drive;
      if (!d) return;
      const text = keep ? this.driveText() : d.text, end = d.from + d.sent;
      this.lanes.get(d.k).drove(d.before.concat(d.driven), end);
      this.drive = null;
      this.api.setPaused(true);
      this.apply(d.k, text);
      if (text !== d.text) {
        this.driveUndo = { k: d.k, text: d.text, after: text };
        this.driveEnd = d.finish == null ? { k: d.k, text, at: end } : null;
        this.toast('Kept ' + secs(end - d.from) + ' of driving', 1800);
      } else if (!keep) this.toast('Drive thrown away', 1500);
      this.api.seek((text !== d.text ? d.finish ?? end : d.from) / 1000);
      this.sendLoad();
      this.driveSay();
    },
    undoDrive() {
      const u = this.driveUndo;
      if (this.drive || !u || !this.session || this.appliedText(u.k) !== u.after) return;
      this.driveUndo = null;
      this.apply(u.k, u.text);
      this.sendLoad();
      this.driveSay();
    },

    fromDrivePanel(m) {
      const p = this.drivePrefs();
      if (m.do === 'start') this.startDrive(m.where);
      else if (m.do === 'stop') this.stopDrive(!!m.keep);
      else if (m.do === 'undo') this.undoDrive();
      else if (m.do === 'speed') {
        this.driveUpTo(performance.now());
        this.prefs.drive = { ...p, speed: m.speed };
        this.savePrefs();
      } else if (m.do === 'key') {
        const keys = { ...p.keys };
        if (!m.name) for (const k of Object.keys(keys)) delete keys[k];
        else if (KEYS.some((k) => k[0] === m.name)) keys[m.name] = String(m.code).slice(0, 30);
        this.prefs.drive = { ...p, keys };
        this.savePrefs();
      }
      this.driveSay();
    },
    /** The panel's and the screen's words about it. */
    driveSay() {
      const d = this.drive, u = this.driveUndo, p = this.drivePrefs();
      this.hudKey = '';
      this.reply({ type: 'drive', phase: d ? d.phase : '', from: d ? d.from : 0, finish: d ? d.finish : null, speed: p.speed, undo: !d && !!u && !!this.session && this.appliedText(u.k) === u.after,
        keys: KEYS.map(([name]) => ({ name, label: this.driveLabel(name) })), own: Object.keys(p.keys).length > 0 });
    },
    driveLine() {
      const d = this.drive;
      return !d ? null : d.phase === 'wait' ? 'Driving to ' + secs(d.from) + '…' : d.phase === 'ready' ? 'Press a key to drive' : d.phase === 'finished' ? 'Finished in ' + secs(d.finish)
        : 'You are driving at ' + this.drivePrefs().speed + ' %';
    },
  };

  for (const type of ['keyup', 'blur']) window.addEventListener(type, (e) => {
    const T = window.TAS;
    if (!T || !T.drive) return;
    if (type === 'blur') { if (e.target === window) T.driveLetGo(); } else T.driveKey(e, false);
  }, true);
})();

// One page's view of a cup: follows the game's multiplayer connection, talks to the organizer,
// and runs the local car, the spectator camera and live timing. The organizer's page also runs
// the Organizer (host.ts).
import type { ClashHost } from './bots/clash.ts';
import { BuildDesk } from './build.ts';
import { BotView } from './bots/view.ts';
import { CupChat } from './chat.ts';
import { Debris, isKind, type DebrisCar } from './debris.ts';
import { Driver } from './driver.ts';
import type { Bridge, Connection, Game, GameInfo, LobbyPlayer, Native } from './game.ts';
import { background, beReady, BE_NOT_LOADED, ensureBE, isBE, site } from './game.ts';
import { Organizer } from './host.ts';
import { LiveTiming } from './live.ts';
import { Net } from './net.ts';
import { drawCars, ghostBehind, installSmoothing, nudgeCar } from './smooth.ts';
import { UPLOAD_CHUNK, UPLOAD_PARTS, VERSION, type Msg } from './protocol.ts';
import type { Rules } from './rules.ts';
import { Spectate } from './spectate.ts';
import { byPid, isBot, LIVE_PHASES, player, roundDone, type CupState, type CustomTrack, type RoundResult, type TrackMode } from './state.ts';

export interface HostPlan {
  name: string;
  format: string;
  rules: Rules;
  role: 'racer' | 'spectator';
  chatSecret: string;
  // Custom tracks picked before the room opened; they join the cup as soon as it exists.
  tracks?: { code: string; mode?: string }[];
}
export interface Note {
  id: number;
  text: string;
  tone: 'good' | 'bad' | 'info';
  at: number;
}

const HELLO_MS = 2000;
const CLOCK_MS = 30_000;
const PACE_DRIVING = 200;
// Bumper cars draw other cars with the game's own playback (smooth.ts), and go twice as often so it can sit closer to live.
const PACE_BUMPER = 100;
const PACE_IDLE = 1000;
const REJOIN_KEY = 'nsws-sc-rejoin';
const COVERED = ['loading', 'checking', 'results', 'vote', 'podium'];
const REJOIN_SAVE_MS = 20_000;
const CODE_WAIT_MS = 30_000;
const CODE_SPACING_MS = 1_600;

function identityKey(code: string) {
  const name = 'nsws-sc-key:' + code;
  try {
    let key = localStorage.getItem(name);
    if (!key || !/^[0-9a-f]{32}$/.test(key)) {
      key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(name, key);
      const all = Object.keys(localStorage).filter((k) => k.startsWith('nsws-sc-key:') && k !== name);
      for (const old of all.slice(0, Math.max(0, all.length - 10))) localStorage.removeItem(old);
    }
    return key;
  } catch {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  }
}

export class App {
  bridge: Bridge;
  native: Native;
  game: Game | null = null;
  info: GameInfo | null = null;
  connection: Connection | null = null;
  isHost = false;
  lobby: LobbyPlayer[] = [];
  selfPid: number | null = null;
  state: CupState | null = null;
  history: RoundResult[] = [];
  me: number | null = null;
  org: Organizer | null = null;
  code: string | null = null;
  chatSecret: string | null = null;
  split: { cp: number; total: number; place: number; gap: number | null; at: number } | null = null;
  panelOpen = false;
  #watchWant: number | null = null;
  #watchSince = 0;
  #watchSentAt = 0;
  notes: Note[] = [];
  error = '';
  revision = 0;
  net: Net;
  live = new LiveTiming();
  // Bot cars and their live timing; the organizer's bot planner hands its chunks to bots.receive().
  bots: BotView;
  driver: Driver;
  watch: Spectate;
  chat: CupChat;
  build: BuildDesk;
  debris: Debris;
  // Uploaded tracks this page saved to My Tracks (track ids).
  saved = new Set<string>();
  #codeWait = new Map<string, { parts: (string | null)[]; got: number; done: (code: string | null, mode?: TrackMode) => void }>();
  // The organizer answers one code request per player every 1.5 s, so this page asks one at a time, spaced out.
  #codeQueue: Promise<unknown> = Promise.resolve();
  #codeAskAt = 0;
  // A watched builder's track arriving in parts (Build Off).
  #snapIn: { u: number; s: number; parts: (string | null)[]; got: number } | null = null;
  #snapSeq = 0;
  onChange: () => void = () => {};
  onLeave: (message: string) => void = () => {};
  onOpenPanel: () => void = () => {};

  #plan: HostPlan | null = null;
  #intent: 'racer' | 'spectator' = 'racer';
  #offset = 0;
  #rtt = Infinity;
  #clockAt = 0;
  #clockOkAt = 0;
  #lastPing: number | null = null;
  #cupId = '';
  #clockBurst = 0;
  #helloAt = 0;
  #readySent: number | null = null;
  #noteId = 0;
  #lobbyAt = 0;
  #changeQueued = false;
  #lastSeq = -1;
  #savedAt = 0;
  #pageHiding = false;

  constructor() {
    const bridge = site.__nswsCup;
    if (!bridge) throw new Error('The game is still loading.');
    this.bridge = bridge;
    this.native = bridge.native();
    installSmoothing(this.native);
    this.bots = new BotView(this.native, this.live);
    this.net = new Net(
      (from, m) => this.#receive(from, m),
      () => this.changed(),
    );
    this.driver = new Driver(this);
    this.watch = new Spectate(this);
    this.build = new BuildDesk(this);
    this.debris = new Debris(() => this.native.physicsInit?.() ?? null);
    const named = (names: string[]) => {
      const keys = new Set(names.map((n) => n.trim().toLowerCase()));
      return (this.state?.players ?? []).filter((p) => !p.bot && keys.has(p.name.trim().toLowerCase())).map((p) => p.u);
    };
    site.__nswsTrollRain = {
      ready: () => !!this.state && !!this.game && !!this.info && !this.info.disposed && !!site.__nswsTHREE && !!this.native.physicsInit,
      drop: (kind, names) => isKind(kind) && this.debris.rain(kind, named(names)),
      stop: (names) => this.debris.stop(named(names)),
    };
    this.chat = new CupChat({
      context: () => (this.state && this.me != null ? { cupId: this.state.id, host: this.isHost } : null),
    });
    this.native.onFrame((g, dt) => {
      try {
        this.#frame(g, dt);
      } catch (error) {
        this.fail(error);
      }
    });
    this.native.onCars?.((g, dt) => {
      try {
        this.#cars(g, dt);
      } catch (error) {
        this.fail(error);
      }
    });
    this.native.guard((g) => this.driver.blocks(g));
    this.native.guardRestart((g) => this.driver.blocksRestart(g));
    for (const C of [this.native.Host, this.native.Client]) {
      const dispose = C.prototype.dispose;
      const app = this;
      C.prototype.dispose = function (this: Connection) {
        if (app.connection === this) app.#closed();
        return dispose.call(this);
      };
    }
    const tick = () => {
      try {
        this.#tick();
      } catch (error) {
        this.fail(error);
      }
    };
    if (site.__nswsTicker) site.__nswsTicker.every(100, tick);
    else setInterval(tick, 100);
    window.addEventListener('pagehide', () => (this.#pageHiding = true));
    window.addEventListener('pageshow', () => (this.#pageHiding = false));
  }

  // ---- Lifecycle ----

  planHost(plan: HostPlan) {
    this.#plan = plan;
    this.chatSecret = plan.chatSecret;
  }

  planJoin(code: string, role: 'racer' | 'spectator') {
    this.#plan = null;
    this.#intent = role;
    this.code = code;
    this.chatSecret = null;
  }

  get inCup() {
    return !!this.connection;
  }

  now() {
    return Date.now() + (this.isHost ? 0 : this.#offset);
  }

  changed() {
    this.revision++;
    if (this.#changeQueued) return;
    this.#changeQueued = true;
    queueMicrotask(() => {
      this.#changeQueued = false;
      this.onChange();
      try {
        this.build.update();
      } catch (error) {
        console.error('[Cuppa]', error);
      }
    });
  }

  notify(text: string, tone: Note['tone'] = 'info') {
    this.notes.push({ id: ++this.#noteId, text, tone, at: Date.now() });
    if (this.notes.length > 6) this.notes.shift();
    this.changed();
  }

  #failAt = 0;
  fail(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const repeat = message === this.error && Date.now() - this.#failAt < 5000;
    this.#failAt = Date.now();
    this.error = message;
    if (repeat) return;
    console.error('[Cuppa]', error);
    this.notify(message, 'bad');
  }

  refreshInfo() {
    if (this.game) this.info = this.native.read(this.game);
  }

  #reset() {
    this.net.dispose();
    this.live.attach(null);
    this.bots.reset();
    this.debris.clear();
    this.state = null;
    this.history = [];
    this.me = null;
    this.org = null;
    this.isHost = false;
    this.#offset = 0;
    this.#rtt = Infinity;
    this.#clockAt = 0;
    this.#clockOkAt = 0;
    this.#clockBurst = 0;
    this.#helloAt = 0;
    this.#readySent = null;
    this.#lastSeq = -1;
    this.#savedAt = 0;
    for (const w of this.#codeWait.values()) w.done(null);
    this.#codeWait.clear();
    this.driver.runs = [];
    site.__nswsMuxPace = undefined;
    site.__nswsMuxQuiet = false;
    site.__nswsMuxCarsUnseen = false;
    site.__nswsMuxCar = undefined;
    site.__nswsCarClocks?.clear();
    site.__nswsFanIds?.clear();
    site.__nswsCupDirect = undefined;
    this.#carStart = null;
  }

  #closed() {
    // Leaving on purpose; a closing tab keeps the record so the menu can offer to rejoin.
    if (!this.#pageHiding)
      try {
        localStorage.removeItem(REJOIN_KEY);
      } catch {}
    this.#reset();
    this.connection = null;
    this.game = null;
    this.info = null;
    this.code = null;
    this.chat.tick();
    this.changed();
  }

  #adopt(connection: Connection) {
    this.#reset();
    Debris.warm();
    this.connection = connection;
    this.isHost = connection instanceof this.native.Host;
    this.live.attach(connection);
    this.lobby = connection.getPlayers();
    this.selfPid = this.lobby.find((p) => p.isSelf)?.id ?? null;
    if (this.isHost) {
      const plan = this.#plan ?? {
        name: 'Cup',
        format: 'quickplay',
        rules: undefined as unknown as Rules,
        role: 'racer' as const,
        chatSecret: '',
      };
      this.org = new Organizer(this, plan);
      this.state = this.org.state;
      this.history = this.org.history;
      this.me = this.org.me;
      this.#plan = null;
      if (plan.tracks?.length) void this.#preload(plan.tracks);
    }
    this.changed();
  }

  // ---- Every frame of the race session ----

  #frame(g: Game, dt: number) {
    const info = this.native.read(g);
    if (!info.connection || info.disposed) return;
    if (info.connection !== this.connection) this.#adopt(info.connection);
    this.game = g;
    this.info = info;
    const s = this.state;
    if (!s) return;
    this.live.setSession(info.sessionId ?? null);
    if (this.selfPid != null) {
      const own = info.car.getCarState();
      this.live.local(this.selfPid, own && this.driver.offset ? { ...own, frames: own.frames + this.driver.offset } : own);
      this.#noteCarClock(own);
    }
    if (!this.native.onCars) this.#cars(g, dt);
    if (s.id !== this.#cupId) {
      this.#cupId = s.id;
      this.driver.runs = [];
    }
    if (!this.watch.active) this.driver.rememberView(g);
    this.driver.frame(g);
    this.watch.frame(g, dt);
    const r = s.round;
    const live = !!r && LIVE_PHASES.includes(s.phase) || s.phase === 'checking';
    const onRound = live && r!.session === info.sessionId;
    // Between rounds the cup draws its own cards, so the game's finish banner and hints stay hidden
    // too, and so do other cars: their states only go out now and then meanwhile (transport.js).
    const covered = COVERED.includes(s.phase);
    if (covered) this.native.visibility(g, this.selfPid == null ? [] : [this.selfPid], this.selfPid);
    else if (onRound) {
      const pids: number[] = [], gone: number[] = [];
      for (const u of r!.racers) {
        const p = player(s, u);
        if (p?.pid == null) continue;
        if (!p.bot || this.bots.shows(p.pid)) pids.push(p.pid);
        else gone.push(p.pid);
      }
      let shown = pids;
      if (this.watch.ghostsHidden && !s.rules.collisions) shown = pids.filter((id) => id === this.selfPid || (this.watch.active && id === this.watch.target));
      this.native.visibility(g, shown, this.selfPid, this.watch.ghostsHidden ? [] : gone);
    } else if (this.watch.ghostsHidden && !s.rules.collisions && this.selfPid != null) this.native.visibility(g, [this.selfPid], this.selfPid);
    else this.native.visibility(g, null, this.selfPid);
    this.native.presentation(g, true, this.watch.active || covered);
    const crashing = s.rules.collisions && s.phase === 'racing' && this.driver.racing && !this.driver.done;
    this.native.bumperLook?.(g, s.rules.collisions && s.phase === 'racing');
    this.bots.bumper = crashing;
    this.native.collisions(
      g,
      crashing
        ? r!.racers
            .filter((u) => u !== this.me && !roundDone(s, u) && !isBot(player(s, u)))
            .map((u) => player(s, u)?.pid)
            .filter((id): id is number => id != null)
        : null,
    );
    this.native.leaderboardUploads(g, s.rules.uploads && !s.rules.collisions && s.round?.track.cat !== 'custom');
  }

  #clashHost: ClashHost = {
    now: () => {
      const r = this.state?.phase === 'racing' ? this.state.round : null;
      return r?.startAt != null ? this.now() - r.startAt : null;
    },
    hit: (u, at, v) => this.org?.botHit(u, at, v),
  };

  // Just before the game moves and draws the other cars, so the spectator camera and the car it
  // follows show the same state.
  #cars(g: Game, dt: number) {
    const s = this.state,
      info = this.info;
    if (!s || !info || this.game !== g || info.disposed) return;
    const now = performance.now();
    const clocks = site.__nswsCarClocks;
    const clock = { offset: this.now() - now, startOf: (id: number) => clocks?.get(id) ?? this.playerByPid(id)?.clk ?? undefined };
    drawCars(info.connection, info.sessionId, (id) => this.native.remoteCar(g, id), now, dt * 1000, s.rules.collisions, clock);
    this.bots.sync(s);
    this.bots.frame(g, this.#botRound(s, info), this.now(), !COVERED.includes(s.phase));
    site.__nswsTroll?.drawCars?.(() => s.players.map((p) => ({ name: p.name, car: p.pid == null ? null : (this.native.remoteCar(g, p.pid) ?? null) })));
    if (this.debris.busy) {
      type Drawn = DebrisCar['car'] & { object3D: { visible: boolean; parent: unknown } };
      const own = info.car as unknown as Drawn;
      const cars: DebrisCar[] = [];
      for (const p of s.players) {
        const car = p.u === this.me ? own : p.pid == null ? null : (this.native.remoteCar(g, p.pid) as unknown as Drawn | undefined);
        if (car?.object3D.visible) cars.push({ u: p.u, car });
      }
      this.debris.frame(own.object3D.parent, info.trackData, cars, this.me, dt);
    } else this.debris.frame(null, info.trackData, [], null, dt);
    this.#bumps();
  }

  // The round whose bots this page draws: only on that round's own race session.
  #botRound(s: CupState, info: GameInfo) {
    const r = s.round;
    return r && r.session === info.sessionId && s.phase !== 'lobby' && s.phase !== 'draft' ? r : null;
  }

  // ---- Ten times a second ----

  #tick() {
    const c = this.connection;
    if (!c) return;
    const now = performance.now();
    if (now - this.#lobbyAt > 250) {
      this.#lobbyAt = now;
      this.lobby = c.getPlayers();
      this.selfPid = this.lobby.find((p) => p.isSelf)?.id ?? null;
      if (this.isHost) this.code = c.getInvite?.()?.inviteCode ?? this.code;
    }
    // A player whose connection died for good leaves the game's list (and the cup) at once.
    if (this.isHost) this.native.pruneClosedPeers(c);
    this.net.sync(this.native, c);
    this.#fanIds(c);
    if (this.isHost) this.#relayDirect(c);
    this.chat.tick();
    this.bots.clashes = this.org && this.state?.rules.collisions ? this.#clashHost : null;
    if (this.org) this.org.tick(Date.now());
    else this.#clientTick();
    const s = this.state,
      info = this.info;
    if (s && info && !info.disposed) {
      this.bots.sync(s);
      this.bots.tick(this.#botRound(s, info), this.now());
    }
    this.#watchSync();
    this.#bumps();
    this.#pace();
    this.#remember();
  }

  // The game's relay (main.bundle.js) skips a racer's states for a page the room already passes them
  // to straight (transport.js) and that can tell whose they are (Organizer.knowsLink).
  #relayDirect(c: Connection) {
    const pcs = new Map<number, { link?: number; _carDirect?: boolean; _peerFan?: boolean }>();
    for (const { id, pc } of this.native.peers(c)) pcs.set(id, pc as never);
    const org = this.org;
    site.__nswsCupDirect = (from, to) => {
      const sender = pcs.get(from);
      return !!sender?._carDirect && !!sender.link && !!pcs.get(to)?._peerFan && !!org?.knowsLink(to, from, sender.link, Date.now());
    };
  }

  // Whose relay link is whose, for car states that come straight from other racers (transport.js):
  // the organizer's page knows its own links, everyone else takes them from the organizer.
  #fanIds(c: Connection) {
    const ids = (site.__nswsFanIds ??= new Map());
    ids.clear();
    if (this.isHost) {
      for (const { id, pc } of this.native.peers(c)) {
        const link = (pc as unknown as { link?: number }).link;
        if (link) ids.set(link, id);
      }
      this.org?.links(ids);
    } else for (const p of this.state?.players ?? []) if (p.lk && p.pid != null) ids.set(p.lk, p.pid);
  }

  // When this page's car started on the cup clock: stamped on its states (transport.js), and in the
  // cup state for the organizer's own car, so other pages can draw it where it is now (smooth.ts).
  #carStart: number | null = null;
  #noteCarClock(own: { hasStarted: boolean; frames: number } | null) {
    if (!own?.hasStarted) this.#carStart = null;
    else {
      const start = this.now() - own.frames;
      if (this.#carStart == null || Math.abs(start - this.#carStart) > 50) this.#carStart = start;
      else this.#carStart += (start - this.#carStart) * 0.05;
    }
    site.__nswsMuxCar = { start: this.#carStart ?? NaN };
    this.org?.carClock(this.#carStart);
  }

  // For mod/nsws_cup_rejoin.js, which offers the cup again if the tab closes by accident.
  #remember() {
    const s = this.state,
      me = this.self;
    if (this.isHost || !s || !me || !this.code) return;
    const now = Date.now();
    if (now - this.#savedAt < REJOIN_SAVE_MS) return;
    this.#savedAt = now;
    try {
      if (s.phase === 'podium') localStorage.removeItem(REJOIN_KEY);
      else localStorage.setItem(REJOIN_KEY, JSON.stringify({ code: this.code, role: me.role, name: s.name, at: now }));
    } catch {}
  }

  #clientTick() {
    const now = Date.now();
    if (!this.net.open(0)) return;
    if (this.me == null && now - this.#helloAt > HELLO_MS && this.code) {
      this.#helloAt = now;
      this.net.send(0, { k: 'hi', v: VERSION, key: identityKey(this.code), role: this.#intent }, true);
    }
    if (this.me != null && (this.#clockBurst < 4 || (now - this.#clockAt > CLOCK_MS && !site.__nswsMuxQuiet)) && now - this.#clockAt > 400) {
      this.#clockAt = now;
      this.#clockBurst++;
      this.net.send(0, this.#lastPing == null ? { k: 't0', a: now } : { k: 't0', a: now, rtt: this.#lastPing }, true);
    }
    const s = this.state,
      info = this.info;
    if (s?.round?.session != null && info && !info.disposed && info.sessionId === s.round.session && this.#readySent !== s.round.session) {
      if (this.net.send(0, { k: 'rdy', s: s.round.session }, true)) this.#readySent = s.round.session;
    }
  }

  // Tells the organizer whose car this page's camera follows, for that racer's "watching" count.
  // Sent once the choice has held for a moment, so the director's cuts don't each cost a message.
  #watchSync() {
    const me = this.self;
    if (!me || site.__nswsMuxQuiet) return;
    const w = this.watch;
    const pid = w.active && w.mode !== 'free' ? w.target : null;
    // In a Build Off's build time: the builder this page watches build.
    const want = this.state?.phase === 'build' ? this.build.watching : pid == null ? null : (this.playerByPid(pid)?.u ?? null);
    const now = performance.now();
    if (want !== this.#watchWant) {
      this.#watchWant = want;
      this.#watchSince = now;
    }
    if ((me.watch ?? null) === want || now - this.#watchSince < 800 || now - this.#watchSentAt < 2000) return;
    this.#watchSentAt = now;
    this.report({ k: 'act', a: 'watch', v: want }, false);
  }

  // Typing in one of the layer's text boxes or the chat window holds the car (keys go to the box, not the game).
  get chatTyping() {
    const host = document.activeElement;
    if (this.chat.typing) return true;
    if (host?.id !== 'nsws-cuppa') return false;
    const el = host.shadowRoot?.activeElement;
    return el instanceof HTMLInputElement && el.type === 'text' && el.getClientRects().length > 0;
  }

  #bumps() {
    const s = this.state,
      g = this.game;
    if (!s || !g || !s.rules.collisions || s.phase !== 'racing') return;
    for (const hit of this.native.bumps(g)) {
      this.report({ k: 'bump', n: s.round!.n, to: hit.id, i: hit.impulse, ...(Number.isFinite(hit.at) ? { f: hit.at } : {}) }, false);
      // The other car is pushed here at once; its own states (a bot's frames) show the push only after a round trip.
      if (hit.impulse.length !== 3 || !hit.impulse.every(Number.isFinite)) continue;
      if (hit.id < 0) this.bots.nudge(hit.id, hit.impulse, hit.at ?? NaN);
      else nudgeCar(this.info?.connection, hit.id, hit.impulse as [number, number, number]);
    }
  }

  // Each incoming WebSocket message costs Cloudflare, so a page that isn't driving sends in bigger batches.
  #pace() {
    const s = this.state,
      car = this.info?.car;
    const moving = !!car && car.hasStarted() && !car.hasFinished() && !!this.game && !this.driver.blocks(this.game);
    // Racers switch before GO, so their first moments aren't sent at the slow pace.
    const racing = this.driver.racing && !this.driver.done && (s?.phase === 'countdown' || s?.phase === 'racing');
    // The organizer relays everyone else's car, so it keeps the fast pace while any car moves or a round runs.
    const hostLive = this.isHost && !!s && (performance.now() - this.live.movedAt < 1500 || s.phase === 'countdown' || s.phase === 'racing');
    site.__nswsMuxPace = moving || racing || hostLive ? (s?.rules.collisions ? PACE_BUMPER : PACE_DRIVING) : PACE_IDLE;
    // The organizer keeps everyone's cup running, and a racer in a round keeps racing.
    site.__nswsMuxQuiet = !this.isHost && !moving && !racing && background();
    site.__nswsMuxCarsUnseen = !!s && COVERED.includes(s.phase);
  }

  // To the organizer (or straight into the Organizer on its own page).
  report(m: Msg, urgent = true) {
    if (this.org) {
      if (this.selfPid != null) this.org.receive(this.selfPid, m);
      return;
    }
    this.net.send(0, m, urgent);
  }

  #receive(from: number, m: Msg) {
    if (this.org) {
      this.org.receive(from, m);
      return;
    }
    if (from !== 0) return;
    switch (m.k) {
      case 'you':
        if (Number.isSafeInteger(m.u)) this.me = m.u;
        this.changed();
        return;
      case 'st':
        if (!m.s || typeof m.s !== 'object' || m.s.v !== 1) return;
        if (this.state && this.state.id !== m.s.id) this.history = [];
        if (m.s.seq < this.#lastSeq && this.state?.id === m.s.id) return;
        this.#lastSeq = m.s.seq;
        this.#apply(m.s);
        return;
      case 'hist':
        if (!Array.isArray(m.rows) || !Number.isSafeInteger(m.from)) return;
        this.history = [...this.history.slice(0, m.from), ...m.rows].slice(-200);
        this.changed();
        return;
      case 't1': {
        const now = Date.now();
        const rtt = now - m.a;
        if (rtt >= 0 && rtt < 10000) this.#lastPing = rtt;
        if (rtt >= 0 && rtt < 10000 && (rtt <= this.#rtt * 1.5 || now - this.#clockOkAt > CLOCK_MS * 3)) {
          this.#rtt = now - this.#clockOkAt > CLOCK_MS * 3 ? rtt : Math.min(rtt, this.#rtt);
          this.#clockOkAt = now;
          this.#offset = m.h + rtt / 2 - now;
        }
        return;
      }
      case 'note':
        if (typeof m.text === 'string') this.notify(m.text.slice(0, 200), m.tone ?? 'info');
        return;
      case 'bump':
        if (this.game && Array.isArray(m.i) && m.n === this.state?.round?.n) this.native.bump(this.game, m.i, m.from);
        return;
      case 'bots':
        this.bots.receive(m);
        return;
      case 'bs': {
        if (!Number.isSafeInteger(m.u) || !Number.isSafeInteger(m.s) || !Number.isInteger(m.i) || !Number.isInteger(m.n) || typeof m.c !== 'string' || m.n < 1 || m.n > UPLOAD_PARTS || m.i < 0 || m.i >= m.n) return;
        let got = this.#snapIn;
        if (!got || got.u !== m.u || got.s !== m.s || got.parts.length !== m.n) got = this.#snapIn = { u: m.u!, s: m.s, parts: Array(m.n).fill(null), got: 0 };
        if (got.parts[m.i] != null) return;
        got.parts[m.i] = m.c;
        if (++got.got === got.parts.length) {
          this.#snapIn = null;
          this.build.onSnap(got.u, got.parts.join(''));
        }
        return;
      }
      case 'bc':
        if (Number.isSafeInteger(m.u) && Array.isArray(m.v)) this.build.onCam(m.u!, m.v, Array.isArray(m.h) ? m.h : null);
        return;
      case 'bye':
        this.onLeave(typeof m.why === 'string' ? m.why.slice(0, 200) : 'You left the cup.');
        return;
      case 'code': {
        const w = typeof m.id === 'string' ? this.#codeWait.get(m.id) : undefined;
        if (!w || !Number.isInteger(m.i) || typeof m.c !== 'string') return;
        if (m.n === 0) return w.done(null);
        if (w.parts.length !== m.n) w.parts = Array(Math.min(Math.max(1, m.n | 0), UPLOAD_PARTS * 4)).fill(null);
        if (m.i < 0 || m.i >= w.parts.length || w.parts[m.i] != null) return;
        w.parts[m.i] = m.c;
        if (++w.got === w.parts.length) w.done(w.parts.join(''), m.m);
        return;
      }
    }
  }

  // The tracks picked in the Competitions menu, added by the organizer's own page (no per-player limit).
  async #preload(list: { code: string; mode?: string }[]) {
    if (list.some((t) => isBE(t.code)) && !beReady()) {
      const error = await ensureBE();
      if (error) this.notify(error, 'bad');
    }
    let added = 0;
    const errors: string[] = [];
    for (const t of list) {
      const org = this.org;
      if (!org) return;
      const error = org.addTrack(org.me, t.code, (t.mode === 'rocket' || t.mode === 'royale' ? t.mode : undefined) as TrackMode | undefined, true);
      if (error) errors.push(error);
      else added++;
    }
    if (added) this.notify(added === 1 ? '1 track added to the cup' : `${added} tracks added to the cup`, 'good');
    if (errors.length) this.notify(errors[0], 'bad');
  }

  // An uploaded track's import code: from the organizer's own copy, or asked for over the cup channel.
  fetchCode(id: string): Promise<{ code: string; mode?: TrackMode } | null> {
    if (this.org) {
      const code = this.org.codeOf(id);
      const mode = this.state?.custom?.find((t) => t.id === id)?.mode;
      return Promise.resolve(code ? { code, mode } : null);
    }
    const ask = this.#codeQueue.then(async () => {
      const wait = this.#codeAskAt + CODE_SPACING_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.#codeAskAt = Date.now();
      return this.#askCode(id);
    });
    this.#codeQueue = ask.catch(() => null);
    return ask;
  }

  #askCode(id: string): Promise<{ code: string; mode?: TrackMode } | null> {
    this.#codeWait.get(id)?.done(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => w.done(null), CODE_WAIT_MS);
      const w = {
        parts: [] as (string | null)[],
        got: 0,
        done: (code: string | null, mode?: TrackMode) => {
          clearTimeout(timer);
          if (this.#codeWait.get(id) === w) this.#codeWait.delete(id);
          resolve(code ? { code, mode } : null);
        },
      };
      this.#codeWait.set(id, w);
      if (!this.net.send(0, { k: 'act', a: 'code', v: id }, true)) w.done(null);
    });
  }

  // Copies one of the cup's uploaded tracks into My Tracks.
  async saveTrack(t: CustomTrack) {
    const lib = site.__nswsTracks;
    if (!lib?.add) throw new Error("My Tracks isn't available on this page.");
    if (this.saved.has(t.id)) return;
    const got = await this.fetchCode(t.id);
    if (!got) throw new Error(`Couldn't get ${t.name} from the organizer. Try again.`);
    await lib.add(got.code, { mode: got.mode ?? t.mode ?? 'normal', source: 'cup' });
    this.saved.add(t.id);
    this.changed();
  }

  // Marks the cup's tracks this page already has in My Tracks.
  async checkSaved(ids: string[]) {
    const lib = site.__nswsTracks;
    if (!lib?.list) return;
    try {
      const have = new Set((await lib.list()).map((t) => t.trackId).filter(Boolean));
      let any = false;
      for (const id of ids)
        if (have.has(id) && !this.saved.has(id)) {
          this.saved.add(id);
          any = true;
        }
      if (any) this.changed();
    } catch {}
  }

  #apply(next: CupState) {
    const prev = this.state;
    this.state = next;
    const t = next.round?.track;
    // Before the game's session brings the track: rocket and royale physics are set per track id.
    if (t?.cat === 'custom' && (prev?.round?.track.id !== t.id || prev?.round?.n !== next.round!.n)) {
      site.__nswsTracks?.registerModes?.([{ trackId: t.id, mode: t.mode ?? 'normal' }]);
      // The game's session waits for them too; starting now saves that wait.
      if (next.custom?.some((c) => c.id === t.id && c.be) && !beReady()) void ensureBE();
    }
    // At once, not on the next frame: bot chunks sent after a new cup's first state belong to that cup.
    this.bots.sync(next);
    if (prev?.round && next.round && (prev.round.n !== next.round.n || prev.round.try !== next.round.try)) this.live.clear();
    if (prev && prev.phase !== next.phase && next.phase === 'countdown') this.watch.target = null;
    this.changed();
  }

  // ---- For the UI ----

  keyNames() {
    const k = site.__nswsCupKeys;
    const name = (code: string | undefined) => (code ? (k?.format(code) ?? code) : '?');
    return { chat: name(k?.chat()), panel: name(k?.scoreboard()), prev: name(k?.spectatePrevious()), next: name(k?.spectateNext()) };
  }

  get self() {
    return this.state ? player(this.state, this.me) : undefined;
  }

  playerByPid(pid: number | null) {
    return this.state ? byPid(this.state, pid) : undefined;
  }

  // How far behind where that racer really is now their car is drawn here (ms), or null.
  ghostBehind(pid: number) {
    return ghostBehind(this.info?.connection, pid, performance.now());
  }

  act(m: Msg) {
    if (this.org) return this.report(m);
    if (!this.net.send(0, m, true)) this.notify('Not connected to the organizer right now', 'bad');
  }

  // A Build Off: this page's track as it is now, for whoever watches its player build.
  sendBuildSnap(code: string) {
    if (this.org) return this.org.buildSnap(this.org.me, code);
    const n = Math.ceil(code.length / UPLOAD_CHUNK);
    if (n > UPLOAD_PARTS) return;
    const s = ++this.#snapSeq;
    for (let i = 0; i < n; i++) this.net.send(0, { k: 'bs', s, i, n, c: code.slice(i * UPLOAD_CHUNK, (i + 1) * UPLOAD_CHUNK) });
  }

  sendBuildCam(v: number[], h: number[] | null) {
    if (this.org) return this.org.buildCam(this.org.me, v, h);
    this.net.send(0, { k: 'bc', v, h });
  }

  // Sends a track's import code to the organizer; returns why it can't go, or null.
  uploadTrack(raw: string, mode?: TrackMode): string | null {
    const code = raw.trim();
    if (!code) return 'Paste a track code first.';
    if (isBE(code) && !beReady()) return BE_NOT_LOADED;
    if (!this.org && this.state?.rules.customPick === 'organizer') return 'Only the organizer adds tracks in this cup.';
    const m = mode === 'rocket' || mode === 'royale' ? mode : undefined;
    let track: ReturnType<Native['parse']> = null;
    try {
      track = this.native.parse(code);
    } catch {}
    if (!track?.trackData) return "That isn't a PolyTrack track code.";
    if (!track.trackData.hasStartingPoint()) return "That track has no start, so it can't be raced.";
    if (this.org) return this.org.addTrack(this.org.me, code, m);
    const n = Math.ceil(code.length / UPLOAD_CHUNK);
    if (n > UPLOAD_PARTS) return 'That track is too big to upload here.';
    const id = Math.random().toString(36).slice(2, 10);
    for (let i = 0; i < n; i++) {
      if (!this.net.send(0, { k: 'trk', id, i, n, c: code.slice(i * UPLOAD_CHUNK, (i + 1) * UPLOAD_CHUNK), ...(m ? { m } : {}) }, i === n - 1)) return 'Not connected to the organizer right now.';
    }
    return null;
  }


  // The best placed of this page's own finishes, for "Clip my best run".
  bestRun() {
    const runs = this.driver.runs;
    let best: (typeof runs)[number] | null = null;
    let bestPlace = Infinity;
    for (const run of runs) {
      const row = this.history.find((h) => h.n === run.n && !h.void)?.rows.find((r) => r[0] === this.me);
      const place = row?.[2] ?? Infinity;
      if (place < bestPlace || (place === bestPlace && best && run.frames < best.frames)) {
        best = run;
        bestPlace = place;
      }
    }
    return best;
  }

  async saveBestRun() {
    const run = this.bestRun();
    if (!run || !this.game) throw new Error('There is no run to save yet.');
    return this.native.saveClip({
      recording: run.recording,
      frames: run.attemptFrames,
      trackId: run.trackId,
      carStyle: this.native.carStyle(this.game),
      nickname: this.self?.name ?? 'Racer',
      name: `${this.state?.name ?? 'Cup'} · ${run.track}`.slice(0, 60),
    });
  }
}

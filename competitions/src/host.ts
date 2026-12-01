// The organizer's side of a cup: the authoritative state, the round clock, track loading and
// the replay checks. Everyone else only sees the state it broadcasts.
import type { App } from './app.ts';
import { inputsText } from './bots/inputs.ts';
import { BotManager } from './bots/manager.ts';
import { BOT_NAMES, botStyle, matchStep, mix, nameOrder, personas, seedOf, tierSkills } from './bots/roster.ts';
import { EXPERT_SKILL, type RefInput } from './bots/wire.ts';
import * as E from './engine.ts';
import type { LoadedTrack, TrackData } from './game.ts';
import { beReady, BE_NOT_LOADED, ensureBE, isBE, site } from './game.ts';
import { UPLOAD_CHUNK, UPLOAD_PARTS, type Msg } from './protocol.ts';
import { cleanRules, MAX_RACERS, type Rules } from './rules.ts';
import { botPid, byPid, isBot, isFinalist, player, roundDone, standings, type CupState, type Player, type RoundResult, type TrackRef, type Category, type TrackMode } from './state.ts';

const LOAD_WAIT_MS = 15_000;
const SESSION_RETRY_MS = 8_000;
const CHECK_WAIT_MS = 10_000;
const BROADCAST_MS = 150;
// Pings and who watches whom go out with the next real change, or after this long between rounds.
const SOFT_MS = 10_000;
// How long after a page is sent a racer's link before the game stops relaying that racer to it.
const LINK_SETTLE_MS = 1_000;
const STATUS_MS = 2_000;
const OUTAGE_GRACE_MS = 10_000;
const RECENT_TRACKS = 8;
// GO waits at most this much longer for the bots' plans.
const BOT_WAIT_MS = 15_000;
// How far a bot's run is planned in a round without a time limit.
const BOT_PLAN_MS = 600_000;
// Once anyone is a finalist, after every round each other bot may secretly drive as an expert for the next
// SECRET_ROUNDS rounds. Only this page knows: the bot's shown skill and tag stay as they were.
const SECRET_CHANCE = 0.2;
const SECRET_ROUNDS = 2;
// The cup's own fastest checked runs per track, which bots may follow.
const CUP_REFS = 3;
const MAX_CUSTOM = 30;
const UPLOAD_STALE_MS = 60_000;
// After a build's time is up: pages send what is open in their editor, and a big track may still be on its way.
const BUILD_GRACE_MS = 12_000;
const BUILD_UPLOAD_WAIT_MS = 20_000;
// The build clock waits for everyone's editor to load at most this long.
const BUILD_LOAD_WAIT_MS = 300_000;
const CODE_ASK_MS = 1_500;

export interface PoolTrack extends TrackRef {
  load: () => Promise<LoadedTrack>;
  thumb: Promise<string> | string;
}

interface Peer {
  key: string | null;
  hist: number;
  greeted: boolean;
  // A bot chunk didn't reach this page: it gets the whole round's chunks again.
  botsStale?: boolean;
  // Each player's link as last sent to this page, and when it was first sent.
  links?: Map<number, { link: number; at: number }>;
}

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
const shuffle = <T>(list: T[]) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

export class Organizer {
  state: CupState;
  history: RoundResult[] = [];
  #keys = new Map<string, number>();
  #banned = new Set<string>();
  #peers = new Map<number, Peer>();
  #nextU = 1;
  #dirty = true;
  #soft = false;
  #urgent = false;
  #sentAt = 0;
  #ready = new Map<number, number>();
  #recent: string[] = [];
  #queued: TrackRef | null = null;
  #loading: { ref: TrackRef; at: number; from: number | undefined; track: LoadedTrack; sessionAt: number } | null = null;
  // Replay checks in flight, by "round.try.uid".
  #checks = new Map<string, number>();
  // A track is being fetched; the round only changes once it arrives. The epoch drops a load
  // that finishes after the cup ended or restarted.
  #pending = false;
  #epoch = 0;
  #retries = 0;
  #taBest = new Map<number, number>();
  #best = new Map<string, number>();
  #statusKey = '';
  #statusAt = 0;
  #statusInvite: unknown = null;
  #pool: PoolTrack[] = [];
  #wr = new Map<string, number | null>();
  #runHashes = new Map<string, Set<number>>();
  #visited = new Set<string>();
  #poolAt = 0;
  #bots: BotManager | null = null;
  #botNames: number[] = [];
  // During the Halloween event the record chaser races as the Horseman; bots stay keyed by their real names.
  #realNames = new Map<number, string>();
  #botTier = '';
  #planTrack: { ref: TrackRef; data: TrackData } | null = null;
  #cupRuns = new Map<string, RefInput[]>();
  // Bots secretly driving as experts, to the last round they do.
  #secret = new Map<number, number>();
  // The world record bot (Persona.wr): the site owner's alone, off at the start of every cup and switched on from
  // the panel once this page has passed the owner check (never a cup rule, so no one else sees it).
  #wrBot = false;
  // Uploaded tracks' import codes by track id, and uploads still arriving by "uid:upload id".
  #codes = new Map<string, string>();
  #parts = new Map<string, { at: number; parts: (string | null)[]; got: number }>();
  #codeAsk = new Map<number, number>();

  constructor(
    private app: App,
    o: { name: string; format: string; rules: Rules; role: 'racer' | 'spectator' },
  ) {
    this.state = E.createCup({ id: randomId(), name: o.name, format: o.format, rules: o.rules, now: Date.now() });
    const me = this.#addPlayer('organizer', app.selfPid, o.role);
    this.state.host = me.u;
    this.#botNames = nameOrder(seedOf(this.state.id));
    this.#syncBots();
    // The new session's id straight from the game (works in a hidden tab, where frames stop).
    app.connection?.addNewSessionCallback(null, (id) => this.#sessionStarted(id));
  }

  #sessionStarted(id: number) {
    const s = this.state,
      r = s.round;
    if (!this.#loading || s.phase !== 'loading' || !r || r.session != null) return;
    r.session = id;
    this.#loading.sessionAt = Date.now();
    this.touch(true);
  }

  #pendingChecks() {
    const r = this.state.round;
    if (!r) return false;
    const prefix = `${r.n}.${r.try}.`;
    for (const [key, n] of this.#checks) if (n > 0 && key.startsWith(prefix)) return true;
    return false;
  }

  get me() {
    return this.state.host;
  }

  touch(urgent = false) {
    this.#dirty = true;
    if (urgent) this.#urgent = true;
    this.app.changed();
  }

  links(ids: Map<number, number>) {
    for (const p of this.state.players) {
      if (p.u === this.me) continue;
      let link: number | undefined;
      for (const [l, pid] of ids) if (pid === p.pid) link = l;
      if (p.lk === link) continue;
      if (link == null) delete p.lk;
      else p.lk = link;
      this.#softTouch();
    }
  }

  // Page `to` has known `from`'s current link long enough to draw the copies the room passes it (app.ts).
  knowsLink(to: number, from: number, link: number, now: number) {
    const known = this.#peers.get(to)?.links?.get(from);
    return known?.link === link && now - known.at >= LINK_SETTLE_MS;
  }

  carClock(start: number | null) {
    const me = player(this.state, this.me);
    if (!me) return;
    if (start == null) {
      if (me.clk == null) return;
      delete me.clk;
    } else if (me.clk != null && Math.abs(me.clk - start) <= 30) return;
    else me.clk = Math.round(start);
    this.#softTouch();
  }

  #softTouch() {
    this.#soft = true;
    this.app.changed();
  }

  // ---- Players ----

  #addPlayer(key: string, pid: number | null, role: 'racer' | 'spectator') {
    const lobby = this.app.lobby.find((p) => p.id === pid);
    const p = {
      u: this.#nextU++,
      pid,
      name: lobby?.nickname ?? 'Racer',
      cc: lobby?.countryCode ?? null,
      role: role === 'racer' && E.canRace(this.state) ? 'racer' : 'spectator',
      pts: 0,
      wins: 0,
      places: [],
    } as CupState['players'][number];
    this.state.players.push(p);
    this.#keys.set(key, p.u);
    return p;
  }

  #hello(pid: number, key: string, role: 'racer' | 'spectator') {
    if (!/^[0-9a-f]{32}$/.test(key)) return;
    const peer = this.#peers.get(pid) ?? { key: null, hist: 0, greeted: false };
    this.#peers.set(pid, peer);
    if (this.#banned.has(key)) {
      this.app.net.send(pid, { k: 'bye', why: 'The organizer removed you from this cup.' }, true);
      setTimeout(() => this.app.connection?.kickPlayer?.(pid), 500);
      return;
    }
    let u = this.#keys.get(key);
    let p = player(this.state, u);
    if (p) {
      if (p.pid !== pid) {
        for (const other of this.state.players) if (other.pid === pid && other !== p) other.pid = null;
        p.pid = pid;
      }
      if (p.away) {
        delete p.away;
        this.notifyAll(`${p.name} is back`, 'info');
      }
    } else {
      p = this.#addPlayer(key, pid, role);
      u = p.u;
      this.notifyAll(`${p.name} joined ${p.role === 'racer' ? 'the grid' : 'as a spectator'}`, 'info');
      this.#syncBots();
    }
    peer.key = key;
    peer.greeted = true;
    peer.hist = 0;
    this.app.net.send(pid, { k: 'you', u: p.u });
    this.#sendTo(pid);
    this.#sendBots(pid, peer);
    this.touch();
  }

  #syncLobby(now: number) {
    const lobby = this.app.lobby;
    for (const p of this.state.players) {
      if (p.pid == null || p.bot) continue;
      const seen = lobby.find((l) => l.id === p.pid);
      if (seen) {
        if (seen.nickname && seen.nickname !== p.name && p.u !== this.me) {
          p.name = seen.nickname;
          this.touch();
        }
        continue;
      }
      this.#peers.delete(p.pid);
      p.pid = null;
      p.away = 1;
      const s = this.state;
      if (s.round && ['warmup', 'countdown', 'racing'].includes(s.phase) && s.round.racers.includes(p.u) && !roundDone(s, p.u)) E.recordDnf(s, p.u);
      this.notifyAll(`${p.name} left`, 'info');
      this.touch();
    }
    for (const pid of [...this.#peers.keys()]) if (!lobby.some((l) => l.id === pid)) this.#peers.delete(pid);
    const self = player(this.state, this.me);
    if (self && self.pid !== this.app.selfPid) self.pid = this.app.selfPid;
    void now;
  }

  // ---- Bots ----

  #manager() {
    return (this.#bots ??= new BotManager({
      native: this.app.native,
      local: (n, g, u, seq, data) => this.app.bots.local(n, g, u, seq, data),
      note: (text) => this.app.notify(text, 'bad'),
    }));
  }

  #seatedBots() {
    return this.state.players.filter((p) => p.bot && p.role === 'racer' && !p.out).sort((a, b) => a.u - b.u);
  }

  // Keeps rules.bots computer racers on the grid. Once the cup has started a bot taken off stays as a
  // benched spectator, so its results keep a name. A human can always take a bot's slot.
  #syncBots() {
    const s = this.state;
    const lobby = s.phase === 'lobby';
    const seated = this.#seatedBots();
    let target = Math.max(0, Math.min(s.rules.bots, MAX_RACERS - E.humanRacers(s).length));
    // A knockout's grid is locked once it starts.
    if (!lobby && s.rules.mode === 'knockout') target = Math.min(target, seated.length);
    let changed = false;
    const fresh = new Set<Player>();
    while (seated.length > target) {
      const p = seated.pop()!;
      if (lobby) p.role = 'spectator';
      else E.setRole(s, p.u, 'spectator');
      changed = true;
    }
    for (const p of s.players)
      if (seated.length < target && p.bot && p.role !== 'racer' && !p.out) {
        p.role = 'racer';
        seated.push(p);
        changed = true;
      }
    while (seated.length < target) {
      const p = this.#newBot();
      if (!p) break;
      seated.push(p);
      fresh.add(p);
      changed = true;
    }
    if (lobby && s.players.some((p) => p.bot && p.role !== 'racer')) s.players = s.players.filter((p) => !p.bot || p.role === 'racer');
    seated.sort((a, b) => a.u - b.u);
    // Skills are spread again only when the organizer changes the tier or the count, so a bot keeps
    // its skill through knockouts. Match the field starts everyone at medium once, then they adapt.
    const tier = s.rules.botSkill;
    const sig = `${tier}:${s.rules.bots}`;
    const spread = tier === 'match' ? !this.#botTier.startsWith('match:') : sig !== this.#botTier;
    const skills = tierSkills(tier, seated.length);
    seated.forEach((p, i) => {
      if (spread || fresh.has(p)) p.bot!.s = Math.round(skills[i] * 100);
    });
    if (sig !== this.#botTier) {
      this.#botTier = sig;
      changed = true;
    }
    if (!changed) return;
    if (lobby) this.#renameChaser();
    this.#botsReady();
    if (s.phase === 'draft') this.#botDraft();
    if (s.phase === 'loading' || s.phase === 'warmup') this.#planBots();
    if (s.phase === 'results') this.#prePlan();
    this.touch(true);
  }

  #newBot() {
    const s = this.state;
    const taken = new Set(s.players.filter((p) => p.bot).map((p) => this.#realNames.get(p.u) ?? p.name));
    const k = this.#botNames.find((i) => !taken.has(BOT_NAMES[i]));
    if (k == null) return null;
    const u = this.#nextU++;
    const p: Player = { u, pid: botPid(u), name: BOT_NAMES[k], cc: null, role: 'racer', pts: 0, wins: 0, places: [], bot: { s: 50, cs: botStyle(k) } };
    s.players.push(p);
    return p;
  }

  // Takes one bot off the grid, and the bot count down with it.
  removeBot(u: number) {
    const s = this.state,
      p = player(s, u);
    if (!p?.bot) return;
    if (p.role === 'racer' && !p.out) s.rules = cleanRules({ ...s.rules, bots: Math.max(0, this.#seatedBots().length - 1) });
    if (s.phase === 'lobby') s.players = s.players.filter((x) => x !== p);
    else if (p.role === 'racer') E.setRole(s, u, 'spectator');
    this.#syncBots();
    this.touch(true);
  }

  // Bot u's counting run in round n as the TAS tool's text, or null (not finished, or no longer kept).
  get wrBot() {
    return this.#wrBot;
  }

  // Only the panel calls this, and only after the owner check passed on this page.
  setWrBot(on: boolean) {
    this.#wrBot = on;
    const ph = this.state.phase;
    if (ph === 'results') this.#prePlan();
    else if (ph === 'loading' || ph === 'warmup') this.#planBots();
    this.#renameChaser();
  }

  // Two bots hit each other (found on this page, bots/clash.ts): bot u's velocity change v at its frame `at`.
  botHit(u: number, at: number, v: number[]) {
    this.#bots?.bump(u, at, v);
  }

  botInputs(n: number, u: number) {
    const keys = this.#bots?.inputs(n, u);
    return keys ? inputsText(keys) : null;
  }

  // Bots never hold up the end of a warm-up.
  #botsReady() {
    const s = this.state,
      r = s.round;
    if (s.phase !== 'warmup' || !r) return;
    for (const u of r.racers) {
      const p = player(s, u);
      if (p?.bot) p.ready = 1;
    }
  }

  // Bots ban and pick at random, straight away (a track nobody picked yet if there is one).
  #botDraft() {
    const s = this.state,
      d = s.draft;
    if (!d || s.phase !== 'draft') return;
    const quota = d.stage === 'ban' ? s.rules.bans : s.rules.picks;
    const book = d.stage === 'ban' ? d.bans : d.picks;
    for (const p of E.racers(s)) {
      if (!p.bot) continue;
      for (let tries = 0; (book[p.u]?.length ?? 0) < quota && tries < 8; tries++) {
        const taken = new Set([...Object.values(d.bans), ...Object.values(d.picks)].flat());
        const banned = new Set(Object.values(d.bans).flat());
        const free = d.opts.filter((t) => !banned.has(t.id) && !(book[p.u] ?? []).includes(t.id));
        const fresh = free.filter((t) => !taken.has(t.id));
        const from = fresh.length ? fresh : free;
        if (!from.length) break;
        E.draftChoose(s, p.u, d.stage, from[Math.floor(Math.random() * from.length)].id);
      }
    }
    this.touch();
  }

  // The bots in the current round: its racers, and before GO also those who join it then.
  #roundBots(atGo = false) {
    const s = this.state,
      r = s.round;
    if (!r) return [];
    const joining = !atGo && r.startAt == null && s.rules.lateJoin;
    return this.#seatedBots().filter((p) => r.racers.includes(p.u) || joining);
  }

  // Starts (or tops up) the plans of round n on the loaded track; with no bots it ends the running plan.
  #planBots(n = this.state.round?.n, bots = this.#roundBots()) {
    const s = this.state,
      t = this.#planTrack;
    const mgr = bots.length ? this.#manager() : this.#bots;
    if (n == null || !t || !mgr) return;
    const skills = bots.map((p) => ((this.#secret.get(p.u) ?? 0) >= n ? 1 : p.bot!.s / 100));
    const names = this.#nameIds(bots);
    const chaser = this.#chaser(bots, names);
    this.#nameChaser(bots[chaser]);
    const list = personas(s.rules.botSkill, bots.length, seedOf(`${s.id}:${n}`), skills, names, chaser);
    list.forEach((persona, i) => (persona.u = bots[i].u));
    mgr.prepare(n, t.ref, t.data, this.#cupRuns.get(t.ref.id) ?? [], { bots: list, mode: s.rules.style === 'timeattack' ? 'ta' : 'run', end: this.#limitMs(t.ref.id) ?? BOT_PLAN_MS, bumper: s.rules.collisions });
    const r = s.round;
    if (mgr.failed && r && r.startAt == null) r.racers = r.racers.filter((u) => !isBot(player(s, u)));
  }

  #nameIds(bots: Player[]) {
    return bots.map((p) => BOT_NAMES.indexOf(this.#realNames.get(p.u) ?? p.name));
  }

  // The record chaser: the real expert first by name (never a secret one, whose skill is only borrowed).
  #chaser(bots: Player[], names: number[]) {
    let chaser = -1;
    if (this.#wrBot) bots.forEach((p, i) => p.bot!.s / 100 >= EXPERT_SKILL && (chaser < 0 || names[i] < names[chaser]) && (chaser = i));
    return chaser;
  }

  #renameChaser() {
    const bots = this.#seatedBots();
    this.#nameChaser(bots[this.#chaser(bots, this.#nameIds(bots))]);
  }

  // Every bot, not just the round's: one knocked out or benched as the Horseman gets its name back too.
  #nameChaser(chaser: Player | undefined) {
    const event = !!(window as unknown as { __nswsHalloween?: { active(): boolean } }).__nswsHalloween?.active();
    for (const p of this.state.players) {
      if (!p.bot) continue;
      const real = this.#realNames.get(p.u);
      if (event && p === chaser && !real) {
        this.#realNames.set(p.u, p.name);
        p.name = 'Headless Horseman';
        this.touch(true);
      } else if (real && (!event || p !== chaser)) {
        p.name = real;
        this.#realNames.delete(p.u);
        this.touch(true);
      }
    }
  }

  // Another round on the same track: its bots plan during the results.
  #prePlan() {
    const s = this.state,
      r = s.round;
    if (s.phase !== 'results' || s.winner != null || !r || E.needsNewTrack(s) || this.#queued || this.#planTrack?.ref.id !== r.track.id) return;
    this.#planBots(s.rounds + 1, this.#seatedBots());
  }

  // GO waits a little for the bots' plans (at most BOT_WAIT_MS); bots that can't be planned at all
  // stay out of the round.
  #botsGo(now: number) {
    const s = this.state,
      r = s.round!;
    const bots = this.#roundBots(true);
    this.#planBots(r.n, bots);
    if (!bots.length) return;
    const mgr = this.#bots;
    if (!mgr || mgr.broken) {
      r.racers = r.racers.filter((u) => !isBot(player(s, u)));
      return;
    }
    const normal = r.startAt!;
    const startAt = Math.min(normal + BOT_WAIT_MS, Math.max(normal, now + mgr.readyIn() + 600));
    r.startAt = startAt;
    if (r.endAt != null) r.endAt += startAt - normal;
    s.nextAt = startAt;
    mgr.go(r.n, startAt, r.endAt != null ? r.endAt - startAt : BOT_PLAN_MS, s.rules.style === 'timeattack');
  }

  // Bots' finishes and retirements, each once the race clock reaches it. They are checked runs by
  // construction, earn no PB or WR badges, and don't start the finish window (that stays the humans').
  #botResults(now: number) {
    const s = this.state,
      r = s.round,
      mgr = this.#bots;
    if (!r || r.startAt == null) return;
    let changed = false;
    for (const d of mgr?.due(now) ?? []) {
      if (!r.racers.includes(d.u)) continue;
      if (d.dnf) {
        if (E.recordDnf(s, d.u)) changed = true;
        continue;
      }
      const f = d.finish ?? d.runFinish;
      if (f == null) continue;
      const close = r.closeAt;
      const got = E.recordFinish(s, d.u, f, now, r.startAt + f);
      if (!got) continue;
      r.closeAt = close;
      if (got === true) r.runs[d.u].chk = 1;
      changed = true;
    }
    // A bot whose plan is gone can't finish any more.
    for (const u of r.racers) if (isBot(player(s, u)) && !roundDone(s, u) && !mgr?.drives(r.n, u)) changed = E.recordDnf(s, u) || changed;
    if (changed) this.touch();
  }

  // Match the field: each bot that finished moves toward the humans' median time.
  #matchField(result: RoundResult) {
    const s = this.state;
    if (s.rules.botSkill !== 'match') return;
    const times = result.rows.filter((row) => row[1] != null && !isBot(player(s, row[0]))).map((row) => row[1]!);
    if (!times.length) return;
    times.sort((a, b) => a - b);
    const mid = times.length >> 1;
    const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
    for (const row of result.rows) {
      const p = player(s, row[0]);
      if (p?.bot && row[1] != null && !((this.#secret.get(p.u) ?? 0) >= result.n)) p.bot.s = Math.round(matchStep(p.bot.s / 100, row[1], median) * 100);
    }
  }

  // The secret expert roll after a round, once anyone is a finalist (see SECRET_CHANCE).
  #rollSecret() {
    const s = this.state;
    if (!s.players.some((p) => isFinalist(s, p))) return;
    const seed = seedOf(`${s.id}:secret:${s.rounds}`);
    for (const p of this.#seatedBots())
      if (!isFinalist(s, p) && mix(seed, p.u) / 4294967296 < SECRET_CHANCE) this.#secret.set(p.u, s.rounds + SECRET_ROUNDS);
  }

  // A checked run the bots may follow on this track later.
  #keepRun(trackId: string, u: number, rec: string | undefined, frames: number | null) {
    if (!rec || frames == null || this.state.rules.collisions) return;
    const list = (this.#cupRuns.get(trackId) ?? []).filter((r) => r.recording !== rec);
    list.push({ id: `cup:${u}:${frames}`, kind: 'cup', recording: rec, frames });
    list.sort((a, b) => a.frames - b.frames);
    this.#cupRuns.set(trackId, list.slice(0, CUP_REFS));
  }

  // ---- Messages ----

  receive(pid: number, m: Msg) {
    const now = Date.now();
    if (m.k === 'hi') return this.#hello(pid, String(m.key), m.role === 'spectator' ? 'spectator' : 'racer');
    if (m.k === 't0') {
      if (typeof m.a === 'number') this.app.net.send(pid, { k: 't1', a: m.a, h: now }, true);
      const p = byPid(this.state, pid);
      if (p && typeof m.rtt === 'number' && Number.isFinite(m.rtt) && m.rtt >= 0) {
        const ping = Math.min(9999, Math.round(m.rtt));
        // Small wobbles aren't worth a broadcast.
        if (p.ping == null || Math.abs(p.ping - ping) >= 15) {
          p.ping = ping;
          this.#softTouch();
        }
      }
      return;
    }
    const p = byPid(this.state, pid);
    if (!p) return;
    const s = this.state,
      r = s.round;
    switch (m.k) {
      case 'rdy':
        if (Number.isSafeInteger(m.s)) this.#ready.set(p.u, m.s);
        return;
      case 'fin':
        return this.#finish(p.u, m, now);
      case 'dnf':
        if (r && m.n === r.n && m.t === r.try && E.recordDnf(s, p.u)) {
          this.notifyAll(`${p.name} retired`, 'bad');
          this.touch(true);
        }
        return;
      case 'act':
        if (m.a === 'role') {
          if (E.setRole(s, p.u, m.v === 'spectator' ? 'spectator' : 'racer')) {
            this.#syncBots();
            this.touch(true);
          }
          else if (m.v === 'racer') this.app.net.send(pid, { k: 'note', text: 'The grid is closed right now', tone: 'bad' });
        } else if (m.a === 'ready') {
          if (s.phase === 'warmup' && r?.racers.includes(p.u)) {
            p.ready = 1;
            this.touch();
          }
        } else if (m.a === 'vote') this.#ballot(p.u, m.v);
        else if (m.a === 'skip') this.voteSkip(p.u);
        else if (m.a === 'watch') this.#watching(p.u, m.v);
        else if (m.a === 'untrack' && typeof m.v === 'string') this.removeTrack(p.u, m.v);
        else if (m.a === 'code' && typeof m.v === 'string') this.#sendCode(pid, p, m.v);
        else if (m.a === 'edr') this.#editorLoaded(p.u, m.v);
        else if ((m.a === 'ban' || m.a === 'pick') && typeof m.v === 'string') {
          if (E.draftChoose(s, p.u, m.a, m.v)) this.touch();
        }
        return;
      case 'bump':
        return this.#bump(pid, m);
      case 'trk':
        return this.#uploadPart(p, m);
      case 'bs':
        return this.#snapPart(p, m);
      case 'bc':
        return this.buildCam(p.u, m.v, m.h);
    }
  }

  // ---- Watching a Build Off's builders ----
  // A builder's page sends its track while someone watches it build (and its camera); this page keeps the latest copy
  // of each, for anyone who starts watching, and passes both on to that builder's watchers.

  #snaps = new Map<number, string>();
  #cams = new Map<number, { v: number[]; h: number[] | null }>();
  #snapIn = new Map<number, { s: number; parts: (string | null)[]; got: number }>();

  // Who may watch the builders: anyone not building, a racer once the cup has their track, and the organizer.
  mayWatch(u: number) {
    const s = this.state,
      p = player(s, u);
    if (!p || p.bot || s.phase !== 'build') return false;
    return u === this.me || p.role !== 'racer' || !!p.out || !!s.custom?.some((t) => t.by === u);
  }

  #building(u: number) {
    const s = this.state,
      p = player(s, u);
    return s.phase === 'build' && !!s.build && !s.build.closing && !!p && !p.bot && (p.role === 'racer' || u === this.me);
  }

  #snapPart(p: Player, m: Extract<Msg, { k: 'bs' }>) {
    const valid = Number.isSafeInteger(m.s) && Number.isInteger(m.n) && m.n >= 1 && m.n <= UPLOAD_PARTS && Number.isInteger(m.i) && m.i >= 0 && m.i < m.n && typeof m.c === 'string' && m.c.length <= UPLOAD_CHUNK;
    if (!valid || !this.#building(p.u)) return;
    let got = this.#snapIn.get(p.u);
    if (!got || got.s !== m.s || got.parts.length !== m.n) {
      got = { s: m.s, parts: Array(m.n).fill(null), got: 0 };
      this.#snapIn.set(p.u, got);
    }
    if (got.parts[m.i] != null) return;
    got.parts[m.i] = m.c;
    if (++got.got < got.parts.length) return;
    this.#snapIn.delete(p.u);
    this.buildSnap(p.u, got.parts.join(''));
  }

  #watchersOf(u: number) {
    return this.state.players.filter((w) => w.watch === u && w.u !== u && this.mayWatch(w.u));
  }

  #sendSnap(w: Player, u: number, code: string) {
    if (w.u === this.me) return this.app.build.onSnap(u, code);
    if (w.pid == null) return;
    const n = Math.ceil(code.length / UPLOAD_CHUNK);
    const s = Date.now();
    for (let i = 0; i < n; i++) this.app.net.send(w.pid, { k: 'bs', u, s, i, n, c: code.slice(i * UPLOAD_CHUNK, (i + 1) * UPLOAD_CHUNK) });
  }

  #sendCam(w: Player, u: number, cam: { v: number[]; h: number[] | null }) {
    if (w.u === this.me) return this.app.build.onCam(u, cam.v, cam.h);
    if (w.pid != null) this.app.net.send(w.pid, { k: 'bc', u, v: cam.v, h: cam.h });
  }

  // A builder's track as it is now (from their page, or this page's own BuildDesk).
  buildSnap(u: number, code: string) {
    if (!this.#building(u) || typeof code !== 'string' || !code || code.length > UPLOAD_CHUNK * UPLOAD_PARTS || this.#snaps.get(u) === code) return;
    this.#snaps.set(u, code);
    for (const w of this.#watchersOf(u)) this.#sendSnap(w, u, code);
  }

  buildCam(u: number, v: unknown, h?: unknown) {
    const nums = (a: unknown, n: number): a is number[] => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
    if (!this.#building(u) || !nums(v, 6)) return;
    const cam = { v: v.map((x) => Math.round(x * 100) / 100), h: nums(h, 7) ? h.map(Math.round) : null };
    this.#cams.set(u, cam);
    for (const w of this.#watchersOf(u)) this.#sendCam(w, u, cam);
  }

  #clearSnaps() {
    if (!this.#snaps.size && !this.#cams.size && !this.#snapIn.size) return;
    this.#snaps.clear();
    this.#cams.clear();
    this.#snapIn.clear();
  }

  #finish(u: number, m: Extract<Msg, { k: 'fin' }>, now: number) {
    const s = this.state,
      r = s.round;
    if (!r || m.n !== r.n || m.t !== r.try) return;
    const result = E.recordFinish(s, u, m.f, now, Math.min(now, this.#outageFrom(now) ?? now));
    if (!result) return;
    const p = player(s, u)!;
    if (result === 'slower') return this.touch();
    const run = r.runs[u];
    const ta = s.rules.style === 'timeattack';
    if (!s.rules.collisions) {
      const wr = this.#wr.get(r.track.id);
      if (m.pb) run.pb = 1;
      if (wr != null && (m.af ?? m.f) < wr) {
        run.wr = 1;
        this.#wr.set(r.track.id, m.af ?? m.f);
        this.notifyAll(`${p.name} beat the world record on ${r.track.name}!`, 'good');
      }
    }
    const reject = (why: string) => {
      const prev = ta ? this.#taBest.get(u) : undefined;
      if (prev != null) r.runs[u] = { f: prev, a: run.a, chk: 1 };
      else run.chk = 2;
      this.notifyAll(`${p.name}'s run ${why}`, 'bad');
    };
    // The replay is checked at its own length (af). The claimed time may only add the time lost
    // before the car started (one-run rounds), and nothing in time attack.
    const af = Number.isSafeInteger(m.af) && m.af! > 0 ? m.af! : null;
    const consistent = af != null && (ta ? af === m.f : af <= m.f && m.f - af <= now - (r.startAt ?? now) + E.FINISH_SLACK_MS);
    if (u === this.me || s.rules.collisions || !this.app.game) {
      run.chk = 1;
      if (ta) this.#taBest.set(u, run.f);
      this.#keepRun(r.track.id, u, m.rec, af);
    } else if (!m.rec || !consistent) reject("couldn't be checked");
    else {
      this.#flagRepeat(u, r.track.id, m.rec);
      const key = `${r.n}.${r.try}.${u}`;
      this.#checks.set(key, (this.#checks.get(key) ?? 0) + 1);
      this.app.native
        .verifyRun(this.app.game, m.rec, af!, this.#planTrack?.ref.id === r.track.id ? this.#planTrack.data : undefined)
        .catch(() => null)
        .then((ok) => {
          this.#checks.set(key, Math.max(0, (this.#checks.get(key) ?? 1) - 1));
          const cur = this.state.round;
          if (cur !== r || `${cur.n}.${cur.try}.${u}` !== key || !['racing', 'checking'].includes(this.state.phase)) return;
          const mine = cur.runs[u];
          if (!mine || mine.f !== m.f) return this.touch();
          if (ok === false) reject("didn't pass the replay check");
          else {
            mine.chk = 1;
            if (ta) this.#taBest.set(u, mine.f);
            this.#keepRun(cur.track.id, u, m.rec, af);
          }
          this.touch(true);
        });
    }
    this.touch(true);
  }

  // Only the organizer is told; the run itself still counts if it replays correctly.
  #flagRepeat(u: number, trackId: string, rec: string) {
    let hash = 0;
    for (let i = 0; i < rec.length; i++) hash = (hash * 31 + rec.charCodeAt(i)) | 0;
    const key = `${u}:${trackId}`;
    const seen = this.#runHashes.get(key) ?? new Set<number>();
    if (seen.has(hash)) this.app.notify(`${player(this.state, u)?.name ?? 'A racer'} sent a run identical to one they drove before. Worth a look.`, 'bad');
    seen.add(hash);
    this.#runHashes.set(key, seen);
  }

  #bump(pid: number, m: Extract<Msg, { k: 'bump' }>) {
    const s = this.state;
    if (!s.rules.collisions || s.phase !== 'racing' || !Array.isArray(m.i) || m.i.length !== 3 || !m.i.every(Number.isFinite)) return;
    if (m.n !== s.round?.n || typeof m.to !== 'number') return;
    const impulse = m.i.map((v) => Math.max(-50, Math.min(50, v)));
    // A bot: its planner pushes it back from the frame it was hit on.
    const bot = player(s, -10 - m.to);
    if (m.to < 0 && bot?.bot) {
      if (Number.isFinite(m.f)) this.#bots?.bump(bot.u, m.f!, impulse);
      return;
    }
    if (m.to === this.app.selfPid) {
      if (this.app.game) this.app.native.bump(this.app.game, impulse, pid);
    } else this.app.net.send(m.to, { k: 'bump', n: m.n, from: pid, i: impulse });
  }

  #watchAt = new Map<number, number>();
  #watching(u: number, v: unknown) {
    const p = player(this.state, u);
    const now = Date.now();
    // At most one change a second per player; pages resend until their choice shows in the state.
    if (!p || now - (this.#watchAt.get(u) ?? 0) < 1000) return;
    let to = typeof v === 'number' && v !== u && player(this.state, v) ? v : undefined;
    const build = this.state.phase === 'build';
    if (build && to != null && !this.mayWatch(u)) to = undefined;
    if (p.watch === to) return;
    this.#watchAt.set(u, now);
    if (to == null) delete p.watch;
    else p.watch = to;
    if (!build) return this.#softTouch();
    // A builder starts sending once it sees a watcher; the watcher gets the latest copy at once.
    this.touch();
    if (to == null) return;
    const code = this.#snaps.get(to),
      cam = this.#cams.get(to);
    if (code) this.#sendSnap(p, to, code);
    if (cam) this.#sendCam(p, to, cam);
  }

  #ballot(u: number, v: number) {
    const vote = this.state.vote;
    if (!vote || this.state.phase !== 'vote' || !Number.isInteger(v) || v < 0 || v >= vote.opts.length) return;
    if (vote.kind === 'vote') {
      if (!player(this.state, u) || player(this.state, u)!.role !== 'racer') return;
    } else if (vote.picker !== u) return;
    vote.ballots[u] = v;
    this.touch();
  }

  // ---- Sending ----

  #sendTo(pid: number) {
    const peer = this.#peers.get(pid);
    if (!peer?.greeted) return;
    if (peer.hist < this.history.length) {
      if (this.app.net.send(pid, { k: 'hist', from: peer.hist, rows: this.history.slice(peer.hist) })) peer.hist = this.history.length;
    }
    if (!this.app.net.send(pid, { k: 'st', s: this.state })) return;
    const links = (peer.links ??= new Map());
    const now = Date.now();
    for (const p of this.state.players) {
      if (p.pid == null || p.lk == null) continue;
      if (links.get(p.pid)?.link !== p.lk) links.set(p.pid, { link: p.lk, at: now });
    }
    for (const pid of links.keys()) if (!this.state.players.some((p) => p.pid === pid && p.lk != null)) links.delete(pid);
  }

  // The round's bot chunks so far, for a page that just said hello (or missed some).
  #sendBots(pid: number, peer: Peer) {
    const n = this.state.round?.n;
    peer.botsStale = false;
    if (n == null || !this.#bots) return;
    for (const m of this.#bots.chunksFor(n))
      if (!this.app.net.send(pid, m)) {
        peer.botsStale = true;
        return;
      }
  }

  // New bot chunks ride the next flush to every page, like the state (never a frame of their own).
  #shipBots(now: number) {
    const out = this.#bots?.take(now, this.state.round?.n);
    if (!out) return;
    for (const [pid, peer] of this.#peers) {
      if (!peer.greeted) continue;
      if (peer.botsStale) {
        this.#sendBots(pid, peer);
        continue;
      }
      for (const m of out)
        if (!this.app.net.send(pid, m)) {
          peer.botsStale = true;
          break;
        }
    }
  }

  #broadcast(now: number) {
    // While cars race the organizer sends every 200 ms anyway, so a soft change costs nothing extra.
    const soft = this.#soft && ((site.__nswsMuxPace ?? 1000) <= 200 || now - this.#sentAt >= SOFT_MS);
    if ((!this.#dirty && !soft) || now - this.#sentAt < BROADCAST_MS) return;
    this.#dirty = false;
    this.#soft = false;
    this.#sentAt = now;
    this.state.seq++;
    for (const pid of this.#peers.keys()) this.#sendTo(pid);
    this.app.changed();
    if (this.#urgent) site.__nswsMuxFlush?.();
    this.#urgent = false;
  }

  notifyAll(text: string, tone: 'good' | 'bad' | 'info' = 'info') {
    for (const [pid, peer] of this.#peers) if (peer.greeted) this.app.net.send(pid, { k: 'note', text, tone });
    this.app.notify(text, tone);
  }

  // ---- Tracks ----

  pool(): PoolTrack[] {
    if (this.#pool.length && Date.now() - this.#poolAt < 30_000) return this.#pool;
    const r = this.state.rules;
    const list = r.customOnly ? [] : this.#library();
    if (r.customTracks) {
      const have = new Set(list.map((t) => t.id));
      for (const t of this.state.custom ?? []) {
        const code = this.#codes.get(t.id);
        if (!code || have.has(t.id)) continue;
        list.push({ id: t.id, name: t.name, author: t.author, cat: 'custom', ...(t.mode ? { mode: t.mode } : {}), load: async () => {
            if (isBE(code)) {
              const error = await ensureBE();
              if (error) throw new Error(error);
            }
            return this.#parse(code)!;
          }, thumb: '' });
      }
    }
    this.#pool = list;
    this.#poolAt = Date.now();
    return list;
  }

  #library() {
    const list: PoolTrack[] = [];
    // Saved custom tracks only join a cup for local testing (a pool marked custom by hand).
    const custom = (site.__nswsCupPool as { custom?: boolean } | undefined)?.custom === true;
    this.app.native.trackLibrary.forEachTrack((id, meta, category, _env, load, thumb) => {
      if (category === 'custom' && !custom) return;
      list.push({ id, name: meta?.name ?? 'Track', author: meta?.author, cat: (['official', 'community', 'custom'].includes(category) ? category : 'custom') as Category, load, thumb });
    });
    return list;
  }

  #parse(code: string) {
    try {
      return this.app.native.parse(code);
    } catch {
      return null;
    }
  }

  #tell(p: Player, text: string, tone: 'good' | 'bad' | 'info') {
    if (p.u === this.me) this.app.notify(text, tone);
    else if (p.pid != null) this.app.net.send(p.pid, { k: 'note', text, tone });
  }

  #uploadPart(p: Player, m: Extract<Msg, { k: 'trk' }>) {
    const valid =
      typeof m.id === 'string' && m.id.length <= 16 && Number.isInteger(m.n) && m.n >= 1 && m.n <= UPLOAD_PARTS && Number.isInteger(m.i) && m.i >= 0 && m.i < m.n && typeof m.c === 'string' && m.c.length <= UPLOAD_CHUNK;
    if (!valid || p.bot) return;
    const now = Date.now();
    for (const [key, up] of this.#parts) if (now - up.at > UPLOAD_STALE_MS) this.#parts.delete(key);
    const key = `${p.u}:${m.id}`;
    let up = this.#parts.get(key);
    if (!up) {
      const why = this.#cantAdd(p.u);
      if (why) return this.#tell(p, why, 'bad');
      // A page sends all of one track's parts before the next on an ordered channel, so an older upload
      // still open here lost a part (rate limit, reconnect) and can never finish.
      for (const k of this.#parts.keys())
        if (k.startsWith(`${p.u}:`)) {
          this.#parts.delete(k);
          this.#tell(p, "One of your tracks didn't arrive in full. Add it again", 'bad');
        }
      up = { at: now, parts: Array(m.n).fill(null), got: 0 };
      this.#parts.set(key, up);
    }
    if (up.parts.length !== m.n || up.parts[m.i] != null) return;
    up.parts[m.i] = m.c;
    up.got++;
    up.at = now;
    if (up.got < m.n) return;
    this.#parts.delete(key);
    const code = up.parts.join('');
    const add = () => {
      const error = this.addTrack(p.u, code, m.m);
      if (error) this.#tell(p, error, 'bad');
    };
    if (!isBE(code) || beReady()) return add();
    void ensureBE().then((error) => (error ? this.#tell(p, error, 'bad') : add()));
  }

  // Why player u can't add a track right now, or null.
  #cantAdd(u: number): string | null {
    const s = this.state,
      r = s.rules;
    if (!r.customTracks) return 'Custom tracks are off in this cup.';
    if (u === this.me) return null;
    if (r.build) return s.phase === 'build' ? null : 'In a Build Off, tracks are built during the build time.';
    if (r.customPick === 'organizer') return 'Only the organizer adds tracks in this cup.';
    return null;
  }

  // Adds a track from its import code; returns why it can't, or null.
  addTrack(u: number, code: string, mode?: TrackMode, quiet = false): string | null {
    const s = this.state,
      p = player(s, u);
    if (!p) return null;
    const why = this.#cantAdd(u);
    if (why) return why;
    // While building, a racer's new track replaces the one they sent before.
    const building = s.phase === 'build';
    const be = isBE(code);
    if (be && !beReady()) return BE_NOT_LOADED;
    const track = this.#parse(code);
    if (!track?.trackData) return "That isn't a PolyTrack track code.";
    if (!track.trackData.hasStartingPoint()) return "That track has no start, so it can't be raced.";
    const id = track.trackData.getId();
    let custom = (s.custom ??= []);
    const same = custom.find((t) => t.id === id);
    if (same) return building && same.by === u ? 'The cup already has this version of your track.' : `${same.name} is already in this cup.`;
    if (!s.rules.customOnly && this.#library().some((t) => t.id === id)) return "That track is already in this cup's maps.";
    const before = building ? custom.filter((t) => t.by === u) : [];
    for (const t of before) this.removeTrack(u, t.id);
    custom = s.custom;
    if (custom.length >= MAX_CUSTOM) return `This cup already has ${MAX_CUSTOM} uploaded tracks.`;
    if (!building && u !== this.me && custom.filter((t) => t.by === u).length >= s.rules.customLimit) return `You can add up to ${s.rules.customLimit} ${s.rules.customLimit === 1 ? 'track' : 'tracks'}.`;
    let name = (track.trackMetadata?.name ?? '').trim().slice(0, 40);
    if (building && (!name || /^unnamed track/i.test(name))) name = `${p.name.slice(0, 30)}'s track`;
    name ||= 'Untitled track';
    const author = (track.trackMetadata?.author ?? '').trim().slice(0, 30);
    // A listed track keeps its own physics: its id races on the real leaderboards.
    const m = (mode === 'rocket' || mode === 'royale') && !site.__nswsTracks?.isKnown?.(id) ? mode : null;
    custom.push({ id, name, ...(author ? { author } : {}), cat: 'custom', ...(m ? { mode: m } : {}), ...(be ? { be: true as const } : {}), by: u, bn: p.name.slice(0, 24) });
    this.#codes.set(id, code);
    this.#poolAt = 0;
    if (building) this.notifyAll(before.length ? `${p.name} sent a new version of their track` : `${p.name} sent their track`, 'good');
    else if (!quiet) this.notifyAll(`${p.name} added ${name} to the maps`, 'good');
    this.touch(true);
    return null;
  }

  // An uploaded track's code, for saving it to My Tracks.
  codeOf(id: string) {
    return this.#codes.get(id) ?? null;
  }

  // A refusal is an empty answer (n = 0), so the page stops waiting at once.
  #sendCode(pid: number, p: Player, id: string) {
    const now = Date.now();
    const no = (why: string) => (this.app.net.send(pid, { k: 'code', id: id.slice(0, 80), i: 0, n: 0, c: '' }, true), this.#tell(p, why, 'bad'));
    if (now - (this.#codeAsk.get(p.u) ?? 0) < CODE_ASK_MS) return no('One track at a time. Try again in a moment');
    this.#codeAsk.set(p.u, now);
    const code = this.#codes.get(id);
    const t = this.state.custom?.find((x) => x.id === id);
    if (!code || !t) return no("That track isn't in this cup any more");
    const n = Math.ceil(code.length / UPLOAD_CHUNK);
    for (let i = 0; i < n; i++)
      if (!this.app.net.send(pid, { k: 'code', id, i, n, c: code.slice(i * UPLOAD_CHUNK, (i + 1) * UPLOAD_CHUNK), ...(t.mode ? { m: t.mode } : {}) }, i === n - 1))
        return this.#tell(p, "The track didn't arrive. Try again", 'bad');
  }

  // The organizer removes any uploaded track, everyone else only their own.
  removeTrack(u: number, id: string) {
    const s = this.state;
    const t = s.custom?.find((x) => x.id === id);
    if (!t || (u !== this.me && t.by !== u)) return;
    s.custom = s.custom!.filter((x) => x !== t);
    this.#codes.delete(id);
    s.playlist = s.playlist.filter((x) => x.id !== id);
    if (s.draft) s.draft.opts = s.draft.opts.filter((x) => x.id !== id);
    if (this.#queued?.id === id) this.#queued = null;
    this.#poolAt = 0;
    this.touch(true);
  }

  #randomTracks(count: number) {
    const pool = this.pool();
    const fresh = pool.filter((t) => !this.#recent.includes(t.id));
    const pick = shuffle([...(fresh.length >= count ? fresh : pool)]).slice(0, count);
    return pick.map(({ id, name, author, cat, mode }) => ({ id, name, author, cat, ...(mode ? { mode } : {}) }));
  }

  queue(track: TrackRef | null) {
    this.#queued = track;
    this.touch();
  }
  get queued() {
    return this.#queued;
  }

  async #load(ref: TrackRef, epoch: number) {
    const entry = this.pool().find((t) => t.id === ref.id);
    if (!entry) throw new Error(`${ref.name} isn't in this cup's maps any more.`);
    // Every page registers the round's mode from the state before the track loads; this page and its bots now.
    if (entry.cat === 'custom') {
      ref = { ...ref, ...(entry.mode ? { mode: entry.mode } : {}) };
      if (!entry.mode) delete ref.mode;
      site.__nswsTracks?.registerModes?.([{ trackId: ref.id, mode: entry.mode ?? 'normal' }]);
    }
    const wr = this.#wr.has(ref.id) || ref.cat === 'custom' ? Promise.resolve() : this.app.native.worldRecord(ref.id, true).then((f) => void this.#wr.set(ref.id, f));
    if (this.#seatedBots().length) this.#manager().prefetch(ref.id, ref.cat === 'custom');
    const track = await entry.load();
    await Promise.race([wr, new Promise((r) => setTimeout(r, 3000))]);
    if (epoch !== this.#epoch) return;
    if (!track?.trackData?.hasStartingPoint()) throw new Error(`${ref.name} has no start, so it can't be raced.`);
    const s = this.state;
    E.newRound(s, ref, 1, null);
    E.setPhase(s, 'loading', Date.now());
    if (ref.cat === 'custom' && !s.played?.includes(ref.id)) s.played = [...(s.played ?? []), ref.id];
    this.#recent = [ref.id, ...this.#recent.filter((id) => id !== ref.id)].slice(0, RECENT_TRACKS);
    this.#loading = { ref, at: Date.now(), from: this.app.info?.sessionId, track, sessionAt: 0 };
    this.#retries = 0;
    this.#ready.clear();
    this.#taBest.clear();
    this.#planTrack = { ref, data: track.trackData };
    this.#planBots();
    // The state first, so racers register a custom round's mode before its session reaches them.
    this.touch(true);
    this.#startSession();
  }

  #startSession() {
    const l = this.#loading!;
    const bridge = site.__nswsCup!;
    // Uploaded tracks never send PBs to the leaderboards.
    const mode = this.state.rules.uploads && !this.state.rules.collisions && l.ref.cat !== 'custom' ? bridge.GameMode.Casual : bridge.GameMode.Competitive;
    l.at = Date.now();
    l.from = this.app.info?.sessionId;
    this.app.connection?.startNewSession?.(mode, l.track.trackMetadata, l.track.trackData);
  }

  #loadTrack(ref: TrackRef) {
    if (this.#pending) return;
    this.#pending = true;
    const epoch = this.#epoch;
    this.#load(ref, epoch)
      .catch((error) => {
        if (epoch !== this.#epoch) return;
        this.app.fail(error);
        // Another track instead, so an automatic cup keeps going; with none, the cup waits for the organizer.
        const other = this.#randomTracks(2).find((t) => t.id !== ref.id);
        if (other) setTimeout(() => epoch === this.#epoch && this.#loadTrack(other), 1500);
        else {
          const s = this.state;
          s.vote = null;
          s.hold = true;
          E.setPhase(s, 'results', Date.now(), Date.now());
          this.touch(true);
        }
      })
      .finally(() => (this.#pending = false));
  }

  #chooseTrack(now: number) {
    const s = this.state;
    if (s.playlist.length && !this.#queued) return this.#loadTrack(E.nextFromPlaylist(s)!);
    if (this.#queued) {
      const next = this.#queued;
      this.#queued = null;
      return this.#loadTrack(next);
    }
    const kind = s.rules.next;
    const last = this.history.findLast((h) => !h.void);
    const chooser = kind === 'winner' || kind === 'last' ? E.picker(s, last, kind) : kind === 'host' ? this.me : null;
    if (kind === 'random' || ((kind === 'winner' || kind === 'last') && chooser == null)) {
      const [ref] = this.#randomTracks(1);
      if (!ref) return this.app.fail(new Error('There are no tracks in this cup.'));
      return this.#loadTrack(ref);
    }
    const opts = this.#randomTracks(kind === 'vote' ? 3 : 4);
    if (!opts.length) return this.app.fail(new Error('There are no tracks in this cup.'));
    // The organizer gets three times as long, since they can browse every track.
    const ms = s.rules.voteSeconds * 1000 * (kind === 'host' ? 3 : 1);
    s.vote = { kind, opts, until: now + ms, ballots: {}, picker: chooser };
    // A bot picks at random on the spot.
    if (chooser != null && isBot(player(s, chooser))) s.vote.ballots[chooser] = Math.floor(Math.random() * opts.length);
    E.setPhase(s, 'vote', now, now + ms);
    this.touch(true);
  }

  // The organizer picks any track while choosing (it replaces the options).
  hostPick(ref: TrackRef) {
    const vote = this.state.vote;
    if (this.state.phase === 'vote' && vote?.kind === 'host') {
      vote.opts = [ref];
      vote.ballots = { [this.me]: 0 };
      vote.until = Date.now();
      this.touch(true);
    } else this.queue(ref);
  }

  // Fixed, or the world record times the multiplier (never under the minimum).
  #warmupMs(trackId: string) {
    const r = this.state.rules;
    const wr = this.#wr.get(trackId);
    if (r.warmupTiming === 'wr' && wr) return Math.max(r.warmupMin * 1000, Math.round(wr * r.warmupMult));
    return r.warmup * 1000;
  }

  #limitMs(trackId: string) {
    const r = this.state.rules;
    if (r.casual) return null;
    if (r.style === 'timeattack') return r.taSeconds * 1000;
    if (r.limit === 'off') return null;
    if (r.limit === 'fixed') return r.limitSeconds * 1000;
    const known = [this.#best.get(trackId), this.#wr.get(trackId)].filter((x): x is number => !!x);
    const best = known.length ? Math.min(...known) : undefined;
    return best ? Math.min(600_000, Math.max(60_000, Math.round(best * 3))) : r.limitSeconds * 1000;
  }

  // ---- The clock ----

  tick(now: number) {
    const s = this.state;
    this.#syncLobby(now);
    if (s.phase !== 'build') this.#clearSnaps();
    switch (s.phase) {
      case 'build':
        this.#tickBuild(now);
        break;
      case 'loading':
        this.#tickLoading(now);
        break;
      case 'draft':
        if (!this.#pending && (now >= (s.draft?.until ?? 0) || E.draftComplete(s))) {
          if (E.draftAdvance(s, now)) this.#chooseTrack(now);
          else this.#botDraft();
          this.touch(true);
        }
        break;
      case 'warmup': {
        const r = s.round!;
        const racers = r.racers.filter((u) => !player(s, u)?.away);
        const allReady = s.rules.readyEnds && racers.length > 0 && racers.every((u) => player(s, u)?.ready);
        if (now >= (r.warmupUntil ?? 0) || allReady) this.#go(now);
        break;
      }
      case 'countdown':
        this.#seatCasual();
        if (now >= (s.round?.startAt ?? Infinity)) {
          E.setPhase(s, 'racing', now);
          this.touch(true);
        }
        break;
      case 'racing':
        this.#seatCasual();
        this.#botResults(now);
        if (E.roundOver(s, now) && this.#outageFrom(now) == null) {
          if (this.#pendingChecks()) {
            E.setPhase(s, 'checking', now, now + CHECK_WAIT_MS);
            this.touch(true);
          } else this.#closeRound(now);
        }
        break;
      case 'checking':
        if (now >= (s.nextAt ?? 0) || !this.#pendingChecks()) this.#closeRound(now);
        break;
      case 'results':
        if (!s.hold && !this.#pending && now >= (s.nextAt ?? Infinity)) this.advance(now);
        break;
      case 'vote': {
        const vote = s.vote;
        if (!vote || this.#pending) break;
        const voters = vote.kind === 'vote' ? s.players.filter((p) => p.role === 'racer' && !p.out && !p.away && !p.bot).map((p) => p.u) : [vote.picker];
        const all = voters.length > 0 && voters.every((u) => u != null && u in vote.ballots);
        if (now >= vote.until || all) {
          this.#loadTrack(vote.opts[E.tally(vote.opts, vote.ballots)]);
        }
        break;
      }
    }
    this.#shipBots(now);
    this.#broadcast(now);
    this.#reportStatus(now);
  }

  #editorLoaded(u: number, at: unknown) {
    const s = this.state,
      b = s.build;
    if (s.phase !== 'build' || !b?.wait || at !== s.phaseAt) return;
    b.ld ??= [];
    if (b.ld.includes(u)) return;
    b.ld.push(u);
    this.touch();
  }

  // The build time starts now (everyone's editor loaded, the wait ran out, or the organizer said so).
  buildStart() {
    const s = this.state,
      b = s.build;
    if (s.phase !== 'build' || !b?.wait) return;
    const now = Date.now();
    const ms = b.ms ?? s.rules.build * 60_000;
    s.build = { until: now + ms };
    s.nextAt = s.build.until;
    const min = Math.round(ms / 60_000);
    this.notifyAll(`Build time! You have ${min} minute${min === 1 ? '' : 's'}.`, 'good');
    this.touch(true);
  }

  // Time up (or everyone sent a track): a short grace for the last uploads, then the cup races what came in.
  #tickBuild(now: number) {
    const s = this.state,
      b = s.build;
    if (!b || this.#pending) return;
    if (b.wait) {
      const ld = new Set(b.ld ?? []);
      const need = E.buildWaiters(s);
      if (need.every((p) => ld.has(p.u)) || now - s.phaseAt >= BUILD_LOAD_WAIT_MS) this.buildStart();
      return;
    }
    const builders = E.humanRacers(s).filter((p) => !p.away);
    const all = builders.length > 0 && builders.every((p) => (s.custom ?? []).some((t) => t.by === p.u));
    if (!b.closing) {
      if (now < b.until && !all) return;
      b.closing = 1;
      b.until = now + BUILD_GRACE_MS;
      s.nextAt = b.until;
      this.notifyAll(all ? 'Everyone sent a track!' : "Time's up! Sending your tracks…", 'info');
      this.touch(true);
      return;
    }
    const uploading = [...this.#parts.values()].some((up) => now - up.at < 5000);
    if (now >= b.until && (!uploading || now >= b.until + BUILD_UPLOAD_WAIT_MS)) this.#finishBuild(now);
  }

  #finishBuild(now: number) {
    const s = this.state;
    delete s.build;
    const n = s.custom?.length ?? 0;
    if (!n) {
      E.setPhase(s, 'lobby', now);
      this.notifyAll('Nobody sent a track in time, so the cup is back in the lobby.', 'bad');
      this.touch(true);
      return;
    }
    s.built = 1;
    this.notifyAll(n === 1 ? 'One track was built. Racing it now!' : `${n} tracks built. Racing them all!`, 'good');
    this.#playBuilt(now);
  }

  // The built tracks in a random order, each played rounds-per-track times; a rounds cup lasts exactly that long.
  #playBuilt(now: number) {
    const s = this.state;
    const built = shuffle((s.custom ?? []).map(({ id, name, author, cat, mode }): TrackRef => ({ id, name, ...(author ? { author } : {}), cat, ...(mode ? { mode } : {}) })));
    s.playlist = built;
    s.playIndex = 0;
    if (s.rules.mode === 'rounds') s.rules = cleanRules({ ...s.rules, rounds: Math.min(50, built.length * s.rules.perTrack) });
    if (s.rules.draft && built.length >= 2) {
      E.startDraft(s, built, now);
      this.#botDraft();
      this.touch(true);
      return;
    }
    this.#chooseTrack(now);
  }

  #tickLoading(now: number) {
    const s = this.state,
      r = s.round!,
      l = this.#loading;
    const info = this.app.info;
    if (l && r.session == null) {
      const id = info?.trackData?.getId?.();
      // The new session normally carries the track's id; after a while any new session will do.
      const fresh = !!info && !info.disposed && info.sessionId !== l.from;
      if (fresh && (id === l.ref.id || now - l.at > 3000)) {
        r.session = info.sessionId ?? null;
        l.sessionAt = now;
        this.touch(true);
      } else if (now - l.at > SESSION_RETRY_MS && !document.hidden && this.#retries < 3) {
        this.#retries++;
        this.#startSession();
      }
      return;
    }
    const waiting = r.racers.filter((u) => u !== this.me && !player(s, u)?.away && !player(s, u)?.bot && this.#ready.get(u) !== r.session);
    if (waiting.length && now - (l?.sessionAt ?? 0) < LOAD_WAIT_MS) return;
    // Until the bots' planners say how fast they go, GO can't be timed for them (a few seconds at most).
    const mgr = this.#bots;
    if (mgr && !mgr.broken && this.#roundBots(true).length && mgr.readyIn() === Infinity && now - (l?.sessionAt ?? 0) < BOT_WAIT_MS) return;
    this.#loading = null;
    const fresh = !this.#visited.has(r.track.id);
    this.#visited.add(r.track.id);
    const warm = s.rules.style !== 'timeattack' && r.k === 1 && (s.rules.warmupMode === 'every' || (s.rules.warmupMode === 'first' && fresh));
    if (warm) {
      r.warmupUntil = now + this.#warmupMs(r.track.id);
      E.setPhase(s, 'warmup', now, r.warmupUntil);
      this.#botsReady();
      this.touch(true);
    } else this.#go(now);
  }

  // A casual track has no end, so nobody waits for the next one: newcomers, racers who come back and
  // spectators who switch to Race get on track at once.
  #seatCasual() {
    const s = this.state,
      r = s.round;
    if (!s.rules.casual || !r) return;
    let changed = false;
    for (const p of E.humanRacers(s)) {
      if (p.away) continue;
      if (!r.racers.includes(p.u)) {
        r.racers.push(p.u);
        changed = true;
      }
      if (r.dnf.includes(p.u)) {
        r.dnf = r.dnf.filter((u) => u !== p.u);
        changed = true;
      }
    }
    if (changed) this.touch(true);
  }

  // Casual: the track ends now, with everyone's best time in the results, and a new one comes next.
  #casualNext(note: string) {
    const s = this.state,
      r = s.round;
    if (!r) return;
    r.skip = [];
    r.k = s.rules.perTrack;
    if (s.phase === 'racing' || s.phase === 'countdown') this.endRoundNow();
    else if (s.phase === 'results') this.advance();
    else if (['warmup', 'checking'].includes(s.phase)) this.voidRound(true, '');
    if (note) this.notifyAll(note, 'info');
    this.touch(true);
  }

  #go(now: number) {
    const s = this.state;
    E.scheduleStart(s, now, this.#limitMs(s.round!.track.id));
    this.#taBest.clear();
    this.#botsGo(now);
    this.touch(true);
  }

  #closeRound(now: number) {
    const s = this.state;
    const live = this.app.live;
    const leaderBefore = standings(s, this.history)[0]?.u;
    const finalistsBefore = new Set(s.players.filter((p) => p.fin).map((p) => p.u));
    const result = E.closeRound(s, (u) => {
      const pid = player(s, u)?.pid;
      return pid == null ? -1 : live.score(pid);
    });
    this.history.push(result);
    // The auto time limit goes by people: a bot's time says nothing about how long they need.
    const best = result.rows.find((row) => row[1] != null && !isBot(player(s, row[0])))?.[1];
    if (best != null) {
      const id = s.round!.track.id;
      this.#best.set(id, Math.min(best, this.#best.get(id) ?? Infinity));
    }
    const winner = player(s, result.rows.find((row) => row[2] === 1)?.[0]);
    E.setPhase(s, 'results', now, now + s.rules.breakSeconds * 1000);
    if (s.winner != null) s.nextAt = now + Math.max(5000, s.rules.breakSeconds * 1000);
    if (winner && !s.rules.casual) this.app.native.sound('record');
    if (!s.rules.casual) this.#announce(result, leaderBefore, finalistsBefore);
    this.#matchField(result);
    this.#rollSecret();
    this.#prePlan();
    this.touch(true);
  }

  // What the round changed, for everyone: photo finishes, lead changes, finalists, match points.
  #matchPoint = new Set<number>();
  #announce(result: RoundResult, leaderBefore: number | undefined, finalistsBefore: Set<number>) {
    const s = this.state;
    const timed = result.rows.filter((row) => row[1] != null);
    if (timed.length >= 2 && timed[0][1] !== timed[1][1] && timed[1][1]! - timed[0][1]! <= 50) {
      const a = player(s, timed[0][0]),
        b = player(s, timed[1][0]);
      if (a && b) this.notifyAll(`Photo finish! ${a.name} beat ${b.name} by ${timed[1][1]! - timed[0][1]!} ms`, 'good');
    }
    if (s.winner != null) return;
    const lead = standings(s, this.history)[0];
    if (lead && leaderBefore != null && lead.u !== leaderBefore && s.rules.mode !== 'knockout') this.notifyAll(`${lead.name} takes the lead`, 'info');
    for (const p of s.players) if (p.fin && !finalistsBefore.has(p.u)) this.notifyAll(`${p.name} is a finalist! A round win takes the cup`, 'good');
    if (s.rules.mode === 'points' && !s.rules.finalist)
      for (const p of s.players)
        if (p.role === 'racer' && !this.#matchPoint.has(p.u) && p.pts + s.rules.points[0] >= s.rules.target) {
          this.#matchPoint.add(p.u);
          this.notifyAll(`Match point for ${p.name}`, 'info');
        }
    if (s.rules.mode === 'rounds' && s.rounds === s.rules.rounds - 1) this.notifyAll('Final round next!', 'info');
  }

  // Moves on from results: the podium, the same track again, or the next track.
  advance(now = Date.now()) {
    const s = this.state;
    if (this.#pending) return;
    if (s.winner != null) {
      E.setPhase(s, 'podium', now);
      s.round = null;
      this.#bots?.drop();
      this.touch(true);
      return;
    }
    // Nobody human racing: bots race on only while someone watches (the organizer's page in front, or
    // another person in the cup); unwatched they would go on for hours.
    const watched = !document.hidden || s.players.some((p) => !p.bot && !p.away && p.pid != null && p.u !== this.me);
    if (E.humanRacers(s).filter((p) => !p.away).length === 0 && (!watched || !E.racers(s).some((p) => p.bot))) {
      s.hold = true;
      this.touch();
      return;
    }
    if (E.needsNewTrack(s) || this.#queued) return this.#chooseTrack(now);
    const r = s.round!;
    E.newRound(s, r.track, r.k + 1, r.session);
    this.#go(now);
  }

  // While this page is cut off from the proxy (a Worker deploy restarts every room), and for a
  // while after, racers' finishes are still coming: the round doesn't end, and a late finish is
  // judged from when the outage began.
  #outageFrom(now: number) {
    const o = site.__nswsMuxOutage;
    return o && (!o.until || now - o.until < OUTAGE_GRACE_MS) ? o.from : null;
  }

  #reportStatus(now: number) {
    const s = this.state;
    if (now - this.#statusAt < STATUS_MS) return;
    // The cup list shows where the tracks come from (the proxy keeps only the format text).
    const r = s.rules;
    const tag = r.build ? (s.format === 'build' ? '' : '+build') : r.customOnly ? '+custom' : r.customTracks ? '+mix' : '';
    const phase = s.phase === 'lobby' || s.phase === 'draft' || s.phase === 'build' ? 'setup' : s.phase === 'podium' ? 'done' : ['results', 'vote'].includes(s.phase) ? 'break' : 'racing';
    const status = {
      phase,
      round: s.round?.n ?? s.rounds,
      racers: E.humanRacers(s).length,
      canRace: E.canRace(s),
      format: s.format.slice(0, 24 - tag.length) + tag,
    };
    const key = JSON.stringify(status);
    // A reclaimed code is a new matchmaking socket, which starts with no status.
    const invite = this.app.connection?.getInvite?.() ?? null;
    if (key === this.#statusKey && invite === this.#statusInvite) return;
    this.#statusKey = key;
    this.#statusAt = now;
    this.#statusInvite = invite;
    this.app.connection?.reportCupStatus?.(status);
  }

  // ---- Organizer commands ----

  start() {
    const s = this.state;
    if (s.phase !== 'lobby') return;
    if (E.humanRacers(s).filter((p) => !p.away).length < 1) throw new Error('Nobody is on the grid yet.');
    const now = Date.now();
    if (s.rules.build) {
      this.#syncBots();
      // Race again on the same tracks skips the building.
      if (s.built && s.custom?.length) return this.#playBuilt(now);
      s.custom = [];
      s.played = [];
      this.#codes.clear();
      this.#poolAt = 0;
      // The clock starts once everyone's editor has loaded (buildStart).
      const ms = s.rules.build * 60_000;
      s.build = { until: now + ms, wait: 1, ms, ld: [] };
      E.setPhase(s, 'build', now, s.build.until);
      this.notifyAll(`Build Off! The ${s.rules.build} minute${s.rules.build === 1 ? '' : 's'} start once everyone's editor has loaded.`, 'good');
      this.touch(true);
      return;
    }
    if (s.rules.customOnly && !this.pool().length) throw new Error('Add at least one track first.');
    this.#syncBots();
    if (s.rules.draft) {
      const n = Math.min(24, Math.max(8, E.racers(s).length * (s.rules.bans + s.rules.picks) + 3));
      const opts = this.#randomTracks(n);
      if (opts.length < 2) throw new Error('A pick and ban needs at least two tracks in the cup.');
      E.startDraft(s, opts, Date.now());
      this.#botDraft();
      this.touch(true);
      return;
    }
    this.#chooseTrack(Date.now());
  }

  configure(format: string, rules: Rules) {
    const s = this.state;
    if (s.phase !== 'lobby') throw new Error('The format is locked once the cup starts.');
    s.format = format.slice(0, 40);
    s.rules = cleanRules(rules);
    if (!s.rules.build) delete s.built;
    this.#poolAt = 0;
    for (const p of s.players) if (p.role === 'racer' && !p.bot && !E.canRace(s, p.u)) p.role = 'spectator';
    this.#syncBots();
    this.touch(true);
  }

  // Changes that are safe mid-cup.
  adjust(change: Partial<Pick<Rules, 'breakSeconds' | 'freecam' | 'lateJoin' | 'finishWindow' | 'next' | 'readyEnds' | 'target' | 'bots' | 'botSkill' | 'customTracks' | 'customOnly' | 'customPick' | 'customLimit' | 'mode' | 'finalist' | 'rounds' | 'knockout'>>) {
    const s = this.state;
    const was = s.rules.mode;
    const next = { ...change };
    const mid = s.phase !== 'lobby';
    // The points cap can still move during a cup, but never onto a total someone already has.
    if (mid && (next.target != null || (next.mode === 'points' && was !== 'points'))) next.target = Math.max(next.target ?? s.rules.target, E.leaderPoints(s) + 1);
    // Rounds already played stay played: the round still to finish can be the last.
    if (mid && next.rounds != null) next.rounds = Math.max(next.rounds, s.rounds + 1);
    if (mid && next.mode === 'rounds' && was !== 'rounds') next.rounds = Math.max(next.rounds ?? s.rules.rounds, s.rounds + 1);
    s.rules = cleanRules({ ...s.rules, ...next });
    // Out of knockout, nobody is knocked out: they race again.
    if (was === 'knockout' && s.rules.mode !== 'knockout') for (const p of s.players) delete p.out;
    if (!s.rules.finalist || s.rules.mode !== 'points') for (const p of s.players) delete p.fin;
    this.#poolAt = 0;
    this.#syncBots();
    this.touch(true);
  }

  rename(name: string) {
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    this.state.name = clean;
    this.touch();
  }

  setRole(u: number, role: 'racer' | 'spectator') {
    if (isBot(player(this.state, u))) {
      if (role === 'spectator') this.removeBot(u);
      return;
    }
    if (!E.setRole(this.state, u, role)) throw new Error(role === 'racer' ? 'The grid is closed or full.' : 'Nothing to change.');
    this.#syncBots();
    this.touch(true);
  }

  kick(u: number) {
    const s = this.state,
      p = player(s, u);
    if (!p || u === this.me) return;
    if (p.bot) return this.removeBot(u);
    for (const [key, id] of this.#keys) if (id === u) this.#banned.add(key);
    if (p.pid != null) {
      this.app.net.send(p.pid, { k: 'bye', why: 'The organizer removed you from this cup.' }, true);
      const pid = p.pid;
      setTimeout(() => this.app.connection?.kickPlayer?.(pid), 600);
    }
    if (s.round) {
      s.round.racers = s.round.racers.filter((x) => x !== u);
      delete s.round.runs[u];
    }
    s.players = s.players.filter((x) => x !== p);
    this.notifyAll(`${p.name} was removed`, 'bad');
    this.#syncBots();
    this.touch(true);
  }

  restartRound() {
    const s = this.state;
    if (!s.round || !['countdown', 'racing', 'warmup'].includes(s.phase)) return;
    this.#go(Date.now());
    this.notifyAll('The organizer restarted the round', 'info');
  }

  endRoundNow() {
    const s = this.state;
    if (s.phase !== 'racing' && s.phase !== 'countdown') return;
    const r = s.round!;
    r.endAt = Math.min(r.endAt ?? Infinity, Date.now());
    if (s.phase === 'countdown') E.setPhase(s, 'racing', Date.now());
    this.touch(true);
  }

  voidRound(skip = false, note = 'The organizer voided the round') {
    const s = this.state,
      r = s.round;
    if (!r || !['countdown', 'racing', 'checking', 'warmup'].includes(s.phase)) return;
    this.history.push({ n: r.n, track: r.track.name, ta: 0, rows: [], void: 1 });
    r.k = skip ? s.rules.perTrack : Math.max(0, r.k - 1);
    E.setPhase(s, 'results', Date.now(), Date.now() + 4000);
    r.runs = {};
    r.dnf = [];
    if (note) this.notifyAll(note, 'bad');
    this.touch(true);
  }

  extend(seconds: number) {
    const r = this.state.round;
    if (!r || this.state.phase !== 'racing') return;
    if (r.endAt != null) r.endAt += seconds * 1000;
    if (r.closeAt != null) r.closeAt += seconds * 1000;
    this.notifyAll(`+${seconds} s added to the round`, 'info');
    this.touch(true);
  }

  skipTrack(note = 'The organizer skipped this track') {
    const s = this.state;
    if (s.rules.casual) return this.#casualNext(note && 'New track!');
    if (['countdown', 'racing', 'warmup', 'checking'].includes(s.phase)) this.voidRound(true, note);
    else if (s.phase === 'results') {
      if (s.round) s.round.k = s.rules.perTrack;
      this.advance();
    }
  }

  // A racer toggles their vote to skip the track. Over half of the racers still here skips it: at
  // once if nobody has finished yet, otherwise after this round.
  voteSkip(u: number) {
    const s = this.state,
      r = s.round;
    if (!s.rules.skipVotes || !r || !r.racers.includes(u) || !['warmup', 'countdown', 'racing'].includes(s.phase)) return;
    r.skip = r.skip.includes(u) ? r.skip.filter((x) => x !== u) : [...r.skip, u];
    const here = r.racers.filter((x) => !player(s, x)?.away && !player(s, x)?.bot);
    if (r.skip.filter((x) => here.includes(x)).length * 2 > here.length) {
      if (s.rules.casual) return this.#casualNext('Vote passed: new track!');
      r.skip = [];
      if (Object.keys(r.runs).length) {
        r.k = s.rules.perTrack;
        this.notifyAll('Vote passed: a new track after this round', 'info');
      } else {
        this.notifyAll('Vote passed: skipping this track', 'info');
        this.skipTrack('');
        return;
      }
    }
    this.touch(true);
  }

  // Ends the build time now (the grace for the last uploads still runs), or gives everyone more of it.
  buildNow() {
    const b = this.state.build;
    if (this.state.phase !== 'build' || !b || b.closing || b.wait) return;
    b.until = Date.now();
    this.touch(true);
  }

  buildMore(seconds: number) {
    const s = this.state,
      b = s.build;
    if (s.phase !== 'build' || !b || b.closing) return;
    if (b.wait) {
      b.ms = (b.ms ?? s.rules.build * 60_000) + seconds * 1000;
      b.until += seconds * 1000;
      this.touch(true);
      return;
    }
    b.until += seconds * 1000;
    s.nextAt = b.until;
    this.notifyAll(`+${Math.round(seconds / 60)} minute${seconds === 60 ? '' : 's'} of build time`, 'info');
    this.touch(true);
  }

  // Ends the current pick and ban step early.
  draftNow() {
    if (this.state.phase === 'draft' && this.state.draft) {
      this.state.draft.until = Date.now();
      this.touch(true);
    }
  }

  setHold(hold: boolean) {
    this.state.hold = hold;
    if (!hold && this.state.phase === 'results' && (this.state.nextAt ?? 0) < Date.now()) this.state.nextAt = Date.now() + 3000;
    this.touch();
  }

  shout(text: string) {
    const clean = text.trim().slice(0, 140);
    this.state.shout = clean ? { text: clean, at: Date.now() } : null;
    this.touch(true);
  }

  endCup() {
    const s = this.state;
    s.draft = null;
    delete s.build;
    this.#epoch++;
    this.#loading = null;
    if (s.winner == null && !s.rules.casual) s.winner = standings(s, this.history)[0]?.u ?? null;
    E.setPhase(s, 'podium', Date.now());
    s.round = null;
    s.vote = null;
    this.#bots?.drop();
    this.touch(true);
  }

  raceAgain(newTracks: boolean) {
    const s = this.state;
    E.resetScores(s);
    this.#secret.clear();
    this.#epoch++;
    this.#loading = null;
    // App.history is this same array.
    this.history.length = 0;
    this.#visited.clear();
    this.#matchPoint.clear();
    for (const peer of this.#peers.values()) peer.hist = 0;
    if (newTracks) this.#recent = [];
    s.id = randomId();
    delete s.build;
    s.played = [];
    // A Build Off on new tracks builds them again.
    if (newTracks && s.rules.build) {
      s.custom = [];
      this.#codes.clear();
      delete s.built;
    }
    E.setPhase(s, 'lobby', Date.now());
    this.#bots?.drop();
    this.#botTier = '';
    this.#syncBots();
    this.touch(true);
  }

  // A one-off snapshot for a page that asks again (after a resume).
  resend(pid: number) {
    const peer = this.#peers.get(pid);
    if (peer) {
      peer.hist = 0;
      this.#sendTo(pid);
      this.#sendBots(pid, peer);
    }
  }
}

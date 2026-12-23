import type { Rules } from './rules.ts';

export type Phase =
  | 'lobby'
  | 'build'
  | 'draft'
  | 'loading'
  | 'warmup'
  | 'countdown'
  | 'racing'
  | 'checking'
  | 'results'
  | 'vote'
  | 'podium';

export type Category = 'official' | 'community' | 'custom';
// Physics of a custom track; missing means normal.
export type TrackMode = 'normal' | 'rocket' | 'royale';

export interface TrackRef {
  id: string;
  name: string;
  author?: string;
  cat: Category;
  mode?: TrackMode;
}

// A track someone in the cup added by its import code. Only the organizer's page has the code.
export interface CustomTrack extends TrackRef {
  by: number;
  // Uses Better Editor blocks, which every page loads before the round.
  be?: true;
  // The uploader's name, kept for when they leave.
  bn?: string;
}

export interface Player {
  u: number;
  pid: number | null;
  name: string;
  cc: string | null;
  role: 'racer' | 'spectator';
  pts: number;
  wins: number;
  // Finishes per place (1st..8th), for countback on equal points.
  places: number[];
  out?: number;
  fin?: 1;
  // Round trip to the organizer in ms, measured by the player's page.
  ping?: number;
  // The racer this player's camera follows (in a Build Off's build time: the builder they watch).
  watch?: number;
  away?: 1;
  ready?: 1;
  best?: number;
  // When the organizer's own car started, on the cup clock: other pages draw it where it is now.
  clk?: number;
  // The player's link to the organizer in the relay, so pages know whose car a direct copy is.
  lk?: number;
  // A computer racer, driven by the organizer's page.
  bot?: BotInfo;
}

export interface BotInfo {
  // Skill 0..100.
  s: number;
  // Car style string (CarStyle.serialize()): the default car in the bot's own colours and pattern.
  cs: string;
}

export const isBot = (p: Player | undefined) => !!p?.bot;
// Bots' cars use negative ids, clear of real players and of the -1 "no car" sentinel.
export const botPid = (u: number) => -(10 + u);

export interface Run {
  f: number;
  a?: number;
  chk?: 0 | 1 | 2;
  // Beat the racer's own best on this track / the track's world record.
  pb?: 1;
  wr?: 1;
}

export interface Round {
  n: number;
  k: number;
  try: number;
  session: number | null;
  track: TrackRef;
  racers: number[];
  startAt: number | null;
  endAt: number | null;
  closeAt: number | null;
  warmupUntil: number | null;
  runs: Record<number, Run>;
  dnf: number[];
  // Racers voting to skip this track.
  skip: number[];
  // The track was skipped: a new one comes next, even if rounds per track goes up meanwhile.
  over?: boolean;
}

// [uid, frames or null for no finish, place or null, points earned, knocked out, badges (1 PB, 2 WR)]
export type ResultRow = [number, number | null, number | null, number, 0 | 1, number?];
export interface RoundResult {
  n: number;
  track: string;
  ta: 0 | 1;
  rows: ResultRow[];
  void?: 1;
}

export interface Draft {
  stage: 'ban' | 'pick';
  until: number;
  opts: TrackRef[];
  bans: Record<number, string[]>;
  picks: Record<number, string[]>;
}

export interface Vote {
  kind: 'vote' | 'winner' | 'last' | 'host';
  opts: TrackRef[];
  until: number;
  ballots: Record<number, number>;
  picker: number | null;
}

export interface CupState {
  v: 1;
  id: string;
  name: string;
  seq: number;
  format: string;
  rules: Rules;
  phase: Phase;
  phaseAt: number;
  nextAt: number | null;
  hold: boolean;
  host: number;
  players: Player[];
  round: Round | null;
  vote: Vote | null;
  draft: Draft | null;
  // Drafted tracks, played in order and then again from the top.
  playlist: TrackRef[];
  playIndex: number;
  // Missing in the state of an organizer page from before uploads.
  custom?: CustomTrack[];
  // The build phase: when building ends (organizer's clock); closing = time is up, the last tracks are coming in.
  // wait: the clock hasn't started; it starts once everyone building has the editor loaded (ld: who has), or when the
  // organizer starts it. ms: the build time it will start with.
  build?: { until: number; closing?: 1; wait?: 1; ms?: number; ld?: number[] };
  // A Build Off's tracks are built: starting again races them instead of building new ones.
  built?: 1;
  // Uploaded tracks raced so far, for saving them to My Tracks.
  played?: string[];
  winner: number | null;
  shout: { text: string; at: number } | null;
  rounds: number;
}

export const LIVE_PHASES: Phase[] = ['warmup', 'countdown', 'racing'];

export function player(s: CupState, u: number | null | undefined) {
  return u == null ? undefined : s.players.find((p) => p.u === u);
}
export function byPid(s: CupState, pid: number | null | undefined) {
  return pid == null ? undefined : s.players.find((p) => p.pid === pid);
}

export function roundDone(s: CupState, u: number) {
  const r = s.round;
  if (!r || !r.racers.includes(u)) return true;
  if (r.dnf.includes(u)) return true;
  return s.rules.style !== 'timeattack' && u in r.runs;
}

// Equal points are split by countback: more wins, then more 2nds, and so on, then the better
// place in the latest round. Knocked-out racers rank below everyone still in, later exits higher.
export function standings(s: CupState, history: RoundResult[] = []): Player[] {
  const last = new Map<number, number>();
  const latest = history.findLast((h) => !h.void);
  for (const row of latest?.rows ?? []) if (row[2] != null) last.set(row[0], row[2]);
  const ranked = s.players.filter((p) => p.role === 'racer' || p.pts > 0 || p.out || p.wins);
  return ranked.sort((a, b) => {
    if (s.winner != null) {
      if (a.u === s.winner) return -1;
      if (b.u === s.winner) return 1;
    }
    if (s.rules.mode === 'knockout') {
      const ao = a.out ?? Infinity,
        bo = b.out ?? Infinity;
      if (ao !== bo) return bo - ao;
    }
    if (s.rules.finalist && !!a.fin !== !!b.fin) return a.fin ? -1 : 1;
    if (b.pts !== a.pts) return b.pts - a.pts;
    for (let i = 0; i < 8; i++) if ((b.places[i] ?? 0) !== (a.places[i] ?? 0)) return (b.places[i] ?? 0) - (a.places[i] ?? 0);
    return (last.get(a.u) ?? 99) - (last.get(b.u) ?? 99);
  });
}

// Live order of a round: finishers by time, then everyone else.
export function roundOrder(s: CupState) {
  const r = s.round;
  if (!r) return [];
  const finished = r.racers
    .filter((u) => r.runs[u] && r.runs[u].chk !== 2)
    .sort((a, b) => r.runs[a].f - r.runs[b].f);
  return finished;
}

export function placeOf(r: Round, u: number) {
  const mine = r.runs[u];
  if (!mine || mine.chk === 2) return null;
  let place = 1;
  for (const v of r.racers) {
    const other = r.runs[v];
    if (v !== u && other && other.chk !== 2 && other.f < mine.f) place++;
  }
  return place;
}

// Reached the points cap under the finalist rule: a round win now takes the cup.
export function isFinalist(s: CupState, p: Player | undefined) {
  return !!p?.fin && s.rules.mode === 'points' && s.rules.finalist;
}

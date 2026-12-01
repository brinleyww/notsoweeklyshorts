import type { CupState, RoundResult, TrackMode } from './state.ts';

export const VERSION = 1;

// An uploaded track's code goes in parts that fit the cup channel's 120k message limit (net.ts).
export const UPLOAD_CHUNK = 100_000;
export const UPLOAD_PARTS = 15;

export type Action =
  | { a: 'role'; v: 'racer' | 'spectator' }
  | { a: 'ready' }
  | { a: 'vote'; v: number }
  | { a: 'ban' | 'pick'; v: string }
  | { a: 'skip' }
  | { a: 'watch'; v: number | null }
  | { a: 'untrack'; v: string }
  | { a: 'code'; v: string }
  // A Build Off: this page's editor has loaded (v: the build phase's phaseAt).
  | { a: 'edr'; v: number };

export type Msg =
  // Racer or spectator page to the organizer.
  | { k: 'hi'; v: number; key: string; role: 'racer' | 'spectator' }
  | { k: 't0'; a: number; rtt?: number }
  | { k: 'rdy'; s: number }
  | { k: 'fin'; n: number; t: number; f: number; rec?: string; af?: number; pb?: 1 }
  | { k: 'dnf'; n: number; t: number }
  | ({ k: 'act' } & Action)
  | { k: 'bump'; n: number; to?: number; from?: number; i: number[]; f?: number }
  // A track's import code in parts: upload id, part index, part count, text, and the track's mode.
  | { k: 'trk'; id: string; i: number; n: number; c: string; m?: TrackMode }
  // A Build Off builder's track as it is now (for whoever watches them build), in parts like 'trk': copy number s.
  // From the organizer it carries the builder (u).
  | { k: 'bs'; u?: number; s: number; i: number; n: number; c: string }
  // That builder's editor camera (position x, y, z and look-at x, y, z) and the part in their hand ([id, x, y, z,
  // rotation, axis, colour], null for none).
  | { k: 'bc'; u?: number; v: number[]; h?: number[] | null }
  // Organizer to everyone.
  | { k: 'st'; s: CupState }
  | { k: 'hist'; from: number; rows: RoundResult[] }
  | { k: 't1'; a: number; h: number }
  | { k: 'you'; u: number }
  | { k: 'note'; text: string; tone?: 'good' | 'bad' | 'info' }
  | { k: 'bye'; why: string }
  // An uploaded track's import code for a page that asked for it ('code' action), in parts like 'trk'.
  | { k: 'code'; id: string; i: number; n: number; c: string; m?: TrackMode }
  // Bot keyframe chunks for round n, plan generation g: [bot u, seq from 0, base64url deflated chunk].
  | { k: 'bots'; n: number; g: number; c: [number, number, string][] };

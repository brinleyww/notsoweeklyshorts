// What the graphics card's half of a bruteforce works on.
import type { Changes } from '../core/changes.ts';
import type { Plan } from '../core/goals.ts';

export interface SearchJob {
  // The whole run up to `check`, one byte per ms; only [from, to) changes.
  keys: Uint8Array;
  from: number;
  to: number;
  check: number;
  plan: Plan;
  changes: Changes;
  seed: number;
  // km/h a spare millisecond counts at (0: the speed the run has at the end).
  worth: number;
  // What each change of keys inside the window takes off the value.
  cost: number;
}

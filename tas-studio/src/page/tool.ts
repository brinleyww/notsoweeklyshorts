// The parts of the original tool (tas/*.js) used from here.
export interface Changed { t: number; bits: number }
export interface OldScore { clean: boolean; hits: number; n: number; value: number; T: number; V: number }
export interface Box3 { id: string; kind: 'cp' | 'fin' | 'box'; k: number; enabled: boolean; nogo?: boolean; same?: boolean; c: number[]; rot: number[]; size: number[] }
export interface BruteRun {
  id: number; S: number; E: number; C: number; base: Changed[]; alpha: number; scoreMode: string; speed: string; search: string; finished: boolean;
  baseScore: OldScore | null;
  groups: { ids: string[] }[]; near: { ids: string[] } | null; cost: number; weights: Record<'toggle' | 'insert' | 'shift' | 'drop', number>;
  inputs: { bits: number; toggle: boolean; insert: boolean; shift: boolean; ranges: [number, number][] | null }[];
  best: { win: Uint8Array | null; score: OldScore } | null;
  threads: { worker: Worker; done: boolean }[];
  // Done part by part (tas-parts.js).
  parts?: object;
}
export interface Brute {
  api: unknown;
  run: BruteRun | null;
  model: { objectives: Box3[]; settings: { insert: [number, number]; shift: [number, number]; per: [number, number] } };
  track: { cpBoxes: unknown[][]; finBoxes: unknown[] };
  start(): void;
  attach(t: unknown): void;
  detach(): void;
  finish(run: BruteRun, complete: boolean): void;
}
interface State { position: { x: number; y: number; z: number } }
export interface Car { settings: { recording: unknown }; replay: { getFrame(f: number): State | null } }
export interface Tool {
  api: { cars(): Car[]; focus(): number; spawn(sim: unknown, rec: unknown, f: () => void): { id: number } };
  session: { trackId: string; cars: { kind: string; name: string; applied?: string }[] } | null;
  lanes: Map<number, { busy(): boolean }>;
  drive: unknown;
  apply(k: number, text: string): void;
  appliedText(k: number): string;
  build(text: string, min: number): { errors: unknown[] | null; changes: Changed[] };
  finishOf(k: number): number | null;
  toast(text: string, ms?: number): void;
  keyIs(e: KeyboardEvent, name: string): boolean;
  viewerKey(viewer: unknown, e: KeyboardEvent): boolean;
}
export interface Panel { on(to: 'ai', f: (m: never) => void): void; send(to: 'ai', m: unknown): void; open(part: string): void }
type Scope = {
  TAS: Tool;
  TASBrute: Brute;
  TASInputs: { toText(c: Changed[]): string };
  TASBruteCore: { statesOf(c: Changed[], a: number, b: number): Uint8Array };
  __tasGame: { SimulationWorker: new (live: boolean, parts: unknown, loader: unknown) => { dispose(): void }; trackParts: unknown; loader: unknown };
  __tasHost: { ask(what: string, m: unknown): Promise<unknown>; panel: Panel };
};
declare global {
  // eslint-disable-next-line no-var
  var __tasWorkerName: string | null, __tasParts: unknown;
}
const scope = globalThis as unknown as Scope;
export const tas = () => scope.TAS;
export const brute = () => scope.TASBrute;
export const inputs = () => scope.TASInputs;
export const core = () => scope.TASBruteCore;
export const game = () => scope.__tasGame;
export const host = () => scope.__tasHost;

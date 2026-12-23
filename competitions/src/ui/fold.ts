// The parts of the race HUD a touch player tapped to make small. Remembered on this device.
import { isTouch } from './touch.ts';

export type Part = 'bar' | 'board' | 'spec';
export const PARTS: Part[] = ['bar', 'board', 'spec'];
const KEY = 'nsws-cup-small';

const small = new Set<Part>();
try {
  const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  if (Array.isArray(saved)) for (const p of PARTS) if (saved.includes(p)) small.add(p);
} catch {}

// A mouse always gets the full HUD: it has no way to open a part again.
export const isSmall = (part: Part) => isTouch() && small.has(part);
// The two that show while driving.
export const allSmall = () => small.has('bar') && small.has('board');

export function setSmall(parts: Part[], on: boolean) {
  for (const p of parts) on ? small.add(p) : small.delete(p);
  try {
    localStorage.setItem(KEY, JSON.stringify([...small]));
  } catch {}
}

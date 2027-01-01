// Seeded random numbers (sfc32), the same in every worker.
export type Rng = () => number;
export function rng(seed: number): Rng {
  let a = seed | 0, b = 0x9e3779b9 | 0, c = 0x243f6a88 | 0, d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = ((c << 21) | (c >>> 11)) + t | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let k = 0; k < 12; k++) next();
  return next;
}
export const int = (r: Rng, lo: number, hi: number) => lo + ((r() * (hi - lo + 1)) | 0);

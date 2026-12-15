// Board rules (logic only; pixel geometry lives in the client renderer).
// Override from the UI prompt: N <= 4 -> 4 arms, T = 52. N >= 5 -> N arms, T = 13 * N.

export function armsFor(n: number): number {
  return n <= 4 ? 4 : n;
}

export function seatWedges(n: number): number[] {
  if (n === 2) return [0, 2];
  if (n <= 4) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: n }, (_, i) => i);
}

export const isSafeTile = (t: number) => t % 13 === 0 || t % 13 === 8;

/** Card tiles: landing on one with a dice-move hands you a random card. Never used up. Two per arm. */
export const isCardTile = (t: number) => t % 13 === 4 || t % 13 === 11;

/** progress 1..T-1 -> global track tile index */
export function trackTile(start: number, progress: number, T: number): number {
  return (start + progress - 1) % T;
}

/** the progress a pawn of a seat with `start` would have on `tile` (1..T) */
export function progressForTile(start: number, tile: number, T: number): number {
  return ((((tile - start) % T) + T) % T) + 1;
}

/** Which geometric arm + position-in-arm (q 0..12) a global tile belongs to.
 *  Arm j has its tip (q = 6) at global tile 13j - 2, so a seat in wedge w enters its
 *  home lane from the tip of arm w, and its start tile (13w) is q = 8 of arm w. */
export function tileArm(tile: number, arms: number): { arm: number; q: number } {
  const g = tile + 8;
  return { arm: Math.floor(g / 13) % arms, q: g % 13 };
}

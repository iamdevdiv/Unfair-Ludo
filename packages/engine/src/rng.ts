import type { Rng } from './types';

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

export const rint = (rng: Rng, n: number) => Math.floor(rng.next() * n);

export function pickWeighted<T>(rng: Rng, items: { item: T; w: number }[]): T {
  const total = items.reduce((s, i) => s + i.w, 0);
  let r = rng.next() * total;
  for (const it of items) {
    r -= it.w;
    if (r < 0) return it.item;
  }
  return items[items.length - 1].item;
}

export function shuffle<T>(rng: Rng, arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rint(rng, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

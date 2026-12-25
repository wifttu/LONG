// How long plants take: in the ground, in planters, and in the greenhouse.

import { ITEMS } from '../data/items';
import { SHOPS } from '../data/shops';
import type { Struct } from './types';
import { GH_PLOTS, emptyPlots } from './walkin';

/** Seconds from seed to harvest out in the open. */
export const GROW_TIME: Record<string, number> = { berry: 480, flower: 300, crop: 360 };

export function growTimeFor(seed: string): number {
  const cat = ITEMS[seed]?.cat;
  return cat === 'berry' ? GROW_TIME.berry : cat === 'flower' ? GROW_TIME.flower : GROW_TIME.crop;
}

/** The most any shop pays for one of a plant. */
const prices = new Map<string, number>();
function bestPrice(id: string): number {
  let best = prices.get(id);
  if (best === undefined) {
    best = 0;
    for (const sh of Object.values(SHOPS)) for (const b of sh.buys ?? []) if (b.id === id) best = Math.max(best, b.price);
    prices.set(id, best);
  }
  return best;
}

/** With power a greenhouse's plants grow this many times as fast. */
export const GH_POWER_SPEED = 2;
/** What sells for more takes longer in the greenhouse (s per mk of its best price): it needs no new seeds, so dear plants would be free money. */
const GH_SEC_PER_MK = 20;

/** Seconds from seed (or from the last harvest) to harvest in a greenhouse. */
export function greenhouseGrow(seed: string, powered: boolean): number {
  const t = Math.max(growTimeFor(seed), bestPrice(seed) * GH_SEC_PER_MK);
  return powered ? t / GH_POWER_SPEED : t;
}

/** The power came on or went off: every plant keeps how far along it is and goes on at the new speed. */
export function rescaleGreenhouse(s: Struct, now: number) {
  for (const pl of s.plots ?? []) {
    if (!pl) continue;
    const done = Math.max(0, Math.min(1, (now - pl.plantedAt) / pl.grow));
    pl.grow = greenhouseGrow(pl.seed, !!s.powered);
    pl.plantedAt = now - done * pl.grow;
  }
}

/**
 * A greenhouse saved before one could walk into it: one kind of plant filled it
 * and piled up to 33 pieces. The same plant now stands in every plot; what had
 * piled up hangs ripe on the first of them, and the others are part grown.
 */
export function convertGreenhouse(s: Struct, now: number) {
  const old = s.gh;
  delete s.gh;
  s.plots = Array.isArray(s.plots) && s.plots.length === GH_PLOTS ? s.plots : emptyPlots();
  if (!old?.seed || !ITEMS[old.seed]) return;
  const grow = greenhouseGrow(old.seed, !!s.powered);
  let left = Math.max(0, Math.floor(old.stored || 0));
  s.plots = s.plots.map((_, i) => {
    const n = Math.min(3, left);
    left -= n;
    if (n) return { seed: old.seed, plantedAt: now - grow, grow, n };
    return { seed: old.seed, plantedAt: now - (grow * (GH_PLOTS - i)) / (GH_PLOTS + 1), grow };
  });
}

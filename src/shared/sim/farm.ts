// How long plants take: in the ground, in planters, and in the greenhouse.

import { TILE } from '../constants';
import { ITEMS } from '../data/items';
import { SHOPS } from '../data/shops';
import { isWaterTile } from '../world/mapgen';
import type { Plot, Struct } from './types';
import { GH_PLOTS, emptyPlots } from './walkin';
import type { World } from './world';

/** Seconds from seed to harvest out in the open, without water. */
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

/** How far along a plant is (0..1, 1 being ripe), and the seconds it still takes. */
export function growth(pl: Plot, now: number): { k: number; left: number } {
  const left = pl.held !== undefined ? (1 - pl.held) * pl.grow : pl.plantedAt + pl.grow - now;
  if (left < 1e-6) return { k: 1, left: 0 };
  return { k: Math.max(0, 1 - left / pl.grow), left };
}

export function ripe(pl: Plot, now: number): boolean {
  return growth(pl, now).k >= 1;
}

/** Plants take a new time from seed to harvest, or stand still, each as far along as it is. True when that changes anything. */
function retime(s: Struct, now: number, timeFor: (seed: string) => number, still = false): boolean {
  let changed = false;
  for (const pl of s.plots ?? []) {
    if (!pl) continue;
    const t = timeFor(pl.seed);
    if (pl.grow === t && (pl.held !== undefined) === still) continue;
    const { k } = growth(pl, now);
    pl.grow = t;
    pl.plantedAt = now - k * t;
    if (still) pl.held = k;
    else delete pl.held;
    changed = true;
  }
  return changed;
}

// ---------------------------------------------------------------- the greenhouse
/** A greenhouse runs on power; its plants then grow this many times as fast as out in the open. */
const GH_SPEED = 2;
/** What sells for more takes longer in the greenhouse (s per mk of its best price): it needs no new seeds, so dear plants would be free money. */
const GH_SEC_PER_MK = 20;

/** Seconds from seed (or from the last harvest) to harvest in a greenhouse. */
export function greenhouseGrow(seed: string): number {
  return Math.max(growTimeFor(seed), bestPrice(seed) * GH_SEC_PER_MK) / GH_SPEED;
}

/** Its plants grow while it has power and stand still while it has none. */
export function tendGreenhouse(s: Struct, now: number): boolean {
  return retime(s, now, greenhouseGrow, !s.powered);
}

// ---------------------------------------------------------------- water
/** What waters the plants round it while it has power, and how far (px). */
const WATERERS = new Set(['sprinkler', 'elec_well']);
const WATER_REACH = 130;

export const pumps = (s: Struct): boolean => WATERERS.has(s.kind) && !!s.powered;

/** Water within so many tiles. */
export function nearWater(tileAt: (x: number, y: number) => number, x: number, y: number, tiles: number): boolean {
  for (let dy = -tiles; dy <= tiles; dy++) for (let dx = -tiles; dx <= tiles; dx++) if (isWaterTile(tileAt(x + dx * TILE, y + dy * TILE))) return true;
  return false;
}

/** What waters plants outside: a sprinkler or well running close by, or the water's edge. */
export type Water = 'pump' | 'shore' | '';
type Place = { kind: string; x: number; y: number; room?: number };

export function waterBy(structs: Iterable<Struct>, tileAt: (x: number, y: number) => number, at: Place): Water {
  for (const s of structs) if (pumps(s) && (s.room ?? 0) === (at.room ?? 0) && Math.hypot(s.x - at.x, s.y - at.y) < WATER_REACH) return 'pump';
  return nearWater(tileAt, at.x, at.y, 3) ? 'shore' : '';
}

/** How much of its usual time a plant takes with that water: half of it by a pump, and in a planter by the shore too. */
export function waterPace(water: Water, kind: string): number {
  return water === 'pump' ? 0.5 : water === 'shore' ? (kind === 'crop' ? 0.75 : 0.5) : 1;
}

/** Seconds from seed to harvest in the ground or in a planter at that place, as things stand now. */
export function outdoorGrow(w: World, at: Place): (seed: string) => number {
  const near = [...w.gridQuery(w.structGrid, at.x, at.y, WATER_REACH + 10)].map((id) => w.structs.get(id)!).filter(Boolean);
  const k = waterPace(waterBy(near, (x, y) => w.tileAt(x, y), at), at.kind);
  return (seed) => growTimeFor(seed) * k;
}

/** A sprinkler or well was switched, set up or taken away: the plants outside go on at the speed the water round them now gives. */
export function tendCrops(w: World) {
  for (const s of w.structs.values()) if (s.plots && s.kind !== 'greenhouse' && retime(s, w.time, outdoorGrow(w, s))) w.updateStruct(s);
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
  const grow = greenhouseGrow(old.seed);
  let left = Math.max(0, Math.floor(old.stored || 0));
  s.plots = s.plots.map((_, i) => {
    const n = Math.min(3, left);
    left -= n;
    if (n) return { seed: old.seed, plantedAt: now - grow, grow, n };
    return { seed: old.seed, plantedAt: now - (grow * (GH_PLOTS - i)) / (GH_PLOTS + 1), grow };
  });
}

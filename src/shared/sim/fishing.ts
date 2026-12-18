// Fighting fish: rare and better fish pull back while you reel them in.
// Each tap tightens the line (more while the fish is pulling); between pulls
// the line slackens. Keep the tension in the zone: past 100 the line snaps,
// slack lets the fish slip away.

import { FISH, type Rarity } from '../data/items';

/** How hard each kind of fish fights back (common fish just come in). */
export const FISH_FIGHT: Record<Rarity, number> = { common: 0, rare: 1, epic: 1.3, legendary: 1.6 };

/** Line tension: added per tap (more while it pulls), the good zone, and per
 * second: relaxing, the fish's pull, and progress lost to slack or pulling. */
export const FIGHT = {
  tap: 12, tapPulling: 22, zone: [25, 85] as [number, number], relax: 45, pull: 30, pullCap: 92, slackDrain: 8, pullDrain: 4,
  /** seconds between pulls (divided by the square root of the fight) */
  gap: [2.2, 3.8] as [number, number],
  /** progress per tap: in the zone, outside it, while it pulls */
  gain: 7, gainOut: 3.5, gainPulling: 1.5,
  /** fighters lose less on their own (the pulling is the hard part), and you get longer */
  decayK: 0.35, time: 25,
};

/**
 * The fishing spot a cast from (x,y) towards (dx,dy) goes to: of the spots
 * nearer than `reach` that `ok` lets through, the one lying most nearly that
 * way (a nearer one wins a close call). With several in reach, the angler
 * picks one by turning to it.
 */
export function spotToward<S extends { x: number; y: number }>(spots: Iterable<S>, x: number, y: number, dx: number, dy: number, reach: number, ok?: (s: S) => boolean): S | null {
  const look = Math.atan2(dy, dx);
  let best: S | null = null;
  let bestScore = Infinity;
  for (const s of spots) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d >= reach || (ok && !ok(s))) continue;
    const a = Math.atan2(s.y - y, s.x - x) - look;
    // how far off the line it lies (0..pi), plus 0.05 for every 100 px away
    const score = (d < 1 ? 0 : Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))) + d * 0.0005;
    if (score < bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

/** Night on the island clock (0..1, 0.5 is midday): the same for the game and the screen. */
export function isNightTime(t: number): boolean {
  return t < 0.22 || t > 0.84;
}

/** What the sky is doing at a fishing spot. */
export interface FishSky {
  night: boolean;
  /** raining at a spot outside the cold sea */
  rain: boolean;
  /** raining at the cold sea: it falls as snow there */
  snow: boolean;
}
/** The sky at a spot of this table: the cave has none (no night, no rain); rain is snow over the cold sea. */
export function fishSky(table: string, night: boolean, weather: string): FishSky {
  if (table === 'cave') return { night: false, rain: false, snow: false };
  const wet = weather === 'rain';
  const cold = SNOW_TABLES.has(table);
  return { night, rain: wet && !cold, snow: wet && cold };
}
/** The cold sea, where rain falls as snow: snow fish bite there. */
export const SNOW_TABLES = new Set(['cold']);

/** Whether a fish can bite now: most always can, a few only at night, in the rain or in the snow. */
export function fishBites(id: string, sky: FishSky): boolean {
  const when = FISH.find((f) => f.id === id)?.when;
  return !when || sky[when];
}

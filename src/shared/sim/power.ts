// A house's power: what makes it, what uses it, and which things run when there
// is not enough for them all. The simulation switches the things with it and
// the power window shows the same numbers.

import { CLAIM_RADIUS } from '../constants';
import type { HouseData, Struct } from './types';

/** The two ways a house makes its own power: the owner picks which one runs. */
export type PowerKind = 'sustainable' | 'fuel';

/** What each electric thing uses. */
export const POWER_USE: Record<string, number> = {
  lamp_post: 5, village_lamp: 10, marksman: 50, auto_defender: 20, sprinkler: 10, elec_well: 10, fountain: 5, greenhouse: 30, sauna: 20,
};

/** What each source makes: a house's own (behind its transmitter), then the ones set up in the yard. */
export const POWER_MAKE = { solar: 25, windmill: 50, generator: 110, solar_panel: 15, portable_gen: 40 } as const;

/** Things that use power or make it. */
export const isElectric = (kind: string): boolean => kind in POWER_USE || kind === 'solar_panel' || kind === 'portable_gen';

/** Who is served first when there isn't enough: what guards the place, what does nothing without power, the sauna (warm without it too), then what only shines. */
const ORDER = ['auto_defender', 'marksman', 'greenhouse', 'elec_well', 'sprinkler', 'sauna', 'fountain', 'lamp_post', 'village_lamp'];

export interface PowerPlan {
  /** made right now, and what everything switched on asks for */
  supply: number;
  demand: number;
  /** what the running things take of it */
  used: number;
  /** the house's own power of the kind in use, right now */
  own: number;
  /** what each kind makes right now, and at its best, whichever is in use */
  kinds: Record<PowerKind, { now: number; max: number }>;
  /** things set up in the yard that make power */
  yard: { s: Struct; make: number }[];
  /** the electric things, first served first */
  things: { s: Struct; use: number; on: boolean }[];
}

/** Within a house's reach: in one of its rooms, or in its yard. */
export function inYard(h: Struct, s: Struct): boolean {
  return s.room ? Math.abs(s.room) === h.id : Math.hypot(s.x - h.x, s.y - h.y) <= CLAIM_RADIUS;
}

/** The house (or tent) whose power a thing runs on: the owner's own, in whose yard or room it is. */
export function powerHome(structs: Iterable<Struct>, s: Struct): Struct | null {
  if (s.house) return s;
  for (const h of structs) if (h.house && h.owner === s.owner && inYard(h, s)) return h;
  return null;
}

/** What the house itself could make of each kind: now, and at its best. */
export function ownPower(hd: HouseData, time: number, day: boolean): PowerPlan['kinds'] {
  if (!hd.transmitter) return { sustainable: { now: 0, max: 0 }, fuel: { now: 0, max: 0 } };
  const wind = hd.windmill ? POWER_MAKE.windmill : 0;
  const sun = hd.solar ? POWER_MAKE.solar : 0;
  const gen = hd.generator ? POWER_MAKE.generator : 0;
  return {
    sustainable: { now: wind + (day ? sun : 0), max: wind + sun },
    fuel: { now: fuelLeft(hd, time) > 0 ? gen : 0, max: gen },
  };
}

/** Seconds of fuel in the big generator: burning while it runs, kept while the other kind is in use. */
export function fuelLeft(hd: HouseData, time: number): number {
  return Math.max(0, hd.power === 'fuel' ? hd.fuelUntil - time : hd.fuelLeft ?? 0);
}

export function powerPlan(h: Struct, structs: Iterable<Struct>, time: number, day: boolean): PowerPlan {
  const hd = h.house!;
  const kinds = ownPower(hd, time, day);
  const own = kinds[hd.power as PowerKind]?.now ?? 0; // no kind picked: none of its own
  const plan: PowerPlan = { supply: own, demand: 0, used: 0, own, kinds, yard: [], things: [] };
  for (const s of structs) {
    if (s.owner !== h.owner || !isElectric(s.kind) || !inYard(h, s)) continue;
    const use = POWER_USE[s.kind];
    if (use) {
      plan.things.push({ s, use, on: false });
      if (!s.off) plan.demand += use;
      continue;
    }
    const make = s.kind === 'solar_panel' ? (day ? POWER_MAKE.solar_panel : 0) : (s.fuelUntil ?? 0) > time ? POWER_MAKE.portable_gen : 0;
    plan.yard.push({ s, make });
    plan.supply += make;
  }
  plan.things.sort((a, b) => ORDER.indexOf(a.s.kind) - ORDER.indexOf(b.s.kind) || a.s.id - b.s.id);
  for (const t of plan.things) {
    if (t.s.off || plan.used + t.use > plan.supply) continue;
    t.on = true;
    plan.used += t.use;
  }
  return plan;
}

/**
 * Which kind of power the house runs on. What is built stays either way; the
 * generator's fuel stops burning while the other kind is in use.
 */
export function choosePower(hd: HouseData, kind: PowerKind, time: number) {
  if (hd.power === kind) return;
  if (kind === 'fuel') {
    hd.fuelUntil = time + (hd.fuelLeft ?? 0);
    delete hd.fuelLeft;
  } else {
    hd.fuelLeft = fuelLeft(hd, time);
    hd.fuelUntil = 0;
  }
  hd.power = kind;
}

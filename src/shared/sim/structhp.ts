// How much HP each placed thing has. Kept apart from combat so the world can
// bring old saves up to date without importing the combat code.

import type { Struct } from './types';

export const STRUCT_HP: Record<string, number> = {
  // anything not listed has 100
  fence: 500, fence_mint: 500, fence_blush: 500, gate: 500, lock_door: 500, stone_wall: 800, shooting_plate: 99999,
  container: 100, cabinet: 200, workbench: 250, adv_workbench: 350, mini_turret: 200, auto_defender: 260, marksman: 220,
  planter: 120, slab_planter: 120, sign: 60, matches: 30, bonfire: 80, boat: 150, tent: 200, house: 1500, obsidian_brazier: 300,
};

/**
 * Saved things keep the max HP they were placed with, so after a balance
 * change old ones would stay weak (a fence placed at 60 HP showed 40 / 60).
 * Bring a listed kind up to its current max HP, keeping how damaged it was.
 */
export function syncStructHp(s: Pick<Struct, 'kind' | 'hp' | 'maxHp' | 'house'>) {
  const max = STRUCT_HP[s.house?.stage === 'house' ? 'house' : s.kind];
  if (max === undefined || s.maxHp === max) return;
  const frac = s.maxHp > 0 ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 1;
  s.maxHp = max;
  s.hp = Math.max(1, Math.round(max * frac));
}

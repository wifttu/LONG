// Builds a fully wired World (combat, AI, actions) for client or server use.

import type { ServerConfig } from '../config';
import { initCreatures, updateAI } from './ai';
import { checkAchievements, handleAction, onEnterRegion, tendPublicBoats } from './actions';
import { playerAttack, updateCombat } from './combat';
import { World, type WorldSave } from './world';

export function createWorld(cfg: ServerConfig, save?: WorldSave): World {
  const w = new World(cfg, save);
  w.hooks = { updateCombat, updateAI, handleAction, playerAttack, onEnterRegion, checkAchievements, tendPublicBoats };
  // the public boats are waiting at their piers from the start
  tendPublicBoats(w);
  initCreatures(w);
  return w;
}

export { World };
export type { WorldSave };

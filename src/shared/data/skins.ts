// What a player looks like. Everyone builds their own character from parts
// (looks.ts, all free); the eight made-up characters from before are store
// skins now, worn only by players who bought them (bots wear them too).

import { DEFAULT_LOOK_CODE, isLookCode } from './looks';

export const STORE_SKINS = ['player_orange', 'player_pink', 'player_green', 'player_blue', 'player_purple', 'player_red', 'player_yellow', 'player_grey'];

/** The look a player may use: their own character, a store skin they own, else the default. */
export function playerSkin(skin: unknown, owned: readonly string[] = []): string {
  if (isLookCode(skin)) return skin;
  if (typeof skin === 'string' && STORE_SKINS.includes(skin) && owned.includes(skin)) return skin;
  return DEFAULT_LOOK_CODE;
}

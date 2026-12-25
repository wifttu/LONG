// What a player looks like. Everyone builds their own character from parts
// (looks.ts) and dresses it from the wardrobe (wardrobe.ts), where some things
// have to be bought; the eight made-up characters from before are store skins
// now, worn only by players who bought them.

import { EMOTE_BY_ID } from './emotes';
import { DEFAULT_LOOK_CODE, decodeLook, encodeLook, ownedLook, soldIn } from './looks';
import { SOLD } from './wardrobe';

export const STORE_SKINS = ['player_orange', 'player_pink', 'player_green', 'player_blue', 'player_purple', 'player_red', 'player_yellow', 'player_grey'];

/** Whether the store on the title screen sells this: a rare emote, a store skin or a thing for the wardrobe. */
export const isStoreId = (id: unknown): id is string => typeof id === 'string' && (!!EMOTE_BY_ID[id]?.rare || STORE_SKINS.includes(id) || SOLD.has(id));

/** The look a player may use: their own character (without what they have not bought), a store skin they own, else the default. */
export function playerSkin(skin: unknown, owned: readonly string[] = []): string {
  const look = decodeLook(skin);
  if (look) return soldIn(look).every((id) => owned.includes(id)) ? (skin as string) : encodeLook(ownedLook(look, owned));
  if (typeof skin === 'string' && STORE_SKINS.includes(skin) && owned.includes(skin)) return skin;
  return DEFAULT_LOOK_CODE;
}

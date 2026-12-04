// Player characters. Two are free for everyone; the others are kept for the
// store and can't be picked yet (bots still wear all of them).

export const FREE_SKINS = ['player_orange', 'player_pink'];
export const ALL_SKINS = ['player_orange', 'player_green', 'player_blue', 'player_purple', 'player_red', 'player_yellow', 'player_grey', 'player_pink'];

/** The character a player may use: a free one, else the default. */
export function playerSkin(skin: unknown): string {
  return typeof skin === 'string' && FREE_SKINS.includes(skin) ? skin : FREE_SKINS[0];
}

// What the title screen remembers on this device: the player's name and
// character, the last server and the solo world options.

import { DEFAULT_LOOK_CODE } from '../shared/data/looks';
import { playerSkin } from '../shared/data/skins';
import { ownedItems } from './store';

const PREF_KEY = 'nordvik-prefs';

export interface Prefs {
  name: string;
  /** a look code made from parts, or a store skin the player owns */
  skin: string;
  server: string;
  pvp: boolean;
  hardcore: boolean;
  bots: number;
  day: number;
  fastEvents: boolean;
  tentDecay: boolean;
}

export function defaultServer(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  // served by the game server itself: same host and port; vite dev server: port 8787
  if (location.port && location.port !== '5173') return `${proto}://${location.host}`;
  return `${proto}://${location.hostname || 'localhost'}:8787`;
}

export function loadPrefs(): Prefs {
  const def: Prefs = { name: '', skin: DEFAULT_LOOK_CODE, server: defaultServer(), pvp: true, hardcore: false, bots: 6, day: 24, fastEvents: true, tentDecay: true };
  try {
    const p: Prefs = { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
    // a store skin that is not owned (the old free characters too) falls back to the default look
    p.skin = playerSkin(p.skin, ownedItems());
    return p;
  } catch {
    return def;
  }
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

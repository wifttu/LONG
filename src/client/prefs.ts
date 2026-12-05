// What the title screen remembers on this device: the player's name and
// character, the last server and the solo world options.

import { FREE_SKINS, playerSkin } from '../shared/data/skins';

const PREF_KEY = 'nordvik-prefs';

export interface Prefs {
  name: string;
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
  const def: Prefs = { name: '', skin: FREE_SKINS[0], server: defaultServer(), pvp: true, hardcore: false, bots: 6, day: 24, fastEvents: true, tentDecay: true };
  try {
    const p: Prefs = { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
    // a character that has gone to the store falls back to the default one
    p.skin = playerSkin(p.skin);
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

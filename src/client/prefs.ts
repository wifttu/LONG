// What the title screen remembers on this device: the player's name and
// character, the last server and the solo world options.

import { DEFAULT_LOOK_CODE, isLookCode } from '../shared/data/looks';
import { STORE_SKINS, playerSkin } from '../shared/data/skins';
import { ownedItems } from './store';

const PREF_KEY = 'nordvik-prefs';

export interface Prefs {
  name: string;
  /** what the player wears: their own character (the look below), or a store skin they own */
  skin: string;
  /** the character they made and dressed in the wardrobe (a look code) */
  look: string;
  server: string;
  pvp: boolean;
  hardcore: boolean;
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
  const def: Prefs = { name: '', skin: DEFAULT_LOOK_CODE, look: DEFAULT_LOOK_CODE, server: defaultServer(), pvp: true, hardcore: false, day: 24, fastEvents: true, tentDecay: true };
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Prefs>;
    const p: Prefs = { ...def, ...saved };
    // kept from before there was a separate look: the character they made was their skin
    // (without wardrobe things that are not theirs on this device)
    p.look = playerSkin(isLookCode(saved.look) ? saved.look : isLookCode(saved.skin) ? saved.skin : DEFAULT_LOOK_CODE, ownedItems());
    // a store skin that is not owned (the old free characters too) falls back to their own character
    if (!(STORE_SKINS.includes(p.skin) && ownedItems().includes(p.skin))) p.skin = p.look;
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

const TIPS_KEY = 'nordvik-tips-seen';

/** Whether a one-time explanation (the public boat's, say) was already shown on this device. */
export function tipSeen(id: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[]).includes(id);
  } catch {
    return false;
  }
}

export function markTipSeen(id: string) {
  try {
    const seen = JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[];
    if (!seen.includes(id)) localStorage.setItem(TIPS_KEY, JSON.stringify([...seen, id]));
  } catch {
    /* ignore */
  }
}

// The store outside the game: rare emotes now, character skins later. Prices
// are in gems (a currency bought with real money once payments are set up).
// For now a purchase is a test purchase: it unlocks the item right away
// without charging anything. What the player owns is kept in this browser and
// sent to the game (local or server) when they join.

import { EMOTES, type EmoteDef } from '../shared/data/emotes';

const KEY = 'nordvik-store';

export interface StoreItem {
  id: string;
  kind: 'emote' | 'skin';
  name: string;
  price: number;
  grade: 'rare';
  emote?: EmoteDef;
}

export const STORE_ITEMS: StoreItem[] = EMOTES.filter((e) => e.rare).map((e) => ({ id: e.id, kind: 'emote', name: e.name, price: e.price ?? 0, grade: 'rare', emote: e }));

/** The name of the store currency (can be renamed later in one place). */
export const GEM_NAME = '보석';

function load(): { owned: string[] } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { owned: Array.isArray(v.owned) ? v.owned.filter((x: unknown) => typeof x === 'string') : [] };
  } catch {
    return { owned: [] };
  }
}

export function ownedItems(): string[] {
  return load().owned;
}

export function owns(id: string): boolean {
  return load().owned.includes(id);
}

/** A test purchase: unlocked at once, nothing charged. */
export function testPurchase(id: string): boolean {
  const s = load();
  if (s.owned.includes(id)) return false;
  s.owned.push(id);
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    return false;
  }
  return true;
}

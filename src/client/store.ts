// The store outside the game: rare emotes and character skins. Prices
// are in gems (a currency bought with real money once payments are set up).
// For now a purchase is a test purchase: it unlocks the item right away
// without charging anything. What the player owns is kept in this browser and
// sent to the game (local or server) when they join.

import { EMOTES, type EmoteDef } from '../shared/data/emotes';
import { STORE_SKINS } from '../shared/data/skins';

const KEY = 'nordvik-store';

export interface StoreItem {
  id: string;
  kind: 'emote' | 'skin';
  name: string;
  price: number;
  grade: 'rare';
  emote?: EmoteDef;
}

/** The eight made-up characters from before, sold whole as skins. */
const SKIN_NAMES: Record<string, string> = {
  player_orange: '주황 연구원',
  player_pink: '분홍 연구원',
  player_green: '초록 연구원',
  player_blue: '파랑 연구원',
  player_purple: '보라 연구원',
  player_red: '빨강 연구원',
  player_yellow: '노랑 연구원',
  player_grey: '회색 연구원',
};
/** What a skin costs (one place to change it). */
export const SKIN_PRICE = 500;

export const STORE_ITEMS: StoreItem[] = [
  ...EMOTES.filter((e) => e.rare).map((e): StoreItem => ({ id: e.id, kind: 'emote', name: e.name, price: e.price ?? 0, grade: 'rare', emote: e })),
  ...STORE_SKINS.map((id): StoreItem => ({ id, kind: 'skin', name: SKIN_NAMES[id] ?? id, price: SKIN_PRICE, grade: 'rare' })),
];

/** The picture of a store item. */
export function itemPicture(item: StoreItem): string {
  return item.kind === 'skin' ? `assets/chars/${item.id}.webp` : `assets/store/${item.id}.webp`;
}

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

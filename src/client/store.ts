// The store outside the game: rare emotes and character skins. Prices
// are in gems (a currency bought with real money once payments are set up).
// For now a purchase is a test purchase: it unlocks the item right away
// without charging anything. What the player owns is kept in this browser and
// sent to the game (local or server) when they join.

import { EMOTES, type EmoteDef } from '../shared/data/emotes';
import { DEFAULT_LOOK, CLOTH_COLORS, OUTFITS, encodeLook, type LookParts } from '../shared/data/looks';
import { WEAR_SETS, missingOf, priceTogether, type WearSet } from '../shared/data/sets';
import { STORE_SKINS } from '../shared/data/skins';
import { CLOTHES, FACES, HATS, NECKS, PACKS, SOLD, rankOf, wearId, type WearRank, type WearSlot } from '../shared/data/wardrobe';

const KEY = 'nordvik-store';

export interface StoreItem {
  id: string;
  kind: 'emote' | 'skin' | 'wear';
  name: string;
  price: number;
  grade: 'rare' | WearRank;
  emote?: EmoteDef;
  /** a thing for the wardrobe: where it is worn */
  slot?: WearSlot;
}

const LISTS = { hat: HATS, face: FACES, neck: NECKS, pack: PACKS } as const;
/** A look wearing just this thing from the wardrobe, in one of its colours (for its picture). */
export function wearing(slot: WearSlot, id: string, color = 0, on: LookParts = DEFAULT_LOOK): string {
  if (slot === 'outfit') {
    const [top, accent, pants, shoes] = CLOTHES[id].sets[color].map((c) => CLOTH_COLORS.indexOf(c));
    return encodeLook({ ...on, outfit: OUTFITS.indexOf(id as (typeof OUTFITS)[number]), top, accent, pants, shoes });
  }
  return encodeLook({ ...on, [slot]: LISTS[slot].findIndex((d) => d.id === id), [`${slot}Color`]: color });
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
  ...[...SOLD].map(([id, d]): StoreItem => ({ id, kind: 'wear', name: d.name, price: d.price, grade: rankOf(d.price), slot: d.slot })),
];

/** Today's picks for the store's front page: the same six for everybody until midnight, from different shelves, the
 * special ones more often. What a player has already (`has`) makes room for the next on its shelf. */
export function todaysPicks(day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000), has: (id: string) => boolean = () => false): string[] {
  let seed = (day * 48271 + 12345) % 2147483647;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) rnd();
  const wings = new Set(PACKS.filter((d) => d.theme === 'wing').map((d) => wearId('pack', d.id)));
  const from: [WearSlot, (i: StoreItem) => boolean][] = [
    ['pack', (i) => wings.has(i.id)], ['hat', (i) => i.price >= 1000], ['outfit', () => true], ['pack', (i) => !wings.has(i.id)], ['hat', (i) => i.price < 1000], ['face', () => true], ['neck', () => true],
  ];
  const out: string[] = [];
  for (const [slot, ok] of from) {
    const list = STORE_ITEMS.filter((i) => i.slot === slot && ok(i)).map((i) => i.id), at = Math.floor(rnd() * list.length);
    const next = [...list.slice(at), ...list.slice(0, at)].filter((id) => !out.includes(id)), one = next.find((id) => !has(id)) ?? next[0];
    if (one && out.length < 6) out.push(one);
  }
  return out;
}

/** The sets on the store's front page: five of five themes, others every day; the first fits the time of the year. */
export function todaysSets(day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000), month = new Date().getMonth(), has: (id: string) => boolean = () => false): WearSet[] {
  const season = month === 11 || month < 2 ? 'winter' : month < 5 ? 'nature' : month < 8 ? 'sea' : 'spooky';
  const themes = [...new Set(WEAR_SETS.map((s) => s.theme))].filter((t) => t !== season);
  const from = [season, ...themes.map((_, i) => themes[(i + day * 4) % themes.length]).slice(0, 4)];
  return from.map((t, i) => {
    const list = WEAR_SETS.filter((s) => s.theme === t);
    const turn = list.map((_, k) => list[(k + day * 3 + i) % list.length]);
    return turn.find((s) => missingOf(s, has).length > 0) ?? turn[0];
  });
}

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

const PRICE = new Map(STORE_ITEMS.map((i) => [i.id, i.price]));
/** What some things cost together (less when they make a set whole). */
export const together = (ids: readonly string[]) => priceTogether(ids, (id) => PRICE.get(id) ?? 0, owns);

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

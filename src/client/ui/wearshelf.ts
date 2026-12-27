// What the wardrobe and the store share for showing hundreds of things to wear:
// their ready-made pictures, the order they stand in, and the column of themes
// to look through them by.

import { OFFERED, OUTFITS } from '../../shared/data/looks';
import { WEAR_SETS, setPrice } from '../../shared/data/sets';
import { CLOTHES, FACES, HATS, NECKS, PACKS, THEMES, type WearSlot, type WearTheme } from '../../shared/data/wardrobe';
import { h } from './core';

/** The ready-made pictures: every thing in its first colouring, in the order of its list, so many across and down
 * a sheet (assets/store/wear_<slot>_<n>.webp, drawn by tools/preview/wearstills.cjs from what the game puts on). */
export const STILLS = { cols: 6, rows: 8 };

/** a place on the body, or whole sets */
export type Shelf = WearSlot | 'set';

/** The picture of the nth thing of a list (outfits: of OUTFITS; sets: of WEAR_SETS). */
export function stillOf(slot: Shelf, n: number, cls = ''): HTMLElement {
  const at = slot === 'outfit' || slot === 'set' ? n : n - 1;
  const { cols, rows } = STILLS;
  const [x, y] = [at % cols, Math.floor(at / cols) % rows];
  return h('span', {
    class: `still ${cls}`,
    style: `background-image:url(assets/store/wear_${slot}_${Math.floor(at / (cols * rows))}.webp);background-position:${(x / (cols - 1)) * 100}% ${(y / (rows - 1)) * 100}%`,
  });
}

export interface ShelfItem {
  id: string;
  name: string;
  price: number;
  theme: WearTheme;
  fresh?: true;
  /** its place in its list */
  n: number;
}
const LISTS = { hat: HATS, face: FACES, neck: NECKS, pack: PACKS } as const;
const shelves = new Map<Shelf, ShelfItem[]>();
/** the sets: one of each theme, then the next of each, so that the shelf starts with all kinds of them */
function sets(): ShelfItem[] {
  const all = WEAR_SETS.map((s, n): ShelfItem => ({ id: s.id, name: s.name, price: setPrice(s).gems, theme: s.theme, n }));
  const nth = new Map<WearTheme, number>();
  const turn = new Map(all.map((d) => [d, nth.set(d.theme, (nth.get(d.theme) ?? 0) + 1).get(d.theme)!]));
  return all.sort((a, b) => turn.get(a)! - turn.get(b)! || a.n - b.n);
}
/** Everything there is for one place on the body: the newest lot first, then the rest, each in the order of its list. */
export function shelfOf(slot: Shelf): ShelfItem[] {
  let all = shelves.get(slot);
  if (!all) {
    all = slot === 'set' ? sets() : slot === 'outfit' ? OFFERED.outfit.map((n) => ({ ...CLOTHES[OUTFITS[n]], n })) : LISTS[slot].map((d, n) => ({ ...d, n })).filter((d) => d.n > 0);
    all = [...all.filter((d) => d.fresh), ...all.filter((d) => !d.fresh)];
    shelves.set(slot, all);
  }
  return all;
}

/** which part of a shelf is looked at */
export type Pick = 'all' | 'new' | WearTheme;
/** what of a shelf belongs to it */
export const picked = (items: readonly ShelfItem[], pick: Pick): ShelfItem[] => (pick === 'all' ? [...items] : items.filter((d) => (pick === 'new' ? d.fresh : d.theme === pick)));

/** The column of themes beside a shelf; null when there is too little on it to look through. */
export function themeRail(items: readonly ShelfItem[], now: Pick, choose: (p: Pick) => void): HTMLElement | null {
  if (items.length < 14) return null;
  const here = THEMES.filter(([t]) => items.some((d) => d.theme === t));
  const all: (readonly [Pick, string])[] = [['all', '전체'], ...(items.some((d) => d.fresh) ? [['new', '신상'] as const] : []), ...here];
  return h(
    'div',
    { class: 'rail', role: 'tablist', 'aria-label': '종류' },
    ...all.map(([t, label]) => h('button', { class: `rail-b${t === now ? ' on' : ''}${t === 'new' ? ' new' : ''}`, role: 'tab', 'aria-selected': String(t === now), onclick: () => choose(t) }, label)),
  );
}

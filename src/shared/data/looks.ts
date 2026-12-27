// The parts-based player character: the hair, eyes, mouth, skin tone and
// clothes a player picked (and their colours), packed into a short code that
// travels as the player's `skin`: "c" and then one base-36 letter per part, or
// "d" with two letters for the parts whose lists have grown past 36 choices.
// Everything here is free; the old made-up characters (player_orange …)
// are store skins now (see skins.ts).

import { CLOTHES, FACES, HATS, NECKS, PACKS, SOLD, wearId, type WearSlot } from './wardrobe';

export const HAIR_STYLES = ['neat', 'swept', 'spiky', 'buzz', 'bob', 'ponytail', 'bun', 'curly'] as const;
export const EYE_STYLES = ['dot', 'sparkle', 'happy', 'sleepy', 'wink'] as const;
export const MOUTH_STYLES = ['smile', 'open', 'cat', 'flat'] as const;
export const OUTFITS = [
  'parka', 'hoodie', 'tee', 'overalls', 'sweater', 'sailor', 'raincoat', 'waders', 'festive', 'vest', 'folk', 'onesie', 'santa', 'elf', 'snowman', 'gingerbread', 'soldier', 'viking',
  'captain', 'astronaut', 'divesuit', 'knightarmor', 'ninjasuit', 'magerobe', 'doryeong', 'kkot', 'royalrobe', 'policesuit', 'firesuit',
  'chefsuit', 'doctorcoat', 'cowboysuit', 'explorer', 'vampiresuit', 'bones', 'mummysuit', 'dinosuit', 'pandasuit', 'sharksuit', 'beesuit',
  'berrysuit', 'penguinsuit', 'tuxedo', 'princess', 'royalcoat', 'hawaii', 'skisuit', 'street', 'varsity', 'school', 'soccer',
  'angelrobe', 'impsuit', 'herosuit', 'robosuit', 'taekwondo', 'leafdress', 'shogunarmor', 'jestersuit', 'aviatorsuit',
] as const;

/** The hair, eyes, mouths and clothes on offer (indices into the lists above).
 * The others are retired: a saved look that used one gets the first of these. */
export const OFFERED = {
  hair: [0, 1, 4], // neat, swept, bob
  eyes: [0], // dot
  mouth: [0, 2, 3], // smile, cat, flat
  outfit: OUTFITS.map((_, i) => i).filter((i) => i !== 1 && i !== 3), // all but the hoodie and the overalls
} as const satisfies Partial<Record<'hair' | 'eyes' | 'mouth' | 'outfit', readonly number[]>>;

export const SKIN_TONES = ['#ffe3c8', '#f8d0aa', '#eab68a', '#cf9567', '#a06a45', '#704632'];
export const HAIR_COLORS = ['#2a1f1a', '#3a2a22', '#5a3a26', '#7a4a2a', '#9a5f2e', '#b9803f', '#d9a35a', '#ecd08a', '#c4462e', '#e58fb0', '#8a8f99', '#ece6da', '#5b6ccf', '#3f8f6a'];
export const CLOTH_COLORS = [
  '#f39c3d', '#ee86ad', '#e05a4f', '#f6cf55', '#9fd36a', '#4f9a6a', '#4fb3c9', '#2f6f9a', '#3f6fb5', '#7a4fa0',
  '#b48ad8', '#a5683c', '#5a3a26', '#3d4a63', '#4a4060', '#2f2a2a', '#9aa3ad', '#f4f0e6', '#6b3f4f',
  '#cf3b36', '#3f8f5f', '#fbf6ec', '#f1f6fa', '#6aa9d6',
  '#c58448', '#6e4630', '#e8c48c', '#d9a441', '#cdb58a',
  '#8a2c33', '#3a2a5c', '#1f3274', '#dfe352', '#f6b6c0', '#9fd8c3', '#bcc4ca', // (36: a look's code has no room for more)
];

/** A look as indices into the lists above. */
export interface LookParts {
  hair: number;
  hairColor: number;
  eyes: number;
  mouth: number;
  skin: number;
  outfit: number;
  /** clothes: main colour, second colour (zip, cuffs, hems), trousers, shoes */
  top: number;
  accent: number;
  pants: number;
  shoes: number;
  /** from the wardrobe (wardrobe.ts): places in its lists (0: nothing), each with its colouring */
  hat: number;
  hatColor: number;
  face: number;
  faceColor: number;
  neck: number;
  neckColor: number;
  pack: number;
  packColor: number;
}

export const LOOK_KEYS: (keyof LookParts)[] = ['hair', 'hairColor', 'eyes', 'mouth', 'skin', 'outfit', 'top', 'accent', 'pants', 'shoes', 'hat', 'hatColor', 'face', 'faceColor', 'neck', 'neckColor', 'pack', 'packColor'];
/** the codes from before the wardrobe had these many parts; a look that wears nothing from it still does */
const PLAIN_KEYS = 10;

/** how many choices each part has */
export const LOOK_SIZES: Record<keyof LookParts, number> = {
  hair: HAIR_STYLES.length,
  hairColor: HAIR_COLORS.length,
  eyes: EYE_STYLES.length,
  mouth: MOUTH_STYLES.length,
  skin: SKIN_TONES.length,
  outfit: OUTFITS.length,
  top: CLOTH_COLORS.length,
  accent: CLOTH_COLORS.length,
  pants: CLOTH_COLORS.length,
  shoes: CLOTH_COLORS.length,
  hat: HATS.length,
  hatColor: 4,
  face: FACES.length,
  faceColor: 4,
  neck: NECKS.length,
  neckColor: 4,
  pack: PACKS.length,
  packColor: 4,
};

/** the parts with two letters in a "d" code */
const WIDE: ReadonlySet<keyof LookParts> = new Set(['outfit', 'hat', 'face', 'neck', 'pack']);
const WIDE_LENGTH = 1 + LOOK_KEYS.length + WIDE.size;

export function encodeLook(l: LookParts): string {
  const at = LOOK_KEYS.map((k) => Math.max(0, Math.min(LOOK_SIZES[k] - 1, Math.round(l[k]) || 0)));
  // (looks that fit keep the short form, which every saved look from before has)
  if (at.some((n) => n >= 36)) return 'd' + at.map((n, i) => n.toString(36).padStart(WIDE.has(LOOK_KEYS[i]) ? 2 : 1, '0')).join('');
  const code = 'c' + at.map((n) => n.toString(36)).join('');
  return /^0*$/.test(code.slice(PLAIN_KEYS + 1)) ? code.slice(0, PLAIN_KEYS + 1) : code;
}

/** The parts of a look code, or null if it is not one (or is broken). */
export function decodeLook(code: unknown): LookParts | null {
  if (typeof code !== 'string' || !/^[cd][0-9a-z]+$/.test(code)) return null;
  const wide = code[0] === 'd';
  if (wide ? code.length !== WIDE_LENGTH : code.length !== LOOK_KEYS.length + 1 && code.length !== PLAIN_KEYS + 1) return null;
  const out = {} as LookParts;
  let i = 1;
  for (const k of LOOK_KEYS) {
    const n = wide && WIDE.has(k) ? 2 : 1;
    const v = i < code.length ? parseInt(code.slice(i, i + n), 36) : 0;
    if (!(v >= 0 && v < LOOK_SIZES[k])) return null;
    out[k] = v;
    i += n;
  }
  for (const k of ['hair', 'eyes', 'mouth', 'outfit'] as const) if (!(OFFERED[k] as readonly number[]).includes(out[k])) out[k] = OFFERED[k][0];
  return out;
}

/** The store names of the things a look wears that have to be bought. */
export function soldIn(l: LookParts): string[] {
  const at: [WearSlot, string | undefined][] = [['hat', HATS[l.hat]?.id], ['face', FACES[l.face]?.id], ['neck', NECKS[l.neck]?.id], ['pack', PACKS[l.pack]?.id], ['outfit', OUTFITS[l.outfit]]];
  return at.flatMap(([slot, id]) => (id && SOLD.has(wearId(slot, id)) ? [wearId(slot, id)] : []));
}

/** The look without the things that are not in `owned` (clothes go back to the parka, the rest comes off). */
export function ownedLook(l: LookParts, owned: readonly string[]): LookParts {
  const out = { ...l };
  for (const id of soldIn(l)) {
    if (owned.includes(id)) continue;
    const slot = SOLD.get(id)!.slot;
    out[slot] = 0;
    if (slot !== 'outfit') out[`${slot}Color`] = 0;
  }
  return out;
}

export function isLookCode(code: unknown): code is string {
  return decodeLook(code) !== null;
}

const ci = (hex: string) => CLOTH_COLORS.indexOf(hex);

/** The researcher everyone starts as: short neat hair and the orange parka. */
export const DEFAULT_LOOK: LookParts = {
  hair: 0, hairColor: 2, eyes: 0, mouth: 0, skin: 1, outfit: 0,
  top: ci('#f39c3d'), accent: ci('#2f6f9a'), pants: ci('#3d4a63'), shoes: ci('#5a3a26'),
  hat: 0, hatColor: 0, face: 0, faceColor: 0, neck: 0, neckColor: 0, pack: 0, packColor: 0,
};
export const DEFAULT_LOOK_CODE = encodeLook(DEFAULT_LOOK);

/** A believable random look (the wardrobe's 무작위 button): mostly natural hair colours, a ready set of
 * colours for the clothes, and now and then a hat, glasses, a scarf or a backpack out of what is owned. */
export function randomLook(rnd: () => number, owned: readonly string[] = []): string {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length) % a.length];
  const have = (slot: WearSlot, id: string) => !SOLD.has(wearId(slot, id)) || owned.includes(wearId(slot, id));
  const some = (slot: WearSlot, list: readonly { id: string; colors: readonly unknown[] }[], often: number): [number, number] => {
    const mine = list.map((d, i) => [d, i] as const).filter(([d, i]) => i > 0 && have(slot, d.id));
    if (!mine.length || rnd() >= often) return [0, 0];
    const [d, i] = pick(mine);
    return [i, Math.floor(rnd() * d.colors.length)];
  };
  const outfit = pick(OFFERED.outfit.filter((i) => have('outfit', OUTFITS[i])));
  const [top, accent, pants, shoes] = pick(CLOTHES[OUTFITS[outfit]].sets).map(ci);
  const [hat, hatColor] = some('hat', HATS, 0.6);
  const [face, faceColor] = some('face', FACES, 0.35);
  const [neck, neckColor] = some('neck', NECKS, 0.3);
  const [pack, packColor] = some('pack', PACKS, 0.45);
  return encodeLook({
    hair: pick(OFFERED.hair),
    hairColor: rnd() < 0.85 ? Math.floor(rnd() * 8) : 8 + Math.floor(rnd() * (HAIR_COLORS.length - 8)),
    eyes: pick(OFFERED.eyes),
    mouth: pick(OFFERED.mouth),
    skin: Math.floor(rnd() * SKIN_TONES.length),
    outfit, top, accent, pants, shoes,
    hat, hatColor, face, faceColor, neck, neckColor, pack, packColor,
  });
}

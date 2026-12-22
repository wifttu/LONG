// The parts-based player character: the hair, eyes, mouth, skin tone and
// clothes a player picked (and their colours), packed into a short code that
// travels as the player's `skin`: "c" and then one base-36 letter per part.
// Everything here is free; the old made-up characters (player_orange …)
// are store skins now (see skins.ts).

export const HAIR_STYLES = ['neat', 'swept', 'spiky', 'buzz', 'bob', 'ponytail', 'bun', 'curly'] as const;
export const EYE_STYLES = ['dot', 'sparkle', 'happy', 'sleepy', 'wink'] as const;
export const MOUTH_STYLES = ['smile', 'open', 'cat', 'flat'] as const;
export const OUTFITS = ['parka', 'hoodie', 'tee', 'overalls'] as const;

/** The hair, eyes, mouths and clothes on offer (indices into the lists above).
 * The others are retired: a saved look that used one gets the first of these. */
export const OFFERED = {
  hair: [0, 1, 4], // neat, swept, bob
  eyes: [0], // dot
  mouth: [0, 2, 3], // smile, cat, flat
  outfit: [0, 2], // the padded parka, the short-sleeved tee
} as const satisfies Partial<Record<'hair' | 'eyes' | 'mouth' | 'outfit', readonly number[]>>;

export const SKIN_TONES = ['#ffe3c8', '#f8d0aa', '#eab68a', '#cf9567', '#a06a45', '#704632'];
export const HAIR_COLORS = ['#2a1f1a', '#3a2a22', '#5a3a26', '#7a4a2a', '#9a5f2e', '#b9803f', '#d9a35a', '#ecd08a', '#c4462e', '#e58fb0', '#8a8f99', '#ece6da', '#5b6ccf', '#3f8f6a'];
export const CLOTH_COLORS = [
  '#f39c3d', '#ee86ad', '#e05a4f', '#f6cf55', '#9fd36a', '#4f9a6a', '#4fb3c9', '#2f6f9a', '#3f6fb5', '#7a4fa0',
  '#b48ad8', '#a5683c', '#5a3a26', '#3d4a63', '#4a4060', '#2f2a2a', '#9aa3ad', '#f4f0e6', '#6b3f4f',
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
}

export const LOOK_KEYS: (keyof LookParts)[] = ['hair', 'hairColor', 'eyes', 'mouth', 'skin', 'outfit', 'top', 'accent', 'pants', 'shoes'];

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
};

export function encodeLook(l: LookParts): string {
  return 'c' + LOOK_KEYS.map((k) => Math.max(0, Math.min(LOOK_SIZES[k] - 1, Math.round(l[k]) || 0)).toString(36)).join('');
}

/** The parts of a look code, or null if it is not one (or is broken). */
export function decodeLook(code: unknown): LookParts | null {
  if (typeof code !== 'string' || code.length !== LOOK_KEYS.length + 1 || code[0] !== 'c') return null;
  const out = {} as LookParts;
  for (let i = 0; i < LOOK_KEYS.length; i++) {
    const v = parseInt(code[i + 1], 36);
    if (!(v >= 0 && v < LOOK_SIZES[LOOK_KEYS[i]])) return null;
    out[LOOK_KEYS[i]] = v;
  }
  for (const k of ['hair', 'eyes', 'mouth', 'outfit'] as const) if (!(OFFERED[k] as readonly number[]).includes(out[k])) out[k] = OFFERED[k][0];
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
};
export const DEFAULT_LOOK_CODE = encodeLook(DEFAULT_LOOK);

/** A believable random look (the customize screen's 무작위 button): mostly natural hair colours, darker trousers and shoes. */
export function randomLook(rnd: () => number): string {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length) % a.length];
  const top = Math.floor(rnd() * 12);
  let accent = Math.floor(rnd() * CLOTH_COLORS.length);
  if (accent === top) accent = ci('#f4f0e6');
  return encodeLook({
    hair: pick(OFFERED.hair),
    hairColor: rnd() < 0.85 ? Math.floor(rnd() * 8) : 8 + Math.floor(rnd() * (HAIR_COLORS.length - 8)),
    eyes: pick(OFFERED.eyes),
    mouth: pick(OFFERED.mouth),
    skin: Math.floor(rnd() * SKIN_TONES.length),
    outfit: pick(OFFERED.outfit),
    top,
    accent,
    pants: pick([ci('#3d4a63'), ci('#4a4060'), ci('#2f2a2a'), ci('#3f6fb5'), ci('#5a3a26'), ci('#9aa3ad')]),
    shoes: pick([ci('#5a3a26'), ci('#2f2a2a'), ci('#6b3f4f'), ci('#a5683c'), ci('#f4f0e6')]),
  });
}

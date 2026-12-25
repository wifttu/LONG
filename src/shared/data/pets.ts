// Pets and the reindeer mount. The mount-and-pet merchant in the main town
// sells an animal's pet to a hunter who has brought down a hundred of that
// animal, and the riding reindeer after a hundred reindeer. A pet follows its
// owner about, warns of enemies close by and can't be hurt; it looks like
// the animal, only small.

import { CREATURES } from './creatures';

/** kills of an animal before its pet (or, for reindeer, the mount) is for sale */
export const PET_KILLS = 100;
/** the merchant's shop id */
export const PET_SHOP = 'pet_merchant';
/** how far a pet notices an enemy (px): a little further than a wolf sees */
export const PET_SENSE = 12 * 32;

export interface PetDef {
  /** the animal (a creature id) */
  id: string;
  icon: string;
  price: number;
}

/** Four-legged animals, smallest first. */
export const PETS: PetDef[] = [
  { id: 'hare', icon: '🐇', price: 1500 },
  { id: 'fox', icon: '🦊', price: 2500 },
  { id: 'goat', icon: '🐐', price: 2500 },
  { id: 'deer', icon: '🦌', price: 3000 },
  { id: 'reindeer', icon: '🦌', price: 3000 },
  { id: 'snow_reindeer', icon: '🦌', price: 3500 },
  { id: 'boar', icon: '🐗', price: 3000 },
  { id: 'lynx', icon: '🐈', price: 4000 },
  { id: 'wolverine', icon: '🦡', price: 4000 },
  { id: 'wolf', icon: '🐺', price: 4500 },
  { id: 'moose', icon: '🫎', price: 5000 },
  { id: 'bear', icon: '🐻', price: 6000 },
  { id: 'polar_bear', icon: '🐻‍❄️', price: 7000 },
];

export const PET_BY_ID: Record<string, PetDef> = Object.fromEntries(PETS.map((p) => [p.id, p]));

/** The riding reindeer: after a hundred reindeer. */
export const MOUNT_OFFER = { animal: 'reindeer', price: 3000 };

/** '여우' — the animal's name, for the pet's. */
export function petName(id: string): string {
  return CREATURES[id]?.name ?? id;
}

/** A Korean particle after a word: josa('곰', '이', '가') → '곰이', josa('여우', '을', '를') → '여우를'. */
export function josa(word: string, withFinal: string, without: string): string {
  const c = word.charCodeAt(word.length - 1);
  const final = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return word + (final ? withFinal : without);
}

/** How tall the pet stands (tiles): small animals a little smaller, none taller than a knee-high cub. */
export function petHeight(id: string): number {
  const size = CREATURES[id]?.size ?? 44;
  return 0.55 + 0.25 * Math.max(0, Math.min(1, (size - 32) / 34));
}

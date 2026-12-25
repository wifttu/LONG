// Riding animals. Whoever has brought down a hundred of one kind has that animal to ride from then on:
// nobody sells them. All of them carry their rider equally fast.

import { CREATURES } from './creatures';

/** kills of an animal that make it a mount */
export const MOUNT_KILLS = 100;

/** The animals to ride (creature ids): every four-legged one of the islands. */
export const MOUNTS = ['hare', 'fox', 'goat', 'deer', 'reindeer', 'boar', 'snow_reindeer', 'lynx', 'wolverine', 'wolf', 'moose', 'bear', 'polar_bear'];

/** '여우' — the animal's name. */
export function mountName(id: string): string {
  return CREATURES[id]?.name ?? id;
}

/** A Korean particle after a word: josa('곰', '이', '가') → '곰이', josa('여우', '을', '를') → '여우를'. */
export function josa(word: string, withFinal: string, without: string): string {
  const c = word.charCodeAt(word.length - 1);
  const final = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return word + (final ? withFinal : without);
}

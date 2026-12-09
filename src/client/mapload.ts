// Load the baked map file (made at build time) so start-up skips generating
// the islands. Anything wrong (no file, an old one, an old browser) just
// means the map is generated as before.

import type { MapPatch } from '../shared/world/mapedit';
import { applyPatch } from '../shared/world/mapedit';
import { unpackMap } from '../shared/world/mapfile';
import { officialEdits, primeWorld, type WorldMap } from '../shared/world/mapgen';

declare const __MAP_VER__: string;

/**
 * The map for a seed from the baked file, with the hand edits laid over it
 * (the official ones unless others are given; null for none), made the map the
 * game uses. Null when there is no usable file.
 */
export async function loadBakedMap(seed: number, edits: MapPatch | null | undefined = officialEdits(seed)): Promise<WorldMap | null> {
  try {
    if (typeof DecompressionStream === 'undefined') return null;
    const gz = await fetchMapBytes(seed);
    if (!gz) return null;
    const raw = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const map = unpackMap(new Uint8Array(raw), __MAP_VER__);
    if (!map || map.seed !== seed) return null;
    applyPatch(map, edits);
    primeWorld(map);
    return map;
  } catch {
    return null;
  }
}

/** The gzip bytes: the .bin file, or (where only text types can be hosted) the
 * same bytes as base64 in a .json file, like the 3D models there. */
async function fetchMapBytes(seed: number): Promise<ArrayBuffer | null> {
  const bin = await fetch(`assets/map/${seed}.bin`).catch(() => null);
  if (bin?.ok) return bin.arrayBuffer();
  const json = await fetch(`assets/map/${seed}.json`).catch(() => null);
  if (!json?.ok) return null;
  const { data } = (await json.json()) as { data: string };
  const s = atob(data);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

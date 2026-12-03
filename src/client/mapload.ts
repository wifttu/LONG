// Load the baked map file (made at build time) so start-up skips generating
// the islands. Anything wrong (no file, an old one, an old browser) just
// means the map is generated as before.

import { unpackMap } from '../shared/world/mapfile';
import { primeWorld } from '../shared/world/mapgen';

declare const __MAP_VER__: string;

export async function loadBakedMap(seed: number): Promise<boolean> {
  try {
    if (typeof DecompressionStream === 'undefined') return false;
    const gz = await fetchMapBytes(seed);
    if (!gz) return false;
    const raw = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const map = unpackMap(new Uint8Array(raw), __MAP_VER__);
    if (!map || map.seed !== seed) return false;
    primeWorld(map);
    return true;
  } catch {
    return false;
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

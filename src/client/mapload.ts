// Load the baked map file (made at build time) so start-up skips generating
// the islands. Anything wrong (no file, an old one, an old browser) just
// means the map is generated as before.

import { unpackMap } from '../shared/world/mapfile';
import { primeWorld } from '../shared/world/mapgen';

declare const __MAP_VER__: string;

export async function loadBakedMap(seed: number): Promise<boolean> {
  try {
    if (typeof DecompressionStream === 'undefined') return false;
    const res = await fetch(`assets/map/${seed}.bin`);
    if (!res.ok || !res.body) return false;
    const raw = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const map = unpackMap(new Uint8Array(raw), __MAP_VER__);
    if (!map || map.seed !== seed) return false;
    primeWorld(map);
    return true;
  } catch {
    return false;
  }
}

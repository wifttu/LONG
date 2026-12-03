// A prebuilt map file, so phones don't spend seconds generating the islands
// at start-up. The build bakes the map for the default seed into a gzip file;
// the game loads it, checks it was made by this same version of the map code,
// and otherwise just generates the map as before.
//
// Layout (before gzip): 'NVMAP1' | header length (u32 LE) | JSON header |
// tiles | biome | elev | ramp (each w*h bytes).

import type { WorldMap } from './mapgen';

const MAGIC = 'NVMAP1';
const ARRAYS = ['tiles', 'biome', 'elev', 'ramp'] as const;

export function packMap(map: WorldMap, ver: string): Uint8Array {
  const rest: Record<string, unknown> = { ver };
  for (const [k, v] of Object.entries(map)) if (!(ARRAYS as readonly string[]).includes(k)) rest[k] = v;
  const head = new TextEncoder().encode(JSON.stringify(rest));
  const n = map.w * map.h;
  const out = new Uint8Array(MAGIC.length + 4 + head.length + n * ARRAYS.length);
  out.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(MAGIC.length, head.length, true);
  out.set(head, MAGIC.length + 4);
  let o = MAGIC.length + 4 + head.length;
  for (const k of ARRAYS) {
    out.set(map[k], o);
    o += n;
  }
  return out;
}

/** The map, or null if the file isn't one of ours or was made by other map code. */
export function unpackMap(bytes: Uint8Array, ver: string): WorldMap | null {
  if (new TextDecoder().decode(bytes.subarray(0, MAGIC.length)) !== MAGIC) return null;
  const len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(MAGIC.length, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(MAGIC.length + 4, MAGIC.length + 4 + len))) as Record<string, unknown>;
  if (head.ver !== ver) return null;
  delete head.ver;
  const map = head as unknown as WorldMap;
  const n = map.w * map.h;
  let o = MAGIC.length + 4 + len;
  if (bytes.length < o + n * ARRAYS.length) return null;
  for (const k of ARRAYS) {
    (map as unknown as Record<string, Uint8Array>)[k] = bytes.slice(o, o + n);
    o += n;
  }
  return map;
}

// Which named place a point is in.

import type { Region } from './mapgen';

/** The place at a point. Where places overlap the smaller one names the spot: a port, not the island round it. */
export function regionAt(regions: Region[], x: number, y: number): Region | null {
  let best: Region | null = null;
  for (const r of regions) if (Math.hypot(r.x - x, r.y - y) < r.r && (!best || r.r < best.r)) best = r;
  return best;
}

// Which way a seat looks. A bench set down by the map faces something worth
// sitting for: the stage of a venue, the water when it is close, its town's
// square, or the water a little further off. Shared so the rule can be tested.

import { TILE } from '../constants';
import { isWaterTile, type WorldMap } from './mapgen';

/** How far (tiles) a bench looks for water, and how near water wins over a town square. */
const SEE_WATER = 7;
const BY_WATER = 3;

/** The direction (map px, not normalised) a bench at (px, py) looks along, or
 * null when nothing nearby calls for one. Venue benches look straight at the
 * centre; the others keep to the four ways of the tile grid. */
export function benchFacing(map: WorldMap, px: number, py: number): { dx: number; dy: number } | null {
  const venue = map.towns.find((t) => t.venue && Math.hypot(px - t.x, py - t.y) < t.r);
  if (venue) return { dx: venue.x - px, dy: venue.y - py };
  const snap = (dx: number, dy: number) => (Math.abs(dx) > Math.abs(dy) ? { dx: Math.sign(dx), dy: 0 } : { dx: 0, dy: Math.sign(dy) || 1 });
  // the pull of the water around: nearer water pulls harder
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  let wx = 0;
  let wy = 0;
  let near = Infinity;
  for (let y = ty - SEE_WATER; y <= ty + SEE_WATER; y++) for (let x = tx - SEE_WATER; x <= tx + SEE_WATER; x++) {
    if (x < 0 || y < 0 || x >= map.w || y >= map.h || !isWaterTile(map.tiles[y * map.w + x])) continue;
    const ox = ((x + 0.5) * TILE - px) / TILE;
    const oy = ((y + 0.5) * TILE - py) / TILE;
    const d = Math.hypot(ox, oy);
    if (d > SEE_WATER || d < 0.01) continue;
    near = Math.min(near, d);
    wx += ox / d ** 3;
    wy += oy / d ** 3;
  }
  const water = wx || wy ? snap(wx, wy) : null;
  if (water && near <= BY_WATER) return water;
  const town = map.towns.find((t) => Math.hypot(px - t.x, py - t.y) < t.r);
  if (town && (town.x !== px || town.y !== py)) return snap(town.x - px, town.y - py);
  return water;
}

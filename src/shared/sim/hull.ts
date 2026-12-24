// The room a rowing boat needs. It turns on the spot, so its middle keeps half
// a boat's length from land, piers, decks and rocks: whichever way it points,
// neither end of it goes into them.
import { TILE } from '../constants';
import { NODE_KINDS, NODE_REACH, boxClosest, isWaterTile, nodeTurn, type NodeSpawn, type WorldMap } from '../world/mapgen';

/** From a boat's middle to its bow and to its stern (px). The narrowest waters are two tiles wide: it still gets through. */
export const BOAT_HULL = 31;

/** A boat boarded where it lay close to a pier floats clear of it this fast (px/s). */
export const BOAT_DRIFT = 60;

/** How far off the nearest solid thing is (px, BOAT_HULL at most) and which way leads straight off it. */
export interface HullGap {
  gap: number;
  dx: number;
  dy: number;
}

/**
 * What lies closest around a boat's middle at (x,y): land and piers, the props
 * among `nodes` (a deck's pallets, rocks on the shore) and `round` things (a
 * shipwreck's hull).
 */
export function hullGap(map: WorldMap, nodes: Iterable<NodeSpawn>, x: number, y: number, round: { x: number; y: number; r: number }[] = []): HullGap {
  const best: HullGap = { gap: BOAT_HULL, dx: 0, dy: 0 };
  const near = (px: number, py: number, r = 0) => {
    const d = Math.hypot(x - px, y - py);
    if (d - r >= best.gap) return;
    best.gap = d - r;
    best.dx = d > 0 ? (x - px) / d : 0;
    best.dy = d > 0 ? (y - py) / d : 0;
  };
  for (let ty = Math.floor((y - BOAT_HULL) / TILE); ty <= Math.floor((y + BOAT_HULL) / TILE); ty++) {
    for (let tx = Math.floor((x - BOAT_HULL) / TILE); tx <= Math.floor((x + BOAT_HULL) / TILE); tx++) {
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || isWaterTile(map.tiles[ty * map.w + tx])) continue;
      near(Math.max(tx * TILE, Math.min(x, (tx + 1) * TILE)), Math.max(ty * TILE, Math.min(y, (ty + 1) * TILE)));
    }
  }
  for (const n of nodes) {
    const k = NODE_KINDS[n.kind];
    if (!k?.radius && !k?.half) continue;
    if (k.half) {
      // a pallet: its square top reaches out over the water past the land it lies on
      const c = Math.cos(nodeTurn(n));
      const s = Math.sin(nodeTurn(n));
      const lx = Math.max(-k.half, Math.min(k.half, (x - n.x) * c - (y - n.y) * s));
      const ly = Math.max(-k.half, Math.min(k.half, (x - n.x) * s + (y - n.y) * c));
      near(n.x + lx * c + ly * s, n.y - lx * s + ly * c);
    } else if (k.box) {
      const c = boxClosest(n, x, y);
      near(c.x, c.y);
    } else near(n.x, n.y, k.radius);
  }
  for (const c of round) near(c.x, c.y, c.r);
  return best;
}

/** The standing props that can matter to a boat put down at (x,y). */
export function hullNodes(map: WorldMap, alive: (id: number) => boolean, x: number, y: number): NodeSpawn[] {
  const reach = BOAT_HULL * 2 + NODE_REACH;
  return map.nodes.filter((n) => Math.abs(n.x - x) < reach && Math.abs(n.y - y) < reach && alive(n.id));
}

/** The spot nearest (x,y) where the hull has `room` px around it (as near to that as it gets): off one thing after another. */
export function hullClear(gapAt: (x: number, y: number) => HullGap, x: number, y: number, room = BOAT_HULL): { x: number; y: number } {
  for (let k = 0; k < 6; k++) {
    const g = gapAt(x, y);
    if (g.gap >= room - 0.01) break;
    x += g.dx * (room - g.gap);
    y += g.dy * (room - g.gap);
  }
  return { x, y };
}

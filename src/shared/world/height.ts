// Terrain height helpers shared by the simulation (movement between levels)
// and the 3D renderer (where things stand). Heights are in tile units.

import { TILE } from '../constants';
import { T, isWaterTile, type WorldMap } from './mapgen';

export const LEVEL_H = 1.6;      // height of one terrace step
export const WATER_Y = 0;        // water surface
export const SEABED_Y = -0.9;

/** Base surface height of a tile type at level 0. */
export function baseHeight(t: number): number {
  if (t === T.DEEP) return SEABED_Y;
  if (t === T.WATER || t === T.SWAMP_WATER) return -0.45;
  if (t === T.SAND) return 0.16;
  if (t === T.PLANK) return 0.34;
  if (t === T.SWAMP) return 0.14;
  return 0.3;
}

export function tileIndex(map: WorldMap, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return -1;
  return ty * map.w + tx;
}

/** Height at the four corners of a tile: [nw, ne, se, sw]. Ramps slope down towards their direction. */
export function tileCorners(map: WorldMap, tx: number, ty: number): [number, number, number, number] {
  const i = tileIndex(map, tx, ty);
  if (i < 0) return [SEABED_Y, SEABED_Y, SEABED_Y, SEABED_Y];
  const t = map.tiles[i];
  const top = baseHeight(t) + (isWaterTile(t) ? 0 : map.elev[i] * LEVEL_H);
  const r = map.ramp[i];
  if (!r) return [top, top, top, top];
  const low = top - LEVEL_H;
  switch (r) {
    case 1: return [low, low, top, top];   // lower towards north
    case 2: return [top, low, low, top];   // east
    case 3: return [top, top, low, low];   // south
    default: return [low, top, top, low];  // west
  }
}

/** Ground height under a point given in simulation pixels. */
export function groundAt(map: WorldMap, px: number, py: number): number {
  const fx = px / TILE;
  const fy = py / TILE;
  const tx = Math.floor(fx);
  const ty = Math.floor(fy);
  const [nw, ne, se, sw] = tileCorners(map, tx, ty);
  const u = fx - tx;
  const v = fy - ty;
  const top = nw + (ne - nw) * u;
  const bottom = sw + (se - sw) * u;
  return top + (bottom - top) * v;
}

/** Level span a walker on this tile can step to: ramps join two levels. */
export function levelSpan(map: WorldMap, px: number, py: number): [number, number] {
  const i = tileIndex(map, Math.floor(px / TILE), Math.floor(py / TILE));
  if (i < 0) return [0, 0];
  const t = map.tiles[i];
  if (isWaterTile(t)) return [0, 0];
  const L = map.elev[i];
  return map.ramp[i] ? [L - 1, L] : [L, L];
}

/**
 * Number of probe points around (x,y) that sit on a level the walker coming
 * from (fx,fy) cannot reach without climbing a cliff.
 */
export function cliffConflicts(map: WorldMap, fx: number, fy: number, x: number, y: number, r: number): number {
  const [lo, hi] = levelSpan(map, fx, fy);
  const k = r * 0.75;
  let bad = 0;
  const probes = [x, y, x + k, y, x - k, y, x, y + k, x, y - k];
  for (let p = 0; p < probes.length; p += 2) {
    const [a, b] = levelSpan(map, probes[p], probes[p + 1]);
    if (b < lo || a > hi) bad++;
  }
  return bad;
}

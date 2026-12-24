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
  // a ramp spans `len` tiles; segment 0 is the upper edge tile, later
  // segments lie on the lower level and are raised part of the way
  const dir = r & 7;
  const seg = (r >> 3) & 3;
  const len = Math.max(1, (r >> 5) & 3);
  const upper = baseHeight(t) + (seg === 0 ? map.elev[i] : map.elev[i] + 1) * LEVEL_H;
  const hi = upper - (LEVEL_H * seg) / len;
  const low = upper - (LEVEL_H * (seg + 1)) / len;
  switch (dir) {
    case 1: return [low, low, hi, hi];   // lower towards north
    case 2: return [hi, low, low, hi];   // east
    case 3: return [hi, hi, low, low];   // south
    default: return [low, hi, hi, low];  // west
  }
}

function tileAt(map: WorldMap, px: number, py: number): number {
  const i = tileIndex(map, Math.floor(px / TILE), Math.floor(py / TILE));
  return i < 0 ? T.DEEP : map.tiles[i];
}

/** Ground height under a point given in simulation pixels. */
export function groundAt(map: WorldMap, px: number, py: number): number {
  const fx = px / TILE;
  const fy = py / TILE;
  const tx = Math.floor(fx);
  const ty = Math.floor(fy);
  const i = tileIndex(map, tx, ty);
  if (i >= 0 && !map.ramp[i]) return baseHeight(map.tiles[i]) + (isWaterTile(map.tiles[i]) ? 0 : map.elev[i] * LEVEL_H); // flat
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
  const r = map.ramp[i];
  if (!r) return [L, L];
  return (r >> 3) & 3 ? [L, L + 1] : [L - 1, L];
}

/** Highest step (tile units) a walker can climb; anything taller is a wall,
 * while stepping down any height is a fall. */
export const MAX_STEP = 0.5;

/** Height a walker stands at: ground, but never below the water surface. */
export function standHeight(map: WorldMap, px: number, py: number): number {
  return Math.max(WATER_Y, groundAt(map, px, py));
}

/**
 * True when moving a walker of radius r from (fx,fy) to (x,y) would climb a
 * step taller than MAX_STEP. Only the feet and a point just ahead in the
 * direction of travel are tested: walls beside the walker never hold it, so
 * it can walk up a ramp hugging the cliff or slide along a cliff top.
 * Going down is allowed.
 */
export function climbTooHigh(map: WorldMap, fx: number, fy: number, x: number, y: number, r: number, lift?: (x: number, y: number) => number): boolean {
  // piers stand too high above the water to climb out onto: swim to the beach
  if (isWaterTile(tileAt(map, fx, fy)) && tileAt(map, x, y) === T.PLANK) return true;
  // heights include what one stands on (furniture), when given
  const H = lift ? (px: number, py: number) => standHeight(map, px, py) + lift(px, py) : (px: number, py: number) => standHeight(map, px, py);
  const feet = H(fx, fy);
  if (standHeight(map, x, y) - feet > MAX_STEP) return true;
  // a point just ahead must not be a wall above the feet (keeps the body out
  // of cliff faces); compared with the feet, so overhanging a drop and then
  // coming back over the ground one stands on is never a climb
  const dx = x - fx;
  const dy = y - fy;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return false;
  const k = (r * 0.6) / d;
  const ax = x + dx * k;
  const ay = y + dy * k;
  if (isWaterTile(tileAt(map, fx, fy)) && tileAt(map, ax, ay) === T.PLANK) return true;
  return H(ax, ay) - feet > MAX_STEP + (LEVEL_H / 3) * ((r * 0.6 + d) / TILE) && standHeight(map, ax, ay) - feet > MAX_STEP;
}

/**
 * Cost-free height test for path finding between two tile centres: false if
 * a walker cannot get from a to b (b is a wall taller than a ramp step).
 */
export function stepOk(map: WorldMap, ax: number, ay: number, bx: number, by: number): boolean {
  return standHeight(map, bx, by) - standHeight(map, ax, ay) <= 0.75;
}

/** The shoes' reach from a character's centre (forward, sideways), per unit of character size. */
const FOOT_REACH: [number, number][] = [[0.115, 0], [-0.075, 0], [0, 0.12], [0, -0.12], [0.1, 0.09], [0.1, -0.09], [-0.06, 0.09], [-0.06, -0.09]];

/**
 * How far to raise a character standing at (px,py) facing `face` so that no
 * shoe sinks into a slope: the highest ground under its feet above `base`.
 * Only slopes count (anything taller than a ramp can raise a shoe is a cliff
 * edge beside it); flat ground away from ramps costs nothing.
 */
export function footLift(m: WorldMap, px: number, py: number, face: number, base: number, size: number): number {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  let near = false;
  for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = tx + dx;
    const y = ty + dy;
    if (x >= 0 && y >= 0 && x < m.w && y < m.h && m.ramp[y * m.w + x]) { near = true; break; }
  }
  if (!near) return 0;
  const c = Math.cos(face) * size * TILE;
  const s = Math.sin(face) * size * TILE;
  let lift = 0;
  for (const [a, b] of FOOT_REACH) {
    const d = groundAt(m, px + c * a - s * b, py + s * a + c * b) - base;
    if (d > lift && d < 0.25) lift = d;
  }
  return lift;
}

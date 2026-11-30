// Line of sight and shot heights. Bullets fly level at chest height above the
// shooter's feet: cliffs, ramps rising above that height, walls, houses and
// tree trunks or rocks stop them, and they only hit bodies standing on about
// the same level. Sight uses the same blockers between two pairs of eyes.

import { NODE_KINDS, isSolidTile } from '../world/mapgen';
import { groundAt, standHeight } from '../world/height';
import { structShape, type World } from './world';

/** Bullets travel this far (tiles) above the shooter's feet. */
export const SHOT_Z = 0.75;
/** Eye height (tiles) above the feet. */
export const EYE_Z = 1.05;
/** A bullet hits bodies whose feet are within this height of the shooter's feet. */
export const SAME_LEVEL = 0.8;

export function feetZ(w: World, x: number, y: number): number {
  // up on furniture counts
  return standHeight(w.map, x, y) + w.furnTop(x, y, 0);
}

/** True when a bullet fired from feet height fz can strike a body standing at (x,y). */
export function bodyCovers(w: World, x: number, y: number, fz: number): boolean {
  return Math.abs(feetZ(w, x, y) - fz) <= SAME_LEVEL;
}

function segCircle(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, r: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / l2));
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r ? t : -1;
}

function segRect(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, hw: number, hh: number): boolean {
  // slab test
  let t0 = 0;
  let t1 = 1;
  const d = [x2 - x1, y2 - y1];
  const o = [x1 - cx, y1 - cy];
  const h = [hw, hh];
  for (let i = 0; i < 2; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (Math.abs(o[i]) > h[i]) return false;
      continue;
    }
    let a = (-h[i] - o[i]) / d[i];
    let b = (h[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * First point where something moving from (x1,y1,z1) to (x2,y2,z2) (z in
 * tiles) hits terrain, a wall tile, a tall resource node or a house wall.
 * Returns null when the path is clear. Structures other than houses are
 * left to the caller (bullets damage turrets they hit).
 */
export function rayBlock(w: World, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): { x: number; y: number } | null {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(len / 8));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    const z = z1 + (z2 - z1) * t;
    if (isSolidTile(w.tileAt(x, y)) || groundAt(w.map, x, y) > z) return { x, y };
  }
  // trunks and rocks
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  for (const id of w.gridQuery(w.nodeGrid, mx, my, len / 2 + 30)) {
    const n = w.map.nodes[id - 1];
    const kind = NODE_KINDS[n.kind];
    if (!kind.radius || !w.nodeAlive(id)) continue;
    const t = segCircle(x1, y1, x2, y2, n.x, n.y, kind.radius * 0.8);
    if (t < 0) continue;
    const top = groundAt(w.map, n.x, n.y) + (kind.height ?? 3);
    if (z1 + (z2 - z1) * t < top) return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };
  }
  // house walls (unless both ends are inside the same house)
  for (const id of w.gridQuery(w.structGrid, mx, my, len / 2 + 100)) {
    const s = w.structs.get(id);
    if (!s?.house) continue;
    const sh = structShape(s);
    if (!sh || sh.type !== 'house') continue;
    const in1 = Math.abs(x1 - s.x) < sh.w / 2 && Math.abs(y1 - s.y) < sh.h / 2;
    const in2 = Math.abs(x2 - s.x) < sh.w / 2 && Math.abs(y2 - s.y) < sh.h / 2;
    if (in1 && in2) continue;
    if (in1 !== in2 || segRect(x1, y1, x2, y2, s.x, s.y, sh.w / 2, sh.h / 2)) return { x: s.x, y: s.y };
  }
  return null;
}

/** Can an observer at (ax,ay) see a body at (bx,by)? Eye to eye or eye to feet. */
export function canSee(w: World, ax: number, ay: number, bx: number, by: number): boolean {
  const za = feetZ(w, ax, ay) + EYE_Z;
  const zb = feetZ(w, bx, by);
  if (!rayBlock(w, ax, ay, za, bx, by, zb + EYE_Z)) return true;
  return !rayBlock(w, ax, ay, za, bx, by, zb + 0.35);
}

/** Would a level shot from (ax,ay) reach and strike a body at (bx,by)? */
export function shotClear(w: World, ax: number, ay: number, bx: number, by: number): boolean {
  const fz = feetZ(w, ax, ay);
  if (!bodyCovers(w, bx, by, fz)) return false;
  return !rayBlock(w, ax, ay, fz + SHOT_Z, bx, by, fz + SHOT_Z);
}

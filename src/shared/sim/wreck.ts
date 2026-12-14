// The shipwreck event. Every hour a wrecked ship drifts onto a beach somewhere
// on the islands: everyone is told and it shows on the map. Its three crates
// open five minutes after it lands; after half an hour it sinks with whatever
// is left in them. No guards (that's the helicopter's thing).

import { SURFACE_H, TILE } from '../constants';
import { Biome, ISLANDS, T, isSolidTile, isWaterTile } from '../world/mapgen';
import type { World } from './world';

/** seconds until the crates open */
export const WRECK_LOCK = 300;
/** seconds the wreck stays before it sinks */
export const WRECK_STAY = 1800;
/** hull length along its axis (px) */
export const WRECK_LEN = 9 * TILE;

export interface WreckState {
  id: number;
  /** middle of the hull (px); it lies along `rot`, its keel toward the sea */
  x: number;
  y: number;
  rot: number;
  /** which way the sea is (unit vector) */
  sx: number;
  sy: number;
  until: number;
  /** where it is, for the notices: the island's name */
  place: string;
  /** solid circles along the keel (px) */
  hull: { x: number; y: number; r: number }[];
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * A beach for the wreck: a sand tile on an island's outer shore (open sea
 * straight out from it, not a lake or a lagoon), not in a town, a fenced-off
 * reserve or on an islet only a boat reaches, with dry ground behind it for
 * the crates. Returns null if none turns up.
 */
export function findWreckSpot(w: World): { x: number; y: number; sx: number; sy: number; crates: { x: number; y: number }[] } | null {
  const m = w.map;
  const H = Math.min(m.h, SURFACE_H);
  const at = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= m.w || ty >= H ? T.DEEP : (m.tiles[ty * m.w + tx] as T));
  const dry = (tx: number, ty: number) => {
    const t = at(tx, ty);
    return !isWaterTile(t) && !isSolidTile(t) && t !== T.DEEP;
  };
  const gated = m.regions.filter((r) => r.r <= 26 * TILE && m.gates.some((g) => Math.hypot(g.x - r.x, g.y - r.y) < r.r + 3 * TILE));
  for (let i = 0; i < 3000; i++) {
    const tx = w.rng.int(12, m.w - 13);
    const ty = w.rng.int(12, H - 13);
    if (at(tx, ty) !== T.SAND) continue;
    for (const [dx, dy] of DIRS) {
      // open sea straight out: water for 12 tiles, the far end out in the ocean
      let ok = true;
      for (let k = 1; k <= 12 && ok; k++) ok = isWaterTile(at(tx + dx * k, ty + dy * k)) || at(tx + dx * k, ty + dy * k) === T.DEEP;
      if (!ok || m.biome[(ty + dy * 12) * m.w + tx + dx * 12] !== Biome.OCEAN) continue;
      // dry land behind it for the crates: along the shore and a step inland
      const ax = -dy;
      const ay = dx;
      const spots: { x: number; y: number }[] = [];
      for (const s of [0, 2, -2]) {
        const cx = tx - dx + ax * s;
        const cy = ty - dy + ay * s;
        if (!dry(cx, cy)) continue;
        const px = (cx + 0.5) * TILE;
        const py = (cy + 0.5) * TILE;
        if (!w.blocked(px, py, 14, null)) spots.push({ x: px, y: py });
      }
      if (spots.length < 2) continue;
      const x = (tx + 0.5 + dx * 1.6) * TILE;
      const y = (ty + 0.5 + dy * 1.6) * TILE;
      if (w.townAt(x, y) || w.onBoatIsland((tx + 0.5) * TILE, (ty + 0.5) * TILE)) continue;
      if (gated.some((r) => Math.hypot(r.x - x, r.y - y) < r.r + 2 * TILE)) continue;
      return { x, y, sx: dx, sy: dy, crates: spots };
    }
  }
  return null;
}

/** The island a point is on, for the notices (the smaller region wins where they overlap). */
export function placeName(w: World, x: number, y: number): string {
  let best: { name: string; r: number } | null = null;
  for (const r of w.map.regions) if (Math.hypot(r.x - x, r.y - y) < r.r && (!best || r.r < best.r)) best = r;
  if (best) return best.name;
  // most beaches lie outside the named places: then the island whose outline is closest
  const tx = x / TILE;
  const ty = y / TILE;
  let isl = '';
  let e = 1.6;
  for (const d of ISLANDS) {
    for (const [cx, cy, rx, ry, rot] of d.parts) {
      const c = Math.cos(rot);
      const sn = Math.sin(rot);
      const dx = tx - cx;
      const dy = ty - cy;
      const v = Math.hypot((dx * c + dy * sn) / rx, (-dx * sn + dy * c) / ry);
      if (v < e) { e = v; isl = d.name; }
    }
  }
  return isl;
}

/** Lay a wreck on the beach found: the hull along the shore, slightly askew. */
export function makeWreck(w: World, spot: { x: number; y: number; sx: number; sy: number }, now: number): WreckState {
  const rot = Math.atan2(spot.sx, -spot.sy) + w.rng.range(-0.25, 0.25);
  const ax = Math.cos(rot);
  const ay = Math.sin(rot);
  const hull: WreckState['hull'] = [];
  for (const [k, r] of [[-0.42, 26], [-0.21, 34], [0, 36], [0.21, 34], [0.42, 24]] as const) {
    hull.push({ x: spot.x + ax * WRECK_LEN * k, y: spot.y + ay * WRECK_LEN * k, r });
  }
  return { id: w.newId(), x: spot.x, y: spot.y, rot, sx: spot.sx, sy: spot.sy, until: now + WRECK_STAY, place: placeName(w, spot.x, spot.y), hull };
}

/** Whether a circle at (x, y) touches the wreck's hull. */
export function hitsWreck(wr: WreckState | null, x: number, y: number, r: number): boolean {
  if (!wr) return false;
  if (Math.abs(wr.x - x) > WRECK_LEN || Math.abs(wr.y - y) > WRECK_LEN) return false;
  for (const c of wr.hull) {
    const dx = c.x - x;
    const dy = c.y - y;
    const rr = c.r + r;
    if (dx * dx + dy * dy < rr * rr) return true;
  }
  return false;
}

// Tile A* for creatures: respects cliffs (only ramps lead up), water, wall
// tiles and towns. Searches are capped; when the goal can't be reached in the
// budget the path leads to the closest tile found, so chasers still close in.

import { TILE } from '../constants';
import { NODE_KINDS, T, boxTiles, isSolidTile, isWaterTile } from '../world/mapgen';
import { MAX_STEP, stepOk } from '../world/height';
import type { World } from './world';

interface Scratch {
  g: Float32Array;
  from: Int32Array;
  stamp: Int32Array;
  closed: Int32Array;
  run: number;
  heavy: Uint8Array; // tiles holding a trunk or rock: passable but costly
  town: Uint8Array;  // 1 = inside a town (creatures stay out)
}
const scratch = new WeakMap<World, Scratch>();

function getScratch(w: World): Scratch {
  let s = scratch.get(w);
  if (s) return s;
  const n = w.map.w * w.map.h;
  s = { g: new Float32Array(n), from: new Int32Array(n), stamp: new Int32Array(n), closed: new Int32Array(n), run: 0, heavy: new Uint8Array(n), town: new Uint8Array(n) };
  for (const node of w.map.nodes) {
    const k = NODE_KINDS[node.kind];
    if (!k.radius || (k.height ?? 3) <= MAX_STEP) continue;
    // (a hut or a drying rack: every tile under it)
    for (const [tx, ty] of boxTiles(node)) if (tx >= 0 && ty >= 0 && tx < w.map.w && ty < w.map.h) s.heavy[ty * w.map.w + tx] = 1;
  }
  for (const t of w.map.towns) {
    const r = Math.ceil(t.r / TILE) + 1;
    const cx = Math.floor(t.x / TILE);
    const cy = Math.floor(t.y / TILE);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= w.map.w || y >= w.map.h) continue;
      if (Math.hypot((x + 0.5) * TILE - t.x, (y + 0.5) * TILE - t.y) < t.r) s.town[y * w.map.w + x] = 1;
    }
  }
  scratch.set(w, s);
  return s;
}

/** Forget what was worked out from the map (the map editor changed it). */
export function forgetPaths(w: World) {
  scratch.delete(w);
}

export interface PathOpts {
  swim: boolean;
  maxNodes?: number;
}

export function tilePassable(w: World, i: number, swim: boolean): boolean {
  const t = w.map.tiles[i];
  if (isSolidTile(t)) return false;
  if (t === T.DEEP && !swim) return false;
  if (!swim && isWaterTile(t)) return false;
  return !getScratch(w).town[i];
}

/** Path of tile-centre waypoints (px) from (sx,sy) towards (gx,gy), or null. */
export function findPath(w: World, sx: number, sy: number, gx: number, gy: number, opts: PathOpts): { x: number; y: number }[] | null {
  const m = w.map;
  const W = m.w;
  const s = getScratch(w);
  const run = ++s.run;
  const stx = Math.floor(sx / TILE);
  const sty = Math.floor(sy / TILE);
  const gtx = Math.floor(gx / TILE);
  const gty = Math.floor(gy / TILE);
  if (stx < 0 || sty < 0 || stx >= W || sty >= m.h) return null;
  const start = sty * W + stx;
  const goal = gty * W + gtx;
  const h = (i: number) => {
    const dx = Math.abs((i % W) - gtx);
    const dy = Math.abs(Math.floor(i / W) - gty);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
  };
  // binary heap of [f, index]
  const heapF: number[] = [];
  const heapI: number[] = [];
  const push = (f: number, i: number) => {
    let k = heapF.length;
    heapF.push(f);
    heapI.push(i);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p] <= f) break;
      heapF[k] = heapF[p];
      heapI[k] = heapI[p];
      k = p;
    }
    heapF[k] = f;
    heapI[k] = i;
  };
  const pop = (): number => {
    const top = heapI[0];
    const lf = heapF.pop()!;
    const li = heapI.pop()!;
    const n = heapF.length;
    if (n) {
      let k = 0;
      for (;;) {
        const a = 2 * k + 1;
        if (a >= n) break;
        const b = a + 1;
        const c = b < n && heapF[b] < heapF[a] ? b : a;
        if (heapF[c] >= lf) break;
        heapF[k] = heapF[c];
        heapI[k] = heapI[c];
        k = c;
      }
      heapF[k] = lf;
      heapI[k] = li;
    }
    return top;
  };
  s.g[start] = 0;
  s.stamp[start] = run;
  s.from[start] = -1;
  push(h(start), start);
  let best = start;
  let bestH = h(start);
  let expanded = 0;
  const max = opts.maxNodes ?? 5000;
  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  while (heapF.length && expanded < max) {
    const cur = pop();
    if (s.closed[cur] === run) continue;
    s.closed[cur] = run;
    expanded++;
    if (cur === goal) {
      best = cur;
      break;
    }
    const hc = h(cur);
    if (hc < bestH) {
      bestH = hc;
      best = cur;
    }
    const cx = cur % W;
    const cy = Math.floor(cur / W);
    const px = (cx + 0.5) * TILE;
    const py = (cy + 0.5) * TILE;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= m.h) continue;
      const ni = ny * W + nx;
      if (s.closed[ni] === run) continue;
      if (ni !== goal && !tilePassable(w, ni, opts.swim)) continue;
      const qx = (nx + 0.5) * TILE;
      const qy = (ny + 0.5) * TILE;
      if (!stepOk(m, px, py, qx, qy)) continue;
      if (d >= 4) {
        // no corner cutting
        const a = cy * W + nx;
        const b = ny * W + cx;
        if (!tilePassable(w, a, opts.swim) || !tilePassable(w, b, opts.swim)) continue;
        if (!stepOk(m, px, py, (nx + 0.5) * TILE, py) || !stepOk(m, px, py, px, (ny + 0.5) * TILE)) continue;
      }
      const g = s.g[cur] + (d >= 4 ? 1.414 : 1) + (s.heavy[ni] ? 2.5 : 0);
      if (s.stamp[ni] === run && g >= s.g[ni]) continue;
      s.stamp[ni] = run;
      s.g[ni] = g;
      s.from[ni] = cur;
      push(g + h(ni), ni);
    }
  }
  if (best === start) return null;
  const out: { x: number; y: number }[] = [];
  for (let i = best; i !== start && i >= 0; i = s.from[i]) out.push({ x: ((i % W) + 0.5) * TILE, y: (Math.floor(i / W) + 0.5) * TILE });
  out.reverse();
  if (best === goal && out.length) out[out.length - 1] = { x: gx, y: gy };
  return out;
}

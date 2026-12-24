import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { BOAT_SPEED, TICK_DT, TILE } from '../src/shared/constants';
import { createWorld } from '../src/shared/sim';
import { BOAT_HULL, hullGap } from '../src/shared/sim/hull';
import { placeProblem } from '../src/shared/sim/placement';
import type { Player, World } from '../src/shared/sim/world';
import { T, isWaterTile } from '../src/shared/world/mapgen';

function setup() {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: '사공', skin: 'player_orange', pid: 'row-1' });
  p.god = true;
  return { w, p };
}
const water = (w: World, x: number, y: number) => isWaterTile(w.tileAt(x, y));
/** How deep (px) the boat's outline, the way it points now, reaches into land or a pier. */
function sunkIn(w: World, p: Player): number {
  let deep = 0;
  const c = Math.cos(p.face);
  const s = Math.sin(p.face);
  // along the hull: its half width there (the model's own shape)
  for (const [at, half] of [[34.4, 0], [32, 4], [26, 11], [19, 15], [10, 17.5], [0, 18], [-10, 17.5], [-19, 15], [-26, 11], [-32, 4], [-34.4, 0]]) {
    for (const side of [-1, 0, 1]) {
      const x = p.x + c * at - s * half * side;
      const y = p.y + s * at + c * half * side;
      if (water(w, x, y)) continue;
      const tx = Math.floor(x / TILE) * TILE;
      const ty = Math.floor(y / TILE) * TILE;
      deep = Math.max(deep, Math.min(x - tx, tx + TILE - x, y - ty, ty + TILE - y));
    }
  }
  return deep;
}
function board(w: World, p: Player) {
  const b = [...w.structs.values()].find((s) => s.pub === 1)!;
  p.x = b.x;
  p.y = b.y - 32;
  w.handle(p.id, { t: 'act', a: 'board', id: b.id });
  expect(p.inBoat).toBe(true);
  return { x: b.x, y: b.y };
}
const steps = (w: World, p: Player, secs: number, mx: number, my: number, each?: () => void) => {
  p.input.mx = mx;
  p.input.my = my;
  for (let i = 0; i < secs / TICK_DT; i++) {
    w.step(TICK_DT);
    each?.();
  }
  p.input.mx = p.input.my = 0;
};

describe('a rowing boat', () => {
  it('floats clear of the pier it was tied up at, and then points any way without its bow in it', () => {
    const { w, p } = setup();
    const at = board(w, p);
    steps(w, p, 1, 0, 0);
    // a little way off the pier, no more
    expect(w.hullGapAt(p.x, p.y).gap).toBeGreaterThan(BOAT_HULL - 1);
    expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeLessThan(24);
    for (let a = 0; a < 32; a++) {
      p.face = (a / 32) * Math.PI * 2;
      expect(sunkIn(w, p), `facing ${a}/32`).toBeLessThan(5);
    }
  });

  it('never goes into a pier or the shore, whichever way the stick is held, and always gets away again', () => {
    const { w, p } = setup();
    board(w, p);
    steps(w, p, 1, 0, 0);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 60; k++) {
      const a = rnd() * Math.PI * 2;
      steps(w, p, 1.5, Math.cos(a), Math.sin(a), () => {
        expect(p.inBoat).toBe(true);
        expect(water(w, p.x, p.y)).toBe(true);
        expect(w.hullGapAt(p.x, p.y).gap).toBeGreaterThan(BOAT_HULL - 1);
        expect(sunkIn(w, p)).toBeLessThan(5);
      });
      // straight away from whatever is closest: it goes at once, and at full speed
      const g = w.hullGapAt(p.x, p.y);
      if (g.gap < BOAT_HULL - 0.001) {
        const from = { x: p.x, y: p.y };
        steps(w, p, 0.25, g.dx, g.dy);
        expect(Math.hypot(p.x - from.x, p.y - from.y)).toBeGreaterThan(BOAT_SPEED * 0.25 * 0.5);
      }
    }
  });

  it('slides along a pier instead of stopping at it', () => {
    const { w, p } = setup();
    board(w, p);
    steps(w, p, 1, 0, 0);
    // the way along the pier: across the way straight off it
    const g = hullGap(w.map, [], p.x, p.y);
    const pier = w.hullGapAt(p.x, p.y - 1).gap < w.hullGapAt(p.x, p.y + 1).gap ? -1 : 1;
    expect(g.gap).toBeGreaterThan(BOAT_HULL - 1);
    const from = p.x;
    steps(w, p, 0.4, -0.7, 0.7 * pier);
    expect(from - p.x).toBeGreaterThan(BOAT_SPEED * 0.4 * 0.5);
  });

  it('gets its rower off onto the pier it came up to, and is boarded again from there', () => {
    const { w, p } = setup();
    board(w, p);
    steps(w, p, 1, 0, 0);
    steps(w, p, 0.5, 0, -1);
    w.handle(p.id, { t: 'act', a: 'boat' });
    expect(p.inBoat).toBe(false);
    expect(water(w, p.x, p.y)).toBe(false);
    const b = [...w.structs.values()].find((s) => s.pub === 1)!;
    expect(w.hullGapAt(b.x, b.y).gap).toBeGreaterThan(BOAT_HULL - 1);
    w.handle(p.id, { t: 'act', a: 'board', id: b.id });
    expect(p.inBoat).toBe(true);
  });

  it('passes through waters two tiles wide, and one left in a narrower ditch is not stuck there', () => {
    const { w, p } = setup();
    const m = w.map;
    const W = m.w;
    board(w, p);
    // open sea, far from everything
    const X = 640;
    const Y = 960;
    const saved: [number, number][] = [];
    const put = (x: number, y: number, t: number) => {
      saved.push([y * W + x, m.tiles[y * W + x]]);
      m.tiles[y * W + x] = t;
    };
    try {
      for (let y = Y - 8; y <= Y + 8; y++) for (let x = X - 14; x <= X + 14; x++) expect(isWaterTile(m.tiles[y * W + x])).toBe(true);
      // two banks with a channel of two tiles between them
      for (let x = X - 4; x <= X + 4; x++) for (const y of [Y - 3, Y - 2, Y + 1, Y + 2]) put(x, y, T.ROCK);
      p.x = (X - 8) * TILE;
      p.y = (Y + 0.3) * TILE; // not quite in line with it
      steps(w, p, 7, 1, 0, () => expect(sunkIn(w, p)).toBeLessThan(5));
      expect(p.x).toBeGreaterThan((X + 8) * TILE);
      // the same, one tile wide: it can't get in ...
      for (let x = X - 4; x <= X + 4; x++) put(x, Y, T.ROCK);
      p.x = (X - 8) * TILE;
      p.y = (Y - 0.5) * TILE;
      steps(w, p, 5, 1, 0);
      expect(p.x).toBeLessThan((X - 4) * TILE);
      // ... but one that lies in there rows out
      p.x = X * TILE;
      p.y = (Y - 0.5) * TILE;
      steps(w, p, 6, -1, 0);
      expect(p.x).toBeLessThan((X - 5) * TILE);
      expect(p.inBoat).toBe(true);
    } finally {
      for (const [i, t] of saved.reverse()) m.tiles[i] = t;
    }
  });

  it('is put down with room around it, and one an older save left in a pier floats clear', () => {
    const { w, p } = setup();
    const home = w.map.boats[0];
    const ctx = {
      map: w.map, structs: [], pid: p.pid, team: '', inside: 0, px: home.x, py: home.y - 40,
      townAt: () => false, nodeAlive: () => true, getStruct: () => undefined,
    };
    // the pier is half a tile north of the public boat
    expect(placeProblem(ctx, 'boat', home.x, home.y, 0)).toContain('부두');
    expect(placeProblem(ctx, 'boat', home.x, home.y + 20, 0)).toBeNull();
    // saved with its bow in the pier
    const id = w.newId();
    w.addStruct({ id, kind: 'boat', x: home.x - 60, y: home.y - 8, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100, face: -Math.PI / 2 });
    const again = createWorld({ ...DEFAULT_CONFIG }, JSON.parse(JSON.stringify(w.serialize())));
    const b = again.structs.get(id)!;
    expect(again.hullGapAt(b.x, b.y).gap).toBeGreaterThan(BOAT_HULL - 1);
    expect(water(again, b.x, b.y)).toBe(true);
    expect(Math.hypot(b.x - (home.x - 60), b.y - (home.y - 8))).toBeLessThan(40);
  });
});

import { describe, expect, it } from 'vitest';
import { TILE } from '../src/shared/constants';
import { placeCtx } from '../src/shared/sim/actions';
import { growTimeFor } from '../src/shared/sim/farm';
import { count } from '../src/shared/sim/inventory';
import { sowProblem, sowSpot } from '../src/shared/sim/placement';
import type { Struct } from '../src/shared/sim/types';
import type { World } from '../src/shared/sim/world';
import { Biome, T } from '../src/shared/world/mapgen';
import { setup } from './yard';

const crops = (w: World) => [...w.structs.values()].filter((s) => s.kind === 'crop');
const NORTH = { x: 0, y: -1 };

/** The middle of a level tile of this kind among others like it, with nothing on it: out in the country, or in a town. */
function tileOf(w: World, ok: (i: number) => boolean, town = false) {
  const m = w.map;
  for (let ty = 5; ty < m.h - 5; ty++) {
    for (let tx = 5; tx < m.w - 5; tx++) {
      const i = ty * m.w + tx;
      if (!ok(i) || !ok(i + 1) || !ok(i - 1) || !ok(i + m.w) || !ok(i - m.w) || m.ramp[i]) continue;
      const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
      if (!!w.townAt(x, y) === town && !w.blocked(x, y, 20, null)) return { x, y };
    }
  }
  throw new Error('no such tile');
}

describe('sowing in the open', () => {
  it('puts the seed where the preview showed it, and it grows there', () => {
    const { w, p, act, slot, run } = setup();
    w.give(p, 'seed_carrot', 2);
    act('sow', { slot: slot('seed_carrot'), x: p.x + 30, y: p.y - 20 });
    const [c] = crops(w);
    expect(c).toMatchObject({ kind: 'crop', x: p.x + 30, y: p.y - 20, owner: p.pid });
    expect(c.plots![0]).toMatchObject({ seed: 'carrot', grow: growTimeFor('carrot') });
    expect(count(p.inv, 'seed_carrot')).toBe(1);
    run(1);
    expect(crops(w)).toHaveLength(1);
  });

  it('one after another without a step fills tidy rows around, then says there is no more room', () => {
    const { w, p, act, slot, said } = setup();
    w.give(p, 'seed_carrot', 40);
    const first = sowSpot(placeCtx(w, p), NORTH);
    expect(first).toEqual({ x: Math.round(p.x), y: Math.round(p.y - 24), problem: null });
    let n = 0;
    for (; n < 40; n++) {
      const at = sowSpot(placeCtx(w, p), NORTH);
      if (at.problem) break;
      act('sow', { slot: slot('seed_carrot'), x: at.x, y: at.y });
      expect(crops(w), `${n}: ${said().join()}`).toHaveLength(n + 1);
    }
    expect(n).toBeGreaterThanOrEqual(14);
    const all = crops(w);
    for (const c of all) {
      expect(Math.abs(Math.round((c.x - first.x) / 28) * 28 - (c.x - first.x))).toBeLessThan(0.01);
      expect(Math.abs(Math.round((c.y - first.y) / 28) * 28 - (c.y - first.y))).toBeLessThan(0.01);
    }
    expect(sowSpot(placeCtx(w, p), NORTH).problem).toMatch(/다 찼어요/);
    // a few steps on there is room again, in line with what stands there
    p.x += 100;
    const next = sowSpot(placeCtx(w, p), NORTH);
    expect(next.problem).toBeNull();
    expect((next.x - first.x) % 28).toBe(0);
  });

  it('does not offer a place again before the world has answered', () => {
    const { w, p } = setup();
    const a = sowSpot(placeCtx(w, p), NORTH);
    const b = sowSpot(placeCtx(w, p), NORTH, [a]);
    const c = sowSpot(placeCtx(w, p), NORTH, [a, b]);
    for (const [q, r] of [[a, b], [b, c], [a, c]]) expect(Math.hypot(q.x - r.x, q.y - r.y)).toBeGreaterThanOrEqual(22);
    expect([a.problem, b.problem, c.problem]).toEqual([null, null, null]);
  });

  it('keeps the seed when it can not go there, and says why', () => {
    const { w, p, put, home, act, slot, said } = setup();
    w.give(p, 'seed_carrot', 5);
    const tryAt = (x: number, y: number) => { said(); act('sow', { slot: slot('seed_carrot'), x, y }); return said().join(); };
    expect(tryAt(p.x, p.y - 90)).toMatch(/멉니다/);
    const box = put('planter', 0, 60, { plots: [null, null, null, null] });
    expect(tryAt(box.x + 20, box.y)).toMatch(/겹칩니다/);
    put('crop', 40, 100, { plots: [{ seed: 'wheat', plantedAt: 0, grow: 300 }] });
    expect(tryAt(p.x + 25, p.y)).toMatch(/붙어/);
    // a stranger's yard
    home.owner = 'someone';
    expect(tryAt(p.x, p.y + 30)).toMatch(/다른 사람/);
    home.owner = p.pid;
    expect(count(p.inv, 'seed_carrot')).toBe(5);
    // a road, the cold island, a town
    const go = (at: { x: number; y: number }) => { p.x = at.x; p.y = at.y; };
    go(tileOf(w, (i) => w.map.tiles[i] === T.ROAD));
    expect(tryAt(p.x, p.y)).toMatch(/흙/);
    go(tileOf(w, (i) => w.map.tiles[i] === T.SNOW && w.map.biome[i] === Biome.COLD));
    expect(tryAt(p.x, p.y)).toMatch(/추운/);
    go(tileOf(w, (i) => w.map.tiles[i] === T.GRASS && w.map.biome[i] !== Biome.COLD, true));
    expect(tryAt(p.x, p.y)).toMatch(/마을/);
    expect(count(p.inv, 'seed_carrot')).toBe(5);
    expect(crops(w)).toHaveLength(1);
  });

  it('works round things in the way, trees too', () => {
    const { w, p, put } = setup();
    put('planter', 0, 100 - 24, { plots: [null, null, null, null] } as Partial<Struct>);
    // right ahead is the planter: with no plants near it says so
    expect(sowSpot(placeCtx(w, p), NORTH).problem).toMatch(/겹칩니다/);
    // with a row beside it the next free place of that row is offered
    put('crop', -40, 110, { plots: [{ seed: 'wheat', plantedAt: 0, grow: 300 }] });
    const at = sowSpot(placeCtx(w, p), NORTH);
    expect(at.problem).toBeNull();
    expect(sowProblem(placeCtx(w, p), at.x, at.y)).toBeNull();
    // close to a trunk
    const oak = w.map.nodes.find((n) => n.kind === 'oak' && w.tileAt(n.x, n.y + 30) === T.GRASS && !w.townAt(n.x, n.y))!;
    p.x = oak.x;
    p.y = oak.y + 40;
    expect(sowProblem(placeCtx(w, p), oak.x, oak.y + 6)).toMatch(/나무/);
  });

  it('is for the open only: nothing happens in a room', () => {
    const { w, p, act, slot, home } = setup();
    w.give(p, 'seed_carrot', 1);
    p.inside = home.id;
    act('sow', { slot: slot('seed_carrot'), x: p.x, y: p.y });
    expect(crops(w)).toHaveLength(0);
    expect(count(p.inv, 'seed_carrot')).toBe(1);
  });
});

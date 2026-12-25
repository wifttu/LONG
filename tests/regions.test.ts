// The regions' own things (v93): the volcano island east of the old map edge,
// each region's resources and animals, and what only they make.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { MAP_W0, TICK_DT, TILE } from '../src/shared/constants';
import { createWorld } from '../src/shared/sim';
import { dayKey } from '../src/shared/sim/daily';
import { canSee, shotClear } from '../src/shared/sim/los';
import { findPath, tilePassable } from '../src/shared/sim/path';
import { ITEMS } from '../src/shared/data/items';
import { PET_BY_ID } from '../src/shared/data/pets';
import { RECIPES, matchCooking } from '../src/shared/data/recipes';
import { standHeight } from '../src/shared/world/height';
import { Biome, CRATER, ISLANDS, T, isWaterTile } from '../src/shared/world/mapgen';

function setup() {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'region-1' });
  p.daily = { day: dayKey(), tasks: [] };
  return { w, p, m: w.map };
}
const at = (t: number) => (t + 0.5) * TILE;

describe('the volcano island', () => {
  const { w, p, m } = setup();
  const tile = (x: number, y: number) => m.tiles[y * m.w + x];

  it('stands east of the old map edge, with a pool of lava in its crater', () => {
    expect(m.w).toBeGreaterThan(MAP_W0);
    let lava = 0;
    for (let i = 0; i < m.w * m.h; i++) {
      if (m.tiles[i] !== T.LAVA) continue;
      lava++;
      expect(i % m.w).toBeGreaterThanOrEqual(MAP_W0);
      expect(m.biome[i]).toBe(Biome.VOLCANO);
      expect(tilePassable(w, i, true)).toBe(false);
    }
    expect(lava).toBeGreaterThan(60);
    expect(tile(CRATER.x, CRATER.y)).toBe(T.LAVA);
    expect(m.docks.some((d) => d.id === 'volcano')).toBe(true);
  });

  it('has a road from its port up through a gap in the rim to the crater floor', () => {
    // from the road just outside the port town to the floor beyond the lava
    const start = { x: at(1066), y: at(552) };
    const goal = { x: at(CRATER.x), y: at(CRATER.y - 8) };
    expect(tile(1066, 552)).toBe(T.ROAD);
    expect(tile(CRATER.x, CRATER.y - 8)).not.toBe(T.LAVA);
    const path = findPath(w, start.x, start.y, goal.x, goal.y, { swim: false, maxNodes: 400000 })!;
    expect(path).not.toBeNull();
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - goal.x, last.y - goal.y)).toBeLessThan(2);
    let prev = start;
    for (const q of path) {
      expect(tile(Math.floor(q.x / TILE), Math.floor(q.y / TILE))).not.toBe(T.LAVA);
      // only ever up a step at a time (ramps), never up a cliff
      expect(standHeight(m, q.x, q.y) - standHeight(m, prev.x, prev.y)).toBeLessThanOrEqual(0.75);
      prev = q;
    }
  });

  it('warms like a campfire a couple of tiles from the lava, not further', () => {
    // walk north from the middle of the pool to its edge, then two tiles on
    let y = CRATER.y;
    while (tile(CRATER.x, y) === T.LAVA) y--;
    expect(w.nearHeat(at(CRATER.x), at(y))).toBeGreaterThan(0);
    expect(w.nearHeat(at(CRATER.x), at(y - 1))).toBeGreaterThan(0);
    expect(w.nearHeat(at(CRATER.x), at(y - 4))).toBe(0);
    expect(w.nearHeat(at(1066), at(552))).toBe(0);
  });

  it('lets sight and shots pass over the lava, which is flat', () => {
    // across the pool, both sides on the crater floor at one level
    let n = CRATER.y;
    while (tile(CRATER.x, n) === T.LAVA) n--;
    let s = CRATER.y;
    while (tile(CRATER.x, s) === T.LAVA) s++;
    const a = { x: at(CRATER.x), y: at(n - 1) };
    const b = { x: at(CRATER.x), y: at(s + 1) };
    expect(standHeight(m, a.x, a.y)).toBeCloseTo(standHeight(m, b.x, b.y), 3);
    expect(canSee(w, a.x, a.y, b.x, b.y)).toBe(true);
    expect(shotClear(w, a.x, a.y, b.x, b.y)).toBe(true);
  });

  it("sells and buys at the port's vending machine", () => {
    const vend = m.npcs.find((v) => v.shop === 'volcano_shop')!;
    expect(vend).toBeTruthy();
    expect(vend.x).toBeGreaterThan(MAP_W0 * TILE);
    p.x = vend.x;
    p.y = vend.y + 30;
    w.give(p, 'sulfur', 3);
    const mk = p.mk;
    w.handle(p.id, { t: 'act', a: 'sell', shop: 'volcano_shop', x: vend.x, y: vend.y, slot: p.inv.findIndex((q) => q?.id === 'sulfur'), n: 3 });
    // 45 each, a little less for each one sold in a row (demand)
    expect(p.mk - mk).toBeGreaterThan(3 * 40);
    expect(p.mk - mk).toBeLessThanOrEqual(3 * 45);
    expect(p.inv.some((q) => q?.id === 'sulfur')).toBe(false);
  });
});

describe("each region's own resources and animals", () => {
  const { m } = setup();
  const isle = (x: number, y: number) => {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    // the nearest island part whose ellipse holds the tile (as the map code lays them)
    let best = '';
    let bestD = Infinity;
    for (const il of ISLANDS) {
      const d = Math.hypot(tx - il.cx, ty - il.cy) / il.r;
      if (d < bestD) {
        bestD = d;
        best = il.id;
      }
    }
    return best;
  };
  const where: Record<string, string> = {
    frost_crystal: 'military', plant_poison_mushroom: 'swamp', old_tree: 'hunt', pearl_oyster: 'fish', sulfur: 'volcano', obsidian: 'volcano',
  };

  it('grows each resource only in its own region, and enough of it', () => {
    for (const [kind, island] of Object.entries(where)) {
      const all = m.nodes.filter((n) => n.kind === kind);
      expect(all.length, kind).toBeGreaterThanOrEqual(15);
      for (const n of all) expect(isle(n.x, n.y), kind).toBe(island);
    }
    // the oysters lie at the water's edge
    for (const n of m.nodes.filter((q) => q.kind === 'pearl_oyster')) {
      const tx = Math.floor(n.x / TILE);
      const ty = Math.floor(n.y / TILE);
      const wet = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isWaterTile(m.tiles[(ty + dy) * m.w + tx + dx]));
      expect(wet).toBe(true);
    }
  });

  it('keeps the animals in their regions; the polar bear and the deer can become pets, the crab not', () => {
    const home: Record<string, string> = { polar_bear: 'military', deer: 'hunt', crab: 'fish' };
    for (const [creature, island] of Object.entries(home)) {
      const sp = m.spawns.filter((s) => s.creature === creature);
      expect(sp.length, creature).toBeGreaterThanOrEqual(3);
      for (const s of sp) expect(isle(s.x, s.y), creature).toBe(island);
    }
    expect(PET_BY_ID.polar_bear).toBeTruthy();
    expect(PET_BY_ID.deer).toBeTruthy();
    expect(PET_BY_ID.crab).toBeUndefined();
  });
});

describe('what only the regions make', () => {
  const regional = new Set(['frost_crystal', 'polar_pelt', 'poison_mushroom', 'old_wood', 'deer_hide', 'crab_meat', 'oyster', 'pearl', 'sulfur', 'obsidian']);

  it('makes every regional thing from a regional material, and no weapons', () => {
    const outs = ['hat_polar', 'frost_lamp', 'mushroom_lamp', 'deer_pack', 'old_table', 'obsidian_pickaxe', 'obsidian_brazier', 'sulfur_pack'];
    for (const out of outs) {
      const r = RECIPES.find((q) => q.out === out && q.station !== 'cook');
      expect(r, out).toBeTruthy();
      expect(r!.inputs.some((i) => regional.has(i.id!)), out).toBe(true);
      expect(ITEMS[out].cat).not.toBe('weapon');
    }
    // the obsidian pickaxe digs faster but hits no harder than a pickaxe
    const pick = ITEMS.pickaxe.weapon!;
    const obs = ITEMS.obsidian_pickaxe.weapon!;
    expect(obs.rate).toBeGreaterThan(pick.rate);
    expect(obs.dmg * obs.rate).toBeLessThanOrEqual(pick.dmg * pick.rate);
  });

  it('has no pearl reel rod, and a save that still holds one loads without it', () => {
    expect(ITEMS.pearl_rod).toBeUndefined();
    expect(RECIPES.some((r) => r.out === 'pearl_rod')).toBe(false);
    const { w, p } = setup();
    w.give(p, 'pearl', 2);
    const save = JSON.parse(JSON.stringify(w.serialize()));
    // as a v94 save had it: one in the hand, one in the bag, one in a chest
    const ps = save.players.find((x: { pid: string }) => x.pid === p.pid);
    ps.equip.hand = { id: 'pearl_rod', n: 1 };
    ps.inv[5] = { id: 'pearl_rod', n: 1 };
    const chestId = 990001;
    save.structs.push({ id: chestId, kind: 'container', x: p.x + 60, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100, inv: [{ id: 'pearl_rod', n: 1 }, { id: 'wood', n: 5 }] });
    const w2 = createWorld({ ...DEFAULT_CONFIG }, save);
    const p2 = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: p.pid });
    expect(p2.equip.hand).toBeNull();
    expect(p2.inv.some((s) => s?.id === 'pearl_rod')).toBe(false);
    expect(p2.inv.find((s) => s?.id === 'pearl')?.n).toBe(2);
    expect(w2.structs.get(chestId)?.inv).toEqual([null, { id: 'wood', n: 5 }]);
  });

  it('records the regional stones, the swamp mushroom and the new hides in the compendiums', () => {
    const want: Record<string, string> = { frost_crystal: 'mineral', sulfur: 'mineral', obsidian: 'mineral', poison_mushroom: 'plant', polar_pelt: 'trophy', deer_hide: 'trophy' };
    for (const [id, cat] of Object.entries(want)) expect(ITEMS[id].comp, id).toBe(cat);
    // wood and raw meat are in no compendium, here as everywhere
    for (const id of ['old_wood', 'crab_meat', 'oyster']) expect(ITEMS[id].comp, id).toBeUndefined();
    const { w, p } = setup();
    const before = w.compPct(p, 'mineral');
    w.give(p, 'obsidian', 1);
    w.give(p, 'polar_pelt', 1);
    expect(p.comp.mineral).toContain('obsidian');
    expect(p.comp.trophy).toContain('polar_pelt');
    expect(w.compPct(p, 'mineral')).toBeGreaterThan(before);
  });

  it('cooks the regional dishes from their ingredients', () => {
    const all = () => true;
    const dish = (items: [string, number][]) => matchCooking(items.map(([id, n]) => ({ id, n })), all)?.out;
    expect(dish([['crab_meat', 1], ['oyster', 1], ['water_bottle', 1]])).toBe('seafood_soup');
    expect(dish([['frost_crystal', 1], ['blueberry', 2], ['sugar', 1]])).toBe('frost_sorbet');
    expect(dish([['poison_mushroom', 2], ['meat', 1], ['water_bottle', 1]])).toBe('swamp_stew');
    // the poison mushroom is no ordinary mushroom: it makes no mushroom dish
    expect(dish([['poison_mushroom', 3]])).toBeUndefined();
    expect(ITEMS.crab_meat.cooksTo).toBe('cooked_crab');
    expect(ITEMS.oyster.cooksTo).toBe('grilled_oyster');
  });

  it("the polar bear hat cuts the cold's drain", () => {
    const { w, p, m } = setup();
    // open snow on the snow island, far from any fire
    let spot = -1;
    for (let i = 0; i < m.w * m.h && spot < 0; i++) {
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      if (m.tiles[i] === T.SNOW && m.biome[i] === Biome.COLD && x > 800 && x < 860 && y > 380 && y < 460 && !w.nearHeat(at(x), at(y)) && !w.townAt(at(x), at(y))) spot = i;
    }
    expect(spot).toBeGreaterThanOrEqual(0);
    const drain = (hat: string | null) => {
      p.x = at(spot % m.w);
      p.y = at(Math.floor(spot / m.w));
      p.energy = 100;
      p.buffs = [];
      p.equip.hat = hat ? { id: hat, n: 1 } : null;
      for (let k = 0; k < 20 * 20; k++) {
        p.x = at(spot % m.w);
        p.y = at(Math.floor(spot / m.w));
        w.step(TICK_DT);
      }
      return 100 - p.energy;
    };
    const bare = drain(null);
    const hat = drain('hat_polar');
    expect(bare).toBeGreaterThan(0);
    expect(hat).toBeLessThan(bare * 0.75);
  });

  it('the sulfur hot pack keeps warm for ten minutes, the plain one five', () => {
    const { w, p } = setup();
    for (const [id, secs] of [['hot_pack', 300], ['sulfur_pack', 600]] as const) {
      p.buffs = [];
      w.give(p, id, 1);
      w.handle(p.id, { t: 'act', a: 'use', slot: p.inv.findIndex((q) => q?.id === id) });
      const b = p.buffs.find((q) => q.id === 'cold_resist_90')!;
      expect(b, id).toBeTruthy();
      expect(Math.round(b.until - w.time)).toBe(secs);
    }
  });

  it('pearl oysters give oysters, and now and then a pearl', () => {
    const { w, p, m } = setup();
    const n = m.nodes.find((q) => q.kind === 'pearl_oyster')!;
    p.x = n.x + 20;
    p.y = n.y;
    for (let k = 0; k < 300; k++) {
      w.nodeDownUntil.delete(n.id);
      w.handle(p.id, { t: 'act', a: 'gather', id: n.id });
    }
    // in the bag, and at the feet once it is full
    const have = (id: string) => [...p.inv, ...[...w.drops.values()].map((d) => d.stack)].reduce((s, q) => s + (q?.id === id ? q.n : 0), 0);
    expect(have('oyster')).toBeGreaterThanOrEqual(300);
    expect(have('oyster')).toBeLessThanOrEqual(600);
    // one in about eight
    expect(have('pearl')).toBeGreaterThan(15);
    expect(have('pearl')).toBeLessThan(70);
  });
});

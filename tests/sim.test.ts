import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { dayKey, rollTasks, updateDaily } from '../src/shared/sim/daily';
import { createWorld } from '../src/shared/sim';
import { TICK_DT } from '../src/shared/constants';
import { FISH, ITEMS } from '../src/shared/data/items';
import { ANIMALS, CREATURES } from '../src/shared/data/creatures';
import { SUMMON_MAX } from '../src/shared/sim/ai';
import { matchCooking } from '../src/shared/data/recipes';
import { canSee, shotClear } from '../src/shared/sim/los';
import { findPath, tilePassable } from '../src/shared/sim/path';
import { LEVEL_H, footLift, groundAt, standHeight, tileCorners } from '../src/shared/world/height';
import * as combat from '../src/shared/sim/combat';
import { STRUCT_HP } from '../src/shared/sim/combat';
import type { Struct } from '../src/shared/sim/types';
import { HOUSE_COLORS, placeCtx } from '../src/shared/sim/actions';
import { footprint, growProblem, placeProblem } from '../src/shared/sim/placement';
import { ROOM_WALL, roomRect, stairsHeight, stairsRect, structShape } from '../src/shared/sim/world';
import { Biome, DECK_EDGE, FISH_TABLES, NODE_KINDS, TABLE_LUCK, T as TT, boxTiles, fruitPicks, generateWorld, isSolidTile, isWaterTile, nodeGap, nodeTurn, officialEdits, trappedAreas, type NodeSpawn, type WorldMap } from '../src/shared/world/mapgen';
import { BOAT_HULL } from '../src/shared/sim/hull';
import { boatOnlyTiles } from '../src/shared/world/mapedit';
import { benchFacing } from '../src/shared/world/facing';
import { spotToward } from '../src/shared/sim/fishing';
import { count } from '../src/shared/sim/inventory';

function setup() {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
  // today's login reward already taken, so money checks stay exact
  p.daily = { day: dayKey(), tasks: [] };
  return { w, p };
}

describe('world', () => {
  it('runs for a simulated minute without errors, with no bot researchers', () => {
    const { w } = setup();
    const t0 = Date.now();
    for (let i = 0; i < 20 * 60; i++) w.step(TICK_DT);
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(15000);
    // only the real player: no made-up researchers walk the island
    expect(w.players.size).toBe(1);
  });

  it('spawns new players at a starting outpost with 100mk and the start quest', () => {
    const { w, p } = setup();
    expect(p.mk).toBe(100);
    expect(w.townAt(p.x, p.y + 0) || w.townAt(p.x, p.y - 60)).toBeTruthy();
    expect(p.quests[0].id).toBe('start');
  });

  it('buys a rod at the outpost vending machine and fishes', () => {
    const { w, p } = setup();
    const vend = w.map.npcs.find((n) => n.shop === 'outpost' && Math.hypot(n.x - p.x, n.y - p.y) < 400)!;
    p.x = vend.x;
    p.y = vend.y + 30;
    w.handle(p.id, { t: 'act', a: 'buy', shop: 'outpost', id: 'rod', n: 1, x: vend.x, y: vend.y });
    expect(p.mk).toBe(30);
    const i = p.inv.findIndex((s) => s?.id === 'rod');
    w.handle(p.id, { t: 'act', a: 'equip', slot: i });
    expect(p.equip.hand?.id).toBe('rod');
    const spot = w.map.fishSpots[0];
    p.x = spot.x + 60;
    p.y = spot.y;
    w.handle(p.id, { t: 'act', a: 'fishCast', spot: spot.id });
    expect(p.fishing?.phase).toBe('wait');
    for (let k = 0; k < 20 * 10 && p.fishing?.phase !== 'bite'; k++) w.step(TICK_DT);
    expect(p.fishing?.phase).toBe('bite');
    for (let k = 0; k < 12; k++) w.handle(p.id, { t: 'act', a: 'reel' });
    expect(p.fishing).toBeNull();
    expect(p.inv.some((s) => s && ITEMS[s.id].cat === 'fish')).toBe(true);
    expect(p.comp.fish.length).toBe(1);
    expect(p.ach).toContain('first_fish');
  });

  it('places a tent, upgrades it to a house with 100 wood and decays', () => {
    const { w, p } = setup();
    // find open grass far from towns
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = n.x + 140, y = n.y;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 260) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32) && !w.blocked(x, y, 44, p) && w.tileAt(x, y) === 3 && Math.abs(standHeight(w.map, x, y) - standHeight(w.map, x, y + 60)) < 0.3) { spot = { x, y }; break; }
    }
    expect(spot.x).toBeGreaterThan(0);
    p.x = spot.x; p.y = spot.y + 60;
    w.give(p, 'tent', 1);
    w.give(p, 'workbench', 1);
    w.give(p, 'wood', 100);
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'tent'), x: spot.x, y: spot.y, rot: 0 });
    const tent = [...w.structs.values()].find((s) => s.kind === 'tent')!;
    expect(tent).toBeTruthy();
    expect(p.ach).toContain('camper');
    // a workbench only goes inside the tent: walk in, set it up, add wood
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'workbench'), x: spot.x + 40, y: spot.y + 30, rot: 0 });
    expect([...w.structs.values()].some((s) => s.kind === 'workbench')).toBe(false);
    w.handle(p.id, { t: 'act', a: 'enter', id: tent.id });
    expect(p.inside).toBe(tent.id);
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'workbench'), x: spot.x + 40, y: spot.y - 30, rot: 0 });
    const bench = [...w.structs.values()].find((s) => s.kind === 'workbench')!;
    expect(bench.room).toBe(tent.id);
    // the room is its own space: its walls hold you, the outside world doesn't
    expect(w.blocked(spot.x + 200, spot.y, 10, p, false, p)).toBe(true);
    w.handle(p.id, { t: 'act', a: 'house', id: tent.id, op: 'deposit', n: 100 });
    expect(tent.house!.stage).toBe('house');
    w.handle(p.id, { t: 'act', a: 'house', id: tent.id, op: 'pin', pin: '12345' });
    expect(tent.house!.pin).toBe('12345');
    w.handle(p.id, { t: 'act', a: 'exit' });
    expect(p.inside).toBe(0);
    expect(w.blocked(p.x, p.y, 10, p)).toBe(false);
    // outside, the house is solid
    expect(w.blocked(tent.x, tent.y, 10, p)).toBe(true);
    // tent limit
    w.give(p, 'tent', 1);
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'tent'), x: spot.x + 900, y: spot.y, rot: 0 });
    expect([...w.structs.values()].filter((s) => s.house).length).toBe(1);
    // decay: 60 wood at 6 min/wood -> gone after ~6 hours
    for (let k = 0; k < 2 * 60 * 60 * 6.2; k++) { w.time += 0.5; w.tick += 10; w.slowUpdate(); }
    expect(w.structs.has(tent.id)).toBe(false);
  });

  it('matches cooking recipes by tag', () => {
    const all = () => true;
    expect(matchCooking([{ id: 'perch', n: 1 }, { id: 'salt', n: 1 }], all)?.out).toBe('seasoned_fish');
    expect(matchCooking([{ id: 'flour', n: 3 }, { id: 'milk', n: 1 }, { id: 'sugar', n: 1 }], all)?.out).toBe('cake');
    expect(matchCooking([{ id: 'cloudberry', n: 3 }, { id: 'sugar', n: 1 }], all)?.out).toBe('cloudberry_jam');
    expect(matchCooking([{ id: 'wheat', n: 4 }], all)?.out).toBe('flour');
    expect(matchCooking([{ id: 'stone', n: 2 }], all)).toBeNull();
  });

  it('cooks a fish at a map campfire', () => {
    const { w, p } = setup();
    const fire = w.map.campfires[0];
    p.x = fire.x + 30; p.y = fire.y;
    w.give(p, 'pike', 2);
    w.handle(p.id, { t: 'act', a: 'cook', station: -1, slots: [p.inv.findIndex((s) => s?.id === 'pike')], times: 2 });
    expect(p.cooking).toBeTruthy();
    for (let k = 0; k < 20 * 10; k++) w.step(TICK_DT);
    expect(p.inv.find((s) => s?.id === 'cooked_pike')?.n).toBe(2);
    expect(p.comp.cooking).toContain('cooked_pike');
  });

  it('kills a player in PvP, drops a bag, keeps mk, and respawns', () => {
    const { w, p } = setup();
    const q = w.addPlayer({ name: '상대', skin: 'player_blue', pid: 'test-2' });
    q.daily = { day: dayKey(), tasks: [] };
    q.x = p.x + 30; q.y = p.y;
    // move both out of town
    const far = w.randomLandPoint();
    w.creatures.clear(); // only player-vs-player damage in this test
    p.x = far.x; p.y = far.y; q.x = far.x + 30; q.y = far.y;
    w.give(p, 'shotgun', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'shotgun') });
    p.ammo = 100;
    w.give(q, 'perch', 3);
    p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
    for (let k = 0; k < 20 * 15 && !q.dead; k++) w.step(TICK_DT);
    expect(q.dead).toBe(true);
    expect(q.mk).toBe(100);
    expect([...w.drops.values()].some((d) => d.bag?.some((s) => s?.id === 'perch'))).toBe(true);
    expect(p.ach).toContain('kill1');
    w.handle(q.id, { t: 'act', a: 'respawn', choice: 'town:hq' });
    expect(q.dead).toBe(false);
  });

  it('chops a tree with a hatchet and fells it', () => {
    const { w, p } = setup();
    const tree = w.map.nodes.find((n) => n.kind === 'oak')!;
    p.x = tree.x - 30; p.y = tree.y;
    w.give(p, 'hatchet', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'hatchet') });
    p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
    // ten hits at a steady pace: still standing after six seconds, down by ten
    for (let k = 0; k < 20 * 6; k++) w.step(TICK_DT);
    expect(w.nodeAlive(tree.id)).toBe(true);
    expect(p.inv.find((s) => s?.id === 'wood')?.n ?? 0).toBeGreaterThan(1);
    for (let k = 0; k < 20 * 4; k++) w.step(TICK_DT);
    expect(w.nodeAlive(tree.id)).toBe(false);
    expect(p.inv.find((s) => s?.id === 'wood')?.n ?? 0).toBeGreaterThan(5);
  });

  it('apples come off one at a time, three or four per tree, and grow back', () => {
    const { w, p } = setup();
    const trees = w.map.nodes.filter((n) => n.kind === 'appletree');
    const counts = new Set(trees.map((n) => fruitPicks(n.id, n.kind)));
    expect([...counts].sort()).toEqual([3, 4]);
    const tree = trees[0];
    const full = fruitPicks(tree.id, tree.kind);
    p.x = tree.x - 30; p.y = tree.y;
    const apples = () => p.inv.find((s) => s?.id === 'apple')?.n ?? 0;
    for (let k = 1; k <= full; k++) {
      w.handle(p.id, { t: 'act', a: 'gather', id: tree.id });
      expect(apples()).toBe(k);
      expect(w.fruitLeft(tree.id)).toBe(full - k);
      expect(w.nodeAlive(tree.id)).toBe(true);
    }
    // picked bare: nothing more until it grows back
    w.handle(p.id, { t: 'act', a: 'gather', id: tree.id });
    expect(apples()).toBe(full);
    w.time += 301;
    w.slowUpdate();
    expect(w.fruitLeft(tree.id)).toBe(full);
    w.handle(p.id, { t: 'act', a: 'gather', id: tree.id });
    expect(apples()).toBe(full + 1);
  });

  it('emotes: acted out for a while, looping ones until you move, unknown ones ignored', () => {
    const { w, p } = setup();
    const step = (s: number) => { for (let k = 0; k < Math.round(s * 20); k++) w.step(TICK_DT); };
    w.handle(p.id, { t: 'act', a: 'emote', e: 'nope' });
    expect(p.emoteUntil).toBe(0);
    w.handle(p.id, { t: 'act', a: 'emote', e: 'wave' });
    expect(p.emote).toBe('wave');
    const seq = p.emoteSeq;
    step(1);
    expect(p.emoteUntil).toBeGreaterThan(w.time);
    step(2);
    expect(p.emoteUntil).toBeLessThanOrEqual(w.time); // a one-off ends by itself
    // the same emote again plays again (a new number)
    w.handle(p.id, { t: 'act', a: 'emote', e: 'wave' });
    expect(p.emoteSeq).not.toBe(seq);
    // dancing goes on until the player walks off
    w.handle(p.id, { t: 'act', a: 'emote', e: 'dance' });
    step(5);
    expect(p.emoteUntil).toBeGreaterThan(w.time);
    w.handle(p.id, { t: 'in', mx: 1, my: 0, ax: 1, ay: 0, fire: false, run: false } as never);
    step(0.2);
    expect(p.emoteUntil).toBe(0);
  });

  it('rare emotes only for players who bought them in the store', () => {
    const w = createWorld({ ...DEFAULT_CONFIG });
    const plain = w.addPlayer({ name: '그냥', skin: 'player_orange', pid: 'plain' });
    const buyer = w.addPlayer({ name: '구매자', skin: 'player_blue', pid: 'buyer', cos: ['r_heart', 'not-a-thing', 42] });
    expect([...buyer.cosmetics]).toEqual(['r_heart']);
    w.handle(plain.id, { t: 'act', a: 'emote', e: 'r_heart' });
    expect(plain.emoteUntil).toBe(0);
    w.handle(buyer.id, { t: 'act', a: 'emote', e: 'r_heart' });
    expect(buyer.emote).toBe('r_heart');
    expect(buyer.emoteUntil).toBeGreaterThan(w.time);
    w.handle(buyer.id, { t: 'act', a: 'emote', e: 'r_rage' }); // not bought
    expect(buyer.emote).toBe('r_heart');
    // joining again later with a new purchase
    w.addPlayer({ name: '그냥', skin: 'player_orange', pid: 'plain', cos: ['r_cry'] });
    w.handle(plain.id, { t: 'act', a: 'emote', e: 'r_cry' });
    expect(plain.emote).toBe('r_cry');
  });

  it('rocks only give way to a pickaxe; a machete cannot chop', () => {
    const { w, p } = setup();
    const rock = w.map.nodes.find((n) => n.kind === 'rock')!;
    p.x = rock.x - 34; p.y = rock.y;
    for (const tool of ['hatchet', 'machete']) {
      w.give(p, tool, 1);
      w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === tool) });
      p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
      for (let k = 0; k < 20 * 3; k++) w.step(TICK_DT);
      expect(w.nodeHp.has(rock.id)).toBe(false);
    }
    w.give(p, 'pickaxe', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'pickaxe') });
    for (let k = 0; k < 20 * 3; k++) w.step(TICK_DT);
    expect(w.nodeHp.get(rock.id)).toBeLessThan(10);
    const tree = w.map.nodes.find((n) => n.kind === 'oak')!;
    p.x = tree.x - 30; p.y = tree.y;
    w.give(p, 'machete', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'machete') });
    for (let k = 0; k < 20 * 3; k++) w.step(TICK_DT);
    expect(w.nodeHp.has(tree.id)).toBe(false);
  });

  it('town turrets punish attackers in town on PvP servers', () => {
    const { w, p } = setup();
    const q = w.addPlayer({ name: '피해자', skin: 'player_blue', pid: 'test-3' });
    const town = w.map.towns.find((t) => t.id === 'hq')!;
    p.x = town.x; p.y = town.y + 40; q.x = town.x + 25; q.y = town.y + 40;
    w.give(p, 'pistol', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'pistol') });
    p.ammo = 3;
    p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
    w.step(TICK_DT);
    p.input.fire = false;
    for (let k = 0; k < 20 * 3; k++) w.step(TICK_DT);
    expect(p.aggroUntil).toBeGreaterThan(w.time);
    expect(p.energy).toBeLessThan(100);
  });

  it('serializes and restores structures and players', () => {
    const { w, p } = setup();
    p.mk = 777;
    const save = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = createWorld({ ...DEFAULT_CONFIG }, save);
    const p2 = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
    expect(p2.mk).toBe(777);
  });
});

describe('trees and rocks', () => {
  it('leave room to walk between them', () => {
    const m = generateWorld(DEFAULT_CONFIG.Seed);
    const T = 32;
    const solid = m.nodes.filter((n) => (NODE_KINDS[n.kind]?.radius ?? 0) > 0);
    const grid = new Map<string, typeof solid>();
    for (const n of solid) {
      const k = Math.floor(n.x / T) + ',' + Math.floor(n.y / T);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push(n);
    }
    let tight = 0;
    for (const a of solid) {
      const ax = Math.floor(a.x / T);
      const ay = Math.floor(a.y / T);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        for (const b of grid.get(ax + dx + ',' + (ay + dy)) ?? []) {
          // (props placed by hand in the map editor sit where the designer wants them)
          if (b.id <= a.id || a.added || b.added) continue;
          // the gap between the two edges is wider than a player
          const gap = Math.hypot(a.x - b.x, a.y - b.y) - NODE_KINDS[a.kind].radius - NODE_KINDS[b.kind].radius;
          if (gap < 22) tight++;
        }
      }
    }
    expect(tight).toBe(0);
    expect(m.nodes.filter((n) => n.kind === 'appletree').length).toBeGreaterThan(20);
  });
});

describe('terraces, ramps and falling', () => {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const m = w.map;
  const T = 32;

  it('ramps are long (up to three tiles) and keep the full step height', () => {
    let long = 0;
    for (let i = 0; i < m.w * m.h; i++) if (m.ramp[i] && ((m.ramp[i] >> 5) & 3) === 3) long++;
    expect(long).toBeGreaterThan(50);
  });

  it('no ramp is steeper than a three-tile one (short ones cut back into the upper ground)', () => {
    const short: string[] = [];
    for (let i = 0; i < m.w * m.h; i++) {
      const r = m.ramp[i];
      if (r && ((r >> 5) & 3) !== 3) short.push(`${i % m.w},${Math.floor(i / m.w)}`);
    }
    expect(short).toEqual([]);
    // and each column climbs one level evenly: from its top edge down to the ground in front
    for (let i = 0; i < m.w * m.h; i++) {
      const r = m.ramp[i];
      if (!r || (r >> 3) & 3) continue;
      const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][(r & 7) - 1];
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      const c0 = tileCorners(m, x, y);
      const end = tileCorners(m, x + dx * 2, y + dy * 2);
      const top = Math.max(...c0);
      const bottom = Math.min(...end);
      expect(top - bottom).toBeCloseTo(LEVEL_H, 5);
    }
  });

  it('on a ramp a character stands high enough that its shoes stay out of the slope', () => {
    // the middle of a ramp column, facing up it, across it and down it
    let mid = -1;
    for (let i = 0; i < m.w * m.h && mid < 0; i++) if (m.ramp[i] && ((m.ramp[i] >> 3) & 3) === 1) mid = i;
    const r = m.ramp[mid];
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][(r & 7) - 1];
    const px = (mid % m.w) * T + 16;
    const py = Math.floor(mid / m.w) * T + 16;
    const base = groundAt(m, px, py);
    const up = Math.atan2(-dy, -dx);
    const size = 1.25;
    for (const face of [up, up + Math.PI / 2, up + Math.PI]) {
      const lift = footLift(m, px, py, face, base, size);
      // the uphill shoe tip, about 0.14 tiles out: never under the ground
      const toe = groundAt(m, px - dx * 0.14 * T, py - dy * 0.14 * T);
      if (face === up) expect(base + lift).toBeGreaterThanOrEqual(toe - 1e-6);
      expect(lift).toBeGreaterThan(0);
      expect(lift).toBeLessThan(0.12);
    }
    // on flat ground away from ramps: nothing
    let flat = -1;
    for (let i = m.w * 300; i < m.w * m.h && flat < 0; i++) {
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      let ok = x > 2 && x < m.w - 3 && m.tiles[i] === 3;
      for (let oy = -2; oy <= 2 && ok; oy++) for (let ox = -2; ox <= 2; ox++) if (m.ramp[i + oy * m.w + ox] || m.elev[i + oy * m.w + ox] !== m.elev[i]) ok = false;
      if (ok) flat = i;
    }
    const fx = (flat % m.w) * T + 16;
    const fy = Math.floor(flat / m.w) * T + 16;
    expect(footLift(m, fx, fy, 0.3, groundAt(m, fx, fy), size)).toBe(0);
  });

  it('walking off an edge is allowed, climbing a cliff is not', () => {
    // find an upper tile whose south neighbour is one level lower (no ramp)
    let found: [number, number] | null = null;
    for (let y = 5; y < m.h - 5 && !found; y++) for (let x = 5; x < m.w - 5 && !found; x++) {
      const i = y * m.w + x;
      const j = (y + 1) * m.w + x;
      if (m.elev[i] === 1 && m.elev[j] === 0 && !m.ramp[i] && !m.ramp[j] && m.tiles[i] === m.tiles[j] && m.tiles[i] === 3 &&
        !w.blocked(x * T + 16, y * T + 26, 4, null, false) && !w.blocked(x * T + 16, (y + 1) * T + 6, 4, null, false)) found = [x, y];
    }
    expect(found).not.toBeNull();
    const [x, y] = found!;
    const top = { x: x * T + 16, y: y * T + 26 };
    const below = { x: x * T + 16, y: (y + 1) * T + 6 };
    const r = 4;
    // only the height rule matters here: compare blocked() with and without `from`
    expect(w.blocked(below.x, below.y, r, null, false, top)).toBe(false); // fall down
    expect(w.blocked(top.x, top.y, r, null, false, below)).toBe(true); // can't climb
  });

  it('pallets can be stood on, crates block', () => {
    const pallet = m.nodes.find((n) => n.kind === 'deco_pallet')!;
    const crate = m.nodes.find((n) => n.kind === 'deco_crate')!;
    expect(w.blocked(pallet.x, pallet.y, 8, null, false)).toBe(false);
    expect(w.blocked(crate.x, crate.y, 8, null, false)).toBe(true);
  });
});

describe('piers', () => {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const m = w.map;
  it('you can step off a pier into the water but not climb back up', () => {
    let pair: { plank: { x: number; y: number }; water: { x: number; y: number } } | null = null;
    for (let y = 2; y < m.h - 2 && !pair; y++) for (let x = 2; x < m.w - 2 && !pair; x++) {
      if (m.tiles[y * m.w + x] !== 15 /* PLANK */) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const t = m.tiles[(y + dy) * m.w + x + dx];
        if (t !== 1 /* WATER */) continue;
        const plank = { x: x * 32 + 16 + dx * 10, y: y * 32 + 16 + dy * 10 };
        const water = { x: (x + dx) * 32 + 16 - dx * 6, y: (y + dy) * 32 + 16 - dy * 6 };
        if (!w.blocked(plank.x, plank.y, 4, null) && !w.blocked(water.x, water.y, 4, null)) pair = { plank, water };
      }
    }
    expect(pair).not.toBeNull();
    const { plank, water } = pair!;
    expect(w.blocked(water.x, water.y, 4, null, false, plank)).toBe(false);
    expect(w.blocked(plank.x, plank.y, 4, null, false, water)).toBe(true);
  });
});

/** Open lake water: 11x11 tiles near the main lake's middle with nothing standing on or near them. */
function openLake(m: WorldMap): { tx: number; ty: number } | null {
  const W = m.w;
  const region = m.regions.find((r) => r.id === 'main_lake')!;
  const cx = Math.floor(region.x / 32);
  const cy = Math.floor(region.y / 32);
  for (let r = 0; r < 40; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const tx = cx + dx;
    const ty = cy + dy;
    let ok = true;
    for (let y = ty - 5; y <= ty + 5 && ok; y++) for (let x = tx - 5; x <= tx + 5 && ok; x++) if (m.tiles[y * W + x] !== TT.WATER) ok = false;
    if (ok && m.nodes.some((n) => NODE_KINDS[n.kind].radius && Math.abs(n.x - tx * 32) < 260 && Math.abs(n.y - ty * 32) < 260)) ok = false;
    if (ok) return { tx, ty };
  }
  return null;
}

describe('a deck out in the water', () => {
  it('is reached by boat only: no climbing on from a swim, off by boat or into the water, and the public boat waits', () => {
    const { w, p } = setup();
    const m = w.map;
    const W = m.w;
    const at = openLake(m);
    expect(at).not.toBeNull();
    const { tx, ty } = at!;
    const x0 = tx * 32 + 16;
    const y0 = ty * 32 + 16;
    // the map is shared by every world made in this file: put it back afterwards
    const tiles: [number, number][] = [];
    const nodes = m.nodes.length;
    const added: number[] = [];
    try {
      // a rock islet of 3x3 tiles under 3x3 pallets, like the one in the main lake
      for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) {
        tiles.push([y * W + x, m.tiles[y * W + x]]);
        m.tiles[y * W + x] = TT.ROCK;
      }
      for (const oy of [-37, 0, 37]) for (const ox of [-37, 0, 37]) {
        const n = { id: m.nodes.length + 1, kind: 'deco_pallet', x: x0 + ox, y: y0 + oy, rot: 0, added: true };
        m.nodes.push(n);
        w.nodeGrid[w.cellOf(n.x, n.y)].push(n.id);
        added.push(n.id);
      }
      // the pallets run 55.5px out from the middle, past the rock's edge (48px):
      // a foot on them (and a shoe's reach past them) is on the deck, not in the water
      // (less than a body's width, or a swimmer held off at the edge would stand on it)
      expect(DECK_EDGE).toBeGreaterThan(0);
      expect(DECK_EDGE).toBeLessThan(p.radius);
      expect(w.onDeck(x0, y0)).toBe(true);
      expect(w.onDeck(x0 + 54, y0)).toBe(true);
      expect(w.onDeck(x0 + 55.5 + DECK_EDGE - 0.5, y0 + 20)).toBe(true);
      expect(w.inWater(x0 + 54, y0)).toBe(false);
      expect(w.onDeck(x0 + 55.5 + DECK_EDGE + 0.5, y0)).toBe(false);
      expect(w.inWater(x0 + 55.5 + DECK_EDGE + 0.5, y0)).toBe(true);

      // swimming at it from each side (and at a corner, sliding along it): the
      // swimmer's body never goes in over it; straight at it, it stops right at its edge
      const outside = 55.5 + p.radius - 0.01;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7]]) {
        p.x = x0 - dx * 150;
        p.y = y0 - dy * 150;
        p.input.mx = dx;
        p.input.my = dy;
        for (let i = 0; i < 4 * 20; i++) {
          w.step();
          expect(Math.max(Math.abs(p.x - x0), Math.abs(p.y - y0)), `from ${dx},${dy}`).toBeGreaterThan(outside);
          expect(p.swimming).toBe(true);
        }
        if (dx === 0 || dy === 0) expect(Math.hypot(p.x - x0, p.y - y0), `from ${dx},${dy}`).toBeLessThan(outside + 4);
      }
      p.input.mx = p.input.my = 0;

      // by the public boat: row up to it and step off onto it
      const home = m.boats[0];
      const pubs = () => [...w.structs.values()].filter((s) => s.pub === 1);
      p.x = home.x;
      p.y = home.y - 32;
      w.handle(p.id, { t: 'act', a: 'board', id: pubs()[0].id });
      expect(p.inBoat).toBe(true);
      p.x = x0 - 150;
      p.y = y0;
      p.input.mx = 1;
      for (let i = 0; i < 4 * 20; i++) w.step();
      p.input.mx = 0;
      expect(p.inBoat).toBe(true);
      // the bow stops at the pallets' edge, not in them
      expect(Math.abs(p.x - x0)).toBeGreaterThan(55.5 + BOAT_HULL - 1);
      expect(Math.abs(p.x - x0)).toBeLessThan(55.5 + BOAT_HULL + 5);
      w.handle(p.id, { t: 'act', a: 'boat' });
      expect(p.inBoat).toBe(false);
      expect(w.onDeck(p.x, p.y)).toBe(true);
      // fishing out there for a long while: the boat waits beside the deck instead of going home
      for (let t = 0; t < 150 * 20; t++) w.step();
      expect(pubs().length).toBe(1);
      const boat = pubs()[0];
      expect(Math.hypot(boat.x - home.x, boat.y - home.y)).toBeGreaterThan(100);
      // and takes its rower back off the deck
      w.handle(p.id, { t: 'act', a: 'board', id: boat.id });
      expect(p.inBoat).toBe(true);
      // stepping off again, then walking off the edge into the water is fine:
      // on the pallets all the way out past the rock under them, then in
      w.handle(p.id, { t: 'act', a: 'boat' });
      expect(w.onDeck(p.x, p.y)).toBe(true);
      p.input.mx = 1;
      let fell = Infinity;
      for (let i = 0; i < 4 * 20; i++) {
        // where the walker was when the step began: where it was found in the water
        const was = p.x - x0;
        w.step();
        if (p.swimming && fell === Infinity) fell = was;
      }
      p.input.mx = 0;
      expect(p.swimming).toBe(true);
      expect(fell).toBeGreaterThan(55.5 + DECK_EDGE);
      expect(fell).toBeLessThan(55.5 + DECK_EDGE + 6);
      // and there is no climbing back up from the water: swimming straight back, it stops at the edge
      p.input.mx = -1;
      for (let i = 0; i < 8 * 20; i++) {
        w.step();
        expect(p.swimming).toBe(true);
      }
      p.input.mx = 0;
      expect(p.x - x0).toBeGreaterThan(outside);
      expect(p.x - x0).toBeLessThan(outside + 4);
    } finally {
      for (const id of added) {
        const cell = w.nodeGrid[w.cellOf(m.nodes[id - 1].x, m.nodes[id - 1].y)];
        cell.splice(cell.indexOf(id), 1);
      }
      m.nodes.length = nodes;
      for (const [i, t] of tiles) m.tiles[i] = t;
    }
  });
});

describe('a small island only a boat reaches', () => {
  it('the official edits name only the rock under the lake deck; the grass islet by the east pier is gone, its fishing spot back', () => {
    const { w } = setup();
    const m = w.map;
    const W = m.w;
    expect(m.boatOnly?.size).toBe(9);
    for (let y = 427; y <= 429; y++) for (let x = 464; x <= 466; x++) expect(m.boatOnly!.has(y * W + x), `${x},${y}`).toBe(true);
    const islet = (x: number, y: number) => x >= 487 && x <= 489 && y >= 422 && y <= 424;
    for (let y = 422; y <= 424; y++) for (let x = 487; x <= 489; x++) expect(m.tiles[y * W + x], `${x},${y}`).toBe(TT.WATER);
    expect(m.fishSpots.some((f) => f.table === 'lake' && islet(Math.floor(f.x / 32), Math.floor(f.y / 32)))).toBe(true);
  });

  it('no climbing on from a swim; on and off by boat, and the public boat waits', () => {
    const { w, p } = setup();
    const m = w.map;
    const W = m.w;
    const at = openLake(m);
    expect(at).not.toBeNull();
    const { tx, ty } = at!;
    const x0 = tx * 32 + 16;
    const y0 = ty * 32 + 16;
    const west = (tx - 1) * 32;
    const east = (tx + 2) * 32;
    const north = (ty - 1) * 32;
    const south = (ty + 2) * 32;
    // the map is shared by every world made in this file: put it back afterwards
    const tiles: [number, number][] = [];
    const isles = m.boatOnly;
    try {
      // a grass islet of 3x3 tiles out in open water, named boat-only as the hand edits do
      for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) {
        tiles.push([y * W + x, m.tiles[y * W + x]]);
        m.tiles[y * W + x] = TT.GRASS;
      }
      const named = boatOnlyTiles(m, [[tx, ty]]);
      expect(named.missed).toBe(0);
      expect(named.tiles.size).toBe(9);
      m.boatOnly = new Set([...(isles ?? []), ...named.tiles]);
      expect(w.onBoatIsland(x0, y0)).toBe(true);
      expect(w.boatOnlyLand(x0, y0)).toBe(true);
      expect(w.onBoatIsland(x0, y0 + 64)).toBe(false);
      // the walled-in way: from the water onto it is blocked, over it and off it is not
      expect(w.blocked(x0 - 47, y0, p.radius, p, false, { x: x0 - 49, y: y0 })).toBe(true);
      expect(w.blocked(x0 - 49, y0, p.radius, p, false, { x: x0 - 47, y: y0 })).toBe(false);
      expect(w.blocked(x0, y0, p.radius, p, false, { x: x0 - 4, y: y0 })).toBe(false);

      // swimming at it from every side: it stops at the shore, in the water
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
        p.x = x0 - dx * 150;
        p.y = y0 - dy * 150;
        expect(isWaterTile(w.tileAt(p.x, p.y)), `start ${dx},${dy}`).toBe(true);
        p.input.mx = dx;
        p.input.my = dy;
        for (let i = 0; i < 5 * 20; i++) {
          w.step();
          expect(w.onBoatIsland(p.x, p.y), `from ${dx},${dy}`).toBe(false);
          expect(p.swimming, `from ${dx},${dy}`).toBe(true);
        }
        if (dx === 1 && dy === 0) expect(west - p.x).toBeLessThan(8);
        if (dx === -1 && dy === 0) expect(p.x - east).toBeLessThan(8);
        if (dx === 0 && dy === 1) expect(north - p.y).toBeLessThan(8);
        if (dx === 0 && dy === -1) expect(p.y - south).toBeLessThan(8);
      }
      p.input.mx = p.input.my = 0;

      // by the public boat: row up to it and step off onto it
      const home = m.boats[0];
      const pubs = () => [...w.structs.values()].filter((s) => s.pub === 1);
      p.x = home.x;
      p.y = home.y - 32;
      w.handle(p.id, { t: 'act', a: 'board', id: pubs()[0].id });
      expect(p.inBoat).toBe(true);
      p.x = x0 - 150;
      p.y = y0;
      p.input.mx = 1;
      for (let i = 0; i < 4 * 20; i++) w.step();
      p.input.mx = 0;
      expect(p.inBoat).toBe(true);
      expect(west - p.x).toBeGreaterThan(BOAT_HULL - 1);
      expect(west - p.x).toBeLessThan(BOAT_HULL + 5);
      w.handle(p.id, { t: 'act', a: 'boat' });
      expect(p.inBoat).toBe(false);
      expect(w.onBoatIsland(p.x, p.y)).toBe(true);
      const left = pubs()[0];
      const there = { x: left.x, y: left.y };
      expect(Math.hypot(there.x - home.x, there.y - home.y)).toBeGreaterThan(100);
      // a long while on the islet: the boat waits beside it instead of going home
      for (let t = 0; t < 150 * 20; t++) w.step();
      expect(pubs().length).toBe(1);
      const boat = pubs()[0];
      expect(Math.hypot(boat.x - there.x, boat.y - there.y)).toBeLessThan(1);
      // and takes its rower back off
      w.handle(p.id, { t: 'act', a: 'board', id: boat.id });
      expect(p.inBoat).toBe(true);
      // stepping off again, walking off the shore into the water is fine, but there is no way back up
      w.handle(p.id, { t: 'act', a: 'boat' });
      expect(w.onBoatIsland(p.x, p.y)).toBe(true);
      p.x = x0;
      p.y = y0;
      p.input.my = -1;
      for (let i = 0; i < 3 * 20; i++) w.step();
      expect(p.swimming).toBe(true);
      expect(p.y).toBeLessThan(north);
      p.input.my = 1;
      for (let i = 0; i < 3 * 20; i++) w.step();
      p.input.my = 0;
      expect(p.swimming).toBe(true);
      expect(w.onBoatIsland(p.x, p.y)).toBe(false);
    } finally {
      for (const [i, t] of tiles) m.tiles[i] = t;
      m.boatOnly = isles;
    }
  });
});

describe('climbing rocks', () => {
  it('players walk up over rocks and veins; animals still go round them', () => {
    const { w, p } = setup();
    const m = w.map;
    const flat = (x: number, y: number) => {
      const t = w.tileAt(x, y);
      return !isWaterTile(t) && t !== TT.CLIFF && t !== TT.WALL && Math.abs(groundAt(m, x, y) - groundAt(m, x - 96, y)) < 0.05;
    };
    // a rock with open level ground for three tiles on its west side and nothing else close by
    const rock = m.nodes.find((n, i) => {
      const k = NODE_KINDS[n.kind];
      if (!k.climb || k.tool !== 'pickaxe' || !w.nodeAlive(i + 1) || !flat(n.x, n.y) || !flat(n.x + 48, n.y)) return false;
      return !m.nodes.some((o, j) => j !== i && NODE_KINDS[o.kind].radius && Math.abs(o.y - n.y) < 40 && o.x > n.x - 130 && o.x < n.x + 70);
    })!;
    expect(rock).toBeTruthy();
    expect(NODE_KINDS.ore.climb && NODE_KINDS.rock.climb).toBe(true);
    expect(NODE_KINDS.oak.climb).toBeFalsy();
    // a walking player is not held; an animal (or a spot looked for to put something down) is
    expect(w.blocked(rock.x, rock.y, p.radius, p, false, { x: rock.x - 4, y: rock.y })).toBe(false);
    expect(w.blocked(rock.x, rock.y, 12, null)).toBe(true);
    expect(w.blocked(rock.x, rock.y, p.radius, p)).toBe(true);
    p.x = rock.x - 96;
    p.y = rock.y;
    w.handle(p.id, { t: 'in', mx: 1, my: 0, ax: 1, ay: 0, fire: false, run: false } as never);
    for (let k = 0; k < 20 * 4 && p.x < rock.x + 20; k++) w.step(TICK_DT);
    expect(p.x).toBeGreaterThan(rock.x + 20);
  });

  it('players climb onto benches, crates, drums and picnic tables too (lamp posts still stop them)', () => {
    const { w, p } = setup();
    for (const id of ['deco_bench', 'deco_crate', 'deco_barrel', 'deco_picnic']) {
      expect(NODE_KINDS[id].climb).toBe(true);
      const n = w.map.nodes.find((o) => o.kind === id)!;
      expect(w.blocked(n.x, n.y, p.radius, p, false, { x: n.x - 4, y: n.y })).toBe(false);
      expect(w.blocked(n.x, n.y, 12, null)).toBe(true);
    }
    expect(NODE_KINDS.deco_lamp.climb).toBeFalsy();
    const lamp = w.map.nodes.find((o) => o.kind === 'deco_lamp')!;
    expect(w.blocked(lamp.x, lamp.y, p.radius, p, false, { x: lamp.x - 4, y: lamp.y })).toBe(true);
  });

  it('crates and drums are not climbed straight off the ground, only from something beside them', () => {
    const { w, p } = setup();
    const m = w.map;
    const flat = (x: number, y: number) => {
      const t = w.tileAt(x, y);
      return !isWaterTile(t) && t !== TT.CLIFF && t !== TT.WALL && t !== TT.PLANK && Math.abs(groundAt(m, x, y) - groundAt(m, x - 96, y)) < 0.05;
    };
    expect(NODE_KINDS.deco_crate.tall && NODE_KINDS.deco_barrel.tall).toBe(true);
    expect(NODE_KINDS.deco_bench.tall || NODE_KINDS.deco_picnic.tall || NODE_KINDS.rock.tall).toBeFalsy();
    // a crate with open level ground on its west side and nothing else close by
    const crate = m.nodes.find((n, i) => {
      if (n.kind !== 'deco_crate' || !w.nodeAlive(i + 1) || !flat(n.x, n.y) || !flat(n.x + 48, n.y)) return false;
      if ([...w.structs.values()].some((s) => Math.abs(s.x - n.x) < 160 && Math.abs(s.y - n.y) < 80)) return false;
      return !m.nodes.some((o, j) => j !== i && NODE_KINDS[o.kind].radius && Math.abs(o.y - n.y) < 50 && o.x > n.x - 130 && o.x < n.x + 70);
    })!;
    expect(crate).toBeTruthy();
    const walkEast = () => {
      p.x = crate.x - 90;
      p.y = crate.y;
      let closest = Infinity;
      w.handle(p.id, { t: 'in', mx: 1, my: 0, ax: 1, ay: 0, fire: false, run: false } as never);
      for (let k = 0; k < 20 * 4; k++) {
        w.step(TICK_DT);
        closest = Math.min(closest, Math.hypot(p.x - crate.x, p.y - crate.y));
      }
      w.handle(p.id, { t: 'in', mx: 0, my: 0, ax: 1, ay: 0, fire: false, run: false } as never);
      return closest;
    };
    // from the ground: stopped at its side
    expect(walkEast()).toBeGreaterThan(p.radius + NODE_KINDS.deco_crate.radius - 2);
    expect(w.blocked(crate.x - 18, crate.y, p.radius, p, false, { x: crate.x - 26, y: crate.y })).toBe(true);
    // a bench put beside it is the step up: onto the bench, then the crate
    const bench = { id: w.newId(), kind: 'bench', x: crate.x - 34, y: crate.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct;
    w.addStruct(bench);
    expect(walkEast()).toBeLessThan(6);
    // standing on it, one walks about on top and off the far side
    expect(w.blocked(crate.x + 3, crate.y, p.radius, p, false, { x: crate.x, y: crate.y })).toBe(false);
    w.removeStruct(bench.id);
    // higher ground beside a drum is as good as a bench; a drum on the ground is not
    const drum = m.nodes.find((n) => n.kind === 'deco_barrel')!;
    const k = NODE_KINDS.deco_barrel;
    const beside = { x: drum.x - (k.radius + p.radius + 4), y: drum.y };
    const feet = w.feetAt(beside.x, beside.y, p.radius);
    const top = standHeight(m, drum.x, drum.y) + k.height!;
    expect(w.blocked(drum.x - (k.radius + p.radius - 3), drum.y, p.radius, p, false, beside)).toBe(top - feet > 0.65);
  });
});

describe('the main lake', () => {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const m = w.map;
  const W = m.w;
  // the lake's water: everything joined to its middle
  const lake = new Set<number>();
  const region = m.regions.find((r) => r.id === 'main_lake')!;
  const todo = [Math.floor(region.y / 32) * W + Math.floor(region.x / 32)];
  expect(m.tiles[todo[0]]).toBe(TT.WATER);
  while (todo.length) {
    const i = todo.pop()!;
    if (lake.has(i) || m.tiles[i] !== TT.WATER) continue;
    lake.add(i);
    todo.push(i - 1, i + 1, i - W, i + W);
  }
  /** land (beach, piers, points) right at the lake's edge */
  const edge = new Set<number>();
  for (const i of lake) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const j = i + oy * W + ox;
    if (!isWaterTile(m.tiles[j])) edge.add(j);
  }
  // tiles changed by hand in the map editor are the designer's (an islet built out in the lake, say)
  const hand = new Set<number>();
  const cells = officialEdits(m.seed)?.cells ?? [];
  for (let k = 0; k < cells.length; k += 4) hand.add(cells[k]);
  const shore = [...edge].filter((i) => !hand.has(i));
  const spots = m.fishSpots.filter((f) => lake.has(Math.floor(f.y / 32) * W + Math.floor(f.x / 32)) && f.table === 'lake');
  const reach = ITEMS.rod.rod!.range;
  const near = (x: number, y: number, r: number) => spots.some((s) => Math.hypot(s.x - x, s.y - y) <= r);
  const props = (kind: string) => m.nodes.filter((n) => n.kind === kind && !n.added && Math.hypot(n.x - region.x, n.y - region.y) < region.r + 6 * 32);
  /** the hut, the rack and the log benches stand a little further back from the water */
  const byLake = (kind: string) => m.nodes.filter((n) => n.kind === kind && !n.added && Math.hypot(n.x - region.x, n.y - region.y) < region.r + 10 * 32);
  /** the map point at (lx, lz) px in prop n's own frame (x along it, z across it) */
  const local = (n: NodeSpawn, lx: number, lz: number) => {
    const a = nodeTurn(n);
    return { x: n.x + lx * Math.cos(a) + lz * Math.sin(a), y: n.y - lx * Math.sin(a) + lz * Math.cos(a) };
  };

  it('is reached from low ground all the way round: no wall over the water', () => {
    expect(shore.length).toBeGreaterThan(200);
    for (const i of shore) expect(m.elev[i], `${i % W},${Math.floor(i / W)}`).toBe(0);
    // no cliff anywhere near the water either
    for (const i of lake) for (let oy = -4; oy <= 4; oy++) for (let ox = -4; ox <= 4; ox++) expect(m.tiles[i + oy * W + ox]).not.toBe(TT.CLIFF);
  });

  it('has piers out over the water, flat stones and stumps to stand on, a boat tied up', () => {
    // piers: groups of planks joined together
    const planks = new Set(shore.filter((i) => m.tiles[i] === TT.PLANK));
    let piers = 0;
    const seen = new Set<number>();
    for (const i of planks) {
      if (seen.has(i)) continue;
      piers++;
      const q = [i];
      while (q.length) {
        const j = q.pop()!;
        if (seen.has(j) || m.tiles[j] !== TT.PLANK) continue;
        seen.add(j);
        q.push(j - 1, j + 1, j - W, j + W);
      }
    }
    expect(piers).toBeGreaterThanOrEqual(4);
    const stands = [...props('deco_flatrock'), ...props('deco_stump')];
    expect(stands.length).toBeGreaterThanOrEqual(8);
    for (const n of stands) {
      // low enough to step up onto (not walked round), on dry land, a fishing spot in reach
      expect(NODE_KINDS[n.kind].height!).toBeLessThanOrEqual(0.5);
      expect(isWaterTile(m.tiles[Math.floor(n.y / 32) * W + Math.floor(n.x / 32)])).toBe(false);
      expect(w.blocked(n.x, n.y, 10, null)).toBe(false);
      expect(near(n.x, n.y, reach), `${n.kind} ${n.x},${n.y}`).toBe(true);
    }
    // the public boat's place: on the water, right beside a pier
    expect(m.boats.length).toBe(1);
    const b = m.boats[0];
    const bi = Math.floor(b.y / 32) * W + Math.floor(b.x / 32);
    expect(lake.has(bi)).toBe(true);
    expect([bi - 1, bi + 1, bi - W, bi + W].some((j) => m.tiles[j] === TT.PLANK)).toBe(true);
    // reeds and lilies grow on the water and are swum through
    const plants = [...props('deco_reed'), ...props('deco_lily')];
    expect(plants.length).toBeGreaterThan(20);
    for (const n of plants) {
      expect(m.tiles[Math.floor(n.y / 32) * W + Math.floor(n.x / 32)]).toBe(TT.WATER);
      expect(w.blocked(n.x, n.y, 10, null)).toBe(false);
    }
  });

  it('has fishing spots all along the shore: from (nearly) anywhere at the water one is in reach', () => {
    expect(spots.length).toBeGreaterThan(40);
    expect(spots.every((s) => s.table === 'lake')).toBe(true);
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2.5 * 32);
    // the fishing button shows within reach + 10
    const ok = shore.filter((i) => near((i % W) * 32 + 16, Math.floor(i / W) * 32 + 16, reach + 10)).length;
    expect(ok / shore.length).toBeGreaterThan(0.97);
  });

  it('has two spots in the middle that no cast from the shore, a pier or a stone reaches', () => {
    const heart = m.fishSpots.filter((f) => f.table === 'lake_heart');
    expect(heart.length).toBe(2);
    expect(Math.hypot(heart[0].x - heart[1].x, heart[0].y - heart[1].y)).toBeGreaterThanOrEqual(8 * 32);
    const longest = Math.max(...Object.values(ITEMS).map((it) => it.rod?.range ?? 0)) + 20;
    expect(m.boatOnly?.size).toBeGreaterThan(0);
    for (const f of heart) {
      expect(lake.has(Math.floor(f.y / 32) * W + Math.floor(f.x / 32))).toBe(true);
      // the nearest place one walks or swims to: any corner of any dry tile around,
      // but not the deck out in the lake (only a boat gets there, so a cast from it is fine)
      let nearest = Infinity;
      for (let ty = Math.floor(f.y / 32) - 12; ty <= Math.floor(f.y / 32) + 12; ty++) for (let tx = Math.floor(f.x / 32) - 12; tx <= Math.floor(f.x / 32) + 12; tx++) {
        if (isWaterTile(m.tiles[ty * W + tx]) || m.boatOnly?.has(ty * W + tx)) continue;
        const cx = Math.max(tx * 32, Math.min(f.x, tx * 32 + 32));
        const cy = Math.max(ty * 32, Math.min(f.y, ty * 32 + 32));
        nearest = Math.min(nearest, Math.hypot(f.x - cx, f.y - cy));
      }
      expect(nearest).toBeGreaterThan(longest);
    }
  });

  it('the better fish bite a little more often out in the middle', () => {
    const odds = (table: string) => {
      let good = 0;
      let all = 0;
      for (const id of FISH_TABLES[table]) {
        const r = FISH.find((f) => f.id === id)!.rarity;
        const wt = { common: 60, rare: 26, epic: 11, legendary: 3 }[r] * (r === 'common' ? 1 : TABLE_LUCK[table] ?? 1);
        all += wt;
        if (r !== 'common') good += wt;
      }
      return good / all;
    };
    expect(odds('lake_heart') - odds('lake')).toBeGreaterThan(0.04);
    expect(odds('lake_heart') - odds('lake')).toBeLessThan(0.12);
  });

  it('a public boat waits at the pier: anyone rows it, it stays where left, goes back after 2 minutes, and is never bagged or broken', () => {
    const { w: w2, p } = setup();
    const home = w2.map.boats[0];
    const pubs = () => [...w2.structs.values()].filter((s) => s.pub === 1);
    expect(pubs().length).toBe(1);
    let boat = pubs()[0];
    expect(Math.hypot(boat.x - home.x, boat.y - home.y)).toBeLessThan(1);
    // not mine, but I may take it; it can't go in the bag or be broken
    p.x = home.x;
    p.y = home.y - 32;
    const bagged = () => p.inv.filter((s) => s?.id === 'boat').length;
    w2.handle(p.id, { t: 'act', a: 'pickup', id: boat.id });
    expect(bagged()).toBe(0);
    expect(w2.structs.has(boat.id)).toBe(true);
    combat.damageStruct(w2, boat, 999, p);
    expect(w2.structs.has(boat.id)).toBe(true);
    w2.handle(p.id, { t: 'act', a: 'board', id: boat.id });
    expect(p.inBoat).toBe(true);
    expect(pubs().length).toBe(0);
    // rowing it doesn't make another one turn up at the pier
    for (let i = 0; i < 40; i++) w2.step();
    expect(pubs().length).toBe(0);
    // row along the pier a little and step off onto it: the boat stays there, still public
    // (it has floated clear of the pier by now)
    p.x = home.x - 32;
    const leftAt = { x: p.x, y: p.y };
    w2.handle(p.id, { t: 'act', a: 'boat' });
    expect(p.inBoat).toBe(false);
    expect(pubs().length).toBe(1);
    boat = pubs()[0];
    expect(boat.owner).toBe('');
    expect(Math.hypot(boat.x - leftAt.x, boat.y - leftAt.y)).toBeLessThan(1);
    expect(bagged()).toBe(0);
    // left alone for two minutes, it is back at its pier
    for (let t = 0; t < 110 * 20; t++) w2.step();
    expect(Math.hypot(pubs()[0].x - home.x, pubs()[0].y - home.y)).toBeGreaterThan(16);
    for (let t = 0; t < 15 * 20; t++) w2.step();
    expect(pubs().length).toBe(1);
    expect(Math.hypot(pubs()[0].x - home.x, pubs()[0].y - home.y)).toBeLessThan(1);
    // someone drowning (or leaving) in it: it turns up at the pier again
    p.x = home.x;
    p.y = home.y - 32;
    w2.handle(p.id, { t: 'act', a: 'board', id: pubs()[0].id });
    expect(p.inBoat).toBe(true);
    w2.killPlayer(p, 'test', null);
    for (let i = 0; i < 20; i++) w2.step();
    expect(pubs().length).toBe(1);
  });

  it('no fishing while swimming', () => {
    const { w: w2, p } = setup();
    const f = w2.map.fishSpots.find((s) => s.table === 'lake')!;
    p.x = f.x + 40;
    p.y = f.y;
    p.swimming = true;
    p.equip.hand = { id: 'rod', n: 1 };
    w2.handle(p.id, { t: 'act', a: 'fishCast', spot: f.id });
    expect(p.fishing).toBeNull();
  });

  it('fishing from a flat stone', () => {
    const { w: w2, p } = setup();
    const stone = w2.map.nodes.find((n) => n.kind === 'deco_flatrock' && Math.hypot(n.x - region.x, n.y - region.y) < region.r)!;
    p.x = stone.x;
    p.y = stone.y;
    p.equip.hand = { id: 'rod', n: 1 };
    const spot = spots.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
    w2.handle(p.id, { t: 'act', a: 'fishCast', spot: spot.id });
    expect(p.fishing?.phase).toBe('wait');
  });

  it('has a fishing hut, a drying rack and log benches on dry, level ground, with nothing growing inside them', () => {
    const huts = byLake('deco_hut');
    const racks = byLake('deco_fishrack');
    const logs = byLake('deco_logbench');
    expect(huts.length).toBe(1);
    expect(racks.length).toBe(1);
    expect(logs.length).toBeGreaterThanOrEqual(3);
    for (const n of [...huts, ...racks, ...logs]) {
      const e = m.elev[Math.floor(n.y / 32) * W + Math.floor(n.x / 32)];
      for (const [x, y] of boxTiles(n)) {
        const i = y * W + x;
        expect(isWaterTile(m.tiles[i]) || [TT.PLANK, TT.ROAD, TT.CLIFF, TT.WALL].includes(m.tiles[i]), `${n.kind} on ${x},${y}`).toBe(false);
        expect(m.elev[i]).toBe(e);
        expect(m.ramp[i]).toBe(0);
      }
      for (const o of m.nodes) if (o !== n && NODE_KINDS[o.kind].radius && nodeGap(n, o.x, o.y) < 0) expect.fail(`${o.kind} inside the ${n.kind}`);
    }
    // turned by the map code, which is not an edit of the map
    expect(logs.some((n) => n.face && Math.abs(Math.sin(n.face)) > 0.9)).toBe(true);
    for (const n of logs) expect(n.rot).toBeUndefined();
  });

  it('the hut and the rack are solid along all their length, for walkers and animals alike', () => {
    const { w: w2, p } = setup();
    const r = p.radius;
    for (const n of [...byLake('deco_hut'), ...byLake('deco_fishrack')]) {
      const [hx, hz] = NODE_KINDS[n.kind].box!;
      for (const [lx, lz] of [[0, 0], [hx - 3, 0], [3 - hx, 0], [0, hz - 3], [hx - 3, 3 - hz]]) {
        const q = local(n, lx, lz);
        const from = local(n, lx + Math.sign(lx || 1) * (hx + 40), lz);
        expect(w2.blocked(q.x, q.y, r, p, false, from), `${n.kind} at ${lx},${lz}`).toBe(true);
        expect(w2.blocked(q.x, q.y, 12, null), `${n.kind} at ${lx},${lz} (an animal)`).toBe(true);
      }
      // well past an end it stops nobody (the rack's own circle is only ${NODE_KINDS.deco_fishrack.radius} px)
      expect(nodeGap(n, local(n, hx + r + 2, 0).x, local(n, hx + r + 2, 0).y)).toBeGreaterThan(r);
    }
  });

  it('one steps up onto a log bench anywhere along it, and stands on top', () => {
    const { w: w2, p } = setup();
    const k = NODE_KINDS.deco_logbench;
    for (const n of byLake('deco_logbench')) {
      const top = standHeight(w2.map, n.x, n.y) + k.height!;
      for (const lx of [0, k.box![0] - 4, 4 - k.box![0]]) {
        const q = local(n, lx, 0);
        expect(w2.blocked(q.x, q.y, p.radius, p, false, local(n, lx, k.box![1] + p.radius + 4))).toBe(false);
        expect(w2.feetAt(q.x, q.y, p.radius)).toBeCloseTo(top, 3);
      }
      // past its end: back on the ground
      const off = local(n, k.box![0] + p.radius + 6, 0);
      expect(w2.feetAt(off.x, off.y, p.radius)).toBeLessThan(standHeight(w2.map, off.x, off.y) + 0.2);
    }
  });

  it('nothing is put down inside the hut or the rack', () => {
    const { w: w2, p } = setup();
    for (const n of [...byLake('deco_hut'), ...byLake('deco_fishrack')]) {
      const [hx, hz] = NODE_KINDS[n.kind].box!;
      const at = local(n, 0, hz + 30);
      p.x = at.x;
      p.y = at.y;
      for (const lx of [0, hx - 6, 6 - hx]) {
        const q = local(n, lx, 0);
        expect(placeProblem(placeCtx(w2, p), 'bonfire', q.x, q.y, 0), `${n.kind} at ${lx}`).toBe('나무나 바위와 겹칩니다.');
      }
    }
  });

  it('the hut hides what is behind it', () => {
    const { w: w2 } = setup();
    const hut = byLake('deco_hut')[0];
    const [hx, hz] = NODE_KINDS.deco_hut.box!;
    let looked = 0;
    for (const [ax, az] of [[hx + 40, 0], [0, hz + 40]]) {
      const a = local(hut, ax, az);
      const b = local(hut, -ax, -az);
      if (w2.blocked(a.x, a.y, 10, null) || w2.blocked(b.x, b.y, 10, null) || Math.abs(groundAt(w2.map, a.x, a.y) - groundAt(w2.map, b.x, b.y)) > 0.1) continue;
      looked++;
      expect(canSee(w2, a.x, a.y, b.x, b.y)).toBe(false);
      expect(shotClear(w2, a.x, a.y, b.x, b.y)).toBe(false);
    }
    expect(looked).toBeGreaterThan(0);
  });
});

describe('cliffs, line of sight and chasing', () => {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const m = w.map;
  const T = 32;
  // an upper grass tile with a lower grass tile to the south, open ground around both
  let edge: [number, number] | null = null;
  for (let y = 8; y < m.h - 8 && !edge; y++) for (let x = 8; x < m.w - 8 && !edge; x++) {
    let ok = true;
    for (let k = 0; k <= 5 && ok; k++) {
      const i = (y + 1 + k) * m.w + x;
      ok = m.elev[i] === 0 && !m.ramp[i] && m.tiles[i] === 3 && !w.blocked(x * T + 16, (y + 1 + k) * T + 16, 10, null);
    }
    const top = y * m.w + x;
    if (ok && m.elev[top] === 1 && !m.ramp[top] && m.tiles[top] === 3 && !w.blocked(x * T + 16, y * T + 16, 10, null)) edge = [x, y];
  }

  it('bullets from below hit the cliff, not the player standing on top', () => {
    expect(edge).not.toBeNull();
    const [x, y] = edge!;
    const top = { x: x * T + 16, y: y * T + 12 };
    const below = { x: x * T + 16, y: (y + 5) * T + 16 };
    expect(shotClear(w, below.x, below.y, top.x, top.y)).toBe(false);
    expect(shotClear(w, top.x, top.y, below.x, below.y)).toBe(false);
    const v = w.addPlayer({ name: 'victim', skin: 'player_orange', pid: 'v' });
    v.x = top.x;
    v.y = top.y;
    const e0 = v.energy;
    w.projs.set(9999, {
      id: 9999, kind: 'bullet', x: below.x, y: below.y, sx: below.x, sy: below.y, vx: 0, vy: -900, owner: -5, ownerPid: '', dmg: 10, range: 400,
      falloff: 0, radius: 0, structDmg: 0, pierce: false, fromCreature: true, item: 'enemy', z: standHeight(m, below.x, below.y),
    });
    for (let k = 0; k < 20; k++) w.step(TICK_DT);
    expect(v.energy).toBeGreaterThan(e0 - 1); // only idle drain, no 10 damage
    expect(w.projs.has(9999)).toBe(false);
    w.players.delete(v.id);
  });

  it('cannot see a player standing back from the cliff edge above', () => {
    const [x, y] = edge!;
    const below = { x: x * T + 16, y: (y + 2) * T + 16 };
    // further back on the upper level: hidden by the cliff (3 tiles back, the head still shows over the edge)
    let back: { x: number; y: number } | null = null;
    for (let k = 4; k < 8 && !back; k++) {
      const i = (y - k) * m.w + x;
      if (m.elev[i] === 1 && !m.ramp[i]) back = { x: x * T + 16, y: (y - k) * T + 16 };
    }
    if (back) expect(canSee(w, below.x, below.y, back.x, back.y)).toBe(false);
    // same level, open ground: visible
    expect(canSee(w, below.x, below.y, x * T + 16, (y + 5) * T + 16)).toBe(true);
  });

  it('finds a path up to a higher level by way of a ramp', () => {
    // a long ramp; start on the lower level beside the ramp foot, goal on top
    let r: { x: number; y: number; dd: number[] } | null = null;
    for (let i = 0; i < m.w * m.h && !r; i++) {
      const v = m.ramp[i];
      if (!v || ((v >> 3) & 3) !== 0 || ((v >> 5) & 3) !== 3) continue;
      const dd = [[0, -1], [1, 0], [0, 1], [-1, 0]][(v & 7) - 1];
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      const up = (y - dd[1]) * m.w + x - dd[0];
      const foot = (y + dd[1] * 3) * m.w + x + dd[0] * 3;
      if (m.elev[up] === m.elev[i] && !m.ramp[up] && tilePassable(w, up, false) && tilePassable(w, foot, false)) r = { x, y, dd };
    }
    expect(r).not.toBeNull();
    const { x, y, dd } = r!;
    const start = { x: (x + dd[0] * 3) * T + 16, y: (y + dd[1] * 3) * T + 16 };
    const goal = { x: (x - dd[0]) * T + 16, y: (y - dd[1]) * T + 16 };
    const path = findPath(w, start.x, start.y, goal.x, goal.y, { swim: false })!;
    expect(path).not.toBeNull();
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - goal.x, last.y - goal.y)).toBeLessThan(2);
    let prev = start;
    for (const p of path) {
      expect(standHeight(m, p.x, p.y) - standHeight(m, prev.x, prev.y)).toBeLessThanOrEqual(0.75);
      prev = p;
    }
  });

  it('walks along a jagged cliff top without an invisible wall', () => {
    // upper tile A with a drop to the south, its east neighbour B is upper with upper ground south of it too
    const p = w.addPlayer({ name: 'edge', skin: 'player_orange', pid: 'e' });
    let tried = 0;
    const up = (x: number, y: number) => {
      const i = y * m.w + x;
      return m.elev[i] === 1 && !m.ramp[i] && m.tiles[i] === 3;
    };
    for (let y = 5; y < m.h - 5 && tried < 8; y++) for (let x = 5; x < m.w - 5 && tried < 8; x++) {
      const low = (y + 1) * m.w + x;
      if (!up(x, y) || !up(x + 1, y) || !up(x + 1, y + 1) || !up(x + 2, y) || m.elev[low] !== 0 || m.ramp[low]) continue;
      const sx = x * T + 10;
      const sy = y * T + 27; // feet on A, body hanging over the drop
      if (w.blocked(sx, sy, p.radius, p) || w.blocked((x + 2) * T + 16, sy, p.radius, p) || w.blocked((x + 1) * T + 16, sy, p.radius, p)) continue;
      tried++;
      p.x = sx;
      p.y = sy;
      for (let k = 0; k < 20; k++) {
        p.input.mx = 1;
        p.input.my = 0;
        w.step(TICK_DT);
      }
      p.input.mx = 0;
      expect(p.x - sx, `edge ${x},${y}`).toBeGreaterThan(T);
    }
    expect(tried).toBeGreaterThan(0);
    w.players.delete(p.id);
  });

  it('a wolf chases a player up onto a higher level by the ramp', () => {
    let r: { x: number; y: number; dd: number[] } | null = null;
    for (let i = 0; i < m.w * m.h && !r; i++) {
      const v = m.ramp[i];
      if (!v || ((v >> 3) & 3) !== 0 || ((v >> 5) & 3) !== 3) continue;
      const dd = [[0, -1], [1, 0], [0, 1], [-1, 0]][(v & 7) - 1];
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      const up = (y - dd[1] * 2) * m.w + x - dd[0] * 2;
      const foot = (y + dd[1] * 4) * m.w + x + dd[0] * 4;
      const side = (y + dd[1] * 4 + dd[0] * 2) * m.w + x + dd[0] * 4 + dd[1] * 2;
      // (the wolf's and the player's spots must be clear of rocks and trees too)
      if (m.elev[up] === m.elev[i] && !m.ramp[up] && tilePassable(w, up, false) && tilePassable(w, foot, false) && tilePassable(w, side, false) &&
        !w.townAt(x * T, y * T) && !w.blocked((x + dd[0] * 4 + dd[1] * 2) * T + 16, (y + dd[1] * 4 + dd[0] * 2) * T + 16, 14, null) &&
        !w.blocked((x - dd[0] * 2) * T + 16, (y - dd[1] * 2) * T + 16, 14, null)) r = { x, y, dd };
    }
    expect(r).not.toBeNull();
    const { x, y, dd } = r!;
    const p = w.addPlayer({ name: 'prey', skin: 'player_orange', pid: 'prey' });
    p.x = (x - dd[0] * 2) * T + 16;
    p.y = (y - dd[1] * 2) * T + 16;
    const wolf = w.spawnCreature('wolf', (x + dd[0] * 4 + dd[1] * 2) * T + 16, (y + dd[1] * 4 + dd[0] * 2) * T + 16, -1);
    wolf.homeX = wolf.x;
    wolf.homeY = wolf.y;
    wolf.homeR = 600;
    wolf.state = 'search';
    wolf.target = p.id;
    wolf.seenX = p.x;
    wolf.seenY = p.y;
    wolf.seenAt = w.time;
    wolf.t = 99;
    let best = Infinity;
    for (let k = 0; k < 20 * 10; k++) {
      p.energy = 100;
      w.step(TICK_DT);
      best = Math.min(best, Math.hypot(wolf.x - p.x, wolf.y - p.y));
    }
    expect(best).toBeLessThan(60);
    w.players.delete(p.id);
    w.creatures.delete(wolf.id);
  });

  it('walks up a ramp hugging either side without sticking at the top', () => {
    const p = w.addPlayer({ name: 'climber', skin: 'player_orange', pid: 'c' });
    let tried = 0;
    for (let i = 0; i < m.w * m.h && tried < 6; i++) {
      const v = m.ramp[i];
      if (!v || ((v >> 3) & 3) !== 2 || ((v >> 5) & 3) !== 3) continue;
      const dd = [[0, -1], [1, 0], [0, 1], [-1, 0]][(v & 7) - 1];
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      const top = { x: (x - dd[0] * 3) * T + 16, y: (y - dd[1] * 3) * T + 16 }; // the upper tile past the ramp
      const foot = { x: (x + dd[0]) * T + 16, y: (y + dd[1]) * T + 16 };
      const ti = Math.floor(top.y / T) * m.w + Math.floor(top.x / T);
      if (m.ramp[ti] || !tilePassable(w, ti, false) || w.blocked(top.x, top.y, 10, null) || w.blocked(foot.x, foot.y, 10, null)) continue;
      tried++;
      for (const side of [-7, 0, 7]) {
        p.x = foot.x + dd[1] * side;
        p.y = foot.y + dd[0] * side;
        if (w.blocked(p.x, p.y, p.radius, p)) continue;
        p.energy = 100;
        for (let k = 0; k < 20 * 3; k++) {
          p.input.mx = -dd[0];
          p.input.my = -dd[1];
          w.step(TICK_DT);
        }
        p.input.mx = p.input.my = 0;
        const along = (p.x - foot.x) * -dd[0] + (p.y - foot.y) * -dd[1];
        expect(along, `ramp ${x},${y} side ${side}`).toBeGreaterThan(3.5 * T);
      }
    }
    expect(tried).toBeGreaterThan(0);
    w.players.delete(p.id);
  });
});

describe('hostiles give up', () => {
  const w = createWorld({ ...DEFAULT_CONFIG });
  it('stop chasing a player who reaches a ferry dock', () => {
    const dock = w.map.docks[0];
    const p = w.addPlayer({ name: 'safe', skin: 'player_orange', pid: 'safe' });
    p.x = dock.x;
    p.y = dock.y;
    const wolf = w.spawnCreature('wolf', dock.x + 150, dock.y, -1);
    wolf.homeX = dock.x + 600;
    wolf.homeY = dock.y;
    wolf.homeR = 400;
    wolf.state = 'chase';
    wolf.target = p.id;
    wolf.chaseStart = w.time;
    wolf.seen = true;
    for (let k = 0; k < 20 * 3; k++) {
      p.energy = 100;
      w.step(TICK_DT);
    }
    expect(['return', 'wander', 'idle']).toContain(wolf.state as string);
    expect(p.energy).toBeGreaterThan(95);
  });
  it('stop chasing after a long chase far from home', () => {
    const wolf = w.spawnCreature('wolf', 1000, 1000, -1);
    wolf.state = 'chase';
    wolf.chaseStart = w.time - 30;
    wolf.target = [...w.players.values()][0].id;
    w.step(TICK_DT);
    expect(wolf.state).not.toBe('chase');
  });
});

describe('creatures strike', () => {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: 'prey', skin: 'player_orange', pid: 'prey' });
  const melee = Object.values(CREATURES).filter((d) => d.dmg && !d.ranged);
  // flat open grass well away from any town
  const m = w.map;
  let spot: { x: number; y: number } | null = null;
  for (let y = 20; y < m.h - 20 && !spot; y += 4) for (let x = 20; x < m.w - 20 && !spot; x += 4) {
    if (m.tiles[y * m.w + x] !== 3 || m.towns.some((t) => Math.hypot(t.x - x * 32, t.y - y * 32) < t.r + 500)) continue;
    let ok = true;
    for (let dy = -6; dy <= 6 && ok; dy++) for (let dx = -6; dx <= 6 && ok; dx++) {
      const i = (y + dy) * m.w + x + dx;
      ok = m.elev[i] === 0 && !m.ramp[i] && tilePassable(w, i, false) && !w.blocked((x + dx) * 32 + 16, (y + dy) * 32 + 16, 16, null);
    }
    if (ok) spot = { x: x * 32 + 16, y: y * 32 + 16 };
  }
  /** One creature after the player on that meadow, with nobody else about; stepped until it draws back to strike. */
  const attack = (type: string) => {
    for (const id of [...w.creatures.keys()]) w.creatures.delete(id);
    Object.assign(p, { x: spot!.x, y: spot!.y, energy: 100 });
    const c = w.spawnCreature(type, p.x + 90, p.y, -1);
    Object.assign(c, { homeR: 900, state: 'chase', target: p.id, chaseStart: w.time, angryUntil: w.time + 999, seen: true, seenAt: w.time });
    for (let k = 0; k < 40 && !c.lastAttack; k++) w.step(TICK_DT);
    expect(c.lastAttack, `${type} attacks`).toBeGreaterThan(0);
    return c;
  };

  it('each has its own move, over before the next one starts; the shooters have a gun', () => {
    expect(spot).not.toBeNull();
    expect(melee.length).toBeGreaterThan(7);
    for (const d of Object.values(CREATURES)) {
      if (!d.dmg) continue;
      if (d.ranged) expect(ITEMS[d.gun ?? '']?.weapon, d.id).toBeTruthy();
      else {
        expect(d.attack, d.id).toBeTruthy();
        expect(d.attack!.hit).toBeLessThan(d.attack!.dur);
        expect(d.attack!.dur, d.id).toBeLessThan(1 / d.attackRate!);
      }
    }
  });

  it('draw back first: the blow lands when the move says, as hard as ever', () => {
    for (const d of melee) {
      const c = attack(d.id);
      const t0 = c.lastAttack;
      expect(p.energy, d.id).toBeGreaterThan(99.5);
      while (p.energy > 99.5 && w.time < t0 + 2) w.step(TICK_DT);
      expect(w.time - t0, d.id).toBeGreaterThanOrEqual(d.attack!.hit - 1e-6);
      expect(w.time - t0, d.id).toBeLessThan(d.attack!.hit + TICK_DT * 1.5);
      expect(100 - p.energy, d.id).toBeCloseTo(d.dmg!, 0);
    }
  });

  it('miss someone who got away in time, and strike no more once dead', () => {
    attack('bear');
    p.x -= 200;
    for (let k = 0; k < 16; k++) w.step(TICK_DT);
    expect(p.energy).toBeGreaterThan(99.5);
    const wolf = attack('wolf');
    combat.killCreature(w, wolf, null);
    for (let k = 0; k < 16; k++) w.step(TICK_DT);
    expect(p.energy).toBeGreaterThan(99.5);
  });

  it('strike as often as their rate says at someone standing still, and stop short of them', () => {
    for (const d of melee) {
      const c = attack(d.id);
      let hits = 0;
      const secs = 10;
      for (let k = 0; k < secs / TICK_DT; k++) {
        p.energy = 100;
        w.step(TICK_DT);
        if (p.energy < 99) hits++;
      }
      // (a turn starts on the first tick after 1 / rate)
      const most = secs * d.attackRate!;
      expect(hits, d.id).toBeLessThanOrEqual(Math.ceil(most));
      expect(hits, d.id).toBeGreaterThanOrEqual(Math.floor(secs / (1 / d.attackRate! + TICK_DT * 1.5)) - 1);
      expect(Math.hypot(c.x - p.x, c.y - p.y), d.id).toBeGreaterThan(d.attackRange! - 4);
    }
  });
});

describe('dropping', () => {
  it('a dropped item stays on the ground until you walk away and come back', () => {
    const w = createWorld({ ...DEFAULT_CONFIG });
    const p = w.addPlayer({ name: 'd', skin: 'player_orange', pid: 'd' });
    w.give(p, 'metal_scrap', 3);
    const i = p.inv.findIndex((s) => s?.id === 'metal_scrap');
    w.handle(p.id, { t: 'act', a: 'drop', slot: i, n: 3 });
    for (let k = 0; k < 20 * 4; k++) w.step(TICK_DT);
    expect(p.inv.some((s) => s?.id === 'metal_scrap')).toBe(false);
    const x0 = p.x;
    p.x += 300;
    for (let k = 0; k < 20; k++) w.step(TICK_DT);
    p.x = x0;
    for (let k = 0; k < 5; k++) w.step(TICK_DT);
    expect(p.inv.some((s) => s?.id === 'metal_scrap')).toBe(true);
  });
});

describe('placing things', () => {
  it('refuses overlaps, allows a rug under a sofa, rotates in quarter turns', () => {
    const { w, p } = setup();
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = n.x + 140, y = n.y;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 260) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32) && !w.blocked(x, y, 44, p) && !w.blocked(x, y + 100, 36, p) && w.tileAt(x, y) === 3 && Math.abs(standHeight(w.map, x, y) - standHeight(w.map, x, y + 60)) < 0.3 && Math.abs(standHeight(w.map, x, y) - standHeight(w.map, x, y + 100)) < 0.3) { spot = { x, y }; break; }
    }
    p.x = spot.x; p.y = spot.y + 60;
    w.give(p, 'tent', 1); w.give(p, 'cabinet', 2); w.give(p, 'rug_blue', 1); w.give(p, 'sofa', 1);
    const slot = (id: string) => p.inv.findIndex((s) => s?.id === id);
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('tent'), x: spot.x, y: spot.y, rot: 0 });
    const tent = [...w.structs.values()].find((s) => s.kind === 'tent')!;
    // outside, near the tent: a vending machine goes up
    w.give(p, 'vending', 1);
    const said: string[] = [];
    const n0 = w.notice.bind(w);
    w.notice = (pp, t, k) => { said.push(t); n0(pp, t, k); };
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('vending'), x: spot.x, y: spot.y + 100, rot: 0 });
    if (![...w.structs.values()].some((s) => s.kind === 'vending')) console.log('DBG', JSON.stringify(spot), !!tent, said.join(' / '));
    expect([...w.structs.values()].some((s) => s.kind === 'vending')).toBe(true);
    // a wolf on the player's heels gives up once they are inside
    const wolf = w.spawnCreature('wolf', p.x + 60, p.y, -1);
    wolf.homeR = 600;
    wolf.state = 'chase';
    wolf.target = p.id;
    wolf.chaseStart = w.time;
    w.handle(p.id, { t: 'act', a: 'enter', id: tent.id });
    const e0 = p.energy;
    for (let k = 0; k < 20 * 3; k++) w.step(TICK_DT);
    expect(wolf.state).not.toBe('chase');
    expect(p.energy).toBeGreaterThan(e0 - 2);
    w.creatures.delete(wolf.id);
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('cabinet'), x: spot.x + 50, y: spot.y - 20, rot: 3 });
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('cabinet'), x: spot.x + 55, y: spot.y - 15, rot: 0 });
    const cabs = [...w.structs.values()].filter((s) => s.kind === 'cabinet');
    expect(cabs.length).toBe(1);
    expect(cabs[0].rot).toBe(3);
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('rug_blue'), x: spot.x - 30, y: spot.y + 10, rot: 0 });
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('sofa'), x: spot.x - 30, y: spot.y + 10, rot: 0 });
    expect([...w.structs.values()].filter((s) => s.kind === 'rug_blue' || s.kind === 'sofa').length).toBe(2);
  });

  it('a house can have only one greenhouse and one sauna', () => {
    const { w, p } = setup();
    // round a house (128 x 96): north, south, west and east of it
    const offs = [[0, 0], [0, 125], [0, -125], [-135, 0], [135, 0]];
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = n.x + 260, y = n.y;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 300) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32) &&
        offs.every(([dx, dy]) => w.tileAt(x + dx, y + dy) === 3 && !w.blocked(x + dx, y + dy, 48, p) && Math.abs(standHeight(w.map, x + dx, y + dy) - standHeight(w.map, x, y)) < 0.2)) { spot = { x, y }; break; }
    }
    p.x = spot.x; p.y = spot.y + 60;
    w.give(p, 'tent', 1); w.give(p, 'greenhouse', 2); w.give(p, 'sauna', 2);
    const said: string[] = [];
    const n0 = w.notice.bind(w);
    w.notice = (pp, t, k) => { said.push(t); n0(pp, t, k); };
    const slot = (id: string) => p.inv.findIndex((s) => s?.id === id);
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('tent'), x: spot.x, y: spot.y, rot: 0 });
    const tent = [...w.structs.values()].find((s) => s.kind === 'tent')!;
    tent.house!.stage = 'house';
    const count = (k: string) => [...w.structs.values()].filter((s) => s.kind === k).length;
    const put = (id: string, dx: number, dy: number) => {
      p.x = spot.x + dx * 1.6;
      p.y = spot.y + dy * 1.6;
      w.handle(p.id, { t: 'act', a: 'place', slot: slot(id), x: spot.x + dx, y: spot.y + dy, rot: 0 });
    };
    put('greenhouse', 0, 125);
    expect(count('greenhouse')).toBe(1);
    put('greenhouse', 0, -125);
    expect(count('greenhouse')).toBe(1); // a second one is refused
    put('sauna', -135, 0);
    expect(count('sauna')).toBe(1);
    put('sauna', 135, 0);
    expect(count('sauna')).toBe(1);
    expect(said.filter((t) => t.includes('집마다 하나만')).length).toBe(2);
  });

  it('picking up or moving a greenhouse brings its crops and its seed along', () => {
    const { w, p } = setup();
    const n = (id: string) => p.inv.reduce((a, q) => a + (q?.id === id ? q.n : 0), 0);
    const put = (kind: string, more: object) => {
      const s = { id: w.newId(), kind, x: p.x, y: p.y - 40, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100, ...more } as never as Parameters<typeof w.addStruct>[0];
      w.addStruct(s);
      return s.id;
    };
    // two carrots ripe on their plots and one still growing: what is ripe comes, and all three seeds
    const beds = (list: [string, number][]) => ({ plots: Array.from({ length: 12 }, (_, i) => (list[i] ? { seed: list[i][0], plantedAt: w.time - list[i][1], grow: 360 } : null)) });
    let id = put('greenhouse', beds([['carrot', 400], ['carrot', 400], ['carrot', 100]]));
    w.handle(p.id, { t: 'act', a: 'pickup', id });
    expect(w.structs.has(id)).toBe(false);
    expect([n('greenhouse'), n('seed_carrot')]).toEqual([1, 3]);
    expect(n('carrot')).toBeGreaterThanOrEqual(4);
    expect(n('carrot')).toBeLessThanOrEqual(6);
    id = put('greenhouse', beds([['potato', 10]]));
    w.handle(p.id, { t: 'act', a: 'move', id });
    expect([n('greenhouse'), n('potato'), n('seed_potato')]).toEqual([2, 0, 1]);
    // a lit match fire can be put out, but the spent matches do not come back
    id = put('matches', {});
    w.handle(p.id, { t: 'act', a: 'pickup', id });
    expect(w.structs.has(id)).toBe(false);
    expect(n('matches')).toBe(0);
  });

  it('fence pieces join at corners and T joints, but not across each other', () => {
    const { w, p } = setup();
    const offs = [[0, 0], [64, 0], [-64, 0], [0, 64], [0, -64], [64, 64]];
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = Math.round((n.x + 200) / 32) * 32, y = Math.round(n.y / 32) * 32;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 300) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32) &&
        offs.every(([dx, dy]) => w.tileAt(x + dx, y + dy) === 3 && !w.blocked(x + dx, y + dy, 40, p) && Math.abs(standHeight(w.map, x + dx, y + dy) - standHeight(w.map, x, y)) < 0.05)) { spot = { x, y }; break; }
    }
    p.x = spot.x - 50; p.y = spot.y + 50;
    w.give(p, 'fence', 6);
    const slot = () => p.inv.findIndex((s) => s?.id === 'fence');
    const place = (x: number, y: number, rot: number) => w.handle(p.id, { t: 'act', a: 'place', slot: slot(), x, y, rot });
    const fences = () => [...w.structs.values()].filter((s) => s.kind === 'fence').length;
    // a straight run of two, then an L corner at its end (grid point spot.x + 32, spot.y)
    place(spot.x - 16, spot.y, 0);
    place(spot.x + 16, spot.y, 0);
    place(spot.x + 32, spot.y + 16, 1);
    expect(fences()).toBe(3);
    // a T: a piece going up from the middle joint of the run
    place(spot.x, spot.y - 16, 1);
    expect(fences()).toBe(4);
    // a piece right across the middle of another is still in the way
    place(spot.x - 16, spot.y, 1);
    expect(fences()).toBe(4);
  });

  it('benches stack two high and make steps; vending machines never stack', () => {
    const { w, p } = setup();
    const offs = [[0, 0], [0, 60], [80, 0], [-80, 0], [0, -60]];
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = n.x + 200, y = n.y;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 300) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32) &&
        offs.every(([dx, dy]) => w.tileAt(x + dx, y + dy) === 3 && !w.blocked(x + dx, y + dy, 40, p) && Math.abs(standHeight(w.map, x + dx, y + dy) - standHeight(w.map, x, y)) < 0.05)) { spot = { x, y }; break; }
    }
    p.x = spot.x; p.y = spot.y + 60;
    w.give(p, 'tent', 1); w.give(p, 'bench', 4); w.give(p, 'vending', 1); w.give(p, 'fence', 2);
    const said: string[] = [];
    const n0 = w.notice.bind(w);
    w.notice = (pp, t, k) => { said.push(t); n0(pp, t, k); };
    const slot = (id: string) => p.inv.findIndex((s) => s?.id === id);
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('tent'), x: spot.x, y: spot.y - 60, rot: 0 });
    const benches = () => [...w.structs.values()].filter((s) => s.kind === 'bench');
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('bench'), x: spot.x + 40, y: spot.y, rot: 0 });
    // a second bench put down a little off the first one's middle: it goes on top, centred
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('bench'), x: spot.x + 45, y: spot.y + 5, rot: 0 });
    expect(benches().length).toBe(2);
    const [low, high] = benches().sort((a, b) => (a.lift ?? 0) - (b.lift ?? 0));
    expect(high.stackOn).toBe(low.id);
    expect(high.lift).toBeCloseTo(0.6);
    expect([high.x, high.y]).toEqual([low.x, low.y]);
    // not three high
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('bench'), x: spot.x + 40, y: spot.y, rot: 0 });
    expect(benches().length).toBe(2);
    expect(said.some((t) => t.includes('2단까지만'))).toBe(true);
    // a vending machine won't go on a bench, and nothing goes on a vending machine
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('vending'), x: spot.x + 40, y: spot.y, rot: 0 });
    expect([...w.structs.values()].some((s) => s.kind === 'vending')).toBe(false);
    expect(said.some((t) => t.includes('쌓을 수 없습니다'))).toBe(true);
    // the lower bench can't be taken while something is on it
    w.handle(p.id, { t: 'act', a: 'pickup', id: low.id });
    expect(w.structs.has(low.id)).toBe(true);

    // walking: a single bench is a step; the double stack is not, from the ground
    const step = { id: w.newId(), kind: 'bench', x: low.x - 34, y: low.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct;
    w.addStruct(step);
    expect(w.blocked(low.x - 34, low.y, p.radius, p, false, { x: low.x - 70, y: low.y })).toBe(false); // onto the single bench
    expect(w.blocked(low.x, low.y, p.radius, p, false, { x: low.x, y: low.y + 50 })).toBe(true); // straight onto the stack from the ground
    expect(w.blocked(low.x, low.y, p.radius, p, false, { x: low.x - 34, y: low.y })).toBe(false); // from the step up onto the stack
    // from the top of the stack a fence beside it is no obstacle; from the ground it is
    const fence = { id: w.newId(), kind: 'fence', x: low.x + 22, y: low.y, rot: 1, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct;
    w.addStruct(fence);
    const walk = (x0: number, y0: number, dx: number) => {
      let x = x0;
      for (let k = 0; k < 40; k++) if (!w.blocked(x + dx, y0, p.radius, p, false, { x, y: y0 })) x += dx;
      return x;
    };
    expect(walk(low.x, low.y, 4)).toBeGreaterThan(fence.x + 40); // from the top of the stack: over it
    expect(walk(fence.x + 60, low.y, -4)).toBeGreaterThan(fence.x); // from the ground on the far side: stopped by it
    // the same over a shooting plate (as tall as two benches)
    w.removeStruct(fence.id);
    const plate = { ...fence, id: w.newId(), kind: 'shooting_plate' } as Struct;
    w.addStruct(plate);
    expect(walk(low.x, low.y, 4)).toBeGreaterThan(plate.x + 40);
    expect(walk(plate.x + 60, low.y, -4)).toBeGreaterThan(plate.x);
  });

  it('a boat is set on the water, boarded, moored again and picked up', () => {
    const { w, p } = setup();
    // a beach tile next to water
    let pair: { land: { x: number; y: number }; water: { x: number; y: number } } | null = null;
    for (let y = 5; y < w.map.h - 5 && !pair; y++) for (let x = 5; x < w.map.w - 5 && !pair; x++) {
      const i = y * w.map.w + x;
      if (w.map.tiles[i] !== 1 || w.map.tiles[i + 1] > 1 || [0, 1, 17].includes(w.map.tiles[i - 1])) continue;
      const land = { x: (x - 1) * 32 + 16, y: y * 32 + 16 };
      if (w.townAt(land.x, land.y) || w.blocked(land.x, land.y, 10, p)) continue;
      pair = { land, water: { x: x * 32 + 16, y: y * 32 + 16 } };
    }
    expect(pair).not.toBeNull();
    p.x = pair!.land.x; p.y = pair!.land.y;
    w.give(p, 'boat', 1);
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'boat'), x: pair!.water.x, y: pair!.water.y, rot: 0 });
    let boat = [...w.structs.values()].find((s) => s.kind === 'boat' && !s.pub)!;
    expect(boat).toBeTruthy();
    expect(p.inv.some((s) => s?.id === 'boat')).toBe(false);
    w.handle(p.id, { t: 'act', a: 'board', id: boat.id });
    expect(p.inBoat).toBe(true);
    expect(w.structs.has(boat.id)).toBe(false);
    // boats can't drive onto land
    expect(w.blocked(pair!.land.x, pair!.land.y, 10, p, true)).toBe(true);
    w.handle(p.id, { t: 'act', a: 'boat' });
    expect(p.inBoat).toBe(false);
    boat = [...w.structs.values()].find((s) => s.kind === 'boat' && !s.pub)!;
    expect(boat).toBeTruthy();
    w.handle(p.id, { t: 'act', a: 'pickup', id: boat.id });
    expect(p.inv.some((s) => s?.id === 'boat')).toBe(true);
  });

  it('a boat is never lost, however its rower comes off the water', () => {
    const { w, p } = setup();
    let pair: { land: { x: number; y: number }; water: { x: number; y: number } } | null = null;
    for (let y = 5; y < w.map.h - 5 && !pair; y++) for (let x = 5; x < w.map.w - 5 && !pair; x++) {
      const i = y * w.map.w + x;
      if (w.map.tiles[i] !== 1 || w.map.tiles[i + 1] !== 1 || w.map.tiles[i + 2] !== 1 || ![2, 3].includes(w.map.tiles[i - 1])) continue;
      const land = { x: (x - 1) * 32 + 16, y: y * 32 + 16 };
      if (w.townAt(land.x, land.y) || w.blocked(land.x, land.y, 10, p)) continue;
      pair = { land, water: { x: x * 32 + 16, y: y * 32 + 16 } };
    }
    expect(pair).not.toBeNull();
    const { land, water } = pair!;
    const mine = () => [...w.structs.values()].filter((s) => s.kind === 'boat' && !s.pub && s.owner === p.pid);
    const board = () => {
      p.x = water.x; p.y = water.y;
      w.handle(p.id, { t: 'act', a: 'board', id: mine()[0].id });
      expect(p.inBoat).toBe(true);
      expect(mine().length).toBe(0);
    };
    p.x = land.x; p.y = land.y;
    w.give(p, 'boat', 1);
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'boat'), x: water.x, y: water.y, rot: 0 });
    expect(mine().length).toBe(1);
    // rowed out a little, then taken straight onto land (a flight, a door, a cheat)
    board();
    p.x = water.x + 40;
    w.step();
    const afloat = { x: p.x, y: p.y };
    expect(afloat.x - land.x).toBeGreaterThan(60);
    p.x = land.x; p.y = land.y;
    w.step();
    expect(p.inBoat).toBe(false);
    expect(mine().length).toBe(1);
    expect(Math.hypot(mine()[0].x - afloat.x, mine()[0].y - afloat.y)).toBeLessThan(1);
    // the ghost cheat rows straight up the beach: the boat stays at the water's edge
    board();
    p.ghost = true;
    w.handle(p.id, { t: 'in', mx: -1, my: 0, run: false, ax: 0, ay: 0, fire: false });
    for (let i = 0; i < 40 && p.inBoat; i++) w.step();
    w.handle(p.id, { t: 'in', mx: 0, my: 0, run: false, ax: 0, ay: 0, fire: false });
    expect(p.inBoat).toBe(false);
    expect(mine().length).toBe(1);
    expect(w.map.tiles[Math.floor(mine()[0].y / 32) * w.map.w + Math.floor(mine()[0].x / 32)]).toBe(1);
    p.ghost = false;
    // going down in it: the boat floats on where it was
    board();
    w.killPlayer(p, 'test', null);
    expect(mine().length).toBe(1);
  });

  it('houses and vending machines are unbreakable, turrets get stunned, chests break at 100', () => {
    const { w, p } = setup();
    const { damageStruct } = combat;
    const mk = (kind: string, extra: Partial<Struct> = {}): Struct => {
      const s = { id: w.newId(), kind, x: p.x + 300, y: p.y, rot: 0, owner: 'other', ownerName: '남', team: '', hp: STRUCT_HP[kind] ?? 100, maxHp: STRUCT_HP[kind] ?? 100, ...extra } as Struct;
      w.addStruct(s);
      return s;
    };
    w.cfg.PVP = true;
    const house = mk('tent', { house: { stage: 'house' } as Struct['house'] });
    const vend = mk('vending');
    const tur = mk('mini_turret', { turret: { disabledUntil: 0, dmgTaken: 0, lastShot: 0 } });
    const chest = mk('container', { inv: [] });
    for (let i = 0; i < 50; i++) for (const s of [house, vend]) damageStruct(w, s, 500, p);
    expect(w.structs.has(house.id) && w.structs.has(vend.id)).toBe(true);
    damageStruct(w, tur, 60, p);
    expect(tur.turret!.disabledUntil).toBe(0);
    damageStruct(w, tur, 40, p);
    expect(tur.turret!.disabledUntil).toBeCloseTo(w.time + 180);
    damageStruct(w, tur, 1000, p);
    expect(w.structs.has(tur.id)).toBe(true);
    expect(chest.hp).toBe(100);
    damageStruct(w, chest, 99, p);
    expect(w.structs.has(chest.id)).toBe(true);
    damageStruct(w, chest, 1, p);
    expect(w.structs.has(chest.id)).toBe(false);
  });

  it('furniture is solid and the house colour is chosen once', () => {
    const { w, p } = setup();
    const sofa = { id: w.newId(), kind: 'sofa', x: p.x + 200, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct;
    w.addStruct(sofa);
    expect(w.blocked(sofa.x, sofa.y + 20, 10, p)).toBe(true);
    // someone standing in it can still walk out
    expect(w.blocked(sofa.x, sofa.y + 6, 10, p, false, { x: sofa.x, y: sofa.y + 2 })).toBe(false);
    const house = { id: w.newId(), kind: 'tent', x: p.x, y: p.y + 100, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', color: '#e9c46a' } as Struct['house'] } as Struct;
    w.addStruct(house);
    w.handle(p.id, { t: 'act', a: 'house', id: house.id, op: 'color', color: HOUSE_COLORS[1] });
    expect(house.house!.color).toBe(HOUSE_COLORS[1]);
    w.handle(p.id, { t: 'act', a: 'house', id: house.id, op: 'color', color: HOUSE_COLORS[2] });
    expect(house.house!.color).toBe(HOUSE_COLORS[1]);
  });

  it('an old save with house storage gets its things back in a chest in the room', () => {
    const { w } = setup();
    const save = w.serialize();
    save.structs.push({ id: 999999, kind: 'tent', x: 3000, y: 3000, rot: 0, owner: 'test-1', ownerName: '테스터', team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', broken: true } as Struct['house'], inv: [{ id: 'wood', n: 30 }, null, { id: 'apple', n: 2 }] } as Struct);
    const w2 = createWorld({ ...DEFAULT_CONFIG });
    w2.load(save);
    const h = w2.structs.get(999999)!;
    expect(h.inv).toBeUndefined();
    expect(h.house!.broken).toBeFalsy();
    const chests = [...w2.structs.values()].filter((s) => s.kind === 'container' && s.room === 999999);
    expect(chests.length).toBe(1);
    expect(chests[0].inv!.filter(Boolean).map((x) => x!.id)).toEqual(['wood', 'apple']);
  });

  it('a damaged fence heals back to full 5 minutes after the last hit', () => {
    const { w, p } = setup();
    const f = { id: w.newId(), kind: 'fence', x: p.x + 300, y: p.y, rot: 0, owner: 'other', ownerName: '남', team: '', hp: 500, maxHp: 500 } as Struct;
    w.addStruct(f);
    combat.damageStruct(w, f, 120, null);
    expect(f.hp).toBe(380);
    w.time += 200;
    combat.healStructs(w);
    expect(f.hp).toBe(380); // not yet
    combat.damageStruct(w, f, 30, null); // hit again: the 5 minutes start over
    w.time += 200;
    combat.healStructs(w);
    expect(f.hp).toBe(350);
    w.time += 101;
    combat.healStructs(w);
    expect(f.hp).toBe(500);
    expect(STRUCT_HP.gate).toBe(500);
  });

  it('things dropped on the ground disappear after 30 minutes', () => {
    const { w, p } = setup();
    const d = w.dropItem(p.x + 200, p.y, { id: 'wood', n: 3 });
    for (let k = 0; k < 20; k++) w.step(TICK_DT);
    w.time += 29 * 60;
    for (let k = 0; k < 20; k++) w.step(TICK_DT);
    expect(w.drops.has(d.id)).toBe(true);
    w.time += 61;
    for (let k = 0; k < 20 * 6; k++) w.step(TICK_DT);
    expect(w.drops.has(d.id)).toBe(false);
  });

  it('things placed before a balance change load with the current max HP', () => {
    const { w } = setup();
    const save = w.serialize();
    save.structs.push({ id: 999998, kind: 'fence', x: 3000, y: 3000, rot: 0, owner: 'test-1', ownerName: '테스터', team: '', hp: 40, maxHp: 60 } as Struct);
    save.structs.push({ id: 999997, kind: 'crop', x: 3100, y: 3000, rot: 0, owner: 'test-1', ownerName: '테스터', team: '', hp: 10, maxHp: 10 } as Struct);
    const w2 = createWorld({ ...DEFAULT_CONFIG });
    w2.load(save);
    const f = w2.structs.get(999998)!;
    expect(f.maxHp).toBe(STRUCT_HP.fence);
    expect(STRUCT_HP.fence).toBe(500);
    expect(f.hp).toBe(Math.round(500 * (40 / 60))); // just as damaged as before
    expect(w2.structs.get(999997)!.maxHp).toBe(10); // kinds without a listed HP are left alone
  });

  it('a second floor makes the room bigger, so more furniture fits', () => {
    const { w, p } = setup();
    const h = { id: w.newId(), kind: 'tent', x: p.x + 600, y: p.y + 600, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', floors: 1, color: '#2f6fb5' } as Struct['house'] } as Struct;
    w.addStruct(h);
    const r1 = roomRect(h);
    h.house!.floors = 2;
    const r2 = roomRect(h);
    expect(r2.w * r2.h).toBeGreaterThan(r1.w * r1.h * 1.5);
    // a spot past the old wall is inside the new room
    p.inside = h.id;
    const x = h.x + r1.w / 2 + 30;
    expect(w.blocked(x, h.y, 10, p)).toBe(false);
    h.house!.floors = 1;
    expect(w.blocked(x, h.y, 10, p)).toBe(true);
  });

  it('respawning at home wakes you up inside the house', () => {
    const { w, p } = setup();
    const h = { id: w.newId(), kind: 'tent', x: p.x + 700, y: p.y + 700, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', floors: 1, color: '#2f6fb5' } as Struct['house'] } as Struct;
    w.addStruct(h);
    p.dead = true;
    const opt = w.respawnOptions(p).find((o) => o.id === 'house:' + h.id)!;
    expect(opt).toBeTruthy();
    w.handle(p.id, { t: 'act', a: 'respawn', choice: opt.id });
    expect(p.dead).toBe(false);
    expect(p.inside).toBe(h.id);
    const R = roomRect(h);
    expect(p.x > R.x && p.x < R.x + R.w && p.y > R.y && p.y < R.y + R.h).toBe(true);
    expect(w.blocked(p.x, p.y, p.radius, p)).toBe(false);
    // and a town respawn is outside
    p.dead = true;
    w.handle(p.id, { t: 'act', a: 'respawn', choice: 'town:hq' });
    expect(p.inside).toBe(0);
  });

  it('after a fall you choose only your own home or the starting town, never another dock', () => {
    const { w, p } = setup();
    const hq = w.map.towns.find((t) => t.id === 'hq')!;
    p.dead = true;
    // no home yet: the starting town only
    expect(w.respawnOptions(p)).toEqual([{ id: 'town:hq', name: hq.name }]);
    const tent = { id: w.newId(), kind: 'tent', x: p.x + 700, y: p.y + 700, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'tent', floors: 1, color: '#2f6fb5' } as Struct['house'] } as Struct;
    w.addStruct(tent);
    expect(w.respawnOptions(p).map((o) => o.name)).toEqual(['내 텐트', hq.name]);
    // asking for a far dock anyway still wakes you in the starting town
    const boss = w.map.docks.find((d) => d.id === 'boss')!;
    w.handle(p.id, { t: 'act', a: 'respawn', choice: 'dock:boss' });
    expect(p.dead).toBe(false);
    expect(Math.hypot(p.x - hq.x, p.y - hq.y)).toBeLessThan(100);
    expect(Math.hypot(p.x - boss.x, p.y - boss.y)).toBeGreaterThan(1000);
  });

  it('a swing hits the nearest thing in front, not a tree behind it', () => {
    const { w, p } = setup();
    const tree = w.map.nodes.find((n) => n.kind === 'oak' && !w.townAt(n.x, n.y))!;
    p.x = tree.x - 50; p.y = tree.y;
    const chest = { id: w.newId(), kind: 'container', x: tree.x - 26, y: tree.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100, inv: [] } as unknown as Struct;
    w.addStruct(chest);
    w.give(p, 'hatchet', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'hatchet') });
    p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
    w.step(TICK_DT);
    p.input.fire = false;
    expect(chest.hp).toBeLessThan(100);
    expect(w.nodeHp.has(tree.id)).toBe(false);
  });

  it('only made things can be disassembled', () => {
    const { w, p } = setup();
    w.addStruct({ id: w.newId(), kind: 'disassembler', x: p.x + 30, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct);
    w.give(p, 'apple', 2);
    w.give(p, 'wood', 5);
    w.give(p, 'hatchet', 1);
    const slot = (id: string) => p.inv.findIndex((s) => s?.id === id);
    w.handle(p.id, { t: 'act', a: 'disassemble', slot: slot('apple') });
    w.handle(p.id, { t: 'act', a: 'disassemble', slot: slot('wood') });
    expect(p.inv.find((s) => s?.id === 'apple')?.n).toBe(2);
    expect(p.inv.find((s) => s?.id === 'wood')?.n).toBe(5);
    w.handle(p.id, { t: 'act', a: 'disassemble', slot: slot('hatchet') });
    expect(slot('hatchet')).toBe(-1);
  });

  it('gates open for anyone, locked doors only with access, and shut ones block', () => {
    const { w, p } = setup();
    const q = w.addPlayer({ name: '손님', skin: 'player_blue', pid: 'guest-1' });
    const mk = (kind: string, dx: number): Struct => {
      const s = { id: w.newId(), kind, x: p.x + dx, y: p.y + 60, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 300, maxHp: 300 } as Struct;
      w.addStruct(s);
      return s;
    };
    const gate = mk('gate', 0);
    const door = mk('lock_door', 120);
    expect(w.blocked(gate.x, gate.y, 10, p)).toBe(true);
    q.x = gate.x; q.y = gate.y - 30;
    w.handle(q.id, { t: 'act', a: 'gate', id: gate.id });
    expect(gate.open).toBe(true);
    expect(w.blocked(gate.x, gate.y, 10, q)).toBe(false);
    q.x = door.x; q.y = door.y - 30;
    w.handle(q.id, { t: 'act', a: 'gate', id: door.id });
    expect(door.open).toBeFalsy();
    p.x = door.x; p.y = door.y + 30;
    w.handle(p.id, { t: 'act', a: 'gate', id: door.id });
    expect(door.open).toBe(true);
    w.handle(p.id, { t: 'act', a: 'gate', id: door.id });
    expect(door.open).toBe(false);
  });

  it('an aimed throw flies the way it was aimed and uses one grenade', () => {
    const { w, p } = setup();
    w.give(p, 'grenade', 3);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    expect(p.equip.hand?.id).toBe('grenade');
    w.handle(p.id, { t: 'act', a: 'throw', ax: 0, ay: -1 });
    const pr = [...w.projs.values()].find((b) => b.kind === 'throw')!;
    expect(pr).toBeTruthy();
    expect(pr.vy).toBeLessThan(0);
    expect(Math.abs(pr.vx)).toBeLessThan(1e-6);
    expect(p.equip.hand?.n).toBe(2);
    // too soon for another
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0 });
    expect(p.equip.hand?.n).toBe(2);
  });

  it('an aimed throw can land short, and drawing back shows to others', () => {
    const { w, p } = setup();
    w.give(p, 'grenade', 2);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    w.handle(p.id, { t: 'act', a: 'throwAim', on: true, ax: 1, ay: 0 });
    expect(p.throwAimUntil).toBeGreaterThan(w.time);
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 0.5 });
    const pr = [...w.projs.values()].find((b) => b.kind === 'throw')!;
    expect(pr.range).toBeCloseTo(360 * 0.75 * 0.5);
    expect(p.throwAimUntil).toBe(0);
  });

  it('a thrown bomb stops at a tree, and C-4 always lands outside its own blast', () => {
    const { w, p } = setup();
    const tree = w.map.nodes.find((n) => n.kind === 'oak' && !w.townAt(n.x, n.y) && !w.blocked(n.x - 80, n.y, 10, null))!;
    p.x = tree.x - 80; p.y = tree.y;
    w.give(p, 'grenade', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 1 });
    const g = [...w.projs.values()].find((b) => b.kind === 'throw')!;
    for (let k = 0; k < 20; k++) w.step(TICK_DT);
    expect(g.x).toBeLessThan(tree.x - 5); // never past the trunk
    // C-4 thrown as short as possible still lands beyond its blast radius
    for (let k = 0; k < 60; k++) w.step(TICK_DT);
    w.give(p, 'c4', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'c4') });
    p.x = 3000; p.y = 3000;
    w.handle(p.id, { t: 'act', a: 'throw', ax: 0, ay: 1, f: 0 });
    const c = [...w.projs.values()].find((b) => b.item === 'c4')!;
    expect(c.range).toBeGreaterThan(ITEMS.c4.weapon!.radius! + p.radius);
  });

  it('a thrown bomb flies over a fence and a rock but not through a tree', () => {
    const { w, p } = setup();
    const rock = w.map.nodes.find((n) => n.kind === 'rock' && !w.townAt(n.x, n.y) && !w.blocked(n.x - 70, n.y, 10, null) && !w.map.nodes.some((o) => o !== n && Math.abs(o.y - n.y) < 30 && o.x > n.x - 70 && o.x < n.x + 220))!;
    p.x = rock.x - 70; p.y = rock.y;
    w.addStruct({ id: w.newId(), kind: 'fence', x: p.x + 35, y: p.y, rot: 1, owner: p.pid, ownerName: p.name, team: '', hp: 300, maxHp: 300 } as Struct);
    w.give(p, 'grenade', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 1 });
    const g = [...w.projs.values()].find((b) => b.kind === 'throw')!;
    for (let k = 0; k < 16; k++) w.step(TICK_DT);
    expect(g.x).toBeGreaterThan(rock.x + 40);
    expect(g.landAt! - w.time).toBeGreaterThan(0.3); // still on its fuse
  });

  it('a shotgun shot uses one round per pellet', () => {
    const { w, p } = setup();
    w.give(p, 'shotgun', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'shotgun') });
    p.ammo = 20;
    p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
    w.step(TICK_DT);
    p.input.fire = false;
    expect(p.ammo).toBe(14);
  });

  it('a tap on attack during the cooldown still lands once the tool is ready', () => {
    const { w, p } = setup();
    const tree = w.map.nodes.find((n) => n.kind === 'oak' && !w.townAt(n.x, n.y))!;
    p.x = tree.x - 30; p.y = tree.y;
    w.give(p, 'hatchet', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'hatchet') });
    p.input.ax = 1; p.input.ay = 0;
    p.input.fire = true; w.step(TICK_DT); p.input.fire = false; w.step(TICK_DT);
    const hp1 = w.nodeHp.get(tree.id);
    // a short tap 0.2s later, during the 0.83s cooldown
    for (let k = 0; k < 4; k++) w.step(TICK_DT);
    p.input.fire = true; w.step(TICK_DT); p.input.fire = false;
    for (let k = 0; k < 20 * 0.8; k++) w.step(TICK_DT);
    expect(w.nodeHp.get(tree.id)).toBe(hp1! - 1);
  });

  it('a bomb thrown onto a rock stays up on it', () => {
    const { w, p } = setup();
    const rock = w.map.nodes.find((n) => n.kind === 'rock' && !w.townAt(n.x, n.y) && !w.blocked(n.x - 130, n.y, 10, null) && !w.map.nodes.some((o) => o !== n && Math.abs(o.y - n.y) < 30 && o.x > n.x - 140 && o.x < n.x + 30))!;
    p.x = rock.x - 130; p.y = rock.y;
    w.give(p, 'grenade', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 132 / 270 });
    const g = [...w.projs.values()].find((b) => b.kind === 'throw')!;
    for (let k = 0; k < 14; k++) w.step(TICK_DT);
    expect(g.vx).toBe(0);
    expect(Math.abs(g.x - rock.x)).toBeLessThan(16);
    expect(g.h!).toBeGreaterThan(g.z + 0.5); // up on the rock, not on the ground beside it
  });
  it('a bomb that hits a rock side bounces back, or glances off sideways', () => {
    const { w, p } = setup();
    const rock = w.map.nodes.find((n) => n.kind === 'rock' && !w.townAt(n.x, n.y) && !w.blocked(n.x - 130, n.y, 10, null) && !w.map.nodes.some((o) => o !== n && Math.abs(o.y - n.y) < 60 && o.x > n.x - 160 && o.x < n.x + 60))!;
    const toss = (oy: number) => {
      p.x = rock.x - 130; p.y = rock.y + oy; p.lastAttack = -99;
      w.give(p, 'grenade', 1);
      w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
      w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 116 / 270 });
      const g = [...w.projs.values()].find((b) => b.kind === 'throw')!;
      for (let k = 0; k < 16; k++) w.step(TICK_DT);
      w.projs.delete(g.id);
      return { dx: g.x - rock.x, dy: g.y - p.y };
    };
    const head = toss(0);
    expect(head.dx).toBeLessThan(-30); // came back toward the thrower
    expect(Math.abs(head.dy)).toBeLessThan(2);
    const glance = toss(9);
    expect(glance.dy).toBeGreaterThan(6); // pushed off to the side it struck
  });
  it('a bomb thrown at a tree always bounces off it', () => {
    const { w, p } = setup();
    const tree = w.map.nodes.find((n) => n.kind === 'pine' && !w.townAt(n.x, n.y) && !w.blocked(n.x - 130, n.y, 10, null) && !w.map.nodes.some((o) => o !== n && Math.abs(o.y - n.y) < 60 && o.x > n.x - 160 && o.x < n.x + 60))!;
    p.x = tree.x - 130; p.y = tree.y;
    w.give(p, 'grenade', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 1 });
    const g = [...w.projs.values()].find((b) => b.kind === 'throw')!;
    for (let k = 0; k < 16; k++) w.step(TICK_DT);
    expect(g.x).toBeLessThan(tree.x - 20);
  });
});

describe('cheats', () => {
  it('ghost mode walks through solid ground, takes no harm, and is put back on open ground when switched off', () => {
    const { w, p } = setup();
    const m = w.map;
    // a cliff / rock tile with open ground 3 tiles to its west
    let at: { x: number; y: number } | null = null;
    for (let i = 0; i < m.w * m.h && !at; i++) {
      const x = (i % m.w) * 32 + 16;
      const y = Math.floor(i / m.w) * 32 + 16;
      if (w.blocked(x, y, p.radius, p, false, p) && !w.blocked(x - 96, y, p.radius, p, false, p) && !w.townAt(x, y)) at = { x, y };
    }
    expect(at).not.toBeNull();
    p.x = at!.x - 96;
    p.y = at!.y;
    p.admin = true; // cheats are for solo play / admins
    w.handle(p.id, { t: 'act', a: 'cheat', op: 'ghost' });
    expect(p.ghost).toBe(true);
    p.input.mx = 1;
    p.input.my = 0;
    for (let k = 0; k < 20 && p.x < at!.x; k++) w.step(TICK_DT);
    expect(p.x).toBeGreaterThanOrEqual(at!.x - 4);
    const e = p.energy;
    w.changeEnergy(p, -50, 'test');
    expect(p.energy).toBe(e);
    p.input.mx = 0;
    p.x = at!.x;
    w.handle(p.id, { t: 'act', a: 'cheat', op: 'ghost' });
    expect(p.ghost).toBe(false);
    expect(w.blocked(p.x, p.y, p.radius, p, false, p)).toBe(false);
  });

  const animals = (w: ReturnType<typeof setup>['w']) => [...w.creatures.values()].filter((c) => c.summoned);
  const last = (w: ReturnType<typeof setup>['w'], p: ReturnType<typeof setup>['p']) => w.drainEvents(p).map((e) => (e.k === 'notice' ? e.text : '')).filter(Boolean).at(-1) ?? '';

  it('summons every wild animal in front of the player, on ground it can stand on', () => {
    const { w, p } = setup();
    p.admin = true;
    // open grass south of the start town
    p.x = 521 * 32;
    p.y = 556 * 32;
    expect(ANIMALS.length).toBe(21);
    for (const id of ANIMALS) {
      // to the west
      w.handle(p.id, { t: 'act', a: 'cheat', op: 'animal', id, n: 1, x: p.x - 320, y: p.y });
      const c = animals(w).at(-1)!;
      expect(c?.type).toBe(id);
      expect(w.blocked(c.x, c.y, CREATURES[id].radius, null), id).toBe(false);
      const d = Math.hypot(c.x - p.x, c.y - p.y) / 32;
      expect(d, id).toBeGreaterThan(2.9);
      expect(d, id).toBeLessThan(11.1);
      expect(canSee(w, p.x, p.y, c.x, c.y), id).toBe(true);
      expect(Math.cos(Math.atan2(c.y - p.y, c.x - p.x) - Math.PI), id).toBeGreaterThan(0.5);
      w.handle(p.id, { t: 'act', a: 'cheat', op: 'animalsoff' });
      expect(animals(w).length).toBe(0);
    }
    // enemies and the like are not animals
    for (const id of ['soldier', 'soldier_boss', 'ghost', 'mount_elk', 'nothing']) w.handle(p.id, { t: 'act', a: 'cheat', op: 'animal', id, n: 1 });
    expect(animals(w).length).toBe(0);
  });

  it('keeps summoned animals to thirty, and they are gone for good once killed', () => {
    const { w, p } = setup();
    p.admin = true;
    p.x = 521 * 32;
    p.y = 556 * 32;
    const before = w.creatures.size;
    for (let k = 0; k < 5; k++) w.handle(p.id, { t: 'act', a: 'cheat', op: 'animal', id: 'hare', n: 10 });
    expect(animals(w).length).toBe(SUMMON_MAX);
    // no two on one spot
    for (const a of animals(w).slice(0, 10)) for (const b of animals(w).slice(0, 10)) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(16);
    const c = animals(w)[0];
    const drops = w.drops.size;
    combat.damageCreature(w, c, 999, p);
    expect(c.state).toBe('dead');
    expect(w.drops.size).toBeGreaterThan(drops);
    expect(p.stats.kill_hare).toBe(1);
    for (let k = 0; k < 20 * 5; k++) w.step(TICK_DT);
    expect(w.creatures.has(c.id)).toBe(false);
    w.handle(p.id, { t: 'act', a: 'cheat', op: 'animalsoff' });
    expect(w.creatures.size).toBe(before);
  });

  it('summoned animals walk about in towns too, and leave people there alone', () => {
    const { w, p } = setup();
    p.admin = true;
    const town = w.map.towns[0];
    expect(w.townAt(p.x, p.y)).toBeTruthy();
    w.handle(p.id, { t: 'act', a: 'cheat', op: 'animal', id: 'wolf', n: 3 });
    const pack = animals(w);
    expect(pack.length).toBe(3);
    const from = pack.map((c) => [c.x, c.y]);
    const e = p.energy;
    let went = 0;
    for (let k = 0; k < 20 * 20; k++) {
      p.energy = e;
      w.step(TICK_DT);
      expect(p.energy).toBeGreaterThan(e - 1);
      pack.forEach((c, i) => (went = Math.max(went, Math.hypot(c.x - from[i][0], c.y - from[i][1]))));
    }
    expect(went).toBeGreaterThan(40);
    expect(Math.hypot(pack[0].x - town.x, pack[0].y - town.y)).toBeLessThan(town.r + 400);
  });

  it('summons nothing in the cave, in a room, out at sea, or for someone without the admin rights', () => {
    const { w, p } = setup();
    const summon = (id = 'bear') => w.handle(p.id, { t: 'act', a: 'cheat', op: 'animal', id, n: 3 });
    const [x, y] = [p.x, p.y];
    p.admin = false;
    w.cfg.Cheats = false;
    summon();
    expect(animals(w).length).toBe(0);
    p.admin = true;
    const cave = w.map.caves[0];
    p.x = cave.inStand.x;
    p.y = cave.inStand.y;
    last(w, p);
    summon();
    expect(last(w, p)).toContain('동굴');
    p.x = x;
    p.y = y;
    p.inside = 12345;
    summon();
    expect(last(w, p)).toContain('집 안');
    p.inside = 0;
    // far from any shore
    p.x = 20 * 32;
    p.y = 20 * 32;
    summon();
    expect(last(w, p)).toContain('곰이 설 자리가 없습니다');
    expect(animals(w).length).toBe(0);
  });
});

describe('map', () => {
  it('has no pits to get stuck in: from anywhere one can get back out to the sea', () => {
    const m = generateWorld(20260214);
    expect(trappedAreas(m).map((a) => a[0])).toEqual([]);
  });

  it('benches look at the stage at the venue and out over the water when it is near', { timeout: 30000 }, () => {
    const m = generateWorld(20260214);
    const TS = 32;
    const venue = m.towns.find((t) => t.venue)!;
    const water = (x: number, y: number) => isWaterTile(m.tiles[Math.floor(y / TS) * m.w + Math.floor(x / TS)]);
    let stage = 0;
    let shore = 0;
    const wrong: string[] = [];
    for (const b of m.nodes.filter((n) => n.kind === 'deco_bench')) {
      const f = benchFacing(m, b.x, b.y);
      if (Math.hypot(b.x - venue.x, b.y - venue.y) < venue.r) {
        stage++;
        if (!f || Math.abs(Math.atan2(f.dy, f.dx) - Math.atan2(venue.y - b.y, venue.x - b.x)) > 1e-6) wrong.push(`venue ${b.x},${b.y}`);
        continue;
      }
      let near = false;
      for (let dy = -3; dy <= 3 && !near; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.hypot(dx, dy) <= 2.5 && water(b.x + dx * TS, b.y + dy * TS)) near = true;
      if (!near) continue;
      shore++;
      // what it looks at, straight ahead within four tiles, is water
      let sees = false;
      const len = f ? Math.hypot(f.dx, f.dy) : 1;
      for (let k = 1; k <= 8 && f; k++) if (water(b.x + (f.dx / len) * k * TS * 0.5, b.y + (f.dy / len) * k * TS * 0.5)) sees = true;
      if (!sees) wrong.push(`shore ${Math.floor(b.x / TS)},${Math.floor(b.y / TS)}`);
    }
    expect(stage).toBeGreaterThanOrEqual(4);
    expect(shore).toBeGreaterThanOrEqual(4);
    expect(wrong).toEqual([]);
  });

  it('a pocket beside the middle of a ramp counts as a pit (the middle is too high to step onto from the side)', () => {
    // a ramp down to the west over three tiles, with low ground beside its middle walled in by higher ground
    const w = 9, h = 7;
    const tiles = new Uint8Array(w * h).fill(TT.GRASS);
    const elev = new Uint8Array(w * h).fill(2);
    const ramp = new Uint8Array(w * h);
    const biome = new Uint8Array(w * h).fill(Biome.NORMAL);
    const at = (x: number, y: number) => y * w + x;
    for (let x = 0; x < w; x++) { tiles[at(x, 0)] = TT.DEEP; biome[at(x, 0)] = Biome.OCEAN; elev[at(x, 0)] = 0; }
    for (let x = 1; x <= 4; x++) elev[at(x, 1)] = 0; // the low ground the ramp runs down to, by the sea
    for (let x = 1; x <= 3; x++) elev[at(x, 2)] = 0;
    elev[at(4, 2)] = 1;
    // ramp: top at (4,2)... laid along row 2 going west: seg 0 at x=4 (level 1), seg 1-2 at x=3,2 (level 0)
    [4, 3, 2].forEach((x, seg) => (ramp[at(x, 2)] = 4 | (seg << 3) | (3 << 5)));
    for (let x = 5; x < w; x++) elev[at(x, 2)] = 1;
    elev[at(3, 3)] = 0; // the pocket under the ramp's middle
    const pits = trappedAreas({ w, h, tiles, elev, ramp, biome } as Parameters<typeof trappedAreas>[0]);
    expect(pits.some((a) => a.includes(at(3, 3)))).toBe(true);
  });

  it('has no one-tile ridges, and trees and rocks keep off the cliff edges', () => {
    const m = generateWorld(20260214);
    const W = m.w;
    const ground = (i: number) => !isWaterTile(m.tiles[i]) && ![TT.CLIFF, TT.WALL, TT.PLANK, TT.FLOOR].includes(m.tiles[i]);
    let ridges = 0;
    for (let y = 1; y < 1000 - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!ground(i) || m.ramp[i]) continue;
      const L = m.elev[i];
      const below = (j: number) => ground(j) && m.elev[j] < L;
      if ((below(i - 1) && below(i + 1)) || (below(i - W) && below(i + W))) ridges++;
    }
    expect(ridges).toBe(0);
    let onEdge = 0;
    for (const n of m.nodes) {
      if (!(NODE_KINDS[n.kind]?.radius > 0) || n.kind.startsWith('deco_')) continue;
      const x = Math.floor(n.x / 32), y = Math.floor(n.y / 32);
      const L = m.elev[y * W + x];
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const j = (y + oy) * W + x + ox;
        if (!isWaterTile(m.tiles[j]) && m.elev[j] !== L) { onEdge++; oy = 2; break; }
      }
    }
    expect(onEdge).toBe(0);
  });

  it('leaves no gaps, fins or one-tile ledges to fall into (every level is 3 tiles wide)', { timeout: 60000 }, () => {
    const m = generateWorld(20260214);
    const W = m.w;
    const lv = (i: number) => (isWaterTile(m.tiles[i]) ? 0 : m.elev[i]);
    const wild = (i: number) => [TT.CLIFF, TT.WALL, TT.PLANK].includes(m.tiles[i]) || m.ramp[i] !== 0;
    // over the 3x3 patches holding a tile: the highest of their lowest, the lowest of their highest
    const patch = (x: number, y: number, hi: boolean) => {
      let best = hi ? 0 : 9;
      for (let cy = y - 1; cy <= y + 1; cy++) for (let cx = x - 1; cx <= x + 1; cx++) {
        let v = hi ? 9 : 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const j = (cy + oy) * W + cx + ox;
          if (!wild(j)) v = hi ? Math.min(v, lv(j)) : Math.max(v, lv(j));
        }
        best = hi ? Math.max(best, v) : Math.min(best, v);
      }
      return best;
    };
    const bad: string[] = [];
    for (let y = 3; y < 1000 - 3; y++) for (let x = 3; x < W - 3; x++) {
      const i = y * W + x;
      if (isWaterTile(m.tiles[i]) || wild(i)) continue;
      const e = lv(i);
      let ledge = false;
      for (const d of [1, W]) if (!wild(i - d) && !wild(i + d) && (lv(i - d) - e) * (lv(i + d) - e) < 0) ledge = true;
      if (patch(x, y, true) < e) bad.push(`fin ${x},${y}`);
      else if (patch(x, y, false) > e) bad.push(`gap ${x},${y}`);
      else if (ledge) bad.push(`ledge ${x},${y}`);
    }
    expect(bad).toEqual([]);
  });

  it('lands a walker stepping off a cliff on the next level down, not in a gap below it', { timeout: 60000 }, () => {
    const { w, p } = setup();
    w.creatures.clear();
    const m = w.map;
    const W = m.w;
    const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let tried = 0;
    const wrong: string[] = [];
    for (let k = 0; tried < 300 && k < 200000; k++) {
      const x = 20 + ((k * 7919) % (W - 40));
      const y = 20 + ((k * 104729) % 960);
      const i = y * W + x;
      const L = m.elev[i];
      if (L < 2 || m.ramp[i] || isWaterTile(m.tiles[i]) || m.tiles[i] === TT.CLIFF || m.tiles[i] === TT.WALL) continue;
      for (const [dx, dy] of DIRS) {
        const j = (y + dy) * W + x + dx;
        // a one-level drop, with the same ground carrying on a tile beyond the edge tile
        if (m.elev[j] !== L - 1 || m.ramp[j] || m.tiles[j] === TT.CLIFF || isWaterTile(m.tiles[j])) continue;
        p.x = (x + 0.5) * 32;
        p.y = (y + 0.5) * 32;
        p.dead = false;
        w.handle(p.id, { t: 'in', mx: dx, my: dy, ax: dx, ay: dy, fire: false, run: false } as never);
        // a tile and a bit: off the edge and onto the ground below
        for (let s = 0; s < Math.round(0.4 / TICK_DT); s++) w.step(TICK_DT);
        const tx = Math.floor(p.x / 32);
        const ty = Math.floor(p.y / 32);
        if (tx === x && ty === y) continue; // something stood in the way
        tried++;
        const at = m.elev[ty * W + tx];
        if (!isWaterTile(m.tiles[ty * W + tx]) && at < L - 1) wrong.push(`${x},${y} -> ${tx},${ty} at level ${at}`);
        break;
      }
    }
    w.handle(p.id, { t: 'in', mx: 0, my: 0, ax: 0, ay: 0, fire: false, run: false } as never);
    expect(tried).toBeGreaterThan(100);
    expect(wrong).toEqual([]);
  });

  it('keeps tents away from loot crates', () => {
    const { w, p } = setup();
    const c = w.map.crates.find((cr) => cr.type === 'common')!;
    // open ground a few tiles from the crate
    let spot: { x: number; y: number } | null = null;
    for (let k = 0; k < 64 && !spot; k++) {
      const a = (k / 16) * Math.PI * 2;
      const d = 96 + (k >> 4) * 32;
      const x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d;
      if (w.tileAt(x, y) === TT.GRASS && !w.blocked(x, y, 30, p) && !w.townAt(x, y)) spot = { x, y };
    }
    expect(spot).not.toBeNull();
    p.x = spot!.x; p.y = spot!.y + 50;
    w.give(p, 'tent', 1);
    const said: string[] = [];
    const n0 = w.notice.bind(w);
    w.notice = (pp, t, k) => { said.push(t); n0(pp, t, k); };
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'tent'), x: spot!.x, y: spot!.y, rot: 0 });
    expect([...w.structs.values()].some((s) => s.kind === 'tent')).toBe(false);
    expect(said.some((t) => t.includes('보급 상자'))).toBe(true);
  });

  it('reserves are closed except for their gate', () => {
    const m = generateWorld(20260214);
    for (const id of ['farm_garden', 'fish_lagoon', 'hunt_valley']) {
      const r = m.regions.find((x) => x.id === id)!;
      const g = m.gates.find((gg) => Math.hypot(gg.x - r.x, gg.y - r.y) < r.r + 40)!;
      const gx0 = Math.floor((g.x - g.w / 2) / 32), gx1 = Math.floor((g.x + g.w / 2 - 1) / 32);
      const gy0 = Math.floor((g.y - g.h / 2) / 32), gy1 = Math.floor((g.y + g.h / 2 - 1) / 32);
      const cx = Math.floor(r.x / 32), cy = Math.floor(r.y / 32), R = r.r / 32;
      // walk (no swimming) from the centre; leaving the ring's radius means a leak
      const seen = new Set<number>(); const q: number[] = [];
      let start = -1;
      for (let rr = 0; rr < R - 3 && start < 0; rr++) for (let a = 0; a < 16 && start < 0; a++) {
        const x = Math.round(cx + Math.cos(a / 16 * 6.283) * rr), y = Math.round(cy + Math.sin(a / 16 * 6.283) * rr), i = y * m.w + x;
        if (!isWaterTile(m.tiles[i]) && m.tiles[i] !== TT.CLIFF) start = i;
      }
      q.push(start); seen.add(start);
      let leak = '';
      while (q.length && !leak) {
        const i = q.pop()!; const x = i % m.w, y = Math.floor(i / m.w);
        if (Math.hypot(x - cx, y - cy) > R + 1) leak = `${x - cx},${y - cy}`;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, j = ny * m.w + nx;
          if (seen.has(j)) continue;
          const t = m.tiles[j];
          if (t === TT.CLIFF || t === TT.WALL || isWaterTile(t)) continue;
          if (nx >= gx0 && nx <= gx1 && ny >= gy0 && ny <= gy1) continue; // the gate
          seen.add(j); q.push(j);
        }
      }
      expect(seen.size).toBeGreaterThan(100);
      expect(leak).toBe('');
    }
  });
});

describe('mining cave', () => {
  it('the mouth leads down into the cave and back out again; the sea can\'t reach it', () => {
    const { w, p } = setup();
    const c = w.map.caves[0];
    expect(c).toBeTruthy();
    p.x = c.outStand.x;
    p.y = c.outStand.y;
    expect(w.blocked(p.x, p.y, p.radius, p)).toBe(false);
    w.handle(p.id, { t: 'act', a: 'cave', id: c.id, dir: 'in' });
    expect(w.biomeAt(p.x, p.y)).toBe(Biome.CAVE);
    expect(w.blocked(p.x, p.y, p.radius, p)).toBe(false);
    // walk about a bit: the floor holds
    p.input.mx = 1;
    for (let k = 0; k < 10; k++) w.step(TICK_DT);
    p.input.mx = 0;
    expect(w.biomeAt(p.x, p.y)).toBe(Biome.CAVE);
    p.x = c.in.x;
    p.y = c.in.y;
    w.handle(p.id, { t: 'act', a: 'cave', id: c.id, dir: 'out' });
    expect(Math.hypot(p.x - c.outStand.x, p.y - c.outStand.y)).toBeLessThan(1);
    // too far from the mouth: nothing happens
    p.x += 400;
    w.handle(p.id, { t: 'act', a: 'cave', id: c.id, dir: 'in' });
    expect(w.biomeAt(p.x, p.y)).not.toBe(Biome.CAVE);
    // swimming south off the edge of the island world is blocked
    expect(w.blocked(500 * 32, 999.8 * 32, 10, p)).toBe(true);
    expect(w.blocked(500 * 32, 1020 * 32, 10, p)).toBe(true);
  });

  it('nobody can walk in behind the mouth\'s arch, and the way in still works from in front of it', () => {
    const { w, p } = setup();
    const c = w.map.caves[0];
    const fx = Math.cos(c.face);
    const fy = Math.sin(c.face);
    const at = (along: number) => ({ x: c.out.x + fx * along * 32, y: c.out.y + fy * along * 32 });
    // the notch's floor goes on a little behind the arch: that bit is shut now
    const behind = at(-0.8);
    expect(isSolidTile(w.map.tiles[Math.floor(behind.y / 32) * w.map.w + Math.floor(behind.x / 32)])).toBe(false);
    expect(w.blocked(behind.x, behind.y, p.radius, p)).toBe(true);
    expect(w.blocked(c.outStand.x, c.outStand.y, p.radius, p)).toBe(false);
    // walking straight at the mouth stops in front of the arch
    p.x = c.outStand.x;
    p.y = c.outStand.y;
    p.input.mx = -fx;
    p.input.my = -fy;
    for (let k = 0; k < 40; k++) w.step(TICK_DT);
    p.input.mx = 0;
    p.input.my = 0;
    const along = (p.x - c.out.x) * fx + (p.y - c.out.y) * fy;
    expect(along).toBeGreaterThan(-0.3 * 32);
    expect(Math.hypot(p.x - c.out.x, p.y - c.out.y)).toBeLessThan(40);
    w.handle(p.id, { t: 'act', a: 'cave', id: c.id, dir: 'in' });
    expect(w.biomeAt(p.x, p.y)).toBe(Biome.CAVE);
  });

  it('the way out is a tunnel in the end wall of a passage, not a hole in the roof', () => {
    const { w } = setup();
    const m = w.map;
    const c = m.caves[0];
    const tile = (p: { x: number; y: number }) => Math.floor(p.y / 32) * m.w + Math.floor(p.x / 32);
    const exit = tile(c.in);
    expect(m.tiles[exit]).toBe(TT.CAVE);
    // rock right beside it: the tunnel's opening is in that wall
    expect([exit - 1, exit + 1, exit - m.w, exit + m.w].some((j) => m.tiles[j] === TT.CLIFF)).toBe(true);
    // the floor leads from where one arrives to the exit, and arriving doesn't stand you in it
    expect(Math.hypot(c.inStand.x - c.in.x, c.inStand.y - c.in.y)).toBeGreaterThan(90);
    const seen = new Set([tile(c.inStand)]);
    const q = [tile(c.inStand)];
    while (q.length && !seen.has(exit)) {
      const i = q.pop()!;
      for (const j of [i - 1, i + 1, i - m.w, i + m.w]) {
        if (seen.has(j) || m.tiles[j] !== TT.CAVE || Math.abs((j % m.w) - (exit % m.w)) > 12) continue;
        seen.add(j);
        q.push(j);
      }
    }
    expect(seen.has(exit)).toBe(true);
  });

  it('the deep part is sealed but for its gate, and has gold; minerals go in the compendium', () => {
    const { w, p } = setup();
    const m = w.map;
    const c = m.caves[0];
    const g = m.gates.find((gg) => gg.req.comp === 'mineral')!;
    expect(g).toBeTruthy();
    const gx0 = Math.floor((g.x - g.w / 2) / 32), gx1 = Math.floor((g.x + g.w / 2 - 1) / 32);
    const gy0 = Math.floor((g.y - g.h / 2) / 32), gy1 = Math.floor((g.y + g.h / 2 - 1) / 32);
    const walk = (throughGate: boolean) => {
      const start = Math.floor(c.inStand.y / 32) * m.w + Math.floor(c.inStand.x / 32);
      const seen = new Set([start]);
      const q = [start];
      let maxX = 0;
      while (q.length) {
        const i = q.pop()!;
        const x = i % m.w, y = Math.floor(i / m.w);
        maxX = Math.max(maxX, x);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, j = ny * m.w + nx;
          if (seen.has(j) || m.tiles[j] !== TT.CAVE) continue;
          if (!throughGate && nx >= gx0 && nx <= gx1 && ny >= gy0 && ny <= gy1) continue;
          seen.add(j);
          q.push(j);
        }
      }
      return maxX;
    };
    expect(walk(false)).toBeLessThan(gx0);
    expect(walk(true)).toBeGreaterThan(gx1 + 40);
    // veins: gold only past the gate; metal and coal on this side; a lake to fish
    const veins = m.nodes.filter((n) => w.biomeAt(n.x, n.y) === Biome.CAVE);
    expect(veins.some((n) => n.kind === 'gold' && n.x > g.x)).toBe(true);
    expect(veins.some((n) => n.kind === 'gold' && n.x < g.x)).toBe(false);
    expect(veins.some((n) => n.kind === 'coal')).toBe(true);
    expect(m.fishSpots.some((f) => f.table === 'cave')).toBe(true);
    // the miner waits down there
    expect(m.npcs.some((n) => n.shop === 'doyun' && n.x > g.x)).toBe(true);
    // a lump of coal counts towards the mineral compendium
    w.give(p, 'coal', 1);
    expect(p.comp.mineral).toContain('coal');
    expect(w.compPct(p, 'mineral')).toBeGreaterThan(0);
  });
});

describe('economy', () => {
  it('pays no more for crafted things than a little over their materials', async () => {
    const { RECIPES, storeWorth } = await import('../src/shared/data/recipes');
    for (const r of RECIPES) {
      if (r.station === 'cook' || r.inputs.some((i) => !i.id)) continue;
      const mats = r.inputs.reduce((s, i) => s + storeWorth(i.id!) * i.n, 0) / r.outN;
      expect(storeWorth(r.out)).toBeLessThanOrEqual(Math.ceil(mats * 1.25));
    }
  });

  it('selling crafted planters at the general store is not a money machine', async () => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { w, p } = setup();
    const clerk = w.map.npcs.find((n) => n.shop === 'clerk')!;
    p.x = clerk.x + 30;
    p.y = clerk.y;
    w.give(p, 'slab_planter', 10, false);
    const before = p.mk;
    const slot = p.inv.findIndex((s) => s?.id === 'slab_planter');
    handleAction(w, p, { t: 'act', a: 'sell', shop: 'clerk', x: clerk.x, y: clerk.y, slot, n: 10 } as never);
    const got = p.mk - before;
    expect(got).toBeGreaterThan(0);
    // 20 planks (80 wood) and 10 tarps (40mk each at the shop) went in
    expect(got).toBeLessThan(10 * 40);
  });
});

describe('homes', () => {
  it('warns the owner before a house runs out of wood, once per step', () => {
    const { w, p } = setup();
    const s = { id: w.newId(), kind: 'tent', x: p.x + 300, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100,
      house: { stage: 'house', wood: 12, placedAt: 0 } } as unknown as Struct;
    w.addStruct(s);
    w.drainEvents(p);
    const warnings = () => w.drainEvents(p).filter((e) => e.k === 'notice' && String((e as { text: string }).text).includes('나무가 떨어져 가요'));
    let seen = 0;
    // 12 wood at 6 min each: warned at 10 wood (1 h), 3 wood (20 min) and 0.x (5 min)
    for (let t = 0; t < 12 * 6 * 60 * 20 - 40; t++) {
      w.step(TICK_DT);
      if (t % 200 === 0) seen += warnings().length;
    }
    seen += warnings().length;
    expect(seen).toBe(3);
    expect(w.structs.has(s.id)).toBe(true);
  });
});

describe('wearing', () => {
  it('tells everyone which hat and backpack a player wears', () => {
    const { w, p } = setup();
    p.equip.hat = { id: 'hat_fishing', n: 1 };
    p.equip.back = { id: 'backpack_hike', n: 1 };
    const me = w.snapshotFor(p).ents.find((e) => e.id === p.id)!;
    expect(me.w).toBe('hat_fishing|backpack_hike');
    p.equip.hat = null;
    p.equip.back = null;
    expect(w.snapshotFor(p).ents.find((e) => e.id === p.id)!.w).toBeUndefined();
  });
});

describe('bag slots', () => {
  it('moves, merges, swaps and splits stacks', async () => {
    const { moveSlot, splitSlot } = await import('../src/shared/sim/inventory');
    const inv = [{ id: 'wood', n: 30 }, null, { id: 'wood', n: 90 }, { id: 'stone', n: 5 }] as ({ id: string; n: number } | null)[];
    expect(moveSlot(inv, 0, 1)).toBe(true); // into an empty slot
    expect(inv[0]).toBeNull();
    expect(inv[1]).toEqual({ id: 'wood', n: 30 });
    moveSlot(inv, 1, 2); // merge up to the stack limit (100)
    expect(inv[2]!.n).toBe(100);
    expect(inv[1]).toEqual({ id: 'wood', n: 20 });
    moveSlot(inv, 3, 1); // different items swap
    expect(inv[1]!.id).toBe('stone');
    expect(inv[3]!.id).toBe('wood');
    expect(splitSlot(inv, 2, 40)).toBe(true);
    expect(inv[2]!.n).toBe(60);
    expect(inv[0]).toEqual({ id: 'wood', n: 40 });
    expect(splitSlot(inv, 2, 60)).toBe(false); // can't take the whole stack
  });

  it('moves and splits through player actions', async () => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { w, p } = setup();
    p.inv = p.inv.map(() => null);
    w.give(p, 'apple', 6, false);
    handleAction(w, p, { t: 'act', a: 'slotMove', from: 0, to: 5 } as never);
    expect(p.inv[5]).toEqual({ id: 'apple', n: 6 });
    handleAction(w, p, { t: 'act', a: 'split', slot: 5, n: 2 } as never);
    expect(p.inv[5]!.n).toBe(4);
    expect(p.inv[0]).toEqual({ id: 'apple', n: 2 });
  });
});

describe('dialogue', () => {
  it('every shop and person has lines, starting with their greeting', async () => {
    const { TALK } = await import('../src/shared/data/dialogue');
    const { SHOPS } = await import('../src/shared/data/shops');
    for (const def of Object.values(SHOPS)) {
      const lines = TALK[def.id];
      expect(lines, def.id).toBeTruthy();
      expect(lines[0], def.id).toBe(def.greet);
    }
  });
});

describe('daily', () => {
  it('gives three tasks a day and pays finished tasks, with no login reward', () => {
    const notes: string[] = [];
    const host = { notice: (_p: unknown, t: string) => notes.push(t) };
    const p = { pid: 'x', mk: 0, stats: {} as Record<string, number>, daily: undefined as ReturnType<typeof Object> };
    expect(updateDaily(host, p as never, '2026-12-01')).toBe(true);
    // a new day brings tasks, not money
    expect(p.mk).toBe(0);
    const d = (p as { daily: { tasks: { kind: string; need: number; reward: number; done: boolean }[] } }).daily;
    expect(d.tasks.length).toBe(3);
    expect(new Set(d.tasks.map((t) => t.kind)).size).toBe(3);
    // do the first task
    const t = d.tasks[0];
    p.stats[t.kind] = t.need;
    updateDaily(host, p as never, '2026-12-01');
    expect(t.done).toBe(true);
    expect(p.mk).toBe(t.reward);
    // the next day: new tasks, and still no money for coming back
    const before = p.mk;
    expect(updateDaily(host, p as never, '2026-12-02')).toBe(true);
    expect((p as { daily: { day: string } }).daily.day).toBe('2026-12-02');
    expect(p.mk).toBe(before);
    expect(notes.some((n) => n.includes('출석'))).toBe(false);
    // the same player and day always get the same tasks
    expect(rollTasks('x', '2026-12-09', {})).toEqual(rollTasks('x', '2026-12-09', {}));
  });
});

describe('choosing a fishing spot', () => {
  const spots = [
    { id: 1, x: 100, y: 0 }, // east
    { id: 2, x: 0, y: 90 }, // south, the nearest
    { id: 3, x: -120, y: 0 }, // west
    { id: 4, x: 300, y: 0 }, // east, out of reach
  ];
  it('casts at the spot in reach the angler looks most nearly towards, not just the nearest', () => {
    expect(spotToward(spots, 0, 0, 1, 0, 150)?.id).toBe(1);
    expect(spotToward(spots, 0, 0, 0, 1, 150)?.id).toBe(2);
    expect(spotToward(spots, 0, 0, -1, 0.3, 150)?.id).toBe(3);
    expect(spotToward(spots, 0, 0, 0.8, 0.6, 150)?.id).toBe(1);
    // looking away from them all: still one in reach
    expect([1, 2, 3]).toContain(spotToward(spots, 0, 0, 0, -1, 150)?.id);
    // out of reach, or left out (fished out): never
    expect(spotToward(spots, 0, 0, 1, 0, 150, (s) => s.id !== 1)?.id).not.toBe(4);
    expect(spotToward([spots[3]], 0, 0, 1, 0, 150)).toBeNull();
  });
  it('a nearer spot wins a close call', () => {
    // the far one lies a little more nearly ahead, but only just
    const line = [{ id: 1, x: 140, y: 4 }, { id: 2, x: 60, y: 3 }];
    expect(spotToward(line, 0, 0, 1, 0, 150)?.id).toBe(2);
  });
  it('the game casts at the chosen spot even when another is nearer', () => {
    const { w, p } = setup();
    const lake = w.map.fishSpots.filter((f) => f.table === 'lake');
    // two lake spots near each other, and a place on dry land within a rod's reach of both
    let pick: { a: (typeof lake)[number]; b: (typeof lake)[number]; x: number; y: number } | null = null;
    for (const a of lake) {
      for (const b of lake) {
        if (a === b || Math.hypot(a.x - b.x, a.y - b.y) > 150) continue;
        for (let k = 0; k < 64 && !pick; k++) {
          const ang = (k / 64) * Math.PI * 2;
          const x = (a.x + b.x) / 2 + Math.cos(ang) * 50;
          const y = (a.y + b.y) / 2 + Math.sin(ang) * 50;
          const da = Math.hypot(a.x - x, a.y - y);
          const db = Math.hypot(b.x - x, b.y - y);
          if (isWaterTile(w.tileAt(x, y)) || w.blocked(x, y, p.radius, p) || da >= db - 10 || db > ITEMS.rod.rod!.range) continue;
          pick = { a, b, x, y };
        }
        if (pick) break;
      }
      if (pick) break;
    }
    expect(pick).not.toBeNull();
    const { b, x, y } = pick!;
    p.x = x;
    p.y = y;
    p.equip.hand = { id: 'rod', n: 1 };
    // turned to the further one, that is the one picked, and the cast goes there
    expect(spotToward(w.map.fishSpots, x, y, b.x - x, b.y - y, ITEMS.rod.rod!.range + 10)).toBe(b);
    w.handle(p.id, { t: 'act', a: 'fishCast', spot: b.id });
    expect(p.fishing?.spot).toBe(b.id);
  });
});

describe('fighting fish', () => {
  // play a whole reel: tap 'rate' times a second; a careful player holds off
  // while the fish pulls or the line is tight
  const play = async (rarity: 'common' | 'rare' | 'epic' | 'legendary', rate: number, careful: boolean) => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { FISH_FIGHT } = await import('../src/shared/sim/fishing');
    const { w, p } = setup();
    w.creatures.clear();
    const fight = FISH_FIGHT[rarity];
    const { FIGHT } = await import('../src/shared/sim/fishing');
    const decay = { common: 10, rare: 14, epic: 19, legendary: 25 }[rarity] * (fight ? FIGHT.decayK : 1);
    p.fishing = { spot: -1, phase: 'bite', t: w.time + 5, progress: 0, fish: 'trout', decay, fight };
    handleAction(w, p, { t: 'act', a: 'reel' } as never);
    const every = Math.round(20 / rate);
    for (let k = 0; k < 20 * 30 && p.fishing; k++) {
      w.step(TICK_DT);
      const f = p.fishing as { surge?: number; tension?: number } | null;
      if (!f || k % every) continue;
      if (careful && ((f.surge ?? 0) > w.time || (f.tension ?? 0) > 70)) continue;
      handleAction(w, p, { t: 'act', a: 'reel' } as never);
    }
    return p.inv.some((s) => s?.id === 'trout');
  };

  it('a careful player lands every kind of fish', async () => {
    for (const r of ['common', 'rare', 'epic', 'legendary'] as const) expect(await play(r, 4, true), r).toBe(true);
  });

  it('mashing the button snaps the line on strong fish', async () => {
    for (const r of ['epic', 'legendary'] as const) expect(await play(r, 10, false), r).toBe(false);
    // common fish don't fight: mashing just works
    expect(await play('common', 10, false)).toBe(true);
  });
});

describe('fish by time and weather', () => {
  it('night, rain and snow fish bite only then, and only where they live', async () => {
    const { w, p } = setup();
    const { handleAction } = await import('../src/shared/sim/actions');
    const day = w.cfg.DayLengthMinutes * 60;
    const sky = (night: boolean, weather: 'clear' | 'rain') => {
      // dayTime() is time/day + 0.3: 0.5 is midday, 0.9 the middle of the night
      w.time = day * ((night ? 0.9 : 0.5) - 0.3) + day * 10;
      w.updateWeather(weather);
      expect(w.isNight()).toBe(night);
    };
    const bites = (table: string, casts: number) => {
      const spot = w.map.fishSpots.find((f) => f.table === table)!;
      const seen = new Set<string>();
      for (let i = 0; i < casts; i++) {
        p.x = spot.x - 40;
        p.y = spot.y;
        p.fishing = null;
        p.equip.hand = { id: 'rod', n: 1 };
        handleAction(w, p, { t: 'act', a: 'fishCast', spot: spot.id } as never);
        const f = p.fishing as { fish: string } | null;
        expect(f, table).toBeTruthy();
        seen.add(f!.fish);
      }
      return seen;
    };
    const timed = FISH.filter((f) => f.when);
    expect(timed.length).toBe(7);
    for (const f of timed) {
      const tables = Object.keys(FISH_TABLES).filter((t) => FISH_TABLES[t].includes(f.id));
      expect(tables.length, f.id).toBeGreaterThan(0);
      // never in the cave or the contest lake
      expect(tables.some((t) => t === 'cave' || t === 'contest'), f.id).toBe(false);
      // snow fish only in the cold sea, rain fish never there (rain is snow there)
      if (f.when === 'snow') expect(tables, f.id).toEqual(['cold']);
      if (f.when === 'rain') expect(tables.includes('cold'), f.id).toBe(false);
      for (const t of tables) {
        if (f.when === 'night') sky(true, 'clear');
        else sky(false, 'rain');
        expect(bites(t, 2000).has(f.id), `${f.id} at ${t} when ${f.when}`).toBe(true);
        sky(false, 'clear');
        expect(bites(t, 600).has(f.id), `${f.id} at ${t} on a clear day`).toBe(false);
        if (f.when === 'night') {
          sky(false, 'rain');
          expect(bites(t, 600).has(f.id), `${f.id} at ${t} by day in the rain`).toBe(false);
        } else {
          sky(true, 'clear');
          expect(bites(t, 600).has(f.id), `${f.id} at ${t} on a clear night`).toBe(false);
        }
      }
    }
    // every new fish has a size, a cooked dish, a compendium place and a buyer
    const { FISH_SIZE } = await import('../src/shared/sim/fishsize');
    const { SHOPS } = await import('../src/shared/data/shops');
    for (const f of timed) {
      expect(FISH_SIZE[f.id], f.id).toBeTruthy();
      expect(ITEMS['cooked_' + f.id], f.id).toBeTruthy();
      expect(ITEMS[f.id].comp).toBe('fish');
      expect(ITEMS[f.id].desc, f.id).toBeTruthy();
      expect(Object.values(SHOPS).some((s) => s.buys?.some((b) => b.id === f.id)), f.id).toBe(true);
    }
  });
});

describe('baits', () => {
  it('one bait at a time; worm, shrimp and squid baits make their own fish bite twice as often', async () => {
    const { w, p } = setup();
    const { handleAction } = await import('../src/shared/sim/actions');
    const { BAITS, BAIT_PULL } = await import('../src/shared/data/items');
    const { SHOPS } = await import('../src/shared/data/shops');
    // each bait is sold somewhere, and its fish all exist
    for (const id of ['bait_worm', 'bait_shrimp', 'bait_squid']) {
      expect(Object.values(SHOPS).some((s) => s.sells?.some((l) => l.id === id)), id).toBe(true);
      for (const f of BAITS[id].fish!) expect(FISH.some((x) => x.id === f), f).toBe(true);
    }
    // putting one on replaces the last
    const use = (id: string) => {
      w.give(p, id, 1);
      handleAction(w, p, { t: 'act', a: 'use', slot: p.inv.findIndex((s) => s?.id === id) } as never);
    };
    use('blueberry_pack');
    expect(p.hasBuff('bait', w.time)).toBe(true);
    use('bait_worm');
    expect(p.hasBuff('bait', w.time)).toBe(false);
    expect(p.hasBuff('bait_worm', w.time)).toBe(true);
    expect(count(p.inv, 'bait_worm')).toBe(0);
    // the swamp by day: catfish and eels (worm fish) bite about twice as often with a worm on
    const day = w.cfg.DayLengthMinutes * 60;
    w.time = day * 0.2 + day * 10;
    w.updateWeather('clear');
    const spot = w.map.fishSpots.find((f) => f.table === 'swamp')!;
    const share = (casts: number) => {
      let liked = 0;
      for (let i = 0; i < casts; i++) {
        p.x = spot.x - 40;
        p.y = spot.y;
        p.fishing = null;
        p.equip.hand = { id: 'rod', n: 1 };
        handleAction(w, p, { t: 'act', a: 'fishCast', spot: spot.id } as never);
        const f = (p.fishing as { fish: string } | null)!.fish;
        if (BAITS.bait_worm.fish!.includes(f)) liked++;
      }
      return liked / casts;
    };
    p.buffs = p.buffs.map((b) => ({ ...b, until: w.time + 600 }));
    const withWorm = share(3000);
    p.buffs = [];
    const plain = share(3000);
    // swamp by day: perch 60, pike 60, catfish 26, eel 26 -> 30% plain, 46% with the worm
    const odds = (k: number) => (52 * k) / (120 + 52 * k);
    expect(plain).toBeCloseTo(odds(1), 1);
    expect(withWorm).toBeCloseTo(odds(BAIT_PULL), 1);
  });
});

describe('weather', () => {
  it('changes over time, and rain waters outdoor crops and brings bites sooner', async () => {
    const { w, p } = setup();
    // it starts clear, then changes when its time is up
    w.updateWeather();
    expect(w.weather).toBe('clear');
    expect(w.weatherUntil).toBeGreaterThan(w.time);
    // a field outside, half grown
    const s = { id: w.newId(), kind: 'planter', x: p.x + 200, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100,
      plots: [{ seed: 'seed_carrot', plantedAt: w.time - 300, grow: 600 }] } as unknown as Struct;
    w.addStruct(s);
    w.drainEvents(p);
    w.updateWeather('rain');
    expect(w.weather).toBe('rain');
    const left = s.plots![0]!.grow - (w.time - s.plots![0]!.plantedAt);
    expect(left).toBeLessThan(300);
    expect(w.drainEvents(p).some((e) => e.k === 'weather')).toBe(true);
    // fish bite sooner: the average wait over many casts is shorter in the rain
    const { handleAction } = await import('../src/shared/sim/actions');
    const spot = w.map.fishSpots[0];
    const waitAvg = () => {
      let sum = 0;
      for (let i = 0; i < 40; i++) {
        p.x = spot.x - 40;
        p.y = spot.y;
        p.fishing = null;
        p.equip.hand = { id: 'rod', n: 1 };
        handleAction(w, p, { t: 'act', a: 'fishCast', spot: spot.id } as never);
        sum += ((p.fishing as { t: number } | null)?.t ?? w.time) - w.time;
      }
      return sum / 40;
    };
    const wet = waitAvg();
    w.updateWeather('clear');
    const dry = waitAvg();
    expect(wet).toBeLessThan(dry * 0.85);
  });
});

describe('teams and trading', () => {
  const two = () => {
    const { w, p } = setup();
    const q = w.addPlayer({ name: '친구', skin: 'player_blue', pid: 'test-2' });
    q.daily = { day: dayKey(), tasks: [] };
    q.x = p.x + 40;
    q.y = p.y;
    return { w, p, q };
  };
  const act = async (w: ReturnType<typeof setup>['w'], who: { id: number }, a: string, extra: Record<string, unknown>) => {
    const { handleAction } = await import('../src/shared/sim/actions');
    handleAction(w, who as never, { t: 'act', a, ...extra } as never);
  };

  it('makes a team, invites, accepts and leaves', async () => {
    const { w, p, q } = two();
    await act(w, p, 'team', { op: 'create', arg: '낚시단' });
    expect(p.team).toBe('낚시단');
    await act(w, p, 'team', { op: 'invite', arg: String(q.id) });
    expect(q.team).toBe('');
    await act(w, q, 'team', { op: 'accept' });
    expect(q.team).toBe('낚시단');
    await act(w, q, 'team', { op: 'leave' });
    expect(q.team).toBe('');
  });

  it('swaps offers only when both confirm, and cancelling hands everything back', async () => {
    const { w, p, q } = two();
    p.inv = p.inv.map(() => null);
    q.inv = q.inv.map(() => null);
    w.give(p, 'apple', 5, false);
    w.give(q, 'wood', 20, false);
    p.mk = 300;
    q.mk = 0;
    await act(w, p, 'ptrade', { op: 'request', id: q.id });
    await act(w, q, 'ptrade', { op: 'accept' });
    expect(p.ptrade).toBeGreaterThan(0);
    await act(w, p, 'ptrade', { op: 'offer', slot: 0, n: 3 });
    await act(w, p, 'ptrade', { op: 'mk', n: 100 });
    await act(w, q, 'ptrade', { op: 'offer', slot: 0, n: 20 });
    // what's offered is held by the trade
    expect(p.inv[0]!.n).toBe(2);
    expect(p.mk).toBe(200);
    expect(q.inv[0]).toBeNull();
    // one confirms, the other changes their offer: both confirmations clear
    await act(w, p, 'ptrade', { op: 'ok' });
    await act(w, q, 'ptrade', { op: 'back', i: 0 });
    await act(w, q, 'ptrade', { op: 'offer', slot: 0, n: 10 });
    await act(w, q, 'ptrade', { op: 'ok' });
    expect(p.ptrade).toBeGreaterThan(0); // p's confirmation was cleared
    await act(w, p, 'ptrade', { op: 'ok' });
    expect(p.ptrade).toBe(0);
    const n = (pl: typeof p, id: string) => pl.inv.reduce((s, x) => s + (x?.id === id ? x.n : 0), 0);
    expect(n(p, 'wood')).toBe(10);
    expect(n(p, 'apple')).toBe(2);
    expect(n(q, 'apple')).toBe(3);
    expect(n(q, 'wood')).toBe(10);
    expect(q.mk).toBe(100);
    expect(p.mk).toBe(200);
    // a second trade, cancelled: everything goes back
    await act(w, q, 'ptrade', { op: 'request', id: p.id });
    await act(w, p, 'ptrade', { op: 'accept' });
    await act(w, q, 'ptrade', { op: 'offer', slot: q.inv.findIndex((x) => x?.id === 'apple'), n: 3 });
    await act(w, q, 'ptrade', { op: 'mk', n: 50 });
    await act(w, p, 'ptrade', { op: 'cancel' });
    expect(n(q, 'apple')).toBe(3);
    expect(q.mk).toBe(100);
    // walking apart ends a trade too
    await act(w, q, 'ptrade', { op: 'request', id: p.id });
    await act(w, p, 'ptrade', { op: 'accept' });
    await act(w, q, 'ptrade', { op: 'offer', slot: q.inv.findIndex((x) => x?.id === 'wood'), n: 5 });
    q.x += 2000;
    for (let i = 0; i < 20; i++) w.step(TICK_DT);
    expect(q.ptrade).toBe(0);
    expect(n(q, 'wood')).toBe(10);
  });
});

describe('baked map', () => {
  it('a packed map unpacks to exactly the generated one, and only for the same map code', async () => {
    const { packMap, unpackMap } = await import('../src/shared/world/mapfile');
    const m = generateWorld(DEFAULT_CONFIG.Seed);
    const bytes = packMap(m, 'v1');
    const back = unpackMap(bytes, 'v1')!;
    expect(back).not.toBeNull();
    expect(back.tiles).toEqual(m.tiles);
    expect(back.ramp).toEqual(m.ramp);
    for (const k of Object.keys(m) as (keyof typeof m)[]) {
      if (m[k] instanceof Uint8Array) continue;
      expect(JSON.stringify(back[k]), k).toBe(JSON.stringify(m[k]));
    }
    expect(Object.keys(back).sort()).toEqual(Object.keys(m).sort());
    expect(unpackMap(bytes, 'v2')).toBeNull();
  }, 60000);
});

describe('power tools', () => {
  it('run while the button is held and stop right after it is let go', async () => {
    const { EntFlags } = await import('../src/shared/sim/types');
    const { w, p } = setup();
    w.creatures.clear();
    p.equip.hand = { id: 'chainsaw', n: 1 };
    const attacking = () => !!((w.snapshotFor(p).ents.find((e) => e.id === p.id)!.st ?? 0) & EntFlags.ATTACK);
    p.input.fire = true;
    for (let i = 0; i < 20; i++) {
      w.step(TICK_DT);
      expect(attacking()).toBe(true); // steady between blows, not flickering
    }
    p.input.fire = false;
    let off = -1;
    for (let i = 0; i < 20 && off < 0; i++) {
      w.step(TICK_DT);
      if (!attacking()) off = i * TICK_DT;
    }
    expect(off).toBeGreaterThanOrEqual(0);
    expect(off).toBeLessThan(0.15);
  });
});

describe('weekly fishing contest', () => {
  it('has its island: a port, a protected venue round a lake with contest spots, and the host', () => {
    const m = generateWorld(DEFAULT_CONFIG.Seed);
    expect(m.docks.some((d) => d.id === 'contest')).toBe(true);
    const venue = m.towns.find((t) => t.id === 'contest_venue')!;
    expect(venue.venue).toBe(true);
    expect(venue.turrets.length).toBe(0);
    const spots = m.fishSpots.filter((f) => f.table === 'contest');
    expect(spots.length).toBeGreaterThanOrEqual(8);
    for (const s of spots) expect(Math.hypot(s.x - venue.x, s.y - venue.y)).toBeLessThan(venue.r);
    const host = m.npcs.find((n) => n.shop === 'contest_host')!;
    expect(Math.hypot(host.x - venue.x, host.y - venue.y)).toBeLessThan(venue.r);
    expect(isWaterTile(m.tiles[Math.floor(host.y / 32) * m.w + Math.floor(host.x / 32)])).toBe(false);
  });

  it('weeks start on Monday at midnight, Korean time', async () => {
    const { weekKey, weekStart } = await import('../src/shared/sim/contest');
    expect(weekKey(Date.parse('2026-12-06T14:59:59Z'))).toBe('2026-11-30'); // Sunday 23:59 KST
    expect(weekKey(Date.parse('2026-12-06T15:00:00Z'))).toBe('2026-12-07'); // Monday 00:00 KST
    expect(weekStart(Date.parse('2026-12-09T03:00:00Z'))).toBe(Date.parse('2026-12-06T15:00:00Z'));
  });

  it('counts only fish caught at the venue and handed in to the host, by rarity', async () => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { FISH_FIGHT } = await import('../src/shared/sim/fishing');
    const { contestView } = await import('../src/shared/sim/contest');
    const { count, removeItem } = await import('../src/shared/sim/inventory');
    const { w, p } = setup();
    w.creatures.clear();
    p.equip.hand = { id: 'rod', n: 1 };
    const land = (spot: { id: number; x: number; y: number }, fish: string) => {
      p.x = spot.x + 40;
      p.y = spot.y;
      p.fishing = { spot: spot.id, phase: 'bite', t: w.time + 5, progress: 0, fish, decay: 10, fight: FISH_FIGHT.common };
      for (let k = 0; k < 20 && p.fishing; k++) handleAction(w, p, { t: 'act', a: 'reel' } as never);
      expect(p.fishing).toBeNull();
    };
    const contest = w.map.fishSpots.find((f) => f.table === 'contest')!;
    const other = w.map.fishSpots.find((f) => f.table === 'lake')!;
    land(contest, 'perch'); // common: 1
    land(contest, 'trout'); // rare: 3
    land(other, 'pike'); // not at the venue
    land(other, 'perch'); // a perch from elsewhere: still only one perch goes in
    // nothing scores until it's handed in
    expect(w.contest.entries.find((x) => x.pid === p.pid)).toBeUndefined();
    expect(p.events.some((ev) => ev.k === 'notice' && ev.text.includes('진행자에게 제출하면 +3점'))).toBe(true);
    // what's waiting is kept with the player's save
    const saved = JSON.parse(JSON.stringify(w.serialize())).players.find((x: { pid: string }) => x.pid === p.pid);
    expect(saved.contestFish.fish).toEqual({ perch: 1, trout: 1 });
    const host = w.map.npcs.find((n) => n.shop === 'contest_host')!;
    const submit = (near = true) => {
      if (near) {
        p.x = host.x;
        p.y = host.y + 40;
      }
      w.handle(p.id, { t: 'act', a: 'contest', op: 'submit', shop: 'contest_host', x: host.x, y: host.y });
    };
    // not from afar
    submit(false);
    expect(w.contest.entries.length).toBe(0);
    // at the host: the venue fish go in, the rest stay in the bag
    p.x = host.x;
    p.y = host.y + 40;
    expect(contestView(w, p, Date.now(), (id) => count(p.inv, id)).creel.map((c) => [c.id, c.n, c.points])).toEqual([['perch', 1, 1], ['trout', 1, 3]]);
    submit();
    const e = w.contest.entries.find((x) => x.pid === p.pid)!;
    expect(e.score).toBe(4);
    expect(e.catches).toBe(2);
    expect(e.best).toBe('trout');
    expect([count(p.inv, 'perch'), count(p.inv, 'trout'), count(p.inv, 'pike')]).toEqual([1, 0, 1]);
    expect(p.contestFish).toBeNull();
    // nothing more to hand in: the perch from elsewhere doesn't count
    submit();
    expect(e.score).toBe(4);
    // a venue fish sold before it was handed in is gone for good
    land(contest, 'trout');
    removeItem(p.inv, 'trout', 1);
    submit();
    expect(e.score).toBe(4);
    // and last week's catches don't go into this week
    land(contest, 'trout');
    p.contestFish!.week = '2000-01-03';
    submit();
    expect(e.score).toBe(4);
    expect(count(p.inv, 'trout')).toBe(1);
  });

  it('fixes the places when the week ends; the prize is collected from the host once', async () => {
    const { weekKey, contestView } = await import('../src/shared/sim/contest');
    const { w, p } = setup();
    const lastWeek = weekKey(Date.now() - 7 * 86400e3);
    w.contest = { week: lastWeek, entries: [{ pid: p.pid, name: p.name, score: 9999, catches: 500 }] };
    const v = contestView(w, p);
    expect(w.contest.week).toBe(weekKey());
    expect(w.contest.entries.length).toBe(0);
    expect(w.contest.last?.week).toBe(lastWeek);
    expect(w.contest.last?.board).toEqual([{ name: p.name, score: 9999, pid: p.pid }]);
    expect(v.claim?.rank).toBe(1);
    expect(v.claim?.prize.mk).toBe(3000);
    // collect it at the host
    const host = w.map.npcs.find((n) => n.shop === 'contest_host')!;
    p.x = host.x;
    p.y = host.y + 40;
    const mk0 = p.mk;
    const claim = () => w.handle(p.id, { t: 'act', a: 'contest', op: 'claim', shop: 'contest_host', x: host.x, y: host.y });
    claim();
    expect(p.mk).toBe(mk0 + 3000);
    expect(p.inv.find((s) => s?.id === 'blueberry_pack')?.n).toBe(3);
    expect(p.contestClaimed).toBe(lastWeek);
    claim();
    expect(p.mk).toBe(mk0 + 3000);
    // not from afar
    const { w: w2, p: p2 } = setup();
    w2.contest = { week: lastWeek, entries: [{ pid: p2.pid, name: p2.name, score: 50, catches: 20 }] };
    const mk2 = p2.mk;
    w2.handle(p2.id, { t: 'act', a: 'contest', op: 'claim', shop: 'contest_host', x: host.x, y: host.y });
    expect(p2.mk).toBe(mk2);
  });

  it('only players who handed fish in are on the board: nobody made up', async () => {
    const { contestCatch, contestView, weekStart } = await import('../src/shared/sim/contest');
    const host = { contest: { week: '', entries: [] } };
    const t = weekStart(Date.parse('2026-12-01T00:00:00Z'));
    const [a, b] = [{ pid: 'a', name: 'A' }, { pid: 'b', name: 'B' }];
    // late in the week and nobody has entered: an empty board, no place
    const late = t + 6 * 86400e3;
    expect(contestView(host, a, late)).toMatchObject({ board: [], entrants: 0, rank: 0, claim: null });
    // one fish puts the only entrant first, whatever the day
    expect(contestCatch(host, a, 'perch', late)).toEqual({ points: 1, score: 1, rank: 1 });
    // a rarer catch overtakes; the board is the two of them
    expect(contestCatch(host, b, 'trout', late)).toEqual({ points: 3, score: 3, rank: 1 });
    expect(contestView(host, a, late)).toMatchObject({ rank: 2, entrants: 2 });
    expect(contestView(host, a, late).board.map((r) => [r.rank, r.name, r.me])).toEqual([[1, 'B', false], [2, 'A', true]]);
  });

  it('older saves: the made-up residents leave last week\'s standings', async () => {
    const { weekKey, contestView } = await import('../src/shared/sim/contest');
    const { w, p } = setup();
    const save = JSON.parse(JSON.stringify(w.serialize()));
    const lastWeek = weekKey(Date.now() - 7 * 86400e3);
    save.contest = { week: weekKey(), entries: [], last: { week: lastWeek, board: [{ name: '어부 올라프', score: 240 }, { name: p.name, score: 80, pid: p.pid }, { name: '꼬마 닐스', score: 55 }] } };
    const w2 = createWorld({ ...DEFAULT_CONFIG }, save);
    expect(w2.contest.last?.board).toEqual([{ name: p.name, score: 80, pid: p.pid }]);
    expect(contestView(w2, p).claim).toMatchObject({ rank: 1, score: 80, prize: { mk: 3000 } });
  });

  it('keeps the contest and who collected what in the save', async () => {
    const { weekKey } = await import('../src/shared/sim/contest');
    const { w, p } = setup();
    w.contest.entries.push({ pid: p.pid, name: p.name, score: 12, catches: 5, best: 'trout' });
    p.contestClaimed = weekKey(Date.now() - 7 * 86400e3);
    const save = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = createWorld({ ...DEFAULT_CONFIG }, save);
    expect(w2.contest.entries[0]).toMatchObject({ pid: p.pid, score: 12, best: 'trout' });
    const p2 = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
    expect(p2.contestClaimed).toBe(p.contestClaimed);
    // an older save without a contest starts this week empty
    delete save.contest;
    expect(createWorld({ ...DEFAULT_CONFIG }, save).contest).toEqual({ week: weekKey(), entries: [] });
  });
});

describe('swimming at sea', () => {
  // open sea: deep water with nothing else for a few tiles round
  const openSea = (w: ReturnType<typeof setup>['w']) => {
    const m = w.map;
    for (let ty = 600; ty < 700; ty++) for (let tx = 640; tx < 700; tx++) {
      let ok = true;
      for (let dy = -4; dy <= 4 && ok; dy++) for (let dx = -4; dx <= 4 && ok; dx++) if (m.tiles[(ty + dy) * m.w + tx + dx] !== TT.DEEP) ok = false;
      if (ok) return { x: tx * 32 + 16, y: ty * 32 + 16 };
    }
    throw new Error('no open sea');
  };

  it('players swim out over the deep sea; land animals still stop at it', () => {
    const { w, p } = setup();
    w.creatures.clear();
    const s = openSea(w);
    p.x = s.x;
    p.y = s.y;
    p.input.mx = 1;
    for (let i = 0; i < 20; i++) w.step(TICK_DT);
    expect(p.x).toBeGreaterThan(s.x + 50);
    expect(p.swimming).toBe(true);
    expect(w.blocked(s.x, s.y, 12, null)).toBe(true);
    expect(w.blocked(s.x, s.y, p.radius, p)).toBe(false);
  });

  it('the deep sea tires a swimmer faster than shallow water, without warning notices', async () => {
    const { ENERGY_DRAIN_SWIM, ENERGY_DRAIN_SWIM_DEEP } = await import('../src/shared/constants');
    const { w, p } = setup();
    w.creatures.clear();
    const s = openSea(w);
    p.x = s.x;
    p.y = s.y;
    p.energy = 50;
    for (let i = 0; i < 20 * 5; i++) w.step(TICK_DT);
    const used = 50 - p.energy;
    expect(used).toBeGreaterThan(ENERGY_DRAIN_SWIM_DEEP * 5 * 0.95);
    expect(used).toBeGreaterThan(ENERGY_DRAIN_SWIM * 5 * 1.3);
    // running low at sea shows no warning pop-ups
    p.energy = 36;
    p.events = [];
    for (let i = 0; i < 20 * 18; i++) w.step(TICK_DT);
    expect(p.dead).toBe(false);
    expect(p.events.filter((e) => e.k === 'notice')).toEqual([]);
  });
});

describe('player characters', () => {
  it('players wear the character they made; store skins only once bought', async () => {
    const { DEFAULT_LOOK_CODE, decodeLook, encodeLook, isLookCode } = await import('../src/shared/data/looks');
    const { w } = setup();
    const mine = encodeLook({ ...decodeLook(DEFAULT_LOOK_CODE)!, hair: 4, hairColor: 9, outfit: 3 });
    expect(mine).not.toBe(DEFAULT_LOOK_CODE);
    expect(w.addPlayer({ name: 'a', skin: mine, pid: 'sk-a' }).skin).toBe(mine);
    // an old character that was free before is a store skin now
    expect(w.addPlayer({ name: 'b', skin: 'player_pink', pid: 'sk-b' }).skin).toBe(DEFAULT_LOOK_CODE);
    expect(w.addPlayer({ name: 'c', skin: 'player_blue', pid: 'sk-c', cos: ['player_blue'] }).skin).toBe('player_blue');
    expect(w.addPlayer({ name: 'd', skin: '', pid: 'sk-d' }).skin).toBe(DEFAULT_LOOK_CODE);
    // a broken or out-of-range code is not trusted
    expect(w.addPlayer({ name: 'e', skin: 'czzzzzzzzzz', pid: 'sk-e' }).skin).toBe(DEFAULT_LOOK_CODE);
    expect(isLookCode('c' + '0'.repeat(9))).toBe(false);
  });

  it('a saved player in a store character keeps it only while they own it', async () => {
    const { DEFAULT_LOOK_CODE } = await import('../src/shared/data/looks');
    const { w, p } = setup();
    p.skin = 'player_red';
    const save = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = createWorld({ ...DEFAULT_CONFIG }, save);
    expect(w2.addPlayer({ name: '테스터', skin: 'player_red', pid: 'test-1' }).skin).toBe(DEFAULT_LOOK_CODE);
    const w3 = createWorld({ ...DEFAULT_CONFIG }, save);
    expect(w3.addPlayer({ name: '테스터', skin: 'player_red', pid: 'test-1', cos: ['player_red'] }).skin).toBe('player_red');
  });

  it('look codes round-trip and random looks are valid', async () => {
    const { LOOK_KEYS, LOOK_SIZES, OFFERED, OUTFITS, DEFAULT_LOOK, decodeLook, encodeLook, randomLook } = await import('../src/shared/data/looks');
    // only neat, swept and bob hair, the dot eyes, three mouths and all clothes but
    // the hoodie and the overalls are offered; a saved look in a retired one gets
    // the first offered choice
    const outfit = OUTFITS.map((_, i) => i).filter((i) => !['hoodie', 'overalls'].includes(OUTFITS[i]));
    expect([outfit.length, OUTFITS[1], OUTFITS[3]]).toEqual([OUTFITS.length - 2, 'hoodie', 'overalls']);
    expect(OFFERED).toEqual({ hair: [0, 1, 4], eyes: [0], mouth: [0, 2, 3], outfit });
    const old = decodeLook(encodeLook({ ...DEFAULT_LOOK, hair: 2, eyes: 3, mouth: 1, outfit: 2 }))!;
    expect([old.hair, old.eyes, old.mouth, old.outfit]).toEqual([0, 0, 0, 2]);
    expect([1, 3].map((outfit) => decodeLook(encodeLook({ ...DEFAULT_LOOK, outfit }))!.outfit)).toEqual([0, 0]); // hoodie, overalls
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const code = randomLook(rnd);
      const parts = decodeLook(code)!;
      expect(parts).not.toBeNull();
      expect(encodeLook(parts)).toBe(code);
      for (const k of LOOK_KEYS) expect(parts[k]).toBeLessThan(LOOK_SIZES[k]);
      for (const k of ['hair', 'eyes', 'mouth', 'outfit'] as const) expect(OFFERED[k]).toContain(parts[k]);
      expect(parts.accent).not.toBe(parts.top);
    }
  });
});

describe('chat between people', () => {
  it('a nearby player hears local chat, and a fall is told in the chat', () => {
    const { w, p } = setup();
    const o = w.addPlayer({ name: '이웃', skin: 'player_orange', pid: 'test-2' });
    o.x = p.x + 30;
    o.y = p.y;
    p.events = [];
    o.lastChat = -9;
    w.hooks.handleAction(w, o, { t: 'chat', text: '안녕', ch: 'local' });
    p.lastChat = -9;
    w.hooks.handleAction(w, p, { t: 'chat', text: '반가워요', ch: 'local' });
    w.killPlayer(o, 'turret', null);
    const chats = p.events.filter((e) => e.k === 'chat') as { text: string; from: string }[];
    expect(chats.find((c) => c.text === '안녕')?.from).toBe('이웃');
    expect(chats.find((c) => c.text === '반가워요')?.from).toBe('테스터');
    expect(chats.some((c) => c.text.includes('쓰러졌습니다'))).toBe(true);
  });
});

describe('sounds the sim asks for', () => {
  const fx = (w: ReturnType<typeof setup>['w'], p: ReturnType<typeof setup>['p']) =>
    w.drainEvents(p).filter((e) => e.k === 'fx').map((e) => (e as { fx: string }).fx);

  it('a fish that gets away, gear going on and off, and a drop each make their sound', () => {
    const { w, p } = setup();
    w.creatures.clear();
    w.drainEvents(p);
    // a bite nobody answers
    p.fishing = { spot: -1, phase: 'bite', t: w.time + 0.1, progress: 0, fish: 'trout', decay: 10 };
    for (let k = 0; k < 10 && p.fishing; k++) w.step(TICK_DT);
    expect(p.fishing).toBeNull();
    expect(fx(w, p)).toContain('escape');
    // a fish lost while reeling
    p.fishing = { spot: -1, phase: 'reel', t: w.time + 0.1, progress: 30, fish: 'trout', decay: 10 };
    for (let k = 0; k < 10 && p.fishing; k++) w.step(TICK_DT);
    expect(p.fishing).toBeNull();
    expect(fx(w, p)).toContain('escape');
    // gear on, gear off, then dropped
    w.give(p, 'rod', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'rod') });
    expect(p.equip.hand?.id).toBe('rod');
    expect(fx(w, p)).toContain('equip');
    w.handle(p.id, { t: 'act', a: 'unequip', slot: 'hand' });
    expect(fx(w, p)).toContain('equip');
    w.handle(p.id, { t: 'act', a: 'drop', slot: p.inv.findIndex((s) => s?.id === 'rod') });
    expect(p.inv.some((s) => s?.id === 'rod')).toBe(false);
    expect(fx(w, p)).toContain('drop');
  });
});

describe("players' request board", () => {
  const T0 = Date.parse('2026-12-14T03:00:00Z');
  const DAY = 86400e3;
  async function two() {
    const board = await import('../src/shared/sim/board');
    const { w, p } = setup();
    const q = w.addPlayer({ name: '이웃', skin: 'player_pink', pid: 'test-2' });
    q.daily = { day: dayKey(), tasks: [] };
    p.inv.fill(null);
    q.inv.fill(null);
    return { board, w, p, q, b: board.newBoard() };
  }

  it('stands in the main outpost, on dry ground inside the town', () => {
    const m = generateWorld(DEFAULT_CONFIG.Seed);
    const spots = m.npcs.filter((n) => n.shop === 'request_board');
    expect(spots.length).toBe(1);
    const hq = m.towns.find((t) => t.id === 'hq')!;
    const s = spots[0];
    expect(s.kind).toBe('board');
    expect(Math.hypot(s.x - hq.x, s.y - hq.y)).toBeLessThan(hq.r * 0.6);
    expect(isWaterTile(m.tiles[Math.floor(s.y / 32) * m.w + Math.floor(s.x / 32)])).toBe(false);
    // not on top of a vending machine, an NPC, the sign or the campfire
    for (const n of m.npcs) if (n !== s) expect(Math.hypot(n.x - s.x, n.y - s.y)).toBeGreaterThan(40);
    for (const o of [...m.signs, ...m.campfires]) expect(Math.hypot(o.x - s.x, o.y - s.y)).toBeGreaterThan(40);
  });

  it('posting holds the reward and takes a 5% fee; at most 3 open requests', async () => {
    const { board, p, b } = await two();
    p.mk = 10000;
    const r = board.boardPost(b, p, 'deliver', 'wood', 100, 500, T0);
    expect(r.ok).toBe(true);
    expect(p.mk).toBe(10000 - 500 - 25);
    expect(b.list[0]).toMatchObject({ kind: 'deliver', item: 'wood', n: 100, mk: 500, held: 500, expires: T0 + 3 * DAY });
    // a buy order holds price × amount; the fee rounds up and is never 0
    expect(board.boardPost(b, p, 'buy', 'stone', 7, 3, T0).ok).toBe(true);
    expect(p.mk).toBe(9475 - 21 - 2);
    expect(board.boardPost(b, p, 'buy', 'wood', 1, 1, T0).ok).toBe(true);
    expect(p.mk).toBe(9452 - 1 - 1);
    const fourth = board.boardPost(b, p, 'buy', 'wood', 1, 1, T0);
    expect(fourth.ok).toBe(false);
    expect(fourth.text).toContain('3개까지');
    expect(p.mk).toBe(9450);
  });

  it('refuses bad requests without taking coins', async () => {
    const { board, p, b } = await two();
    p.mk = 100;
    for (const [kind, item, n, mk] of [['deliver', 'no_such_item', 1, 10], ['deliver', 'wood', 0, 10], ['deliver', 'wood', 1000, 10], ['buy', 'wood', 1, 0], ['deliver', 'wood', 10, 96], ['buy', 'wood', 10, 10]] as const) {
      expect(board.boardPost(b, p, kind, item, n, mk, T0).ok).toBe(false);
    }
    expect(board.boardPost(b, p, 'deliver', 'wood', 10, 95, T0).ok).toBe(true); // 95 + fee 5 = 100
    expect(p.mk).toBe(0);
    expect(b.list.length).toBe(1);
  });

  it('a delivery must be the whole amount at once and pays the reward', async () => {
    const { board, p, q, b } = await two();
    p.mk = 1000;
    const id = board.boardPost(b, p, 'deliver', 'wood', 100, 500, T0).req!.id;
    // my own request: no
    p.inv[0] = { id: 'wood', n: 100 };
    expect(board.boardFill(b, p, id, 100, T0).ok).toBe(false);
    p.inv[0] = null;
    // not enough
    q.inv[0] = { id: 'wood', n: 60 };
    const short = board.boardFill(b, q, id, 60, T0);
    expect(short.ok).toBe(false);
    expect(q.mk).toBe(100);
    // enough: all 100 go, whatever amount was asked
    q.inv[1] = { id: 'wood', n: 50 };
    expect(board.boardFill(b, q, id, 1, T0).ok).toBe(true);
    expect(q.mk).toBe(600);
    expect(count(q.inv, 'wood')).toBe(10);
    expect(b.list[0]).toMatchObject({ closed: 'done', filled: 100, held: 0, box: 100 });
    // the poster takes the wood from the board
    expect(board.boardWaiting(b, p.pid)).toEqual({ items: [{ id: 'wood', n: 100 }], mk: 0 });
    expect(board.boardCollect(b, p, T0).ok).toBe(true);
    expect(count(p.inv, 'wood')).toBe(100);
    expect(b.list.length).toBe(0);
    // and it can't be filled twice
    expect(board.boardFill(b, q, id, 1, T0).ok).toBe(false);
  });

  it('a buy order is filled bit by bit at the unit price', async () => {
    const { board, p, q, b } = await two();
    p.mk = 1000;
    const id = board.boardPost(b, p, 'buy', 'stone', 10, 20, T0).req!.id;
    q.inv[0] = { id: 'stone', n: 4 };
    expect(board.boardFill(b, q, id, 4, T0).ok).toBe(true);
    expect(q.mk).toBe(100 + 80);
    expect(b.list[0]).toMatchObject({ filled: 4, held: 120, box: 4 });
    expect(b.list[0].closed).toBeUndefined();
    // selling more than is left only sells what is left
    q.inv[0] = { id: 'stone', n: 30 };
    expect(board.boardFill(b, q, id, 30, T0).ok).toBe(true);
    expect(count(q.inv, 'stone')).toBe(24);
    expect(q.mk).toBe(300);
    expect(b.list[0]).toMatchObject({ filled: 10, held: 0, box: 10, closed: 'done' });
  });

  it('taking a request down returns the held coins at once, not the fee', async () => {
    const { board, p, q, b } = await two();
    p.mk = 1000;
    const id = board.boardPost(b, p, 'buy', 'stone', 10, 20, T0).req!.id;
    expect(p.mk).toBe(1000 - 200 - 10);
    q.inv[0] = { id: 'stone', n: 3 };
    board.boardFill(b, q, id, 3, T0);
    // only the owner can take it down
    expect(board.boardCancel(b, q, id, T0).ok).toBe(false);
    expect(board.boardCancel(b, p, id, T0).ok).toBe(true);
    expect(p.mk).toBe(790 + 140);
    // the 3 stones sold before still wait on the board
    expect(board.boardWaiting(b, p.pid)).toEqual({ items: [{ id: 'stone', n: 3 }], mk: 0 });
    expect(board.boardFill(b, q, id, 1, T0).ok).toBe(false);
    board.boardCollect(b, p, T0);
    expect(count(p.inv, 'stone')).toBe(3);
    expect(b.list.length).toBe(0);
  });

  it('after 3 days a request closes and its coins wait on the board', async () => {
    const { board, p, q, b } = await two();
    p.mk = 1000;
    const id = board.boardPost(b, p, 'deliver', 'wood', 5, 300, T0).req!.id;
    q.inv[0] = { id: 'wood', n: 5 };
    const late = T0 + 3 * DAY;
    expect(board.boardFill(b, q, id, 5, late).ok).toBe(false);
    expect(board.boardView(b, q, late).rows.length).toBe(0); // others no longer see it
    const mine = board.boardView(b, p, late);
    expect(mine.rows[0]).toMatchObject({ closed: 'expired', mine: true });
    expect(mine.open).toBe(0);
    expect(mine.waiting).toEqual({ items: [], mk: 300 });
    expect(board.boardCollect(b, p, late).ok).toBe(true);
    expect(p.mk).toBe(1000 - 15);
    expect(b.list.length).toBe(0);
  });

  it('collecting into a full bag leaves the rest on the board', async () => {
    const { board, p, q, b } = await two();
    p.mk = 1000;
    const id = board.boardPost(b, p, 'buy', 'stone', 10, 1, T0).req!.id;
    q.inv[0] = { id: 'stone', n: 10 };
    board.boardFill(b, q, id, 10, T0);
    // a bag with one free slot that holds only part of the stones
    const stack = ITEMS.stone.stack;
    p.inv.fill({ id: 'wood', n: ITEMS.wood.stack });
    p.inv[0] = { id: 'stone', n: stack - 4 };
    const r = board.boardCollect(b, p, T0);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('가방');
    expect(count(p.inv, 'stone')).toBe(stack);
    expect(board.boardWaiting(b, p.pid).items).toEqual([{ id: 'stone', n: 6 }]);
    // bag still full: nothing to take
    expect(board.boardCollect(b, p, T0).ok).toBe(false);
    p.inv[3] = null;
    expect(board.boardCollect(b, p, T0).ok).toBe(true);
    expect(b.list.length).toBe(0);
  });

  it('works through the board in the world and is kept in the save', async () => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { w, p, q } = await two();
    const spot = w.map.npcs.find((n) => n.shop === 'request_board')!;
    const where = { shop: 'request_board', x: spot.x, y: spot.y };
    const act = (pl: typeof p, m: Record<string, unknown>) => handleAction(w, pl, { t: 'act', a: 'reqboard', ...where, ...m } as never);
    p.mk = 1000;
    // too far away: nothing happens
    p.x = spot.x + 400;
    p.y = spot.y;
    act(p, { op: 'post', rk: 'deliver', item: 'wood', n: 20, mk: 200 });
    expect(w.board.list.length).toBe(0);
    p.x = spot.x + 30;
    act(p, { op: 'post', rk: 'deliver', item: 'wood', n: 20, mk: 200 });
    expect(w.board.list.length).toBe(1);
    expect(p.mk).toBe(790);
    // the board shows up when it is opened
    const seen: unknown[] = [];
    const e0 = w.emitTo.bind(w);
    w.emitTo = (pl, ev) => { if (pl === q) seen.push(ev); e0(pl, ev); };
    q.x = spot.x - 30;
    q.y = spot.y;
    handleAction(w, q, { t: 'act', a: 'open', kind: 'shop', ...where } as never);
    const ui = seen.find((e) => (e as { k: string }).k === 'ui') as { data: { board: { rows: { item: string; mine: boolean }[] } } };
    expect(ui.data.board.rows).toMatchObject([{ item: 'wood', mine: false }]);
    q.inv[0] = { id: 'wood', n: 20 };
    act(q, { op: 'fill', id: w.board.list[0].id, n: 20 });
    expect(q.mk).toBe(300);
    // saved and loaded: the wood still waits for its owner
    const w2 = createWorld({ ...DEFAULT_CONFIG });
    w2.load(JSON.parse(JSON.stringify(w.serialize())));
    expect(w2.board.list[0]).toMatchObject({ item: 'wood', box: 20, closed: 'done', pid: p.pid });
  });
});

describe('auction board', () => {
  const T0 = Date.parse('2026-12-14T03:00:00Z');
  const HOUR = 3600e3;
  async function three() {
    const auc = await import('../src/shared/sim/auction');
    const { w, p } = setup();
    const q = w.addPlayer({ name: '이웃', skin: 'player_pink', pid: 'test-2' });
    const r = w.addPlayer({ name: '셋째', skin: 'player_orange', pid: 'test-3' });
    for (const x of [q, r]) x.daily = { day: dayKey(), tasks: [] };
    for (const x of [p, q, r]) x.inv.fill(null);
    return { auc, w, p, q, r, s: auc.newAuctions() };
  }

  it('stands beside the request board, facing the same plaza, and leaves the rest of the map alone', () => {
    const m = generateWorld(DEFAULT_CONFIG.Seed);
    const spots = m.npcs.filter((n) => n.shop === 'auction_board');
    expect(spots.length).toBe(1);
    const a = spots[0];
    const req = m.npcs.find((n) => n.shop === 'request_board')!;
    expect(a.kind).toBe('board');
    expect(a.y).toBe(req.y);
    expect(Math.abs(a.x - req.x)).toBe(64);
    expect(isWaterTile(m.tiles[Math.floor(a.y / 32) * m.w + Math.floor(a.x / 32)])).toBe(false);
    for (const n of m.npcs) if (n !== a) expect(Math.hypot(n.x - a.x, n.y - a.y)).toBeGreaterThan(40);
    for (const o of [...m.signs, ...m.campfires]) expect(Math.hypot(o.x - a.x, o.y - a.y)).toBeGreaterThan(40);
    // no prop stands where the board is
    for (const n of m.nodes) if (n.kind.startsWith('deco_')) expect(Math.hypot(n.x - a.x, n.y - a.y)).toBeGreaterThan(40);
  });

  it('posting holds the item; a bid holds the coins and gives the beaten bid back', async () => {
    const { auc, p, q, r, s } = await three();
    p.inv[0] = { id: 'wood', n: 50 };
    // wrong time, buyout under the start, more than the bag has: refused, nothing taken
    expect(auc.auctionPost(s, p, 0, 20, 100, 0, 2, T0).ok).toBe(false);
    expect(auc.auctionPost(s, p, 0, 20, 100, 50, 6, T0).ok).toBe(false);
    expect(auc.auctionPost(s, p, 0, 60, 100, 0, 6, T0).ok).toBe(false);
    expect(count(p.inv, 'wood')).toBe(50);
    const post = auc.auctionPost(s, p, 0, 20, 100, 0, 6, T0);
    expect(post.ok).toBe(true);
    expect(count(p.inv, 'wood')).toBe(30);
    expect(s.list[0]).toMatchObject({ item: 'wood', n: 20, start: 100, buyout: 0, ends: T0 + 6 * HOUR, pid: p.pid });
    const id = s.list[0].id;
    // nobody bids on their own sale; a bid starts at the start price
    p.mk = q.mk = r.mk = 1000;
    expect(auc.auctionBid(s, p, id, 200, T0).ok).toBe(false);
    expect(auc.auctionBid(s, q, id, 99, T0).ok).toBe(false);
    expect(auc.auctionBid(s, q, id, 100, T0).ok).toBe(true);
    expect(q.mk).toBe(900);
    expect(auc.auctionBid(s, q, id, 150, T0).ok).toBe(false);
    // the next bid beats it by 5% at least
    expect(auc.auctionBid(s, r, id, 104, T0).ok).toBe(false);
    const b2 = auc.auctionBid(s, r, id, 105, T0);
    expect(b2.ok).toBe(true);
    expect(b2.refund).toEqual({ pid: q.pid, mk: 100 });
    expect(r.mk).toBe(895);
    expect(s.list[0]).toMatchObject({ bid: 105, bidder: r.pid, bidderName: '셋째', bids: 2 });
    // not more coins than the bidder has
    q.mk = 50;
    expect(auc.auctionBid(s, q, id, 200, T0).ok).toBe(false);
  });

  it('at most 5 sales up at once; the house counter cannot be sold', async () => {
    const { auc, p, s } = await three();
    p.inv[0] = { id: 'stone', n: 10 };
    p.inv[1] = { id: 'shop_counter', n: 1 };
    expect(auc.auctionPost(s, p, 1, 1, 100, 0, 1, T0).ok).toBe(false);
    for (let k = 0; k < 5; k++) expect(auc.auctionPost(s, p, 0, 1, 10, 0, 1, T0).ok).toBe(true);
    expect(auc.auctionPost(s, p, 0, 1, 10, 0, 1, T0).ok).toBe(false);
    expect(count(p.inv, 'stone')).toBe(5);
  });

  it('a buyout ends the sale at once; the one in the lead pays only the difference', async () => {
    const { auc, p, q, r, s } = await three();
    p.inv[0] = { id: 'wood', n: 10 };
    auc.auctionPost(s, p, 0, 10, 100, 500, 24, T0);
    const id = s.list[0].id;
    q.mk = r.mk = 1000;
    expect(auc.auctionBid(s, q, id, 200, T0).ok).toBe(true);
    expect(q.mk).toBe(800);
    // leading already: the buyout costs the 300 still missing
    const b = auc.auctionBid(s, q, id, 500, T0);
    expect(b.ok).toBe(true);
    expect(b.refund).toBeUndefined();
    expect(b.ended?.closed).toBe('sold');
    expect(q.mk).toBe(500);
    expect(s.list.length).toBe(0);
    // the board holds the wood for the buyer and 500 less 5% for the seller
    expect(s.box[q.pid]).toEqual({ mk: 0, items: [{ id: 'wood', n: 10 }] });
    expect(s.box[p.pid]).toEqual({ mk: 475, items: [] });
    // a bid over the buyout price is the buyout price
    p.inv[0] = { id: 'stone', n: 1 };
    auc.auctionPost(s, p, 0, 1, 100, 300, 1, T0);
    expect(auc.auctionBid(s, r, s.list[0].id, 9999, T0).ok).toBe(true);
    expect(r.mk).toBe(700);
  });

  it('ends at its time: sold to the highest bid, or the item goes back when nobody bid', async () => {
    const { auc, p, q, s } = await three();
    p.inv[0] = { id: 'wood', n: 10 };
    p.inv[1] = { id: 'stone', n: 3 };
    auc.auctionPost(s, p, 0, 10, 100, 0, 1, T0);
    auc.auctionPost(s, p, 1, 3, 50, 0, 6, T0);
    q.mk = 1000;
    auc.auctionBid(s, q, s.list[0].id, 300, T0);
    expect(auc.auctionExpire(s, T0 + HOUR - 1).length).toBe(0);
    const ended = auc.auctionExpire(s, T0 + HOUR);
    expect(ended.map((a) => a.closed)).toEqual(['sold']);
    expect(auc.auctionNews(ended[0]).map((n) => n.pid)).toEqual([p.pid, q.pid]);
    expect(s.box[p.pid].mk).toBe(300 - 15);
    expect(s.box[q.pid].items).toEqual([{ id: 'wood', n: 10 }]);
    const later = auc.auctionExpire(s, T0 + 6 * HOUR);
    expect(later.map((a) => a.closed)).toEqual(['unsold']);
    expect(auc.auctionNews(later[0])[0].text).toContain('유찰');
    expect(s.box[p.pid].items).toEqual([{ id: 'stone', n: 3 }]);
    expect(s.list.length).toBe(0);
    // what the view shows me, and collecting it
    const v = auc.auctionView(s, p, T0 + 6 * HOUR);
    expect(v.box).toEqual({ mk: 285, items: [{ id: 'stone', n: 3 }] });
    p.mk = 0;
    expect(auc.auctionCollect(s, p, T0 + 6 * HOUR).ok).toBe(true);
    expect(p.mk).toBe(285);
    expect(count(p.inv, 'stone')).toBe(3);
    expect(s.box[p.pid]).toBeUndefined();
    expect(auc.auctionCollect(s, p, T0 + 6 * HOUR).ok).toBe(false);
  });

  it('a sale comes down only before anyone bids; a full bag leaves things in the board', async () => {
    const { auc, p, q, s } = await three();
    p.inv[0] = { id: 'wood', n: 10 };
    auc.auctionPost(s, p, 0, 10, 100, 0, 6, T0);
    // the slot is empty now: nothing more to put up
    expect(auc.auctionPost(s, p, 0, 1, 100, 0, 6, T0).ok).toBe(false);
    expect(s.list.length).toBe(1);
    const id = s.list[0].id;
    // someone else cannot take it down
    expect(auc.auctionCancel(s, q, id, T0).ok).toBe(false);
    expect(auc.auctionCancel(s, p, id, T0).ok).toBe(true);
    expect(count(p.inv, 'wood')).toBe(10);
    // with a bid on it, it stays up
    auc.auctionPost(s, p, 0, 10, 100, 0, 6, T0);
    q.mk = 500;
    auc.auctionBid(s, q, s.list[0].id, 100, T0);
    expect(auc.auctionCancel(s, p, s.list[0].id, T0).ok).toBe(false);
    // a full bag: the item waits in the board
    p.inv[0] = { id: 'stone', n: 4 };
    auc.auctionPost(s, p, 0, 4, 10, 0, 1, T0);
    const sid = s.list[1].id;
    p.inv.fill({ id: 'rod', n: 1 });
    expect(auc.auctionCancel(s, p, sid, T0).ok).toBe(true);
    expect(s.box[p.pid].items).toEqual([{ id: 'stone', n: 4 }]);
    const c = auc.auctionCollect(s, p, T0);
    expect(c.ok).toBe(false);
    expect(s.box[p.pid].items).toEqual([{ id: 'stone', n: 4 }]);
  });

  it('works through the board in the world: refunds reach the beaten bidder, and the board is kept in the save', async () => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { w, p, q, r } = await three();
    const spot = w.map.npcs.find((n) => n.shop === 'auction_board')!;
    const where = { shop: 'auction_board', x: spot.x, y: spot.y };
    const act = (pl: typeof p, m: Record<string, unknown>) => handleAction(w, pl, { t: 'act', a: 'auction', ...where, ...m } as never);
    for (const x of [p, q, r]) {
      x.x = spot.x + 400;
      x.y = spot.y;
    }
    p.inv[0] = { id: 'wood', n: 30 };
    // too far away: nothing happens
    act(p, { op: 'post', slot: 0, n: 30, start: 100, buyout: 0, hours: 6 });
    expect(w.auction.list.length).toBe(0);
    for (const x of [p, q, r]) x.x = spot.x + 20;
    act(p, { op: 'post', slot: 0, n: 30, start: 100, buyout: 1000, hours: 6 });
    expect(w.auction.list.length).toBe(1);
    expect(count(p.inv, 'wood')).toBe(0);
    // the board shows the sale to the others when opened
    const seen: { pl: unknown; ev: { k: string; text?: string; data?: { auction?: { rows: { item: string; mine: boolean }[] } } } }[] = [];
    const e0 = w.emitTo.bind(w);
    w.emitTo = (pl, ev) => { seen.push({ pl, ev: ev as never }); e0(pl, ev); };
    handleAction(w, q, { t: 'act', a: 'open', kind: 'shop', ...where } as never);
    const ui = seen.find((e) => e.pl === q && e.ev.k === 'ui')!.ev;
    expect(ui.data!.auction!.rows).toMatchObject([{ item: 'wood', mine: false }]);
    const id = w.auction.list[0].id;
    q.mk = r.mk = 2000;
    act(q, { op: 'bid', id, mk: 120 });
    expect(q.mk).toBe(1880);
    // outbid while online: the coins come straight back, with a word about it
    act(r, { op: 'bid', id, mk: 200 });
    expect(q.mk).toBe(2000);
    expect(seen.some((e) => e.pl === q && e.ev.text?.includes('돌려받았습니다'))).toBe(true);
    // outbid while away: the coins wait in the board
    w.players.delete(r.id);
    act(q, { op: 'bid', id, mk: 300 });
    expect(w.auction.box[r.pid]).toEqual({ mk: 200, items: [] });
    // saved and loaded: the sale and the box are still there
    const w2 = createWorld({ ...DEFAULT_CONFIG });
    w2.load(JSON.parse(JSON.stringify(w.serialize())));
    expect(w2.auction.list[0]).toMatchObject({ item: 'wood', n: 30, bid: 300, bidder: q.pid });
    expect(w2.auction.box[r.pid].mk).toBe(200);
    expect(w2.auction.next).toBe(w.auction.next);
  });
});

describe('fish displays', () => {
  it('a tank or mount holds one caught fish with its catcher\'s record, follows new records, and gives the fish back', async () => {
    const { w, p } = setup();
    const { handleAction, fishRecords } = await import('../src/shared/sim/actions');
    const act = (who: typeof p, m: Record<string, unknown>) => handleAction(w, who, { t: 'act', ...m } as never);
    // a tent on open ground; the tank and the mount go inside it
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = n.x + 140, y = n.y;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 260) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32) && !w.blocked(x, y, 44, p) && w.tileAt(x, y) === 3 && Math.abs(standHeight(w.map, x, y) - standHeight(w.map, x, y + 60)) < 0.3) { spot = { x, y }; break; }
    }
    p.x = spot.x; p.y = spot.y + 60;
    w.give(p, 'tent', 1); w.give(p, 'fish_tank', 1); w.give(p, 'fish_mount', 1);
    const slot = (id: string) => p.inv.findIndex((s) => s?.id === id);
    act(p, { a: 'place', slot: slot('tent'), x: spot.x, y: spot.y, rot: 0 });
    const tent = [...w.structs.values()].find((s) => s.kind === 'tent')!;
    act(p, { a: 'enter', id: tent.id });
    const R = roomRect(tent);
    p.x = R.x + R.w / 2; p.y = R.y + R.h / 2;
    act(p, { a: 'place', slot: slot('fish_tank'), x: R.x + 50, y: R.y + 40, rot: 0 });
    act(p, { a: 'place', slot: slot('fish_mount'), x: R.x + R.w - 50, y: R.y + 40, rot: 0 });
    const tank = [...w.structs.values()].find((s) => s.kind === 'fish_tank')!;
    const mount = [...w.structs.values()].find((s) => s.kind === 'fish_mount')!;
    expect(tank?.room).toBe(tent.id);
    expect(mount?.room).toBe(tent.id);
    // only fish go in
    w.give(p, 'wood', 1);
    act(p, { a: 'show', id: tank.id, op: 'put', slot: slot('wood') });
    expect(tank.show).toBeUndefined();
    expect(count(p.inv, 'wood')).toBe(1);
    // a perch, with my record for perch on it
    w.give(p, 'perch', 2);
    p.fishBest.perch = { cm: 31, g: 420 };
    act(p, { a: 'show', id: tank.id, op: 'put', slot: slot('perch') });
    expect(tank.show).toEqual({ fish: 'perch', pid: p.pid, cm: 31, g: 420 });
    expect(count(p.inv, 'perch')).toBe(1);
    // one fish at a time
    act(p, { a: 'show', id: tank.id, op: 'put', slot: slot('perch') });
    expect(count(p.inv, 'perch')).toBe(1);
    // a bigger perch later: the tank shows the new record
    fishRecords(w, p, 'perch', { cm: 40, g: 900 });
    expect(tank.show).toMatchObject({ fish: 'perch', cm: 40, g: 900 });
    // someone else can't take it out
    const q = w.addPlayer({ name: '손님', skin: 'player_orange', pid: 'test-2' });
    q.x = p.x; q.y = p.y; q.inside = p.inside;
    act(q, { a: 'show', id: tank.id, op: 'take' });
    expect(tank.show?.fish).toBe('perch');
    expect(count(q.inv, 'perch')).toBe(0);
    // taking it out gives the fish back
    act(p, { a: 'show', id: tank.id, op: 'take' });
    expect(tank.show).toBeUndefined();
    expect(count(p.inv, 'perch')).toBe(2);
    // a fish I have no record for shows just its name; picking the tank up brings the fish along
    w.give(p, 'oarfish', 1);
    act(p, { a: 'show', id: tank.id, op: 'put', slot: slot('oarfish') });
    expect(tank.show).toEqual({ fish: 'oarfish', pid: p.pid });
    act(p, { a: 'pickup', id: tank.id });
    expect(w.structs.has(tank.id)).toBe(false);
    expect(count(p.inv, 'oarfish')).toBe(1);
    expect(count(p.inv, 'fish_tank')).toBe(1);
    // a mount broken to pieces drops its fish
    act(p, { a: 'show', id: mount.id, op: 'put', slot: slot('perch') });
    expect(mount.show?.fish).toBe('perch');
    combat.damageStruct(w, mount, 99999, null);
    expect(w.structs.has(mount.id)).toBe(false);
    expect([...w.drops.values()].some((d) => d.stack?.id === 'perch')).toBe(true);
    // both are made at the workbench
    const { RECIPES } = await import('../src/shared/data/recipes');
    for (const id of ['fish_tank', 'fish_mount']) expect(RECIPES.some((r) => r.out === id && r.station === 'workbench'), id).toBe(true);
  });
});

describe('fishing spots', () => {
  it('every catch takes one fish from the spot', async () => {
    const { handleAction } = await import('../src/shared/sim/actions');
    const { FISH_FIGHT } = await import('../src/shared/sim/fishing');
    const { FISH_SPOT_MAX } = await import('../src/shared/constants');
    const { w, p } = setup();
    w.creatures.clear();
    const spot = w.map.fishSpots.find((f) => f.table === 'lake')!;
    const land = (who: typeof p) => {
      who.equip.hand = { id: 'rod', n: 1 };
      who.x = spot.x + 40;
      who.y = spot.y;
      who.fishing = { spot: spot.id, phase: 'bite', t: w.time + 5, progress: 0, fish: 'perch', decay: 10, fight: FISH_FIGHT.common };
      for (let k = 0; k < 20 && who.fishing; k++) handleAction(w, who, { t: 'act', a: 'reel' } as never);
      expect(who.fishing).toBeNull();
    };
    land(p);
    expect(w.fishLeft.get(spot.id)).toBe(FISH_SPOT_MAX - 1);
    land(p);
    expect(w.fishLeft.get(spot.id)).toBe(FISH_SPOT_MAX - 2);
    expect(count(p.inv, 'perch')).toBe(2);
  });
});

describe('tent rooms are their own space', () => {
  // a tent away from town with a stool and a chest inside its room, and a stool in the yard
  // at the very same spot (a room shares its ground with the yard outside)
  function tentYard() {
    const { w, p } = setup();
    let hx = 0, hy = 0;
    for (let i = 0; i < 4000 && !hx; i++) {
      const x = 2000 + (i % 60) * 160, y = 2000 + Math.floor(i / 60) * 160;
      if (x > w.map.w * 32 - 400 || y > w.map.h * 32 - 400) continue;
      if (w.townAt(x, y) || w.blocked(x + 80, y + 60, 12, null) || w.blocked(x + 8, y + 60, 12, null)) continue;
      if (w.inWater(x, y) || w.inWater(x + 80, y + 60) || w.inWater(x + 8, y + 60)) continue;
      if (Math.abs(groundAt(w.map, x + 80, y + 60) - groundAt(w.map, x + 8, y + 60)) > 0.2) continue;
      hx = x; hy = y;
    }
    expect(hx).toBeGreaterThan(0);
    const h = { id: w.newId(), kind: 'tent', x: hx, y: hy, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'tent', floors: 1, color: '#2f6fb5' } as Struct['house'] } as Struct;
    w.addStruct(h);
    const thing = (kind: string, room: number | undefined, hp: number, extra: Partial<Struct> = {}) => {
      const s = { id: w.newId(), kind, x: hx + 80, y: hy + 60, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp, maxHp: hp, ...(room ? { room } : {}), ...extra } as Struct;
      w.addStruct(s);
      return s;
    };
    const inStool = thing('stool', h.id, 5000);
    const outStool = thing('stool', undefined, 5000);
    const chest = thing('container', h.id, 1, { inv: [{ id: 'wood', n: 5 }] } as Partial<Struct>);
    return { w, p, h, inStool, outStool, chest };
  }
  function bomb(w: ReturnType<typeof setup>['w'], p: ReturnType<typeof setup>['p'], x: number, y: number) {
    p.x = x; p.y = y; p.energy = 100; p.dead = false;
    w.give(p, 'grenade', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'grenade') });
    w.handle(p.id, { t: 'act', a: 'throw', ax: 1, ay: 0, f: 0 });
    expect([...w.projs.values()].some((b) => b.kind === 'throw')).toBe(true);
    for (let k = 0; k < 20 * 3 && [...w.projs.values()].some((b) => b.kind === 'throw'); k++) w.step(TICK_DT);
    expect([...w.projs.values()].some((b) => b.kind === 'throw')).toBe(false);
  }

  it('a bomb in the room breaks only what is in the room; its fire is not shown outside', () => {
    const { w, p, h, inStool, outStool, chest } = tentYard();
    p.inside = h.id;
    p.events.length = 0;
    bomb(w, p, h.x + 8, h.y + 60);
    expect(inStool.hp).toBeLessThan(5000);
    expect(outStool.hp).toBe(5000);
    expect(w.structs.has(outStool.id)).toBe(true);
    // the chest broke and spilled on the room's floor, not in the yard
    expect(w.structs.has(chest.id)).toBe(false);
    const wood = [...w.drops.values()].find((d) => d.stack?.id === 'wood')!;
    expect(wood.room).toBe(h.id);
    const boom = p.events.find((e) => e.k === 'fx' && e.fx === 'boom') as { room?: number } | undefined;
    expect(boom?.room).toBe(h.id);
  });

  it('a bomb in the yard does not reach into the room', () => {
    const { w, p, h, inStool, outStool } = tentYard();
    p.inside = 0;
    bomb(w, p, h.x + 8, h.y + 60);
    expect(outStool.hp).toBeLessThan(5000);
    expect(inStool.hp).toBe(5000);
  });

  it('dying in the room leaves the bag on the room floor', () => {
    const { w, p, h } = tentYard();
    p.inside = h.id;
    p.x = h.x; p.y = h.y + 30;
    w.give(p, 'wood', 3);
    w.killPlayer(p, 'kill', null);
    const bag = [...w.drops.values()].find((d) => d.bag?.some((s) => s?.id === 'wood'))!;
    expect(bag.room).toBe(h.id);
  });
});

describe('house: real second floor, materials bit by bit, rooms kept apart', () => {
  function home(floors: 1 | 2) {
    const { w, p } = setup();
    const h = { id: w.newId(), kind: 'tent', x: p.x + 600, y: p.y + 600, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', floors, color: '#2f6fb5', power: 'none', wood: 60, transmitter: false, solar: false, windmill: false, generator: false, darkFloor: false } as Struct['house'] } as Struct;
    w.addStruct(h);
    return { w, p, h };
  }

  it('the stairs are walked up to a room of its own and back down', () => {
    const { w, p, h } = home(2);
    const st = stairsRect(h)!;
    expect(st).toBeTruthy();
    p.inside = h.id;
    p.x = st.footX - 4; p.y = st.footY;
    expect(w.blocked(p.x, p.y, p.radius, p)).toBe(false);
    // the handrail: not onto the steps from their side
    expect(w.blocked(st.x1 + 6, (st.y0 + st.y1) / 2, 10, p)).toBe(true);
    const walk = (mx: number, my: number, done: () => boolean) => {
      p.input.mx = mx; p.input.my = my;
      for (let i = 0; i < 600 && !done(); i++) w.step();
      p.input.mx = p.input.my = 0;
    };
    // half way up the steps: still downstairs, high above the floor
    walk(0, -1, () => p.y < (st.land + st.y1) / 2);
    expect(p.inside).toBe(h.id);
    expect(stairsHeight(h, p.x, p.y)).toBeGreaterThan(1);
    // off the top step onto the landing: upstairs
    walk(0, -1, () => p.inside !== h.id);
    expect(p.inside).toBe(-h.id);
    expect(p.y).toBeLessThan(st.land);
    // from the landing onto the upstairs floor
    walk(1, 0, () => p.x > st.x1 + 20);
    expect(p.inside).toBe(-h.id);
    expect(p.x).toBeGreaterThan(st.x1 + 20);
    // the stairwell is railed round: not into it from the side or the front
    expect(w.blocked(st.x1 + 6, (st.land + st.y1) / 2 + 10, 10, p)).toBe(true);
    expect(w.blocked(st.footX, st.y1 + 6, 10, p)).toBe(true);
    // back onto the landing and down the stairwell
    walk(-1, 0, () => p.x < st.footX);
    walk(0, 1, () => p.inside !== -h.id);
    expect(p.inside).toBe(h.id);
    expect(w.blocked(p.x, p.y, p.radius, p)).toBe(false);
    walk(0, 1, () => p.y > st.y1 + 14);
    expect(p.inside).toBe(h.id);
    expect(stairsHeight(h, p.x, p.y)).toBe(0);
    // a one-floor house has no stairs and no upstairs
    h.house!.floors = 1;
    expect(stairsRect(h)).toBeNull();
  });

  it('furniture can sit flush against the walls; upstairs things stay upstairs; the stairs stay clear', () => {
    const { w, p, h } = home(2);
    const st = stairsRect(h)!;
    const R = roomRect(h);
    const f = footprint({ kind: 'stool', x: 0, y: 0, rot: 0 });
    const fx = R.x + R.w - ROOM_WALL - f.x1;
    const fy = R.y + ROOM_WALL - f.y0;
    p.inside = h.id;
    p.x = fx - 40; p.y = fy + 40;
    let c = placeCtx(w, p);
    expect(placeProblem(c, 'stool', fx, fy, 0)).toBeNull();
    expect(placeProblem(c, 'stool', fx + 3, fy, 0)).not.toBeNull();
    // downstairs: not on the stairs, nor right at their foot
    p.x = st.footX + 40; p.y = st.footY;
    c = placeCtx(w, p);
    expect(placeProblem(c, 'stool', (st.x0 + st.x1) / 2, (st.y0 + st.y1) / 2, 0)).not.toBeNull();
    expect(placeProblem(c, 'stool', st.footX, st.footY, 0)).not.toBeNull();
    // upstairs: not over the stairwell, and a stool placed there belongs upstairs
    p.inside = -h.id;
    p.x = st.topX; p.y = st.topY;
    c = placeCtx(w, p);
    expect(placeProblem(c, 'stool', (st.x0 + st.x1) / 2, (st.y0 + st.y1) / 2, 0)).not.toBeNull();
    w.give(p, 'stool', 1);
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'stool'), x: st.topX + 50, y: st.topY + 30, rot: 0 });
    const stool = [...w.structs.values()].find((s) => s.kind === 'stool');
    expect(stool?.room).toBe(-h.id);
  });

  it('upgrade materials go in bit by bit, and it is built the moment the last are in', () => {
    const { w, p, h } = home(1);
    p.x = h.x; p.y = h.y + 100;
    w.give(p, 'plank', 30);
    w.give(p, 'bulb', 10);
    w.handle(p.id, { t: 'act', a: 'house', id: h.id, op: 'upgrade', what: 'floor2' });
    expect(h.house!.floors).toBe(1);
    expect(h.house!.paid?.floor2).toEqual({ plank: 30, bulb: 10 });
    expect(count(p.inv, 'plank')).toBe(0);
    expect(count(p.inv, 'bulb')).toBe(0);
    w.give(p, 'plank', 50);
    w.handle(p.id, { t: 'act', a: 'house', id: h.id, op: 'upgrade', what: 'floor2' });
    expect(h.house!.floors).toBe(2);
    expect(count(p.inv, 'plank')).toBe(10); // only what was still needed went in
    expect(h.house!.paid).toBeUndefined();
    // one material at a time (its own 넣기 button)
    w.give(p, 'wood', 90); w.give(p, 'metal_sheet', 5);
    w.handle(p.id, { t: 'act', a: 'house', id: h.id, op: 'upgrade', what: 'dark', item: 'metal_sheet' });
    expect(h.house!.paid?.dark).toEqual({ metal_sheet: 5 });
    expect(count(p.inv, 'wood')).toBe(90);
  });

  it('one floor is 4 x 3 tiles outside, two are 5 x 3 (as deep as the model); the second floor needs the sides of the house clear', () => {
    const { w, p } = setup();
    const h = { id: w.newId(), kind: 'tent', x: 0, y: 0, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', floors: 1, color: '#2f6fb5', power: 'none', wood: 60, transmitter: false, solar: false, windmill: false, generator: false, darkFloor: false } as Struct['house'] } as Struct;
    // a spot with clear, level ground beside it
    const clear = (x: number, y: number) => {
      h.x = x; h.y = y;
      return !w.inWater(x, y) && !isSolidTile(w.tileAt(x, y)) && !w.townAt(x, y) && !w.blocked(x, y + 100, 12, p) && growProblem(w.map, w.structs.values(), (id) => w.nodeAlive(id), h) === null;
    };
    let ok = false;
    for (let k = 0; k < 900 && !ok; k++) ok = clear(p.x + 300 + (k % 30) * 96, p.y + 300 + Math.floor(k / 30) * 96);
    expect(ok).toBe(true);
    w.addStruct(h);
    expect(structShape(h)).toMatchObject({ w: 128, h: 96 });
    h.house!.floors = 2;
    expect(structShape(h)).toMatchObject({ w: 160, h: 96 });
    expect(structShape({ ...h, rot: 1 })).toMatchObject({ w: 96, h: 160 });
    expect(w.blocked(h.x + 72, h.y, 4, null)).toBe(true);
    h.house!.floors = 1;
    expect(w.blocked(h.x + 72, h.y, 4, null)).toBe(false);
    p.x = h.x; p.y = h.y + 100;
    const said: string[] = [];
    const n0 = w.notice.bind(w);
    w.notice = (pp, t, k) => { said.push(t); n0(pp, t, k); };
    const up = () => w.handle(p.id, { t: 'act', a: 'house', id: h.id, op: 'upgrade', what: 'floor2' });
    w.give(p, 'plank', 70);
    w.give(p, 'bulb', 10);
    // a fence in the strip the house grows into: refused, nothing taken
    const fence = { id: w.newId(), kind: 'fence', x: h.x + 72, y: h.y, rot: 1, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct;
    w.addStruct(fence);
    up();
    expect(h.house!.floors).toBe(1);
    expect(said.at(-1)).toContain('치워야');
    expect(count(p.inv, 'plank')).toBe(70);
    expect(h.house!.paid).toBeUndefined();
    w.removeStruct(fence.id);
    // someone standing there: refused too, nothing taken
    const other = w.addPlayer({ name: '친구', skin: 'player_blue', pid: 'test-grow' });
    other.x = h.x - 72; other.y = h.y;
    up();
    expect(h.house!.floors).toBe(1);
    expect(said.at(-1)).toContain('사람이 서 있어서');
    expect(count(p.inv, 'bulb')).toBe(10);
    // clear: it goes up
    other.x = h.x - 200;
    up();
    expect(h.house!.floors).toBe(2);
    expect(count(p.inv, 'plank')).toBe(0);
    expect(w.blocked(h.x + 72, h.y, 4, null)).toBe(true);
  });

  it('a door or gate is not shut on someone standing in it', () => {
    const { w, p } = setup();
    for (const kind of ['gate', 'lock_door']) {
      const s = { id: w.newId(), kind, x: p.x + 40, y: p.y, rot: 1, owner: p.pid, ownerName: p.name, team: '', hp: 500, maxHp: 500, open: true } as Struct;
      w.addStruct(s);
      const other = w.addPlayer({ name: '친구', skin: 'player_blue', pid: 'test-2-' + kind });
      other.x = s.x; other.y = s.y;
      w.handle(p.id, { t: 'act', a: 'gate', id: s.id });
      expect(s.open).toBe(true);
      other.x = s.x + 60;
      w.handle(p.id, { t: 'act', a: 'gate', id: s.id });
      expect(s.open).toBe(false);
      w.removePlayer(other.id);
    }
  });

  it('what spills out of a full bag in a room stays in that room', () => {
    const { w, p, h } = home(1);
    p.inside = h.id;
    p.x = h.x; p.y = h.y;
    for (let i = 0; i < p.inv.length; i++) p.inv[i] = { id: 'hatchet', n: 1 };
    w.give(p, 'wood', 5);
    const d = [...w.drops.values()].find((x) => x.stack?.id === 'wood');
    expect(d?.room).toBe(h.id);
  });
});

describe('shooting things', () => {
  it("a player's bullets wear things down; their own come back as an item at 0", () => {
    const { w, p } = setup();
    const m = w.map;
    // a flat, open strip of grass outside town
    let spot: { x: number; y: number } | null = null;
    for (let y = 10; y < m.h - 10 && !spot; y += 3) for (let x = 10; x < m.w - 10 && !spot; x += 3) {
      const cx = x * 32 + 16, cy = y * 32 + 16;
      if (w.townAt(cx, cy)) continue;
      let ok = true;
      for (let k = -1; k <= 6 && ok; k++) {
        const i = y * m.w + x + k;
        ok = m.tiles[i] === 3 && m.elev[i] === m.elev[y * m.w + x] && !m.ramp[i] && !w.blocked(cx + k * 32, cy, 12, null);
      }
      if (ok) spot = { x: cx, y: cy };
    }
    expect(spot).not.toBeNull();
    p.x = spot!.x; p.y = spot!.y;
    const wall = { id: w.newId(), kind: 'stone_wall', x: p.x + 90, y: p.y, rot: 1, owner: p.pid, ownerName: p.name, team: '', hp: 800, maxHp: 800 } as Struct;
    w.addStruct(wall);
    const shoot = (fromCreature = false) => {
      const id = w.newId();
      w.projs.set(id, {
        id, kind: 'bullet', x: p.x + 14, y: p.y, sx: p.x, sy: p.y, vx: 900, vy: 0, owner: fromCreature ? -5 : p.id, ownerPid: fromCreature ? '' : p.pid,
        dmg: 10, range: 400, falloff: 0, radius: 0, structDmg: fromCreature ? 0 : 0.3, pierce: false, fromCreature, item: fromCreature ? 'enemy' : 'smg',
        z: standHeight(m, p.x, p.y),
      });
      for (let k = 0; k < 10; k++) w.step(TICK_DT);
      expect(w.projs.has(id)).toBe(false);
    };
    // my own wall: 10 × 0.3 = 3 per bullet
    w.drainEvents(p);
    shoot();
    expect(wall.hp).toBe(797);
    // the bullet hole is marked as on the wall, so the screen takes it away with the wall
    expect(w.drainEvents(p).some((e) => e.k === 'fx' && e.fx === 'spark' && e.hole && e.sid === wall.id)).toBe(true);
    // an enemy soldier's bullets don't break walls
    shoot(true);
    expect(wall.hp).toBe(797);
    // at 0 my wall comes back as an item
    wall.hp = 2;
    shoot();
    expect(w.structs.has(wall.id)).toBe(false);
    expect([...w.drops.values()].some((d) => d.stack?.id === 'stone_wall')).toBe(true);
    // someone else's fence (PvP on) wears down too
    const fence = { id: w.newId(), kind: 'fence', x: p.x + 90, y: p.y, rot: 1, owner: 'other-1', ownerName: '남', team: '', hp: 500, maxHp: 500 } as Struct;
    w.addStruct(fence);
    shoot();
    expect(fence.hp).toBeCloseTo(497, 5);
    // broken, someone else's fence is just gone: no fence item on the ground
    fence.hp = 1;
    shoot();
    expect(w.structs.has(fence.id)).toBe(false);
    expect([...w.drops.values()].some((d) => d.stack?.id === 'fence')).toBe(false);
    // someone else's box drops as an item, with what was in it
    const chest = { id: w.newId(), kind: 'container', x: p.x + 90, y: p.y, rot: 0, owner: 'other-1', ownerName: '남', team: '', hp: 1, maxHp: 100, inv: [{ id: 'wood', n: 5 }] } as Struct;
    w.addStruct(chest);
    shoot();
    expect(w.structs.has(chest.id)).toBe(false);
    expect([...w.drops.values()].some((d) => d.stack?.id === 'container')).toBe(true);
    expect([...w.drops.values()].some((d) => d.stack?.id === 'wood')).toBe(true);
    // a shooting plate never breaks
    const plate = { ...fence, id: w.newId(), kind: 'shooting_plate', owner: p.pid, hp: 99999, maxHp: 99999 } as Struct;
    w.addStruct(plate);
    shoot();
    expect(plate.hp).toBe(99999);
  });
});

describe('shooting and hitting at the right height in a room', () => {
  it('from up the stairs, bullets and blows pass over the floor below; from the floor they hit', () => {
    const { w, p } = setup();
    const h = { id: w.newId(), kind: 'tent', x: p.x + 600, y: p.y + 600, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', floors: 2, color: '#2f6fb5', power: 'none', wood: 60, transmitter: false, solar: false, windmill: false, generator: false, darkFloor: false } as Struct['house'] } as Struct;
    w.addStruct(h);
    const st = stairsRect(h)!;
    const midY = (st.land + st.y1) / 2;
    // someone else's box on the floor beside the stairs, and someone standing behind it
    const box = { id: w.newId(), kind: 'container', x: st.x1 + 70, y: midY, rot: 0, owner: 'other-1', ownerName: '남', team: '', hp: 100, maxHp: 100, room: h.id } as Struct;
    w.addStruct(box);
    const q = w.addPlayer({ name: '남', skin: 'player_pink', pid: 'other-1' });
    q.inside = h.id;
    q.x = st.x1 + 140; q.y = midY;
    p.inside = h.id;
    p.ammo = 50;
    p.input.ax = 1; p.input.ay = 0;
    const fire = () => {
      combat.fireGun(w, p, ITEMS.smg.weapon!, 'smg');
      for (let k = 0; k < 12; k++) w.step(TICK_DT);
    };
    // half way up the stairs: the bullet flies level, high over the box and the head behind it
    p.x = st.footX; p.y = midY;
    expect(stairsHeight(h, p.x, p.y)).toBeGreaterThan(1);
    const hp0 = q.energy;
    fire();
    expect(box.hp).toBe(100);
    // (energy drains a little all the time: no hit is far less than one bullet)
    expect(hp0 - q.energy).toBeLessThan(1);
    // a hatchet swung from there doesn't reach down to the box either
    p.equip.hand = { id: 'hatchet', n: 1 };
    p.x = st.x1 - 6;
    box.x = st.x1 + 26;
    p.lastAttack = -99;
    combat.playerAttack(w, p);
    expect(box.hp).toBe(100);
    // down on the floor beside the stairs: the blow and the bullets hit
    p.x = st.x1 + 8;
    box.x = st.x1 + 40;
    expect(stairsHeight(h, p.x, p.y)).toBe(0);
    p.lastAttack = -99;
    combat.playerAttack(w, p);
    expect(box.hp).toBeLessThan(100);
    const hp1 = box.hp;
    p.equip.hand = null;
    box.x = st.x1 + 70;
    fire();
    expect(box.hp).toBeLessThan(hp1);
    w.removeStruct(box.id);
    fire();
    expect(hp0 - q.energy).toBeGreaterThan(3);
  });

  it('a blow from inside a room never reaches out into the yard', () => {
    const { w, p } = setup();
    const q = w.addPlayer({ name: '남', skin: 'player_pink', pid: 'other-1' });
    q.x = p.x + 20; q.y = p.y;
    q.inside = 0;
    p.inside = 999;
    p.input.ax = 1; p.input.ay = 0;
    const hp0 = q.energy;
    p.lastAttack = -99;
    combat.playerAttack(w, p);
    expect(hp0 - q.energy).toBeLessThan(0.5);
  });
});

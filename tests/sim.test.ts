import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { createWorld } from '../src/shared/sim';
import { TICK_DT } from '../src/shared/constants';
import { ITEMS } from '../src/shared/data/items';
import { matchCooking } from '../src/shared/data/recipes';

function setup(bots = 0) {
  const w = createWorld({ ...DEFAULT_CONFIG, Bots: bots }, undefined, { bots });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
  return { w, p };
}

describe('world', () => {
  it('runs with bots for a simulated minute without errors', () => {
    const { w } = setup(6);
    const t0 = Date.now();
    for (let i = 0; i < 20 * 60; i++) w.step(TICK_DT);
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(15000);
    expect(w.players.size).toBe(7);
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
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 260) && !w.blocked(x, y, 44, p) && w.tileAt(x, y) === 3) { spot = { x, y }; break; }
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
    w.handle(p.id, { t: 'act', a: 'place', slot: p.inv.findIndex((s) => s?.id === 'workbench'), x: spot.x + 40, y: spot.y + 30, rot: 0 });
    expect([...w.structs.values()].some((s) => s.kind === 'workbench')).toBe(true);
    w.handle(p.id, { t: 'act', a: 'house', id: tent.id, op: 'deposit', n: 100 });
    expect(tent.house!.stage).toBe('house');
    w.handle(p.id, { t: 'act', a: 'house', id: tent.id, op: 'pin', pin: '12345' });
    expect(tent.house!.pin).toBe('12345');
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
    w.handle(q.id, { t: 'act', a: 'respawn', choice: 'dock:hq' });
    expect(q.dead).toBe(false);
  });

  it('chops a tree with a hatchet and fells it', () => {
    const { w, p } = setup();
    const tree = w.map.nodes.find((n) => n.kind === 'oak')!;
    p.x = tree.x - 30; p.y = tree.y;
    w.give(p, 'hatchet', 1);
    w.handle(p.id, { t: 'act', a: 'equip', slot: p.inv.findIndex((s) => s?.id === 'hatchet') });
    p.input.ax = 1; p.input.ay = 0; p.input.fire = true;
    for (let k = 0; k < 20 * 6; k++) w.step(TICK_DT);
    expect(p.inv.find((s) => s?.id === 'wood')?.n ?? 0).toBeGreaterThan(3);
    expect(w.nodeAlive(tree.id)).toBe(false);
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
    const w2 = createWorld({ ...DEFAULT_CONFIG, Bots: 0 }, save, { bots: 0 });
    const p2 = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
    expect(p2.mk).toBe(777);
  });
});

describe('terraces, ramps and falling', () => {
  const w = createWorld({ ...DEFAULT_CONFIG, Bots: 0 }, undefined, { bots: 0 });
  const m = w.map;
  const T = 32;

  it('ramps are long (up to three tiles) and keep the full step height', () => {
    let long = 0;
    for (let i = 0; i < m.w * m.h; i++) if (m.ramp[i] && ((m.ramp[i] >> 5) & 3) === 3) long++;
    expect(long).toBeGreaterThan(50);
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
  const w = createWorld({ ...DEFAULT_CONFIG, Bots: 0 }, undefined, { bots: 0 });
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

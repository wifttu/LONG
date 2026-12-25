import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { TICK_DT } from '../src/shared/constants';
import { createWorld } from '../src/shared/sim';
import { greenhouseGrow, growTimeFor, growth } from '../src/shared/sim/farm';
import { count } from '../src/shared/sim/inventory';
import { POWER_MAKE, POWER_USE, powerPlan } from '../src/shared/sim/power';
import type { HouseData, Struct } from '../src/shared/sim/types';
import { GH_PLOTS, plotBox, plotSpot } from '../src/shared/sim/walkin';
import { isWaterTile } from '../src/shared/world/mapgen';
import { SAUNA_MAX_WARMTH, SAUNA_SECONDS, doorOutside, powerBox, roomRect } from '../src/shared/sim/world';
import { setup } from './yard';

/** a house with a windmill: 50 power, day and night */
const WIND: Partial<HouseData> = { transmitter: true, windmill: true, power: 'sustainable' };

describe('the greenhouse is walked into', () => {
  it('plants a seed in a plot, grows it, and grows it again after every harvest', () => {
    const { w, p, put, act, slot, beds, enter, run } = setup(WIND);
    const g = put('greenhouse', 150, 0, beds());
    run(0.1);
    w.give(p, 'seed_carrot', 1);
    // not from outside
    act('plant', { id: g.id, plot: 0, slot: slot('seed_carrot') });
    expect(g.plots![0]).toBeNull();
    enter(g);
    expect(p.inside).toBe(g.id);
    act('plant', { id: g.id, plot: 0, slot: slot('seed_carrot') });
    expect(g.plots![0]?.seed).toBe('carrot');
    expect(count(p.inv, 'seed_carrot')).toBe(0);
    act('harvest', { id: g.id, plot: 0 });
    expect(count(p.inv, 'carrot')).toBe(0); // not ripe yet
    let had = 0;
    for (let round = 0; round < 3; round++) {
      w.time += greenhouseGrow('carrot') + 1;
      act('harvest', { id: g.id, plot: 0 });
      const got = count(p.inv, 'carrot') - had;
      expect(got).toBeGreaterThanOrEqual(2);
      expect(got).toBeLessThanOrEqual(3);
      had += got;
      expect(g.plots![0]?.seed).toBe('carrot'); // no new seed needed
    }
    act('exit');
    expect(p.inside).toBe(0);
  });

  it('sows every free plot and takes every ripe one at once; a pulled plant gives its seed back', () => {
    const { w, p, put, act, slot, beds, enter, run } = setup(WIND);
    const g = put('greenhouse', 150, 0, beds());
    run(0.1);
    w.give(p, 'seed_potato', 5);
    w.give(p, 'seed_carrot', 20);
    enter(g);
    act('beds', { id: g.id, op: 'plantAll', slot: slot('seed_potato') });
    expect(g.plots!.filter((x) => x?.seed === 'potato').length).toBe(5);
    act('beds', { id: g.id, op: 'plantAll', slot: slot('seed_carrot') });
    expect(g.plots!.filter((x) => x?.seed === 'carrot').length).toBe(GH_PLOTS - 5);
    expect(count(p.inv, 'seed_carrot')).toBe(20 - (GH_PLOTS - 5));
    w.time += Math.max(greenhouseGrow('potato'), greenhouseGrow('carrot')) + 1;
    act('beds', { id: g.id, op: 'harvestAll' });
    expect(count(p.inv, 'potato')).toBeGreaterThanOrEqual(10);
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual((GH_PLOTS - 5) * 2);
    expect(g.plots!.every((x) => x)).toBe(true);
    const seeds = count(p.inv, 'seed_potato');
    act('beds', { id: g.id, op: 'pull', plot: 0 });
    expect(g.plots![0]).toBeNull();
    expect(count(p.inv, 'seed_potato')).toBe(seeds + 1);
  });

  it('a seed used from the bag inside goes into the nearest free plot', () => {
    const { w, p, put, act, slot, beds, enter, run } = setup(WIND);
    const g = put('greenhouse', 150, 0, beds());
    run(0.1);
    w.give(p, 'seed_carrot', 1);
    enter(g);
    const c = plotSpot(g, 9);
    p.x = c.x - 40;
    p.y = c.y;
    act('use', { slot: slot('seed_carrot') });
    expect(g.plots!.findIndex((x) => x)).toBe(9);
  });

  it('works only with power: without it nothing is planted, picked or pulled, and the plants wait as far along as they are', () => {
    const { w, p, home, put, act, slot, beds, run, enter, said } = setup(WIND);
    const g = put('greenhouse', 150, 0, beds());
    run(0.1);
    expect(g.powered).toBe(true); // at once, not after a while
    w.give(p, 'seed_carrot', 3);
    enter(g);
    act('plant', { id: g.id, plot: 0, slot: slot('seed_carrot') });
    const grow = greenhouseGrow('carrot');
    expect(grow).toBeCloseTo(growTimeFor('carrot') / 2, 3); // twice as fast as out in the open
    expect(g.plots![0]!.grow).toBeCloseTo(grow, 3);
    w.time += grow / 2;
    act('house', { id: home.id, op: 'switch', sid: g.id, on: false, self: true });
    expect(g.powered).toBeFalsy();
    expect(growth(g.plots![0]!, w.time).k).toBeCloseTo(0.5, 2);
    w.time += grow * 10;
    run(3);
    expect(growth(g.plots![0]!, w.time).k).toBeCloseTo(0.5, 2); // it stood still
    said();
    act('plant', { id: g.id, plot: 1, slot: slot('seed_carrot') });
    act('beds', { id: g.id, op: 'plantAll', slot: slot('seed_carrot') });
    act('beds', { id: g.id, op: 'harvestAll' });
    act('beds', { id: g.id, op: 'pull', plot: 0 });
    act('use', { slot: slot('seed_carrot') });
    const told = said();
    expect(told.length).toBe(5);
    expect(told.every((t) => t.includes('전원이 꺼져'))).toBe(true);
    expect(g.plots!.filter((x) => x).length).toBe(1);
    expect(count(p.inv, 'seed_carrot')).toBe(2);
    // the power is back: it goes on from there
    act('house', { id: home.id, op: 'switch', sid: g.id, on: true, self: true });
    expect(growth(g.plots![0]!, w.time).left).toBeCloseTo(grow / 2, 0);
    w.time += grow / 2 + 1;
    act('harvest', { id: g.id, plot: 0 });
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual(2);
  });

  it('a solar panel alone is not enough for it; what was ripe when the power went stays ripe', () => {
    const { w, p, home, put, act, beds, run, enter, said, clock } = setup({ transmitter: true, windmill: true, solar: true, power: 'sustainable' });
    clock(0.45);
    const g = put('greenhouse', 150, 0, beds());
    run(0.1);
    g.plots![0] = { seed: 'carrot', plantedAt: w.time - 1000, grow: greenhouseGrow('carrot') };
    home.house!.windmill = false; // 25 left, and it needs 30
    run(3);
    expect(g.powered).toBeFalsy();
    expect(growth(g.plots![0]!, w.time).k).toBe(1);
    enter(g);
    said();
    act('harvest', { id: g.id, plot: 0 });
    expect(said().some((t) => t.includes('전력 30이 들어와야'))).toBe(true);
    expect(count(p.inv, 'carrot')).toBe(0);
    put('solar_panel', -120, 60); // 15 more by day
    run(0.1);
    expect(g.powered).toBe(true);
    act('harvest', { id: g.id, plot: 0 });
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual(2);
  });

  it('picked up without power it still gives everything back', () => {
    const { w, p, put, act, run, beds } = setup();
    const g = put('greenhouse', 150, 0, beds());
    g.plots![0] = { seed: 'carrot', plantedAt: w.time - 1000, grow: greenhouseGrow('carrot') };
    g.plots![1] = { seed: 'potato', plantedAt: w.time - 10, grow: greenhouseGrow('potato') };
    run(0.1);
    expect(g.powered).toBeFalsy();
    p.x = g.x;
    p.y = g.y + 60;
    act('pickup', { id: g.id });
    expect(w.structs.has(g.id)).toBe(false);
    expect([count(p.inv, 'greenhouse'), count(p.inv, 'seed_carrot'), count(p.inv, 'seed_potato'), count(p.inv, 'potato')]).toEqual([1, 1, 1, 0]);
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual(2);
  });

  it('plants that sell for more take longer', () => {
    expect(greenhouseGrow('black_lotus')).toBeGreaterThan(greenhouseGrow('carrot') * 2);
  });

  it('a greenhouse saved the old way comes back with the same plant in every plot and what it had grown', () => {
    const { w, p, put } = setup(WIND);
    const g = put('greenhouse', 150, 0, { gh: { seed: 'carrot', stored: 7, next: 0, auto: true } as Struct['gh'] });
    const empty = put('greenhouse', -150, 0, { gh: { seed: '', stored: 0, next: 0, auto: true } as Struct['gh'] });
    const save = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = createWorld({ ...DEFAULT_CONFIG });
    w2.load(save);
    const g2 = w2.structs.get(g.id)!;
    expect(g2.gh).toBeUndefined();
    expect(g2.plots!.length).toBe(GH_PLOTS);
    expect(g2.plots!.every((x) => x?.seed === 'carrot')).toBe(true);
    expect(w2.structs.get(empty.id)!.plots!.every((x) => x === null)).toBe(true);
    const q = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: p.pid });
    const had = count(q.inv, 'carrot');
    q.inside = g2.id;
    w2.step(TICK_DT);
    w2.step(TICK_DT);
    expect(g2.powered).toBe(true);
    w2.handle(q.id, { t: 'act', a: 'beds', id: g2.id, op: 'harvestAll' } as never);
    expect(count(q.inv, 'carrot') - had).toBe(7);
  });

  it('the beds lie inside the room and leave the middle free', () => {
    const { w, put, p, beds, enter } = setup();
    const g = put('greenhouse', 150, 0, beds());
    const R = roomRect(g);
    for (let i = 0; i < GH_PLOTS; i++) {
      const b = plotBox(g, i);
      expect(b.x).toBeGreaterThanOrEqual(R.x);
      expect(b.y).toBeGreaterThanOrEqual(R.y);
      expect(b.x + b.w).toBeLessThanOrEqual(R.x + R.w);
      expect(b.y + b.h).toBeLessThanOrEqual(R.y + R.h);
    }
    enter(g);
    // up the middle to the back row, and no further than its edge
    for (let k = 0; k < 20 * 6; k++) {
      w.handle(p.id, { t: 'in', mx: 0, my: -1, run: false, ax: 0, ay: 0, fire: false });
      w.step(TICK_DT);
    }
    const back = plotBox(g, 2);
    expect(p.y).toBeLessThan(back.y + back.h + 24);
    expect(p.y).toBeGreaterThan(back.y + back.h);
  });
});

describe('the sauna is walked into', () => {
  it('fills the energy fast and builds up the warmth of a hot pack, which lasts after coming out', () => {
    const { p, put, act, run, enter } = setup();
    const s = put('sauna', 150, 0);
    p.energy = 30;
    enter(s);
    expect(p.inside).toBe(s.id);
    run(10);
    const slow = p.energy - 30;
    expect(slow).toBeGreaterThan(20);
    run(SAUNA_SECONDS);
    act('exit');
    expect(p.inside).toBe(0);
    expect(p.buffs.some((b) => b.id === 'cold_resist_90')).toBe(true);
  });

  it('the warmth stops at ten minutes, and power makes both twice as fast', () => {
    const heat = (power: boolean) => {
      const { w, p, put, run, enter } = setup(power ? { transmitter: true, windmill: true, power: 'sustainable' } : {});
      const s = put('sauna', 150, 0);
      run(3);
      expect(!!s.powered).toBe(power);
      p.energy = 10;
      p.buffs = [];
      enter(s);
      run(10);
      const left = () => (p.buffs.find((b) => b.id === 'cold_resist_90')?.until ?? w.time) - w.time;
      const at10 = { energy: p.energy - 10, warm: left() };
      run(SAUNA_SECONDS + 5);
      expect(left()).toBeLessThanOrEqual(SAUNA_MAX_WARMTH + 1.1);
      expect(left()).toBeGreaterThan(SAUNA_MAX_WARMTH - 3);
      return at10;
    };
    const off = heat(false), on = heat(true);
    expect(on.energy / off.energy).toBeGreaterThan(1.8);
    expect(on.warm / off.warm).toBeGreaterThan(1.8);
  });

  it('a hot pack is not spent while the sauna has made one warmer than it would', () => {
    const { p, put, act, slot, said, run, enter, w } = setup();
    const s = put('sauna', 150, 0);
    enter(s);
    run(SAUNA_SECONDS + 3);
    w.give(p, 'hot_pack', 1);
    said();
    act('use', { slot: slot('hot_pack') });
    expect(count(p.inv, 'hot_pack')).toBe(1);
    expect(said().some((t) => t.includes('이미 충분히 따뜻'))).toBe(true);
  });

  it('is picked up from outside only; whoever is in it then stands outside its door', () => {
    const { w, p, put, act, enter } = setup();
    const s = put('sauna', 150, 0);
    const friend = w.addPlayer({ name: '친구', skin: 'player_orange', pid: 'test-2' });
    enter(s);
    friend.inside = s.id;
    friend.x = p.x;
    friend.y = p.y;
    act('pickup', { id: s.id });
    expect(w.structs.has(s.id)).toBe(true); // not while standing in it
    act('exit');
    act('pickup', { id: s.id });
    expect(w.structs.has(s.id)).toBe(false);
    expect(count(p.inv, 'sauna')).toBe(1);
    for (const q of [p, friend]) {
      expect(q.inside).toBe(0);
      expect(w.blocked(q.x, q.y, 9, q)).toBe(false);
    }
  });

  it('strangers cannot go in', () => {
    const { w, put } = setup();
    const s = put('sauna', 150, 0);
    const other = w.addPlayer({ name: '손님', skin: 'player_orange', pid: 'test-3' });
    const d = doorOutside(s);
    other.x = d.x;
    other.y = d.y;
    w.handle(other.id, { t: 'act', a: 'enter', id: s.id } as never);
    expect(other.inside).toBe(0);
  });
});

describe('house power', () => {
  const plan = (w: ReturnType<typeof setup>['w'], h: Struct) => powerPlan(h, w.structs.values(), w.time, w.dayTime() > 0.25 && w.dayTime() < 0.8);

  it('is built bit by bit, and the first thing built is used at once', () => {
    const { w, p, home, act, clock } = setup();
    clock(0.45);
    p.inside = home.id; // at the power box on the wall
    const box = powerBox(home)!;
    p.x = box.x;
    p.y = box.y + 30;
    for (const [id, n] of [['battery', 2], ['bulb', 2], ['metal_parts', 60], ['solar_kit', 4], ['titanium_ingot', 8], ['wood', 50], ['fuel', 4]] as const) w.give(p, id, n);
    const put = (what: string, items: string[]) => items.forEach((item) => act('house', { id: home.id, op: 'upgrade', what, item, self: true }));
    put('solar', ['solar_kit', 'metal_parts', 'bulb']);
    expect(home.house!.solar).toBe(false); // the transmitter comes first
    put('transmitter', ['battery', 'bulb', 'metal_parts']);
    expect(home.house!.transmitter).toBe(true);
    put('solar', ['solar_kit', 'metal_parts', 'bulb']);
    expect(home.house!.solar).toBe(true);
    expect(home.house!.power).toBe('sustainable');
    expect(plan(w, home).supply).toBe(POWER_MAKE.solar);
    // the other kind can be built too, and picked whenever one likes
    put('generator', ['metal_parts', 'titanium_ingot', 'fuel']);
    expect(home.house!.generator).toBe(true);
    expect(home.house!.power).toBe('sustainable');
    act('house', { id: home.id, op: 'fuel', n: 1, self: true });
    act('house', { id: home.id, op: 'power', path: 'fuel', self: true });
    expect(home.house!.power).toBe('fuel');
    expect(plan(w, home).supply).toBe(POWER_MAKE.generator);
    act('house', { id: home.id, op: 'power', path: 'sustainable', self: true });
    expect(plan(w, home).supply).toBe(POWER_MAKE.solar);
  });

  it('the fuel does not burn while the other kind is in use', () => {
    const { w, home, act } = setup({ transmitter: true, windmill: true, generator: true, power: 'fuel' });
    home.house!.fuelUntil = w.time + 3600;
    w.time += 600;
    act('house', { id: home.id, op: 'power', path: 'sustainable', self: true });
    w.time += 5000;
    act('house', { id: home.id, op: 'power', path: 'fuel', self: true });
    expect(home.house!.fuelUntil - w.time).toBeCloseTo(3000, 0);
  });

  it('when there is not enough, the first ones run and the rest wait; switching one off makes room', () => {
    const { w, home, put, act, run, beds } = setup({ transmitter: true, windmill: true, power: 'sustainable' });
    const lamp = put('lamp_post', -120, 60);
    const well = put('elec_well', -120, -60);
    const sauna = put('sauna', 150, 110);
    const gh = put('greenhouse', 150, -60, beds());
    run(3);
    // 50 made: first the greenhouse (30) and the well (10), which do nothing without it; the sauna (20), warm without power too, has to wait; the lamp (5) still fits
    expect([gh, sauna, well, lamp].map((s) => !!s.powered)).toEqual([true, false, true, true]);
    act('house', { id: home.id, op: 'switch', kind: 'greenhouse', on: false, self: true });
    expect([gh, sauna, well, lamp].map((s) => !!s.powered)).toEqual([false, true, true, true]);
    act('house', { id: home.id, op: 'switch', kind: 'greenhouse', on: true, self: true });
    expect([gh, sauna, well, lamp].map((s) => !!s.powered)).toEqual([true, false, true, true]);
    const p = plan(w, home);
    expect(p.demand).toBe(POWER_USE.greenhouse + POWER_USE.sauna + POWER_USE.elec_well + POWER_USE.lamp_post);
    expect(p.used).toBe(45);
  });

  it('solar panels rest at night, the windmill does not; panels in the yard count too', () => {
    const { w, home, put, clock } = setup({ transmitter: true, windmill: true, solar: true, power: 'sustainable' });
    put('solar_panel', -120, 60);
    clock(0.45);
    expect(plan(w, home).supply).toBe(POWER_MAKE.windmill + POWER_MAKE.solar + POWER_MAKE.solar_panel);
    clock(0.95);
    expect(plan(w, home).supply).toBe(POWER_MAKE.windmill);
  });

  it('someone else cannot set it', () => {
    const { w, home, at } = setup({ transmitter: true, windmill: true, generator: true, power: 'sustainable' });
    const other = w.addPlayer({ name: '손님', skin: 'player_orange', pid: 'test-3' });
    other.x = at.x;
    other.y = at.y + 100;
    w.handle(other.id, { t: 'act', a: 'house', id: home.id, op: 'power', path: 'fuel', self: true } as never);
    expect(home.house!.power).toBe('sustainable');
  });
});

describe('the electric well', () => {
  it('fills every empty bottle when it is used, while it has power', () => {
    const { w, p, home, put, act, said, run, slot } = setup(WIND);
    const s = put('elec_well', 0, 130);
    run(0.1);
    w.give(p, 'empty_bottle', 7);
    p.x = s.x + 300;
    p.y = s.y;
    act('fill', { id: s.id });
    expect(count(p.inv, 'water_bottle')).toBe(0); // too far
    p.x = s.x;
    p.y = s.y + 40;
    act('fill', { id: s.id });
    expect([count(p.inv, 'empty_bottle'), count(p.inv, 'water_bottle')]).toEqual([0, 7]);
    said();
    act('fill', { id: s.id });
    expect(said().some((t) => t.includes('빈 병이 없습니다'))).toBe(true);
    // switched off no water comes, neither from the well nor by using a bottle beside it
    act('house', { id: home.id, op: 'switch', sid: s.id, on: false, self: true });
    w.give(p, 'empty_bottle', 2);
    said();
    act('fill', { id: s.id });
    act('use', { slot: slot('empty_bottle') });
    expect(said().filter((t) => t.includes('전원이 꺼져')).length).toBe(2);
    expect(count(p.inv, 'empty_bottle')).toBe(2);
    act('house', { id: home.id, op: 'switch', sid: s.id, on: true, self: true });
    act('use', { slot: slot('empty_bottle') });
    expect(count(p.inv, 'empty_bottle')).toBe(0);
  });

  it('gives no water in a yard without power, but the sea does', () => {
    const { w, p, put, act, said, run, slot } = setup();
    const s = put('elec_well', 0, 130);
    run(0.1);
    w.give(p, 'empty_bottle', 3);
    p.x = s.x;
    p.y = s.y + 40;
    said();
    act('fill', { id: s.id });
    expect(said().some((t) => t.includes('전력 10이 들어와야'))).toBe(true);
    expect(count(p.inv, 'water_bottle')).toBe(0);
    // at the shore
    const m = w.map;
    const i = m.tiles.findIndex((t, k) => t === 3 && isWaterTile(m.tiles[k + 1]) && !w.blocked((k % m.w) * 32 + 16, Math.floor(k / m.w) * 32 + 16, 10, p));
    expect(i).toBeGreaterThan(0);
    p.x = (i % m.w) * 32 + 16;
    p.y = Math.floor(i / m.w) * 32 + 16;
    act('use', { slot: slot('empty_bottle') });
    expect(count(p.inv, 'water_bottle')).toBe(3);
  });
});

describe('plants outside', () => {
  const half = growTimeFor('carrot') / 2;
  const plot = (w: ReturnType<typeof setup>['w'], seed = 'carrot', age = 0) => ({ seed, plantedAt: w.time - age, grow: growTimeFor(seed) });

  it('grow twice as fast while a sprinkler or a well runs near them, as far along as they were', () => {
    for (const kind of ['sprinkler', 'elec_well']) {
      const { w, home, put, act, run } = setup(WIND);
      const near = put('crop', 60, 120, { plots: [plot(w, 'carrot', 90)] });
      const box = put('planter', 120, 100, { plots: [plot(w, 'carrot', 90), null, null, null] });
      const far = put('crop', -140, -100, { plots: [plot(w, 'carrot', 90)] });
      run(0.1);
      expect(near.plots![0]!.grow).toBe(growTimeFor('carrot'));
      const s = put(kind, 90, 130);
      run(0.1);
      expect(s.powered).toBe(true);
      for (const c of [near, box]) {
        expect(c.plots![0]!.grow).toBeCloseTo(half, 3);
        expect(growth(c.plots![0]!, w.time).k).toBeCloseTo(0.25, 2);
      }
      expect(far.plots![0]!.grow).toBe(growTimeFor('carrot'));
      // switched off: back to the usual pace
      act('house', { id: home.id, op: 'switch', sid: s.id, on: false, self: true });
      expect(near.plots![0]!.grow).toBe(growTimeFor('carrot'));
      expect(growth(near.plots![0]!, w.time).k).toBeCloseTo(0.25, 2);
      act('house', { id: home.id, op: 'switch', sid: s.id, on: true, self: true });
      expect(near.plots![0]!.grow).toBeCloseTo(half, 3);
      // and taken away
      w.removeStruct(s.id);
      run(0.1);
      expect(near.plots![0]!.grow).toBe(growTimeFor('carrot'));
    }
  });

  it('a seed put in the ground beside a running sprinkler is as fast from the start', () => {
    const { w, p, at, put, act, run, slot } = setup(WIND);
    put('sprinkler', 90, 130);
    run(0.1);
    w.give(p, 'seed_carrot', 1);
    p.x = at.x + 40;
    p.y = at.y + 130;
    p.face = Math.PI / 2;
    act('use', { slot: slot('seed_carrot') });
    const c = [...w.structs.values()].find((s) => s.kind === 'crop')!;
    expect(c.plots![0]!.grow).toBeCloseTo(half, 3);
  });

  it('planters: every free plot sown, every ripe one picked; berries stay, the rest leaves its plot empty', () => {
    const { w, p, put, act, slot } = setup();
    const s = put('planter', 0, 140, { plots: [null, plot(w, 'blueberry', 9999), null, null] });
    w.give(p, 'seed_carrot', 9);
    act('beds', { id: s.id, op: 'plantAll', slot: slot('seed_carrot') });
    expect(s.plots!.map((x) => x?.seed)).toEqual(['carrot', 'blueberry', 'carrot', 'carrot']);
    expect(count(p.inv, 'seed_carrot')).toBe(6);
    w.time += growTimeFor('carrot') + 1;
    act('beds', { id: s.id, op: 'harvestAll' });
    expect(s.plots!.map((x) => x?.seed)).toEqual([undefined, 'blueberry', undefined, undefined]);
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual(6);
    expect(count(p.inv, 'blueberry')).toBeGreaterThanOrEqual(2);
    expect(growth(s.plots![1]!, w.time).k).toBe(0); // it bears again after a while
    act('beds', { id: s.id, op: 'pull', plot: 1 });
    expect(s.plots!.every((x) => !x)).toBe(true);
    expect(count(p.inv, 'seed_blueberry')).toBe(1);
  });

  it('a planter picked up brings what is ripe, and the seeds of the rest, into the bag', () => {
    const { w, p, put, act } = setup();
    const s = put('planter', 0, 140, { plots: [plot(w, 'carrot', 9999), plot(w, 'potato', 5), plot(w, 'blueberry', 9999), null] });
    act('pickup', { id: s.id });
    const seeds = ['carrot', 'potato', 'blueberry'].map((x) => count(p.inv, 'seed_' + x));
    // the ripe carrot is harvested, which uses it up; a bush would have borne again, so its seed comes too
    expect([count(p.inv, 'planter'), ...seeds, count(p.inv, 'potato')]).toEqual([1, 0, 1, 1, 0]);
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual(2);
    expect(count(p.inv, 'blueberry')).toBeGreaterThanOrEqual(2);
    expect(w.drops.size).toBe(0);
  });

  it('pulling a ripe plant up makes no seeds out of nothing: it gives what picking it gives', () => {
    const { w, p, put, act } = setup();
    const c = put('crop', 0, 130, { plots: [plot(w, 'carrot', 9999)] });
    act('beds', { id: c.id, op: 'pull', plot: 0 });
    expect(w.structs.has(c.id)).toBe(false);
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual(2);
    expect(count(p.inv, 'seed_carrot')).toBe(0);
  });

  it('a plant pulled out of the ground leaves nothing there and gives its seed back; nobody else can', () => {
    const { w, p, at, put, act } = setup();
    const c = put('crop', 0, 130, { plots: [plot(w, 'carrot', 30)] });
    const other = w.addPlayer({ name: '손님', skin: 'player_orange', pid: 'test-3' });
    other.x = at.x + 20;
    other.y = at.y + 110;
    w.handle(other.id, { t: 'act', a: 'beds', id: c.id, op: 'pull', plot: 0 } as never);
    expect(w.structs.has(c.id)).toBe(true);
    act('beds', { id: c.id, op: 'pull', plot: 0 });
    expect(w.structs.has(c.id)).toBe(false);
    expect(count(p.inv, 'seed_carrot')).toBe(1);
  });

  it('rain helps what grows outside, not what grows in a greenhouse', () => {
    const { w, put, run, beds } = setup(WIND);
    const c = put('crop', 0, 130, { plots: [plot(w, 'carrot', 30)] });
    const g = put('greenhouse', 150, 0, beds());
    run(0.1);
    g.plots![0] = { seed: 'carrot', plantedAt: w.time, grow: greenhouseGrow('carrot') };
    const left = () => [c, g].map((s) => growth(s.plots![0]!, w.time).left);
    const [c0, g0] = left();
    w.rainOnCrops(300);
    const [c1, g1] = left();
    expect(c0 - c1).toBeCloseTo(100, 1);
    expect(g1).toBe(g0);
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { TICK_DT } from '../src/shared/constants';
import { createWorld } from '../src/shared/sim';
import { dayKey } from '../src/shared/sim/daily';
import { GH_POWER_SPEED, greenhouseGrow } from '../src/shared/sim/farm';
import { count } from '../src/shared/sim/inventory';
import { POWER_MAKE, POWER_USE, powerPlan } from '../src/shared/sim/power';
import type { HouseData, Struct } from '../src/shared/sim/types';
import { GH_PLOTS, plotBox, plotSpot } from '../src/shared/sim/walkin';
import { SAUNA_MAX_WARMTH, SAUNA_SECONDS, doorOutside, powerBox, roomRect } from '../src/shared/sim/world';

const HOUSE: HouseData = { stage: 'house', placedAt: 0, woodIn: 0, wood: 600, color: '', pin: '', shareTeam: true, power: 'none', transmitter: false, solar: false, windmill: false, generator: false, fuelUntil: 0, darkFloor: false, floors: 1 };

/** A player on open grass, a house of theirs, and helpers to set things up round it. */
function setup(house: Partial<HouseData> = {}) {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
  p.daily = { day: dayKey(), tasks: [] };
  w.creatures.clear();
  // a meadow with room for a yard
  let at = { x: 0, y: 0 };
  for (const n of w.map.nodes) {
    if (n.kind !== 'oak') continue;
    const x = n.x + 200, y = n.y;
    const offs = [[0, 0], [150, 0], [-150, 0], [0, 130], [0, -130], [150, 110], [-150, 110]];
    if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 300) && offs.every(([dx, dy]) => w.tileAt(x + dx, y + dy) === 3 && !w.blocked(x + dx, y + dy, 30, p))) { at = { x, y }; break; }
  }
  expect(at.x).toBeGreaterThan(0);
  const put = (kind: string, dx: number, dy: number, more: Partial<Struct> = {}): Struct => {
    const s = { id: w.newId(), kind, x: at.x + dx, y: at.y + dy, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100, ...more } as Struct;
    w.addStruct(s);
    return s;
  };
  const home = put('tent', 0, 0, { house: { ...HOUSE, placedAt: w.time, ...house } });
  p.x = at.x;
  p.y = at.y + 100;
  const act = (a: string, extra: Record<string, unknown> = {}) => w.handle(p.id, { t: 'act', a, ...extra } as never);
  const slot = (id: string) => p.inv.findIndex((s) => s?.id === id);
  const said = () => w.drainEvents(p).filter((e) => e.k === 'notice').map((e) => String((e as { text: string }).text));
  const run = (sec: number) => { for (let t = 0; t < sec / TICK_DT; t++) w.step(TICK_DT); };
  const beds = () => ({ plots: Array.from({ length: GH_PLOTS }, () => null) as Struct['plots'] });
  /** noon, or the middle of the night */
  const clock = (t: number) => { const len = w.cfg.DayLengthMinutes * 60; w.time += (((t - w.dayTime()) % 1) + 1) % 1 * len; };
  const enter = (s: Struct) => { const d = doorOutside(s); p.x = d.x; p.y = d.y; act('enter', { id: s.id }); };
  return { w, p, at, put, home, act, slot, said, run, beds, clock, enter };
}

describe('the greenhouse is walked into', () => {
  it('plants a seed in a plot, grows it, and grows it again after every harvest', () => {
    const { w, p, put, act, slot, beds, enter } = setup();
    const g = put('greenhouse', 150, 0, beds());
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
      w.time += greenhouseGrow('carrot', false) + 1;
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
    const { w, p, put, act, slot, beds, enter } = setup();
    const g = put('greenhouse', 150, 0, beds());
    w.give(p, 'seed_potato', 5);
    w.give(p, 'seed_carrot', 20);
    enter(g);
    act('gh', { id: g.id, op: 'plantAll', slot: slot('seed_potato') });
    expect(g.plots!.filter((x) => x?.seed === 'potato').length).toBe(5);
    act('gh', { id: g.id, op: 'plantAll', slot: slot('seed_carrot') });
    expect(g.plots!.filter((x) => x?.seed === 'carrot').length).toBe(GH_PLOTS - 5);
    expect(count(p.inv, 'seed_carrot')).toBe(20 - (GH_PLOTS - 5));
    w.time += Math.max(greenhouseGrow('potato', false), greenhouseGrow('carrot', false)) + 1;
    act('gh', { id: g.id, op: 'harvestAll' });
    expect(count(p.inv, 'potato')).toBeGreaterThanOrEqual(10);
    expect(count(p.inv, 'carrot')).toBeGreaterThanOrEqual((GH_PLOTS - 5) * 2);
    expect(g.plots!.every((x) => x)).toBe(true);
    const seeds = count(p.inv, 'seed_potato');
    act('gh', { id: g.id, op: 'pull', plot: 0 });
    expect(g.plots![0]).toBeNull();
    expect(count(p.inv, 'seed_potato')).toBe(seeds + 1);
  });

  it('a seed used from the bag inside goes into the nearest free plot', () => {
    const { w, p, put, act, slot, beds, enter } = setup();
    const g = put('greenhouse', 150, 0, beds());
    w.give(p, 'seed_carrot', 1);
    enter(g);
    const c = plotSpot(g, 9);
    p.x = c.x - 40;
    p.y = c.y;
    act('use', { slot: slot('seed_carrot') });
    expect(g.plots!.findIndex((x) => x)).toBe(9);
  });

  it('power doubles the growth, and switching it keeps how far along everything is', () => {
    const { w, p, home, put, act, slot, beds, run, enter } = setup({ transmitter: true, windmill: true, power: 'sustainable' });
    const g = put('greenhouse', 150, 0, beds());
    run(3);
    expect(g.powered).toBe(true);
    w.give(p, 'seed_carrot', 1);
    enter(g);
    act('plant', { id: g.id, plot: 0, slot: slot('seed_carrot') });
    const fast = greenhouseGrow('carrot', false) / GH_POWER_SPEED;
    expect(g.plots![0]!.grow).toBeCloseTo(fast, 3);
    w.time += fast / 2;
    act('house', { id: home.id, op: 'switch', sid: g.id, on: false, self: true });
    const pl = g.plots![0]!;
    expect(g.powered).toBeFalsy();
    expect(pl.grow).toBeCloseTo(fast * GH_POWER_SPEED, 3);
    expect((w.time - pl.plantedAt) / pl.grow).toBeCloseTo(0.5, 2);
  });

  it('plants that sell for more take longer', () => {
    expect(greenhouseGrow('black_lotus', false)).toBeGreaterThan(greenhouseGrow('carrot', false) * 2);
  });

  it('a greenhouse saved the old way comes back with the same plant in every plot and what it had grown', () => {
    const { w, p, put } = setup();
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
    w2.handle(q.id, { t: 'act', a: 'gh', id: g2.id, op: 'harvestAll' } as never);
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
    // 50 made: greenhouse 30 + sauna 20; the well and the lamp get nothing
    expect([gh, sauna, well, lamp].map((s) => !!s.powered)).toEqual([true, true, false, false]);
    act('house', { id: home.id, op: 'switch', kind: 'sauna', on: false, self: true });
    expect([gh, sauna, well, lamp].map((s) => !!s.powered)).toEqual([true, false, true, true]);
    act('house', { id: home.id, op: 'switch', kind: 'sauna', on: true, self: true });
    expect([gh, sauna, well, lamp].map((s) => !!s.powered)).toEqual([true, true, false, false]);
    const p = plan(w, home);
    expect(p.demand).toBe(POWER_USE.greenhouse + POWER_USE.sauna + POWER_USE.elec_well + POWER_USE.lamp_post);
    expect(p.used).toBe(50);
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
  it('fills every empty bottle when it is used, with or without power', () => {
    const { w, p, put, act, said } = setup();
    const s = put('elec_well', 0, 130);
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
  });
});

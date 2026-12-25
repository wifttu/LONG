// Content added after the first release rounds: fish sizes and records,
// the shipwreck event, friends and teams, mounts, house shops, the auction
// board and the regional ecosystems.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { dayKey } from '../src/shared/sim/daily';
import { createWorld } from '../src/shared/sim';
import { MOUNT_SPEED, SURFACE_H, TICK_DT, TILE } from '../src/shared/constants';
import { FISH, ITEMS, PAINTABLE } from '../src/shared/data/items';
import { Rng } from '../src/shared/rng';
import { FISH_SIZE, beats, fmtSize, fmtWeight, rollFishSize } from '../src/shared/sim/fishsize';
import { fishRecords } from '../src/shared/sim/actions';
import { TEAM_MAX, peopleView, teamRoster } from '../src/shared/sim/social';
import { WRECK_LOCK, WRECK_STAY, findWreckSpot, hitsWreck, placeName } from '../src/shared/sim/wreck';
import { LOOT, QUESTS } from '../src/shared/data/progress';
import { TALK } from '../src/shared/data/dialogue';
import { isPerson } from '../src/shared/data/creatures';
import { regionAt } from '../src/shared/world/places';
import { Biome, T as TT, isWaterTile } from '../src/shared/world/mapgen';
import { MOUNTS, MOUNT_KILLS, josa, mountName } from '../src/shared/data/mounts';
import { CREATURES } from '../src/shared/data/creatures';
import { MYSTERY_POOL, SHOPS, TRAVELER_POOL, sellTotal } from '../src/shared/data/shops';
import { RECIPES, partsOf, storeWorth } from '../src/shared/data/recipes';
import { shopCounterOf, vendMax } from '../src/shared/sim/actions';
import { count } from '../src/shared/sim/inventory';
import { damageCreature, damageStruct } from '../src/shared/sim/combat';
import type { Struct } from '../src/shared/sim/types';
import { standHeight } from '../src/shared/world/height';
import { PAINT_AREA, paintCover } from '../src/client/three/paint';
import seats from '../src/client/three/mounts.json';

function setup() {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
  p.daily = { day: dayKey(), tasks: [] };
  return { w, p };
}

describe('fish sizes and records', () => {
  it('every fish has a size; rolls stay in range and big ones are rare', () => {
    for (const f of FISH) expect(FISH_SIZE[f.id], f.id).toBeDefined();
    const rng = new Rng(7);
    const bad: string[] = [];
    for (const f of FISH) {
      const [lo, hi, kg] = FISH_SIZE[f.id];
      let top = 0;
      const N = 4000;
      for (let k = 0; k < N; k++) {
        const s = rollFishSize(f.id, rng.float(), rng.float(), rng.float());
        if (s.cm < lo || s.cm > hi || s.g <= 0 || s.g > kg * 1000 * 1.08 + 1) bad.push(`${f.id} ${s.cm}cm ${s.g}g`);
        if (s.cm >= lo + (hi - lo) * 0.9) top++;
      }
      // about one in fifty in the top tenth of the range
      expect(top / N).toBeGreaterThan(0.005);
      expect(top / N).toBeLessThan(0.05);
    }
    expect(bad).toEqual([]);
    // a longer fish of a kind weighs more at the same build
    expect(rollFishSize('trout', 1, 1, 0.5).g).toBeGreaterThan(rollFishSize('trout', 0.2, 0.2, 0.5).g);
  });

  it('formats sizes and compares records by weight, then length', () => {
    expect(fmtWeight(740)).toBe('740g');
    expect(fmtWeight(2310)).toBe('2.31kg');
    expect(fmtWeight(48600)).toBe('48.6kg');
    expect(fmtSize({ cm: 52, g: 2310 })).toBe('52cm · 2.31kg');
    expect(beats({ cm: 40, g: 1000 }, undefined)).toBe(true);
    expect(beats({ cm: 40, g: 1001 }, { cm: 45, g: 1000 })).toBe(true);
    expect(beats({ cm: 46, g: 1000 }, { cm: 45, g: 1000 })).toBe(true);
    expect(beats({ cm: 45, g: 1000 }, { cm: 45, g: 1000 })).toBe(false);
  });

  it('a first catch sets the records quietly; beating them is news; they are saved', () => {
    const { w, p } = setup();
    const q = w.addPlayer({ name: '친구', skin: 'player_pink', pid: 'test-2' });
    p.events = [];
    expect(fishRecords(w, p, 'trout', { cm: 40, g: 900 })).toBeUndefined();
    expect(p.fishBest.trout).toEqual({ cm: 40, g: 900 });
    expect(w.fishRec.trout).toMatchObject({ cm: 40, g: 900, pid: 'test-1', name: '테스터' });
    expect(p.events.filter((e) => e.k === 'notice')).toEqual([]);
    // smaller: nothing
    expect(fishRecords(w, p, 'trout', { cm: 35, g: 600 })).toBeUndefined();
    // the other player's first trout, smaller than the island's: their own record only
    expect(fishRecords(w, q, 'trout', { cm: 38, g: 800 })).toBeUndefined();
    expect(q.fishBest.trout.g).toBe(800);
    expect(w.fishRec.trout.pid).toBe('test-1');
    // ...then a bigger one than mine: the island's record, told to everyone
    expect(fishRecords(w, q, 'trout', { cm: 55, g: 2400 })).toBe('island');
    expect(w.fishRec.trout).toMatchObject({ g: 2400, pid: 'test-2', name: '친구' });
    expect(p.events.some((e) => e.k === 'notice' && e.text.includes('친구 님이 송어 섬 기록'))).toBe(true);
    expect(p.events.some((e) => e.k === 'fishrec' && e.fish === 'trout')).toBe(true);
    // beating my own record but not the island's
    expect(fishRecords(w, p, 'trout', { cm: 50, g: 1800 })).toBe('me');
    expect(p.fishBest.trout.g).toBe(1800);
    // kept in the saves
    const save = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = createWorld({ ...DEFAULT_CONFIG });
    w2.load(save);
    expect(w2.fishRec.trout).toMatchObject({ g: 2400, name: '친구' });
    const p2 = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
    expect(p2.fishBest.trout).toEqual({ cm: 50, g: 1800 });
    expect(w2.meState(p2).fishBest.trout.g).toBe(1800);
    expect(w2.welcome(p2).fishRec.trout.g).toBe(2400);
  });

  it('a landed fish comes with its size', () => {
    const { w, p } = setup();
    p.equip.hand = { id: 'rod', n: 1 };
    const spot = w.map.fishSpots[0];
    p.x = spot.x + 60;
    p.y = spot.y;
    w.handle(p.id, { t: 'act', a: 'fishCast', spot: spot.id });
    for (let k = 0; k < 20 * 10 && p.fishing?.phase !== 'bite'; k++) w.step(TICK_DT);
    p.events = [];
    // a fighter needs the tension game; keep reeling in the zone
    for (let k = 0; k < 400 && p.fishing; k++) {
      if (p.fishing.fight && (p.fishing.tension ?? 0) > 60) p.fishing.tension = 40;
      w.handle(p.id, { t: 'act', a: 'reel' });
    }
    const ev = p.events.find((e) => e.k === 'catch') as { fish: string; cm: number; g: number } | undefined;
    expect(ev).toBeDefined();
    const [lo, hi] = FISH_SIZE[ev!.fish];
    expect(ev!.cm).toBeGreaterThanOrEqual(lo);
    expect(ev!.cm).toBeLessThanOrEqual(hi);
    expect(p.fishBest[ev!.fish]).toEqual({ cm: ev!.cm, g: ev!.g });
    expect(ITEMS[ev!.fish].cat).toBe('fish');
  });

  it('only a kind never caught before gets the big catch card', () => {
    const { w, p } = setup();
    p.equip.hand = { id: 'rod', n: 1 };
    const spot = w.map.fishSpots[0];
    p.x = spot.x + 60;
    p.y = spot.y;
    // land one fish, made `fish` once it bites
    const land = (fish?: string) => {
      // (the spot's edge may be water: cast from the bank each time)
      p.x = spot.x + 60;
      p.y = spot.y;
      p.swimming = false;
      w.handle(p.id, { t: 'act', a: 'fishCast', spot: spot.id });
      for (let k = 0; k < 20 * 10 && p.fishing?.phase !== 'bite'; k++) w.step(TICK_DT);
      if (fish && p.fishing) p.fishing.fish = fish;
      p.events = [];
      for (let k = 0; k < 400 && p.fishing; k++) {
        if (p.fishing.fight && (p.fishing.tension ?? 0) > 60) p.fishing.tension = 40;
        w.handle(p.id, { t: 'act', a: 'reel' });
      }
      return p.events.find((e) => e.k === 'catch') as { fish: string; again?: boolean } | undefined;
    };
    const first = land('perch');
    expect(first).toMatchObject({ fish: 'perch' });
    expect(first!.again).toBeUndefined();
    expect(land('perch')).toMatchObject({ fish: 'perch', again: true });
    // a fish already in the compendium from an older save counts as caught before
    p.comp.fish.push('trout');
    expect(land('trout')).toMatchObject({ fish: 'trout', again: true });
  });
});

describe('shipwreck event', () => {
  it('drifts onto an open beach with three crates that open in five minutes, then sinks', () => {
    const { w, p } = setup();
    p.events = [];
    const now = w.time;
    const wr = w.startWreck(now)!;
    expect(wr).not.toBeNull();
    expect(w.wreck).toBe(wr);
    // on the islands, by the sea, not in a town
    expect(wr.y).toBeLessThan(SURFACE_H * TILE);
    expect(w.townAt(wr.x, wr.y)).toBeNull();
    const shore = { x: wr.x - wr.sx * 1.6 * TILE, y: wr.y - wr.sy * 1.6 * TILE };
    expect(w.tileAt(shore.x, shore.y)).toBe(TT.SAND);
    expect(w.biomeAt(wr.x + wr.sx * 11 * TILE, wr.y + wr.sy * 11 * TILE)).toBe(Biome.OCEAN);
    const crates = [...w.crates.values()].filter((c) => c.type === 'wreck');
    expect(crates.length).toBeGreaterThanOrEqual(2);
    expect(crates.length).toBeLessThanOrEqual(3);
    for (const c of crates) {
      expect(c.unlockAt).toBe(now + WRECK_LOCK);
      expect(c.expires).toBe(wr.until);
      expect(Math.hypot(c.x - wr.x, c.y - wr.y)).toBeLessThan(5 * TILE);
    }
    expect(wr.until - now).toBe(WRECK_STAY);
    // the hull is solid
    expect(w.blocked(wr.x, wr.y, 10, p)).toBe(true);
    // the notice names the island it washed up on
    expect(wr.place).not.toBe('');
    expect(p.events.some((e) => e.k === 'notice' && e.text.startsWith(`🚢 난파선이 ${wr.place} 해안에`))).toBe(true);
    expect(p.events.some((e) => e.k === 'marker' && e.id === 'wreck')).toBe(true);
    expect(w.welcome(p).wreck?.id).toBe(wr.id);
    // half an hour later it has sunk, crates and all
    w.time = wr.until + 1;
    p.events = [];
    for (let k = 0; k < 10; k++) w.step(TICK_DT);
    expect(w.wreck).toBeNull();
    expect([...w.crates.values()].some((c) => c.type === 'wreck')).toBe(false);
    expect(p.events.some((e) => e.k === 'wreck' && e.wreck === null)).toBe(true);
    expect(hitsWreck(w.wreck, wr.x, wr.y, 10)).toBe(false);
    // sunk early (/wreck): its crates go with it, not left on the beach
    const wr2 = w.startWreck(w.time)!;
    w.wreck!.until = w.time;
    for (let k = 0; k < 10; k++) w.step(TICK_DT);
    expect(w.wreck?.id).not.toBe(wr2.id);
    expect([...w.crates.values()].some((c) => c.type === 'wreck' && c.expires === wr2.until)).toBe(false);
  });

  it('comes every hour on its own, never in a reserve, a town or a lake', () => {
    const { w } = setup();
    expect(w.wreckNext).toBe(DEFAULT_CONFIG.WreckIntervalMinutes * 60 * 0.8);
    w.time = w.wreckNext;
    w.updateEvents();
    expect(w.wreck).not.toBeNull();
    expect(w.wreckNext).toBe(w.time + 3600);
    const gated = w.map.regions.filter((r) => r.r <= 26 * TILE && w.map.gates.some((g) => Math.hypot(g.x - r.x, g.y - r.y) < r.r + 3 * TILE));
    expect(gated.map((r) => r.id)).toEqual(expect.arrayContaining(['fish_lagoon']));
    for (let k = 0; k < 40; k++) {
      const s = findWreckSpot(w)!;
      expect(s).not.toBeNull();
      expect(w.townAt(s.x, s.y)).toBeNull();
      expect(gated.some((r) => Math.hypot(r.x - s.x, r.y - s.y) < r.r)).toBe(false);
      for (const c of s.crates) expect(isWaterTile(w.tileAt(c.x, c.y))).toBe(false);
      expect(placeName(w, s.x, s.y)).not.toBe('');
    }
  });

  it('its crates hold ship things, all real items', () => {
    for (const e of LOOT.wreck.entries) expect(ITEMS[e.id], e.id).toBeDefined();
    expect(ITEMS.pearl.cat).toBe('valuable');
  });
});

describe('teams of four and friends', () => {
  const join = (w: ReturnType<typeof setup>['w'], n: number, tag: string) =>
    Array.from({ length: n }, (_, k) => w.addPlayer({ name: `${tag}${k}`, skin: 'player_pink', pid: `${tag}-${k}` }));

  it('a team holds four, counting those away; names in use cannot be taken', () => {
    const { w, p } = setup();
    const [a, b, c, d] = join(w, 4, 'tm');
    w.handle(p.id, { t: 'act', a: 'team', op: 'create', arg: '등대지기' });
    expect(p.team).toBe('등대지기');
    // someone else can't just make a team of the same name to get in
    w.handle(a.id, { t: 'act', a: 'team', op: 'create', arg: '등대지기' });
    expect(a.team).toBe('');
    for (const o of [a, b, c]) {
      w.handle(p.id, { t: 'act', a: 'team', op: 'invite', arg: String(o.id) });
      w.handle(o.id, { t: 'act', a: 'team', op: 'accept' });
      expect(o.team).toBe('등대지기');
    }
    expect(teamRoster(w, '등대지기').length).toBe(TEAM_MAX);
    p.events = [];
    w.handle(p.id, { t: 'act', a: 'team', op: 'invite', arg: String(d.id) });
    expect(p.events.some((e) => e.k === 'notice' && e.text === '팀은 최대 4명까지예요.')).toBe(true);
    // one goes home: still on the team, still counted
    w.removePlayer(c.id);
    expect(teamRoster(w, '등대지기').map((o) => o.name)).toContain('tm2');
    w.handle(p.id, { t: 'act', a: 'team', op: 'invite', arg: String(d.id) });
    expect(d.team).toBe('');
    // someone leaves: room again
    w.handle(b.id, { t: 'act', a: 'team', op: 'leave' });
    w.handle(p.id, { t: 'act', a: 'team', op: 'invite', arg: String(d.id) });
    w.handle(d.id, { t: 'act', a: 'team', op: 'accept' });
    expect(d.team).toBe('등대지기');
    const view = peopleView(w, p);
    expect(view.members.length).toBe(4);
    expect(view.members.find((m) => m.name === 'tm2')?.away).toBe(true);
    expect(view.teamMax).toBe(4);
  });

  it('friends: ask, accept, see who is here, kept in the saves, removed on both sides', () => {
    const { w, p } = setup();
    const [a, b] = join(w, 2, 'fr');
    w.handle(p.id, { t: 'act', a: 'friend', op: 'ask', arg: String(a.id) });
    expect(peopleView(w, a).friendAsks).toEqual([{ pid: 'test-1', name: '테스터' }]);
    expect(peopleView(w, p).players.find((o) => o.id === a.id)?.asked).toBe(true);
    w.handle(a.id, { t: 'act', a: 'friend', op: 'accept', arg: 'test-1' });
    expect(p.friends).toEqual([{ pid: 'fr-0', name: 'fr0' }]);
    expect(a.friends).toEqual([{ pid: 'test-1', name: '테스터' }]);
    expect(peopleView(w, a).friendAsks).toEqual([]);
    expect(peopleView(w, p).friends).toEqual([{ pid: 'fr-0', name: 'fr0', id: a.id, team: '' }]);
    // asked both ways: the second ask is the yes
    w.handle(p.id, { t: 'act', a: 'friend', op: 'ask', arg: String(b.id) });
    w.handle(b.id, { t: 'act', a: 'friend', op: 'ask', arg: String(p.id) });
    expect(b.friends.map((f) => f.pid)).toEqual(['test-1']);
    expect(p.friends.map((f) => f.pid)).toEqual(['fr-0', 'fr-1']);
    // a friend away still shows, and is saved
    w.removePlayer(a.id);
    expect(peopleView(w, p).friends[0]).toEqual({ pid: 'fr-0', name: 'fr0', id: 0, team: '' });
    expect(w.saves.get('fr-0')?.friends).toEqual([{ pid: 'test-1', name: '테스터' }]);
    // removing takes both sides off, even the one away
    w.handle(p.id, { t: 'act', a: 'friend', op: 'remove', arg: 'fr-0' });
    expect(p.friends.map((f) => f.pid)).toEqual(['fr-1']);
    expect(w.saves.get('fr-0')?.friends).toEqual([]);
    // a friend far away can be invited to the team
    w.handle(p.id, { t: 'act', a: 'team', op: 'create', arg: '친구들' });
    b.x = p.x + 5000;
    w.handle(p.id, { t: 'act', a: 'team', op: 'invite', arg: String(b.id) });
    w.handle(b.id, { t: 'act', a: 'team', op: 'accept' });
    expect(b.team).toBe('친구들');
    const save = w.savePlayer(p);
    expect(save.friends).toEqual([{ pid: 'fr-1', name: 'fr1' }]);
  });
});

describe('animals to ride: a hundred of a kind hunted', () => {
  type W = ReturnType<typeof setup>['w'];
  type P = ReturnType<typeof setup>['p'];
  const act = (w: W, p: P, a: string, m: Record<string, unknown> = {}) => w.handle(p.id, { t: 'act', a, ...m });
  const said = (p: P, text: string) => p.events.some((e) => e.k === 'notice' && e.text === text);
  const won = (p: P) => p.events.filter((e) => e.k === 'mount').map((e) => (e as { id: string }).id);
  /** one animal of the kind beside me, killed by me */
  const hunt = (w: W, p: P, type: string) => {
    const c = w.spawnCreature(type, p.x + 30, p.y, -1);
    damageCreature(w, c, 1e6, p);
    expect(c.state).toBe('dead');
  };
  /** dry, open ground to ride about on */
  const meadow = (w: W, p: P) => {
    const hq = w.map.towns.find((t) => t.id === 'hq')!;
    p.x = hq.x + 220;
    p.y = hq.y + 40;
  };

  it('are the twelve four-legged animals of the islands, with a saddle and a seat for each', () => {
    const { w } = setup();
    expect(MOUNTS.length).toBe(12);
    const drawnAs: Record<string, string> = { deer: 'reindeer', polar_bear: 'bear' };
    for (const id of MOUNTS) {
      expect(w.map.spawns.some((sp) => sp.creature === id), id).toBe(true);
      const seat = (seats as Record<string, { tall: number; seat: number[]; half: number }>)[drawnAs[id] ?? id];
      expect(seat, id).toBeTruthy();
      // its rider sits on its back: high enough for their legs, no higher than it is tall
      expect(seat.seat[0], id).toBeGreaterThan(0.5);
      expect(seat.seat[0], id).toBeLessThan(seat.tall);
    }
  });

  it('nobody sells them: the hundredth one brought down is mine to ride at once, without paying', () => {
    const { w, p } = setup();
    meadow(w, p);
    p.mk = 777;
    p.stats.kill_fox = MOUNT_KILLS - 2;
    hunt(w, p, 'fox');
    expect(p.stats.kill_fox).toBe(99);
    expect(p.mounts).toEqual([]);
    expect(won(p)).toEqual([]);
    p.events = [];
    act(w, p, 'mount');
    expect(p.riding).toBe(false);
    expect(said(p, '탈것이 없습니다. 한 동물을 100마리 잡으면 그 동물을 탈 수 있어요.')).toBe(true);
    hunt(w, p, 'fox');
    expect(p.mounts).toEqual(['fox']);
    expect(p.mount).toBe('fox');
    expect(won(p)).toEqual(['fox']);
    expect(p.mk).toBe(777);
    // only the once
    p.events = [];
    hunt(w, p, 'fox');
    expect(p.mounts).toEqual(['fox']);
    expect(won(p)).toEqual([]);
    act(w, p, 'mount');
    expect(p.riding).toBe(true);
    // each kind is counted for itself
    act(w, p, 'mount');
    hunt(w, p, 'wolf');
    expect(p.stats.kill_wolf).toBe(1);
    expect(p.mounts).toEqual(['fox']);
    // no merchant and no price anywhere
    expect(w.map.npcs.some((n) => /mount|pet/.test(n.shop))).toBe(false);
    expect(Object.keys(SHOPS).some((id) => /mount|pet/.test(id))).toBe(false);
  });

  it('a hundred from nothing, summoned ones too, whatever brings them down', () => {
    const { w, p } = setup();
    meadow(w, p);
    for (let k = 0; k < 100; k++) {
      expect(p.mounts, `after ${k}`).toEqual([]);
      hunt(w, p, 'hare');
    }
    expect(p.mounts).toEqual(['hare']);
    // the count is told on the way: the first one, then every 25
    const told = p.events.filter((e) => e.k === 'notice' && e.text.startsWith(mountName('hare'))).map((e) => (e as { text: string }).text);
    expect(told.map((t) => t.slice(mountName('hare').length + 1).split(' ')[0])).toEqual(['1/100마리', '25/100마리', '50/100마리', '75/100마리']);
    // someone else's hare, or one nobody hunted, is not mine
    damageCreature(w, w.spawnCreature('hare', p.x + 30, p.y, -1), 1e6, null);
    expect(p.stats.kill_hare).toBe(100);
  });

  it('what is not an animal to ride never becomes one', () => {
    const { w, p } = setup();
    meadow(w, p);
    for (const type of ['crab', 'duck', 'capercaillie', 'seagull']) {
      p.stats['kill_' + type] = 99;
      hunt(w, p, type);
      expect(p.stats['kill_' + type]).toBe(100);
    }
    expect(p.mounts).toEqual([]);
    expect(p.events.some((e) => e.k === 'notice' && e.text.includes('탈것'))).toBe(false);
  });

  it('has no reindeer but the snow reindeer', () => {
    const { w } = setup();
    expect(CREATURES.reindeer).toBeUndefined();
    expect(w.map.spawns.some((sp) => sp.creature === 'reindeer')).toBe(false);
    expect(w.map.spawns.filter((sp) => sp.creature === 'snow_reindeer').length).toBeGreaterThan(4);
    w.addPlayer({ name: '사냥꾼', skin: 'player_orange', pid: 'old-1' });
    w.saves.set('old-2', { ...w.savePlayer([...w.players.values()].at(-1)!), stats: { kill_reindeer: 30, kill_snow_reindeer: 5, kill_fox: 2 } });
    const q = w.addPlayer({ name: '사냥꾼2', skin: 'player_orange', pid: 'old-2' });
    expect(q.stats).toEqual({ kill_snow_reindeer: 35, kill_fox: 2 });
  });

  it('keeps every animal won and rides the one picked, changing over in the saddle too', () => {
    const { w, p } = setup();
    meadow(w, p);
    p.stats.kill_snow_reindeer = p.stats.kill_bear = 99;
    hunt(w, p, 'snow_reindeer');
    hunt(w, p, 'bear');
    expect(p.mounts).toEqual(['snow_reindeer', 'bear']);
    // the newest is the one to try
    expect(p.mount).toBe('bear');
    act(w, p, 'mount');
    expect(p.riding).toBe(true);
    act(w, p, 'mount_pick', { id: 'snow_reindeer' });
    expect(p.mount).toBe('snow_reindeer');
    expect(p.riding).toBe(true);
    // not one I don't have
    act(w, p, 'mount_pick', { id: 'wolf' });
    act(w, p, 'mount_pick');
    expect(p.mount).toBe('snow_reindeer');
    // won in the saddle (my turret got it): I stay on the one I ride
    p.stats.kill_fox = 99;
    p.riding = true;
    hunt(w, p, 'fox');
    expect(p.mounts).toEqual(['snow_reindeer', 'bear', 'fox']);
    expect(p.mount).toBe('snow_reindeer');
    act(w, p, 'mount');
    expect(p.riding).toBe(false);
    // no tame animals roam about, and the old saddle tames nothing
    expect([...w.creatures.values()].some((q) => q.type === 'mount_elk')).toBe(false);
    expect(ITEMS.saddle.tool).toBeUndefined();
    expect(SHOPS.filo.sells?.some((l) => l.id === 'saddle') ?? false).toBe(false);
  });

  it('others see which animal someone rides, and only while they ride it', () => {
    const { w, p } = setup();
    meadow(w, p);
    p.mounts = ['fox', 'wolf'];
    p.mount = 'wolf';
    const other = w.addPlayer({ name: '이웃', skin: 'player_orange', pid: 'test-2' });
    other.x = p.x + 40;
    other.y = p.y;
    const seen = () => w.snapshotFor(other).ents.find((e) => e.id === p.id)!;
    expect(seen().mt).toBeUndefined();
    act(w, p, 'mount');
    expect(seen().mt).toBe('wolf');
    act(w, p, 'mount_pick', { id: 'fox' });
    expect(seen().mt).toBe('fox');
    act(w, p, 'mount');
    expect(seen().mt).toBeUndefined();
  });

  it('every one of them is faster than running on foot, and costs no energy', () => {
    const far = (mount: string) => {
      const { w, p } = setup();
      w.creatures.clear();
      meadow(w, p);
      p.mounts = [...MOUNTS];
      if (mount) {
        p.mount = mount;
        p.riding = true;
      }
      const [x, e] = [p.x, p.energy];
      for (let k = 0; k < 10; k++) {
        p.input.mx = 1;
        p.input.my = 0;
        p.input.run = true;
        w.step(TICK_DT);
      }
      return { gone: p.x - x, used: e - p.energy };
    };
    const foot = far('');
    for (const id of MOUNTS) {
      const ride = far(id);
      expect(ride.gone, id).toBeGreaterThan(foot.gone * 1.2);
      expect(ride.gone, id).toBeLessThanOrEqual(MOUNT_SPEED * TICK_DT * 10 + 0.01);
      expect(ride.used, id).toBeLessThan(foot.used);
    }
  });

  it('gets off at a door, in the water and on dying, and cannot get on there', () => {
    const { w, p } = setup();
    w.creatures.clear();
    meadow(w, p);
    p.mounts = ['bear'];
    p.mount = 'bear';
    act(w, p, 'mount');
    expect(p.riding).toBe(true);
    // into a sauna
    const home = { x: p.x, y: p.y };
    const sauna: Struct = { id: w.newId(), kind: 'sauna', x: p.x, y: p.y - 60, rot: 0, owner: p.pid, ownerName: p.name, team: p.team, hp: 500, maxHp: 500 };
    w.addStruct(sauna);
    p.y = sauna.y + 50;
    act(w, p, 'enter', { id: sauna.id });
    expect(p.inside).toBe(sauna.id);
    expect(p.riding).toBe(false);
    act(w, p, 'mount');
    expect(p.riding).toBe(false);
    act(w, p, 'exit');
    act(w, p, 'mount');
    expect(p.riding).toBe(true);
    // into the sea
    const t = w.map.tiles.findIndex((v) => v === TT.DEEP);
    p.x = ((t % w.map.w) + 0.5) * TILE;
    p.y = (Math.floor(t / w.map.w) + 0.5) * TILE;
    w.step(TICK_DT);
    expect(p.riding).toBe(false);
    act(w, p, 'mount');
    expect(p.riding).toBe(false);
    // and the animal is still mine
    p.x = home.x;
    p.y = home.y;
    w.step(TICK_DT);
    act(w, p, 'mount');
    expect(p.riding).toBe(true);
    w.killPlayer(p, 'kill', null);
    expect(p.riding).toBe(false);
    act(w, p, 'mount');
    expect(p.riding).toBe(false);
    expect(p.mounts).toEqual(['bear']);
  });

  it('the animals are saved; older saves keep theirs, and a hundred hunted before now count', () => {
    const { w, p } = setup();
    p.mounts = ['fox', 'wolf'];
    p.mount = 'wolf';
    const save = w.savePlayer(p);
    expect(save.mounts).toEqual(['fox', 'wolf']);
    expect(save.mount).toBe('wolf');
    const load = (s: Partial<typeof save>) => {
      const w2 = createWorld({ ...DEFAULT_CONFIG });
      w2.saves.set('test-1', { ...save, mounts: undefined, mount: undefined, stats: {}, ...s });
      const q = w2.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
      return [q.mounts, q.mount];
    };
    // (an animal it does not know is dropped)
    expect(load({ mounts: ['fox', 'wolf', 'dragon'], mount: 'wolf' })).toEqual([['fox', 'wolf'], 'wolf']);
    expect(load({ mounts: ['fox', 'wolf'], mount: 'dragon' })).toEqual([['fox', 'wolf'], 'fox']);
    // older saves: the riding reindeer, and what was sold as a pet
    expect(load({ hasMount: true })).toEqual([['snow_reindeer'], 'snow_reindeer']);
    expect(load({ hasMount: true, pets: ['bear', 'reindeer'], pet: 'bear' })).toEqual([['snow_reindeer', 'bear'], 'snow_reindeer']);
    expect(load({ pets: ['bear', 'hare'], pet: 'hare' })).toEqual([['bear', 'hare'], 'hare']);
    expect(load({ pets: ['bear', 'hare'], pet: '' })).toEqual([['bear', 'hare'], 'bear']);
    // hunted a hundred of before the rule was this one
    expect(load({ stats: { kill_wolf: 140, kill_boar: 100, kill_fox: 99, kill_duck: 300 } })).toEqual([['boar', 'wolf'], 'boar']);
    expect(load({ pets: ['bear'], pet: 'bear', stats: { kill_bear: 112, kill_wolf: 100 } })).toEqual([['bear', 'wolf'], 'bear']);
    // the plain reindeer is gone: won or hunted, it is a snow reindeer
    expect(load({ mounts: ['fox', 'reindeer'], mount: 'reindeer' })).toEqual([['fox', 'snow_reindeer'], 'snow_reindeer']);
    expect(load({ mounts: ['reindeer', 'snow_reindeer'], mount: 'reindeer' })).toEqual([['snow_reindeer'], 'snow_reindeer']);
    expect(load({ stats: { kill_reindeer: 60, kill_snow_reindeer: 40 } })).toEqual([['snow_reindeer'], 'snow_reindeer']);
    expect(load({})).toEqual([[], '']);
  });

  it('nothing in the game speaks of pets or of buying a mount', () => {
    const words = [
      ...Object.values(ITEMS).flatMap((i) => [i.name, i.desc ?? '']),
      ...Object.values(SHOPS).flatMap((q) => [q.name, q.greet ?? '']),
      ...Object.values(TALK).flat(),
    ];
    expect(words.filter((t) => t.includes('펫') || t.includes('탈것'))).toEqual([]);
  });

  it('picks the right Korean particle', () => {
    expect(josa('곰', '이', '가')).toBe('곰이');
    expect(josa('여우', '이', '가')).toBe('여우가');
    expect(josa('늑대', '을', '를')).toBe('늑대를');
  });
});

describe('house shops', () => {
  /** A house of mine on open, flat grass, with me standing in front of it. */
  function withHouse() {
    const { w, p } = setup();
    let spot = { x: 0, y: 0 };
    for (const n of w.map.nodes) {
      if (n.kind !== 'oak') continue;
      const x = n.x + 140;
      const y = n.y;
      const flat = [60, 100, 130].every((dy) => Math.abs(standHeight(w.map, x, y) - standHeight(w.map, x, y + dy)) < 0.3);
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 260) && w.map.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 15 * 32)
        && !w.blocked(x, y, 70, p) && !w.blocked(x, y + 100, 40, p) && w.tileAt(x, y) === 3 && w.tileAt(x, y + 100) === 3 && flat) {
        spot = { x, y };
        break;
      }
    }
    expect(spot.x).toBeGreaterThan(0);
    const h = { id: w.newId(), kind: 'tent', x: spot.x, y: spot.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', floors: 1, color: '#2f6fb5', power: 'none', wood: 60 } as Struct['house'] } as Struct;
    w.addStruct(h);
    p.x = spot.x;
    p.y = spot.y + 130;
    const slot = (id: string) => p.inv.findIndex((x) => x?.id === id);
    const place = () => w.handle(p.id, { t: 'act', a: 'place', slot: slot('shop_counter'), x: spot.x, y: spot.y + 100, rot: 0 });
    const upgrade = () => w.handle(p.id, { t: 'act', a: 'house', id: h.id, op: 'upgrade', what: 'shop' });
    return { w, p, h, spot, slot, place, upgrade };
  }
  const counters = (w: ReturnType<typeof setup>['w']) => [...w.structs.values()].filter((s) => s.kind === 'shop_counter');

  it('the upgrade hands over a counter, which goes up only in front of a house with the upgrade, one per house', () => {
    const { w, p, h, slot, place, upgrade } = withHouse();
    // without the upgrade, a counter can't go up
    w.give(p, 'shop_counter', 1);
    place();
    expect(counters(w)).toEqual([]);
    p.inv[slot('shop_counter')] = null;
    // nor the upgrade without the materials
    upgrade();
    expect(h.house!.shop).toBeFalsy();
    w.give(p, 'plank', 40);
    w.give(p, 'metal_parts', 10);
    w.give(p, 'bulb', 2);
    upgrade();
    expect(h.house!.shop).toBe(true);
    expect(count(p.inv, 'plank') + count(p.inv, 'metal_parts') + count(p.inv, 'bulb')).toBe(0);
    expect(count(p.inv, 'shop_counter')).toBe(1);
    // up in front of the house: a counter selling 16 lines
    place();
    expect(counters(w).length).toBe(1);
    const c = counters(w)[0];
    expect(c.vend).toEqual({ sells: [], buys: [], escrow: 0 });
    expect(vendMax(c)).toBe(16);
    expect(shopCounterOf(w, h)?.id).toBe(c.id);
    // one per house; and no second one handed out while it stands
    upgrade();
    expect(count(p.inv, 'shop_counter')).toBe(0);
    w.give(p, 'shop_counter', 1);
    w.handle(p.id, { t: 'act', a: 'place', slot: slot('shop_counter'), x: h.x + 70, y: h.y + 110, rot: 0 });
    expect(counters(w).length).toBe(1);
  });

  it('sells up to 16 lines while the owner is away; the takings wait in the counter; visitors stay outside', () => {
    const { w, p, h, place, slot } = withHouse();
    h.house!.shop = true;
    w.give(p, 'shop_counter', 1);
    place();
    const c = counters(w)[0];
    w.give(p, 'apple', 20);
    for (let k = 0; k < 17; k++) w.handle(p.id, { t: 'act', a: 'vend', id: c.id, op: 'list', slot: slot('apple'), n: 1, price: 30 });
    expect(c.vend!.sells.length).toBe(16);
    expect(count(p.inv, 'apple')).toBe(4);
    // a counter takes no buy orders
    p.mk = 1000;
    w.handle(p.id, { t: 'act', a: 'vend', id: c.id, op: 'order', item: 'wood', n: 2, price: 5 });
    expect(c.vend!.buys).toEqual([]);
    expect(p.mk).toBe(1000);
    // the owner goes away; a visitor sees the shop, buys, and is not let into the house
    w.removePlayer(p.id);
    const b = w.addPlayer({ name: '손님', skin: 'player_orange', pid: 'test-2' });
    b.x = c.x;
    b.y = c.y + 40;
    b.mk = 500;
    b.events = [];
    w.handle(b.id, { t: 'act', a: 'open', kind: 'struct', id: c.id });
    const ui = b.events.find((e) => e.k === 'ui') as { ui: string; data: { shop: boolean; max: number; owner: string } } | undefined;
    expect(ui?.ui).toBe('vend');
    expect(ui?.data).toMatchObject({ shop: true, max: 16, owner: '테스터' });
    w.handle(b.id, { t: 'act', a: 'vend', id: c.id, op: 'buy', idx: 0, n: 1 });
    w.handle(b.id, { t: 'act', a: 'vend', id: c.id, op: 'buy', idx: 0, n: 1 });
    expect(count(b.inv, 'apple')).toBe(2);
    expect(b.mk).toBe(440);
    expect(c.earned).toBe(60);
    expect(b.inside).toBe(0);
    // back again: the takings are collected from the counter
    const o = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
    o.x = c.x;
    o.y = c.y + 40;
    const mk0 = o.mk;
    w.handle(o.id, { t: 'act', a: 'vend', id: c.id, op: 'collect' });
    expect(o.mk).toBe(mk0 + 60);
    expect(c.earned).toBe(0);
  });

  it("can't be broken, sold or taken apart; picked up, its goods come off and the takings come along; a lost one is handed out again", () => {
    const { w, p, h, place, upgrade, slot } = withHouse();
    h.house!.shop = true;
    w.give(p, 'shop_counter', 1);
    place();
    const c = counters(w)[0];
    damageStruct(w, c, 99999, null);
    expect(w.structs.has(c.id)).toBe(true);
    expect(partsOf('shop_counter')).toEqual([]);
    w.give(p, 'apple', 3);
    w.handle(p.id, { t: 'act', a: 'vend', id: c.id, op: 'list', slot: slot('apple'), n: 3, price: 10 });
    c.earned = 75;
    const mk0 = p.mk;
    w.handle(p.id, { t: 'act', a: 'pickup', id: c.id });
    expect(w.structs.has(c.id)).toBe(false);
    expect(p.mk).toBe(mk0 + 75);
    expect(count(p.inv, 'shop_counter')).toBe(1);
    // lost (not up, not in the bag): the upgrade hands out a new one, free
    p.inv[slot('shop_counter')] = null;
    upgrade();
    expect(count(p.inv, 'shop_counter')).toBe(1);
  });
});

describe('taking things apart, and where bulbs come from', () => {
  const made = RECIPES.filter((r) => r.station !== 'cook');

  it('never gives back more than went in, however many are made at a time', () => {
    for (const r of made) {
      for (const x of partsOf(r.out)) {
        const input = r.inputs.find((i) => i.id === x.id);
        expect(input, `${r.out}: ${x.id} was never put in`).toBeDefined();
        expect(x.n * r.outN, `${r.out}: ${x.id}`).toBeLessThanOrEqual(input!.n);
      }
    }
    // three hot packs from one fuel and one tarp used to give three of each
    for (const id of ['hot_pack', 'sulfur_pack', 'arrow_box']) expect(partsOf(id)).toEqual([]);
  });

  it('is never a way to make money: nothing on sale is worth more in parts', () => {
    const price = new Map<string, number>();
    for (const s of Object.values(SHOPS)) for (const l of s.sells ?? []) price.set(l.id, Math.min(price.get(l.id) ?? Infinity, l.price / (l.qty ?? 1)));
    for (const [id, cost] of price) {
      const worth = partsOf(id).reduce((sum, x) => sum + storeWorth(x.id) * 0.35 * 1.15 * x.n, 0);
      expect(worth, id).toBeLessThan(cost);
      // nor a cheap way to parts that a shop sells
      const inShop = partsOf(id).reduce((sum, x) => sum + (price.get(x.id) ?? 0) * x.n, 0);
      expect(inShop, id).toBeLessThanOrEqual(cost);
    }
  });

  it('bulbs are sold nowhere; crates hold them and lamps give them back whole', () => {
    for (const s of Object.values(SHOPS)) {
      expect((s.sells ?? []).some((l) => l.id === 'bulb'), s.name).toBe(false);
      expect((s.trades ?? []).some((t) => t.get.some((g) => g.id === 'bulb')), s.name).toBe(false);
    }
    expect([...MYSTERY_POOL, ...TRAVELER_POOL]).not.toContain('bulb');
    const perCrate = (type: string) => {
      const t = LOOT[type];
      const all = t.entries.reduce((sum, e) => sum + e.w, 0);
      const one = t.entries.reduce((sum, e) => sum + (e.w / all) * ((e.min + e.max) / 2) * (e.id === 'bulb' ? 1 : partsOf(e.id).find((x) => x.id === 'bulb')?.n ?? 0), 0);
      return one * ((t.rolls[0] + t.rolls[1]) / 2);
    };
    for (const type of ['common', 'military']) {
      expect(perCrate(type), type).toBeGreaterThan(1 / 8);
      expect(perCrate(type), type).toBeLessThan(1 / 4);
    }
    expect(perCrate('orange')).toBeGreaterThan(1 / 3);
    expect(partsOf('lamp_post')).toContainEqual({ id: 'bulb', n: 1 });
    expect(partsOf('village_lamp')).toContainEqual({ id: 'bulb', n: 2 });
    expect(ITEMS.bulb.desc).toMatch(/상자.*분해/);
  });

  it('at the disassembler a lamp turns into its bulb; what gives nothing stays in the bag', () => {
    const { w, p } = setup();
    w.addStruct({ id: w.newId(), kind: 'disassembler', x: p.x + 30, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct);
    w.give(p, 'lamp_post', 1);
    w.give(p, 'hot_pack', 3);
    w.give(p, 'seed_wheat', 2);
    for (const id of ['lamp_post', 'hot_pack', 'seed_wheat']) w.handle(p.id, { t: 'act', a: 'disassemble', slot: p.inv.findIndex((s) => s?.id === id) });
    expect([count(p.inv, 'lamp_post'), count(p.inv, 'bulb'), count(p.inv, 'solar_panel'), count(p.inv, 'plank')]).toEqual([0, 1, 1, 1]);
    expect([count(p.inv, 'hot_pack'), count(p.inv, 'seed_wheat')]).toEqual([3, 2]);
  });
});

describe('paint on furniture', () => {
  const thing = (w: ReturnType<typeof setup>['w'], p: ReturnType<typeof setup>['p'], kind: string) => {
    const s = { id: w.newId(), kind, x: p.x + 40, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100 } as Struct;
    w.addStruct(s);
    return s;
  };
  const use = (w: ReturnType<typeof setup>['w'], p: ReturnType<typeof setup>['p'], s: Struct, paint: string) =>
    w.handle(p.id, { t: 'act', a: 'paint', id: s.id, slot: p.inv.findIndex((x) => x?.id === paint) });

  it('everything that takes paint can be placed, and the picture knows what to colour', () => {
    // these are built in their colour, the rest by what the coat covers
    const built = new Set(['fence', 'fence_mint', 'fence_blush', 'gate', 'lock_door', 'stone_wall', 'vending']);
    for (const id of PAINTABLE) {
      expect(ITEMS[id]?.place, id).toBe(id);
      expect(built.has(id) || !!PAINT_AREA[id], id).toBe(true);
    }
    for (const id of Object.keys(PAINT_AREA)) expect(PAINTABLE.has(id), id).toBe(true);
    // a bench's boards take it, its iron does not; a planter's soil stays soil
    const cover = (id: string, hex: string) => paintCover(PAINT_AREA[id], ...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));
    expect([cover('bench', '#b95823'), cover('bench', '#4f4f54')]).toEqual([1, 0]);
    expect(cover('planter', '#b2581d')).toBeGreaterThan(0.9);
    expect(cover('planter', '#4b1e0a')).toBe(0);
  });

  it('one coat uses one paint and the piece keeps its colour', () => {
    const { w, p } = setup();
    const s = thing(w, p, 'sofa');
    w.give(p, 'paint_blush', 2);
    w.give(p, 'paint_mint', 1);
    use(w, p, s, 'paint_mint');
    expect([s.color, count(p.inv, 'paint_mint'), count(p.inv, 'paint_blush')]).toEqual([ITEMS.paint_mint.paint, 0, 2]);
    use(w, p, s, 'paint_blush');
    expect([s.color, count(p.inv, 'paint_blush')]).toEqual([ITEMS.paint_blush.paint, 1]);
    // the same colour again: nothing is used up
    use(w, p, s, 'paint_blush');
    expect(count(p.inv, 'paint_blush')).toBe(1);
  });

  it('what a coat would not show on takes no paint', () => {
    const { w, p } = setup();
    w.give(p, 'paint_blush', 5);
    for (const kind of ['mini_turret', 'auto_defender', 'marksman', 'trimmed_bush', 'bonfire', 'shop_counter', 'boat']) {
      const s = thing(w, p, kind);
      use(w, p, s, 'paint_blush');
      expect(s.color, kind).toBeUndefined();
    }
    expect(count(p.inv, 'paint_blush')).toBe(5);
  });
});

describe('selling to a shop', () => {
  it('the window shows exactly what the shop pays, for one and for a whole stack, also after the price has fallen', () => {
    const { w, p } = setup();
    const at = w.map.npcs.find((n) => SHOPS[n.shop]?.special === 'general')!;
    p.x = at.x;
    p.y = at.y;
    p.inv = p.inv.map(() => null);
    w.give(p, 'metal_scrap', 50);
    w.give(p, 'pearl', 10);
    type Quote = { id: string; price: number; demand: number };
    const seen: Quote[][] = [];
    const emitTo = w.emitTo.bind(w);
    w.emitTo = (q, e) => {
      if (e.k === 'ui' && (e as { ui?: string }).ui === 'shop') seen.push(((e as { data: { mine: Quote[] } }).data).mine);
      emitTo(q, e);
    };
    w.handle(p.id, { t: 'act', a: 'open', kind: 'shop', shop: at.shop, x: at.x, y: at.y });
    const slot = (id: string) => p.inv.findIndex((x) => x?.id === id);
    const paid = (id: string, n: number) => {
      const quote = seen.at(-1)!.find((x) => x.id === id)!;
      const shown = n === 1 ? quote.price : sellTotal(quote.price, quote.demand, n).total;
      const before = p.mk;
      w.handle(p.id, { t: 'act', a: 'sell', shop: at.shop, x: at.x, y: at.y, slot: slot(id), n });
      return [p.mk - before, shown];
    };
    for (const [id, n] of [['metal_scrap', 20], ['metal_scrap', 1], ['metal_scrap', 29], ['pearl', 1], ['pearl', 9]] as [string, number][]) {
      const [got, shown] = paid(id, n);
      expect(got, `${n} ${id}`).toBe(shown);
      expect(got).toBeGreaterThan(0);
    }
    expect([count(p.inv, 'metal_scrap'), count(p.inv, 'pearl')]).toEqual([0, 0]);
  });
});

describe('what people say, errands and place names', () => {
  it('shops do not promise what they do not do', () => {
    // the kitchen wants its fish raw, the farm its berries as they are
    for (const b of SHOPS.kitchen.buys!) expect(ITEMS[b.id].cat, b.id).toBe('fish');
    expect(TALK.kitchen.join()).toContain('굽지 말고');
    for (const b of SHOPS.farm_a.buys!) expect(ITEMS[b.id].cat, b.id).not.toBe('cooked');
    const top = [...SHOPS.farm_a.buys!].sort((a, b) => b.price - a.price)[0].id;
    expect(TALK.farm_a.join()).toContain(ITEMS[top].name);
    // anyone may buy the chef's hat: no compendium asked
    expect(SHOPS.chef.sells!.some((l) => l.id === 'hat_chef')).toBe(true);
    expect(SHOPS.chef.require).toBeUndefined();
    expect(TALK.chef.join()).not.toContain('도감을 다');
    // one price for one thing
    const crossbow = Object.values(SHOPS).flatMap((d) => (d.sells ?? []).filter((l) => l.id === 'crossbow').map((l) => l.price));
    expect(crossbow.length).toBeGreaterThan(1);
    expect(new Set(crossbow).size).toBe(1);
    // both coloured fences can be made
    for (const id of ['fence_mint', 'fence_blush']) expect(RECIPES.some((x) => x.out === id), id).toBe(true);
    expect([isPerson('soldier'), isPerson('soldier_boss'), isPerson('wolf'), isPerson('ghost')]).toEqual([true, true, false, false]);
  });

  it('fuel runs as long as its description says', () => {
    const { w, p } = setup();
    const s = { id: w.newId(), kind: 'portable_gen', x: p.x + 40, y: p.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 100, maxHp: 100, fuelUntil: 0 } as Struct;
    w.addStruct(s);
    w.give(p, 'fuel', 1);
    w.handle(p.id, { t: 'act', a: 'fuelGen', id: s.id });
    expect((s.fuelUntil! - w.time) / 3600).toBeCloseTo(1, 1);
    expect(ITEMS.fuel.desc).toContain('휴대용 발전기는 1통에 1시간');
    expect(ITEMS.fuel.desc).not.toContain('전기톱');
  });

  it('an errand to find someone comes from somebody else, and he hears the report', () => {
    const { w, p } = setup();
    // every such errand is handed out by a shop on the map that is not the one to be found
    for (const [id, def] of Object.entries(QUESTS)) {
      for (const o of def.objectives) {
        if (o.type !== 'talk') continue;
        expect(def.giver, id).not.toBe(o.npc);
        expect(SHOPS[def.giver].quests, id).toContain(id);
        expect(w.map.npcs.some((n) => n.shop === def.giver), id).toBe(true);
      }
      expect(SHOPS[def.report ?? def.giver].quests, id).toContain(id);
    }
    type Shop = { shop: string; quests: { id: string; active: boolean; done: boolean }[]; trades: unknown[] };
    const seen: Shop[] = [];
    const emitTo = w.emitTo.bind(w);
    w.emitTo = (q, e) => {
      if (e.k === 'ui' && (e as { ui?: string }).ui === 'shop') seen.push((e as { data: Shop }).data);
      emitTo(q, e);
    };
    const visit = (shop: string) => {
      const n = w.map.npcs.find((x) => x.shop === shop)!;
      p.x = n.x + 20;
      p.y = n.y;
      w.handle(p.id, { t: 'act', a: 'open', kind: 'shop', shop, x: n.x, y: n.y });
      return { win: seen.at(-1)!, at: { shop, x: n.x, y: n.y } };
    };
    // the hermit himself has no errand to give, and will not trade yet
    const first = visit('hermit');
    expect([first.win.shop, first.win.quests.length, first.win.trades.length]).toEqual(['hermit', 0, 0]);
    w.handle(p.id, { t: 'act', a: 'quest', op: 'accept', id: 'hermit', ...first.at });
    expect(p.quests.some((q) => q.id === 'hermit')).toBe(false);
    // the ore buyer at the port sends you up the mountain
    const port = visit('minerals');
    expect(port.win.quests.map((q) => q.id)).toContain('hermit');
    w.handle(p.id, { t: 'act', a: 'quest', op: 'accept', id: 'hermit', ...port.at });
    expect(p.quests.some((q) => q.id === 'hermit')).toBe(true);
    // finding him is enough: the report is made on the spot and he trades
    visit('hermit');
    const top = visit('hermit');
    expect(top.win.quests).toEqual([{ id: 'hermit', active: true, done: true }]);
    w.handle(p.id, { t: 'act', a: 'quest', op: 'turnin', id: 'hermit', ...top.at });
    expect(p.questsDone).toContain('hermit');
    expect(count(p.inv, 'mystery_bag')).toBe(1);
    expect(visit('hermit').win.trades.length).toBe(SHOPS.hermit.trades!.length);
  });

  it('a port goes by its own name, and every named place can be entered', () => {
    const { w, p } = setup();
    const named = (tx: number, ty: number) => regionAt(w.map.regions, tx * TILE, ty * TILE)?.name;
    const ore = w.map.npcs.find((n) => n.shop === 'minerals')!;
    const hermit = w.map.npcs.find((n) => n.shop === 'hermit')!;
    expect(named(ore.x / TILE, ore.y / TILE)).toBe('채굴섬 항구');
    expect(named(hermit.x / TILE, hermit.y / TILE)).toBe('은둔자의 산');
    expect(named(753, 421)).toBe('군사섬 항구');
    for (const r of w.map.regions) {
      let found = false;
      for (let ring = 0; ring < 8 && !found; ring++) for (let k = 0; k < 24 && !found; k++) {
        const d = (r.r * 0.98 * ring) / 7;
        const a = (k / 24) * Math.PI * 2;
        found = regionAt(w.map.regions, r.x + Math.cos(a) * d, r.y + Math.sin(a) * d) === r;
      }
      expect(found, r.id).toBe(true);
    }
    // and the game itself says so when you get there
    const port = w.map.regions.find((r) => r.id === 'military')!;
    const spot = w.map.npcs.find((n) => Math.hypot(n.x - port.x, n.y - port.y) < port.r)!;
    p.x = spot.x + 24;
    p.y = spot.y + 40;
    for (let i = 0; i < 12; i++) w.step();
    expect(p.region).toBe('military');
  });
});

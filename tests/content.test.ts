// Content added after the first release rounds: fish sizes and records,
// the shipwreck event, friends and teams, pets, house shops, the auction
// board and the regional ecosystems.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { dayKey } from '../src/shared/sim/daily';
import { createWorld } from '../src/shared/sim';
import { SURFACE_H, TICK_DT, TILE } from '../src/shared/constants';
import { FISH, ITEMS } from '../src/shared/data/items';
import { Rng } from '../src/shared/rng';
import { FISH_SIZE, beats, fmtSize, fmtWeight, rollFishSize } from '../src/shared/sim/fishsize';
import { fishRecords } from '../src/shared/sim/actions';
import { TEAM_MAX, peopleView, teamRoster } from '../src/shared/sim/social';
import { WRECK_LOCK, WRECK_STAY, findWreckSpot, hitsWreck, placeName } from '../src/shared/sim/wreck';
import { LOOT } from '../src/shared/data/progress';
import { Biome, T as TT, isWaterTile } from '../src/shared/world/mapgen';

function setup(bots = 0) {
  const w = createWorld({ ...DEFAULT_CONFIG, Bots: bots }, undefined, { bots });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
  p.daily = { day: dayKey(), streak: 1, tasks: [] };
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
    const w2 = createWorld({ ...DEFAULT_CONFIG, Bots: 0 }, undefined, { bots: 0 });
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

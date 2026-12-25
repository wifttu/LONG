// A player on open grass with a house of theirs, for the tests about what stands round it.

import { expect } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { TICK_DT } from '../src/shared/constants';
import { createWorld } from '../src/shared/sim';
import { dayKey } from '../src/shared/sim/daily';
import type { HouseData, Struct } from '../src/shared/sim/types';
import { GH_PLOTS } from '../src/shared/sim/walkin';
import { doorOutside } from '../src/shared/sim/world';
import { groundAt } from '../src/shared/world/height';

export const HOUSE: HouseData = { stage: 'house', placedAt: 0, woodIn: 0, wood: 600, color: '', pin: '', shareTeam: true, power: 'none', transmitter: false, solar: false, windmill: false, generator: false, fuelUntil: 0, darkFloor: false, floors: 1 };

/** A player on open grass, a house of theirs, and helpers to set things up round it. */
export function setup(house: Partial<HouseData> = {}) {
  const w = createWorld({ ...DEFAULT_CONFIG });
  const p = w.addPlayer({ name: '테스터', skin: 'player_orange', pid: 'test-1' });
  p.daily = { day: dayKey(), tasks: [] };
  w.creatures.clear();
  // a level meadow with room for a yard
  let at = { x: 0, y: 0 };
  const steps = [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150];
  for (const n of w.map.nodes) {
    if (n.kind !== 'oak') continue;
    const x = n.x + 200, y = n.y;
    const h = groundAt(w.map, x, y);
    if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 300)
      && steps.every((dx) => steps.every((dy) => w.tileAt(x + dx, y + dy) === 3 && groundAt(w.map, x + dx, y + dy) === h && !w.blocked(x + dx, y + dy, 20, p)))) { at = { x, y }; break; }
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

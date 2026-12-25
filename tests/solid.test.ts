import { describe, expect, it } from 'vitest';
import { CLAIM_RADIUS, TICK_DT } from '../src/shared/constants';
import { ITEMS } from '../src/shared/data/items';
import * as combat from '../src/shared/sim/combat';
import { feetZIn } from '../src/shared/sim/los';
import type { Struct } from '../src/shared/sim/types';
import { roomRect, structShape, type World } from '../src/shared/sim/world';
import { HOUSE, setup } from './yard';

/** How big these look from above (px, front towards +y): what one sees is what stops one. */
const LOOKS: Record<string, [number, number]> = { greenhouse: [71, 79], sauna: [60, 54], tent: [66, 40] };

/** A bullet from (x,y) toward (tx,ty): where it was stopped, or null when it flew on. */
function shoot(w: World, x: number, y: number, tx: number, ty: number, more: Record<string, unknown> = {}): { x: number; y: number; sid?: number; hole?: number } | null {
  const p = [...w.players.values()][0];
  w.drainEvents(p);
  const a = Math.atan2(ty - y, tx - x);
  const id = w.newId();
  w.projs.set(id, {
    id, kind: 'bullet', x, y, sx: x, sy: y, vx: Math.cos(a) * 900, vy: Math.sin(a) * 900, owner: -5, ownerPid: '', dmg: 1, range: 330, falloff: 0, radius: 0,
    structDmg: 0, pierce: false, fromCreature: true, item: 'enemy', z: feetZIn(w, x, y, (more.room as number) ?? 0), ...more,
  });
  for (let k = 0; k < 12 && w.projs.has(id); k++) w.step(TICK_DT);
  const hit = w.drainEvents(p).find((e) => e.k === 'fx' && e.fx === 'spark') as { x: number; y: number; sid?: number; hole?: number } | undefined;
  return hit ?? null;
}

describe('buildings are as solid as they look', () => {
  it('the greenhouse, the sauna and the tent keep bodies out up to their corners, whichever way they are turned', () => {
    const { w, p, put, home } = setup();
    w.removeStruct(home.id);
    for (const [kind, [lw, lh]] of Object.entries(LOOKS)) {
      for (let rot = 0; rot < 4; rot++) {
        const s = put(kind, 0, 0, { rot, ...(kind === 'tent' ? { house: { ...HOUSE, stage: 'tent', placedAt: w.time } } : {}) });
        const [hw, hh] = rot % 2 ? [lh / 2, lw / 2] : [lw / 2, lh / 2];
        const sh = structShape(s)!;
        expect(Math.abs(sh.w! / 2 - hw)).toBeLessThan(1.5);
        expect(Math.abs(sh.h! / 2 - hh)).toBeLessThan(1.5);
        for (const [cx, cy] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
          // a body whose edge is 2 px into the outline there is stopped, one 3 px clear of it is not
          const n = Math.hypot(cx, cy);
          const at = (gap: number) => w.structBlocks(s, s.x + cx * hw + (cx / n) * (p.radius + gap), s.y + cy * hh + (cy / n) * (p.radius + gap), p.radius, p);
          expect(at(-2), `${kind} ${rot} ${cx},${cy}`).toBe(true);
          expect(at(3), `${kind} ${rot} ${cx},${cy}`).toBe(false);
        }
        w.removeStruct(s.id);
      }
    }
  });

  it('bullets stop at the outline too, corners as well, and just past it they fly on', () => {
    const { w, put, home, at, p } = setup();
    w.removeStruct(home.id);
    p.x = at.x + 150; p.y = at.y + 110; // out of the way
    for (const [kind, [lw, lh]] of Object.entries(LOOKS)) {
      for (const rot of [0, 1]) {
        const s = put(kind, 0, 0, { rot, ...(kind === 'tent' ? { house: { ...HOUSE, stage: 'tent', placedAt: w.time } } : {}) });
        const [hw, hh] = rot ? [lh / 2, lw / 2] : [lw / 2, lh / 2];
        for (const side of [-1, 1]) {
          // along the front and along the side, a little inside each corner and a little outside it
          for (const [x0, y0, x1, y1, inside] of [
            [-120, side * (hh - 3), 120, side * (hh - 3), true], [side * (hw - 3), -120, side * (hw - 3), 120, true],
            [-120, side * (hh + 4), 120, side * (hh + 4), false], [side * (hw + 4), -120, side * (hw + 4), 120, false],
          ] as [number, number, number, number, boolean][]) {
            const hit = shoot(w, s.x + x0, s.y + y0, s.x + x1, s.y + y1, { range: 230 });
            expect(!!hit, `${kind} ${rot} ${x0},${y0}`).toBe(inside);
            if (!hit) continue;
            expect(hit.sid).toBe(s.id);
            // it stops at the face it met, not somewhere behind it
            const out = Math.max(Math.abs(hit.x - s.x) - hw, Math.abs(hit.y - s.y) - hh);
            expect(Math.abs(out)).toBeLessThan(3);
          }
        }
        w.removeStruct(s.id);
      }
    }
  });

  it('one who comes out of the door stands free in front of it, and one caught inside the outline can walk out of it', () => {
    const { w, p, put, home, enter, act } = setup();
    w.removeStruct(home.id);
    for (const [kind, [lw, lh]] of Object.entries(LOOKS)) {
      for (let rot = 0; rot < 4; rot++) {
        const s = put(kind, 0, 0, { rot, ...(kind === 'tent' ? { house: { ...HOUSE, stage: 'tent', placedAt: w.time } } : {}) });
        enter(s);
        expect(p.inside, `${kind} ${rot}`).toBe(s.id);
        act('exit');
        expect(p.inside).toBe(0);
        expect(w.blocked(p.x, p.y, p.radius, p), `${kind} ${rot}`).toBe(false);
        // the door is in the middle of the front, wherever that faces
        const a = (rot * Math.PI) / 2;
        const front = -Math.sin(a) * (p.x - s.x) + Math.cos(a) * (p.y - s.y);
        const aside = Math.cos(a) * (p.x - s.x) + Math.sin(a) * (p.y - s.y);
        expect(front).toBeGreaterThan(lh / 2 + p.radius);
        expect(front).toBeLessThan(lh / 2 + 34);
        expect(Math.abs(aside)).toBeLessThan(1);
        // (an old save can leave one in a corner that used to be open)
        const [hw, hh] = rot % 2 ? [lh / 2, lw / 2] : [lw / 2, lh / 2];
        p.x = s.x + hw - 4;
        p.y = s.y - hh + 4;
        for (let k = 0; k < 30; k++) {
          p.input.mx = 0.7; p.input.my = -0.7;
          w.step(TICK_DT);
        }
        p.input.mx = p.input.my = 0;
        expect(w.structBlocks(s, p.x, p.y, p.radius, p), `${kind} ${rot} caught`).toBe(false);
        w.removeStruct(s.id);
      }
    }
  });

  it('a row of fences has no gaps for bullets, an open gate has one, and a turret shoots over fences but not over a greenhouse', () => {
    const { w, put, home, at, p } = setup();
    w.removeStruct(home.id);
    p.x = at.x + 150; p.y = at.y + 110;
    const row = [-1, 0, 1].map((i) => put('fence', i * 32, 0));
    for (let dx = -44; dx <= 44; dx += 4) expect(shoot(w, at.x + dx, at.y - 60, at.x + dx, at.y + 60)?.sid, `at ${dx}`).toBeTruthy();
    expect(shoot(w, at.x + 16, at.y - 60, at.x + 16, at.y + 60, { item: 'mini_turret', range: 150 })).toBeNull();
    const gate = put('gate', 96, 0);
    expect(shoot(w, at.x + 96, at.y - 60, at.x + 96, at.y + 60)?.sid).toBe(gate.id);
    gate.open = true;
    expect(shoot(w, at.x + 96, at.y - 60, at.x + 96, at.y + 60, { range: 150 })).toBeNull();
    for (const s of [...row, gate]) w.removeStruct(s.id);
    const g = put('greenhouse', 0, 0);
    expect(shoot(w, at.x + 34, at.y - 100, at.x + 34, at.y + 100, { item: 'mini_turret' })?.sid).toBe(g.id);
  });

  it('what stands in front of a wall is hit, what stands behind it is not', () => {
    const { w, put, home, at, p } = setup();
    w.removeStruct(home.id);
    const g = put('greenhouse', 0, 0);
    const back = -40;
    // right behind the player's back is the glass; shots come from every distance the 45 px steps can fall on
    for (let far = 60; far < 110; far += 7) {
      p.x = at.x; p.y = at.y + back - p.radius - 1;
      p.energy = 100;
      expect(shoot(w, at.x, p.y - far, at.x, at.y, { dmg: 10 })).toBeNull();
      expect(p.energy, `from ${far}`).toBeLessThan(95);
    }
    p.y = at.y - back + p.radius + 1; // on the other side of it
    p.energy = 100;
    expect(shoot(w, at.x, at.y + back - 60, at.x, p.y, { dmg: 10 })?.sid).toBe(g.id);
    expect(p.energy).toBeGreaterThan(98);
  });

  it('standing up on a bench one shoots over the fence, from the ground one does not', () => {
    const { w, p, put, home, at } = setup();
    w.removeStruct(home.id);
    const fence = put('fence', 0, 40, { owner: 'other-1' });
    const fire = () => {
      w.drainEvents(p);
      p.ammo = 5;
      p.input.ax = 0; p.input.ay = 1;
      combat.fireGun(w, p, ITEMS.smg.weapon!, 'smg');
      for (let k = 0; k < 12; k++) w.step(TICK_DT);
      return w.drainEvents(p).some((e) => e.k === 'fx' && e.fx === 'spark' && e.sid === fence.id);
    };
    p.x = at.x; p.y = at.y;
    expect(fire()).toBe(true);
    put('bench', 0, 0);
    p.x = at.x; p.y = at.y;
    expect(fire()).toBe(false);
  });
});

describe('a room stops bullets too', () => {
  it('at its walls in every kind of room, on both floors, and at the stove in the sauna', () => {
    const { w, p, put, home } = setup({ floors: 2 });
    const tent = put('tent', 0, CLAIM_RADIUS * 3, { house: { ...HOUSE, stage: 'tent', placedAt: w.time } });
    const rooms: [Struct, number][] = [[home, home.id], [home, -home.id], [tent, tent.id], [put('greenhouse', 150, 0), 0], [put('sauna', 150, 110), 0]];
    for (const [s, r] of rooms) {
      const room = r || s.id;
      const R = roomRect(s);
      p.inside = room; // (what happens in a room is only seen in it)
      p.x = R.doorX; p.y = R.doorY - 4;
      const [x, y] = [s.x - 20, s.y + 20];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [1, -1], [-1, -1]]) {
        const hit = shoot(w, x, y, x + dx * 50, y + dy * 50, { room, range: 900 });
        const label = `${s.kind} ${room} ${dx},${dy}`;
        expect(hit, label).not.toBeNull();
        expect(hit!.x, label).toBeGreaterThanOrEqual(R.x + 9.9);
        expect(hit!.x, label).toBeLessThanOrEqual(R.x + R.w - 9.9);
        expect(hit!.y, label).toBeGreaterThanOrEqual(R.y + 9.9);
        expect(hit!.hole, label).toBe(2);
      }
    }
    const sauna = rooms[4][0];
    const R = roomRect(sauna);
    p.inside = sauna.id;
    const hit = shoot(w, R.x + 60, R.y + 118, R.x + 200, R.y + 118, { room: sauna.id, range: 900 });
    expect(hit!.x).toBeCloseTo(R.x + 168, 0);
  });
});

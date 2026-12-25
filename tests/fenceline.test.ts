import { describe, expect, it } from 'vitest';
import { FenceLine, gridSlot, taken, type FenceView, type Piece, type Spot } from '../src/client/fenceline';

const TILE = 32;

/** Someone putting up a fence: stands, looks, turns the piece, presses ✔. */
class Builder {
  walls: Piece[] = [];
  line = new FenceLine();
  rot = 0;
  walk = { x: 0, y: 0 };
  constructor(public x = 16, public y = 16, public yaw = 0) {}
  view(): FenceView {
    const look = { x: Math.sin(this.yaw), y: -Math.cos(this.yaw) }; // 0: north, a quarter turn: east
    return {
      aim: { x: this.x + look.x * 56, y: this.y + look.y * 56 }, look, walk: this.walk, me: { x: this.x, y: this.y }, rot: this.rot, walls: this.walls, slot: gridSlot,
      inside: () => true,
      fits: (p, rot) => Math.hypot(p.x - this.x, p.y - this.y) <= 140 && !taken(this.walls, p, rot),
    };
  }
  at() {
    return this.line.at(this.view());
  }
  /** ✔: true when it went down */
  put(): boolean {
    const p = this.at();
    if (Math.hypot(p.x - this.x, p.y - this.y) > 140 || taken(this.walls, p, this.rot)) return false;
    const piece = { ...p, rot: this.rot };
    this.walls.push(piece);
    this.line.placed(piece, this.view());
    return true;
  }
  /** in tiles, as text */
  list = () => this.walls.map((w) => `${w.x / TILE},${w.y / TILE}${w.rot % 2 ? '|' : '-'}`);
  aimGap() {
    const v = this.view();
    const p = this.at();
    return Math.hypot(p.x - v.aim.x, p.y - v.aim.y) / TILE;
  }
}
const ends = (w: Piece): Spot[] => (w.rot % 2 ? [{ x: w.x, y: w.y - 16 }, { x: w.x, y: w.y + 16 }] : [{ x: w.x - 16, y: w.y }, { x: w.x + 16, y: w.y }]);
const looseEnds = (walls: Piece[]) => walls.flatMap(ends).filter((e, _i, all) => all.filter((o) => Math.hypot(o.x - e.x, o.y - e.y) < 1).length === 1);

describe('fence line', () => {
  it('the first piece waits right where the player looks, whichever way', () => {
    for (let yaw = 0; yaw < 6.28; yaw += 0.13) {
      for (let k = 0; k < 9; k++) {
        const b = new Builder(1000 + k * 3.7, 1000 + k * 7.1, yaw);
        for (b.rot = 0; b.rot < 4; b.rot++) {
          const p = b.at();
          const a = b.view().aim;
          expect(Math.abs(p.x - a.x), `yaw ${yaw} rot ${b.rot}`).toBeLessThanOrEqual(16.01);
          expect(Math.abs(p.y - a.y), `yaw ${yaw} rot ${b.rot}`).toBeLessThanOrEqual(16.01);
        }
      }
    }
  });

  it('standing still: ✔ ✔ ✔ makes one straight line without gaps', () => {
    for (const yaw of [0.02, -0.02, 0.6, -0.6, 3.1]) {
      const b = new Builder(16, 16, yaw);
      for (let i = 0; i < 4; i++) expect(b.put()).toBe(true);
      const xs = b.walls.map((w) => w.x / TILE).sort((p, q) => p - q);
      expect(new Set(b.walls.map((w) => w.y)).size).toBe(1);
      expect(xs[3] - xs[0]).toBe(3);
      expect(new Set(xs).size).toBe(4);
      // always on in the same direction
      expect(Math.abs(b.walls[3].x - b.walls[0].x)).toBe(96);
    }
  });

  it('walking beside it while pressing ✔ leaves no gap either, and goes the way they walk', () => {
    for (const dir of [1, -1]) {
      const b = new Builder(16, 16, 0);
      b.walk = { x: dir, y: 0 };
      for (let i = 0; i < 12; i++) {
        expect(b.put()).toBe(true);
        for (let k = 0; k < 8; k++) {
          b.x += dir * 4;
          b.at();
        }
      }
      expect(b.walls[11].x - b.walls[0].x).toBe(dir * 11 * TILE);
      expect(new Set(b.walls.map((w) => w.y)).size).toBe(1);
    }
  });

  it('goes on the way the player looks along it', () => {
    for (const [yaw, dir] of [[0.3, 1], [-0.3, -1], [1.4, 1], [-1.4, -1]]) {
      const b = new Builder(16, 16, yaw);
      b.put();
      expect(Math.sign(b.at().x - b.walls[0].x), `yaw ${yaw}`).toBe(dir);
    }
  });

  it('comes along when the player walks off or turns away', () => {
    for (const go of ['back', 'left', 'right', 'turn', 'turn around']) {
      const b = new Builder(16, 16, 0);
      for (let i = 0; i < 3; i++) b.put();
      const away = -Math.sign(b.walls[2].x - b.walls[0].x);
      for (let k = 0; k < 40; k++) {
        if (go === 'back') b.y += 4;
        if (go === 'left') b.x += away * 4;
        if (go === 'right') b.x -= away * 6;
        if (go === 'turn') b.yaw += (away * Math.PI) / 2 / 40;
        if (go === 'turn around') b.yaw += Math.PI / 40;
        b.at();
      }
      expect(b.aimGap(), go).toBeLessThan(0.8);
      const p = b.at();
      expect(taken(b.walls, p, b.rot), go).toBe(false);
      expect(Math.hypot(p.x - b.x, p.y - b.y), go).toBeLessThan(140);
    }
  });

  it('out of reach at the end of a long line: turning the piece or looking elsewhere brings it back', () => {
    const b = new Builder(16, 16, 0);
    let n = 0;
    while (b.put() && n < 20) n++;
    expect(n).toBeGreaterThan(2); // stopped by the reach
    expect(b.aimGap()).toBeGreaterThan(3);
    b.rot = 1;
    expect(b.aimGap()).toBeLessThan(1.2);
    expect(b.put()).toBe(true);
  });

  it('a pen around the player: three pieces, turn, three pieces... closes by itself', () => {
    for (const spin of [1, -1]) {
      for (const first of ['look', 'piece']) {
        const b = new Builder(16, 16, -0.6 * spin);
        for (let side = 0; side < 4; side++) {
          for (let i = 0; i < 3; i++) {
            expect(b.put(), `spin ${spin} side ${side} piece ${i} ${b.list()}`).toBe(true);
            // it set out the wrong way: 반대쪽
            if (side === 0 && i === 0 && Math.sign(b.at().x - b.walls[0].x) !== spin) b.line.flip(b.view());
          }
          if (first === 'piece') b.rot = (b.rot + 1) % 4;
          for (let k = 0; k < 20; k++) {
            b.yaw += (spin * (side ? Math.PI / 2 : Math.PI / 2 + 0.6)) / 20;
            b.at();
          }
          if (first === 'look') b.rot = (b.rot + 1) % 4;
        }
        expect(b.walls.length).toBe(12);
        expect(looseEnds(b.walls), `spin ${spin} ${first} ${b.list()}`).toEqual([]);
        expect(b.line.active).toBe(false);
      }
    }
  });

  it('after a ring or a gap is closed it does not go on over the pieces', () => {
    const b = new Builder(48, 80, 0);
    b.walls = [{ x: 16, y: 32, rot: 0 }, { x: 80, y: 32, rot: 0 }]; // a gap of one tile between them
    expect(b.at()).toEqual({ x: 48, y: 32 });
    expect(b.put()).toBe(true);
    expect(b.line.active).toBe(false);
    const p = b.at();
    expect(taken(b.walls, p, 0)).toBe(false);
  });

  it('starts from the open end when the first piece joins an older fence', () => {
    const b = new Builder(80, 80, 0);
    b.walls = [{ x: 16, y: 32, rot: 0 }, { x: 48, y: 32, rot: 0 }];
    expect(b.at()).toEqual({ x: 80, y: 32 });
    b.put();
    expect(b.at()).toEqual({ x: 112, y: 32 });
  });

  it('looking right at a fence, it waits at the nearest loose end, not on the fence', () => {
    const b = new Builder(48, 80, 0);
    b.walls = [{ x: 16, y: 32, rot: 0 }, { x: 48, y: 32, rot: 0 }];
    const p = b.at();
    expect(taken(b.walls, p, 0)).toBe(false);
    expect(p).toEqual({ x: 80, y: 32 });
  });

  it('반대쪽 goes to the free end of the whole line, and round the corner the other way', () => {
    const b = new Builder(16, 16, 0.6);
    for (let i = 0; i < 3; i++) b.put();
    const x0 = Math.min(...b.walls.map((w) => w.x));
    b.line.flip(b.view());
    expect(b.at().x).toBe(x0 - 32);
    b.line.flip(b.view());
    const x1 = Math.max(...b.walls.map((w) => w.x));
    expect(b.at().x).toBe(x1 + 32);
    b.rot = 1;
    const up = b.at();
    b.line.flip(b.view());
    const down = b.at();
    expect(down.x).toBe(up.x);
    expect(Math.abs(down.y - up.y)).toBe(32);
  });

  it('whatever the player does, the piece is never on another and never far from the look for long', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let game = 0; game < 40; game++) {
      const b = new Builder(1000 + rnd() * 32, 1000 + rnd() * 32, rnd() * 6.28);
      for (let t = 0; t < 250; t++) {
        const step = rnd();
        if (step < 0.45) {
          const n = 1 + Math.floor(rnd() * 14);
          const dir = rnd() * 6.28;
          for (let k = 0; k < n; k++) {
            b.x += Math.cos(dir) * 4;
            b.y += Math.sin(dir) * 4;
            b.at();
          }
        } else if (step < 0.65) b.yaw += (rnd() - 0.5) * 1.4;
        else if (step < 0.75) b.rot = (b.rot + 1) % 4;
        else b.put();
        const v = b.view();
        const p = b.at();
        // on the grid
        const slot = gridSlot(p.x, p.y, b.rot);
        expect(Math.hypot(slot.x - p.x, slot.y - p.y)).toBeLessThan(0.01);
        const own = gridSlot(v.aim.x, v.aim.y, b.rot);
        // only ever on a fence when the player looks right at it and no end is near
        if (taken(b.walls, p, b.rot)) expect(p).toEqual(own);
      }
      // walks well away: it is where they look
      for (let k = 0; k < 60; k++) {
        b.x += 6;
        b.at();
      }
      expect(b.aimGap()).toBeLessThan(2.01);
      // no two pieces in one place
      expect(new Set(b.list()).size).toBe(b.walls.length);
      expect(looseEnds(b.walls).length).toBeLessThanOrEqual(b.walls.length * 2);
    }
  });
});

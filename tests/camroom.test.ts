import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { camLift, CAM_SEE, CAM_STEEP, caveCut, CLIFF_AHEAD, lensAngle, Lift, lookBehind, tileKey, type HeightAt, type View } from '../src/client/three/camroom';
import { CaveRock } from '../src/client/three/caverock';
import { peekAt, peeking, peekUniforms } from '../src/client/three/peek';
import { toon } from '../src/client/three/toon';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { TILE } from '../src/shared/constants';
import { groundAt, LEVEL_H } from '../src/shared/world/height';
import { generateWorld, isSolidTile, isWaterTile, T } from '../src/shared/world/mapgen';

const PITCH = 0.38;
const DIST = 4.6;
const HEAD = 0.95;
const DEG = 180 / Math.PI;
/** a player standing still at (x, z), the camera set as at the start of the game */
const view = (height: HeightAt, x: number, z: number, yaw = Math.PI / 2, more: Partial<View> = {}): View => {
  const feet = height(x, z);
  return { height, x, z, feet, vx: 0, vz: 0, tx: x, ty: feet + HEAD, tz: z, yaw, pitch: PITCH, dist: DIST, gap: 0.22, ...more };
};
/** flat ground with a wall of this height so far behind a player who looks away from it */
const wall = (at: number, h: number) => view((x) => (x > at ? h : 0), 0, 0);
/** where the lens is, at this angle */
const lens = (v: View, p: number) => ({
  x: v.tx + Math.sin(v.yaw) * Math.cos(p) * v.dist,
  y: v.ty + Math.sin(p) * v.dist,
  z: v.tz + Math.cos(v.yaw) * Math.cos(p) * v.dist,
});
/** Does anything stand between the lens and the player's head? */
const headHidden = (v: View, p: number) => {
  const c = lens(v, p);
  const y = v.feet + 1;
  for (let k = 1; k < 60; k++) {
    const f = k / 60;
    if (v.height(v.x + (c.x - v.x) * f, v.z + (c.z - v.z) * f) > y + (c.y - y) * f) return true;
  }
  return false;
};

describe('the camera behind the player', () => {
  it('stays as the player set it on open ground', () => {
    for (const pitch of [0, 0.38, 1.2]) for (const dist of [2.2, 4.6, 10]) expect(camLift(view(() => 0, 0, 0, 1, { pitch, dist }))).toBe(0);
  });

  it('finds the face of a wall exactly', () => {
    const b = lookBehind((x) => (x > 1.234 ? 3 : 0), 0, 0, 1, 0, 5);
    const i = b.findIndex((v, k) => k % 2 === 1 && v === 3);
    expect(b[i - 1]).toBeCloseTo(1.234, 2);
  });

  it('goes up as a wall comes closer, and the lens is never in it', () => {
    let last = 0;
    for (const at of [7, 6, 5, 4, 3, 2, 1, 0.5, 0.3]) {
      const v = wall(at, 5);
      const p = PITCH + camLift(v);
      expect(p, `${at} tiles from the wall`).toBeGreaterThanOrEqual(last);
      const c = lens(v, p);
      expect(c.x + 0.2 < at || c.y > 5, `${at} tiles from the wall`).toBe(true);
      expect(lensAngle(v, p)).toBeCloseTo(p, 1);
      last = p;
    }
    expect(last).toBeGreaterThan(1.4);
    expect(last).toBeLessThanOrEqual(CAM_STEEP);
    expect(camLift(wall(7, 5))).toBe(0);
  });

  it('looks over a low wall at the player', () => {
    for (const at of [0.4, 0.8, 1.5, 3]) {
      const v = wall(at, LEVEL_H);
      const p = PITCH + camLift(v);
      const c = lens(v, p);
      // the line from the lens to the player's shoulders clears the edge
      const see = CAM_SEE + ((c.y - CAM_SEE) * at) / c.x;
      if (at < c.x) expect(see, `${at} tiles from the wall`).toBeGreaterThan(LEVEL_H);
      expect(headHidden(v, p)).toBe(false);
    }
  });

  /** the same, but it is the land that rises there */
  const land = (v: View): View => ({ ...v, ground: v.height, built: null });

  it('leaves the view as the player set it under a cliff', () => {
    for (const at of [0.3, 0.5, 0.8, 1.2, 1.6, 2, 3, 4, 5]) for (const yaw of [0.6, 1.2, Math.PI / 2, 2.2]) {
      const v = wall(at, LEVEL_H);
      expect(camLift(land({ ...v, yaw })), `${at} tiles from the cliff, yaw ${yaw}`).toBe(0);
      // (over a wall as high it goes up)
      if (at < 2 && yaw === Math.PI / 2) expect(camLift(v)).toBeGreaterThan(0.1);
    }
    // a house on top of it all: looked over as ever
    const house = wall(1, 4);
    expect(camLift({ ...house, ground: () => 0, built: house.height })).toBeCloseTo(camLift(house), 6);
  });

  it('leaves it alone on slopes, up and down, wherever the camera is', () => {
    // three tiles long and one or three wide, up to a wide terrace, with cliffs on both sides
    for (const wide of [1, 3]) {
      const slope: HeightAt = (x, z) => (x >= 3 ? LEVEL_H : x > 0 && Math.abs(z) < wide / 2 ? (x / 3) * LEVEL_H : 0);
      for (let k = 0; k < 8; k++) for (const way of [1, -1]) {
        const lift = new Lift();
        const v = land(view(slope, 0, 0, (k * Math.PI) / 4));
        for (let i = 0; i <= 150; i++) {
          v.x = way > 0 ? -2 + i * 0.06 : 7 - i * 0.06;
          v.vx = way * 3.6;
          v.feet = slope(v.x, 0);
          v.tx += (v.x - v.tx) * (i ? 0.15 : 1);
          v.ty += (v.feet + HEAD - v.ty) * (i ? 0.1 : 1);
          lift.follow(v, 1 / 60);
          expect(lift.up, `${wide} wide, camera ${k * 45}°, ${v.x.toFixed(1)} along`).toBe(0);
        }
      }
    }
  });

  it('goes up only over a cliff two steps high, until the ground shows not too far ahead', () => {
    let last = 9;
    for (const at of [0.35, 1, 2, 3, 4]) {
      const v = land(wall(at, LEVEL_H * 2));
      const p = PITCH + camLift(v);
      const c = lens(v, p);
      if (at < c.x) expect((c.y * (at + CLIFF_AHEAD)) / (c.x + CLIFF_AHEAD), `${at} tiles from the cliff`).toBeGreaterThan(LEVEL_H * 2);
      expect(p).toBeLessThan(0.95);
      expect(p).toBeLessThan(last);
      last = p;
    }
    // the higher it stands over them the more, without a jump: they walk up beside it
    let was = 0;
    for (let h = LEVEL_H; h < LEVEL_H * 2; h += 0.02) {
      const up = camLift(land(wall(1.5, h)));
      expect(up - was, `${h.toFixed(2)} high`).toBeLessThan(0.05);
      expect(up).toBeGreaterThanOrEqual(was - 0.001);
      was = up;
    }
    expect(was).toBeGreaterThan(0.2);
  });

  it('keeps the lens over the ground when it is set low, and only just', () => {
    for (const pitch of [0, 0.06, 0.2]) for (const at of [0.4, 1.5, 3, 4.2]) {
      const v = land({ ...wall(at, LEVEL_H), pitch });
      const p = pitch + camLift(v);
      const c = lens(v, p);
      expect(c.y).toBeGreaterThan(LEVEL_H + 0.29);
      expect(c.y).toBeLessThan(LEVEL_H + 0.36);
      expect(lensAngle(v, p)).toBeCloseTo(p, 3);
    }
  });

  it('goes up and down like a soft spring', () => {
    const l = new Lift();
    let was = 0;
    for (let i = 0; i < 120; i++) {
      l.step(1, 1 / 60);
      expect(l.up).toBeGreaterThanOrEqual(was);
      expect(l.up).toBeLessThanOrEqual(1);
      was = l.up;
    }
    expect(l.up).toBeGreaterThan(0.99);
    for (let i = 0; i < 300; i++) {
      l.step(0, 1 / 60);
      expect(l.up).toBeLessThanOrEqual(was);
      was = l.up;
    }
    expect(l.up).toBe(0);
    // the player tilts the view while the camera is up: the picture holds still until there is nothing left to give
    l.set(0.5);
    l.tilt(0.2);
    expect(l.up).toBeCloseTo(0.3);
    l.tilt(0.7);
    expect(l.up).toBe(0);
  });

  it('comes back down evenly and soon once nothing is in the way', () => {
    for (const pitch of [0.1, PITCH, 0.7]) {
      const l = new Lift();
      l.follow(view((x) => (x > 1.5 ? LEVEL_H * 2 : 0), 0, 0, Math.PI / 2, { pitch }), 1 / 60, true);
      const high = l.up;
      expect(high).toBeGreaterThan(0.3);
      const open = view(() => 0, 0, 0, Math.PI / 2, { pitch });
      let was = high;
      let speed = 0;
      for (let i = 0; i < 120; i++) {
        l.follow(open, 1 / 60);
        const s = (was - l.up) * 60;
        // it never stops or jerks on the way
        expect(s, `frame ${i}`).toBeGreaterThan(0);
        expect(Math.abs(s - speed), `frame ${i}`).toBeLessThan(high * 0.12);
        was = l.up;
        speed = s;
      }
      expect(l.up).toBeLessThan(high * 0.06);
    }
  });

  const map = generateWorld(DEFAULT_CONFIG.Seed);
  const H: HeightAt = (x, z) => Math.max(0, groundAt(map, x * TILE, z * TILE));

  it.each([['ground that makes way', true], ['looking over everything', false]])('glides on a long walk over the main island: no jumps, no lens in the ground, the head in view (%s)', (_, open) => {
    // a steady pseudo-random walk, turning now and then, like a player crossing cliffs and ramps
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dt = 1 / 60;
    const walkable = (x: number, z: number) => {
      const t = map.tiles[Math.floor(z) * map.w + Math.floor(x)];
      return !isWaterTile(t) && !isSolidTile(t);
    };
    let frames = 0;
    let hidden = 0;
    let turned = 0;
    for (let trip = 0; trip < 40; trip++) {
      let x = 0;
      let z = 0;
      do {
        x = 420 + rnd() * 200;
        z = 390 + rnd() * 220;
      } while (!walkable(x, z));
      const yaw = rnd() * Math.PI * 2;
      let dir = rnd() * Math.PI * 2;
      let feet = H(x, z);
      const lift = new Lift();
      const v = view(H, x, z, yaw, open ? { ground: H, built: null } : {});
      lift.set(camLift(v));
      let was = PITCH + lift.up;
      for (let f = 0; f < 60 * 12; f++) {
        if (rnd() < dt / 2) dir += (rnd() - 0.5) * 3;
        const nx = x + Math.sin(dir) * 3.6 * dt;
        const nz = z + Math.cos(dir) * 3.6 * dt;
        // cliffs can be dropped down but not climbed
        if (walkable(nx, nz) && H(nx, nz) - H(x, z) < 0.2) {
          x = nx;
          z = nz;
          v.vx = Math.sin(dir) * 3.6;
          v.vz = Math.cos(dir) * 3.6;
        } else {
          dir += 1.2;
          v.vx = v.vz = 0;
        }
        feet = H(x, z);
        v.x = x;
        v.z = z;
        v.feet = feet;
        v.tx += (x - v.tx) * (1 - Math.exp(-10 * dt));
        v.tz += (z - v.tz) * (1 - Math.exp(-10 * dt));
        v.ty += (feet + HEAD - v.ty) * (1 - Math.exp(-6 * dt));
        lift.follow(v, dt);
        const p = PITCH + lift.up;
        expect(Math.abs(p - was) * DEG, `trip ${trip}, frame ${f}`).toBeLessThan(5);
        const c = lens(v, p);
        expect(H(c.x, c.z), `trip ${trip}, frame ${f}`).toBeLessThan(c.y);
        if (headHidden(v, p)) hidden++;
        turned += Math.abs(p - was);
        was = p;
        frames++;
      }
    }
    // the ground makes way itself (peek.ts): the view hardly ever turns by itself. Else it goes up, so that the head shows
    if (open) expect((turned * DEG) / (frames * dt)).toBeLessThan(1);
    else expect(hidden / frames).toBeLessThan(0.02);
  });
});

describe('ground that makes way for the player', () => {
  it('is drawn with the shaders that leave it out', () => {
    const m = peeking(toon({ vertexColors: true }, 0), true);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.toon;
    const sh = { uniforms: {} as Record<string, unknown>, vertexShader, fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    expect(sh.vertexShader).toContain('vPeekAt = vec4(');
    expect(sh.vertexShader).toMatch(/#include <begin_vertex>\s*if \(uPeek\.w > 0\.0/);
    expect(sh.fragmentShader).toMatch(/void main\(\) \{\s*float peekOff = peeks\(/);
    expect(sh.fragmentShader).toContain('smoothstep(0.0, EDGE, peekOff)');
    for (const k of Object.keys(peekUniforms)) expect(sh.uniforms).toHaveProperty(k);
    expect(new Set([m, peeking(toon({}, 0)), toon({}, 0)].map((q) => q.customProgramCacheKey())).size).toBe(3);
  });

  it('knows the ground around the player, and nothing makes way indoors', () => {
    const map = generateWorld(DEFAULT_CONFIG.Seed);
    const [x, z] = [506.5, 488.6];
    peekAt(map, x, 0.3, z, 1, 0, true);
    const { uPeek, uPeekTo, uPeekOn, uPeekLand } = peekUniforms;
    const { width, data } = uPeekLand.value.image as unknown as { width: number; data: Float32Array };
    /** as the shaders look it up: between the four corners of the tile */
    const high = (px: number, pz: number) => {
      const [tx, tz] = [Math.floor(px), Math.floor(pz)];
      const i = ((tz - uPeekTo.value.z) * width + tx - uPeekTo.value.y) * 4;
      const [u, v] = [px - tx, pz - tz];
      return (data[i] * (1 - u) + data[i + 1] * u) * (1 - v) + (data[i + 3] * (1 - u) + data[i + 2] * u) * v;
    };
    const H = (px: number, pz: number) => groundAt(map, px * TILE, pz * TILE);
    expect(high(506.5, 489.5) - high(506.5, 488.5)).toBeCloseTo(LEVEL_H, 5);
    expect(uPeek.value.w).toBeGreaterThan(0.3);
    expect(uPeekOn.value.toArray().map((q) => +q.toFixed(4))).toEqual([+H(x, z).toFixed(4), 0, 0]);
    // on a slope: the ground under them and which way it rises, and every bit of the land around
    const top = map.ramp.findIndex((r, i) => r > 0 && ((r >> 3) & 3) === 0 && (r & 7) === 2 && i % map.w > 400);
    const [rx, rz] = [(top % map.w) + 1.3, Math.floor(top / map.w) + 0.4];
    peekAt(map, rx, H(rx, rz), rz, 1, 0, true);
    expect(uPeekOn.value.x).toBeCloseTo(H(rx, rz), 5);
    expect(uPeekOn.value.y).toBeCloseTo((H(rx + 0.2, rz) - H(rx - 0.2, rz)) / 0.4, 4);
    expect(uPeekOn.value.y).toBeCloseTo(-LEVEL_H / 3, 4);
    expect(uPeekOn.value.z).toBeCloseTo(0, 5);
    for (let dz = -5; dz <= 5; dz += 0.7) for (let dx = -5; dx <= 5; dx += 0.7) expect(high(rx + dx, rz + dz)).toBeCloseTo(H(rx + dx, rz + dz), 4);
    peekAt(map, x, 0.3, z, 1, 0, false);
    expect(uPeek.value.w).toBe(0);
  });
});

describe('the cave: rock in the way of the camera sinks', () => {
  const map = generateWorld(DEFAULT_CONFIG.Seed);
  const rock = (tx: number, tz: number) => map.tiles[tz * map.w + tx] === T.CLIFF;
  const back = Math.cos(PITCH) * DIST;

  it('takes the wall behind the player away, and leaves the one in front and the rest', () => {
    // a passage four tiles wide, seen from the side: the camera stands in the rock south of it
    const passage = (_: number, tz: number) => tz < 99 || tz > 102;
    const cut = caveCut(passage, 100.5, 100.5, 100.5, 100.5 + back);
    for (const z of [103, 104]) expect(cut.has(tileKey(100, z))).toBe(true);
    for (const k of cut) {
      expect(Math.floor(k / 4096)).toBeGreaterThan(102);
      expect(Math.abs((k % 4096) - 100)).toBeLessThan(8);
    }
    // nothing around: nothing sinks
    expect(caveCut(() => false, 100.5, 100.5, 100.5, 100.5 + back).size).toBe(0);
  });

  it('shows the player wherever they stand in the cave, and never what is well behind them', () => {
    let n = 0;
    let all = 0;
    const cut = new Set<number>();
    for (let ty = 1040; ty < map.h; ty += 3) for (let tx = 0; tx < map.w; tx += 3) {
      if (map.tiles[ty * map.w + tx] !== T.CAVE) continue;
      for (const o of [0.25, 0.5]) for (let k = 0; k < 8; k++) {
        const yaw = (k * Math.PI) / 4 + 0.1;
        const x = tx + o;
        const z = ty + o;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const cx = x + dx * back;
        const cz = z + dz * back;
        caveCut(rock, x, z, cx, cz, cut);
        for (const s of [-0.25, 0, 0.25]) for (let f = 0; f <= 1; f += 0.02) {
          const lx = Math.floor(x + (cx - x) * f + dz * s * (1 - f));
          const lz = Math.floor(z + (cz - z) * f - dx * s * (1 - f));
          if (rock(lx, lz) && !cut.has(tileKey(lx, lz))) throw new Error(`rock at ${lx}, ${lz} hides the player at ${x}, ${z}, yaw ${yaw}`);
        }
        for (const c of cut) {
          const past = -((c % 4096) + 0.5 - x) * dx - (Math.floor(c / 4096) + 0.5 - z) * dz;
          if (past > 1.21) throw new Error(`rock ${past} behind the player at ${x}, ${z} sinks`);
        }
        n++;
        all += cut.size;
      }
    }
    expect(n).toBeGreaterThan(1000);
    // a few blocks at a time, not half the cave
    expect(all / n).toBeLessThan(20);
  });

  it('lets the blocks down quickly and up again gently, and shows the sides of those next to them', () => {
    const c = new CaveRock((_, tz) => tz < 98 || tz > 103, new THREE.Texture());
    const go = (z: number, secs: number, atOnce = false) => {
      for (let t = 0; t < secs; t += 1 / 60) c.update(100.5, z, 100.5, z + back, 1 / 60, atOnce);
    };
    go(98.5, 0.02, true);
    expect(c.at(100, 104)).toBe(0);
    expect(c.sides.geometry.drawRange.count).toBe(0);
    // towards the camera's wall: what is between goes down, soon
    go(100.5, 0.2);
    expect(c.at(100, 104)).toBe(1);
    expect(c.at(100, 97)).toBe(0);
    expect(c.at(112, 104)).toBe(0);
    const drawn = c.sides.geometry.drawRange.count;
    expect(drawn).toBeGreaterThan(0);
    const pos = c.sides.geometry.getAttribute('position');
    for (let i = 0; i < drawn; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    // and back
    go(98.5, 0.1);
    expect(c.at(100, 104)).toBeGreaterThan(0.5);
    go(98.5, 0.5);
    expect(c.at(100, 104)).toBe(0);
    expect(c.sides.geometry.drawRange.count).toBe(0);
  });
});

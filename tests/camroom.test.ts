import { describe, expect, it } from 'vitest';
import { CAM_COMFORT, camAngle, camRoom, lookBehind, type Behind } from '../src/client/three/camroom';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { TILE } from '../src/shared/constants';
import { groundAt, LEVEL_H, standHeight } from '../src/shared/world/height';
import { generateWorld, T } from '../src/shared/world/mapgen';

const PITCH = 0.38;
const WANT = 4.6;
const HEAD = 0.95;
/** flat ground with a wall of this height so far behind the player */
const wall = (at: number, h: number): Behind[] => [lookBehind((x) => (x > at ? h : 0), 0, 0, 1, 0, WANT + 0.6)];

describe('camera room', () => {
  it('stays where the player put it on open ground', () => {
    const open = [lookBehind(() => 0, 0, 0, 1, 0, WANT + 0.6)];
    expect(camAngle(open, PITCH, WANT, HEAD, Infinity, 0.22)).toBe(PITCH);
    expect(camRoom(open, PITCH, WANT, HEAD, Infinity, 0.22)).toBe(WANT);
  });

  it('finds the face of a wall exactly', () => {
    const b = wall(1.234, 3)[0];
    const i = b.findIndex((v, k) => k % 2 === 1 && v === 3);
    expect(b[i - 1]).toBeCloseTo(1.234, 2);
  });

  it('goes up, not into the player, when a wall comes close', () => {
    let last = 0;
    for (const at of [4, 3, 2, 1, 0.5, 0.3]) {
      const w = wall(at, 5);
      const p = camAngle(w, PITCH, WANT, HEAD, 5.15, 0.35);
      const d = camRoom(w, p, WANT, HEAD, 5.15, 0.35);
      expect(d, `${at} tiles from the wall`).toBeGreaterThan(CAM_COMFORT - 0.01);
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
    expect(last).toBeGreaterThan(1.4);
  });

  it('looks over a low cliff, whole player in view', () => {
    const w = wall(0.5, LEVEL_H);
    const p = camAngle(w, PITCH, WANT, HEAD, Infinity, 0.22);
    const d = camRoom(w, p, WANT, HEAD, Infinity, 0.22);
    expect(d).toBe(WANT);
    // the line from the lens to the player's knees clears the edge
    const at = (HEAD - 0.6) + ((d * Math.sin(p) + 0.6) * 0.5) / (d * Math.cos(p));
    expect(at).toBeGreaterThan(LEVEL_H);
  });

  it('never stands in the rock or on top of the player, anywhere in the cave', () => {
    const map = generateWorld(DEFAULT_CONFIG.Seed);
    const H = (x: number, z: number) => groundAt(map, x * TILE, z * TILE);
    const rock = Math.max(...Array.from({ length: map.w }, (_, x) => map.tiles[1117 * map.w + x] === T.CLIFF ? H(x + 0.5, 1117.5) : 0));
    const roof = rock + 0.05;
    let n = 0;
    for (let ty = 1040; ty < map.h; ty += 3) for (let tx = 0; tx < map.w; tx += 3) {
      if (map.tiles[ty * map.w + tx] !== T.CAVE) continue;
      for (const o of [0.25, 0.5]) for (let k = 0; k < 8; k++) {
        const yaw = (k * Math.PI) / 4;
        const [x, z, dx, dz] = [tx + o, ty + o, Math.sin(yaw), Math.cos(yaw)];
        const y = standHeight(map, x * TILE, z * TILE) + HEAD;
        const b = [lookBehind(H, x, z, dx, dz, WANT + 0.6)];
        const p = camAngle(b, PITCH, WANT, y, roof, 0.35);
        const d = camRoom(b, p, WANT, y, roof, 0.35);
        const lens = [x + dx * Math.cos(p) * d, z + dz * Math.cos(p) * d];
        expect(d).toBeGreaterThan(2.5);
        expect(H(lens[0], lens[1])).toBeLessThan(y + Math.sin(p) * d);
        n++;
      }
    }
    expect(n).toBeGreaterThan(1000);
  });
});

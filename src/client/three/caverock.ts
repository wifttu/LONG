// The cave's rock as solid blocks, one a tile. terrain.ts builds their rough
// walls and flat tops; this makes the blocks that stand in the camera's way
// sink into the ground (camroom.ts says which) and draws the bare sides of the
// blocks left standing next to them.

import * as THREE from 'three';
import { toon } from './toon';
import { caveCut, tileKey, type RockAt } from './camroom';
import { T } from '../../shared/world/mapgen';
import { LEVEL_H, baseHeight } from '../../shared/world/height';
import { fbm } from '../../shared/rng';

// Cave walls stand three terraces high on the cave floor (see mapgen.ts). They
// are built in rows at fixed heights and bent by a noise that depends only on
// the world position, so neighbouring faces still meet without cracks. The
// bend is strongest one terrace up and nothing at the floor and the top edge.
export const CAVE_FLOOR_Y = baseHeight(T.CAVE);
const CAVE_TOP_Y = CAVE_FLOOR_Y + 3 * LEVEL_H;
const BEND_H = 2 * LEVEL_H;
export const CAVE_ROWS = [1, 2, 3].map((k) => CAVE_FLOOR_Y + (k * BEND_H) / 4);
export const CAVE_COLS = 3;

export function caveBend(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const h = (y - CAVE_FLOOR_Y) / BEND_H;
  const t = h <= 0.001 || h >= 0.999 ? 0 : Math.sin(Math.PI * h);
  const k = Math.pow(t, 0.6);
  const n1 = fbm(x * 0.8 + y * 0.35, z * 0.8 - y * 0.2, 41, 3) - 0.5;
  const n2 = fbm(x * 0.8 - y * 0.3, z * 0.8 + y * 0.25, 57, 3) - 0.5;
  const n3 = fbm(x * 0.6 + z * 0.4, y * 0.9, 63, 2) - 0.5;
  return out.set(x + n1 * 0.95 * k, y + n3 * 0.5 * k, z + n2 * 0.95 * k);
}

/** The rock inside the blocks: their tops, and their sides where the next one is down. */
const INSIDE = '#463c33';
/** How long a block takes to go down, and to come up again (seconds). */
const DOWN = 0.16;
const UP = 0.4;
/** The texture that says how far down each block is covers this many tiles each way, then starts over. */
const WRAP = 128;
/** Room for this many bare sides, and the points of one. */
const SIDES = 160;
const POINTS = (CAVE_ROWS.length + 1) * CAVE_COLS * 6;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

const soft = (k: number) => k * k * (3 - 2 * k);

/** The side of a block that looks at the tile (tx, tz) from the one next to it (dx, dz), bent like the walls are: points, then normals. */
function bareSide(tx: number, tz: number, dx: number, dz: number): Float32Array {
  const ax = tx + (dx > 0 || dz > 0 ? 1 : 0);
  const az = tz + (dz > 0 || dx < 0 ? 1 : 0);
  const bx = dx ? ax : tx + (dz > 0 ? 0 : 1);
  const bz = dz ? az : tz + (dx > 0 ? 1 : 0);
  const ys = [CAVE_FLOOR_Y, ...CAVE_ROWS, CAVE_TOP_Y];
  const at = (r: number, c: number) => caveBend(ax + ((bx - ax) * c) / CAVE_COLS, ys[r], az + ((bz - az) * c) / CAVE_COLS, new THREE.Vector3());
  const out = new Float32Array(POINTS * 6);
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  let n = 0;
  const tri = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
    u.subVectors(q, p).cross(v.subVectors(r, p)).normalize();
    for (const s of [p, q, r]) {
      s.toArray(out, n * 3);
      u.toArray(out, (POINTS + n) * 3);
      n++;
    }
  };
  for (let r = 0; r + 1 < ys.length; r++) for (let c = 0; c < CAVE_COLS; c++) {
    tri(at(r, c), at(r, c + 1), at(r + 1, c + 1));
    tri(at(r, c), at(r + 1, c + 1), at(r + 1, c));
  }
  return out;
}

export class CaveRock {
  /** the bare sides */
  readonly sides: THREE.Mesh;
  readonly topMat: THREE.Material;
  private down = new Map<number, number>();
  private want = new Set<number>();
  private data = new Uint8Array(WRAP * WRAP);
  private tex = new THREE.DataTexture(this.data, WRAP, WRAP, THREE.RedFormat, THREE.UnsignedByteType);
  private uniform = { value: this.tex };
  private pos = new THREE.BufferAttribute(new Float32Array(SIDES * POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private nor = new THREE.BufferAttribute(new Float32Array(SIDES * POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private uv = new THREE.BufferAttribute(new Float32Array(SIDES * POINTS * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private made = new Map<number, Float32Array>();
  private last = [NaN, NaN, NaN, NaN];

  constructor(private rock: RockAt, map: THREE.Texture) {
    this.tex.needsUpdate = true;
    this.topMat = this.sinking(toon({ color: INSIDE, map }, 0), 'top');
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nor);
    g.setAttribute('uv', this.uv);
    g.setDrawRange(0, 0);
    this.sides = new THREE.Mesh(g, toon({ color: INSIDE, map, side: THREE.DoubleSide }, 0));
    this.sides.frustumCulled = false;
  }

  /** Let what this material draws (its attribute caveTile says of which block) go down with the block, `under` the floor at last. */
  sinking<M extends THREE.Material>(m: M, name: string, under = 0): M {
    const base = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      base.call(m, sh, r);
      sh.uniforms.uCaveDown = this.uniform;
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute vec2 caveTile;\nuniform sampler2D uCaveDown;\nvoid main() {').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y = mix(transformed.y, ${(CAVE_FLOOR_Y - under).toFixed(4)}, texelFetch(uCaveDown, ivec2(caveTile) & ${WRAP - 1}, 0).r);`,
      );
    };
    m.customProgramCacheKey = () => 'cave-' + name;
    return m;
  }

  /** How far down is the block on this tile (0 to 1)? */
  at(tx: number, tz: number): number {
    return soft(this.down.get(tileKey(tx, tz)) ?? 0);
  }

  /** One frame: the player at (x, z), the camera at (cx, cz). `atOnce`: no gliding. */
  update(x: number, z: number, cx: number, cz: number, dt: number, atOnce: boolean) {
    const l = this.last;
    if (atOnce || !(Math.abs(x - l[0]) + Math.abs(z - l[1]) + Math.abs(cx - l[2]) + Math.abs(cz - l[3]) < 0.01)) {
      caveCut(this.rock, x, z, cx, cz, this.want);
      this.last = [x, z, cx, cz];
      for (const k of this.want) if (!this.down.has(k)) this.down.set(k, 0);
    }
    let moved = false;
    for (const [k, d] of this.down) {
      const go = this.want.has(k);
      const tx = k % 4096;
      const tz = Math.floor(k / 4096);
      // (what the lens would be in is gone at once)
      const now = atOnce || (go && Math.hypot(tx + 0.5 - cx, tz + 0.5 - cz) < 1.3);
      const n = go ? (now ? 1 : Math.min(1, d + dt / DOWN)) : now ? 0 : Math.max(0, d - dt / UP);
      if (n === d) continue;
      moved = true;
      if (n) this.down.set(k, n);
      else this.down.delete(k);
      this.data[(tz & (WRAP - 1)) * WRAP + (tx & (WRAP - 1))] = Math.round(soft(n) * 255);
    }
    if (moved) this.redraw();
  }

  /** All of it stands whole again. */
  clear() {
    this.down.clear();
    this.want.clear();
    this.data.fill(0);
    this.last = [NaN, NaN, NaN, NaN];
    this.redraw();
  }

  private redraw() {
    this.tex.needsUpdate = true;
    const P = this.pos.array as Float32Array;
    const N = this.nor.array as Float32Array;
    const U = this.uv.array as Float32Array;
    if (this.made.size > 1200) this.made.clear();
    let n = 0;
    for (const k of this.down.keys()) {
      const tx = k % 4096;
      const tz = Math.floor(k / 4096);
      const mine = this.at(tx, tz);
      DIRS.forEach(([dx, dz], way) => {
        if (n >= SIDES || !this.rock(tx + dx, tz + dz)) return;
        const up = 1 - this.at(tx + dx, tz + dz);
        if (up < 1.004 - mine) return;
        let s = this.made.get(k * 4 + way);
        if (!s) this.made.set(k * 4 + way, (s = bareSide(tx, tz, dx, dz)));
        const at = n * POINTS * 3;
        P.set(s.subarray(0, POINTS * 3), at);
        N.set(s.subarray(POINTS * 3), at);
        for (let i = 0; i < POINTS; i++) {
          const y = CAVE_FLOOR_Y + (P[at + i * 3 + 1] - CAVE_FLOOR_Y) * up;
          P[at + i * 3 + 1] = y;
          U[(n * POINTS + i) * 2] = (P[at + i * 3] + P[at + i * 3 + 2]) * 0.4;
          U[(n * POINTS + i) * 2 + 1] = y * 0.4;
        }
        n++;
      });
    }
    this.sides.geometry.setDrawRange(0, n * POINTS);
    for (const a of [this.pos, this.nor, this.uv]) {
      a.clearUpdateRanges();
      if (!n) continue;
      a.addUpdateRange(0, n * POINTS * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

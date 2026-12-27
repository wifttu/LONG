// Terrain: terraced ground built in chunks (tops, cliff faces, ramps, walls)
// and one animated water surface for the whole archipelago.

import * as THREE from 'three';
import { CAVE_COLS, CAVE_FLOOR_Y, CAVE_ROWS, CaveRock, caveBend } from './caverock';
import { toon } from './toon';
import { peeking } from './peek';
import { Biome, T, isWaterTile, type WorldMap } from '../../shared/world/mapgen';
import { LEVEL_H, SEABED_Y, WATER_Y, baseHeight, tileCorners } from '../../shared/world/height';
import { hash2, fbm } from '../../shared/rng';

export const CHUNK = 16;
/** how high the walls of the map's buildings stand on the ground */
export const WALL_H = 1.5;
/** How far the lava's surface lies below the ground round it (tile units). */
const LAVA_DROP = 0.3;

const TOP: Record<number, string> = {
  [T.GRASS]: '#5cb545', [T.FOREST]: '#4ea63c', [T.SAND]: '#eedc9f', [T.SNOW]: '#f1f5f9', [T.AUTUMN]: '#d98f42', [T.SWAMP]: '#6f8146',
  [T.ROCK]: '#a9a59c', [T.CLIFF]: '#a09a8f', [T.ROAD]: '#caac7a', [T.FLOOR]: '#b78a5c', [T.CONCRETE]: '#adb4b8', [T.CAVE]: '#5d5349',
  [T.ICE]: '#d4ecf8', [T.PLANK]: '#a86f3e', [T.WALL]: '#7b6b5d', [T.ARENA]: '#d0b57f', [T.ASH]: '#5f5853', [T.LAVA]: '#ff7a1a',
};
const SIDE_BY_BIOME: Record<number, string> = {
  [Biome.NORMAL]: '#b59d7e', [Biome.COLD]: '#a7b5c3', [Biome.WARM]: '#bd7c4e', [Biome.SWAMP]: '#76705a', [Biome.CAVE]: '#7a6c5e', [Biome.OCEAN]: '#b59d7e',
  [Biome.VOLCANO]: '#4f4844',
};
/** The volcano's own tops: black sand on its beaches, dark basalt for its rocks. */
const VOLCANO_TOP: Record<number, string> = { [T.SAND]: '#57514c', [T.ROCK]: '#7a726b' };

/** The colour of the ground at tile i, seen from afar. */
export function topColor(m: WorldMap, i: number): string {
  const t = m.tiles[i];
  return (m.biome[i] === Biome.VOLCANO ? VOLCANO_TOP[t] : undefined) ?? TOP[t] ?? TOP[T.GRASS];
}

/** Board stripes for man-made sides: piers, floors, walls. */
function stripeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  let x = 0;
  let k = 0;
  while (x < 128) {
    const w = 6 + ((k * 37) % 9);
    g.fillStyle = `rgba(0,0,0,${0.06 + ((k * 13) % 5) * 0.025})`;
    g.fillRect(x, 0, w, 128);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(x + w - 1, 0, 1, 128);
    x += w;
    k++;
  }
  // soft top highlight
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, 'rgba(255,255,255,0.18)');
  grd.addColorStop(0.15, 'rgba(255,255,255,0)');
  grd.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Cliff faces: layered rock. Wavy strata of uneven thickness, each with a few
 * jagged cracks, soft light and dark patches and speckles; tiles seamlessly
 * and covers 4 x 4 world units. The vertex colour gives each biome its rock.
 */
function cliffTexture(): THREE.Texture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const TAU = Math.PI * 2;
  const bands: number[] = [];
  for (let y = 0, k = 0; y < S; k++) {
    bands.push(y);
    y += 30 + Math.floor(hash2(k, 0, 301) * 40);
  }
  if (S - bands[bands.length - 1] < 18) bands.pop();
  bands.push(S);
  const nb = bands.length - 1;
  const wave = (x: number, k: number) => (k === 0 || k === nb ? 0 : Math.sin((x / S) * TAU * (1 + (k % 3)) + k * 1.7) * 5 + Math.sin((x / S) * TAU * 4 + k * 2.3) * 1.8);
  // cracks: per band, a few at random places, leaning a little
  const cracks: { x: number; lean: number; seed: number }[][] = [];
  for (let b = 0; b < nb; b++) {
    const list = [];
    const n = 1 + Math.floor(hash2(b, 5, 315) * 3);
    for (let q = 0; q < n; q++) list.push({ x: hash2(b, q, 317) * S, lean: (hash2(b, q, 319) - 0.5) * 0.5, seed: b * 7 + q });
    cracks.push(list);
  }
  // smooth patches (periodic sine sums)
  const waves: [number, number, number, number][] = [];
  for (let k = 0; k < 8; k++) waves.push([1 + Math.floor(hash2(k, 1, 321) * 3), Math.floor(hash2(k, 2, 321) * 5) - 2, hash2(k, 3, 321) * TAU, 0.045 / (1 + k * 0.3)]);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let b = 0;
      for (let k = 1; k < nb; k++) if (y >= bands[k] + wave(x, k)) b = k;
      const top = bands[b] + wave(x, b);
      const next = bands[b + 1] + wave(x, b + 1);
      let n = 0.88 + (hash2(b, 1, 303) - 0.5) * 0.1;
      for (const [fx, fy, ph, a] of waves) n += Math.sin(((fx * x + fy * y) / S) * TAU + ph) * a;
      const fromTop = y - top;
      const toBottom = next - y;
      if (fromTop < 2.5) n += 0.08; // a lit ledge
      if (toBottom < 4) n -= 0.14 * (1 - toBottom / 4); // shadow under it
      for (const ck of cracks[b]) {
        const jag = Math.sin(fromTop * 0.7 + ck.seed) * 1.3 + Math.sin(fromTop * 0.23 + ck.seed * 3) * 2;
        let dx = x - (ck.x + ck.lean * fromTop + jag);
        dx -= Math.round(dx / S) * S;
        if (Math.abs(dx) < 1.1) n -= 0.2;
        else if (dx > 1.1 && dx < 2.6) n += 0.05; // the lit lip beside it
      }
      n += (hash2(x, y, 311) - 0.5) * 0.06;
      if (hash2(x, y, 313) > 0.988) n -= 0.1;
      const v = Math.max(0, Math.min(255, Math.round(n * 255)));
      const i = (y * S + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.5, 0.5); // faces map 2 units per repeat; this rock spans 4
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noiseTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const n = 0.92 + hash2(x, y, 7) * 0.08 + (fbm(x / 16, y / 16, 3, 2) - 0.5) * 0.06;
      const v = Math.max(0, Math.min(255, Math.round(n * 255)));
      const i = (y * 128 + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Rock for cave walls: blotchy, with faint strata and cracks (tiles seamlessly). */
function rockTexture(): THREE.Texture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const waves: [number, number, number, number][] = [];
  for (let k = 0; k < 9; k++) waves.push([1 + Math.floor(hash2(k, 1, 91) * 4), Math.floor(hash2(k, 2, 91) * 5) - 2, hash2(k, 3, 91) * 6.28, 0.05 / (1 + k * 0.25)]);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let n = 0.84 + (hash2(x, y, 93) - 0.5) * 0.1;
      for (const [fx, fy, ph, a] of waves) n += Math.sin(((fx * x + fy * y) / S) * Math.PI * 2 + ph) * a;
      // strata
      n += Math.sin((y / S) * Math.PI * 2 * 6 + Math.sin((x / S) * Math.PI * 2 * 2) * 1.4) * 0.035;
      const v = Math.max(0, Math.min(255, Math.round(n * 255)));
      const i = (y * S + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // cracks (drawn wrapped so the texture still tiles)
  g.strokeStyle = 'rgba(0,0,0,0.32)';
  g.lineWidth = 1.2;
  for (let k = 0; k < 7; k++) {
    let x = hash2(k, 5, 95) * S;
    let y = hash2(k, 6, 95) * S;
    let a = hash2(k, 7, 95) * 6.28;
    const pts: [number, number][] = [[x, y]];
    for (let j = 0; j < 7; j++) {
      a += (hash2(k, j, 96) - 0.5) * 1.6;
      x += Math.cos(a) * 5;
      y += Math.sin(a) * 5;
      pts.push([x, y]);
    }
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath();
      pts.forEach(([px, py], j) => (j ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy)));
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ground that is natural terrain (gets grass edges and stones on its cliffs). */
const NATURAL = new Set<number>([T.GRASS, T.FOREST, T.AUTUMN, T.SNOW, T.SWAMP, T.ROCK, T.CLIFF, T.SAND, T.ASH]);
/** Tops whose cover hangs over the cliff edge. */
const GRASSY = new Set<number>([T.GRASS, T.FOREST, T.AUTUMN, T.SNOW, T.SWAMP]);
/** Unit stone shape (non-indexed triangles). */
const STONE = (() => {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const n = g.index ? g.toNonIndexed() : g;
  return n.getAttribute('position') as THREE.BufferAttribute;
})();

interface Buf {
  pos: number[];
  nor: number[];
  col: number[];
  uv: number[];
  /** the cave's rock: the tile of the block each point belongs to */
  tile: number[];
}
const newBuf = (): Buf => ({ pos: [], nor: [], col: [], uv: [], tile: [] });

function toGeometry(b: Buf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  if (b.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  if (b.tile.length) g.setAttribute('caveTile', new THREE.Float32BufferAttribute(b.tile, 2));
  g.computeBoundingSphere();
  return g;
}

export class Terrain {
  group = new THREE.Group();
  chunks = new Map<string, THREE.Group>();
  topMat: THREE.Material;
  sideMat: THREE.Material;
  builtMat: THREE.Material;
  caveMat: THREE.Material;
  /** the cave's rock: solid blocks that make way for the camera */
  readonly caveRock: CaveRock;
  /** its top as the map editor shows it */
  private rockTop: THREE.Material;
  water: THREE.Mesh;
  waterMat: THREE.ShaderMaterial;
  lavaMat: THREE.ShaderMaterial;
  private tmpC = new THREE.Color();

  constructor(private map: WorldMap) {
    this.topMat = peeking(toon({ vertexColors: true, map: noiseTexture() }, 0));
    this.sideMat = peeking(toon({ vertexColors: true, map: cliffTexture(), side: THREE.DoubleSide }, 0.1), true);
    this.builtMat = peeking(toon({ vertexColors: true, map: stripeTexture(), side: THREE.DoubleSide }, 0.1));
    const stone = rockTexture();
    this.caveRock = new CaveRock((x, y) => this.isCaveRock(x, y), stone);
    this.caveMat = this.caveRock.sinking(toon({ vertexColors: true, map: stone, side: THREE.DoubleSide }, 0.05), 'wall', 0.08);
    this.rockTop = toon({ vertexColors: true, map: (this.topMat as THREE.MeshToonMaterial).map }, 0);
    this.rockTop.visible = false;
    this.waterMat = makeWaterMaterial(map);
    this.lavaMat = makeLavaMaterial();
    const wg = new THREE.PlaneGeometry(map.w + 200, map.h + 200, 1, 1);
    wg.rotateX(-Math.PI / 2);
    wg.translate(map.w / 2, WATER_Y, map.h / 2);
    this.water = new THREE.Mesh(wg, this.waterMat);
    this.water.renderOrder = -1;
    this.group.add(this.water, this.caveRock.sides);
  }

  /** The map editor sees all of the cave's rock, whole and in its own colours. */
  setEditing(on: boolean) {
    this.rockTop.visible = on;
    this.caveRock.topMat.visible = !on;
    this.caveRock.sides.visible = !on;
    this.caveRock.clear();
  }

  /** Is this tile the cave's solid rock? */
  isCaveRock(tx: number, ty: number): boolean {
    const m = this.map;
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return true;
    const i = ty * m.w + tx;
    return m.tiles[i] === T.CLIFF && m.biome[i] === Biome.CAVE;
  }

  /** Keep the chunks around (x,z) built; at most `budget` new ones this frame, nearest first. */
  update(x: number, z: number, radius: number, budget = 4) {
    const c0x = Math.floor((x - radius) / CHUNK);
    const c1x = Math.floor((x + radius) / CHUNK);
    const c0z = Math.floor((z - radius * 1.4) / CHUNK);
    const c1z = Math.floor((z + radius * 1.1) / CHUNK);
    const want = new Set<string>();
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      if (cx < 0 || cz < 0 || cx * CHUNK >= this.map.w || cz * CHUNK >= this.map.h) continue;
      want.add(cx + ',' + cz);
    }
    for (const [k, g] of this.chunks) {
      if (!want.has(k)) {
        g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.group.remove(g);
        this.chunks.delete(k);
      }
    }
    let built = 0;
    const order = [...want].filter((k) => !this.chunks.has(k));
    order.sort((a, b) => {
      const [ax, az] = a.split(',').map(Number);
      const [bx, bz] = b.split(',').map(Number);
      return Math.hypot((ax + 0.5) * CHUNK - x, (az + 0.5) * CHUNK - z) - Math.hypot((bx + 0.5) * CHUNK - x, (bz + 0.5) * CHUNK - z);
    });
    for (const k of order) {
      if (built >= budget) break; // spread work over frames
      const [cx, cz] = k.split(',').map(Number);
      const g = this.buildChunk(cx, cz);
      this.group.add(g);
      this.chunks.set(k, g);
      built++;
    }
  }

  /** Build again, at once, the chunks holding tiles x0..x1, y0..y1 (and the
   * faces and colours that reach one tile beyond). Chunks not built yet are
   * left until they are needed. */
  refresh(x0: number, y0: number, x1: number, y1: number) {
    for (let cz = Math.floor((y0 - 1) / CHUNK); cz <= Math.floor((y1 + 1) / CHUNK); cz++) {
      for (let cx = Math.floor((x0 - 1) / CHUNK); cx <= Math.floor((x1 + 1) / CHUNK); cx++) {
        const k = cx + ',' + cz;
        const old = this.chunks.get(k);
        if (!old) continue;
        const g = this.buildChunk(cx, cz);
        this.group.add(g);
        this.chunks.set(k, g);
        old.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.group.remove(old);
      }
    }
  }

  /** Work out again how far the water around tiles x0..x1, y0..y1 lies from land (shallows, foam). */
  refreshShore(x0: number, y0: number, x1: number, y1: number) {
    const tex = this.waterMat.uniforms.uShore.value as THREE.DataTexture;
    shoreData(this.map, tex.image.data as Uint8Array, x0 - SHORE_R, y0 - SHORE_R, x1 + SHORE_R, y1 + SHORE_R);
    tex.needsUpdate = true;
  }

  rebuildAll() {
    for (const [k, g] of this.chunks) {
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.group.remove(g);
      this.chunks.delete(k);
    }
  }

  private corners(tx: number, ty: number): [number, number, number, number] {
    const m = this.map;
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return [SEABED_Y, SEABED_Y, SEABED_Y, SEABED_Y];
    const t = m.tiles[ty * m.w + tx];
    if (isWaterTile(t)) return [SEABED_Y, SEABED_Y, SEABED_Y, SEABED_Y];
    const c = tileCorners(m, tx, ty);
    if (t === T.WALL) return [c[0] + WALL_H, c[1] + WALL_H, c[2] + WALL_H, c[3] + WALL_H];
    // lava lies a little below the crater floor, so the ash ends in a low rim
    if (t === T.LAVA) return [c[0] - LAVA_DROP, c[1] - LAVA_DROP, c[2] - LAVA_DROP, c[3] - LAVA_DROP];
    return c;
  }

  private cornerOut = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
  private cornerAcc = new THREE.Color();
  private cornerTmp = new THREE.Color();

  private buildChunk(cx: number, cz: number): THREE.Group {
    const m = this.map;
    const top = newBuf();
    const side = newBuf();
    const built = newBuf();
    const rock = newBuf();
    const lava = newBuf();
    const cap = newBuf();
    const lid = newBuf();
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const col = this.tmpC;
    for (let ty = z0; ty < Math.min(m.h, z0 + CHUNK); ty++) {
      for (let tx = x0; tx < Math.min(m.w, x0 + CHUNK); tx++) {
        const i = ty * m.w + tx;
        const t = m.tiles[i];
        if (isWaterTile(t)) continue;
        const cave = t === T.CLIFF && m.biome[i] === Biome.CAVE;
        const [nw, ne, se, sw] = this.corners(tx, ty);
        // ---- top: corner colours blend with same-level neighbours so
        // grass, sand and dirt meet softly instead of in a checkerboard
        const lvl = m.elev[i];
        const cNW = this.cornerColor(tx, ty, t, lvl, 0);
        const cNE = this.cornerColor(tx + 1, ty, t, lvl, 1);
        const cSE = this.cornerColor(tx + 1, ty + 1, t, lvl, 2);
        const cSW = this.cornerColor(tx, ty + 1, t, lvl, 3);
        const tri = (ax: number, ay: number, az: number, ca: THREE.Color, bx: number, by: number, bz: number, cb: THREE.Color, cx2: number, cy: number, cz2: number, cc: THREE.Color) => {
          const ux = bx - ax, uy = by - ay, uz = bz - az;
          const vx = cx2 - ax, vy = cy - ay, vz = cz2 - az;
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l;
          ny /= l;
          nz /= l;
          const b = t === T.LAVA ? lava : cave ? cap : top;
          b.pos.push(ax, ay, az, bx, by, bz, cx2, cy, cz2);
          b.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
          b.col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
          b.uv.push(ax * 0.35, az * 0.35, bx * 0.35, bz * 0.35, cx2 * 0.35, cz2 * 0.35);
        };
        tri(tx, nw, ty, cNW, tx, sw, ty + 1, cSW, tx + 1, se, ty + 1, cSE);
        tri(tx, nw, ty, cNW, tx + 1, se, ty + 1, cSE, tx + 1, ne, ty, cNE);
        if (cave) {
          // the block's top, and dark ground under it for the chinks while blocks move
          for (const y of [nw, CAVE_FLOOR_Y - 0.03]) for (const [x, z] of [[tx, ty], [tx, ty + 1], [tx + 1, ty + 1], [tx, ty], [tx + 1, ty + 1], [tx + 1, ty]]) {
            lid.pos.push(x, y, z);
            lid.nor.push(0, 1, 0);
            lid.uv.push(x * 0.4, z * 0.4);
            lid.tile.push(tx, ty);
          }
        }
        // ---- sides towards lower neighbours
        const sideColor = this.sideColor(t, i);
        // cave walls are rough rock; everything else keeps clean terraces
        const face = cave ? this.rockSide.bind(this, rock) : this.side.bind(this, NATURAL.has(t) ? side : built);
        // outdoor cliffs get a grass edge along the top and stones at the foot
        const deco = !cave && NATURAL.has(t) ? (nb: number, ax: number, az: number, aT: number, aB: number, bx: number, bz: number, bT: number, bB: number, nx: number, nz: number) =>
          this.cliffDeco(top, side, tx, ty, t, sideColor, nb, ax, az, aT, aB, bx, bz, bT, bB, nx, nz) : null;
        // north edge: ours nw-ne, neighbour's sw-se
        const n = this.corners(tx, ty - 1);
        face(sideColor, tx, ty, nw, n[3], tx + 1, ty, ne, n[2], 0, 0, -1);
        deco?.(ty > 0 ? i - m.w : -1, tx, ty, nw, n[3], tx + 1, ty, ne, n[2], 0, -1);
        const s = this.corners(tx, ty + 1);
        face(sideColor, tx + 1, ty + 1, se, s[1], tx, ty + 1, sw, s[0], 0, 0, 1);
        deco?.(ty + 1 < m.h ? i + m.w : -1, tx + 1, ty + 1, se, s[1], tx, ty + 1, sw, s[0], 0, 1);
        const e = this.corners(tx + 1, ty);
        face(sideColor, tx + 1, ty, ne, e[0], tx + 1, ty + 1, se, e[3], 1, 0, 0);
        deco?.(tx + 1 < m.w ? i + 1 : -1, tx + 1, ty, ne, e[0], tx + 1, ty + 1, se, e[3], 1, 0);
        const wv = this.corners(tx - 1, ty);
        face(sideColor, tx, ty + 1, sw, wv[2], tx, ty, nw, wv[1], -1, 0, 0);
        deco?.(tx > 0 ? i - 1 : -1, tx, ty + 1, sw, wv[2], tx, ty, nw, wv[1], -1, 0);
        while (rock.tile.length / 2 < rock.pos.length / 3) rock.tile.push(tx, ty);
      }
    }
    const g = new THREE.Group();
    if (top.pos.length) {
      const mesh = new THREE.Mesh(toGeometry(top), this.topMat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      g.add(mesh);
    }
    if (side.pos.length) {
      const mesh = new THREE.Mesh(toGeometry(side), this.sideMat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      g.add(mesh);
    }
    if (built.pos.length) {
      const mesh = new THREE.Mesh(toGeometry(built), this.builtMat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      g.add(mesh);
    }
    if (rock.pos.length) {
      const mesh = new THREE.Mesh(toGeometry(rock), this.caveMat);
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    for (const [b, mat] of [[cap, this.rockTop], [lid, this.caveRock.topMat]] as const) {
      if (!b.pos.length) continue;
      const mesh = new THREE.Mesh(toGeometry(b), mat);
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    if (lava.pos.length) g.add(new THREE.Mesh(toGeometry(lava), this.lavaMat));
    return g;
  }

  /** Base colour of a tile's top (with large-scale patches, no per-tile noise). */
  private tileColor(tx: number, ty: number, out: THREE.Color): THREE.Color {
    const m = this.map;
    const i = ty * m.w + tx;
    const t = m.tiles[i];
    out.set((m.biome[i] === Biome.VOLCANO && VOLCANO_TOP[t]) || (TOP[t] ?? '#ff00ff'));
    if (t === T.CLIFF && m.biome[i] === Biome.CAVE) return out.set('#3e3630');
    let k = 1;
    if (t === T.GRASS || t === T.FOREST || t === T.AUTUMN || t === T.SNOW) k = 0.96 + (fbm(tx / 9, ty / 9, 5, 2) - 0.5) * 0.18 + (fbm(tx / 3.1, ty / 3.1, 6, 2) - 0.5) * 0.05;
    else if (t === T.ROAD || t === T.SAND) k = 0.98 + (fbm(tx / 5, ty / 5, 8, 2) - 0.5) * 0.08;
    else if (t === T.CAVE) k = 0.94 + (fbm(tx / 4, ty / 4, 9, 2) - 0.5) * 0.34 + (hash2(tx, ty, 10) - 0.5) * 0.06;
    else if (t === T.ASH) k = 0.95 + (fbm(tx / 7, ty / 7, 12, 2) - 0.5) * 0.3 + (fbm(tx / 2.3, ty / 2.3, 13, 2) - 0.5) * 0.08;
    if (m.ramp[i]) k *= 0.94;
    return out.multiplyScalar(k);
  }

  private cornerColor(cx: number, cy: number, own: number, lvl: number, which: number): THREE.Color {
    const m = this.map;
    const out = this.cornerOut[which];
    const tx = which === 0 || which === 3 ? cx : cx - 1;
    const ty = which === 0 || which === 1 ? cy : cy - 1;
    this.tileColor(tx, ty, out);
    // plank piers, floors and walls keep crisp edges and get board stripes
    if (own === T.PLANK || own === T.FLOOR) {
      const along = own === T.PLANK ? hash2(tx, ty, 21) : hash2(tx, 0, 22) * 0.5 + hash2(0, ty, 23) * 0.5;
      return out.multiplyScalar(0.9 + along * 0.16);
    }
    if (own === T.WALL || own === T.CONCRETE || own === T.ARENA) return out;
    const acc = this.cornerAcc.setRGB(0, 0, 0);
    let n = 0;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
        const j = y * m.w + x;
        const t = m.tiles[j];
        if (isWaterTile(t) || t === T.WALL || t === T.PLANK || m.elev[j] !== lvl) continue;
        acc.add(this.tileColor(x, y, this.cornerTmp));
        n++;
      }
    }
    if (n) out.lerp(acc.multiplyScalar(1 / n), 0.6);
    return out;
  }

  private sideColor(t: number, i: number): THREE.Color {
    const c = new THREE.Color();
    if (t === T.WALL) return c.set('#ece3d3');
    if (t === T.PLANK) return c.set('#7a4b28');
    if (t === T.SAND) return c.set(this.map.biome[i] === Biome.VOLCANO ? '#46403c' : '#d9c48b');
    if (t === T.CLIFF && this.map.biome[i] === Biome.CAVE) {
      // cave walls: dark rock (its patches come from the wall builder)
      return c.set('#64584c');
    }
    if (t === T.CLIFF) return c.set('#958c80');
    return c.set(SIDE_BY_BIOME[this.map.biome[i]] ?? '#b59d7e');
  }

  private lipColor = new THREE.Color();

  /**
   * Extras on an outdoor cliff face: a strip of the top's grass (or snow, or
   * leaves) hanging a little over the edge with a ragged lower rim, and now
   * and then a couple of stones lying at the foot.
   */
  private cliffDeco(top: Buf, side: Buf, tx: number, ty: number, t: number, rock: THREE.Color, nb: number, ax: number, az: number, aTop: number, aBot: number, bx: number, bz: number, bTop: number, bBot: number, nx: number, nz: number) {
    const hA = aTop - aBot;
    const hB = bTop - bBot;
    if (hA < 0.25 && hB < 0.25) return;
    const m = this.map;
    // ---- grass edge
    if (GRASSY.has(t)) {
      const c = this.tileColor(tx, ty, this.lipColor);
      const o = 0.03; // just in front of the rock
      const ex = (bx - ax), ez = (bz - az);
      const len = Math.hypot(ex, ez) || 1;
      const ux = ex / len, uz = ez / len;
      const N = 4;
      // lit like the ground above it
      const ln = Math.hypot(nx * 0.55, 0.85, nz * 0.55);
      const lnx = (nx * 0.55) / ln, lny = 0.85 / ln, lnz = (nz * 0.55) / ln;
      const pt = (j: number, down: boolean): [number, number, number, number] => {
        const k = j / N;
        // the ends reach a bit past the corner so neighbouring strips close up
        const ext = j === 0 ? -o : j === N ? o : 0;
        const x = ax + ex * k + ux * ext + nx * o;
        const z = az + ez * k + uz * ext + nz * o;
        const yTop = aTop + (bTop - aTop) * k;
        const h = Math.max(0, Math.min(hA + (hB - hA) * k, 1e9));
        // depth depends only on where it is, so strips meet at the corners
        const wx = ax + ex * k, wz = az + ez * k;
        const d = Math.min(h * 0.45, 0.14 + 0.2 * hash2(Math.round(wx * 4), Math.round(wz * 4), 331));
        return [x, down ? yTop - d : yTop + 0.005, z, down ? 0.8 : 1];
      };
      const put = (q: [number, number, number, number]) => {
        top.pos.push(q[0], q[1], q[2]);
        top.nor.push(lnx, lny, lnz);
        top.col.push(c.r * q[3], c.g * q[3], c.b * q[3]);
        top.uv.push((q[0] + q[1]) * 0.35, (q[2] - q[1]) * 0.35);
      };
      for (let j = 0; j < N; j++) {
        const a0 = pt(j, false), a1 = pt(j + 1, false), b0 = pt(j, true), b1 = pt(j + 1, true);
        put(a0); put(b0); put(b1);
        put(a0); put(b1); put(a1);
      }
    }
    // ---- stones at the foot (not into the sea, only below real cliffs)
    if (nb < 0 || isWaterTile(m.tiles[nb]) || Math.min(hA, hB) < LEVEL_H * 0.8) return;
    const seed = hash2(tx * 4 + (nx > 0 ? 1 : nx < 0 ? 2 : 0), ty * 4 + (nz > 0 ? 1 : nz < 0 ? 2 : 0), 341);
    if (seed > 0.38) return;
    const count = seed < 0.12 ? 2 : 1;
    for (let q = 0; q < count; q++) {
      const r1 = hash2(tx + q * 17, ty, 343 + q);
      const r2 = hash2(tx, ty + q * 13, 347 + q);
      const r3 = hash2(tx + q, ty + q, 349);
      const k = 0.2 + r1 * 0.6;
      const size = 0.13 + r2 * 0.14;
      const out = size * 0.8 + r3 * 0.18;
      const cx = ax + (bx - ax) * k + nx * out;
      const cz = az + (bz - az) * k + nz * out;
      const cy = aBot + (bBot - aBot) * k;
      this.stone(side, rock, cx, cy, cz, size, r3 * Math.PI * 2, 0.55 + r1 * 0.3);
    }
  }

  /** A small squashed rock (flat-shaded icosahedron) sitting on the ground at (x, y, z). */
  private stone(b: Buf, rock: THREE.Color, x: number, y: number, z: number, r: number, turn: number, squash: number) {
    const cs = Math.cos(turn), sn = Math.sin(turn);
    const v = STONE.array;
    const tone = 0.82 + (hash2(Math.round(x * 7), Math.round(z * 7), 353) - 0.5) * 0.16;
    const pts: number[] = [];
    for (let i = 0; i < v.length; i += 3) {
      const px = v[i] * r * 1.15, py = v[i + 1] * r * squash, pz = v[i + 2] * r;
      pts.push(x + px * cs - pz * sn, y + py + r * squash * 0.55, z + px * sn + pz * cs);
    }
    const a = this.bendA, c2 = this.bendB;
    for (let i = 0; i < pts.length; i += 9) {
      a.set(pts[i + 3] - pts[i], pts[i + 4] - pts[i + 1], pts[i + 5] - pts[i + 2]);
      c2.set(pts[i + 6] - pts[i], pts[i + 7] - pts[i + 1], pts[i + 8] - pts[i + 2]);
      a.cross(c2).normalize();
      for (let j = 0; j < 9; j += 3) {
        b.pos.push(pts[i + j], pts[i + j + 1], pts[i + j + 2]);
        b.nor.push(a.x, a.y, a.z);
        const lit = tone * (0.9 + a.y * 0.15);
        b.col.push(rock.r * lit, rock.g * lit, rock.b * lit);
        b.uv.push((pts[i + j] + pts[i + j + 2]) * 0.9, pts[i + j + 1] * 0.9);
      }
    }
  }

  private bendA = new THREE.Vector3();
  private bendGrid: THREE.Vector3[] = [];

  /** A cave wall face: a bent grid of rock instead of one flat quad. */
  private rockSide(b: Buf, color: THREE.Color, ax: number, az: number, aTop: number, aBot: number, bx: number, bz: number, bTop: number, bBot: number, nx: number, ny: number, nz: number) {
    if (aTop <= aBot + 0.001 && bTop <= bBot + 0.001) return;
    if (Math.abs(aTop - bTop) > 0.001 || Math.abs(aBot - bBot) > 0.001) {
      // (other way round, so their fronts look into the cave)
      this.side(b, color, bx, bz, bTop, bBot, ax, az, aTop, aBot, nx, ny, nz);
      return;
    }
    const ys = [aTop, ...CAVE_ROWS.filter((y) => y < aTop - 0.01 && y > aBot + 0.01).reverse(), aBot];
    const R = ys.length;
    const C = CAVE_COLS + 1;
    const grid = this.bendGrid;
    while (grid.length < R * C) grid.push(new THREE.Vector3());
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const k = c / CAVE_COLS;
      caveBend(ax + (bx - ax) * k, ys[r], az + (bz - az) * k, grid[r * C + c]);
    }
    const len = Math.hypot(bx - ax, bz - az);
    const u0 = ax + az;
    const tmp = this.bendA;
    const put = (r: number, c: number, fx: number, fy: number, fz: number) => {
      const p = grid[r * C + c];
      b.pos.push(p.x, p.y, p.z);
      // (lit as from within: the plain grey the cave has always had)
      b.nor.push(-fx, -fy, -fz);
      // bulges catch the light, hollows and the foot of the wall stay dark
      const k = c / CAVE_COLS;
      const out = (p.x - (ax + (bx - ax) * k)) * nx + (p.z - (az + (bz - az) * k)) * nz;
      const patch = 0.9 + (fbm(p.x * 0.45 + p.y * 0.2, p.z * 0.45 - p.y * 0.3, 71, 2) - 0.5) * 0.5;
      const foot = 0.72 + 0.28 * Math.min(1, Math.max(0, (p.y - CAVE_FLOOR_Y) / 1.6));
      const v = Math.max(0.5, Math.min(1.2, (0.92 + out * 0.9) * patch * foot));
      b.col.push(color.r * v, color.g * v, color.b * v);
      b.uv.push((u0 + len * k) * 0.5, p.y * 0.5);
    };
    const tri = (r0: number, c0: number, r1: number, c1: number, r2: number, c2: number) => {
      const p0 = grid[r0 * C + c0];
      const p1 = grid[r1 * C + c1];
      const p2 = grid[r2 * C + c2];
      tmp.set(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z).cross(this.bendB.set(p2.x - p0.x, p2.y - p0.y, p2.z - p0.z)).normalize();
      if (tmp.x * nx + tmp.z * nz < 0) tmp.negate();
      // (a to b runs the other way round: their fronts look into the cave)
      put(r0, c0, tmp.x, tmp.y, tmp.z);
      put(r2, c2, tmp.x, tmp.y, tmp.z);
      put(r1, c1, tmp.x, tmp.y, tmp.z);
    };
    for (let r = 0; r + 1 < R; r++) for (let c = 0; c < CAVE_COLS; c++) {
      tri(r, c, r + 1, c, r + 1, c + 1);
      tri(r, c, r + 1, c + 1, r, c + 1);
    }
  }
  private bendB = new THREE.Vector3();

  /** Vertical face between two corner pairs when ours is higher. */
  private side(b: Buf, color: THREE.Color, ax: number, az: number, aTop: number, aBot: number, bx: number, bz: number, bTop: number, bBot: number, nx: number, ny: number, nz: number) {
    if (aTop <= aBot + 0.001 && bTop <= bBot + 0.001) return;
    const at = Math.max(aTop, aBot);
    const bt = Math.max(bTop, bBot);
    const len = Math.hypot(bx - ax, bz - az);
    const u0 = (ax + az) * 1.0;
    const pts: [number, number, number, number, number][] = [
      [ax, at, az, u0, at],
      [ax, aBot, az, u0, aBot],
      [bx, bBot, bz, u0 + len, bBot],
      [ax, at, az, u0, at],
      [bx, bBot, bz, u0 + len, bBot],
      [bx, bt, bz, u0 + len, bt],
    ];
    for (const [x, y, z, u, v] of pts) {
      b.pos.push(x, y, z);
      b.nor.push(nx, ny, nz);
      // darker towards the bottom for depth
      const shade = 0.8 + 0.2 * Math.min(1, Math.max(0, (y - SEABED_Y) / 3));
      b.col.push(color.r * shade, color.g * shade, color.b * shade);
      b.uv.push(u * 0.5, v * 0.5);
    }
  }

  setLight(k: number, time: number) {
    this.waterMat.uniforms.uTime.value = time;
    this.waterMat.uniforms.uLight.value = k;
    this.lavaMat.uniforms.uTime.value = time;
  }
}

/** How far (tiles) the water's shading looks for land. */
const SHORE_R = 10;

/**
 * The water's picture of the shore for tiles x0..x1, y0..y1 (clipped to the
 * map), four bytes a tile: distance to land (0-255 for 0-10 tiles), swamp,
 * lake. Land up to SHORE_R tiles outside the box is taken into account.
 */
function shoreData(map: WorldMap, data: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
  const { w, h } = map;
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(w - 1, x1);
  y1 = Math.min(h - 1, y1);
  // the distance search runs over the box and a margin round it
  const bx0 = Math.max(0, x0 - SHORE_R);
  const by0 = Math.max(0, y0 - SHORE_R);
  const bx1 = Math.min(w - 1, x1 + SHORE_R);
  const by1 = Math.min(h - 1, y1 + SHORE_R);
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  const dist = new Float32Array(bw * bh).fill(99);
  const q: number[] = [];
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      if (isWaterTile(map.tiles[y * w + x])) continue;
      const j = (y - by0) * bw + (x - bx0);
      dist[j] = 0;
      q.push(j);
    }
  }
  for (let qi = 0; qi < q.length; qi++) {
    const j = q[qi];
    const x = j % bw;
    const y = (j - x) / bw;
    const d = dist[j] + 1;
    if (d > SHORE_R) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
      const k = ny * bw + nx;
      if (dist[k] > d) {
        dist[k] = d;
        q.push(k);
      }
    }
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      const d = dist[(y - by0) * bw + (x - bx0)];
      const t = map.tiles[i];
      data[i * 4] = Math.min(255, Math.round((Math.min(d, SHORE_R) / SHORE_R) * 255));
      data[i * 4 + 1] = t === T.SWAMP_WATER || map.biome[i] === Biome.SWAMP ? 255 : 0;
      data[i * 4 + 2] = t === T.WATER && d < 99 && map.biome[i] !== Biome.OCEAN ? 255 : 0;
      data[i * 4 + 3] = 255;
    }
  }
}

function makeWaterMaterial(map: WorldMap): THREE.ShaderMaterial {
  // distance to land (tiles), swamp flag, lake flag
  const w = map.w;
  const h = map.h;
  const data = new Uint8Array(w * h * 4);
  shoreData(map, data, 0, 0, w - 1, h - 1);
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uShore: { value: tex },
      uSize: { value: new THREE.Vector2(w, h) },
      uTime: { value: 0 },
      uLight: { value: 1 },
      uDeep: { value: new THREE.Color('#2e5fae') },
      uShallow: { value: new THREE.Color('#4a8fd6') },
      uSwamp: { value: new THREE.Color('#4f6a4b') },
      uFoam: { value: new THREE.Color('#e9f6ff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShore;
      uniform vec2 uSize;
      uniform float uTime;
      uniform float uLight;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uSwamp;
      uniform vec3 uFoam;
      varying vec2 vWorld;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec4 s = texture2D(uShore, vWorld / uSize);
        float d = s.r;
        vec3 col = mix(uShallow, uDeep, smoothstep(0.05, 0.55, d));
        col = mix(col, uSwamp, s.g);
        // gentle light bands
        float wave = sin(vWorld.x * 0.9 + uTime * 0.7) * sin(vWorld.y * 0.7 - uTime * 0.5);
        col *= 0.96 + 0.04 * wave;
        // foam along the shore
        float edge = d - 0.025 * sin(uTime * 1.6 + vWorld.x * 1.1 + vWorld.y * 0.8);
        float foam = smoothstep(0.11, 0.04, edge) * (1.0 - s.g * 0.7);
        col = mix(col, uFoam, foam * 0.8);
        // little sparkles on open water
        vec2 cell = floor(vWorld * 1.6);
        vec2 local = fract(vWorld * 1.6) - 0.5;
        float hh = hash(cell);
        float tw = step(0.965, hh) * smoothstep(0.09, 0.02, length(local)) * (0.5 + 0.5 * sin(uTime * 2.5 + hh * 50.0));
        col += vec3(tw) * 0.85 * (1.0 - foam) * (1.0 - s.g);
        gl_FragColor = vec4(col * uLight, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Molten rock: bright, slowly drifting, with dark crust breaking over it.
 * It makes its own light, so the night does not darken it. */
function makeLavaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: { value: 0 },
      uHot: { value: new THREE.Color('#ff5a0a') },
      uBright: { value: new THREE.Color('#ffd24a') },
      uCrust: { value: new THREE.Color('#3b1710') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uHot;
      uniform vec3 uBright;
      uniform vec3 uCrust;
      varying vec2 vWorld;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 p = vWorld * 0.6;
        float n = noise(p + vec2(uTime * 0.07, uTime * 0.04)) * 0.6 + noise(p * 2.4 - vec2(uTime * 0.11, -uTime * 0.06)) * 0.4;
        float crust = smoothstep(0.44, 0.3, n);
        vec3 col = mix(uHot, uBright, smoothstep(0.52, 0.85, n));
        col = mix(col, uCrust, crust * 0.8);
        col *= 0.9 + 0.1 * sin(uTime * 1.4 + n * 7.0);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

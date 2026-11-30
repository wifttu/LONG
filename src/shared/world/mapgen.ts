// Deterministic archipelago generator. The client and the server both run it
// with the same seed, so only dynamic state has to travel over the network.

import { MAP_H, MAP_W, TILE } from '../constants';
import { Rng, fbm, hash2 } from '../rng';

export enum T {
  DEEP = 0,
  WATER = 1,
  SAND = 2,
  GRASS = 3,
  FOREST = 4,
  SNOW = 5,
  AUTUMN = 6,
  SWAMP = 7,
  ROCK = 8,
  CLIFF = 9,
  ROAD = 10,
  FLOOR = 11,
  CONCRETE = 12,
  CAVE = 13,
  ICE = 14,
  PLANK = 15,
  WALL = 16,
  SWAMP_WATER = 17,
  ARENA = 18,
}
export const TILE_COUNT = 19;

export enum Biome {
  OCEAN = 0,
  NORMAL = 1,
  COLD = 2,
  WARM = 3,
  SWAMP = 4,
  CAVE = 5,
}

export function isWaterTile(t: number): boolean {
  return t === T.WATER || t === T.DEEP || t === T.SWAMP_WATER;
}
export function isSolidTile(t: number): boolean {
  return t === T.CLIFF || t === T.WALL;
}

export interface NodeSpawn {
  id: number;
  kind: string; // see NODE_KINDS
  x: number;
  y: number;
}
export interface FishSpot {
  id: number;
  x: number;
  y: number;
  table: string;
}
export interface CrateSpawn {
  id: number;
  x: number;
  y: number;
  type: string;
}
export interface CreatureSpawn {
  creature: string;
  x: number;
  y: number;
  r: number;
  n: number;
}
export interface NpcSpawn {
  shop: string;
  x: number;
  y: number;
  kind: 'vending' | 'npc';
}
export interface Dock {
  id: string;
  name: string;
  x: number;
  y: number;
  fare: number;
  starting: boolean;
}
export interface Town {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
  turrets: { x: number; y: number }[];
}
export interface Gate {
  id: number;
  x: number; // px of gate centre
  y: number;
  w: number; // px
  h: number;
  req: { comp?: string; pct?: number; anyOf?: { comp: string; pct: number }[]; item?: string };
  label: string;
}
export interface Region {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number; // px
}

export interface WorldMap {
  seed: number;
  w: number;
  h: number;
  tiles: Uint8Array;
  biome: Uint8Array;
  nodes: NodeSpawn[];
  fishSpots: FishSpot[];
  crates: CrateSpawn[];
  spawns: CreatureSpawn[];
  npcs: NpcSpawn[];
  docks: Dock[];
  towns: Town[];
  gates: Gate[];
  regions: Region[];
  campfires: { x: number; y: number }[];
  signs: { x: number; y: number }[];
  researchTables: { x: number; y: number }[];
  airstrips: { id: string; x: number; y: number }[];
  startOutposts: string[];
  /** Terrain level per tile (0 = shore level, 1-2 = plateaus, +1 for rock masses). */
  elev: Uint8Array;
  /** Ramp per tile: 0 none, 1-4 = slope going down towards N, E, S, W. */
  ramp: Uint8Array;
  /** Walled buildings (tiles, outer rect) for roofs. */
  buildings: { x: number; y: number; w: number; h: number }[];
}

// Resource node kinds and what they give.
export interface NodeKind {
  kind: string;
  name: string;
  item?: string;        // harvested item
  min?: number;
  max?: number;
  tool?: 'axe' | 'pickaxe' | 'hand';
  hp?: number;          // swings needed (trees/rocks)
  regrow: number;       // seconds
  radius: number;       // collision radius (0 = walk through)
  /** height in tiles: things up to MAX_STEP (0.5) can be stepped onto and
   * stood on; taller things are solid */
  height?: number;
  plant?: boolean;      // harvestable plant (counts for compendium)
  extra?: { item: string; p: number; min: number; max: number }; // bonus drop
}

export const NODE_KINDS: Record<string, NodeKind> = {};
const nk = (k: NodeKind) => {
  NODE_KINDS[k.kind] = k;
};
nk({ kind: 'oak', name: '참나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 10, regrow: 480, radius: 9 });
nk({ kind: 'pine', name: '소나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 10, regrow: 480, radius: 8 });
nk({ kind: 'snowpine', name: '눈 덮인 전나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 12, regrow: 600, radius: 8 });
nk({ kind: 'juniper', name: '향나무', item: 'juniper', min: 2, max: 3, tool: 'axe', hp: 12, regrow: 600, radius: 8 });
nk({ kind: 'appletree', name: '사과나무', item: 'wood', min: 1, max: 2, tool: 'axe', hp: 10, regrow: 480, radius: 9, extra: { item: 'apple', p: 1, min: 1, max: 3 } });
nk({ kind: 'autumntree', name: '단풍나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 10, regrow: 480, radius: 9 });
nk({ kind: 'deadtree', name: '죽은 나무', item: 'wood', min: 1, max: 2, tool: 'axe', hp: 6, regrow: 600, radius: 7 });
nk({ kind: 'rock', name: '바위', item: 'stone', min: 2, max: 4, tool: 'pickaxe', hp: 10, regrow: 600, radius: 12, extra: { item: 'metal_scrap', p: 0.25, min: 1, max: 1 } });
nk({ kind: 'ore', name: '금속 광맥', item: 'metal_scrap', min: 1, max: 3, tool: 'pickaxe', hp: 12, regrow: 900, radius: 12 });
nk({ kind: 'titanium', name: '티타늄 광맥', item: 'titanium_ore', min: 1, max: 2, tool: 'pickaxe', hp: 16, regrow: 1200, radius: 12 });
for (const p of ['cloudberry', 'mezereon', 'raspberry', 'blackberry', 'blueberry', 'lingonberry']) {
  nk({ kind: 'bush_' + p, name: p, item: p, min: 2, max: 4, tool: 'hand', regrow: 300, radius: 0, plant: true });
}
for (const p of ['kingcup', 'windflower', 'hepatica', 'poppy', 'black_lotus', 'wheat', 'sugar_beet', 'pumpkin', 'potato', 'chili', 'carrot', 'onion', 'cucumber', 'cabbage', 'chanterelle']) {
  nk({ kind: 'plant_' + p, name: p, item: p, min: 1, max: 2, tool: 'hand', regrow: 360, radius: 0, plant: true });
}

// Decorative props around towns and buildings: solid, not harvestable.
for (const [kind, name, radius, height] of [['deco_barrel', '드럼통', 9, 0.95], ['deco_crate', '나무 상자', 11, 0.85], ['deco_pallet', '팔레트', 13, 0.3], ['deco_bench', '벤치', 10, 0.6], ['deco_lamp', '가로등', 5, 2.4], ['deco_picnic', '피크닉 테이블', 15, 0.8]] as const) {
  nk({ kind, name, regrow: 0, radius, height });
}
// trees, rocks and veins are all far taller than a step
for (const k of Object.values(NODE_KINDS)) if (k.radius && k.height === undefined) k.height = k.tool === 'pickaxe' ? 1.05 : 3;

// Fish tables: which fish can bite at a spot, by rarity weight.
export const FISH_TABLES: Record<string, string[]> = {
  lake: ['perch', 'pike', 'catfish', 'trout', 'rainbow_trout', 'whitefish'],
  coast: ['salmon', 'perch', 'haddock', 'tuna', 'cod'],
  cold: ['cod', 'haddock', 'salmon', 'arctic_char', 'salmon_shark'],
  warm: ['tuna', 'redfish', 'black_grouper', 'stingray', 'misty_grouper', 'swordfish'],
  swamp: ['catfish', 'eel', 'pike', 'perch'],
  cave: ['cave_crab', 'axolotl'],
  deep: ['tuna', 'cod', 'swordfish', 'salmon_shark', 'misty_grouper'],
};

interface IslandDef {
  id: string;
  name: string;
  cx: number; // tiles
  cy: number;
  r: number;
  biome: Biome;
  base: T;
}

export const ISLANDS: IslandDef[] = [
  { id: 'main', name: '노르빅 본섬', cx: 210, cy: 222, r: 78, biome: Biome.NORMAL, base: T.GRASS },
  { id: 'solbit', name: '솔빛섬', cx: 80, cy: 322, r: 52, biome: Biome.NORMAL, base: T.GRASS },
  { id: 'kuld', name: '쿨드섬', cx: 215, cy: 55, r: 48, biome: Biome.COLD, base: T.SNOW },
  { id: 'harst', name: '하르스트섬', cx: 62, cy: 150, r: 44, biome: Biome.WARM, base: T.AUTUMN },
  { id: 'herla', name: '헤를라섬', cx: 352, cy: 182, r: 40, biome: Biome.NORMAL, base: T.GRASS },
  { id: 'teija', name: '테이야 늪', cx: 330, cy: 335, r: 44, biome: Biome.SWAMP, base: T.SWAMP },
  { id: 'lighthouse', name: '등대섬', cx: 352, cy: 50, r: 16, biome: Biome.NORMAL, base: T.GRASS },
  { id: 'krok', name: '크로크섬', cx: 108, cy: 52, r: 20, biome: Biome.COLD, base: T.SNOW },
  { id: 'grune', name: '그루네섬', cx: 300, cy: 92, r: 22, biome: Biome.NORMAL, base: T.GRASS },
  { id: 'raid', name: '레이드섬', cx: 200, cy: 368, r: 18, biome: Biome.NORMAL, base: T.GRASS },
  { id: 'pix', name: '픽스섬', cx: 25, cy: 238, r: 12, biome: Biome.NORMAL, base: T.GRASS },
];

export function tileCenter(tx: number, ty: number): { x: number; y: number } {
  return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 };
}

export function generateWorld(seed: number): WorldMap {
  const w = MAP_W;
  const h = MAP_H;
  const tiles = new Uint8Array(w * h).fill(T.DEEP);
  const biome = new Uint8Array(w * h).fill(Biome.OCEAN);
  const island = new Int8Array(w * h).fill(-1);
  const rng = new Rng(seed);
  const idx = (x: number, y: number) => y * w + x;
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const set = (x: number, y: number, t: T) => {
    if (inb(x, y)) tiles[idx(x, y)] = t;
  };
  const get = (x: number, y: number) => (inb(x, y) ? tiles[idx(x, y)] : T.DEEP);

  // ---------------------------------------------------------------- land
  const landValue = new Float32Array(w * h).fill(-9);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = -9;
      let bestI = -1;
      for (let i = 0; i < ISLANDS.length; i++) {
        const isl = ISLANDS[i];
        const dx = x - isl.cx;
        const dy = y - isl.cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        const ang = Math.atan2(dy, dx);
        const n = fbm(Math.cos(ang) * 2.2 + i * 7, Math.sin(ang) * 2.2 + i * 3, seed + 11, 3);
        const rr = isl.r * (0.88 + 0.24 * n);
        const v = 1 - d / rr;
        if (v > best) {
          best = v;
          bestI = i;
        }
      }
      landValue[idx(x, y)] = best;
      island[idx(x, y)] = bestI;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      const v = landValue[i];
      const isl = ISLANDS[island[i]];
      const rTiles = isl.r;
      const coastBand = 3 / rTiles; // ~3 tiles of beach
      const shallowBand = 5 / rTiles;
      if (v > coastBand) {
        tiles[i] = isl.base;
        biome[i] = isl.biome;
      } else if (v > 0) {
        tiles[i] = isl.biome === Biome.COLD ? T.SNOW : isl.biome === Biome.SWAMP ? T.SWAMP : T.SAND;
        biome[i] = isl.biome;
      } else if (v > -shallowBand) {
        tiles[i] = T.WATER;
        biome[i] = Biome.OCEAN;
      }
    }
  }

  // ---------------------------------------------------------------- terrain detail
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      const t = tiles[i];
      if (t === T.GRASS) {
        const f = fbm(x / 18, y / 18, seed + 31, 3);
        if (f > 0.58) tiles[i] = T.FOREST;
        const m = fbm(x / 24, y / 24, seed + 77, 3);
        if (m > 0.74 && landValue[i] > 0.25) tiles[i] = T.ROCK;
      } else if (t === T.SNOW) {
        const m = fbm(x / 20, y / 20, seed + 79, 3);
        if (m > 0.72 && landValue[i] > 0.25) tiles[i] = T.ROCK;
        const ice = fbm(x / 12, y / 12, seed + 83, 2);
        if (ice > 0.74 && landValue[i] > 0.2) tiles[i] = T.ICE;
      } else if (t === T.SWAMP) {
        const p = fbm(x / 7, y / 7, seed + 91, 3);
        if (p > 0.6 && landValue[i] > 0.12) tiles[i] = T.SWAMP_WATER;
      } else if (t === T.AUTUMN) {
        const m = fbm(x / 20, y / 20, seed + 97, 3);
        if (m > 0.75 && landValue[i] > 0.3) tiles[i] = T.ROCK;
      }
    }
  }

  // ---------------------------------------------------------------- elevation (terraces)
  const elev = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      if (isWaterTile(tiles[i])) continue;
      const isl = ISLANDS[island[i]];
      if (isl.biome === Biome.SWAMP || isl.r < 20) continue;
      const lv = landValue[i];
      const e = fbm(x / 19, y / 19, seed + 301, 3);
      let L = 0;
      if (e > 0.55 && lv > 0.18) L = 1;
      if (e > 0.65 && lv > 0.34) L = 2;
      elev[i] = L;
    }
  }
  // remove specks so terraces have clean outlines
  for (let pass = 0; pass < 3; pass++) {
    const prev = elev.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = idx(x, y);
        if (isWaterTile(tiles[i])) continue;
        const counts = [0, 0, 0, 0];
        let same = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const j = idx(x + dx, y + dy);
          if (isWaterTile(tiles[j])) continue;
          counts[prev[j]]++;
          if (prev[j] === prev[i]) same++;
        }
        if (same < 3) {
          let best = 0;
          for (let k = 1; k < 4; k++) if (counts[k] > counts[best]) best = k;
          elev[i] = best;
        }
      }
    }
  }
  const elevAt = (x: number, y: number) => (inb(x, y) ? elev[idx(x, y)] : 0);
  /** Force a rect (tiles, inclusive) to one level so buildings and towns sit on flat ground. */
  /** ground deliberately levelled (towns, buildings, docks): the terrace tidy-up leaves it alone */
  const levelled = new Uint8Array(w * h);
  const flatten = (x0: number, y0: number, x1: number, y1: number, level?: number) => {
    const L = level ?? elevAt(Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inb(x, y)) {
      elev[idx(x, y)] = L;
      levelled[idx(x, y)] = 1;
    }
  };
  const flattenCircle = (cx: number, cy: number, r: number, level = 0) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (inb(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
      elev[idx(x, y)] = level;
      levelled[idx(x, y)] = 1;
    }
  };
  const buildings: { x: number; y: number; w: number; h: number }[] = [];

  // ---------------------------------------------------------------- helpers
  const fillCircle = (cx: number, cy: number, r: number, t: T, onlyLand = false) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (!inb(x, y)) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
        if (onlyLand && isWaterTile(get(x, y))) continue;
        set(x, y, t);
      }
    }
  };
  const fillRect = (x0: number, y0: number, ww: number, hh: number, t: T) => {
    for (let y = y0; y < y0 + hh; y++) for (let x = x0; x < x0 + ww; x++) set(x, y, t);
  };
  /** Walled building with a door gap. Returns interior rect. */
  const building = (x0: number, y0: number, ww: number, hh: number, floor: T, door: 'n' | 's' | 'e' | 'w' = 's', doorW = 2) => {
    flatten(x0 - 3, y0 - 3, x0 + ww + 2, y0 + hh + 2);
    buildings.push({ x: x0, y: y0, w: ww, h: hh });
    fillRect(x0 - 1, y0 - 1, ww + 2, hh + 2, T.ROAD);
    fillRect(x0, y0, ww, hh, T.WALL);
    fillRect(x0 + 1, y0 + 1, ww - 2, hh - 2, floor);
    const mx = x0 + Math.floor(ww / 2) - Math.floor(doorW / 2);
    const my = y0 + Math.floor(hh / 2) - Math.floor(doorW / 2);
    for (let k = 0; k < doorW; k++) {
      if (door === 's') set(mx + k, y0 + hh - 1, floor);
      if (door === 'n') set(mx + k, y0, floor);
      if (door === 'e') set(x0 + ww - 1, my + k, floor);
      if (door === 'w') set(x0, my + k, floor);
    }
    return { x: x0 + 1, y: y0 + 1, w: ww - 2, h: hh - 2 };
  };
  const road = (x0: number, y0: number, x1: number, y1: number, width = 2) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let s = 0; s <= steps; s++) {
      const x = Math.round(x0 + ((x1 - x0) * s) / steps);
      const y = Math.round(y0 + ((y1 - y0) * s) / steps);
      for (let a = 0; a < width; a++) {
        for (let b = 0; b < width; b++) {
          const t = get(x + a, y + b);
          if (!isWaterTile(t) && t !== T.WALL && t !== T.FLOOR && t !== T.CONCRETE && t !== T.PLANK) set(x + a, y + b, T.ROAD);
          if (t === T.CLIFF) set(x + a, y + b, T.ROAD);
        }
      }
    }
  };
  /** Walk from (x,y) in direction (dx,dy) until water and lay a pier. Returns pier tip (tiles). */
  const pier = (x: number, y: number, dx: number, dy: number, len = 6) => {
    let cx = x;
    let cy = y;
    let guard = 0;
    while (!isWaterTile(get(cx, cy)) && guard++ < 80) {
      set(cx, cy, T.ROAD);
      set(cx + Math.abs(dy), cy + Math.abs(dx), T.ROAD);
      cx += dx;
      cy += dy;
    }
    const planks: [number, number][] = [];
    for (let k = 0; k < len; k++) {
      set(cx, cy, T.PLANK);
      set(cx + Math.abs(dy), cy + Math.abs(dx), T.PLANK);
      planks.push([cx, cy], [cx + Math.abs(dy), cy + Math.abs(dx)]);
      cx += dx;
      cy += dy;
    }
    // water around a pier is shallow enough to swim in after falling off
    for (const [px0, py0] of planks) {
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) if (get(px0 + ox, py0 + oy) === T.DEEP) set(px0 + ox, py0 + oy, T.WATER);
    }
    return { x: cx - dx, y: cy - dy };
  };

  const regions: Region[] = [];
  const npcs: NpcSpawn[] = [];
  const docks: Dock[] = [];
  const towns: Town[] = [];
  const gates: Gate[] = [];
  const crates: CrateSpawn[] = [];
  const campfires: { x: number; y: number }[] = [];
  const signs: { x: number; y: number }[] = [];
  const researchTables: { x: number; y: number }[] = [];
  const airstrips: { id: string; x: number; y: number }[] = [];
  const spawns: CreatureSpawn[] = [];
  const startOutposts: string[] = [];
  let crateId = 1;
  let gateId = 1;
  const px = (t: number) => t * TILE + TILE / 2;
  const crate = (tx: number, ty: number, type: string) => crates.push({ id: crateId++, x: px(tx), y: px(ty), type });
  const vend = (tx: number, ty: number, shop: string) => npcs.push({ shop, x: px(tx), y: px(ty), kind: 'vending' });
  const npc = (tx: number, ty: number, shop: string) => npcs.push({ shop, x: px(tx), y: px(ty), kind: 'npc' });
  const region = (id: string, name: string, tx: number, ty: number, rTiles: number) => regions.push({ id, name, x: px(tx), y: px(ty), r: rTiles * TILE });

  /** A town: plaza, vending machines, campfire, sign, turrets, dock. */
  const town = (id: string, name: string, tx: number, ty: number, rTiles: number, opts: { dockDir: [number, number]; fare: number; starting?: boolean; vending: string[]; npcs?: string[]; turrets?: number }) => {
    flattenCircle(tx, ty, rTiles + 3, 0);
    // keep the way to the pier at shore level too
    for (let k = 0; k < 40; k++) flatten(tx + opts.dockDir[0] * k - 2, ty + opts.dockDir[1] * k - 2, tx + opts.dockDir[0] * k + 2, ty + opts.dockDir[1] * k + 2, 0);
    fillCircle(tx, ty, rTiles * 0.55, T.ROAD, true);
    const tw: Town = { id, name, x: px(tx), y: px(ty), r: rTiles * TILE, turrets: [] };
    const nT = opts.turrets ?? 2;
    for (let k = 0; k < nT; k++) {
      const a = (k / nT) * Math.PI * 2 + 0.6;
      tw.turrets.push({ x: px(tx + Math.cos(a) * rTiles * 0.5), y: px(ty + Math.sin(a) * rTiles * 0.5) });
    }
    towns.push(tw);
    region(id, name, tx, ty, rTiles);
    // vending machines in a row north of the plaza
    opts.vending.forEach((s, k) => vend(tx - Math.floor(opts.vending.length / 2) * 2 + k * 2, ty - 3, s));
    (opts.npcs ?? []).forEach((s, k) => npc(tx - Math.floor((opts.npcs!.length) / 2) * 3 + k * 3, ty + 3, s));
    campfires.push({ x: px(tx + 3), y: px(ty) });
    signs.push({ x: px(tx - 3), y: px(ty) });
    const tip = pier(tx + opts.dockDir[0] * 2, ty + opts.dockDir[1] * 2, opts.dockDir[0], opts.dockDir[1]);
    const back = { x: tip.x - opts.dockDir[0] * 2, y: tip.y - opts.dockDir[1] * 2 };
    docks.push({ id, name, x: px(back.x), y: px(back.y), fare: opts.fare, starting: !!opts.starting });
    npc(back.x + (opts.dockDir[1] !== 0 ? 2 : 0), back.y + (opts.dockDir[0] !== 0 ? 2 : 0), 'captain');
    return tw;
  };

  // ---------------------------------------------------------------- main island: HQ, lake, forest, hangar, cave
  const M = ISLANDS[0];
  fillCircle(M.cx - 4, M.cy - 34, 10, T.WATER); // lake north of HQ
  fillCircle(M.cx + 8, M.cy - 40, 5, T.WATER);
  region('lake', '베르그 호수', M.cx - 2, M.cy - 36, 12);
  town('hq', '베르그 전초기지', M.cx, M.cy, 14, {
    dockDir: [1, 0], fare: 199,
    vending: ['equipment', 'farm_a', 'farm_b', 'kitchen', 'lri', 'general', 'outpost'],
    npcs: ['director', 'builder', 'clerk', 'pilot', 'chef'], turrets: 4,
  });
  airstrips.push({ id: 'hq', x: px(M.cx - 8), y: px(M.cy + 8) });
  fillRect(M.cx - 12, M.cy + 7, 8, 3, T.CONCRETE);
  // hangar with military loot and mercenaries
  {
    const hx = M.cx - 52;
    const hy = M.cy + 18;
    const inner = building(hx, hy, 16, 10, T.CONCRETE, 'e', 3);
    for (let k = 0; k < 5; k++) crate(inner.x + 1 + k * 3, inner.y + 1, 'military');
    crate(inner.x + 2, inner.y + inner.h - 1, 'common');
    region('hangar', '버려진 격납고', hx + 8, hy + 5, 14);
    spawns.push({ creature: 'soldier', x: px(hx + 8), y: px(hy + 14), r: 5 * TILE, n: 3 });
    road(hx + 16, hy + 5, M.cx - 6, M.cy);
  }
  // mountain with mining cave
  {
    const mx = M.cx + 40;
    const my = M.cy + 36;
    flattenCircle(mx, my, 18, 0);
    fillCircle(mx, my, 15, T.CLIFF, true);
    fillCircle(mx, my, 11, T.CAVE, true);
    for (let y = my - 11; y <= my + 11; y++) for (let x = mx - 11; x <= mx + 11; x++) if (inb(x, y) && tiles[idx(x, y)] === T.CAVE) biome[idx(x, y)] = Biome.CAVE;
    fillRect(mx - 1, my - 15, 3, 5, T.CAVE); // entrance from the north
    for (let y = my - 15; y < my - 10; y++) for (let x = mx - 1; x <= mx + 1; x++) biome[idx(x, y)] = Biome.CAVE;
    fillCircle(mx + 4, my + 4, 3.5, T.WATER);
    npc(mx - 5, my - 3, 'doyun');
    region('cave', '레포 광산 동굴', mx, my, 12);
    road(mx, my - 16, M.cx, M.cy + 6);
  }
  // warehouses with common crates around main island
  const warehouse = (tx: number, ty: number, n = 2, door: 'n' | 's' | 'e' | 'w' = 's') => {
    const inner = building(tx, ty, 7, 6, T.FLOOR, door);
    for (let k = 0; k < n; k++) crate(inner.x + 1 + k * 2, inner.y + 1, 'common');
  };
  warehouse(M.cx + 30, M.cy - 22, 2);
  warehouse(M.cx - 30, M.cy - 40, 2);
  warehouse(M.cx + 12, M.cy + 46, 2, 'n');
  warehouse(M.cx - 40, M.cy - 8, 3, 'e');
  warehouse(M.cx + 50, M.cy - 6, 2, 'w');

  // ---------------------------------------------------------------- start island: 4 starting outposts
  const S = ISLANDS[1];
  const startDefs: [string, string, number, number, [number, number]][] = [
    ['start_n', '눈꽃 전초기지', S.cx, S.cy - 30, [0, -1]],
    ['start_e', '하이모와 로제 전초기지', S.cx + 32, S.cy, [1, 0]],
    ['start_s', '팀의 전초기지', S.cx, S.cy + 32, [0, 1]],
    ['start_w', '아르투르 전초기지', S.cx - 32, S.cy, [-1, 0]],
  ];
  for (const [id, name, tx, ty, dir] of startDefs) {
    town(id, name, tx, ty, 8, { dockDir: dir, fare: 299, starting: true, vending: ['outpost', 'equipment', 'general'], turrets: 2 });
    startOutposts.push(id);
  }
  npc(S.cx - 32 + 3, S.cy - 3, 'director');
  warehouse(S.cx - 8, S.cy - 8, 2);
  warehouse(S.cx + 10, S.cy + 12, 1, 'n');
  region('solbit_forest', '솔빛 숲', S.cx, S.cy, 20);

  // ---------------------------------------------------------------- snow island (Kuld) with gated harbour and bunker
  const K = ISLANDS[2];
  town('kuld', '쿨드 항구', K.cx, K.cy + 30, 12, {
    dockDir: [0, 1], fare: 899, vending: ['equipment', 'kitchen', 'lri', 'outpost'], turrets: 3,
  });
  {
    // fenced area: fish compendium 50%
    const gx = K.cx - 6;
    const gy = K.cy + 12;
    const inner = building(gx, gy, 12, 9, T.FLOOR, 's', 2);
    npc(inner.x + 4, inner.y + 3, 'sergeant');
    vend(inner.x + 7, inner.y + 1, 'kitchen');
    gates.push({ id: gateId++, x: px(gx + 6) - TILE / 2, y: px(gy + 8), w: TILE * 2, h: TILE, req: { comp: 'fish', pct: 50 }, label: '물고기 도감 50% 이상 출입' });
    region('kuld_gate', '쿨드 출입 제한 구역', gx + 6, gy + 4, 6);
  }
  {
    // Kuld bunker (requires standard access card)
    const bx = K.cx + 18;
    const by = K.cy - 18;
    const inner = building(bx, by, 14, 11, T.CONCRETE, 'w', 2);
    gates.push({ id: gateId++, x: px(bx), y: px(by + 5) , w: TILE, h: TILE * 2, req: { item: 'access_std' }, label: '출입 카드: 일반 필요' });
    for (let k = 0; k < 3; k++) crate(inner.x + 1 + k * 3, inner.y + 1, 'military');
    // inner vault
    const vx = inner.x + inner.w - 5;
    const vy = inner.y + inner.h - 5;
    building(vx, vy, 5, 5, T.CONCRETE, 'w', 1);
    gates.push({ id: gateId++, x: px(vx), y: px(vy + 2), w: TILE, h: TILE, req: { item: 'access_high' }, label: '출입 카드: 고급 필요' });
    crate(vx + 2, vy + 1, 'vault');
    crate(vx + 2, vy + 3, 'vault');
    researchTables.push({ x: px(vx + 3), y: px(vy + 2) });
    spawns.push({ creature: 'bunker_guard', x: px(inner.x + 5), y: px(inner.y + 6), r: 4 * TILE, n: 3 });
    region('kuld_bunker', '쿨드 벙커', bx + 7, by + 5, 10);
  }
  region('kuld_snow', '쿨드 설원', K.cx, K.cy - 10, 30);

  // ---------------------------------------------------------------- warm island (Harst): Espen's docks, hermit
  const H = ISLANDS[3];
  town('harst', '에스펜 부두', H.cx + 26, H.cy + 6, 11, {
    dockDir: [1, 0], fare: 899, vending: ['mystery', 'feathers', 'equipment', 'general'], turrets: 2,
  });
  {
    // hermit on the mountain top, reached through a narrow path
    const hx = H.cx - 14;
    const hy = H.cy - 14;
    flattenCircle(hx, hy, 11, 0);
    fillCircle(hx, hy, 9, T.CLIFF, true);
    fillCircle(hx, hy, 4, T.ROCK, true);
    road(hx, hy, hx + 14, hy + 14, 1);
    npc(hx, hy, 'hermit');
    region('hermit', '은둔자의 산', hx, hy, 8);
  }
  warehouse(H.cx - 4, H.cy + 12, 2);

  // ---------------------------------------------------------------- Herla: gated special vendors
  const E = ISLANDS[4];
  town('herla', '헤를라 항구', E.cx - 26, E.cy, 11, {
    dockDir: [-1, 0], fare: 899, vending: ['general', 'secret', 'lri', 'mystery'], npcs: ['gunsmith', 'farmer'], turrets: 3,
  });
  {
    const gx = E.cx - 4;
    const gy = E.cy - 8;
    const inner = building(gx, gy, 14, 10, T.FLOOR, 'w', 2);
    npc(inner.x + 3, inner.y + 3, 'filo');
    npc(inner.x + 7, inner.y + 3, 'anneli');
    npc(inner.x + 10, inner.y + 6, 'hatter');
    vend(inner.x + 10, inner.y + 1, 'feathers');
    gates.push({ id: gateId++, x: px(gx), y: px(gy + 4) + TILE / 2, w: TILE, h: TILE * 2, req: { anyOf: [{ comp: 'trophy', pct: 50 }, { comp: 'plant', pct: 50 }] }, label: '깃털·전리품 또는 식물 도감 50% 이상 출입' });
    region('herla_gate', '헤를라 출입 제한 구역', gx + 7, gy + 5, 7);
  }
  warehouse(E.cx + 14, E.cy + 14, 2, 'n');

  // ---------------------------------------------------------------- swamp (plane only)
  const W = ISLANDS[5];
  fillRect(W.cx - 6, W.cy - 2, 12, 4, T.CONCRETE);
  airstrips.push({ id: 'teija', x: px(W.cx), y: px(W.cy) });
  npc(W.cx + 7, W.cy, 'pilot');
  campfires.push({ x: px(W.cx - 8), y: px(W.cy) });
  spawns.push({ creature: 'ghost', x: px(W.cx - 22), y: px(W.cy - 16), r: 8 * TILE, n: 3 });
  spawns.push({ creature: 'ghost', x: px(W.cx + 20), y: px(W.cy + 14), r: 8 * TILE, n: 3 });
  spawns.push({ creature: 'ghost', x: px(W.cx + 18), y: px(W.cy - 20), r: 8 * TILE, n: 2 });
  spawns.push({ creature: 'ghost_big', x: px(W.cx - 18), y: px(W.cy + 22), r: 4 * TILE, n: 1 });
  {
    const inner = building(W.cx - 26, W.cy + 4, 7, 6, T.FLOOR, 'e');
    crate(inner.x + 1, inner.y + 1, 'orange');
    crate(inner.x + 3, inner.y + 1, 'common');
    researchTables.push({ x: px(inner.x + 2), y: px(inner.y + 3) });
  }
  region('teija', '테이야 늪', W.cx, W.cy, 40);

  // ---------------------------------------------------------------- lighthouse + casino
  const L = ISLANDS[6];
  town('lighthouse', '등대섬', L.cx - 6, L.cy + 6, 6, { dockDir: [0, 1], fare: 999, vending: ['equipment', 'lri', 'mystery', 'vendo'], turrets: 2 });
  npc(L.cx - 9, L.cy + 9, 'keeper');
  npc(L.cx - 3, L.cy + 9, 'vendo_npc');
  {
    const inner = building(L.cx, L.cy - 6, 9, 9, T.CONCRETE, 's', 1);
    gates.push({ id: gateId++, x: px(L.cx + 4), y: px(L.cy + 2), w: TILE, h: TILE, req: { item: 'access_casino' }, label: '출입 카드: 카지노 필요' });
    crate(inner.x + 1, inner.y + 1, 'casino');
    crate(inner.x + 5, inner.y + 1, 'casino');
    crate(inner.x + 3, inner.y + 3, 'casino');
    spawns.push({ creature: 'casino_guard', x: px(inner.x + 3), y: px(inner.y + 4), r: 2 * TILE, n: 2 });
    // basement crates, no card needed
    crate(L.cx - 2, L.cy - 2, 'common');
    crate(L.cx - 2, L.cy, 'common');
    region('casino', '등대 카지노', L.cx + 4, L.cy - 2, 6);
  }

  // ---------------------------------------------------------------- Krok bunker island
  const KR = ISLANDS[7];
  {
    const bx = KR.cx - 6;
    const by = KR.cy - 5;
    const inner = building(bx, by, 12, 10, T.CONCRETE, 's', 2);
    for (let k = 0; k < 3; k++) crate(inner.x + 1 + k * 3, inner.y + 1, 'military');
    crate(inner.x + 8, inner.y + 5, 'vault');
    researchTables.push({ x: px(inner.x + 5), y: px(inner.y + 5) });
    spawns.push({ creature: 'bunker_guard', x: px(KR.cx), y: px(KR.cy), r: 4 * TILE, n: 3 });
    spawns.push({ creature: 'soldier', x: px(KR.cx), y: px(KR.cy + 9), r: 4 * TILE, n: 2 });
    const tip = pier(KR.cx, KR.cy + 8, 0, 1);
    docks.push({ id: 'krok', name: '크로크섬', x: px(tip.x), y: px(tip.y - 2), fare: 799, starting: false });
    npc(tip.x + 2, tip.y - 2, 'captain');
    region('krok', '크로크 벙커', KR.cx, KR.cy, 14);
  }

  // ---------------------------------------------------------------- Grune arena
  const G = ISLANDS[8];
  {
    flattenCircle(G.cx, G.cy, 16, 0);
    fillCircle(G.cx, G.cy, 13, T.CLIFF, true);
    fillCircle(G.cx, G.cy, 10, T.ARENA, true);
    fillRect(G.cx - 1, G.cy + 9, 3, 5, T.ROAD);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      crate(Math.round(G.cx + Math.cos(a) * 6), Math.round(G.cy + Math.sin(a) * 6), 'orange');
    }
    const tip = pier(G.cx, G.cy + 13, 0, 1);
    docks.push({ id: 'grune', name: '그루네 아레나', x: px(tip.x), y: px(tip.y - 2), fare: 699, starting: false });
    npc(tip.x + 2, tip.y - 2, 'captain');
    region('arena', '그루네 아레나', G.cx, G.cy, 11);
  }

  // ---------------------------------------------------------------- raid island
  const R = ISLANDS[9];
  {
    const inner = building(R.cx - 5, R.cy - 6, 10, 8, T.CONCRETE, 's', 2);
    crate(inner.x + 1, inner.y + 1, 'vault');
    crate(inner.x + 6, inner.y + 1, 'military');
    spawns.push({ creature: 'soldier_boss', x: px(R.cx), y: px(R.cy - 2), r: TILE * 2, n: 1 });
    spawns.push({ creature: 'soldier', x: px(R.cx), y: px(R.cy + 6), r: 4 * TILE, n: 3 });
    const tip = pier(R.cx, R.cy + 4, 0, 1);
    docks.push({ id: 'raid', name: '레이드섬', x: px(tip.x), y: px(tip.y - 2), fare: 1499, starting: false });
    npc(tip.x + 2, tip.y - 2, 'captain');
    region('raid', '레이드섬', R.cx, R.cy, 14);
  }

  // ---------------------------------------------------------------- Pix island
  const P = ISLANDS[10];
  town('pix', '픽스섬', P.cx, P.cy, 5, { dockDir: [1, 0], fare: 99, vending: ['pix'], npcs: ['pix_npc'], turrets: 1 });

  // roads from HQ to other main-island places
  road(M.cx, M.cy, M.cx - 4, M.cy - 24);
  road(M.cx, M.cy, M.cx + 30, M.cy - 18);

  // ---------------------------------------------------------------- tidy terraces
  // Levelling towns and buildings cut into plateaus and left slivers behind: cliff
  // "fins" one or two tiles wide, narrow cracks, and one-tile steps between two
  // cliffs. Anything narrower than 3 tiles goes; a one-tile step drops to the level below.
  {
    const low = (i: number) => isWaterTile(tiles[i]);
    const fixable = (i: number) => !low(i) && !levelled[i];
    for (let pass = 0; pass < 4; pass++) {
      for (let L = 3; L >= 1; L--) {
        // high ground at >= L that isn't part of any 3x3 block at >= L: a fin or finger, lowered
        const keep = new Uint8Array(w * h);
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
          let ok = true;
          for (let oy = -1; oy <= 1 && ok; oy++) for (let ox = -1; ox <= 1 && ok; ox++) {
            const j = idx(x + ox, y + oy);
            if (low(j) || elev[j] < L) ok = false;
          }
          if (ok) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) keep[idx(x + ox, y + oy)] = 1;
        }
        for (let i = 0; i < w * h; i++) if (elev[i] >= L && !keep[i] && fixable(i)) elev[i] = L - 1;
        // low ground below L that isn't part of any 3x3 block below L: a crack between plateaus, filled
        const open = new Uint8Array(w * h);
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
          let ok = true;
          for (let oy = -1; oy <= 1 && ok; oy++) for (let ox = -1; ox <= 1 && ok; ox++) {
            const j = idx(x + ox, y + oy);
            if (!low(j) && elev[j] >= L) ok = false;
          }
          if (ok) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) open[idx(x + ox, y + oy)] = 1;
        }
        for (let i = 0; i < w * h; i++) if (elev[i] < L && !open[i] && fixable(i)) elev[i] = L;
      }
      // a one-tile step with a cliff up on one side and a cliff down on the other
      const step: number[] = [];
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = idx(x, y);
        if (!fixable(i) || !elev[i]) continue;
        let hi = false;
        let lo = false;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const j = idx(x + ox, y + oy);
          if (elev[j] > elev[i]) hi = true;
          else if (elev[j] < elev[i] && !low(j)) lo = true;
        }
        if (hi && lo) step.push(i);
      }
      for (const i of step) elev[i]--;
    }
  }

  // ---------------------------------------------------------------- cliffs and ramps
  for (let i = 0; i < w * h; i++) {
    if (isWaterTile(tiles[i])) elev[i] = 0;
    else if (tiles[i] === T.CLIFF) elev[i] = Math.min(3, elev[i] + 1); // rock masses stand above their surroundings
  }
  const ramp = new Uint8Array(w * h);
  const walkT = (t: number) => !isWaterTile(t) && t !== T.CLIFF && t !== T.WALL;
  const DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const lowerNeighbor = (x: number, y: number, d: number) => {
    const [dx, dy] = DIRS[d];
    const nx = x + dx;
    const ny = y + dy;
    return inb(nx, ny) && walkT(tiles[idx(nx, ny)]) && elev[idx(nx, ny)] === elev[idx(x, y)] - 1;
  };
  const canRamp = (x: number, y: number, d: number, L: number) => inb(x, y) && walkT(tiles[idx(x, y)]) && elev[idx(x, y)] === L && ramp[idx(x, y)] === 0 && lowerNeighbor(x, y, d);
  const placeRamp = (x: number, y: number, d: number) => {
    const L = elev[idx(x, y)];
    ramp[idx(x, y)] = d + 1;
    const [dx, dy] = DIRS[d];
    // widen sideways where possible
    for (const s2 of [-1, 1]) {
      const sx = x + dy * s2;
      const sy = y + dx * s2;
      if (canRamp(sx, sy, d, L)) ramp[idx(sx, sy)] = d + 1;
    }
  };
  // roads always get ramps where they change level
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = idx(x, y);
    if (tiles[i] !== T.ROAD || elev[i] === 0 || ramp[i]) continue;
    for (let d = 0; d < 4; d++) {
      if (lowerNeighbor(x, y, d) && tiles[idx(x + DIRS[d][0], y + DIRS[d][1])] === T.ROAD) {
        ramp[i] = d + 1;
        break;
      }
    }
  }
  // scattered natural ramps along terrace edges
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = idx(x, y);
    const L = elev[i];
    if (!L || ramp[i] || !walkT(tiles[i])) continue;
    if (hash2(x, y, seed + 401) > 0.035) continue;
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = DIRS[d];
      if (canRamp(x, y, d, L) && canRamp(x + dy, y + dx, d, L) && canRamp(x - dy, y - dx, d, L)) {
        placeRamp(x, y, d);
        break;
      }
    }
  }
  // every terrace region gets at least one way down
  {
    const comp = new Int32Array(w * h).fill(-1);
    let cid = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i0 = idx(x, y);
      if (comp[i0] >= 0 || !elev[i0] || !walkT(tiles[i0])) continue;
      const L = elev[i0];
      const q = [i0];
      comp[i0] = cid;
      let hasRamp = false;
      const cands: [number, number, number][] = [];
      while (q.length) {
        const i = q.pop()!;
        const cx = i % w;
        const cy = (i - cx) / w;
        if (ramp[i]) hasRamp = true;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DIRS[d][0];
          const ny = cy + DIRS[d][1];
          if (!inb(nx, ny)) continue;
          const j = idx(nx, ny);
          if (walkT(tiles[j]) && elev[j] === L && comp[j] < 0) {
            comp[j] = cid;
            q.push(j);
          }
          if (lowerNeighbor(cx, cy, d)) cands.push([cx, cy, d]);
        }
      }
      if (!hasRamp && cands.length) {
        const [rx, ry, rd] = cands[Math.floor(cands.length / 2)];
        placeRamp(rx, ry, rd);
      }
      cid++;
    }
  }

  // ramps run over three tiles: the edge tile plus up to two tiles of the
  // lower ground in front of it, so the climb is gentle but the height is
  // the same. Encoding: direction (1-4) | segment << 3 | length << 5.
  {
    const starts: number[] = [];
    for (let i = 0; i < w * h; i++) if (ramp[i]) starts.push(i);
    for (const i of starts) {
      const d = ramp[i] - 1;
      const [dx, dy] = DIRS[d];
      const x = i % w;
      const y = (i - x) / w;
      const L = elev[i];
      const col = [i];
      for (let k = 1; k <= 2; k++) {
        const nx = x + dx * k;
        const ny = y + dy * k;
        if (!inb(nx, ny)) break;
        const j = idx(nx, ny);
        if (!walkT(tiles[j]) || tiles[j] === T.PLANK || elev[j] !== L - 1 || ramp[j]) break;
        col.push(j);
      }
      col.forEach((j, seg) => (ramp[j] = (d + 1) | (seg << 3) | (col.length << 5)));
    }
  }

  // ---------------------------------------------------------------- resource nodes
  const nodes: NodeSpawn[] = [];
  let nodeId = 1;
  const occupied = new Uint8Array(w * h);
  const markTown = () => {
    for (const t of towns) {
      const r = t.r / TILE + 1;
      const cx = (t.x - TILE / 2) / TILE;
      const cy = (t.y - TILE / 2) / TILE;
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (inb(x, y)) occupied[idx(x, y)] = 1;
    }
  };
  markTown();
  for (let i = 0; i < w * h; i++) if (ramp[i]) occupied[i] = 1;
  for (const c of crates) occupied[idx(Math.floor(c.x / TILE), Math.floor(c.y / TILE))] = 1;
  for (const n of npcs) occupied[idx(Math.floor(n.x / TILE), Math.floor(n.y / TILE))] = 1;

  // decorative props: barrels, crates, benches and lamps around towns and buildings
  const decoBlocked = (x: number, y: number) => {
    if (!inb(x, y) || occupiedDeco[idx(x, y)]) return true;
    const t = tiles[idx(x, y)];
    if (isWaterTile(t) || t === T.WALL || t === T.PLANK || t === T.CLIFF || ramp[idx(x, y)]) return true;
    const cx = px(x);
    const cy = px(y);
    for (const n of npcs) if (Math.abs(n.x - cx) < TILE * 2.2 && Math.abs(n.y - cy) < TILE * 2.2) return true;
    for (const c of campfires) if (Math.abs(c.x - cx) < TILE * 2 && Math.abs(c.y - cy) < TILE * 2) return true;
    for (const c of signs) if (Math.abs(c.x - cx) < TILE * 1.5 && Math.abs(c.y - cy) < TILE * 1.5) return true;
    for (const c of crates) if (Math.abs(c.x - cx) < TILE * 1.5 && Math.abs(c.y - cy) < TILE * 1.5) return true;
    for (const tw of towns) for (const tu of tw.turrets) if (Math.abs(tu.x - cx) < TILE * 1.5 && Math.abs(tu.y - cy) < TILE * 1.5) return true;
    for (const d of docks) if (Math.abs(d.x - cx) < TILE * 3 && Math.abs(d.y - cy) < TILE * 3) return true;
    return false;
  };
  const occupiedDeco = new Uint8Array(w * h);
  const decoNodes: NodeSpawn[] = [];
  const deco = (x: number, y: number, kind: string) => {
    if (decoBlocked(x, y)) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inb(x + dx, y + dy)) occupiedDeco[idx(x + dx, y + dy)] = 1;
    decoNodes.push({ id: 0, kind, x: px(x), y: px(y) });
    return true;
  };
  for (const tw of towns) {
    const tx = Math.floor(tw.x / TILE);
    const ty = Math.floor(tw.y / TILE);
    const rT = tw.r / TILE;
    const want = Math.round(8 + rT);
    let made = 0;
    for (let k = 0; k < want * 6 && made < want; k++) {
      const a = hash2(k, tx, seed + 501) * Math.PI * 2;
      const d = rT * (0.55 + hash2(ty, k, seed + 502) * 0.4);
      const x = Math.round(tx + Math.cos(a) * d);
      const y = Math.round(ty + Math.sin(a) * d);
      const r = hash2(x, y, seed + 503);
      const kind = r < 0.36 ? 'deco_barrel' : r < 0.56 ? 'deco_crate' : r < 0.66 ? 'deco_pallet' : r < 0.8 ? 'deco_bench' : r < 0.9 ? 'deco_lamp' : 'deco_picnic';
      if (deco(x, y, kind)) made++;
    }
  }
  for (const b of buildings) {
    // a few barrels and crates along the outside of each building
    for (let k = 0; k < 4; k++) {
      const side = Math.floor(hash2(b.x, k, seed + 511) * 4);
      const along = hash2(b.y, k, seed + 512);
      const x = side === 0 ? b.x - 2 : side === 1 ? b.x + b.w + 1 : Math.round(b.x + along * (b.w - 1));
      const y = side === 2 ? b.y - 2 : side === 3 ? b.y + b.h + 1 : Math.round(b.y + along * (b.h - 1));
      deco(x, y, hash2(x, y, seed + 513) < 0.6 ? 'deco_barrel' : 'deco_crate');
    }
  }
  for (const n of decoNodes) {
    n.id = nodeId++;
    nodes.push(n);
    occupied[idx(Math.floor(n.x / TILE), Math.floor(n.y / TILE))] = 1;
  }

  const islandOf = (x: number, y: number) => ISLANDS[island[idx(x, y)]].id;
  const place = (kind: string, x: number, y: number) => {
    nodes.push({ id: nodeId++, kind, x: px(x) + (hash2(x, y, seed + 5) - 0.5) * 14, y: px(y) + (hash2(y, x, seed + 6) - 0.5) * 14 });
    occupied[idx(x, y)] = 1;
  };
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = idx(x, y);
      if (occupied[i]) continue;
      const t = tiles[i];
      const r = hash2(x, y, seed + 17);
      const r2 = hash2(x, y, seed + 23);
      const isl = islandOf(x, y);
      if (t === T.FOREST) {
        if (r < 0.2) place(isl === 'herla' && r2 < 0.5 ? 'juniper' : r2 < 0.55 ? 'pine' : 'oak', x, y);
        else if (r < 0.215) place('plant_chanterelle', x, y);
      } else if (t === T.GRASS) {
        if (r < 0.03) place(isl === 'solbit' && r2 < 0.35 ? 'appletree' : isl === 'herla' && r2 < 0.4 ? 'juniper' : r2 < 0.5 ? 'oak' : 'pine', x, y);
        else if (r < 0.042) {
          const opts = isl === 'pix' ? ['bush_mezereon'] : isl === 'grune' ? ['bush_lingonberry', 'bush_raspberry'] : isl === 'herla' ? ['bush_lingonberry', 'bush_blackberry'] : ['bush_raspberry', 'bush_blackberry'];
          place(opts[Math.floor(r2 * opts.length)], x, y);
        } else if (r < 0.052) {
          const flowers = ['plant_kingcup', 'plant_windflower', 'plant_hepatica', 'plant_poppy'];
          place(flowers[Math.floor(r2 * flowers.length)], x, y);
        } else if (r < 0.06) {
          const crops = isl === 'main' ? ['plant_wheat', 'plant_sugar_beet', 'plant_carrot'] : isl === 'herla' ? ['plant_potato', 'plant_onion'] : isl === 'solbit' ? ['plant_cucumber', 'plant_wheat', 'plant_carrot'] : isl === 'raid' || isl === 'pix' ? ['plant_cabbage'] : ['plant_wheat', 'plant_potato'];
          place(crops[Math.floor(r2 * crops.length)], x, y);
        }
      } else if (t === T.SNOW) {
        if (r < 0.04) place('snowpine', x, y);
        else if (r < 0.048 && landValue[i] < 0.35) place('bush_cloudberry', x, y);
        else if (r < 0.051 && isl === 'krok') place('plant_chili', x, y);
      } else if (t === T.AUTUMN) {
        if (r < 0.06) place(r2 < 0.3 ? 'juniper' : 'autumntree', x, y);
        else if (r < 0.075) place('bush_blueberry', x, y);
        else if (r < 0.085) place(r2 < 0.5 ? 'plant_pumpkin' : 'plant_chanterelle', x, y);
      } else if (t === T.SWAMP) {
        if (r < 0.04) place('deadtree', x, y);
        else if (r < 0.048) place('plant_black_lotus', x, y);
        else if (r < 0.056) place('plant_chanterelle', x, y);
      } else if (t === T.ROCK) {
        if (r < 0.08) place(r2 < 0.75 ? 'rock' : 'ore', x, y);
      } else if (t === T.CAVE) {
        if (r < 0.09) place(r2 < 0.35 ? 'ore' : r2 < 0.55 ? 'titanium' : 'rock', x, y);
      } else if (t === T.SAND) {
        if (r < 0.006) place('rock', x, y);
      }
    }
  }

  // ---------------------------------------------------------------- fishing spots
  const fishSpots: FishSpot[] = [];
  let fishId = 1;
  for (let y = 3; y < h - 3; y += 1) {
    for (let x = 3; x < w - 3; x += 1) {
      const t = tiles[idx(x, y)];
      if (t !== T.WATER && t !== T.SWAMP_WATER) continue;
      // adjacent to walkable land?
      let landN = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const tt = get(x + dx, y + dy);
        if (!isWaterTile(tt) && tt !== T.CLIFF && tt !== T.WALL) landN++;
      }
      if (landN < 3) continue;
      const r = hash2(x, y, seed + 41);
      const isl = ISLANDS[island[idx(x, y)]];
      const inCave = biome[idx(x, y)] === Biome.CAVE || (isl.id === 'main' && Math.hypot(x - (M.cx + 44), y - (M.cy + 40)) < 5);
      const inLake = isl.id === 'main' && (Math.hypot(x - (M.cx - 4), y - (M.cy - 34)) < 11 || Math.hypot(x - (M.cx + 8), y - (M.cy - 40)) < 6);
      const density = inCave ? 0.25 : inLake ? 0.08 : 0.012;
      if (r > density) continue;
      // keep spots apart
      if (fishSpots.some((f) => Math.abs(f.x - px(x)) < TILE * 6 && Math.abs(f.y - px(y)) < TILE * 6)) continue;
      let table = 'coast';
      if (inCave) table = 'cave';
      else if (inLake) table = 'lake';
      else if (t === T.SWAMP_WATER || isl.biome === Biome.SWAMP) table = 'swamp';
      else if (isl.biome === Biome.COLD) table = 'cold';
      else if (isl.biome === Biome.WARM || isl.id === 'herla') table = 'warm';
      else if (isl.id === 'raid' || isl.id === 'lighthouse' || isl.id === 'grune') table = 'deep';
      fishSpots.push({ id: fishId++, x: px(x), y: px(y), table });
    }
  }

  // ---------------------------------------------------------------- wildlife
  const addSpawns = (islandId: string, creature: string, groups: number, n: number, onTiles: T[]) => {
    const isl = ISLANDS.find((i) => i.id === islandId)!;
    let tries = 0;
    let made = 0;
    while (made < groups && tries++ < 400) {
      const x = Math.round(isl.cx + rng.range(-isl.r, isl.r) * 0.8);
      const y = Math.round(isl.cy + rng.range(-isl.r, isl.r) * 0.8);
      if (!inb(x, y) || !onTiles.includes(get(x, y)) || occupied[idx(x, y)]) continue;
      if (towns.some((t) => Math.hypot(t.x - px(x), t.y - px(y)) < t.r + TILE * 6)) continue;
      spawns.push({ creature, x: px(x), y: px(y), r: 5 * TILE, n });
      made++;
    }
  };
  const green = [T.GRASS, T.FOREST];
  addSpawns('main', 'hazel_hen', 8, 3, green);
  addSpawns('main', 'fox', 3, 1, green);
  addSpawns('main', 'boar', 3, 2, green);
  addSpawns('main', 'duck', 3, 3, [T.GRASS, T.SAND]);
  addSpawns('main', 'goat', 2, 2, [T.ROCK]);
  addSpawns('main', 'moose', 2, 1, [T.FOREST]);
  addSpawns('main', 'wolf', 2, 2, [T.FOREST]);
  addSpawns('solbit', 'hazel_hen', 5, 3, green);
  addSpawns('solbit', 'duck', 3, 3, [T.GRASS, T.SAND]);
  addSpawns('solbit', 'fox', 2, 1, green);
  addSpawns('kuld', 'ptarmigan', 7, 3, [T.SNOW]);
  addSpawns('kuld', 'reindeer', 5, 3, [T.SNOW]);
  addSpawns('kuld', 'wolf', 4, 3, [T.SNOW]);
  addSpawns('kuld', 'wolverine', 3, 1, [T.SNOW, T.ROCK]);
  addSpawns('kuld', 'mount_elk', 2, 2, [T.SNOW]);
  addSpawns('kuld', 'hare', 4, 2, [T.SNOW]);
  addSpawns('kuld', 'seal', 3, 2, [T.SNOW]);
  addSpawns('kuld', 'lynx', 2, 1, [T.SNOW, T.ROCK]);
  addSpawns('herla', 'lynx', 1, 1, [T.FOREST, T.GRASS]);
  addSpawns('solbit', 'hare', 2, 2, green);
  addSpawns('krok', 'ptarmigan', 2, 2, [T.SNOW]);
  addSpawns('harst', 'peacock', 6, 3, [T.AUTUMN]);
  addSpawns('harst', 'boar', 3, 2, [T.AUTUMN]);
  addSpawns('harst', 'bear', 2, 1, [T.AUTUMN]);
  addSpawns('harst', 'mount_elk', 1, 2, [T.AUTUMN]);
  addSpawns('herla', 'capercaillie', 6, 3, green);
  addSpawns('herla', 'moose', 2, 1, green);
  addSpawns('herla', 'bear', 2, 1, [T.FOREST]);
  addSpawns('herla', 'goat', 2, 2, [T.ROCK, T.GRASS]);
  addSpawns('grune', 'capercaillie', 2, 2, green);
  addSpawns('teija', 'duck', 3, 2, [T.SWAMP]);

  return {
    seed, w, h, tiles, biome, nodes, fishSpots, crates, spawns, npcs, docks, towns, gates, regions,
    campfires, signs, researchTables, airstrips, startOutposts, elev, ramp, buildings,
  };
}

/** Name of the island at a pixel position (nearest centre within its radius). */
export function islandAt(px: number, py: number): string {
  const tx = px / TILE;
  const ty = py / TILE;
  let best = '바다';
  let bestD = Infinity;
  for (const isl of ISLANDS) {
    const d = Math.hypot(tx - isl.cx, ty - isl.cy) / isl.r;
    if (d < 1.15 && d < bestD) {
      bestD = d;
      best = isl.name;
    }
  }
  return best;
}

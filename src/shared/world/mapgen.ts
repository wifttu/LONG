// Deterministic archipelago generator. The client and the server both run it
// with the same seed, so only dynamic state has to travel over the network.

import { CAVE_TOP, MAP_H, MAP_W, MAP_W0, SURFACE_H, TILE } from '../constants';
import { Rng, fbm, hash2 } from '../rng';
import { applyPatch, patchFor, type MapPatch } from './mapedit';
import MAP_EDITS from './mapedits.json';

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
  /** the volcano's ground: dark ash and cinders */
  ASH = 19,
  /** molten rock in the volcano's crater: no one walks on it */
  LAVA = 20,
}
export const TILE_COUNT = 21;

export enum Biome {
  OCEAN = 0,
  NORMAL = 1,
  COLD = 2,
  WARM = 3,
  SWAMP = 4,
  CAVE = 5,
  /** the volcano island: warm, ash and lava */
  VOLCANO = 6,
}

export function isWaterTile(t: number): boolean {
  return t === T.WATER || t === T.DEEP || t === T.SWAMP_WATER;
}
/** Ground nothing walks into: rock masses, walls, and lava. */
export function isSolidTile(t: number): boolean {
  return t === T.CLIFF || t === T.WALL || t === T.LAVA;
}
/** Ground that stands up and blocks sight and shots: rock masses and walls (lava lies flat: one sees and shoots over it). */
export function isWallTile(t: number): boolean {
  return t === T.CLIFF || t === T.WALL;
}

export interface NodeSpawn {
  id: number;
  kind: string; // see NODE_KINDS
  x: number;
  y: number;
  /** turned by hand in the map editor (radians); otherwise the usual way for its kind */
  rot?: number;
  /** turned this way by the map code itself (radians), for a prop laid as a
   * rectangle (`box`); a turn by hand (`rot`) wins. Not an edit. */
  face?: number;
  /** moved in the map editor: where the map code put it (map px) */
  from?: [number, number];
  /** placed by hand in the map editor */
  added?: boolean;
  /** taken away in the editor while it is open (kind 'gone'): what it was */
  was?: string;
  /** laid by the map code after the hand edits were first made (the regions'
   * own things, the volcano): kept after the props placed by hand, so every
   * prop that was there before keeps its number */
  late?: boolean;
}
export interface FishSpot {
  id: number;
  x: number;
  y: number;
  table: string;
  /** placed by hand in the map editor */
  added?: boolean;
  /** made after the hand edits were first made (see NodeSpawn.late) */
  late?: boolean;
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
  /** board: the players' request board */
  kind: 'vending' | 'npc' | 'board';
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
  /** not a town to live in: a protected venue (no building, no wildlife), no dock, no traveler */
  venue?: boolean;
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
/** A way between the island world and the underground: a cave mouth up top, its exit below. */
export interface CaveLink {
  id: string;
  name: string;
  /** the mouth in the cliff (px), and where you stand when you come out of it */
  out: { x: number; y: number };
  outStand: { x: number; y: number };
  /** which way the mouth faces (radians, sim x/y) */
  face: number;
  /** the way out, inside the cave (px), and where you arrive when you come in */
  in: { x: number; y: number };
  inStand: { x: number; y: number };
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
  /** where each public rowing boat is tied up (px) and which way its bow points */
  boats: { x: number; y: number; face: number }[];
  /** Terrain level per tile (0 = shore level, 1-2 = plateaus, +1 for rock masses). */
  elev: Uint8Array;
  /** Ramp per tile: 0 none, 1-4 = slope going down towards N, E, S, W. */
  ramp: Uint8Array;
  /** Walled buildings (tiles, outer rect) for roofs. */
  buildings: { x: number; y: number; w: number; h: number }[];
  /** cave mouths and their ways out underground */
  caves: CaveLink[];
  /** tiles of the small islands only a boat reaches (named in the hand edits, set by applyPatch) */
  boatOnly?: Set<number>;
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
  /** rocks and veins: players climb up onto them (animals still go round) */
  climb?: boolean;
  /** climbable but too tall to step straight up onto from the ground (crates,
   * drums): only from something high enough beside it (a bench, a pallet, a
   * rock, a stack of furniture, higher ground) */
  tall?: boolean;
  /** low props one walks onto with a square top (pallets): half its side in
   * pixels, turned with the prop; stood on over that whole square instead of
   * only within `radius` */
  half?: number;
  /** a footprint that is a rectangle, not the circle of `radius`: half its
   * length and half its depth (px) along the model's own x and z, turned with
   * the prop (nodeTurn). A hut, a drying rack, a log bench: solid over that
   * whole rectangle, or stood on over it if low. */
  box?: [number, number];
  plant?: boolean;      // harvestable plant (counts for compendium)
  extra?: { item: string; p: number; min: number; max: number }; // bonus drop
  /** fruit picked by hand without felling the tree, one at a time: each tree
   * holds picks[0]..picks[1] (fixed per tree); it fills up again `regrow` s
   * after the last pick */
  fruit?: { item: string; picks: [number, number]; regrow: number };
}

/** How many times a fruit tree can be picked when full (3 or 4 for apples). */
export function fruitPicks(id: number, kind: string): number {
  const f = NODE_KINDS[kind]?.fruit;
  if (!f) return 0;
  const [a, b] = f.picks;
  return a + Math.min(b - a, Math.floor(hash2(id, 77, 4057) * (b - a + 1)));
}

export const NODE_KINDS: Record<string, NodeKind> = {};
const nk = (k: NodeKind) => {
  NODE_KINDS[k.kind] = k;
};
nk({ kind: 'oak', name: '참나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 10, regrow: 480, radius: 9 });
nk({ kind: 'pine', name: '소나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 10, regrow: 480, radius: 8 });
nk({ kind: 'snowpine', name: '눈 덮인 전나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 12, regrow: 600, radius: 8 });
nk({ kind: 'juniper', name: '향나무', item: 'juniper', min: 2, max: 3, tool: 'axe', hp: 12, regrow: 600, radius: 8 });
nk({ kind: 'appletree', name: '사과나무', item: 'wood', min: 1, max: 2, tool: 'axe', hp: 10, regrow: 480, radius: 9, fruit: { item: 'apple', picks: [3, 4], regrow: 300 } });
nk({ kind: 'autumntree', name: '단풍나무', item: 'wood', min: 2, max: 3, tool: 'axe', hp: 10, regrow: 480, radius: 9 });
nk({ kind: 'deadtree', name: '죽은 나무', item: 'wood', min: 1, max: 2, tool: 'axe', hp: 6, regrow: 600, radius: 7 });
nk({ kind: 'rock', name: '바위', item: 'stone', min: 2, max: 4, tool: 'pickaxe', hp: 10, regrow: 600, radius: 12, extra: { item: 'metal_scrap', p: 0.25, min: 1, max: 1 } });
nk({ kind: 'ore', name: '금속 광맥', item: 'metal_scrap', min: 1, max: 3, tool: 'pickaxe', hp: 12, regrow: 900, radius: 12 });
nk({ kind: 'titanium', name: '티타늄 광맥', item: 'titanium_ore', min: 1, max: 2, tool: 'pickaxe', hp: 16, regrow: 1200, radius: 12 });
// the mining cave
nk({ kind: 'cave_rock', name: '동굴 바위', item: 'stone', min: 2, max: 4, tool: 'pickaxe', hp: 10, regrow: 600, radius: 12, extra: { item: 'fossil', p: 0.06, min: 1, max: 1 } });
nk({ kind: 'coal', name: '석탄 광맥', item: 'coal', min: 1, max: 3, tool: 'pickaxe', hp: 12, regrow: 900, radius: 12 });
nk({ kind: 'quartz', name: '석영 결정', item: 'quartz', min: 1, max: 2, tool: 'pickaxe', hp: 14, regrow: 1200, radius: 12 });
nk({ kind: 'gold', name: '금 광맥', item: 'gold_ore', min: 1, max: 2, tool: 'pickaxe', hp: 18, regrow: 1500, radius: 12 });
nk({ kind: 'amethyst', name: '자수정 결정', item: 'amethyst', min: 1, max: 1, tool: 'pickaxe', hp: 20, regrow: 1800, radius: 12 });
// each region's own: frost crystal on the snow, old trees in the autumn woods,
// pearl oysters on the fishing island's beaches, sulfur vents and obsidian on
// the volcano (the swamp's poison mushroom is with the plants below)
nk({ kind: 'frost_crystal', name: '서리 수정', item: 'frost_crystal', min: 1, max: 2, tool: 'pickaxe', hp: 14, regrow: 1200, radius: 12 });
nk({ kind: 'old_tree', name: '고목', item: 'old_wood', min: 2, max: 4, tool: 'axe', hp: 20, regrow: 1200, radius: 14 });
nk({ kind: 'pearl_oyster', name: '진주조개', item: 'oyster', min: 1, max: 2, tool: 'hand', regrow: 600, radius: 0, extra: { item: 'pearl', p: 0.12, min: 1, max: 1 } });
nk({ kind: 'sulfur', name: '유황 분기공', item: 'sulfur', min: 1, max: 3, tool: 'pickaxe', hp: 10, regrow: 900, radius: 12, height: 0.62 });
nk({ kind: 'obsidian', name: '흑요석 바위', item: 'obsidian', min: 1, max: 2, tool: 'pickaxe', hp: 16, regrow: 1200, radius: 12, extra: { item: 'stone', p: 0.5, min: 1, max: 2 } });
for (const p of ['cloudberry', 'mezereon', 'raspberry', 'blackberry', 'blueberry', 'lingonberry']) {
  nk({ kind: 'bush_' + p, name: p, item: p, min: 2, max: 4, tool: 'hand', regrow: 300, radius: 0, plant: true });
}
for (const p of ['kingcup', 'windflower', 'hepatica', 'poppy', 'black_lotus', 'wheat', 'sugar_beet', 'pumpkin', 'potato', 'chili', 'carrot', 'onion', 'cucumber', 'cabbage', 'chanterelle', 'poison_mushroom']) {
  nk({ kind: 'plant_' + p, name: p, item: p, min: 1, max: 2, tool: 'hand', regrow: 360, radius: 0, plant: true });
}

// Decorative props around towns and buildings: solid, not harvestable.
for (const [kind, name, radius, height] of [['deco_barrel', '드럼통', 9, 0.95], ['deco_crate', '나무 상자', 11, 0.85], ['deco_pallet', '팔레트', 13, 0.3], ['deco_bench', '벤치', 10, 0.6], ['deco_lamp', '가로등', 5, 2.4], ['deco_picnic', '피크닉 테이블', 15, 0.8]] as const) {
  nk({ kind, name, regrow: 0, radius, height });
}
// by the lake: flat stones and stumps at the water's edge to stand on and fish
// from, a rowing boat tied up at a pier, reeds and lily pads on the water
for (const [kind, name, radius, height] of [['deco_flatrock', '넓적 바위', 17, 0.42], ['deco_stump', '그루터기', 12, 0.45], ['deco_reed', '갈대', 0, 0], ['deco_lily', '수련잎', 0, 0]] as const) {
  nk({ kind, name, regrow: 0, radius, height });
}
// and on the shore: a fisher's hut by the north pier (a decoration: shut, not
// gone into), a rack of fish drying beside it, split logs to sit on by the
// water. Rectangles, turned the way the map lays them (rot)
nk({ kind: 'deco_hut', name: '낚시 오두막', regrow: 0, radius: 30, height: 2.1, box: [30, 30] });
nk({ kind: 'deco_fishrack', name: '생선 건조대', regrow: 0, radius: 8, height: 1.45, box: [30, 8] });
nk({ kind: 'deco_logbench', name: '통나무 의자', regrow: 0, radius: 9, height: 0.42, box: [29, 9] });
// a prop taken away in the map editor while it is open (see mapedit.ts)
nk({ kind: 'gone', name: '', regrow: 0, radius: 0 });
// trees, rocks and veins are all far taller than a step
for (const k of Object.values(NODE_KINDS)) if (k.radius && k.height === undefined) k.height = k.tool === 'pickaxe' ? 1.05 : 3;
for (const k of Object.values(NODE_KINDS)) if (k.tool === 'pickaxe' && k.radius) k.climb = true;
// and so are the props one would clamber onto: benches, crates, drums, picnic tables
for (const id of ['deco_bench', 'deco_crate', 'deco_barrel', 'deco_picnic']) NODE_KINDS[id].climb = true;
// ...though a crate or a drum is nearly as tall as a person: up from something beside it
for (const id of ['deco_crate', 'deco_barrel']) NODE_KINDS[id].tall = true;
// a pallet is a square deck about 37 px a side (the model is 1.15 tiles): walk on it to its very edge
NODE_KINDS.deco_pallet.half = 18.5;

/** Which way prop n is turned (radians, about the up axis): by hand in the map editor, else as the map code laid it, else not at all. */
export const nodeTurn = (n: NodeSpawn): number => n.rot ?? n.face ?? 0;

/**
 * How far (x,y) lies from the middle of prop n, measured square to its sides
 * (the larger of the two distances along them). One not turned by hand lies
 * square to the map (the quarter turns props get change nothing for a square).
 */
export function squareReach(n: NodeSpawn, x: number, y: number): number {
  const a = nodeTurn(n); // undo the model's turn about y (map y is world z)
  const dx = x - n.x;
  const dy = y - n.y;
  return Math.max(Math.abs(dx * Math.cos(a) - dy * Math.sin(a)), Math.abs(dx * Math.sin(a) + dy * Math.cos(a)));
}

/** How far past the edge of a square deck (pallets) one still stands on it (px): a shoe's reach. */
export const DECK_EDGE = 4;

/** Is (x,y) on the square top of prop n (a kind with `half`, such as a pallet), widened by `pad` px? */
export function onSquareTop(n: NodeSpawn, x: number, y: number, pad = 0): boolean {
  const half = NODE_KINDS[n.kind]?.half;
  return !!half && squareReach(n, x, y) < half + pad;
}

/**
 * How far (px) (x,y) lies outside the footprint of prop n (below 0: inside
 * it, by as much): the circle of its kind's radius, or its turned rectangle
 * (`box`; one not turned by the map or by hand lies along the map's x).
 */
export function nodeGap(n: NodeSpawn, x: number, y: number): number {
  const k = NODE_KINDS[n.kind];
  const dx = x - n.x;
  const dy = y - n.y;
  if (!k?.box) return Math.hypot(dx, dy) - (k?.radius ?? 0);
  const a = nodeTurn(n); // undo the model's turn, as in squareReach
  const ox = Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) - k.box[0];
  const oy = Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) - k.box[1];
  return ox > 0 || oy > 0 ? Math.hypot(Math.max(ox, 0), Math.max(oy, 0)) : Math.max(ox, oy);
}

/** The point of a rectangular prop's footprint (`box`) nearest (x,y): (x,y) itself inside it; the middle of a round one. */
export function boxClosest(n: NodeSpawn, x: number, y: number): { x: number; y: number } {
  const b = NODE_KINDS[n.kind]?.box;
  if (!b) return { x: n.x, y: n.y };
  const a = nodeTurn(n);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = x - n.x;
  const dy = y - n.y;
  const lx = Math.max(-b[0], Math.min(b[0], dx * c - dy * s));
  const ly = Math.max(-b[1], Math.min(b[1], dx * s + dy * c));
  return { x: n.x + lx * c + ly * s, y: n.y - lx * s + ly * c };
}

/** The tiles [x, y] a rectangular prop (`box`) stands on: those whose middle lies within it, or within `pad` px of it. */
export function boxTiles(n: NodeSpawn, pad = 0): [number, number][] {
  const b = NODE_KINDS[n.kind]?.box;
  if (!b) return [[Math.floor(n.x / TILE), Math.floor(n.y / TILE)]];
  const r = Math.hypot(b[0], b[1]) + pad;
  const out: [number, number][] = [];
  for (let ty = Math.floor((n.y - r) / TILE); ty <= Math.floor((n.y + r) / TILE); ty++) {
    for (let tx = Math.floor((n.x - r) / TILE); tx <= Math.floor((n.x + r) / TILE); tx++) {
      if (nodeGap(n, (tx + 0.5) * TILE, (ty + 0.5) * TILE) < pad) out.push([tx, ty]);
    }
  }
  return out;
}

/** The furthest (px) any prop's footprint reaches from its middle: how far round a point to look for props touching it. */
export const NODE_REACH = Math.max(20, ...Object.values(NODE_KINDS).map((k) => (k.box ? Math.ceil(Math.hypot(k.box[0], k.box[1])) : k.radius)));

// Fish tables: which fish can bite at a spot, by rarity weight. Some of them
// bite only at night, in the rain or in the snow (see FISH `when`).
export const FISH_TABLES: Record<string, string[]> = {
  lake: ['perch', 'pike', 'catfish', 'trout', 'rainbow_trout', 'whitefish', 'burbot', 'loach'],
  coast: ['salmon', 'perch', 'haddock', 'tuna', 'cod', 'lanternfish', 'mullet'],
  cold: ['cod', 'haddock', 'salmon', 'arctic_char', 'salmon_shark', 'smelt', 'greenland_shark'],
  warm: ['tuna', 'redfish', 'black_grouper', 'stingray', 'misty_grouper', 'swordfish', 'mullet', 'oarfish'],
  swamp: ['catfish', 'eel', 'pike', 'perch', 'burbot', 'loach'],
  cave: ['cave_crab', 'axolotl'],
  deep: ['tuna', 'cod', 'swordfish', 'salmon_shark', 'misty_grouper', 'lanternfish', 'oarfish'],
  // the contest lake: a bit of everything, so any catch can change the standings
  contest: ['perch', 'salmon', 'trout', 'haddock', 'rainbow_trout', 'whitefish', 'redfish', 'misty_grouper'],
  // out in the middle of the main lake, only by boat: the lake's fish, the better ones a little likelier
  lake_heart: ['perch', 'pike', 'catfish', 'trout', 'rainbow_trout', 'whitefish', 'burbot', 'loach'],
};
/** Spots whose better fish (all but the common ones) bite more often, by this much. */
export const TABLE_LUCK: Record<string, number> = { lake_heart: 1.35 };
/** How far (tiles) the heart-of-the-lake spots keep from any dry ground: beyond
 * the longest cast (150 px, and the 20 px more the server allows) by over a tile. */
const HEART_OFF = 6.6;

interface IslandDef {
  id: string;
  name: string;
  /** a spot well inside the island (tiles), for scattering wildlife */
  cx: number;
  cy: number;
  /** rough size (tiles) */
  r: number;
  /** the land: overlapping ellipses [cx, cy, rx, ry, rotation] in tiles */
  parts: [number, number, number, number, number][];
  biome: Biome;
  base: T;
}

// Big islands packed close with narrow straits between them, small islands out
// at sea. Names are working titles (what each island is for) until the final ones.
export const ISLANDS: IslandDef[] = [
  { id: 'main', name: '본섬', cx: 480, cy: 430, r: 170, biome: Biome.NORMAL, base: T.GRASS,
    parts: [[480, 420, 190, 140, 0.1], [425, 520, 120, 85, -0.3], [565, 330, 105, 72, 0.4], [390, 330, 85, 65, 0.2]] },
  { id: 'farm', name: '농사섬', cx: 160, cy: 420, r: 110, biome: Biome.NORMAL, base: T.GRASS, parts: [[160, 420, 95, 165, -0.1]] },
  { id: 'fish', name: '낚시섬', cx: 140, cy: 705, r: 80, biome: Biome.NORMAL, base: T.GRASS, parts: [[140, 705, 88, 74, 0.3]] },
  { id: 'hunt', name: '사냥섬', cx: 470, cy: 715, r: 110, biome: Biome.WARM, base: T.AUTUMN, parts: [[470, 715, 210, 85, -0.05], [355, 700, 58, 52, 0.2]] },
  { id: 'military', name: '군사섬', cx: 825, cy: 420, r: 120, biome: Biome.COLD, base: T.SNOW, parts: [[825, 410, 98, 185, 0.08], [870, 255, 58, 68, 0.3]] },
  { id: 'swamp', name: '늪섬', cx: 230, cy: 160, r: 100, biome: Biome.SWAMP, base: T.SWAMP, parts: [[230, 160, 150, 75, 0.15]] },
  { id: 'arena', name: '아레나섬', cx: 520, cy: 115, r: 55, biome: Biome.NORMAL, base: T.GRASS, parts: [[520, 115, 70, 48, 0]] },
  { id: 'mine', name: '채굴섬', cx: 905, cy: 95, r: 55, biome: Biome.NORMAL, base: T.ROCK, parts: [[905, 95, 62, 50, 0.6]] },
  { id: 'casino', name: '카지노섬', cx: 880, cy: 900, r: 28, biome: Biome.NORMAL, base: T.GRASS, parts: [[880, 900, 32, 26, 0]] },
  { id: 'boss', name: '보스섬', cx: 100, cy: 905, r: 44, biome: Biome.NORMAL, base: T.GRASS, parts: [[100, 905, 46, 42, 0]] },
  { id: 'exchange', name: '교환섬', cx: 25, cy: 470, r: 16, biome: Biome.NORMAL, base: T.GRASS, parts: [[25, 470, 15, 13, 0]] },
  { id: 'bunker', name: '벙커섬', cx: 935, cy: 640, r: 28, biome: Biome.COLD, base: T.SNOW, parts: [[935, 640, 28, 32, 0]] },
  // rare plants: the only place black lotus grows wild
  { id: 'flower', name: '희귀식물섬', cx: 560, cy: 908, r: 50, biome: Biome.NORMAL, base: T.GRASS, parts: [[555, 905, 70, 40, 0.05], [612, 924, 36, 24, 0.25]] },
  // the weekly fishing contest: a port on the west shore, the contest lake in the middle
  { id: 'contest', name: '낚시대회섬', cx: 812, cy: 765, r: 85, biome: Biome.NORMAL, base: T.GRASS, parts: [[812, 768, 92, 72, 0.12], [858, 716, 40, 32, 0.5]] },
  // small islands out at sea: nothing built on them, somewhere to land a boat
  ...([[380, 55, 9, 7], [700, 60, 10, 8], [690, 200, 8, 7], [40, 610, 7, 6], [250, 860, 9, 7], [960, 790, 9, 8], [690, 575, 7, 6], [450, 38, 6, 5], [978, 420, 6, 5]] as const).map(
    ([cx, cy, rx, ry], k): IslandDef => ({ id: 'islet' + k, name: '작은 섬', cx, cy, r: Math.max(rx, ry), biome: Biome.NORMAL, base: T.GRASS, parts: [[cx, cy, rx, ry, k * 0.7]] }),
  ),
  // the volcano, east of all the rest (the map grew east for it): ash slopes
  // rising in rings to a crater of lava, black sand round it, a small port on
  // its west shore. (Last in the list, so nothing before it changes.)
  { id: 'volcano', name: '화산섬', cx: 1112, cy: 500, r: 88, biome: Biome.VOLCANO, base: T.ASH,
    parts: [[1115, 497, 86, 74, 0.25], [1062, 552, 40, 32, -0.3], [1150, 430, 40, 30, 0.6]] },
];
/** the middle of the volcano's crater (tiles) */
export const CRATER = { x: 1117, y: 492 };
/** open sea, for tiles that belong to no island */
const SEA: IslandDef = { id: 'sea', name: '바다', cx: 0, cy: 0, r: 99, biome: Biome.OCEAN, base: T.DEEP, parts: [] };

export function tileCenter(tx: number, ty: number): { x: number; y: number } {
  return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 };
}

/**
 * The map for a seed. Nothing changes a map once it is made, so the last one is
 * kept: the local game's simulation and its renderer share it instead of
 * building it twice.
 */
let lastMap: { seed: number; map: WorldMap } | null = null;
export function generateWorld(seed: number, edits: MapPatch | null | undefined = officialEdits(seed)): WorldMap {
  if (lastMap?.seed === seed) return lastMap.map;
  const map = buildWorld(seed);
  // the hand edits made in the map editor, on top
  applyPatch(map, edits);
  lastMap = { seed, map };
  return map;
}

/** The hand edits made in the map editor that belong to the map for a seed. */
export function officialEdits(seed: number): MapPatch | undefined {
  // JSON imports type tuples as loose arrays; applyPatch checks every entry anyway
  return patchFor((MAP_EDITS as unknown as Record<string, MapPatch | undefined>)[String(seed)], MAP_W);
}

/** Use a map loaded from a baked file (it's the one this seed would make). */
export function primeWorld(map: WorldMap) {
  lastMap = { seed: map.seed, map };
}

/** The islands as the map code makes them, before the hand edits (the baked map file holds this). */
export function buildWorld(seed: number): WorldMap {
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
  // Each island is a few overlapping ellipses with a wavy outline; a tile belongs
  // to the island whose shape it is deepest inside. landValue: 1 at a centre, 0 on
  // the shore, negative out at sea; landR: tiles per unit of landValue there.
  const landValue = new Float32Array(w * h).fill(-9);
  const landR = new Float32Array(w * h).fill(30);
  ISLANDS.forEach((isl, ii) => isl.parts.forEach(([pcx, pcy, rx, ry, rot], k) => {
    const reach = Math.max(rx, ry) * 1.4 + 10;
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    // the outline's wobble depends only on the angle: worked out once round the circle
    const AN = 720;
    const tab = new Float32Array(AN + 1);
    for (let q = 0; q <= AN; q++) {
      const ang = (q / AN) * Math.PI * 2 - Math.PI;
      tab[q] = fbm(Math.cos(ang) * 2.2 + ii * 7 + k * 13, Math.sin(ang) * 2.2 + ii * 3 + k * 5, seed + 11, 3);
    }
    for (let y = Math.max(0, Math.floor(pcy - reach)); y < Math.min(h, pcy + reach); y++) {
      for (let x = Math.max(0, Math.floor(pcx - reach)); x < Math.min(w, pcx + reach); x++) {
        const dx = x - pcx;
        const dy = y - pcy;
        const lx = dx * c + dy * sn;
        const ly = -dx * sn + dy * c;
        const e = Math.hypot(lx / rx, ly / ry);
        if (e > 1.6) continue;
        const f = ((Math.atan2(ly / ry, lx / rx) + Math.PI) / (Math.PI * 2)) * AN;
        const q = Math.min(AN - 1, Math.floor(f));
        const n = tab[q] + (tab[q + 1] - tab[q]) * (f - q);
        const scale = 0.88 + 0.24 * n;
        const v = 1 - e / scale;
        const i = idx(x, y);
        if (v > landValue[i]) {
          landValue[i] = v;
          island[i] = ii;
          landR[i] = e > 1e-3 ? (Math.hypot(lx, ly) / e) * scale : Math.min(rx, ry) * scale;
        }
      }
    }
  }));
  const islOf = (i: number) => (island[i] >= 0 ? ISLANDS[island[i]] : SEA);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      if (island[i] < 0) continue;
      const isl = ISLANDS[island[i]];
      // a few tiles of wobble along every coast, the same size on big and small islands
      const R = Math.max(8, landR[i]);
      const v0 = landValue[i];
      const v = Math.abs(v0) * R < 6 ? v0 + ((fbm(x / 26, y / 26, seed + 13, 2) - 0.5) * 9) / R : v0;
      landValue[i] = v;
      if (v > 3 / R) {
        tiles[i] = isl.base;
        biome[i] = isl.biome;
      } else if (v > 0) {
        tiles[i] = isl.biome === Biome.COLD ? T.SNOW : isl.biome === Biome.SWAMP ? T.SWAMP : T.SAND;
        biome[i] = isl.biome;
      } else if (v > -5 / R) {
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
      } else if (t === T.ASH) {
        // the volcano: patches of bare rock in the ash
        const m = fbm(x / 16, y / 16, seed + 601, 3);
        if (m > 0.7 && landValue[i] > 0.2) tiles[i] = T.ROCK;
      }
    }
  }

  // ---------------------------------------------------------------- elevation (terraces)
  /** the volcano's cone: rings of ground rising to the crater's rim, the crater floor a level below the rim */
  const volcanoLevel = (x: number, y: number, lv: number) => {
    if (lv < 0.1) return 0;
    const d = Math.hypot(x - CRATER.x, y - CRATER.y) * (0.88 + 0.24 * fbm(x / 13, y / 13, seed + 613, 2));
    if (d < 11) return 2;
    if (d < 18) return 3;
    if (d < 34) return 2;
    if (d < 54) return 1;
    return 0;
  };
  const elev = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      if (isWaterTile(tiles[i])) continue;
      const isl = islOf(i);
      if (isl.biome === Biome.SWAMP || isl.r < 20) continue;
      const lv = landValue[i];
      if (isl.biome === Biome.VOLCANO) {
        elev[i] = volcanoLevel(x, y, lv);
        continue;
      }
      const e = fbm(x / 19, y / 19, seed + 301, 3);
      let L = 0;
      if (e > 0.55 && lv > 0.18) L = 1;
      if (e > 0.65 && lv > 0.34) L = 2;
      elev[i] = L;
    }
  }
  /** boxes (tiles, inclusive) round the islands that have terraces: the only places they need tidying */
  const terraceBoxes: [number, number, number, number][] = ISLANDS.filter((isl) => isl.biome !== Biome.SWAMP && isl.r >= 20).map((isl) => {
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    for (const [cx, cy, rx, ry, rot] of isl.parts) {
      // the rotated ellipse's extent, with room for the wavy outline
      const hx = Math.hypot(rx * Math.cos(rot), ry * Math.sin(rot)) * 1.15 + 8;
      const hy = Math.hypot(rx * Math.sin(rot), ry * Math.cos(rot)) * 1.15 + 8;
      x0 = Math.min(x0, cx - hx);
      y0 = Math.min(y0, cy - hy);
      x1 = Math.max(x1, cx + hx);
      y1 = Math.max(y1, cy + hy);
    }
    return [Math.max(1, Math.floor(x0)), Math.max(1, Math.floor(y0)), Math.min(w - 2, Math.ceil(x1)), Math.min(h - 2, Math.ceil(y1))];
  });
  // remove specks so terraces have clean outlines
  for (let pass = 0; pass < 3; pass++) {
    const prev = elev.slice();
    for (const [bx0, by0, bx1, by1] of terraceBoxes) for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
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
    // (without the lone tiles a round edge pokes out at its four ends: each
    // would leave a one-tile notch in the ground round it)
    const inside = (x: number, y: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (!inb(x, y) || !inside(x, y) || +inside(x - 1, y) + +inside(x + 1, y) + +inside(x, y - 1) + +inside(x, y + 1) < 2) continue;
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
  /** centre lines of the roads (and the land part of piers), smoothed and given ramps once the terrain is done */
  const roadPaths: [number, number][][] = [];
  /**
   * A road: straight runs (along the longer way first, then across), `width`
   * tiles wide with rounded corners. Its levels are evened out later.
   */
  const road = (x0: number, y0: number, x1: number, y1: number, width = 3) => {
    const cells: [number, number][] = [];
    const sx = Math.sign(x1 - x0);
    const sy = Math.sign(y1 - y0);
    if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
      for (let x = x0; x !== x1 + sx || (sx === 0 && cells.length === 0); x += sx || 1) {
        cells.push([x, y0]);
        if (sx === 0) break;
      }
      for (let y = y0 + sy; sy !== 0 && y !== y1 + sy; y += sy) cells.push([x1, y]);
    } else {
      for (let y = y0; y !== y1 + sy; y += sy) cells.push([x0, y]);
      for (let x = x0 + sx; sx !== 0 && x !== x1 + sx; x += sx) cells.push([x, y1]);
    }
    const R2 = (width / 2) ** 2 + 0.25;
    for (const [cx, cy] of cells) {
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
        if (ox * ox + oy * oy > R2) continue;
        const t = get(cx + ox, cy + oy);
        if (!isWaterTile(t) && t !== T.WALL && t !== T.FLOOR && t !== T.CONCRETE && t !== T.PLANK) set(cx + ox, cy + oy, T.ROAD);
      }
    }
    roadPaths.push(cells);
  };
  /** Walk from (x,y) in direction (dx,dy) until water and lay a pier. Returns pier tip (tiles). */
  const pier = (x: number, y: number, dx: number, dy: number, len = 6) => {
    let cx = x;
    let cy = y;
    let guard = 0;
    const way: [number, number][] = [];
    while (!isWaterTile(get(cx, cy)) && guard++ < 80) {
      set(cx, cy, T.ROAD);
      set(cx + Math.abs(dy), cy + Math.abs(dx), T.ROAD);
      way.push([cx, cy]);
      cx += dx;
      cy += dy;
    }
    roadPaths.push(way);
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

  /** lakes (tiles), for their fishing spots */
  const lakes: { x: number; y: number; r: number }[] = [];
  const lake = (x: number, y: number, r: number) => {
    fillCircle(x, y, r, T.WATER, true);
    lakes.push({ x, y, r });
  };
  /**
   * The lake in the middle of the main island, made for fishing: the shore is
   * low all the way round (the water is reached from the ground, never from a
   * wall above it) and sandy in the coves; piers run out over the water, rocky
   * points, flat stones and stumps at the water's edge are there to stand on,
   * and fishing spots lie all along it. `C`: the lake's circles [x, y, r]
   * (tiles, already filled with water). What goes on it (props, fishing
   * spots, in tiles) is returned for later, when nodes and spots are laid out.
   */
  const lakeside = (C: [number, number, number][]) => {
    /** tiles from the water's edge (below 0: out on the water) */
    const edge = (x: number, y: number) => Math.min(...C.map(([cx, cy, r]) => Math.hypot(x - cx, y - cy) - r));
    const X0 = Math.min(...C.map(([cx, , r]) => cx - r)) - 11;
    const X1 = Math.max(...C.map(([cx, , r]) => cx + r)) + 11;
    const Y0 = Math.min(...C.map(([, cy, r]) => cy - r)) - 11;
    const Y1 = Math.max(...C.map(([, cy, r]) => cy + r)) + 11;
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      if (!inb(x, y)) continue;
      const i = idx(x, y);
      const d = edge(x, y);
      // flat and low by the water, a step down from any higher ground behind
      if (d <= 5.5) {
        elev[i] = 0;
        levelled[i] = 1;
      } else if (d <= 9.5 && elev[i] > 1) elev[i] = 1;
      // sand at the water's edge, wider in the coves
      const t = tiles[i];
      if (!isWaterTile(t) && t !== T.ROAD && t !== T.PLANK && d < (fbm(x / 7, y / 7, seed + 711, 2) > 0.55 ? 3 : 1.5)) tiles[i] = T.SAND;
    }

    // no lone tile of water poking into the shore (where a circle's edge
    // just touches a row of tiles): it is beach
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      if (get(x, y) !== T.WATER || edge(x, y) > 0) continue;
      let n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (isWaterTile(get(x + dx, y + dy))) n++;
      if (n <= 1) set(x, y, T.SAND);
    }

    const props: { kind: string; x: number; y: number; rot?: number }[] = [];
    const spots: { x: number; y: number }[] = [];
    /** places nothing else goes near: [x, y, r] (tiles) */
    const busy: [number, number, number][] = [];
    const prop = (kind: string, p: { x: number; y: number }) => {
      props.push({ kind, x: p.x, y: p.y });
      busy.push([p.x, p.y, 1]);
    };
    /**
     * A prop longer than it is wide (a hut, a drying rack, a log bench) at
     * (x, y) (tiles), turned `rot` (0: along the map's x): only on dry, level
     * ground clear of the planks, the road and anything laid already.
     */
    const longProp = (kind: string, p: { x: number; y: number }, rot: number) => {
      const n = { id: 0, kind, x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE, face: rot };
      const under = boxTiles(n, 6);
      const level = elev[idx(Math.round(p.x), Math.round(p.y))];
      for (const [x, y] of under) {
        const t = get(x, y);
        if (!inb(x, y) || isWaterTile(t) || t === T.PLANK || t === T.ROAD || t === T.CLIFF || t === T.WALL || elev[idx(x, y)] !== level) return;
      }
      // nothing laid already within its reach of the rectangle
      if (busy.some(([bx, by, br]) => nodeGap(n, (bx + 0.5) * TILE, (by + 0.5) * TILE) < br * TILE)) return;
      const b = NODE_KINDS[kind].box!;
      props.push({ kind, x: p.x, y: p.y, rot });
      busy.push([p.x, p.y, Math.hypot(b[0], b[1]) / TILE]);
    };
    const clear = (x: number, y: number, r: number) => !busy.some(([bx, by, br]) => Math.hypot(x - bx, y - by) < r + br);
    /** a fishing spot here, if it is open water and not too near another */
    const want = (p: { x: number; y: number }) => {
      if (get(Math.round(p.x), Math.round(p.y)) !== T.WATER || !clear(p.x, p.y, 0.2)) return;
      if (spots.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < 3.6)) return;
      spots.push({ x: p.x, y: p.y });
    };

    /** a pier from the shore at (x, y) out over the water in direction (dx, dy):
     * two planks wide and `len` long, ending in a deck `pw` across (even) and `pl` along */
    const pierOut = (x: number, y: number, dx: number, dy: number, len: number, pw: number, pl: number) => {
      let cx = x;
      let cy = y;
      for (let g = 0; g < 12 && !isWaterTile(get(cx, cy)); g++) {
        cx += dx;
        cy += dy;
      }
      const ax = Math.abs(dy);
      const ay = Math.abs(dx);
      /** tiles `along` the pier from where it leaves the shore and `across` it (0 and 1: the walk) */
      const at = (along: number, across: number) => ({ x: cx + dx * along + ax * across, y: cy + dy * along + ay * across });
      const lay = (along: number, across: number) => {
        const p = at(along, across);
        set(p.x, p.y, T.PLANK);
        busy.push([p.x, p.y, 0.9]);
      };
      for (let k = 0; k < len; k++) for (const a of [0, 1]) lay(k, a);
      for (let k = len; k < len + pl; k++) for (let a = 1 - pw / 2; a <= pw / 2; a++) lay(k, a);
      const end = len + pl - 1;
      // fishing off the end (the rest of the pier is covered with the shore, below)
      want(at(end + 2.3, 0.5));
      // a lamp where it leaves the shore and one at the far corner, things stacked on the deck
      prop('deco_lamp', at(-2, -1));
      prop('deco_lamp', at(end, 1 - pw / 2));
      prop('deco_crate', at(end, pw / 2));
      prop('deco_barrel', at(len, pw / 2));
      return { at, len, end };
    };
    const N = pierOut(470, 399, 0, 1, 6, 4, 3);
    const E = pierOut(497, 427, -1, 0, 5, 4, 3);
    // the main one, at the end of the road from the outpost: a wide deck with seats
    road(480, 452, 475, 450);
    const S = pierOut(475, 450, 0, -1, 7, 6, 4);
    const W = pierOut(432, 446, 1, 0, 4, 4, 3);
    prop('deco_bench', S.at(S.len + 1.5, -2));
    prop('deco_bench', S.at(S.len + 1.5, 3));
    prop('deco_bench', N.at(-2, 3));
    prop('deco_bench', W.at(-2, 2));
    // a public rowing boat tied up alongside the east pier, bow out over the lake
    const boatAt = E.at(2, 2);
    busy.push([boatAt.x, boatAt.y, 1.3]);
    const boats = [{ x: px(boatAt.x), y: px(boatAt.y), face: Math.PI }];
    // a fire to cook the catch on and a table by the road
    campfires.push({ x: px(470), y: px(451) });
    busy.push([470, 451, 1.5]);
    prop('deco_picnic', { x: 468, y: 454 });

    /** a sandy point running out into the water from the shore of circle c at
     * `deg` degrees, `len` tiles, grass along its middle and flat stones on it */
    const point = (c: number, deg: number, len: number) => {
      const [cx, cy, r] = C[c];
      const ux = Math.cos((deg * Math.PI) / 180);
      const uy = Math.sin((deg * Math.PI) / 180);
      const laid = new Set<number>();
      for (let s = -1; s <= len; s += 0.25) {
        const half = Math.min(1.4, (len - s) * 1.2 + 0.3);
        for (let o = -half; o <= half; o += 0.25) {
          const x = Math.round(cx + ux * (r - s) - uy * o);
          const y = Math.round(cy + uy * (r - s) + ux * o);
          if (laid.has(idx(x, y))) continue;
          laid.add(idx(x, y));
          set(x, y, Math.abs(o) < 0.6 && s < len - 1.6 ? T.GRASS : T.SAND);
          busy.push([x, y, 0.6]);
        }
      }
      // a flat stone on the end to fish from, another along one side
      const tip = { x: Math.round(cx + ux * (r - len + 0.6)), y: Math.round(cy + uy * (r - len + 0.6)) };
      prop('deco_flatrock', tip);
      want({ x: tip.x - ux * 2.4, y: tip.y - uy * 2.4 });
      prop('deco_flatrock', { x: Math.round(cx + ux * (r - len / 2 + 0.5) - uy * 1.1), y: Math.round(cy + uy * (r - len / 2 + 0.5) + ux * 1.1) });
    };
    point(0, 200, 5);
    point(0, 325, 5);

    /** a flat stone or a stump right at the water's edge on circle c at `deg` degrees, with a spot in front */
    const stand = (kind: string, c: number, deg: number) => {
      const [cx, cy, r] = C[c];
      const ux = Math.cos((deg * Math.PI) / 180);
      const uy = Math.sin((deg * Math.PI) / 180);
      for (let s = -1; s < 5; s += 0.25) {
        const x = Math.round(cx + ux * (r + s));
        const y = Math.round(cy + uy * (r + s));
        const t = get(x, y);
        if (isWaterTile(t)) continue;
        if (t === T.PLANK || t === T.ROAD || !clear(x, y, 1.5)) return;
        prop(kind, { x, y });
        want({ x: x - ux * 2.3, y: y - uy * 2.3 });
        return;
      }
    };
    stand('deco_flatrock', 0, 40);
    stand('deco_flatrock', 0, 235);
    stand('deco_flatrock', 1, 60);
    stand('deco_flatrock', 1, 220);
    stand('deco_stump', 0, 100);
    stand('deco_stump', 0, 300);
    stand('deco_stump', 1, 130);

    // on the grass east of the north pier, its door to the lake: a fisher's
    // hut, and fish drying on a rack in front of it
    longProp('deco_hut', N.at(-5.5, 6.5), 0);
    longProp('deco_fishrack', N.at(-4, 3.5), 0);
    // split logs to sit on, back from the water: west of the north pier, by
    // the fire on the south beach (looking past it to the lake), and in the
    // west cove (along the shore)
    longProp('deco_logbench', N.at(-1.8, -4.5), 0);
    longProp('deco_logbench', { x: 470.5, y: 452.9 }, 0);
    longProp('deco_logbench', { x: 444.3, y: 425 }, Math.PI / 2);

    /** points round the shore, `inset` tiles out on the water, every `step` tiles:
     * [x, y, n, ux, uy] (n: a number for each; u: the way to the shore) */
    const round = (inset: number, step: number) => {
      const out: [number, number, number, number, number][] = [];
      C.forEach(([cx, cy, r], c) => {
        const n = Math.round((Math.PI * 2 * r) / step);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          const x = cx + Math.cos(a) * (r - inset);
          const y = cy + Math.sin(a) * (r - inset);
          // on this circle's own stretch of shore, not inside another one's water
          if (C.some(([ox, oy, or], o) => o !== c && Math.hypot(x - ox, y - oy) < or - inset + 0.3)) continue;
          out.push([x, y, c * 1000 + k, Math.cos(a), Math.sin(a)]);
        }
      });
      return out;
    };
    // fishing spots all along the shore: wherever one stands at the water's edge
    // (the beach, the piers, the rocky points), one is in reach of the plainest
    // rod (3 tiles); they go a tile or two out, no nearer than 3.2 tiles to another
    const REACH = 3;
    const lakeWater = (x: number, y: number) => get(x, y) === T.WATER && edge(x, y) <= 0;
    const targets: [number, number][] = [];
    const cands: [number, number, number][] = [];
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const t = get(x, y);
      if (lakeWater(x, y)) {
        // how far out: to the nearest land
        let d = 9;
        for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) if (!isWaterTile(get(x + ox, y + oy))) d = Math.min(d, Math.hypot(ox, oy));
        if (d >= 1.4 && d <= 2.9 && clear(x, y, 0.2)) cands.push([x, y, d]);
        continue;
      }
      if (isWaterTile(t) || t === T.CLIFF || t === T.WALL) continue;
      let wet = false;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (lakeWater(x + ox, y + oy)) wet = true;
      if (wet) targets.push([x, y]);
    }
    const covered = new Uint8Array(targets.length);
    const cover = (sx: number, sy: number) => targets.forEach(([x, y], i) => {
      if (Math.hypot(x - sx, y - sy) <= REACH) covered[i] = 1;
    });
    for (const s of spots) cover(s.x, s.y);
    // spread out first; then, where the shore bends round a pier or a point,
    // a little closer together to leave no stretch out of reach
    for (const gap of [3.2, 2.5]) for (;;) {
      let best = -1;
      let bestScore = 0;
      cands.forEach(([x, y, d], k) => {
        if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < gap)) return;
        let n = 0;
        for (let i = 0; i < targets.length; i++) if (!covered[i] && Math.hypot(targets[i][0] - x, targets[i][1] - y) <= REACH) n++;
        // the most shore it brings in reach, a couple of tiles out
        const score = n - Math.abs(d - 2) * 0.5;
        if (n > 0 && score > bestScore) {
          best = k;
          bestScore = score;
        }
      });
      if (best < 0) break;
      const [x, y] = cands[best];
      spots.push({ x, y });
      cover(x, y);
    }
    // two spots out in the middle, beyond casting reach of every shore, pier
    // and stone: only the boat gets there, and the fishing is a little better
    const heart: { x: number; y: number }[] = [];
    {
      const dry = (x: number, y: number) => {
        let best = Infinity;
        for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) if (!isWaterTile(get(x + dx, y + dy))) best = Math.min(best, Math.hypot(dx, dy));
        return best;
      };
      const open: [number, number, number][] = [];
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
        if (get(x, y) !== T.WATER || edge(x, y) > -6 || !clear(x, y, 1)) continue;
        const d = dry(x, y);
        if (d >= HEART_OFF) open.push([x, y, d]);
      }
      open.sort((a, b) => b[2] - a[2] || a[1] - b[1] || a[0] - b[0]);
      for (const [x, y] of open) {
        if (heart.length >= 2) break;
        if (heart.some((s) => Math.hypot(s.x - x, s.y - y) < 8) || spots.some((s) => Math.hypot(s.x - x, s.y - y) < 3.6)) continue;
        heart.push({ x, y });
        busy.push([x, y, 1]);
      }
    }
    // reeds in the shallows and lily pads further out, where nothing else is
    // (and off the fishing spots)
    const offSpots = (x: number, y: number, r: number) => !spots.some((s) => Math.hypot(s.x - x, s.y - y) < r);
    for (const [x, y, n] of round(0.55, 1.3)) {
      if (hash2(n, 3, seed + 721) < 0.5 && get(Math.round(x), Math.round(y)) === T.WATER && clear(x, y, 0.8) && offSpots(x, y, 1.3)) prop('deco_reed', { x, y });
    }
    for (const [x, y, n, ux, uy] of round(2.6, 2.2)) {
      if (hash2(n, 5, seed + 723) >= 0.35) continue;
      const k = hash2(n, 7, seed + 725) * 2.4;
      const p = { x: x - ux * k, y: y - uy * k };
      if (get(Math.round(p.x), Math.round(p.y)) === T.WATER && clear(p.x, p.y, 0.8) && offSpots(p.x, p.y, 1.5)) prop('deco_lily', p);
    }
    return { edge, props, spots, heart, boats, box: [X0, Y0, X1, Y1] as const };
  };
  /**
   * A compendium reserve: open ground ringed by cliffs, one way in through a
   * gate that opens at 50% of a compendium. Inside: rare things of the island's
   * kind and the trader who deals with those who have filled it all in.
   */
  const reserves: { kind: string; x: number; y: number; r: number }[] = [];
  const reserve = (kind: string, cx: number, cy: number, r: number, inner: T, dir: [number, number], req: Gate['req'], label: string, regionId: string, name: string) => {
    flattenCircle(cx, cy, r + 3, 0);
    fillCircle(cx, cy, r, T.CLIFF, true);
    fillCircle(cx, cy, r - 3, inner, true);
    const [dx, dy] = dir;
    // the way in: two tiles wide through the ring, the gate in the middle of it
    for (let k = r - 4; k <= r + 2; k++) for (const o of [-1, 0]) set(cx + dx * k + (dy ? o : 0), cy + dy * k + (dx ? o : 0), T.ROAD);
    const gx = cx + dx * (r - 1);
    const gy = cy + dy * (r - 1);
    gates.push(dx ? { id: gateId++, x: px(gx), y: px(gy) - TILE / 2, w: TILE, h: TILE * 2, req, label } : { id: gateId++, x: px(gx) - TILE / 2, y: px(gy), w: TILE * 2, h: TILE, req, label });
    reserves.push({ kind, x: cx, y: cy, r: r - 3 });
    region(regionId, name, cx, cy, r);
  };
  const warehouse = (tx: number, ty: number, n = 2, door: 'n' | 's' | 'e' | 'w' = 's') => {
    const inner = building(tx, ty, 7, 6, T.FLOOR, door);
    for (let k = 0; k < n; k++) crate(inner.x + 1 + k * 2, inner.y + 1, 'common');
  };

  // ---------------------------------------------------------------- 본섬 (start): outpost by the south harbour, fishing lake in the middle
  const M = ISLANDS[0];
  lake(470, 425, 24);
  lake(448, 445, 13);
  region('main_lake', '본섬 호수', 465, 430, 28);
  const hq = { x: 520, y: 535 };
  town('hq', '본섬 전초기지', hq.x, hq.y, 14, {
    dockDir: [0, 1], fare: 199, starting: true,
    vending: ['outpost', 'equipment', 'general', 'kitchen', 'lri', 'farm_a'],
    npcs: ['director', 'builder', 'clerk', 'pilot', 'chef', 'hatter'], turrets: 4,
  });
  startOutposts.push('hq');
  // the players' request board, on the west side of the plaza where everyone passes
  npcs.push({ shop: 'request_board', x: px(hq.x - 7), y: px(hq.y), kind: 'board' });
  // spots added after the map was laid out (the pet merchant, the auction board). They join the
  // NPC list only after the props are placed, so the plaza's barrels and benches stay where they were.
  const lateNpcs: NpcSpawn[] = [
    // the mount-and-pet merchant across the plaza from the request board
    { shop: 'pet_merchant', x: px(hq.x + 7), y: px(hq.y), kind: 'npc' },
    // the auction board beside the request board, facing the same way
    { shop: 'auction_board', x: px(hq.x - 9), y: px(hq.y), kind: 'board' },
  ];
  fillRect(hq.x - 14, hq.y + 6, 9, 3, T.CONCRETE);
  airstrips.push({ id: 'hq', x: px(hq.x - 10), y: px(hq.y + 7) });
  warehouse(390, 330, 2);
  warehouse(600, 300, 2);
  warehouse(575, 455, 2, 'w');
  warehouse(360, 480, 3, 'e');
  warehouse(640, 395, 2, 'w');
  road(hq.x, hq.y, 480, 452);
  road(hq.x, hq.y, 575, 462);
  const mainLake = lakeside([[470, 425, 24], [448, 445, 13]]);

  // ---------------------------------------------------------------- 농사섬: plains, garden reserve (plant 50%), Anneli (plant 100%)
  town('farm', '농사섬 항구', 222, 470, 10, { dockDir: [1, 0], fare: 399, vending: ['farm_a', 'farm_b', 'general'], npcs: ['farmer'], turrets: 2 });
  reserve('plant', 135, 345, 15, T.GRASS, [0, 1], { comp: 'plant', pct: 50 }, '식물 도감 50% 이상 출입', 'farm_garden', '농사섬 비밀 정원');
  npc(135, 337, 'anneli');
  warehouse(150, 525, 2, 'n');

  // ---------------------------------------------------------------- 낚시섬: coves all round, rare-fish lagoon (fish 50%), sergeant (fish 100%)
  town('fish', '낚시섬 항구', 165, 745, 9, { dockDir: [0, 1], fare: 399, vending: ['kitchen', 'outpost', 'equipment'], turrets: 2 });
  reserve('fish', 112, 675, 16, T.SAND, [1, 0], { comp: 'fish', pct: 50 }, '물고기 도감 50% 이상 출입', 'fish_lagoon', '낚시섬 비밀 석호');
  fillCircle(112, 675, 8, T.WATER);
  npc(112 + 10, 675 + 2, 'sergeant');
  warehouse(100, 735, 1, 'e');

  // ---------------------------------------------------------------- 사냥섬: autumn forest, hunting valley (trophy 50%), Filo (trophy 100%)
  town('hunt', '사냥섬 항구', 520, 655, 10, { dockDir: [0, -1], fare: 499, vending: ['feathers', 'mystery', 'general'], turrets: 2 });
  reserve('trophy', 600, 738, 18, T.AUTUMN, [-1, 0], { comp: 'trophy', pct: 50 }, '깃털·전리품 도감 50% 이상 출입', 'hunt_valley', '사냥섬 비밀 사냥터');
  npc(600 - 12, 738 + 2, 'filo');
  for (const [c, n] of [['peacock', 3], ['capercaillie', 3], ['lynx', 1], ['bear', 1]] as const) spawns.push({ creature: c, x: px(600 + (c.length % 3) * 3 - 3), y: px(738 - 4 + (c.length % 2) * 6), r: 6 * TILE, n });
  warehouse(380, 705, 2);

  // ---------------------------------------------------------------- 군사섬: cold, a military base with barracks, hangar and bunker
  town('military', '군사섬 항구', 752, 420, 10, { dockDir: [-1, 0], fare: 899, vending: ['outpost', 'equipment', 'lri', 'secret'], npcs: ['gunsmith'], turrets: 3 });
  {
    const barracks = (bx: number, by: number, n: number) => {
      const inner = building(bx, by, 12, 8, T.CONCRETE, 'w', 2);
      for (let k = 0; k < n; k++) crate(inner.x + 1 + k * 3, inner.y + 1, 'military');
      spawns.push({ creature: 'soldier', x: px(bx - 3), y: px(by + 4), r: 5 * TILE, n: 2 });
      return inner;
    };
    barracks(800, 335, 3);
    barracks(830, 470, 3);
    // hangar
    const hx = 795;
    const hy = 555;
    const inner = building(hx, hy, 16, 10, T.CONCRETE, 'w', 3);
    for (let k = 0; k < 5; k++) crate(inner.x + 1 + k * 3, inner.y + 1, 'military');
    crate(inner.x + 2, inner.y + inner.h - 1, 'common');
    spawns.push({ creature: 'soldier', x: px(hx - 4), y: px(hy + 5), r: 5 * TILE, n: 3 });
    region('military_hangar', '군사섬 격납고', hx + 8, hy + 5, 12);
    // bunker (standard card), with its vault (high card) and a research table
    const bx = 858;
    const by = 238;
    const bin = building(bx, by, 14, 11, T.CONCRETE, 'w', 2);
    gates.push({ id: gateId++, x: px(bx), y: px(by + 5), w: TILE, h: TILE * 2, req: { item: 'access_std' }, label: '출입 카드: 일반 필요' });
    for (let k = 0; k < 3; k++) crate(bin.x + 1 + k * 3, bin.y + 1, 'military');
    const vx = bin.x + bin.w - 5;
    const vy = bin.y + bin.h - 5;
    building(vx, vy, 5, 5, T.CONCRETE, 'w', 1);
    gates.push({ id: gateId++, x: px(vx), y: px(vy + 2), w: TILE, h: TILE, req: { item: 'access_high' }, label: '출입 카드: 고급 필요' });
    crate(vx + 2, vy + 1, 'vault');
    crate(vx + 2, vy + 3, 'vault');
    researchTables.push({ x: px(vx + 3), y: px(vy + 2) });
    spawns.push({ creature: 'bunker_guard', x: px(bin.x + 5), y: px(bin.y + 6), r: 4 * TILE, n: 3 });
    region('military_bunker', '군사섬 벙커', bx + 7, by + 5, 10);
    road(752, 420, 800, 339);
    road(752, 420, 830, 474);
    road(752, 420, 795, 560);
    road(800, 339, 858, 243);
    region('military_base', '군사 기지', 815, 430, 70);
  }

  // ---------------------------------------------------------------- 늪섬 (plane only): ghosts, orange crates, research table
  {
    const W = ISLANDS[5];
    fillRect(W.cx - 6, W.cy - 2, 12, 4, T.CONCRETE);
    airstrips.push({ id: 'swamp', x: px(W.cx), y: px(W.cy) });
    npc(W.cx + 7, W.cy, 'pilot');
    campfires.push({ x: px(W.cx - 8), y: px(W.cy) });
    spawns.push({ creature: 'ghost', x: px(W.cx - 60), y: px(W.cy - 16), r: 10 * TILE, n: 3 });
    spawns.push({ creature: 'ghost', x: px(W.cx + 55), y: px(W.cy + 20), r: 10 * TILE, n: 3 });
    spawns.push({ creature: 'ghost', x: px(W.cx + 20), y: px(W.cy - 30), r: 8 * TILE, n: 2 });
    spawns.push({ creature: 'ghost_big', x: px(W.cx - 40), y: px(W.cy + 25), r: 4 * TILE, n: 1 });
    const inner = building(W.cx - 30, W.cy + 4, 7, 6, T.FLOOR, 'e');
    crate(inner.x + 1, inner.y + 1, 'orange');
    crate(inner.x + 3, inner.y + 1, 'common');
    researchTables.push({ x: px(inner.x + 2), y: px(inner.y + 3) });
    const inner2 = building(W.cx + 40, W.cy - 10, 7, 6, T.FLOOR, 'w');
    crate(inner2.x + 1, inner2.y + 1, 'orange');
    region('swamp', '늪섬', W.cx, W.cy, 90);
  }

  // ---------------------------------------------------------------- 아레나섬
  {
    const G = { cx: 520, cy: 105 };
    flattenCircle(G.cx, G.cy, 16, 0);
    fillCircle(G.cx, G.cy, 13, T.CLIFF, true);
    fillCircle(G.cx, G.cy, 10, T.ARENA, true);
    fillRect(G.cx - 1, G.cy + 9, 3, 5, T.ROAD);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      crate(Math.round(G.cx + Math.cos(a) * 6), Math.round(G.cy + Math.sin(a) * 6), 'orange');
    }
    const tip = pier(G.cx, G.cy + 13, 0, 1);
    docks.push({ id: 'arena', name: '아레나섬', x: px(tip.x), y: px(tip.y - 2), fare: 699, starting: false });
    npc(tip.x + 2, tip.y - 2, 'captain');
    region('arena', '아레나', G.cx, G.cy, 11);
  }

  // ---------------------------------------------------------------- 채굴섬: rocky, ore everywhere, the hermit's peak, and the cave
  town('mine', '채굴섬 항구', 885, 128, 8, { dockDir: [0, 1], fare: 899, vending: ['minerals', 'general', 'outpost'], turrets: 2 });
  {
    const hx = 872;
    const hy = 92;
    // level with the ground round it (not a pit), the way in two tiles wide and straight
    flattenCircle(hx, hy, 11, elevAt(hx, hy));
    fillCircle(hx, hy, 9, T.CLIFF, true);
    fillCircle(hx, hy, 4, T.ROCK, true);
    road(hx - 1, hy, hx - 1, hy + 13, 2);
    npc(hx, hy, 'hermit');
    region('hermit', '은둔자의 산', hx, hy, 8);
    region('mine_island', '채굴섬', 905, 95, 45);
  }
  const caves: CaveLink[] = [];
  let caveGateX = Infinity;
  const caveLamps: [number, number][] = [];
  {
    // the cave mouth: a rock mass on the island's far corner, a notch cut into its face
    const mc = { x: 931, y: 63 };
    const dx = 905 - mc.x;
    const dy = 95 - mc.y;
    const dl = Math.hypot(dx, dy);
    const ux = dx / dl;
    const uy = dy / dl;
    flattenCircle(mc.x, mc.y, 12, 0);
    fillCircle(mc.x, mc.y, 8, T.CLIFF, true);
    for (let k = 3; k <= 11; k += 0.5) for (const o of [-1, 0, 1]) set(Math.round(mc.x + ux * k - uy * o), Math.round(mc.y + uy * k + ux * o), T.ROAD);
    const mouth = { x: mc.x + ux * 3.5, y: mc.y + uy * 3.5 };
    const stand = { x: mc.x + ux * 5.6, y: mc.y + uy * 5.6 }; // just outside, in the notch

    // the underground: solid rock with halls and tunnels dug out of it
    const X0 = 380;
    const Y0 = CAVE_TOP + 6;
    const CW = 240;
    const CH = 140;
    for (let y = CAVE_TOP; y < Math.min(h, Y0 + CH + 8); y++) for (let x = X0 - 8; x < X0 + CW + 8; x++) {
      const i = idx(x, y);
      tiles[i] = T.CLIFF;
      biome[i] = Biome.CAVE;
      elev[i] = 2;
    }
    const dig = (x: number, y: number) => {
      if (x < X0 || y < Y0 || x >= X0 + CW || y >= Y0 + CH) return;
      const i = idx(x, y);
      tiles[i] = T.CAVE;
      elev[i] = 0;
    };
    const hall = (cx: number, cy: number, r: number) => {
      for (let y = Math.floor(cy - r * 1.2); y <= cy + r * 1.2; y++) for (let x = Math.floor(cx - r * 1.2); x <= cx + r * 1.2; x++) {
        const a = Math.atan2(y - cy, x - cx);
        const rr = r * (0.85 + 0.15 * Math.sin(a * 3 + cx) + 0.1 * Math.sin(a * 5 + cy));
        if ((x - cx) ** 2 + (y - cy) ** 2 <= rr * rr) dig(x, y);
      }
    };
    const tunnel = (ax: number, ay: number, bx: number, by: number, rad = 1.6) => {
      const L = Math.hypot(bx - ax, by - ay);
      const nx = -(by - ay) / L;
      const ny = (bx - ax) / L;
      for (let s = 0; s <= L; s += 0.5) {
        const k = s / L;
        const wob = Math.sin(k * Math.PI * 3 + ax * 0.7) * Math.min(4, L * 0.08) * Math.sin(k * Math.PI);
        const cx = ax + (bx - ax) * k + nx * wob;
        const cy = ay + (by - ay) * k + ny * wob;
        for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) dig(x, y);
      }
    };
    const H = {
      E: [X0 + 30, Y0 + 30, 7], A: [X0 + 80, Y0 + 25, 11], B: [X0 + 70, Y0 + 86, 13], C: [X0 + 135, Y0 + 60, 10],
      P1: [X0 + 26, Y0 + 104, 5], P2: [X0 + 124, Y0 + 120, 5], D1: [X0 + 196, Y0 + 55, 12], D2: [X0 + 206, Y0 + 110, 9],
    } as const;
    for (const [x, y, r] of Object.values(H)) hall(x, y, r);
    const link = (a: keyof typeof H, b: keyof typeof H) => tunnel(H[a][0], H[a][1], H[b][0], H[b][1]);
    link('E', 'A');
    link('E', 'P1');
    link('A', 'B');
    link('A', 'C');
    link('B', 'P1');
    link('B', 'P2');
    link('B', 'C');
    link('D1', 'D2');
    // the way out: a short passage west from the first hall, to the tunnel up to daylight in its end wall
    for (let x = H.E[0] - 14; x <= H.E[0] - 5; x++) for (let y = H.E[1] - 1; y <= H.E[1] + 1; y++) dig(x, y);
    // the way to the deep: a straight passage two tiles wide, the gate across it
    const gy = H.C[1];
    for (let x = H.C[0] + 6; x <= H.D1[0] - 8; x++) {
      dig(x, gy - 1);
      dig(x, gy);
    }
    const gx = H.C[0] + 20;
    caveGateX = gx;
    gates.push({ id: gateId++, x: px(gx), y: px(gy) - TILE / 2, w: TILE, h: TILE * 2, req: { comp: 'mineral', pct: 50 }, label: '광물 도감 50% 이상 출입' });
    // an underground lake in the big hall
    for (let y = H.B[1] - 7; y <= H.B[1] + 7; y++) for (let x = H.B[0] - 7; x <= H.B[0] + 7; x++) {
      if ((x - H.B[0]) ** 2 + ((y - H.B[1]) * 1.2) ** 2 <= 36 && tiles[idx(x, y)] === T.CAVE) tiles[idx(x, y)] = T.WATER;
    }
    // what the miners left behind
    crate(H.P1[0], H.P1[1], 'common');
    crate(H.P1[0] + 2, H.P1[1] + 1, 'common');
    crate(H.P2[0], H.P2[1], 'common');
    crate(H.P2[0] - 2, H.P2[1] + 1, 'military');
    crate(H.D1[0] + 6, H.D1[1] - 5, 'orange');
    // the miner's camp, deep down: the trader for a full mineral compendium
    npc(H.D2[0], H.D2[1] - 2, 'doyun');
    campfires.push({ x: px(H.D2[0] + 3), y: px(H.D2[1] + 1) });
    for (const [x, y] of [[H.E[0] - 4, H.E[1] - 4], [H.A[0], H.A[1] - 8], [H.B[0] + 10, H.B[1] - 6], [H.C[0] - 6, H.C[1] + 5], [H.C[0] + 8, gy - 3], [H.D1[0] - 6, H.D1[1] + 6], [H.D2[0] - 5, H.D2[1] - 4]] as const) caveLamps.push([x, y]);
    region('mine_cave', '채굴섬 동굴', X0 + CW / 2, Y0 + CH / 2, 150);
    region('mine_deep', '동굴 깊은 곳', H.D1[0] + 5, (H.D1[1] + H.D2[1]) / 2, 45);
    caves.push({
      id: 'mine_cave', name: '채굴섬 동굴',
      out: { x: px(mouth.x), y: px(mouth.y) }, outStand: { x: px(stand.x), y: px(stand.y) }, face: Math.atan2(uy, ux),
      in: { x: px(H.E[0] - 14), y: px(H.E[1]) }, inStand: { x: px(H.E[0] - 10), y: px(H.E[1]) },
    });
  }

  // ---------------------------------------------------------------- 카지노섬 (lighthouse)
  {
    const L = ISLANDS[8];
    town('casino', '카지노섬', L.cx - 6, L.cy + 6, 6, { dockDir: [0, 1], fare: 999, vending: ['equipment', 'lri', 'mystery', 'vendo'], turrets: 2 });
    npc(L.cx - 9, L.cy + 9, 'keeper');
    npc(L.cx - 3, L.cy + 9, 'vendo_npc');
    const inner = building(L.cx, L.cy - 6, 9, 9, T.CONCRETE, 's', 1);
    gates.push({ id: gateId++, x: px(L.cx + 4), y: px(L.cy + 2), w: TILE, h: TILE, req: { item: 'access_casino' }, label: '출입 카드: 카지노 필요' });
    crate(inner.x + 1, inner.y + 1, 'casino');
    crate(inner.x + 5, inner.y + 1, 'casino');
    crate(inner.x + 3, inner.y + 3, 'casino');
    spawns.push({ creature: 'casino_guard', x: px(inner.x + 3), y: px(inner.y + 4), r: 2 * TILE, n: 2 });
    crate(L.cx - 2, L.cy - 2, 'common');
    crate(L.cx - 2, L.cy, 'common');
    region('casino_hall', '등대 카지노', L.cx + 4, L.cy - 2, 6);
  }

  // ---------------------------------------------------------------- 보스섬
  {
    // the raid base stands at the far (north) end; the boat comes in at the south end
    const R = ISLANDS[9];
    const by = R.cy - 26;
    const inner = building(R.cx - 5, by, 10, 8, T.CONCRETE, 's', 2);
    crate(inner.x + 1, inner.y + 1, 'vault');
    crate(inner.x + 6, inner.y + 1, 'military');
    spawns.push({ creature: 'soldier_boss', x: px(R.cx), y: px(by + 4), r: TILE * 2, n: 1 });
    spawns.push({ creature: 'soldier', x: px(R.cx), y: px(by + 12), r: 4 * TILE, n: 3 });
    region('boss_base', '보스 기지', R.cx, by + 5, 14);
    road(R.cx - 1, by + 9, R.cx - 1, R.cy + 22, 2);
    const tip = pier(R.cx, R.cy + 22, 0, 1);
    docks.push({ id: 'boss', name: '보스섬', x: px(tip.x), y: px(tip.y - 2), fare: 1499, starting: false });
    npc(tip.x + 2, tip.y - 2, 'captain');
    region('boss', '보스섬', R.cx, R.cy + 20, 14);
  }

  // ---------------------------------------------------------------- 희귀식물섬: flower meadows and lotus ponds
  {
    region('flower_island', '희귀식물섬', 560, 908, 60);
    town('flower', '희귀식물섬 항구', 560, 878, 7, { dockDir: [0, -1], fare: 599, vending: ['farm_b'], turrets: 1 });
    lake(530, 915, 5);
    lake(590, 922, 4);
  }

  // ---------------------------------------------------------------- 낚시대회섬: the weekly contest lake
  const venue = { x: 822, y: 768, lake: 15, ring: 21 };
  {
    // (the island first: where regions overlap the later, smaller one names the spot)
    region('contest_island', '낚시대회섬', 812, 765, 90);
    town('contest', '낚시대회섬 항구', 742, 772, 8, { dockDir: [-1, 0], fare: 499, vending: ['kitchen', 'general'], turrets: 1 });
    // the venue: flat ground, a ring of paving round the lake, piers out into it
    flattenCircle(venue.x, venue.y, venue.ring + 4, 0);
    fillCircle(venue.x, venue.y, venue.ring, T.ROAD, true);
    lake(venue.x, venue.y, venue.lake);
    road(750, 772, venue.x - venue.ring, venue.y);
    pier(venue.x, venue.y - venue.ring + 2, 0, 1, 5);
    pier(venue.x, venue.y + venue.ring - 2, 0, -1, 5);
    pier(venue.x + venue.ring - 2, venue.y, -1, 0, 5);
    towns.push({ id: 'contest_venue', name: '낚시 대회장', x: px(venue.x), y: px(venue.y), r: (venue.ring + 3) * TILE, turrets: [], venue: true });
    region('contest_venue', '낚시 대회장', venue.x, venue.y, venue.ring + 3);
    npc(venue.x - venue.ring + 2, venue.y - 4, 'contest_host');
    campfires.push({ x: px(venue.x - 13), y: px(venue.y + 13) });
  }

  // ---------------------------------------------------------------- 교환섬
  town('exchange', '교환섬', 25, 470, 5, { dockDir: [1, 0], fare: 99, vending: ['pix'], npcs: ['pix_npc'], turrets: 1 });

  // ---------------------------------------------------------------- 벙커섬: research bunker
  {
    const KR = ISLANDS[11];
    const bx = KR.cx - 6;
    const by = KR.cy - 5;
    const inner = building(bx, by, 12, 10, T.CONCRETE, 's', 2);
    for (let k = 0; k < 3; k++) crate(inner.x + 1 + k * 3, inner.y + 1, 'military');
    crate(inner.x + 8, inner.y + 5, 'vault');
    researchTables.push({ x: px(inner.x + 5), y: px(inner.y + 5) });
    spawns.push({ creature: 'bunker_guard', x: px(KR.cx), y: px(KR.cy), r: 4 * TILE, n: 3 });
    spawns.push({ creature: 'soldier', x: px(KR.cx), y: px(KR.cy + 9), r: 4 * TILE, n: 2 });
    const tip = pier(KR.cx, KR.cy + 8, 0, 1);
    docks.push({ id: 'bunker', name: '벙커섬', x: px(tip.x), y: px(tip.y - 2), fare: 799, starting: false });
    npc(tip.x + 2, tip.y - 2, 'captain');
    region('bunker', '벙커섬 연구소', KR.cx, KR.cy, 14);
  }
  void M;

  // ---------------------------------------------------------------- 화산섬 (east of the old edge of the map)
  // a small port on the west shore, a road up the slopes and through a gap in
  // the crater's rim onto its floor; the lava goes into the crater once the
  // ground is shaped (below). Made after everything else and far from it:
  // nothing on the other islands changes.
  {
    region('volcano_island', '화산섬', 1112, 500, 95);
    town('volcano', '화산섬 항구', 1046, 552, 7, { dockDir: [-1, 0], fare: 899, vending: ['volcano_shop'], turrets: 1 });
    road(1053, 552, 1098, 516, 3);
    road(1098, 516, CRATER.x, CRATER.y + 9, 3);
    region('volcano_crater', '분화구', CRATER.x, CRATER.y, 18);
  }

  // ---------------------------------------------------------------- tidy terraces
  // Slivers the eye misses and the feet don't: a one- or two-tile gap at the
  // foot of a cliff (stepping off the top drops into it, and the level one
  // meant to land on is a wall from down there), a fin one or two tiles wide,
  // and a one-tile ledge partway down a slope (too narrow to land on). At
  // every level, ground must lie in a 3x3 patch that is all at least that high
  // (else it is cut down), and low ground in a 3x3 patch all at most that low
  // (else the gap is filled up to its lower side); a one-tile ledge drops to
  // the ground below it. Water counts as the bottom level; rocks, walls, piers
  // and ramps fit any level. Repeated over the whole surface until none is left.
  const ramp = new Uint8Array(w * h); // (filled in by the cliffs-and-ramps pass)
  const tidyTerraces = (keep: (i: number) => boolean) => {
    const H = Math.min(h, SURFACE_H);
    const lv = (i: number) => (isWaterTile(tiles[i]) ? 0 : elev[i]);
    const wildAt = (j: number) => tiles[j] === T.CLIFF || tiles[j] === T.WALL || tiles[j] === T.PLANK || ramp[j] !== 0;
    const movable = (i: number) => !isWaterTile(tiles[i]) && !wildAt(i) && !keep(i);
    /** the highest level at which (x,y) lies in a 3x3 patch all at least that high */
    const openAt = (x: number, y: number) => {
      let best = 0;
      for (let cy = y - 1; cy <= y + 1; cy++) {
        for (let cx = x - 1; cx <= x + 1; cx++) {
          let m = 9;
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const j = (cy + oy) * w + cx + ox;
            if (!wildAt(j)) m = Math.min(m, lv(j));
          }
          if (m > best) best = m;
        }
      }
      return best;
    };
    /** the lowest level at which (x,y) lies in a 3x3 patch all at most that high */
    const closeAt = (x: number, y: number) => {
      let best = 9;
      for (let cy = y - 1; cy <= y + 1; cy++) {
        for (let cx = x - 1; cx <= x + 1; cx++) {
          let m = 0;
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const j = (cy + oy) * w + cx + ox;
            if (!wildAt(j)) m = Math.max(m, lv(j));
          }
          if (m < best) best = m;
        }
      }
      return best;
    };
    /** a one-tile ledge: higher ground on one side and lower on the other (the level below, or -1) */
    const ledgeAt = (i: number) => {
      const e = lv(i);
      for (const d of [1, w]) {
        const a = i - d;
        const b = i + d;
        if (wildAt(a) || wildAt(b)) continue;
        const la = lv(a);
        const lb = lv(b);
        if ((la > e && lb < e) || (la < e && lb > e)) return Math.min(la, lb);
      }
      return -1;
    };
    /** too thin at its own level: a fin, a gap or a one-tile ledge */
    const sliver = (i: number) => {
      const x = i % w;
      const y = (i - x) / w;
      const e = lv(i);
      return openAt(x, y) < e || closeAt(x, y) > e || ledgeAt(i) >= 0;
    };
    // levels to try, best first: a fin comes down, a gap fills up to its
    // lower side, a ledge drops (or, where dropping leaves a gap, rises)
    const choices = (i: number): number[] => {
      const x = i % w;
      const y = (i - x) / w;
      const e = lv(i);
      const o = openAt(x, y);
      const c = closeAt(x, y);
      const first: number[] = [];
      if (o < e) first.push(o);
      else if (c > e) first.push(c);
      else {
        const b = ledgeAt(i);
        if (b >= 0) {
          first.push(b);
          for (const d of [1, w]) if (lv(i - d) > e || lv(i + d) > e) first.push(Math.max(lv(i - d), lv(i + d)));
        }
      }
      const rest = [0, 1, 2, 3].filter((L) => L !== e && !first.includes(L)).sort((a, b) => Math.abs(a - e) - Math.abs(b - e));
      return [...first, ...rest];
    };
    // only tiles near a change of level can be slivers; each one is mended in
    // turn (with its neighbours as they are by then) and the ground round a
    // mended tile is looked at again; a tile that keeps flipping is left be
    const H2 = H - 2;
    const queued = new Uint8Array(w * h);
    const flips = new Uint8Array(w * h);
    const queue: number[] = [];
    const push = (j: number) => {
      if (queued[j] || !movable(j)) return;
      const x = j % w;
      const y = (j - x) / w;
      if (x < 2 || y < 2 || x >= w - 2 || y >= H2) return;
      queued[j] = 1;
      queue.push(j);
    };
    for (let y = 2; y < H2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        const e = lv(i);
        if (lv(i - 1) !== e || lv(i + 1) !== e || lv(i - w) !== e || lv(i + w) !== e || lv(i - w - 1) !== e || lv(i - w + 1) !== e || lv(i + w - 1) !== e || lv(i + w + 1) !== e) {
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) push(i + oy * w + ox);
        }
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      queued[i] = 0;
      if (!movable(i) || flips[i] >= 6 || !sliver(i)) continue;
      const e = lv(i);
      let to = -1;
      for (const L of choices(i)) {
        elev[i] = L;
        if (!sliver(i)) {
          to = L;
          break;
        }
      }
      elev[i] = e;
      const x = i % w;
      const y = (i - x) / w;
      const moved: number[] = [];
      if (to >= 0) {
        elev[i] = to;
        moved.push(i);
      } else {
        // nothing mends it alone (two plateaus meeting corner to corner with a
        // one-tile gap between, say): set a whole 3x3 patch round it to one
        // level, whichever patch leaves the fewest slivers about; failing that,
        // take the first choice and let the neighbours follow
        const near = () => {
          let n = 0;
          for (let oy = -3; oy <= 3; oy++) {
            for (let ox = -3; ox <= 3; ox++) {
              const nx = x + ox;
              const ny = y + oy;
              if (nx < 2 || ny < 2 || nx >= w - 2 || ny >= H2) continue;
              const j = ny * w + nx;
              if (movable(j) && sliver(j)) n++;
            }
          }
          return n;
        };
        const before = near();
        let best: { after: number; L: number; set: number[] } | null = null;
        for (let cy = y - 1; cy <= y + 1; cy++) {
          for (let cx = x - 1; cx <= x + 1; cx++) {
            const levels = new Set<number>();
            for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (!wildAt((cy + oy) * w + cx + ox)) levels.add(lv((cy + oy) * w + cx + ox));
            for (const L of levels) {
              const set: number[] = [];
              let ok = true;
              for (let oy = -1; oy <= 1 && ok; oy++) {
                for (let ox = -1; ox <= 1; ox++) {
                  const j = (cy + oy) * w + cx + ox;
                  if (wildAt(j) || lv(j) === L) continue;
                  if (!movable(j) || flips[j] >= 6) {
                    ok = false;
                    break;
                  }
                  set.push(j);
                }
              }
              if (!ok || !set.length) continue;
              const old = set.map((j) => elev[j]);
              for (const j of set) elev[j] = L;
              const after = near();
              set.forEach((j, k) => (elev[j] = old[k]));
              if (!best || after < best.after || (after === best.after && set.length < best.set.length)) best = { after, L, set };
            }
          }
        }
        if (best && best.after < before) {
          for (const j of best.set) {
            elev[j] = best.L;
            moved.push(j);
          }
        } else {
          elev[i] = choices(i)[0];
          moved.push(i);
        }
      }
      for (const j of moved) {
        flips[j]++;
        const jx = j % w;
        const jy = (j - jx) / w;
        for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) push((jy + oy) * w + jx + ox);
      }
      // (the queue grows as it is walked; old entries are dropped now and then)
      if (q > 1 << 20) {
        queue.splice(0, q + 1);
        q = -1;
      }
    }
  };
  tidyTerraces((i) => levelled[i] === 1);

  // ---------------------------------------------------------------- even roads
  // A road keeps one level across its width and changes a level at a time
  // along it (no one-tile bumps); a tile of shoulder each side goes with it so
  // no ragged wall runs alongside. The level changes get ramps below.
  for (const cells of roadPaths) {
    const raw = cells.map(([x, y]) => (inb(x, y) && !isWaterTile(get(x, y)) ? elev[idx(x, y)] : -1));
    const L = raw.map((v, i) => {
      if (v < 0) return -1;
      const counts = new Map<number, number>();
      for (let k = Math.max(0, i - 3); k <= Math.min(raw.length - 1, i + 3); k++) if (raw[k] >= 0) counts.set(raw[k], (counts.get(raw[k]) ?? 0) + 1);
      let best = v;
      for (const [lv, c] of counts) if (c > (counts.get(best) ?? 0)) best = lv;
      return best;
    });
    // a short stretch up and back down again (or down and up) is levelled off:
    // the road keeps to the ground around it instead of a hump along a terrace edge
    for (let pass = 0; pass < 3; pass++) {
      let i = 0;
      while (i < L.length) {
        let j = i;
        while (j + 1 < L.length && L[j + 1] === L[i]) j++;
        const before = i > 0 ? L[i - 1] : -1;
        const after = j + 1 < L.length ? L[j + 1] : -1;
        if (L[i] >= 0 && before >= 0 && before === after && before !== L[i] && j - i + 1 < 24) for (let k = i; k <= j; k++) L[k] = before;
        i = j + 1;
      }
    }
    for (let i = 1; i < L.length; i++) {
      if (L[i] < 0 || L[i - 1] < 0) continue;
      L[i] = Math.max(L[i - 1] - 1, Math.min(L[i - 1] + 1, L[i]));
    }
    // a step partway down a slope (two levels in a row) is at least three
    // tiles long, so the ramps at both its ends fit: a short one takes in
    // the next tiles of the lower ground
    for (let pass = 0; pass < 3; pass++) {
      let i = 0;
      while (i < L.length) {
        let j = i;
        while (j + 1 < L.length && L[j + 1] === L[i]) j++;
        const before = i > 0 ? L[i - 1] : -1;
        const after = j + 1 < L.length ? L[j + 1] : -1;
        const need = 3 - (j - i + 1);
        if (L[i] >= 0 && before >= 0 && after >= 0 && need > 0 && (before - L[i]) * (L[i] - after) > 0) {
          if (after < L[i]) for (let k = j + 1; k <= Math.min(L.length - 1, j + need); k++) L[k] = L[i];
          else for (let k = i - 1; k >= Math.max(0, i - need); k--) L[k] = L[i];
        }
        i = j + 1;
      }
    }
    cells.forEach(([cx, cy], i) => {
      if (L[i] < 0) return;
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
        const d2 = ox * ox + oy * oy;
        if (d2 > 6.25 || !inb(cx + ox, cy + oy)) continue;
        const j = idx(cx + ox, cy + oy);
        const t = tiles[j];
        if (isWaterTile(t) || t === T.WALL || t === T.CLIFF || t === T.PLANK || levelled[j] === 1) continue;
        // the road itself takes the level; the ground beside it is only cut
        // down to it (raising it would leave a one-tile ledge over lower ground)
        if (t === T.ROAD ? d2 <= 2.5 : elev[j] === L[i] + 1) elev[j] = L[i];
      }
    });
  }

  // the road shoulders moved some ground: clear the slivers that left beside
  // the roads too (the roads themselves stay as they are)
  tidyTerraces((i) => levelled[i] === 1 || tiles[i] === T.ROAD);

  // ---------------------------------------------------------------- cliffs and ramps
  for (let i = 0; i < w * h; i++) {
    if (isWaterTile(tiles[i])) elev[i] = 0;
    else if (tiles[i] === T.CLIFF) elev[i] = Math.min(3, elev[i] + 1); // rock masses stand above their surroundings
  }
  const walkT = (t: number) => !isWaterTile(t) && !isSolidTile(t);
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
  // roads change level by ramps the full width of the road
  for (const cells of roadPaths) {
    for (let i = 1; i < cells.length; i++) {
      const [ax, ay] = cells[i - 1];
      const [bx, by] = cells[i];
      if (!inb(ax, ay) || !inb(bx, by)) continue;
      const a = idx(ax, ay);
      const b = idx(bx, by);
      if (!walkT(tiles[a]) || !walkT(tiles[b]) || Math.abs(elev[a] - elev[b]) !== 1) continue;
      const [ux, uy, lx, ly] = elev[a] > elev[b] ? [ax, ay, bx, by] : [bx, by, ax, ay];
      const d = DIRS.findIndex(([dx, dy]) => dx === lx - ux && dy === ly - uy);
      if (d < 0) continue;
      const L = elev[idx(ux, uy)];
      for (const o of [-1, 0, 1]) {
        const tx = ux + DIRS[d][1] * o;
        const ty = uy + DIRS[d][0] * o;
        if (canRamp(tx, ty, d, L)) ramp[idx(tx, ty)] = d + 1;
      }
    }
  }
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
  const lengthenRamps = () => {
    const starts: number[] = [];
    for (let i = 0; i < w * h; i++) if (ramp[i] && !(ramp[i] >> 5)) starts.push(i);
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
      // the ground in front is taken (often by the next ramp down): cut back
      // into the upper ground instead, so no ramp is steeper than a three-tile
      // one. The farthest tile cut is the new edge; the rest drop a level.
      const back: number[] = [];
      for (let k = 1; col.length + back.length < 3; k++) {
        const bx = x - dx * k;
        const by = y - dy * k;
        if (!inb(bx, by)) break;
        const j = idx(bx, by);
        if (!walkT(tiles[j]) || tiles[j] === T.PLANK || elev[j] !== L || ramp[j] || levelled[j]) break;
        back.push(j);
      }
      const full = [...back.reverse(), ...col];
      for (let s = 1; s < full.length; s++) elev[full[s]] = L - 1;
      full.forEach((j, seg) => (ramp[j] = (d + 1) | (seg << 3) | (full.length << 5)));
    }
  };

  // no traps: low ground ringed by higher ground (levelled towns and buildings
  // cut into plateaus) gets a ramp up out of it; where the wall is two levels
  // high, a notch is cut first so the next round can ramp it
  // (the check is made with the ramps at full length: their middles can't be
  // stepped onto from the side, so ground beside them can become a pit)
  // a single tile left standing above the ground on both sides of it (what a
  // notch leaves at a corner): brought down level with its neighbours
  const dropNubs = () => {
    const lowAt = (j: number, L: number) => walkT(tiles[j]) && elev[j] < L;
    for (let y = 1; y < Math.min(h - 1, SURFACE_H); y++) for (let x = 1; x < w - 1; x++) {
      const i = idx(x, y);
      const L = elev[i];
      if (!L || ramp[i] || levelled[i] || !walkT(tiles[i])) continue;
      if (ramp[i - 1] || ramp[i + 1] || ramp[i - w] || ramp[i + w]) continue;
      if (lowAt(i - 1, L) && lowAt(i + 1, L)) elev[i] = Math.max(elev[i - 1], elev[i + 1]);
      else if (lowAt(i - w, L) && lowAt(i + w, L)) elev[i] = Math.max(elev[i - w], elev[i + w]);
    }
  };
  // the ramps' cuts and notches leave slivers of their own: tidied again,
  // leaving the ramps and the ground one steps onto them from as they are
  const rampEnds = new Uint8Array(w * h);
  const keepRamps = (i: number) => levelled[i] === 1 || tiles[i] === T.ROAD || ramp[i] !== 0 || rampEnds[i] === 1;
  const tidyAroundRamps = () => {
    rampEnds.fill(0);
    for (let i = 0; i < w * h; i++) {
      const r = ramp[i];
      if (!r) continue;
      const [dx, dy] = DIRS[(r & 7) - 1];
      const seg = (r >> 3) & 3;
      const len = Math.max(1, r >> 5);
      const x = i % w;
      const y = (i - x) / w;
      if (seg === 0 && inb(x - dx, y - dy)) rampEnds[idx(x - dx, y - dy)] = 1;
      if (seg === len - 1 && inb(x + dx, y + dy)) rampEnds[idx(x + dx, y + dy)] = 1;
    }
    tidyTerraces(keepRamps);
  };
  /** the crater: a pool of lava in the middle of its floor, a ring of floor
   * left round it (and clear of the ramps down into it). Laid before each
   * look for trapped ground, so a way round it is made if it cuts any off. */
  const craterLava = () => {
    const L = elev[idx(CRATER.x, CRATER.y)];
    const R = 6.5;
    for (let y = Math.floor(CRATER.y - R); y <= CRATER.y + R; y++) for (let x = Math.floor(CRATER.x - R); x <= CRATER.x + R; x++) {
      if (Math.hypot(x - CRATER.x, y - CRATER.y) > R) continue;
      const i = idx(x, y);
      if (!walkT(tiles[i]) || tiles[i] === T.ROAD || elev[i] !== L) continue;
      let nearRamp = false;
      for (let oy = -2; oy <= 2 && !nearRamp; oy++) for (let ox = -2; ox <= 2 && !nearRamp; ox++) if (ramp[idx(x + ox, y + oy)]) nearRamp = true;
      if (!nearRamp) tiles[i] = T.LAVA;
    }
  };
  for (let round = 0; round < 12; round++) {
    dropNubs();
    lengthenRamps();
    craterLava();
    tidyAroundRamps();
    const traps = trappedAreas({ w, h, tiles, elev, ramp, biome });
    if (!traps.length) break;
    const inTrap = new Uint8Array(w * h);
    for (const a of traps) for (const i of a) inTrap[i] = 1;
    for (const area of traps) {
      let best: { u: number; d: number; score: number } | null = null;
      let notch = -1;
      for (const t of area) {
        if (isWaterTile(tiles[t])) continue;
        const tx = t % w;
        const ty = (t - tx) / w;
        for (let d = 0; d < 4; d++) {
          const ux = tx - DIRS[d][0];
          const uy = ty - DIRS[d][1];
          if (!inb(ux, uy)) continue;
          const u = idx(ux, uy);
          if (!walkT(tiles[u]) || tiles[u] === T.PLANK || ramp[u]) continue;
          if (elev[u] === elev[t] + 1) {
            // a ramp on u going down towards t; better onto ground one can leave, and three wide
            let score = inTrap[u] ? 0 : 10;
            for (const s2 of [-1, 1]) if (canRamp(ux + DIRS[d][1] * s2, uy + DIRS[d][0] * s2, d, elev[u])) score += 2;
            if (!best || score > best.score) best = { u, d, score };
          } else if (elev[u] > elev[t] + 1 && notch < 0 && !inTrap[u]) notch = u;
        }
      }
      if (best) {
        const ux = best.u % w;
        placeRamp(ux, (best.u - ux) / w, best.d);
      } else if (notch >= 0) {
        // cut the higher ground down one step, three tiles wide, so a ramp fits next round
        const nx = notch % w;
        const ny = (notch - nx) / w;
        const L = elev[notch];
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          if (!inb(nx + ox, ny + oy)) continue;
          const j = idx(nx + ox, ny + oy);
          if (walkT(tiles[j]) && elev[j] === L && !ramp[j]) elev[j] = L - 1;
        }
      }
    }
  }

  lengthenRamps();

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
    if (tw.venue) continue;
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
  for (const [x, y] of caveLamps) deco(x, y, 'deco_lamp');
  // the contest venue's stands: benches round the lake in two rows, lamps between,
  // the ways onto the piers and the road in left clear
  for (let q = 0; q < 4; q++) {
    for (const [deg, r, kind] of [[30, 19.5, 'deco_bench'], [45, 19.5, 'deco_lamp'], [60, 19.5, 'deco_bench'], [36, 23, 'deco_bench'], [54, 23, 'deco_bench']] as const) {
      const a = ((q * 90 + deg) * Math.PI) / 180;
      deco(Math.round(venue.x + Math.cos(a) * r), Math.round(venue.y + Math.sin(a) * r), kind);
    }
  }
  // the main lake's piers, stones, boat, reeds and lilies, where it laid them
  // out (on the water and the planks too); trees and bushes keep off its shore
  for (const pr of mainLake.props) {
    const tx = Math.round(pr.x);
    const ty = Math.round(pr.y);
    const t = get(tx, ty);
    const wet = pr.kind === 'deco_reed' || pr.kind === 'deco_lily';
    if (wet ? t !== T.WATER : isWaterTile(t) || t === T.CLIFF || t === T.WALL || ramp[idx(tx, ty)]) continue;
    const nd: NodeSpawn = { id: 0, kind: pr.kind, x: (pr.x + 0.5) * TILE, y: (pr.y + 0.5) * TILE };
    if (pr.rot !== undefined) nd.face = pr.rot;
    // a hut, a rack, a log: all of it on dry, level ground (no ramp under one end)
    if (NODE_KINDS[pr.kind].box && boxTiles(nd).some(([x, y]) => !inb(x, y) || isWaterTile(get(x, y)) || get(x, y) === T.CLIFF || get(x, y) === T.WALL || ramp[idx(x, y)] || elev[idx(x, y)] !== elev[idx(tx, ty)])) continue;
    if (!wet) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inb(tx + dx, ty + dy)) occupiedDeco[idx(tx + dx, ty + dy)] = 1;
    // a hut, a rack, a log: nothing grows on it or right up against it
    if (NODE_KINDS[pr.kind].box) for (const [x, y] of boxTiles(nd, TILE)) if (inb(x, y)) occupied[idx(x, y)] = occupiedDeco[idx(x, y)] = 1;
    decoNodes.push(nd);
  }
  {
    const [x0, y0, x1, y1] = mainLake.box;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inb(x, y) && mainLake.edge(x, y) < 2.5) occupied[idx(x, y)] = 1;
  }
  // tiles holding something solid (trees, rocks, props): new solid things keep
  // a gap from them wide enough to walk through
  const solid = new Uint8Array(w * h);
  for (const n of decoNodes) {
    n.id = nodeId++;
    nodes.push(n);
    const j = idx(Math.floor(n.x / TILE), Math.floor(n.y / TILE));
    occupied[j] = 1;
    if (NODE_KINDS[n.kind].radius > 0) solid[j] = 1;
    // (all the tiles under a hut, a rack or a log)
    if (NODE_KINDS[n.kind].box) for (const [x, y] of boxTiles(n)) if (inb(x, y)) solid[idx(x, y)] = occupied[idx(x, y)] = 1;
  }
  /** room for a solid node at (x, y): nothing solid within two tiles, and no
   * cliff, wall or ramp right beside it to pinch the way */
  const roomy = (x: number, y: number) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dy * dy > 4 || !inb(x + dx, y + dy)) continue;
        const j = idx(x + dx, y + dy);
        if (solid[j]) return false;
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (ramp[j] || tiles[j] === T.CLIFF || tiles[j] === T.WALL || (elev[j] !== elev[idx(x, y)] && !isWaterTile(tiles[j])))) return false;
      }
    }
    return true;
  };

  const islandOf = (x: number, y: number) => islOf(idx(x, y)).id;
  const reserveAt = (x: number, y: number) => reserves.find((r) => (x - r.x) ** 2 + (y - r.y) ** 2 <= r.r * r.r)?.kind;
  const place = (kind: string, x: number, y: number) => {
    if (NODE_KINDS[kind].radius > 0) {
      if (!roomy(x, y)) return;
      solid[idx(x, y)] = 1;
    }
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
      const res = reserveAt(x, y);
      if (isl === 'flower' && (t === T.GRASS || t === T.FOREST)) {
        // rare plant meadows: few trees, flowers everywhere, black lotus (only here) round the ponds
        const nearPond = lakes.some((l) => (x - l.x) ** 2 + (y - l.y) ** 2 <= (l.r + 4) ** 2);
        if (r < 0.01) place(r2 < 0.5 ? 'appletree' : 'oak', x, y);
        else if (r < (nearPond ? 0.12 : 0.06)) {
          const rare = nearPond ? ['plant_black_lotus', 'plant_black_lotus', 'plant_black_lotus', 'plant_hepatica'] : ['plant_black_lotus', 'plant_hepatica', 'plant_poppy', 'plant_windflower', 'plant_kingcup', 'plant_chanterelle', 'bush_lingonberry'];
          place(rare[Math.floor(r2 * rare.length)], x, y);
        }
        continue;
      }
      if (res === 'plant') {
        // the secret garden: rare flowers and plants, thick on the ground
        if (r < 0.1) {
          const rare = ['plant_hepatica', 'plant_poppy', 'plant_windflower', 'plant_chanterelle', 'bush_lingonberry', 'bush_cloudberry', 'plant_chili'];
          place(rare[Math.floor(r2 * rare.length)], x, y);
        }
        continue;
      }
      // the farming island grows two to three times the plants
      const lush = isl === 'farm' ? 2.5 : 1;
      // (trees kept fairly sparse: room to walk, build and see)
      const g = 0.016; // trees on open grass
      if (t === T.FOREST) {
        if (r < 0.11) place(isl === 'farm' && r2 < 0.4 ? 'juniper' : r2 < 0.55 ? 'pine' : 'oak', x, y);
        else if (r < 0.125) place('plant_chanterelle', x, y);
      } else if (t === T.GRASS) {
        if (r < g) place(isl === 'main' && r2 < 0.3 ? 'appletree' : isl === 'farm' && r2 < 0.4 ? 'juniper' : r2 < 0.5 ? 'oak' : 'pine', x, y);
        else if (r < g + 0.012 * lush) {
          const opts = isl === 'exchange' ? ['bush_mezereon'] : isl === 'arena' ? ['bush_lingonberry', 'bush_raspberry'] : isl === 'farm' ? ['bush_lingonberry', 'bush_blackberry', 'bush_raspberry', 'bush_mezereon'] : ['bush_raspberry', 'bush_blackberry'];
          place(opts[Math.floor(r2 * opts.length)], x, y);
        } else if (r < g + 0.022 * lush) {
          const flowers = ['plant_kingcup', 'plant_windflower', 'plant_hepatica', 'plant_poppy'];
          place(flowers[Math.floor(r2 * flowers.length)], x, y);
        } else if (r < g + 0.03 * lush) {
          const crops = isl === 'main' ? ['plant_wheat', 'plant_sugar_beet', 'plant_carrot'] : isl === 'farm' ? ['plant_wheat', 'plant_sugar_beet', 'plant_potato', 'plant_onion', 'plant_cucumber', 'plant_cabbage', 'plant_carrot'] : isl === 'fish' ? ['plant_cucumber', 'plant_wheat', 'plant_carrot'] : isl === 'boss' || isl === 'exchange' ? ['plant_cabbage'] : ['plant_wheat', 'plant_potato'];
          place(crops[Math.floor(r2 * crops.length)], x, y);
        }
      } else if (t === T.SNOW) {
        if (r < 0.022) place('snowpine', x, y);
        else if (r < 0.03 && landValue[i] < 0.35) place('bush_cloudberry', x, y);
      } else if (t === T.AUTUMN) {
        if (r < 0.033) place('autumntree', x, y);
        else if (r < 0.048) place('bush_blueberry', x, y);
        else if (r < 0.058) place(r2 < 0.4 ? 'plant_pumpkin' : r2 < 0.7 ? 'plant_chanterelle' : 'plant_chili', x, y);
      } else if (t === T.SWAMP) {
        if (r < 0.022) place('deadtree', x, y);
        else if (r < 0.034) place('plant_chanterelle', x, y);
      } else if (t === T.ROCK) {
        // the mining island: thick with rock, metal and some titanium
        if (isl === 'mine') {
          if (r < 0.055) place(r2 < 0.45 ? 'rock' : r2 < 0.82 ? 'ore' : 'titanium', x, y);
        } else if (r < 0.08) place(r2 < 0.75 ? 'rock' : 'ore', x, y);
      } else if (t === T.CAVE) {
        // veins stand in the halls, not in the tunnels (all eight neighbours open floor)
        let open = true;
        for (let oy = -1; oy <= 1 && open; oy++) for (let ox = -1; ox <= 1 && open; ox++) if (tiles[idx(x + ox, y + oy)] !== T.CAVE) open = false;
        if (open && r < 0.075) {
          const deep = x >= caveGateX;
          const pool = deep ? ['gold', 'gold', 'amethyst', 'titanium', 'ore', 'quartz', 'cave_rock'] : ['cave_rock', 'cave_rock', 'ore', 'ore', 'coal', 'coal', 'titanium', 'quartz'];
          place(pool[Math.floor(r2 * pool.length)], x, y);
        }
      } else if (t === T.SAND) {
        if (r < 0.006) place('rock', x, y);
      } else if (t === T.ASH) {
        // the volcano: burnt trees low down, rocks, and its own sulfur and obsidian
        if (r < 0.008 && elev[i] <= 1) place('deadtree', x, y);
        else if (r < 0.03) place(r2 < 0.3 ? 'rock' : r2 < 0.65 ? 'obsidian' : 'sulfur', x, y);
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
      // the main lake has its own, laid out with its piers and stones (below)
      if (mainLake.edge(x, y) < 1) continue;
      // adjacent to walkable land?
      let landN = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const tt = get(x + dx, y + dy);
        if (!isWaterTile(tt) && tt !== T.CLIFF && tt !== T.WALL) landN++;
      }
      if (landN < 3) continue;
      const r = hash2(x, y, seed + 41);
      const isl = islOf(idx(x, y));
      const inCave = biome[idx(x, y)] === Biome.CAVE;
      const inLake = lakes.some((l) => (x - l.x) ** 2 + (y - l.y) ** 2 <= (l.r + 1) ** 2);
      const rare = reserveAt(x, y) === 'fish';
      const contest = (x - venue.x) ** 2 + (y - venue.y) ** 2 <= (venue.lake + 1) ** 2;
      // the fishing island has spots all round its coves; its lagoon is full of them
      const density = rare || contest ? 0.3 : inCave ? 0.25 : inLake ? 0.06 : isl.id === 'fish' ? 0.05 : 0.012;
      if (r > density) continue;
      // keep spots apart
      if (fishSpots.some((f) => Math.abs(f.x - px(x)) < TILE * 6 && Math.abs(f.y - px(y)) < TILE * 6)) continue;
      let table = 'coast';
      if (contest) table = 'contest';
      else if (rare) table = 'deep';
      else if (inCave) table = 'cave';
      else if (inLake) table = 'lake';
      else if (t === T.SWAMP_WATER || isl.biome === Biome.SWAMP) table = 'swamp';
      else if (isl.biome === Biome.COLD) table = 'cold';
      else if (isl.biome === Biome.WARM || isl.biome === Biome.VOLCANO || (isl.id === 'fish' && r < 0.02)) table = 'warm';
      else if (isl.id === 'boss' || isl.id === 'casino' || isl.id === 'arena') table = 'deep';
      fishSpots.push({ id: fishId++, x: px(x), y: px(y), table });
    }
  }
  for (const f of mainLake.spots) fishSpots.push({ id: fishId++, x: Math.round((f.x + 0.5) * TILE), y: Math.round((f.y + 0.5) * TILE), table: 'lake' });
  for (const f of mainLake.heart) fishSpots.push({ id: fishId++, x: Math.round((f.x + 0.5) * TILE), y: Math.round((f.y + 0.5) * TILE), table: 'lake_heart' });

  // ---------------------------------------------------------------- wildlife
  const addSpawns = (islandId: string, creature: string, groups: number, n: number, onTiles: T[]) => {
    const isl = ISLANDS.find((i) => i.id === islandId)!;
    let tries = 0;
    let made = 0;
    while (made < groups && tries++ < 400) {
      const x = Math.round(isl.cx + rng.range(-isl.r, isl.r) * 0.8);
      const y = Math.round(isl.cy + rng.range(-isl.r, isl.r) * 0.8);
      if (!inb(x, y) || !onTiles.includes(get(x, y)) || occupied[idx(x, y)] || islOf(idx(x, y)).id !== islandId || reserveAt(x, y)) continue;
      if (towns.some((t) => Math.hypot(t.x - px(x), t.y - px(y)) < t.r + TILE * 6)) continue;
      spawns.push({ creature, x: px(x), y: px(y), r: 5 * TILE, n });
      made++;
    }
  };
  const green = [T.GRASS, T.FOREST];
  addSpawns('main', 'hazel_hen', 12, 3, green);
  addSpawns('main', 'duck', 5, 3, [T.GRASS, T.SAND]);
  addSpawns('main', 'hare', 4, 2, green);
  addSpawns('main', 'fox', 4, 1, green);
  addSpawns('main', 'boar', 3, 2, green);
  addSpawns('main', 'goat', 2, 2, [T.ROCK]);
  addSpawns('farm', 'hazel_hen', 5, 3, green);
  addSpawns('farm', 'duck', 4, 3, [T.GRASS, T.SAND]);
  addSpawns('farm', 'hare', 3, 2, green);
  addSpawns('fish', 'duck', 4, 3, [T.GRASS, T.SAND]);
  addSpawns('fish', 'seal', 3, 2, [T.SAND]);
  addSpawns('fish', 'hazel_hen', 3, 3, green);
  // the hunting island: the most and the widest range of game
  addSpawns('hunt', 'peacock', 8, 3, [T.AUTUMN]);
  addSpawns('hunt', 'capercaillie', 6, 3, [T.AUTUMN]);
  addSpawns('hunt', 'boar', 5, 2, [T.AUTUMN]);
  addSpawns('hunt', 'moose', 4, 1, [T.AUTUMN]);
  addSpawns('hunt', 'mount_elk', 2, 2, [T.AUTUMN]);
  addSpawns('hunt', 'fox', 3, 1, [T.AUTUMN]);
  addSpawns('hunt', 'lynx', 2, 1, [T.AUTUMN, T.ROCK]);
  addSpawns('hunt', 'bear', 3, 1, [T.AUTUMN]);
  addSpawns('hunt', 'wolf', 3, 2, [T.AUTUMN]);
  addSpawns('military', 'ptarmigan', 6, 3, [T.SNOW]);
  addSpawns('military', 'reindeer', 4, 3, [T.SNOW]);
  addSpawns('military', 'wolf', 4, 3, [T.SNOW]);
  addSpawns('military', 'wolverine', 2, 1, [T.SNOW, T.ROCK]);
  addSpawns('military', 'hare', 3, 2, [T.SNOW]);
  addSpawns('bunker', 'ptarmigan', 2, 2, [T.SNOW]);
  addSpawns('arena', 'capercaillie', 2, 2, green);
  addSpawns('swamp', 'duck', 4, 2, [T.SWAMP]);
  addSpawns('mine', 'goat', 3, 2, [T.ROCK]);
  addSpawns('flower', 'duck', 3, 2, [T.GRASS, T.SAND]);
  addSpawns('flower', 'hare', 2, 2, [T.GRASS]);
  addSpawns('contest', 'duck', 3, 2, [T.GRASS, T.SAND]);
  addSpawns('contest', 'hare', 2, 2, [T.GRASS]);

  // ---------------------------------------------------------------- regional resources and animals
  const lateFrom = nodes.length;
  // Each region's own things, laid after everything above so none of it moves:
  // frost crystals on the snow, poison mushrooms in the swamp, old trees in
  // the autumn woods, pearl oysters along the fishing island's shore (the
  // volcano's sulfur and obsidian are scattered with the rest, above)
  const byWater = (x: number, y: number) => DIRS.some(([dx, dy]) => {
    const t = get(x + dx, y + dy);
    return t === T.WATER || t === T.DEEP;
  });
  for (let y = 2; y < SURFACE_H - 2; y++) {
    for (let x = 2; x < MAP_W0; x++) {
      const i = idx(x, y);
      if (occupied[i] || reserveAt(x, y)) continue;
      const t = tiles[i];
      const r = hash2(x, y, seed + 707);
      const isl = islandOf(x, y);
      if (isl === 'military' && (t === T.SNOW || t === T.ROCK)) {
        if (r < 0.0012) place('frost_crystal', x, y);
      } else if (isl === 'swamp' && t === T.SWAMP) {
        if (r < 0.0016) place('plant_poison_mushroom', x, y);
      } else if (isl === 'hunt' && t === T.AUTUMN) {
        if (r < 0.0006) place('old_tree', x, y);
      } else if (isl === 'fish' && t === T.SAND && byWater(x, y)) {
        if (r < 0.04) place('pearl_oyster', x, y);
      }
    }
  }
  addSpawns('military', 'polar_bear', 3, 1, [T.SNOW]);
  addSpawns('hunt', 'deer', 5, 2, [T.AUTUMN]);
  addSpawns('fish', 'crab', 5, 3, [T.SAND]);
  // chickens run loose on the farming island and round the main island's meadows, shaggy pale reindeer live in the
  // snow, and gulls stand on the beaches by the water
  addSpawns('farm', 'chicken', 5, 3, green);
  addSpawns('main', 'chicken', 4, 3, green);
  addSpawns('military', 'snow_reindeer', 3, 2, [T.SNOW]);
  addSpawns('bunker', 'snow_reindeer', 1, 2, [T.SNOW]);
  for (const [islandId, groups] of [['main', 5], ['fish', 4], ['farm', 2], ['contest', 2]] as const) {
    const beach: [number, number][] = [];
    for (let y = 2; y < SURFACE_H - 2; y++) {
      for (let x = 2; x < MAP_W0; x++) {
        if (get(x, y) !== T.SAND || islandOf(x, y) !== islandId || occupied[idx(x, y)] || reserveAt(x, y) || !byWater(x, y)) continue;
        if (!towns.some((t) => Math.hypot(t.x - px(x), t.y - px(y)) < t.r + TILE * 6)) beach.push([x, y]);
      }
    }
    // well apart, round the island
    const at: [number, number][] = [];
    for (let tries = 0; tries < 400 && at.length < groups && beach.length; tries++) {
      const b = beach[rng.int(0, beach.length - 1)];
      if (at.every((o) => Math.hypot(o[0] - b[0], o[1] - b[1]) > 35)) at.push(b);
    }
    for (const [x, y] of at) spawns.push({ creature: 'seagull', x: px(x), y: px(y), r: 4 * TILE, n: 3 });
  }

  npcs.push(...lateNpcs);
  // what the map held before it grew east comes first, as it was (and numbered
  // as it was); the regions' own things and the volcano's after it, marked late
  nodes.forEach((n, k) => {
    if (k >= lateFrom || n.x >= MAP_W0 * TILE) n.late = true;
  });
  for (const f of fishSpots) if (f.x >= MAP_W0 * TILE) f.late = true;
  const oldFirst = <E extends { id: number; late?: boolean }>(list: E[]) => {
    const sorted = [...list.filter((e) => !e.late), ...list.filter((e) => e.late)];
    sorted.forEach((e, k) => (e.id = k + 1));
    return sorted;
  };
  return {
    seed, w, h, tiles, biome, nodes: oldFirst(nodes), fishSpots: oldFirst(fishSpots), crates, spawns, npcs, docks, towns, gates, regions,
    campfires, signs, researchTables, airstrips, startOutposts, elev, ramp, buildings, caves, boats: mainLake.boats,
  };
}

/**
 * Walkable areas a walker can't get out of: low ground ringed by cliffs that
 * has no ramp up and no way down to the sea (walking off an edge is always
 * allowed, climbing only by ramps). Swimming counts; the caves don't (their
 * way out is the exit). Returns the tiles of each trapped area.
 */
const RAMP_DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function trappedAreas(m: Pick<WorldMap, 'w' | 'h' | 'tiles' | 'elev' | 'ramp' | 'biome'>): number[][] {
  const { w, h, tiles, elev, ramp, biome } = m;
  const N = w * h;
  const walk = (i: number) => !isSolidTile(tiles[i]);
  const lvl = (i: number) => (isWaterTile(tiles[i]) ? 0 : elev[i]);
  // areas: same level joined, and two levels joined by a ramp
  const par = new Int32Array(N);
  for (let i = 0; i < N; i++) par[i] = i;
  const find = (i: number): number => {
    while (par[i] !== i) {
      par[i] = par[par[i]];
      i = par[i];
    }
    return i;
  };
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) par[ra] = rb;
  };
  // ramps: walked along their length; from the side only onto the top and the
  // bottom pieces (the middle stands too high above the ground beside it)
  const along = (i: number, j: number) => {
    const d = (ramp[i] & 7) - 1;
    const [dx, dy] = RAMP_DIRS[d];
    const ox = (j % w) - (i % w);
    const oy = ((j - (j % w)) / w) - ((i - (i % w)) / w);
    return (ox === dx && oy === dy) || (ox === -dx && oy === -dy);
  };
  const sideOk = (i: number) => {
    const len = ramp[i] >> 5;
    const seg = (ramp[i] >> 3) & 3;
    return len <= 1 || seg === 0 || seg === len - 1;
  };
  /** a ramp and the tile on along it: the ramp's next piece, the ground at
   * its bottom end one level below its top, or the ground at its top end */
  const rampLink = (r: number, n: number) => {
    if (ramp[n] && (ramp[n] & 7) === (ramp[r] & 7)) return true;
    const [dx, dy] = RAMP_DIRS[(ramp[r] & 7) - 1];
    const seg = (ramp[r] >> 3) & 3;
    const len = Math.max(1, ramp[r] >> 5);
    const top = seg === 0 ? elev[r] : elev[r] + 1;
    if ((n % w) - (r % w) === dx && Math.floor(n / w) - Math.floor(r / w) === dy) return seg === len - 1 && lvl(n) === top - 1;
    return seg === 0 && lvl(n) === top;
  };
  /** i and j (neighbours) can be walked between both ways */
  const linked = (i: number, j: number) => {
    if (ramp[i] && !along(i, j) && !sideOk(i)) return false;
    if (ramp[j] && !along(j, i) && !sideOk(j)) return false;
    if (ramp[i] && along(i, j)) return rampLink(i, j);
    if (ramp[j] && along(j, i)) return rampLink(j, i);
    return lvl(i) === lvl(j);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!walk(i)) continue;
    for (const j of [x + 1 < w ? i + 1 : -1, y + 1 < h ? i + w : -1]) {
      if (j < 0 || !walk(j)) continue;
      if (linked(i, j)) join(i, j);
    }
  }
  // the way out: the open sea, and the caves (left by their exit)
  const free = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (walk(i) && ((isWaterTile(tiles[i]) && biome[i] === Biome.OCEAN) || biome[i] === Biome.CAVE)) free[find(i)] = 1;
  // drops: from a higher area onto a lower one beside it; spread "can get out" back up them
  const down: number[][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!walk(i)) continue;
    for (const j of [x + 1 < w ? i + 1 : -1, y + 1 < h ? i + w : -1]) {
      if (j < 0 || !walk(j)) continue;
      const a = find(i);
      const b = find(j);
      if (a === b) continue;
      if (lvl(i) === lvl(j)) {
        // off the side of a ramp's middle onto the ground beside it
        if (ramp[i] && !ramp[j]) down.push([a, b]);
        else if (ramp[j] && !ramp[i]) down.push([b, a]);
        continue;
      }
      if (lvl(i) > lvl(j)) down.push([a, b]);
      else down.push([b, a]);
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b] of down) if (free[b] && !free[a]) {
      free[a] = 1;
      changed = true;
    }
  }
  const areas = new Map<number, number[]>();
  for (let i = 0; i < N; i++) {
    if (!walk(i)) continue;
    const r = find(i);
    if (free[r]) continue;
    let a = areas.get(r);
    if (!a) areas.set(r, (a = []));
    a.push(i);
  }
  return [...areas.values()];
}

/** Name of the island at a pixel position (the one whose shape it is inside), or the sea. */
export function islandAt(px: number, py: number): string {
  const tx = px / TILE;
  const ty = py / TILE;
  let best = '바다';
  let bestE = 1.15;
  for (const isl of ISLANDS) {
    for (const [cx, cy, rx, ry, rot] of isl.parts) {
      const dx = tx - cx;
      const dy = ty - cy;
      const c = Math.cos(rot);
      const sn = Math.sin(rot);
      const e = Math.hypot((dx * c + dy * sn) / rx, (-dx * sn + dy * c) / ry);
      if (e < bestE) {
        bestE = e;
        best = isl.name;
      }
    }
  }
  return best;
}

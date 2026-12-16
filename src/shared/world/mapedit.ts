// Hand edits laid over the generated islands. The map editor makes them, the
// repo keeps them (mapedits.json, by seed) and generateWorld lays them over
// the map it makes, so the baked map file, the server and the game all have
// them.
//
// Everything is kept as it ends up, not as the steps that led there: the
// ground as final values per tile (type, level, ramp); the props and fishing
// spots of the generated map that were taken away or moved, named by kind and
// the place the map code put them; and the ones placed by hand. A change to
// the map code that moves other things leaves the hand edits standing, and a
// change naming something that is no longer there is skipped.

// (mapgen imports this module and this one imports mapgen: nothing here may
// use what it takes from mapgen until a function runs)
import { CAVE_TOP, MAP_W0, SURFACE_H, TILE } from '../constants';
import { Biome, FISH_TABLES, NODE_KINDS, T, TILE_COUNT, isSolidTile, isWaterTile, trappedAreas, type FishSpot, type NodeSpawn, type WorldMap } from './mapgen';

/** Positions are map pixels; a yaw (radians) of null means the usual way for the kind. */
export interface MapPatch {
  v: 1;
  /** how many tiles wide the map was that the tile indices in `cells` count
   * by; left out: PATCH_W0 (the map before it grew east) */
  w?: number;
  /** changed tiles, four numbers each: tile index, tile type, level, ramp */
  cells: number[];
  /** generated props taken away: kind, x, y */
  gone?: [string, number, number][];
  /** generated props moved or turned: kind, x, y, then where they stand now and their yaw */
  moved?: [string, number, number, number, number, number | null][];
  /** props placed by hand: kind, x, y, yaw */
  added?: [string, number, number, number | null][];
  /** generated fishing spots taken away: x, y */
  fishGone?: [number, number][];
  /** fishing spots placed by hand: fish table, x, y */
  fishAdded?: [string, number, number][];
  /** small islands only a boat reaches (no climbing out onto them from a
   * swim): a tile (x, y) on each, the island being the land around it */
  boatOnly?: [number, number][];
  /** only on the official edits: the fingerprints (patchKey) of the patches
   * laid into them so far, the sends merged and the official edits before,
   * so the editor can tell a copy on a phone that is in the official map already */
  merged?: string[];
}

/** How many tiles wide the map was when the patches that don't say (`w`) were made. */
export const PATCH_W0 = MAP_W0;

const widthOf = (p: MapPatch | null | undefined) => p?.w ?? PATCH_W0;

/**
 * A patch's changed tiles with their indices counted for a map `w` tiles wide
 * (the ground stays where it was: same column, same row). A tile beyond that
 * width, or an index that is no tile, becomes -1, which names no tile.
 */
export function cellsFor(p: MapPatch | null | undefined, w: number): number[] {
  const c = p?.cells ?? [];
  const pw = widthOf(p);
  if (pw === w) return c;
  const out: number[] = [];
  for (let k = 0; k + 3 < c.length; k += 4) {
    const i = c[k];
    const x = i % pw;
    const ok = Number.isInteger(i) && i >= 0 && x < w;
    out.push(ok ? ((i - x) / pw) * w + x : -1, c[k + 1], c[k + 2], c[k + 3]);
  }
  return out;
}

/** The patch with its tile indices counted for a map `w` tiles wide (the same patch if they are). */
export function patchFor<P extends MapPatch | null | undefined>(p: P, w: number): P {
  if (!p || widthOf(p) === w) return p;
  return { ...p, w, cells: cellsFor(p, w) } as P;
}

/** Biggest island (tiles) `boatOnly` can name: anything larger is no small island. */
export const BOAT_ONLY_MAX = 64;

/** Highest terrain level the editor builds up to. */
export const MAX_LEVEL = 4;

/** How high the cave's rock walls stand (the map code builds them at 2 and,
 * like all rock, raises them one more). The cave floor stays below it, under
 * the rock roof. */
export const CAVE_WALL = 3;

/** Tile i is in the cave below (its rock or its floor, not the sea round it). */
const caveTile = (m: Pick<WorldMap, 'biome'>, i: number) => m.biome[i] === Biome.CAVE;

/** Tile (x,y) is on the island or in the cave below: where props and fishing spots can go. */
export function onEditLayer(m: WorldMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= m.w || y >= m.h) return false;
  return y < SURFACE_H || (y >= CAVE_TOP && caveTile(m, y * m.w + x));
}

/** Whether the editor may change the ground of tile (x,y): on the island
 * (not its edge row), or in the cave below (not its outer rock). */
export function editableTile(m: WorldMap, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1) return false;
  if (y < Math.min(m.h, SURFACE_H) - 1) return true;
  if (y <= CAVE_TOP) return false;
  const i = y * m.w + x;
  return caveTile(m, i) && caveTile(m, i - 1) && caveTile(m, i + 1) && caveTile(m, i - m.w) && caveTile(m, i + m.w);
}

/** A prop taken away while the editor is open: kept in its place (so nothing
 * else changes number) but neither drawn nor solid. Never saved. */
export const GONE = 'gone';

export function emptyPatch(): MapPatch {
  return { v: 1, cells: [] };
}

export function patchSize(p: MapPatch | null | undefined): number {
  if (!p) return 0;
  return (p.cells?.length ?? 0) / 4 + (p.gone?.length ?? 0) + (p.moved?.length ?? 0) + (p.added?.length ?? 0) + (p.fishGone?.length ?? 0) + (p.fishAdded?.length ?? 0);
}

const nodeKey = (kind: string, x: number, y: number) => kind + '|' + x + '|' + y;
const fishKey = (x: number, y: number) => x + '|' + y;
const finite = (...v: unknown[]) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const yawOk = (r: unknown) => r === null || finite(r);

/**
 * Lay a patch over a freshly generated map, in place. Props and spots taken
 * away are dropped and the rest numbered again from 1 (nothing saved refers
 * to them by number). The props and spots keep a note of what was done to
 * them (`from`, `added`), so the editor can tell the whole patch again from
 * the map. Returns how many changes found nothing to change.
 */
export function applyPatch(map: WorldMap, patch: MapPatch | null | undefined): number {
  if (!patch) return 0;
  let missed = 0;
  const n = map.w * map.h;
  const c = cellsFor(patch, map.w);
  for (let k = 0; k + 3 < c.length; k += 4) {
    const [i, t, e, r] = [c[k], c[k + 1], c[k + 2], c[k + 3]];
    if (!(i >= 0 && i < n && t >= 0 && t < TILE_COUNT && e >= 0 && e <= 7 && r >= 0 && r < 128) || !Number.isInteger(i)) {
      missed++;
      continue;
    }
    map.tiles[i] = t;
    map.elev[i] = e;
    map.ramp[i] = r;
  }
  // the generated props at each place (two of a kind at one place can't be told apart)
  const put = (m: Map<string, number[]>, key: string, i: number) => {
    const a = m.get(key);
    if (a) a.push(i);
    else m.set(key, [i]);
  };
  const take = (m: Map<string, number[]>, key: string) => m.get(key)?.pop() ?? -1;
  const nodes = map.nodes;
  const alive = nodes.map(() => true);
  if (patch.gone?.length || patch.moved?.length) {
    const at = new Map<string, number[]>();
    nodes.forEach((nd, i) => put(at, nodeKey(nd.kind, nd.x, nd.y), i));
    for (const [kind, x, y] of patch.gone ?? []) {
      const i = take(at, nodeKey(kind, x, y));
      if (i < 0) missed++;
      else alive[i] = false;
    }
    for (const [kind, x, y, nx, ny, rot] of patch.moved ?? []) {
      const i = finite(nx, ny) && yawOk(rot) ? take(at, nodeKey(kind, x, y)) : -1;
      if (i < 0) {
        missed++;
        continue;
      }
      const nd = nodes[i];
      nd.from = [x, y];
      nd.x = nx;
      nd.y = ny;
      if (rot !== null) nd.rot = rot;
    }
  }
  const handNodes: NodeSpawn[] = [];
  for (const [kind, x, y, rot] of patch.added ?? []) {
    if (!NODE_KINDS[kind] || kind === GONE || !finite(x, y) || !yawOk(rot)) {
      missed++;
      continue;
    }
    handNodes.push(rot === null ? { id: 0, kind, x, y, added: true } : { id: 0, kind, x, y, rot, added: true });
  }
  // props placed by hand go after the map code's older ones and before those
  // it laid later (late), so every number that was stays the same
  const kept = nodes.filter((_, i) => alive[i]);
  map.nodes = [...kept.filter((nd) => !nd.late), ...handNodes, ...kept.filter((nd) => nd.late)];
  map.nodes.forEach((nd, i) => (nd.id = i + 1));
  const spots = map.fishSpots;
  const spotAlive = spots.map(() => true);
  if (patch.fishGone?.length) {
    const at = new Map<string, number[]>();
    spots.forEach((f, i) => put(at, fishKey(f.x, f.y), i));
    for (const [x, y] of patch.fishGone) {
      const i = take(at, fishKey(x, y));
      if (i < 0) missed++;
      else spotAlive[i] = false;
    }
  }
  const handSpots: FishSpot[] = [];
  for (const [table, x, y] of patch.fishAdded ?? []) {
    if (!FISH_TABLES[table] || !finite(x, y)) {
      missed++;
      continue;
    }
    handSpots.push({ id: 0, x, y, table, added: true });
  }
  const keptSpots = spots.filter((_, i) => spotAlive[i]);
  map.fishSpots = [...keptSpots.filter((f) => !f.late), ...handSpots, ...keptSpots.filter((f) => f.late)];
  map.fishSpots.forEach((f, i) => (f.id = i + 1));
  const isles = boatOnlyTiles(map, patch.boatOnly);
  map.boatOnly = isles.tiles.size ? isles.tiles : undefined;
  return missed + isles.missed;
}

/**
 * The tiles of the small islands only a boat reaches: the land joined to each
 * tile named (sides touching), when it is land and no bigger than
 * BOAT_ONLY_MAX. A name on water or on bigger land is missed.
 */
export function boatOnlyTiles(map: WorldMap, at: readonly (readonly [number, number])[] | undefined): { tiles: Set<number>; missed: number } {
  const tiles = new Set<number>();
  let missed = 0;
  const w = map.w;
  const H = Math.min(map.h, SURFACE_H);
  for (const [x, y] of at ?? []) {
    const start = y * w + x;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= w || y >= H || isWaterTile(map.tiles[start])) {
      missed++;
      continue;
    }
    if (tiles.has(start)) continue;
    const isle = new Set([start]);
    const todo = [start];
    while (todo.length && isle.size <= BOAT_ONLY_MAX) {
      const i = todo.pop()!;
      const tx = i % w;
      const ty = (i - tx) / w;
      for (const [nx, ny] of [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1]]) {
        const j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= H || isle.has(j) || isWaterTile(map.tiles[j])) continue;
        isle.add(j);
        todo.push(j);
      }
    }
    if (isle.size > BOAT_ONLY_MAX) missed++;
    else for (const i of isle) tiles.add(i);
  }
  return { tiles, missed };
}

/** The ground of a map, to tell later what changed. */
export interface Ground {
  tiles: Uint8Array;
  elev: Uint8Array;
  ramp: Uint8Array;
}

export function copyGround(m: Ground): Ground {
  return { tiles: m.tiles.slice(), elev: m.elev.slice(), ramp: m.ramp.slice() };
}

/** Tiles of `now` that differ from `before`, as patch cells. */
export function diffCells(before: Ground, now: Ground): number[] {
  const out: number[] = [];
  const n = before.tiles.length;
  for (let i = 0; i < n; i++) {
    if (before.tiles[i] !== now.tiles[i] || before.elev[i] !== now.elev[i] || before.ramp[i] !== now.ramp[i]) out.push(i, now.tiles[i], now.elev[i], now.ramp[i]);
  }
  return out;
}

/** The cells of both lists, the later winning where both have a tile, in tile order. */
export function mergeCells(first: number[], later: number[]): number[] {
  const cells = new Map<number, [number, number, number]>();
  for (const c of [first, later]) for (let k = 0; k + 3 < c.length; k += 4) cells.set(c[k], [c[k + 1], c[k + 2], c[k + 3]]);
  const flat: number[] = [];
  for (const i of [...cells.keys()].sort((a, b) => a - b)) flat.push(i, ...cells.get(i)!);
  return flat;
}

/**
 * The whole patch a map stands for, read back from it: `cells` for the
 * ground (worked out by the caller) and, from the notes applyPatch and the
 * editor leave on them, the props and spots. What was taken away before
 * (`earlier`: the patch the map was made with) is no longer on the map to
 * read, so it is carried over, with the generated spots the editor took away
 * (and the islands only a boat reaches, which the editor doesn't change).
 */
export function patchOf(map: WorldMap, cells: number[], earlier?: Pick<MapPatch, 'gone' | 'fishGone' | 'boatOnly'> | null, fishTaken: [number, number][] = []): MapPatch {
  const gone: [string, number, number][] = [...(earlier?.gone ?? [])];
  const fishGone: [number, number][] = [...(earlier?.fishGone ?? []), ...fishTaken];
  const moved: [string, number, number, number, number, number | null][] = [];
  const added: [string, number, number, number | null][] = [];
  for (const nd of map.nodes) {
    if (nd.kind === GONE) {
      // taken away in the editor: a generated one is listed, one placed by hand just isn't there any more
      if (!nd.added && nd.was) gone.push([nd.was, ...(nd.from ?? [nd.x, nd.y])]);
      continue;
    }
    if (nd.added) added.push([nd.kind, nd.x, nd.y, nd.rot ?? null]);
    else if (nd.rot !== undefined || (nd.from && (nd.from[0] !== nd.x || nd.from[1] !== nd.y))) moved.push([nd.kind, ...(nd.from ?? [nd.x, nd.y]), nd.x, nd.y, nd.rot ?? null]);
  }
  const fishAdded: [string, number, number][] = map.fishSpots.filter((f) => f.added).map((f) => [f.table, f.x, f.y]);
  const p: MapPatch = map.w === PATCH_W0 ? { v: 1, cells } : { v: 1, w: map.w, cells };
  if (gone.length) p.gone = gone;
  if (moved.length) p.moved = moved;
  if (added.length) p.added = added;
  if (fishGone.length) p.fishGone = fishGone;
  if (fishAdded.length) p.fishAdded = fishAdded;
  if (earlier?.boatOnly?.length) p.boatOnly = earlier.boatOnly.map(([x, y]) => [x, y]);
  return p;
}

// ---------------------------------------------------------------- copies kept on a phone

/** 53-bit string hash (cyrb53): a fingerprint, not a secret. */
function hash53(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * A fingerprint of the hand edits a patch makes: two patches that change the
 * map the same way have the same one, however their lists are ordered. (What
 * only the official edits carry, `merged` and `boatOnly`, doesn't count.)
 */
export function patchKey(p: MapPatch | null | undefined): string {
  const sorted = (a?: readonly unknown[]) => (a ?? []).map((e) => JSON.stringify(e)).sort();
  // the tiles counted as on the map before it grew east, so a fingerprint taken
  // then still holds for the same edits now; edits reaching past it are
  // counted by their own width, which is then part of the fingerprint
  const pw = widthOf(p);
  const c = p?.cells ?? [];
  let within = true;
  for (let k = 0; within && k < c.length; k += 4) within = c[k] % pw < PATCH_W0;
  const cells = within ? mergeCells([], cellsFor(p, PATCH_W0)) : [pw, ...mergeCells([], c)];
  return hash53(JSON.stringify([cells, sorted(p?.gone), sorted(p?.moved), sorted(p?.added), sorted(p?.fishGone), sorted(p?.fishAdded)]));
}

/** `a` without the entries of `b` (each entry of `b` takes away one equal entry of `a`). */
function without<E>(a: readonly E[] = [], b: readonly E[] = []): E[] {
  const left = new Map<string, number>();
  for (const e of b) left.set(JSON.stringify(e), (left.get(JSON.stringify(e)) ?? 0) + 1);
  return a.filter((e) => {
    const k = JSON.stringify(e);
    const n = left.get(k) ?? 0;
    if (!n) return true;
    left.set(k, n - 1);
    return false;
  });
}

/**
 * The edits that turned patch `from` into patch `to`, made again on top of
 * `onto` (newer official edits that already hold `from`): the tiles changed
 * since then, and the props and fishing spots put down or taken away since.
 * Something taken away that `onto` no longer has (it was changed there) is
 * left as `onto` has it.
 */
export function rebasePatch(onto: MapPatch | null, from: MapPatch | null, to: MapPatch): MapPatch {
  // all three counted by one width: the one `onto` has
  const W = widthOf(onto ?? to);
  onto = patchFor(onto, W);
  from = patchFor(from, W);
  to = patchFor(to, W);
  const was = new Map<number, string>();
  const fc = from?.cells ?? [];
  for (let k = 0; k + 3 < fc.length; k += 4) was.set(fc[k], fc[k + 1] + ',' + fc[k + 2] + ',' + fc[k + 3]);
  const changed: number[] = [];
  const tc = to.cells ?? [];
  for (let k = 0; k + 3 < tc.length; k += 4) if (was.get(tc[k]) !== tc[k + 1] + ',' + tc[k + 2] + ',' + tc[k + 3]) changed.push(tc[k], tc[k + 1], tc[k + 2], tc[k + 3]);
  // put in what `to` has beyond `from`, take out of `onto` what `from` had beyond `to`
  const redo = <E>(o?: readonly E[], f?: readonly E[], t?: readonly E[]): E[] => [...without(o, without(f, t)), ...without(without(t, f), o)];
  const cells = mergeCells(onto?.cells ?? [], changed);
  const p: MapPatch = W === PATCH_W0 ? { v: 1, cells } : { v: 1, w: W, cells };
  const gone = redo(onto?.gone, from?.gone, to.gone);
  // a generated prop moved again: the last place it was put wins
  const movedAt = new Map<string, [string, number, number, number, number, number | null]>();
  for (const m of redo(onto?.moved, from?.moved, to.moved)) {
    movedAt.delete(nodeKey(m[0], m[1], m[2]));
    movedAt.set(nodeKey(m[0], m[1], m[2]), m);
  }
  const added = redo(onto?.added, from?.added, to.added);
  const fishGone = redo(onto?.fishGone, from?.fishGone, to.fishGone);
  const fishAdded = redo(onto?.fishAdded, from?.fishAdded, to.fishAdded);
  if (gone.length) p.gone = gone;
  if (movedAt.size) p.moved = [...movedAt.values()];
  if (added.length) p.added = added;
  if (fishGone.length) p.fishGone = fishGone;
  if (fishAdded.length) p.fishAdded = fishAdded;
  // the editor doesn't change which islands only a boat reaches: the official edits say
  if (onto?.boatOnly?.length) p.boatOnly = onto.boatOnly.map(([x, y]) => [x, y]);
  return p;
}

/** A copy of the edits kept on a phone: the edits, and the patch they were made on when known. */
export interface DraftEdits {
  patch: MapPatch;
  /** what the copy builds on: the official edits it was opened with, or the
   * patch last sent from it (null: none; left out: not known, an older copy) */
  base?: MapPatch | null;
}

export interface EditorPick {
  /** the edits to open the map editor with */
  base: MapPatch | null;
  /** what the copy kept from now on builds on (undefined: not known) */
  draftBase: MapPatch | null | undefined;
  /** official: the official edits (a copy kept was in them already); draft: the copy as it is;
   * rebased: the official edits with what was changed on the copy since laid on top */
  from: 'official' | 'draft' | 'rebased';
}

/**
 * What the map editor opens with. The copy on this phone, unless the official
 * edits hold it already (it was sent and laid in): then the official ones,
 * with whatever was changed on the copy since it was sent laid on top. A copy
 * that was sent and is still waiting, or one that can't be told, opens as it is.
 */
export function pickEditorBase(official: MapPatch | null | undefined, draft: DraftEdits | null | undefined): EditorPick {
  const off = official ?? null;
  if (!draft) return { base: off, draftBase: off, from: 'official' };
  const offKey = patchKey(off);
  const holds = new Set([...(off?.merged ?? []), offKey]);
  if (holds.has(patchKey(draft.patch))) return { base: off, draftBase: off, from: 'official' };
  if (draft.base !== undefined) {
    const k = patchKey(draft.base);
    if (k === offKey) return { base: withOfficialIslands(draft.patch, off), draftBase: draft.base, from: 'draft' };
    if (holds.has(k)) return { base: rebasePatch(off, draft.base, draft.patch), draftBase: off, from: 'rebased' };
  }
  return { base: withOfficialIslands(draft.patch, off), draftBase: draft.base, from: 'draft' };
}

/** A copy with the boat-only islands the official edits name now (a copy only carries what it was opened with). */
function withOfficialIslands(p: MapPatch, official: MapPatch | null): MapPatch {
  const q: MapPatch = { ...p };
  if (official?.boatOnly?.length) q.boatOnly = official.boatOnly.map(([x, y]) => [x, y]);
  else delete q.boatOnly;
  return q;
}

// ---------------------------------------------------------------- editing the ground

/** Where the editing operations write. It sees each tile's old values first,
 * so it can undo the change. */
export interface CellWriter {
  set(i: number, tile: number, level: number, ramp: number): void;
}

const DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** Ground one walks on (not water, rock masses, walls, lava). Planks count. */
export function walkable(t: number): boolean {
  return !isWaterTile(t) && !isSolidTile(t);
}

/** The tiles of the ramp that tile i is part of (top first), or [] if none. */
export function rampColumn(m: WorldMap, i: number): number[] {
  const r = m.ramp[i];
  if (!r) return [];
  const d = (r & 7) - 1;
  const seg = (r >> 3) & 3;
  const len = Math.max(1, r >> 5);
  const [dx, dy] = DIRS[d] ?? [0, 0];
  const x0 = (i % m.w) - dx * seg;
  const y0 = Math.floor(i / m.w) - dy * seg;
  const out: number[] = [];
  for (let k = 0; k < len; k++) {
    const x = x0 + dx * k;
    const y = y0 + dy * k;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) break;
    const j = y * m.w + x;
    const rj = m.ramp[j];
    if ((rj & 7) !== (r & 7) || ((rj >> 3) & 3) !== k) continue;
    out.push(j);
  }
  if (!out.includes(i)) out.push(i);
  return out;
}

/** Take away the whole ramp that tile i is part of (the ground keeps its levels). */
export function clearRamp(m: WorldMap, i: number, out: CellWriter) {
  for (const j of rampColumn(m, i)) out.set(j, m.tiles[j], m.elev[j], 0);
}

/** One level up or down. Raised water becomes a beach, then land; lowered
 * ground at the water's level becomes water, then deep water. */
export function liftTiles(m: WorldMap, list: Iterable<number>, up: boolean, out: CellWriter) {
  for (const i of list) {
    const t = m.tiles[i];
    if (t === T.WALL || t === T.PLANK) continue;
    const cave = caveTile(m, i) && !isWaterTile(t);
    // (the cave's rock wall is as high as anything goes down there)
    if (cave && t === T.CLIFF && up) continue;
    if (m.ramp[i]) clearRamp(m, i, out);
    const e = m.elev[i];
    if (cave) {
      // in the cave: lowered rock is dug out down to the floor, and floor
      // raised to the walls' height becomes rock
      if (t === T.CLIFF) out.set(i, T.CAVE, 0, 0);
      else if (up) out.set(i, e + 1 >= CAVE_WALL ? T.CLIFF : t, Math.min(CAVE_WALL, e + 1), 0);
      else if (e > 0) out.set(i, t, e - 1, 0);
      else out.set(i, T.WATER, 0, 0);
      continue;
    }
    if (up) {
      if (t === T.DEEP) out.set(i, T.WATER, 0, 0);
      else if (isWaterTile(t)) out.set(i, T.SAND, 0, 0);
      else if (e < MAX_LEVEL) out.set(i, t, e + 1, 0);
    } else if (isWaterTile(t)) {
      if (t !== T.DEEP) out.set(i, T.DEEP, 0, 0);
    } else if (e > 0) out.set(i, t, e - 1, 0);
    else out.set(i, T.WATER, 0, 0);
  }
}

/** Land brought to one level (water stays as it is). */
export function levelTiles(m: WorldMap, list: Iterable<number>, level: number, out: CellWriter) {
  const L = Math.max(0, Math.min(MAX_LEVEL, level));
  for (const i of list) {
    const t = m.tiles[i];
    if (isWaterTile(t) || t === T.WALL || t === T.PLANK) continue;
    // in the cave the walls' height is rock, and rock brought lower is floor
    const wall = caveTile(m, i) && L >= CAVE_WALL;
    const nt = wall ? T.CLIFF : caveTile(m, i) && t === T.CLIFF ? T.CAVE : t;
    const ne = wall ? CAVE_WALL : L;
    if (nt === t && m.elev[i] === ne && !m.ramp[i]) continue;
    if (m.ramp[i]) clearRamp(m, i, out);
    out.set(i, nt, ne, 0);
  }
}

/** Paint tiles. Water lies at the bottom level; land painted on water starts there too. */
export function paintTiles(m: WorldMap, list: Iterable<number>, tile: T, out: CellWriter) {
  for (const i of list) {
    const t = m.tiles[i];
    if (t === tile || t === T.WALL) continue;
    if (caveTile(m, i) && !isWaterTile(tile) && (tile === T.CLIFF || t === T.CLIFF)) {
      // in the cave: rock painted on stands as a wall, and ground painted on rock is dug-out floor
      if (m.ramp[i]) clearRamp(m, i, out);
      out.set(i, tile, tile === T.CLIFF ? CAVE_WALL : 0, 0);
      continue;
    }
    if (isWaterTile(tile)) {
      if (m.ramp[i]) clearRamp(m, i, out);
      out.set(i, tile, 0, 0);
    } else if (isWaterTile(t)) out.set(i, tile, 0, 0);
    else {
      if (tile === T.PLANK && m.ramp[i]) clearRamp(m, i, out);
      out.set(i, tile, m.elev[i], tile === T.PLANK ? 0 : m.ramp[i]);
    }
  }
}

/** Ground a ramp can be laid on. */
const rampable = (m: WorldMap, j: number) => walkable(m.tiles[j]) && m.tiles[j] !== T.PLANK && !m.ramp[j];

/**
 * The way down a ramp laid at tile (x,y) would go (0-3: N, E, S, W) and the
 * top tile it starts from, or null where no ramp fits. The tile can be at the
 * top of a one-level drop or at its foot.
 */
export function rampSpot(m: WorldMap, x: number, y: number, dir?: number): { top: number; d: number } | null {
  if (!editableTile(m, x, y)) return null;
  const i = y * m.w + x;
  if (!rampable(m, i)) return null;
  const L = m.elev[i];
  const fits = (top: number, d: number) => {
    const tx = top % m.w;
    const ty = (top - tx) / m.w;
    const n = (ty + DIRS[d][1]) * m.w + tx + DIRS[d][0];
    return rampable(m, top) && rampable(m, n) && m.elev[n] === m.elev[top] - 1;
  };
  const order = dir === undefined ? [0, 1, 2, 3] : [dir];
  // standing on the upper ground, at the edge
  for (const d of order) if (L > 0 && fits(i, d)) return { top: i, d };
  // standing at the foot: the ramp comes down onto this tile
  for (const d of order) {
    const u = (y - DIRS[d][1]) * m.w + x - DIRS[d][0];
    if (fits(u, d)) return { top: u, d };
  }
  return null;
}

/**
 * Lay a ramp at tile (x,y), three tiles long like the generated ones: the top
 * tile plus up to two of the lower ground in front; where the lower ground is
 * too short, it cuts back into the upper ground instead. Returns false where
 * no ramp fits.
 */
export function layRamp(m: WorldMap, x: number, y: number, out: CellWriter, dir?: number): boolean {
  const at = rampSpot(m, x, y, dir);
  if (!at) return false;
  const { top, d } = at;
  const [dx, dy] = DIRS[d];
  const tx = top % m.w;
  const ty = (top - tx) / m.w;
  const L = m.elev[top];
  const col = [top];
  for (let k = 1; k <= 2; k++) {
    const nx = tx + dx * k;
    const ny = ty + dy * k;
    if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) break;
    const j = ny * m.w + nx;
    if (!rampable(m, j) || m.elev[j] !== L - 1) break;
    col.push(j);
  }
  const back: number[] = [];
  for (let k = 1; col.length + back.length < 3; k++) {
    const bx = tx - dx * k;
    const by = ty - dy * k;
    if (bx < 0 || by < 0 || bx >= m.w || by >= m.h) break;
    const j = by * m.w + bx;
    if (!rampable(m, j) || m.elev[j] !== L) break;
    back.push(j);
  }
  const full = [...back.reverse(), ...col];
  full.forEach((j, seg) => out.set(j, m.tiles[j], seg === 0 ? L : L - 1, (d + 1) | (seg << 3) | (full.length << 5)));
  return true;
}

// ---------------------------------------------------------------- props and spots

/** Props that stand in the water rather than on the ground. */
export const WET_PROPS = new Set(['deco_reed', 'deco_lily']);

/** Whether a prop of this kind can stand at (px,py). */
export function propFits(m: WorldMap, kind: string, px: number, py: number): boolean {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  if (!onEditLayer(m, tx, ty)) return false;
  const i = ty * m.w + tx;
  const t = m.tiles[i];
  if (WET_PROPS.has(kind)) return t === T.WATER || t === T.SWAMP_WATER;
  if (!walkable(t) || m.ramp[i]) return false;
  // trees, rocks and plants grow in the ground, not on planks
  return t !== T.PLANK || kind.startsWith('deco_');
}

/** Whether a fishing spot can be at (px,py): on the water. */
export function spotFits(m: WorldMap, px: number, py: number): boolean {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  if (!onEditLayer(m, tx, ty)) return false;
  return isWaterTile(m.tiles[ty * m.w + tx]);
}

/** The fish a new spot gets by default: by the water and the island around it. */
export function defaultTable(m: WorldMap, px: number, py: number): string {
  const i = Math.floor(py / TILE) * m.w + Math.floor(px / TILE);
  const t = m.tiles[i];
  const b = m.biome[i];
  if (b === Biome.CAVE) return 'cave';
  if (t === T.SWAMP_WATER || b === Biome.SWAMP) return 'swamp';
  if (b === Biome.COLD) return 'cold';
  if (b === Biome.WARM) return 'warm';
  if (b === Biome.OCEAN) return t === T.DEEP ? 'deep' : 'coast';
  return 'lake';
}

// ---------------------------------------------------------------- what to fix

export interface Problems {
  /** ground too thin for its level: a fin, a gap or a one-tile ledge */
  thin: number[];
  /** ground nobody can walk out of */
  trapped: number[];
  /** ramps that don't join two levels */
  ramps: number[];
}

/**
 * What a hand-made change can leave wrong, by the same rules the map code
 * keeps: every level at least three tiles wide, a way out of everywhere, and
 * ramps that join one level to the next. `near` limits the report to the
 * tiles marked in it (around the changes), so what was there before isn't
 * blamed on them; a trapped area is reported when any of it is marked.
 */
export function findProblems(m: WorldMap, near?: Uint8Array, box?: { x0: number; y0: number; x1: number; y1: number }): Problems {
  const { w, tiles, elev, ramp } = m;
  // (the island and the cave below it)
  const H = m.h;
  const x0 = Math.max(1, box?.x0 ?? 1);
  const y0 = Math.max(1, box?.y0 ?? 1);
  const x1 = Math.min(w - 2, box?.x1 ?? w - 2);
  const y1 = Math.min(H - 2, box?.y1 ?? H - 2);
  const lv = (i: number) => (isWaterTile(tiles[i]) ? 0 : elev[i]);
  const wild = (j: number) => tiles[j] === T.CLIFF || tiles[j] === T.WALL || tiles[j] === T.PLANK || ramp[j] !== 0;
  const thin: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (near && !near[i]) continue;
      if (isWaterTile(tiles[i]) || wild(i)) continue;
      const e = lv(i);
      // in some 3x3 patch all at least this high, and in one all at most this high
      let open = 0;
      let close = 9;
      for (let cy = y - 1; cy <= y + 1; cy++) {
        for (let cx = x - 1; cx <= x + 1; cx++) {
          let lo = 9;
          let hi = 0;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const px = cx + ox;
              const py = cy + oy;
              if (px < 0 || py < 0 || px >= w || py >= H) continue;
              const j = py * w + px;
              if (wild(j)) continue;
              const l = lv(j);
              if (l < lo) lo = l;
              if (l > hi) hi = l;
            }
          }
          if (lo > open) open = lo;
          if (hi < close) close = hi;
        }
      }
      let ledge = false;
      for (const d of [1, w]) {
        const a = i - d;
        const b = i + d;
        if (wild(a) || wild(b)) continue;
        const la = lv(a);
        const lb = lv(b);
        if ((la > e && lb < e) || (la < e && lb > e)) ledge = true;
      }
      if (open < e || close > e || ledge) thin.push(i);
    }
  }
  // ramps: each piece in its place, the top joined to the upper ground and the foot to the lower
  const ramps: number[] = [];
  const seen = new Uint8Array(m.w * m.h);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (!ramp[i] || seen[i] || (near && !near[i])) continue;
      const col = rampColumn(m, i);
      for (const j of col) seen[j] = 1;
      const r = ramp[i];
      const [dx, dy] = DIRS[(r & 7) - 1] ?? [0, 0];
      const len = Math.max(1, r >> 5);
      const top = col[0];
      const foot = col[col.length - 1];
      const U = elev[top];
      let ok = col.length === len && ((ramp[top] >> 3) & 3) === 0 && U > 0;
      for (let k = 1; k < col.length && ok; k++) if (elev[col[k]] !== U - 1) ok = false;
      // the top is stepped onto from the upper ground (behind it or beside it),
      // and the foot leads onto the lower ground (or water) in front or beside
      const sides = (j: number) => [j - dy - dx * w, j + dy + dx * w];
      const upper = (j: number) => walkable(tiles[j]) && lv(j) === U && (!ramp[j] || ((ramp[j] >> 3) & 3) === 0);
      const lower = (j: number) => lv(j) === U - 1 && (walkable(tiles[j]) || isWaterTile(tiles[j]));
      if (ok && ![top - dx - dy * w, ...sides(top)].some(upper)) ok = false;
      if (ok && ![foot + dx + dy * w, ...sides(foot)].some((j) => lower(j) || (ramp[j] !== 0 && ((ramp[j] >> 3) & 3) === 0 && elev[j] === U - 1))) ok = false;
      if (!ok) ramps.push(...col);
    }
  }
  // nowhere to walk out of (looked for over the whole map: an area can be big)
  const trapped: number[] = [];
  for (const area of trappedAreas(m)) {
    if (near && !area.some((i) => near[i])) continue;
    for (const i of area) if (isWaterTile(tiles[i]) || walkable(tiles[i])) trapped.push(i);
  }
  return { thin, trapped, ramps };
}

// The map editor's working copy of the island: every change made by hand,
// one finger stroke at a time, so it can be undone, kept in this browser and
// sent. The map it changes is the very one the game's world and the renderer
// use, so a change shows (and can be walked on) at once.

import { MAP_W, TILE } from '../../shared/constants';
import { forgetPaths } from '../../shared/sim/path';
import type { World } from '../../shared/sim/world';
import {
  GONE,
  boatOnlyTiles,
  copyGround,
  diffCells,
  editableTile,
  findProblems,
  layRamp,
  levelTiles,
  liftTiles,
  mergeCells,
  paintTiles,
  patchFor,
  patchOf,
  propFits,
  spotFits,
  type CellWriter,
  type DraftEdits,
  type Ground,
  type MapPatch,
  type Problems,
} from '../../shared/world/mapedit';
import { isWaterTile, type FishSpot, type NodeSpawn, type T, type WorldMap } from '../../shared/world/mapgen';

/** What the screen has to draw again after a change. */
export interface EditView {
  /** tiles x0..x1, y0..y1 changed (`done`: the stroke is over) */
  editRefresh(x0: number, y0: number, x1: number, y1: number, done?: boolean): void;
  /** props on tiles x0..x1, y0..y1 came, went, moved or turned */
  editProps(x0: number, y0: number, x1: number, y1: number): void;
  /** fishing spots came or went */
  editFishSpots(): void;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type NodeState = Pick<NodeSpawn, 'kind' | 'x' | 'y' | 'rot' | 'from' | 'added' | 'was'>;

/** One stroke: the tiles, props and spots it changed, as they were and became. */
interface Step {
  before: Map<number, number>;
  after: Map<number, number>;
  nodes: Map<number, { before: NodeState; after?: NodeState }>;
  fish: { spot: FishSpot; added: boolean; at: number }[];
  rect: Rect | null;
}

const pack = (m: WorldMap, i: number) => m.tiles[i] | (m.elev[i] << 8) | (m.ramp[i] << 16);
function unpackTo(m: WorldMap, i: number, v: number) {
  m.tiles[i] = v & 255;
  m.elev[i] = (v >> 8) & 255;
  m.ramp[i] = (v >> 16) & 255;
}

function snap(n: NodeSpawn): NodeState {
  const s: NodeState = { kind: n.kind, x: n.x, y: n.y };
  if (n.rot !== undefined) s.rot = n.rot;
  if (n.from) s.from = [n.from[0], n.from[1]];
  if (n.added) s.added = true;
  if (n.was) s.was = n.was;
  return s;
}

function restore(n: NodeSpawn, s: NodeState) {
  n.kind = s.kind;
  n.x = s.x;
  n.y = s.y;
  if (s.rot === undefined) delete n.rot;
  else n.rot = s.rot;
  if (s.from) n.from = [s.from[0], s.from[1]];
  else delete n.from;
  if (s.added) n.added = true;
  else delete n.added;
  if (s.was) n.was = s.was;
  else delete n.was;
}

const sameNode = (a: NodeState, b: NodeState) => JSON.stringify(a) === JSON.stringify(b);

/** How far a stroke's changes reach, in tiles. */
function grow(r: Rect | null, x0: number, y0: number, x1 = x0, y1 = y0): Rect {
  if (!r) return { x0, y0, x1, y1 };
  r.x0 = Math.min(r.x0, x0);
  r.y0 = Math.min(r.y0, y0);
  r.x1 = Math.max(r.x1, x1);
  r.y1 = Math.max(r.y1, y1);
  return r;
}

export class EditSession {
  /** the ground when the editor opened, to tell what changed since */
  private readonly start: Ground;
  /** the generated spots there were when the editor opened (to tell which were taken away) */
  private readonly startSpots: FishSpot[];
  private readonly undoList: Step[] = [];
  private readonly redoList: Step[] = [];
  private step: Step | null = null;
  /** tiles raised or lowered in this stroke already (each goes up or down once a stroke) */
  private lifted = new Set<number>();
  /** bumped on every change: what was saved, checked or tried out is older than this */
  version = 0;
  /** the world's paths were worked out before this version */
  private pathsAt = 0;
  readonly writer: CellWriter;

  /** the edits the map was opened with (this browser's copy, or the official ones), counted for this map's width */
  readonly base: MapPatch | null;

  constructor(
    readonly map: WorldMap,
    readonly world: World,
    base: MapPatch | null,
    private readonly view: EditView,
  ) {
    this.base = patchFor(base, map.w);
    this.start = copyGround(map);
    this.startSpots = map.fishSpots.filter((f) => !f.added);
    this.writer = {
      set: (i, t, e, r) => {
        const st = this.step;
        if (!st) return;
        if (!st.before.has(i)) st.before.set(i, pack(map, i));
        map.tiles[i] = t;
        map.elev[i] = e;
        map.ramp[i] = r;
        const x = i % map.w;
        const y = (i - x) / map.w;
        st.rect = grow(st.rect, x, y);
      },
    };
  }

  get canUndo(): boolean {
    return this.undoList.length > 0;
  }
  get canRedo(): boolean {
    return this.redoList.length > 0;
  }

  // ---------------------------------------------------------------- strokes

  /** A finger went down: what follows is one change, undone in one go. */
  begin() {
    if (this.step) this.end();
    this.step = { before: new Map(), after: new Map(), nodes: new Map(), fish: [], rect: null };
    this.lifted.clear();
  }

  /** The finger came up. */
  end() {
    const st = this.step;
    if (!st) return;
    // the ground that changed under a prop or a spot it no longer suits takes it away
    if (st.before.size) this.clearUnfit(st);
    this.step = null;
    for (const [i] of st.before) st.after.set(i, pack(this.map, i));
    for (const [i, v] of st.before) if (st.after.get(i) === v) {
      st.before.delete(i);
      st.after.delete(i);
    }
    for (const [id, c] of st.nodes) {
      c.after = snap(this.map.nodes[id - 1]);
      if (sameNode(c.before, c.after)) st.nodes.delete(id);
    }
    if (!st.before.size && !st.nodes.size && !st.fish.length) return;
    this.undoList.push(st);
    if (this.undoList.length > 200) this.undoList.shift();
    this.redoList.length = 0;
    this.changed();
    if (st.rect) this.view.editRefresh(st.rect.x0, st.rect.y0, st.rect.x1, st.rect.y1, true);
  }

  private changed() {
    this.version++;
  }

  /** Tiles x,y of a square brush `size` wide round tile (tx,ty), on the island or in the cave below. */
  brush(tx: number, ty: number, size: number): number[] {
    const m = this.map;
    const r = (size - 1) >> 1;
    const out: number[] = [];
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (!editableTile(m, x, y)) continue;
        out.push(y * m.w + x);
      }
    }
    return out;
  }

  private drawn(rect: Rect | null) {
    if (rect) this.view.editRefresh(rect.x0, rect.y0, rect.x1, rect.y1);
  }

  /** What these tiles changed covers (to draw it again). */
  private rectOf(tiles: number[]): Rect | null {
    let r: Rect | null = null;
    for (const i of tiles) {
      const x = i % this.map.w;
      r = grow(r, x, (i - x) / this.map.w);
    }
    return r;
  }

  // ---------------------------------------------------------------- the ground

  /** Up or down a level (once a stroke for each tile). */
  lift(tiles: number[], up: boolean) {
    const fresh = tiles.filter((i) => !this.lifted.has(i));
    if (!fresh.length) return;
    for (const i of fresh) this.lifted.add(i);
    liftTiles(this.map, fresh, up, this.writer);
    this.drawn(this.rectOf(fresh));
  }

  /** Land to this level. */
  flatten(tiles: number[], level: number) {
    levelTiles(this.map, tiles, level, this.writer);
    this.drawn(this.rectOf(tiles));
  }

  paint(tiles: number[], tile: T) {
    paintTiles(this.map, tiles, tile, this.writer);
    this.drawn(this.rectOf(tiles));
  }

  /** A three-tile ramp from the edge at (or the foot below) tile x,y. */
  ramp(x: number, y: number): boolean {
    const ok = layRamp(this.map, x, y, this.writer);
    if (ok) this.drawn(grow(null, x - 4, y - 4, x + 4, y + 4));
    return ok;
  }

  /** The level a tile is at (water counts as 0). */
  levelAt(tx: number, ty: number): number {
    const i = ty * this.map.w + tx;
    return isWaterTile(this.map.tiles[i]) ? 0 : this.map.elev[i];
  }

  // ---------------------------------------------------------------- props

  /** Note a prop as it was before this stroke first touched it. */
  private touch(id: number) {
    const st = this.step;
    if (st && !st.nodes.has(id)) st.nodes.set(id, { before: snap(this.map.nodes[id - 1]) });
  }

  private grid(id: number, fromX: number, fromY: number) {
    const w = this.world;
    const n = this.map.nodes[id - 1];
    const a = w.cellOf(fromX, fromY);
    const b = w.cellOf(n.x, n.y);
    if (a === b) return;
    const list = w.nodeGrid[a];
    const k = list.indexOf(id);
    if (k >= 0) list.splice(k, 1);
    w.nodeGrid[b].push(id);
  }

  private propsAround(px: number, py: number, qx = px, qy = py) {
    this.view.editProps(Math.floor(Math.min(px, qx) / TILE) - 1, Math.floor(Math.min(py, qy) / TILE) - 1, Math.floor(Math.max(px, qx) / TILE) + 1, Math.floor(Math.max(py, qy) / TILE) + 1);
  }

  /** A new prop at map px (x,y); its id, or 0 if it can't stand there. */
  addProp(kind: string, x: number, y: number, rot?: number): number {
    if (!propFits(this.map, kind, x, y)) return 0;
    const nodes = this.map.nodes;
    const id = nodes.length + 1;
    x = Math.round(x);
    y = Math.round(y);
    const n: NodeSpawn = { id, kind, x, y, added: true };
    if (rot !== undefined) n.rot = rot;
    // before this stroke it "was" a placed prop already taken away: undoing takes it away again
    this.step?.nodes.set(id, { before: { kind: GONE, x, y, added: true, was: kind } });
    nodes.push(n);
    this.world.nodeGrid[this.world.cellOf(x, y)].push(id);
    this.propsAround(x, y);
    return id;
  }

  removeProp(id: number) {
    const n = this.map.nodes[id - 1];
    if (!n || n.kind === GONE) return;
    this.touch(id);
    n.was = n.kind;
    n.kind = GONE;
    this.propsAround(n.x, n.y);
  }

  /** Move a prop to map px (x,y), if it can stand there. */
  moveProp(id: number, x: number, y: number): boolean {
    const n = this.map.nodes[id - 1];
    x = Math.round(x);
    y = Math.round(y);
    if (!n || n.kind === GONE || !propFits(this.map, n.kind, x, y)) return false;
    this.touch(id);
    const ox = n.x;
    const oy = n.y;
    if (!n.added && !n.from) n.from = [ox, oy];
    n.x = x;
    n.y = y;
    // back where the map code put it: not moved after all
    if (n.from && n.from[0] === x && n.from[1] === y) delete n.from;
    this.grid(id, ox, oy);
    this.propsAround(ox, oy, x, y);
    return true;
  }

  turnProp(id: number, rot: number) {
    const n = this.map.nodes[id - 1];
    if (!n || n.kind === GONE) return;
    this.touch(id);
    const full = Math.PI * 2;
    n.rot = Math.round((((rot % full) + full) % full) * 1e4) / 1e4;
    this.propsAround(n.x, n.y);
  }

  /** The prop nearest map px (x,y) within r px. */
  propAt(x: number, y: number, r: number): NodeSpawn | null {
    let best: NodeSpawn | null = null;
    let bd = r * r;
    for (const id of this.world.gridQuery(this.world.nodeGrid, x, y, r)) {
      const n = this.map.nodes[id - 1];
      if (!n || n.kind === GONE) continue;
      const d = (n.x - x) ** 2 + (n.y - y) ** 2;
      if (d <= bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** Every prop within r px of map px (x,y). */
  propsNear(x: number, y: number, r: number): NodeSpawn[] {
    const out: NodeSpawn[] = [];
    for (const id of this.world.gridQuery(this.world.nodeGrid, x, y, r)) {
      const n = this.map.nodes[id - 1];
      if (n && n.kind !== GONE && (n.x - x) ** 2 + (n.y - y) ** 2 <= r * r) out.push(n);
    }
    return out;
  }

  // ---------------------------------------------------------------- fishing spots

  addSpot(x: number, y: number, table: string): FishSpot | null {
    const m = this.map;
    if (!spotFits(m, x, y)) return null;
    const id = m.fishSpots.reduce((a, f) => Math.max(a, f.id), 0) + 1;
    const spot: FishSpot = { id, x: Math.round(x), y: Math.round(y), table, added: true };
    this.step?.fish.push({ spot, added: true, at: m.fishSpots.length });
    m.fishSpots.push(spot);
    this.view.editFishSpots();
    return spot;
  }

  removeSpot(spot: FishSpot) {
    const list = this.map.fishSpots;
    const at = list.indexOf(spot);
    if (at < 0) return;
    list.splice(at, 1);
    this.step?.fish.push({ spot, added: false, at });
    this.view.editFishSpots();
  }

  spotsNear(x: number, y: number, r: number): FishSpot[] {
    return this.map.fishSpots.filter((f) => (f.x - x) ** 2 + (f.y - y) ** 2 <= r * r);
  }

  /** Props and spots on ground this stroke changed, that suited it before and don't now. */
  private clearUnfit(st: Step) {
    const m = this.map;
    const r = st.rect;
    if (!r) return;
    const fitsBefore = (i: number, test: () => boolean) => {
      const now = pack(m, i);
      unpackTo(m, i, st.before.get(i)!);
      const ok = test();
      unpackTo(m, i, now);
      return ok;
    };
    const tileOf = (x: number, y: number) => Math.floor(y / TILE) * m.w + Math.floor(x / TILE);
    const cx = ((r.x0 + r.x1 + 1) / 2) * TILE;
    const cy = ((r.y0 + r.y1 + 1) / 2) * TILE;
    const rad = (Math.hypot(r.x1 - r.x0 + 1, r.y1 - r.y0 + 1) / 2 + 1) * TILE;
    for (const n of this.propsNear(cx, cy, rad)) {
      const i = tileOf(n.x, n.y);
      if (!st.before.has(i) || propFits(m, n.kind, n.x, n.y)) continue;
      if (fitsBefore(i, () => propFits(m, n.kind, n.x, n.y))) this.removeProp(n.id);
    }
    for (const f of this.spotsNear(cx, cy, rad)) {
      const i = tileOf(f.x, f.y);
      if (!st.before.has(i) || spotFits(m, f.x, f.y)) continue;
      if (fitsBefore(i, () => spotFits(m, f.x, f.y))) this.removeSpot(f);
    }
  }

  // ---------------------------------------------------------------- undo

  undo(): boolean {
    this.end();
    const st = this.undoList.pop();
    if (!st) return false;
    this.play(st, false);
    this.redoList.push(st);
    this.changed();
    return true;
  }

  redo(): boolean {
    this.end();
    const st = this.redoList.pop();
    if (!st) return false;
    this.play(st, true);
    this.undoList.push(st);
    this.changed();
    return true;
  }

  private play(st: Step, forward: boolean) {
    const m = this.map;
    for (const [i, v] of forward ? st.after : st.before) unpackTo(m, i, v);
    if (st.rect) this.view.editRefresh(st.rect.x0, st.rect.y0, st.rect.x1, st.rect.y1, true);
    for (const [id, c] of st.nodes) {
      const n = m.nodes[id - 1];
      const ox = n.x;
      const oy = n.y;
      restore(n, forward ? c.after! : c.before);
      this.grid(id, ox, oy);
      this.propsAround(ox, oy, n.x, n.y);
    }
    const fish = forward ? st.fish : [...st.fish].reverse();
    for (const f of fish) {
      const put = f.added === forward;
      const list = m.fishSpots;
      const k = list.indexOf(f.spot);
      if (put && k < 0) list.splice(Math.min(f.at, list.length), 0, f.spot);
      else if (!put && k >= 0) list.splice(k, 1);
    }
    if (st.fish.length) this.view.editFishSpots();
  }

  // ---------------------------------------------------------------- the whole

  /** Every hand edit on this map, the ones it was opened with included. */
  patch(): MapPatch {
    const cells = mergeCells(this.base?.cells ?? [], diffCells(this.start, this.map));
    const now = new Set(this.map.fishSpots);
    const taken: [number, number][] = this.startSpots.filter((f) => !now.has(f)).map((f) => [f.x, f.y]);
    return patchOf(this.map, cells, this.base, taken);
  }

  /** What is wrong near the tiles changed by hand (these and earlier edits). */
  problems(): Problems {
    const m = this.map;
    const w = m.w;
    const H = m.h;
    const near = new Uint8Array(w * m.h);
    let box: Rect | null = null;
    const R = 3;
    const mark = (i: number) => {
      const x = i % w;
      const y = (i - x) / w;
      if (y >= H) return;
      box = grow(box, Math.max(0, x - R), Math.max(0, y - R), Math.min(w - 1, x + R), Math.min(H - 1, y + R));
      for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++) near.fill(1, yy * w + Math.max(0, x - R), yy * w + Math.min(w - 1, x + R) + 1);
    };
    const base = this.base?.cells ?? [];
    for (let k = 0; k < base.length; k += 4) mark(base[k]);
    const diff = diffCells(this.start, m);
    for (let k = 0; k < diff.length; k += 4) mark(diff[k]);
    if (!box) return { thin: [], trapped: [], ramps: [] };
    const b = box as Rect;
    return findProblems(m, near, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 });
  }

  /** Before walking about on the changed island: the creatures' paths see the changes. */
  readyToWalk() {
    if (this.pathsAt === this.version) return;
    this.pathsAt = this.version;
    forgetPaths(this.world);
    // the islands only a boat reaches, as the ground now lies
    const isles = boatOnlyTiles(this.map, this.base?.boatOnly).tiles;
    this.map.boatOnly = isles.size ? isles : undefined;
  }
}

// ---------------------------------------------------------------- this browser's copy

const KEY = 'nordvik-map-edits-v1';

/** The edits kept in this browser for a seed, if any, with what they were made on (when known). */
export function loadLocalEdits(seed: number): (DraftEdits & { at: number }) | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { seed: number; at: number; patch: MapPatch; base?: MapPatch | null };
    if (d.seed !== seed || d.patch?.v !== 1 || !Array.isArray(d.patch.cells)) return null;
    // (a copy kept before the map grew east counts its tiles by the old width)
    const patch = patchFor(d.patch, MAP_W);
    const base = d.base === null || (d.base?.v === 1 && Array.isArray(d.base.cells)) ? patchFor(d.base, MAP_W) : undefined;
    return base === undefined ? { patch, at: d.at } : { patch, base, at: d.at };
  } catch {
    return null;
  }
}

/** Keep the edits in this browser, with what they were made on (`base`; left out when not known). */
export function saveLocalEdits(seed: number, patch: MapPatch, base?: MapPatch | null): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(base === undefined ? { seed, at: Date.now(), patch } : { seed, at: Date.now(), patch, base }));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalEdits() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

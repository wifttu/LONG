import { describe, expect, it } from 'vitest';
import { CAVE_TOP, MAP_W, SURFACE_H, TILE } from '../src/shared/constants';
import { Biome, T, generateWorld, officialEdits, trappedAreas, type WorldMap } from '../src/shared/world/mapgen';
import MAP_EDITS from '../src/shared/world/mapedits.json';
import {
  BOAT_ONLY_MAX,
  CAVE_WALL,
  GONE,
  PATCH_W0,
  applyPatch,
  boatOnlyTiles,
  copyGround,
  defaultTable,
  diffCells,
  editableTile,
  findProblems,
  layRamp,
  levelTiles,
  liftTiles,
  mergeCells,
  paintTiles,
  patchFor,
  patchKey,
  patchOf,
  pickEditorBase,
  propFits,
  rampColumn,
  rebasePatch,
  type CellWriter,
  type MapPatch,
} from '../src/shared/world/mapedit';

/** A small island: ocean all round, grass at level `L` inside. */
function islandMap(w = 24, h = 24, L = 1): WorldMap {
  const n = w * h;
  const tiles = new Uint8Array(n).fill(T.DEEP);
  const biome = new Uint8Array(n).fill(Biome.OCEAN);
  const elev = new Uint8Array(n);
  const ramp = new Uint8Array(n);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      tiles[i] = T.GRASS;
      biome[i] = Biome.NORMAL;
      elev[i] = x < 4 || y < 4 || x >= w - 4 || y >= h - 4 ? 0 : L;
    }
  }
  return { seed: 1, w, h, tiles, biome, elev, ramp, nodes: [], fishSpots: [] } as unknown as WorldMap;
}

/** Writes straight into the map. */
const direct = (m: WorldMap): CellWriter => ({
  set(i, t, e, r) {
    m.tiles[i] = t;
    m.elev[i] = e;
    m.ramp[i] = r;
  },
});

const propsOf = (m: WorldMap) => m.nodes.map((n) => `${n.kind}@${n.x},${n.y}${n.rot === undefined ? '' : '/' + n.rot}`).sort();
const spotsOf = (m: WorldMap) => m.fishSpots.map((f) => `${f.table}@${f.x},${f.y}`).sort();

describe('map edits: the patch', () => {
  const base = (): WorldMap => {
    const m = islandMap();
    m.nodes.push({ id: 1, kind: 'oak', x: 200, y: 200 }, { id: 2, kind: 'rock', x: 300, y: 300 }, { id: 3, kind: 'oak', x: 400, y: 400 }, { id: 4, kind: 'oak', x: 400, y: 400 });
    m.fishSpots.push({ id: 1, x: 48, y: 48, table: 'coast' }, { id: 2, x: 80, y: 80, table: 'coast' });
    return m;
  };

  it('lays tile changes, props and spots over a map, numbering things again', () => {
    const m = base();
    const patch: MapPatch = {
      v: 1,
      w: 24,
      cells: [5 * 24 + 5, T.SAND, 0, 0],
      gone: [['oak', 200, 200], ['oak', 999, 999]],
      moved: [['rock', 300, 300, 320, 310, 1.5]],
      added: [['deco_bench', 250, 260, null], ['no_such_thing', 1, 1, null]],
      fishGone: [[48, 48]],
      fishAdded: [['lake', 112, 48]],
    };
    expect(applyPatch(m, patch)).toBe(2);
    expect(m.tiles[5 * 24 + 5]).toBe(T.SAND);
    expect(m.elev[5 * 24 + 5]).toBe(0);
    expect(propsOf(m)).toEqual(['deco_bench@250,260', 'oak@400,400', 'oak@400,400', 'rock@320,310/1.5']);
    expect(m.nodes.map((n) => n.id)).toEqual([1, 2, 3, 4]);
    expect(m.nodes.find((n) => n.kind === 'rock')!.from).toEqual([300, 300]);
    expect(m.nodes.find((n) => n.kind === 'deco_bench')!.added).toBe(true);
    expect(spotsOf(m)).toEqual(['coast@80,80', 'lake@112,48']);
    expect(m.fishSpots.map((f) => f.id)).toEqual([1, 2]);
  });

  it('reads the whole patch back from an edited map', () => {
    // the official edits, then more made in the editor on top
    const first: MapPatch = { v: 1, w: 24, cells: [], gone: [['oak', 200, 200]], moved: [['rock', 300, 300, 320, 310, null]], added: [['deco_lamp', 64, 64, null]], fishAdded: [['lake', 112, 48]] };
    const live = base();
    applyPatch(live, first);
    expect(patchOf(live, [], first)).toEqual(first);
    // in the editor: one of the twin oaks taken away, the moved rock moved again
    // and turned, the hand-placed lamp taken away, a bench added, a spot removed
    const twin = live.nodes.find((n) => n.kind === 'oak')!;
    twin.was = twin.kind;
    twin.kind = GONE;
    const rock = live.nodes.find((n) => n.kind === 'rock')!;
    rock.x = 340;
    rock.rot = 0.5;
    const lamp = live.nodes.find((n) => n.kind === 'deco_lamp')!;
    lamp.was = lamp.kind;
    lamp.kind = GONE;
    live.nodes.push({ id: live.nodes.length + 1, kind: 'deco_bench', x: 100, y: 120, added: true });
    live.fishSpots = live.fishSpots.filter((f) => !(f.x === 48 && f.y === 48));
    const whole = patchOf(live, [], first, [[48, 48]]);
    const fresh = base();
    expect(applyPatch(fresh, whole)).toBe(0);
    expect(propsOf(fresh)).toEqual(propsOf({ ...live, nodes: live.nodes.filter((n) => n.kind !== GONE) } as WorldMap));
    expect(spotsOf(fresh)).toEqual(spotsOf(live));
    // and read back once more, it is the same patch
    expect(patchOf(fresh, [], whole)).toEqual(whole);
  });

  it('merges ground cells, the later winning', () => {
    expect(mergeCells([10, T.SAND, 0, 0, 20, T.ROCK, 1, 0], [20, T.GRASS, 2, 0, 5, T.WATER, 0, 0])).toEqual([5, T.WATER, 0, 0, 10, T.SAND, 0, 0, 20, T.GRASS, 2, 0]);
  });

  it('finds what changed on the ground', () => {
    const m = islandMap();
    const before = copyGround(m);
    m.elev[100] = 3;
    m.tiles[101] = T.SNOW;
    expect(diffCells(before, m)).toEqual([100, m.tiles[100], 3, 0, 101, T.SNOW, m.elev[101], 0]);
  });
});

describe('map edits: shaping the ground', () => {
  it('raises water into a beach and land, and lowers shore ground into water', () => {
    const m = islandMap();
    const out = direct(m);
    const sea = 0;
    liftTiles(m, [sea], true, out);
    expect(m.tiles[sea]).toBe(T.WATER);
    liftTiles(m, [sea], true, out);
    expect([m.tiles[sea], m.elev[sea]]).toEqual([T.SAND, 0]);
    liftTiles(m, [sea], true, out);
    expect([m.tiles[sea], m.elev[sea]]).toEqual([T.SAND, 1]);
    const shore = 2 * 24 + 2;
    liftTiles(m, [shore], false, out);
    expect(m.tiles[shore]).toBe(T.WATER);
    liftTiles(m, [shore], false, out);
    expect(m.tiles[shore]).toBe(T.DEEP);
  });

  it('levels land and paints tiles, water always at the bottom', () => {
    const m = islandMap();
    const out = direct(m);
    const i = 10 * 24 + 10;
    levelTiles(m, [i], 3, out);
    expect(m.elev[i]).toBe(3);
    paintTiles(m, [i], T.WATER, out);
    expect([m.tiles[i], m.elev[i]]).toEqual([T.WATER, 0]);
    paintTiles(m, [i], T.SNOW, out);
    expect([m.tiles[i], m.elev[i]]).toEqual([T.SNOW, 0]);
    paintTiles(m, [i + 1], T.ROCK, out);
    expect([m.tiles[i + 1], m.elev[i + 1]]).toEqual([T.ROCK, 1]);
  });

  it('lays a three-tile ramp out of a pit, from the top or from the foot', () => {
    for (const fromFoot of [false, true]) {
      const m = islandMap(24, 24, 1);
      const out = direct(m);
      // a pit at level 0 in the middle of the plateau
      for (let y = 9; y < 15; y++) for (let x = 9; x < 15; x++) m.elev[y * 24 + x] = 0;
      const pitTile = 12 * 24 + 12;
      const inPit = () => trappedAreas(m).some((a) => a.includes(pitTile));
      expect(inPit()).toBe(true);
      // the edge north of the pit: top at (12, 8), going down south into it
      const ok = fromFoot ? layRamp(m, 12, 9, out) : layRamp(m, 12, 8, out);
      expect(ok).toBe(true);
      const col = rampColumn(m, 8 * 24 + 12);
      expect(col.length).toBe(3);
      expect(col.map((j) => m.elev[j])).toEqual([1, 0, 0]);
      expect(col.map((j) => (m.ramp[j] >> 3) & 3)).toEqual([0, 1, 2]);
      expect(inPit()).toBe(false);
      expect(findProblems(m).ramps).toEqual([]);
    }
  });

  it('in the cave: rock lowered or painted with floor is dug out, floor raised to the walls is rock', () => {
    // a cave: rock walls two levels high round a floor at level 0
    const m = islandMap();
    m.biome.fill(Biome.CAVE);
    m.tiles.fill(T.CLIFF);
    m.elev.fill(CAVE_WALL);
    for (let y = 6; y < 18; y++) for (let x = 6; x < 18; x++) {
      m.tiles[y * 24 + x] = T.CAVE;
      m.elev[y * 24 + x] = 0;
    }
    const out = direct(m);
    const rock = 4 * 24 + 10;
    const floor = 10 * 24 + 10;
    const at = (i: number) => [m.tiles[i], m.elev[i]];
    // the height tool: down through the rock, then into the floor
    liftTiles(m, [rock], true, out);
    expect(at(rock)).toEqual([T.CLIFF, CAVE_WALL]);
    liftTiles(m, [rock], false, out);
    expect(at(rock)).toEqual([T.CAVE, 0]);
    liftTiles(m, [rock], false, out);
    expect(at(rock)).toEqual([T.WATER, 0]);
    // and up: the floor never stands as high as the walls (under the roof)
    for (let L = 1; L < CAVE_WALL; L++) {
      liftTiles(m, [floor], true, out);
      expect(at(floor)).toEqual([T.CAVE, L]);
    }
    liftTiles(m, [floor], true, out);
    expect(at(floor)).toEqual([T.CLIFF, CAVE_WALL]);
    // the same height: the walls' height is rock, lower is floor
    levelTiles(m, [floor], 0, out);
    expect(at(floor)).toEqual([T.CAVE, 0]);
    levelTiles(m, [floor], 3, out);
    expect(at(floor)).toEqual([T.CLIFF, CAVE_WALL]);
    // painting: ground on rock digs it out, rock on floor fills it in
    paintTiles(m, [floor], T.ROAD, out);
    expect(at(floor)).toEqual([T.ROAD, 0]);
    paintTiles(m, [floor], T.CLIFF, out);
    expect(at(floor)).toEqual([T.CLIFF, CAVE_WALL]);
    paintTiles(m, [floor + 1], T.WATER, out);
    expect(at(floor + 1)).toEqual([T.WATER, 0]);
    // nothing in the cave is trapped (its way out is the exit, not the ground)
    expect(findProblems(m).trapped).toEqual([]);
  });

  it('puts props where they can stand', () => {
    const m = islandMap();
    const land = { x: 10 * TILE + 16, y: 10 * TILE + 16 };
    expect(propFits(m, 'oak', land.x, land.y)).toBe(true);
    expect(propFits(m, 'deco_reed', land.x, land.y)).toBe(false);
    expect(propFits(m, 'deco_lily', 16, 16)).toBe(false); // deep sea
    m.tiles[0] = T.WATER;
    expect(propFits(m, 'deco_lily', 16, 16)).toBe(true);
    expect(propFits(m, 'oak', 16, 16)).toBe(false);
  });
});

describe('map edits: what to fix', () => {
  it('reports thin ground, broken ramps and pits with no way out', () => {
    const m = islandMap(30, 30, 0);
    const out = direct(m);
    // a one-tile-wide wall across the island
    for (let y = 6; y < 24; y++) m.elev[y * 30 + 15] = 1;
    // a pit two levels down... no: a pit at the bottom, ringed by level 1
    let p = findProblems(m);
    expect(p.thin).toContain(10 * 30 + 15);
    // widened to three tiles, it's fine
    for (let y = 6; y < 24; y++) for (const x of [14, 16]) m.elev[y * 30 + x] = 1;
    p = findProblems(m);
    expect(p.thin.filter((i) => i % 30 >= 13 && i % 30 <= 17 && i / 30 > 8 && i / 30 < 21)).toEqual([]);
    // a ramp whose foot is then raised is broken
    expect(layRamp(m, 16, 12, out, 1)).toBe(true);
    expect(findProblems(m).ramps).toEqual([]);
    const col = rampColumn(m, 12 * 30 + 16);
    const foot = col[col.length - 1];
    // ground beside the foot still lets people off; walled in on three sides, it's a dead end
    m.elev[foot + 1] = 2;
    expect(findProblems(m).ramps).toEqual([]);
    m.elev[foot - 30] = 2;
    m.elev[foot + 30] = 2;
    expect(findProblems(m).ramps.length).toBeGreaterThan(0);
  });

  it('marks only what lies near the changes', () => {
    const m = islandMap(30, 30, 0);
    for (let y = 6; y < 24; y++) m.elev[y * 30 + 15] = 1;
    const near = new Uint8Array(30 * 30);
    expect(findProblems(m, near).thin).toEqual([]);
    near[10 * 30 + 15] = 1;
    expect(findProblems(m, near).thin).toEqual([10 * 30 + 15]);
  });
});

describe('map edits: the real map', () => {
  it('lays over the generated islands', () => {
    const m = generateWorld(20260214);
    const n = m.nodes.length;
    const tree = m.nodes.find((nd) => nd.kind === 'oak')!;
    const copy = { ...m, tiles: m.tiles.slice(), elev: m.elev.slice(), ramp: m.ramp.slice(), nodes: m.nodes.map((nd) => ({ ...nd })), fishSpots: m.fishSpots.map((f) => ({ ...f })) };
    const missed = applyPatch(copy, { v: 1, cells: [], gone: [['oak', tree.x, tree.y]], added: [['deco_bench', tree.x, tree.y, Math.PI]] });
    expect(missed).toBe(0);
    expect(copy.nodes.length).toBe(n);
    // the hand-placed prop comes after the map code's older props and before
    // the ones it laid later (late: the regions' own, the volcano's), so the
    // older ones keep their numbers
    const firstLate = copy.nodes.findIndex((nd) => nd.late);
    expect(firstLate).toBeGreaterThan(0);
    expect(copy.nodes[firstLate - 1]).toMatchObject({ id: firstLate, kind: 'deco_bench', rot: Math.PI });
    expect(copy.nodes.slice(firstLate).every((nd) => nd.late)).toBe(true);
    expect(copy.nodes.every((nd, i) => nd.id === i + 1)).toBe(true);
  });

  it('edits the island and the cave below it, not the sea between or round the cave', () => {
    const m = generateWorld(20260214);
    const c = m.caves[0];
    // the cave's rock stands as high as the editor makes it
    const rockAt = m.biome.findIndex((b, i) => b === Biome.CAVE && m.tiles[i] === T.CLIFF);
    expect(m.elev[rockAt]).toBe(CAVE_WALL);
    const tx = Math.floor(c.inStand.x / TILE);
    const ty = Math.floor(c.inStand.y / TILE);
    expect(ty).toBeGreaterThan(CAVE_TOP);
    expect(editableTile(m, 500, 500)).toBe(true);
    expect(editableTile(m, 500, SURFACE_H + 5)).toBe(false);
    expect(editableTile(m, tx, ty)).toBe(true);
    // the cave's outer rock stays (beyond it is nothing)
    let x = tx;
    while (m.biome[ty * m.w + x - 1] === Biome.CAVE) x--;
    expect(editableTile(m, x, ty)).toBe(false);
    expect(editableTile(m, x + 1, ty)).toBe(true);
    expect(editableTile(m, x - 5, ty)).toBe(false);
    // props and fishing spots go in the cave too; its water has the cave's fish
    expect(propFits(m, 'deco_crate', c.inStand.x, c.inStand.y)).toBe(true);
    const pool = m.fishSpots.find((f) => f.y > CAVE_TOP * TILE)!;
    expect(defaultTable(m, pool.x, pool.y)).toBe('cave');
  });
});

describe('map edits: small islands only a boat reaches', () => {
  /** open sea with a 3x3 islet at (5..7, 5..7) and a 10x10 island at (15..24, 5..14) */
  const sea = (): WorldMap => {
    const w = 30;
    const h = 20;
    const m = { seed: 1, w, h, tiles: new Uint8Array(w * h).fill(T.WATER), biome: new Uint8Array(w * h), elev: new Uint8Array(w * h), ramp: new Uint8Array(w * h), nodes: [], fishSpots: [] } as unknown as WorldMap;
    for (let y = 5; y <= 7; y++) for (let x = 5; x <= 7; x++) m.tiles[y * w + x] = T.GRASS;
    for (let y = 5; y <= 14; y++) for (let x = 15; x <= 24; x++) m.tiles[y * w + x] = T.SAND;
    return m;
  };

  it('finds the land round each tile named, but not water or big land', () => {
    const m = sea();
    expect(10 * 10).toBeGreaterThan(BOAT_ONLY_MAX);
    const one = boatOnlyTiles(m, [[6, 6]]);
    expect(one.missed).toBe(0);
    expect([...one.tiles].sort((a, b) => a - b)).toEqual([5, 6, 7].flatMap((y) => [5, 6, 7].map((x) => y * 30 + x)));
    // named twice, still one islet; water and the big island are missed
    expect(boatOnlyTiles(m, [[6, 6], [5, 7]]).tiles.size).toBe(9);
    expect(boatOnlyTiles(m, [[1, 1]])).toEqual({ tiles: new Set(), missed: 1 });
    expect(boatOnlyTiles(m, [[20, 10]])).toEqual({ tiles: new Set(), missed: 1 });
  });

  it('a patch marks them on the map, and the editor carries them on', () => {
    const m = sea();
    expect(applyPatch(m, { v: 1, cells: [], boatOnly: [[6, 6], [20, 10]] })).toBe(1);
    expect(m.boatOnly?.size).toBe(9);
    expect(patchOf(m, [], { boatOnly: [[6, 6]] }).boatOnly).toEqual([[6, 6]]);
    expect(patchOf(m, []).boatOnly).toBeUndefined();
  });
});

describe('map edits: the copy kept on a phone', () => {
  // what was sent from a phone: two pallets, one a little off, and a fishing spot
  const sent: MapPatch = { v: 1, cells: [10, T.GRASS, 0, 0, 11, T.GRASS, 0, 0], added: [['deco_pallet', 100, 100, 0], ['deco_pallet', 137.4, 100, 0]], fishAdded: [['lake', 50, 50]] };
  // laid into the official edits, the pallets put straight by hand
  const official: MapPatch = { v: 1, cells: [10, T.GRASS, 0, 0, 11, T.GRASS, 0, 0], added: [['deco_pallet', 100, 100, 0], ['deco_pallet', 137, 100, 0]], fishAdded: [['lake', 50, 50]], boatOnly: [[6, 6]], merged: [patchKey(null), patchKey(sent)] };
  // changed on the phone after sending: a tile painted, a crate put down, the spot taken away
  const later: MapPatch = { v: 1, cells: [10, T.GRASS, 0, 0, 11, T.GRASS, 0, 0, 12, T.SAND, 0, 0], added: [['deco_pallet', 100, 100, 0], ['deco_pallet', 137.4, 100, 0], ['deco_crate', 300, 300, null]] };

  it('a fingerprint tells what a patch changes, not how it is written down', () => {
    const shuffled: MapPatch = { v: 1, cells: [11, T.GRASS, 0, 0, 10, T.GRASS, 0, 0], fishAdded: [['lake', 50, 50]], added: [['deco_pallet', 137.4, 100, 0], ['deco_pallet', 100, 100, 0]], merged: ['x'], boatOnly: [[1, 1]] };
    expect(patchKey(shuffled)).toBe(patchKey(sent));
    expect(patchKey(official)).not.toBe(patchKey(sent));
    expect(patchKey(null)).toBe(patchKey({ v: 1, cells: [] }));
  });

  it('opens the official edits when the copy is in them already, the copy while it is still waiting', () => {
    expect(pickEditorBase(official, null)).toEqual({ base: official, draftBase: official, from: 'official' });
    // sent and laid in (an older copy that doesn't know what it was made on, too)
    expect(pickEditorBase(official, { patch: sent, base: sent }).from).toBe('official');
    expect(pickEditorBase(official, { patch: { ...sent } }).base).toBe(official);
    // made on the official edits as they are now: the copy as it is (with the
    // boat-only islands the official edits name, which the editor doesn't change)
    const asIs = { ...later, boatOnly: [[6, 6]] };
    expect(pickEditorBase(official, { patch: later, base: official })).toEqual({ base: asIs, draftBase: official, from: 'draft' });
    // sent and not laid in yet, or not to be told: the copy as it is
    expect(pickEditorBase(official, { patch: later, base: later })).toEqual({ base: asIs, draftBase: later, from: 'draft' });
    expect(pickEditorBase(official, { patch: later })).toEqual({ base: asIs, draftBase: undefined, from: 'draft' });
    // an island the official edits no longer name doesn't come back from a copy
    expect(pickEditorBase({ ...official, boatOnly: undefined }, { patch: { ...later, boatOnly: [[6, 6]] }, base: later }).base?.boatOnly).toBeUndefined();
    expect(rebasePatch({ ...official, boatOnly: [[9, 9]] }, sent, { ...later, boatOnly: [[6, 6]] }).boatOnly).toEqual([[9, 9]]);
    // no official edits at all, and a copy made on none
    expect(pickEditorBase(undefined, { patch: later, base: null })).toEqual({ base: later, draftBase: null, from: 'draft' });
    expect(pickEditorBase(undefined, null)).toEqual({ base: null, draftBase: null, from: 'official' });
  });

  it('lays what was changed on the copy after sending on the newer official edits', () => {
    const pick = pickEditorBase(official, { patch: later, base: sent });
    expect(pick.from).toBe('rebased');
    expect(pick.draftBase).toBe(official);
    const p = pick.base!;
    expect(p.cells).toEqual([10, T.GRASS, 0, 0, 11, T.GRASS, 0, 0, 12, T.SAND, 0, 0]);
    // the pallets as the official edits have them (the one off is not brought back), and the crate
    expect(p.added).toEqual([['deco_pallet', 100, 100, 0], ['deco_pallet', 137, 100, 0], ['deco_crate', 300, 300, null]]);
    // the spot taken away on the phone is gone; the boat-only islet stays named
    expect(p.fishAdded).toBeUndefined();
    expect(p.boatOnly).toEqual([[6, 6]]);
    // nothing changed after sending: just the official edits' content
    expect(patchKey(rebasePatch(official, sent, sent))).toBe(patchKey(official));
  });

  it('a generated prop moved again after sending ends up where it was put last', () => {
    const from: MapPatch = { v: 1, cells: [], moved: [['oak', 1, 1, 5, 5, null]], gone: [['rock', 3, 3]] };
    const onto: MapPatch = { v: 1, cells: [], moved: [['oak', 1, 1, 6, 6, null]], gone: [['rock', 3, 3]] };
    const to: MapPatch = { v: 1, cells: [], moved: [['oak', 1, 1, 9, 9, 0.5]], gone: [['rock', 3, 3], ['oak', 7, 7]] };
    const p = rebasePatch(onto, from, to);
    expect(p.moved).toEqual([['oak', 1, 1, 9, 9, 0.5]]);
    expect(p.gone).toEqual([['rock', 3, 3], ['oak', 7, 7]]);
  });
});

describe('map edits: the map grown east', () => {
  it('a patch made on the narrower map changes the same tiles, with the same fingerprint', () => {
    expect(MAP_W).toBeGreaterThan(PATCH_W0);
    // made when the map was PATCH_W0 tiles wide (it says no width): tile (7, 3)
    const old: MapPatch = { v: 1, cells: [3 * PATCH_W0 + 7, T.SAND, 1, 0], added: [['deco_crate', 100, 100, null]] };
    const now = patchFor(old, MAP_W);
    expect(now.w).toBe(MAP_W);
    expect(now.cells).toEqual([3 * MAP_W + 7, T.SAND, 1, 0]);
    expect(now.added).toEqual(old.added);
    expect(patchFor(now, MAP_W)).toBe(now);
    expect(patchKey(now)).toBe(patchKey(old));
    // laid on a map that wide, it changes tile (7, 3)
    const m = islandMap(MAP_W, 8);
    expect(applyPatch(m, old)).toBe(0);
    expect([m.tiles[3 * MAP_W + 7], m.elev[3 * MAP_W + 7]]).toEqual([T.SAND, 1]);
    // edits past the old width tell apart from the tiles their numbers named before
    const east: MapPatch = { v: 1, w: MAP_W, cells: [3 * MAP_W + PATCH_W0 + 5, T.SAND, 0, 0] };
    const sameNumber: MapPatch = { v: 1, cells: [3 * MAP_W + PATCH_W0 + 5, T.SAND, 0, 0] };
    expect(patchKey(east)).not.toBe(patchKey(sameNumber));
  });

  it('the official edits land where they were made, and a copy of them on a phone still opens them', () => {
    const raw = (MAP_EDITS as unknown as Record<string, MapPatch>)['20260214'];
    expect(raw.w ?? PATCH_W0).toBe(PATCH_W0);
    const off = officialEdits(20260214)!;
    expect(off.w).toBe(MAP_W);
    const m = generateWorld(20260214);
    for (let k = 0; k < raw.cells.length; k += 4) {
      const x = raw.cells[k] % PATCH_W0;
      const y = Math.floor(raw.cells[k] / PATCH_W0);
      expect(off.cells[k]).toBe(y * MAP_W + x);
      expect([m.tiles[y * m.w + x], m.elev[y * m.w + x], m.ramp[y * m.w + x]]).toEqual(raw.cells.slice(k + 1, k + 4));
    }
    // a copy kept from before the map grew, the same as the official edits
    expect(pickEditorBase(off, { patch: raw, base: raw }).from).toBe('official');
    expect(pickEditorBase(off, { patch: patchFor(raw, MAP_W), base: null }).from).toBe('official');
  });
});

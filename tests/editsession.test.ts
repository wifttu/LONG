import { describe, expect, it } from 'vitest';
import { EditSession, type EditView } from '../src/client/editor/session';
import { TILE } from '../src/shared/constants';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { createWorld } from '../src/shared/sim';
import { GONE, applyPatch, patchSize, propFits } from '../src/shared/world/mapedit';
import { T, buildWorld, isWaterTile, officialEdits, type WorldMap } from '../src/shared/world/mapgen';

const view: EditView = { editRefresh() {}, editProps() {}, editFishSpots() {} };

/** A flat patch of plain grass (all one level, no ramps, no props) at least `n` tiles wide. */
function flatSpot(m: WorldMap, n: number): { x: number; y: number } {
  const taken = new Set(m.nodes.map((nd) => Math.floor(nd.y / TILE) * m.w + Math.floor(nd.x / TILE)));
  for (let y = 300; y < 700; y += 3) {
    for (let x = 300; x < 700; x += 3) {
      const e = m.elev[y * m.w + x];
      let ok = true;
      for (let yy = y - n; yy <= y + n && ok; yy++) {
        for (let xx = x - n; xx <= x + n && ok; xx++) {
          const i = yy * m.w + xx;
          if (m.tiles[i] !== T.GRASS || m.elev[i] !== e || m.ramp[i] || taken.has(i)) ok = false;
        }
      }
      if (ok) return { x, y };
    }
  }
  throw new Error('no flat grass');
}

const live = (m: WorldMap) => m.nodes.filter((n) => n.kind !== GONE).map((n) => `${n.kind}@${n.x},${n.y}${n.rot === undefined ? '' : '/' + n.rot}`).sort();
const spots = (m: WorldMap) => m.fishSpots.map((f) => `${f.table}@${f.x},${f.y}`).sort();

describe('the map editor session', () => {
  const w = createWorld({ ...DEFAULT_CONFIG, Bots: 0 }, undefined, { bots: 0 });
  const m = w.map;
  // the map opens with the official hand edits already on it, as in the game; every
  // patch the session makes holds those too, so 'nothing new' means just them
  const base = officialEdits(m.seed) ?? null;
  const s = new EditSession(m, w, base, view);
  const baseSize = patchSize(s.patch());
  const baseCells = (base?.cells.length ?? 0) / 4;
  const baseAdded = base?.added ?? [];
  const baseGone = base?.gone ?? [];
  const baseFishAdded = base?.fishAdded ?? [];
  const baseFishGone = base?.fishGone ?? [];
  const at = flatSpot(m, 4);
  const centre = at.y * m.w + at.x;
  const e0 = m.elev[centre];

  it('raises ground once a stroke, and undoes and redoes it', () => {
    s.begin();
    s.lift(s.brush(at.x, at.y, 3), true);
    s.lift(s.brush(at.x, at.y, 3), true);
    s.end();
    expect(m.elev[centre]).toBe(e0 + 1);
    const p = s.patch();
    expect(p.cells.length / 4).toBe(9 + baseCells);
    expect(s.undo()).toBe(true);
    expect(m.elev[centre]).toBe(e0);
    expect(patchSize(s.patch())).toBe(baseSize);
    expect(s.redo()).toBe(true);
    expect(s.patch()).toEqual(p);
    s.undo();
  });

  it('places, moves, turns and takes away props; the patch rebuilds them on a fresh map', () => {
    const px = at.x * TILE + 16;
    const py = at.y * TILE + 16;
    s.begin();
    const id = s.addProp('deco_bench', px, py);
    s.end();
    expect(id).toBe(m.nodes.length);
    s.begin();
    expect(s.moveProp(id, px + 40, py)).toBe(true);
    s.turnProp(id, 1);
    s.end();
    // a generated tree taken away, a generated rock moved where it can stand
    const tree = m.nodes.find((n) => n.kind === 'oak')!;
    const rock = m.nodes.find((n) => n.kind === 'rock' && propFits(m, 'rock', n.x + 6, n.y))!;
    const [rx, ry] = [rock.x, rock.y];
    s.begin();
    s.removeProp(tree.id);
    expect(s.moveProp(rock.id, rx + 6, ry)).toBe(true);
    s.end();
    const p = s.patch();
    expect(p.added).toEqual([...baseAdded, ['deco_bench', px + 40, py, 1]]);
    expect(p.gone).toEqual([...baseGone, ['oak', tree.x, tree.y]]);
    // (placed and moved props sit on whole pixels)
    expect(p.moved).toEqual([['rock', rx, ry, Math.round(rx + 6), Math.round(ry), null]]);
    const fresh = buildWorld(m.seed);
    expect(applyPatch(fresh, p)).toBe(0);
    expect(live(fresh)).toEqual(live(m));
    // all undone, nothing is left to send
    while (s.undo());
    expect(patchSize(s.patch())).toBe(baseSize);
    expect(m.nodes[tree.id - 1].kind).toBe('oak');
    expect([rock.x, rock.y, rock.from]).toEqual([rx, ry, undefined]);
    expect(m.nodes[id - 1].kind).toBe(GONE);
  });

  it('water painted over a tree takes the tree with it, and undo brings both back', () => {
    const tree = m.nodes.find((n) => n.kind === 'pine' && propFits(m, 'pine', n.x, n.y))!;
    const i = Math.floor(tree.y / TILE) * m.w + Math.floor(tree.x / TILE);
    const was = m.tiles[i];
    s.begin();
    s.paint([i], T.WATER);
    s.end();
    expect(isWaterTile(m.tiles[i])).toBe(true);
    expect(tree.kind).toBe(GONE);
    s.undo();
    expect(m.tiles[i]).toBe(was);
    expect(tree.kind).toBe('pine');
    expect(patchSize(s.patch())).toBe(baseSize);
  });

  it('adds and takes away fishing spots', () => {
    const gen = m.fishSpots.find((f) => !f.added)!;
    s.begin();
    const spot = s.addSpot(gen.x + 64, gen.y, 'lake');
    s.removeSpot(gen);
    s.end();
    const p = s.patch();
    if (spot) expect(p.fishAdded).toEqual([...baseFishAdded, ['lake', spot.x, spot.y]]);
    expect(p.fishGone).toEqual([...baseFishGone, [gen.x, gen.y]]);
    const fresh = buildWorld(m.seed);
    expect(applyPatch(fresh, p)).toBe(0);
    expect(spots(fresh)).toEqual(spots(m));
    s.undo();
    expect(m.fishSpots.includes(gen)).toBe(true);
    expect(patchSize(s.patch())).toBe(baseSize);
  });

  it('finds what a one-tile wall leaves wrong', () => {
    s.begin();
    for (let k = -3; k <= 3; k++) s.lift([(at.y + k) * m.w + at.x], true);
    s.end();
    const p = s.problems();
    expect(p.thin.length).toBeGreaterThan(0);
    s.undo();
    expect(s.problems().thin).toEqual([]);
  });
});

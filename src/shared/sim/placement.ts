// Where things may be placed. Shared by the simulation (which enforces it)
// and the client (which tints the placement preview red with the reason).

import { CLAIM_RADIUS, TILE } from '../constants';
import { MAX_STEP, groundAt } from '../world/height';
import { Biome, NODE_KINDS, T, isSolidTile, isWaterTile, nodeGap, type WorldMap } from '../world/mapgen';
import { BOAT_HULL, hullGap, hullNodes } from './hull';
import type { Struct } from './types';
import { ROOM_WALL, STACKABLE, onStruct, roomHome, roomRect, stairsRect, structShape } from './world';

export const ANYWHERE = new Set(['tent', 'fence', 'fence_mint', 'fence_blush', 'gate', 'stone_wall', 'planter', 'slab_planter', 'matches', 'bonfire', 'lock_door', 'shooting_plate', 'scarecrow', 'sign', 'boat']);
export const OUTSIDE_ONLY = new Set(['matches', 'bonfire', 'garden_firepit', 'obsidian_brazier', 'tent', 'greenhouse', 'sauna', 'vending', 'shop_counter', 'boat']);
export const INSIDE_HOUSE = new Set(['fireplace']);
export const NEAR_TENT = new Set(['workbench', 'adv_workbench']);
/** no tents this close (px) to a loot crate */
export const CRATE_KEEPOUT = 14 * TILE;
/** big buildings a house may only have one of */
export const ONE_PER_HOUSE: Record<string, string> = { greenhouse: '온실', sauna: '사우나', shop_counter: '상점 카운터' };
const FLOOR = new Set(['rug_grey', 'rug_blue', 'garden_tile', 'garden_tile2', 'crop']);

export interface PlaceCtx {
  map: WorldMap;
  /** (a list: the rules walk it several times) */
  structs: Struct[];
  pid: string;
  team: string;
  inside: number;
  px: number;
  py: number;
  townAt(x: number, y: number): boolean;
  nodeAlive(id: number): boolean;
  getStruct(id: number): Struct | undefined;
}

/** Axis-aligned footprint of a placed thing (px). Floor things (rugs, tiles) may lie under others. */
export function footprint(s: { kind: string; x: number; y: number; rot?: number; house?: Struct['house'] }): { x0: number; y0: number; x1: number; y1: number; floor: boolean } {
  const sh = structShape(s as Struct);
  let hw = 12;
  let hh = 12;
  if (sh?.type === 'circle') hw = hh = sh.r;
  else if (sh) {
    hw = sh.w / 2;
    hh = sh.h / 2;
  } else if (s.kind === 'garden_tile2') hw = hh = 32;
  else if (s.kind.startsWith('rug')) {
    // an unrolled rug: 2 x 1.5 tiles, turned with the quarter turn
    hw = (s.rot ?? 0) % 2 ? 24 : 34;
    hh = (s.rot ?? 0) % 2 ? 34 : 24;
  } else if (s.kind === 'garden_tile') hw = hh = 16;
  else if (s.kind === 'sofa' || s.kind === 'bench' || s.kind === 'table') hw = hh = 16;
  else if (s.kind === 'boat') hw = hh = 18;
  return { x0: s.x - hw, y0: s.y - hh, x1: s.x + hw, y1: s.y + hh, floor: FLOOR.has(s.kind) };
}

function overlaps(a: ReturnType<typeof footprint>, b: ReturnType<typeof footprint>): boolean {
  const e = 1.5;
  return a.x0 < b.x1 - e && a.x1 > b.x0 + e && a.y0 < b.y1 - e && a.y1 > b.y0 + e;
}

/** Thin wall pieces that sit on the grid lines. */
export const WALLS = new Set(['fence', 'fence_mint', 'fence_blush', 'stone_wall', 'gate', 'lock_door', 'shooting_plate']);

/**
 * Two wall pieces at right angles may share their joint: an L corner or a T.
 * (Their thin footprints overlap a little there; a full cross still counts as overlapping.)
 */
function wallJoint(kind: string, rot: number, a: ReturnType<typeof footprint>, o: Struct, b: ReturnType<typeof footprint>): boolean {
  if (!WALLS.has(kind) || !WALLS.has(o.kind) || rot % 2 === (o.rot ?? 0) % 2) return false;
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return Math.min(ox, oy) <= 6.5;
}

function claimOf(c: PlaceCtx, x: number, y: number, own: boolean): Struct | null {
  for (const s of c.structs) {
    if (!s.house || s.room) continue;
    if (Math.hypot(s.x - x, s.y - y) > CLAIM_RADIUS) continue;
    const mine = s.owner === c.pid || (!!s.team && s.team === c.team && (own ? s.house.shareTeam : true));
    if (own ? mine : !mine) return s;
  }
  return null;
}

/**
 * Placing onto something already there: the thing to stack it on (it then sits
 * centred on top of it), a reason it can't be stacked, or null when (x,y) is
 * on nothing. Only a few low pieces of furniture stack, two high at most.
 */
export function stackOnto(c: PlaceCtx, kind: string, x: number, y: number): Struct | string | null {
  let under: Struct | null = null;
  for (const o of c.structs) {
    if ((o.room ?? 0) !== c.inside || o.house || FLOOR.has(o.kind)) continue;
    if (Math.abs(o.x - x) > 80 || Math.abs(o.y - y) > 80 || !onStruct(o, x, y)) continue;
    if (!under || (o.lift ?? 0) > (under.lift ?? 0)) under = o;
  }
  if (!under) return null;
  if (!STACKABLE.has(kind)) return '이 물건은 쌓을 수 없습니다.';
  if (!STACKABLE.has(under.kind)) return '그 위에는 물건을 쌓을 수 없습니다.';
  if (under.lift) return '2단까지만 쌓을 수 있습니다.';
  for (const o of c.structs) if (o.stackOn === under.id) return '이미 위에 물건이 있습니다.';
  return under;
}

/** Earth a seed can go into. */
const SOIL = new Set<number>([T.GRASS, T.FOREST, T.AUTUMN, T.SAND, T.SWAMP, T.SNOW]);
/** Plants in the ground stand at least so far apart (px); set one after another they line up this far apart. */
const SOW_GAP = 22;
const SOW_ROW = 28;
/** How far from where one stands a seed can be put (px). */
const SOW_REACH = 66;

/** Why a seed can't go into the ground here, or null when it can. */
export function sowProblem(c: PlaceCtx, x: number, y: number): string | null {
  if (Math.hypot(x - c.px, y - c.py) > SOW_REACH) return '너무 멉니다.';
  const i = Math.floor(y / TILE) * c.map.w + Math.floor(x / TILE);
  if (!SOIL.has(c.map.tiles[i])) return '흙이 있는 곳에 심으세요.';
  if (c.map.biome[i] === Biome.COLD) return '추운 곳에서는 화분이나 온실이 필요합니다.';
  if (c.townAt(x, y)) return '마을 안에는 심을 수 없습니다.';
  if (claimOf(c, x, y, false)) return '다른 사람의 구역입니다.';
  if (Math.abs(groundAt(c.map, x, y) - groundAt(c.map, c.px, c.py)) > 0.8) return '높이가 달라 심을 수 없습니다.';
  for (const o of c.structs) {
    if (o.room || Math.abs(o.x - x) > 200 || Math.abs(o.y - y) > 200) continue;
    if (o.kind === 'crop') {
      if (Math.hypot(o.x - x, o.y - y) < SOW_GAP) return '너무 붙어 있습니다.';
      continue;
    }
    const f = footprint(o);
    if (x > f.x0 - 9 && x < f.x1 + 9 && y > f.y0 - 9 && y < f.y1 + 9) return '다른 물건과 겹칩니다.';
  }
  for (const n of c.map.nodes) {
    if (Math.abs(n.x - x) > 110 || Math.abs(n.y - y) > 110 || !c.nodeAlive(n.id) || !NODE_KINDS[n.kind].radius) continue;
    if (nodeGap(n, x, y) < 6) return '나무나 바위와 겹칩니다.';
  }
  return null;
}

/**
 * Where the next seed goes: right ahead of whoever sows (looking along `dir`),
 * or, beside plants already there, into the nearest free place of their rows.
 * So one seed after another fills a tidy patch without a step in between.
 * `sent` are places just sown that the world has not answered yet.
 */
export function sowSpot(c: PlaceCtx, dir: { x: number; y: number }, sent: { x: number; y: number }[] = []): { x: number; y: number; problem: string | null } {
  // only what is near: many places are looked at
  const near = (o: { x: number; y: number }, d: number) => Math.abs(o.x - c.px) < d && Math.abs(o.y - c.py) < d;
  c = { ...c, structs: c.structs.filter((s) => near(s, 700)), map: { ...c.map, nodes: c.map.nodes.filter((n) => near(n, 180)) } };
  const x = c.px + dir.x * 24;
  const y = c.py + dir.y * 24;
  const plants = [...c.structs.filter((s) => s.kind === 'crop' && !s.room), ...sent].filter((s) => Math.hypot(s.x - x, s.y - y) < SOW_REACH + SOW_ROW);
  const problemAt = (px: number, py: number) => (sent.some((q) => Math.hypot(q.x - px, q.y - py) < SOW_GAP) ? '너무 붙어 있습니다.' : sowProblem(c, px, py));
  const ahead = { x: Math.round(x), y: Math.round(y) };
  const first = { ...ahead, problem: problemAt(ahead.x, ahead.y) };
  if (!plants.length) return first;
  // the rows of the plant nearest to it: how far each of their places is from right ahead (going along a row rather than away, never underfoot if it can be helped)
  const by = plants.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b));
  const spots: { x: number; y: number; far: number }[] = [];
  const i0 = Math.round((x - by.x) / SOW_ROW), j0 = Math.round((y - by.y) / SOW_ROW);
  for (let i = i0 - 3; i <= i0 + 3; i++) {
    for (let j = j0 - 3; j <= j0 + 3; j++) {
      const sx = by.x + i * SOW_ROW, sy = by.y + j * SOW_ROW;
      const on = Math.hypot(sx - c.px, sy - c.py);
      if (on > SOW_REACH) continue;
      const fx = sx - x, fy = sy - y;
      const along = Math.abs(fx * dir.x + fy * dir.y);
      spots.push({ x: sx, y: sy, far: Math.hypot(fx, fy) + along * 0.25 + (on < 14 ? 40 : 0) });
    }
  }
  spots.sort((a, b) => a.far - b.far);
  for (const s of spots) if (!problemAt(s.x, s.y)) return { x: s.x, y: s.y, problem: null };
  return plants.some((q) => Math.hypot(q.x - ahead.x, q.y - ahead.y) < SOW_GAP) ? { ...ahead, problem: '이 둘레는 다 찼어요. 몇 걸음 옮겨 서세요.' } : first;
}

/** Why this thing can't go here, or null when it can. */
export function placeProblem(c: PlaceCtx, kind: string, x: number, y: number, rot: number): string | null {
  // stacking: onto the middle of the piece below
  const base = stackOnto(c, kind, x, y);
  if (typeof base === 'string') return base;
  if (base) {
    x = base.x;
    y = base.y;
  }
  if (Math.hypot(x - c.px, y - c.py) > 140) return '너무 멉니다.';
  const probe = { kind, x, y, rot } as Struct;
  if (kind === 'tent') probe.house = { stage: 'tent' } as Struct['house'];
  const fp = footprint(probe);
  const room = c.inside;
  if (room) {
    const h = c.getStruct(roomHome(room));
    if (!h?.house) return '여기에는 설치할 수 없습니다.';
    if (OUTSIDE_ONLY.has(kind)) return '바깥에만 설치할 수 있습니다.';
    if (INSIDE_HOUSE.has(kind) && h.house.stage !== 'house') return '집으로 업그레이드한 뒤에 설치할 수 있습니다.';
    const R = roomRect(h);
    // right up against the walls is fine
    const e = 0.5;
    if (fp.x0 < R.x + ROOM_WALL - e || fp.x1 > R.x + R.w - ROOM_WALL + e || fp.y0 < R.y + ROOM_WALL - e || fp.y1 > R.y + R.h - ROOM_WALL + e) return '방 안에 놓으세요.';
    if (room > 0 && Math.hypot(x - R.doorX, y - R.doorY) < 40) return '문 앞은 비워 두세요.';
    // the stairs, and the way onto them: their foot downstairs, beside the landing upstairs
    const st = stairsRect(h);
    const hit = (x0: number, y0: number, x1: number, y1: number) => fp.x0 < x1 && fp.x1 > x0 && fp.y0 < y1 && fp.y1 > y0;
    if (st && hit(st.x0, st.y0, st.x1, st.y1)) return room > 0 ? '계단과 그 앞은 비워 두세요.' : '계단 자리에는 놓을 수 없습니다.';
    if (st && !fp.floor && (room > 0 ? hit(st.x0, st.y1, st.x1, st.y1 + 30) : hit(st.x1, st.y0, st.x1 + 34, st.land))) return '계단과 그 앞은 비워 두세요.';
  } else {
    const t = c.map.tiles[Math.floor(y / TILE) * c.map.w + Math.floor(x / TILE)];
    if (kind === 'boat') {
      if (!isWaterTile(t)) return '보트는 물 위에만 놓을 수 있습니다.';
      if (hullGap(c.map, hullNodes(c.map, c.nodeAlive, x, y), x, y).gap < BOAT_HULL - 1) return '보트가 땅이나 부두에 닿습니다.';
    } else {
      if (NEAR_TENT.has(kind) || INSIDE_HOUSE.has(kind)) return '텐트나 집 안에 들어가서 설치하세요.';
      if (c.townAt(x, y)) return '마을 안에는 설치할 수 없습니다.';
      if (Math.abs(groundAt(c.map, x, y) - groundAt(c.map, c.px, c.py)) > 0.8) return '높이가 달라 설치할 수 없습니다.';
      if (isWaterTile(t) || isSolidTile(t)) return '여기에는 설치할 수 없습니다.';
      if (kind === 'tent') {
        if ([T.ROAD, T.FLOOR, T.CONCRETE, T.PLANK, T.CAVE, T.ARENA].includes(t)) return '여기에는 텐트를 칠 수 없습니다.';
        for (const o of c.structs) if (o.house && Math.hypot(o.x - x, o.y - y) < CLAIM_RADIUS * 2) return '다른 집과 너무 가깝습니다.';
        for (const tw of c.map.towns) if (Math.hypot(tw.x - x, tw.y - y) < tw.r + CLAIM_RADIUS) return '마을과 너무 가깝습니다.';
        // loot spots (warehouses, bunkers, bases, the arena...) stay open to all
        for (const cr of c.map.crates) if (Math.hypot(cr.x - x, cr.y - y) < CRATE_KEEPOUT) return '보급 상자 근처에는 텐트를 칠 수 없습니다.';
      }
      const foreign = claimOf(c, x, y, false);
      if (foreign && kind !== 'matches') return `${foreign.ownerName}의 구역입니다.`;
      const home = claimOf(c, x, y, true);
      if (!ANYWHERE.has(kind) && !home) return '내 텐트·집 구역 안에만 설치할 수 있습니다.';
      if (kind === 'shop_counter' && !home?.house?.shop) return '집에 상점 업그레이드를 해야 놓을 수 있습니다.';
      if (ONE_PER_HOUSE[kind] && home) {
        for (const o of c.structs) {
          if (o.kind === kind && !o.room && Math.hypot(o.x - home.x, o.y - home.y) <= CLAIM_RADIUS + 60) return `${ONE_PER_HOUSE[kind]}은(는) 집마다 하나만 설치할 수 있습니다.`;
        }
      }
      // trees, rocks and other solid things in the way
      for (const n of c.map.nodes) {
        const k = NODE_KINDS[n.kind];
        // (a hut or a rack reaches further from its middle)
        const lim = 60 + (k?.box ? Math.max(k.box[0], k.box[1]) : 0);
        if (Math.abs(n.x - x) > lim || Math.abs(n.y - y) > lim) continue;
        if (!k.radius || (k.height ?? 3) <= MAX_STEP || !c.nodeAlive(n.id)) continue;
        const cx = Math.max(fp.x0, Math.min(n.x, fp.x1));
        const cy = Math.max(fp.y0, Math.min(n.y, fp.y1));
        if (nodeGap(n, cx, cy) < 0) return '나무나 바위와 겹칩니다.';
      }
    }
  }
  // never on top of the one placing it (solid things would trap them). In a
  // room it may go right against a wall: the one placing it steps back instead
  if (!room && !fp.floor && structShape(probe) && kind !== 'boat' && kind !== 'tent') {
    const cx = Math.max(fp.x0, Math.min(c.px, fp.x1));
    const cy = Math.max(fp.y0, Math.min(c.py, fp.y1));
    if (Math.hypot(c.px - cx, c.py - cy) < 10) return '캐릭터와 겹칩니다.';
  }
  // other placed things (in the same room, or outside)
  for (const o of c.structs) {
    if ((o.room ?? 0) !== room || o.kind === 'crop' && kind !== 'crop') continue;
    if (base && o.id === base.id) continue; // what it is stacked on
    if (Math.abs(o.x - x) > 200 || Math.abs(o.y - y) > 200) continue;
    const ofp = footprint(o);
    if (fp.floor !== ofp.floor) continue; // a rug may lie under a sofa
    if (overlaps(fp, ofp) && !wallJoint(kind, rot, fp, o, ofp)) return '다른 물건과 겹칩니다.';
  }
  return null;
}

/**
 * Why a one-floor house can't take its second floor, or null when it can: the
 * second floor widens the house's front by half a tile on each side, and those
 * two strips must be clear (no water or cliff, no big step in the ground, no
 * tree or rock, nothing placed). Players and animals standing there are the
 * simulation's to check, when the floor goes up.
 */
export function growProblem(map: WorldMap, structs: Iterable<Struct>, nodeAlive: (id: number) => boolean, h: Struct): string | null {
  if (h.house?.stage !== 'house' || h.house.floors === 2) return null;
  const list = [...structs]; // walked once per strip: a list, not a one-shot iterator
  const now = footprint(h);
  const big = footprint({ ...h, house: { ...h.house, floors: 2 } });
  const strips = big.x1 - big.x0 > now.x1 - now.x0
    ? [{ x0: big.x0, y0: big.y0, x1: now.x0, y1: big.y1 }, { x0: now.x1, y0: big.y0, x1: big.x1, y1: big.y1 }]
    : [{ x0: big.x0, y0: big.y0, x1: big.x1, y1: now.y0 }, { x0: big.x0, y0: now.y1, x1: big.x1, y1: big.y1 }];
  const base = groundAt(map, h.x, h.y);
  for (const r of strips) {
    for (let ty = Math.floor(r.y0 / TILE); ty <= Math.floor((r.y1 - 0.01) / TILE); ty++) {
      for (let tx = Math.floor(r.x0 / TILE); tx <= Math.floor((r.x1 - 0.01) / TILE); tx++) {
        const t = map.tiles[ty * map.w + tx];
        if (isWaterTile(t) || isSolidTile(t)) return '집 옆이 물이나 절벽이라 2층을 올릴 수 없습니다.';
      }
    }
    for (const [x, y] of [[r.x0, r.y0], [r.x1, r.y0], [r.x0, r.y1], [r.x1, r.y1], [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2]]) {
      if (Math.abs(groundAt(map, x, y) - base) > 0.8) return '집 옆 땅 높이가 달라 2층을 올릴 수 없습니다.';
    }
    for (const n of map.nodes) {
      const k = NODE_KINDS[n.kind];
      const lim = 60 + (k?.box ? Math.max(k.box[0], k.box[1]) : 0);
      if (n.x < r.x0 - lim || n.x > r.x1 + lim || n.y < r.y0 - lim || n.y > r.y1 + lim) continue;
      if (!k.radius || (k.height ?? 3) <= MAX_STEP || !nodeAlive(n.id)) continue;
      if (nodeGap(n, Math.max(r.x0, Math.min(n.x, r.x1)), Math.max(r.y0, Math.min(n.y, r.y1))) < 0) return '집 옆의 나무나 바위를 치워야 2층을 올릴 수 있습니다.';
    }
    const fp = { ...r, floor: false };
    for (const o of list) {
      if (o.id === h.id || o.room || o.kind === 'crop' || Math.abs(o.x - h.x) > 200 || Math.abs(o.y - h.y) > 200) continue;
      const ofp = footprint(o);
      if (!ofp.floor && overlaps(fp, ofp)) return '집 옆에 놓인 물건을 치워야 2층을 올릴 수 있습니다.';
    }
  }
  return null;
}

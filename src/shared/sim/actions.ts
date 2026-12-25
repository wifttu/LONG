// Player actions: everything a client can ask the world to do besides moving
// and shooting. All rules are enforced here so cheating clients cannot skip them.

import { CAMPFIRE_LIFETIME, CAVE_TOP, CLAIM_RADIUS, FISH_SPOT_MAX, FISH_SPOT_REGEN, INTERACT_RANGE, START_MK, TILE, BASE_SLOTS, MAX_ENERGY } from '../constants';
import { ANIMALS, CREATURES } from '../data/creatures';
import { EMOTES, EMOTE_BY_ID, EMOTE_LOOP_MAX } from '../data/emotes';
import { BAITS, BAIT_MINUTES, BAIT_PULL, FISH, ITEMS, PAINTABLE, compendiumItems, type CompendiumCat, type EquipSlot, type Rarity } from '../data/items';
import { ACHIEVEMENTS, FAME_COST, FAME_MAX, QUESTS, type Objective } from '../data/progress';
import { RECIPES, matchCooking, partsOf, recipe as getRecipe, storeWorth, type Recipe } from '../data/recipes';
import { LRI_HOUSE_SLOT_PRICES, LRI_VAULT_PRICE, SHOPS, sellTotal, type ShopDef } from '../data/shops';
import { Biome, FISH_TABLES, NODE_KINDS, T, TABLE_LUCK, fruitPicks, isWaterTile } from '../world/mapgen';
import { SUMMON_MAX, summonAnimals, summonedAnimals } from './ai';
import { STRUCT_HP, throwAimed, updatePower } from './combat';
import { greenhouseGrow, growTimeFor } from './farm';
import { POWER_USE, choosePower, inYard, type PowerKind } from './power';
import { benchHeight, emptyPlots, plotSpot } from './walkin';
import { addItem, count, emptySlots, hasAll, moveSlot, removeItem, room, splitSlot } from './inventory';
import { FIGHT, FISH_FIGHT, fishBites, fishSky } from './fishing';
import { beats, fmtSize, rollFishSize, type FishSize } from './fishsize';
import { friendOp, teamChat, teamOp, tradeOp } from './social';
import { CONTEST_POINTS, contestClaimable, contestNote, contestSubmit, contestView } from './contest';
import { boardCancel, boardCollect, boardFill, boardPost, boardView, itemLabel } from './board';
import { auctionBid, auctionCancel, auctionCollect, auctionPost, auctionView, stash, type AuctionResult } from './auction';
import { petOp, petView } from './pets';
import { PET_SHOP, josa } from '../data/pets';
import type { ActionMsg, ClientMsg, Equip, HouseData, Plot, Slot, Struct } from './types';
import { COOK_STATIONS, HEAT_SOURCES, doorDir, doorOutside, hasRoom, roomHome, roomRect, structShape, type Player, type World, structTop } from './world';
import { INSIDE_HOUSE, NEAR_TENT, footprint, growProblem, placeProblem, stackOnto, type PlaceCtx } from './placement';

const NEAR = INTERACT_RANGE + 30;

function near(p: Player, x: number, y: number, r = NEAR): boolean {
  return Math.hypot(p.x - x, p.y - y) <= r;
}
function num(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function handleAction(w: World, p: Player, msg: ClientMsg) {
  if (msg.t === 'chat') return chat(w, p, msg.text, msg.ch);
  if (msg.t === 'join' || msg.t === 'ping') return;
  if (msg.t !== 'act') return;
  const m = msg as ActionMsg;
  if (p.dead && m.a !== 'respawn') return;
  if (p.typing && !['respawn', 'emote'].includes(m.a)) return;
  try {
    const fn = ACTIONS[m.a];
    if (fn) fn(w, p, m);
  } catch (err) {
    // never let a bad message crash the world
    console.error('action error', m.a, err);
  }
}

type Handler = (w: World, p: Player, m: ActionMsg) => void;

const ACTIONS: Record<string, Handler> = {
  use: (w, p, m) => useItem(w, p, num(m.slot, -1)),
  equip: (w, p, m) => equipFromSlot(w, p, num(m.slot, -1)),
  unequip: (w, p, m) => unequip(w, p, str(m.slot) as EquipSlot),
  drop: (w, p, m) => {
    const i = num(m.slot, -1);
    const s = p.inv[i];
    if (!s) return;
    const n = Math.max(1, Math.min(s.n, num(m.n, s.n)));
    s.n -= n;
    const d = w.dropItem(p.x, p.y, { id: s.id, n }, p.inside);
    d.lockPid = p.pid;
    d.lockUntil = w.time + 1.5;
    if (s.n <= 0) p.inv[i] = null;
    p.dirty = true;
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'drop', x: p.x, y: p.y, id: p.id });
  },
  dropMk: (w, p, m) => {
    const n = Math.floor(Math.max(0, Math.min(p.mk, num(m.n))));
    if (!n) return;
    p.mk -= n;
    const d = w.dropMk(p.x, p.y, n, p.inside);
    d.lockPid = p.pid;
    d.lockUntil = w.time + 1.5;
    p.dirty = true;
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'drop', x: p.x, y: p.y, id: p.id });
  },
  sort: (w, p) => {
    const items = p.inv.filter((s): s is NonNullable<Slot> => !!s);
    items.sort((a, b) => (ITEMS[a.id].cat + a.id).localeCompare(ITEMS[b.id].cat + b.id));
    const merged: Slot[] = emptySlots(p.inv.length);
    for (const s of items) addItem(merged, s.id, s.n);
    p.inv = merged;
    p.dirty = true;
  },
  team: (w, p, m) => teamOp(w, p, str(m.op), str(m.arg)),
  friend: (w, p, m) => friendOp(w, p, str(m.op), str(m.arg)),
  ptrade: (w, p, m) => tradeOp(w, p, str(m.op), m as { id?: number; slot?: number; n?: number; i?: number }),
  /** drag a stack onto another bag slot (move, merge or swap) */
  slotMove: (w, p, m) => {
    if (moveSlot(p.inv, num(m.from, -1), num(m.to, -1))) p.dirty = true;
  },
  /** split some off a stack into an empty slot */
  split: (w, p, m) => {
    if (splitSlot(p.inv, num(m.slot, -1), Math.floor(num(m.n, 0)))) p.dirty = true;
    else if (!p.inv.some((x) => !x)) w.notice(p, '나눌 빈칸이 없습니다.', 'bad');
  },
  open: (w, p, m) => openTarget(w, p, str(m.kind), m),
  enter: (w, p, m) => enterRoom(w, p, num(m.id)),
  exit: (w, p) => exitRoom(w, p),
  take: (w, p, m) => moveBetween(w, p, str(m.src), num(m.i, -1), 'inv', m),
  put: (w, p, m) => moveBetween(w, p, 'inv', num(m.slot, -1), str(m.dst), m),
  takeAll: (w, p, m) => {
    const src = str(m.src);
    const slots = containerSlots(w, p, src, m);
    if (!slots) return;
    for (let i = 0; i < slots.length; i++) if (slots[i]) moveBetween(w, p, src, i, 'inv', m);
    collectCrateMk(w, p, src);
    refreshContainer(w, p, src, m);
  },
  buy: (w, p, m) => buy(w, p, m),
  sell: (w, p, m) => sell(w, p, m),
  trade: (w, p, m) => trade(w, p, m),
  travel: (w, p, m) => travel(w, p, str(m.dock)),
  fly: (w, p, m) => fly(w, p, str(m.to)),
  craft: (w, p, m) => craft(w, p, str(m.recipe), Math.max(1, Math.min(20, num(m.n, 1)))),
  cook: (w, p, m) => cook(w, p, num(m.station), Array.isArray(m.slots) ? (m.slots as unknown[]).map((x) => num(x, -1)) : [], Math.max(1, Math.min(20, num(m.times, 1)))),
  cancelCook: (w, p) => {
    if (p.cooking) {
      for (const s of p.cooking.inputs) w.give(p, s.id, s.n);
      p.cooking = null;
      p.dirty = true;
    }
  },
  place: (w, p, m) => place(w, p, num(m.slot, -1), num(m.x), num(m.y), num(m.rot)),
  pickup: (w, p, m) => pickupStruct(w, p, num(m.id)),
  house: (w, p, m) => houseOp(w, p, num(m.id), str(m.op), m),
  pin: (w, p, m) => enterPin(w, p, num(m.id), str(m.pin), num(m.door)),
  gate: (w, p, m) => toggleGate(w, p, num(m.id)),
  throw: (w, p, m) => throwAimed(w, p, num(m.ax), num(m.ay), num(m.f, 1)),
  throwAim: (w, p, m) => {
    // drawing back a throwable: others see the stance, facing where it is aimed
    const on = !!m.on && ITEMS[p.equip.hand?.id ?? '']?.weapon?.kind === 'throw';
    p.throwAimUntil = on ? w.time + 4 : 0;
    const ax = num(m.ax);
    const ay = num(m.ay);
    if (on && (ax || ay)) p.face = Math.atan2(ay, ax);
  },
  plant: (w, p, m) => plantInPlanter(w, p, num(m.id), num(m.plot), num(m.slot, -1)),
  harvest: (w, p, m) => harvest(w, p, num(m.id), num(m.plot)),
  gather: (w, p, m) => gatherNode(w, p, num(m.id)),
  fishCast: (w, p, m) => fishCast(w, p, num(m.spot)),
  reel: (w, p) => reel(w, p),
  fishStop: (w, p) => {
    p.fishing = null;
    p.dirty = true;
  },
  quest: (w, p, m) => questOp(w, p, str(m.op), str(m.id), m),
  respawn: (w, p, m) => w.respawn(p, str(m.choice)),
  jump: (w, p) => {
    if (p.dead || p.swimming || p.inBoat || p.riding || p.fishing || w.time - p.jumpAt < 0.6) return;
    p.jumpAt = w.time;
  },
  cheat: (w, p, m) => cheat(w, p, str(m.op), num(m.x), num(m.y), str(m.id), num(m.n, 1)),
  cave: (w, p, m) => caveWalk(w, p, str(m.id), str(m.dir)),
  emote: (w, p, m) => startEmote(w, p, str(m.e)),
  fame: (w, p) => fameUp(w, p),
  lri: (w, p, m) => lri(w, p, str(m.op), m),
  contest: (w, p, m) => contestOp(w, p, str(m.op), m),
  reqboard: (w, p, m) => boardOp(w, p, str(m.op), m),
  auction: (w, p, m) => auctionOp(w, p, str(m.op), m),
  vend: (w, p, m) => vendOp(w, p, num(m.id), str(m.op), m),
  sign: (w, p, m) => {
    const s = w.structs.get(num(m.id));
    if (!s || s.kind !== 'sign' || s.owner !== p.pid || !near(p, s.x, s.y)) return;
    s.text = filterText(str(m.text).slice(0, 60));
    w.updateStruct(s);
  },
  paint: (w, p, m) => {
    const s = w.structs.get(num(m.id));
    const i = num(m.slot, -1);
    const it = p.inv[i];
    const paint = it && ITEMS[it.id]?.paint;
    if (!s || !paint || !w.canAccess(p, s) || !near(p, s.x, s.y, 120)) return;
    // no paint is used up on what would look the same after it
    if (!PAINTABLE.has(s.kind)) return w.notice(p, '여기에는 페인트를 칠할 수 없습니다.', 'bad');
    if (s.color === paint) return w.notice(p, '이미 그 색입니다.', 'bad');
    s.color = paint;
    removeItem(p.inv, it.id, 1);
    p.dirty = true;
    w.updateStruct(s);
    w.notice(p, `${josa(ITEMS[s.kind].name, '을', '를')} 칠했습니다.`, 'good');
  },
  gh: (w, p, m) => greenhouseOp(w, p, num(m.id), str(m.op), m),
  show: (w, p, m) => showOp(w, p, num(m.id), str(m.op), m),
  disassemble: (w, p, m) => disassemble(w, p, num(m.slot, -1)),
  mount: (w, p) => {
    if (!p.hasMount) return w.notice(p, '탈것이 없습니다. 순록을 100마리 사냥하면 본섬 탈것·펫 상인에게서 살 수 있어요.', 'bad');
    if (p.swimming || p.inBoat) return;
    p.riding = !p.riding;
    p.dirty = true;
  },
  pet: (w, p, m) => {
    const changed = petOp(w, p, str(m.op), str(m.id));
    // at the merchant, the list is drawn again with what changed
    if (changed && str(m.shop) === PET_SHOP) openShop(w, p, PET_SHOP, num(m.x), num(m.y));
  },
  boat: (w, p) => toggleBoat(w, p),
  board: (w, p, m) => boardBoat(w, p, num(m.id)),
  move: (w, p, m) => {
    // pick it up and go straight back to placing it
    const id = num(m.id);
    const s = w.structs.get(id);
    if (!s || s.house || s.owner !== p.pid) return;
    const kind = s.kind;
    pickupStruct(w, p, id);
    if (w.structs.has(id)) return;
    const slot = p.inv.findIndex((x) => x?.id === kind);
    if (slot >= 0 && ITEMS[kind]?.place) w.emitTo(p, { k: 'ui', ui: 'place', data: { slot, kind: ITEMS[kind].place } });
  },
  fuelGen: (w, p, m) => {
    const s = w.structs.get(num(m.id));
    if (!s || s.kind !== 'portable_gen' || !w.canAccess(p, s) || !near(p, s.x, s.y)) return;
    if (!removeItem(p.inv, 'fuel', 1)) return w.notice(p, '연료가 없습니다.', 'bad');
    s.fuelUntil = Math.max(s.fuelUntil ?? 0, w.time) + 3600;
    p.dirty = true;
    w.updateStruct(s);
    w.emitNear(s.x, s.y, { k: 'fx', fx: 'gen_start', x: s.x, y: s.y });
  },
  /** at an electric well: every empty bottle in the bag is filled */
  fill: (w, p, m) => {
    const s = w.structs.get(num(m.id));
    if (!s || s.kind !== 'elec_well' || (s.room ?? 0) !== p.inside || !near(p, s.x, s.y)) return;
    if (!fillBottles(w, p)) return w.notice(p, '빈 병이 없습니다. 키르스텐 장비점에서 팔아요.', 'bad');
    w.emitNear(s.x, s.y, { k: 'fx', fx: 'pour', x: s.x, y: s.y, id: s.id });
  },
  dig: (w, p) => {
    const i = p.treasure.findIndex((t) => near(p, t.x, t.y, 56));
    if (i < 0) return w.notice(p, '여기에는 보물이 없는 것 같습니다.', 'bad');
    const t = p.treasure.splice(i, 1)[0];
    w.spawnCrate('treasure', t.x, t.y, 0, w.time + 900);
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'dig', x: p.x, y: p.y, id: p.id });
    w.notice(p, '보물 상자를 파냈습니다!', 'good');
    p.dirty = true;
  },
  table: (w, p, m) => researchTable(w, p, num(m.i, -1)),
};

// ---------------------------------------------------------------- items
function useItem(w: World, p: Player, i: number) {
  const s = p.inv[i];
  if (!s) return;
  const def = ITEMS[s.id];
  const now = w.time;
  if (def.food) {
    if (def.raw) return w.notice(p, '익혀서 먹어야 합니다. 모닥불에서 요리하세요.', 'bad');
    if (p.fishing) return w.notice(p, '낚시 중에는 먹을 수 없습니다.', 'bad');
    if (def.food.heavy && p.fullUntil > now) return w.notice(p, `아직 소화 중입니다. (${Math.ceil(p.fullUntil - now)}초)`, 'bad');
    removeItem(p.inv, s.id, 1);
    if (def.food.heavy) p.fullUntil = now + 25;
    if (def.food.buff) {
      p.buffs = p.buffs.filter((b) => b.id !== def.food!.buff!.id);
      p.buffs.push({ id: def.food.buff.id, until: now + def.food.buff.dur });
    }
    w.changeEnergy(p, def.food.energy, def.food.energy < 0 ? 'poison' : 'drain');
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'eat', x: p.x, y: p.y, id: p.id });
    p.dirty = true;
    return;
  }
  if (def.equip) return equipFromSlot(w, p, i);
  if (def.seed) return p.inside ? plantInside(w, p, i) : plantGround(w, p, i);
  if (def.place) return w.emitTo(p, { k: 'ui', ui: 'place', data: { slot: i, kind: def.place } });
  if (def.blueprint) {
    if (p.blueprints.includes(def.blueprint)) return w.notice(p, '이미 배운 청사진입니다.', 'bad');
    p.blueprints.push(def.blueprint);
    if (!p.comp.blueprint.includes(def.id)) p.comp.blueprint.push(def.id);
    removeItem(p.inv, s.id, 1);
    w.notice(p, `청사진을 공부했습니다: ${def.name.replace('청사진: ', '')}`, 'good');
    p.dirty = true;
    return;
  }
  switch (def.tool) {
    case 'ammo_box':
    case 'arrow_box': {
      const before = s.n;
      p.inv[i] = null;
      const left = w.give(p, s.id, before, false);
      if (left > 0) p.inv[i] = { id: s.id, n: left };
      if (left === before) w.notice(p, '더 이상 넣을 수 없습니다.', 'bad');
      p.dirty = true;
      return;
    }
    case 'bait': {
      // one bait on the hook: a new one takes the last one's place
      const bait = BAITS[s.id];
      if (!bait) return;
      removeItem(p.inv, s.id, 1);
      const hooks = new Set<string>(Object.values(BAITS).map((b) => b.buff));
      p.buffs = p.buffs.filter((b) => !hooks.has(b.id));
      p.buffs.push({ id: bait.buff, until: now + BAIT_MINUTES * 60 });
      w.notice(p, bait.fish ? `${bait.name}를 달았습니다. ${BAIT_MINUTES}분 동안 미끼를 좋아하는 물고기가 두 배 잘 걸립니다.` : `${bait.name}를 달았습니다. ${BAIT_MINUTES}분 동안 좋은 물고기가 더 잘 걸립니다.`, 'good');
      p.dirty = true;
      return;
    }
    case 'hot_pack': {
      // the volcano's sulfur pack keeps warm twice as long
      const mins = s.id === 'sulfur_pack' ? 10 : 5;
      // never spent on less warmth than there is already (a sauna's lasts up to 10 minutes)
      const warm = (p.buffs.find((b) => b.id === 'cold_resist_90')?.until ?? 0) - now;
      if (warm > mins * 60 - 1) return w.notice(p, `이미 충분히 따뜻합니다. (${Math.ceil(warm / 60)}분 남음)`, 'bad');
      removeItem(p.inv, s.id, 1);
      p.buffs = p.buffs.filter((b) => b.id !== 'cold_resist_90');
      p.buffs.push({ id: 'cold_resist_90', until: now + mins * 60 });
      w.notice(p, `${s.id === 'sulfur_pack' ? '유황 핫팩' : '핫팩'}을 흔들었습니다. ${mins}분 동안 따뜻합니다.`, 'good');
      p.dirty = true;
      return;
    }
    case 'research_bp': {
      const all = Object.values(ITEMS).filter((d) => d.blueprint).map((d) => d.blueprint!);
      const unknown = all.filter((b) => !p.blueprints.includes(b));
      if (!unknown.length) return w.notice(p, '더 배울 청사진이 없습니다.', 'bad');
      const b = w.rng.pick(unknown);
      p.blueprints.push(b);
      const bpItem = Object.values(ITEMS).find((d) => d.blueprint === b)!;
      if (!p.comp.blueprint.includes(bpItem.id)) p.comp.blueprint.push(bpItem.id);
      removeItem(p.inv, s.id, 1);
      w.notice(p, `연구 청사진에서 배웠습니다: ${bpItem.name.replace('청사진: ', '')}`, 'good');
      p.dirty = true;
      return;
    }
    case 'treasure': {
      const pt = w.randomLandPoint();
      p.treasure.push(pt);
      removeItem(p.inv, s.id, 1);
      w.emitTo(p, { k: 'marker', id: 'treasure:' + Math.round(pt.x) + ':' + Math.round(pt.y), x: pt.x, y: pt.y, label: '보물', until: now + 99999 });
      w.notice(p, '보물 지도에 표시된 곳으로 가서 땅을 파세요!', 'good');
      p.dirty = true;
      return;
    }
    case 'map':
      return w.emitTo(p, { k: 'ui', ui: 'map' });
    case 'book_craft':
    case 'book_cook':
      return w.emitTo(p, { k: 'ui', ui: def.tool === 'book_craft' ? 'recipesCraft' : 'recipesCook' });
  }
  if (s.id === 'empty_bottle') {
    const water = isWaterTile(w.tileAt(p.x + Math.cos(p.face) * 30, p.y + Math.sin(p.face) * 30)) || nearWater(w, p.x, p.y, 2);
    const well = [...w.structs.values()].find((st) => st.kind === 'elec_well' && (st.room ?? 0) === p.inside && near(p, st.x, st.y));
    if ((!water || p.inside) && !well) return w.notice(p, '물가나 우물 근처에서 사용하세요.', 'bad');
    fillBottles(w, p);
    const at = well ?? p;
    w.emitNear(at.x, at.y, { k: 'fx', fx: 'pour', x: at.x, y: at.y, id: well?.id });
    return;
  }
  w.notice(p, '사용할 수 없는 아이템입니다.', 'bad');
}

/** Water into every empty bottle in the bag; how many were filled. */
function fillBottles(w: World, p: Player): number {
  const n = count(p.inv, 'empty_bottle');
  if (!n) return 0;
  removeItem(p.inv, 'empty_bottle', n);
  w.give(p, 'water_bottle', n);
  w.notice(p, `빈 병 ${n}개에 물을 채웠습니다.`, 'good');
  p.dirty = true;
  return n;
}

function nearWater(w: World, x: number, y: number, tiles: number): boolean {
  for (let dy = -tiles; dy <= tiles; dy++) for (let dx = -tiles; dx <= tiles; dx++) if (isWaterTile(w.tileAt(x + dx * TILE, y + dy * TILE))) return true;
  return false;
}

/** Step out of the boat onto nearby land (nearest first); the boat stays moored where it was. */
function toggleBoat(w: World, p: Player) {
  if (!p.inBoat) return w.notice(p, '보트는 가방에서 설치한 뒤 물가에서 타세요.', 'bad');
  for (const d of [36, 60, 84]) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = p.x + Math.cos(ang) * d;
      const y = p.y + Math.sin(ang) * d;
      if (!isWaterTile(w.tileAt(x, y)) && !w.blocked(x, y, p.radius, p)) {
        // the boat is tied up right here (a public one waits for the next rower)
        p.boatX = p.x;
        p.boatY = p.y;
        p.fishing = null;
        w.leaveBoat(p);
        p.x = x;
        p.y = y;
        p.dirty = true;
        return;
      }
    }
  }
  return w.notice(p, '육지 가까이에서 내리세요.', 'bad');
}

/** Climb into a moored boat. */
function boardBoat(w: World, p: Player, id: number) {
  const b = w.structs.get(id);
  if (!b || b.kind !== 'boat' || p.inBoat || p.inside || p.dead || !near(p, b.x, b.y, 90)) return;
  if (b.owner && b.owner !== p.pid && !(b.team && b.team === p.team)) return w.notice(p, `${b.ownerName}의 보트입니다.`, 'bad');
  w.removeStruct(b.id);
  p.inBoat = true;
  p.riding = false;
  p.fishing = null;
  p.boatOwner = b.owner;
  p.boatOwnerName = b.ownerName;
  p.boatPub = b.pub ?? 0;
  p.x = b.x;
  p.y = b.y;
  p.boatX = b.x;
  p.boatY = b.y;
  p.face = b.face ?? p.face;
  p.dirty = true;
}

/** A public boat lies untouched this long away from its pier, then it is back there. */
export const PUBLIC_BOAT_RETURN = 120; // s

/** A public boat (pub: 1 + the index of its pier in map.boats) tied up at `at`. */
export function publicBoat(w: World, at: { x: number; y: number; face: number }, pub: number): Struct {
  return w.publicBoat(at, pub);
}

/** Public boats: one waits at each of the map's boat piers. One left out on the
 * water goes back to its pier after two minutes; one lost (its rower gone or
 * drowned) turns up there again. Run about once a second. */
export function tendPublicBoats(w: World) {
  (w.map.boats ?? []).forEach((home, i) => {
    const pub = i + 1;
    let boat: Struct | undefined;
    for (const s of w.structs.values()) if (s.pub === pub) boat = s;
    if (!boat) {
      for (const p of w.players.values()) if (p.inBoat && p.boatPub === pub && !p.dead) return;
      w.addStruct(publicBoat(w, home, pub));
      return;
    }
    const away = Math.hypot(boat.x - home.x, boat.y - home.y) > 4;
    // someone on a deck or a small island beside it could only get off by boat: it waits for them
    if (away) for (const p of w.players.values()) if (!p.dead && Math.hypot(p.x - boat.x, p.y - boat.y) < 200 && w.boatOnlyLand(p.x, p.y)) boat.leftAt = w.time;
    if (away && w.time - (boat.leftAt ?? 0) >= PUBLIC_BOAT_RETURN) {
      w.removeStruct(boat.id);
      w.addStruct(publicBoat(w, home, pub));
    }
  });
}

const EQUIP_ACH: Record<string, string> = { satcom: 'north' };

function equipFromSlot(w: World, p: Player, i: number) {
  const s = p.inv[i];
  if (!s) return;
  const def = ITEMS[s.id];
  const slot = def.equip;
  if (!slot) return;
  if (p.fishing) p.fishing = null;
  // master hats require a full compendium
  const hatReq: Record<string, CompendiumCat> = { hat_fishing: 'fish', hat_hunting: 'trophy', hat_farming: 'plant' };
  const cur = p.equip[slot];
  if (slot === 'back' && cur) {
    // swapping backpacks: extra slots must be empty
    const extra = p.inv.slice(BASE_SLOTS);
    if (extra.some((x, k) => x && BASE_SLOTS + k !== i)) return w.notice(p, '배낭 추가 칸을 먼저 비우세요.', 'bad');
  }
  if (slot === 'hand' && s.n > 1) {
    // equip one from a stack (explosives)
    p.equip.hand = { id: s.id, n: s.n };
    p.inv[i] = cur ? { ...cur } : null;
  } else {
    p.equip[slot] = { id: s.id, n: s.n };
    p.inv[i] = cur ? { ...cur } : null;
  }
  if (slot === 'back') resizeInv(w, p);
  if (slot === 'hat') {
    w.unlockAch(p, 'drip');
    const req = hatReq[s.id];
    if (req && w.compPct(p, req) >= 100) w.unlockAch(p, s.id === 'hat_fishing' ? 'fish_master' : s.id === 'hat_hunting' ? 'hunt_master' : 'farm_master');
  }
  if (def.cat === 'weapon' || def.cat === 'explosive') w.unlockAch(p, 'pacifist');
  if (EQUIP_ACH[s.id]) w.unlockAch(p, EQUIP_ACH[s.id]);
  p.dirty = true;
  w.emitTo(p, { k: 'fx', fx: 'equip', x: p.x, y: p.y });
}

function resizeInv(w: World, p: Player) {
  const n = p.slotCount();
  while (p.inv.length < n) p.inv.push(null);
  while (p.inv.length > n) {
    const s = p.inv.pop();
    if (s) w.give(p, s.id, s.n);
  }
}

function unequip(w: World, p: Player, slot: EquipSlot) {
  const s = p.equip[slot];
  if (!s) return;
  if (slot === 'back') {
    const extra = p.inv.slice(BASE_SLOTS);
    if (extra.some((x) => x)) return w.notice(p, '배낭 추가 칸을 먼저 비우세요.', 'bad');
    p.equip.back = null;
    resizeInv(w, p);
    if (addItem(p.inv, s.id, s.n) > 0) {
      p.equip.back = s;
      resizeInv(w, p);
      return w.notice(p, '가방에 빈 칸이 없습니다.', 'bad');
    }
    p.dirty = true;
    w.emitTo(p, { k: 'fx', fx: 'equip', x: p.x, y: p.y });
    return;
  }
  if (room(p.inv, s.id) < s.n) return w.notice(p, '가방에 빈 칸이 없습니다.', 'bad');
  addItem(p.inv, s.id, s.n);
  p.equip[slot] = null;
  if (slot === 'hand') p.fishing = null;
  p.dirty = true;
  w.emitTo(p, { k: 'fx', fx: 'equip', x: p.x, y: p.y });
}

// ---------------------------------------------------------------- containers
function containerSlots(w: World, p: Player, ref: string, m: ActionMsg): Slot[] | null {
  if (ref === 'inv') return p.inv;
  const [kind, idStr] = ref.split(':');
  const id = Number(idStr);
  if (kind === 'struct') {
    const s = w.structs.get(id);
    if (!s || !s.inv || !near(p, s.x, s.y, 110) || !w.canAccess(p, s)) return null;
    return s.inv;
  }
  if (kind === 'crate') {
    const c = w.crates.get(id);
    if (!c || !near(p, c.x, c.y, 90)) return null;
    return c.inv;
  }
  if (kind === 'bag') {
    const d = w.drops.get(id);
    if (!d || !d.bag || !near(p, d.x, d.y, 90)) return null;
    return d.bag;
  }
  if (kind === 'vault') {
    if (!p.vaultUnlocked || !nearShopKind(w, p, 'lri', m)) return null;
    return p.vault;
  }
  return null;
}

function nearShopKind(w: World, p: Player, special: string, _m: ActionMsg): boolean {
  return w.map.npcs.some((n) => (SHOPS[n.shop]?.special === special || n.shop === special) && near(p, n.x, n.y, 110));
}

function moveBetween(w: World, p: Player, src: string, i: number, dst: string, m: ActionMsg) {
  const from = containerSlots(w, p, src, m);
  const to = containerSlots(w, p, dst, m);
  if (!from || !to || i < 0 || i >= from.length) return;
  const s = from[i];
  if (!s) return;
  const n = Math.max(1, Math.min(s.n, num(m.n, s.n)));
  if (dst === 'inv') {
    const left = w.give(p, s.id, n, false);
    const moved = n - left;
    s.n -= moved;
    if (s.n <= 0) from[i] = null;
    if (moved === 0) w.notice(p, '가방이 가득 찼습니다.', 'bad');
  } else {
    if (src === 'inv' && dst.startsWith('crate')) return; // crates are take-only
    const left = addItem(to, s.id, n);
    const moved = n - left;
    s.n -= moved;
    if (s.n <= 0) from[i] = null;
    if (moved === 0) w.notice(p, '보관함이 가득 찼습니다.', 'bad');
  }
  p.dirty = true;
  if (src.startsWith('crate')) collectCrateMk(w, p, src);
  refreshContainer(w, p, src.startsWith('inv') ? dst : src, m);
}

function collectCrateMk(w: World, p: Player, ref: string) {
  if (ref.startsWith('crate:')) {
    const c = w.crates.get(Number(ref.slice(6)));
    if (c && c.mk) {
      p.mk += c.mk;
      w.notice(p, `+${c.mk}mk`, 'good');
      c.mk = 0;
      p.dirty = true;
    }
    if (c && c.inv.every((s) => !s) && !c.dynamic && c.respawnAt === 0) {
      c.respawnAt = w.time + w.crateRespawnTime();
    }
  }
  if (ref.startsWith('bag:')) {
    const d = w.drops.get(Number(ref.slice(4)));
    if (d && d.bagMk) {
      p.mk += d.bagMk;
      d.bagMk = 0;
      p.dirty = true;
    }
    if (d && d.bag && d.bag.every((s) => !s)) w.drops.delete(d.id);
  }
}

function refreshContainer(w: World, p: Player, ref: string, m: ActionMsg) {
  const slots = containerSlots(w, p, ref, m);
  if (ref.startsWith('struct:')) {
    const s = w.structs.get(Number(ref.slice(7)));
    if (s) w.updateStruct(s);
  }
  w.emitTo(p, { k: 'ui', ui: 'container', data: { ref, slots, title: containerTitle(w, ref) } });
}

function containerTitle(w: World, ref: string): string {
  const [kind, id] = ref.split(':');
  if (kind === 'struct') {
    const s = w.structs.get(Number(id));
    if (s?.house) return s.house.stage === 'house' ? `${s.ownerName}의 집 보관함` : `${s.ownerName}의 텐트`;
    return s ? ITEMS[s.kind]?.name ?? '보관함' : '보관함';
  }
  if (kind === 'crate') {
    const c = w.crates.get(Number(id));
    const names: Record<string, string> = { common: '보급 상자', military: '군용 상자', orange: '주황 상자', vault: '금고', casino: '카지노 금고', airdrop: '공중 보급', heli: '헬기 보급', treasure: '보물 상자' , wreck: '난파선 상자' };
    return names[c?.type ?? 'common'] ?? '상자';
  }
  if (kind === 'bag') return '가방 보따리';
  if (kind === 'vault') return '공용 금고';
  return '';
}

function openTarget(w: World, p: Player, kind: string, m: ActionMsg) {
  const id = num(m.id);
  if (kind === 'crate') {
    const c = w.crates.get(id);
    if (!c || !near(p, c.x, c.y, 90)) return;
    if (c.unlockAt > w.time) return w.notice(p, `잠겨 있습니다. ${Math.ceil((c.unlockAt - w.time) / 60)}분 뒤 열립니다.`, 'bad');
    if (c.ready) {
      w.fillCrate(c, p);
      c.ready = false;
      w.emitAll({ k: 'crate', id: c.id, ready: false });
    }
    collectCrateMk(w, p, 'crate:' + id);
    return refreshContainer(w, p, 'crate:' + id, m);
  }
  if (kind === 'bag') return refreshContainer(w, p, 'bag:' + id, m);
  if (kind === 'vault') {
    if (!p.vaultUnlocked) return w.notice(p, '공용 금고가 잠겨 있습니다. 복지센터에서 39,999mk로 해금하세요.', 'bad');
    return refreshContainer(w, p, 'vault', m);
  }
  if (kind === 'struct') {
    const s = w.structs.get(id);
    const home = roomHome(p.inside);
    if (!s || (!near(p, s.x, s.y, 120) && home !== s.id)) return;
    if ((s.room ?? 0) !== p.inside && s.id !== home) return;
    if (!w.canAccess(p, s)) {
      if (s.house?.stage === 'house') return w.emitTo(p, { k: 'ui', ui: 'pin', data: { id: s.id, owner: s.ownerName } });
      if (s.vend) return w.emitTo(p, { k: 'ui', ui: 'vend', data: vendView(w, s) });
      return w.notice(p, `${s.ownerName}의 물건입니다.`, 'bad');
    }
    return w.emitTo(p, { k: 'ui', ui: 'struct', data: structView(w, p, s) });
  }
  if (kind === 'shop') return openShop(w, p, str(m.shop), num(m.x), num(m.y));
}

function structView(w: World, p: Player, s: Struct) {
  const h = w.houseOf(s);
  return {
    s,
    house: h ? { id: h.id, ...h.house, owner: h.ownerName, power: h.house?.power } : null,
    vend: s.vend ? vendView(w, s) : null,
    canCook: COOK_STATIONS.includes(s.kind),
    isOwner: s.owner === p.pid,
  };
}

// ---------------------------------------------------------------- shops
function findShopAt(w: World, p: Player, shopId: string, x: number, y: number): ShopDef | null {
  const def = SHOPS[shopId];
  if (!def) return null;
  if (shopId === 'traveler') {
    const t = w.traveler;
    if (!t || !near(p, t.x, t.y, 110)) return null;
    return def;
  }
  const spot = w.map.npcs.find((n) => n.shop === shopId && Math.abs(n.x - x) < 4 && Math.abs(n.y - y) < 4);
  if (!spot || !near(p, spot.x, spot.y, 110)) return null;
  return def;
}

function demandKey(shop: string, id: string) {
  return shop + '|' + id;
}

function sellPrice(w: World, p: Player, def: ShopDef, id: string): number {
  // the house shop's counter comes only with the upgrade
  if (id === 'shop_counter') return 0;
  const line = def.buys?.find((b) => b.id === id);
  let base = line ? line.price : def.buyAll ? Math.max(1, Math.floor(storeWorth(id) * def.buyAll)) : 0;
  if (!base) return 0;
  const shopKey = def.special === 'general' ? 'general' : def.id;
  base *= w.demand.get(demandKey(shopKey, id)) ?? 1;
  base *= p.hatFx('sellBonus', 1);
  return Math.max(1, Math.floor(base));
}

function shopLines(w: World, p: Player, def: ShopDef) {
  let sells = (def.sells ?? []).map((l) => ({ id: l.id, price: l.price, qty: l.qty ?? 1, stock: -1 }));
  if (def.special === 'general') sells = w.general.map((g) => ({ id: g.id, price: Math.ceil(storeWorth(g.id) * 1.15), qty: 1, stock: g.n }));
  if (def.special === 'mystery') sells = w.mystery.map((m) => ({ id: m.id, price: m.price, qty: 1, stock: m.n }));
  if (def.special === 'traveler' && w.traveler) sells = w.traveler.stock.map((m) => ({ id: m.id, price: m.price, qty: 1, stock: 1 }));
  const buys = (def.buys ?? []).map((b) => ({ id: b.id, price: sellPrice(w, p, def, b.id) }));
  // what my things bring here right now: the price has fallen for what was sold a lot
  const shopKey = def.special === 'general' ? 'general' : def.id;
  const mine = [...new Set(p.inv.flatMap((x) => (x ? [x.id] : [])))]
    .map((id) => ({ id, price: sellPrice(w, p, def, id), demand: w.demand.get(demandKey(shopKey, id)) ?? 1 }))
    .filter((x) => x.price > 0);
  return { sells, buys, mine };
}

function openShop(w: World, p: Player, shopId: string, x: number, y: number) {
  const def = findShopAt(w, p, shopId, x, y);
  if (!def) return;
  const locked = def.require && w.compPct(p, def.require.comp) < def.require.pct;
  const data: Record<string, unknown> = {
    shop: def.id, name: def.name, greet: def.greet, x, y, special: def.special ?? '', locked: !!locked,
    require: def.require ?? null, trades: def.trades ?? [], buyAll: def.buyAll ?? 0, quests: questOffers(w, p, def),
  };
  if (!locked) Object.assign(data, shopLines(w, p, def));
  if (def.special === 'dock') data.docks = dockList(w, p);
  if (def.special === 'plane') data.flights = flightList(w, p);
  if (def.special === 'contest') data.contest = contestView(w, p, Date.now(), (id) => count(p.inv, id));
  if (def.special === 'board') data.board = boardView(w.board, p);
  if (def.special === 'auction') data.auction = auctionView(w.auction, p);
  if (def.special === 'pets') data.pets = petView(p);
  if (def.special === 'lri') data.lri = { slots: p.houseSlots, nextPrice: LRI_HOUSE_SLOT_PRICES[p.houseSlots] ?? null, vault: p.vaultUnlocked, vaultPrice: LRI_VAULT_PRICE, fame: p.fame, fameNext: FAME_COST[p.fame + 1] ?? null };
  if (shopId === 'hermit') {
    if (!p.unlocks.includes('hermit')) data.trades = [];
  }
  for (const q of p.quests) {
    QUESTS[q.id]?.objectives.forEach((o, i) => {
      if (o.type === 'talk' && o.npc === shopId) {
        q.counters[i] = 1;
        p.dirty = true;
      }
    });
  }
  w.emitTo(p, { k: 'ui', ui: 'shop', data });
}

function dockList(w: World, p: Player) {
  const here = w.map.docks.reduce((best, d) => (Math.hypot(d.x - p.x, d.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? d : best), w.map.docks[0]);
  const disc = p.hatFx('fareDiscount', 1);
  return w.map.docks
    .filter((d) => d.id !== here.id)
    .map((d) => ({ id: d.id, name: d.name, fare: Math.round(d.fare * disc) }));
}

function flightList(w: World, p: Player) {
  const atSwamp = Math.hypot(w.map.airstrips[1].x - p.x, w.map.airstrips[1].y - p.y) < 400;
  return atSwamp ? [{ id: 'hq', name: '본섬 전초기지', fare: 499 }] : [{ id: 'swamp', name: '늪섬', fare: 1499 }];
}

function buy(w: World, p: Player, m: ActionMsg) {
  const def = findShopAt(w, p, str(m.shop), num(m.x), num(m.y));
  if (!def) return;
  if (def.require && w.compPct(p, def.require.comp) < def.require.pct) return w.notice(p, '도감을 더 채워야 거래할 수 있습니다.', 'bad');
  const id = str(m.id);
  const n = Math.max(1, Math.min(99, num(m.n, 1)));
  const { sells } = shopLines(w, p, def);
  const line = sells.find((l) => l.id === id);
  if (!line) return;
  const units = line.stock >= 0 ? Math.min(n, line.stock) : n;
  if (units <= 0) return w.notice(p, '품절입니다.', 'bad');
  const total = line.price * units;
  if (p.mk < total) return w.notice(p, 'mk가 부족합니다.', 'bad');
  const qty = line.qty * units;
  if (room(p.inv, id) < qty && id !== 'ammo_box' && id !== 'arrow_box') return w.notice(p, '가방에 빈 칸이 없습니다.', 'bad');
  p.mk -= total;
  w.give(p, id, qty);
  if (def.special === 'general') {
    const g = w.general.find((x) => x.id === id);
    if (g) g.n -= units;
  }
  if (def.special === 'mystery') {
    const g = w.mystery.find((x) => x.id === id);
    if (g) g.n -= units;
    w.mystery = w.mystery.filter((x) => x.n > 0);
  }
  if (def.special === 'traveler' && w.traveler) {
    const k = w.traveler.stock.findIndex((x) => x.id === id);
    if (k >= 0) w.traveler.stock[k] = w.rollTravelerItem(); // stock changes after every sale
  }
  w.emitTo(p, { k: 'fx', fx: 'coin', x: p.x, y: p.y });
  w.notice(p, `${ITEMS[id]?.name ?? id} ${qty}개 구매 (-${total.toLocaleString('ko-KR')}mk)`, 'good');
  p.dirty = true;
  openShop(w, p, def.id, num(m.x), num(m.y));
}

function sell(w: World, p: Player, m: ActionMsg) {
  const def = findShopAt(w, p, str(m.shop), num(m.x), num(m.y));
  if (!def) return;
  if (def.require && w.compPct(p, def.require.comp) < def.require.pct) return w.notice(p, '도감을 더 채워야 거래할 수 있습니다.', 'bad');
  const i = num(m.slot, -1);
  const s = p.inv[i];
  if (!s) return;
  const price = sellPrice(w, p, def, s.id);
  if (!price) return w.notice(p, '이 상점은 그 물건을 사지 않습니다.', 'bad');
  const n = Math.max(1, Math.min(s.n, num(m.n, s.n)));
  // price drops a little per unit sold
  const key = demandKey(def.special === 'general' ? 'general' : def.id, s.id);
  const { total, demand } = sellTotal(price, w.demand.get(key) ?? 1, n);
  w.demand.set(key, demand);
  s.n -= n;
  if (s.n <= 0) p.inv[i] = null;
  p.mk += total;
  p.stats.soldMk = (p.stats.soldMk ?? 0) + total;
  if (def.special === 'general') {
    const g = w.general.find((x) => x.id === s.id);
    if (g) {
      g.n += n;
      g.at = w.time;
    } else w.general.push({ id: s.id, n, at: w.time });
  }
  w.emitTo(p, { k: 'fx', fx: 'coin', x: p.x, y: p.y, v: total });
  w.notice(p, `${ITEMS[s.id]?.name ?? s.id} ${n}개 판매 (+${total.toLocaleString('ko-KR')}mk)`, 'good');
  p.dirty = true;
  openShop(w, p, def.id, num(m.x), num(m.y));
}

function trade(w: World, p: Player, m: ActionMsg) {
  const def = findShopAt(w, p, str(m.shop), num(m.x), num(m.y));
  if (!def?.trades) return;
  if (def.id === 'hermit' && !p.unlocks.includes('hermit')) return w.notice(p, '은둔자가 아직 당신을 믿지 않습니다. (퀘스트 필요)', 'bad');
  const t = def.trades[num(m.idx, -1)];
  if (!t) return;
  if (!hasAll(p.inv, t.give)) return w.notice(p, '교환할 물건이 부족합니다.', 'bad');
  for (const g of t.give) removeItem(p.inv, g.id, g.n);
  for (const g of t.get) w.give(p, g.id, g.n);
  w.notice(p, '교환 완료!', 'good');
  p.dirty = true;
}

function travel(w: World, p: Player, dockId: string) {
  if (!w.map.npcs.some((n) => n.shop === 'captain' && near(p, n.x, n.y, 120))) return;
  const dest = dockList(w, p).find((d) => d.id === dockId);
  if (!dest) return;
  if (p.mk < dest.fare) return w.notice(p, '뱃삯이 부족합니다.', 'bad');
  p.mk -= dest.fare;
  const d = w.map.docks.find((x) => x.id === dockId)!;
  // a boat being rowed stays tied up here
  w.leaveBoat(p);
  p.x = d.x;
  p.y = d.y;
  p.riding = false;
  p.fishing = null;
  p.dirty = true;
  w.emitTo(p, { k: 'fx', fx: 'travel', x: p.x, y: p.y });
  w.notice(p, `${d.name}에 도착했습니다.`, 'good');
}

function fly(w: World, p: Player, to: string) {
  if (!w.map.npcs.some((n) => n.shop === 'pilot' && near(p, n.x, n.y, 120))) return;
  const f = flightList(w, p).find((x) => x.id === to);
  if (!f) return;
  if (p.mk < f.fare) return w.notice(p, '항공료가 부족합니다.', 'bad');
  p.mk -= f.fare;
  const strip = w.map.airstrips.find((a) => a.id === to)!;
  p.x = strip.x;
  p.y = strip.y + 40;
  p.riding = false;
  p.dirty = true;
  w.emitTo(p, { k: 'fx', fx: 'fly', x: p.x, y: p.y });
  w.notice(p, `${f.name}에 착륙했습니다.`, 'good');
}

// ---------------------------------------------------------------- crafting & cooking
function nearStruct(w: World, p: Player, kinds: string[], r = 110): Struct | null {
  for (const id of w.gridQuery(w.structGrid, p.x, p.y, r)) {
    const s = w.structs.get(id);
    if (s && kinds.includes(s.kind) && near(p, s.x, s.y, r) && w.canAccess(p, s)) return s;
  }
  return null;
}

export function recipeAvailable(p: { blueprints: string[] }, r: Recipe): boolean {
  return !r.blueprint || p.blueprints.includes(r.id);
}

function craft(w: World, p: Player, id: string, n: number) {
  const r = getRecipe(id);
  if (!r || r.station === 'cook') return;
  const bench = nearStruct(w, p, r.station === 'adv_workbench' ? ['adv_workbench'] : ['workbench', 'adv_workbench']);
  if (!bench) return w.notice(p, r.station === 'adv_workbench' ? '고급 작업대 근처에서 제작하세요.' : '작업대 근처에서 제작하세요.', 'bad');
  if (!recipeAvailable(p, r)) return w.notice(p, '청사진을 먼저 배워야 합니다.', 'bad');
  let made = 0;
  for (let k = 0; k < n; k++) {
    const need = r.inputs.map((i) => ({ id: i.id!, n: i.n }));
    if (!hasAll(p.inv, need)) break;
    for (const i of need) removeItem(p.inv, i.id, i.n);
    w.give(p, r.out, r.outN);
    made++;
  }
  if (!made) return w.notice(p, '재료가 부족합니다.', 'bad');
  if (!p.known.includes(r.id)) p.known.push(r.id);
  p.stats.crafted = (p.stats.crafted ?? 0) + made;
  w.unlockAch(p, 'diy');
  for (const q of p.quests) {
    QUESTS[q.id]?.objectives.forEach((o, i) => {
      if (o.type === 'craft' && o.id === r.out) q.counters[i] = 1;
    });
  }
  w.notice(p, `${ITEMS[r.out].name} ×${made * r.outN} 제작`, 'good');
  w.emitTo(p, { k: 'fx', fx: 'craft', x: p.x, y: p.y });
  p.dirty = true;
}

function cook(w: World, p: Player, station: number, slots: number[], times: number) {
  if (p.cooking) return w.notice(p, '이미 요리 중입니다.', 'bad');
  // station: struct id (>0) or -(map campfire index + 1)
  if (station > 0) {
    const s = w.structs.get(station);
    if (!s || !COOK_STATIONS.includes(s.kind) || !near(p, s.x, s.y, 110)) return;
  } else {
    const c = w.map.campfires[-station - 1];
    if (!c || !near(p, c.x, c.y, 110)) return;
  }
  const units: string[] = [];
  const used = new Map<number, number>();
  for (const i of slots.slice(0, 5)) {
    const s = p.inv[i];
    if (!s) continue;
    const u = (used.get(i) ?? 0) + 1;
    if (u > s.n) continue;
    used.set(i, u);
    units.push(s.id);
  }
  if (!units.length) return;
  const stacks: { id: string; n: number }[] = [];
  for (const id of units) {
    const st = stacks.find((x) => x.id === id);
    if (st) st.n++;
    else stacks.push({ id, n: 1 });
  }
  let out: { id: string; n: number } | null = null;
  let rid = '';
  if (units.length === 1) {
    const def = ITEMS[units[0]];
    if (def.cooksTo) out = { id: def.cooksTo, n: 1 };
    else return w.notice(p, '그것만으로는 요리할 수 없습니다.', 'bad');
  } else {
    const r = matchCooking(stacks, (rr) => recipeAvailable(p, rr));
    if (r) {
      out = { id: r.out, n: r.outN };
      rid = r.id;
    } else out = { id: 'burnt_food', n: 1 };
  }
  for (const st of stacks) removeItem(p.inv, st.id, st.n);
  if (rid && !p.known.includes(rid)) p.known.push(rid);
  if (units.length === 1 && !p.known.includes('cook_' + out.id)) p.known.push('cook_' + out.id);
  p.cooking = { station, until: w.time + w.cookTime(p, station), out, left: times - 1, inputs: stacks };
  w.unlockAch(p, 'salt');
  p.dirty = true;
  w.emitNear(p.x, p.y, { k: 'fx', fx: 'sizzle', x: p.x, y: p.y, id: p.id });
}

// ---------------------------------------------------------------- building

function insideHouse(h: Struct, x: number, y: number): boolean {
  if (h.house?.stage !== 'house') return false;
  const sh = structShape(h)!;
  return Math.abs(x - h.x) < (sh.w ?? 0) / 2 - 8 && Math.abs(y - h.y) < (sh.h ?? 0) / 2 - 8;
}

function ownClaim(w: World, p: Player, x: number, y: number): Struct | null {
  for (const s of w.structs.values()) {
    if (!s.house) continue;
    if (Math.hypot(s.x - x, s.y - y) > CLAIM_RADIUS) continue;
    if (s.owner === p.pid || (s.team && s.team === p.team && s.house.shareTeam)) return s;
  }
  return null;
}

function foreignClaim(w: World, p: Player, x: number, y: number): Struct | null {
  for (const s of w.structs.values()) {
    if (!s.house || s.owner === p.pid) continue;
    if (s.team && s.team === p.team) continue;
    if (Math.hypot(s.x - x, s.y - y) <= CLAIM_RADIUS) return s;
  }
  return null;
}

export function placeCtx(w: World, p: Player): PlaceCtx {
  return {
    map: w.map, structs: w.structs.values(), pid: p.pid, team: p.team, inside: p.inside, px: p.x, py: p.y,
    townAt: (x, y) => !!w.townAt(x, y), nodeAlive: (id) => w.nodeAlive(id), getStruct: (id) => w.structs.get(id),
  };
}

function place(w: World, p: Player, i: number, x: number, y: number, rot: number) {
  const s = p.inv[i];
  if (!s) return;
  const def = ITEMS[s.id];
  const kind = def.place;
  if (!kind) return;
  rot = ((Math.round(rot) % 4) + 4) % 4;
  if (kind === 'boat' && isWaterTile(w.tileAt(x, y))) {
    // clear of the shore or pier it is put down at, as its preview shows
    const at = { x, y };
    w.floatClear(at);
    x = at.x;
    y = at.y;
  }
  const problem = placeProblem(placeCtx(w, p), kind, x, y, rot);
  if (problem) return w.notice(p, problem, 'bad');
  // stacked: centred on top of the piece below
  const base = stackOnto(placeCtx(w, p), kind, x, y);
  const under = base && typeof base !== 'string' ? base : null;
  if (under) {
    x = under.x;
    y = under.y;
  }
  if (p.inside) return placeInRoom(w, p, i, x, y, rot, under);
  if (kind === 'tent') {
    if (w.houseCount(p) >= w.houseMax(p)) return w.notice(p, `텐트·집은 최대 ${w.houseMax(p)}개까지 가질 수 있습니다. (복지센터에서 슬롯 구매)`, 'bad');
    if (w.blocked(x, y, 40, p)) return w.notice(p, '공간이 부족합니다.', 'bad');
  }
  const probe: Struct = { id: 0, kind, x, y, rot, owner: p.pid, ownerName: p.name, team: p.team, hp: 1, maxHp: 1 };
  if (structShape(probe)) {
    for (const o of w.players.values()) if (!o.dead && !o.inside && w.structBlocks(probe, o.x, o.y, o.radius, null)) return w.notice(p, '사람이 서 있는 곳에는 설치할 수 없습니다.', 'bad');
  }
  removeItem(p.inv, s.id, 1);
  const hp = STRUCT_HP[kind] ?? 100;
  const st: Struct = { id: w.newId(), kind, x, y, rot, owner: p.pid, ownerName: p.name, team: p.team, hp, maxHp: hp };
  if (under) {
    st.lift = structTop(under);
    st.stackOn = under.id;
  }
  if (kind === 'boat') {
    const [dx, dy] = doorDir(rot);
    st.face = Math.atan2(dy, dx); // the bow points the chosen way
  }
  if (kind === 'tent') {
    st.house = {
      stage: 'tent', placedAt: w.time, woodIn: 0, wood: 0, color: '#e9c46a', pin: '', shareTeam: true, power: 'none', transmitter: false,
      solar: false, windmill: false, generator: false, fuelUntil: 0, darkFloor: false, floors: 1,
    };
    // no built-in storage: chests are placed inside like any other furniture
  }
  if (kind === 'container') st.inv = emptySlots(12);
  if (kind === 'cabinet') st.inv = emptySlots(20);
  if (kind === 'matches') st.expires = w.time + CAMPFIRE_LIFETIME;
  if (kind === 'planter') st.plots = [null, null, null, null];
  if (kind === 'slab_planter') st.plots = [null, null];
  if (kind === 'greenhouse') st.plots = emptyPlots();
  if (kind === 'vending' || kind === 'shop_counter') st.vend = { sells: [], buys: [], escrow: 0 };
  if (kind === 'mini_turret' || kind === 'auto_defender' || kind === 'marksman') st.turret = { disabledUntil: 0, dmgTaken: 0, lastShot: 0 };
  if (kind === 'portable_gen') st.fuelUntil = 0;
  if (kind === 'sign') st.text = '';
  w.addStruct(st);
  p.stats.placed = (p.stats.placed ?? 0) + 1;
  if (kind === 'tent') w.unlockAch(p, 'camper');
  if (kind.startsWith('fence')) w.unlockAch(p, 'fence');
  if (kind === 'planter' || kind === 'slab_planter') w.unlockAch(p, 'farmer');
  if (p.stats.placed >= 10) w.unlockAch(p, 'constructor');
  if (p.stats.placed >= 50) w.unlockAch(p, 'no_permit');
  for (const q of p.quests) {
    QUESTS[q.id]?.objectives.forEach((o, k) => {
      if (o.type === 'place' && (o.kind === kind || o.kind === '*')) q.counters[k] = (q.counters[k] ?? 0) + 1;
    });
  }
  p.dirty = true;
  if (kind === 'tent') w.notice(p, `텐트를 쳤습니다! ${w.cfg.TentDecay ? `${w.cfg.TentUpgradeHours}시간 안에 작업대로 나무 100개를 넣어 집으로 업그레이드하세요.` : ''}`, 'good');
}

function pickupStruct(w: World, p: Player, id: number) {
  const s = w.structs.get(id);
  if (!s || !near(p, s.x, s.y, 110) || (s.room ?? 0) !== p.inside) return;
  if (s.pub) return w.notice(p, '공용 보트는 가방에 넣을 수 없어요. 누구나 탈 수 있어요.', 'bad');
  if (s.owner !== p.pid) return w.notice(p, '내 물건만 회수할 수 있습니다.', 'bad');
  if (s.house?.stage === 'house') return w.notice(p, '집은 회수할 수 없습니다.', 'bad');
  for (const o of w.structs.values()) if (o.stackOn === s.id) return w.notice(p, '위에 쌓인 물건부터 치우세요.', 'bad');
  if (hasRoom(s)) {
    // everything set up inside a tent's room comes along
    for (const o of [...w.structs.values()]) if (o.room === s.id) pickupInto(w, p, o);
    for (const o of w.players.values()) if (o.inside === s.id) exitRoom(w, o);
  }
  if (s.inv) for (const it of s.inv) if (it) w.give(p, it.id, it.n);
  if (s.show) w.give(p, s.show.fish, 1);
  if (s.vend) {
    for (const v of s.vend.sells) w.dropItem(s.x, s.y, v.stack, s.room);
    // the order money held, and the takings not yet collected
    p.mk += s.vend.escrow + (s.earned ?? 0);
  }
  if (s.kind === 'greenhouse') {
    // what is ripe in it, and every plant's seed
    for (const pl of s.plots ?? []) if (pl) uproot(w, p, pl);
  } else if (s.plots) for (const pl of s.plots) if (pl) w.dropItem(s.x, s.y, { id: 'seed_' + pl.seed, n: 1 }, s.room);
  if (s.kind !== 'crop' && s.kind !== 'matches') w.give(p, s.kind, 1);
  if (s.house && s.house.woodIn) w.give(p, 'wood', s.house.woodIn);
  w.removeStruct(s.id);
  p.dirty = true;
}

// ---------------------------------------------------------------- houses
const UPGRADES: Record<string, { name: string; cost: { id: string; n: number }[]; power?: PowerKind }> = {
  transmitter: { name: '전력 송신기', cost: [{ id: 'battery', n: 2 }, { id: 'bulb', n: 1 }, { id: 'metal_parts', n: 15 }] },
  solar: { name: '태양광 패널', cost: [{ id: 'solar_kit', n: 4 }, { id: 'metal_parts', n: 8 }, { id: 'bulb', n: 1 }], power: 'sustainable' },
  windmill: { name: '풍력 발전기', cost: [{ id: 'titanium_ingot', n: 3 }, { id: 'metal_parts', n: 12 }, { id: 'wood', n: 50 }], power: 'sustainable' },
  generator: { name: '대형 발전기', cost: [{ id: 'metal_parts', n: 20 }, { id: 'titanium_ingot', n: 5 }, { id: 'fuel', n: 2 }], power: 'fuel' },
  dark: { name: '어두운 바닥 인테리어', cost: [{ id: 'wood', n: 90 }, { id: 'metal_sheet', n: 30 }] },
  floor2: { name: '2층 (1층 계단으로 올라가는 2층 방, 1층도 넓어짐)', cost: [{ id: 'plank', n: 70 }, { id: 'bulb', n: 10 }] },
  shop: { name: '상점 (집 앞 카운터에서 16칸 판매)', cost: [{ id: 'plank', n: 40 }, { id: 'metal_parts', n: 10 }, { id: 'bulb', n: 2 }] },
};
export const HOUSE_UPGRADES = UPGRADES;
/** house paints; the first is the cabin's own blue siding */
export const HOUSE_COLORS = ['#2f6fb5', '#c0392b', '#8fd3c1', '#e8a0b4', '#f1c40f'];

function houseOp(w: World, p: Player, id: number, op: string, m: ActionMsg) {
  const h = w.structs.get(id);
  if (!h?.house) return;
  if (!w.canAccess(p, h)) return;
  // must be at a workbench in this claim, or at the house itself (or in it); its
  // power is set up from anywhere in the yard, the greenhouse and sauna there included
  const bench = nearStruct(w, p, ['workbench', 'adv_workbench'], 120);
  const host = p.inside ? w.structs.get(roomHome(p.inside)) : undefined;
  const atHouse = host?.id === h.id || (!p.inside && near(p, h.x, h.y, 140));
  const power = op === 'power' || op === 'fuel' || op === 'switch' || (op === 'upgrade' && (m.what === 'transmitter' || !!UPGRADES[str(m.what)]?.power));
  if (!atHouse && !(bench && inYard(h, bench)) && !(power && (host ? inYard(h, host) : near(p, h.x, h.y, CLAIM_RADIUS)))) return w.notice(p, '집 근처나 작업대에서 하세요.', 'bad');
  const hd = h.house;
  switch (op) {
    case 'deposit': {
      if (!bench) return w.notice(p, '나무는 작업대를 통해 넣어야 합니다.', 'bad');
      const have = count(p.inv, 'wood');
      let n = Math.min(have, Math.max(1, num(m.n, have)));
      if (hd.stage === 'tent') n = Math.min(n, 100 - hd.woodIn);
      else n = Math.min(n, 600 - hd.wood);
      if (n <= 0) return w.notice(p, have ? '더 넣을 수 없습니다.' : '나무가 없습니다.', 'bad');
      removeItem(p.inv, 'wood', n);
      if (hd.stage === 'tent') {
        hd.woodIn += n;
        if (hd.woodIn >= 100) {
          hd.stage = 'house';
          hd.wood = 60;
          h.hp = h.maxHp = STRUCT_HP.house;
          w.notice(p, '🏠 텐트가 집으로 업그레이드되었습니다! 색상과 PIN을 정하세요.', 'good');
          w.emitTo(p, { k: 'ui', ui: 'houseSetup', data: { id: h.id } });
          for (const q of p.quests) QUESTS[q.id]?.objectives.forEach((o, i) => o.type === 'house' && (q.counters[i] = 1));
        }
      } else hd.wood += n;
      break;
    }
    case 'color': {
      const c = str(m.color);
      if (!HOUSE_COLORS.includes(c)) return;
      if (hd.stage !== 'house' || h.owner !== p.pid) return;
      if (hd.colorSet) return w.notice(p, '집 색깔은 한 번 정하면 바꿀 수 없습니다.', 'bad');
      hd.color = c;
      hd.colorSet = true;
      break;
    }
    case 'pin': {
      const pin = str(m.pin);
      if (!/^\d{5}$/.test(pin)) return w.notice(p, 'PIN은 숫자 5자리입니다.', 'bad');
      if (h.owner !== p.pid) return;
      hd.pin = pin;
      w.notice(p, 'PIN을 설정했습니다. 이 번호를 아는 사람은 집에 들어올 수 있습니다.', 'good');
      break;
    }
    case 'share':
      if (h.owner !== p.pid) return;
      hd.shareTeam = !!m.on;
      break;
    case 'power': {
      const kind = str(m.path);
      if (kind !== 'sustainable' && kind !== 'fuel') return;
      if (!hd.transmitter) return w.notice(p, '전력 송신기를 먼저 설치하세요.', 'bad');
      if (!makesPower(hd, kind)) return w.notice(p, kind === 'fuel' ? '대형 발전기를 먼저 지으세요.' : '태양광 패널이나 풍력 발전기를 먼저 지으세요.', 'bad');
      choosePower(hd, kind, w.time);
      updatePower(w);
      break;
    }
    case 'switch': {
      // one electric thing, or every one of a kind, in this house's yard and rooms
      for (const s of w.structs.values()) {
        if (s.owner !== h.owner || !(s.kind in POWER_USE) || !inYard(h, s)) continue;
        if (m.sid !== undefined ? s.id !== num(m.sid) : s.kind !== str(m.kind)) continue;
        if (!!s.off === !m.on) continue;
        if (m.on) delete s.off;
        else s.off = true;
        w.updateStruct(s);
      }
      updatePower(w);
      break;
    }
    case 'upgrade': {
      const what = str(m.what);
      const u = UPGRADES[what];
      if (!u || hd.stage !== 'house') return;
      if (u.power && !hd.transmitter) return w.notice(p, '전력 송신기를 먼저 설치하세요.', 'bad');
      const flags: Record<string, boolean> = { transmitter: hd.transmitter, solar: hd.solar, windmill: hd.windmill, generator: hd.generator, dark: hd.darkFloor, floor2: hd.floors === 2, shop: !!hd.shop };
      // a shop whose counter is lost (not set up, not in the bag) gets a new one free
      if (what === 'shop' && hd.shop && !shopCounterOf(w, h) && !count(p.inv, 'shop_counter')) {
        giveCounter(w, p);
        w.notice(p, '상점 카운터를 다시 받았어요. 집 앞에 놓으세요.', 'good');
        break;
      }
      if (flags[what]) return w.notice(p, '이미 완료된 업그레이드입니다.', 'bad');
      // materials go in bit by bit (whatever the bag has, up to what is still
      // needed; one kind when it is named); the upgrade is built the moment the last of them is in
      const only = m.item === undefined ? '' : str(m.item);
      if (only && !u.cost.some((c) => c.id === only)) return;
      if (what === 'floor2') {
        // the second floor widens the house: the strips beside it must be clear
        const why = growProblem(w.map, w.structs.values(), (nid) => w.nodeAlive(nid), h);
        if (why) return w.notice(p, why, 'bad');
        const had = hd.paid?.[what] ?? {};
        const ends = u.cost.every((c) => (had[c.id] ?? 0) + (only && c.id !== only ? 0 : count(p.inv, c.id)) >= c.n);
        if (ends) {
          const big: Struct = { ...h, house: { ...hd, floors: 2 } };
          for (const o of w.players.values()) if (!o.dead && !o.inside && w.structBlocks(big, o.x, o.y, o.radius, null)) return w.notice(p, '집 옆에 사람이 서 있어서 2층을 올릴 수 없습니다.', 'bad');
          for (const c of w.creatures.values()) if (c.state !== 'dead' && w.structBlocks(big, c.x, c.y, 8, null)) return w.notice(p, '집 옆에 동물이 있어서 2층을 올릴 수 없습니다.', 'bad');
        }
      }
      const paid = ((hd.paid ??= {})[what] ??= {});
      let put = 0;
      for (const c of u.cost) {
        if (only && c.id !== only) continue;
        const n = Math.min(c.n - (paid[c.id] ?? 0), count(p.inv, c.id));
        if (n <= 0) continue;
        removeItem(p.inv, c.id, n);
        paid[c.id] = (paid[c.id] ?? 0) + n;
        put += n;
      }
      if (u.cost.some((c) => (paid[c.id] ?? 0) < c.n)) {
        if (!put) return w.notice(p, '넣을 재료가 가방에 없습니다.', 'bad');
        w.notice(p, `${u.name}: 재료를 넣었습니다. 다 채우면 바로 완성돼요.`, 'good');
        break;
      }
      delete hd.paid[what];
      if (!Object.keys(hd.paid).length) delete hd.paid;
      if (what === 'transmitter') hd.transmitter = true;
      if (what === 'solar') hd.solar = true;
      if (what === 'windmill') hd.windmill = true;
      if (what === 'generator') hd.generator = true;
      if (what === 'dark') hd.darkFloor = true;
      if (what === 'floor2') {
        hd.floors = 2;
      }
      if (what === 'shop') {
        hd.shop = true;
        giveCounter(w, p);
        w.notice(p, '🏪 상점 완료! 상점 카운터를 집 앞(내 구역 안)에 놓으면 손님이 집에 들어오지 않고 카운터에서 물건을 사요.', 'good');
        break;
      }
      let more = what === 'floor2' ? ' 1층 왼쪽 계단으로 2층에 올라갈 수 있어요.' : '';
      if (u.power) {
        // the first thing that makes power is used at once; one of the other kind waits to be picked
        if (hd.power === 'none' || !makesPower(hd, hd.power)) choosePower(hd, u.power, w.time);
        if (hd.power !== u.power) more = ` 전력 창에서 ${u.power === 'fuel' ? '연료' : '친환경'}로 바꾸면 켜져요.`;
      }
      if (u.power || what === 'transmitter') updatePower(w);
      w.notice(p, `${what === 'floor2' ? '2층' : u.name} 완료!${more}`, 'good');
      break;
    }
    case 'fuel': {
      if (!hd.generator) return;
      const n = Math.max(1, Math.min(count(p.inv, 'fuel'), num(m.n, 1)));
      if (!n || !removeItem(p.inv, 'fuel', n)) return w.notice(p, '연료가 없습니다.', 'bad');
      if (hd.power === 'fuel') hd.fuelUntil = Math.max(hd.fuelUntil, w.time) + n * GENERATOR_FUEL;
      else hd.fuelLeft = (hd.fuelLeft ?? 0) + n * GENERATOR_FUEL; // kept until it runs
      updatePower(w);
      w.emitNear(h.x, h.y, { k: 'fx', fx: 'gen_start', x: h.x, y: h.y });
      break;
    }
    default:
      return;
  }
  p.dirty = true;
  w.updateStruct(h);
  // (the power window draws itself from what it sees of the house)
  if (!m.self) w.emitTo(p, { k: 'ui', ui: 'struct', data: structView(w, p, bench ?? h) });
}

/** Seconds the big generator runs on one can of fuel. */
export const GENERATOR_FUEL = 3 * 3600;

/** Something is built that makes this kind of power. */
function makesPower(hd: HouseData, kind: PowerKind): boolean {
  return kind === 'fuel' ? hd.generator : hd.solar || hd.windmill;
}

/** The house shop's counter, set up in the house's claim. */
export function shopCounterOf(w: World, h: Struct): Struct | null {
  for (const o of w.structs.values()) if (o.kind === 'shop_counter' && !o.room && o.owner === h.owner && Math.hypot(o.x - h.x, o.y - h.y) <= CLAIM_RADIUS + 60) return o;
  return null;
}

/** Hand over a shop counter (at the feet when the bag is full). */
function giveCounter(w: World, p: Player) {
  if (room(p.inv, 'shop_counter') > 0) addItem(p.inv, 'shop_counter', 1);
  else w.dropItem(p.x, p.y, { id: 'shop_counter', n: 1 }, p.inside);
}

function enterPin(w: World, p: Player, id: number, pin: string, door = 0) {
  const h = w.structs.get(id);
  const d = door ? w.structs.get(door) : undefined;
  if (!h?.house || !near(p, (d ?? h).x, (d ?? h).y, 160)) return;
  if (!h.house.pin || h.house.pin !== pin) return w.notice(p, 'PIN이 틀렸습니다.', 'bad');
  if (!p.pins.includes(id)) p.pins.push(id);
  w.notice(p, '문이 열렸습니다.', 'good');
  p.dirty = true;
  // a locked door in the claim: open it; the house itself: go in
  if (d && d.kind === 'lock_door') toggleGate(w, p, d.id);
  else enterRoom(w, p, id);
}

/** Open or shut a fence gate (anyone) or a locked door (owner, team, or who knows the house PIN). */
function toggleGate(w: World, p: Player, id: number) {
  const s = w.structs.get(id);
  if (!s || (s.kind !== 'gate' && s.kind !== 'lock_door') || (s.room ?? 0) !== p.inside) return;
  if (!near(p, s.x, s.y, 90)) return;
  if (s.kind === 'lock_door' && !w.canAccess(p, s)) {
    const house = w.houseOf(s);
    if (house?.house?.pin) return w.emitTo(p, { k: 'ui', ui: 'pin', data: { id: house.id, owner: s.ownerName, door: s.id } });
    return w.notice(p, '잠긴 문입니다.', 'bad');
  }
  if (s.open) {
    // never shut on someone standing in the doorway (they would end up on top of it)
    const shut = { ...s, open: false };
    const room = s.room ?? 0;
    for (const o of w.players.values()) if (!o.dead && (o.inside ?? 0) === room && w.structBlocks(shut, o.x, o.y, o.radius, null)) return w.notice(p, '문 사이에 누가 서 있어서 닫을 수 없습니다.', 'bad');
    if (!room) for (const c of w.creatures.values()) if (w.structBlocks(shut, c.x, c.y, 8, null)) return w.notice(p, '문 사이에 동물이 있어서 닫을 수 없습니다.', 'bad');
  }
  s.open = !s.open;
  w.updateStruct(s);
  w.emitNear(s.x, s.y, { k: 'fx', fx: 'door', x: s.x, y: s.y, id: s.id });
}

// ---------------------------------------------------------------- rooms (inside tents, houses, greenhouses and saunas)
function enterRoom(w: World, p: Player, id: number) {
  const h = w.structs.get(id);
  if (!h || !hasRoom(h) || p.inside || p.inBoat || p.dead) return;
  const sh = structShape(h);
  const reach = sh && sh.type !== 'circle' ? Math.max(sh.w, sh.h) / 2 + 60 : 90;
  if (!near(p, h.x, h.y, reach)) return;
  if (!w.canAccess(p, h)) {
    if (h.house?.stage === 'house') return w.emitTo(p, { k: 'ui', ui: 'pin', data: { id: h.id, owner: h.ownerName } });
    return w.notice(p, `${h.ownerName}의 ${h.house ? '텐트' : ITEMS[h.kind].name}입니다.`, 'bad');
  }
  const R = roomRect(h);
  p.fishing = null;
  p.riding = false;
  p.inside = h.id;
  p.x = R.doorX;
  p.y = R.doorY - 8;
  p.face = -Math.PI / 2;
  p.dirty = true;
  if (h.kind === 'sauna') w.notice(p, '따뜻한 김이 몸을 감쌉니다. 기력이 차고, 나가도 최대 10분 동안 따뜻해요.', 'good');
  if (h.kind === 'greenhouse' && !h.plots?.some((x) => x)) w.notice(p, '화단에 다가가 씨앗을 심으세요. 한 번 심으면 수확해도 계속 다시 자랍니다.', 'good');
}

export function exitRoom(w: World, p: Player) {
  const h = w.structs.get(roomHome(p.inside));
  p.inside = 0;
  p.dirty = true;
  if (!h) return;
  const out = doorOutside(h);
  w.putOutside(p, out.x, out.y);
  const [dx, dy] = doorDir(h.rot);
  p.face = Math.atan2(dy, dx);
}

/** The nearest free spot just beside a piece being put down in a room, for the one putting it there to step to. */
function stepAside(w: World, p: Player, s: Struct): { x: number; y: number } | null {
  const f = footprint(s);
  const r = p.radius + 1;
  const spots = [{ x: f.x0 - r, y: p.y }, { x: f.x1 + r, y: p.y }, { x: p.x, y: f.y0 - r }, { x: p.x, y: f.y1 + r }]
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  for (const c of spots) {
    if (Math.hypot(c.x - p.x, c.y - p.y) > 60) continue;
    if (!w.blocked(c.x, c.y, p.radius, p) && !w.structBlocks(s, c.x, c.y, p.radius, null)) return c;
  }
  return null;
}

/** Furniture placed inside the room the player is in. */
function placeInRoom(w: World, p: Player, i: number, x: number, y: number, rot: number, under: Struct | null = null) {
  const s = p.inv[i]!;
  const kind = ITEMS[s.id].place!;
  const h = w.structs.get(roomHome(p.inside));
  if (!h?.house) return;
  if (!w.canAccess(p, h)) return w.notice(p, '다른 사람의 집에는 설치할 수 없습니다.', 'bad');
  const room = p.inside; // this floor's room
  const probe: Struct = { id: 0, kind, x, y, rot, owner: p.pid, ownerName: p.name, team: p.team, hp: 1, maxHp: 1, room };
  let aside: { x: number; y: number } | null = null;
  for (const o of w.players.values()) {
    if (o.dead || o.inside !== room || !w.structBlocks(probe, o.x, o.y, o.radius, null)) continue;
    // putting it right in front of me (against a wall): I step back out of its way
    if (o === p && !under && (aside = stepAside(w, p, probe))) continue;
    return w.notice(p, '사람이 서 있는 곳에는 설치할 수 없습니다.', 'bad');
  }
  if (aside) {
    p.x = aside.x;
    p.y = aside.y;
  }
  removeItem(p.inv, s.id, 1);
  const hp = STRUCT_HP[kind] ?? 100;
  const st: Struct = { id: w.newId(), kind, x, y, rot, owner: p.pid, ownerName: p.name, team: p.team, hp, maxHp: hp, room };
  if (under) {
    st.lift = structTop(under);
    st.stackOn = under.id;
  }
  if (kind === 'container') st.inv = emptySlots(12);
  if (kind === 'cabinet') st.inv = emptySlots(20);
  if (kind === 'planter') st.plots = [null, null, null, null];
  if (kind === 'slab_planter') st.plots = [null, null];
  if (kind === 'portable_gen') st.fuelUntil = 0;
  if (kind === 'sign') st.text = '';
  w.addStruct(st);
  p.stats.placed = (p.stats.placed ?? 0) + 1;
  if (p.stats.placed >= 10) w.unlockAch(p, 'constructor');
  for (const q of p.quests) {
    QUESTS[q.id]?.objectives.forEach((o, k) => {
      if (o.type === 'place' && (o.kind === kind || o.kind === '*')) q.counters[k] = (q.counters[k] ?? 0) + 1;
    });
  }
  p.dirty = true;
  if (NEAR_TENT.has(kind) && h.house.stage === 'tent') w.notice(p, '작업대를 설치했습니다! 작업대에서 나무 100개를 넣으면 집이 됩니다.', 'good');
}

/** Give a placed thing back (with what it holds) without the usual checks. */
function pickupInto(w: World, p: Player, s: Struct) {
  if (s.inv) for (const it of s.inv) if (it) w.give(p, it.id, it.n);
  if (s.show) w.give(p, s.show.fish, 1);
  if (s.plots) for (const pl of s.plots) if (pl) w.give(p, 'seed_' + pl.seed, 1);
  if (s.kind !== 'crop') w.give(p, s.kind, 1);
  w.removeStruct(s.id);
}

// ---------------------------------------------------------------- farming
function wateredAt(w: World, x: number, y: number): boolean {
  if (nearWater(w, x, y, 3)) return true;
  for (const id of w.gridQuery(w.structGrid, x, y, 140)) {
    const s = w.structs.get(id);
    if (s && (s.kind === 'sprinkler' || s.kind === 'elec_well') && s.powered && Math.hypot(s.x - x, s.y - y) < 130) return true;
  }
  return false;
}

export function plotReady(w: World, s: Struct, pl: { plantedAt: number; grow: number }): boolean {
  return w.time - pl.plantedAt >= pl.grow;
}

function plantGround(w: World, p: Player, i: number) {
  const s = p.inv[i];
  if (!s) return;
  const plant = ITEMS[s.id].seed!;
  const x = p.x + Math.cos(p.face) * 20;
  const y = p.y + Math.sin(p.face) * 20;
  const t = w.tileAt(x, y);
  if (![T.GRASS, T.FOREST, T.AUTUMN, T.SAND, T.SWAMP, T.SNOW].includes(t)) return w.notice(p, '흙이 있는 곳에 심으세요.', 'bad');
  if (w.biomeAt(x, y) === Biome.COLD) return w.notice(p, '추운 곳에서는 화분이나 온실이 필요합니다.', 'bad');
  if (w.townAt(x, y)) return w.notice(p, '마을 안에는 심을 수 없습니다.', 'bad');
  if (foreignClaim(w, p, x, y)) return w.notice(p, '다른 사람의 구역입니다.', 'bad');
  for (const id of w.gridQuery(w.structGrid, x, y, 30)) {
    const o = w.structs.get(id);
    if (o && o.kind === 'crop' && Math.hypot(o.x - x, o.y - y) < 22) return w.notice(p, '너무 붙어 있습니다.', 'bad');
  }
  removeItem(p.inv, s.id, 1);
  const st: Struct = {
    id: w.newId(), kind: 'crop', x, y, rot: 0, owner: p.pid, ownerName: p.name, team: p.team, hp: 10, maxHp: 10,
    plots: [{ seed: plant, plantedAt: w.time, grow: growTimeFor(plant) * (wateredAt(w, x, y) ? 0.75 : 1) }],
  };
  w.addStruct(st);
  afterPlant(w, p);
}

/** A seed used from the bag indoors: it goes into the greenhouse's nearest free plot. */
function plantInside(w: World, p: Player, i: number) {
  const s = w.structs.get(roomHome(p.inside));
  if (s?.kind !== 'greenhouse' || !s.plots) return w.notice(p, '방 안에서는 화분에 심으세요.', 'bad');
  const far = (k: number) => {
    const c = plotSpot(s, k);
    return Math.hypot(c.x - p.x, c.y - p.y);
  };
  const free = s.plots.map((_, k) => k).filter((k) => !s.plots![k]).sort((a, b) => far(a) - far(b));
  if (!free.length) return w.notice(p, '빈 칸이 없습니다.', 'bad');
  plantInPlanter(w, p, s.id, free[0], i);
}

/** Count what was planted (a plant pulled up again takes itself back off the count: n -1). */
function afterPlant(w: World, p: Player, n = 1) {
  p.stats.planted = Math.max(0, (p.stats.planted ?? 0) + n);
  if (n > 0) w.unlockAch(p, 'plant');
  for (const q of p.quests) QUESTS[q.id]?.objectives.forEach((o, k) => o.type === 'plant' && (q.counters[k] = Math.max(0, (q.counters[k] ?? 0) + n)));
  p.dirty = true;
}

/** At a planter, or anywhere inside the greenhouse. */
function atPlots(p: Player, s: Struct): boolean {
  return s.kind === 'greenhouse' ? p.inside === s.id : near(p, s.x, s.y, 110);
}

/** What comes off one ripe plant. */
function cropOf(w: World, p: Player, pl: Plot): number {
  const n = pl.n ?? w.rng.int(2, 3);
  return w.rng.chance(p.hatFx('harvest', 0)) ? n * 2 : n;
}

/** Take a plant out of a greenhouse: what is ripe on it, and its seed back. */
function uproot(w: World, p: Player, pl: Plot) {
  if (w.time - pl.plantedAt >= pl.grow) w.give(p, pl.seed, cropOf(w, p, pl));
  w.give(p, 'seed_' + pl.seed, 1);
  afterPlant(w, p, -1);
}

function plantInPlanter(w: World, p: Player, id: number, plot: number, slot: number) {
  const s = w.structs.get(id);
  const it = p.inv[slot];
  if (!s?.plots || !it || !atPlots(p, s) || !w.canAccess(p, s)) return;
  const seed = ITEMS[it.id]?.seed;
  if (!seed) return w.notice(p, '씨앗이 아닙니다.', 'bad');
  if (plot < 0 || plot >= s.plots.length || s.plots[plot]) return;
  removeItem(p.inv, it.id, 1);
  // planters near water grow twice as fast; a greenhouse does with power
  const house = s.kind === 'greenhouse';
  const grow = house ? greenhouseGrow(seed, !!s.powered) : growTimeFor(seed) * (wateredAt(w, s.x, s.y) ? 0.5 : 1);
  s.plots[plot] = { seed, plantedAt: w.time, grow };
  w.updateStruct(s);
  afterPlant(w, p);
  w.emitNear(s.x, s.y, { k: 'fx', fx: 'plant', x: s.x, y: s.y });
  if (!house) w.emitTo(p, { k: 'ui', ui: 'struct', data: structView(w, p, s) });
}

function harvest(w: World, p: Player, id: number, plot: number) {
  const s = w.structs.get(id);
  if (!s?.plots || !atPlots(p, s)) return;
  if (s.owner !== p.pid && !w.canAccess(p, s) && s.kind !== 'crop') return;
  const pl = s.plots[plot] ?? null;
  if (!pl) return;
  if (!plotReady(w, s, pl)) return w.notice(p, `아직 자라는 중입니다. (${Math.ceil(pl.grow - (w.time - pl.plantedAt))}초)`, 'bad');
  w.give(p, pl.seed, cropOf(w, p, pl));
  if (ITEMS[pl.seed].cat === 'berry') w.unlockAch(p, 'berry');
  if (ITEMS[pl.seed].cat === 'berry' || s.kind === 'greenhouse') {
    pl.plantedAt = w.time; // bushes, and everything in a greenhouse, grow again
    pl.cut = true;
    delete pl.n;
  } else {
    s.plots[plot] = null;
  }
  if (s.kind === 'crop' && s.plots.every((x) => !x)) w.removeStruct(s.id);
  else w.updateStruct(s);
  p.dirty = true;
  if (s.kind === 'greenhouse') w.emitNear(p.x, p.y, { k: 'fx', fx: 'pick', x: p.x, y: p.y });
  else if (s.kind !== 'crop' && w.structs.has(s.id)) w.emitTo(p, { k: 'ui', ui: 'struct', data: structView(w, p, s) });
}

/** The character acts out an emote (it stops when they move or use something). */
function startEmote(w: World, p: Player, id: string) {
  const def = EMOTE_BY_ID[id];
  if (!def || p.dead || p.inBoat || p.riding || p.swimming || p.fishing) return;
  if (def.rare && !p.cosmetics.has(def.id)) return w.notice(p, '상점에서 구매한 레어 모션만 쓸 수 있습니다.', 'bad');
  // on a sauna's bench one sits with the back to the wall
  if (def.id === 'sit' && benchHeight(w.saunaOf(p), p.x, p.y)) p.face = Math.PI / 2;
  p.emote = def.id;
  p.emoteSeq = (p.emoteSeq + 1) % 100;
  p.emoteUntil = w.time + (def.loop ? EMOTE_LOOP_MAX : def.dur);
}

function gatherNode(w: World, p: Player, id: number) {
  const n = w.map.nodes[id - 1];
  if (!n || !w.nodeAlive(id) || !near(p, n.x, n.y, 70)) return;
  const k = NODE_KINDS[n.kind];
  if (k?.fruit) return pickFruit(w, p, id);
  if (!k || k.tool !== 'hand' || !k.item) return;
  let amount = w.rng.int(k.min ?? 1, k.max ?? 1);
  if (w.rng.chance(p.hatFx('harvest', 0))) amount *= 2;
  w.give(p, k.item, amount);
  // (a pearl oyster now and then holds a pearl)
  if (k.extra && w.rng.chance(k.extra.p)) w.give(p, k.extra.item, w.rng.int(k.extra.min, k.extra.max));
  w.nodeDownUntil.set(id, w.time + k.regrow);
  w.emitAll({ k: 'node', id, up: false });
  if (ITEMS[k.item]?.cat === 'berry') w.unlockAch(p, 'berry');
  w.emitNear(n.x, n.y, { k: 'fx', fx: 'pick', x: n.x, y: n.y });
  p.dirty = true;
}


/** Pick one fruit off a living fruit tree; the tree stays and fills up
 * again a while after the last pick. */
function pickFruit(w: World, p: Player, id: number) {
  const n = w.map.nodes[id - 1];
  const f = NODE_KINDS[n.kind].fruit!;
  const left = w.fruitLeft(id);
  if (left <= 0) return w.notice(p, '아직 열매가 다시 열리지 않았습니다.', 'bad');
  w.give(p, f.item, w.rng.chance(p.hatFx('harvest', 0)) ? 2 : 1);
  w.fruitTaken.set(id, { n: fruitPicks(id, n.kind) - left + 1, until: w.time + f.regrow });
  w.emitAll({ k: 'fruit', id, left: left - 1 });
  w.emitNear(n.x, n.y, { k: 'fx', fx: 'pick', x: n.x, y: n.y });
  p.dirty = true;
}

/** In a greenhouse, over all its plots at once: sow the free ones, take what is ripe; or pull one plant up. */
function greenhouseOp(w: World, p: Player, id: number, op: string, m: ActionMsg) {
  const s = w.structs.get(id);
  if (s?.kind !== 'greenhouse' || !s.plots || !atPlots(p, s) || !w.canAccess(p, s)) return;
  if (op === 'plantAll') {
    const it = p.inv[num(m.slot, -1)];
    const seed = it && ITEMS[it.id]?.seed;
    if (!it || !seed) return;
    const bag = it.id;
    let n = 0;
    for (let i = 0; i < s.plots.length; i++) {
      if (s.plots[i] || !removeItem(p.inv, bag, 1)) continue;
      s.plots[i] = { seed, plantedAt: w.time, grow: greenhouseGrow(seed, !!s.powered) };
      n++;
    }
    if (!n) return w.notice(p, '빈 칸이 없습니다.', 'bad');
    afterPlant(w, p, n);
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'plant', x: p.x, y: p.y });
  } else if (op === 'harvestAll') {
    let n = 0;
    for (const pl of s.plots) {
      if (!pl || !plotReady(w, s, pl)) continue;
      w.give(p, pl.seed, cropOf(w, p, pl));
      if (ITEMS[pl.seed].cat === 'berry') w.unlockAch(p, 'berry');
      pl.plantedAt = w.time;
      pl.cut = true;
      delete pl.n;
      n++;
    }
    if (!n) return w.notice(p, '아직 수확할 것이 없습니다.', 'bad');
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'pick', x: p.x, y: p.y });
  } else if (op === 'pull') {
    const i = num(m.plot, -1);
    const pl = s.plots[i];
    if (!pl) return;
    s.plots[i] = null;
    uproot(w, p, pl);
  } else return;
  p.dirty = true;
  w.updateStruct(s);
}

/** Fish tanks and mounts hold one caught fish each. */
export const FISH_SHOWS = new Set(['fish_tank', 'fish_mount']);
const FISH_IDS = new Set(FISH.map((f) => f.id));

/**
 * A fish display: put a fish from the bag in (it carries the putter's record
 * for that kind, if they have one), or take it back out.
 */
function showOp(w: World, p: Player, id: number, op: string, m: ActionMsg) {
  const s = w.structs.get(id);
  if (!s || !FISH_SHOWS.has(s.kind) || !near(p, s.x, s.y, 120) || !w.canAccess(p, s)) return;
  if (op === 'put') {
    const it = p.inv[num(m.slot, -1)];
    if (!it || !FISH_IDS.has(it.id)) return w.notice(p, '물고기만 넣을 수 있습니다.', 'bad');
    if (s.show) return w.notice(p, '이미 물고기가 들어 있습니다. 먼저 꺼내세요.', 'bad');
    removeItem(p.inv, it.id, 1);
    const best = p.fishBest[it.id];
    s.show = { fish: it.id, pid: p.pid, ...(best ? { cm: best.cm, g: best.g } : {}) };
  } else if (op === 'take') {
    if (!s.show) return;
    w.give(p, s.show.fish, 1);
    delete s.show;
  } else return;
  p.dirty = true;
  w.updateStruct(s);
  w.emitTo(p, { k: 'ui', ui: 'struct', data: structView(w, p, s) });
}

// ---------------------------------------------------------------- fishing
/**
 * Keep a catch in my records and the island's. A first catch of a kind just
 * sets the record; beating one is news: the island's is told to everyone.
 */
export function fishRecords(w: World, p: Player, fish: string, size: FishSize): 'me' | 'island' | undefined {
  const mine = p.fishBest[fish];
  if (!beats(size, mine)) return undefined;
  p.fishBest[fish] = { cm: size.cm, g: size.g };
  // the fish this player has on show follow their new record
  for (const s of w.structs.values()) {
    if (s.show?.fish !== fish || s.show.pid !== p.pid) continue;
    s.show.cm = size.cm;
    s.show.g = size.g;
    w.updateStruct(s);
  }
  const rec = w.fishRec[fish];
  if (!beats(size, rec)) return mine ? 'me' : undefined;
  w.fishRec[fish] = { cm: size.cm, g: size.g, pid: p.pid, name: p.name };
  w.emitAll({ k: 'fishrec', fish, rec: w.fishRec[fish] });
  if (!rec) return mine ? 'me' : undefined;
  const name = ITEMS[fish]?.name ?? fish;
  w.noticeAll(`🏆 ${p.name} 님이 ${name} 섬 기록을 세웠어요! ${fmtSize(size)}`, 'event');
  return 'island';
}

const RARITY_W: Record<Rarity, number> = { common: 60, rare: 26, epic: 11, legendary: 3 };

function fishCast(w: World, p: Player, spotId: number) {
  const rod = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
  if (!rod?.rod) return w.notice(p, '낚싯대를 손에 들어야 합니다.', 'bad');
  if (p.fishing) return;
  const spot = w.map.fishSpots.find((f) => f.id === spotId);
  if (!spot) return;
  if (Math.hypot(spot.x - p.x, spot.y - p.y) > rod.rod.range + 20) return w.notice(p, '낚시터가 너무 멉니다.', 'bad');
  if (p.swimming) return w.notice(p, '헤엄치면서는 낚시할 수 없어요. 물가나 보트에서 던지세요.', 'bad');
  const left = w.fishLeft.get(spot.id) ?? FISH_SPOT_MAX;
  if (left <= 0 && !rod.rod.noDeplete) return w.notice(p, '이 낚시터에는 물고기가 없습니다. 잠시 후 다시 오세요.', 'bad');
  // some fish bite only at night, in the rain or in the snow
  const sky = fishSky(spot.table, w.isNight(), w.weather);
  const table = FISH_TABLES[spot.table].filter((id) => fishBites(id, sky));
  // blueberry jam: x1.6 on the better fish; blueberry bait: x1.5 (about +10 percentage points);
  // the middle of the lake (only by boat) is a little better too
  const luck = (p.hasBuff('fish_luck', w.time) ? 1.6 : 1) * (p.hasBuff('bait', w.time) ? 1.5 : 1) * (TABLE_LUCK[spot.table] ?? 1);
  // a worm, shrimp or squid bait: its own fish bite twice as often
  const liked = Object.values(BAITS).find((b) => b.fish && p.hasBuff(b.buff, w.time))?.fish;
  const fish = w.rng.weighted(
    table.map((id) => {
      const r = FISH.find((f) => f.id === id)!.rarity;
      return { w: RARITY_W[r] * (r === 'common' ? 1 : luck) * (liked?.includes(id) ? BAIT_PULL : 1), v: id };
    }),
  );
  const rarity = FISH.find((f) => f.id === fish)!.rarity;
  const speed = rod.rod.speed * p.hatFx('fishSpeed', 1);
  const fight = FISH_FIGHT[rarity];
  p.fishing = {
    // fish bite sooner in the rain
    spot: spot.id, phase: 'wait', t: w.time + (w.rng.range(3, 8) / speed) * (w.weather === 'rain' ? 0.65 : 1), progress: 0, fish,
    // fighters lose less on their own: the pulling is the hard part
    decay: { common: 10, rare: 14, epic: 19, legendary: 25 }[rarity] * (fight ? FIGHT.decayK : 1),
    fight,
  };
  p.face = Math.atan2(spot.y - p.y, spot.x - p.x);
  p.dirty = true;
  w.emitNear(p.x, p.y, { k: 'fx', fx: 'cast', x: spot.x, y: spot.y, id: p.id });
}

function reel(w: World, p: Player) {
  const f = p.fishing;
  if (!f) return;
  const rod = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
  if (f.phase === 'wait') return;
  if (f.phase === 'bite') {
    f.phase = 'reel';
    f.progress = 30;
    f.t = w.time + (f.fight ? FIGHT.time : 10);
    if (f.fight) {
      f.tension = 30;
      f.nextSurge = w.time + w.rng.range(1.2, 2.2);
    }
    p.dirty = true;
    return;
  }
  const speed = (rod?.rod?.speed ?? 1) * p.hatFx('fishSpeed', 1);
  if (f.fight) {
    // reeling a fighter pulls the line tight; reeling while it pulls, even more so
    const pulling = (f.surge ?? 0) > w.time;
    f.tension = (f.tension ?? 0) + (pulling ? FIGHT.tapPulling : FIGHT.tap);
    if (f.tension >= 100) {
      p.fishing = null;
      p.dirty = true;
      w.notice(p, '줄이 끊어졌어요! 물고기가 당길 때는 잠깐 멈추세요.', 'bad');
      w.emitNear(p.x, p.y, { k: 'fx', fx: 'snap', x: p.x, y: p.y, id: p.id });
      return;
    }
    const inZone = f.tension >= FIGHT.zone[0] && f.tension <= FIGHT.zone[1];
    f.progress += (pulling ? FIGHT.gainPulling : inZone ? FIGHT.gain : FIGHT.gainOut) * speed;
  } else f.progress += 9 * speed;
  w.changeEnergy(p, -0.04, 'drain');
  if (f.progress >= 100) {
    const spot = w.map.fishSpots.find((s) => s.id === f.spot);
    p.fishing = null;
    // a kind landed before gets a short line on screen, not the big card
    const def = ITEMS[f.fish];
    const again = !!p.fishBest[f.fish] || !!(def?.comp && def.comp !== 'blueprint' && p.comp[def.comp].includes(f.fish));
    w.give(p, f.fish, 1);
    p.stats.fish = (p.stats.fish ?? 0) + 1;
    w.unlockAch(p, 'first_fish');
    for (const q of p.quests) QUESTS[q.id]?.objectives.forEach((o, k) => o.type === 'catch' && (q.counters[k] = (q.counters[k] ?? 0) + 1));
    const size = rollFishSize(f.fish, w.rng.float(), w.rng.float(), w.rng.float());
    w.emitTo(p, { k: 'catch', fish: f.fish, cm: size.cm, g: size.g, best: fishRecords(w, p, f.fish, size), again: again || undefined });
    if (spot?.table === 'contest') {
      // it scores only once it's handed in to the host
      contestNote(p, f.fish);
      const row = FISH.find((x) => x.id === f.fish);
      w.notice(p, `대회 물고기! 대회 진행자에게 제출하면 +${row ? CONTEST_POINTS[row.rarity] : 0}점`, 'good');
    }
    w.emitNear(p.x, p.y, { k: 'fx', fx: 'splash', x: spot?.x ?? p.x, y: spot?.y ?? p.y });
    if (spot && !rod?.rod?.noDeplete) {
      const left = Math.max(0, (w.fishLeft.get(spot.id) ?? FISH_SPOT_MAX) - 1);
      w.fishLeft.set(spot.id, left);
      if (!w.fishRegenAt.has(spot.id)) w.fishRegenAt.set(spot.id, w.time + FISH_SPOT_REGEN);
      w.emitAll({ k: 'fishspot', id: spot.id, left });
    }
  }
  p.dirty = true;
}

// ---------------------------------------------------------------- the weekly fishing contest
function contestOp(w: World, p: Player, op: string, m: ActionMsg) {
  const shop = str(m.shop);
  const def = findShopAt(w, p, shop, num(m.x), num(m.y));
  if (!def || def.special !== 'contest') return;
  if (op === 'submit') {
    const r = contestSubmit(w, p, (id) => count(p.inv, id), (id, n) => removeItem(p.inv, id, n));
    if (!r) {
      w.notice(p, '제출할 대회 물고기가 없습니다. 대회장 호수에서 잡은 물고기만 제출할 수 있어요.', 'bad');
    } else {
      p.dirty = true;
      w.notice(p, `대회 제출: 물고기 ${r.fish}마리 +${r.points}점 · 이번 주 ${r.score}점 (${r.rank}위)`, 'good');
    }
  } else if (op === 'claim') {
    const c = contestClaimable(w, p);
    if (!c) return w.notice(p, '받을 보상이 없습니다.', 'bad');
    for (const it of c.prize.items) if (room(p.inv, it.id) < it.n) return w.notice(p, '가방에 빈 칸이 없습니다.', 'bad');
    p.contestClaimed = c.week;
    p.mk += c.prize.mk;
    for (const it of c.prize.items) w.give(p, it.id, it.n);
    p.dirty = true;
    w.notice(p, `지난주 ${c.rank}위 보상: +${c.prize.mk.toLocaleString('ko-KR')}mk` + (c.prize.items.length ? ` · ${c.prize.items.map((it) => `${ITEMS[it.id].name} ${it.n}개`).join(', ')}` : ''), 'good');
  }
  openShop(w, p, shop, num(m.x), num(m.y));
}

// ---------------------------------------------------------------- the players' request board
function boardOp(w: World, p: Player, op: string, m: ActionMsg) {
  const shop = str(m.shop);
  const def = findShopAt(w, p, shop, num(m.x), num(m.y));
  if (!def || def.special !== 'board') return;
  let r;
  if (op === 'post') r = boardPost(w.board, p, str(m.rk) === 'buy' ? 'buy' : 'deliver', str(m.item), num(m.n), num(m.mk));
  else if (op === 'fill') r = boardFill(w.board, p, num(m.id), num(m.n));
  else if (op === 'cancel') r = boardCancel(w.board, p, num(m.id));
  else if (op === 'collect') r = boardCollect(w.board, p);
  if (r) {
    w.notice(p, r.text, r.ok ? 'good' : 'bad');
    if (r.ok) p.dirty = true;
    // the poster hears about it, wherever they are
    const req = r.ok && op === 'fill' ? r.req : undefined;
    if (req) {
      const owner = [...w.players.values()].find((o) => o.pid === req.pid);
      if (owner) w.notice(owner, req.closed === 'done' ? `의뢰 완료: ${p.name} 님이 ${itemLabel(req.item, req.n)}를 모두 가져왔습니다. 게시판에서 받아 가세요.` : `${p.name} 님이 의뢰한 ${itemLabel(req.item, req.filled)}를 팔았습니다 (${req.filled}/${req.n}). 게시판에서 받아 가세요.`, 'good');
    }
  }
  openShop(w, p, shop, num(m.x), num(m.y));
}

// ---------------------------------------------------------------- the auction board
function auctionOp(w: World, p: Player, op: string, m: ActionMsg) {
  const shop = str(m.shop);
  const def = findShopAt(w, p, shop, num(m.x), num(m.y));
  if (!def || def.special !== 'auction') return;
  let r: AuctionResult | undefined;
  if (op === 'post') r = auctionPost(w.auction, p, num(m.slot), num(m.n), num(m.start), num(m.buyout), num(m.hours));
  else if (op === 'bid') r = auctionBid(w.auction, p, num(m.id), num(m.mk));
  else if (op === 'cancel') r = auctionCancel(w.auction, p, num(m.id));
  else if (op === 'collect') r = auctionCollect(w.auction, p);
  if (r) {
    w.notice(p, r.text, r.ok ? 'good' : 'bad');
    if (r.ok) p.dirty = true;
    // the bid that was beaten goes straight back to its owner, or waits in the board while they are away
    if (r.refund) {
      const back = r.refund;
      const o = [...w.players.values()].find((x) => x.pid === back.pid);
      const what = r.auc ? itemLabel(r.auc.item, r.auc.n) : '';
      if (o) {
        o.mk += back.mk;
        o.dirty = true;
        w.notice(o, `경매: ${p.name} 님이 더 높게 입찰했습니다 (${what}). 입찰한 ${back.mk.toLocaleString('ko-KR')}mk를 돌려받았습니다.`, 'info');
      } else stash(w.auction, back.pid, back.mk);
    }
    // bought out: the seller hears about it now
    if (r.ended) w.auctionTold(r.ended, p.pid);
  }
  openShop(w, p, shop, num(m.x), num(m.y));
}

// ---------------------------------------------------------------- quests
/** Does this shop or person give out the quest? Someone you are sent to find only hears the report. */
function givesQuest(def: ShopDef | undefined, id: string): boolean {
  return !!def?.quests?.includes(id) && !QUESTS[id]?.objectives.some((o) => o.type === 'talk' && o.npc === def.id);
}

function questOffers(w: World, p: Player, def: ShopDef) {
  return (def.quests ?? [])
    .filter((id) => QUESTS[id] && !p.questsDone.includes(id) && (givesQuest(def, id) || p.quests.some((q) => q.id === id)))
    .map((id) => ({ id, active: p.quests.some((q) => q.id === id), done: questComplete(w, p, id) }));
}

export function objectiveValue(w: World | null, p: { inv: Slot[]; comp: Record<CompendiumCat, string[]>; quests: { id: string; counters: Record<string, number> }[]; equip: Equip }, qid: string, i: number, o: Objective, compPct: (cat: CompendiumCat) => number): { cur: number; need: number } {
  const q = p.quests.find((x) => x.id === qid);
  const c = q?.counters[i] ?? 0;
  switch (o.type) {
    case 'have': {
      const inEquip = Object.values(p.equip).reduce((n, s) => n + (s && s.id === o.id ? s.n : 0), 0);
      return { cur: Math.min(o.n, count(p.inv, o.id) + inEquip), need: o.n };
    }
    case 'comp':
      return { cur: Math.min(o.pct, compPct(o.cat)), need: o.pct };
    case 'kill':
      return { cur: Math.min(o.n, c), need: o.n };
    case 'catch':
    case 'plant':
      return { cur: Math.min(o.n, c), need: o.n };
    case 'place':
      return { cur: Math.min(o.n ?? 1, c), need: o.n ?? 1 };
    default:
      return { cur: Math.min(1, c), need: 1 };
  }
}

function questComplete(w: World, p: Player, id: string): boolean {
  const def = QUESTS[id];
  if (!def || !p.quests.some((q) => q.id === id)) return false;
  return def.objectives.every((o, i) => {
    const v = objectiveValue(w, p, id, i, o, (cat) => w.compPct(p, cat));
    return v.cur >= v.need;
  });
}

function questOp(w: World, p: Player, op: string, id: string, m: ActionMsg) {
  const def = QUESTS[id];
  if (!def) return;
  // must talk to a giver (NPC or vending machine with this quest)
  const giverNear = w.map.npcs.some((n) => (op === 'accept' ? givesQuest(SHOPS[n.shop], id) : SHOPS[n.shop]?.quests?.includes(id)) && near(p, n.x, n.y, 120));
  if (!giverNear) return;
  if (op === 'accept') {
    if (p.questsDone.includes(id) || p.quests.some((q) => q.id === id)) return;
    p.quests.push({ id, counters: {} });
    w.notice(p, `퀘스트 수락: ${def.name}`, 'good');
  } else if (op === 'turnin') {
    if (!questComplete(w, p, id)) return w.notice(p, '아직 목표를 다 채우지 못했습니다.', 'bad');
    for (const o of def.objectives) if (o.type === 'have' && o.consume) removeItem(p.inv, o.id, o.n);
    p.quests = p.quests.filter((q) => q.id !== id);
    p.questsDone.push(id);
    for (const r of def.reward.items ?? []) w.give(p, r.id, r.n);
    if (def.reward.mk) p.mk += def.reward.mk;
    if (def.reward.unlock && !p.unlocks.includes(def.reward.unlock)) p.unlocks.push(def.reward.unlock);
    // what it gave, said here: item pop-ups are not drawn over the open quest window
    const got = [...(def.reward.items ?? []).map((r) => `${ITEMS[r.id]?.name ?? r.id} ${r.n}개`), ...(def.reward.mk ? [`${def.reward.mk.toLocaleString('ko-KR')}mk`] : [])];
    w.notice(p, `퀘스트 완료: ${def.name}!` + (got.length ? ` 보상: ${got.join(', ')}` : ''), 'good');
    w.emitTo(p, { k: 'fx', fx: 'quest', x: p.x, y: p.y });
  }
  p.dirty = true;
  const giver = w.map.npcs.find((n) => SHOPS[n.shop]?.quests?.includes(id) && near(p, n.x, n.y, 120));
  if (giver) openShop(w, p, giver.shop, giver.x, giver.y);
  void m;
}

function researchTable(w: World, p: Player, i: number) {
  const t = w.map.researchTables[i];
  if (!t || !near(p, t.x, t.y, 90)) return;
  if (!p.quests.some((q) => q.id.startsWith('papers_'))) return w.notice(p, '연구 퀘스트를 진행 중일 때만 문서를 얻을 수 있습니다.', 'bad');
  const key = 'table:' + p.pid + ':' + i;
  const last = w.misc.get(key) ?? -9999;
  if (w.time - last < 600) return w.notice(p, '이미 조사한 탁자입니다. 나중에 다시 오세요.', 'bad');
  w.misc.set(key, w.time);
  w.give(p, 'research_doc', 1);
  w.notice(p, '연구 문서를 찾았습니다!', 'good');
}

export function onEnterRegion(w: World, p: Player, region: string) {
  if (!p.visited.includes(region)) p.visited.push(region);
  for (const q of p.quests) {
    QUESTS[q.id]?.objectives.forEach((o, i) => {
      if (o.type === 'visit' && o.loc === region) {
        q.counters[i] = 1;
        p.dirty = true;
      }
    });
  }
  const r = w.map.regions.find((x) => x.id === region);
  if (r) w.emitTo(p, { k: 'notice', text: `📍 ${r.name}`, kind: 'info', tag: 'region' });
}

export function checkAchievements(w: World, p: Player) {
  if (p.mk >= 5000) w.unlockAch(p, 'mk5k');
  if (p.mk >= 10000) w.unlockAch(p, 'mk10k');
  if (p.mk >= 20000) w.unlockAch(p, 'mk20k');
  const hat = p.equip.hat?.id;
  if (hat === 'hat_fishing' && w.compPct(p, 'fish') >= 100) w.unlockAch(p, 'fish_master');
  if (hat === 'hat_hunting' && w.compPct(p, 'trophy') >= 100) w.unlockAch(p, 'hunt_master');
  if (hat === 'hat_farming' && w.compPct(p, 'plant') >= 100) w.unlockAch(p, 'farm_master');
  void ACHIEVEMENTS;
}

// ---------------------------------------------------------------- economy extras
function fameUp(w: World, p: Player) {
  if (!nearShopKind(w, p, 'lri', { t: 'act', a: '' })) return w.notice(p, '복지센터에서 명성을 올릴 수 있습니다.', 'bad');
  if (p.fame >= FAME_MAX) return w.notice(p, '최고 명성입니다.', 'bad');
  const cost = FAME_COST[p.fame + 1];
  if (p.mk < cost) return w.notice(p, `명성을 올리려면 ${cost.toLocaleString()}mk가 필요합니다.`, 'bad');
  // full progress reset (except fame and achievements)
  for (const s of [...w.structs.values()]) if (s.owner === p.pid) w.removeStruct(s.id);
  p.fame++;
  p.mk = START_MK;
  p.inv = emptySlots(BASE_SLOTS);
  p.equip = { hand: null, hat: null, back: null, gadget: null, belt: null };
  p.ammo = 0;
  p.arrows = 0;
  p.comp = { fish: [], trophy: [], plant: [], cooking: [], blueprint: [], mineral: [] };
  p.quests = [{ id: 'start', counters: {} }];
  p.questsDone = [];
  p.blueprints = [];
  p.known = [];
  p.houseSlots = 1;
  p.hasMount = false;
  p.unlocks = [];
  w.noticeAll(`⭐ ${p.name} 님이 명성 ${p.fame}단계가 되었습니다!`, 'event');
  p.dirty = true;
}

function lri(w: World, p: Player, op: string, m: ActionMsg) {
  if (!nearShopKind(w, p, 'lri', m)) return;
  if (op === 'slot') {
    const price = LRI_HOUSE_SLOT_PRICES[p.houseSlots];
    if (price === undefined) return w.notice(p, '더 살 수 있는 집 슬롯이 없습니다.', 'bad');
    if (p.mk < price) return w.notice(p, 'mk가 부족합니다.', 'bad');
    p.mk -= price;
    p.houseSlots++;
    w.notice(p, `집 슬롯 ${p.houseSlots}번을 구매했습니다.`, 'good');
  } else if (op === 'vault') {
    if (p.vaultUnlocked) return;
    if (p.mk < LRI_VAULT_PRICE) return w.notice(p, 'mk가 부족합니다.', 'bad');
    p.mk -= LRI_VAULT_PRICE;
    p.vaultUnlocked = true;
    w.notice(p, '공용 금고를 해금했습니다! 모든 복지센터에서 열 수 있습니다.', 'good');
  }
  p.dirty = true;
}

// ---------------------------------------------------------------- player vending machines
/** How many lines a seller can put up: 8 in a vending machine, 16 at a house shop's counter. */
export function vendMax(s: Struct): number {
  return s.kind === 'shop_counter' ? 16 : 8;
}

function vendView(w: World, s: Struct) {
  return { id: s.id, owner: s.ownerName, sells: s.vend!.sells, buys: s.vend!.buys, escrow: s.vend!.escrow, max: vendMax(s), shop: s.kind === 'shop_counter' };
}

function vendOp(w: World, p: Player, id: number, op: string, m: ActionMsg) {
  const s = w.structs.get(id);
  if (!s?.vend || !near(p, s.x, s.y, 110)) return;
  const v = s.vend;
  const owner = s.owner === p.pid;
  const price = Math.max(1, Math.min(9999999, Math.floor(num(m.price, 1))));
  switch (op) {
    case 'list': {
      if (!owner) return;
      const it = p.inv[num(m.slot, -1)];
      if (!it || v.sells.length >= vendMax(s)) return;
      const n = Math.max(1, Math.min(it.n, num(m.n, it.n)));
      removeItem(p.inv, it.id, n);
      v.sells.push({ stack: { id: it.id, n }, price });
      break;
    }
    case 'order': {
      if (!owner || s.kind === 'shop_counter') return;
      const item = str(m.item);
      const n = Math.max(1, Math.min(999, num(m.n, 1)));
      if (!ITEMS[item] || v.buys.length >= 8) return;
      if (p.mk < price * n) return w.notice(p, '예치할 mk가 부족합니다.', 'bad');
      p.mk -= price * n;
      v.escrow += price * n;
      v.buys.push({ id: item, n, price });
      break;
    }
    case 'cancel': {
      if (!owner) return;
      const k = num(m.idx, -1);
      if (m.kind === 'order' && v.buys[k]) {
        const b = v.buys.splice(k, 1)[0];
        v.escrow -= b.n * b.price;
        p.mk += b.n * b.price;
      }
      break;
    }
    case 'price': {
      if (!owner) return;
      const k = num(m.idx, -1);
      if (v.sells[k]) v.sells[k].price = price;
      break;
    }
    case 'collect': {
      if (!owner) return;
      p.mk += s.earned ?? 0;
      s.earned = 0;
      break;
    }
    case 'buy': {
      if (owner) return;
      const k = num(m.idx, -1);
      const line = v.sells[k];
      if (!line) return;
      const n = Math.max(1, Math.min(line.stack.n, num(m.n, 1)));
      if (p.mk < line.price * n) return w.notice(p, 'mk가 부족합니다.', 'bad');
      if (room(p.inv, line.stack.id) < n) return w.notice(p, '가방에 빈 칸이 없습니다.', 'bad');
      p.mk -= line.price * n;
      s.earned = (s.earned ?? 0) + line.price * n;
      w.give(p, line.stack.id, n);
      line.stack.n -= n;
      if (line.stack.n <= 0) v.sells.splice(k, 1);
      const ownerP = [...w.players.values()].find((o) => o.pid === s.owner);
      if (ownerP) w.notice(ownerP, `${s.kind === 'shop_counter' ? '상점' : '자판기'} 판매: ${ITEMS[line.stack.id].name} ×${n}`, 'good');
      break;
    }
    case 'fill': {
      if (owner) return;
      const k = num(m.idx, -1);
      const b = v.buys[k];
      if (!b) return;
      const have = count(p.inv, b.id);
      const n = Math.min(have, b.n, Math.max(1, num(m.n, have)));
      if (n <= 0) return w.notice(p, '그 물건이 없습니다.', 'bad');
      if (!s.inv) s.inv = emptySlots(12);
      if (room(s.inv, b.id) < n) return w.notice(p, '자판기 보관함이 가득 찼습니다.', 'bad');
      removeItem(p.inv, b.id, n);
      addItem(s.inv, b.id, n);
      p.mk += b.price * n;
      v.escrow -= b.price * n;
      b.n -= n;
      if (b.n <= 0) v.buys.splice(k, 1);
      break;
    }
    default:
      return;
  }
  p.dirty = true;
  w.updateStruct(s);
  w.emitTo(p, { k: 'ui', ui: owner ? 'struct' : 'vend', data: owner ? structView(w, p, s) : vendView(w, s) });
}

// ---------------------------------------------------------------- disassembly
function disassemble(w: World, p: Player, slot: number) {
  if (!nearStruct(w, p, ['disassembler'], 120)) return w.notice(p, '분해기 근처에서 하세요.', 'bad');
  const it = p.inv[slot];
  if (!it) return;
  const parts = partsOf(it.id);
  if (!parts.length) return w.notice(p, '이 아이템은 분해할 수 없습니다.', 'bad');
  removeItem(p.inv, it.id, 1);
  for (const x of parts) w.give(p, x.id, x.n);
  w.notice(p, `${josa(ITEMS[it.id].name, '을', '를')} 분해했습니다.`, 'good');
  p.dirty = true;
}

// ---------------------------------------------------------------- chat
const BAD_WORDS = ['시발', '씨발', 'ㅅㅂ', '병신', 'ㅂㅅ', '개새', '좆', '지랄', '미친놈', '꺼져', 'fuck', 'shit', 'bitch', 'asshole', 'damn', '엠창', '느금'];
export function filterText(t: string): string {
  let out = t;
  for (const b of BAD_WORDS) out = out.replace(new RegExp(b, 'gi'), 'nice');
  return out;
}

function chat(w: World, p: Player, raw: string, ch: string) {
  const text = String(raw ?? '').slice(0, 140).trim();
  if (!text) return;
  if (w.time - p.lastChat < 0.6) return;
  p.lastChat = w.time;
  if (text.startsWith('/')) return command(w, p, text);
  const clean = filterText(text);
  const hasCom = p.equip.gadget?.id === 'satcom';
  if ((ch === 'global' || ch === 'team') && !hasCom) {
    w.notice(p, '전체·팀 채팅은 위성 통신기를 장착해야 합니다. 근처 채팅으로 보냅니다.', 'bad');
    ch = 'local';
  }
  const ev = { k: 'chat' as const, from: p.name, text: clean, ch, id: p.id };
  if (ch === 'global') w.emitAll(ev);
  else if (ch === 'team') {
    if (!p.team) return w.notice(p, '팀이 없습니다. /team create 이름', 'bad');
    for (const o of w.players.values()) if (o.team === p.team) w.emitTo(o, ev);
  } else w.emitNear(p.x, p.y, ev, 520);
}


function command(w: World, p: Player, text: string) {
  const [cmd, ...args] = text.slice(1).split(/\s+/);
  const say = (t: string) => w.emitTo(p, { k: 'chat', from: '', text: t, ch: 'system' });
  switch (cmd.toLowerCase()) {
    case 'kill':
      w.killPlayer(p, 'kill', null);
      return;
    case 'roll': {
      const n = w.rng.int(1, 100);
      w.emitNear(p.x, p.y, { k: 'chat', from: '', text: `🎲 ${p.name}: ${n}`, ch: 'system' }, 520);
      return;
    }
    case 'help':
      say('/kill 즉사, /roll 주사위, /team create 이름 | invite 닉네임 | join 이름 | leave, /emote ' + EMOTES.filter((e) => !e.rare).map((e) => e.id).join('|') + '');
      if (p.admin) say('관리자: /give 아이템 개수, /mk 금액, /tp x y, /time day|night, /airdrop, /heli, /wreck, /kick 닉네임');
      return;
    case 'emote':
      startEmote(w, p, args[0] ?? 'wave');
      return;
    case 'team':
      return teamChat(w, p, args);
  }
  if (!p.admin) return say('알 수 없는 명령어입니다. /help');
  switch (cmd.toLowerCase()) {
    case 'give': {
      const id = args[0];
      if (!ITEMS[id]) return say('아이템이 없습니다.');
      w.give(p, id, Math.max(1, Number(args[1] ?? 1)));
      return;
    }
    case 'mk':
      p.mk += Math.max(0, Number(args[0] ?? 0));
      p.dirty = true;
      return;
    case 'tp':
      p.x = Number(args[0]) * TILE;
      p.y = Number(args[1]) * TILE;
      return;
    case 'time': {
      const len = w.cfg.DayLengthMinutes * 60;
      const target = args[0] === 'night' ? 0.9 : 0.4;
      const cur = w.dayTime();
      w.time += (((target - cur) % 1) + 1) % 1 * len;
      w.emitAll({ k: 'time', time: w.time });
      return;
    }
    case 'airdrop':
      w.airdropNext = w.time;
      return;
    case 'heli':
      w.heliNext = w.time;
      return;
    case 'wreck':
      if (w.wreck) w.wreck.until = w.time;
      w.wreckNext = w.time;
      return;
    case 'kick': {
      const o = [...w.players.values()].find((x) => x.name === args[0]);
      if (o) w.removePlayer(o.id);
      return;
    }
  }
  say('알 수 없는 명령어입니다.');
}

/** Through a cave mouth into the underground (dir 'in'), or back out of it ('out'). */
function caveWalk(w: World, p: Player, id: string, dir: string) {
  const c = w.map.caves.find((cc) => cc.id === id);
  if (!c || p.dead || p.inside || p.inBoat) return;
  const from = dir === 'in' ? c.out : c.in;
  if (Math.hypot(from.x - p.x, from.y - p.y) > 90) return;
  const to = dir === 'in' ? c.inStand : c.outStand;
  p.fishing = null;
  p.riding = false;
  p.x = to.x;
  p.y = to.y;
  p.vx = 0;
  p.vy = 0;
  p.dirty = true;
  w.notice(p, dir === 'in' ? `⛏️ ${c.name}에 들어왔습니다. 어두우니 조심하세요.` : `☀️ ${c.name}에서 나왔습니다.`, 'info');
}

/** Test-version cheats: solo players (admins) or servers with Cheats on. */
function cheat(w: World, p: Player, op: string, tx = 0, ty = 0, id = '', n = 1) {
  if (!p.admin && !w.cfg.Cheats) return w.notice(p, '이 서버에서는 치트를 쓸 수 없습니다.', 'bad');
  const say = (t: string) => w.notice(p, '🛠 ' + t, 'good');
  switch (op) {
    case 'give': {
      // any item from the cheat item browser
      const def = ITEMS[id];
      if (!def) return;
      const k = Math.max(1, Math.min(Math.floor(n) || 1, Math.max(1, def.stack) * 4));
      const left = w.give(p, id, k);
      if (left < k) say(`${def.name} ×${k - left}`);
      break;
    }
    case 'animal': {
      // any wild animal, in front of the player: (tx, ty) is a point the camera looks towards
      if (!ANIMALS.includes(id)) return;
      if (p.inside) return w.notice(p, '집 안에서는 동물을 소환할 수 없습니다. 밖에서 소환하세요.', 'bad');
      if (p.y >= CAVE_TOP * TILE) return w.notice(p, '동굴에는 동물을 소환할 수 없습니다. 밖에서 소환하세요.', 'bad');
      const room = SUMMON_MAX - summonedAnimals(w).length;
      if (room <= 0) return w.notice(p, `소환한 동물은 한 번에 ${SUMMON_MAX}마리까지입니다. 먼저 잡거나 모두 지우세요.`, 'bad');
      const want = Math.max(1, Math.min(10, Math.floor(n) || 1));
      const dir = tx || ty ? Math.atan2(ty - p.y, tx - p.x) : p.face;
      const got = summonAnimals(w, p, id, Math.min(want, room), dir);
      if (!got) return w.notice(p, `근처에 ${josa(CREATURES[id].name, '이', '가')} 설 자리가 없습니다. 넓은 땅에서 소환하세요.`, 'bad');
      say(`${CREATURES[id].name} ${got}마리 소환` + (got < want ? (room < want ? ` (한 번에 ${SUMMON_MAX}마리까지)` : ' (자리가 모자랍니다)') : ''));
      return;
    }
    case 'animalsoff': {
      const list = summonedAnimals(w);
      for (const c of list) w.creatures.delete(c.id);
      return say(list.length ? `소환한 동물 ${list.length}마리를 지웠습니다.` : '소환한 동물이 없습니다.');
    }
    case 'mk':
      p.mk += 10000;
      say('+10,000mk');
      break;
    case 'energy':
      p.energy = MAX_ENERGY;
      say('에너지 가득');
      break;
    case 'tools':
      for (const id of ['hatchet', 'pickaxe', 'rod', 'assault', 'crossbow', 'boat']) if (ITEMS[id]) w.give(p, id, 1);
      p.ammo = p.ammoMax();
      w.give(p, 'arrow_box', 25);
      say('도구·무기 지급');
      break;
    case 'mats':
      for (const [id, n] of [['wood', 99], ['stone', 99], ['metal_scrap', 60]] as const) if (ITEMS[id]) w.give(p, id, n);
      say('재료 지급');
      break;
    case 'god':
      p.god = !p.god;
      say(p.god ? '무적 켜짐 (에너지가 줄지 않음)' : '무적 꺼짐');
      break;
    case 'ghost':
      p.ghost = !p.ghost;
      if (!p.ghost && !p.inside && w.blocked(p.x, p.y, p.radius, p, false, p)) {
        // switched off inside a cliff, rock or building: out to the nearest open ground
        let best: { x: number; y: number } | null = null;
        for (let r = 16; r <= 640 && !best; r += 16) {
          for (let k = 0; k < 24 && !best; k++) {
            const a = (k / 24) * Math.PI * 2;
            const x = p.x + Math.cos(a) * r;
            const y = p.y + Math.sin(a) * r;
            if (!w.blocked(x, y, p.radius, p, false, p)) best = { x, y };
          }
        }
        if (best) {
          p.x = best.x;
          p.y = best.y;
        }
      }
      say(p.ghost ? '유령 모드 켜짐 (지형 통과, 피해 없음)' : '유령 모드 꺼짐');
      break;
    case 'speed':
      p.cheatSpeed = p.cheatSpeed > 1 ? 1 : 2.2;
      say(p.cheatSpeed > 1 ? '빠른 이동 켜짐' : '빠른 이동 꺼짐');
      break;
    case 'weather': {
      const order = ['clear', 'rain', 'fog'] as const;
      const next = order[(order.indexOf(w.weather) + 1) % order.length];
      w.updateWeather(next);
      return say(`날씨: ${{ clear: '맑음', rain: '비', fog: '안개' }[next]}`);
    }
    case 'day':
    case 'night': {
      const len = w.cfg.DayLengthMinutes * 60;
      const target = op === 'night' ? 0.93 : 0.4;
      w.time += ((((target - w.dayTime()) % 1) + 1) % 1) * len;
      w.emitAll({ k: 'time', time: w.time });
      say(op === 'night' ? '밤으로' : '낮으로');
      break;
    }
    case 'town': {
      const towns = w.map.towns;
      const cur = towns.reduce((b, t, i) => (Math.hypot(t.x - p.x, t.y - p.y) < Math.hypot(towns[b].x - p.x, towns[b].y - p.y) ? i : b), 0);
      const t = towns[(cur + 1) % towns.length];
      p.x = t.x;
      p.y = t.y + 90;
      say(t.name + '(으)로 이동');
      break;
    }
    case 'airdrop':
      w.airdropNext = w.time;
      say('곧 공중 보급이 떨어집니다');
      break;
    case 'tp': {
      // nearest free spot to the tapped point (spiral search)
      for (let rr = 0; rr <= 12; rr++) {
        for (let a = 0; a < Math.max(1, rr * 8); a++) {
          const x = tx + Math.cos((a / Math.max(1, rr * 8)) * Math.PI * 2) * rr * TILE;
          const y = ty + Math.sin((a / Math.max(1, rr * 8)) * Math.PI * 2) * rr * TILE;
          if (!w.blocked(x, y, p.radius, p)) {
            p.x = x;
            p.y = y;
            p.fishing = null;
            say('순간이동');
            p.dirty = true;
            return;
          }
        }
      }
      return w.notice(p, '그곳으로는 이동할 수 없습니다.', 'bad');
    }
    default:
      return;
  }
  p.dirty = true;
}

export { HEAT_SOURCES };
void compendiumItems;

// The authoritative game simulation. Runs in the browser (offline mode) and
// on the Node server (multiplayer) unchanged.

import { STORE_SKINS, playerSkin } from '../data/skins';
import {
  AMMO_MAX, ARROW_MAX, BASE_SLOTS, BOAT_SPEED, CLAIM_RADIUS, DROP_DESPAWN, ENERGY_DRAIN_COLD, ENERGY_DRAIN_IDLE,
  ENERGY_DRAIN_RUN, ENERGY_DRAIN_SWIM, ENERGY_DRAIN_SWIM_DEEP, ENERGY_FLOOR_NORMAL, ENERGY_HEAT_REGEN, FISH_SPOT_MAX, FISH_SPOT_REGEN,
  HEAT_RANGE, MAX_ENERGY, MOUNT_SPEED, PICKUP_RANGE, PLAYER_RADIUS, RUN_SPEED, START_MK, SWIM_SPEED, TICK_DT, TICK_RATE,
  TILE, VIEW_RADIUS, WALK_SPEED, WORLD_H, WORLD_W, CAMPFIRE_LIFETIME, SURFACE_H, CAVE_TOP,
} from '../constants';
import type { ServerConfig } from '../config';
import { CREATURES } from '../data/creatures';
import { ITEMS, compendiumItems, type CompendiumCat, POWER_TOOLS } from '../data/items';
import { LOOT, fameHouseBonus } from '../data/progress';
import { MYSTERY_POOL, TRAVELER_POOL, VAULT_SLOTS } from '../data/shops';
import { Rng } from '../rng';
import { EMOTE_BY_ID } from '../data/emotes';
import { Biome, DECK_EDGE, NODE_KINDS, NODE_REACH, T, fruitPicks, generateWorld, isSolidTile, isWaterTile, nodeGap, squareReach, type WorldMap } from '../world/mapgen';
import { MAX_STEP, climbTooHigh, standHeight } from '../world/height';
import { regionAt } from '../world/places';
import { addItem, emptySlots, room } from './inventory';
import type {
  Buff, ClientMsg, CookJob, CrateState, EntSnap, Equip, FishingState, GameEvent, MeState, PlayerSave,
  QuestProgress, Slot, Stack, Struct,
} from './types';
import { EntFlags, type DailyState, type Weather } from './types';
import { updateDaily } from './daily';
import { FIGHT, isNightTime } from './fishing';
import { BOAT_DRIFT, BOAT_HULL, hullClear, hullGap, type HullGap } from './hull';
import { checkTrades, endTrade, type PTrade } from './social';
import { syncStructHp } from './structhp';
import { loadContest, newContest, type ContestCreel, type ContestState } from './contest';
import { newBoard, type BoardState } from './board';
import { auctionExpire, auctionNews, newAuctions, type AuctionState } from './auction';
import type { FishRecord, FishSize } from './fishsize';
import { WRECK_LOCK, findWreckSpot, hitsWreck, makeWreck, type WreckState } from './wreck';
import { petWatch } from './pets';
import { PET_BY_ID } from '../data/pets';
import { convertGreenhouse, growth } from './farm';
import { isElectric } from './power';
import { WALK_IN, benchHeight, fixtures, isWalkIn } from './walkin';

export interface Creature {
  id: number;
  type: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  homeX: number;
  homeY: number;
  homeR: number;
  spawn: number;       // index into map.spawns (-1 for event spawns)
  state: 'idle' | 'wander' | 'flee' | 'chase' | 'search' | 'return' | 'dead';
  target: number;      // entity id
  tx: number;
  ty: number;
  t: number;           // timer
  face: number;
  lastAttack: number;
  strikeAt?: number;   // when the blow of the attack it has begun lands (0: none under way)
  strikeOn?: number;   // whom it is meant for (entity id)
  side?: 1 | -1;       // the paw it struck with last (they take turns)
  angryUntil: number;
  hurtUntil: number;
  respawnAt: number;
  sleeping: boolean;
  lastHitBy: number;
  seen: boolean;       // target in sight at the last look
  lookAt: number;      // next time to check line of sight
  seenX: number;       // where the target was last seen (or heard)
  seenY: number;
  seenAt: number;
  chaseStart?: number; // when the current chase began
  calmUntil?: number;  // ignores players until then after giving up
  summoned?: boolean;  // called up from the admin menu: may walk about in towns too
}

export interface Proj {
  id: number;
  kind: 'bullet' | 'arrow' | 'throw';
  x: number;
  y: number;
  sx: number;
  sy: number;
  vx: number;
  vy: number;
  owner: number;       // entity id (player or creature), 0 for world turrets
  ownerPid: string;
  dmg: number;
  range: number;
  falloff: number;
  radius: number;      // explosion radius for throwables
  structDmg: number;
  pierce: boolean;     // town turret bullets ignore walls
  fromCreature: boolean;
  item: string;
  landAt?: number;     // throwables: time they explode
  plan?: number;       // throwables: planned flight distance (px)
  endZ?: number;       // throwables: ground height at the planned landing spot (tiles)
  h?: number;          // throwables: current height (tiles)
  vz?: number;         // throwables: vertical speed (tiles/s)
  gz?: number;         // throwables: gravity for this throw's arc (tiles/s²)
  rest?: boolean;      // throwables: lying still, waiting for the fuse
  z: number;           // shooter's feet height (tiles); bullets fly SHOT_Z above it
  room?: number;       // fired inside a tent/house room
}

export interface Drop {
  id: number;
  x: number;
  y: number;
  stack?: Stack;
  mk?: number;
  bag?: Slot[];
  bagMk?: number;
  ownerName?: string;
  expires: number;
  marker?: string;     // treasure marker etc.
  room?: number;       // dropped inside a tent/house room
  lockPid?: string;    // whoever dropped it can't pick it up until they walk away
  lockUntil?: number;
}

export interface TravelerState {
  town: string;
  x: number;
  y: number;
  until: number;
  stock: { id: string; price: number }[];
}

export interface WorldSave {
  version: number;
  time: number;
  nextId: number;
  players: PlayerSave[];
  structs: Struct[];
  economy: { demand: [string, number][]; general: { id: string; n: number; at: number }[] };
  /** the weekly fishing contest (older saves: none) */
  contest?: ContestState;
  /** the players' request board (older saves: none) */
  board?: BoardState;
  /** the auction board (older saves: none) */
  auction?: AuctionState;
  /** the island's biggest fish of each kind (older saves: none) */
  fishRec?: Record<string, FishRecord>;
}

const SAVE_VERSION = 1;

export class Player {
  id: number;
  pid: string;
  name: string;
  skin: string;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  face = 0;
  radius = PLAYER_RADIUS;
  energy = MAX_ENERGY;
  mk = START_MK;
  inv: Slot[] = emptySlots(BASE_SLOTS);
  equip: Equip = { hand: null, hat: null, back: null, gadget: null, belt: null };
  ammo = 0;
  arrows = 0;
  fuel = 0;
  buffs: Buff[] = [];
  fullUntil = 0;
  input = { mx: 0, my: 0, run: false, ax: 1, ay: 0, fire: false };
  dead = false;
  deadAt = 0;
  inBoat = false;
  riding = false;
  /** id of the tent/house whose room the player is in (0 = outside) */
  inside = 0;
  /** who owns the boat being rowed (it is moored again in their name) */
  boatOwner = '';
  boatOwnerName = '';
  /** rowing a public boat: which one (see Struct.pub); 0 for a boat of one's own */
  boatPub = 0;
  /** where the boat last floated (it is moored there if its rower ends up off the water) */
  boatX = 0;
  boatY = 0;
  hasMount = false;
  fishing: FishingState | null = null;
  cooking: CookJob | null = null;
  typing = false;
  emote = '';
  emoteUntil = 0;
  /** counts emotes started, so the same emote twice in a row plays again */
  emoteSeq = 0;
  /** things bought in the store (rare emotes...), as the player's client reports them on joining */
  cosmetics = new Set<string>();
  /** world time of the last jump (cosmetic hop, seen by everyone) */
  jumpAt = -10;
  aggroUntil = 0;
  turretHits = 0;
  team = '';
  comp: Record<CompendiumCat, string[]> = { fish: [], trophy: [], plant: [], cooking: [], blueprint: [], mineral: [] };
  quests: QuestProgress[] = [];
  questsDone: string[] = [];
  ach: string[] = [];
  stats: Record<string, number> = {};
  blueprints: string[] = [];
  known: string[] = [];
  fame = 0;
  houseSlots = 1;
  vaultUnlocked = false;
  vault: Slot[] = emptySlots(VAULT_SLOTS);
  pins: number[] = [];
  visited: string[] = [];
  treasure: { x: number; y: number }[] = [];
  unlocks: string[] = [];
  daily?: DailyState;
  /** the contest week whose prize I've collected */
  contestClaimed = '';
  /** fish I caught at the contest venue and haven't handed in yet */
  contestFish: ContestCreel | null = null;
  /** my biggest fish of each kind */
  fishBest: Record<string, FishSize> = {};
  /** people I'm friends with (by pid; the name as it was last seen) */
  friends: { pid: string; name: string }[] = [];
  /** pets bought (animal ids) and the one out with me ('' none) */
  pets: string[] = [];
  pet = '';
  /** pet warnings: not again before this; when each enemy was last pointed out */
  petWarnAt = 0;
  petSeen = new Map<number, number>();
  /** the trade with another player I'm in (0: none) */
  ptrade = 0;
  lastAttack = -10;
  burstLeft = 0;
  nextBurst = 0;
  fireWasDown = false;
  lowEnergyFlag = false;
  dirty = true;
  admin = false;
  /** test-version cheats */
  god = false;
  /** ghost cheat: walks through terrain, walls and water and takes no harm */
  ghost = false;
  cheatSpeed = 1;
  hurtUntil = 0;
  attackUntil = 0;
  /** a tap on attack is remembered until this time, so it isn't lost to the cooldown */
  attackWantUntil = 0;
  fireWas = false;
  /** holding a throwable drawn back, until this time (refreshed while aiming) */
  throwAimUntil = 0;
  region = '';
  climate = Biome.NORMAL;
  sawUse = 0;
  events: GameEvent[] = [];
  lastChat = 0;
  lastTable = 0;
  swimming = false;
  lastMoveAt = 0;

  constructor(id: number, pid: string, name: string, skin: string) {
    this.id = id;
    this.pid = pid;
    this.name = name;
    this.skin = skin;
  }

  slotCount(): number {
    const back = this.equip.back ? ITEMS[this.equip.back.id]?.slots ?? 0 : 0;
    return BASE_SLOTS + back;
  }

  hatFx(key: string, def: number): number {
    const h = this.equip.hat ? ITEMS[this.equip.hat.id]?.hat : undefined;
    const v = h ? (h as Record<string, number | undefined>)[key] : undefined;
    return v ?? def;
  }

  hasBuff(id: string, now: number): boolean {
    return this.buffs.some((b) => b.id === id && b.until > now);
  }

  ammoMax(): number {
    return this.equip.belt?.id === 'ammo_pouch' ? AMMO_MAX * 2 : AMMO_MAX;
  }
}

/** the island world ends here (px); the underground caves start here */
const SURFACE_PX = SURFACE_H * TILE;
const CAVE_TOP_PX = CAVE_TOP * TILE;
/** how many tiles out from the volcano's lava one still feels its warmth */
const LAVA_WARMTH = 2;

export class World {
  cfg: ServerConfig;
  map: WorldMap;
  rng: Rng;
  time = 0;
  tick = 0;
  nextId = 1;
  players = new Map<number, Player>();
  creatures = new Map<number, Creature>();
  drops = new Map<number, Drop>();
  projs = new Map<number, Proj>();
  structs = new Map<number, Struct>();
  crates = new Map<number, CrateState>();
  nodeHp = new Map<number, number>();
  nodeDownUntil = new Map<number, number>();
  /** fruit trees that were picked: node id -> picks taken, and when it fills up again */
  fruitTaken = new Map<number, { n: number; until: number }>();
  fishLeft = new Map<number, number>();
  fishRegenAt = new Map<number, number>();
  demand = new Map<string, number>();
  misc = new Map<string, number>(); // timers/accumulators that are not prices
  general: { id: string; n: number; at: number }[] = [];
  mystery: { id: string; price: number; n: number }[] = [];
  contest: ContestState = newContest();
  /** the players' request board in 본섬 전초기지 */
  board: BoardState = newBoard();
  /** the auction board beside it */
  auction: AuctionState = newAuctions();
  /** the island's biggest fish of each kind, and who caught it */
  fishRec: Record<string, FishRecord> = {};
  mysteryNext = 0;
  traveler: TravelerState | null = null;
  travelerNext = 600;
  airdrop: { x: number; y: number; at: number } | null = null;
  airdropNext: number;
  heliNext: number;
  /** the shipwreck on a beach now, and when the next one comes */
  wreck: WreckState | null = null;
  wreckNext: number;
  saves = new Map<string, PlayerSave>();
  // spatial grid for nodes and structs
  gridCell = 256;
  gridW: number;
  gridH: number;
  nodeGrid: number[][];
  structGrid: number[][];
  // town turret aggression
  townTurretLast = new Map<string, number>();
  // hooks set by other modules (avoid circular imports at runtime)
  hooks!: {
    updateCombat: (w: World, dt: number) => void;
    updateAI: (w: World, dt: number) => void;
    handleAction: (w: World, p: Player, msg: ClientMsg) => void;
    playerAttack: (w: World, p: Player) => void;
    onEnterRegion: (w: World, p: Player, region: string) => void;
    checkAchievements: (w: World, p: Player) => void;
    tendPublicBoats: (w: World) => void;
  };

  constructor(cfg: ServerConfig, save?: WorldSave) {
    this.cfg = cfg;
    this.map = generateWorld(cfg.Seed);
    this.rng = new Rng(cfg.Seed ^ 0x5bd1e995);
    this.gridW = Math.ceil(WORLD_W / this.gridCell);
    this.gridH = Math.ceil(WORLD_H / this.gridCell);
    this.nodeGrid = Array.from({ length: this.gridW * this.gridH }, () => []);
    this.structGrid = Array.from({ length: this.gridW * this.gridH }, () => []);
    for (const n of this.map.nodes) this.nodeGrid[this.cellOf(n.x, n.y)].push(n.id);
    for (const c of this.map.crates) {
      this.crates.set(c.id, { id: c.id, type: c.type, x: c.x, y: c.y, inv: [], mk: 0, ready: true, respawnAt: 0, unlockAt: 0, dynamic: false, expires: 0 });
    }
    this.nextId = 100000; // dynamic ids above map ids
    this.airdropNext = cfg.AirdropIntervalMinutes * 60 * 0.5;
    this.heliNext = cfg.HeliCrashIntervalMinutes * 60 * 0.6;
    this.wreckNext = cfg.WreckIntervalMinutes * 60 * 0.8;
    this.rotateMystery();
    if (save) this.load(save);
  }

  // ---------------------------------------------------------------- utils
  newId(): number {
    return this.nextId++;
  }
  cellOf(x: number, y: number): number {
    const cx = Math.max(0, Math.min(this.gridW - 1, Math.floor(x / this.gridCell)));
    const cy = Math.max(0, Math.min(this.gridH - 1, Math.floor(y / this.gridCell)));
    return cy * this.gridW + cx;
  }
  /** Ids in grid cells overlapping a circle. */
  gridQuery(grid: number[][], x: number, y: number, r: number): number[] {
    const out: number[] = [];
    const x0 = Math.max(0, Math.floor((x - r) / this.gridCell));
    const x1 = Math.min(this.gridW - 1, Math.floor((x + r) / this.gridCell));
    const y0 = Math.max(0, Math.floor((y - r) / this.gridCell));
    const y1 = Math.min(this.gridH - 1, Math.floor((y + r) / this.gridCell));
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const id of grid[cy * this.gridW + cx]) out.push(id);
    return out;
  }
  tileAt(x: number, y: number): T {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) return T.DEEP;
    return this.map.tiles[ty * this.map.w + tx] as T;
  }
  biomeAt(x: number, y: number): Biome {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) return Biome.OCEAN;
    return this.map.biome[ty * this.map.w + tx] as Biome;
  }
  dayTime(): number {
    return ((this.time / (this.cfg.DayLengthMinutes * 60)) + 0.3) % 1;
  }
  isNight(): boolean {
    return isNightTime(this.dayTime());
  }
  nodeAlive(id: number): boolean {
    const until = this.nodeDownUntil.get(id);
    return until === undefined || until <= this.time;
  }
  /** picks left on a fruit tree */
  fruitLeft(id: number): number {
    const n = this.map.nodes[id - 1];
    const full = n ? fruitPicks(id, n.kind) : 0;
    const t = this.fruitTaken.get(id);
    return t && t.until > this.time ? Math.max(0, full - t.n) : full;
  }
  townAt(x: number, y: number) {
    for (const t of this.map.towns) if (Math.hypot(t.x - x, t.y - y) < t.r) return t;
    return null;
  }
  onlineCount(): number {
    return this.players.size;
  }

  // ---------------------------------------------------------------- events
  emitTo(p: Player, ev: GameEvent) {
    p.events.push(ev);
  }
  emitAll(ev: GameEvent) {
    for (const p of this.players.values()) p.events.push(ev);
  }
  emitNear(x: number, y: number, ev: GameEvent, r = VIEW_RADIUS + 200) {
    for (const p of this.players.values()) if (Math.abs(p.x - x) < r && Math.abs(p.y - y) < r) p.events.push(ev);
  }
  /** Tell the people concerned (those online) that a sale has ended. */
  auctionTold(a: Parameters<typeof auctionNews>[0], except = '') {
    for (const n of auctionNews(a)) {
      if (n.pid === except) continue;
      const o = [...this.players.values()].find((x) => x.pid === n.pid);
      if (o) this.notice(o, n.text, 'good');
    }
  }

  notice(p: Player, text: string, kind: 'info' | 'good' | 'bad' | 'event' = 'info') {
    this.emitTo(p, { k: 'notice', text, kind });
  }
  noticeAll(text: string, kind: 'info' | 'good' | 'bad' | 'event' = 'event') {
    this.emitAll({ k: 'notice', text, kind });
  }
  drainEvents(p: Player): GameEvent[] {
    const e = p.events;
    p.events = [];
    return e;
  }

  // ---------------------------------------------------------------- players
  addPlayer(join: { name: string; skin: string; pid: string; cos?: unknown }, opts: { admin?: boolean } = {}): Player {
    // store purchases (test purchases for now; a real store would be checked by the server)
    const cos = Array.isArray(join.cos) ? join.cos.filter((c): c is string => typeof c === 'string' && (!!EMOTE_BY_ID[c]?.rare || STORE_SKINS.includes(c))).slice(0, 64) : [];
    const existing = [...this.players.values()].find((p) => p.pid === join.pid);
    if (existing) {
      existing.cosmetics = new Set(cos);
      return existing;
    }
    // players wear their own character, or a store skin they own
    const skin = playerSkin(join.skin, cos);
    const p = new Player(this.newId(), join.pid, sanitizeName(join.name), skin);
    p.cosmetics = new Set(cos);
    p.admin = !!opts.admin || this.cfg.AdminIDs.split(/\s+/).includes(join.pid);
    const save = this.saves.get(join.pid);
    if (save) {
      this.applySave(p, save);
      p.skin = skin;
    } else {
      const spawn = this.startSpawn();
      p.x = spawn.x;
      p.y = spawn.y;
      p.quests.push({ id: 'start', counters: {} });
    }
    if (this.cfg.CoopPlay) p.team = 'coop';
    this.players.set(p.id, p);
    if (!p.ach.includes('welcome')) this.unlockAch(p, 'welcome');
    this.noticeAll(`${p.name} 님이 섬에 도착했습니다.`, 'info');
    this.emitTo(p, { k: 'notice', text: this.cfg.ServerMOTD, kind: 'info' });
    this.remindDecay(p);
    p.dirty = true;
    return p;
  }

  startSpawn(): { x: number; y: number } {
    const outs = this.map.startOutposts;
    const id = this.cfg.CoopPlay ? outs[this.cfg.CoopSpawn % outs.length] : outs[this.rng.int(0, outs.length - 1)];
    const town = this.map.towns.find((t) => t.id === id)!;
    return { x: town.x + this.rng.range(-40, 40), y: town.y + this.rng.range(30, 60) };
  }

  removePlayer(id: number) {
    const p = this.players.get(id);
    if (!p) return;
    // a trade in progress hands everything back first
    const t = p.ptrade ? this.ptrades.get(p.ptrade) : undefined;
    if (t) endTrade(this, t, '상대가 떠나서 거래가 취소됐어요.');
    this.saves.set(p.pid, this.savePlayer(p));
    this.players.delete(id);
    this.noticeAll(`${p.name} 님이 섬을 떠났습니다.`, 'info');
  }

  savePlayer(p: Player): PlayerSave {
    // what's on a trade table still belongs to the player
    const inv = clone(p.inv);
    let mk = p.mk;
    const t = p.ptrade ? this.ptrades.get(p.ptrade) : undefined;
    if (t) {
      for (const s of t.offer[p.id].items) addItem(inv, s.id, s.n);
      mk += t.offer[p.id].mk;
    }
    return {
      pid: p.pid, name: p.name, skin: p.skin, x: p.x, y: p.y, energy: p.energy, mk, inv, equip: clone(p.equip),
      ammo: p.ammo, arrows: p.arrows, fuel: p.fuel, comp: clone(p.comp), quests: clone(p.quests), questsDone: [...p.questsDone],
      ach: [...p.ach], stats: { ...p.stats }, blueprints: [...p.blueprints], known: [...p.known], fame: p.fame, houseSlots: p.houseSlots,
      vaultUnlocked: p.vaultUnlocked, vault: clone(p.vault), pins: [...p.pins], visited: [...p.visited], hasMount: p.hasMount,
      treasure: clone(p.treasure), team: p.team, unlocks: [...p.unlocks], daily: p.daily ? clone(p.daily) : undefined, contestClaimed: p.contestClaimed || undefined, contestFish: p.contestFish ? clone(p.contestFish) : undefined, fishBest: { ...p.fishBest }, friends: p.friends.map((f) => ({ ...f })), pets: p.pets.length ? [...p.pets] : undefined, pet: p.pet || undefined, dead: p.dead, inside: p.inside, inBoat: p.inBoat || undefined,
      boatPub: (p.inBoat && p.boatPub) || undefined,
    };
  }

  applySave(p: Player, s: PlayerSave) {
    p.name = s.name;
    p.skin = s.skin;
    const home = s.inside ? this.structs.get(roomHome(s.inside)) : undefined;
    p.inside = home && hasRoom(home) && (s.inside! > 0 || home.house?.floors === 2) ? s.inside! : 0;
    p.inBoat = !!s.inBoat && isWaterTile(this.tileAt(s.x, s.y));
    p.boatPub = p.inBoat ? s.boatPub ?? 0 : 0;
    p.x = s.x;
    p.y = s.y;
    p.boatX = s.x;
    p.boatY = s.y;
    p.energy = s.energy;
    p.mk = s.mk;
    p.inv = s.inv.map(known);
    p.equip = { ...s.equip };
    for (const k of Object.keys(p.equip) as (keyof typeof p.equip)[]) p.equip[k] = known(p.equip[k]);
    p.ammo = s.ammo;
    p.arrows = s.arrows;
    p.fuel = s.fuel ?? 0;
    p.comp = Object.assign({ fish: [], trophy: [], plant: [], cooking: [], blueprint: [], mineral: [] }, s.comp);
    p.quests = s.quests;
    p.questsDone = s.questsDone;
    p.ach = s.ach;
    p.stats = s.stats;
    p.blueprints = s.blueprints;
    p.known = s.known;
    p.fame = s.fame;
    p.houseSlots = s.houseSlots;
    p.vaultUnlocked = s.vaultUnlocked;
    p.vault = s.vault?.length ? s.vault.map(known) : emptySlots(VAULT_SLOTS);
    p.pins = s.pins;
    p.visited = s.visited;
    p.hasMount = s.hasMount;
    p.treasure = s.treasure ?? [];
    p.team = s.team ?? '';
    p.unlocks = s.unlocks ?? [];
    p.daily = s.daily;
    p.contestClaimed = s.contestClaimed ?? '';
    p.contestFish = s.contestFish ?? null;
    p.fishBest = s.fishBest ?? {};
    p.pets = (s.pets ?? []).filter((id) => PET_BY_ID[id]);
    p.pet = s.pet && p.pets.includes(s.pet) ? s.pet : '';
    p.friends = Array.isArray(s.friends) ? s.friends : [];
    p.dead = s.dead;
    if (p.dead) p.deadAt = this.time;
    while (p.inv.length < p.slotCount()) p.inv.push(null);
  }

  // ---------------------------------------------------------------- input
  handle(playerId: number, msg: ClientMsg) {
    const p = this.players.get(playerId);
    if (!p) return;
    switch (msg.t) {
      case 'in': {
        const len = Math.hypot(msg.mx, msg.my);
        const k = len > 1 ? 1 / len : 1;
        p.input.mx = finite(msg.mx) * k;
        p.input.my = finite(msg.my) * k;
        p.input.run = !!msg.run;
        const al = Math.hypot(msg.ax, msg.ay);
        if (al > 0.01) {
          p.input.ax = finite(msg.ax) / al;
          p.input.ay = finite(msg.ay) / al;
        }
        p.input.fire = !!msg.fire;
        break;
      }
      case 'typing':
        p.typing = !!msg.on;
        break;
      default:
        this.hooks.handleAction(this, p, msg);
    }
  }

  // ---------------------------------------------------------------- main loop
  step(dt = TICK_DT) {
    this.time += dt;
    this.tick++;
    for (const p of this.players.values()) this.updatePlayer(p, dt);
    this.hooks.updateAI(this, dt);
    this.hooks.updateCombat(this, dt);
    if (this.tick % 10 === 0) {
      this.slowUpdate();
      this.hooks.tendPublicBoats(this);
    }
  }

  // ---------------------------------------------------------------- collision
  /** Is the circle at (x,y) blocked for this mover? `from` enables the cliff check (terrace levels). */
  blocked(x: number, y: number, r: number, who: Player | null, boat = false, from?: { x: number; y: number }): boolean {
    if (who?.inside) {
      // inside a tent, house, greenhouse or sauna: only the room walls and what stands in it
      const h = this.structs.get(roomHome(who.inside));
      if (h) {
        const R = roomRect(h);
        const wall = ROOM_WALL;
        if (x - r < R.x + wall || x + r > R.x + R.w - wall || y - r < R.y + wall || y + r > R.y + R.h - wall) return true;
        // the stairs' railings: they are gone up from their foot, and down from the landing upstairs
        for (const b of stairsRails(h, who.inside)) if (circleRect(x, y, r, b.x, b.y, b.w, b.h)) return true;
        // a greenhouse's beds, a sauna's stove
        for (const b of fixtures(h)) if (circleRect(x, y, r, b.x, b.y, b.w, b.h)) return true;
        for (const id of this.gridQuery(this.structGrid, x, y, r + 90)) {
          const s = this.structs.get(id);
          if (s && s.room === who.inside && this.structBlocks(s, x, y, r, who) && !this.stepsOut(s, x, y, r, who, from) && !this.overIt(s, who.inside, r, from)) return true;
        }
        return false;
      }
    }
    if (x < r || y < r || x > WORLD_W - r || y > WORLD_H - r) return true;
    // the edge of the island world: the sea beyond it (and the caves under it) can't be reached
    if (y + r > SURFACE_PX && y - r < CAVE_TOP_PX) return true;
    // boats stay on the water
    if (boat && !isWaterTile(this.map.tiles[Math.floor(y / TILE) * this.map.w + Math.floor(x / TILE)])) return true;
    // tiles
    const x0 = Math.floor((x - r) / TILE);
    const x1 = Math.floor((x + r) / TILE);
    const y0 = Math.floor((y - r) / TILE);
    const y1 = Math.floor((y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.map.tiles[ty * this.map.w + tx] as T;
        if (isSolidTile(t)) {
          if (circleRect(x, y, r, tx * TILE, ty * TILE, TILE, TILE)) return true;
        }
        if (t === T.DEEP && !boat && !who) {
          // land animals stop at the deep sea (centre-based, so they can wade to
          // its edge); players swim out into it
          const cx = Math.floor(x / TILE);
          const cy = Math.floor(y / TILE);
          if (cx === tx && cy === ty) return true;
        }
      }
    }
    // resource nodes
    for (const id of this.gridQuery(this.nodeGrid, x, y, r + NODE_REACH)) {
      const n = this.map.nodes[id - 1];
      const kind = NODE_KINDS[n.kind];
      if (!kind.radius || !this.nodeAlive(id)) continue;
      // low things (pallets) are stepped onto, not walked around
      if ((kind.height ?? 3) <= MAX_STEP) continue;
      // players walking about climb up onto rocks; animals, and spots looked
      // for to put someone or something down, still go round them. Crates and
      // drums are climbed only from something beside them high enough
      if (kind.climb && who && from && (!kind.tall || this.mountsFrom(n, from, r))) continue;
      // a hut or a drying rack: solid over its whole rectangle
      if (kind.box) {
        if (nodeGap(n, x, y) < r) return true;
        continue;
      }
      const dx = n.x - x;
      const dy = n.y - y;
      const rr = kind.radius + r;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    // structures
    for (const id of this.gridQuery(this.structGrid, x, y, r + 90)) {
      const s = this.structs.get(id);
      if (s && !s.room && this.structBlocks(s, x, y, r, who) && !this.stepsOut(s, x, y, r, who, from) && !this.overIt(s, 0, r, from)) return true;
    }
    // a shipwreck on the beach: its hull is solid
    if (hitsWreck(this.wreck, x, y, r)) return true;
    // a cave mouth: solid rock behind its arch (it is gone into from in front)
    for (const c of this.map.caves) if (behindCaveMouth(c, x, y, r)) return true;
    // map gates
    for (const g of this.map.gates) {
      if (Math.abs(g.x - x) > 80 || Math.abs(g.y - y) > 80) continue;
      if (circleRect(x, y, r, g.x - g.w / 2, g.y - g.h / 2, g.w, g.h) && !(who && this.gatePasses(who, g.req))) return true;
    }
    // a deck out in the water (pallets laid on land) stands too high to climb
    // onto from a swim: one gets off a boat onto it (a boat rows up to its
    // edge, not in under it)
    if (from && this.deckFromWater(from, x, y, r)) return true;
    // a small island only a boat reaches (named in the hand edits): no
    // climbing out onto it from the water either; one gets off a boat onto it
    if (from && this.map.boatOnly && this.onBoatIsland(x, y) && this.inWater(from.x, from.y)) return true;
    // terraces: climbing a step taller than MAX_STEP is blocked (use ramps);
    // walking off an edge is allowed and the walker falls down
    // (standing on furniture counts: benches make steps)
    if (from && !boat && climbTooHigh(this.map, from.x, from.y, x, y, r, (px, py) => this.furnTop(px, py, 0, r))) return true;
    return false;
  }

  /** Land only a boat reaches: a deck out in the water, or a small island named so in the hand edits. */
  boatOnlyLand(x: number, y: number): boolean {
    return this.onBoatIsland(x, y) || this.onDeck(x, y);
  }

  /** On the land of a small island only a boat reaches. */
  onBoatIsland(x: number, y: number): boolean {
    const isles = this.map.boatOnly;
    if (!isles || x < 0 || y < 0 || x >= this.map.w * TILE) return false;
    return isles.has(Math.floor(y / TILE) * this.map.w + Math.floor(x / TILE));
  }

  /**
   * On a deck (pallets laid on land): on the square top of one of its pallets,
   * or a shoe's reach past its edge, also where the pallets stick out over the
   * water beside the land under them. One stands there; past it, one falls in.
   */
  onDeck(x: number, y: number): boolean {
    return this.deckDepth(x, y, DECK_EDGE) > 0;
  }

  /** In the water: on a water tile, and not standing on a deck over it. */
  inWater(x: number, y: number): boolean {
    return isWaterTile(this.tileAt(x, y)) && !this.onDeck(x, y);
  }

  /** How far (px) a point lies inside a deck widened by `pad`; 0 or less outside them all. Only decks laid on land count. */
  private deckDepth(x: number, y: number, pad: number): number {
    let depth = -Infinity;
    for (const id of this.gridQuery(this.nodeGrid, x, y, 32 + pad)) {
      const n = this.map.nodes[id - 1];
      const half = NODE_KINDS[n.kind]?.half;
      if (!half || !this.nodeAlive(id) || isWaterTile(this.tileAt(n.x, n.y))) continue;
      depth = Math.max(depth, half + pad - squareReach(n, x, y));
    }
    return depth;
  }

  /**
   * A swimmer moving in onto a deck: its body (radius r) would go further in
   * over it than it is now. So a swimmer stays off it, while one who stepped
   * off its edge into the water can still swim away along it or out.
   */
  private deckFromWater(from: { x: number; y: number }, x: number, y: number, r: number): boolean {
    if (!this.inWater(from.x, from.y)) return false;
    const d = this.deckDepth(x, y, r);
    return d > 0 && d > this.deckDepth(from.x, from.y, r) + 1e-6;
  }

  gatePasses(p: Player, req: WorldMap['gates'][number]['req']): boolean {
    if (req.item) return [...p.inv, ...Object.values(p.equip)].some((s) => s && s.id === req.item);
    if (req.comp) return this.compPct(p, req.comp as CompendiumCat) >= (req.pct ?? 0);
    if (req.anyOf) return req.anyOf.some((r) => this.compPct(p, r.comp as CompendiumCat) >= r.pct);
    return true;
  }

  compPct(p: Player, cat: CompendiumCat): number {
    const all = compendiumItems(cat);
    if (!all.length) return 0;
    return Math.floor((p.comp[cat].filter((id) => all.includes(id)).length / all.length) * 100);
  }

  canAccess(p: Player, s: Struct): boolean {
    if (!s.owner || s.owner === p.pid) return true;
    if (s.team && s.team === p.team) return true;
    const house = this.houseOf(s);
    if (house) {
      if (house.house?.shareTeam && house.team && house.team === p.team) return true;
      if (p.pins.includes(house.id)) return true;
    }
    return false;
  }

  /** House or tent whose claim contains this structure (for a thing in one of its rooms, however far from the middle: that house). */
  houseOf(s: Struct): Struct | null {
    if (s.house) return s;
    const host = s.room ? this.structs.get(roomHome(s.room)) : undefined;
    if (host?.house) return host;
    for (const id of this.gridQuery(this.structGrid, s.x, s.y, CLAIM_RADIUS + 10)) {
      const h = this.structs.get(id);
      if (h?.house && h.owner === s.owner && Math.hypot(h.x - s.x, h.y - s.y) <= CLAIM_RADIUS) return h;
    }
    return null;
  }

  /** Walking the stairs of a two-floor house: off the top step onto the landing upstairs, and from it back down the stairwell. */
  private stairsWalk(p: Player) {
    const h = this.structs.get(roomHome(p.inside));
    const st = h && stairsRect(h);
    if (!h || !st || p.x < st.x0 || p.x > st.x1 || p.y < st.y0 || p.y > st.y1) return;
    if (p.inside > 0 && p.y < st.land) p.inside = -h.id;
    else if (p.inside < 0 && p.y > st.land + 4) {
      p.inside = h.id;
      // onto the steps, clear of their handrail
      p.x = Math.max(st.x0 + p.radius, Math.min(st.x1 - 4 - p.radius, p.x));
    } else return;
    p.fishing = null;
    p.dirty = true;
  }

  /** Height of the furniture top under (x,y) in the open (room 0) or a room. */
  furnTop(x: number, y: number, room: number, margin = 0): number {
    return furnitureTopAt(this.gridQuery(this.structGrid, x, y, 60).map((id) => this.structs.get(id)), x, y, room, margin);
  }

  /**
   * Height (tiles) a walker of radius r at (x,y) stands at: the ground, or the
   * top of what it is standing on: placed furniture, or a map prop (a pallet,
   * bench, crate, drum or picnic table, or a rock's shoulder).
   */
  feetAt(x: number, y: number, r: number): number {
    let top = standHeight(this.map, x, y) + this.furnTop(x, y, 0, r);
    // (on a prop: the body's middle over it, give or take a little)
    const m = r * 0.6;
    for (const id of this.gridQuery(this.nodeGrid, x, y, r + Math.max(24, NODE_REACH))) {
      const n = this.map.nodes[id - 1];
      const k = NODE_KINDS[n.kind];
      if (!k.radius || !(k.climb || (k.height ?? 3) <= MAX_STEP) || !this.nodeAlive(id)) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      // (a log bench: over its whole length)
      if (k.box ? nodeGap(n, x, y) > m : d > k.radius + m) continue;
      // rocks are domes: high in the middle, low at the rim
      const h = (k.height ?? 0) * (k.tool === 'pickaxe' ? Math.min(1, Math.max(0, 1 - (d - m) / k.radius)) : 1);
      top = Math.max(top, standHeight(this.map, n.x, n.y) + h);
    }
    return top;
  }

  /** A walker coming from `from` can get up onto this tall prop (crate, drum): it is on it already, or stands high enough beside it. */
  private mountsFrom(n: WorldMap['nodes'][number], from: { x: number; y: number }, r: number): boolean {
    const k = NODE_KINDS[n.kind];
    if (Math.hypot(from.x - n.x, from.y - n.y) < k.radius + r) return true;
    return standHeight(this.map, n.x, n.y) + (k.height ?? 0) - this.feetAt(from.x, from.y, r) <= FURN_STEP;
  }

  /** A walker coming from `from` stands high enough to step up onto this furniture, or over this thing. */
  private overIt(s: Struct, room: number, r: number, from?: { x: number; y: number }): boolean {
    if (!from || s.house) return false;
    const top = structTop(s);
    const feet = this.furnTop(from.x, from.y, room, r);
    if (feet >= top - 0.05) return true;
    return STANDABLE.has(s.kind) && top - feet <= FURN_STEP;
  }

  private stepsOut(s: Struct, x: number, y: number, r: number, who: Player | null, from?: { x: number; y: number }): boolean {
    if (!from || !this.structBlocks(s, from.x, from.y, r, who)) return false;
    return Math.hypot(x - s.x, y - s.y) > Math.hypot(from.x - s.x, from.y - s.y);
  }

  structBlocks(s: Struct, x: number, y: number, r: number, who: Player | null): boolean {
    const shape = structShape(s);
    if (!shape) return false;
    if (shape.type === 'circle') {
      const rr = shape.r + r;
      return (s.x - x) ** 2 + (s.y - y) ** 2 < rr * rr;
    }
    if (shape.type === 'rect') {
      // gates and doors block while shut and let anyone through while open
      if ((s.kind === 'gate' || s.kind === 'lock_door') && s.open) return false;
      return circleRect(x, y, r, s.x - shape.w / 2, s.y - shape.h / 2, shape.w, shape.h);
    }
    // house: solid from outside, entered through its door into the room
    const { w, h } = shape;
    if (shape.type === 'house') return circleRect(x, y, r, s.x - w / 2, s.y - h / 2, w, h);
    const L = s.x - w / 2;
    const Tp = s.y - h / 2;
    const th = 10;
    if (circleRect(x, y, r, L, Tp, w, th)) return true;
    if (circleRect(x, y, r, L, Tp, th, h)) return true;
    if (circleRect(x, y, r, L + w - th, Tp, th, h)) return true;
    const doorW = 40;
    const doorOpen = who !== null && this.canAccess(who, s);
    if (circleRect(x, y, r, L, Tp + h - th, (w - doorW) / 2, th)) return true;
    if (circleRect(x, y, r, L + (w + doorW) / 2, Tp + h - th, (w - doorW) / 2, th)) return true;
    if (!doorOpen && circleRect(x, y, r, L + (w - doorW) / 2, Tp + h - th, doorW, th)) return true;
    return false;
  }

  addStruct(s: Struct) {
    this.structs.set(s.id, s);
    this.structGrid[this.cellOf(s.x, s.y)].push(s.id);
    if (s.house || isElectric(s.kind)) this.powerDue = true;
    this.emitAll({ k: 'struct', s });
  }
  updateStruct(s: Struct) {
    this.emitAll({ k: 'struct', s });
  }

  /**
   * Out of the boat, however that came about: the boat is moored where it last
   * floated, in its owner's name (a public one waits there and goes back to its
   * pier after a while). Nothing happens if the player isn't in one.
   */
  leaveBoat(p: Player) {
    if (!p.inBoat) return;
    const x = p.boatX || p.x;
    const y = p.boatY || p.y;
    const pub = p.boatPub;
    if (pub) {
      // one boat per public pier: left here, unless it is somehow back already
      if (![...this.structs.values()].some((s) => s.pub === pub)) this.addStruct(this.publicBoat({ x, y, face: p.face }, pub));
    } else {
      this.addStruct({ id: this.newId(), kind: 'boat', x, y, rot: 0, owner: p.boatOwner || p.pid, ownerName: p.boatOwnerName || p.name, team: p.team, hp: 100, maxHp: 100, face: p.face });
    }
    p.inBoat = false;
    p.boatOwner = '';
    p.boatOwnerName = '';
    p.boatPub = 0;
    p.dirty = true;
  }

  /** A public boat (pub: 1 + the index of its pier in map.boats) tied up at `at`. */
  publicBoat(at: { x: number; y: number; face: number }, pub: number): Struct {
    return { id: this.newId(), kind: 'boat', x: at.x, y: at.y, rot: 0, owner: '', ownerName: '공용', team: '', hp: 100, maxHp: 100, face: at.face, pub, leftAt: this.time };
  }
  removeStruct(id: number) {
    const s = this.structs.get(id);
    if (!s) return;
    if (hasRoom(s)) {
      // whoever is inside, and what lies on the floor, ends up at the door
      const out = doorOutside(s);
      const thrown = [...this.players.values()].filter((p) => p.inside && roomHome(p.inside) === id);
      for (const o of [...this.structs.values()]) if (o.room && roomHome(o.room) === id) this.removeStruct(o.id);
      for (const d of this.drops.values()) {
        if (!d.room || roomHome(d.room) !== id) continue;
        delete d.room;
        d.x = out.x + this.rng.range(-14, 14);
        d.y = out.y + this.rng.range(-14, 14);
      }
      for (const p of thrown) this.putOutside(p, out.x, out.y);
    }
    this.structs.delete(id);
    if (s.house || isElectric(s.kind)) this.powerDue = true;
    // whatever was stacked on it comes down to the ground
    for (const o of this.structs.values()) {
      if (o.stackOn !== id) continue;
      o.stackOn = undefined;
      o.lift = 0;
      this.updateStruct(o);
    }
    const cell = this.structGrid[this.cellOf(s.x, s.y)];
    const i = cell.indexOf(id);
    if (i >= 0) cell.splice(i, 1);
    this.emitAll({ k: 'unstruct', id });
  }

  /** Out of a room, to (x,y) in the open: the nearest free spot there, should something stand on it. */
  putOutside(p: Player, x: number, y: number) {
    p.inside = 0;
    p.x = x;
    p.y = y;
    p.dirty = true;
    for (let ring = 0; ring <= 8; ring++) {
      const n = Math.max(1, ring * 8);
      for (let a = 0; a < n; a++) {
        const tx = x + Math.cos((a / n) * Math.PI * 2) * ring * 12;
        const ty = y + Math.sin((a / n) * Math.PI * 2) * ring * 12;
        if (this.blocked(tx, ty, p.radius, p) || (ring && this.inWater(tx, ty))) continue;
        p.x = tx;
        p.y = ty;
        return;
      }
    }
  }

  /** How much room there is around a boat's middle at (x,y). */
  hullGapAt(x: number, y: number): HullGap {
    const nodes = this.gridQuery(this.nodeGrid, x, y, BOAT_HULL + NODE_REACH).filter((id) => this.nodeAlive(id)).map((id) => this.map.nodes[id - 1]);
    return hullGap(this.map, nodes, x, y, this.wreck?.hull);
  }

  /**
   * Row to (nx,ny). The whole boat is held off land, piers and decks and slides
   * along them. One that lies closer than it can turn in (tied up at a pier)
   * never gets closer, and floats clear by `drift` px a step.
   */
  private row(p: Player, nx: number, ny: number, drift: number) {
    const gapAt = (x: number, y: number) => this.hullGapAt(x, y);
    const now = gapAt(p.x, p.y).gap;
    if (now >= BOAT_HULL && nx === p.x && ny === p.y) return;
    for (const [tx, ty, room] of [[nx, ny, now + drift], [nx, ny, now], [nx, p.y, now], [p.x, ny, now]]) {
      const to = hullClear(gapAt, tx, ty, Math.min(BOAT_HULL, room));
      if (gapAt(to.x, to.y).gap < now - 0.1 || this.blocked(to.x, to.y, p.radius, p, true, p)) continue;
      p.x = to.x;
      p.y = to.y;
      return;
    }
  }

  /** Moves a boat put down or moored with too little room out to where it can turn, if there is such a place beside it. */
  floatClear(b: { x: number; y: number }) {
    const gapAt = (x: number, y: number) => this.hullGapAt(x, y);
    const to = hullClear(gapAt, b.x, b.y);
    if (!isWaterTile(this.tileAt(to.x, to.y)) || gapAt(to.x, to.y).gap <= gapAt(b.x, b.y).gap) return;
    b.x = to.x;
    b.y = to.y;
  }

  // ---------------------------------------------------------------- player update
  updatePlayer(p: Player, dt: number) {
    const now = this.time;
    if (p.dead) {
      p.vx = p.vy = 0;
      return;
    }
    p.buffs = p.buffs.filter((b) => b.until > now);
    const tile = this.tileAt(p.x, p.y);
    // over the water, unless standing on a deck's pallets where they stick out over it
    const water = isWaterTile(tile) && !p.inside && !this.onDeck(p.x, p.y);
    // taken off the water some other way (a flight, a door, a cheat): the boat
    // stays where it last floated instead of going with its rower
    if (p.inBoat && !water) this.leaveBoat(p);
    p.swimming = water && !p.inBoat;
    if (p.riding && (water || p.inBoat)) p.riding = false;

    // movement
    let mx = p.input.mx;
    let my = p.input.my;
    if (p.typing || p.cooking) {
      mx = 0;
      my = 0;
    }
    const moving = Math.abs(mx) + Math.abs(my) > 0.05;
    if (moving && p.fishing) {
      p.fishing = null;
      this.notice(p, '움직여서 낚시가 취소되었습니다.', 'bad');
      p.dirty = true;
    }
    let speed = p.input.run ? RUN_SPEED : WALK_SPEED;
    if (p.swimming && !p.ghost) speed = SWIM_SPEED;
    if (p.inBoat) speed = BOAT_SPEED;
    else if (p.riding) speed = MOUNT_SPEED;
    speed *= p.hatFx('speed', 1) * p.cheatSpeed;
    for (const b of p.buffs) {
      if (b.id === 'speed_5') speed *= 1.05;
      if (b.id === 'speed_15') speed *= 1.15;
      if (b.id === 'speed_25') speed *= 1.25;
      if (b.id === 'speed_35') speed *= 1.35;
    }
    const hand = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
    if (p.input.fire && hand?.id === 'chainsaw') speed *= 0.6;
    p.vx = mx * speed;
    p.vy = my * speed;
    // walking off or using something ends an emote
    if ((moving || p.input.fire) && p.emoteUntil > now) p.emoteUntil = 0;
    if (moving) {
      p.lastMoveAt = now;
      const nx = p.x + p.vx * dt;
      const ny = p.y + p.vy * dt;
      if (p.ghost && !p.inside) {
        // ghost: straight through cliffs, rocks, trees, buildings and water (only the map's edge stops it)
        p.x = Math.max(p.radius, Math.min(WORLD_W - p.radius, nx));
        p.y = Math.max(p.radius, Math.min(WORLD_H - p.radius, ny));
      } else if (p.inBoat) {
        this.row(p, nx, ny, BOAT_DRIFT * dt);
      } else {
        if (!this.blocked(nx, p.y, p.radius, p, false, p)) p.x = nx;
        if (!this.blocked(p.x, ny, p.radius, p, false, p)) p.y = ny;
      }
      if (p.inside) this.stairsWalk(p);
      if (!p.input.fire) p.face = Math.atan2(my, mx);
    } else if (p.inBoat && !p.ghost) {
      // climbed into where it was tied up close to a pier: it floats clear of it
      this.row(p, p.x, p.y, BOAT_DRIFT * dt);
    }
    if (p.inBoat && isWaterTile(this.tileAt(p.x, p.y))) {
      p.boatX = p.x;
      p.boatY = p.y;
    }
    if (p.input.fire || Math.hypot(p.input.ax, p.input.ay) > 0.1) {
      if (p.input.fire) p.face = Math.atan2(p.input.ay, p.input.ax);
    }

    // energy
    const climate = this.biomeAt(p.x, p.y);
    p.climate = climate;
    let drain = ENERGY_DRAIN_IDLE;
    if (moving && p.input.run && !p.riding && !p.inBoat && !p.swimming) drain += ENERGY_DRAIN_RUN;
    if (p.swimming) drain += tile === T.DEEP ? ENERGY_DRAIN_SWIM_DEEP : ENERGY_DRAIN_SWIM;
    if (climate === Biome.COLD && !this.isIndoors(p)) {
      let cold = ENERGY_DRAIN_COLD * (this.isNight() ? 1.3 : 1);
      let resist = 0;
      for (const b of p.buffs) {
        if (b.id === 'cold_resist_50') resist = Math.max(resist, 0.5);
        if (b.id === 'cold_resist_60') resist = Math.max(resist, 0.6);
        if (b.id === 'cold_resist_80') resist = Math.max(resist, 0.8);
        if (b.id === 'cold_resist_90') resist = Math.max(resist, 0.9);
      }
      cold *= Math.min(1 - resist, p.hatFx('cold', 1));
      drain += cold;
    }
    const heat = this.nearHeat(p.x, p.y, p.inside);
    let regen = 0;
    if (heat) regen += heat;
    regen += p.hatFx('regen', 0);
    if (p.hasBuff('regen', now)) regen += 1.2;
    let delta = (regen - drain) * dt;
    // In mild climate passive drain stops at the last segment.
    if (delta < 0 && climate !== Biome.COLD && !p.swimming && p.energy <= ENERGY_FLOOR_NORMAL) delta = 0;
    this.changeEnergy(p, delta, p.swimming ? 'drown' : climate === Biome.COLD ? 'cold' : 'drain');

    // a sauna's heat soaks in, a second at a time
    if (p.inside && this.tick % TICK_RATE === p.id % TICK_RATE) this.saunaWarmth(p);

    // fishing & cooking timers
    if (p.cooking && now >= p.cooking.until) this.finishCook(p);
    if (p.fishing) this.updateFishing(p);

    // pickups
    for (const d of this.drops.values()) {
      if (d.bag || d.marker || (d.room ?? 0) !== p.inside) continue;
      if (Math.abs(d.x - p.x) > PICKUP_RANGE || Math.abs(d.y - p.y) > PICKUP_RANGE) continue;
      if (d.lockPid === p.pid) {
        // dropped on purpose: stays put while the dropper keeps standing by it;
        // walk away and come back to pick it up again
        if (now < (d.lockUntil ?? 0)) {
          d.lockUntil = now + 0.6;
          continue;
        }
        d.lockPid = undefined;
      }
      if (d.mk) {
        p.mk += d.mk;
        this.notice(p, `+${d.mk}mk`, 'good');
        this.drops.delete(d.id);
        p.dirty = true;
      } else if (d.stack) {
        const left = this.give(p, d.stack.id, d.stack.n, false);
        if (left < d.stack.n) {
          if (left === 0) this.drops.delete(d.id);
          else d.stack.n = left;
          p.dirty = true;
        }
      }
    }

    // a new day: daily tasks; finished tasks pay out
    if (this.tick % 20 === p.id % 20 && updateDaily(this, p)) p.dirty = true;
    // region tracking (visit objectives, achievements)
    if (this.tick % 10 === p.id % 10) {
      const reg = regionAt(this.map.regions, p.x, p.y)?.id ?? '';
      if (reg !== p.region) {
        p.region = reg;
        p.dirty = true; // the HUD shows where you are
        if (reg) this.hooks.onEnterRegion(this, p, reg);
      }
      if (climate === Biome.COLD && !p.ach.includes('long_winter')) this.unlockAch(p, 'long_winter');
    }
  }

  isIndoors(p: Player): boolean {
    if (p.inside) return true;
    for (const id of this.gridQuery(this.structGrid, p.x, p.y, 120)) {
      const s = this.structs.get(id);
      if (s?.house?.stage === 'house') {
        const sh = structShape(s)!;
        if (Math.abs(p.x - s.x) < sh.w! / 2 && Math.abs(p.y - s.y) < sh.h! / 2) return true;
      }
    }
    return false;
  }

  /** The sauna this player is in, if any. */
  saunaOf(p: Player): Struct | null {
    const s = p.inside ? this.structs.get(roomHome(p.inside)) : undefined;
    return s?.kind === 'sauna' ? s : null;
  }

  /** A second in the sauna: the warmth of a hot pack builds up, to last a while after coming out. */
  private saunaWarmth(p: Player) {
    const s = this.saunaOf(p);
    if (!s) return;
    const have = Math.max(0, (p.buffs.find((b) => b.id === 'cold_resist_90')?.until ?? 0) - this.time);
    const gain = SAUNA_MAX_WARMTH / SAUNA_SECONDS;
    const warm = Math.min(Math.max(have, SAUNA_MAX_WARMTH), have + gain * (s.powered ? SAUNA_POWER : 1) + 1);
    p.buffs = p.buffs.filter((b) => b.id !== 'cold_resist_90');
    p.buffs.push({ id: 'cold_resist_90', until: this.time + warm });
    p.dirty = true;
  }

  /** Energy per second gained from nearby heat sources (0 if none): out in the open, or in a room (its own fires only, on either floor). */
  nearHeat(x: number, y: number, room = 0): number {
    if (room) {
      const h = this.structs.get(roomHome(room));
      if (h?.kind === 'sauna') return SAUNA_HEAT * (h.powered ? SAUNA_POWER : 1);
    } else {
      for (const c of this.map.campfires) if (Math.abs(c.x - x) < HEAT_RANGE && Math.abs(c.y - y) < HEAT_RANGE) return ENERGY_HEAT_REGEN;
      // the volcano's lava warms like a campfire, a couple of tiles out from its edge
      if (this.biomeAt(x, y) === Biome.VOLCANO) {
        const tx = Math.floor(x / TILE);
        const ty = Math.floor(y / TILE);
        for (let oy = -LAVA_WARMTH; oy <= LAVA_WARMTH; oy++) {
          for (let ox = -LAVA_WARMTH; ox <= LAVA_WARMTH; ox++) if (this.tileAt((tx + ox + 0.5) * TILE, (ty + oy + 0.5) * TILE) === T.LAVA) return ENERGY_HEAT_REGEN;
        }
      }
    }
    for (const id of this.gridQuery(this.structGrid, x, y, HEAT_RANGE + 10)) {
      const s = this.structs.get(id);
      if (!s || roomHome(s.room ?? 0) !== roomHome(room)) continue;
      const heat = HEAT_SOURCES[s.kind];
      if (heat && Math.hypot(s.x - x, s.y - y) < HEAT_RANGE) return heat;
    }
    return 0;
  }

  changeEnergy(p: Player, delta: number, cause: string, killer?: Player | null) {
    if (p.dead || delta === 0) return;
    if ((p.god || p.ghost) && delta < 0) return;
    const before = p.energy;
    p.energy = Math.max(0, Math.min(MAX_ENERGY, p.energy + delta));
    if (p.energy <= 1 && before > 0) p.lowEnergyFlag = true;
    if (p.lowEnergyFlag && p.energy >= MAX_ENERGY) {
      p.lowEnergyFlag = false;
      this.unlockAch(p, 'not_done');
    }
    if (p.energy <= 0) this.killPlayer(p, cause, killer ?? null);
  }

  killPlayer(p: Player, cause: string, killer: Player | null) {
    if (p.dead) return;
    p.dead = true;
    p.deadAt = this.time;
    p.fishing = null;
    p.cooking = null;
    // the boat is left floating where it was (a public one goes back to its pier in time)
    this.leaveBoat(p);
    p.riding = false;
    p.lowEnergyFlag = false;
    // drop everything into a bag
    const bag: Slot[] = [];
    for (const s of p.inv) if (s) bag.push({ ...s });
    for (const k of Object.keys(p.equip) as (keyof Equip)[]) {
      const s = p.equip[k];
      if (s) bag.push({ ...s });
      p.equip[k] = null;
    }
    if (p.ammo > 0) bag.push({ id: 'ammo_box', n: p.ammo });
    if (p.arrows > 0) bag.push({ id: 'arrow_box', n: p.arrows });
    if (p.fuel > 0) bag.push({ id: 'fuel', n: Math.ceil(p.fuel) });
    p.inv = emptySlots(BASE_SLOTS);
    p.ammo = 0;
    p.arrows = 0;
    p.fuel = 0;
    let bagMk = 0;
    if (this.cfg.Hardcore && p.mk > 0) {
      bagMk = Math.floor(p.mk * 0.3);
      p.mk -= bagMk;
    }
    if (bag.length || bagMk) {
      // dying in a tent or house room leaves the bag on that room's floor
      const d: Drop = { id: this.newId(), x: p.x, y: p.y, bag, bagMk, ownerName: p.name, expires: this.time + DROP_DESPAWN, ...(p.inside ? { room: p.inside } : {}) };
      this.drops.set(d.id, d);
    }
    p.stats.deaths = (p.stats.deaths ?? 0) + 1;
    this.unlockAch(p, 'wasted');
    const causes: Record<string, string> = { drain: '기력이 다해', cold: '얼어서', drown: '익사로', kill: '/kill 명령어로', creature: '야생동물에게', poison: '독으로', turret: '마을 포탑에', pvp: '공격을 받아' };
    let msg = `${p.name} 님이 ${causes[cause] ?? ''} 쓰러졌습니다.`;
    if (killer && killer !== p) {
      msg = `${killer.name} 님이 ${p.name} 님을 쓰러뜨렸습니다.`;
      killer.stats.kills = (killer.stats.kills ?? 0) + 1;
      const k = killer.stats.kills;
      if (k >= 1) this.unlockAch(killer, 'kill1');
      if (k >= 10) this.unlockAch(killer, 'kill10');
      if (k >= 100) this.unlockAch(killer, 'kill100');
    }
    this.emitNear(p.x, p.y, { k: 'chat', from: '', text: msg, ch: 'system' }, 2000);
    this.emitNear(p.x, p.y, { k: 'fx', fx: 'death', x: p.x, y: p.y, id: p.id });
    p.dirty = true;
  }

  respawnOptions(p: Player): { id: string; name: string }[] {
    const opts: { id: string; name: string }[] = [];
    // own house or tent (and houses whose PIN they know) first, then the town everyone
    // starts in. No other docks: dying is not a free trip across the islands.
    for (const s of this.structs.values()) {
      if (!s.house) continue;
      if (s.owner === p.pid) opts.push({ id: 'house:' + s.id, name: s.house.stage === 'house' ? '내 집' : '내 텐트' });
      else if (p.pins.includes(s.id)) opts.push({ id: 'house:' + s.id, name: `${s.ownerName}의 집` });
    }
    for (const id of this.map.startOutposts) {
      const t = this.map.towns.find((tt) => tt.id === id);
      if (t) opts.push({ id: 'town:' + id, name: t.name });
    }
    return opts;
  }

  respawn(p: Player, choice: string) {
    if (!p.dead) return;
    let x = 0;
    let y = 0;
    p.inside = 0;
    p.inBoat = false;
    if (choice.startsWith('house:')) {
      const s = this.structs.get(Number(choice.slice(6)));
      if (s?.house && (s.owner === p.pid || p.pins.includes(s.id))) {
        // wake up inside the room, in a free spot near the middle
        const R = roomRect(s);
        p.inside = s.id;
        x = R.x + R.w / 2;
        y = R.y + R.h / 2;
        search: for (let rr = 0; rr <= 6; rr++) {
          for (let a = 0; a < Math.max(1, rr * 8); a++) {
            const tx = R.x + R.w / 2 + Math.cos((a / Math.max(1, rr * 8)) * Math.PI * 2) * rr * 16;
            const ty = R.y + R.h / 2 + Math.sin((a / Math.max(1, rr * 8)) * Math.PI * 2) * rr * 16;
            if (!this.blocked(tx, ty, p.radius, p)) {
              x = tx;
              y = ty;
              break search;
            }
          }
        }
        p.x = x;
        p.y = y;
      }
    }
    if (p.inside) {
      // placed exactly, no scatter
    } else if (!x) {
      // the starting town (any other choice, or a house no longer there, lands there too)
      const outs = this.map.startOutposts;
      const id = choice.startsWith('town:') && outs.includes(choice.slice(5)) ? choice.slice(5) : outs[0];
      const town = this.map.towns.find((t) => t.id === id)!;
      x = town.x;
      y = town.y + 40;
    }
    if (!p.inside) {
      p.x = x + this.rng.range(-20, 20);
      p.y = y + this.rng.range(-10, 10);
    }
    p.dead = false;
    p.energy = 60;
    p.aggroUntil = 0;
    p.turretHits = 0;
    while (p.inv.length < p.slotCount()) p.inv.push(null);
    p.dirty = true;
    this.emitNear(p.x, p.y, { k: 'fx', fx: 'respawn', x: p.x, y: p.y, id: p.id });
  }

  // ---------------------------------------------------------------- items
  /** Give items to a player; overflow drops on the ground. Returns how many could not go in the backpack. */
  give(p: Player, id: string, n: number, dropOverflow = true): number {
    if (id === 'ammo_box' || id === 'arrow_box') {
      // ammo goes straight to the ammo belt when there is room
      const max = id === 'ammo_box' ? p.ammoMax() : ARROW_MAX;
      const cur = id === 'ammo_box' ? p.ammo : p.arrows;
      const k = Math.min(n, max - cur);
      if (k > 0) {
        if (id === 'ammo_box') p.ammo += k;
        else p.arrows += k;
        n -= k;
        p.dirty = true;
      }
      if (n <= 0) return 0;
    }
    const left = addItem(p.inv, id, n);
    if (left < n) {
      p.dirty = true;
      this.recordFind(p, id);
    }
    if (left > 0 && dropOverflow) {
      // at the feet, in the room they stand in
      this.dropItem(p.x, p.y, { id, n: left }, p.inside);
      this.notice(p, '가방이 가득 차서 바닥에 떨어졌습니다.', 'bad');
      return left;
    }
    return left;
  }

  /** Something on the ground at (x,y): out in the open, or in a tent's or house's room (`room`). */
  dropItem(x: number, y: number, stack: Stack, room = 0) {
    const d: Drop = { id: this.newId(), x: x + this.rng.range(-14, 14), y: y + this.rng.range(-14, 14), stack: { ...stack }, expires: this.time + DROP_DESPAWN };
    if (room) d.room = room;
    this.drops.set(d.id, d);
    return d;
  }

  dropMk(x: number, y: number, mk: number, room = 0) {
    const d: Drop = { id: this.newId(), x: x + this.rng.range(-10, 10), y: y + this.rng.range(-10, 10), mk, expires: this.time + DROP_DESPAWN };
    if (room) d.room = room;
    this.drops.set(d.id, d);
    return d;
  }

  /** Compendium + lumberjack checks when an item enters the backpack. */
  recordFind(p: Player, id: string) {
    const def = ITEMS[id];
    if (!def) return;
    if (def.comp && def.comp !== 'blueprint' && !p.comp[def.comp].includes(id)) {
      p.comp[def.comp].push(id);
      this.notice(p, `도감에 새로 기록: ${def.name}`, 'good');
      this.emitTo(p, { k: 'fx', fx: 'comp', x: p.x, y: p.y });
      this.hooks.checkAchievements(this, p);
    }
    if ((id === 'wood' || id === 'juniper') && p.inv.every((s) => s && (s.id === 'wood' || s.id === 'juniper'))) this.unlockAch(p, 'lumberjack');
  }

  unlockAch(p: Player, id: string) {
    if (p.ach.includes(id)) return;
    p.ach.push(id);
    p.dirty = true;
    this.emitTo(p, { k: 'ach', id });
  }

  // ---------------------------------------------------------------- fishing
  updateFishing(p: Player) {
    const f = p.fishing!;
    const now = this.time;
    if (f.phase === 'wait' && now >= f.t) {
      f.phase = 'bite';
      f.t = now + 2.2;
      p.dirty = true;
      this.emitTo(p, { k: 'fx', fx: 'bite', x: p.x, y: p.y });
    } else if (f.phase === 'bite' && now >= f.t) {
      p.fishing = null;
      this.emitTo(p, { k: 'fx', fx: 'escape', x: p.x, y: p.y });
      this.notice(p, '물고기가 도망갔습니다.', 'bad');
      p.dirty = true;
    } else if (f.phase === 'reel') {
      f.progress = Math.max(0, f.progress - f.decay * TICK_DT);
      if (f.fight) {
        // the fish pulls now and then; between pulls the line slackens
        if (now >= (f.nextSurge ?? Infinity)) {
          f.surge = now + this.rng.range(0.8, 1.3);
          f.nextSurge = f.surge + this.rng.range(FIGHT.gap[0], FIGHT.gap[1]) / Math.sqrt(f.fight);
          p.dirty = true;
        }
        // a pull tightens the line (it only snaps if you reel into it) and takes line out
        const pulling = (f.surge ?? 0) > now;
        const t0 = f.tension ?? 0;
        f.tension = pulling ? Math.max(t0, Math.min(FIGHT.pullCap, t0 + FIGHT.pull * f.fight * TICK_DT)) : Math.max(0, t0 - FIGHT.relax * TICK_DT);
        if (pulling) f.progress = Math.max(0, f.progress - FIGHT.pullDrain * f.fight * TICK_DT);
        if (f.tension <= 0) f.progress = Math.max(0, f.progress - FIGHT.slackDrain * TICK_DT);
      }
      if (now >= f.t || f.progress <= 0) {
        p.fishing = null;
        this.emitTo(p, { k: 'fx', fx: 'escape', x: p.x, y: p.y });
        this.notice(p, '줄이 풀려 물고기를 놓쳤습니다.', 'bad');
        p.dirty = true;
      }
      if (this.tick % 4 === 0) p.dirty = true;
    }
  }

  finishCook(p: Player) {
    const job = p.cooking!;
    this.give(p, job.out.id, job.out.n);
    if (job.out.id !== 'burnt_food') p.stats.cooked = (p.stats.cooked ?? 0) + job.out.n;
    this.emitTo(p, { k: 'fx', fx: 'cooked', x: p.x, y: p.y });
    if (job.left > 0) {
      // repeat if ingredients are still there
      const ok = job.inputs.every((s) => countAll(p.inv, s.id) >= s.n);
      if (ok) {
        for (const s of job.inputs) removeAll(p.inv, s.id, s.n);
        job.left--;
        job.until = this.time + this.cookTime(p, job.station);
        p.dirty = true;
        return;
      }
    }
    p.cooking = null;
    p.dirty = true;
  }

  cookTime(p: Player, station: number): number {
    let base = 3.5;
    if (station > 0) {
      const s = this.structs.get(station);
      if (s) base = COOK_SPEED[s.kind] ?? 3.5;
    }
    return base / p.hatFx('cookSpeed', 1);
  }

  // ---------------------------------------------------------------- slow update (every 0.5s)
  // ---------------------------------------------------------------- weather
  weather: Weather = 'clear';
  weatherUntil = 0;

  /** Change the weather when its time is up (or now, for the test cheat). */
  updateWeather(force?: Weather) {
    if (!force && this.time < this.weatherUntil) return;
    if (!this.weatherUntil && !force) {
      // a fresh world starts with a clear spell
      this.weatherUntil = this.time + this.rng.range(300, 600);
      return;
    }
    const next: Weather = force ?? this.rng.weighted<Weather>([
      { w: 55, v: 'clear' },
      { w: this.weather === 'rain' ? 8 : 30, v: 'rain' },
      { w: this.weather === 'fog' ? 5 : 15, v: 'fog' },
    ]);
    const span = next === 'clear' ? this.rng.range(360, 900) : next === 'rain' ? this.rng.range(240, 480) : this.rng.range(180, 360);
    this.weather = next;
    this.weatherUntil = this.time + span;
    if (next === 'rain') this.rainOnCrops(span);
    this.emitAll({ k: 'weather', w: next, until: this.weatherUntil });
  }

  /** Rain waters every outdoor planter and field (not through a greenhouse's roof): crops still growing gain a third of the shower's length. */
  rainOnCrops(span: number) {
    for (const s of this.structs.values()) {
      if (!s.plots || s.room || s.kind === 'greenhouse' || this.biomeAt(s.x, s.y) === Biome.CAVE) continue;
      let changed = false;
      for (const pl of s.plots) {
        const { left } = pl ? growth(pl, this.time) : { left: 0 };
        if (!pl || !left) continue;
        pl.plantedAt -= Math.min(left, span / 3);
        changed = true;
      }
      if (changed) this.updateStruct(s);
    }
  }

  /** the sprinklers and wells that run (see updatePower): the crops round them are timed anew when this changes */
  waterers = '-';
  /** who has power is worked out at the next tick: something that makes or uses it was set up or taken away, or the world just came up */
  powerDue = true;

  /** trades between players in progress */
  ptrades = new Map<number, PTrade>();

  slowUpdate() {
    const now = this.time;
    this.updateWeather();
    checkTrades(this);
    petWatch(this);
    // auctions whose time is up: the seller and the winner hear about it wherever they are
    for (const a of auctionExpire(this.auction)) this.auctionTold(a);
    // drops expire
    for (const d of this.drops.values()) if (d.expires < now) this.drops.delete(d.id);
    // nodes regrow
    for (const [id, until] of this.nodeDownUntil) {
      if (until <= now) {
        this.nodeDownUntil.delete(id);
        this.nodeHp.delete(id);
        this.emitAll({ k: 'node', id, up: true });
      }
    }
    // picked fruit grows back
    for (const [id, t] of this.fruitTaken) {
      if (t.until <= now) {
        this.fruitTaken.delete(id);
        this.emitAll({ k: 'fruit', id, left: this.fruitLeft(id) });
      }
    }
    // fishing spots regenerate
    for (const [id, at] of this.fishRegenAt) {
      if (at <= now) {
        const left = Math.min(FISH_SPOT_MAX, (this.fishLeft.get(id) ?? FISH_SPOT_MAX) + 1);
        this.fishLeft.set(id, left);
        if (left >= FISH_SPOT_MAX) this.fishRegenAt.delete(id);
        else this.fishRegenAt.set(id, now + FISH_SPOT_REGEN);
        this.emitAll({ k: 'fishspot', id, left });
      }
    }
    // crates respawn; fewer players online = slower respawn
    const online = Math.max(1, this.onlineCount());
    for (const c of this.crates.values()) {
      if (c.dynamic) {
        if ((c.expires && c.expires < now) || (!c.ready && c.inv.every((s) => !s) && c.mk === 0)) {
          this.crates.delete(c.id);
          this.emitAll({ k: 'uncrate', id: c.id });
        }
        continue;
      }
      if (!c.ready && c.respawnAt > 0 && c.respawnAt <= now) {
        c.ready = true;
        c.inv = [];
        c.mk = 0;
        c.respawnAt = 0;
        this.emitAll({ k: 'crate', id: c.id, ready: true });
      }
    }
    void online;
    // structures: decay, campfires, generators, greenhouses
    for (const s of [...this.structs.values()]) this.updateStructSlow(s);
    // economy recovery
    for (const [k, v] of this.demand) {
      const nv = Math.min(1, v + 0.004);
      if (nv >= 1) this.demand.delete(k);
      else this.demand.set(k, nv);
    }
    this.general = this.general.filter((g) => now - g.at < 12 * 3600 && g.n > 0);
    if (now >= this.mysteryNext) this.rotateMystery();
    // wandering trader
    if (!this.cfg.DisableWanderingTraders) {
      if (this.traveler && now > this.traveler.until) {
        this.traveler = null;
      }
      if (!this.traveler && now >= this.travelerNext) this.spawnTraveler();
    }
    // world events
    this.updateEvents();
    // town turrets cool down aggro
    for (const p of this.players.values()) {
      if (p.aggroUntil && p.aggroUntil < now) {
        p.aggroUntil = 0;
        p.turretHits = 0;
        p.dirty = true;
      }
    }
    // money achievements & quest checks every few seconds
    if (this.tick % 40 === 0) {
      for (const p of this.players.values()) this.hooks.checkAchievements(this, p);
      if (this.tick % 200 === 0) this.emitAll({ k: 'time', time: this.time });
    }
  }

  updateStructSlow(s: Struct) {
    const now = this.time;
    if (s.expires && s.expires < now) {
      this.removeStruct(s.id);
      return;
    }
    if (s.house) {
      const h = s.house;
      if (h.stage === 'tent') {
        if (this.cfg.TentDecay) {
          const left = this.cfg.TentUpgradeHours * 3600 - (now - h.placedAt);
          if (left <= 0) this.destroyHouse(s, '텐트를 제때 집으로 업그레이드하지 않아 사라졌습니다.');
          else this.decayWarning(s, left);
        }
      } else {
        const perWood = this.cfg.HouseDecayMinutesPerWood * 60;
        // decay accrues continuously; integer wood is removed as time passes
        const key = 'decay:' + s.id;
        const acc = (this.misc.get(key) ?? 0) + 0.5 / perWood;
        if (acc >= 1) {
          h.wood = Math.max(0, h.wood - 1);
          this.misc.set(key, acc - 1);
          if (h.wood <= 0) {
            this.misc.delete(key);
            this.destroyHouse(s, '집에 나무가 떨어져 집이 부패해 사라졌습니다.');
            return;
          }
        } else this.misc.set(key, acc);
        this.decayWarning(s, (h.wood - (this.misc.get(key) ?? 0)) * perWood);
      }
    }
  }

  /** Time left before a home vanishes, at which the owner is warned (seconds). */
  static readonly DECAY_WARN = [3600, 1200, 300];

  /** Tell the owner (once per step) when their tent or house is running out of time. */
  decayWarning(s: Struct, left: number) {
    const key = 'warn:' + s.id;
    const steps = World.DECAY_WARN;
    let step = -1;
    for (let i = 0; i < steps.length; i++) if (left <= steps[i]) step = i;
    const was = this.misc.get(key) ?? -1;
    if (step < 0) {
      if (was >= 0) this.misc.delete(key); // topped up again
      return;
    }
    if (step <= was) return;
    this.misc.set(key, step);
    const owner = [...this.players.values()].find((p) => p.pid === s.owner);
    if (owner) this.notice(owner, homeWarning(s, left), 'event');
  }

  /** On joining: remind the player of any home of theirs that is close to vanishing. */
  remindDecay(p: Player) {
    const now = this.time;
    for (const s of this.structs.values()) {
      if (s.owner !== p.pid || !s.house) continue;
      const left = s.house.stage === 'tent'
        ? (this.cfg.TentDecay ? this.cfg.TentUpgradeHours * 3600 - (now - s.house.placedAt) : Infinity)
        : s.house.wood * this.cfg.HouseDecayMinutesPerWood * 60;
      if (left <= World.DECAY_WARN[0]) this.notice(p, homeWarning(s, left), 'event');
    }
  }

  destroyHouse(s: Struct, reason: string) {
    // remove the house and everything its owner placed in the claim
    for (const o of [...this.structs.values()]) {
      if (o.id !== s.id && o.owner === s.owner && Math.hypot(o.x - s.x, o.y - s.y) <= CLAIM_RADIUS) this.removeStruct(o.id);
    }
    this.removeStruct(s.id);
    const owner = [...this.players.values()].find((p) => p.pid === s.owner);
    if (owner) this.notice(owner, reason, 'bad');
  }

  rotateMystery() {
    const pool = [...MYSTERY_POOL];
    this.mystery = [];
    for (let i = 0; i < 6 && pool.length; i++) {
      const k = this.rng.int(0, pool.length - 1);
      const id = pool.splice(k, 1)[0];
      this.mystery.push({ id, price: Math.round(ITEMS[id].value * this.rng.range(1.1, 1.5)), n: this.rng.int(1, 3) });
    }
    this.mysteryNext = this.time + 1800;
  }

  rollTravelerItem(): { id: string; price: number } {
    const id = this.rng.pick(TRAVELER_POOL);
    return { id, price: Math.round(ITEMS[id].value * this.rng.range(0.9, 1.4)) };
  }

  spawnTraveler() {
    const hubs = this.map.towns.filter((t) => t.id !== 'exchange' && !t.venue);
    const town = this.rng.pick(hubs);
    this.traveler = {
      town: town.id, x: town.x - 60, y: town.y + 70, until: this.time + 1200,
      stock: [this.rollTravelerItem(), this.rollTravelerItem(), this.rollTravelerItem(), this.rollTravelerItem()],
    };
    this.travelerNext = this.time + 2400;
    this.noticeAll(`떠돌이 상인이 ${town.name}에 나타났습니다.`, 'event');
  }

  // ---------------------------------------------------------------- world events
  randomLandPoint(): { x: number; y: number } {
    for (let i = 0; i < 400; i++) {
      const x = this.rng.range(TILE * 10, WORLD_W - TILE * 10);
      const y = this.rng.range(TILE * 10, SURFACE_PX - TILE * 10);
      const t = this.tileAt(x, y);
      if ([T.GRASS, T.FOREST, T.SNOW, T.AUTUMN, T.SAND].includes(t) && !this.townAt(x, y) && this.biomeAt(x, y) !== Biome.SWAMP) {
        if (!this.blocked(x, y, 20, null)) return { x, y };
      }
    }
    return { x: this.map.towns[0].x + 300, y: this.map.towns[0].y };
  }

  updateEvents() {
    const now = this.time;
    const warn = this.cfg.EventWarningMinutes * 60;
    if (!this.airdrop && now >= this.airdropNext) {
      const pt = this.randomLandPoint();
      this.airdrop = { x: pt.x, y: pt.y, at: now + warn };
      this.noticeAll(`📦 ${Math.round(warn / 60)}분 뒤 공중 보급이 떨어집니다! 지도를 확인하세요.`, 'event');
      this.emitAll({ k: 'marker', id: 'airdrop', x: pt.x, y: pt.y, label: '공중 보급', until: now + warn + 900 });
    }
    if (this.airdrop && now >= this.airdrop.at) {
      this.spawnCrate('airdrop', this.airdrop.x, this.airdrop.y, 0, now + 1800);
      this.emitAll({ k: 'fx', fx: 'airdrop', x: this.airdrop.x, y: this.airdrop.y });
      this.noticeAll('📦 공중 보급이 도착했습니다!', 'event');
      this.airdrop = null;
      this.airdropNext = now + this.cfg.AirdropIntervalMinutes * 60;
    }
    if (now >= this.heliNext) {
      const pt = this.randomLandPoint();
      this.heliNext = now + this.cfg.HeliCrashIntervalMinutes * 60;
      const lockFor = Math.min(600, warn);
      this.spawnCrate('heli', pt.x, pt.y, now + lockFor, now + lockFor + 1800);
      for (let i = 0; i < 3; i++) this.spawnCreature('soldier', pt.x + this.rng.range(-80, 80), pt.y + this.rng.range(-80, 80), -1);
      this.emitAll({ k: 'fx', fx: 'heli', x: pt.x, y: pt.y });
      this.emitAll({ k: 'marker', id: 'heli', x: pt.x, y: pt.y, label: '헬기 추락', until: now + lockFor + 1800 });
      this.noticeAll(`🚁 헬기가 추락했습니다! 보급 상자는 ${Math.round(lockFor / 60)}분 뒤에 열립니다. 병사들을 조심하세요.`, 'event');
    }
    if (this.wreck && now >= this.wreck.until) {
      // it sinks, with whatever is left in its crates (also when sunk early by /wreck)
      for (const c of this.crates.values()) if (c.type === 'wreck' && c.dynamic) c.expires = Math.min(c.expires, now - 0.001);
      this.emitAll({ k: 'wreck', wreck: null });
      this.wreck = null;
    }
    if (!this.wreck && now >= this.wreckNext) {
      this.wreckNext = now + this.cfg.WreckIntervalMinutes * 60;
      this.startWreck(now);
    }
  }

  /** A shipwreck drifts onto a beach: three crates beside it, opening in five minutes. */
  startWreck(now: number): WreckState | null {
    const spot = findWreckSpot(this);
    if (!spot) return null;
    const wr = makeWreck(this, spot, now);
    this.wreck = wr;
    for (const c of spot.crates.slice(0, 3)) this.spawnCrate('wreck', c.x, c.y, now + WRECK_LOCK, wr.until);
    this.emitAll({ k: 'wreck', wreck: wr });
    this.emitAll({ k: 'marker', id: 'wreck', x: wr.x, y: wr.y, label: '난파선', until: wr.until });
    const where = wr.place ? `${wr.place} 해안에` : '해안에';
    this.noticeAll(`🚢 난파선이 ${where} 떠밀려 왔습니다! 상자는 ${Math.round(WRECK_LOCK / 60)}분 뒤에 열리고, ${Math.round((wr.until - now) / 60)}분 뒤에 가라앉습니다.`, 'event');
    return wr;
  }

  spawnCrate(type: string, x: number, y: number, unlockAt: number, expires: number): CrateState {
    const c: CrateState = { id: this.newId(), type, x, y, inv: [], mk: 0, ready: true, respawnAt: 0, unlockAt, dynamic: true, expires };
    this.crates.set(c.id, c);
    this.emitAll({ k: 'crate', id: c.id, ready: true, x, y, type, unlockAt, dynamic: true });
    return c;
  }

  fillCrate(c: CrateState, p: Player | null) {
    const table = LOOT[c.type === 'heli' ? 'airdrop' : c.type] ?? LOOT.common;
    c.inv = emptySlots(8);
    const rolls = this.rng.int(table.rolls[0], table.rolls[1]);
    const items = table.entries.map((e) => ({ w: e.w, v: e }));
    const double = p ? p.hatFx('lootDouble', 0) : 0;
    for (let i = 0; i < rolls; i++) {
      const e = this.rng.weighted(items);
      let n = this.rng.int(e.min, e.max);
      if (double && this.rng.chance(double)) n *= 2;
      addItem(c.inv, e.id, n);
    }
    c.mk = table.mk ? this.rng.int(table.mk[0], table.mk[1]) : 0;
  }

  crateRespawnTime(): number {
    const online = this.onlineCount();
    const factor = 1 + Math.max(0, 6 - online) * 0.15;
    return this.cfg.ChestRespawnTime * this.rng.range(0.6, 1) * factor;
  }

  // ---------------------------------------------------------------- creatures
  spawnCreature(type: string, x: number, y: number, spawn: number): Creature {
    const def = CREATURES[type];
    const c: Creature = {
      id: this.newId(), type, x, y, vx: 0, vy: 0, hp: def.hp, maxHp: def.hp, homeX: x, homeY: y, homeR: 220, spawn,
      state: 'idle', target: 0, tx: x, ty: y, t: this.rng.range(0, 3), face: 0, lastAttack: 0, angryUntil: 0, hurtUntil: 0,
      respawnAt: 0, sleeping: false, lastHitBy: 0, seen: false, lookAt: 0, seenX: x, seenY: y, seenAt: -99,
    };
    this.creatures.set(c.id, c);
    return c;
  }

  // ---------------------------------------------------------------- snapshots
  snapshotFor(p: Player): { t: 'snap'; tick: number; time: number; ents: EntSnap[]; me?: MeState; en: number; am?: number; ar?: number; tr?: TravelerState | null } {
    const ents: EntSnap[] = [];
    const R = VIEW_RADIUS;
    const now = this.time;
    for (const o of this.players.values()) {
      if (Math.abs(o.x - p.x) > R || Math.abs(o.y - p.y) > R) continue;
      if (o.inside !== p.inside) continue; // rooms are separate spaces
      let st = 0;
      if (o.dead) st |= EntFlags.DEAD;
      if (o.swimming) st |= EntFlags.SWIM;
      if (o.inBoat) st |= EntFlags.BOAT;
      if (o.riding) st |= EntFlags.MOUNT;
      if (o.typing) st |= EntFlags.TYPING;
      if (o.fishing) st |= EntFlags.FISHING;
      if (o.fishing?.phase === 'bite') st |= EntFlags.BITE;
      if (o.aggroUntil > now) st |= EntFlags.AGGRO;
      if (o.input.run && (o.vx || o.vy)) st |= EntFlags.RUN;
      if (o.hurtUntil > now) st |= EntFlags.HURT;
      if (this.time - o.jumpAt < 0.55) st |= EntFlags.JUMP;
      // a power tool runs for as long as the button is held, and stops when it's let go
      const running = o.input.fire && !o.typing && !o.inBoat && POWER_TOOLS.has(o.equip.hand?.id ?? '');
      if (o.attackUntil > now || running) st |= EntFlags.ATTACK;
      if (o.throwAimUntil > now) st |= EntFlags.THROW_AIM;
      ents.push({
        id: o.id, k: 'p', x: Math.round(o.x), y: Math.round(o.y), s: o.skin, nm: o.name, f: Math.round(o.face * 100),
        h: Math.round(o.energy), st, e: (o.emoteUntil > now ? `emote:${o.emote}:${o.emoteSeq}` : '') || (o.equip.hand?.id ?? ''),
        n: o.fame, tm: o.team || undefined, w: o.equip.hat || o.equip.back ? `${o.equip.hat?.id ?? ''}|${o.equip.back?.id ?? ''}` : undefined,
        pt: o.pet || undefined,
      });
    }
    for (const c of this.creatures.values()) {
      if (p.inside) break;
      if (Math.abs(c.x - p.x) > R || Math.abs(c.y - p.y) > R) continue;
      if (c.state === 'dead' && now - c.respawnAt > -CREATURES[c.type].respawn + 1.5) continue;
      let st = 0;
      if (c.state === 'dead') st |= EntFlags.DEAD;
      if (c.hurtUntil > now) st |= EntFlags.HURT;
      if (c.state === 'chase' || c.state === 'flee') st |= EntFlags.RUN;
      if (c.lastAttack > now - 0.3) st |= EntFlags.ATTACK;
      ents.push({ id: c.id, k: 'c', x: Math.round(c.x), y: Math.round(c.y), s: c.type, f: Math.round(c.face * 100), h: Math.round((c.hp / c.maxHp) * 100), st });
    }
    for (const d of this.drops.values()) {
      if (Math.abs(d.x - p.x) > R || Math.abs(d.y - p.y) > R) continue;
      if ((d.room ?? 0) !== p.inside) continue;
      ents.push({ id: d.id, k: 'd', x: Math.round(d.x), y: Math.round(d.y), s: d.bag ? 'bag' : d.mk ? 'mk' : d.stack!.id, n: d.mk ?? d.stack?.n ?? 0, nm: d.ownerName });
    }
    for (const b of this.projs.values()) {
      if (Math.abs(b.x - p.x) > R || Math.abs(b.y - p.y) > R) continue;
      if ((b.room ?? 0) !== p.inside) continue;
      ents.push({
        id: b.id, k: 'b', x: Math.round(b.x), y: Math.round(b.y), s: b.kind === 'throw' ? b.item : b.kind, vx: Math.round(b.vx), vy: Math.round(b.vy),
        // flight height (tiles x100): throwables bounce and roll, so the server says where they are
        n: b.kind === 'throw' ? Math.round((b.h ?? b.z) * 100) : Math.round((b.z + 0.75) * 100),
      });
    }
    const snap: { t: 'snap'; tick: number; time: number; ents: EntSnap[]; me?: MeState; en: number; am?: number; ar?: number; tr?: TravelerState | null } = {
      // energy and ammo ride on every snapshot, so shooting doesn't resend the whole player state
      t: 'snap', tick: this.tick, time: this.time, ents, en: Math.round(p.energy * 10) / 10, am: p.ammo, ar: p.arrows,
    };
    if (this.traveler && Math.abs(this.traveler.x - p.x) < R && Math.abs(this.traveler.y - p.y) < R) snap.tr = this.traveler;
    if (p.dirty) {
      snap.me = this.meState(p);
      p.dirty = false;
    }
    return snap;
  }

  houseCount(p: Player): number {
    let n = 0;
    for (const s of this.structs.values()) if (s.house && s.owner === p.pid) n++;
    return n;
  }
  houseMax(p: Player): number {
    return Math.min(this.cfg.MaxTents, p.houseSlots + fameHouseBonus(p.fame));
  }

  meState(p: Player): MeState {
    return {
      id: p.id, pid: p.pid, name: p.name, energy: p.energy, mk: p.mk, inv: p.inv, equip: p.equip, ammo: p.ammo, arrows: p.arrows,
      fuel: Math.ceil(p.fuel), ammoMax: p.ammoMax(), buffs: p.buffs, fullUntil: p.fullUntil, fishing: p.fishing,
      cooking: p.cooking ? { until: p.cooking.until, out: p.cooking.out, left: p.cooking.left } : null,
      comp: p.comp, quests: p.quests, questsDone: p.questsDone, ach: p.ach, blueprints: p.blueprints, known: p.known, fame: p.fame,
      houseSlots: p.houseSlots, houseMax: this.houseMax(p), vaultUnlocked: p.vaultUnlocked, vault: p.vault, pins: p.pins,
      hasMount: p.hasMount, riding: p.riding, inBoat: p.inBoat, treasure: p.treasure, team: p.team, dead: p.dead,
      respawnOptions: p.dead ? this.respawnOptions(p) : [], aggro: p.aggroUntil > this.time ? Math.ceil(p.aggroUntil - this.time) : 0,
      admin: p.admin, inside: p.inside, climate: p.climate, region: p.region, stats: p.stats, unlocks: p.unlocks, daily: p.daily,
      fishBest: p.fishBest,
      pets: p.pets,
      pet: p.pet,
    };
  }

  /** Everything a client needs on connect besides the deterministic map. */
  welcome(p: Player) {
    const crates: { id: number; ready: boolean; x: number; y: number; type: string; unlockAt: number; dynamic: boolean }[] = [];
    for (const c of this.crates.values()) if (c.dynamic || !c.ready) crates.push({ id: c.id, ready: c.ready, x: c.x, y: c.y, type: c.type, unlockAt: c.unlockAt, dynamic: c.dynamic });
    const markers: GameEvent[] = [];
    if (this.airdrop) markers.push({ k: 'marker', id: 'airdrop', x: this.airdrop.x, y: this.airdrop.y, label: '공중 보급', until: this.airdrop.at + 900 });
    if (this.wreck) markers.push({ k: 'marker', id: 'wreck', x: this.wreck.x, y: this.wreck.y, label: '난파선', until: this.wreck.until });
    return {
      t: 'welcome' as const,
      you: p.id,
      pid: p.pid,
      seed: this.cfg.Seed,
      time: this.time,
      weather: this.weather,
      weatherUntil: this.weatherUntil,
      cfg: {
        ServerName: this.cfg.ServerName, ServerMOTD: this.cfg.ServerMOTD, PVP: this.cfg.PVP, Hardcore: this.cfg.Hardcore,
        DayLengthMinutes: this.cfg.DayLengthMinutes, MaxTents: this.cfg.MaxTents, TentDecay: this.cfg.TentDecay,
        TentUpgradeHours: this.cfg.TentUpgradeHours, CommunityWebsite: this.cfg.CommunityWebsite, ServerTag: this.cfg.ServerTag,
      },
      structs: [...this.structs.values()],
      nodesDown: [...this.nodeDownUntil.keys()],
      fruit: [...this.fruitTaken.keys()].map((id) => [id, this.fruitLeft(id)] as [number, number]),
      fishLeft: [...this.fishLeft.entries()],
      crates,
      markers,
      fishRec: this.fishRec,
      wreck: this.wreck,
    };
  }

  // ---------------------------------------------------------------- persistence
  serialize(): WorldSave {
    for (const p of this.players.values()) this.saves.set(p.pid, this.savePlayer(p));
    return {
      version: SAVE_VERSION,
      time: this.time,
      nextId: this.nextId,
      players: [...this.saves.values()],
      structs: [...this.structs.values()],
      economy: { demand: [...this.demand.entries()], general: this.general },
      contest: this.contest,
      board: this.board,
      auction: this.auction,
      fishRec: this.fishRec,
    };
  }

  load(s: WorldSave) {
    if (!s || s.version !== SAVE_VERSION) return;
    this.time = s.time;
    this.nextId = Math.max(this.nextId, s.nextId);
    for (const p of s.players) this.saves.set(p.pid, p);
    for (const st of s.structs) {
      syncStructHp(st);
      if (st.inv) st.inv = st.inv.map(known);
      if (st.vend) st.vend.sells = st.vend.sells.filter((x) => known(x.stack));
      // older saves: a boat could be left with its bow in a pier
      if (st.kind === 'boat' && !st.pub) this.floatClear(st);
      // older saves: a greenhouse was a box one put a seed into, not a room with beds
      if (st.kind === 'greenhouse' && (st.gh || !st.plots)) convertGreenhouse(st, this.time);
      this.structs.set(st.id, st);
      this.structGrid[this.cellOf(st.x, st.y)].push(st.id);
    }
    // older saves: houses had a built-in storage and a breakable door. The
    // storage is gone (chests are placed inside), so its things move into
    // chests standing where the built-in one was.
    for (const st of [...this.structs.values()]) {
      if (!st.house) continue;
      delete st.house.broken;
      const items = (st.inv ?? []).filter((x): x is NonNullable<typeof x> => !!x);
      delete st.inv;
      const R = roomRect(st);
      for (let k = 0; items.length; k++) {
        const chest: Struct = {
          id: this.newId(), kind: 'container', x: R.x + 44 + (k % 6) * 40, y: R.y + 40 + Math.floor(k / 6) * 40, rot: 0,
          owner: st.owner, ownerName: st.ownerName, team: st.team, hp: 100, maxHp: 100, room: st.id, inv: items.splice(0, 12),
        };
        while (chest.inv!.length < 12) chest.inv!.push(null);
        this.structs.set(chest.id, chest);
        this.structGrid[this.cellOf(chest.x, chest.y)].push(chest.id);
      }
    }
    this.demand = new Map(s.economy?.demand ?? []);
    this.general = s.economy?.general ?? [];
    if (s.contest?.week) this.contest = loadContest(s.contest);
    if (s.board && Array.isArray(s.board.list)) this.board = s.board;
    if (s.auction && Array.isArray(s.auction.list)) this.auction = { next: s.auction.next || 1, list: s.auction.list, box: s.auction.box ?? {} };
    if (s.fishRec && typeof s.fishRec === 'object') this.fishRec = s.fishRec;
    this.airdropNext = this.time + this.cfg.AirdropIntervalMinutes * 60 * 0.5;
    this.heliNext = this.time + this.cfg.HeliCrashIntervalMinutes * 60 * 0.6;
    this.wreckNext = this.time + this.cfg.WreckIntervalMinutes * 60 * 0.8;
  }
}

// ---------------------------------------------------------------- helpers

/** Within the rock a cave mouth's arch is set into: behind the arch, across the cut it stands in. */
export function behindCaveMouth(c: WorldMap['caves'][number], x: number, y: number, r: number): boolean {
  const fx = Math.cos(c.face);
  const fy = Math.sin(c.face);
  const dx = x - c.out.x;
  const dy = y - c.out.y;
  const along = dx * fx + dy * fy; // out in front of the arch: more than 0
  return along - r < -0.3 * TILE && along > -3 * TILE && Math.abs(dx * fy - dy * fx) < 1.8 * TILE;
}

/** A saved stack of something since taken out of the game (the pearl reel rod) loads as nothing. */
function known<T extends { id: string }>(s: T | null | undefined): T | null {
  return s && ITEMS[s.id] ? s : null;
}

export const HEAT_SOURCES: Record<string, number> = {
  matches: ENERGY_HEAT_REGEN,
  bonfire: ENERGY_HEAT_REGEN * 1.2,
  fireplace: ENERGY_HEAT_REGEN * 1.4,
  garden_firepit: ENERGY_HEAT_REGEN * 1.4,
  obsidian_brazier: ENERGY_HEAT_REGEN * 1.4,
};

/** Energy per second inside a sauna: three campfires' worth. */
export const SAUNA_HEAT = ENERGY_HEAT_REGEN * 3;
/** With power a sauna is this many times as strong. */
export const SAUNA_POWER = 2;
/** The hot-pack warmth one takes along from a sauna (s), and how long it takes to soak it all up without power. */
export const SAUNA_MAX_WARMTH = 600;
export const SAUNA_SECONDS = 60;

export const COOK_SPEED: Record<string, number> = {
  matches: 3.5,
  bonfire: 3.5,
  fireplace: 2.2,
  garden_firepit: 2.2,
  obsidian_brazier: 2.2,
  grill: 1.1,
  gas_stove: 1.1,
};

export const COOK_STATIONS = Object.keys(COOK_SPEED);

export type Shape = { type: 'circle'; r: number; w?: number; h?: number } | { type: 'rect'; w: number; h: number; r?: number } | { type: 'house'; w: number; h: number; r?: number };

/** A tent, a house, a greenhouse or a sauna: something one goes into (see roomRect). */
export function hasRoom(s: Struct | null | undefined): boolean {
  return !!s && (!!s.house || isWalkIn(s));
}

/** Which way a tent's, house's, greenhouse's or sauna's entrance faces for its quarter turn (unit x,y in sim space). */
export function doorDir(rot = 0): [number, number] {
  return ([[0, 1], [-1, 0], [0, -1], [1, 0]] as [number, number][])[((rot % 4) + 4) % 4];
}

/** The spot just outside such an entrance. */
export function doorOutside(h: Struct, gap = 22): { x: number; y: number } {
  const [dx, dy] = doorDir(h.rot);
  const sh = structShape(h);
  const ext = !sh ? 18 : sh.type === 'circle' ? sh.r : dx ? sh.w / 2 : sh.h / 2;
  return { x: h.x + dx * (ext + gap), y: h.y + dy * (ext + gap) };
}

/** How thick a room's walls are (px): its floor starts this far in from its rectangle. */
export const ROOM_WALL = 10;

/** The building a room belongs to: a two-floor house's upstairs room carries its id negated. */
export function roomHome(room: number): number {
  return Math.abs(room);
}

/** The landing at the top of the stairs (px from the back wall): upstairs it is floor. */
export const STAIRS_LANDING = 36;
/** How high the stairs climb (tiles), from the ground floor up to the landing. */
export const STAIRS_RISE = 2.45;

/**
 * The stairs of a two-floor house, along the left wall at the back: they climb
 * from their foot (toward the front) up to a landing at the back wall, railed
 * on their open side. They are walked: off the top step onto the landing is
 * upstairs, and from the landing down into the stairwell is back downstairs.
 * Furniture keeps off them on both floors. (They stand in the strip the second
 * floor added to the room, so nothing placed before that is in their way.)
 */
export function stairsRect(h: Struct): { x0: number; y0: number; x1: number; y1: number; land: number; footX: number; footY: number; topX: number; topY: number } | null {
  if (h.house?.stage !== 'house' || h.house.floors !== 2) return null;
  const R = roomRect(h);
  const x0 = R.x + ROOM_WALL;
  const x1 = x0 + 52;
  const y0 = R.y + ROOM_WALL;
  const y1 = y0 + 128;
  return { x0, y0, x1, y1, land: y0 + STAIRS_LANDING, footX: (x0 + x1) / 2, footY: y1 + 22, topX: x1 + 26, topY: y0 + 20 };
}

/** Height (tiles) above the ground floor of (x,y) on the stairs of a two-floor house, or on a sauna's benches; 0 off them. */
export function stairsHeight(h: Struct | undefined, x: number, y: number): number {
  const st = h && stairsRect(h);
  if (!st || x < st.x0 || x > st.x1 || y < st.y0 || y > st.y1) return benchHeight(h, x, y);
  return STAIRS_RISE * Math.max(0, Math.min(1, (st.y1 - y) / (st.y1 - st.land)));
}

/**
 * The power box of a house: on the back wall of its ground floor, to the right.
 * It is where the house's power is seen and set up from inside.
 */
export function powerBox(h: Struct | null | undefined): { x: number; y: number } | null {
  if (h?.house?.stage !== 'house') return null;
  const R = roomRect(h);
  return { x: R.x + R.w - 74, y: R.y + ROOM_WALL };
}

/** The railings of the stairs on a floor, as thin boxes (px): along the steps downstairs; round the stairwell upstairs (open at the landing). */
export function stairsRails(h: Struct, room: number): { x: number; y: number; w: number; h: number }[] {
  const st = stairsRect(h);
  if (!st) return [];
  const t = 3;
  if (room > 0) return [{ x: st.x1 - t, y: st.y0, w: t * 2, h: st.y1 - st.y0 }];
  return [
    { x: st.x1 - t, y: st.land + 12, w: t * 2, h: st.y1 - st.land - 12 },
    { x: st.x0, y: st.y1 - t, w: st.x1 - st.x0 + t, h: t * 2 },
  ];
}

/**
 * The room inside a tent, house, greenhouse or sauna: a separate space overlaid
 * on the building's own spot. Players inside see and touch only the room and
 * what is in it.
 */
export function roomRect(h: Struct): { x: number; y: number; w: number; h: number; doorX: number; doorY: number } {
  const big = h.house?.stage === 'house';
  // the second floor opens the house up: a bigger room for more furniture
  const two = big && h.house?.floors === 2;
  const own = WALK_IN[h.kind];
  const w = own ? own.w : two ? 480 : big ? 352 : 224;
  const hh = own ? own.h : two ? 352 : big ? 256 : 176;
  return { x: h.x - w / 2, y: h.y - hh / 2, w, h: hh, doorX: h.x, doorY: h.y + hh / 2 - 26 };
}

// ---------------------------------------------------------------- standing on furniture, stacking it
/** Height (tiles) of a placed thing from its base to its top: walkers standing higher step over it. */
export const STRUCT_TOP: Record<string, number> = {
  fence: 1, fence_mint: 1, fence_blush: 1, gate: 1.1, lock_door: 1.95, stone_wall: 1.3, shooting_plate: 1.2, container: 0.6, cabinet: 1.2,
  workbench: 0.9, adv_workbench: 1, vending: 2, shop_counter: 1, mini_turret: 1.5, auto_defender: 1.5, marksman: 1.6, lamp_post: 2.4, village_lamp: 2.8,
  scarecrow: 1.7, greenhouse: 2.4, sauna: 2.4, planter: 0.5, slab_planter: 0.5, fountain: 1.3, elec_well: 1.1, disassembler: 1.2,
  portable_gen: 0.7, solar_panel: 0.9, sofa: 0.85, bench: 0.6, table: 0.8, fireplace: 1.6, grill: 1, trimmed_bush: 0.9, stool: 0.55,
  vase: 0.6, sign: 1.3, bonfire: 0.5, matches: 0.3, garden_firepit: 0.5, boat: 0.6,
  frost_lamp: 1.4, mushroom_lamp: 0.75, old_table: 0.8, obsidian_brazier: 0.9, fish_tank: 1.1, fish_mount: 1.25,
};
/** Furniture with a top to stand on. */
export const STANDABLE = new Set(['bench', 'stool', 'table', 'old_table', 'container', 'planter', 'slab_planter']);
/** ...and the ones that stack two high (one on another). Big or special things (vending machines, greenhouses, saunas, turrets) never do. */
export const STACKABLE = new Set(['bench', 'stool', 'table', 'old_table', 'container']);
/** The highest step up onto furniture: a bench is just low enough. */
export const FURN_STEP = 0.65;
/** Top of a placed thing, from the ground (tiles). */
export function structTop(s: Struct): number {
  return (s.lift ?? 0) + (STRUCT_TOP[s.kind] ?? 1.5);
}
/** Is (x,y) on the thing's footprint (or within `margin` px of it)? */
export function onStruct(s: Struct, x: number, y: number, margin = 0): boolean {
  const sh = structShape(s);
  if (!sh) return false;
  if (sh.type === 'circle') return (x - s.x) ** 2 + (y - s.y) ** 2 <= (sh.r + margin) ** 2;
  return Math.abs(x - s.x) <= sh.w / 2 + margin && Math.abs(y - s.y) <= sh.h / 2 + margin;
}
/**
 * Height above the ground (tiles) of what one stands on at (x,y), 0 when there is
 * nothing. Furniture made to stand on counts with a `margin` (a walker with part
 * of its body still over the edge stands on it); anything else solid counts only
 * right over it (someone stepping across a fence from a stack of benches).
 */
export function furnitureTopAt(structs: Iterable<Struct | undefined>, x: number, y: number, room: number, margin = 0): number {
  let top = 0;
  for (const s of structs) {
    if (!s || s.house || (s.room ?? 0) !== room) continue;
    if ((s.kind === 'gate' || s.kind === 'lock_door') && s.open) continue;
    if (Math.abs(s.x - x) > 60 || Math.abs(s.y - y) > 60 || !onStruct(s, x, y, STANDABLE.has(s.kind) ? margin : 0)) continue;
    top = Math.max(top, structTop(s));
  }
  return top;
}

/** A w x h box (px) for a thing facing front; a quarter turn swaps its sides. */
function box(s: Struct, w: number, h: number): Shape {
  return (s.rot ?? 0) % 2 ? { type: 'rect', w: h, h: w } : { type: 'rect', w, h };
}

export function structShape(s: Struct): Shape | null {
  if (s.house) {
    if (s.house.stage !== 'house') return box(s, 66, 40); // the whole tent, as it is drawn
    // 4 tiles wide and 3 deep with one floor (as deep as the house model is); the second floor widens its front to 5
    const front = s.house.floors === 2 ? 160 : 128;
    return (s.rot ?? 0) % 2 ? { type: 'house', w: 96, h: front } : { type: 'house', w: front, h: 96 };
  }
  switch (s.kind) {
    case 'fence':
    case 'fence_mint':
    case 'fence_blush':
    case 'stone_wall':
    case 'gate':
    case 'lock_door':
    case 'shooting_plate':
      return (s.rot ?? 0) % 2 ? { type: 'rect', w: 12, h: 32 } : { type: 'rect', w: 32, h: 12 };
    // boxy furniture: the size of its model, turned with it, so it can stand flush against a wall
    case 'workbench':
      return box(s, 40, 24);
    case 'adv_workbench':
      return box(s, 34, 20);
    case 'container':
      return box(s, 28, 20);
    case 'cabinet':
      return box(s, 28, 12);
    case 'vending':
      return box(s, 34, 26);
    case 'disassembler':
      return box(s, 38, 22);
    case 'portable_gen':
      return box(s, 28, 22);
    case 'fireplace':
      return box(s, 48, 38);
    case 'fountain':
      return { type: 'circle', r: 22 }; // the whole basin
    case 'elec_well':
      return { type: 'circle', r: 13 };
    case 'mini_turret':
    case 'auto_defender':
    case 'marksman':
    case 'lamp_post':
    case 'village_lamp':
    case 'scarecrow':
      return { type: 'circle', r: 9 };
    // furniture and garden things are solid too: walkers go around them
    case 'sofa':
      return box(s, 40, 24);
    case 'bench':
      return box(s, 24, 18);
    case 'table':
      return box(s, 52, 34);
    case 'old_table':
      return { type: 'rect', w: 32, h: 32 };
    case 'frost_lamp':
      return { type: 'circle', r: 9 };
    case 'mushroom_lamp':
      return { type: 'circle', r: 7 };
    case 'obsidian_brazier':
      return { type: 'circle', r: 14 };
    case 'garden_firepit':
      return { type: 'circle', r: 21 };
    case 'sprinkler': // its turning arms reach about this far
    case 'solar_panel':
      return { type: 'circle', r: 12 };
    case 'grill':
    case 'bonfire':
      return { type: 'circle', r: 10 };
    case 'stool':
    case 'gas_stove':
      return { type: 'circle', r: 8 };
    case 'vase':
    case 'matches':
      return { type: 'circle', r: 7 };
    case 'sign':
      return { type: 'circle', r: 6 };
    // the two buildings one walks into: their real walls, corners and all
    case 'greenhouse':
      return box(s, 72, 80);
    case 'sauna':
      return box(s, 60, 54);
    case 'shop_counter':
      return (s.rot ?? 0) % 2 ? { type: 'rect', w: 28, h: 64 } : { type: 'rect', w: 64, h: 28 };
    case 'planter':
      return { type: 'rect', w: 52, h: 52 };
    case 'slab_planter':
      return (s.rot ?? 0) % 2 ? { type: 'rect', w: 80, h: 28 } : { type: 'rect', w: 28, h: 80 };
    case 'fish_tank':
      return (s.rot ?? 0) % 2 ? { type: 'rect', w: 17, h: 30 } : { type: 'rect', w: 30, h: 17 };
    case 'fish_mount':
      return (s.rot ?? 0) % 2 ? { type: 'rect', w: 10, h: 26 } : { type: 'rect', w: 26, h: 10 };
    default:
      return null;
  }
}

export function circleRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const nx = Math.max(rx, Math.min(cx, rx + rw));
  const ny = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

function finite(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

export function sanitizeName(name: string): string {
  const n = String(name || '').replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().slice(0, 14);
  return n || '연구원';
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function countAll(slots: Slot[], id: string): number {
  let n = 0;
  for (const s of slots) if (s && s.id === id) n += s.n;
  return n;
}

function removeAll(slots: Slot[], id: string, n: number) {
  let left = n;
  for (let i = slots.length - 1; i >= 0 && left > 0; i--) {
    const s = slots[i];
    if (s && s.id === id) {
      const k = Math.min(left, s.n);
      s.n -= k;
      left -= k;
      if (s.n <= 0) slots[i] = null;
    }
  }
}

export { room };

function homeWarning(s: Struct, left: number): string {
  const m = Math.max(1, Math.round(left / 60));
  const when = m >= 60 ? `약 ${Math.round(m / 60)}시간` : `약 ${m}분`;
  return s.house?.stage === 'tent'
    ? `텐트가 ${when} 뒤 사라집니다! 작업대에서 나무 100개로 집으로 업그레이드하세요.`
    : `집에 나무가 떨어져 가요! ${when} 뒤 집과 안의 물건이 사라집니다. 작업대에서 나무를 넣어 주세요.`;
}

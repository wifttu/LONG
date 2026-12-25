// Shared simulation types. Everything here is plain data so it can be sent
// over the network and saved as JSON.

import type { CompendiumCat, EquipSlot } from '../data/items';
import type { FishRecord, FishSize } from './fishsize';
import type { WreckState } from './wreck';

export interface Stack {
  id: string;
  n: number;
}
export type Slot = Stack | null;

export type Equip = Record<EquipSlot, Slot>;

export interface Buff {
  id: string;
  until: number;
}

export interface QuestProgress {
  id: string;
  counters: Record<string, number>; // kill/catch/plant/place/craft counters keyed by objective index
}

export interface FishingState {
  spot: number;
  phase: 'wait' | 'bite' | 'reel';
  t: number;          // phase deadline (world time, s)
  progress: number;   // 0..100 while reeling
  fish: string;
  decay: number;      // progress lost per second while reeling
  /** how hard the fish fights (0: it doesn't; rare and better fish do) */
  fight?: number;
  /** line tension 0..100 while reeling a fighter: 100 snaps the line */
  tension?: number;
  /** the fish is pulling until then (world time) */
  surge?: number;
  /** when it pulls next */
  nextSurge?: number;
}

export interface CookJob {
  station: number;    // struct id, or -(campfire index + 1) for map campfires
  until: number;
  out: Stack;
  left: number;       // remaining repeats after this one
  inputs: Stack[];    // inputs for one repeat
}

export interface HouseData {
  stage: 'tent' | 'house';
  placedAt: number;
  woodIn: number;     // tent upgrade deposit
  wood: number;       // decay store
  color: string;
  pin: string;
  shareTeam: boolean;
  /** the kind of power the house runs on ('none' until something that makes it is built) */
  power: 'none' | 'sustainable' | 'fuel';
  transmitter: boolean;
  solar: boolean;
  windmill: boolean;
  generator: boolean;
  fuelUntil: number;
  /** seconds of generator fuel kept while the house runs on the other kind of power */
  fuelLeft?: number;
  darkFloor: boolean;
  floors: 1 | 2;
  /** the shop upgrade: its counter outside sells while the owner is away */
  shop?: boolean;
  /** materials already put into unfinished upgrades: upgrade -> item -> count */
  paid?: Record<string, Record<string, number>>;
  broken?: boolean;   // old saves only (doors used to break); houses can't be broken, cleared on load
  colorSet?: boolean; // the house colour is chosen once and then fixed
}

export interface Plot {
  seed: string;       // plant item id
  plantedAt: number;
  grow: number;       // seconds needed
  /** it stands still, this far along (0..1): a greenhouse without power */
  held?: number;
  /** exactly this many come off it (what an old greenhouse had stored) */
  n?: number;
  /** picked before: a bush keeps its size, only the fruit comes again */
  cut?: boolean;
}

export interface Struct {
  id: number;
  kind: string;
  x: number;
  y: number;
  rot: number;        // 0 | 1 (90 deg)
  owner: string;      // player pid, '' for world-owned
  ownerName: string;
  team: string;
  hp: number;
  maxHp: number;
  color?: string;
  /** stacked furniture: how high (tiles) its base sits, on top of which thing */
  lift?: number;
  stackOn?: number;
  inv?: Slot[];
  house?: HouseData;
  plots?: (Plot | null)[];
  expires?: number;
  room?: number;       // placed inside this tent/house's room
  face?: number;       // moored boats: heading
  /** a public boat: 1 + the index of its pier in map.boats (anyone may row it; it can't be taken or broken) */
  pub?: number;
  /** a public boat: when it was last left away from its pier (it goes back after a while) */
  leftAt?: number;
  breakHits?: number;  // hits taken while its owner knocks it down
  hitAt?: number;      // world time of the last hit (it heals itself 5 minutes later)
  turret?: { disabledUntil: number; dmgTaken: number; lastShot: number };
  vend?: { sells: { stack: Stack; price: number }[]; buys: { id: string; n: number; price: number }[]; escrow: number };
  text?: string;
  gh?: { seed: string; stored: number; next: number; auto: boolean }; // old saves only: greenhouses have plots now
  /** fish displays (tank, mount): the fish put in, and the record (cm, g) for it of whoever put it there */
  show?: { fish: string; pid: string; cm?: number; g?: number };
  fuelUntil?: number;
  open?: boolean;     // gates
  powered?: boolean;  // electric devices
  off?: boolean;      // electric devices: switched off by hand
  earned?: number;    // player vending machine income
}

export interface CrateState {
  id: number;
  type: string;
  x: number;
  y: number;
  inv: Slot[];
  mk: number;
  ready: boolean;     // full and closed
  respawnAt: number;
  unlockAt: number;   // heli crates are locked for a while
  dynamic: boolean;   // airdrop / heli / treasure (removed when empty)
  expires: number;
}

export interface PlayerSave {
  inside?: number;
  inBoat?: boolean;
  /** rowing a public boat: which one (see Struct.pub) */
  boatPub?: number;
  pid: string;
  name: string;
  skin: string;
  x: number;
  y: number;
  energy: number;
  mk: number;
  inv: Slot[];
  equip: Equip;
  ammo: number;
  arrows: number;
  fuel: number;
  comp: Record<CompendiumCat, string[]>;
  quests: QuestProgress[];
  questsDone: string[];
  ach: string[];
  stats: Record<string, number>;
  blueprints: string[];
  known: string[];      // recipes cooked/crafted at least once
  fame: number;
  houseSlots: number;
  vaultUnlocked: boolean;
  vault: Slot[];
  pins: number[];       // houses whose PIN this player entered
  visited: string[];
  treasure: { x: number; y: number }[];
  team: string;
  unlocks: string[];
  daily?: DailyState;
  contestClaimed?: string;
  /** fish caught at the contest venue, not yet handed in (see sim/contest) */
  contestFish?: { week: string; fish: Record<string, number> };
  fishBest?: Record<string, FishSize>;
  friends?: { pid: string; name: string }[];
  /** animals to ride (creature ids: a hundred of each were hunted) and the one ridden ('' none) */
  mounts?: string[];
  mount?: string;
  /** older saves: the riding reindeer, and pets with the one that was out; all became mounts (see sim/mounts) */
  hasMount?: boolean;
  pets?: string[];
  pet?: string;
  dead: boolean;
}

// ---------------------------------------------------------------- network

export interface InputMsg {
  t: 'in';
  mx: number;       // movement vector -1..1
  my: number;
  run: boolean;
  ax: number;       // aim vector
  ay: number;
  fire: boolean;
}

export type ActionMsg = { t: 'act'; a: string; [k: string]: unknown };

export type ClientMsg =
  | { t: 'join'; name: string; skin: string; pid: string; password?: string; cos?: string[] }
  | InputMsg
  | ActionMsg
  | { t: 'chat'; text: string; ch: 'local' | 'global' | 'team' }
  | { t: 'typing'; on: boolean }
  | { t: 'ping'; at: number };

/** Compact entity sent in snapshots. */
export interface EntSnap {
  id: number;
  k: 'p' | 'c' | 'd' | 'b' | 'n'; // player, creature, drop, projectile, npc(traveler)
  x: number;
  y: number;
  // optional per-kind fields
  s?: string;   // sprite / item id
  nm?: string;  // name
  f?: number;   // facing angle (radians * 100, int)
  h?: number;   // hp % (0..100)
  st?: number;  // state bit flags (see EntFlags)
  e?: string;   // emote / equipped hand item
  n?: number;   // count (drops) / fame (players)
  vx?: number;  // projectile velocity
  vy?: number;
  tm?: string;  // team
  w?: string;   // worn: 'hat id|back id' (players)
  mt?: string;  // the animal they ride (players)
}

export const EntFlags = {
  DEAD: 1,
  SWIM: 2,
  BOAT: 4,
  MOUNT: 8,
  TYPING: 16,
  FISHING: 32,
  AGGRO: 64,
  RUN: 128,
  HURT: 256,
  BITE: 512,
  ATTACK: 1024,
  SLEEP: 2048,
  JUMP: 4096,
  /** drawing back to throw (others see the stance) */
  THROW_AIM: 8192,
} as const;

/** Private state for the controlling client. */
export interface MeState {
  id: number;
  pid: string;
  name: string;
  energy: number;
  mk: number;
  inv: Slot[];
  equip: Equip;
  ammo: number;
  arrows: number;
  fuel: number;
  ammoMax: number;
  buffs: Buff[];
  fullUntil: number;
  fishing: FishingState | null;
  cooking: { until: number; out: Stack; left: number } | null;
  comp: Record<CompendiumCat, string[]>;
  quests: QuestProgress[];
  questsDone: string[];
  ach: string[];
  blueprints: string[];
  known: string[];
  fame: number;
  houseSlots: number;
  houseMax: number;
  vaultUnlocked: boolean;
  vault: Slot[];
  pins: number[];
  /** animals I can ride, the one I do ride ('' none), and whether I'm in the saddle */
  mounts: string[];
  mount: string;
  riding: boolean;
  inBoat: boolean;
  treasure: { x: number; y: number }[];
  team: string;
  dead: boolean;
  respawnOptions: { id: string; name: string }[];
  aggro: number;
  admin: boolean;
  climate: number; // Biome under the player
  region: string;
  stats: Record<string, number>;
  unlocks: string[];
  daily?: DailyState;
  inside: number;
  /** my biggest fish of each kind */
  fishBest: Record<string, FishSize>;
}

export type GameEvent =
  | { k: 'chat'; from: string; text: string; ch: string; id?: number }
  /** tag 'region': the place-name notice on entering a region (the client skips it while a panel is open) */
  | { k: 'notice'; text: string; kind?: 'info' | 'good' | 'bad' | 'event'; tag?: 'region' }
  /** room: which space it happens in (0 outdoors, else the tent/house id) when that matters; others only hear it */
  | { k: 'fx'; fx: string; x: number; y: number; x2?: number; y2?: number; v?: number; id?: number; h?: number; mx?: number; on?: 'node' | 'struct'; /** a bullet stopped here: 1 leaves its mark, 2 leaves none (a room's wall) */ hole?: number; /** the placed thing a bullet hole is on (it goes when the thing goes) */ sid?: number; sp?: number; rg?: number; it?: string; a?: number[]; room?: number; /** a creature's attack: whom it goes for, and on a hit the creature that struck */ to?: number; by?: number }
  | { k: 'struct'; s: Struct }
  | { k: 'unstruct'; id: number }
  | { k: 'node'; id: number; up: boolean; hp?: number }
  | { k: 'fruit'; id: number; left: number }
  | { k: 'crate'; id: number; ready: boolean; x?: number; y?: number; type?: string; unlockAt?: number; dynamic?: boolean }
  | { k: 'uncrate'; id: number }
  | { k: 'fishspot'; id: number; left: number }
  | { k: 'ui'; ui: string; data?: unknown }
  | { k: 'marker'; id: string; x: number; y: number; label: string; until: number }
  | { k: 'ach'; id: string }
  /** an animal hunted for the hundredth time: mine to ride now */
  | { k: 'mount'; id: string }
  /** a fish landed: its size, and whether it beat my record ('me') or the island's ('island') */
  | { k: 'catch'; fish: string; cm?: number; g?: number; best?: 'me' | 'island'; again?: boolean }
  /** a shipwreck washed up on a beach (null: it sank) */
  | { k: 'wreck'; wreck: WreckState | null }
  /** the island's biggest fish of a kind changed hands */
  | { k: 'fishrec'; fish: string; rec: FishRecord }
  | { k: 'time'; time: number }
  | { k: 'weather'; w: Weather; until: number };

export interface DailyTask {
  /** the stat it counts ('fish', 'trees', 'soldMk'...) */
  kind: string;
  need: number;
  /** the stat when the task was given */
  base: number;
  reward: number;
  done: boolean;
}
export interface DailyState {
  day: string;
  tasks: DailyTask[];
}

/** Weather over the islands (rain falls as snow on the cold island, nothing falls in caves). */
export type Weather = 'clear' | 'rain' | 'fog';

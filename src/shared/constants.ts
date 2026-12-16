// Global tunables shared by client, local simulation and server.

export const TILE = 32;              // pixels per tile
export const MAP_W = 1250;           // tiles
/** the map's width before it grew east for the volcano island: west of it, everything is as it was */
export const MAP_W0 = 1000;          // tiles
/** rows of the island world; below them (out of reach and off the maps) lies the underground */
export const SURFACE_H = 1000;       // tiles
/** first row of the underground caves */
export const CAVE_TOP = 1040;        // tiles
export const MAP_H = 1200;           // tiles
export const WORLD_W = MAP_W * TILE;
export const WORLD_H = MAP_H * TILE;

export const TICK_RATE = 20;         // simulation ticks per second
export const TICK_DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY = 2;     // send a snapshot every N ticks (10 Hz)
export const VIEW_RADIUS = 900;      // px: entities further away are not sent

export const PLAYER_RADIUS = 10;
export const WALK_SPEED = 115;       // px/s
export const RUN_SPEED = 175;
export const SWIM_SPEED = 70;
export const BOAT_SPEED = 95;        // rowing: slower than walking
export const MOUNT_SPEED = 230;

export const MAX_ENERGY = 100;
export const START_MK = 100;
export const BASE_SLOTS = 16;
export const AMMO_MAX = 100;
export const ARROW_MAX = 25;

export const INTERACT_RANGE = 56;    // px
export const PICKUP_RANGE = 40;
export const FISH_RANGE = 96;
export const FISH_RANGE_TELESCOPIC = 150;
export const HEAT_RANGE = 72;
export const CLAIM_RADIUS = 6 * TILE; // house/tent claim area
export const TOWN_TURRET_RANGE = 420;

// Energy (per second unless noted)
export const ENERGY_DRAIN_IDLE = 0.035;
export const ENERGY_DRAIN_RUN = 0.22;
export const ENERGY_DRAIN_SWIM = 0.9;
export const ENERGY_DRAIN_SWIM_DEEP = 1.3; // the open sea: about 160 tiles on a full bar
export const ENERGY_DRAIN_COLD = 0.75;
export const ENERGY_FLOOR_NORMAL = 10; // plains: passive drain stops here
export const ENERGY_HEAT_REGEN = 0.9;
export const ENERGY_CHOP = 0.45;      // per swing
export const ENERGY_SHOT = 0.12;      // per shot

export const DROP_DESPAWN = 1800;     // s, dropped items/bags (30 min)
export const CAMPFIRE_LIFETIME = 600; // s
export const FISH_SPOT_MAX = 6;       // catches before depletion
export const FISH_SPOT_REGEN = 60;    // s per catch regenerated
export const AGGRO_TIME = 60;         // s a town aggressor stays hunted
export const TURRET_DISABLE_TIME = 180; // a turret knocked out by 100 damage stays stunned this long
export const TURRET_STUN_DMG = 100;

// Wildlife / enemy AI.

import { TILE } from '../constants';
import { CREATURES } from '../data/creatures';
import { isWaterTile } from '../world/mapgen';
import { MAX_STEP, standHeight } from '../world/height';
import { damagePlayer } from './combat';
import { bodyCovers, canSee, feetZ, shotClear } from './los';
import { findPath, tilePassable } from './path';
import type { Creature, Player, Proj, World } from './world';

const SLEEP_DIST = 1800;
const SPAWN_DIST = 1700;

interface SpawnSlot {
  ids: number[];
}
const spawnSlots = new WeakMap<World, SpawnSlot[]>();

export function initCreatures(w: World) {
  const slots: SpawnSlot[] = [];
  w.map.spawns.forEach((sp, i) => {
    const slot: SpawnSlot = { ids: [] };
    // wild riding reindeer are gone (a mount is an animal hunted a hundred times); the map still marks their spots
    const n = sp.creature === 'mount_elk' ? 0 : sp.n;
    for (let k = 0; k < n; k++) {
      const pos = randomNear(w, sp.x, sp.y, sp.r, sp.creature);
      const c = w.spawnCreature(sp.creature, pos.x, pos.y, i);
      c.homeX = sp.x;
      c.homeY = sp.y;
      c.homeR = Math.max(sp.r, 160);
      c.sleeping = true;
      slot.ids.push(c.id);
    }
    slots.push(slot);
  });
  spawnSlots.set(w, slots);
}

function swimmer(type: string): boolean {
  return type === 'duck' || type === 'seal' || type === 'ghost' || type === 'ghost_big';
}

function randomNear(w: World, x: number, y: number, r: number, type: string): { x: number; y: number } {
  for (let i = 0; i < 20; i++) {
    const a = w.rng.range(0, Math.PI * 2);
    const d = w.rng.range(0, r);
    const nx = x + Math.cos(a) * d;
    const ny = y + Math.sin(a) * d;
    if (!w.blocked(nx, ny, 12, null) && (swimmer(type) || !isWaterTile(w.tileAt(nx, ny)))) return { x: nx, y: ny };
  }
  return { x, y };
}

/** No more than this many animals from the admin menu at a time. */
export const SUMMON_MAX = 30;
/** Animals called up from the admin menu that are still alive. */
export function summonedAnimals(w: World): Creature[] {
  return [...w.creatures.values()].filter((c) => c.summoned && c.state !== 'dead');
}

/**
 * The admin menu: `n` animals of a kind on open ground in front of the player
 * (`dir`: which way that is), far enough away for a shy one not to run at once.
 * They behave and drop things like any other; they don't come back once killed.
 * Returns how many found a place.
 */
export function summonAnimals(w: World, p: Player, type: string, n: number, dir: number): number {
  const def = CREATURES[type];
  const far = Math.max(4.5 * TILE, def.behavior === 'flee' ? (def.sight ?? 150) * 0.8 + TILE : 0);
  const spots: { x: number; y: number; cost: number }[] = [];
  for (let r = 3 * TILE; r <= 11 * TILE; r += TILE * 0.75) {
    for (let k = -24; k < 24; k++) {
      const turn = (k / 24) * Math.PI;
      spots.push({ x: p.x + Math.cos(dir + turn) * r, y: p.y + Math.sin(dir + turn) * r, cost: Math.abs(r - far) / TILE + Math.abs(turn) * 2.5 });
    }
  }
  spots.sort((a, b) => a.cost - b.cost);
  const level = standHeight(w.map, p.x, p.y);
  const got: Creature[] = [];
  // on the player's own level and in plain sight first; behind something only when there is no room there
  for (const plain of [true, false]) {
    for (const s of spots) {
      if (got.length >= n) return got.length;
      if (w.blocked(s.x, s.y, def.radius, null) || (!swimmer(type) && isWaterTile(w.tileAt(s.x, s.y)))) continue;
      if (got.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < def.radius * 2 + 10)) continue;
      if (plain && (Math.abs(standHeight(w.map, s.x, s.y) - level) > 1 || !canSee(w, p.x, p.y, s.x, s.y))) continue;
      const c = w.spawnCreature(type, s.x, s.y, -1);
      c.summoned = true;
      c.face = Math.atan2(p.y - s.y, p.x - s.x);
      // a moment to look at it before it charges
      c.calmUntil = w.time + 1.5;
      got.push(c);
    }
  }
  return got.length;
}

export function updateAI(w: World, dt: number) {
  const now = w.time;
  const players = [...w.players.values()].filter((p) => !p.dead && !p.inside);
  const watchers = players;
  for (const c of w.creatures.values()) {
    // sleep when no player is near
    if (w.tick % 20 === c.id % 20) {
      let near = false;
      for (const p of watchers) if (Math.abs(p.x - c.x) < SLEEP_DIST && Math.abs(p.y - c.y) < SLEEP_DIST) near = true;
      c.sleeping = !near;
    }
    if (c.state === 'dead') {
      c.strikeAt = 0;
      if (now >= c.respawnAt && c.spawn >= 0) {
        // respawn only out of sight of players
        const sp = w.map.spawns[c.spawn];
        let seen = false;
        for (const p of watchers) if (Math.abs(p.x - sp.x) < 600 && Math.abs(p.y - sp.y) < 500) seen = true;
        let inRange = false;
        for (const p of watchers) if (Math.abs(p.x - sp.x) < SPAWN_DIST * 2 && Math.abs(p.y - sp.y) < SPAWN_DIST * 2) inRange = true;
        if (!seen || !inRange) {
          const pos = randomNear(w, sp.x, sp.y, sp.r, c.type);
          c.x = pos.x;
          c.y = pos.y;
          c.hp = c.maxHp;
          c.state = 'idle';
          c.target = 0;
          c.t = 1;
        }
      }
      continue;
    }
    if (c.sleeping) {
      // nobody about any more (the one it chased went indoors, say): it gives up the chase
      if (c.state === 'chase' || c.state === 'search') {
        c.state = 'return';
        c.calmUntil = now + 10;
      }
      continue;
    }
    thinkCreature(w, c, dt, players);
  }
}

function moveCreature(w: World, c: Creature, dx: number, dy: number, speed: number, dt: number): boolean {
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    c.vx = c.vy = 0;
    return true;
  }
  const def = CREATURES[c.type];
  const vx = (dx / len) * speed;
  const vy = (dy / len) * speed;
  const nx = c.x + vx * dt;
  const ny = c.y + vy * dt;
  const ok = (x: number, y: number) => !w.blocked(x, y, def.radius, null, false, c) && (swimmer(c.type) || !isWaterTile(w.tileAt(x, y))) && (c.summoned || !w.townAt(x, y));
  let moved = false;
  if (ok(nx, c.y)) {
    c.x = nx;
    moved = true;
  }
  if (ok(c.x, ny)) {
    c.y = ny;
    moved = true;
  }
  if (!moved) {
    // slide around whatever is in the way
    const side = (Math.floor(w.time / 1.5) + c.id) % 2 ? 1 : -1;
    const sx = c.x - (vy / speed) * side * speed * dt;
    const sy = c.y + (vx / speed) * side * speed * dt;
    if (ok(sx, sy)) {
      c.x = sx;
      c.y = sy;
      moved = true;
    }
  }
  if (!moved) c.t = 0; // pick a new wander target next time
  c.vx = vx;
  c.vy = vy;
  c.face = Math.atan2(vy, vx);
  return moved;
}

// ---------------------------------------------------------------- navigation

interface Nav {
  path: { x: number; y: number }[];
  i: number;
  gx: number;
  gy: number;
  at: number;
  stuck: number;
}
const navs = new WeakMap<Creature, Nav>();
let pathTick = -1;
let pathBudget = 0;

/** Can the creature walk straight to (gx,gy)? Short, same level band, no wall tiles or water in between. */
function straightWalk(w: World, c: Creature, gx: number, gy: number): boolean {
  const d = Math.hypot(gx - c.x, gy - c.y);
  if (d > 220) return false;
  const steps = Math.max(1, Math.ceil(d / 12));
  let px = c.x;
  let py = c.y;
  const swim = swimmer(c.type);
  for (let i = 1; i <= steps; i++) {
    const x = c.x + ((gx - c.x) * i) / steps;
    const y = c.y + ((gy - c.y) * i) / steps;
    const ti = Math.floor(y / TILE) * w.map.w + Math.floor(x / TILE);
    if (!tilePassable(w, ti, swim)) return false;
    if (standHeight(w.map, x, y) - standHeight(w.map, px, py) > MAX_STEP) return false;
    if (Math.abs(standHeight(w.map, x, y) - standHeight(w.map, px, py)) > 1) return false; // no blind drops either
    px = x;
    py = y;
  }
  return true;
}

/** Move towards (gx,gy) along a path around cliffs, water and walls. */
function navTo(w: World, c: Creature, gx: number, gy: number, speed: number, dt: number) {
  if (straightWalk(w, c, gx, gy)) {
    navs.delete(c);
    moveCreature(w, c, gx - c.x, gy - c.y, speed, dt);
    return;
  }
  if (pathTick !== w.tick) {
    pathTick = w.tick;
    pathBudget = 3;
  }
  let nav = navs.get(c);
  const goalMoved = !nav || Math.hypot(nav.gx - gx, nav.gy - gy) > 48;
  const stale = !nav || w.time - nav.at > 3 || nav.i >= nav.path.length || nav.stuck > 0.8;
  if ((goalMoved && (!nav || w.time - nav.at > 0.6)) || stale) {
    if (pathBudget > 0) {
      pathBudget--;
      const path = findPath(w, c.x, c.y, gx, gy, { swim: swimmer(c.type), maxNodes: 4000 });
      nav = { path: path ?? [], i: 0, gx, gy, at: w.time, stuck: 0 };
      navs.set(c, nav);
    }
  }
  if (!nav || nav.i >= nav.path.length) {
    moveCreature(w, c, gx - c.x, gy - c.y, speed, dt);
    return;
  }
  // skip waypoints already reached (or passed)
  while (nav.i < nav.path.length - 1 && Math.hypot(nav.path[nav.i].x - c.x, nav.path[nav.i].y - c.y) < 14) nav.i++;
  // look ahead: aim for the furthest waypoint reachable in a straight line
  let k = nav.i;
  for (let j = Math.min(nav.path.length - 1, nav.i + 4); j > nav.i; j--) {
    if (straightWalk(w, c, nav.path[j].x, nav.path[j].y)) {
      k = j;
      break;
    }
  }
  const wp = nav.path[k];
  const bx = c.x;
  const by = c.y;
  moveCreature(w, c, wp.x - c.x, wp.y - c.y, speed, dt);
  if (Math.hypot(c.x - bx, c.y - by) < speed * dt * 0.3) nav.stuck += dt;
  else nav.stuck = 0;
  if (Math.hypot(wp.x - c.x, wp.y - c.y) < 14 && k === nav.path.length - 1) nav.i = nav.path.length;
}

// ---------------------------------------------------------------- behaviour

/** Towns and the ground around ferry docks: hostiles never follow players there. */
function safeSpot(w: World, x: number, y: number): boolean {
  if (w.townAt(x, y)) return true;
  for (const d of w.map.docks) if (Math.abs(d.x - x) < 260 && Math.abs(d.y - y) < 260) return true;
  return false;
}

/** How near (centre to centre, px) a melee creature must be to strike. */
function meleeReach(c: Creature, t: Player): number {
  const def = CREATURES[c.type];
  return (def.attackRange ?? 30) + def.radius + t.radius;
}
/** A target may slip this much further away while the creature draws back, and is still hit (px). */
const STRIKE_SLACK = 12;

/** The blow of an attack begun earlier lands now, if its target is still within reach. */
function strike(w: World, c: Creature) {
  const t = w.players.get(c.strikeOn ?? 0);
  c.strikeAt = 0;
  if (!t || t.dead || t.inside || Math.hypot(t.x - c.x, t.y - c.y) > meleeReach(c, t) + STRIKE_SLACK) return;
  if (!bodyCovers(w, t.x, t.y, feetZ(w, c.x, c.y))) return;
  damagePlayer(w, t, CREATURES[c.type].dmg ?? 5, null, { creature: true, by: c.id });
}

function thinkCreature(w: World, c: Creature, dt: number, players: Player[]) {
  const def = CREATURES[c.type];
  const now = w.time;
  c.t -= dt;
  if (c.strikeAt && now >= c.strikeAt) strike(w, c);
  let nearest: Player | null = null;
  let nd = Infinity;
  for (const p of players) {
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < nd) {
      nd = d;
      nearest = p;
    }
  }
  let sight = def.sight ?? 150;
  if (w.isNight() && def.behavior === 'aggressive') sight *= 1.3;
  const homeD = Math.hypot(c.x - c.homeX, c.y - c.homeY);
  const b = def.behavior;

  if (b === 'flee' || b === 'mount') {
    if (nearest && nd < sight * 0.8 && !nearest.typing) {
      c.state = 'flee';
      c.target = nearest.id;
      c.t = 2.5;
    }
    if (c.state === 'flee') {
      const t = w.players.get(c.target);
      if (!t || c.t <= 0) c.state = 'idle';
      else moveCreature(w, c, c.x - t.x, c.y - t.y, def.speed, dt);
      return;
    }
    wander(w, c, def.speed * 0.35, dt);
    return;
  }

  const hostileNow = b === 'aggressive' || b === 'ghost' || b === 'soldier' || b === 'boss' || (b === 'defensive' && c.angryUntil > now);
  // how far from home a hostile follows; enemies guard their ground
  const leash = Math.max(c.homeR * 1.8, 420);

  // ---- perception: look for the nearest player we can actually see
  if (hostileNow && now >= c.lookAt) {
    c.lookAt = now + 0.25 + (c.id % 5) * 0.02;
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of players) {
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      // the current target is tracked a little further than first noticed
      const range = p.id === c.target && c.state === 'chase' ? sight * 1.2 : sight;
      if (safeSpot(w, p.x, p.y)) continue; // towns and ferry docks are safe
      if (d > range || d >= bd) continue;
      if (b === 'defensive' && c.lastHitBy && p.id !== c.lastHitBy && d > 60) continue;
      if (!canSee(w, c.x, c.y, p.x, p.y)) continue;
      best = p;
      bd = d;
    }
    c.seen = !!best;
    if (best) {
      c.target = best.id;
      c.seenX = best.x;
      c.seenY = best.y;
      c.seenAt = now;
      if (c.state !== 'chase' && !(c.state === 'return' && homeD > c.homeR) && now >= (c.calmUntil ?? 0)) {
        c.state = 'chase';
        c.chaseStart = now;
      }
    }
  }
  // being shot reveals the shooter's position
  if (hostileNow && c.hurtUntil > now && c.lastHitBy && c.state !== 'return') {
    const a = w.players.get(c.lastHitBy);
    if (a && !a.dead && !a.inside && now - c.seenAt > 0.5) {
      c.target = a.id;
      c.seenX = a.x;
      c.seenY = a.y;
      c.seenAt = now;
      if (c.state !== 'chase' && c.state !== 'search' && !safeSpot(w, a.x, a.y)) {
        c.state = 'search';
        c.t = 99;
        c.chaseStart = now;
        c.calmUntil = 0;
      }
    }
  }
  if (!hostileNow && (c.state === 'chase' || c.state === 'search')) c.state = homeD > c.homeR ? 'return' : 'idle';
  // give up: too far from home, chased too long, or the target reached a town or dock
  const tgt = w.players.get(c.target);
  if ((c.state === 'chase' || c.state === 'search') && b !== 'ghost' &&
    (homeD > leash || now - (c.chaseStart ?? now) > 25 || (tgt && safeSpot(w, tgt.x, tgt.y)))) {
    c.state = 'return';
    c.calmUntil = now + 10;
  }

  if (c.state === 'return') {
    navTo(w, c, c.homeX, c.homeY, def.speed * 0.8, dt);
    if (homeD < c.homeR * 0.5) c.state = 'idle';
    if (c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + 5 * dt);
    return;
  }

  if (c.state === 'chase') {
    const t = w.players.get(c.target);
    if (!t || t.dead || t.inside) {
      // gone, or safe inside a tent or house: give up
      c.state = 'return';
      c.calmUntil = now + 10;
      return;
    }
    if (!c.seen) {
      // lost sight: run to where it was last seen, then search around
      c.state = 'search';
      c.t = 99;
    } else {
      const d = Math.hypot(t.x - c.x, t.y - c.y);
      if (def.ranged) {
        const range = def.attackRange ?? 300;
        const clear = d < range && shotClear(w, c.x, c.y, t.x, t.y);
        if (!clear || d > range * 0.6) navTo(w, c, t.x, t.y, def.speed, dt);
        else {
          // in a firing position: strafe a little
          const s = Math.sin(now * 1.3 + c.id) > 0 ? 1 : -1;
          moveCreature(w, c, -(t.y - c.y) * s, (t.x - c.x) * s, def.speed * 0.4, dt);
        }
        c.face = Math.atan2(t.y - c.y, t.x - c.x);
        if (clear && now - c.lastAttack > 1 / (def.attackRate ?? 1)) {
          c.lastAttack = now;
          const ang = Math.atan2(t.y - c.y, t.x - c.x) + (w.rng.float() - 0.5) * 0.22;
          const spd = 850;
          const p: Proj = {
            id: w.newId(), kind: 'bullet', x: c.x + Math.cos(ang) * 16, y: c.y + Math.sin(ang) * 16, sx: c.x, sy: c.y,
            vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, owner: c.id, ownerPid: '', dmg: def.dmg ?? 5, range: range + 60,
            falloff: 0.3, radius: 0, structDmg: 0, pierce: false, fromCreature: true, item: 'enemy', z: feetZ(w, c.x, c.y),
          };
          w.projs.set(p.id, p);
          w.emitNear(c.x, c.y, { k: 'fx', fx: 'shot', x: c.x, y: c.y, id: c.id, v: Math.round(ang * 100), sp: spd, rg: range + 60, h: Math.round((p.z + 0.75) * 100), it: def.gun });
        }
      } else {
        const level = bodyCovers(w, t.x, t.y, feetZ(w, c.x, c.y));
        // it comes up until its head is at the target, not into it
        if (d > (def.attackRange ?? 30) + def.radius || !level) navTo(w, c, t.x, t.y, def.speed, dt);
        else {
          c.vx = c.vy = 0;
          c.face = Math.atan2(t.y - c.y, t.x - c.x);
        }
        if (d < meleeReach(c, t) && level && !c.strikeAt && now - c.lastAttack > 1 / (def.attackRate ?? 1)) {
          // it draws back to strike; the blow lands a moment later (see strike)
          c.lastAttack = now;
          c.strikeAt = now + (def.attack?.hit ?? 0);
          c.strikeOn = t.id;
          c.side = c.side === 1 ? -1 : 1;
          w.emitNear(c.x, c.y, { k: 'fx', fx: 'catk', x: c.x, y: c.y, id: c.id, to: t.id, v: c.side });
        }
      }
      return;
    }
  }

  if (c.state === 'search' && w.players.get(c.target)?.inside) {
    c.state = homeD > c.homeR ? 'return' : 'idle';
    c.calmUntil = now + 10;
  }
  if (c.state === 'search') {
    const d = Math.hypot(c.seenX - c.x, c.seenY - c.y);
    if (d > 20 && now - c.seenAt < 6) navTo(w, c, c.seenX, c.seenY, def.speed * 0.9, dt);
    else {
      // look around for a moment, then give up
      if (c.t > 50) c.t = 2.5; // arrived: look around for a few seconds
      c.vx = c.vy = 0;
      c.face += dt * 2.2;
      if (c.t <= 0 || now - c.seenAt > 9) {
        c.state = homeD > c.homeR ? 'return' : 'idle';
        c.t = 0;
      }
    }
    return;
  }
  wander(w, c, def.speed * 0.3, dt);
}

function wander(w: World, c: Creature, speed: number, dt: number) {
  if (c.t <= 0) {
    c.t = w.rng.range(2, 6);
    if (w.rng.chance(0.4)) {
      c.tx = c.x;
      c.ty = c.y;
    } else {
      const a = w.rng.range(0, Math.PI * 2);
      const d = w.rng.range(20, c.homeR);
      c.tx = c.homeX + Math.cos(a) * d;
      c.ty = c.homeY + Math.sin(a) * d;
    }
    c.state = 'wander';
  }
  const dx = c.tx - c.x;
  const dy = c.ty - c.y;
  if (Math.hypot(dx, dy) > 8) moveCreature(w, c, dx, dy, speed, dt);
  else c.vx = c.vy = 0;
}

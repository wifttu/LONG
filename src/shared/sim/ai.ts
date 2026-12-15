// Wildlife / enemy AI and bot researchers.

import { STORE_SKINS } from '../data/skins';
import { randomLook } from '../data/looks';
import { TILE } from '../constants';
import { CREATURES } from '../data/creatures';
import { ITEMS } from '../data/items';
import { SHOPS } from '../data/shops';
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
    // wild riding reindeer are gone (the mount is bought from the merchant); the map still marks their spots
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

export function updateAI(w: World, dt: number) {
  const now = w.time;
  const players = [...w.players.values()].filter((p) => !p.dead && !p.inside);
  const humans = players.filter((p) => !p.bot);
  const watchers = humans.length ? humans : players;
  for (const c of w.creatures.values()) {
    // sleep when no player is near
    if (w.tick % 20 === c.id % 20) {
      let near = false;
      for (const p of watchers) if (Math.abs(p.x - c.x) < SLEEP_DIST && Math.abs(p.y - c.y) < SLEEP_DIST) near = true;
      c.sleeping = !near;
    }
    if (c.state === 'dead') {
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
  const ok = (x: number, y: number) => !w.blocked(x, y, def.radius, null, false, c) && (swimmer(c.type) || !isWaterTile(w.tileAt(x, y))) && !w.townAt(x, y);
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

function thinkCreature(w: World, c: Creature, dt: number, players: Player[]) {
  const def = CREATURES[c.type];
  const now = w.time;
  c.t -= dt;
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
          w.emitNear(c.x, c.y, { k: 'fx', fx: 'shot', x: c.x, y: c.y, id: c.id, v: Math.round(ang * 100), sp: spd, rg: range + 60, h: Math.round((p.z + 0.75) * 100) });
        }
      } else {
        const reach = (def.attackRange ?? 30) + def.radius + t.radius;
        const level = bodyCovers(w, t.x, t.y, feetZ(w, c.x, c.y));
        if (d > (def.attackRange ?? 30) + 6 || !level) navTo(w, c, t.x, t.y, def.speed, dt);
        else {
          c.vx = c.vy = 0;
          c.face = Math.atan2(t.y - c.y, t.x - c.x);
        }
        if (d < reach && level && now - c.lastAttack > 1 / (def.attackRate ?? 1)) {
          c.lastAttack = now;
          damagePlayer(w, t, def.dmg ?? 5, null, { creature: true });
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

// ---------------------------------------------------------------- bots

export interface BotBrain {
  goal: 'fish' | 'sell' | 'chop' | 'wander' | 'fight';
  tx: number;
  ty: number;
  t: number;
  bandit: boolean;
  stuck: number;
  lastX: number;
  lastY: number;
  detour: number;
  detourAng: number;
  chatT: number;
  target: number;
  spot: number;
}

const BOT_NAMES = ['하늘연구원', '북극곰', '연어장인', '낚시꾼민', '토끼발', '오로라', '나무꾼K', '빙하', '수달씨', '모닥불', '이끼', '자작나무', '별빛', '해초', '눈송이', '바람개비'];
const BOT_LINES = [
  '오늘 물고기 잘 잡히네요', '여기 땅 제 거예요!', '텐트 어디에 칠까...', '누가 나무 좀 팔아요', '벙커 가실 분?', '공중 보급 어디 떨어졌어요?',
  '이 근처 늑대 조심하세요', '무지개송어 잡았다!', '안녕하세요~', '잭슨 잡화점 물건 좋네요', 'ㅋㅋㅋ', '도감 언제 다 채우지',
];
const BANDIT_LINES = ['가진 거 다 내놔!', '여긴 내 구역이다', '나한테서 도망칠 수 있을까?', '네 텐트 봐뒀다'];

export function makeBots(w: World, n: number) {
  for (let i = 0; i < n; i++) {
    const brain: BotBrain = {
      goal: 'fish', tx: 0, ty: 0, t: 0, bandit: w.cfg.PVP && w.rng.chance(0.3), stuck: 0, lastX: 0, lastY: 0, detour: 0, detourAng: 0,
      chatT: w.rng.range(20, 90), target: 0, spot: 0,
    };
    // bots dress up like players: mostly their own made-up looks, now and then a store skin
    const skin = i % 4 === 3 ? STORE_SKINS[(i >> 2) % STORE_SKINS.length] : randomLook(() => w.rng.float());
    const p = w.addPlayer({ name: BOT_NAMES[i % BOT_NAMES.length], skin, pid: 'bot-' + i }, { bot: brain });
    w.give(p, 'rod', 1);
    w.give(p, 'hatchet', 1);
    p.mk = 300;
    if (brain.bandit) {
      w.give(p, 'pistol', 1);
      p.ammo = 60;
    }
    p.equip.hand = { id: 'rod', n: 1 };
    p.inv = p.inv.map((s) => (s && s.id === 'rod' ? null : s));
  }
}

function botAct(w: World, p: Player, a: string, extra: Record<string, unknown> = {}) {
  w.hooks.handleAction(w, p, { t: 'act', a, ...extra });
}

function equip(w: World, p: Player, id: string) {
  if (p.equip.hand?.id === id) return true;
  const i = p.inv.findIndex((s) => s && s.id === id);
  if (i < 0) return false;
  botAct(w, p, 'equip', { slot: i });
  return p.equip.hand?.id === id;
}

function steer(w: World, p: Player, brain: BotBrain, tx: number, ty: number, run = false): number {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 6) {
    p.input.mx = p.input.my = 0;
    return d;
  }
  let ang = Math.atan2(dy, dx);
  if (brain.detour > 0) ang += brain.detourAng;
  const nx = Math.cos(ang);
  const ny = Math.sin(ang);
  // avoid walking into deep water
  const ahead = w.tileAt(p.x + nx * 40, p.y + ny * 40);
  if (isWaterTile(ahead) && !isWaterTile(w.tileAt(tx, ty))) {
    brain.detour = 1;
    brain.detourAng = (w.rng.chance(0.5) ? 1 : -1) * 1.2;
  }
  p.input.mx = nx;
  p.input.my = ny;
  p.input.run = run && p.energy > 40;
  p.input.ax = nx;
  p.input.ay = ny;
  return d;
}

export function botThink(w: World, p: Player, dt: number) {
  const brain = p.bot!;
  if (p.dead) {
    if (w.time - p.deadAt > 5) {
      const opts = w.respawnOptions(p).filter((o) => !o.id.includes('swamp'));
      w.respawn(p, w.rng.pick(opts).id);
      w.give(p, 'rod', 1);
      if (brain.bandit) {
        w.give(p, 'pistol', 1);
        p.ammo = 40;
      }
    }
    return;
  }
  brain.t -= dt;
  brain.chatT -= dt;
  if (brain.detour > 0) brain.detour -= dt;
  p.input.fire = false;

  // stuck detection
  if (w.tick % 20 === 0) {
    if (Math.hypot(p.x - brain.lastX, p.y - brain.lastY) < 10 && (p.input.mx || p.input.my)) {
      brain.stuck++;
      brain.detour = 1.2;
      brain.detourAng = (w.rng.chance(0.5) ? 1 : -1) * (0.8 + w.rng.float());
      if (brain.stuck > 6) {
        brain.goal = 'wander';
        brain.t = 0;
        brain.stuck = 0;
      }
    } else brain.stuck = 0;
    brain.lastX = p.x;
    brain.lastY = p.y;
  }

  if (brain.chatT <= 0) {
    brain.chatT = w.rng.range(60, 180);
    const lines = brain.bandit && w.rng.chance(0.5) ? BANDIT_LINES : BOT_LINES;
    w.hooks.handleAction(w, p, { t: 'chat', text: w.rng.pick(lines), ch: 'local' });
  }

  // eat when hungry
  if (p.energy < 45 && !p.fishing) {
    const i = p.inv.findIndex((s) => s && ITEMS[s.id]?.food && (ITEMS[s.id].food!.energy > 0) && !ITEMS[s.id].raw);
    if (i >= 0) botAct(w, p, 'use', { slot: i });
    else if (p.energy < 30) {
      // cook a fish at the nearest campfire if possible
      const fishI = p.inv.findIndex((s) => s && ITEMS[s.id]?.cat === 'fish');
      const fire = w.map.campfires.reduce((best, c) => (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? c : best), w.map.campfires[0]);
      if (fishI >= 0 && Math.hypot(fire.x - p.x, fire.y - p.y) < 60) {
        botAct(w, p, 'cook', { station: -(w.map.campfires.indexOf(fire) + 1), slots: [fishI], times: 1 });
      }
    }
  }
  if (p.energy < 25 && !p.fishing) {
    // rest at the nearest fire
    const fire = w.map.campfires.reduce((best, c) => (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? c : best), w.map.campfires[0]);
    if (Math.hypot(fire.x - p.x, fire.y - p.y) < 1500) {
      if (steer(w, p, brain, fire.x + 30, fire.y) < 40) {
        p.input.mx = p.input.my = 0;
      }
      return;
    }
  }

  // bandits pick fights with nearby humans
  if (brain.bandit && w.cfg.PVP) {
    let target: Player | null = null;
    for (const o of w.players.values()) {
      if (o === p || o.dead || o.bot || o.inside) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < 260 && !w.townAt(p.x, p.y) && !w.townAt(o.x, o.y) && canSee(w, p.x, p.y, o.x, o.y)) target = o;
    }
    if (target && (p.ammo > 0)) {
      p.fishing = null;
      equip(w, p, 'pistol');
      const d = steer(w, p, brain, target.x, target.y);
      if (d < 180) {
        p.input.mx = p.input.my = 0;
      }
      p.input.ax = target.x - p.x;
      p.input.ay = target.y - p.y;
      const l = Math.hypot(p.input.ax, p.input.ay) || 1;
      p.input.ax /= l;
      p.input.ay /= l;
      p.input.fire = d < 300;
      return;
    }
  }
  // defend against wildlife
  for (const c of w.creatures.values()) {
    if (c.state === 'chase' && c.target === p.id && Math.hypot(c.x - p.x, c.y - p.y) < 120) {
      p.fishing = null;
      if (!equip(w, p, 'pistol')) equip(w, p, 'hatchet');
      p.input.ax = (c.x - p.x) / 100;
      p.input.ay = (c.y - p.y) / 100;
      const l = Math.hypot(p.input.ax, p.input.ay) || 1;
      p.input.ax /= l;
      p.input.ay /= l;
      p.input.fire = true;
      p.input.mx = p.input.my = 0;
      return;
    }
  }

  const fishCount = p.inv.reduce((n, s) => n + (s && ITEMS[s.id]?.cat === 'fish' ? s.n : 0), 0);
  if (fishCount >= 6 && brain.goal !== 'sell') {
    brain.goal = 'sell';
    brain.t = 0;
  }

  switch (brain.goal) {
    case 'fish': {
      if (!p.equip.hand || ITEMS[p.equip.hand.id]?.tool !== 'rod') {
        if (!equip(w, p, 'rod')) {
          brain.goal = 'sell';
          return;
        }
      }
      if (!brain.spot) {
        let best = 0;
        let bd = 1400;
        for (const f of w.map.fishSpots) {
          if (f.table === 'cave' || f.table === 'swamp' || f.table === 'lake_heart') continue;
          const d = Math.hypot(f.x - p.x, f.y - p.y) + w.rng.range(0, 200);
          if (d < bd && (w.fishLeft.get(f.id) ?? 6) > 0) {
            bd = d;
            best = f.id;
          }
        }
        if (!best) {
          brain.goal = 'wander';
          brain.t = 0;
          return;
        }
        brain.spot = best;
        // stand on land next to the spot
        const f = w.map.fishSpots.find((s) => s.id === best)!;
        let sx = f.x;
        let sy = f.y;
        for (let r = 1; r < 5; r++) {
          let found = false;
          for (let a = 0; a < 8 && !found; a++) {
            const x = f.x + Math.cos((a / 8) * Math.PI * 2) * r * TILE;
            const y = f.y + Math.sin((a / 8) * Math.PI * 2) * r * TILE;
            if (!isWaterTile(w.tileAt(x, y)) && !w.blocked(x, y, 12, p)) {
              sx = x;
              sy = y;
              found = true;
            }
          }
          if (found) break;
        }
        brain.tx = sx;
        brain.ty = sy;
        brain.t = 60;
      }
      if (p.fishing) {
        p.input.mx = p.input.my = 0;
        if (p.fishing.phase === 'bite' || p.fishing.phase === 'reel') {
          if (w.tick % 3 === 0) botAct(w, p, 'reel');
        }
        return;
      }
      const d = steer(w, p, brain, brain.tx, brain.ty);
      if (d < 24) {
        p.input.mx = p.input.my = 0;
        botAct(w, p, 'fishCast', { spot: brain.spot });
        if (!p.fishing) {
          brain.spot = 0;
          if (w.rng.chance(0.3)) {
            brain.goal = 'chop';
            brain.t = 0;
          }
        }
      }
      if (brain.t <= 0) brain.spot = 0;
      return;
    }
    case 'sell': {
      // nearest town with a kitchen or general store
      if (brain.t <= 0) {
        let best: { x: number; y: number } | null = null;
        let bd = Infinity;
        for (const n of w.map.npcs) {
          if (n.shop !== 'kitchen' && n.shop !== 'general') continue;
          const d = Math.hypot(n.x - p.x, n.y - p.y);
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
        if (!best || bd > 2500) {
          // too far: just drop the plan
          brain.goal = 'fish';
          return;
        }
        brain.tx = best.x;
        brain.ty = best.y + 30;
        brain.t = 90;
      }
      const d = steer(w, p, brain, brain.tx, brain.ty);
      if (d < 40) {
        const shopNpc = w.map.npcs.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < 70 && (n.shop === 'kitchen' || n.shop === 'general'));
        if (shopNpc) {
          for (let i = 0; i < p.inv.length; i++) {
            const s = p.inv[i];
            if (s && ITEMS[s.id]?.cat === 'fish') botAct(w, p, 'sell', { shop: shopNpc.shop, slot: i, n: s.n, x: shopNpc.x, y: shopNpc.y });
          }
          for (let i = 0; i < p.inv.length; i++) {
            const s = p.inv[i];
            if (s && (s.id === 'wood' || ITEMS[s.id]?.cat === 'trophy')) botAct(w, p, 'sell', { shop: 'general', slot: i, n: s.n, x: shopNpc.x, y: shopNpc.y });
          }
        }
        brain.goal = w.rng.chance(0.7) ? 'fish' : 'wander';
        brain.spot = 0;
        brain.t = 0;
      }
      return;
    }
    case 'chop': {
      if (!equip(w, p, 'hatchet')) {
        brain.goal = 'fish';
        return;
      }
      if (brain.t <= 0) {
        let best = 0;
        let bd = 700;
        for (const id of w.gridQuery(w.nodeGrid, p.x, p.y, 700)) {
          const n = w.map.nodes[id - 1];
          if (!['oak', 'pine', 'snowpine', 'autumntree', 'appletree'].includes(n.kind) || !w.nodeAlive(id)) continue;
          const d = Math.hypot(n.x - p.x, n.y - p.y);
          if (d < bd) {
            bd = d;
            best = id;
          }
        }
        if (!best) {
          brain.goal = 'fish';
          return;
        }
        brain.target = best;
        const n = w.map.nodes[best - 1];
        brain.tx = n.x;
        brain.ty = n.y + 22;
        brain.t = 30;
      }
      const n = w.map.nodes[brain.target - 1];
      if (!n || !w.nodeAlive(brain.target)) {
        brain.t = 0;
        if (w.rng.chance(0.4)) brain.goal = 'fish';
        return;
      }
      const d = steer(w, p, brain, brain.tx, brain.ty);
      if (d < 18) {
        p.input.mx = p.input.my = 0;
        p.input.ax = 0;
        p.input.ay = -1;
        p.input.fire = true;
      }
      return;
    }
    case 'wander':
    default: {
      if (brain.t <= 0) {
        brain.tx = p.x + w.rng.range(-400, 400);
        brain.ty = p.y + w.rng.range(-400, 400);
        if (isWaterTile(w.tileAt(brain.tx, brain.ty))) {
          brain.tx = p.x;
          brain.ty = p.y;
        }
        brain.t = w.rng.range(6, 14);
        if (w.rng.chance(0.5)) brain.goal = 'fish';
      }
      steer(w, p, brain, brain.tx, brain.ty);
    }
  }
  void SHOPS;
}

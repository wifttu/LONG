// Attacks, projectiles, explosions, turrets and power.

import { AGGRO_TIME, CLAIM_RADIUS, ENERGY_CHOP, ENERGY_SHOT, TICK_RATE, TILE, TOWN_TURRET_RANGE, TURRET_DISABLE_TIME, TURRET_STUN_DMG } from '../constants';
import { CREATURES } from '../data/creatures';
import { ITEMS, POWER_TOOLS, type WeaponDef } from '../data/items';
import { NODE_KINDS, NODE_REACH, T, boxClosest, nodeGap } from '../world/mapgen';
import { MAX_STEP, groundAt } from '../world/height';
import { hash2 } from '../rng';
import { QUESTS } from '../data/progress';
import { removeItem } from './inventory';
import { pumps, tendCrops, tendGreenhouse } from './farm';
import { POWER_USE, powerPlan, type PowerPlan } from './power';
import { SHOT_Z, TURRET_Z, bodyCovers, feetZ, feetZIn, flightStop, roomStop, segRect, segRound, shotClear, structCovers, structSpan } from './los';
import type { Struct } from './types';
import { STRUCT_HP } from './structhp';
import { STRUCT_TOP, roomHome, roomRect, structShape, structTop, type Creature, type Drop, type Player, type Proj, type World } from './world';

/** Trees and rocks show 25 HP per hit they can take (a 4-hit oak: 100). */
export const NODE_HP_UNIT = 25;

export { STRUCT_HP } from './structhp';

const TURRETS: Record<string, { dmg: number; rate: number; range: number; power: boolean }> = {
  mini_turret: { dmg: 6, rate: 2, range: 240, power: false },
  auto_defender: { dmg: 10, rate: 4, range: 290, power: true },
  marksman: { dmg: 30, rate: 0.6, range: 620, power: true },
};

// ---------------------------------------------------------------- player attack
export function playerAttack(w: World, p: Player) {
  const now = w.time;
  if (p.dead || p.typing || p.cooking || p.inBoat) return;
  const hand = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
  const wpn: WeaponDef = hand?.weapon ?? { kind: 'melee', dmg: 2, rate: 2, range: 30 };
  if (hand?.tool === 'rod') return; // fishing rods are used via the fishing action
  if (p.burstLeft > 0) return;
  if (now - p.lastAttack < 1 / wpn.rate) return;
  p.lastAttack = now;
  p.attackWantUntil = 0;
  // a power tool shows as running only while the button is held (see the snapshot), so its tail is short
  p.attackUntil = now + (POWER_TOOLS.has(p.equip.hand?.id ?? '') ? 0.1 : 0.25);
  if (p.riding) p.riding = false;
  const ax = p.input.ax;
  const ay = p.input.ay;
  p.face = Math.atan2(ay, ax);

  if (wpn.kind === 'melee') {
    w.changeEnergy(p, -ENERGY_CHOP * 0.5, 'drain');
    meleeHit(w, p, wpn);
    w.emitNear(p.x, p.y, { k: 'fx', fx: hand?.id === 'chainsaw' ? 'saw' : 'swing', x: p.x, y: p.y, id: p.id });
    return;
  }
  if (wpn.kind === 'throw') {
    launchThrow(w, p, wpn, hand!.id, ax, ay);
    return;
  }
  // guns and bows
  if (wpn.ammo === 'arrow') {
    if (p.arrows <= 0) return noAmmo(w, p, '화살이 없습니다.');
    p.arrows--;
  } else {
    if (p.ammo <= 0) return noAmmo(w, p, '탄약이 없습니다.');
  }
  if (wpn.burst && wpn.burst > 1) {
    p.burstLeft = wpn.burst;
    p.nextBurst = now;
    return;
  }
  fireGun(w, p, wpn, hand!.id);
}

/** How far a throwable lands (px). */
export function throwDistance(wpn: WeaponDef): number {
  return wpn.range * 0.75;
}

/** The shortest throw (px): far enough that the thrower stays out of the blast. */
export function throwMinDistance(wpn: WeaponDef): number {
  return Math.min(throwDistance(wpn), (wpn.radius ?? 40) + 28);
}

function launchThrow(w: World, p: Player, wpn: WeaponDef, item: string, ax: number, ay: number, frac = 1) {
  if (!p.equip.hand) return;
  p.throwAimUntil = 0;
  p.equip.hand.n -= 1;
  if (p.equip.hand.n <= 0) p.equip.hand = null;
  p.dirty = true;
  // aimed throws can land short, but never inside their own blast
  const full = throwDistance(wpn);
  const dist = Math.max(throwMinDistance(wpn), full * Math.max(0, Math.min(1, frac)));
  const spd = wpn.speed ?? 400;
  // short throws are lobbed: they take a moment in the air, not a flat dart
  const T = Math.max(0.34, dist / spd);
  const hs = dist / T;
  const b: Proj = {
    id: w.newId(), kind: 'throw', x: p.x, y: p.y, sx: p.x, sy: p.y, vx: ax * hs, vy: ay * hs, owner: p.id, ownerPid: p.pid,
    dmg: wpn.dmg * p.hatFx('dmgDealt', 1), range: dist, falloff: 0, radius: wpn.radius ?? 40, structDmg: wpn.structDmg ?? 1, pierce: true,
    fromCreature: false, item, landAt: w.time + T + (wpn.fuse ?? 0.8), z: feetZ(w, p.x, p.y), room: p.inside || undefined,
    plan: dist, endZ: p.inside ? feetZ(w, p.x, p.y) : throwSurface(w, p.x + ax * dist, p.y + ay * dist),
  };
  // the arc as real motion: up from the hand, down onto the aimed spot (a rock's top when aimed at one) after T seconds
  const h0 = b.z + 1.2;
  const h1 = (b.endZ ?? b.z) + 0.1;
  const peak = 0.6 + dist / TILE / 6;
  b.h = h0;
  b.gz = (8 * peak) / (T * T);
  b.vz = (h1 - h0) / T + (4 * peak) / T;
  w.projs.set(b.id, b);
  w.emitNear(p.x, p.y, { k: 'fx', fx: 'toss', x: p.x, y: p.y, id: p.id });
}

/** A player let go of an aimed throw: the held throwable flies toward (ax, ay). */
export function throwAimed(w: World, p: Player, ax: number, ay: number, frac = 1) {
  if (p.dead || p.typing || p.cooking || p.inBoat) return;
  const hand = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
  const wpn = hand?.weapon;
  if (!wpn || wpn.kind !== 'throw') return;
  const L = Math.hypot(ax, ay);
  if (!(L > 0.01)) return;
  if (w.time - p.lastAttack < 1 / wpn.rate) return;
  p.lastAttack = w.time;
  p.attackUntil = w.time + 0.25;
  p.face = Math.atan2(ay, ax);
  launchThrow(w, p, wpn, hand!.id, ax / L, ay / L, frac);
}

function noAmmo(w: World, p: Player, msg: string) {
  w.notice(p, msg, 'bad');
}

export function fireGun(w: World, p: Player, wpn: WeaponDef, itemId: string) {
  // every pellet is a round: a 6-pellet shotgun shell uses 6 (fewer left = fewer pellets)
  let rounds = wpn.pellets ?? 1;
  if (wpn.ammo !== 'arrow') {
    if (p.ammo <= 0) return;
    rounds = Math.min(rounds, p.ammo);
    p.ammo -= rounds;
  }
  // the ammo counter follows every shot through the snapshot (am); the full state only when it runs out
  if (p.ammo === 0) p.dirty = true;
  w.changeEnergy(p, -ENERGY_SHOT, 'drain');
  const pellets = rounds;
  const spreadMul = p.hatFx('spread', 1);
  const baseAng = Math.atan2(p.input.ay, p.input.ax);
  // from the shooter's real height: in a room that is its floor or how far up its stairs
  const fz = feetZIn(w, p.x, p.y, p.inside);
  const angs: number[] = [];
  for (let i = 0; i < pellets; i++) {
    let ang = baseAng + (w.rng.float() - 0.5) * 2 * (wpn.spread ?? 0) * spreadMul;
    if (pellets > 1 && spreadMul >= 1) ang = baseAng + ((i - (pellets - 1) / 2) / (pellets - 1)) * (wpn.spread ?? 0.25) * 1.6 + (w.rng.float() - 0.5) * 0.05;
    angs.push(Math.round(ang * 100));
    const spd = wpn.speed ?? 900;
    const b: Proj = {
      id: w.newId(), kind: wpn.kind === 'bow' ? 'arrow' : 'bullet', x: p.x + Math.cos(ang) * 14, y: p.y + Math.sin(ang) * 14,
      sx: p.x, sy: p.y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, owner: p.id, ownerPid: p.pid,
      dmg: wpn.dmg * p.hatFx('dmgDealt', 1), range: wpn.range, falloff: wpn.falloff ?? 0, radius: 0, structDmg: 0.3, pierce: false,
      fromCreature: false, item: itemId, z: fz, room: p.inside || undefined,
    };
    w.projs.set(b.id, b);
  }
  // every pellet's direction and the gun, so each gun looks and sounds like itself
  w.emitNear(p.x, p.y, { k: 'fx', fx: wpn.kind === 'bow' ? 'bow' : 'shot', x: p.x, y: p.y, id: p.id, v: Math.round(baseAng * 100), sp: wpn.speed ?? 900, rg: wpn.range, h: Math.round((fz + SHOT_Z) * 100), it: itemId, a: pellets > 1 ? angs : undefined });
  if (!p.equip.hand || ITEMS[p.equip.hand.id]?.weapon?.kind !== 'bow') {
    // gunshots scare wildlife nearby
    for (const c of w.creatures.values()) {
      if (c.state === 'dead' || Math.abs(c.x - p.x) > 360 || Math.abs(c.y - p.y) > 360) continue;
      const beh = CREATURES[c.type].behavior;
      if (beh === 'flee' && Math.abs(c.x - p.x) < 300 && Math.abs(c.y - p.y) < 300) {
        c.state = 'flee';
        c.target = p.id;
        c.t = 3;
      } else if ((beh === 'soldier' || beh === 'boss' || beh === 'aggressive') && c.state !== 'chase' && c.state !== 'return') {
        // hostiles come to look where the shot came from
        if ((c.calmUntil ?? 0) > w.time) continue;
        c.state = 'search';
        c.chaseStart = w.time;
        c.target = p.id;
        c.seenX = p.x;
        c.seenY = p.y;
        c.seenAt = w.time;
        c.t = 99;
      }
    }
  }
}

function inCone(p: Player, x: number, y: number, range: number): boolean {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.hypot(dx, dy);
  if (d > range) return false;
  if (d < 14) return true;
  const ang = Math.atan2(dy, dx);
  let diff = Math.abs(ang - Math.atan2(p.input.ay, p.input.ax));
  if (diff > Math.PI) diff = Math.PI * 2 - diff;
  return diff < 1.05;
}

function meleeHit(w: World, p: Player, wpn: WeaponDef) {
  const range = wpn.range + 12;
  const dmg = wpn.dmg * p.hatFx('dmgDealt', 1);
  // creatures and players first (animals are only ever outside; a room shares its ground with
  // the yard, so only those in the same room, or out in the open, on about the same level)
  const fz = feetZIn(w, p.x, p.y, p.inside);
  let hit = false;
  for (const c of w.creatures.values()) {
    if (c.state === 'dead' || p.inside) continue;
    if (inCone(p, c.x, c.y, range + CREATURES[c.type].radius) && bodyCovers(w, c.x, c.y, fz)) {
      damageCreature(w, c, dmg, p);
      hit = true;
      break;
    }
  }
  if (!hit) {
    for (const o of w.players.values()) {
      if (o === p || o.dead || o.inside !== p.inside) continue;
      if (inCone(p, o.x, o.y, range + o.radius) && bodyCovers(w, o.x, o.y, fz, o.inside)) {
        damagePlayer(w, o, dmg, p, { gun: false });
        hit = true;
        break;
      }
    }
  }
  if (hit) return;
  // the nearest thing in front gets the blow: a tree or rock, my own furniture
  // (knocked down), or someone's structure (needs a tool that damages them)
  const hand = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
  let best = -1;
  let bestSd = Infinity;
  if (!p.inside) {
    for (const id of w.gridQuery(w.nodeGrid, p.x, p.y, range + 20)) {
      const n = w.map.nodes[id - 1];
      const kind = NODE_KINDS[n.kind];
      if (!kind.tool || kind.tool === 'hand' || !w.nodeAlive(id)) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < range + kind.radius && d - kind.radius < bestSd && inCone(p, n.x, n.y, range + kind.radius)) {
        best = id;
        bestSd = d - kind.radius;
      }
    }
  }
  let own: Struct | null = null;
  let ownSd = Infinity;
  let other: Struct | null = null;
  let otherSd = Infinity;
  const mult = wpn.structDmg ?? 0;
  for (const id of w.gridQuery(w.structGrid, p.x, p.y, range + 40)) {
    const s = w.structs.get(id);
    if (!s || (s.room ?? 0) !== p.inside) continue;
    // out of reach: well below the feet (the floor under the stairs, a terrace below) or high overhead
    const [lo, hi] = structSpan(w, s);
    if (hi < fz - 0.3 || lo > fz + 1.8) continue;
    const sh = structShape(s);
    const rr = !sh ? 12 : sh.type === 'circle' ? sh.r : Math.min(sh.w ?? 0, sh.h ?? 0) / 2;
    const cd = Math.hypot(s.x - p.x, s.y - p.y);
    const sd = Math.max(0, cd - rr);
    if (isOwnKnockable(s, p)) {
      // knocking down your own things (right next to you counts even a little to the side)
      if ((inCone(p, s.x, s.y, range + 18) || Math.max(12, cd) <= 30) && sd < ownSd) {
        own = s;
        ownSd = sd;
      }
      continue;
    }
    if (!sh || mult <= 0) continue;
    const reach = sh.type === 'circle' ? sh.r : Math.max(sh.w ?? 0, sh.h ?? 0) / 2;
    if (inCone(p, s.x, s.y, range + reach) && sd < otherSd) {
      other = s;
      otherSd = sd;
    }
  }
  const nearest = Math.min(bestSd, ownSd, otherSd);
  if (nearest === Infinity) return;
  const pick = best > 0 && bestSd === nearest ? 'node' : own && ownSd === nearest ? 'own' : 'struct';
  if (pick === 'node') {
    const n = w.map.nodes[best - 1];
    const kind = NODE_KINDS[n.kind];
    // trees only with an axe (hatchet, chainsaw); rocks and ores only with a pickaxe
    if (kind.tool === 'axe' && hand?.tool !== 'axe') {
      w.notice(p, '나무를 베려면 손도끼나 전기톱이 필요합니다.', 'bad');
      return;
    }
    if (kind.tool === 'pickaxe' && hand?.tool !== 'pickaxe') {
      w.notice(p, '돌과 광석은 곡괭이로만 캘 수 있습니다.', 'bad');
      return;
    }
    w.changeEnergy(p, -ENERGY_CHOP, 'drain');
    const full = kind.hp ?? 3;
    const hp = (w.nodeHp.get(best) ?? full) - 1;
    // a piece comes loose every second hit; the rest when it falls
    let amount = (full - hp) % 2 === 0 && hp > 0 ? 1 : 0;
    if (kind.tool === 'axe') amount = Math.round(amount * p.hatFx('wood', 1));
    if (kind.tool === 'pickaxe') amount = Math.round(amount * p.hatFx('mine', 1));
    if (amount > 0 && kind.item) w.give(p, kind.item, amount);
    w.emitNear(n.x, n.y, { k: 'fx', fx: kind.tool === 'axe' ? 'chop' : 'mine', x: n.x, y: n.y, id: best, on: 'node', h: Math.max(0, hp) * NODE_HP_UNIT, mx: (kind.hp ?? 3) * NODE_HP_UNIT });
    if (hp <= 0) {
      w.nodeHp.delete(best);
      w.nodeDownUntil.set(best, w.time + kind.regrow);
      w.emitAll({ k: 'node', id: best, up: false });
      if (kind.min && kind.item) w.give(p, kind.item, w.rng.int(kind.min, kind.max ?? kind.min) * (kind.tool === 'axe' ? p.hatFx('wood', 1) : 1));
      if (kind.extra && w.rng.chance(kind.extra.p)) w.give(p, kind.extra.item, w.rng.int(kind.extra.min, kind.extra.max));
      // fruit still hanging comes down with the tree; it regrows with fruit on
      if (kind.fruit) {
        const left = w.fruitLeft(best);
        if (left > 0) w.give(p, kind.fruit.item, left);
        if (w.fruitTaken.delete(best)) w.emitAll({ k: 'fruit', id: best, left: w.fruitLeft(best) });
      }
      if (kind.tool === 'axe') {
        p.stats.trees = (p.stats.trees ?? 0) + 1;
        if (p.stats.trees >= 100) w.unlockAch(p, 'deforest');
      } else p.stats.mined = (p.stats.mined ?? 0) + 1;
    } else {
      w.nodeHp.set(best, hp);
    }
    return;
  }
  if (pick === 'own' && own) {
    // knocking down your own things: the weapon's own damage
    knockOwn(w, own, wpn.dmg);
    return;
  }
  if (other) damageStruct(w, other, wpn.dmg * mult, p);
}

/** Can this player knock the thing down as their own (it comes back as an item)? */
function isOwnKnockable(s: Struct, p: Player): boolean {
  return !s.house && s.kind !== 'crop' && !INVINCIBLE.has(s.kind) && !s.turret && s.owner === p.pid;
}

/** Hit one of your own things; at 0 HP it drops back as an item with what was in it. */
function knockOwn(w: World, s: Struct, dmg: number) {
  const hit = Math.max(1, Math.round(dmg));
  s.hp = Math.max(0, s.hp - hit);
  s.hitAt = w.time;
  w.emitNear(s.x, s.y, { k: 'fx', fx: 'shit', x: s.x, y: s.y, id: s.id, v: hit, on: 'struct', h: s.hp, mx: s.maxHp, room: s.room ?? 0 });
  if (s.hp <= 0) {
    const drop = (st: { id: string; n: number }) => w.dropItem(s.x, s.y, st, s.room);
    if (s.inv) for (const it of s.inv) if (it) drop(it);
    if (s.show) drop({ id: s.show.fish, n: 1 });
    if (s.kind !== 'matches') drop({ id: s.kind, n: 1 });
    w.removeStruct(s.id);
  }
}

// ---------------------------------------------------------------- damage
export function setAggro(w: World, p: Player) {
  if (!w.cfg.PVP) return;
  const was = p.aggroUntil > w.time;
  p.aggroUntil = w.time + AGGRO_TIME;
  p.dirty = true;
  if (!was) w.notice(p, '⚠️ 마을에서 공격하여 마을 포탑의 표적이 되었습니다!', 'bad');
}

export function damagePlayer(w: World, t: Player, dmg: number, attacker: Player | null, opts: { gun?: boolean; creature?: boolean; turret?: boolean; by?: number }) {
  if (t.dead || dmg <= 0) return;
  if (attacker && attacker !== t) {
    if (!w.cfg.PVP) return;
    if (attacker.team && attacker.team === t.team) return;
    if (w.townAt(attacker.x, attacker.y) || w.townAt(t.x, t.y)) setAggro(w, attacker);
  }
  let d = dmg * t.hatFx('dmgTaken', 1);
  if (opts.gun && t.hasBuff('gun_resist_30', w.time)) d *= 0.7;
  t.hurtUntil = w.time + 0.25;
  if (t.riding) t.riding = false;
  if (t.fishing) t.fishing = null;
  t.dirty = true;
  w.emitNear(t.x, t.y, { k: 'fx', fx: 'hit', x: t.x, y: t.y, id: t.id, v: Math.round(d), by: opts.by });
  w.changeEnergy(t, -d, attacker ? 'pvp' : opts.creature ? 'creature' : opts.turret ? 'turret' : 'drain', attacker);
}

export function damageCreature(w: World, c: Creature, dmg: number, attacker: Player | null) {
  if (c.state === 'dead') return;
  const def = CREATURES[c.type];
  c.hp -= dmg;
  c.hurtUntil = w.time + 0.25;
  c.sleeping = false;
  if (attacker) c.lastHitBy = attacker.id;
  w.emitNear(c.x, c.y, { k: 'fx', fx: 'hit', x: c.x, y: c.y, id: c.id, v: Math.round(dmg) });
  if (def.behavior === 'flee' || def.behavior === 'mount') {
    c.state = 'flee';
    c.t = 4;
    if (attacker) c.target = attacker.id;
  } else if (attacker) {
    c.state = 'chase';
    c.target = attacker.id;
    c.angryUntil = w.time + 20;
  }
  if (c.hp <= 0) killCreature(w, c, attacker);
}

export function killCreature(w: World, c: Creature, killer: Player | null) {
  const def = CREATURES[c.type];
  c.state = 'dead';
  c.hp = 0;
  c.respawnAt = w.time + def.respawn;
  w.emitNear(c.x, c.y, { k: 'fx', fx: 'cdeath', x: c.x, y: c.y, id: c.id });
  // loot drops on the ground
  let trophyDropped = false;
  if (def.pristine && w.rng.chance(def.pristine.p)) {
    w.dropItem(c.x, c.y, { id: def.pristine.id, n: 1 });
    trophyDropped = true;
  }
  for (const d of def.drops) {
    if (trophyDropped && ITEMS[d.id]?.comp === 'trophy') continue;
    if (w.rng.chance(d.p)) w.dropItem(c.x, c.y, { id: d.id, n: w.rng.int(d.min, d.max) });
  }
  if (killer) {
    killer.stats['kill_' + c.type] = (killer.stats['kill_' + c.type] ?? 0) + 1;
    if (['hazel_hen', 'ptarmigan', 'peacock', 'capercaillie', 'duck', 'chicken', 'seagull'].includes(c.type)) w.unlockAch(killer, 'bird');
    for (const q of killer.quests) {
      QUESTS[q.id]?.objectives.forEach((o, i) => {
        if (o.type === 'kill' && o.creature === c.type) {
          q.counters[i] = (q.counters[i] ?? 0) + 1;
          killer.dirty = true;
        }
      });
    }
  }
  if (c.spawn < 0) {
    // event spawns (heli soldiers) do not respawn
    setTimeout0(() => w.creatures.delete(c.id), w, 3);
  }
}


const pendingRemovals: { at: number; f: () => void }[] = [];
function setTimeout0(f: () => void, w: World, delay: number) {
  pendingRemovals.push({ at: w.time + delay, f });
}

const INVINCIBLE = new Set(['vending', 'shop_counter', 'greenhouse', 'sauna']);

/** A damaged thing left alone this long heals back to full. */
export const STRUCT_HEAL_DELAY = 300; // s

/** Things not hit for 5 minutes are whole again (turrets: their stun count resets). */
export function healStructs(w: World) {
  const now = w.time;
  for (const s of w.structs.values()) {
    if (s.kind === 'crop' || s.house) continue;
    const hurt = s.turret ? s.turret.dmgTaken > 0 : s.hp < s.maxHp;
    if (!hurt) continue;
    // saved before this rule: no hit time, so it counts as long ago
    if (s.hitAt !== undefined && now - s.hitAt < STRUCT_HEAL_DELAY) continue;
    if (s.turret) s.turret.dmgTaken = 0;
    else s.hp = s.maxHp;
    delete s.hitAt;
    w.updateStruct(s);
  }
}

/** Fences of every kind are gone when broken; everything else a player placed drops back as an item. */
const GONE_WHEN_BROKEN = new Set(['fence', 'fence_mint', 'fence_blush', 'gate']);

export function damageStruct(w: World, s: Struct, dmg: number, attacker: Player | null) {
  if (s.kind === 'shooting_plate') return;
  if (attacker && s.owner && s.owner !== attacker.pid) {
    if (!w.cfg.PVP) return;
    if (w.townAt(s.x, s.y)) setAggro(w, attacker);
  }
  // houses, tents, vending machines, greenhouses, saunas and public boats can't be broken
  if (s.house || INVINCIBLE.has(s.kind) || s.pub) return;
  if (s.turret) {
    // turrets are never destroyed: every 100 damage stuns them for 3 minutes
    if (s.turret.disabledUntil > w.time) return;
    s.turret.dmgTaken += dmg;
    s.hitAt = w.time;
    const left = Math.max(0, TURRET_STUN_DMG - s.turret.dmgTaken);
    w.emitNear(s.x, s.y, { k: 'fx', fx: 'shit', x: s.x, y: s.y, id: s.id, v: Math.round(dmg), on: 'struct', h: Math.round(left), mx: TURRET_STUN_DMG });
    if (left <= 0) {
      s.turret.disabledUntil = w.time + TURRET_DISABLE_TIME;
      s.turret.dmgTaken = 0;
      w.updateStruct(s);
      w.emitNear(s.x, s.y, { k: 'fx', fx: 'spark', x: s.x, y: s.y });
      if (attacker) w.notice(attacker, '포탑이 3분간 기절했습니다.', 'good');
    }
    return;
  }
  s.hp -= dmg;
  s.hitAt = w.time;
  const room = s.room ?? 0;
  w.emitNear(s.x, s.y, { k: 'fx', fx: 'shit', x: s.x, y: s.y, id: s.id, v: Math.round(dmg), on: 'struct', h: Math.max(0, Math.round(s.hp)), mx: s.maxHp, room });
  if (s.hp <= 0) {
    // spill contents (furniture in a room spills on the room's floor, not into the yard outside)
    const spill = (d: Drop) => {
      if (room) d.room = room;
    };
    if (s.inv) for (const it of s.inv) if (it) spill(w.dropItem(s.x, s.y, it));
    if (s.show) spill(w.dropItem(s.x, s.y, { id: s.show.fish, n: 1 }));
    if (s.vend) {
      for (const v of s.vend.sells) spill(w.dropItem(s.x, s.y, v.stack));
      if (s.vend.escrow) spill(w.dropMk(s.x, s.y, s.vend.escrow));
    }
    // a player's thing drops as an item too, whoever broke it; fences and gates just fall apart
    if (s.owner && ITEMS[s.kind] && s.kind !== 'matches' && !GONE_WHEN_BROKEN.has(s.kind)) spill(w.dropItem(s.x, s.y, { id: s.kind, n: 1 }));
    w.removeStruct(s.id);
    w.emitNear(s.x, s.y, { k: 'fx', fx: 'break', x: s.x, y: s.y, room });
  } else if (w.tick % 4 === 0) {
    w.updateStruct(s);
  }
}

// ---------------------------------------------------------------- per-tick update
export function updateCombat(w: World, dt: number) {
  const now = w.time;
  for (let i = pendingRemovals.length - 1; i >= 0; i--) {
    if (pendingRemovals[i].at <= now) {
      pendingRemovals[i].f();
      pendingRemovals.splice(i, 1);
    }
  }
  if (w.tick % TICK_RATE === 0) healStructs(w);
  // player triggers
  for (const p of w.players.values()) {
    if (p.dead) continue;
    if (p.burstLeft > 0 && now >= p.nextBurst) {
      const hand = p.equip.hand ? ITEMS[p.equip.hand.id] : undefined;
      if (hand?.weapon) fireGun(w, p, hand.weapon, hand.id);
      p.burstLeft--;
      p.nextBurst = now + 0.08;
    }
    // a press during the cooldown isn't lost: it goes off as soon as the weapon is ready
    // (only the press itself is remembered, so letting go of an automatic gun doesn't fire one more)
    if (p.input.fire && !p.fireWas) {
      const rate = (p.equip.hand ? ITEMS[p.equip.hand.id]?.weapon?.rate : undefined) ?? 2;
      p.attackWantUntil = Math.max(now + 0.3, p.lastAttack + 1 / rate + 0.05);
    }
    p.fireWas = p.input.fire;
    if ((p.input.fire || now < p.attackWantUntil) && !p.typing) w.hooks.playerAttack(w, p);
  }
  // projectiles
  for (const b of [...w.projs.values()]) stepProj(w, b, dt);
  // turrets
  if (w.tick % 2 === 0) {
    updateTownTurrets(w);
    updatePlayerTurrets(w);
  }
  if (w.powerDue || w.tick % 40 === 0) updatePower(w);
}

function segCircle(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, r: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  let t = ((cx - x1) * dx + (cy - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

/** Height (tiles above the ground under it) of things a thrown bomb can hit. */
const THROW_TOP = STRUCT_TOP;

/** The arc a throwable flies (tiles): from the hand to the ground at the landing spot. Matches the client's drawing. */
export function throwArcZ(startFeet: number, endGround: number, plan: number, traveled: number): number {
  const t = Math.max(0, Math.min(1, traveled / Math.max(1, plan)));
  const h0 = startFeet + 1.2;
  const peak = 0.6 + plan / TILE / 6;
  return h0 + (endGround + 0.1 - h0) * t + peak * 4 * t * (1 - t);
}

/** Rock top (tiles) of node id: the same size the client draws it at. */
function rockTop(w: World, id: number): number {
  const n = w.map.nodes[id - 1];
  const scale = 0.85 + hash2(id, 3, 9) * 0.3;
  return groundAt(w.map, n.x, n.y) + (NODE_KINDS[n.kind].height ?? 1.05) * scale * 0.92;
}

/** Where a bomb aimed at (x,y) comes to rest: the ground, or the top of a rock there. */
function throwSurface(w: World, x: number, y: number): number {
  let z = groundAt(w.map, x, y);
  for (const id of w.gridQuery(w.nodeGrid, x, y, Math.max(40, NODE_REACH))) {
    const n = w.map.nodes[id - 1];
    const k = NODE_KINDS[n.kind];
    if (!k.radius || k.tool === 'axe' || !w.nodeAlive(id) || (k.height ?? 3) <= MAX_STEP) continue;
    if (nodeGap(n, x, y) > -2) continue;
    z = Math.max(z, rockTop(w, id));
  }
  return z;
}

type ThrowHit = { side: true; nx: number; ny: number } | { side: false; top: number } | null;
/**
 * What a bomb at (x,y), height z (tiles) runs into. side: it hits the side of
 * something (tree, house, wall, a rock's flank, a step up) and bounces off
 * along the normal (nx,ny); top: it comes down on a rock and can rest on it.
 */
function throwObstacle(w: World, b: Proj, x: number, y: number, z: number): ThrowHit {
  const away = (cx: number, cy: number): ThrowHit => {
    const dx = x - cx;
    const dy = y - cy;
    const L = Math.hypot(dx, dy);
    if (L < 1e-3) {
      const v = Math.hypot(b.vx, b.vy) || 1;
      return { side: true, nx: -b.vx / v, ny: -b.vy / v };
    }
    return { side: true, nx: dx / L, ny: dy / L };
  };
  if (b.room) {
    const h = w.structs.get(roomHome(b.room));
    if (!h) return null;
    const R = roomRect(h);
    if (x < R.x + 12) return { side: true, nx: 1, ny: 0 };
    if (x > R.x + R.w - 12) return { side: true, nx: -1, ny: 0 };
    if (y < R.y + 12) return { side: true, nx: 0, ny: 1 };
    if (y > R.y + R.h - 12) return { side: true, nx: 0, ny: -1 };
    return null;
  }
  // a step up the bomb is below: it bounces back off the bank
  const t = w.tileAt(x, y);
  const g = groundAt(w.map, x, y) + (t === T.WALL || t === T.CLIFF ? 3 : 0);
  if (g > Math.max(z, groundAt(w.map, b.x, b.y)) + 0.3) {
    const v = Math.hypot(b.vx, b.vy) || 1;
    return { side: true, nx: -b.vx / v, ny: -b.vy / v };
  }
  let rest: ThrowHit = null;
  for (const id of w.gridQuery(w.nodeGrid, x, y, Math.max(40, NODE_REACH + 4))) {
    const n = w.map.nodes[id - 1];
    const k = NODE_KINDS[n.kind];
    if (!k.radius || !w.nodeAlive(id) || (k.height ?? 3) <= MAX_STEP) continue;
    const d = Math.hypot(n.x - x, n.y - y);
    if (k.tool === 'axe') {
      // trees: always a bounce, off the trunk low down or the wider crown above it
      const zg = groundAt(w.map, n.x, n.y);
      const reach = z < zg + 1.6 ? k.radius + 4 : k.radius + 14;
      if (d <= reach && z < zg + Math.max(k.height ?? 3, 3.6)) return away(n.x, n.y);
      continue;
    }
    if (k.box ? nodeGap(n, x, y) > 4 : d > k.radius + 4) continue;
    const top = rockTop(w, id);
    if (z >= top - 0.3) rest = { side: false, top }; // coming down on top of it
    else if (k.box) {
      // off a wall of a hut or a rack, square to it
      const c = boxClosest(n, x, y);
      return away(c.x, c.y);
    } else return away(n.x, n.y); // its side
  }
  for (const id of w.gridQuery(w.structGrid, x, y, 120)) {
    const s = w.structs.get(id);
    if (!s || s.room || !w.structBlocks(s, x, y, 4, null)) continue;
    const top = s.house ? (s.house.stage === 'house' ? 3.6 : 2.2) : s.kind === 'gate' || s.kind === 'lock_door' ? (s.open ? 0 : THROW_TOP[s.kind]) : structTop(s);
    if (z >= groundAt(w.map, s.x, s.y) + top) continue; // over it
    const sh = structShape(s);
    if (sh && sh.type !== 'circle') {
      // a box: bounce off the face it hit
      const dx = (x - s.x) / Math.max(1, sh.w / 2);
      const dy = (y - s.y) / Math.max(1, sh.h / 2);
      return Math.abs(dx) > Math.abs(dy) ? { side: true, nx: Math.sign(dx) || 1, ny: 0 } : { side: true, nx: 0, ny: Math.sign(dy) || 1 };
    }
    return away(s.x, s.y);
  }
  return rest;
}

/**
 * A thrown bomb in flight: gravity, bounces off the sides of things (back or
 * glancing off, by the face it hit), landing on the ground or on top of a
 * rock, a few small hops and a roll until it lies still.
 */
function stepThrow(w: World, b: Proj, dt: number) {
  if (b.rest) return;
  const g = b.gz ?? 20;
  const h0 = b.h ?? b.z;
  b.vz = (b.vz ?? 0) - g * dt;
  let h = h0 + b.vz * dt;
  let nx = b.x + b.vx * dt;
  let ny = b.y + b.vy * dt;
  // tested at the higher of this tick's two heights, so a fast fall onto a rock lands on it
  const hit = throwObstacle(w, b, nx, ny, Math.max(h, h0));
  let onRock = !!hit && !hit.side;
  let floor = groundAt(w.map, nx, ny);
  if (hit && hit.side) {
    // reflect off the face: straight back when head-on, sideways when glancing
    const dot = b.vx * hit.nx + b.vy * hit.ny;
    if (dot < 0) {
      b.vx -= 2 * dot * hit.nx;
      b.vy -= 2 * dot * hit.ny;
    }
    b.vx *= 0.45;
    b.vy *= 0.45;
    nx = b.x;
    ny = b.y;
    floor = groundAt(w.map, nx, ny);
    const under = throwObstacle(w, b, nx, ny, Math.max(h, h0));
    if (under && !under.side) floor = Math.max(floor, under.top);
    onRock = !!under && !under.side && under.top >= floor;
  } else if (hit && !hit.side) {
    floor = Math.max(floor, hit.top);
  }
  if (h <= floor) {
    h = floor;
    // falling faster than one tick of gravity: a hop; otherwise it is on the ground and rolls.
    // Rock tops are rough: a bomb that lands up there loses most of its speed and stays.
    if (b.vz < -(g * dt * 1.5 + 1.5)) {
      b.vz = -b.vz * (onRock ? 0.12 : 0.28);
      b.vx *= onRock ? 0.22 : 0.55;
      b.vy *= onRock ? 0.22 : 0.55;
    } else {
      b.vz = 0;
      const f = Math.max(0, 1 - (onRock ? 16 : 7) * dt);
      b.vx *= f;
      b.vy *= f;
      if (Math.hypot(b.vx, b.vy) < 12) {
        b.vx = 0;
        b.vy = 0;
        b.rest = true;
      }
    }
  }
  b.x = nx;
  b.y = ny;
  b.h = h;
}

/** How much of a bullet's damage is left after flying this far. */
function falloffAt(b: Proj, dist: number): number {
  return 1 - b.falloff * Math.min(1, dist / b.range);
}

function stepProj(w: World, b: Proj, dt: number) {
  const now = w.time;
  if (b.kind === 'throw') {
    stepThrow(w, b, dt);
    if (now >= (b.landAt ?? 0)) explode(w, b);
    return;
  }
  const x1 = b.x;
  const y1 = b.y;
  const x2 = b.x + b.vx * dt;
  const y2 = b.y + b.vy * dt;
  const dist = Math.hypot(x2 - b.sx, y2 - b.sy);
  const owner = w.players.get(b.owner) ?? null;
  // what stands in its way first, and how far along this step (0..1) it gets
  let end = 1;
  let wall = false;
  let struck: Struct | null = null;
  if (!b.pierce) {
    // terrain rising above the bullet, wall tiles, trunks, rocks and house walls; in a room its walls
    const h = b.z + SHOT_Z;
    const t = b.room ? roomStop(w, b.room, x1, y1, x2, y2, h) : flightStop(w, x1, y1, h, x2, y2, h);
    if (t >= 0) {
      end = t;
      wall = true;
    }
    // placed things: at their real outline, corners and ends too
    const up = TURRETS[b.item] ? TURRET_Z : SHOT_Z;
    for (const id of w.gridQuery(w.structGrid, (x1 + x2) / 2, (y1 + y2) / 2, Math.hypot(x2 - x1, y2 - y1) / 2 + 70)) {
      const s = w.structs.get(id);
      if (!s || (s.room ?? 0) !== (b.room ?? 0)) continue;
      const sh = structShape(s);
      // (house walls are done above; through an open gate or door it flies on)
      if (!sh || sh.type === 'house' || ((s.kind === 'gate' || s.kind === 'lock_door') && s.open)) continue;
      // a level bullet flies over things below its height (the floor seen from up the stairs)
      if (!structCovers(w, s, b.z, up)) continue;
      const at = sh.type === 'circle' ? segRound(x1, y1, x2, y2, s.x, s.y, sh.r) : segRect(x1, y1, x2, y2, s.x, s.y, sh.w / 2 + 1, sh.h / 2 + 1);
      if (at < 0 || at > end || (struck && at === end)) continue;
      end = at;
      struck = s;
    }
  }
  const ex = x1 + (x2 - x1) * end;
  const ey = y1 + (y2 - y1) * end;
  const falloff = falloffAt(b, dist);
  // players on the way there
  for (const p of w.players.values()) {
    if (p.dead || p.id === b.owner) continue;
    if (Math.abs(p.x - x2) > 60 || Math.abs(p.y - y2) > 60) continue;
    if ((b.room ?? 0) !== p.inside) continue;
    if (!b.pierce && !bodyCovers(w, p.x, p.y, b.z, p.inside)) continue;
    if (segCircle(x1, y1, ex, ey, p.x, p.y, p.radius + 3)) {
      if (b.fromCreature) damagePlayer(w, p, b.dmg * falloff, null, { gun: true, creature: true });
      else if (b.owner === 0) damagePlayer(w, p, b.dmg, null, { gun: true, turret: true });
      else damagePlayer(w, p, b.dmg * falloff, owner, { gun: true });
      w.projs.delete(b.id);
      return;
    }
  }
  // creatures
  if (!b.fromCreature && !b.room) {
    for (const c of w.creatures.values()) {
      if (c.state === 'dead') continue;
      if (Math.abs(c.x - x2) > 70 || Math.abs(c.y - y2) > 70) continue;
      const def = CREATURES[c.type];
      if (!b.pierce && !bodyCovers(w, c.x, c.y, b.z)) continue;
      if (segCircle(x1, y1, ex, ey, c.x, c.y, def.radius + 3)) {
        damageCreature(w, c, b.dmg * falloff, owner);
        w.projs.delete(b.id);
        return;
      }
    }
  }
  if (struck) {
    const s = struck;
    // the mark goes where the bullet met it (on a low thing, on its top edge)
    const v = Math.round(Math.min(b.z + SHOT_Z, structSpan(w, s)[1] - 0.1) * 100);
    if (s.turret && !b.fromCreature) damageStruct(w, s, b.dmg, owner);
    else if (owner && !b.fromCreature && b.structDmg > 0 && s.kind !== 'shooting_plate') {
      // a player's bullets wear things down too (guns carry a reduced damage vs structures)
      const dmg = b.dmg * falloff * b.structDmg;
      if (isOwnKnockable(s, owner)) knockOwn(w, s, dmg);
      else damageStruct(w, s, dmg, owner);
    }
    w.emitNear(ex, ey, { k: 'fx', fx: 'spark', x: ex, y: ey, v, hole: 1, sid: s.id, room: b.room ?? 0 });
    w.projs.delete(b.id);
    return;
  }
  if (wall) {
    // (a room's walls drop out of the way of the camera: a mark would hang in the air there)
    w.emitNear(ex, ey, { k: 'fx', fx: 'spark', x: ex, y: ey, v: Math.round((b.z + SHOT_Z) * 100), hole: b.room ? 2 : 1, room: b.room ?? 0 });
    w.projs.delete(b.id);
    return;
  }
  b.x = x2;
  b.y = y2;
  if (dist >= b.range) w.projs.delete(b.id);
}

function explode(w: World, b: Proj) {
  w.projs.delete(b.id);
  const owner = w.players.get(b.owner) ?? null;
  // a tent or house room shares its ground with the yard outside, but it is its own space:
  // a blast in the room reaches only what is in that room, and one outside never reaches in
  const room = b.room ?? 0;
  w.emitNear(b.x, b.y, { k: 'fx', fx: 'boom', x: b.x, y: b.y, v: b.radius, room });
  for (const p of w.players.values()) {
    if (p.inside !== room) continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d < b.radius + p.radius) damagePlayer(w, p, b.dmg * (1 - (d / (b.radius + p.radius)) * 0.5), owner === p ? null : owner, { gun: false });
  }
  // animals are only ever outside
  if (!room) {
    for (const c of w.creatures.values()) {
      if (c.state === 'dead') continue;
      const d = Math.hypot(c.x - b.x, c.y - b.y);
      if (d < b.radius + CREATURES[c.type].radius) damageCreature(w, c, b.dmg * (1 - (d / b.radius) * 0.5), owner);
    }
  }
  for (const id of w.gridQuery(w.structGrid, b.x, b.y, b.radius + 100)) {
    const s = w.structs.get(id);
    if (!s || (s.room ?? 0) !== room) continue;
    const sh = structShape(s);
    const extent = sh ? (sh.type === 'circle' ? sh.r : Math.max(sh.w ?? 0, sh.h ?? 0) / 2) : 12;
    const d = Math.hypot(s.x - b.x, s.y - b.y);
    if (d < b.radius + extent) damageStruct(w, s, b.dmg * b.structDmg, owner);
  }
}

// ---------------------------------------------------------------- turrets
function updateTownTurrets(w: World) {
  if (!w.cfg.PVP) return;
  const now = w.time;
  for (const town of w.map.towns) {
    for (let i = 0; i < town.turrets.length; i++) {
      const tur = town.turrets[i];
      const key = town.id + ':' + i;
      const last = w.townTurretLast.get(key) ?? 0;
      if (now - last < 0.6) continue;
      let target: Player | null = null;
      let bestD = TOWN_TURRET_RANGE;
      for (const p of w.players.values()) {
        if (p.dead || p.aggroUntil <= now || p.inside) continue;
        const d = Math.hypot(p.x - tur.x, p.y - tur.y);
        if (d < bestD) {
          bestD = d;
          target = p;
        }
      }
      if (!target) continue;
      w.townTurretLast.set(key, now);
      // aggro stays while the aggressor is near town
      target.aggroUntil = Math.max(target.aggroUntil, now + 20);
      const hits = target.turretHits;
      const dmg = hits === 0 ? 5 : hits === 1 ? 9 : Math.min(24, 14 + (hits - 2));
      target.turretHits++;
      const ang = Math.atan2(target.y - tur.y, target.x - tur.x);
      const spd = 1100;
      const b: Proj = {
        id: w.newId(), kind: 'bullet', x: tur.x, y: tur.y, sx: tur.x, sy: tur.y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        owner: 0, ownerPid: '', dmg, range: TOWN_TURRET_RANGE + 40, falloff: 0, radius: 0, structDmg: 0, pierce: true, fromCreature: false, item: 'turret', z: feetZ(w, tur.x, tur.y),
      };
      w.projs.set(b.id, b);
      w.emitNear(tur.x, tur.y, { k: 'fx', fx: 'tshot', x: tur.x, y: tur.y, x2: target.x, y2: target.y });
    }
  }
}

function updatePlayerTurrets(w: World) {
  const now = w.time;
  for (const s of w.structs.values()) {
    const spec = TURRETS[s.kind];
    if (!spec || !s.turret) continue;
    if (s.turret.disabledUntil > now) continue;
    if (spec.power && !s.powered) continue;
    if (now - s.turret.lastShot < 1 / spec.rate) continue;
    const house = w.houseOf(s);
    let target: { x: number; y: number; player?: Player; creature?: Creature } | null = null;
    let bestD = spec.range;
    if (w.cfg.PVP) {
      for (const p of w.players.values()) {
        if (p.dead || p.inside || w.canAccess(p, s)) continue;
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        if (d > bestD) continue;
        const intruder = house ? Math.hypot(p.x - house.x, p.y - house.y) <= CLAIM_RADIUS : d < 160;
        if (!intruder && p.aggroUntil <= now) continue;
        if (!shotClear(w, s.x, s.y, p.x, p.y)) continue;
        bestD = d;
        target = { x: p.x, y: p.y, player: p };
      }
    }
    if (!target) {
      for (const c of w.creatures.values()) {
        if (c.state === 'dead') continue;
        const b = CREATURES[c.type].behavior;
        if (b === 'flee' || b === 'mount') continue;
        const d = Math.hypot(c.x - s.x, c.y - s.y);
        if (d < bestD && shotClear(w, s.x, s.y, c.x, c.y)) {
          bestD = d;
          target = { x: c.x, y: c.y, creature: c };
        }
      }
    }
    if (!target) continue;
    s.turret.lastShot = now;
    const ang = Math.atan2(target.y - s.y, target.x - s.x);
    const spd = 1000;
    const owner = [...w.players.values()].find((p) => p.pid === s.owner);
    const b: Proj = {
      id: w.newId(), kind: 'bullet', x: s.x + Math.cos(ang) * 14, y: s.y + Math.sin(ang) * 14, sx: s.x, sy: s.y,
      vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, owner: owner?.id ?? -1, ownerPid: s.owner, dmg: spec.dmg, range: spec.range + 30,
      falloff: 0, radius: 0, structDmg: 0, pierce: false, fromCreature: false, item: s.kind, z: feetZ(w, s.x, s.y),
    };
    // turret bullets should not trigger town aggro on the owner: mark as world turret if owner offline
    if (!owner) b.owner = 0;
    w.projs.set(b.id, b);
    w.emitNear(s.x, s.y, { k: 'fx', fx: 'tshot', x: s.x, y: s.y, x2: target.x, y2: target.y });
  }
}

// ---------------------------------------------------------------- power
/** What a house makes and uses right now, and which of its things run (see power.ts). */
export function housePower(w: World, h: Struct): PowerPlan {
  // its rooms reach further than its yard
  const near = w.gridQuery(w.structGrid, h.x, h.y, CLAIM_RADIUS + 130).map((id) => w.structs.get(id)!).filter(Boolean);
  return powerPlan(h, near, w.time, !w.isNight());
}

/** Switch every electric thing on or off by what its house makes. */
export function updatePower(w: World) {
  w.powerDue = false;
  const on = new Set<number>();
  for (const h of w.structs.values()) if (h.house) for (const t of housePower(w, h).things) if (t.on) on.add(t.s.id);
  let water = '';
  for (const s of w.structs.values()) {
    if (!(s.kind in POWER_USE)) continue;
    let changed = !!s.powered !== on.has(s.id);
    s.powered = on.has(s.id);
    if (s.kind === 'greenhouse' && tendGreenhouse(s, w.time)) changed = true;
    if (changed) w.updateStruct(s);
    if (pumps(s)) water += `${s.id}:${s.x},${s.y} `;
  }
  if (water === w.waterers) return;
  w.waterers = water;
  tendCrops(w);
}

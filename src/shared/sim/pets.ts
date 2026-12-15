// Pets in the simulation. A pet has no body here: it can't be hurt, can't be
// pushed and blocks nothing; each client draws it trotting after its owner.
// What it does in the world is keep watch: when an enemy comes within its
// nose's reach, it tells its owner which way to look.

import { CREATURES, isHostile } from '../data/creatures';
import { MOUNT_OFFER, PETS, PET_BY_ID, PET_KILLS, PET_SENSE, PET_SHOP, josa, petName } from '../data/pets';
import type { Player, World } from './world';

/** seconds before the same enemy is pointed out again; and between any two warnings */
const SEEN_AGAIN = 45;
const WARN_GAP = 4;

/** '북동쪽': which way from (x, y) to (tx, ty), as on the map (north up). */
export function compass(x: number, y: number, tx: number, ty: number): string {
  const a = Math.atan2(ty - y, tx - x); // 0 east, +pi/2 south
  const k = Math.round(a / (Math.PI / 4));
  return ['동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽', '북쪽', '북동쪽'][((k % 8) + 8) % 8];
}

/** Every pet out keeps watch for its owner (run a couple of times a second). */
export function petWatch(w: World) {
  const now = w.time;
  for (const p of w.players.values()) {
    if (!p.pet || p.dead || p.bot || p.inside || now < p.petWarnAt) continue;
    let foe = null;
    let best = PET_SENSE;
    for (const c of w.creatures.values()) {
      if (c.state === 'dead' || Math.abs(c.x - p.x) > PET_SENSE || Math.abs(c.y - p.y) > PET_SENSE || !isHostile(c.type)) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < best && now - (p.petSeen.get(c.id) ?? -1e9) > SEEN_AGAIN) {
        best = d;
        foe = c;
      }
    }
    if (!foe) continue;
    p.petSeen.set(foe.id, now);
    if (p.petSeen.size > 64) for (const [id, t] of p.petSeen) if (now - t > SEEN_AGAIN) p.petSeen.delete(id);
    p.petWarnAt = now + WARN_GAP;
    const pet = PET_BY_ID[p.pet];
    const tiles = Math.max(1, Math.round(best / 32));
    w.emitTo(p, { k: 'petwarn', foe: foe.type, x: foe.x, y: foe.y });
    w.notice(p, `${pet?.icon ?? '🐾'} ${josa(petName(p.pet), '이', '가')} 경계해요! ${compass(p.x, p.y, foe.x, foe.y)} ${tiles}칸에 ${CREATURES[foe.type]?.name ?? '적'}`, 'bad');
  }
}

export interface PetOffer {
  id: string;
  icon: string;
  name: string;
  price: number;
  kills: number;
  owned: boolean;
}

/** What the merchant shows: every pet and the mount, my hunting count and what I own. */
export function petView(p: Player): { need: number; pets: PetOffer[]; mount: PetOffer; out: string } {
  const kills = (id: string) => p.stats['kill_' + id] ?? 0;
  return {
    need: PET_KILLS,
    pets: PETS.map((d) => ({ id: d.id, icon: d.icon, name: petName(d.id), price: d.price, kills: kills(d.id), owned: p.pets.includes(d.id) })),
    mount: { id: 'mount', icon: '🦌', name: '탈것 순록', price: MOUNT_OFFER.price, kills: kills(MOUNT_OFFER.animal), owned: p.hasMount },
    out: p.pet,
  };
}

/** Whether the player stands at the merchant. */
export function atPetShop(w: World, p: Player): boolean {
  return w.map.npcs.some((n) => n.shop === PET_SHOP && Math.hypot(n.x - p.x, n.y - p.y) < 110);
}

/**
 * Buy a pet or the mount at the merchant ('buy'), take a pet out ('out') or
 * send it home ('away'). Returns whether anything changed.
 */
export function petOp(w: World, p: Player, op: string, id: string): boolean {
  if (op === 'out') {
    if (!p.pets.includes(id) || p.pet === id) return false;
    p.pet = id;
    p.petWarnAt = w.time + 2;
    p.dirty = true;
    return true;
  }
  if (op === 'away') {
    if (!p.pet) return false;
    p.pet = '';
    p.dirty = true;
    return true;
  }
  if (op !== 'buy' || !atPetShop(w, p)) return false;
  const no = (text: string) => {
    w.notice(p, text, 'bad');
    return false;
  };
  if (id === 'mount') {
    const kills = p.stats['kill_' + MOUNT_OFFER.animal] ?? 0;
    if (p.hasMount) return no('이미 탈것 순록이 있어요.');
    if (kills < PET_KILLS) return no(`순록을 ${PET_KILLS}마리 사냥해야 살 수 있어요. (지금 ${kills}마리)`);
    if (p.mk < MOUNT_OFFER.price) return no('mk가 부족합니다.');
    p.mk -= MOUNT_OFFER.price;
    p.hasMount = true;
    p.dirty = true;
    w.emitTo(p, { k: 'fx', fx: 'coin', x: p.x, y: p.y });
    w.notice(p, '탈것 순록을 샀어요! 🦌 버튼으로 타고 내릴 수 있어요.', 'good');
    return true;
  }
  const def = PET_BY_ID[id];
  if (!def) return false;
  const kills = p.stats['kill_' + id] ?? 0;
  if (p.pets.includes(id)) return no('이미 데리고 있는 펫이에요.');
  if (kills < PET_KILLS) return no(`${josa(petName(id), '을', '를')} ${PET_KILLS}마리 사냥해야 살 수 있어요. (지금 ${kills}마리)`);
  if (p.mk < def.price) return no('mk가 부족합니다.');
  p.mk -= def.price;
  p.pets.push(id);
  p.pet = id;
  p.petWarnAt = w.time + 2;
  p.dirty = true;
  w.emitTo(p, { k: 'fx', fx: 'coin', x: p.x, y: p.y });
  w.notice(p, `${def.icon} ${petName(id)} 펫을 데려왔어요! 근처에 적이 오면 알려 줘요.`, 'good');
  return true;
}

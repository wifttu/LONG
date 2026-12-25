// Mounts in the simulation: the hundredth animal of a kind brought down is mine to ride; which of my
// animals I ride, and getting on and off. The animal has no body of its own here: it goes where its rider
// goes, only faster.

import { MOUNTS, MOUNT_KILLS, mountName } from '../data/mounts';
import type { PlayerSave } from './types';
import type { Player, World } from './world';

/** One more animal brought down: the hundredth of its kind becomes a mount, and is the one ridden next. */
export function countKill(w: World, p: Player, id: string) {
  const n = (p.stats['kill_' + id] ?? 0) + 1;
  p.stats['kill_' + id] = n;
  p.dirty = true;
  if (!MOUNTS.includes(id) || p.mounts.includes(id)) return;
  if (n >= MOUNT_KILLS) {
    p.mounts.push(id);
    if (!p.riding) p.mount = id;
    w.emitTo(p, { k: 'mount', id });
  } else if (n === 1 || n % 25 === 0) w.notice(p, `${mountName(id)} ${n}/${MOUNT_KILLS}마리 · ${MOUNT_KILLS}마리를 잡으면 탈것이 돼요.`, 'info');
}

/** Choose which of my animals to ride (in the saddle already, I change over to it on the spot). */
export function pickMount(p: Player, id: string) {
  if (!p.mounts.includes(id) || p.mount === id) return;
  p.mount = id;
  p.dirty = true;
}

/** Onto the animal I ride, or off it. */
export function toggleRide(w: World, p: Player) {
  if (p.riding) {
    p.riding = false;
    p.dirty = true;
    return;
  }
  if (!p.mount) return w.notice(p, `탈것이 없습니다. 한 동물을 ${MOUNT_KILLS}마리 잡으면 그 동물을 탈 수 있어요.`, 'bad');
  if (p.dead || p.swimming || p.inBoat) return;
  if (p.inside) return w.notice(p, '탈것은 실내에 들어올 수 없어요. 밖에서 타세요.', 'bad');
  p.riding = true;
  p.emoteUntil = 0;
  p.dirty = true;
}

/** Kills of an older save: the plain reindeer is gone, those hunted count as snow reindeer. */
export function savedStats(stats: Record<string, number> = {}): Record<string, number> {
  const { kill_reindeer: old, ...rest } = stats;
  return old ? { ...rest, kill_snow_reindeer: (rest.kill_snow_reindeer ?? 0) + old } : rest;
}

/**
 * The animals of a save, and the one ridden: whatever was hunted a hundred times, and what an older save
 * holds (one riding reindeer, and pets: all of them are mounts now; a plain reindeer is a snow reindeer).
 */
export function savedMounts(s: Partial<PlayerSave>): { mounts: string[]; mount: string } {
  const now = (id: string) => (id === 'reindeer' ? 'snow_reindeer' : id);
  const stats = savedStats(s.stats);
  const had = s.mounts ?? [...(s.hasMount ? ['reindeer'] : []), ...(s.pets ?? [])];
  const hunted = MOUNTS.filter((id) => (stats['kill_' + id] ?? 0) >= MOUNT_KILLS);
  const mounts = [...new Set([...had.map(now), ...hunted])].filter((id) => MOUNTS.includes(id));
  const last = now(s.mount ?? (s.hasMount ? 'reindeer' : s.pet) ?? '');
  return { mounts, mount: mounts.includes(last) ? last : mounts[0] ?? '' };
}

// Pure helpers for slot arrays (backpack, containers, vaults).

import { ITEMS } from '../data/items';
import type { Slot, Stack } from './types';

export function stackMax(id: string): number {
  return ITEMS[id]?.stack ?? 1;
}

export function count(slots: Slot[], id: string): number {
  let n = 0;
  for (const s of slots) if (s && s.id === id) n += s.n;
  return n;
}

/** How many of `id` fit into the slots. */
export function room(slots: Slot[], id: string): number {
  const max = stackMax(id);
  let r = 0;
  for (const s of slots) {
    if (!s) r += max;
    else if (s.id === id) r += Math.max(0, max - s.n);
  }
  return r;
}

/** Add items; returns how many could NOT be added. */
export function addItem(slots: Slot[], id: string, n: number): number {
  const max = stackMax(id);
  let left = n;
  for (let i = 0; i < slots.length && left > 0; i++) {
    const s = slots[i];
    if (s && s.id === id && s.n < max) {
      const k = Math.min(left, max - s.n);
      s.n += k;
      left -= k;
    }
  }
  for (let i = 0; i < slots.length && left > 0; i++) {
    if (!slots[i]) {
      const k = Math.min(left, max);
      slots[i] = { id, n: k };
      left -= k;
    }
  }
  return left;
}

/** Remove items; returns true if all were removed (otherwise nothing changes). */
export function removeItem(slots: Slot[], id: string, n: number): boolean {
  if (count(slots, id) < n) return false;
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
  return true;
}

export function hasAll(slots: Slot[], req: { id: string; n: number }[]): boolean {
  const need: Record<string, number> = {};
  for (const r of req) need[r.id] = (need[r.id] ?? 0) + r.n;
  return Object.entries(need).every(([id, n]) => count(slots, id) >= n);
}

export function takeFromSlot(slots: Slot[], i: number, n: number): Stack | null {
  const s = slots[i];
  if (!s) return null;
  const k = Math.min(n, s.n);
  s.n -= k;
  const out = { id: s.id, n: k };
  if (s.n <= 0) slots[i] = null;
  return out;
}

export function emptySlots(n: number): Slot[] {
  return new Array(n).fill(null);
}

export function isFull(slots: Slot[]): boolean {
  return slots.every((s) => s !== null);
}

export function compact(slots: Slot[]): Stack[] {
  return slots.filter((s): s is Stack => !!s).map((s) => ({ ...s }));
}

/** Move slot a onto slot b: into an empty slot, onto the same item (as much as
 * fits), or swap places. */
export function moveSlot(slots: Slot[], a: number, b: number): boolean {
  if (a === b || a < 0 || b < 0 || a >= slots.length || b >= slots.length) return false;
  const sa = slots[a];
  if (!sa) return false;
  const sb = slots[b];
  if (!sb) {
    slots[b] = sa;
    slots[a] = null;
  } else if (sb.id === sa.id && sb.n < stackMax(sb.id)) {
    const k = Math.min(sa.n, stackMax(sb.id) - sb.n);
    sb.n += k;
    sa.n -= k;
    if (sa.n <= 0) slots[a] = null;
  } else {
    slots[a] = sb;
    slots[b] = sa;
  }
  return true;
}

/** Take n off a stack into the first empty slot. */
export function splitSlot(slots: Slot[], i: number, n: number): boolean {
  const s = slots[i];
  if (!s || n < 1 || n >= s.n) return false;
  const j = slots.findIndex((x) => !x);
  if (j < 0) return false;
  s.n -= n;
  slots[j] = { id: s.id, n };
  return true;
}

// Buildings one walks into besides tents and houses: the greenhouse and the
// sauna. Like a house, each has a room of its own on the building's spot. What
// stands in it is built in (planting beds; benches and a stove), so nothing is
// placed there. Everything here is measured from the building's own spot.

import type { Struct } from './types';

/** Their rooms (px). */
export const WALK_IN: Record<string, { w: number; h: number }> = {
  greenhouse: { w: 320, h: 240 },
  sauna: { w: 224, h: 176 },
};

export function isWalkIn(s: { kind: string } | null | undefined): boolean {
  return !!s && s.kind in WALK_IN;
}

/** A box on a room's floor (px). */
export interface FloorBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function at(s: { kind: string; x: number; y: number }, x: number, y: number, w: number, h: number): FloorBox {
  const r = WALK_IN[s.kind];
  return { x: s.x - r.w / 2 + x, y: s.y - r.h / 2 + y, w, h };
}

/**
 * The greenhouse's planting beds run round three of its walls, a plot deep, so
 * every plot is reached from the open floor in the middle: six along the back
 * (left to right), then three down the left side and three down the right.
 */
export const GH_PLOTS = 12;
export const GH_BACK = 6;

/** The soil of one plot. */
export function plotBox(s: { kind: string; x: number; y: number }, i: number): FloorBox {
  if (i < GH_BACK) return at(s, 16 + i * 48, 14, 48, 44);
  const k = i - GH_BACK;
  return at(s, k < 3 ? 16 : 260, 58 + (k % 3) * 44, 44, 44);
}

/** The middle of one plot. */
export function plotSpot(s: { kind: string; x: number; y: number }, i: number): { x: number; y: number } {
  const b = plotBox(s, i);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/** Where the sauna's stove stands (its middle). */
export function stoveSpot(s: { kind: string; x: number; y: number }): { x: number; y: number } {
  const r = WALK_IN.sauna;
  return { x: s.x - r.w / 2 + 188, y: s.y - r.h / 2 + 118 };
}

/** The solid things built into a walk-in building's room, and how high (tiles) each one's top is. */
export function fixtures(s: { kind: string; x: number; y: number }): (FloorBox & { top: number })[] {
  if (s.kind === 'greenhouse') {
    return [
      { ...at(s, 10, 10, 300, 51), top: 0.44 }, // the bed along the back
      { ...at(s, 10, 61, 53, 132), top: 0.44 }, // and down both sides
      { ...at(s, 257, 61, 53, 132), top: 0.44 },
      { ...at(s, 14, 200, 26, 26), top: 0.83 }, // the rain barrel
      { ...at(s, 272, 202, 36, 24), top: 0.6 }, // the sacks of soil
    ];
  }
  if (s.kind === 'sauna') {
    return [
      { ...at(s, 168, 98, 40, 40), top: 0.95 }, // the stove in its guard rail
      { ...at(s, 12, 124, 26, 36), top: 0.6 }, // the firewood
    ];
  }
  return [];
}

/** The sauna's two benches, one above the other along the back wall: how high (tiles) one stands on them at (x,y). */
export const BENCH_LOW = 0.45;
export const BENCH_HIGH = 0.9;
export function benchHeight(s: { kind: string; x: number; y: number } | null | undefined, x: number, y: number): number {
  if (s?.kind !== 'sauna') return 0;
  const r = WALK_IN.sauna;
  if (Math.abs(x - s.x) > r.w / 2) return 0;
  const d = y - (s.y - r.h / 2);
  return d < 0 || d > 66 ? 0 : d < 38 ? BENCH_HIGH : BENCH_LOW;
}

/** An empty greenhouse's plots. */
export function emptyPlots(): NonNullable<Struct['plots']> {
  return Array.from({ length: GH_PLOTS }, () => null);
}

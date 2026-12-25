// The vegetables of the greenhouse's beds, seen from close by: each one looks
// like what it is, and what is ripe on it (carrot tops, cucumbers, chilies...)
// shows only once it can be picked. Built at life size, foot at y 0.

import * as THREE from 'three';
import { SHAPES } from './models';
import { toon } from './toon';

type Part = THREE.BufferGeometry;
type V3 = [number, number, number];
const { blob, cone, cyl, leaf, limb, lump, merge, pole } = SHAPES;
const TAU = Math.PI * 2;
/** the angle that spreads leaves evenly round a stem */
const GOLD = 2.39996;

/** The point `len` out from `at`, turned `yaw` and raised by `up`. */
const out = (at: V3, len: number, yaw: number, up: number): V3 => [at[0] + Math.sin(yaw) * Math.cos(up) * len, at[1] + Math.sin(up) * len, at[2] + Math.cos(yaw) * Math.cos(up) * len];
const ring = <T>(n: number, f: (yaw: number, i: number) => T | T[], turn = 0): T[] => Array.from({ length: n }, (_, i) => f((i / n) * TAU + turn, i)).flat() as T[];

const CROPS: Record<string, (ripe: boolean) => Part[]> = {
  /** feathery fronds over an orange shoulder */
  carrot: (ripe) => {
    const y = ripe ? 0.1 : 0.02;
    const frond = (yaw: number, up: number, len: number, tone: string): Part[] => {
      const a: V3 = [0, y, 0];
      const b = out(a, len * 0.55, yaw, up);
      const c = out(b, len * 0.45, yaw, up - 0.55);
      const side = (p: V3, w: number) => [leaf(p, w, w * 0.5, yaw + 1.15, up - 0.45, tone, 0.5, 0.012), leaf(p, w, w * 0.5, yaw - 1.15, up - 0.45, tone, 0.5, 0.012)];
      return [limb(a, b, 0.013, 0.01, '#5d9a3a', 4), limb(b, c, 0.01, 0.005, '#5d9a3a', 4), ...side(out(a, len * 0.32, yaw, up), 0.09), ...side(b, 0.105), ...side(out(b, len * 0.22, yaw, up - 0.55), 0.085), leaf(c, 0.1, 0.06, yaw, up - 0.7, tone, 0.45, 0.012)];
    };
    return [
      ...(ripe ? [cyl(0.062, 0.078, 0.09, '#f0801f', 0, 0, 0, 9), cone(0.062, 0.03, '#d9691a', 0, 0.09, 0, 9)] : []),
      ...ring(6, (q, i) => frond(q, 1.0 - (i % 2) * 0.14, 0.42, i % 2 ? '#5fae45' : '#4f9d3c')),
      ...ring(3, (q) => frond(q, 1.32, 0.46, '#76c057'), 0.5),
    ];
  },
  /** a leafy mound with white flowers; potatoes in the soil at its foot */
  potato: (ripe) => [
    ...ring(4, (q) => limb([0, 0, 0], out([0, 0, 0], 0.24, q, 1.1), 0.016, 0.012, '#6fa84f', 5), 0.4),
    ...ring(7, (q, i) => leaf(out([0, 0.09, 0], 0.05, q, 0.4), 0.23, 0.15, q, 0.28 + (i % 2) * 0.16, i % 2 ? '#4a9440' : '#57a34a')),
    ...ring(6, (q) => leaf(out([0, 0.18, 0], 0.05, q, 0.6), 0.2, 0.135, q, 0.55, '#64b154'), 0.45),
    ...ring(4, (q) => leaf([0, 0.25, 0], 0.16, 0.11, q, 0.95, '#79c365'), 0.2),
    ...(ripe
      ? [
        ...ring(3, (q) => { const c = out([0, 0.3, 0], 0.07, q, 0.7); return [...ring(5, (z) => leaf(c, 0.05, 0.038, z, 0.25, '#fbf4ff', 0.6, 0.008)), blob(0.016, '#f4c531', c[0], c[1] + 0.012, c[2], 1, 0)]; }, 0.9),
        lump(0.085, 0.06, 0.065, '#cfa066', 0.21, 0.025, 0.1, 1, 0.5), lump(0.07, 0.05, 0.055, '#c4935a', -0.19, 0.02, 0.15, 1, 1.4), lump(0.062, 0.046, 0.055, '#d6aa72', 0.03, 0.02, 0.25, 1, 2.2),
      ]
      : []),
  ],
  /** broad leaves on purple ribs over a dark red shoulder */
  sugar_beet: (ripe) => [
    ...(ripe ? [lump(0.115, 0.095, 0.115, '#a63356', 0, 0.045, 0, 1), cyl(0.035, 0.07, 0.04, '#8c2a49', 0, 0.115, 0, 8)] : []),
    ...ring(5, (q, i) => { const a: V3 = [0, ripe ? 0.12 : 0.02, 0]; return [leaf(out(a, 0.1, q, 0.85), 0.3, 0.17, q, 0.72 + (i % 2) * 0.12, i % 2 ? '#3f8f45' : '#4a9c4b', 0.5), limb(a, out(a, 0.3, q, 0.86), 0.014, 0.006, '#c0416c', 4)]; }),
    ...ring(4, (q) => { const a: V3 = [0, ripe ? 0.13 : 0.02, 0]; return [leaf(out(a, 0.1, q, 1.2), 0.3, 0.14, q, 1.12, '#61b259', 0.55), limb(a, out(a, 0.27, q, 1.24), 0.012, 0.006, '#d35580', 4)]; }, 0.7),
  ],
  /** a golden bulb half out of the soil, with hollow leaves */
  onion: (ripe) => [
    ...(ripe ? [lump(0.115, 0.1, 0.115, '#dda04b', 0, 0.075, 0, 1), cone(0.05, 0.08, '#e8bd78', 0, 0.15, 0, 8), ...ring(4, (q) => limb([0, 0, 0], out([0, 0, 0], 0.07, q, -0.35), 0.008, 0.003, '#efe3c8', 3))] : [cyl(0.03, 0.045, 0.06, '#eef0d6', 0, 0, 0, 7)]),
    ...ring(5, (q, i) => {
      const a: V3 = [0, ripe ? 0.17 : 0.04, 0];
      const up = 1.32 - (i % 3) * 0.13;
      const b = out(a, 0.2 + (i % 2) * 0.03, q, up);
      const c = out(b, 0.17, q, up - 0.42);
      return [limb(a, b, 0.022, 0.02, i % 2 ? '#5fa84b' : '#6fb957', 6), limb(b, c, 0.02, 0.003, i % 2 ? '#6fb957' : '#84c96a', 6)];
    }),
  ],
  /** a vine up a stake, cucumbers and yellow flowers hanging off it */
  cucumber: (ripe) => [
    pole([0, 0, 0], [0, 0.86, 0], 0.014, '#b88a58', 5),
    ...Array.from({ length: 13 }, (_, i) => { const q = i * GOLD; const y = 0.1 + i * 0.055; const a: V3 = [Math.sin(q) * 0.03, y, Math.cos(q) * 0.03]; return leaf(a, 0.19 - i * 0.004, 0.18 - i * 0.004, q, 0.12 - (i % 3) * 0.22, i % 3 ? '#57a746' : '#6cbb56', 0.4); }),
    ...ring(3, (q, i) => { const c = out([0, 0.38 + i * 0.17, 0], 0.13, q, 0.1); return [...ring(5, (z) => leaf(c, 0.045, 0.034, z, 0.5, '#ffd63d', 0.6, 0.008))]; }, 1.1),
    ...(ripe
      ? ring(4, (q, i) => {
        const y = [0.62, 0.42, 0.7, 0.34][i];
        const a = out([0, y, 0], 0.115, q, 0);
        const b: V3 = [a[0] * 1.06, y - 0.2, a[2] * 1.06];
        return [limb([0, y + 0.05, 0], a, 0.007, 0.007, '#6a9a45', 4), limb(a, b, 0.034, 0.032, '#3d8a35', 7), blob(0.034, '#4b9a40', a[0], a[1], a[2], 0.8, 1), blob(0.033, '#8fc46a', b[0], b[1], b[2], 0.9, 1)];
      }, 0.4)
      : []),
  ],
  /** a small bush hung with red chilies */
  chili: (ripe) => [
    limb([0, 0, 0], [0.01, 0.3, 0], 0.02, 0.014, '#6d9444', 6),
    ...ring(3, (q) => limb([0, 0.16, 0], out([0, 0.16, 0], 0.2, q, 0.85), 0.012, 0.008, '#6d9444', 5), 0.3),
    ...ring(6, (q, i) => leaf(out([0, 0.2, 0], 0.08, q, 0.3), 0.19, 0.095, q, 0.1 + (i % 2) * 0.2, i % 2 ? '#3f8e41' : '#4a9a49')),
    ...ring(6, (q) => leaf(out([0, 0.31, 0], 0.05, q, 0.5), 0.17, 0.085, q, 0.42, '#5aac54'), 0.5),
    ...ring(4, (q) => leaf([0, 0.37, 0], 0.13, 0.07, q, 0.85, '#73c069'), 0.2),
    ...(ripe
      ? ring(6, (q, i) => {
        const a = out([0, 0.27 + (i % 3) * 0.05, 0], 0.15, q, 0.05);
        const b: V3 = [a[0] * 1.12, a[1] - 0.08, a[2] * 1.12];
        const c: V3 = [b[0] * 1.02, b[1] - 0.075, b[2] * 1.02];
        const red = i % 2 ? '#e0301e' : '#cf2418';
        return [cone(0.022, 0.03, '#4f8a3c', a[0], a[1], a[2], 6), limb(a, b, 0.023, 0.021, red, 6), limb(b, c, 0.021, 0.002, red, 6)];
      }, 0.25)
      : []),
  ],
  /** a pale head wrapped in big outer leaves */
  cabbage: (ripe) => [
    ...ring(7, (q, i) => leaf(out([0, 0.02, 0], 0.05, q, 0.2), 0.27, 0.23, q, 0.2 + (i % 2) * 0.14, i % 2 ? '#6fae4a' : '#7cba55', 0.6, 0.025)),
    ...ring(6, (q) => leaf(out([0, 0.03, 0], 0.06, q, 0.4), 0.23, 0.2, q, ripe ? 0.8 : 0.6, '#92ca68', 0.62, 0.025), 0.4),
    ...(ripe
      ? [lump(0.155, 0.135, 0.155, '#c3e39a', 0, 0.16, 0, 1), ...ring(4, (q) => leaf(out([0, 0.1, 0], 0.13, q, 0.2), 0.2, 0.17, q, 1.35, '#aad87e', 0.5, 0.02), 0.9)]
      : [...ring(4, (q) => leaf([0, 0.04, 0], 0.16, 0.13, q, 1.05, '#b0dc86', 0.6), 0.8)]),
  ],
  /** green blades, then heavy golden ears */
  wheat: (ripe) => {
    const straw = ripe ? '#d9ad3f' : '#7fb84c';
    return [
      ...Array.from({ length: 9 }, (_, i) => {
        const q = i * GOLD;
        const r = 0.035 + Math.sqrt(i) * 0.045;
        const a: V3 = [Math.sin(q) * r, 0, Math.cos(q) * r];
        const tall = 0.5 + ((i * 37) % 10) * 0.012;
        const b = out(a, tall, q, 1.42 - (i % 3) * 0.05);
        const c = out(b, 0.13, q, ripe ? 0.75 : 1.3);
        const m: V3 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2];
        return [
          limb(a, b, 0.01, 0.007, straw, 4),
          leaf(out(a, tall * 0.45, q, 1.4), 0.2, 0.028, q + 1.3, 0.75, ripe ? '#e3c063' : '#93c95b', 0.35, 0.006),
          limb(b, m, ripe ? 0.018 : 0.011, ripe ? 0.032 : 0.014, ripe ? '#eec553' : '#a5cf62', 6),
          limb(m, c, ripe ? 0.032 : 0.014, 0.004, ripe ? '#e6b945' : '#a5cf62', 6),
        ];
      }).flat(),
    ];
  },
  /** one big ribbed pumpkin among its leaves (green until it is ripe) */
  pumpkin: (ripe) => {
    const a = ripe ? '#f28a1f' : '#8fae45';
    const b = ripe ? '#e4760f' : '#7c9c3a';
    const vine = (q: number, len: number): Part[] => {
      const p = out([0, 0.03, 0], 0.32, q, 0);
      const c = out(p, len, q + 0.7, 0.35);
      return [limb([0, 0.05, 0], p, 0.014, 0.012, '#6c9c42', 5), limb(p, c, 0.012, 0.01, '#6c9c42', 5), ...[-0.75, 0, 0.75].map((t) => leaf(c, 0.24, 0.19, q + 0.7 + t, 0.12, t ? '#4f9a3f' : '#5dab4a', 0.5, 0.025))];
    };
    return [
      ...ring(9, (q, i) => lump(0.125, 0.235, 0.17, i % 2 ? a : b, Math.sin(q) * 0.2, 0.225, Math.cos(q) * 0.2, 1, q)),
      lump(0.17, 0.17, 0.17, b, 0, 0.24, 0, 1),
      limb([0, 0.38, 0], [0.015, 0.47, 0.01], 0.045, 0.032, '#5f7f38', 7), limb([0.015, 0.47, 0.01], [0.075, 0.54, 0.03], 0.032, 0.026, '#6f9142', 7),
      ...vine(0.9, 0.14), ...vine(2.9, 0.12), ...vine(4.9, 0.15),
      ...(ripe ? [] : ring(5, (z) => leaf(out([0, 0.05, 0], 0.4, 2.0, 0.2), 0.075, 0.055, z, 0.5, '#ffd23c', 0.6, 0.01))),
    ];
  },
};

const made = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }>();
let coat: THREE.Material | null = null;

/** The model of a bed's vegetable (null: this plant is not one of them). Shared by all greenhouses, never thrown away. */
export function bedCrop(seed: string, ripe: boolean): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
  const build = CROPS[seed];
  if (!build) return null;
  const key = seed + (ripe ? '!' : '');
  let m = made.get(key);
  if (!m) {
    coat ??= toon({ vertexColors: true }, 0.2, 0, true);
    made.set(key, (m = { geometry: merge(build(ripe)), material: coat }));
  }
  return m;
}

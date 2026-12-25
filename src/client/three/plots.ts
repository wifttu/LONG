// Plants in their plots: which model stands there, how big and how many, for
// how far along it is. In a greenhouse's beds (walkin.ts) they grow bit by
// bit; out in the open - in planters, or set right in the ground on a patch
// of dug earth - they grow in steps.

import * as THREE from 'three';
import { ITEMS } from '../../shared/data/items';
import { growth } from '../../shared/sim/farm';
import type { Plot, Struct } from '../../shared/sim/types';
import { bedCrop } from './bedcrops';
import { SHAPES, getModel, hasAsset } from './models';
import { toon } from './toon';

const { box, lump, merge } = SHAPES;
type Spots = [number, number][];

/** A small steady random number (0..1). */
export const rnd = (i: number, k = 1) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Bushes with the right berries on them, where there is a painted one. */
const BERRIES: Record<string, string> = { blueberry: 'bush_berry_blueberry', blackberry: 'bush_berry_blackberry', cloudberry: 'bush_berry_cloudberry' };

/** Which model stands in a plot for how far along its plant is (0..1), how big, and whether it fills the plot by itself. */
export function plantLook(pl: Plot, f: number): { key: string; scale: number; alone: boolean } {
  const berry = ITEMS[pl.seed]?.cat === 'berry';
  if (f < 0.12 && !(berry && pl.cut)) return { key: 'sprout', scale: 0.9 + f * 5, alone: false };
  if (berry) {
    const ripe = f >= 1;
    const bare = pl.cut ? 0.92 : 0.4 + 0.52 * f;
    if (!ripe) return { key: hasAsset('bush') ? 'bush' : 'bush_empty', scale: bare, alone: true };
    return { key: hasAsset('bush_berry') ? BERRIES[pl.seed] ?? 'bush_berry' : 'bush_' + pl.seed, scale: 1.02, alone: true };
  }
  // vegetables: green and smaller while they grow, with what there is to pick on them once ripe
  if (bedCrop(pl.seed, false)) return { key: 'bed:' + pl.seed + (f >= 1 ? '!' : ''), scale: 1.15 * (f >= 1 ? 1 : 0.42 + 0.48 * f), alone: pl.seed === 'pumpkin' };
  return { key: 'plant_' + pl.seed, scale: 1.5 * (f >= 1 ? 1 : 0.38 + 0.42 * f), alone: false };
}

/** The model plantLook names. */
export function plantModel(key: string): { geometry: THREE.BufferGeometry; material: THREE.Material; fromAsset?: boolean } | null {
  return key.startsWith('bed:') ? bedCrop(key.slice(4).replace('!', ''), key.endsWith('!')) : getModel(key);
}

// ---------------------------------------------------------------- out in the open
/** The steps a plant outside grows in: from how far along (0..1), and how far along it looks there. */
const STEPS: [number, number][] = [[0, 0.06], [0.12, 0.2], [0.34, 0.45], [0.58, 0.68], [0.8, 0.9], [1, 1]];

const stepOf = (pl: Plot, now: number): number => {
  const { k } = growth(pl, now);
  let i = 0;
  while (i + 1 < STEPS.length && k >= STEPS[i + 1][0]) i++;
  return i;
};

/** What a planter's or a planted patch's look depends on. */
export const plotsKey = (s: Struct, now: number): string => (s.plots ?? []).map((pl) => (pl ? `${pl.seed}${stepOf(pl, now)}${pl.cut ? 'c' : ''}` : '-')).join();

/** A planter as big as it is (tiles): its plots' middles, how big its plants are and where they stand in a plot. */
const PLANTERS: Record<string, { w: number; d: number; at: Spots; spots: Spots; k: number }> = {
  planter: { w: 1.625, d: 1.625, at: [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]], spots: [[-0.13, -0.14], [0.17, -0.02], [-0.08, 0.17]], k: 0.8 },
  slab_planter: { w: 0.875, d: 2.5, at: [[0, -0.58], [0, 0.58]], spots: [[-0.04, -0.33], [0.05, 0.02], [-0.03, 0.35]], k: 0.86 },
};
/** In the ground: three together, or one that fills the patch. */
const PATCH: Spots = [[-0.17, -0.14], [0.2, -0.06], [-0.02, 0.2]];
const EARTH = 0.42;
/** The ground each of them covers (tiles): no grass grows through. */
export const BED_SIZE: Record<string, [number, number]> = { planter: [1.625, 1.625], slab_planter: [0.875, 2.5], crop: [0.8, 0.76] };

/** The planter's own model made longer and wider between its corner posts, which keep their shape. */
const boxes = new Map<string, THREE.BufferGeometry>();
function planterBox(kind: string): THREE.BufferGeometry {
  let g = boxes.get(kind);
  if (g) return g;
  const { w, d } = PLANTERS[kind];
  g = getModel('planter')!.geometry.clone();
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const pos = g.attributes.position;
  const longer = (v: number, mid: number, half: number, want: number) => {
    const inner = half * 0.62;
    const q = v - mid;
    return Math.abs(q) <= inner ? (q * (want - half + inner)) / inner : q + Math.sign(q) * (want - half);
  };
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = longer(pos.getX(i), (b.min.x + b.max.x) / 2, (b.max.x - b.min.x) / 2, w / 2);
    out[i * 3 + 1] = pos.getY(i);
    out[i * 3 + 2] = longer(pos.getZ(i), (b.min.z + b.max.z) / 2, (b.max.z - b.min.z) / 2, d / 2);
  }
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  boxes.set(kind, g);
  return g;
}

/** Dug earth: a low rough heap with a few clods on it. */
function heap(rx: number, rz: number, seed: number): THREE.BufferGeometry[] {
  const parts = [lump(rx, 0.1, rz, '#6b4a32', 0, -0.015, 0, 3, seed)];
  for (let i = 0; i < 12; i++) {
    const q = i * 2.39996 + seed;
    const at = Math.sqrt((i + 0.6) / 12) * 0.86;
    const r = 0.04 + rnd(i, seed + 3) * 0.045;
    parts.push(lump(r, r * 0.62, r * 0.9, i % 3 ? '#765339' : '#5c3f2b', Math.sin(q) * rx * at, 0.075 * (1 - at * at) + 0.005, Math.cos(q) * rz * at, 1, q));
  }
  return parts;
}

/** The earth in a planter, over the model's own, and a thin board between two plots. */
function filling(kind: string): THREE.BufferGeometry[] {
  const { w, d } = PLANTERS[kind];
  const wide = w > 1;
  const parts = [box(w - 0.2, 0.04, d - 0.2, '#64442f', 0, EARTH - 0.05, 0)];
  const [nx, nz] = wide ? [9, 9] : [5, 15];
  for (let i = 0; i < nx * nz; i++) {
    const r = 0.05 + rnd(i, 2) * 0.045;
    const x = ((i % nx) + 0.15 + rnd(i, 4) * 0.7) / nx - 0.5;
    const z = (Math.floor(i / nx) + 0.15 + rnd(i, 5) * 0.7) / nz - 0.5;
    parts.push(lump(r, r * 0.55, r * 0.9, ['#6b4a33', '#70503a', '#5e402c'][i % 3], x * (w - 0.3), EARTH - 0.03, z * (d - 0.3), 1, i));
  }
  if (wide) parts.push(box(0.05, 0.07, d - 0.2, '#b06a34', 0, EARTH, 0));
  parts.push(box(w - 0.2, 0.07, 0.05, '#b06a34', 0, EARTH, 0));
  return parts;
}

let coat: THREE.Material | null = null;
const earth = () => (coat ??= toon({ vertexColors: true }, 0.12));

const made = new Map<string, THREE.BufferGeometry>();
const kept = (key: string, build: () => THREE.BufferGeometry[]) => {
  let g = made.get(key);
  if (!g) made.set(key, (g = merge(build())));
  return g;
};

/**
 * A planter with what grows in it, or a plant in the ground, as its struct
 * stands now. The wood takes paint; the earth and the plants (`bare`) don't.
 * What is ripe glints now and then (`anim`).
 */
export function yardPlants(s: Struct, now: number, ghost = false): { group: THREE.Group; anim?: { update(dt: number): void; dispose(): void } } {
  const group = new THREE.Group();
  const of = PLANTERS[s.kind];
  const put = (geometry: THREE.BufferGeometry, material: THREE.Material, bare = true) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = !ghost;
    m.receiveShadow = true;
    m.userData.bare = bare;
    group.add(m);
    return m;
  };
  if (of) {
    put(planterBox(s.kind), getModel('planter')!.material, false);
    put(kept('earth:' + s.kind, () => filling(s.kind)), earth()).castShadow = false;
  }
  const bareEarth = () => (put(kept('heap', () => heap(0.46, 0.44, 0)), earth()).castShadow = false);
  const ripeAt: [number, number, number][] = [];
  (s.plots ?? []).forEach((pl, i) => {
    if (!pl) return;
    const step = stepOf(pl, now);
    const look = plantLook(pl, STEPS[step][1]);
    const model = plantModel(look.key);
    if (!model) {
      if (!of) bareEarth();
      return;
    }
    const spots: Spots = look.alone ? [[0, 0]] : of ? of.spots : PATCH;
    const k = look.scale * (of ? of.k : ITEMS[pl.seed]?.cat === 'berry' ? 0.84 : 0.95);
    const [x, z] = of ? of.at[i] ?? [0, 0] : [0, 0];
    const y = of ? EARTH - 0.02 : 0.05;
    const turn = rnd(i + s.id * 4, 8) * 6.28;
    if (model.fromAsset) {
      // a painted bush: a piece of its own
      if (!of) bareEarth();
      const m = put(model.geometry, model.material);
      m.scale.setScalar(k);
      m.rotation.y = turn;
      m.position.set(x, y, z);
    } else {
      // a plot's plants are one piece, the same in every plot; in the ground their earth is part of it (a whole field of them stays light to draw)
      const plants = () => spots.map(([px, pz], n) => model.geometry.clone().rotateY(n * 2.1).scale(k, k, k).translate(px, of ? 0 : y, pz));
      const m = put(kept(`${s.kind}:${look.key}:${step}`, of ? plants : () => [...heap(0.46, 0.44, 0), ...plants()]), model.material);
      if (look.alone || !of) m.rotation.y = turn;
      if (of) m.position.set(x, y, z);
    }
    if (step === STEPS.length - 1) ripeAt.push([x, y + 0.3, z]);
  });
  if (ghost || !ripeAt.length) return { group };
  const star = new THREE.Sprite(glint());
  star.renderOrder = 5;
  star.visible = false;
  group.add(star);
  let t = rnd(s.id, 2) * 3;
  return {
    group,
    anim: {
      update(dt) {
        t += dt;
        const lap = Math.floor(t * 0.4);
        const k = (t * 0.4 - lap) / 0.42;
        // (nothing to draw between two glints)
        if (!(star.visible = k < 1)) return;
        const [x, y, z] = ripeAt[lap % ripeAt.length];
        star.position.set(x + (rnd(lap, s.id + 1) - 0.5) * 0.5, y + rnd(lap, s.id + 7) * 0.35, z + (rnd(lap, s.id + 3) - 0.5) * 0.5);
        star.scale.setScalar(0.3 * Math.sin(k * Math.PI));
      },
      dispose() {},
    },
  };
}

let glintMat: THREE.SpriteMaterial | null = null;
/** A little four-pointed star, over what is ripe. */
export function glint(): THREE.SpriteMaterial {
  if (!glintMat) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.translate(32, 32);
    g.fillStyle = '#fff6c9';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 6 : 30;
      g.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
    }
    g.fill();
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    glintMat = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
  }
  return glintMat;
}

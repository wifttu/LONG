// Model library. Higgsfield-generated GLBs (public/assets/models/<key>.glb,
// listed in manifest.json) are loaded, normalised and used where available;
// everything else falls back to a small low-poly model built here in the
// same clay-toy style so the scene is always complete.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from './toon';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface Model {
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  height: number;
  fromAsset: boolean;
}

/** Target heights in world units (1 unit = 1 tile). */
export const MODEL_HEIGHT: Record<string, number> = {
  pine: 3.6, cypress: 3.9, oak: 3.3, snowpine: 3.5, autumntree: 3.2, appletree: 3.0, appletree_bare: 3.0, deadtree: 2.8, rock: 1.05, stump: 0.45,
  bush: 0.9, player: 1.25, npc: 1.3, tent: 1.6, workbench: 0.9, chest: 0.7, barrel: 0.95, crate: 0.85, vending: 1.9, lamp: 2.4,
  bench: 0.6, turret: 1.3, town_turret: 2.3, boat: 0.7, ferry: 2.3, sign: 1.3,
  // furniture made 3D from its painted icon
  sofa: 0.85, fireplace: 1.6, stool: 0.55, vase: 0.6, grill: 1.0, gas_stove: 0.45, trimmed_bush: 0.9, scarecrow: 1.7, fountain: 1.3,
  elec_well: 1.1, sprinkler: 0.45, portable_gen: 0.7, solar_panel: 0.9, disassembler: 1.2, greenhouse: 2.4, sauna: 2.4,
  bush_berry: 0.9, pallet: 0.3, picnic: 0.8, cabinet: 1.3, adv_workbench: 1.0, research_table: 1.0, planter: 0.5, campfire: 0.45, lootcrate: 0.8, treasure: 0.7,
};

// ---------------------------------------------------------------- procedural parts
type Part = THREE.BufferGeometry;

function colorize(g: Part, color: THREE.ColorRepresentation, jitter = 0.05): Part {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 1 + (((i * 2654435761) % 1000) / 1000 - 0.5) * jitter * 2;
    arr[i * 3] = Math.min(1, c.r * k);
    arr[i * 3 + 1] = Math.min(1, c.g * k);
    arr[i * 3 + 2] = Math.min(1, c.b * k);
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function prep(g: THREE.BufferGeometry): Part {
  // merged geometries need the same attributes: position, normal, color (no uv)
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  ng.computeVertexNormals();
  return ng;
}

const box = (w: number, h: number, d: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(ry);
  g.translate(x, y + h / 2, z);
  return colorize(prep(g), color);
};
const cyl = (rt: number, rb: number, h: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, seg = 8) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y + h / 2, z);
  return colorize(prep(g), color);
};
const cone = (r: number, h: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, seg = 8) => {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(x, y + h / 2, z);
  return colorize(prep(g), color);
};
const blob = (r: number, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, sy = 1, detail = 1) => {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  return colorize(prep(g), color, 0.08);
};

/** Boat hull: an extruded outline with a pointed bow towards -z. */
function hull(w: number, l: number, h: number, color: THREE.ColorRepresentation, y = 0): Part {
  const sh = new THREE.Shape();
  const hw = w / 2;
  const hl = l / 2;
  sh.moveTo(-hw, hl);
  sh.lineTo(hw, hl);
  sh.lineTo(hw, -hl + w * 0.7);
  sh.quadraticCurveTo(hw * 0.7, -hl + w * 0.15, 0, -hl);
  sh.quadraticCurveTo(-hw * 0.7, -hl + w * 0.15, -hw, -hl + w * 0.7);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 4 });
  // shape lies in XY; turn it so the outline is on the ground and depth goes up
  g.rotateX(Math.PI / 2);
  g.translate(0, y + h, 0);
  return colorize(prep(g), color);
}

function merge(parts: Part[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false)!;
  g.computeBoundingBox();
  return g;
}

const vcMat = () => toon({ vertexColors: true }, 0.2, 0, true);

const TRUNK = '#8a5a3b';
const BUILDERS: Record<string, () => Part[]> = {
  pine: () => [cyl(0.16, 0.22, 1.2, TRUNK), cone(1.0, 1.3, '#3f8f4a', 0, 1.0), cone(0.8, 1.2, '#47a052', 0, 1.7), cone(0.55, 1.0, '#52ad5c', 0, 2.4)],
  cypress: () => [cyl(0.14, 0.18, 0.6, TRUNK), blob(0.62, '#3f7d3e', 0, 1.6, 0, 2.3)],
  oak: () => [cyl(0.2, 0.28, 1.3, TRUNK), blob(1.0, '#7cc04a', 0, 2.1, 0, 0.85), blob(0.7, '#8ccc55', 0.6, 2.4, 0.2), blob(0.7, '#72b545', -0.55, 2.3, -0.2)],
  snowpine: () => [cyl(0.16, 0.22, 1.2, TRUNK), cone(1.0, 1.3, '#3f7d4a', 0, 1.0), cone(0.95, 0.5, '#f4f8fb', 0, 1.65), cone(0.8, 1.2, '#477f52', 0, 1.7), cone(0.6, 0.45, '#f4f8fb', 0, 2.4), cone(0.55, 1.0, '#4f8a5a', 0, 2.4)],
  autumntree: () => [cyl(0.2, 0.28, 1.3, TRUNK), blob(1.0, '#ef8a3a', 0, 2.1, 0, 0.85), blob(0.65, '#f39c4a', 0.6, 2.4, 0.2), blob(0.65, '#e57a2e', -0.55, 2.3, -0.2)],
  appletree_bare: () => [cyl(0.2, 0.26, 1.2, TRUNK), blob(1.0, '#6fb447', 0, 2.0, 0, 0.85)],
  appletree: () => [cyl(0.2, 0.26, 1.2, TRUNK), blob(1.0, '#6fb447', 0, 2.0, 0, 0.85), ...[0, 1, 2, 3, 4, 5].map((k) => blob(0.12, '#e53935', Math.cos(k) * 0.8, 1.8 + (k % 3) * 0.25, Math.sin(k) * 0.8, 1, 0))],
  deadtree: () => [cyl(0.12, 0.22, 2.2, '#6b5242'), box(0.12, 0.9, 0.12, '#6b5242', 0.3, 1.3, 0, 0.5), box(0.1, 0.7, 0.1, '#6b5242', -0.3, 1.6, 0.1, -0.4)],
  stump: () => [cyl(0.24, 0.28, 0.4, TRUNK), cyl(0.22, 0.22, 0.04, '#d9b98a', 0, 0.4)],
  rock: () => [blob(0.6, '#a3a39d', 0, 0.42, 0, 0.75, 0), blob(0.4, '#959590', 0.45, 0.3, 0.2, 0.7, 0)],
  bush: () => [blob(0.45, '#4f9a3a', 0, 0.4), blob(0.35, '#5aa843', 0.35, 0.35, 0.1), blob(0.33, '#4a9036', -0.33, 0.32, -0.05)],
  barrel: () => [cyl(0.36, 0.36, 0.95, '#c8c8c8', 0, 0, 0, 12), cyl(0.37, 0.37, 0.06, '#9a9a9a', 0, 0.2, 0, 12), cyl(0.37, 0.37, 0.06, '#9a9a9a', 0, 0.7, 0, 12)],
  crate: () => [box(0.8, 0.8, 0.8, '#c9965a'), box(0.84, 0.08, 0.84, '#a77744', 0, 0.06), box(0.84, 0.08, 0.84, '#a77744', 0, 0.66)],
  pallet: () => [box(1.0, 0.12, 0.8, '#d9b06a'), box(1.0, 0.06, 0.8, '#c39a58', 0, 0.16)],
  chest: () => [box(0.8, 0.45, 0.55, '#9a6a3f'), box(0.82, 0.2, 0.57, '#b07a48', 0, 0.45), box(0.12, 0.14, 0.04, '#f1c40f', 0, 0.42, 0.3)],
  cabinet: () => [box(0.8, 1.1, 0.5, '#6d7f8c'), box(0.02, 1.0, 0.02, '#3b4650', 0, 0.05, 0.26)],
  workbench: () => [box(1.2, 0.12, 0.6, '#b08055', 0, 0.75), box(0.1, 0.75, 0.1, '#7a5638', -0.5, 0, -0.2), box(0.1, 0.75, 0.1, '#7a5638', 0.5, 0, -0.2), box(0.1, 0.75, 0.1, '#7a5638', -0.5, 0, 0.2), box(0.1, 0.75, 0.1, '#7a5638', 0.5, 0, 0.2), box(0.3, 0.15, 0.2, '#9e9e9e', 0.3, 0.87, 0)],
  adv_workbench: () => [box(1.3, 0.14, 0.65, '#607d8b', 0, 0.75), box(1.2, 0.75, 0.55, '#455a64'), box(0.35, 0.3, 0.3, '#f4b400', 0.35, 0.89, 0)],
  bench: () => [box(1.2, 0.1, 0.4, '#e0a35c', 0, 0.38), box(0.12, 0.38, 0.35, '#b97f3e', -0.5), box(0.12, 0.38, 0.35, '#b97f3e', 0.5)],
  picnic: () => [box(1.4, 0.1, 0.7, '#e0a35c', 0, 0.62), box(1.4, 0.08, 0.25, '#e0a35c', 0, 0.35, 0.55), box(1.4, 0.08, 0.25, '#e0a35c', 0, 0.35, -0.55), box(0.1, 0.62, 0.9, '#b97f3e', -0.55), box(0.1, 0.62, 0.9, '#b97f3e', 0.55)],
  lamp: () => [box(0.3, 0.12, 0.3, '#ececec'), cyl(0.05, 0.06, 2.0, '#5f6b73', 0, 0.1), box(0.36, 0.22, 0.26, '#4a545b', 0, 2.05), box(0.28, 0.06, 0.2, '#fff6c8', 0, 2.0)],
  vending: () => [box(0.95, 1.85, 0.65, '#ffffff'), box(0.7, 1.0, 0.04, '#bfe6ff', -0.06, 0.65, 0.33), box(0.16, 0.5, 0.04, '#333', 0.33, 0.9, 0.33), box(0.6, 0.18, 0.04, '#222', -0.06, 0.25, 0.33)],
  turret: () => [cyl(0.32, 0.4, 0.5, '#6d7a82'), blob(0.32, '#8a98a0', 0, 0.75), box(0.12, 0.12, 0.7, '#2b2f33', 0, 0.7, 0.35)],
  town_turret: () => [cyl(0.3, 0.42, 1.6, '#8c8c8c', 0, 0, 0, 10), box(0.8, 0.2, 0.8, '#a0a0a0', 0, 1.55), blob(0.38, '#c0392b', 0, 2.0), box(0.14, 0.14, 0.9, '#222', 0, 1.95, 0.45)],
  campfire: () => [...[0, 1, 2, 3].map((k) => box(0.12, 0.12, 0.8, '#6d4c41', 0, 0.02 + (k % 2) * 0.1, 0, (k * Math.PI) / 4)), ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => blob(0.11, '#9e9e9e', Math.cos((k / 8) * 6.28) * 0.45, 0.05, Math.sin((k / 8) * 6.28) * 0.45, 0.7, 0))],
  tent: () => {
    const g = new THREE.CylinderGeometry(0.0001, 1.05, 1.5, 3, 1);
    g.rotateY(Math.PI / 6);
    g.translate(0, 0.75, 0);
    return [colorize(prep(g), '#f2c14e'), box(0.4, 0.75, 0.05, '#7a4f2c', 0, 0, 0.55)];
  },
  sign: () => [box(0.1, 1.2, 0.1, '#7a5638'), box(0.8, 0.45, 0.07, '#c39563', 0, 0.75, 0.06)],
  research_table: () => [box(1.2, 0.1, 0.6, '#90a4ae', 0, 0.75), box(1.1, 0.75, 0.5, '#546e7a'), box(0.3, 0.25, 0.02, '#e3f2fd', -0.2, 0.86, 0)],
  planter: () => [box(1.9, 0.3, 1.9, '#9b6b47'), box(1.7, 0.04, 1.7, '#5d4037', 0, 0.28)],
  slab_planter: () => [box(0.9, 0.22, 1.9, '#9b6b47'), box(0.75, 0.04, 1.75, '#5d4037', 0, 0.2)],
  boat: () => [hull(0.95, 2.1, 0.32, '#8d5a32', 0), hull(0.8, 1.9, 0.05, '#c99560', 0.22), box(0.8, 0.06, 0.22, '#7a4a28', 0, 0.3, 0.2), box(0.8, 0.06, 0.2, '#7a4a28', 0, 0.3, -0.35)],
  ferry: () => [
    hull(2.5, 6.0, 0.85, '#284a72', 0),
    hull(2.56, 6.06, 0.14, '#f4f1ea', 0.78),
    hull(2.3, 5.8, 0.06, '#b07a4a', 0.9),
    box(1.8, 1.05, 2.2, '#f4f1ea', 0, 0.95, 1.0),
    box(1.84, 0.22, 2.24, '#3b6ea5', 0, 1.45, 1.0),
    box(2.0, 0.12, 2.45, '#c0392b', 0, 2.0, 1.0),
    cyl(0.2, 0.24, 0.7, '#c0392b', 0, 2.1, 1.5, 10),
    cyl(0.21, 0.21, 0.14, '#2b2b2b', 0, 2.8, 1.5, 10),
    ...[-1, 1].flatMap((sx) => [-1.6, -0.6, 2.4].map((z) => cyl(0.035, 0.035, 0.42, '#f4f1ea', sx * 1.08, 0.92, z, 5))),
    ...[-1, 1].map((sx) => box(0.05, 0.05, 4.3, '#f4f1ea', sx * 1.08, 1.32, 0.4)),
    cyl(0.3, 0.3, 0.1, '#ff7043', -1.27, 0.95, 0.2, 12),
    box(0.6, 0.35, 0.5, '#e0a040', 0, 0.95, -1.7),
    box(0.6, 0.35, 0.5, '#5b9bd5', 0.1, 0.95, -2.3),
  ],
  pier_post: () => [cyl(0.09, 0.1, 1.4, '#6b4426', 0, -1.0, 0, 7), cyl(0.1, 0.1, 0.05, '#8a5a34', 0, 0.4, 0, 7)],
  gatebar: () => [box(0.15, 1.1, 0.15, '#7f8c8d', -0.9), box(0.15, 1.1, 0.15, '#7f8c8d', 0.9), ...[0, 1, 2, 3, 4, 5].map((k) => box(0.3, 0.18, 0.1, k % 2 ? '#f1c40f' : '#2c3e50', -0.75 + k * 0.3, 0.75))],
  stone_wall: () => [box(1.0, 0.9, 0.35, '#9e9e9e'), box(1.02, 0.08, 0.37, '#bdbdbd', 0, 0.9)],
  gate: () => [box(0.08, 1.0, 0.08, '#6d4c41', -0.46), box(0.08, 1.0, 0.08, '#6d4c41', 0.46), box(0.85, 0.1, 0.05, '#8d6e63', 0, 0.3), box(0.85, 0.1, 0.05, '#8d6e63', 0, 0.75)],
  lock_door: () => [box(1.0, 1.3, 0.12, '#4e342e'), box(0.1, 0.1, 0.05, '#f1c40f', 0.3, 0.6, 0.08)],
  shooting_plate: () => [box(1.0, 1.0, 0.1, '#607d8b'), box(0.1, 0.2, 0.3, '#455a64', -0.4), box(0.1, 0.2, 0.3, '#455a64', 0.4)],
  sprout: () => [cone(0.08, 0.28, '#7cb342', -0.05), cone(0.07, 0.24, '#8bc34a', 0.07, 0, 0.03)],
};

// plants: flowers, crops, mushrooms
const FLOWER: Record<string, [string, string]> = {
  kingcup: ['#ffca28', '#ff8f00'], windflower: ['#f8bbd0', '#fff59d'], hepatica: ['#7e57c2', '#fff59d'], poppy: ['#e53935', '#212121'], black_lotus: ['#37474f', '#9575cd'],
};
for (const [k, [petal, center]] of Object.entries(FLOWER)) {
  BUILDERS['plant_' + k] = () => [cyl(0.02, 0.02, 0.35, '#4f8f32'), ...[0, 1, 2, 3, 4].map((i) => blob(0.07, petal, Math.cos((i / 5) * 6.28) * 0.08, 0.38, Math.sin((i / 5) * 6.28) * 0.08, 0.6, 0)), blob(0.05, center, 0, 0.4, 0, 1, 0), cone(0.1, 0.12, '#5aa33c', 0, 0)];
}
BUILDERS.plant_wheat = () => [...[0, 1, 2, 3, 4].map((i) => cyl(0.015, 0.015, 0.6, '#c9a227', Math.cos(i) * 0.1, 0, Math.sin(i) * 0.1, 4)), ...[0, 1, 2, 3, 4].map((i) => blob(0.05, '#e6c35c', Math.cos(i) * 0.1, 0.62, Math.sin(i) * 0.1, 1.8, 0))];
BUILDERS.plant_pumpkin = () => [blob(0.28, '#f57c00', 0, 0.22, 0, 0.75, 1), cyl(0.03, 0.03, 0.12, '#5d4037', 0, 0.38), cone(0.25, 0.08, '#5aa33c', 0.25, 0, 0.1)];
BUILDERS.plant_cabbage = () => [blob(0.26, '#9ccc65', 0, 0.2, 0, 0.8, 1), blob(0.18, '#c5e1a5', 0, 0.28, 0, 0.8, 0)];
BUILDERS.plant_chanterelle = () => [...[0, 1, 2].map((i) => cyl(0.03, 0.04, 0.12, '#f3e0c0', (i - 1) * 0.12, 0, (i % 2) * 0.08)), ...[0, 1, 2].map((i) => blob(0.08, '#f39c12', (i - 1) * 0.12, 0.13, (i % 2) * 0.08, 0.5, 0))];
BUILDERS.plant_chili = () => [cyl(0.02, 0.02, 0.35, '#4f8f32'), blob(0.12, '#5aa33c', 0, 0.35, 0, 0.8, 0), blob(0.05, '#d32f2f', 0.08, 0.28, 0, 1.6, 0), blob(0.05, '#d32f2f', -0.06, 0.3, 0.05, 1.6, 0)];
BUILDERS.plant_cucumber = () => [blob(0.2, '#5aa33c', 0, 0.12, 0, 0.5, 0), box(0.3, 0.08, 0.08, '#558b2f', 0, 0.02, 0.12)];
for (const [k, top] of Object.entries({ sugar_beet: '#8e244d', carrot: '#ef6c00', potato: '#a1887f', onion: '#e8d7c9' })) {
  BUILDERS['plant_' + k] = () => [blob(0.09, top, 0, 0.06, 0, 1, 0), ...[0, 1, 2, 3].map((i) => cone(0.05, 0.35, '#4caf50', Math.cos(i * 1.6) * 0.06, 0.05, Math.sin(i * 1.6) * 0.06, 5))];
}
const BERRY: Record<string, string> = { cloudberry: '#f5a623', mezereon: '#d0021b', raspberry: '#e94e77', blackberry: '#3d2b56', blueberry: '#3b5bdb', lingonberry: '#c62828' };
for (const [k, c] of Object.entries(BERRY)) {
  BUILDERS['bush_' + k] = () => [...BUILDERS.bush(), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => blob(0.07, c, Math.cos(i * 0.8) * 0.42, 0.35 + (i % 3) * 0.15, Math.sin(i * 0.8) * 0.42, 1, 0))];
}
BUILDERS.bush_empty = BUILDERS.bush;
for (const t of ['common', 'military', 'orange', 'vault', 'casino', 'airdrop', 'heli', 'treasure']) {
  const col = { common: '#b98552', military: '#5f7a43', orange: '#ef8a2e', vault: '#8a979c', casino: '#d4ac2b', airdrop: '#3a78c2', heli: '#46525c', treasure: '#9a6a3f' }[t]!;
  BUILDERS['crate_' + t] = () => [box(0.9, 0.6, 0.65, col), box(0.94, 0.18, 0.69, new THREE.Color(col).offsetHSL(0, 0, 0.08), 0, 0.6), box(0.14, 0.16, 0.04, '#f1c40f', 0, 0.5, 0.35)];
  BUILDERS['crate_' + t + '_open'] = () => [box(0.9, 0.6, 0.65, col), box(0.94, 0.08, 0.69, '#3e2a1a', 0, 0.6), box(0.94, 0.5, 0.08, new THREE.Color(col).offsetHSL(0, 0, 0.08), 0, 0.62, -0.36)];
}

// ---------------------------------------------------------------- library
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const models = new Map<string, Model>();
/** file: a .glb next to the manifest; data: the same bytes inline as base64
 * (used where .glb files can't be hosted). */
let manifest: Record<string, { file?: string; data?: string; height?: number; yaw?: number }> = {};

export async function loadModelManifest(base = 'assets/models/', onProgress?: (done: number, total: number) => void): Promise<void> {
  try {
    const res = await fetch(base + 'manifest.json');
    if (res.ok) manifest = await res.json();
  } catch {
    manifest = {};
  }
  const entries = Object.entries(manifest);
  let done = 0;
  onProgress?.(0, entries.length);
  await Promise.all(
    entries.map(async ([key, m]) => {
      try {
        let src: string | ArrayBuffer = base + m.file;
        if (m.data) src = base64ToBuffer(m.data);
        else if (m.file?.endsWith('.json')) src = base64ToBuffer(((await (await fetch(base + m.file)).json()) as { data: string }).data);
        await loadGlb(key, src, m.height, m.yaw);
      } catch (err) {
        console.warn('model', key, err);
      }
      onProgress?.(++done, entries.length);
    }),
  );
  deriveModels();
}

/** Models made from another asset by repainting its texture (a picked apple
 * tree is the apple tree with its apples painted over in leaf green). */
const DERIVED: Record<string, { from: string; paint: (px: Uint8ClampedArray, w: number, h: number) => void }> = {
  appletree_bare: { from: 'appletree', paint: paintOutApples },
};

function deriveModels() {
  for (const [key, d] of Object.entries(DERIVED)) {
    const src = models.get(d.from);
    const map = (src?.material as THREE.MeshToonMaterial | undefined)?.map;
    const img = map?.image as CanvasImageSource & { width: number; height: number } | undefined;
    if (!src?.fromAsset || !map || !img?.width) continue;
    try {
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      const g = cv.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const data = g.getImageData(0, 0, cv.width, cv.height);
      d.paint(data.data, cv.width, cv.height);
      g.putImageData(data, 0, 0);
      const tex = new THREE.CanvasTexture(cv);
      tex.flipY = map.flipY;
      tex.wrapS = map.wrapS;
      tex.wrapT = map.wrapT;
      tex.colorSpace = THREE.SRGBColorSpace;
      const material = toon({ map: tex, color: 0xffffff }, 0.25, 0, true);
      models.set(key, { key, geometry: src.geometry, material, height: src.height, fromAsset: true });
    } catch (err) {
      console.warn('model', key, err);
    }
  }
}

/** Paint the red fruit in a tree texture over with the leaf colour, keeping
 * its light and shade; the bark (a browner red) is left alone. */
function paintOutApples(px: Uint8ClampedArray, w: number, h: number) {
  const n = w * h;
  const mask = new Uint8Array(n);
  let lr = 0, lg = 0, lb = 0, ln = 0, ar = 0, an = 0;
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (r === mx && r > g && r > b && mx > 20 && (mx - mn) / mx > 0.45) {
      // hue in degrees, red at 0: fruit sits below ~14 degrees, bark around 21
      const hue = (60 * (g - b)) / (mx - mn);
      if (hue > -12 && hue < 14) {
        mask[i] = 1;
        ar += r;
        an++;
        continue;
      }
    }
    if (g > r * 1.15 && g > b * 1.4 && g > 90) {
      lr += r; lg += g; lb += b; ln++;
    }
  }
  if (!an || !ln) return;
  lr /= ln; lg /= ln; lb /= ln; ar /= an;
  // the soft rim around each apple mixes red into the leaves: take it too
  for (let pass = 0; pass < 3; pass++) {
    const was = mask.slice();
    for (let i = 0; i < n; i++) {
      if (was[i]) continue;
      const x = i % w;
      if ((x > 0 && was[i - 1]) || (x < w - 1 && was[i + 1]) || (i >= w && was[i - w]) || (i < n - w && was[i + w])) mask[i] = 2;
    }
  }
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const r = px[i * 4], g = px[i * 4 + 1];
    if (mask[i] === 2 && r <= g) continue;
    const k = mask[i] === 1 ? Math.max(0.55, Math.min(1.15, r / ar)) : Math.max(0.55, Math.min(1.1, (r + g) / (lr + lg)));
    px[i * 4] = Math.min(255, lr * k);
    px[i * 4 + 1] = Math.min(255, lg * k);
    px[i * 4 + 2] = Math.min(255, lb * k);
  }
}

/** Copy a geometry with every attribute as plain float32. Compressed GLBs
 * store quantised (normalised int16) positions; transforming those in place
 * would clamp them to -1..1 and crush the model. */
function floatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  for (const [name, a] of Object.entries(src.attributes)) {
    const n = a.count;
    const size = a.itemSize;
    const arr = new Float32Array(n * size);
    for (let i = 0; i < n; i++) {
      arr[i * size] = a.getX(i);
      if (size > 1) arr[i * size + 1] = a.getY(i);
      if (size > 2) arr[i * size + 2] = a.getZ(i);
      if (size > 3) arr[i * size + 3] = a.getW(i);
    }
    g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return g;
}

function base64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function loadGlb(key: string, src: string | ArrayBuffer, height?: number, yaw?: number): Promise<void> {
  const gltf = typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
  const geos: THREE.BufferGeometry[] = [];
  let mat: THREE.Material | null = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = floatGeometry(m.geometry);
    g.applyMatrix4(m.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    geos.push(g);
    if (!mat) {
      const src = m.material as THREE.MeshStandardMaterial;
      mat = toon({ map: src.map ?? null, color: src.map ? 0xffffff : src.color }, 0.25, 0, true);
      if (src.map) src.map.colorSpace = THREE.SRGBColorSpace;
    }
  });
  if (!geos.length || !mat) return;
  const geometry = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)!;
  if (yaw) geometry.rotateY(yaw);
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox!;
  const target = height ?? MODEL_HEIGHT[key] ?? MODEL_HEIGHT[key.split('_')[0]] ?? 1;
  const s = target / Math.max(0.001, bb.max.y - bb.min.y);
  geometry.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  geometry.scale(s, s, s);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  models.set(key, { key, geometry, material: mat, height: target, fromAsset: true });
}

/** Get a model by key, building a procedural one when there is no asset. */
export function getModel(key: string): Model | null {
  const m = models.get(key);
  if (m) return m;
  const b = BUILDERS[key];
  if (!b) return null;
  const geometry = merge(b());
  const model: Model = { key, geometry, material: vcMat(), height: geometry.boundingBox!.max.y, fromAsset: false };
  models.set(key, model);
  return model;
}

export function hasAsset(key: string): boolean {
  return !!models.get(key)?.fromAsset;
}

export function assetKeys(): string[] {
  return Object.keys(manifest);
}

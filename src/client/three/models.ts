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
  /** its see-through part (a greenhouse's panes), drawn after everything solid */
  glass?: { geometry: THREE.BufferGeometry; material: THREE.Material };
}

/** Target heights in world units (1 unit = 1 tile). */
export const MODEL_HEIGHT: Record<string, number> = {
  pine: 3.6, cypress: 3.9, oak: 3.3, snowpine: 3.5, autumntree: 3.2, appletree: 3.0, appletree_bare: 3.0, deadtree: 2.8, rock: 1.05, stump: 0.45,
  bush: 0.9, player: 1.25, npc: 1.3, tent: 1.6, workbench: 0.9, chest: 0.7, barrel: 0.95, crate: 0.85, vending: 1.9, lamp: 2.4,
  bench: 0.6, turret: 1.3, town_turret: 2.3, boat: 0.7, ferry: 2.3, sign: 1.3,
  // furniture made 3D from its painted icon
  sofa: 0.85, fireplace: 1.6, stool: 0.55, vase: 0.6, grill: 1.0, gas_stove: 0.45, trimmed_bush: 0.9, scarecrow: 1.7, fountain: 1.3,
  elec_well: 1.1, sprinkler: 0.6, portable_gen: 0.7, solar_panel: 0.9, disassembler: 1.2, greenhouse: 2.4, sauna: 2.4,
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
  appletree_m3: () => BUILDERS.appletree().slice(0, 6),
  appletree_m2: () => BUILDERS.appletree().slice(0, 5),
  appletree_m1: () => BUILDERS.appletree().slice(0, 3),
  appletree: () => [cyl(0.2, 0.26, 1.2, TRUNK), blob(1.0, '#6fb447', 0, 2.0, 0, 0.85), ...[0, 1, 2, 3, 4, 5].map((k) => blob(0.12, '#e53935', Math.cos(k) * 0.8, 1.8 + (k % 3) * 0.25, Math.sin(k) * 0.8, 1, 0))],
  deadtree: () => [cyl(0.12, 0.22, 2.2, '#6b5242'), box(0.12, 0.9, 0.12, '#6b5242', 0.3, 1.3, 0, 0.5), box(0.1, 0.7, 0.1, '#6b5242', -0.3, 1.6, 0.1, -0.4)],
  stump: () => [cyl(0.24, 0.28, 0.4, TRUNK), cyl(0.22, 0.22, 0.04, '#d9b98a', 0, 0.4)],
  deadstump: () => [cyl(0.24, 0.28, 0.4, '#7c6157'), cyl(0.22, 0.22, 0.04, '#ab9285', 0, 0.4)],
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
  // by the lake
  flatrock: () => flatRock(),
  fishhut: () => fishHut(),
  fishrack: () => fishRack(),
  logbench: () => logBench(),
  reed: () => reeds(),
  lily: () => lilyPads(),
};

/** A box of size w,h,d turned (rx, ry, rz) about its middle, the middle at (x, y, z). */
function boxAt(w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Part {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return colorize(prep(g), color);
}

/** A round pole of radius r from point a to point b. */
function pole(a: [number, number, number], b: [number, number, number], r: number, color: THREE.ColorRepresentation, seg = 6): Part {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return colorize(prep(g), color, 0.04);
}

/** A flattened lump (moss, a fish) of radii rx, ry, rz at (x, y, z), turned `turn` about y. */
function lump(rx: number, ry: number, rz: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, detail = 1, turn = 0): Part {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.scale(rx, ry, rz);
  g.rotateY(turn);
  g.translate(x, y, z);
  return colorize(prep(g), color, 0.06);
}

/**
 * A pointed leaf with a ridge down its middle: from `at`, `len` long and `wide`
 * across, turned `yaw` about y and raised by `up` (radians) from lying flat.
 * `belly` is where it is widest, from stem (0) to tip (1).
 */
function leaf(at: [number, number, number], len: number, wide: number, yaw: number, up: number, color: THREE.ColorRepresentation, belly = 0.45, thick = 0.02): Part {
  const g = new THREE.OctahedronGeometry(1, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i)) < 0.01) pos.setZ(i, belly * 2 - 1);
  g.scale(wide / 2, thick, len / 2);
  g.translate(0, 0, len / 2);
  g.rotateX(-up);
  g.rotateY(yaw);
  g.translate(at[0], at[1], at[2]);
  return colorize(prep(g), color, 0.09);
}

/** The same hand-made shapes for the rooms one walks into (walkin.ts, bedcrops.ts). */
export const SHAPES = { box, boxAt, cyl, cone, blob, pole, lump, leaf, merge, limb: (...a: Parameters<typeof limb>) => limb(...a) };

/** A small steady wobble for hand-made shapes (-0.5..0.5): the same every time. */
const wob = (i: number, k: number) => Math.sin(i * 12.9898 + k * 78.233) * 0.5;

/**
 * A low stone at the water's edge with a flat top (0.42 up) to stand on: a
 * chunky grey rock worn flat on top, moss growing over one side of the top,
 * the foot dark where the water wets it.
 */
function flatRock(): Part[] {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let z = p.getZ(i);
    const a = Math.atan2(z, x);
    // a lumpy outline, wider than deep, with a few blunt facets
    const k = 1 + 0.1 * Math.sin(a * 3 + 1.3) + 0.06 * Math.sin(a * 5 + 0.4) + 0.03 * Math.sin(a * 9 + 2.1);
    x *= 0.68 * k;
    z *= 0.58 * k;
    // sunk into the ground, its top worn flat and only just domed
    const top = 0.42 - 0.07 * (x * x + z * z);
    p.setXYZ(i, x, Math.min(top, 0.06 + p.getY(i) * 0.46), z);
  }
  const s = colorize(prep(g), '#aaa79f', 0.06);
  // light on the worn top, grey on the sides, dark and wet at the foot
  const pos = s.attributes.position;
  const col = s.attributes.color;
  const base = new THREE.Color('#aaa79f');
  const top = new THREE.Color('#bdbab1');
  const side = new THREE.Color('#9b988f');
  const wet = new THREE.Color('#5b625f');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const j = col.getX(i) / base.r; // keep the little jitter colorize gave
    if (y > 0.38) c.copy(top);
    else if (y > 0.13) c.copy(side).lerp(top, ((y - 0.13) / 0.25) * 0.5);
    else c.copy(wet).lerp(side, Math.max(0, (y - 0.02) / 0.11) * 0.35);
    col.setXYZ(i, Math.min(1, c.r * j), Math.min(1, c.g * j), Math.min(1, c.b * j));
  }
  // moss over one side of the top, spilling a little down its edge
  return [
    s,
    lump(0.24, 0.05, 0.18, '#7aa83a', -0.28, 0.42, 0.12, 1, 0.4),
    lump(0.16, 0.045, 0.14, '#6c9932', -0.08, 0.425, 0.24, 1, 1.1),
    lump(0.11, 0.16, 0.12, '#6a9530', -0.52, 0.32, 0.16, 1, 0.2),
    lump(0.08, 0.035, 0.08, '#8bbb46', 0.18, 0.425, -0.2, 1),
  ];
}

/**
 * A fisher's hut, 1.8 tiles a side (shut: a decoration): plank walls on stone
 * feet, a plank roof sloping down to the front and back, a stovepipe. In front
 * (+z, the side that faces the lake): the door with a step, a net hung up to
 * dry beside it, a rod leant against the wall and a bucket. A window at the side.
 */
function fishHut(): Part[] {
  const out: Part[] = [];
  const H = 0.86; // half the walls' width
  const WALL0 = 0.18; // the walls' foot
  const WALL1 = 1.38; // their top
  const RISE = 0.6; // up from there to the ridge
  const ridge = WALL1 + RISE;
  const slope = Math.atan2(RISE, H);
  const corners: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // stone feet and a dark sill
  for (const [x, z] of corners) out.push(boxAt(0.28, 0.16, 0.28, '#7b7d78', x * 0.78, 0.06, z * 0.78, 0, 0.3 * x * z));
  out.push(box(1.78, 0.1, 1.78, '#5e3d25', 0, 0.09));
  // a dark core: the gaps between the boards show it
  out.push(box(1.62, WALL1 - WALL0, 1.62, '#3d2818', 0, WALL0));
  // the walls: boards laid one above another, in two shades
  const boards = 6;
  const bh = (WALL1 - WALL0) / boards;
  const wallCols = ['#a8693d', '#9b5f36', '#a36539', '#96592f', '#a66a3c', '#9a5e34'];
  for (let i = 0; i < boards; i++) {
    const y = WALL0 + i * bh;
    out.push(box(1.7, bh - 0.012, 0.07, wallCols[i], 0, y, H - 0.035));
    out.push(box(1.7, bh - 0.012, 0.07, wallCols[i], 0, y, -H + 0.035));
    out.push(box(0.07, bh - 0.012, 1.7, wallCols[i], H - 0.035, y, 0));
    out.push(box(0.07, bh - 0.012, 1.7, wallCols[i], -H + 0.035, y, 0));
  }
  // corner posts
  for (const [x, z] of corners) out.push(box(0.13, WALL1 - WALL0 + 0.04, 0.13, '#6b4426', x * (H - 0.02), WALL0 - 0.02, z * (H - 0.02)));
  // the gables at the sides, under the roof
  for (const sx of [-1, 1]) {
    const sh = new THREE.Shape();
    sh.moveTo(-H, 0);
    sh.lineTo(H, 0);
    sh.lineTo(0, RISE);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false });
    // the outline's x runs along z; the depth along x, from the wall's outer face inwards
    g.rotateY(-Math.PI / 2);
    g.translate(sx > 0 ? H : -H + 0.07, WALL1, 0);
    out.push(colorize(prep(g), '#9e6238'));
  }
  // the roof: boards running down each slope, dark trim along the gable edges, a ridge beam
  const eave = H + 0.24;
  const len = eave / Math.cos(slope);
  const roofCols = ['#c48a4e', '#b87d43', '#cc9458', '#bb8046', '#c58b50', '#b37a40'];
  const nb = 6;
  const bw = 2.16 / nb;
  for (const sz of [-1, 1]) {
    const zc = (sz * eave) / 2;
    const yc = ridge - (eave / 2) * Math.tan(slope);
    // lifted off the slope by half a board, along its normal
    const ny = Math.cos(slope) * 0.035;
    const nz = sz * Math.sin(slope) * 0.035;
    for (let i = 0; i < nb; i++) out.push(boxAt(bw - 0.014, 0.07, len, roofCols[(i + (sz > 0 ? 0 : 3)) % nb], -1.08 + bw * (i + 0.5), yc + ny, zc + nz, sz * slope));
    for (const sx of [-1, 1]) out.push(boxAt(0.05, 0.13, len + 0.02, '#6b4426', sx * 1.085, yc + ny, zc + nz, sz * slope));
  }
  out.push(boxAt(2.22, 0.1, 0.2, '#74472a', 0, ridge + 0.05, 0));
  // a stovepipe through the back of the roof
  const pz = -0.42;
  const py = ridge - Math.abs(pz) * Math.tan(slope) - 0.05;
  out.push(cyl(0.065, 0.065, 2.3 - py, '#4a4e51', 0.48, py, pz, 8));
  out.push(cyl(0.1, 0.1, 0.05, '#36393c', 0.48, 2.28, pz, 8));
  out.push(cone(0.13, 0.1, '#36393c', 0.48, 2.33, pz, 8));
  // the door, a little right of the middle of the front, braced, with a step before it
  const dx = 0.2;
  const dz = H + 0.01;
  out.push(boxAt(0.66, 1.06, 0.05, '#5b3920', dx, WALL0 + 0.53, dz));
  for (const k of [-1, 0, 1]) out.push(boxAt(0.185, 0.98, 0.05, k === 0 ? '#86522c' : '#7c4a27', dx + k * 0.19, WALL0 + 0.51, dz + 0.02));
  out.push(boxAt(0.56, 0.07, 0.03, '#5b3920', dx, WALL0 + 0.2, dz + 0.05));
  out.push(boxAt(0.56, 0.07, 0.03, '#5b3920', dx, WALL0 + 0.85, dz + 0.05));
  out.push(boxAt(0.07, 0.72, 0.03, '#5b3920', dx, WALL0 + 0.52, dz + 0.05, 0, 0, -0.68));
  out.push(blob(0.035, '#2b2b2b', dx - 0.21, WALL0 + 0.52, dz + 0.08, 1, 0));
  out.push(box(0.76, 0.1, 0.32, '#7d5232', dx, 0.02, dz + 0.17));
  // a net hung up to dry on two pegs left of the door: a sagging diamond mesh, floats along its top
  const nx0 = -0.78;
  const nx1 = -0.3;
  const ny0 = 1.2;
  const nz0 = H + 0.03;
  const cols = 4;
  const rows = 4;
  const at = (i: number, j: number): [number, number, number] => {
    const u = i / cols;
    const sag = 0.16 * Math.sin(Math.PI * u) * (j / rows);
    return [nx0 + (nx1 - nx0) * u, ny0 - j * 0.16 - sag, nz0 + 0.01 * j];
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      out.push(pole(at(i, j), at(i + 1, j + 1), 0.009, '#e3d8b8', 4));
      out.push(pole(at(i + 1, j), at(i, j + 1), 0.009, '#e3d8b8', 4));
    }
  }
  out.push(pole(at(0, 0), at(cols, 0), 0.014, '#cdbf98', 4));
  for (const i of [0, cols]) out.push(pole([at(i, 0)[0], ny0, nz0 - 0.03], [at(i, 0)[0], ny0, nz0 + 0.06], 0.025, '#5b3920', 5));
  for (const u of [0.18, 0.5, 0.82]) out.push(lump(0.045, 0.03, 0.03, '#ec7a36', nx0 + (nx1 - nx0) * u, ny0 + 0.01, nz0 + 0.025));
  // a rod leant against the wall right of the door: cork handle, reel, a thin dark tip
  const foot: [number, number, number] = [0.72, 0.0, H + 0.2];
  const tip: [number, number, number] = [0.6, 1.62, H + 0.05];
  const mid: [number, number, number] = [foot[0] + (tip[0] - foot[0]) * 0.28, foot[1] + (tip[1] - foot[1]) * 0.28, foot[2] + (tip[2] - foot[2]) * 0.28];
  out.push(pole(foot, mid, 0.026, '#c9a46b', 6));
  out.push(pole(mid, tip, 0.014, '#3e3a36', 5));
  out.push(boxAt(0.05, 0.09, 0.09, '#9aa3a8', mid[0] + 0.02, mid[1] - 0.06, mid[2] + 0.04));
  // a bucket under the net
  out.push(cyl(0.13, 0.11, 0.24, '#8d5a32', -0.55, 0, H + 0.2, 10));
  out.push(cyl(0.135, 0.135, 0.03, '#5f6a70', -0.55, 0.16, H + 0.2, 10));
  out.push(cyl(0.12, 0.12, 0.012, '#3a5f73', -0.55, 0.22, H + 0.2, 10));
  // a window in the right-hand side wall, a sill under it
  out.push(boxAt(0.05, 0.46, 0.52, '#ead9b6', H + 0.03, 0.82, 0));
  out.push(boxAt(0.05, 0.36, 0.42, '#2f4b5e', H + 0.04, 0.82, 0));
  out.push(boxAt(0.05, 0.36, 0.035, '#ead9b6', H + 0.06, 0.82, 0));
  out.push(boxAt(0.05, 0.035, 0.42, '#ead9b6', H + 0.06, 0.82, 0));
  out.push(boxAt(0.1, 0.05, 0.56, '#7d5232', H + 0.05, 0.57, 0));
  return out;
}

/**
 * Fish drying on a rack, about 2 tiles long (along x): a pole laid across two
 * crossed-leg trestles, five fish hung from it by the tail.
 */
function fishRack(): Part[] {
  const out: Part[] = [];
  const wood = '#7a5234';
  for (const x of [-0.82, 0.82]) {
    out.push(pole([x, -0.02, 0.24], [x, 1.42, -0.07], 0.035, wood));
    out.push(pole([x, -0.02, -0.24], [x, 1.42, 0.07], 0.035, wood));
    out.push(boxAt(0.04, 0.045, 0.4, '#6b4426', x, 0.42, 0));
  }
  out.push(pole([-1.0, 1.3, 0], [1.0, 1.3, 0], 0.04, '#8a5a3b', 7));
  // the fish: dried brown and gold, some still silver
  const fish = ['#b8915e', '#a8b6bb', '#c08a55', '#9fb1b7', '#b5865a'];
  fish.forEach((c, k) => {
    const x = -0.6 + k * 0.3 + wob(k, 1) * 0.04;
    const turn = wob(k, 2) * 0.9;
    const len = 0.17 + wob(k, 3) * 0.03;
    out.push(pole([x, 1.27, 0], [x, 1.15, 0], 0.006, '#d8cfb4', 3));
    // the tail up at the string, the body hanging below it, head down
    const tail = new THREE.ConeGeometry(0.06, 0.08, 4);
    tail.rotateZ(Math.PI); // fanned out at the top, narrowing into the body
    tail.scale(1, 1, 0.3);
    tail.rotateY(turn);
    tail.translate(x, 1.12, 0);
    out.push(colorize(prep(tail), new THREE.Color(c).offsetHSL(0, 0, -0.08)));
    out.push(lump(0.07, len, 0.032, c, x, 1.08 - len, 0, 1, turn));
    // a darker back
    out.push(lump(0.03, len * 0.8, 0.02, new THREE.Color(c).offsetHSL(0, 0, -0.16), x + Math.cos(turn) * 0.045, 1.08 - len, -Math.sin(turn) * 0.045, 1, turn));
  });
  return out;
}

/**
 * A log split down its length to sit on, about 1.8 tiles long (along x):
 * flat side up at 0.42 (fresh pale wood), bark round the rest, the rings
 * showing at both ends, a branch sawn off short and some moss.
 */
function logBench(): Part[] {
  const out: Part[] = [];
  const L = 1.8;
  const R = 0.3;
  const AXIS = 0.28;
  const TOP = 0.42;
  const g = new THREE.CylinderGeometry(R, R * 1.04, L, 12, 3, true);
  g.rotateZ(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // a little bend and swell along it, like a real trunk
    const x = p.getX(i);
    p.setY(i, p.getY(i) + AXIS + 0.015 * Math.sin(x * 2.1));
    p.setZ(i, p.getZ(i) * (1 + 0.03 * Math.sin(x * 3.3 + 1)));
  }
  const bark = colorize(prep(g), '#74492b', 0.08);
  // cut flat on top: whatever was above the cut is the pale split face
  const bp = bark.attributes.position;
  const bc = bark.attributes.color;
  const seat = new THREE.Color('#d6a86f');
  for (let i = 0; i < bp.count; i += 3) {
    let cut = 0;
    for (let k = 0; k < 3; k++) if (bp.getY(i + k) >= TOP) cut++;
    for (let k = 0; k < 3; k++) {
      if (bp.getY(i + k) > TOP) bp.setY(i + k, TOP);
      const f = 0.96 + 0.08 * wob(i, k);
      if (cut === 3) bc.setXYZ(i + k, seat.r * f, seat.g * f, seat.b * f);
    }
  }
  bark.computeVertexNormals();
  out.push(bark);
  // the ends: rings, pale and darker in turn, cut flat at the top too
  for (const sx of [-1, 1]) {
    const ring = new THREE.RingGeometry(0.001, R * (sx > 0 ? 1.04 : 1) - 0.012, 12, 4);
    const rp = ring.attributes.position;
    const rc = new Float32Array(rp.count * 3);
    const pale = new THREE.Color('#e4c08f');
    const dark = new THREE.Color('#b9874f');
    for (let i = 0; i < rp.count; i++) {
      const c = Math.round((Math.hypot(rp.getX(i), rp.getY(i)) / R) * 4) % 2 ? dark : pale;
      rc.set([c.r, c.g, c.b], i * 3);
    }
    ring.setAttribute('color', new THREE.BufferAttribute(rc, 3));
    ring.rotateY((sx * Math.PI) / 2);
    ring.translate((sx * L) / 2 + sx * 0.004, AXIS, 0);
    for (let i = 0; i < rp.count; i++) if (rp.getY(i) > TOP) rp.setY(i, TOP);
    out.push(prep(ring));
  }
  // a branch sawn off short, and moss on the shady side
  out.push(pole([0.42, 0.24, 0.22], [0.5, 0.3, 0.4], 0.05, '#6c4327', 7));
  out.push(lump(0.05, 0.05, 0.012, '#d9b07a', 0.505, 0.305, 0.405));
  out.push(lump(0.2, 0.06, 0.12, '#6f9a35', -0.55, 0.26, -0.24, 1, 0.5));
  out.push(lump(0.12, 0.05, 0.09, '#7fac3e', -0.3, 0.2, -0.28, 1, 1.2));
  out.push(lump(0.09, 0.04, 0.07, '#6a9431', 0.7, 0.12, 0.29));
  return out;
}

/** A clump of reeds growing up out of shallow water (its foot on the lake bed). */
function reeds(): Part[] {
  const out: Part[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const r = 0.05 + 0.16 * Math.sqrt((i + 0.5) / n);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = 1.05 + ((i * 37) % 11) / 11 * 0.55;
    const g = new THREE.CylinderGeometry(0.012, 0.022, h, 5);
    g.translate(0, h / 2, 0);
    // leaning out a little from the middle of the clump
    g.rotateZ(-x * 0.9);
    g.rotateX(z * 0.9);
    g.translate(x, 0, z);
    out.push(colorize(prep(g), i % 3 ? '#7f9a45' : '#94a856', 0.06));
    // a brown seed head on every third one
    if (i % 3 === 0) {
      const head = new THREE.CylinderGeometry(0.035, 0.035, 0.2, 6);
      head.translate(0, h - 0.16, 0);
      head.rotateZ(-x * 0.9);
      head.rotateX(z * 0.9);
      head.translate(x, 0, z);
      out.push(colorize(prep(head), '#7b5032', 0.05));
    }
  }
  // a few long blades
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.5;
    const h = 0.95 + (i % 2) * 0.25;
    const g = new THREE.ConeGeometry(0.035, h, 3);
    g.scale(1, 1, 0.3);
    g.translate(0, h / 2, 0);
    g.rotateZ(-Math.cos(a) * 0.35);
    g.rotateX(Math.sin(a) * 0.35);
    g.translate(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12);
    out.push(colorize(prep(g), '#6f8f3d', 0.06));
  }
  return out;
}

/** Lily pads floating on the water (y 0 is the surface), one with a flower. */
function lilyPads(): Part[] {
  const out: Part[] = [];
  const pads: [number, number, number, number][] = [[0, 0, 0.34, 0.4], [0.42, 0.18, 0.24, 2.2], [-0.2, 0.4, 0.2, 4.1], [-0.36, -0.22, 0.17, 1.2]];
  for (const [x, z, r, turn] of pads) {
    // a disc with a notch cut in it
    const g = new THREE.CylinderGeometry(r, r, 0.03, 16, 1, false, turn + 0.25, Math.PI * 2 - 0.5);
    g.translate(x, 0.005, z);
    out.push(colorize(prep(g), r > 0.3 ? '#4f9a3a' : '#5aa843', 0.05));
  }
  // the flower: white petals round a yellow heart
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const g = new THREE.ConeGeometry(0.045, 0.16, 4);
    // pointing outwards and up
    g.rotateZ(-(Math.PI / 2 - 0.55));
    g.rotateY(-a);
    g.translate(0.05 + Math.cos(a) * 0.07, 0.07, 0.02 + Math.sin(a) * 0.07);
    out.push(colorize(prep(g), '#fbe9f0', 0.04));
  }
  out.push(blob(0.035, '#f7c948', 0.05, 0.08, 0.02, 0.7, 0));
  return out;
}

// plants: flowers, crops, mushrooms
const FLOWER: Record<string, [string, string]> = {
  kingcup: ['#ffca28', '#ff8f00'], windflower: ['#f7f5ef', '#ffd23f'], hepatica: ['#7e57c2', '#fff59d'], poppy: ['#e53935', '#212121'], black_lotus: ['#37474f', '#9575cd'],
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

// ---- regional things: frost crystals, sulfur vents, obsidian, poison mushrooms, oysters
/** A six-sided crystal of radius r and height h with a pointed tip, leaning (tx, tz) from upright, standing at (x, z). */
function crystal(r: number, h: number, color: THREE.ColorRepresentation, x: number, z: number, tx = 0, tz = 0): Part {
  const body = new THREE.CylinderGeometry(r, r * 0.85, h, 6);
  body.translate(0, h / 2, 0);
  const tip = new THREE.ConeGeometry(r, r * 1.6, 6);
  tip.translate(0, h + r * 0.8, 0);
  const g = mergeGeometries([body.toNonIndexed(), tip.toNonIndexed()], false)!;
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tx, 0, tz)));
  g.translate(x, 0, z);
  return colorize(prep(g), color, 0.03);
}
BUILDERS.node_frost_crystal = () => [
  blob(0.42, '#c9d3d8', 0, 0.12, 0, 0.5, 0),
  blob(0.36, '#f4f8fb', 0.05, 0.2, 0.02, 0.32, 0),
  crystal(0.13, 0.75, '#bfe6ff', 0, 0, 0.05, -0.08),
  crystal(0.1, 0.5, '#9fd4f5', 0.2, 0.08, 0.15, -0.45),
  crystal(0.09, 0.42, '#d8f1ff', -0.18, 0.1, 0.35, 0.4),
  crystal(0.08, 0.35, '#a9dbf7', 0.02, -0.2, -0.5, 0.1),
  crystal(0.06, 0.25, '#e6f6ff', -0.12, -0.12, -0.3, 0.5),
];
BUILDERS.node_sulfur = () => [
  blob(0.55, '#6e655d', 0, 0.2, 0, 0.55, 0),
  blob(0.36, '#5e564f', 0.32, 0.18, -0.2, 0.6, 0),
  cyl(0.2, 0.3, 0.42, '#5a524b', 0, 0.12, 0, 7),
  cyl(0.15, 0.15, 0.03, '#2f2a27', 0, 0.53, 0, 7),
  ...[0, 1, 2, 3, 4, 5].map((k) => lump(0.15 + (k % 3) * 0.04, 0.05, 0.11, k % 2 ? '#e3cf3f' : '#f0de5a', Math.cos(k * 1.1) * 0.36, 0.3 + (k % 3) * 0.05, Math.sin(k * 1.1) * 0.36, 0, k)),
  lump(0.2, 0.06, 0.2, '#ead24a', 0, 0.5, 0, 0),
];
BUILDERS.node_obsidian = () => [
  blob(0.55, '#2b2833', 0, 0.5, 0, 0.95, 0),
  blob(0.38, '#3a3346', 0.42, 0.32, 0.18, 0.9, 0),
  blob(0.3, '#231f2a', -0.36, 0.26, -0.14, 0.9, 0),
  lump(0.1, 0.24, 0.04, '#6e5d8a', 0.12, 0.72, 0.36, 0, 0.3),
  lump(0.08, 0.18, 0.03, '#5a4b73', -0.25, 0.56, 0.27, 0, -0.4),
];
BUILDERS.plant_poison_mushroom = () => [
  ...[[0, 0, 0.2], [0.13, 0.07, 0.14], [-0.11, 0.09, 0.12]].map(([x, z, h]) => cyl(0.025, 0.035, h, '#efe6d6', x, 0, z, 6)),
  ...[[0, 0, 0.2, 0.11], [0.13, 0.07, 0.14, 0.08], [-0.11, 0.09, 0.12, 0.07]].map(([x, z, h, r]) => blob(r, '#7b3fa0', x, h, z, 0.55, 1)),
  ...[[0.04, 0.03, 0.25], [-0.05, -0.02, 0.25], [0.0, -0.06, 0.24], [0.15, 0.09, 0.18], [-0.1, 0.11, 0.16], [0.11, 0.04, 0.17]].map(([x, z, y]) => blob(0.016, '#fdfaf2', x, y, z, 0.6, 0)),
  cone(0.12, 0.06, '#4c6b35', 0.02, 0, -0.05, 6),
];
// ---- a shore crab (facing +z): a flat shell, eyes on stalks, two claws and four legs a side
BUILDERS.crab = () => [
  lump(0.42, 0.18, 0.32, '#d9542b', 0, 0.26, 0, 1),
  lump(0.36, 0.08, 0.27, '#e9784a', 0, 0.36, -0.02, 1),
  ...[-1, 1].flatMap((k) => [pole([k * 0.1, 0.36, 0.2], [k * 0.13, 0.5, 0.25], 0.025, '#c9472a'), blob(0.045, '#1d1a18', k * 0.13, 0.52, 0.26, 1, 0)]),
  ...[-1, 1].flatMap((k) => [
    pole([k * 0.3, 0.26, 0.16], [k * 0.42, 0.3, 0.36], 0.05, '#d9542b'),
    lump(0.13, 0.09, 0.16, '#e0603a', k * 0.44, 0.32, 0.47, 1),
    lump(0.05, 0.04, 0.12, '#f08a5a', k * 0.37, 0.34, 0.6, 0, k * 0.3),
  ]),
  ...[-1, 1].flatMap((k) => [0, 1, 2, 3].flatMap((j) => {
    const z = 0.1 - j * 0.11;
    const knee: [number, number, number] = [k * 0.56, 0.32, z - 0.02];
    return [pole([k * 0.34, 0.24, z], knee, 0.03, '#c9472a'), pole(knee, [k * 0.68, 0.0, z - 0.06], 0.025, '#c9472a')];
  })),
];
// ---- furniture made from them (their glowing parts are added where they are placed)
BUILDERS.frost_lamp = () => [
  box(0.38, 0.08, 0.38, '#46515b'),
  box(0.28, 0.06, 0.28, '#5d6a75', 0, 0.08),
  cyl(0.035, 0.045, 0.95, '#56626d', 0, 0.12, 0, 6),
  cyl(0.17, 0.17, 0.04, '#46515b', 0, 1.04, 0, 6),
  ...[0, 1, 2, 3].map((k) => box(0.03, 0.36, 0.03, '#5d6a75', Math.cos(k * Math.PI / 2 + Math.PI / 4) * 0.15, 1.06, Math.sin(k * Math.PI / 2 + Math.PI / 4) * 0.15)),
  cone(0.2, 0.16, '#46515b', 0, 1.42, 0, 6),
  blob(0.03, '#9fd4f5', 0, 1.6, 0, 1, 0),
];
BUILDERS.mushroom_lamp = () => [
  cyl(0.2, 0.22, 0.07, '#6d4c41', 0, 0, 0, 10),
  cyl(0.16, 0.18, 0.04, '#4e6b3a', 0, 0.07, 0, 10),
  ...[[0, 0, 0.42], [0.1, 0.06, 0.3], [-0.09, 0.07, 0.26]].map(([x, z, h]) => cyl(0.022, 0.03, h - 0.08, '#efe6d6', x, 0.1, z, 6)),
];
/** Where the mushroom lamp's three glowing caps sit: x, z, height, radius. */
export const MUSHROOM_CAPS: [number, number, number, number][] = [[0, 0, 0.42, 0.12], [0.1, 0.06, 0.3, 0.09], [-0.09, 0.07, 0.26, 0.08]];
BUILDERS.old_table = () => [
  box(0.96, 0.12, 0.96, '#7a5236', 0, 0.68),
  box(0.98, 0.03, 0.98, '#5e3f28', 0, 0.66),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => box(0.14, 0.68, 0.14, '#5e3f28', sx * 0.36, 0, sz * 0.36)),
  box(0.72, 0.08, 0.08, '#6b4730', 0, 0.2, 0.36),
  box(0.72, 0.08, 0.08, '#6b4730', 0, 0.2, -0.36),
  ...[0, 1, 2].map((k) => box(0.92, 0.005, 0.02, '#5a3a24', 0, 0.8, -0.28 + k * 0.28)),
];
BUILDERS.obsidian_brazier = () => [
  ...[0, 1, 2].map((k) => pole([Math.cos(k * 2.09) * 0.38, 0, Math.sin(k * 2.09) * 0.38], [Math.cos(k * 2.09) * 0.2, 0.56, Math.sin(k * 2.09) * 0.2], 0.04, '#2b2833')),
  cyl(0.46, 0.24, 0.3, '#2b2833', 0, 0.52, 0, 9),
  cyl(0.48, 0.48, 0.05, '#3a3346', 0, 0.8, 0, 9),
  cyl(0.4, 0.4, 0.02, '#1c1a20', 0, 0.78, 0, 9),
  ...[0, 1, 2, 3, 4, 5].map((k) => lump(0.06, 0.12, 0.04, k % 2 ? '#4a3f5c' : '#6e5d8a', Math.cos(k * 1.05) * 0.47, 0.82, Math.sin(k * 1.05) * 0.47, 0, -k * 1.05)),
];
BUILDERS.pearl_oyster = () => [
  blob(0.22, '#8b8f86', 0, 0.06, 0, 0.35, 0),
  ...[[0, 0, 0], [0.2, 0.1, 1.2], [-0.17, 0.13, 2.5]].flatMap(([x, z, turn]) => [
    lump(0.15, 0.05, 0.11, '#7d8b96', x, 0.11, z, 1, turn),
    lump(0.14, 0.04, 0.1, '#a3adb4', x + Math.cos(turn) * 0.01, 0.16, z - Math.sin(turn) * 0.01, 1, turn + 0.15),
  ]),
  lump(0.11, 0.02, 0.08, '#e9e3d8', 0.01, 0.14, 0.0, 1, 0.4),
];

// ---- the old tree of the autumn woods: a gnarled giant with a deep red crown
type V3 = [number, number, number];
/** A round limb from a (radius r0) to b (radius r1). */
function limb(a: V3, b: V3, r0: number, r1: number, color: THREE.ColorRepresentation, seg = 7): Part {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r1, r0, dir.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return colorize(prep(g), color, 0.06);
}
const BARK = '#5e4633';
/** The trunk: thick, knobbly and a little twisted, flaring out at the foot and leaning as it rises. */
function oldTrunk(): Part {
  const h = 2.45;
  const g = new THREE.CylinderGeometry(0.38, 0.5, h, 12, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let z = p.getZ(i);
    const y = p.getY(i) + h / 2;
    const t = y / h;
    const ang = Math.atan2(z, x);
    const k = (1 + 0.14 * Math.sin(ang * 3 + t * 5) + 0.07 * Math.sin(ang * 5 - t * 9)) * (1 + Math.max(0, 0.25 - t) * 2.2);
    const tw = t * 0.8;
    [x, z] = [(x * Math.cos(tw) - z * Math.sin(tw)) * k, (x * Math.sin(tw) + z * Math.cos(tw)) * k];
    p.setXYZ(i, x + t * t * 0.16, y, z - t * t * 0.08);
  }
  return colorize(prep(g), BARK, 0.08);
}
function oldTree(): Part[] {
  const top: V3 = [0.16, 2.3, -0.08];
  // roots spreading over the ground
  const roots = [0.2, 1.25, 2.3, 3.3, 4.35, 5.4].map((a, k) => {
    const r = 1.0 + wob(k, 1) * 0.35;
    return limb([Math.cos(a) * 0.32, 0.55, Math.sin(a) * 0.32], [Math.cos(a) * r, -0.04, Math.sin(a) * r], 0.24, 0.06, BARK, 8);
  });
  // thick boughs out under the crown
  const boughs = [0.4, 1.45, 2.5, 3.55, 4.6, 5.65].map((a, k) => {
    const r = 1.45 + wob(k, 2) * 0.3;
    return limb(top, [Math.cos(a) * r + 0.16, 3.05 + wob(k, 3) * 0.3, Math.sin(a) * r - 0.08], 0.27, 0.11, '#5a4331', 8);
  });
  boughs.push(limb(top, [0.25, 3.9, 0.0], 0.3, 0.14, '#5a4331', 8));
  // a bare, dead bough sticking out of the side, as old trees have
  const dead = [limb([0.0, 1.75, 0.3], [-1.15, 2.5, 1.05], 0.11, 0.04, '#7a6a5c', 6), limb([-0.72, 2.2, 0.68], [-0.9, 2.8, 0.5], 0.045, 0.02, '#7a6a5c', 5)];
  // the crown: a broad dome of deep red and rust leaves, lit brighter on top
  const reds = ['#a8402c', '#932f25', '#a03a2a', '#8a2a22', '#ab432d', '#9a3527', '#b04a30'];
  const crown: Part[] = [lump(1.75, 0.95, 1.65, '#a23c2b', 0.2, 3.75, -0.05, 2)];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3;
    const r = 1.6 + wob(k, 4) * 0.25;
    crown.push(lump(1.0 + wob(k, 5) * 0.15, 0.68, 0.95, reds[k], Math.cos(a) * r + 0.2, 3.3 + wob(k, 6) * 0.25, Math.sin(a) * r - 0.05, 2, a));
  }
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.9;
    const r = 2.25 + wob(k, 7) * 0.2;
    crown.push(lump(0.6, 0.42, 0.58, k % 2 ? '#7f261f' : '#86291f', Math.cos(a) * r + 0.2, 2.85 + wob(k, 8) * 0.2, Math.sin(a) * r - 0.05, 1, a));
  }
  const lit = ['#c45634', '#cc643a', '#d8803f', '#d17440', '#c95d36'];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.2;
    const r = k === 0 ? 0 : 0.95;
    crown.push(lump(0.75, 0.42, 0.7, lit[k], Math.cos(a) * r + 0.25, 4.45 - r * 0.25, Math.sin(a) * r - 0.05, 1, a));
  }
  return [
    oldTrunk(),
    ...roots,
    ...boughs,
    ...dead,
    ...crown,
    // a dark knot hole in a pale rim, low on the trunk
    lump(0.17, 0.24, 0.08, '#7d5d43', 0.12, 1.05, 0.5, 1),
    lump(0.11, 0.17, 0.07, '#24180f', 0.12, 1.05, 0.55, 1),
    // moss on the roots and up one side
    lump(0.26, 0.07, 0.18, '#6f8a3a', Math.cos(1.25) * 0.62, 0.3, Math.sin(1.25) * 0.62, 1, 1.25),
    lump(0.24, 0.06, 0.16, '#7b9441', Math.cos(4.35) * 0.6, 0.28, Math.sin(4.35) * 0.6, 1, 4.35),
    lump(0.14, 0.36, 0.12, '#6f8a3a', -0.46, 0.85, -0.16, 1),
    // shelf fungi
    lump(0.15, 0.035, 0.1, '#e3c79a', 0.52, 0.62, -0.08, 1, 0.2),
    lump(0.12, 0.03, 0.08, '#e8d0a8', 0.54, 0.8, 0.08, 1, -0.3),
  ];
}
BUILDERS.oldtree = () => oldTree();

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
 * (used where .glb files can't be hosted; a .json file has them as {data}, or
 * those of several models by their keys, so that worn things come a few at a time). asMade: its size and its origin are its
 * own (a gun's grip lies at the origin); others get their height and stand on y = 0.
 * later: not loaded with the rest but when it is first asked for (wardrobe things). */
interface Entry {
  file?: string;
  data?: string;
  height?: number;
  yaw?: number;
  asMade?: boolean;
  later?: boolean;
  /** (worn things) the colours its picture is made of, and how high a hat reaches over the head bone */
  tones?: string[];
  top?: number;
}
let manifest: Record<string, Entry> = {};

let manifestLoad: Promise<void> | null = null;
function fetchManifest(base: string): Promise<void> {
  manifestLoad ??= (async () => {
    try {
      const res = await fetch(base + 'manifest.json');
      if (res.ok) {
        manifest = await res.json();
        return;
      }
    } catch {
      // asked again by whoever comes next
    }
    manifestLoad = null;
  })();
  return manifestLoad;
}

const sheaves = new Map<string, Promise<Record<string, string>>>();
async function fromJson(url: string, key: string): Promise<string> {
  let all = sheaves.get(url);
  if (!all) sheaves.set(url, (all = fetch(url).then((r) => r.json())));
  try {
    const got = await all;
    if (got.data) sheaves.delete(url); // (one by itself is asked for once)
    return got.data ?? got[key];
  } catch (err) {
    sheaves.delete(url);
    throw err;
  }
}

/** Each model loads once, whoever asks first (the customize screen can ask for a store skin before the game loads them all). */
const loading = new Map<string, Promise<void>>();
function loadEntry(key: string, base: string): Promise<void> {
  let p = loading.get(key);
  if (!p) {
    const m = manifest[key];
    p = (async () => {
      if (!m) return;
      try {
        let src: string | ArrayBuffer = base + m.file;
        if (m.data) src = base64ToBuffer(m.data);
        else if (m.file?.endsWith('.json')) src = base64ToBuffer(await fromJson(base + m.file, key));
        await loadGlb(key, src, m);
      } catch (err) {
        console.warn('model', key, err);
        loading.delete(key);
      }
    })();
    loading.set(key, p);
  }
  return p;
}

export async function loadModelManifest(base = 'assets/models/', onProgress?: (done: number, total: number) => void): Promise<void> {
  await fetchManifest(base);
  const keys = Object.keys(manifest).filter((k) => !manifest[k].later);
  let done = 0;
  onProgress?.(0, keys.length);
  await Promise.all(
    keys.map(async (key) => {
      await loadEntry(key, base);
      onProgress?.(++done, keys.length);
    }),
  );
  deriveModels();
}

/** Just one model (a store skin for the customize screen); true once it is there. */
export async function loadOneModel(key: string, base = 'assets/models/'): Promise<boolean> {
  await fetchManifest(base);
  await loadEntry(key, base);
  return hasAsset(key);
}

/** A fruit tree being picked bit by bit: models with fewer and fewer fruit
 * on it, each stage with the share of fruit already picked. All stages share
 * one texture, the original beside a copy with the fruit painted out in leaf
 * green; the triangles of a picked fruit look up the painted copy. */
const FRUIT_STAGES: Record<string, [string, number][]> = {
  appletree: [['_m3', 0.3], ['_m2', 0.55], ['_m1', 0.8], ['_bare', 1]],
};

function deriveModels() {
  for (const [from, stages] of Object.entries(FRUIT_STAGES)) {
    const src = models.get(from);
    const map = (src?.material as THREE.MeshToonMaterial | undefined)?.map;
    const img = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    if (!src?.fromAsset || !map || !img?.width) continue;
    try {
      buildFruitStages(src, map, img, stages);
    } catch (err) {
      console.warn('model', from, err);
    }
  }
}

function buildFruitStages(src: Model, map: THREE.Texture, img: CanvasImageSource & { width: number; height: number }, stages: [string, number][]) {
  const w = img.width;
  const h = img.height;
  const cv = document.createElement('canvas');
  cv.width = w * 2;
  cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  g.drawImage(img, w, 0);
  const data = g.getImageData(w, 0, w, h);
  const core = paintOutApples(data.data, w, h);
  if (!core) return;
  g.putImageData(data, w, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = map.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  const material = toon({ map: tex, color: 0xffffff }, 0.25, 0, true);

  const geo = src.geometry.index ? src.geometry.toNonIndexed() : src.geometry.clone();
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!uv) return;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const tris = pos.count / 3;
  const isFruit = (u: number, v: number) => core[Math.min(h - 1, Math.max(0, Math.floor(v * h))) * w + Math.min(w - 1, Math.max(0, Math.floor(u * w)))] === 1;
  // triangle centres; which triangles are fruit
  const c = new Float32Array(tris * 3);
  const fruit: number[] = [];
  let edges = 0;
  for (let t = 0; t < tris; t++) {
    const a = t * 3;
    for (let k = 0; k < 3; k++) {
      c[a] += pos.getX(a + k) / 3;
      c[a + 1] += pos.getY(a + k) / 3;
      c[a + 2] += pos.getZ(a + k) / 3;
    }
    let mu = 0;
    let mv = 0;
    let red = false;
    for (let k = 0; k < 3; k++) {
      mu += uv.getX(a + k) / 3;
      mv += uv.getY(a + k) / 3;
      if (isFruit(uv.getX(a + k), uv.getY(a + k))) red = true;
    }
    if (!red && !isFruit(mu, mv)) continue;
    fruit.push(t);
    edges += Math.hypot(pos.getX(a) - pos.getX(a + 1), pos.getY(a) - pos.getY(a + 1), pos.getZ(a) - pos.getZ(a + 1));
  }
  if (!fruit.length) return;
  const e = edges / fruit.length;
  // group the fruit triangles into single fruit: link centres close together
  const link = e * 1.6;
  const parent = fruit.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const cell = (i: number) => [0, 1, 2].map((d) => Math.floor(c[fruit[i] * 3 + d] / link));
  const grid = new Map<string, number[]>();
  fruit.forEach((_, i) => {
    const k = cell(i).join(',');
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  });
  fruit.forEach((t, i) => {
    const [gx, gy, gz] = cell(i);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of grid.get(gx + dx + ',' + (gy + dy) + ',' + (gz + dz)) ?? []) {
        if (j >= i) continue;
        const u = fruit[j];
        if (Math.hypot(c[t * 3] - c[u * 3], c[t * 3 + 1] - c[u * 3 + 1], c[t * 3 + 2] - c[u * 3 + 2]) < link) parent[find(i)] = find(j);
      }
    }
  });
  const groups = new Map<number, number[]>();
  fruit.forEach((t, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(t);
  });
  // each fruit as a ball (centre, reach), taken off in a fixed shuffled order
  const balls = [...groups.values()].map((ts) => {
    let x = 0, y = 0, z = 0;
    for (const t of ts) {
      x += c[t * 3] / ts.length;
      y += c[t * 3 + 1] / ts.length;
      z += c[t * 3 + 2] / ts.length;
    }
    let r = 0;
    for (const t of ts) for (let k = 0; k < 3; k++) r = Math.max(r, Math.hypot(pos.getX(t * 3 + k) - x, pos.getY(t * 3 + k) - y, pos.getZ(t * 3 + k) - z));
    const order = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1;
    return { x, y, z, r2: (r + e * 0.5) ** 2, n: ts.length, order };
  });
  balls.sort((a, b) => a.order - b.order);
  // the middle of the crown: picked fruit are pressed back into it
  const bb = geo.boundingBox!;
  const lo = bb.min.y + (bb.max.y - bb.min.y) * 0.45;
  const cb = new THREE.Box3();
  for (let k = 0; k < pos.count; k++) if (pos.getY(k) > lo) cb.expandByPoint(new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)));
  const C = cb.getCenter(new THREE.Vector3());
  const nrm = geo.attributes.normal;
  for (const [suffix, share] of stages) {
    const picked: typeof balls = [];
    let n = 0;
    for (const b of balls) {
      if (n >= share * fruit.length) break;
      picked.push(b);
      n += b.n;
    }
    const out = new Float32Array(uv.count * 2);
    for (let t = 0; t < tris; t++) {
      const off = share >= 1 || picked.some((b) => (c[t * 3] - b.x) ** 2 + (c[t * 3 + 1] - b.y) ** 2 + (c[t * 3 + 2] - b.z) ** 2 < b.r2) ? 0.5 : 0;
      for (let k = t * 3; k < t * 3 + 3; k++) {
        out[k * 2] = Math.min(1, Math.max(0, uv.getX(k))) / 2 + off;
        out[k * 2 + 1] = uv.getY(k);
      }
    }
    // press each picked fruit flat into the crown, so no apple-shaped bump is
    // left; the move depends only on where a point is, so the surface stays closed
    const P = new Float32Array(pos.count * 3);
    const N = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      P[k * 3] = pos.getX(k); P[k * 3 + 1] = pos.getY(k); P[k * 3 + 2] = pos.getZ(k);
      if (nrm) { N[k * 3] = nrm.getX(k); N[k * 3 + 1] = nrm.getY(k); N[k * 3 + 2] = nrm.getZ(k); }
    }
    for (const b of share >= 1 ? balls : picked) {
      const R = Math.sqrt(b.r2);
      let nx = b.x - C.x, ny = b.y - C.y, nz = b.z - C.z;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const base = nl - (R - e * 0.5) * 0.6;
      for (let k = 0; k < pos.count; k++) {
        const dx = P[k * 3] - b.x, dy = P[k * 3 + 1] - b.y, dz = P[k * 3 + 2] - b.z;
        const d = Math.hypot(dx, dy, dz);
        if (d >= R * 1.15) continue;
        const f = Math.min(1, Math.max(0, (R * 1.15 - d) / (R * 0.45)));
        const wgt = f * f * (3 - 2 * f);
        const above = (P[k * 3] - C.x) * nx + (P[k * 3 + 1] - C.y) * ny + (P[k * 3 + 2] - C.z) * nz - base;
        if (above <= 0) continue;
        P[k * 3] -= nx * above * wgt; P[k * 3 + 1] -= ny * above * wgt; P[k * 3 + 2] -= nz * above * wgt;
        const mx = N[k * 3] * (1 - wgt) + nx * wgt, my = N[k * 3 + 1] * (1 - wgt) + ny * wgt, mz = N[k * 3 + 2] * (1 - wgt) + nz * wgt;
        const ml = Math.hypot(mx, my, mz) || 1;
        N[k * 3] = mx / ml; N[k * 3 + 1] = my / ml; N[k * 3 + 2] = mz / ml;
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(P, 3));
    if (nrm) sg.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    sg.setAttribute('uv', new THREE.BufferAttribute(out, 2));
    sg.boundingBox = geo.boundingBox;
    sg.boundingSphere = geo.boundingSphere;
    const key = src.key + suffix;
    models.set(key, { key, geometry: sg, material, height: src.height, fromAsset: true });
  }
}

/** Paint the red fruit in a tree texture over with the leaf colour, keeping
 * its light and shade; the bark (a browner red) is left alone. */
function paintOutApples(px: Uint8ClampedArray, w: number, h: number): Uint8Array | null {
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
  if (!an || !ln) return null;
  lr /= ln; lg /= ln; lb /= ln; ar /= an;
  const core = mask.map((m) => (m === 1 ? 1 : 0));
  // the soft rim and the stem around each apple: take them too
  for (let pass = 0; pass < 6; pass++) {
    const was = mask.slice();
    for (let i = 0; i < n; i++) {
      if (was[i]) continue;
      const x = i % w;
      if ((x > 0 && was[i - 1]) || (x < w - 1 && was[i + 1]) || (i >= w && was[i - w]) || (i < n - w && was[i + w])) mask[i] = 2;
    }
  }
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    // round the apple: reddish or brown (rim, stem) and dark (outline) go;
    // the leaves keep their own colour
    if (mask[i] === 2 && r <= g && Math.max(r, g, b) > 90) continue;
    const k = mask[i] === 1 ? Math.max(0.55, Math.min(1.15, r / ar)) : Math.max(0.5, Math.min(1.1, (r + g) / (lr + lg)));
    px[i * 4] = Math.min(255, lr * k);
    px[i * 4 + 1] = Math.min(255, lg * k);
    px[i * 4 + 2] = Math.min(255, lb * k);
  }
  return core;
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

async function loadGlb(key: string, src: string | ArrayBuffer, { height, yaw, asMade }: Entry): Promise<void> {
  const gltf = typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
  const geos: THREE.BufferGeometry[] = [];
  const panes: THREE.BufferGeometry[] = [];
  let mat: THREE.Material | null = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = floatGeometry(m.geometry);
    g.applyMatrix4(m.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    if ((m.material as THREE.Material).transparent) {
      panes.push(g);
      return;
    }
    geos.push(g);
    if (!mat) {
      const src = m.material as THREE.MeshStandardMaterial;
      // a model of flat-coloured parts carries its colours in its vertices (tools/vcolor_glb.mjs)
      mat = g.attributes.color
        ? toon({ vertexColors: true }, 0.25, 0, true)
        : toon({ map: src.map ?? null, color: src.map ? 0xffffff : src.color }, 0.25, 0, true);
      // the model's own notes (a house's siding colour)
      mat.userData = { ...src.userData };
      if (src.map) src.map.colorSpace = THREE.SRGBColorSpace;
    }
  });
  if (!geos.length || !mat) return;
  const geometry = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)!;
  const pane = panes.length ? mergeGeometries(panes, false)! : null;
  if (yaw) for (const g of [geometry, pane]) g?.rotateY(yaw);
  geometry.computeBoundingBox();
  if (asMade) {
    geometry.computeBoundingSphere();
    models.set(key, { key, geometry, material: mat, height: geometry.boundingBox!.max.y - geometry.boundingBox!.min.y, fromAsset: true });
    return;
  }
  const bb = geometry.boundingBox!.clone();
  const target = height ?? MODEL_HEIGHT[key] ?? MODEL_HEIGHT[key.split('_')[0]] ?? 1;
  const s = target / Math.max(0.001, bb.max.y - bb.min.y);
  for (const g of [geometry, pane]) {
    if (!g) continue;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    g.scale(s, s, s);
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  // the panes carry their tint and their streaks of light in their corners
  const glass = pane ? { geometry: pane, material: toon({ vertexColors: true, transparent: true, depthWrite: false }, 0.1, 0, true) } : undefined;
  models.set(key, { key, geometry, material: mat, height: target, fromAsset: true, glass });
}

// ---------------------------------------------------------------- recoloured assets
/** Repaints one texel in place (r, g, b in 0..255). */
type Paint = (c: [number, number, number]) => void;

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The berry bush's red berries in another colour; its leaves and twigs stay as they are. */
function berryPaint(hex: string): Paint {
  const t = hexRgb(hex);
  return (c) => {
    if (c[0] < 90) return;
    const k = Math.min(1, (c[0] - Math.max(c[1], c[2]) - 65) / 45);
    if (k <= 0) return;
    // keep the berry's shading (how red it is) and its shine (how much green and blue)
    const shade = Math.min(1.25, c[0] / 205);
    const shine = Math.min(c[1], c[2]) / 255;
    for (let i = 0; i < 3; i++) {
      const v = Math.min(255, t[i] * shade);
      c[i] += (v + (255 - v) * shine * 0.9 - c[i]) * k;
    }
  };
}

/** By brightness, from the stump's orange bark, pale rings and moss to the dead tree's ashy brown wood. */
const DEAD_WOOD: [number, [number, number, number]][] = [
  [50, [64, 46, 40]], [80, [98, 74, 64]], [100, [124, 96, 85]], [125, [142, 113, 101]], [175, [170, 147, 136]], [205, [190, 170, 160]],
];
const deadPaint: Paint = (c) => {
  const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  let k = 0;
  while (k < DEAD_WOOD.length - 2 && l > DEAD_WOOD[k + 1][0]) k++;
  const [l0, a] = DEAD_WOOD[k];
  const [l1, b] = DEAD_WOOD[k + 1];
  const f = Math.min(1, Math.max(0, (l - l0) / (l1 - l0)));
  for (let i = 0; i < 3; i++) c[i] = a[i] + (b[i] - a[i]) * f;
};

/**
 * Assets drawn again in other colours, from a repainted copy of their texture:
 * berry bushes whose berries aren't red, and the stump a dead tree leaves.
 * `stand` is drawn instead when the asset isn't there.
 */
const RECOLOURED: Record<string, { from: string; paint: Paint; stand: string }> = {
  bush_berry_blueberry: { from: 'bush_berry', paint: berryPaint('#3d5fc4'), stand: 'bush_blueberry' },
  bush_berry_blackberry: { from: 'bush_berry', paint: berryPaint('#2e2340'), stand: 'bush_blackberry' },
  bush_berry_cloudberry: { from: 'bush_berry', paint: berryPaint('#f2a22e'), stand: 'bush_cloudberry' },
  stump_dead: { from: 'stump', paint: deadPaint, stand: 'deadstump' },
};

function recoloured(key: string): Model | null {
  const r = RECOLOURED[key];
  const base = r && models.get(r.from);
  const src = (base?.material as THREE.MeshToonMaterial | undefined)?.map;
  const img = src?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!base || !src || !img?.width) return null;
  // half size at most: plenty for a bush or a stump, and quick to repaint
  const cv = document.createElement('canvas');
  cv.width = Math.min(img.width, 512);
  cv.height = Math.min(img.height, 512);
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, cv.width, cv.height);
  const data = g.getImageData(0, 0, cv.width, cv.height);
  const d = data.data;
  const c: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    c[0] = d[i];
    c[1] = d[i + 1];
    c[2] = d[i + 2];
    r.paint(c);
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
  }
  g.putImageData(data, 0, 0);
  const tex = src.clone();
  tex.source = new THREE.Source(cv);
  tex.needsUpdate = true;
  const material = toon({ map: tex, color: 0xffffff }, 0.25, 0, true);
  return { key, geometry: base.geometry, material, height: base.height, fromAsset: true };
}

/** Get a model by key, building a procedural one when there is no asset. */
export function getModel(key: string): Model | null {
  const m = models.get(key);
  if (m) return m;
  if (RECOLOURED[key]) {
    const v = recoloured(key);
    if (v) {
      models.set(key, v);
      return v;
    }
    return getModel(RECOLOURED[key].stand);
  }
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

/** What is worn and is a model of its own (by its name in the store: hat_octopus, outfit_santa): whether its file has come, and fetching it. */
export const wearReady = (id: string): boolean => hasAsset(`wear_${id}`);
export const loadWear = (id: string): Promise<boolean> => loadOneModel(`wear_${id}`);
/** What is known of it before its file has come. */
export const wearNote = (id: string): { tones?: string[]; top?: number } => manifest[`wear_${id}`] ?? {};

export function assetKeys(): string[] {
  return Object.keys(manifest);
}

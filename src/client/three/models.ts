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
  appletree_m3: () => BUILDERS.appletree().slice(0, 6),
  appletree_m2: () => BUILDERS.appletree().slice(0, 5),
  appletree_m1: () => BUILDERS.appletree().slice(0, 3),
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
  // by the lake
  flatrock: () => [flatStone()],
  reed: () => reeds(),
  lily: () => lilyPads(),
};

/** A low stone at the water's edge with a flat top (0.42 up) to stand on. */
function flatStone(): Part {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let z = p.getZ(i);
    const a = Math.atan2(z, x);
    // a lumpy outline, wider than deep
    const k = 1 + 0.1 * Math.sin(a * 3 + 1.3) + 0.06 * Math.sin(a * 5 + 0.4);
    x *= 0.68 * k;
    z *= 0.58 * k;
    // sunk into the ground, its top worn flat and only just domed
    const top = 0.42 - 0.08 * (x * x + z * z);
    p.setXYZ(i, x, Math.min(top, 0.08 + p.getY(i) * 0.44), z);
  }
  const s = colorize(prep(g), '#a7a299', 0.07);
  // the flat top a shade lighter (worn smooth), the sides darker near the ground
  const pos = s.attributes.position;
  const col = s.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) + 0.1) / 0.5));
    const f = 0.78 + 0.3 * t;
    col.setXYZ(i, Math.min(1, col.getX(i) * f), Math.min(1, col.getY(i) * f), Math.min(1, col.getZ(i) * f));
  }
  return s;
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
        else if (m.file?.endsWith('.json')) src = base64ToBuffer(((await (await fetch(base + m.file)).json()) as { data: string }).data);
        await loadGlb(key, src, m.height, m.yaw);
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
  const keys = Object.keys(manifest);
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

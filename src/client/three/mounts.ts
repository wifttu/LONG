// Riding animals as they are drawn: the animal itself, the leather saddle on its back (laid there by
// tools/fit_saddles.mjs, which also says how tall each is ridden and where its rider sits), and its
// rider moving with it.

import * as THREE from 'three';
import seats from './mounts.json';
import { layOnSkin, makeRig, type Rig, type RigKind } from './rig';
import { toon } from './toon';

/** The animals drawn with another's model, in other colours (their own model otherwise); hares hop; goats bow their horns out of the rider's face. */
const LOOKS: Record<string, { model?: string; kind?: RigKind; paint?: string; bow?: number }> = {
  hare: { kind: 'hop' },
  goat: { bow: 0.3 },
  deer: { model: 'reindeer', paint: 'deer' },
  polar_bear: { model: 'bear', paint: 'polar' },
};
interface Seat {
  /** how tall the animal stands, ridden (tiles) */
  tall: number;
  /** the seat: how high, and how far ahead of the animal's middle (tiles) */
  seat: number[];
  /** half the width of its back there (tiles) */
  half: number;
}
/** The hips' height over the seat, and that of a seated rider's hips over the soles (tiles; see the rider's pose in rig.ts). */
const HIPS = 0.09;
const SEATED = 0.15;

export interface Mount {
  /** the animal (a creature id) */
  id: string;
  rig: Rig;
  /** stands where its rider would, facing +z: the seat lies over its origin */
  root: THREE.Group;
  /** how much higher than on foot the rider's body is, the animal standing still (tiles) */
  rise: number;
  half: number;
  /** the seat from the bone of the animal's back, at rest (its own height as the unit) */
  seat: THREE.Vector3;
  /** its head held this much lower than when it roams free (radians) */
  bow: number;
  /** the ink lines of the animal and its saddle (left out far away) */
  inks: THREE.Object3D[];
  /** ahead of the rider (tiles): its nose, its fore feet, its hind feet (behind: negative); and its rump, behind */
  nose: number;
  fore: number;
  hind: number;
  rump: number;
}

// ---------------------------------------------------------------- the saddle
let shapes: { uv: Uint16Array; idx: Uint16Array; on: Record<string, string> } | null = null;
let leather: THREE.MeshToonMaterial | null = null;
const fitted = new Map<string, THREE.BufferGeometry>();

function bytes(b64: string): ArrayBuffer {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

/** The saddle's shapes and its picture (small: read along with the models). Without them the animals are ridden bareback. */
export async function loadSaddles(base = 'assets/models/'): Promise<void> {
  if (shapes) return;
  try {
    const [file, picture] = await Promise.all([
      fetch(base + 'saddles.json').then((r) => r.json() as Promise<{ uv: string; idx: string; on: Record<string, string> }>),
      new THREE.TextureLoader().loadAsync(base + 'saddle.webp'),
    ]);
    picture.flipY = false;
    picture.colorSpace = THREE.SRGBColorSpace;
    leather = toon({ map: picture }, 0.45);
    shapes = { uv: new Uint16Array(bytes(file.uv)), idx: new Uint16Array(bytes(file.idx)), on: file.on };
  } catch (err) {
    console.warn('saddles', err);
  }
}

/** The saddle as it lies on a model's back (that model's height as the unit). */
function saddleFor(model: string): THREE.BufferGeometry | null {
  const hit = fitted.get(model);
  if (hit) return hit;
  if (!shapes?.on[model]) return null;
  const at = new Int16Array(bytes(shapes.on[model]));
  const n = shapes.idx.length;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  shapes.idx.forEach((v, i) => {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = at[v * 3 + k] / 16384;
    for (let k = 0; k < 2; k++) uv[i * 2 + k] = shapes!.uv[v * 2 + k] / 65535;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  fitted.set(model, geo);
  return geo;
}

// ---------------------------------------------------------------- animal and rider
/** A saddled animal to ride, or null when its model isn't there. */
export function makeMount(id: string): Mount | null {
  const look = LOOKS[id] ?? {};
  const model = look.model ?? id;
  const at = (seats as Record<string, Seat>)[model];
  const rig = at && makeRig(model, at.tall, 0, true, look.kind ?? 'quad', look.paint);
  if (!rig) return null;
  const saddle = saddleFor(model);
  if (saddle && leather) layOnSkin(rig, saddle, leather);
  const [y, z] = at.seat;
  rig.root.position.z = -z;
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.add(rig.root);
  root.updateMatrixWorld(true);
  const joint = (i: number) => rig.b[i].getWorldPosition(new THREE.Vector3()).z;
  const geo = rig.body.geometry;
  geo.boundingBox ?? geo.computeBoundingBox();
  return {
    id, rig, root, rise: y + HIPS - SEATED, half: at.half, bow: look.bow ?? 0,
    seat: new THREE.Vector3(0, y / at.tall - rig.restY, z / at.tall - (rig.restZ ?? 0)),
    inks: rig.root.children.filter((c, i) => i % 2 === 1),
    nose: geo.boundingBox!.max.z * at.tall - z, fore: joint(4), hind: joint(6), rump: 0.04 - joint(3),
  };
}

const _seat = new THREE.Vector3();
/**
 * Where a rider's body goes on an animal as it moves just now, standing nose up by `tilt` (radians) on a slope:
 * how high over its place on the ground, how far ahead of it, and how far it tips forward (radians).
 */
export function seatNow(m: Mount, tilt = 0): { up: number; ahead: number; pitch: number } {
  const back = m.rig.b[1];
  _seat.copy(m.seat).applyQuaternion(back.quaternion).add(back.position).multiplyScalar(m.rig.height);
  const y = _seat.y;
  const z = _seat.z + m.rig.root.position.z;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return { up: y * c + z * s + HIPS - SEATED, ahead: z * c - y * s, pitch: back.rotation.x * 0.7 - tilt * 0.4 };
}

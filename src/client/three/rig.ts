// Automatic rig + procedural animation for the two-heads-tall Higgsfield
// characters, and the toon materials that give the anime-game look.

import * as THREE from 'three';
import { getModel } from './models';

import { outlineMat, toon } from './toon';
export { outlineMat, toon } from './toon';

// ---------------------------------------------------------------- rig
export interface Rig {
  root: THREE.Group;
  body: THREE.SkinnedMesh;
  mats: THREE.Material[];
  hips: THREE.Bone;
  spine: THREE.Bone;
  head: THREE.Bone;
  legL: THREE.Bone;
  legR: THREE.Bone;
  armL: THREE.Bone;
  armR: THREE.Bone;
  hipsY: number;
  height: number;
  phase: number;
  lean: number;
  swing: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const damp = (cur: number, to: number, k: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-k * dt));

const skinned = new Map<string, THREE.BufferGeometry>();

/** Skinned geometry of a model, normalised to unit height (cached). */
function skinnedGeometry(key: string): THREE.BufferGeometry | null {
  const hit = skinned.get(key);
  if (hit) return hit;
  const model = getModel(key);
  if (!model || !model.fromAsset) return null;
  const geo = model.geometry.clone();
  const s = 1 / model.height;
  geo.scale(s, s, s);
  const pos = geo.attributes.position;
  const n = pos.count;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  // bones: 0 root, 1 hips, 2 spine, 3 head, 4 legL, 5 legR, 6 armL, 7 armR
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const w = new Float32Array(8);
    const leg = smooth(0.235, 0.175, y);
    const side = smooth(-0.035, 0.035, x);
    w[4] = leg * side;
    w[5] = leg * (1 - side);
    const armBand = smooth(0.19, 0.24, y) * smooth(0.46, 0.41, y);
    const arm = armBand * smooth(0.17, 0.235, Math.abs(x)) * (1 - leg);
    w[x > 0 ? 6 : 7] = arm;
    const rest = Math.max(0, 1 - leg - arm);
    const head = smooth(0.42, 0.5, y);
    w[3] = rest * head;
    const lower = smooth(0.3, 0.22, y);
    w[1] = rest * (1 - head) * lower;
    w[2] = rest * (1 - head) * (1 - lower);
    const order = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4);
    let sum = 0;
    for (const k of order) sum += w[k];
    order.forEach((k, j) => {
      skinIndex[i * 4 + j] = k;
      skinWeight[i * 4 + j] = sum > 0 ? w[k] / sum : j === 0 ? 1 : 0;
    });
    if (sum === 0) skinIndex[i * 4] = 2;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.computeBoundingSphere();
  skinned.set(key, geo);
  return geo;
}

const matCache = new Map<string, THREE.Material>();

/** A rigged, outlined, toon-shaded character, or null if the model has no GLB. */
export function makeRig(key: string, height: number, hue = 0, outline = true): Rig | null {
  const geo = skinnedGeometry(key);
  if (!geo) return null;
  const H = 1; // geometry is unit height; the root is scaled
  const J = {
    hips: new THREE.Vector3(0, 0.2 * H, 0),
    spine: new THREE.Vector3(0, 0.3 * H, 0),
    head: new THREE.Vector3(0, 0.46 * H, 0),
    legL: new THREE.Vector3(0.1 * H, 0.2 * H, 0),
    legR: new THREE.Vector3(-0.1 * H, 0.2 * H, 0),
    armL: new THREE.Vector3(0.19 * H, 0.4 * H, 0),
    armR: new THREE.Vector3(-0.19 * H, 0.4 * H, 0),
  };
  const bone = (p: THREE.Vector3, parent?: THREE.Bone, parentPos?: THREE.Vector3) => {
    const b = new THREE.Bone();
    b.position.copy(parentPos ? p.clone().sub(parentPos) : p);
    parent?.add(b);
    return b;
  };
  const root = bone(new THREE.Vector3());
  const hips = bone(J.hips, root, new THREE.Vector3());
  const spine = bone(J.spine, hips, J.hips);
  const head = bone(J.head, spine, J.spine);
  const legL = bone(J.legL, hips, J.hips);
  const legR = bone(J.legR, hips, J.hips);
  const armL = bone(J.armL, spine, J.spine);
  const armR = bone(J.armR, spine, J.spine);
  const skeleton = new THREE.Skeleton([root, hips, spine, head, legL, legR, armL, armR]);
  const mkey = key + ':' + hue;
  let mat = matCache.get(mkey) as THREE.MeshToonMaterial | undefined;
  if (!mat) {
    const src = getModel(key)!.material as THREE.MeshLambertMaterial;
    mat = toon({ map: src.map ?? null }, 0.45, hue);
    matCache.set(mkey, mat);
  }
  const bodyMat = mat.clone();
  bodyMat.onBeforeCompile = mat.onBeforeCompile;
  bodyMat.customProgramCacheKey = mat.customProgramCacheKey;
  const body = new THREE.SkinnedMesh(geo, bodyMat);
  body.add(root);
  body.bind(skeleton);
  body.castShadow = true;
  body.frustumCulled = false;
  const group = new THREE.Group();
  group.add(body);
  if (outline) {
    let om = matCache.get('outline') as THREE.MeshBasicMaterial | undefined;
    if (!om) {
      om = outlineMat(0.0085);
      matCache.set('outline', om);
    }
    const ol = new THREE.SkinnedMesh(geo, om);
    ol.bind(skeleton, body.bindMatrix);
    ol.frustumCulled = false;
    group.add(ol);
  }
  group.scale.setScalar(height);
  return { root: group, body, mats: [bodyMat], hips, spine, head, legL, legR, armL, armR, hipsY: hips.position.y, height, phase: Math.random() * 6, lean: 0, swing: 0 };
}

export interface AnimInput {
  /** ground speed in units per second */
  speed: number;
  walk: number;
  run: number;
  sprint: number;
  air?: boolean;
  attack?: boolean;
  swim?: boolean;
  sit?: boolean;
  dead?: boolean;
  t: number;
}

/** Procedural idle / walk / run / sprint / jump / attack / swim / sit pose. */
export function animateRig(r: Rig, a: AnimInput, dt: number) {
  const sp = a.speed;
  const runK = smooth(a.walk, a.run, sp);
  const sprintK = smooth(a.run, a.sprint, sp);
  const moveK = smooth(0.15, a.walk * 0.5, sp) * (a.sit || a.dead ? 0 : 1);
  r.phase += dt * ((sp / r.height) * 1.6 + (sp > 0.2 ? 2 : 0));
  const ph = r.phase;
  const air = a.air ? 1 : 0;
  const sit = a.sit ? 1 : 0;
  const legAmp = (0.5 + 0.45 * runK + 0.15 * sprintK) * moveK * (1 - air);
  const armAmp = (0.45 + 0.6 * runK) * moveK * (1 - air);
  const idle = (1 - moveK) * (a.dead ? 0 : 1);
  const t = a.t;
  r.legL.rotation.x = damp(r.legL.rotation.x, Math.sin(ph) * legAmp - air * 0.75 - sit * 1.3, 18, dt);
  r.legR.rotation.x = damp(r.legR.rotation.x, -Math.sin(ph) * legAmp + air * 0.35 - sit * 1.3, 18, dt);
  // attack: right arm winds back and chops forward
  r.swing = a.attack ? Math.min(1, r.swing + dt * 6) : Math.max(0, r.swing - dt * 4);
  const chop = a.attack ? Math.sin(t * 14) : 0;
  const armSwing = Math.sin(ph) * armAmp;
  r.armL.rotation.x = damp(r.armL.rotation.x, -armSwing + sprintK * 0.9 - air * 0.4 + (a.swim ? Math.sin(t * 5) * 0.8 : 0), 14, dt);
  r.armR.rotation.x = damp(r.armR.rotation.x, armSwing + sprintK * 0.9 - air * 0.4 + r.swing * (-1.2 + chop * 0.9) + (a.swim ? -Math.sin(t * 5) * 0.8 : 0), 16, dt);
  const breathe = Math.sin(t * 2.1) * 0.03 * idle;
  r.armL.rotation.z = damp(r.armL.rotation.z, -0.12 - breathe - air * 0.6 - runK * 0.12, 10, dt);
  r.armR.rotation.z = damp(r.armR.rotation.z, 0.12 + breathe + air * 0.6 + runK * 0.12, 10, dt);
  const bob = Math.abs(Math.sin(ph)) * (0.016 + 0.03 * runK) * moveK * (1 - air);
  r.hips.position.y = r.hipsY + bob + Math.sin(t * 2.1) * 0.004 * idle - sit * 0.08;
  r.lean = damp(r.lean, 0.08 * moveK + 0.16 * runK + 0.2 * sprintK - air * 0.1 + r.swing * 0.12, 8, dt);
  r.spine.rotation.x = r.lean;
  r.hips.rotation.y = Math.sin(ph) * 0.12 * moveK * (1 - air);
  r.spine.rotation.y = -Math.sin(ph) * 0.1 * moveK * (1 - air) + r.swing * chop * 0.25;
  r.head.rotation.x = -r.lean * 0.6 + Math.sin(t * 2.1 + 0.6) * 0.03 * idle;
  r.head.rotation.z = Math.sin(t * 0.9) * 0.04 * idle;
}

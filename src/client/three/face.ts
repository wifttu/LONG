// Faces for the rare emotes. The character's eyes and mouth are painted into
// its texture, so a new expression is a thin curved patch laid over the face
// and fixed to the head bone: a skin-coloured layer that hides the painted
// face (tinted like the body, so it matches every skin colour) and, in front
// of it, the drawn expression (hearts, tears...) that keeps its own colours.

import * as THREE from 'three';
import type { Rig } from './rig';
import { toon } from './toon';

/** Where the face is on the player model (unit height), measured from the mesh:
 * between the hat brim and the collar, fairly flat across, nose sticking out. */
const FACE = { y: 0.6525, z: 0.219, w: 0.26, h: 0.135, r: 0.29 };
const CW = 256;
const CH = 134;
const SKIN = [247, 179, 129];
/** eye centres, cheeks and mouth on the drawing (pixels) */
const EYES = [59, 197];
const EYE_Y = 50;
const CHEEK_Y = 84;
const MOUTH_Y = 114;

export type FaceKind = 'hearts' | 'cry' | 'laugh' | 'rage';

export interface Face {
  group: THREE.Group;
  skin: { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.MeshToonMaterial };
  feat: { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.MeshToonMaterial };
  /** when it was last drawn (s), so it is redrawn a few times a second only */
  drawnAt: number;
}

const layer = (hue: number, rim: number, order: number) => {
  const cv = document.createElement('canvas');
  cv.width = CW;
  cv.height = CH;
  const g = cv.getContext('2d')!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = toon({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 - order, polygonOffsetUnits: -2 - order }, rim, hue);
  return { cv, g, tex, mat };
};

export function makeFace(rig: Rig, hue: number): Face {
  const [, hips, spine, head] = rig.b;
  const headY = hips.position.y + spine.position.y + head.position.y;
  const half = FACE.w / 2 / FACE.r;
  const geo = new THREE.CylinderGeometry(FACE.r, FACE.r, FACE.h, 18, 1, true, -half, half * 2);
  const skin = layer(hue, 0.45, 0);
  const feat = layer(0, 0.15, 1);
  const group = new THREE.Group();
  const a = new THREE.Mesh(geo, skin.mat);
  const b = new THREE.Mesh(geo, feat.mat);
  a.renderOrder = 5;
  b.renderOrder = 6;
  group.add(a, b);
  // the patch's front just off the face; the cylinder's axis behind it
  group.position.set(0, FACE.y - headY, FACE.z - FACE.r);
  group.visible = false;
  head.add(group);
  return { group, skin, feat, drawnAt: -1 };
}

export function disposeFace(f: Face) {
  f.group.parent?.remove(f.group);
  for (const l of [f.skin, f.feat]) {
    l.tex.dispose();
    l.mat.dispose();
  }
  (f.group.children[0] as THREE.Mesh).geometry.dispose();
}

/** Draw the expression at t seconds in; k fades the whole face in and out. */
export function drawFace(f: Face, kind: FaceKind, t: number, k: number) {
  f.group.visible = k > 0.01;
  f.skin.mat.opacity = f.feat.mat.opacity = k;
  if (!f.group.visible || Math.abs(t - f.drawnAt) < 0.06) return;
  f.drawnAt = t;
  paintSkin(f.skin.g, kind === 'rage' ? Math.min(1, t / 1.3) : 0);
  const g = f.feat.g;
  g.clearRect(0, 0, CW, CH);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (kind === 'hearts') faceHearts(g, t);
  else if (kind === 'cry') faceCry(g, t);
  else if (kind === 'laugh') faceLaugh(g, t);
  else faceRage(g, t);
  f.skin.tex.needsUpdate = true;
  f.feat.tex.needsUpdate = true;
}

/** The skin patch, soft at the edges; red: how flushed (0..1). */
function paintSkin(g: CanvasRenderingContext2D, red: number) {
  g.clearRect(0, 0, CW, CH);
  const r = Math.round(SKIN[0] + (232 - SKIN[0]) * red);
  const gr = Math.round(SKIN[1] + (78 - SKIN[1]) * red);
  const b = Math.round(SKIN[2] + (62 - SKIN[2]) * red);
  g.save();
  g.translate(CW / 2, CH / 2);
  g.scale(1, CH / CW);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, CW / 2);
  grad.addColorStop(0, `rgba(${r},${gr},${b},1)`);
  grad.addColorStop(0.8, `rgba(${r},${gr},${b},1)`);
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(-CW / 2, -CW / 2, CW, CW);
  g.restore();
}

const INK = '#4a2416';

function blush(g: CanvasRenderingContext2D, a = 0.5) {
  g.fillStyle = `rgba(255, 96, 120, ${a})`;
  for (const x of [26, 230]) {
    g.beginPath();
    g.ellipse(x, CHEEK_Y, 20, 10, 0, 0, Math.PI * 2);
    g.fill();
  }
}

function heart(g: CanvasRenderingContext2D, x: number, y: number, s: number, fill: string, edge: string) {
  g.beginPath();
  g.moveTo(x, y + s * 0.45);
  g.bezierCurveTo(x - s * 0.9, y - s * 0.1, x - s * 0.45, y - s * 0.75, x, y - s * 0.3);
  g.bezierCurveTo(x + s * 0.45, y - s * 0.75, x + s * 0.9, y - s * 0.1, x, y + s * 0.45);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = edge;
  g.stroke();
}

function faceHearts(g: CanvasRenderingContext2D, t: number) {
  blush(g, 0.55);
  const s = 34 * (1 + 0.13 * Math.sin(t * 9));
  for (const x of EYES) {
    heart(g, x, EYE_Y + 4, s, '#ff3d64', '#8a1030');
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.ellipse(x - s * 0.22, EYE_Y - s * 0.08, s * 0.1, s * 0.07, -0.5, 0, Math.PI * 2);
    g.fill();
  }
  // a small happy mouth
  g.strokeStyle = INK;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(128, MOUTH_Y - 10, 13, Math.PI * 0.15, Math.PI * 0.85);
  g.stroke();
}

function faceCry(g: CanvasRenderingContext2D, t: number) {
  // eyes squeezed shut: > <
  g.strokeStyle = INK;
  g.lineWidth = 6;
  for (const [x, dir] of [[EYES[0], 1], [EYES[1], -1]] as const) {
    g.beginPath();
    g.moveTo(x - 13 * dir, EYE_Y - 11);
    g.lineTo(x + 9 * dir, EYE_Y);
    g.lineTo(x - 13 * dir, EYE_Y + 11);
    g.stroke();
  }
  // streams of tears down the cheeks, with drops running down them
  for (const x of EYES) {
    const sx = x + (x < CW / 2 ? 6 : -6);
    const grad = g.createLinearGradient(0, EYE_Y + 8, 0, CH);
    grad.addColorStop(0, 'rgba(120, 200, 255, 0.95)');
    grad.addColorStop(1, 'rgba(120, 200, 255, 0.35)');
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(sx - 7, EYE_Y + 8, 14, CH - EYE_Y - 8, 7);
    g.fill();
    g.fillStyle = 'rgba(225, 245, 255, 0.95)';
    for (let i = 0; i < 3; i++) {
      const y = EYE_Y + 14 + ((t * 95 + i * 26) % (CH - EYE_Y - 14));
      g.beginPath();
      g.ellipse(sx, y, 4, 7, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // a wide, wobbling, wailing mouth
  const w = 1 + 0.12 * Math.sin(t * 14);
  g.fillStyle = '#7a1f22';
  g.strokeStyle = INK;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(128 - 22 * w, MOUTH_Y - 4);
  g.quadraticCurveTo(128 - 11, MOUTH_Y - 14 * w, 128, MOUTH_Y - 6);
  g.quadraticCurveTo(128 + 11, MOUTH_Y - 14 * w, 128 + 22 * w, MOUTH_Y - 4);
  g.quadraticCurveTo(128, MOUTH_Y + 20 * w, 128 - 22 * w, MOUTH_Y - 4);
  g.closePath();
  g.fill();
  g.stroke();
}

function faceLaugh(g: CanvasRenderingContext2D, t: number) {
  blush(g, 0.45);
  // ^ ^ eyes
  g.strokeStyle = INK;
  g.lineWidth = 7;
  for (const x of EYES) {
    g.beginPath();
    g.arc(x, EYE_Y + 8, 15, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  }
  // a big open D mouth, bouncing with the laugh
  const o = 1 + 0.15 * Math.abs(Math.sin(t * 16));
  g.fillStyle = '#6e1b1b';
  g.beginPath();
  g.moveTo(128 - 30, MOUTH_Y - 14);
  g.lineTo(128 + 30, MOUTH_Y - 14);
  g.quadraticCurveTo(128 + 28, MOUTH_Y + 16 * o, 128, MOUTH_Y + 17 * o);
  g.quadraticCurveTo(128 - 28, MOUTH_Y + 16 * o, 128 - 30, MOUTH_Y - 14);
  g.closePath();
  g.fill();
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = '#ff8a9a';
  g.beginPath();
  g.ellipse(128, MOUTH_Y + 9 * o, 14, 6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillRect(128 - 22, MOUTH_Y - 13, 44, 5);
}

function faceRage(g: CanvasRenderingContext2D, t: number) {
  // brows down hard towards the nose, eyes narrowed under them
  const sh = Math.sin(t * 30) * 1.2;
  g.strokeStyle = INK;
  g.lineWidth = 8;
  for (const [x, dir] of [[EYES[0], 1], [EYES[1], -1]] as const) {
    g.beginPath();
    g.moveTo(x - 22 * dir + sh, EYE_Y - 24);
    g.lineTo(x + 18 * dir + sh, EYE_Y - 8);
    g.stroke();
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(x + 2 * dir + sh, EYE_Y + 4, 9, 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  // gritted teeth
  g.fillStyle = '#ffffff';
  g.strokeStyle = INK;
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(128 - 22 + sh, MOUTH_Y - 10, 44, 16, 5);
  g.fill();
  g.stroke();
  g.lineWidth = 2;
  for (const x of [-11, 0, 11]) {
    g.beginPath();
    g.moveTo(128 + x + sh, MOUTH_Y - 10);
    g.lineTo(128 + x + sh, MOUTH_Y + 6);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(128 - 22 + sh, MOUTH_Y - 2);
  g.lineTo(128 + 22 + sh, MOUTH_Y - 2);
  g.stroke();
}

// Faces for the rare emotes. The character's eyes are painted into its
// texture, so while a rare emote plays the body wears a copy of that texture
// with the eyes painted out (filled from the skin round them, so the face keeps
// its own shading), and the new expression (eyes, mouth, tears, blush) is drawn
// on a thin layer shaped from the face itself, fixed to the head bone.

import * as THREE from 'three';
import type { Rig } from './rig';
import { toon } from './toon';

/** The face on the player model (unit height), measured from the mesh: under
 * the hat brim, above the collar; flat across, the nose sticking out. */
const WIN = { x0: -0.15, x1: 0.15, y0: 0.575, y1: 0.725 };
/** the painted eyes: centres (x = ±EYE.x) and radius */
const EYE = { x: 0.095, y: 0.667, r: 0.03 };
const PX = 2000; // drawing pixels per unit
const CW = Math.round((WIN.x1 - WIN.x0) * PX);
const CH = Math.round((WIN.y1 - WIN.y0) * PX);
const cx = (x: number) => (x - WIN.x0) * PX;
const cy = (y: number) => (WIN.y1 - y) * PX;
/** eyes, cheeks and mouth on the drawing */
const EYES = [cx(-EYE.x), cx(EYE.x)];
const EYE_Y = cy(EYE.y);
const ER = EYE.r * PX;
const CHEEKS = [cx(-0.112), cx(0.112)];
const CHEEK_Y = cy(0.622);
const MID = cx(0);
const MOUTH_Y = cy(0.607);
/** the nose, kept clear of the flush */
const NOSE_Y = cy(0.642);

export type FaceKind = 'hearts' | 'cry' | 'laugh' | 'rage';

export interface Face {
  group: THREE.Group;
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshToonMaterial;
  /** the body's material, its usual texture and the one without eyes */
  body: THREE.MeshToonMaterial;
  plain: THREE.Texture | null;
  eyeless: THREE.Texture;
  /** the outline meshes, and the body mesh whose shape they follow (a store
   * character's shape changes under a hat: wear.ts presses its own headwear in) */
  meshes: THREE.SkinnedMesh[];
  bodyMesh: THREE.SkinnedMesh;
  /** when it was last drawn (s), so it is redrawn a few times a second only */
  drawnAt: number;
}

/** Built once per model: the layer's shape, the texture without eyes, and the
 * model with the raised eye discs pressed flat, for the cartoon outline (or it
 * would still ring where the eyes were). */
const shared = new Map<string, { geo: THREE.BufferGeometry; eyeless: THREE.Texture }>();
const flats = new Map<string, THREE.BufferGeometry>();
/** the shape with its eye discs pressed flat, once per shape */
function flatFor(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = flats.get(shape.uuid);
  if (!g) {
    g = flatEyes(shape);
    flats.set(shape.uuid, g);
  }
  return g;
}

function flatEyes(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = src.clone();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute | undefined;
  const dist = (i: number) => Math.hypot(Math.abs(pos.getX(i)) - EYE.x, pos.getY(i) - EYE.y);
  // the face just round each eye sets the depth the disc is pressed back to,
  // and the way it faces (so it takes the light like the face beside it)
  let z = 0;
  let n = 0;
  const nAvg = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < pos.count; i++) {
    const d = dist(i);
    // (inside the hairline only)
    if (pos.getZ(i) > 0.15 && Math.abs(pos.getX(i)) < 0.118 && d > EYE.r + 0.022 && d < EYE.r + 0.04) {
      z += pos.getZ(i);
      n++;
      if (nrm) nAvg[pos.getX(i) < 0 ? 0 : 1].add(new THREE.Vector3(nrm.getX(i), nrm.getY(i), nrm.getZ(i)));
    }
  }
  if (!n) return geo;
  z = z / n - 0.001;
  for (const v of nAvg) v.normalize();
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < 0.15 || dist(i) > EYE.r + 0.02) continue;
    if (pos.getZ(i) > z) pos.setZ(i, z);
    const v = nAvg[pos.getX(i) < 0 ? 0 : 1];
    nrm?.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  if (nrm) nrm.needsUpdate = true;
  return geo;
}

function faceShape(src: THREE.BufferGeometry): THREE.BufferGeometry {
  // the front of the face under each point of a grid, a hair in front of it
  const pos = src.attributes.position;
  const cell = new Map<string, number[]>();
  const key = (x: number, y: number) => Math.round(x * 100) + ',' + Math.round(y * 100);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    if (x < WIN.x0 - 0.03 || x > WIN.x1 + 0.03 || y < WIN.y0 - 0.03 || y > WIN.y1 + 0.03 || pos.getZ(i) < 0.05) continue;
    const k = key(x, y);
    if (!cell.has(k)) cell.set(k, []);
    cell.get(k)!.push(i);
  }
  const geo = new THREE.PlaneGeometry(WIN.x1 - WIN.x0, WIN.y1 - WIN.y0, 48, 24);
  geo.translate((WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, 0);
  const p = geo.attributes.position;
  const nrm = src.attributes.normal;
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    let z = -1;
    let best = -1;
    for (let ox = -2; ox <= 2; ox++) for (let oy = -2; oy <= 2; oy++) {
      for (const j of cell.get(Math.round(x * 100) + ox + ',' + (Math.round(y * 100) + oy)) ?? []) {
        // (the highest point a little way round, so the face never pokes through between grid points)
        if (Math.abs(pos.getX(j) - x) < 0.016 && Math.abs(pos.getY(j) - y) < 0.016 && pos.getZ(j) > z) {
          z = pos.getZ(j);
          best = j;
        }
      }
    }
    p.setZ(i, (z < 0 ? 0.15 : z) + 0.005);
    if (best >= 0 && nrm) n.setXYZ(i, nrm.getX(best), nrm.getY(best), nrm.getZ(best));
  }
  if (!nrm) geo.computeVertexNormals();
  return geo;
}

function eyelessTexture(src: THREE.BufferGeometry, map: THREE.Texture): THREE.Texture {
  const img = map.image as CanvasImageSource & { width: number; height: number };
  const W = img.width;
  const H = img.height;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, W, H);
  const px = data.data;
  const pos = src.attributes.position;
  const uv = src.attributes.uv;
  const index = src.index;
  const tris = index ? index.count / 3 : pos.count / 3;
  const fill: number[] = [];
  const ring: number[] = [];
  const seen = new Uint8Array(W * H);
  // texels of the face round each eye: inside the eye go, a ring outside gives the skin colour
  for (let t = 0; t < tris; t++) {
    const ids = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
    const X = ids.map((i) => pos.getX(i));
    const Y = ids.map((i) => pos.getY(i));
    const Z = ids.map((i) => pos.getZ(i));
    const mx = (X[0] + X[1] + X[2]) / 3;
    const my = (Y[0] + Y[1] + Y[2]) / 3;
    if ((Z[0] + Z[1] + Z[2]) / 3 < 0.12 || Math.abs(Math.abs(mx) - EYE.x) > EYE.r + 0.06 || Math.abs(my - EYE.y) > EYE.r + 0.06) continue;
    const U = ids.map((i) => uv.getX(i) * W);
    const V = ids.map((i) => uv.getY(i) * H);
    const det = (V[1] - V[2]) * (U[0] - U[2]) + (U[2] - U[1]) * (V[0] - V[2]);
    if (Math.abs(det) < 1e-9) continue;
    for (let ty = Math.floor(Math.min(...V)); ty <= Math.ceil(Math.max(...V)); ty++) {
      for (let tx = Math.floor(Math.min(...U)); tx <= Math.ceil(Math.max(...U)); tx++) {
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const a = ((V[1] - V[2]) * (tx + 0.5 - U[2]) + (U[2] - U[1]) * (ty + 0.5 - V[2])) / det;
        const b = ((V[2] - V[0]) * (tx + 0.5 - U[2]) + (U[0] - U[2]) * (ty + 0.5 - V[2])) / det;
        const c = 1 - a - b;
        if (a < -0.02 || b < -0.02 || c < -0.02) continue;
        const x = X[0] * a + X[1] * b + X[2] * c;
        const y = Y[0] * a + Y[1] * b + Y[2] * c;
        const d = Math.hypot(Math.abs(x) - EYE.x, y - EYE.y);
        const k = ty * W + tx;
        if (seen[k]) continue;
        // (the eye's dark rim reaches a little past its radius)
        if (d < EYE.r + 0.024) {
          seen[k] = 1;
          fill.push(k, d);
        } else if (d < EYE.r + 0.04) {
          seen[k] = 2;
          ring.push(k);
        }
      }
    }
  }
  if (fill.length && ring.length) {
    let r = 0, gg = 0, b = 0;
    // skin only (the ring reaches the hair at the side of the face)
    let m = 0;
    for (const k of ring) {
      const R = px[k * 4], G = px[k * 4 + 1], B = px[k * 4 + 2];
      if (R < 190 || G < 120 || B < 70 || R - B < 60 || R - B > 160) continue;
      r += R;
      gg += G;
      b += B;
      m++;
    }
    if (!m) m = 1;
    r /= m;
    gg /= m;
    b /= m;
    for (let i = 0; i < fill.length; i += 2) {
      const k = fill[i];
      // fully skin inside the eye; the last bit of the edge blends into what was there
      const edge = Math.max(0, Math.min(1, (fill[i + 1] - EYE.r - 0.017) / 0.007));
      px[k * 4] = r * (1 - edge) + px[k * 4] * edge;
      px[k * 4 + 1] = gg * (1 - edge) + px[k * 4 + 1] * edge;
      px[k * 4 + 2] = b * (1 - edge) + px[k * 4 + 2] * edge;
    }
    g.putImageData(data, 0, 0);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = map.flipY;
  tex.colorSpace = map.colorSpace;
  tex.wrapS = map.wrapS;
  tex.wrapT = map.wrapT;
  return tex;
}

export function makeFace(rig: Rig): Face {
  const [, hips, spine, head] = rig.b;
  const body = rig.body.material as THREE.MeshToonMaterial;
  const src = rig.body.geometry;
  let s = shared.get(src.uuid);
  if (!s) {
    s = { geo: faceShape(src), eyeless: eyelessTexture(src, body.map!) };
    shared.set(src.uuid, s);
  }
  const cv = document.createElement('canvas');
  cv.width = CW;
  cv.height = CH;
  const g = cv.getContext('2d')!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = toon({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, 0.45, 0);
  const mesh = new THREE.Mesh(s.geo, mat);
  mesh.renderOrder = 5;
  const group = new THREE.Group();
  group.add(mesh);
  // the layer is shaped in the model's own space; the head bone sits at the neck
  group.position.set(0, -(hips.position.y + spine.position.y + head.position.y), 0);
  group.visible = false;
  head.add(group);
  // only the cartoon outline takes the flat-eyed shape: the body keeps its own
  // (and so its own shading); the outline would otherwise ring the eye discs
  const meshes = rig.root.children.filter((c): c is THREE.SkinnedMesh => (c as THREE.SkinnedMesh).isSkinnedMesh && (c as THREE.SkinnedMesh).geometry === src && (c as THREE.SkinnedMesh).material !== body);
  return { group, cv, g, tex, mat, body, plain: body.map, eyeless: s.eyeless, meshes, bodyMesh: rig.body, drawnAt: -1 };
}

export function disposeFace(f: Face) {
  f.body.map = f.plain;
  for (const m of f.meshes) m.geometry = f.bodyMesh.geometry;
  f.group.parent?.remove(f.group);
  f.tex.dispose();
  f.mat.dispose();
}

/** Draw the expression at t seconds in; k fades it in and out (the painted eyes come back at the end). */
export function drawFace(f: Face, kind: FaceKind, t: number, k: number) {
  const on = k > 0.02;
  f.group.visible = on;
  f.body.map = on ? f.eyeless : f.plain;
  const shape = f.bodyMesh.geometry;
  for (const m of f.meshes) m.geometry = on ? flatFor(shape) : shape;
  f.mat.opacity = Math.min(1, k * 1.6);
  if (!on || Math.abs(t - f.drawnAt) < 0.06) return;
  f.drawnAt = t;
  const g = f.g;
  g.clearRect(0, 0, CW, CH);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (kind === 'hearts') faceHearts(g, t);
  else if (kind === 'cry') faceCry(g, t);
  else if (kind === 'laugh') faceLaugh(g, t);
  else faceRage(g, t);
  f.tex.needsUpdate = true;
}

const INK = '#3e1d12';

function softSpot(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, a: number) {
  g.save();
  g.translate(x, y);
  g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(0.6, `rgba(${rgb},${a * 0.8})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, rx, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function blush(g: CanvasRenderingContext2D, a = 0.5) {
  for (const x of CHEEKS) softSpot(g, x, CHEEK_Y, 40, 22, '255,95,120', a);
}

function heart(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.beginPath();
  g.moveTo(x, y + s * 0.5);
  g.bezierCurveTo(x - s * 1.0, y - s * 0.1, x - s * 0.5, y - s * 0.85, x, y - s * 0.32);
  g.bezierCurveTo(x + s * 0.5, y - s * 0.85, x + s * 1.0, y - s * 0.1, x, y + s * 0.5);
  g.closePath();
  g.fillStyle = '#ff3460';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#7d0c2a';
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath();
  g.ellipse(x - s * 0.3, y - s * 0.22, s * 0.13, s * 0.08, -0.6, 0, Math.PI * 2);
  g.fill();
}

function faceHearts(g: CanvasRenderingContext2D, t: number) {
  blush(g, 0.6);
  const s = ER * 1.45 * (1 + 0.12 * Math.sin(t * 9));
  for (const x of EYES) heart(g, x, EYE_Y + 4, s);
  // a small smile under the nose
  g.strokeStyle = INK;
  g.lineWidth = 8;
  g.beginPath();
  g.arc(MID, MOUTH_Y - 22, 22, Math.PI * 0.2, Math.PI * 0.8);
  g.stroke();
}

function faceCry(g: CanvasRenderingContext2D, t: number) {
  // eyes squeezed shut: > <
  g.strokeStyle = INK;
  g.lineWidth = 11;
  for (const [x, dir] of [[EYES[0], 1], [EYES[1], -1]] as const) {
    g.beginPath();
    g.moveTo(x - ER * 0.75 * dir, EYE_Y - ER * 0.6);
    g.lineTo(x + ER * 0.55 * dir, EYE_Y);
    g.lineTo(x - ER * 0.75 * dir, EYE_Y + ER * 0.6);
    g.stroke();
  }
  // tears welling and running down the cheeks
  for (const x of EYES) {
    const top = EYE_Y + ER * 0.55;
    const grad = g.createLinearGradient(0, top, 0, CH);
    grad.addColorStop(0, 'rgba(110, 195, 255, 0.95)');
    grad.addColorStop(1, 'rgba(110, 195, 255, 0.25)');
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(x - 11, top, 22, CH - top, 11);
    g.fill();
    g.fillStyle = 'rgba(230, 248, 255, 0.95)';
    for (let i = 0; i < 3; i++) {
      const y = top + 8 + ((t * 160 + i * 50) % (CH - top - 8));
      g.beginPath();
      g.ellipse(x, y, 6, 11, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // a wobbling, wailing mouth
  const w = 1 + 0.12 * Math.sin(t * 14);
  g.fillStyle = '#7a1f22';
  g.strokeStyle = INK;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(MID - 36 * w, MOUTH_Y - 4);
  g.quadraticCurveTo(MID - 18, MOUTH_Y - 18 * w, MID, MOUTH_Y - 8);
  g.quadraticCurveTo(MID + 18, MOUTH_Y - 18 * w, MID + 36 * w, MOUTH_Y - 4);
  g.quadraticCurveTo(MID, MOUTH_Y + 20 * w, MID - 36 * w, MOUTH_Y - 4);
  g.closePath();
  g.fill();
  g.stroke();
}

function faceLaugh(g: CanvasRenderingContext2D, t: number) {
  blush(g, 0.5);
  // ^ ^ eyes
  g.strokeStyle = INK;
  g.lineWidth = 11;
  for (const x of EYES) {
    g.beginPath();
    g.arc(x, EYE_Y + ER * 0.45, ER * 0.85, Math.PI * 1.12, Math.PI * 1.88);
    g.stroke();
  }
  // a big open mouth, bouncing with the laugh
  const o = 1 + 0.15 * Math.abs(Math.sin(t * 16));
  const top = MOUTH_Y - 16;
  g.fillStyle = '#6e1b1b';
  g.strokeStyle = INK;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(MID - 54, top);
  g.lineTo(MID + 54, top);
  g.quadraticCurveTo(MID + 50, top + 30 * o, MID, top + 32 * o);
  g.quadraticCurveTo(MID - 50, top + 30 * o, MID - 54, top);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#ff8a9a';
  g.beginPath();
  g.ellipse(MID, top + 22 * o, 22, 7, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillRect(MID - 42, top + 3, 84, 7);
}

function faceRage(g: CanvasRenderingContext2D, t: number) {
  // cross and cute rather than grim: round eyes under short brows tipped down,
  // cheeks puffing up red, a little pout
  const hot = Math.min(1, t / 1.1);
  for (const x of CHEEKS) softSpot(g, x, CHEEK_Y - 4, 48 + 10 * hot, 26 + 6 * hot, '255,50,60', 0.55 + 0.4 * hot);
  const sh = Math.sin(t * 26) * 1.5 * hot;
  for (const [x, dir] of [[EYES[0], 1], [EYES[1], -1]] as const) {
    // eye: a dark oval with a shine, its top cut flat by the brow
    g.save();
    g.beginPath();
    g.rect(x - ER * 1.2 + sh, EYE_Y - ER * 0.35, ER * 2.4, ER * 2);
    g.clip();
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(x + sh, EYE_Y + ER * 0.1, ER * 0.62, ER * 0.72, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.arc(x - ER * 0.2 * dir + sh, EYE_Y + ER * 0.05, ER * 0.17, 0, Math.PI * 2);
    g.fill();
    // brow: short and thick, tipped down towards the nose
    g.strokeStyle = INK;
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(x - ER * 0.85 * dir + sh, EYE_Y - ER * 1.0);
    g.lineTo(x + ER * 0.7 * dir + sh, EYE_Y - ER * 0.45);
    g.stroke();
  }
  // a little pout
  g.strokeStyle = INK;
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(MID - 20 + sh, MOUTH_Y - 2);
  g.quadraticCurveTo(MID + sh, MOUTH_Y - 16, MID + 20 + sh, MOUTH_Y - 2);
  g.stroke();
}

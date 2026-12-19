// Block-out cabins in the game's look (toon light, ink edges), for choosing the house's shape before the
// real model is made. Shared by tools/preview/cabin.html and the in-game check script.
//   cabin(v, floors):      the long side to the front, a small roof gable over the door (the concept picture)
//   gableCabin(v, floors): the narrow gable end to the front, the door under the triangle window
// v: { W, D (tiles), siding: 'v'|'h', roof: 'tile'|'shingle', roofColor }
import * as THREE from 'three';
import { toon, outlineMat } from '../../src/client/three/toon.ts';

const WALL = '#8fb4d6', WHITE = '#f4f1ea', STONE = '#9a9894', STONE2 = '#7f7c78', WOOD = '#b0703a', GLASS = '#5b7f9e';
const mats = new Map();
const M = (c, map) => {
  const k = c + (map ? map.uuid : '');
  if (!mats.has(k)) mats.set(k, toon({ color: c, map: map || null }, 0.2));
  return mats.get(k);
};
const ink = outlineMat(0.02);

function box(g, w, h, d, c, x, y, z, outline = true, map = null) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c, map));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  if (outline) m.add(new THREE.Mesh(m.geometry, ink));
  return m;
}

/** roof pictures: rounded clay tiles in rows, or flat wooden shingles */
function roofTex(kind, hex) {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const g = cv.getContext('2d');
  const c = new THREE.Color(hex);
  const sh = (k) => `#${c.clone().multiplyScalar(k).getHexString()}`;
  g.fillStyle = sh(0.8);
  g.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    const y = r * 32;
    const off = kind === 'tile' ? 0 : (r % 2) * 16;
    for (let x = -32; x < 256; x += 32) {
      if (kind === 'tile') {
        const gr = g.createLinearGradient(x, 0, x + 32, 0);
        gr.addColorStop(0, sh(0.82));
        gr.addColorStop(0.45, sh(1.08));
        gr.addColorStop(1, sh(0.8));
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(x + 2, y);
        g.lineTo(x + 30, y);
        g.lineTo(x + 30, y + 24);
        g.quadraticCurveTo(x + 16, y + 34, x + 2, y + 24);
        g.closePath();
        g.fill();
      } else {
        g.fillStyle = sh(0.9 + ((x * 7 + r * 13) % 5) * 0.04);
        g.fillRect(x + off + 1, y + 1, 30, 30);
      }
    }
    g.fillStyle = sh(0.62);
    g.fillRect(0, y + 30, 256, 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** one roof plane: w across, len down the slope, its low end toward local +z before the turn ry */
function slab(g, w, len, pitch, hex, kind, x, y, z, ry) {
  const t = roofTex(kind, hex);
  t.repeat.set(w / 0.9, len / 0.9);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, len), M('#ffffff', t));
  m.castShadow = m.receiveShadow = true;
  m.rotation.x = pitch;
  m.add(new THREE.Mesh(m.geometry, ink));
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  p.add(m);
  g.add(p);
  return p;
}

function triangle(g, base, height, depth, c, x, y, z, ry = 0) {
  const s = new THREE.Shape();
  s.moveTo(-base / 2, 0);
  s.lineTo(base / 2, 0);
  s.lineTo(0, height);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  const m = new THREE.Mesh(geo, M(c));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  m.add(new THREE.Mesh(geo, ink));
  g.add(m);
  return m;
}

/** a white-framed window with a cross; face: 'front' (+z), 'right' (+x) or 'left' (-x) */
function windowAt(g, x, y, z, face) {
  const w = 0.62, h = 0.62, t = 0.08;
  const grp = new THREE.Group();
  grp.position.set(x, y, z);
  if (face !== 'front') grp.rotation.y = face === 'right' ? Math.PI / 2 : -Math.PI / 2;
  box(grp, w + 0.16, h + 0.16, t, WHITE, 0, 0, 0);
  box(grp, w, h, t + 0.02, GLASS, 0, 0, 0.01, false);
  box(grp, 0.05, h, t + 0.04, WHITE, 0, 0, 0.02, false);
  box(grp, w, 0.05, t + 0.04, WHITE, 0, 0, 0.02, false);
  box(grp, w + 0.26, 0.07, 0.16, WHITE, 0, -h / 2 - 0.1, 0.05);
  g.add(grp);
}

/** stone base, board walls, white corners (and the band between floors) */
function shell(g, v, W, D, H, base, floors) {
  box(g, W + 0.25, base, D + 0.25, STONE2, 0, base / 2, 0);
  const n = Math.max(6, Math.round(W / 0.36));
  for (let i = 0; i < n; i++) {
    for (const zz of [D / 2 + 0.14, -D / 2 - 0.14]) {
      const x = -W / 2 + 0.2 + i * ((W - 0.4) / (n - 1));
      box(g, 0.33 + (i % 3) * 0.05, 0.2, 0.06, i % 2 ? STONE : '#a9a6a1', x, base / 2 + (i % 2 ? 0.03 : -0.02), zz, false);
    }
  }
  box(g, W, H, D, WALL, 0, base + H / 2, 0);
  const lines = '#7a9fc2';
  const y = base + H / 2;
  if (v.siding !== 'h') {
    for (let x = -W / 2 + 0.3; x < W / 2; x += 0.3) {
      box(g, 0.05, H, 0.04, lines, x, y, D / 2 + 0.02, false);
      box(g, 0.05, H, 0.04, lines, x, y, -D / 2 - 0.02, false);
    }
    for (let z = -D / 2 + 0.3; z < D / 2; z += 0.3) {
      box(g, 0.04, H, 0.05, lines, W / 2 + 0.02, y, z, false);
      box(g, 0.04, H, 0.05, lines, -W / 2 - 0.02, y, z, false);
    }
  } else {
    for (let yy = base + 0.22; yy < base + H; yy += 0.22) {
      box(g, W, 0.035, 0.04, lines, 0, yy, D / 2 + 0.02, false);
      box(g, W, 0.035, 0.04, lines, 0, yy, -D / 2 - 0.02, false);
      box(g, 0.04, 0.035, D, lines, W / 2 + 0.02, yy, 0, false);
      box(g, 0.04, 0.035, D, lines, -W / 2 - 0.02, yy, 0, false);
    }
  }
  for (const [x, z] of [[W / 2, D / 2], [-W / 2, D / 2], [W / 2, -D / 2], [-W / 2, -D / 2]]) box(g, 0.16, H, 0.16, WHITE, x, y, z);
  if (floors === 2) {
    box(g, W + 0.06, 0.1, 0.06, WHITE, 0, y, D / 2 + 0.04, false);
    box(g, 0.06, 0.1, D + 0.06, WHITE, W / 2 + 0.04, y, 0, false);
    box(g, 0.06, 0.1, D + 0.06, WHITE, -W / 2 - 0.04, y, 0, false);
  }
}

/** the door with its diamond window, and the stone step */
function door(g, D, base) {
  const dz = D / 2 + 0.06;
  box(g, 0.98, 1.6, 0.08, WHITE, 0, base + 0.8, dz);
  box(g, 0.8, 1.5, 0.1, WOOD, 0, base + 0.75, dz + 0.01, false);
  const dia = box(g, 0.2, 0.2, 0.12, GLASS, 0, base + 1.12, dz + 0.02, false);
  dia.rotation.z = Math.PI / 4;
  box(g, 1.2, 0.16, 0.5, STONE, 0, 0.08, D / 2 + 0.3);
}

export function cabin(v, floors) {
  const g = new THREE.Group();
  const W = v.W || 5, D = v.D || 4, base = 0.32, wx = W * 0.31;
  const H = floors === 2 ? 4.1 : 2.3;
  shell(g, v, W, D, H, base, floors);
  door(g, D, base);
  const rows = floors === 2 ? [base + 1.25, base + 1.25 + 1.9] : [base + 1.25];
  for (const y of rows) {
    windowAt(g, -wx, y, D / 2 + 0.05, 'front');
    windowAt(g, wx, y, D / 2 + 0.05, 'front');
    windowAt(g, W / 2 + 0.05, y, 0, 'right');
    windowAt(g, -W / 2 - 0.05, y, 0, 'left');
  }
  if (floors === 2) windowAt(g, 0, rows[1], D / 2 + 0.05, 'front');
  // gable roof, ridge left to right
  const top = base + H, rise = 1.7, run = D / 2 + 0.35;
  const pitch = Math.atan2(rise, run), len = Math.hypot(rise, run) + 0.05;
  slab(g, W + 0.6, len, pitch, v.roofColor, v.roof, 0, top + rise / 2, run / 2 - 0.02, 0);
  slab(g, W + 0.6, len, pitch, v.roofColor, v.roof, 0, top + rise / 2, -run / 2 + 0.02, Math.PI);
  triangle(g, D, (rise * (D / 2)) / run, 0.1, WALL, W / 2 - 0.05, top, 0, Math.PI / 2);
  triangle(g, D, (rise * (D / 2)) / run, 0.1, WALL, -W / 2 + 0.05, top, 0, Math.PI / 2);
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const t = box(g, 0.12, 0.12, len + 0.1, WHITE, sx * (W / 2 + 0.3), top + rise / 2 + 0.08, sz * (run / 2), false);
      t.rotation.x = sz * pitch;
    }
  }
  // the little front gable over the door with a triangle window
  const fg = new THREE.Group();
  fg.position.set(0, top - 0.05, D / 2 - 0.2);
  g.add(fg);
  triangle(fg, 1.7, 1.15, 0.1, WALL, 0, 0, 0.12);
  triangle(fg, 0.62, 0.4, 0.06, WHITE, 0, 0.3, 0.2);
  triangle(fg, 0.46, 0.28, 0.08, GLASS, 0, 0.36, 0.22);
  const fp = Math.atan2(1.15, 0.85), fl = Math.hypot(1.15, 0.85) + 0.15;
  for (const s of [1, -1]) {
    const t = roofTex(v.roof, v.roofColor);
    t.repeat.set(fl / 0.9, 1.6 / 0.9);
    const m = new THREE.Mesh(new THREE.BoxGeometry(fl, 0.1, 1.6), M('#ffffff', t));
    m.position.set(s * 0.46, 0.6, -0.55);
    m.rotation.z = -s * fp;
    m.castShadow = true;
    m.add(new THREE.Mesh(m.geometry, ink));
    fg.add(m);
  }
  box(g, 0.45, 1.1, 0.45, STONE, -W * 0.32, top + rise - 0.1, -0.7);
  box(g, 0.55, 0.12, 0.55, STONE2, -W * 0.32, top + rise + 0.48, -0.7);
  return g;
}

export function gableCabin(v, floors) {
  const g = new THREE.Group();
  const W = v.W || 3.6, D = v.D || 4.6, base = 0.32;
  const H = floors === 2 ? 4.1 : 2.3;
  shell(g, v, W, D, H, base, floors);
  door(g, D, base);
  const rows = floors === 2 ? [base + 1.25, base + 1.25 + 1.9] : [base + 1.25];
  const sideZ = D >= 4.4 ? [-D * 0.22, D * 0.22] : [0];
  for (const y of rows) {
    for (const z of sideZ) {
      windowAt(g, W / 2 + 0.05, y, z, 'right');
      windowAt(g, -W / 2 - 0.05, y, z, 'left');
    }
  }
  const fz = D / 2 + 0.05;
  if (W >= 4.2) {
    windowAt(g, -W * 0.3, rows[0], fz, 'front');
    windowAt(g, W * 0.3, rows[0], fz, 'front');
  }
  if (floors === 2) {
    if (W >= 4.2) {
      windowAt(g, -W * 0.22, rows[1], fz, 'front');
      windowAt(g, W * 0.22, rows[1], fz, 'front');
    } else windowAt(g, 0, rows[1], fz, 'front');
  }
  // gable roof, ridge front to back: the triangle faces the camera
  const top = base + H, run = W / 2 + 0.35, rise = run * 0.95;
  const pitch = Math.atan2(rise, run), len = Math.hypot(rise, run) + 0.05;
  slab(g, D + 0.6, len, pitch, v.roofColor, v.roof, run / 2 - 0.02, top + rise / 2, 0, Math.PI / 2);
  slab(g, D + 0.6, len, pitch, v.roofColor, v.roof, -run / 2 + 0.02, top + rise / 2, 0, -Math.PI / 2);
  const gh = (rise * (W / 2)) / run;
  triangle(g, W, gh, 0.1, WALL, 0, top, D / 2 - 0.05);
  triangle(g, W, gh, 0.1, WALL, 0, top, -D / 2 + 0.05);
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const t = box(g, len + 0.1, 0.12, 0.12, WHITE, sx * (run / 2), top + rise / 2 + 0.08, sz * (D / 2 + 0.3), false);
      t.rotation.z = -sx * pitch;
    }
  }
  // the triangle window in the front gable
  triangle(g, 1.0, 0.62, 0.06, WHITE, 0, top + 0.28, D / 2 + 0.02);
  triangle(g, 0.74, 0.44, 0.08, GLASS, 0, top + 0.36, D / 2 + 0.03);
  // the chimney through the left roof, toward the back
  box(g, 0.45, 1.3, 0.45, STONE, -run * 0.45, top + rise * 0.55 + 0.3, -D * 0.25);
  box(g, 0.55, 0.12, 0.55, STONE2, -run * 0.45, top + rise * 0.55 + 0.95, -D * 0.25);
  return g;
}

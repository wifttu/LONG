// Hand-held 3D weapons built from rounded boxes and cylinders with the same
// toon shading and ink outline as the characters. Grip at the origin, barrel
// along +z, y up; sizes in world units (a player is 1.25 tall).

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { outlineMat, toon } from './toon';

type Kind = 'pistol' | 'auto_pistol' | 'smg' | 'rifle' | 'semi_rifle' | 'modern_rifle' | 'shotgun' | 'machinegun' | 'sniper' | 'crossbow';

const KIND: Record<string, Kind> = {
  pistol: 'pistol', auto_pistol: 'auto_pistol', smg: 'smg', assault: 'rifle', semi_rifle: 'semi_rifle', modern_rifle: 'modern_rifle',
  burst_rifle: 'modern_rifle', shotgun: 'shotgun', auto_shotgun: 'shotgun', machinegun: 'machinegun', sniper: 'sniper', crossbow: 'crossbow',
};

/** Accent colour per item (rarity trim). */
const ACCENT: Record<string, number> = { auto_pistol: 0x9b51e0, modern_rifle: 0x9b51e0, burst_rifle: 0x9b51e0, machinegun: 0xe2a400, sniper: 0xe2a400, auto_shotgun: 0x3f7fd1 };

export function hasGunModel(id: string): boolean {
  return id in KIND;
}

let mats: Record<string, THREE.Material> | null = null;
let ink: THREE.Material | null = null;
function M() {
  if (!mats) {
    mats = {
      steel: toon({ color: 0x3a404c }, 0.5),
      dark: toon({ color: 0x23272f }, 0.45),
      metal: toon({ color: 0x8a93a3 }, 0.6),
      poly: toon({ color: 0x4a4f58 }, 0.4),
      wood: toon({ color: 0x9a6236 }, 0.35),
      woodDark: toon({ color: 0x6e4325 }, 0.3),
      tan: toon({ color: 0xb9a37a }, 0.35),
      glass: toon({ color: 0x67c7ff, emissive: 0x1a5f8c }, 0.8),
      string: toon({ color: 0xe8e0cc }, 0.2),
    };
    ink = outlineMat(0.008);
  }
  return mats;
}
const accentMats = new Map<number, THREE.Material>();
function accent(c: number) {
  let m = accentMats.get(c);
  if (!m) accentMats.set(c, (m = toon({ color: c }, 0.6)));
  return m;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function rbox(w: number, h: number, d: number): THREE.BufferGeometry {
  const k = `b${w},${h},${d}`;
  let g = geoCache.get(k);
  if (!g) geoCache.set(k, (g = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.22)));
  return g;
}
function cyl(r: number, len: number, seg = 10): THREE.BufferGeometry {
  const k = `c${r},${len},${seg}`;
  let g = geoCache.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(r, r, len, seg);
    g.rotateX(Math.PI / 2); // along z
    geoCache.set(k, g);
  }
  return g;
}

class Builder {
  g = new THREE.Group();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, outline = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    this.g.add(m);
    if (outline) {
      const o = new THREE.Mesh(geo, ink!);
      o.position.copy(m.position);
      o.rotation.copy(m.rotation);
      this.g.add(o);
    }
    return m;
  }
  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    return this.add(rbox(w, h, d), mat, x, y, z, rx, ry, rz);
  }
  tube(r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, outline = true) {
    return this.add(cyl(r, len), mat, x, y, z, 0, 0, 0, outline);
  }
  muzzle(z: number, y: number, r = 0.016) {
    this.tube(r * 1.25, 0.03, M().dark, 0, y, z);
  }
}

/** Grip + trigger guard shared by most guns. */
function grip(b: Builder, mat: THREE.Material, z = 0, tilt = 0.28, h = 0.13) {
  const m = M();
  b.box(0.045, h, 0.065, mat, 0, -h / 2 + 0.02, z - 0.01, tilt);
  b.box(0.012, 0.012, 0.07, m.dark, 0, -0.025, z + 0.06);
}

function build(kind: Kind, acc: number | undefined): THREE.Group {
  const m = M();
  const b = new Builder();
  const trim = acc !== undefined ? accent(acc) : m.metal;
  switch (kind) {
    case 'pistol':
    case 'auto_pistol': {
      b.box(0.058, 0.06, 0.25, m.steel, 0, 0.065, 0.07); // slide
      b.box(0.05, 0.035, 0.2, m.poly, 0, 0.025, 0.05); // frame
      b.box(0.06, 0.012, 0.1, trim, 0, 0.098, 0.03); // top rail
      grip(b, m.poly, 0, 0.3, 0.14);
      b.muzzle(0.2, 0.065, 0.013);
      if (kind === 'auto_pistol') b.box(0.035, 0.11, 0.045, trim, 0, -0.14, -0.035, 0.3); // long magazine
      b.box(0.02, 0.02, 0.02, m.metal, 0, 0.105, -0.04); // rear sight
      break;
    }
    case 'smg': {
      b.box(0.068, 0.085, 0.34, m.steel, 0, 0.05, 0.1);
      b.box(0.072, 0.03, 0.2, trim, 0, 0.105, 0.11);
      b.tube(0.016, 0.12, m.dark, 0, 0.055, 0.32);
      b.box(0.038, 0.17, 0.05, m.dark, 0, -0.06, 0.18, -0.12); // magazine
      grip(b, m.poly, 0);
      b.box(0.02, 0.05, 0.2, m.dark, 0, 0.05, -0.15); // wire stock
      b.box(0.02, 0.08, 0.02, m.dark, 0, 0.03, -0.25);
      break;
    }
    case 'rifle':
    case 'semi_rifle':
    case 'modern_rifle': {
      const wood = kind === 'semi_rifle';
      const body = wood ? m.steel : m.poly;
      b.box(0.07, 0.1, 0.4, body, 0, 0.055, 0.12); // receiver
      b.box(0.074, 0.075, 0.24, wood ? m.wood : m.steel, 0, 0.05, 0.42); // handguard
      b.tube(0.014, 0.26, m.dark, 0, 0.06, 0.62);
      b.muzzle(0.76, 0.06, 0.016);
      b.box(0.062, 0.12, 0.26, wood ? m.wood : m.poly, 0, 0.03, -0.18, 0.08); // stock
      b.box(0.066, 0.13, 0.03, m.dark, 0, 0.02, -0.31, 0.08); // butt pad
      grip(b, wood ? m.woodDark : m.poly, 0);
      if (!wood) {
        b.box(0.04, 0.17, 0.065, m.dark, 0, -0.075, 0.22, -0.28); // curved magazine
        b.box(0.075, 0.012, 0.36, trim, 0, 0.112, 0.2); // rail
      } else b.box(0.04, 0.09, 0.07, m.steel, 0, -0.03, 0.2);
      if (kind === 'modern_rifle') {
        b.tube(0.03, 0.12, m.dark, 0, 0.16, 0.16); // optic
        b.tube(0.022, 0.005, m.glass, 0, 0.16, 0.225, false);
        b.box(0.03, 0.04, 0.04, m.dark, 0, 0.125, 0.16);
      } else b.box(0.015, 0.035, 0.015, m.metal, 0, 0.125, 0.5); // front sight
      break;
    }
    case 'shotgun': {
      b.box(0.068, 0.09, 0.26, m.steel, 0, 0.055, 0.08);
      b.tube(0.02, 0.5, m.dark, 0, 0.075, 0.45); // barrel
      b.tube(0.017, 0.4, m.steel, 0, 0.035, 0.4); // tube magazine
      b.box(0.07, 0.065, 0.16, acc !== undefined ? trim : m.wood, 0, 0.035, 0.42); // pump
      b.box(0.064, 0.12, 0.3, m.wood, 0, 0.02, -0.2, 0.12); // stock
      b.box(0.068, 0.13, 0.03, m.dark, 0, 0.0, -0.35, 0.12);
      grip(b, m.woodDark, 0, 0.35);
      b.muzzle(0.7, 0.075, 0.02);
      break;
    }
    case 'machinegun': {
      b.box(0.09, 0.13, 0.46, m.steel, 0, 0.065, 0.12);
      b.box(0.095, 0.03, 0.3, trim, 0, 0.14, 0.1); // feed cover
      b.tube(0.032, 0.36, m.dark, 0, 0.07, 0.56); // heat shield
      b.tube(0.016, 0.5, m.dark, 0, 0.07, 0.62, false);
      b.muzzle(0.88, 0.07, 0.02);
      b.box(0.11, 0.13, 0.15, m.tan, 0.07, -0.02, 0.12); // ammo box
      b.box(0.07, 0.12, 0.26, m.poly, 0, 0.035, -0.22, 0.06);
      grip(b, m.poly, 0);
      b.box(0.012, 0.16, 0.012, m.dark, 0.035, -0.05, 0.66, 0.4); // bipod
      b.box(0.012, 0.16, 0.012, m.dark, -0.035, -0.05, 0.66, 0.4);
      break;
    }
    case 'sniper': {
      b.box(0.066, 0.09, 0.36, m.steel, 0, 0.055, 0.1);
      b.tube(0.015, 0.6, m.dark, 0, 0.065, 0.58);
      b.muzzle(0.9, 0.065, 0.02);
      b.box(0.07, 0.07, 0.34, m.woodDark, 0, 0.035, 0.38); // forend
      b.box(0.062, 0.14, 0.32, m.woodDark, 0, 0.02, -0.2, 0.08);
      b.box(0.066, 0.15, 0.03, m.dark, 0, 0.0, -0.36, 0.08);
      grip(b, m.woodDark, 0);
      b.tube(0.03, 0.3, m.dark, 0, 0.16, 0.12); // scope
      b.tube(0.036, 0.05, trim, 0, 0.16, 0.28);
      b.tube(0.034, 0.04, m.dark, 0, 0.16, -0.04);
      b.tube(0.026, 0.005, m.glass, 0, 0.16, 0.306, false);
      b.box(0.025, 0.05, 0.03, m.dark, 0, 0.115, 0.05);
      b.box(0.025, 0.05, 0.03, m.dark, 0, 0.115, 0.2);
      b.box(0.012, 0.012, 0.05, m.metal, 0.045, 0.08, 0.06); // bolt handle
      break;
    }
    case 'crossbow': {
      b.box(0.06, 0.07, 0.5, m.wood, 0, 0.04, 0.15);
      b.box(0.06, 0.11, 0.2, m.wood, 0, 0.01, -0.16, 0.12);
      grip(b, m.woodDark, 0);
      // limbs
      b.box(0.3, 0.03, 0.04, m.steel, 0.15, 0.06, 0.38, 0, -0.35);
      b.box(0.3, 0.03, 0.04, m.steel, -0.15, 0.06, 0.38, 0, 0.35);
      b.box(0.56, 0.006, 0.006, m.string, 0, 0.075, 0.22);
      b.box(0.012, 0.012, 0.34, m.metal, 0, 0.09, 0.3); // bolt
      b.box(0.03, 0.03, 0.04, trim, 0, 0.09, 0.48);
      break;
    }
  }
  return b.g;
}

/** New model for a held weapon item, or null if it has none. */
export function makeGun(id: string): THREE.Group | null {
  const kind = KIND[id];
  if (!kind) return null;
  const g = build(kind, ACCENT[id]);
  g.userData.long = kind !== 'pistol' && kind !== 'auto_pistol';
  g.scale.setScalar(1.12);
  return g;
}

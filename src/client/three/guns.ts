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

// ---------------------------------------------------------------- tools and throwables
// Tool space: grip at the origin, handle running up +y to the working end.
// In the hand +y follows the forearm forward, so swings carry the tool along.

const TOOL_IDS = new Set(['hatchet', 'machete', 'chainsaw', 'pickaxe', 'e_pickaxe', 'rod', 'rod_tele', 'rod_bait', 'rod_fortune', 'grenade', 'dynamite', 'big_grenade', 'c4']);

export function hasToolModel(id: string): boolean {
  return TOOL_IDS.has(id);
}

function buildTool(id: string): THREE.Group {
  const m = M();
  const b = new Builder();
  const wood = toon({ color: 0xa8743f }, 0.3);
  const woodDark = toon({ color: 0x7a4f2a }, 0.3);
  const cyl = (r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0, r2 = r) => {
    const g = new THREE.CylinderGeometry(r2, r, len, 10);
    return b.add(g, mat, x, y, z, rx, 0, rz);
  };
  switch (id) {
    case 'hatchet': {
      cyl(0.024, 0.46, wood, 0, 0.13, 0);
      b.box(0.034, 0.05, 0.05, toon({ color: 0x6b3d22 }, 0.3), 0, -0.07, 0); // wrapped grip
      b.box(0.04, 0.1, 0.1, m.steel, 0, 0.32, -0.04); // head
      b.box(0.012, 0.15, 0.08, m.metal, 0, 0.32, -0.12); // bit
      break;
    }
    case 'machete': {
      b.box(0.034, 0.16, 0.04, m.dark, 0, 0.0, 0); // handle
      b.box(0.08, 0.025, 0.06, m.steel, 0, 0.09, 0); // guard
      b.box(0.012, 0.5, 0.075, m.metal, 0, 0.35, -0.01);
      b.box(0.012, 0.09, 0.05, m.metal, 0, 0.62, -0.02, 0.35);
      break;
    }
    case 'chainsaw': {
      b.box(0.12, 0.2, 0.18, toon({ color: 0xf28c28 }, 0.4), 0, 0.02, 0.02); // body
      b.box(0.1, 0.06, 0.12, m.dark, 0, 0.14, 0.02); // top handle
      b.box(0.03, 0.5, 0.08, m.metal, 0, 0.36, 0.06); // bar
      b.box(0.036, 0.52, 0.02, m.dark, 0, 0.36, 0.105); // chain
      break;
    }
    case 'pickaxe':
    case 'e_pickaxe': {
      const e = id === 'e_pickaxe';
      cyl(0.024, 0.5, e ? toon({ color: 0x3b6fb0 }, 0.4) : wood, 0, 0.15, 0);
      b.box(0.04, 0.05, 0.42, e ? toon({ color: 0x9fb4c8 }, 0.6) : m.steel, 0, 0.38, 0); // head
      b.add(new THREE.ConeGeometry(0.03, 0.12, 6), e ? toon({ color: 0x67c7ff, emissive: 0x2a8fd0 }, 0.8) : m.metal, 0, 0.38, -0.26, -Math.PI / 2);
      b.add(new THREE.ConeGeometry(0.025, 0.08, 6), e ? toon({ color: 0x67c7ff, emissive: 0x2a8fd0 }, 0.8) : m.metal, 0, 0.38, 0.24, Math.PI / 2);
      break;
    }
    case 'rod':
    case 'rod_tele':
    case 'rod_bait':
    case 'rod_fortune': {
      const col = id === 'rod_tele' ? 0x3f7fd1 : id === 'rod_bait' ? 0x8e5bd6 : id === 'rod_fortune' ? 0xe2a400 : 0xb07a45;
      const rodMat = toon({ color: col }, 0.4);
      b.box(0.04, 0.2, 0.04, toon({ color: 0x8a5a3c }, 0.2), 0, 0.0, 0); // cork grip
      cyl(0.014, 1.15, rodMat, 0, 0.66, 0, 0, 0, 0.006);
      if (id !== 'rod') for (const y of [0.35, 0.6, 0.85]) b.box(0.03, 0.02, 0.03, m.dark, 0, y, 0); // ferrules
      // reel
      const reel = id === 'rod_fortune' ? toon({ color: 0xffd65c }, 0.6) : m.steel;
      b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14), reel, 0.05, 0.14, 0, 0, 0);
      (b.g.children[b.g.children.length - 2] as THREE.Mesh).rotation.z = Math.PI / 2;
      (b.g.children[b.g.children.length - 1] as THREE.Mesh).rotation.z = Math.PI / 2;
      // line hanging from the tip with a red-white bobber
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.36, 4), new THREE.MeshBasicMaterial({ color: 0xeeeeee }));
      line.position.set(0, 1.06, -0.0);
      line.rotation.x = Math.PI / 2;
      line.position.z = 0.18;
      b.g.add(line);
      const bob = b.add(new THREE.SphereGeometry(0.035, 10, 8), toon({ color: 0xe53935 }, 0.4), 0, 1.06, 0.38);
      bob.scale.y = 1.2;
      const cap = b.add(new THREE.SphereGeometry(0.03, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon({ color: 0xffffff }, 0.3), 0, 1.075, 0.38);
      // while fishing the cast line runs from the tip instead of this short dangling one
      b.g.userData.dangle = [line, bob, cap];
      const tip = new THREE.Object3D();
      tip.position.set(0, 1.235, 0);
      b.g.add(tip);
      b.g.userData.tip = tip;
      if (id === 'rod_fortune') b.add(new THREE.SphereGeometry(0.03, 8, 6), toon({ color: 0x4caf50 }, 0.4), 0.04, 0.2, 0.03);
      break;
    }
    case 'grenade':
    case 'big_grenade': {
      const big = id === 'big_grenade';
      const r = big ? 0.085 : 0.065;
      const body = b.add(new THREE.SphereGeometry(r, 14, 10), toon({ color: big ? 0xc0392b : 0x4e6b3a }, 0.4), 0, 0.05, 0);
      body.scale.y = 1.15;
      // raised rings around the body
      for (const y of [-0.025, 0.05, 0.125]) {
        const yy = 0.05 + (y - 0.05) * (big ? 1.2 : 1);
        const rr = Math.sqrt(Math.max(0.0001, r * r - ((yy - 0.05) / 1.15) ** 2)) * 1.01;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.007, 6, 20), toon({ color: big ? 0x8e2a20 : 0x3a5229 }, 0.3));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = yy;
        b.g.add(ring);
      }
      b.box(0.03, 0.04, 0.03, m.steel, 0, 0.05 + r * 1.15, 0);
      b.box(0.012, 0.09, 0.025, m.metal, 0.02, 0.02 + r, 0.0, 0, 0, -0.3); // lever
      break;
    }
    case 'dynamite': {
      const red = toon({ color: 0xd93b2b }, 0.35);
      for (const [x, z] of [[-0.035, 0], [0.035, 0], [0, 0.055]]) cyl(0.035, 0.26, red, x, 0.08, z);
      b.box(0.15, 0.03, 0.13, toon({ color: 0x3b2b1f }, 0.2), 0, 0.08, 0.02); // tape
      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4), new THREE.MeshBasicMaterial({ color: 0x444444 }));
      fuse.position.set(0, 0.26, 0.02);
      fuse.rotation.z = 0.4;
      b.g.add(fuse);
      b.add(new THREE.SphereGeometry(0.022, 8, 6), toon({ color: 0xffc107, emissive: 0xff9800 }, 0.5), -0.025, 0.31, 0.02, 0, 0, 0, false);
      break;
    }
    case 'c4': {
      b.box(0.17, 0.08, 0.11, toon({ color: 0xb9b49c }, 0.25), 0, 0.03, 0);
      b.box(0.07, 0.035, 0.05, m.dark, 0.02, 0.085, 0);
      b.box(0.05, 0.02, 0.003, toon({ color: 0x55ff77, emissive: 0x22aa44 }, 0.5), 0.02, 0.09, 0.026);
      for (const [c, x] of [[0xe53935, -0.05], [0x1e88e5, -0.03], [0xfdd835, -0.01]] as [number, number][]) b.box(0.008, 0.008, 0.13, toon({ color: c }, 0.3), x, 0.075, 0);
      break;
    }
  }
  b.g.userData.tool = true;
  // power tools are held out in front with both hands, like the chainsaw in the reference
  if (id === 'chainsaw' || id === 'e_pickaxe') b.g.userData.front = true;
  return b.g;
}

/** Held model for any item that has one (guns, bows, tools, throwables). */
export function hasHeldModel(id: string): boolean {
  return hasGunModel(id) || hasToolModel(id);
}
export function makeHeld(id: string): THREE.Group | null {
  if (hasToolModel(id)) return buildTool(id);
  return makeGun(id);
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

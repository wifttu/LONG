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
  /** shift applied to every part (to put the grip at the origin) */
  oy = 0;
  oz = 0;
  add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, outline = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + this.oy, z + this.oz);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    this.g.add(m);
    if (outline) {
      const o = new THREE.Mesh(geo, ink!);
      o.position.copy(m.position);
      o.rotation.copy(m.rotation);
      this.g.add(o);
      m.userData.ink = o; // its outline, to show, hide or scale along with it
    }
    return m;
  }
  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    return this.add(rbox(w, h, d), mat, x, y, z, rx, ry, rz);
  }
  tube(r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, outline = true) {
    return this.add(cyl(r, len), mat, x, y, z, 0, 0, 0, outline);
  }
  /** side-profile part (see profGeo) */
  prof(pts: [number, number][], t: number, holes: [number, number][][], mat: THREE.Material, x = 0, y = 0, z = 0, outline = true) {
    return this.add(profGeo(pts, t, holes), mat, x, y, z, 0, 0, 0, outline);
  }
  muzzle(z: number, y: number, r = 0.016) {
    this.tube(r * 1.25, 0.03, M().dark, 0, y, z);
  }
}

/** Grip + trigger guard shared by most guns (simple box version, kept for small parts). */
function grip(b: Builder, mat: THREE.Material, z = 0, tilt = 0.28, h = 0.13) {
  const m = M();
  b.box(0.045, h, 0.065, mat, 0, -h / 2 + 0.02, z - 0.01, tilt);
  b.box(0.012, 0.012, 0.07, m.dark, 0, -0.025, z + 0.06);
}

type P = [number, number][];
/** Side-profile solid: points are (z forward, y up), extruded across x with softened edges. */
function profGeo(pts: P, t: number, holes: P[] = [], bevel = 0.005): THREE.BufferGeometry {
  const k = `p${t}|${bevel}|${JSON.stringify(pts)}|${JSON.stringify(holes)}`;
  let g = geoCache.get(k);
  if (g) return g;
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const depth = Math.max(0.001, t - bevel * 2);
  g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // shape x -> +z (forward), extrusion -> x (across)
  g.computeVertexNormals();
  geoCache.set(k, g);
  return g;
}
/** Cylinder standing along y (tool space). */
function ycyl(r: number, len: number, r2 = r, seg = 12): THREE.BufferGeometry {
  const k = `y${r},${len},${r2},${seg}`;
  let g = geoCache.get(k);
  if (!g) geoCache.set(k, (g = new THREE.CylinderGeometry(r2, r, len, seg)));
  return g;
}
/** Tapered tube along z. */
function zcone(r: number, r2: number, len: number, seg = 12): THREE.BufferGeometry {
  const k = `z${r},${r2},${len},${seg}`;
  let g = geoCache.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(r2, r, len, seg);
    g.rotateX(Math.PI / 2);
    geoCache.set(k, g);
  }
  return g;
}

/** A trigger guard loop with the trigger inside, front edge at z (gun space). */
function guard(b: Builder, mat: THREE.Material, z: number, y = 0.02) {
  const m = M();
  b.prof([[z - 0.075, y], [z + 0.012, y], [z + 0.012, y - 0.012], [z - 0.012, y - 0.05], [z - 0.06, y - 0.05], [z - 0.075, y - 0.035]], 0.026, [[[z - 0.062, y - 0.007], [z - 0.002, y - 0.007], [z - 0.02, y - 0.04], [z - 0.054, y - 0.04]]], mat);
  b.prof([[z - 0.042, y], [z - 0.03, y], [z - 0.036, y - 0.03], [z - 0.046, y - 0.028]], 0.012, [], m.metal, 0, 0, 0, false);
}
/** Pistol grip leaning back, its top at (z, y). */
function pgrip(b: Builder, mat: THREE.Material, z: number, y = 0.02, len = 0.12, t = 0.046) {
  b.prof([[z - 0.03, y], [z + 0.035, y], [z + 0.012, y - len * 0.6], [z - 0.008, y - len], [z - 0.065, y - len], [z - 0.06, y - len * 0.75], [z - 0.045, y - 0.02]], t, [], mat);
}
/** Row of rail teeth on top of a flat-top from z0 to z1. */
function rail(b: Builder, y: number, z0: number, z1: number, w = 0.05) {
  const m = M();
  b.box(w, 0.012, z1 - z0, m.dark, 0, y, (z0 + z1) / 2);
  for (let z = z0 + 0.012; z < z1 - 0.008; z += 0.026) b.add(rbox(w + 0.006, 0.012, 0.012), m.dark, 0, y + 0.011, z, 0, 0, 0, false);
}

function build(kind: Kind, acc: number | undefined): THREE.Group {
  const m = M();
  const b = new Builder();
  const trim = acc !== undefined ? accent(acc) : m.metal;
  switch (kind) {
    case 'pistol':
    case 'auto_pistol': {
      b.oz = 0.04;
      b.oy = 0.03;
      // slide with cocking serrations, frame, angled grip with panels
      b.prof([[-0.06, 0.035], [0.2, 0.035], [0.206, 0.05], [0.206, 0.088], [0.192, 0.098], [-0.046, 0.098], [-0.06, 0.086]], 0.052, [], m.steel);
      for (let i = 0; i < 5; i++) b.add(rbox(0.056, 0.038, 0.005), m.dark, 0, 0.068, -0.05 + i * 0.011, 0, 0, 0, false);
      b.box(0.054, 0.008, 0.06, trim, 0, 0.1, 0.09); // top accent
      b.prof([[-0.055, 0.0], [0.19, 0.0], [0.19, 0.036], [-0.055, 0.036]], 0.046, [], m.poly);
      b.box(0.04, 0.012, 0.07, m.dark, 0, -0.004, 0.14); // accessory rail
      guard(b, m.poly, 0.09, 0.0);
      b.prof([[-0.058, 0.004], [0.004, 0.004], [-0.006, -0.06], [-0.03, -0.14], [-0.088, -0.14], [-0.082, -0.1], [-0.068, -0.02]], 0.05, [], m.poly);
      b.prof([[-0.05, -0.012], [-0.012, -0.012], [-0.02, -0.06], [-0.038, -0.124], [-0.076, -0.124], [-0.07, -0.062]], 0.056, [], m.dark, 0, 0, 0, false);
      b.box(0.012, 0.016, 0.012, m.metal, 0, 0.106, 0.188); // front sight
      for (const x of [-0.014, 0.014]) b.box(0.01, 0.016, 0.012, m.metal, x, 0.106, -0.038);
      b.add(zcone(0.011, 0.011, 0.004), m.dark, 0, 0.07, 0.208, 0, 0, 0, false); // muzzle
      if (kind === 'auto_pistol') {
        b.prof([[-0.088, -0.13], [-0.03, -0.13], [-0.04, -0.27], [-0.098, -0.27]], 0.038, [], trim); // long magazine
        b.box(0.044, 0.016, 0.075, m.dark, 0, -0.275, -0.068);
        b.prof([[0.2, 0.04], [0.26, 0.042], [0.262, 0.092], [0.2, 0.094]], 0.054, [], trim); // compensator
        b.box(0.056, 0.006, 0.03, m.dark, 0, 0.096, 0.235);
      }
      break;
    }
    case 'smg': {
      b.prof([[-0.08, 0.02], [0.24, 0.02], [0.26, 0.04], [0.26, 0.11], [-0.06, 0.11], [-0.08, 0.095]], 0.06, [], m.steel); // receiver
      b.prof([[0.26, 0.025], [0.4, 0.03], [0.41, 0.045], [0.4, 0.088], [0.26, 0.092]], 0.068, [], m.poly); // handguard
      for (const z of [0.3, 0.33, 0.36]) b.add(rbox(0.072, 0.04, 0.008), m.dark, 0, 0.058, z, 0, 0, 0, false);
      b.tube(0.016, 0.17, m.dark, 0, 0.1, 0.34); // cocking tube
      b.tube(0.012, 0.07, m.dark, 0, 0.06, 0.44);
      b.add(zcone(0.019, 0.019, 0.03), m.dark, 0, 0.06, 0.48);
      b.prof([[0.385, 0.11], [0.41, 0.11], [0.41, 0.15], [0.395, 0.15]], 0.03, [[[0.392, 0.12], [0.404, 0.12], [0.404, 0.14], [0.394, 0.14]]], m.dark); // front sight hood
      b.add(ycyl(0.018, 0.02), m.dark, 0, 0.125, -0.03, Math.PI / 2, 0, 0); // drum rear sight
      b.box(0.064, 0.01, 0.2, trim, 0, 0.114, 0.1);
      pgrip(b, m.poly, 0.02, 0.02, 0.11);
      guard(b, m.poly, 0.1, 0.02);
      b.prof([[0.12, 0.02], [0.165, 0.02], [0.19, -0.08], [0.212, -0.17], [0.165, -0.182], [0.14, -0.085], [0.11, 0.012]], 0.036, [], m.dark); // curved magazine
      for (const y of [0.088, 0.036]) for (const x of [-0.026, 0.026]) b.add(rbox(0.012, 0.014, 0.2), m.dark, x, y, -0.18, 0, 0, 0, false); // stock rails
      b.prof([[-0.3, -0.02], [-0.275, -0.02], [-0.275, 0.115], [-0.3, 0.115]], 0.072, [], m.dark); // butt plate
      break;
    }
    case 'rifle': {
      // assault rifle: steel receiver, wooden furniture, banana magazine, muzzle brake
      b.prof([[-0.06, 0.02], [0.3, 0.02], [0.3, 0.1], [0.27, 0.116], [-0.04, 0.116], [-0.06, 0.1]], 0.062, [], m.steel);
      b.prof([[-0.04, 0.116], [0.26, 0.116], [0.24, 0.128], [-0.02, 0.128]], 0.054, [], m.dark); // dust cover
      b.prof([[0.3, 0.025], [0.52, 0.032], [0.535, 0.05], [0.52, 0.095], [0.3, 0.1]], 0.072, [], m.wood); // handguard
      b.prof([[0.3, 0.104], [0.5, 0.106], [0.5, 0.13], [0.3, 0.134]], 0.05, [], m.wood); // upper guard
      b.tube(0.013, 0.24, m.dark, 0, 0.065, 0.64);
      b.add(zcone(0.021, 0.021, 0.06), m.dark, 0, 0.065, 0.78);
      for (const z of [0.765, 0.795]) b.add(rbox(0.046, 0.008, 0.008), m.steel, 0, 0.065, z, 0, 0, 0, false);
      b.prof([[0.67, 0.07], [0.69, 0.07], [0.688, 0.135], [0.674, 0.135]], 0.012, [], m.dark); // front sight post
      b.box(0.04, 0.02, 0.04, m.dark, 0, 0.128, 0.27); // rear sight block
      b.box(0.012, 0.016, 0.05, m.metal, 0.036, 0.09, 0.2); // charging handle
      b.prof([[-0.06, 0.1], [-0.06, 0.028], [-0.12, 0.0], [-0.36, -0.05], [-0.375, -0.04], [-0.375, 0.075], [-0.345, 0.092], [-0.12, 0.09]], 0.056, [], m.wood); // stock
      b.prof([[-0.375, -0.05], [-0.39, -0.05], [-0.39, 0.08], [-0.375, 0.08]], 0.06, [], m.dark); // butt plate
      pgrip(b, m.woodDark, 0.02);
      guard(b, m.steel, 0.1);
      b.prof([[0.12, 0.022], [0.185, 0.022], [0.205, -0.06], [0.225, -0.16], [0.16, -0.175], [0.14, -0.075], [0.11, 0.015]], 0.042, [], acc !== undefined ? trim : m.dark); // banana magazine
      break;
    }
    case 'semi_rifle': {
      // classic wooden semi-auto: one-piece stock, steel receiver, upper handguard, barrel bands
      b.prof([[-0.38, -0.06], [-0.38, 0.07], [-0.33, 0.086], [-0.1, 0.07], [0.55, 0.07], [0.57, 0.06], [0.57, 0.025], [0.06, 0.02], [0.02, 0.0], [-0.03, -0.065], [-0.075, -0.075], [-0.12, -0.03]], 0.058, [], m.wood);
      b.prof([[-0.385, -0.06], [-0.395, -0.06], [-0.395, 0.074], [-0.385, 0.074]], 0.062, [], m.dark);
      b.prof([[-0.07, 0.068], [0.26, 0.068], [0.27, 0.12], [0.05, 0.132], [-0.06, 0.116]], 0.05, [], m.steel);
      b.prof([[0.28, 0.07], [0.53, 0.07], [0.53, 0.11], [0.3, 0.118]], 0.046, [], m.woodDark);
      b.tube(0.013, 0.32, m.dark, 0, 0.1, 0.66);
      b.add(zcone(0.016, 0.016, 0.025), m.dark, 0, 0.1, 0.83);
      b.prof([[0.8, 0.105], [0.815, 0.105], [0.812, 0.14], [0.803, 0.14]], 0.012, [], m.dark);
      for (const z of [0.36, 0.54]) b.box(0.066, 0.07, 0.016, m.steel, 0, 0.075, z);
      b.box(0.012, 0.03, 0.04, m.metal, 0.03, 0.115, 0.1); // operating rod handle
      b.prof([[0.08, 0.02], [0.16, 0.02], [0.16, -0.035], [0.08, -0.035]], 0.042, [], m.steel); // short magazine
      guard(b, m.steel, 0.05, 0.02);
      break;
    }
    case 'modern_rifle': {
      // flat-top carbine: rail, quad-rail handguard, optic, telescoping stock
      b.prof([[-0.06, 0.06], [0.25, 0.06], [0.25, 0.126], [-0.06, 0.126]], 0.056, [], m.poly);
      b.box(0.004, 0.03, 0.07, m.dark, 0.029, 0.093, 0.12); // ejection port
      b.prof([[-0.05, 0.0], [0.22, 0.0], [0.24, 0.06], [-0.06, 0.06]], 0.054, [], m.poly);
      rail(b, 0.132, -0.05, 0.54);
      b.prof([[0.25, 0.034], [0.55, 0.038], [0.55, 0.126], [0.25, 0.126]], 0.07, [], m.steel);
      for (let z = 0.29; z < 0.53; z += 0.06) for (const x of [-0.036, 0.036]) b.add(rbox(0.004, 0.024, 0.04), m.dark, x, 0.08, z, 0, 0, 0, false);
      b.box(0.074, 0.016, 0.22, trim, 0, 0.04, 0.4); // accent band
      b.tube(0.012, 0.18, m.dark, 0, 0.08, 0.64);
      b.add(zcone(0.018, 0.018, 0.06), m.dark, 0, 0.08, 0.75);
      for (const z of [0.735, 0.765]) b.add(rbox(0.04, 0.006, 0.01), m.steel, 0, 0.08, z, 0, 0, 0, false);
      b.tube(0.022, 0.22, m.dark, 0, 0.092, -0.16); // buffer tube
      b.prof([[-0.2, 0.04], [-0.36, 0.0], [-0.372, 0.0], [-0.372, 0.124], [-0.2, 0.124]], 0.058, [[[-0.32, 0.03], [-0.26, 0.04], [-0.26, 0.09], [-0.32, 0.09]]], m.poly);
      b.prof([[-0.372, -0.002], [-0.386, -0.002], [-0.386, 0.126], [-0.372, 0.126]], 0.062, [], m.dark);
      pgrip(b, m.dark, 0.03, 0.0, 0.11);
      guard(b, m.poly, 0.1, 0.0);
      b.prof([[0.1, 0.0], [0.165, 0.0], [0.175, -0.1], [0.19, -0.17], [0.125, -0.18], [0.11, -0.08]], 0.036, [], m.dark);
      // optic: tube scope on rings
      b.tube(0.026, 0.16, m.dark, 0, 0.2, 0.14);
      b.add(zcone(0.026, 0.034, 0.04), m.dark, 0, 0.2, 0.235);
      b.add(zcone(0.03, 0.026, 0.03), m.dark, 0, 0.2, 0.045);
      b.tube(0.03, 0.004, m.glass, 0, 0.2, 0.256, false);
      b.add(ycyl(0.012, 0.03), trim, 0, 0.235, 0.14, 0, 0, 0);
      for (const z of [0.08, 0.2]) b.box(0.03, 0.06, 0.02, m.dark, 0, 0.16, z);
      break;
    }
    case 'shotgun': {
      // pump action: receiver, vent-ribbed barrel over the magazine tube, ribbed pump, wooden stock
      b.prof([[-0.04, 0.02], [0.22, 0.02], [0.22, 0.118], [0.0, 0.124], [-0.04, 0.104]], 0.064, [], m.steel);
      b.box(0.004, 0.03, 0.08, m.dark, 0.033, 0.085, 0.1); // ejection port
      b.tube(0.021, 0.56, m.dark, 0, 0.094, 0.5);
      b.box(0.012, 0.008, 0.56, m.steel, 0, 0.119, 0.5); // vent rib
      b.add(new THREE.SphereGeometry(0.008, 8, 6), m.metal, 0, 0.126, 0.77, 0, 0, 0, false); // bead
      b.tube(0.017, 0.4, m.steel, 0, 0.046, 0.42);
      b.add(zcone(0.019, 0.019, 0.02), m.dark, 0, 0.046, 0.63);
      b.prof([[0.34, 0.012], [0.52, 0.012], [0.532, 0.028], [0.532, 0.078], [0.52, 0.086], [0.34, 0.086], [0.328, 0.07], [0.328, 0.028]], 0.076, [], acc !== undefined ? trim : m.wood); // pump
      for (let z = 0.36; z < 0.51; z += 0.03) b.add(rbox(0.08, 0.06, 0.006), m.woodDark, 0, 0.049, z, 0, 0, 0, false);
      b.prof([[-0.04, 0.098], [-0.04, 0.02], [-0.06, -0.02], [-0.1, -0.04], [-0.38, -0.078], [-0.39, -0.062], [-0.39, 0.066], [-0.36, 0.082], [-0.1, 0.088]], 0.058, [], m.wood);
      b.prof([[-0.39, -0.064], [-0.41, -0.064], [-0.41, 0.07], [-0.39, 0.07]], 0.062, [], m.dark);
      guard(b, m.steel, 0.08);
      if (acc !== undefined) b.box(0.068, 0.02, 0.14, trim, 0, 0.06, 0.1);
      break;
    }
    case 'machinegun': {
      b.prof([[-0.08, 0.0], [0.3, 0.0], [0.32, 0.03], [0.32, 0.14], [-0.06, 0.14], [-0.08, 0.12]], 0.082, [], m.steel);
      b.prof([[-0.02, 0.14], [0.24, 0.14], [0.22, 0.172], [0.0, 0.172]], 0.086, [], trim); // feed cover
      b.prof([[0.3, 0.14], [0.46, 0.14], [0.46, 0.21], [0.3, 0.21]], 0.024, [[[0.32, 0.155], [0.44, 0.155], [0.44, 0.19], [0.32, 0.19]]], m.dark); // carry handle
      b.tube(0.032, 0.3, m.dark, 0, 0.07, 0.47); // barrel shroud
      for (let z = 0.36; z < 0.6; z += 0.05) for (const x of [-0.031, 0.031]) b.add(new THREE.CircleGeometry(0.01, 8), m.steel, x, 0.07, z, 0, x > 0 ? Math.PI / 2 : -Math.PI / 2, 0, false);
      b.tube(0.016, 0.28, m.dark, 0, 0.07, 0.76);
      b.add(zcone(0.024, 0.024, 0.06), m.dark, 0, 0.07, 0.92);
      for (const s of [-1, 1]) {
        b.box(0.012, 0.2, 0.012, m.dark, s * 0.04, -0.03, 0.7, 0.5, 0, s * 0.25); // bipod
        b.box(0.03, 0.01, 0.03, m.dark, s * 0.065, -0.12, 0.75);
      }
      b.prof([[0.06, -0.01], [0.24, -0.01], [0.24, -0.15], [0.06, -0.15]], 0.09, [], m.tan, 0.072, 0, 0); // ammo box
      for (let z = 0.08; z < 0.24; z += 0.025) b.add(rbox(0.02, 0.022, 0.014), m.metal, 0.03, 0.0, z, 0, 0, 0, false); // belt
      b.prof([[-0.08, 0.13], [-0.08, 0.02], [-0.38, -0.02], [-0.38, 0.132]], 0.062, [[[-0.32, 0.02], [-0.14, 0.045], [-0.14, 0.1], [-0.32, 0.1]]], m.poly);
      b.prof([[-0.38, -0.024], [-0.396, -0.024], [-0.396, 0.134], [-0.38, 0.134]], 0.066, [], m.dark);
      pgrip(b, m.poly, 0.02, 0.0, 0.12, 0.05);
      guard(b, m.steel, 0.1, 0.0);
      break;
    }
    case 'sniper': {
      // bolt-action: thumbhole stock, long fluted barrel, big scope with turrets
      b.prof([[-0.4, -0.07], [-0.4, 0.07], [-0.36, 0.092], [-0.16, 0.086], [-0.08, 0.07], [0.6, 0.07], [0.62, 0.056], [0.62, 0.03], [0.05, 0.025], [0.02, 0.0], [-0.03, -0.07], [-0.09, -0.085], [-0.14, -0.03], [-0.3, -0.062]], 0.06,
        [[[-0.15, 0.0], [-0.065, 0.028], [-0.09, 0.05], [-0.16, 0.042]]], m.woodDark);
      b.prof([[-0.4, -0.072], [-0.416, -0.072], [-0.416, 0.074], [-0.4, 0.074]], 0.064, [], m.dark);
      b.box(0.064, 0.02, 0.18, trim, 0, 0.094, -0.27); // cheek rest
      b.tube(0.028, 0.29, m.steel, 0, 0.1, 0.1); // receiver
      b.add(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 8), m.metal, 0.05, 0.09, 0.0, 0, 0, Math.PI / 2 + 0.4, false); // bolt handle
      b.add(new THREE.SphereGeometry(0.016, 10, 8), m.dark, 0.085, 0.075, 0.0, 0, 0, 0, false);
      b.add(zcone(0.019, 0.013, 0.7), m.dark, 0, 0.1, 0.59);
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) b.add(rbox(0.004, 0.004, 0.5), m.steel, Math.cos(a) * 0.016, 0.1 + Math.sin(a) * 0.016, 0.56, 0, 0, 0, false); // flutes
      b.prof([[0.93, 0.08], [0.99, 0.08], [0.99, 0.12], [0.93, 0.12]], 0.04, [], m.dark); // muzzle brake
      for (const z of [0.95, 0.97]) for (const x of [-0.021, 0.021]) b.add(rbox(0.004, 0.026, 0.01), m.steel, x, 0.1, z, 0, 0, 0, false);
      b.tube(0.026, 0.3, m.dark, 0, 0.19, 0.12); // scope
      b.add(zcone(0.026, 0.04, 0.06), m.dark, 0, 0.19, 0.3);
      b.add(zcone(0.034, 0.026, 0.05), m.dark, 0, 0.19, -0.05);
      b.tube(0.036, 0.004, m.glass, 0, 0.19, 0.332, false);
      b.tube(0.028, 0.004, m.glass, 0, 0.19, -0.076, false);
      b.add(ycyl(0.015, 0.04), trim, 0, 0.23, 0.13);
      b.add(ycyl(0.015, 0.04), trim, 0.035, 0.19, 0.13, 0, 0, Math.PI / 2);
      for (const z of [0.04, 0.22]) b.box(0.03, 0.07, 0.022, m.dark, 0, 0.145, z);
      b.prof([[0.08, 0.025], [0.15, 0.025], [0.15, -0.02], [0.08, -0.02]], 0.04, [], m.dark); // magazine
      guard(b, m.steel, 0.05, 0.02);
      break;
    }
    case 'crossbow': {
      b.prof([[-0.3, -0.05], [-0.3, 0.06], [-0.25, 0.075], [0.0, 0.06], [0.45, 0.06], [0.47, 0.045], [0.45, 0.03], [0.03, 0.025], [0.01, 0.0], [-0.03, -0.07], [-0.07, -0.075], [-0.1, -0.02], [-0.25, -0.04]], 0.056, [], m.wood);
      b.box(0.02, 0.012, 0.46, m.dark, 0, 0.066, 0.22); // flight rail
      // curved limbs and string
      for (const s of [-1, 1]) {
        const pts: P = [];
        for (let i = 0; i <= 8; i++) {
          const u = i / 8;
          pts.push([0.42 - u * u * 0.08, 0.06 + u * 0.3]);
        }
        for (let i = 8; i >= 0; i--) {
          const u = i / 8;
          pts.push([0.42 - u * u * 0.08 + 0.04 * (1 - u * 0.6), 0.06 + u * 0.3]);
        }
        const limb = new THREE.Mesh(profGeo(pts, 0.03), m.steel);
        limb.rotation.z = s * Math.PI / 2; // lay the limb out sideways
        limb.position.set(0, 0.07, 0);
        limb.castShadow = true;
        b.g.add(limb);
        const str = new THREE.Mesh(rbox(0.004, 0.004, 0.36), m.string);
        str.position.set(s * 0.15, 0.072, 0.29);
        str.rotation.y = s * 1.06;
        b.g.add(str);
      }
      b.add(new THREE.TorusGeometry(0.05, 0.008, 6, 16, Math.PI), m.dark, 0, 0.06, 0.5, Math.PI / 2, 0, 0); // stirrup
      b.tube(0.006, 0.34, m.woodDark, 0, 0.08, 0.32, false); // bolt
      b.add(new THREE.ConeGeometry(0.012, 0.04, 6), trim, 0, 0.08, 0.5, Math.PI / 2, 0, 0, false);
      for (const a of [0, 2.1, 4.2]) b.add(rbox(0.002, 0.02, 0.04), m.string, Math.cos(a) * 0.01, 0.08 + Math.sin(a) * 0.01, 0.17, 0, 0, a, false);
      pgrip(b, m.woodDark, 0.02, 0.01);
      guard(b, m.dark, 0.09, 0.01);
      break;
    }
  }
  return b.g;
}

// ---------------------------------------------------------------- tools and throwables
// Tool space: grip at the origin, handle running up +y to the working end.
// In the hand +y follows the forearm forward, so swings carry the tool along.

const TOOL_IDS = new Set(['hatchet', 'machete', 'chainsaw', 'pickaxe', 'obsidian_pickaxe', 'e_pickaxe', 'rod', 'rod_tele', 'rod_bait', 'rod_fortune', 'pearl_rod', 'grenade', 'dynamite', 'big_grenade', 'c4']);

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
      // curved hickory handle with a leather-wrapped grip, forged head with a bright edge
      b.prof([[-0.016, -0.13], [0.03, -0.13], [0.034, -0.08], [0.022, 0.08], [0.02, 0.37], [-0.012, 0.37], [-0.01, 0.08], [-0.014, -0.06], [-0.022, -0.11]], 0.034, [], wood);
      b.prof([[-0.02, -0.1], [0.032, -0.1], [0.028, 0.0], [-0.012, 0.0]], 0.04, [], toon({ color: 0x5a3a24 }, 0.3));
      for (const y of [-0.075, -0.045, -0.015]) b.add(rbox(0.042, 0.006, 0.05), m.dark, 0, y, 0.008, 0, 0, 0, false);
      // head with its edge forward (+z)
      b.prof([[-0.05, 0.26], [-0.02, 0.272], [0.04, 0.272], [0.09, 0.245], [0.14, 0.2], [0.158, 0.3], [0.152, 0.4], [0.13, 0.412], [0.09, 0.362], [0.04, 0.342], [-0.02, 0.342], [-0.05, 0.35]], 0.042, [], m.steel);
      b.prof([[0.14, 0.205], [0.16, 0.3], [0.154, 0.405], [0.138, 0.395], [0.143, 0.3], [0.128, 0.215]], 0.046, [], m.metal, 0, 0, 0, false);
      b.box(0.046, 0.014, 0.05, m.dark, 0, 0.35, 0.004); // wedge
      break;
    }
    case 'machete': {
      b.prof([[-0.022, -0.1], [0.026, -0.1], [0.03, 0.06], [-0.026, 0.06]], 0.034, [], m.dark); // handle
      for (const y of [-0.06, -0.01, 0.035]) b.add(new THREE.CylinderGeometry(0.008, 0.008, 0.038, 8), m.metal, 0, y, 0.002, 0, 0, Math.PI / 2, false); // rivets
      b.prof([[-0.05, 0.06], [0.05, 0.06], [0.05, 0.085], [-0.05, 0.085]], 0.04, [], m.steel); // guard
      b.prof([[-0.018, 0.085], [0.024, 0.085], [0.03, 0.42], [0.044, 0.56], [0.03, 0.645], [-0.004, 0.668], [-0.028, 0.6], [-0.03, 0.3], [-0.024, 0.085]], 0.01, [], m.metal);
      b.prof([[0.022, 0.09], [0.03, 0.09], [0.036, 0.42], [0.05, 0.56], [0.044, 0.56], [0.03, 0.42]], 0.012, [], m.steel, 0, 0, 0, false); // spine
      break;
    }
    case 'chainsaw': {
      // rear handle at the grip, orange engine body, top handle, guide bar with chain
      const orange = toon({ color: 0xf28c28 }, 0.4);
      b.prof([[-0.07, -0.03], [0.07, -0.03], [0.08, -0.01], [0.08, 0.12], [-0.08, 0.12], [-0.08, -0.01]], 0.045, [[[-0.05, 0.0], [0.05, 0.0], [0.05, 0.095], [-0.05, 0.095]]], m.dark);
      b.box(0.02, 0.03, 0.03, toon({ color: 0xd84a3a }, 0.4), 0, 0.085, 0.02); // throttle
      b.prof([[-0.1, 0.11], [0.09, 0.11], [0.11, 0.15], [0.11, 0.3], [0.06, 0.34], [-0.08, 0.34], [-0.11, 0.28], [-0.11, 0.15]], 0.13, [], orange);
      b.box(0.132, 0.08, 0.1, m.dark, 0, 0.2, -0.04); // engine cover
      for (let i = 0; i < 4; i++) b.add(rbox(0.134, 0.008, 0.06), m.steel, 0, 0.17 + i * 0.02, -0.04, 0, 0, 0, false); // cooling fins
      b.add(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16), m.dark, 0.075, 0.22, 0.02, 0, 0, Math.PI / 2); // starter
      b.prof([[0.09, 0.14], [0.13, 0.14], [0.13, 0.32], [0.09, 0.32]], 0.15, [[[0.1, 0.16], [0.12, 0.16], [0.12, 0.3], [0.1, 0.3]]], m.dark, 0, 0, 0); // top handle
      b.prof([[-0.06, 0.32], [0.06, 0.32], [0.06, 0.36], [-0.06, 0.36]], 0.14, [], m.dark); // chain brake
      const bar: P = [[-0.045, 0.34], [0.045, 0.34], [0.04, 0.82], [0.028, 0.85], [0.0, 0.862], [-0.028, 0.85], [-0.04, 0.82]];
      const chain: P = bar.map(([z, y]) => [z * 1.28, y > 0.6 ? y + 0.014 : y]);
      b.prof(chain, 0.014, [], m.dark, 0, 0, 0, false);
      b.prof(bar, 0.022, [], m.metal);
      for (let y = 0.38; y < 0.82; y += 0.04) for (const z of [-0.056, 0.056]) b.add(rbox(0.016, 0.014, 0.012), m.dark, 0, y, z, 0, 0, 0, false); // teeth
      break;
    }
    case 'pickaxe':
    case 'obsidian_pickaxe': {
      // the obsidian one: a black glassy head with a violet sheen along its edge
      const obs = id === 'obsidian_pickaxe';
      cyl(0.024, 0.52, wood, 0, 0.15, 0, 0, 0, 0.02);
      b.prof([[-0.026, -0.12], [0.026, -0.12], [0.024, -0.02], [-0.024, -0.02]], 0.05, [], toon({ color: 0x5a3a24 }, 0.3)); // grip wrap
      // curved head drawn to two points
      const head: P = [];
      for (let i = 0; i <= 12; i++) {
        const z = -0.28 + (i / 12) * 0.56;
        const k = 1 - (z / 0.28) ** 2;
        head.push([z, 0.39 + 0.045 * k]);
      }
      for (let i = 12; i >= 0; i--) {
        const z = -0.28 + (i / 12) * 0.56;
        const k = 1 - (z / 0.28) ** 2;
        head.push([z, 0.39 + 0.045 * k - 0.05 * Math.max(0.05, k)]);
      }
      b.prof(head, 0.044, [], obs ? toon({ color: 0x2e2838 }, 0.6) : m.steel);
      if (obs) for (const z of [-0.27, 0.27]) b.box(0.05, 0.03, 0.03, toon({ color: 0x8a73b8 }, 0.6), 0, 0.39, z);
      b.prof([[-0.04, 0.33], [0.04, 0.33], [0.04, 0.44], [-0.04, 0.44]], 0.058, [], m.dark); // collar
      break;
    }
    case 'e_pickaxe': {
      // electric demolition hammer: rear D-handle, green motor housing, side handle, long chisel
      const green = toon({ color: 0x2f6d55 }, 0.4);
      const red = toon({ color: 0xd84a3a }, 0.4);
      b.prof([[-0.075, -0.03], [0.075, -0.03], [0.085, -0.01], [0.085, 0.13], [-0.085, 0.13], [-0.085, -0.01]], 0.05, [[[-0.055, 0.0], [0.055, 0.0], [0.055, 0.1], [-0.055, 0.1]]], m.dark);
      b.box(0.022, 0.03, 0.03, red, 0, 0.088, 0.03); // trigger
      b.prof([[-0.09, 0.12], [0.08, 0.12], [0.105, 0.16], [0.105, 0.34], [0.075, 0.4], [-0.065, 0.4], [-0.105, 0.34], [-0.105, 0.16]], 0.11, [], green);
      b.box(0.114, 0.03, 0.2, m.metal, 0, 0.33, 0.0); // silver band
      for (let i = 0; i < 4; i++) b.add(rbox(0.004, 0.012, 0.08), m.dark, 0.056, 0.17 + i * 0.03, -0.02, 0, 0, 0, false); // vents
      b.box(0.02, 0.06, 0.04, red, 0.055, 0.24, 0.06); // speed dial
      b.prof([[-0.055, 0.4], [0.055, 0.4], [0.045, 0.5], [-0.045, 0.5]], 0.08, [], m.dark); // gear housing
      cyl(0.036, 0.09, m.dark, 0, 0.54, 0);
      for (const y of [0.515, 0.54, 0.565]) cyl(0.04, 0.008, m.steel, 0, y, 0);
      b.add(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 12), m.dark, 0.1, 0.45, 0, 0, 0, Math.PI / 2); // side handle
      b.add(new THREE.CylinderGeometry(0.026, 0.026, 0.03, 12), red, 0.19, 0.45, 0, 0, 0, Math.PI / 2);
      cyl(0.015, 0.38, m.metal, 0, 0.77, 0); // long chisel
      b.prof([[-0.022, 0.95], [0.022, 0.95], [0.005, 1.04], [-0.005, 1.04]], 0.022, [], m.metal);
      break;
    }
    case 'rod':
    case 'rod_tele':
    case 'rod_bait':
    case 'rod_fortune':
    case 'pearl_rod': {
      const col = id === 'rod_tele' ? 0x3f7fd1 : id === 'rod_bait' ? 0x8e5bd6 : id === 'rod_fortune' ? 0xe2a400 : id === 'pearl_rod' ? 0x6fc4c1 : 0xb07a45;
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
      (bob.userData.ink as THREE.Object3D).scale.y = 1.2;
      const cap = b.add(new THREE.SphereGeometry(0.03, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon({ color: 0xffffff }, 0.3), 0, 1.075, 0.38);
      // while fishing the cast line runs from the tip instead of this short dangling one
      // (outlines included: left on their own they showed as a black ball by the rod)
      b.g.userData.dangle = [line, bob, bob.userData.ink, cap, cap.userData.ink];
      const tip = new THREE.Object3D();
      tip.position.set(0, 1.235, 0);
      b.g.add(tip);
      b.g.userData.tip = tip;
      if (id === 'rod_fortune') b.add(new THREE.SphereGeometry(0.03, 8, 6), toon({ color: 0x4caf50 }, 0.4), 0.04, 0.2, 0.03);
      // a pearl set in the reel
      if (id === 'pearl_rod') b.add(new THREE.SphereGeometry(0.026, 10, 8), toon({ color: 0xf6efe6 }, 0.8), 0.075, 0.14, 0);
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

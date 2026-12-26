// What people hold: the guns are models of their own (tools/remake_guns.mjs), the tools and
// throwables are built here from rounded boxes and cylinders, all with the toon shading and ink
// outline of the characters. Grip at the origin, a gun's barrel along +z, y up; sizes in world
// units (a player is 1.25 tall).

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { outline } from './hatkit';
import type { InkOpts } from './ink';
import { getModel, hasAsset } from './models';
import { outlineMat, toon } from './toon';

const GUNS = new Set(['crossbow', 'pistol', 'auto_pistol', 'shotgun', 'auto_shotgun', 'assault', 'smg', 'semi_rifle', 'modern_rifle', 'burst_rifle', 'machinegun', 'sniper']);

export function hasGunModel(id: string): boolean {
  return GUNS.has(id);
}

let mats: Record<string, THREE.Material> | null = null;
let gunInk: THREE.Material | null = null;
function M() {
  if (!mats) {
    mats = {
      steel: toon({ color: 0x3a404c }, 0.5),
      dark: toon({ color: 0x23272f }, 0.45),
      metal: toon({ color: 0x8a93a3 }, 0.6),
    };
  }
  return mats;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function rbox(w: number, h: number, d: number): THREE.BufferGeometry {
  const k = `b${w},${h},${d}`;
  let g = geoCache.get(k);
  if (!g) geoCache.set(k, (g = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.22)));
  return g;
}

/** how a part's outline is drawn, where the part does not say */
const PART: InkOpts = { back: 0.006, most: 0.01 };

class Builder {
  g = new THREE.Group();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, line: boolean | InkOpts = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    this.g.add(m);
    if (line) {
      const o = outline(geo, line === true ? PART : { ...PART, ...line });
      o.position.copy(m.position);
      o.rotation.copy(m.rotation);
      this.g.add(o);
      m.userData.ink = o; // its outline, to show, hide or scale along with it
    }
    return m;
  }
  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, line: boolean | InkOpts = true) {
    return this.add(rbox(w, h, d), mat, x, y, z, rx, ry, rz, line);
  }
  /** side-profile part (see profGeo) */
  prof(pts: [number, number][], t: number, holes: [number, number][][], mat: THREE.Material, x = 0, y = 0, z = 0, line: boolean | InkOpts = true) {
    return this.add(profGeo(pts, t, holes), mat, x, y, z, 0, 0, 0, line);
  }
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

// ---------------------------------------------------------------- tools and throwables
// Tool space: grip at the origin, handle running up +y to the working end.
// In the hand +y follows the forearm forward, so swings carry the tool along.

const TOOL_IDS = new Set(['hatchet', 'machete', 'chainsaw', 'pickaxe', 'obsidian_pickaxe', 'e_pickaxe', 'rod', 'rod_tele', 'rod_bait', 'rod_fortune', 'grenade', 'dynamite', 'big_grenade', 'c4']);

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
      b.box(0.144, 0.08, 0.1, m.dark, 0, 0.2, -0.04, 0, 0, 0, { back: 0.003 }); // engine cover
      for (let i = 0; i < 4; i++) b.add(rbox(0.15, 0.008, 0.06), m.steel, 0, 0.17 + i * 0.02, -0.04, 0, 0, 0, false); // cooling fins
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
      break;
    }
    case 'grenade':
    case 'big_grenade': {
      const big = id === 'big_grenade';
      const r = big ? 0.085 : 0.065;
      const body = b.add(new THREE.SphereGeometry(r, 14, 10), toon({ color: big ? 0xc0392b : 0x4e6b3a }, 0.4), 0, 0.05, 0, 0, 0, 0, { round: 'ball', back: 0 });
      body.scale.y = 1.15;
      (body.userData.ink as THREE.Object3D).scale.y = 1.15;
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
      b.box(0.15, 0.03, 0.13, toon({ color: 0x3b2b1f }, 0.2), 0, 0.08, 0.02, 0, 0, 0, { back: -0.004 }); // tape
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

/** A gun with its grip at the origin; null if it is none, or its model did not load. Notes: `long` (shot from the shoulder),
 *  `butt` (how far it goes back from the grip), and in its own space `fore` (where the left hand goes), `muzzle` and `port`
 *  (where shells leave). */
export function makeGun(id: string): THREE.Group | null {
  const key = `gun_${id}`;
  if (!GUNS.has(id) || !hasAsset(key)) return null;
  const { geometry, material } = getModel(key)!;
  const g = new THREE.Group();
  const body = new THREE.Mesh(geometry, gunMat(id, material as THREE.MeshToonMaterial));
  body.castShadow = true;
  g.add(body, new THREE.Mesh(geometry, (gunInk ??= outlineMat(0.008))));
  g.userData.long = id !== 'pistol' && id !== 'auto_pistol';
  g.userData.butt = -geometry.boundingBox!.min.z;
  for (const at of ['fore', 'muzzle', 'port']) g.userData[at] = new THREE.Vector3(...(material.userData[at] as [number, number, number]));
  return g;
}

/** A gun's own picture, but never see-through: what is in the hands stays when the camera comes close. */
const gunMats = new Map<string, THREE.Material>();
function gunMat(id: string, { map }: THREE.MeshToonMaterial): THREE.Material {
  let m = gunMats.get(id);
  if (!m) gunMats.set(id, (m = toon({ map }, 0.3)));
  return m;
}

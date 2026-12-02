// What a character wears: hats on the head bone and backpacks on the spine
// bone, built from simple shapes in the same toon style as the characters.
// The researcher model already has a round beanie, so every hat starts from a
// crown that covers it (just above the eyes up to the top of the head).
//
// Sizes are in the rig's unit space (the whole model is 1 tall); the head
// bone sits at y 0.424, the beanie's cuff starts ~0.28 above it and its top
// is ~0.58 above it.

import * as THREE from 'three';
import { ITEMS } from '../../shared/data/items';
import { outlineMat, toon } from './toon';
import type { Rig } from './rig';

const BASE = 0.278; // hat band bottom, above the head bone (just over the eyes)
const ink = outlineMat(0.008);

type Parts = THREE.Group;

function mat(color: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}) {
  return toon({ color, ...extra }, 0.2);
}

/** Thin things (brims) are seen from both sides and get no ink hull (it swallowed them). */
function two(m: THREE.MeshToonMaterial): THREE.MeshToonMaterial {
  const c = m.clone();
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  c.side = THREE.DoubleSide;
  return c;
}

/** A shape with its ink outline. */
function add(g: Parts, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, outline = true): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  if (outline) mesh.add(new THREE.Mesh(geo, ink));
  g.add(mesh);
  return mesh;
}

/** The crown that hides the beanie: a straight band, then a dome. */
function crown(top = 0.33, r = 0.29, flatTop = false): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [new THREE.Vector2(r * 0.96, 0), new THREE.Vector2(r, 0.02), new THREE.Vector2(r, 0.1)];
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    const x = Math.cos(a) * r;
    const y = 0.1 + Math.sin(a) * (top - 0.1);
    pts.push(new THREE.Vector2(flatTop ? Math.min(r, x * 1.25 + 0.02) : x, flatTop ? Math.min(top, y * 1.04) : y));
  }
  pts.push(new THREE.Vector2(0.0001, top));
  const g = new THREE.LatheGeometry(pts, 28);
  g.scale(1, 1, 0.96);
  return g;
}

/** A flat ring brim (outer radius r), drooping (or curling up) at the edge. */
function brim(r: number, inner = 0.27, droop = 0, thick = 0.02): THREE.LatheGeometry {
  const pts = [new THREE.Vector2(inner, thick), new THREE.Vector2(r, thick - droop), new THREE.Vector2(r, -droop), new THREE.Vector2(inner, 0)];
  return new THREE.LatheGeometry(pts, 28);
}

/** A cap's visor: a half disc sticking out in front. */
function visor(len = 0.2, w = 0.25): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 0.025, 18, 1, false, -Math.PI / 2, Math.PI);
  g.scale(w, 1, len);
  return g;
}

function hatParts(id: string): Parts | null {
  const tint = ITEMS[id]?.tint ?? '#8a8a8a';
  const g = new THREE.Group();
  const main = mat(tint);
  const dark = mat(new THREE.Color(tint).multiplyScalar(0.62));
  switch (id) {
    case 'hat_fishing': {
      add(g, crown(0.32), main, 0, BASE);
      add(g, brim(0.4, 0.27, 0.07), two(main), 0, BASE + 0.02, 0, 0, 0, 0, false);
      add(g, new THREE.TorusGeometry(0.292, 0.018, 8, 28), dark, 0, BASE + 0.05, 0, Math.PI / 2);
      break;
    }
    case 'hat_farming': {
      // a wide straw hat
      const straw = mat('#e7c873');
      add(g, crown(0.3, 0.29), straw, 0, BASE);
      add(g, brim(0.5, 0.27, 0.035), two(straw), 0, BASE + 0.02, 0, 0, 0, 0, false);
      add(g, new THREE.TorusGeometry(0.293, 0.026, 8, 28), main, 0, BASE + 0.06, 0, Math.PI / 2);
      break;
    }
    case 'hat_hunting':
    case 'hat_speed': {
      add(g, crown(0.32), main, 0, BASE);
      add(g, visor(0.21, 0.24), id === 'hat_speed' ? dark : main, 0, BASE + 0.015, 0.2, 0.12);
      add(g, new THREE.SphereGeometry(0.035, 10, 8), dark, 0, BASE + 0.33, 0);
      if (id === 'hat_speed') {
        // little wings on the sides
        const wing = new THREE.ConeGeometry(0.07, 0.24, 3);
        const white = mat('#ffffff');
        add(g, wing, white, 0.3, BASE + 0.16, -0.04, 0.5, 0, -1.25);
        add(g, wing, white, -0.3, BASE + 0.16, -0.04, 0.5, 0, 1.25);
      } else {
        // ear flaps
        const flap = new THREE.BoxGeometry(0.06, 0.16, 0.16);
        add(g, flap, main, 0.27, BASE - 0.02, -0.01, 0, 0, 0.12);
        add(g, flap, main, -0.27, BASE - 0.02, -0.01, 0, 0, -0.12);
      }
      break;
    }
    case 'hat_lumberjack': {
      add(g, crown(0.33), main, 0, BASE);
      add(g, new THREE.TorusGeometry(0.295, 0.03, 8, 28), mat('#2f2a26'), 0, BASE + 0.05, 0, Math.PI / 2);
      const flap = new THREE.BoxGeometry(0.06, 0.2, 0.18);
      add(g, flap, dark, 0.275, BASE - 0.04, 0, 0, 0, 0.1);
      add(g, flap, dark, -0.275, BASE - 0.04, 0, 0, 0, -0.1);
      add(g, new THREE.SphereGeometry(0.06, 10, 8), dark, 0, BASE + 0.35, 0);
      break;
    }
    case 'hat_combat':
    case 'hat_mining': {
      add(g, crown(0.34, 0.305), main, 0, BASE - 0.005);
      add(g, brim(0.34, 0.29, 0.01, 0.025), two(dark), 0, BASE, 0, 0, 0, 0, false);
      if (id === 'hat_mining') {
        // the lamp
        add(g, new THREE.CylinderGeometry(0.06, 0.07, 0.06, 14), mat('#555555'), 0, BASE + 0.12, 0.29, Math.PI / 2);
        add(g, new THREE.CircleGeometry(0.05, 14), new THREE.MeshBasicMaterial({ color: 0xfff6b0 }), 0, BASE + 0.12, 0.322, 0, 0, 0, false);
      } else {
        add(g, new THREE.TorusGeometry(0.3, 0.02, 6, 28), mat('#3b4a24'), 0, BASE + 0.1, 0, Math.PI / 2);
      }
      break;
    }
    case 'hat_heavy': {
      const steel = mat('#6b7076');
      add(g, crown(0.36, 0.32), steel, 0, BASE - 0.02);
      add(g, brim(0.35, 0.3, 0.02, 0.03), two(mat('#4a4e53')), 0, BASE - 0.02, 0, 0, 0, 0, false);
      // a visor bar and bolts
      add(g, new THREE.BoxGeometry(0.34, 0.05, 0.06), mat('#3a3d40'), 0, BASE + 0.08, 0.29);
      for (const sx of [-1, 1]) add(g, new THREE.SphereGeometry(0.03, 8, 6), mat('#9aa0a6'), sx * 0.31, BASE + 0.1, 0.05);
      break;
    }
    case 'hat_strawberry': {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const y = t * 0.4;
        const x = 0.3 * Math.sin(Math.PI * (0.5 + 0.5 * t)) ** 0.7 + (t < 0.2 ? 0 : 0);
        pts.push(new THREE.Vector2(Math.max(0.0001, t < 0.25 ? 0.3 : x), y));
      }
      const berry = new THREE.LatheGeometry(pts, 24);
      add(g, berry, main, 0, BASE);
      const seed = new THREE.SphereGeometry(0.012, 6, 4);
      const ym = mat('#ffe36b');
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4;
        const h = 0.06 + ((i * 37) % 10) / 10 * 0.24;
        const rr = h < 0.1 ? 0.3 : 0.3 * Math.sin(Math.PI * (0.5 + 0.5 * (h / 0.4))) ** 0.7;
        add(g, seed, ym, Math.cos(a) * rr * 1.01, BASE + h, Math.sin(a) * rr * 1.01, 0, 0, 0, false);
      }
      const leaf = new THREE.ConeGeometry(0.06, 0.16, 4);
      const green = mat('#3f9b3a');
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(g, leaf, green, Math.cos(a) * 0.07, BASE + 0.41, Math.sin(a) * 0.07, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
      }
      add(g, new THREE.CylinderGeometry(0.015, 0.02, 0.08, 6), green, 0, BASE + 0.45, 0);
      break;
    }
    case 'hat_merchant': {
      // a top hat
      add(g, new THREE.CylinderGeometry(0.285, 0.29, 0.4, 24), main, 0, BASE + 0.2);
      add(g, new THREE.CylinderGeometry(0.286, 0.286, 0.002, 24), main, 0, BASE + 0.4);
      add(g, brim(0.42, 0.28, -0.03, 0.025), two(main), 0, BASE, 0, 0, 0, 0, false);
      add(g, new THREE.CylinderGeometry(0.293, 0.293, 0.07, 24, 1, true), mat('#d9b54a'), 0, BASE + 0.07);
      break;
    }
    case 'hat_navigator': {
      // a captain's cap: white crown, dark band, black visor, gold badge
      add(g, crown(0.34, 0.3, true), mat('#f4f1ea'), 0, BASE);
      add(g, new THREE.CylinderGeometry(0.302, 0.3, 0.09, 24, 1, true), main, 0, BASE + 0.05);
      add(g, visor(0.18, 0.23), mat('#1f2328'), 0, BASE + 0.01, 0.21, 0.25);
      add(g, new THREE.SphereGeometry(0.04, 10, 8), mat('#e2b13c'), 0, BASE + 0.1, 0.3);
      break;
    }
    case 'hat_lucky': {
      // a pirate's tricorn
      add(g, crown(0.3), main, 0, BASE);
      const tri = brim(0.44, 0.27, -0.1, 0.025);
      tri.scale(1, 1, 0.85);
      add(g, tri, two(dark), 0, BASE + 0.03, 0, 0, 0, 0, false);
      add(g, new THREE.SphereGeometry(0.05, 10, 8), mat('#f2f2f2'), 0, BASE + 0.17, 0.27);
      break;
    }
    case 'hat_chef': {
      const white = mat('#fbfbf8');
      add(g, new THREE.CylinderGeometry(0.29, 0.285, 0.22, 24), white, 0, BASE + 0.11);
      const puff = new THREE.SphereGeometry(0.3, 18, 12);
      puff.scale(1, 0.72, 1);
      add(g, puff, white, 0, BASE + 0.34, 0);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(g, new THREE.SphereGeometry(0.13, 12, 8), white, Math.cos(a) * 0.2, BASE + 0.33, Math.sin(a) * 0.2, 0, 0, 0, false);
      }
      break;
    }
    default:
      if (!ITEMS[id]) return null;
      add(g, crown(0.32), main, 0, BASE);
  }
  return g;
}

function backParts(id: string): Parts | null {
  const g = new THREE.Group();
  if (id === 'backpack_hike') {
    const body = mat('#d9772b');
    add(g, new THREE.BoxGeometry(0.32, 0.3, 0.14), body, 0, 0.05, -0.26);
    add(g, new THREE.BoxGeometry(0.24, 0.1, 0.05), mat('#a95518'), 0, -0.02, -0.345);
    // a rolled mat on top and two straps
    add(g, new THREE.CylinderGeometry(0.06, 0.06, 0.38, 12), mat('#3d7fb3'), 0, 0.24, -0.25, 0, 0, Math.PI / 2);
    const strap = new THREE.BoxGeometry(0.04, 0.26, 0.03);
    add(g, strap, mat('#6b3d1c'), 0.1, 0.05, -0.18, 0, 0, 0, false);
    add(g, strap, mat('#6b3d1c'), -0.1, 0.05, -0.18, 0, 0, 0, false);
    return g;
  }
  if (id === 'ghost_bag') {
    const m = mat('#cbb6ff', { transparent: true, opacity: 0.82 });
    const bag = new THREE.SphereGeometry(0.18, 16, 12);
    bag.scale(1, 1.05, 0.7);
    add(g, bag, m, 0, 0.06, -0.28);
    const eye = new THREE.SphereGeometry(0.025, 8, 6);
    const black = mat('#1d1830');
    add(g, eye, black, 0.06, 0.1, -0.395, 0, 0, 0, false);
    add(g, eye, black, -0.06, 0.1, -0.395, 0, 0, 0, false);
    return g;
  }
  return null;
}

// built once per item; characters get light copies that share the shapes
const cache = new Map<string, Parts | null>();
function made(key: string, build: () => Parts | null): Parts | null {
  if (!cache.has(key)) cache.set(key, build());
  const src = cache.get(key);
  return src ? src.clone() : null;
}

export interface Worn {
  key: string;
  parts: THREE.Object3D[];
}

/**
 * Put on what the snapshot says ('hat|back'), replacing what was worn before.
 * Only bipeds wear things.
 */
export function wear(rig: Rig, key: string, prev?: Worn): Worn {
  for (const o of prev?.parts ?? []) o.removeFromParent();
  const out: Worn = { key, parts: [] };
  if (rig.kind !== 'biped' || !key) return out;
  const [hat, back] = key.split('|');
  if (hat) {
    const g = made('hat:' + hat, () => hatParts(hat));
    if (g) {
      rig.b[3].add(g);
      out.parts.push(g);
    }
  }
  if (back) {
    const g = made('back:' + back, () => backParts(back));
    if (g) {
      rig.b[2].add(g);
      out.parts.push(g);
    }
  }
  return out;
}

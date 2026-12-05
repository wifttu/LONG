// What a character wears: hats on the head bone and backpacks on the spine
// bone, built from simple shapes in the same toon style as the characters.
//
// Every player model already wears a beanie, so a hat has to cover it. To
// keep hats from looking oversized, each crown is built from the shape of
// that model's own beanie (measured once from its mesh): only a little bigger
// all round, narrowing towards the top just as the beanie does. Its lower edge
// runs like the beanie's cuff, higher over the eyes and lower at the back, and
// brims stay narrow so the face is not hidden.
//
// Sizes are in the rig's unit space (the whole model is 1 tall), measured
// from the head bone.

import * as THREE from 'three';
import { ITEMS } from '../../shared/data/items';
import { outlineMat, toon } from './toon';
import type { Rig } from './rig';

/** the crown's lower edge over the eyes and at the back of the head */
const FRONT = 0.305;
const BACK = 0.245;
/** the lower edge at the sides (the crown is built level at this height and its edge tilted) */
const BASE = (FRONT + BACK) / 2;
/** how much bigger than the beanie a crown is (the ink line adds a little more) */
const ROOM = 0.012;
const ink = outlineMat(0.008);

type Parts = THREE.Group;

/**
 * The crown that fits a model's beanie (head-bone space): straight up to `yb`,
 * then a rounded dome to `top`, of the shape (1 - t^p)^(1/p). The dome is the
 * least full one that still covers everything on the beanie, its stalk too.
 */
interface HeadFit {
  key: string;
  /** the middle of the head front to back */
  zc: number;
  /** crown radius at the band */
  r: number;
  yb: number;
  top: number;
  p: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// the default researcher's beanie, for models that cannot be measured
const FALLBACK: HeadFit = { key: 'fallback', zc: 0, r: 0.282, yb: 0.38, top: 0.6, p: 2 };

/** The crown's radius at a height (radius r at the band, shaped by p). */
function domeR(r: number, yb: number, top: number, p: number, y: number): number {
  if (y <= yb) return r;
  const t = Math.min(1, (y - yb) / (top - yb));
  return r * Math.pow(Math.max(0, 1 - Math.pow(t, p)), 1 / p);
}

const fits = new Map<string, HeadFit>();

/** Measure the beanie of a rig's model: its widest band and how it narrows to the top. */
function headFit(rig: Rig): HeadFit {
  const geo = rig.body.geometry;
  const known = fits.get(geo.uuid);
  if (known) return known;
  const pos = geo.attributes.position;
  // the head bone's height in the model (rest pose)
  const neck = rig.b[0].position.y + rig.restY + rig.b[2].position.y + rig.b[3].position.y;
  const Y0 = 0.3; // above the face; below this the band keeps its width
  const STEP = 0.02;
  let zmin = Infinity;
  let zmax = -Infinity;
  let top = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) - neck;
    if (y < Y0) continue;
    top = Math.max(top, y);
    if (y < 0.42) {
      zmin = Math.min(zmin, pos.getZ(i));
      zmax = Math.max(zmax, pos.getZ(i));
    }
  }
  let fit = FALLBACK;
  if (top > 0.45 && Number.isFinite(zmin)) {
    const zc = (zmin + zmax) / 2;
    const n = Math.ceil((top - Y0) / STEP);
    const raw = new Array<number>(n).fill(0);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) - neck;
      if (y < Y0) continue;
      const x = pos.getX(i);
      const z = pos.getZ(i) - zc;
      // ear muffs and headphones stick out at the sides low down: the hat sits over them, not round them
      const side = Math.abs(Math.atan2(Math.abs(x), z) - Math.PI / 2) < 0.45;
      if (side && y < 0.42) continue;
      const k = Math.min(n - 1, Math.floor((y - Y0) / STEP));
      raw[k] = Math.max(raw[k], Math.hypot(x, z));
    }
    // never wider higher up than lower down
    for (let k = n - 2; k >= 0; k--) raw[k] = Math.max(raw[k], raw[k + 1]);
    const r = raw[0] + ROOM;
    // the band runs up while the beanie is (nearly) its full width
    let kb = 0;
    while (kb + 1 < n && raw[kb + 1] >= raw[0] * 0.96) kb++;
    const yb = Y0 + (kb + 1) * STEP;
    // each slice must fit inside at its top edge; pick the slimmest dome that does
    let best: { p: number; top: number; score: number } | null = null;
    for (let p = 1.6; p <= 4.01; p += 0.1) {
      for (let tp = top + 0.008; tp <= top + 0.09; tp += 0.004) {
        let ok = true;
        for (let k = kb + 1; k < n && ok; k++) ok = domeR(r, yb, tp, p, Y0 + (k + 1) * STEP) >= raw[k] + ROOM;
        if (!ok) continue;
        let score = 0;
        for (let y = yb; y < tp; y += 0.01) score += domeR(r, yb, tp, p, y);
        score += (tp - top) * r * 4; // a taller hat looks bigger too
        if (!best || score < best.score) best = { p, top: tp, score };
        break; // higher tops at this p are only bigger
      }
    }
    if (best && r > 0.15 && r < 0.4) fit = { key: geo.uuid, zc, r, yb, top: best.top, p: best.p };
  }
  fits.set(geo.uuid, fit);
  return fit;
}

/** The crown's radius at a height (for bands and things stuck on it). */
function rAt(f: HeadFit, y: number): number {
  return domeR(f.r, f.yb, f.top, f.p, y);
}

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

/**
 * The crown over the beanie, following its shape. `room` makes it that much
 * bigger (helmets), `lift` raises the top (a pointier berry), a bigger `p`
 * gives a flatter, squarer top (a captain's cap).
 */
function crown(f: HeadFit, room = 0, lift = 0, p = f.p): THREE.LatheGeometry {
  const r = f.r + room;
  const top = f.top + lift + room * 0.6;
  const pts = [new THREE.Vector2(r - 0.012, BASE - 0.004), new THREE.Vector2(r, BASE + 0.012), new THREE.Vector2(r, f.yb)];
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const t = Math.sin(((i / steps) * Math.PI) / 2); // closer steps towards the top
    const y = f.yb + t * (top - f.yb);
    pts.push(new THREE.Vector2(i === steps ? 0.0001 : domeR(r, f.yb, top, Math.max(p, f.p), y), y));
  }
  return new THREE.LatheGeometry(pts, 32);
}

/** A flat ring brim (outer radius r), drooping (or curling up) at the edge. */
function brim(r: number, inner: number, droop = 0, thick = 0.02): THREE.LatheGeometry {
  const pts = [new THREE.Vector2(inner, thick), new THREE.Vector2(r, thick - droop), new THREE.Vector2(r, -droop), new THREE.Vector2(inner, 0)];
  return new THREE.LatheGeometry(pts, 32);
}

/** A cap's visor: a half disc sticking out in front. */
function visor(len: number, w: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 0.022, 18, 1, false, -Math.PI / 2, Math.PI);
  g.scale(w, 1, len);
  return g;
}

/** A band round the crown at height y. */
function band(f: HeadFit, y: number, tube: number, room = 0): THREE.TorusGeometry {
  return new THREE.TorusGeometry(rAt(f, y) + room + tube * 0.3, tube, 8, 32);
}

/**
 * Tilt the hat's lower edge like the beanie's cuff: up over the eyes, down at
 * the back of the head. Only the lower part moves; the top stays where the
 * beanie's top is. Shapes are baked so their ink lines follow.
 */
function tiltEdge(g: Parts, f: HeadFit) {
  const k = (FRONT - BACK) / (2 * f.r);
  for (const child of [...g.children]) {
    const mesh = child as THREE.Mesh;
    mesh.updateMatrix();
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setY(i, y + k * p.getZ(i) * (1 - smooth(BASE + 0.05, BASE + 0.18, y)));
    }
    geo.computeBoundingSphere();
    mesh.geometry = geo;
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);
    for (const c of mesh.children) (c as THREE.Mesh).geometry = geo;
  }
}

function hatParts(id: string, f: HeadFit): Parts | null {
  const tint = ITEMS[id]?.tint ?? '#8a8a8a';
  const g = new THREE.Group();
  const main = mat(tint);
  const dark = mat(new THREE.Color(tint).multiplyScalar(0.62));
  const R = f.r;
  const T = f.top;
  switch (id) {
    case 'hat_fishing': {
      // a bucket hat with a short soft brim
      add(g, crown(f), main);
      add(g, brim(R + 0.07, R - 0.012, 0.03, 0.018), two(main), 0, BASE + 0.008, 0, 0, 0, 0, false);
      add(g, band(f, BASE + 0.04, 0.014), dark, 0, BASE + 0.04, 0, Math.PI / 2);
      break;
    }
    case 'hat_farming': {
      // a straw hat
      const straw = mat('#e7c873');
      add(g, crown(f), straw);
      add(g, brim(R + 0.11, R - 0.012, 0.025, 0.018), two(straw), 0, BASE + 0.008, 0, 0, 0, 0, false);
      add(g, band(f, BASE + 0.045, 0.02), main, 0, BASE + 0.045, 0, Math.PI / 2);
      break;
    }
    case 'hat_hunting':
    case 'hat_speed': {
      add(g, crown(f), main);
      add(g, visor(0.13, R * 0.78), id === 'hat_speed' ? dark : main, 0, BASE + 0.01, R - 0.025, -0.08);
      add(g, new THREE.SphereGeometry(0.028, 10, 8), dark, 0, T - 0.004, 0);
      if (id === 'hat_speed') {
        // little wings on the sides
        const wing = new THREE.ConeGeometry(0.05, 0.17, 3);
        const white = mat('#ffffff');
        const y = BASE + 0.11;
        add(g, wing, white, rAt(f, y) + 0.02, y, -0.03, 0.5, 0, -1.25);
        add(g, wing, white, -rAt(f, y) - 0.02, y, -0.03, 0.5, 0, 1.25);
      } else {
        // ear flaps
        const flap = new THREE.BoxGeometry(0.04, 0.12, 0.12);
        add(g, flap, main, R - 0.004, BASE - 0.03, -0.01, 0, 0, 0.1);
        add(g, flap, main, -R + 0.004, BASE - 0.03, -0.01, 0, 0, -0.1);
      }
      break;
    }
    case 'hat_lumberjack': {
      add(g, crown(f), main);
      add(g, band(f, BASE + 0.04, 0.022), mat('#2f2a26'), 0, BASE + 0.04, 0, Math.PI / 2);
      const flap = new THREE.BoxGeometry(0.04, 0.14, 0.14);
      add(g, flap, dark, R - 0.004, BASE - 0.04, 0, 0, 0, 0.08);
      add(g, flap, dark, -R + 0.004, BASE - 0.04, 0, 0, 0, -0.08);
      add(g, new THREE.SphereGeometry(0.045, 10, 8), dark, 0, T, 0);
      break;
    }
    case 'hat_combat':
    case 'hat_mining': {
      add(g, crown(f, 0.016), main);
      add(g, brim(R + 0.045, R, 0.008, 0.022), two(dark), 0, BASE, 0, 0, 0, 0, false);
      if (id === 'hat_mining') {
        // the lamp
        const y = BASE + 0.1;
        add(g, new THREE.CylinderGeometry(0.045, 0.052, 0.05, 14), mat('#555555'), 0, y, rAt(f, y) + 0.03, Math.PI / 2);
        add(g, new THREE.CircleGeometry(0.038, 14), new THREE.MeshBasicMaterial({ color: 0xfff6b0 }), 0, y, rAt(f, y) + 0.056, 0, 0, 0, false);
      } else {
        add(g, band(f, BASE + 0.09, 0.014, 0.016), mat('#3b4a24'), 0, BASE + 0.09, 0, Math.PI / 2);
      }
      break;
    }
    case 'hat_heavy': {
      const steel = mat('#6b7076');
      add(g, crown(f, 0.024), steel);
      add(g, brim(R + 0.05, R + 0.006, 0.012, 0.026), two(mat('#4a4e53')), 0, BASE - 0.004, 0, 0, 0, 0, false);
      // a visor bar and bolts
      const y = BASE + 0.07;
      add(g, new THREE.BoxGeometry(R * 1.05, 0.042, 0.045), mat('#3a3d40'), 0, y, rAt(f, y) + 0.03);
      for (const sx of [-1, 1]) add(g, new THREE.SphereGeometry(0.024, 8, 6), mat('#9aa0a6'), sx * (rAt(f, y) + 0.026), y + 0.02, 0.04);
      break;
    }
    case 'hat_strawberry': {
      // the berry follows the head, a little rounder, its tip a little up
      add(g, crown(f, 0.008, 0.03), main);
      const seed = new THREE.SphereGeometry(0.011, 6, 4);
      const ym = mat('#ffe36b');
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4;
        const h = BASE + 0.03 + (((i * 37) % 10) / 10) * (T - BASE - 0.1);
        const rr = rAt(f, h) + 0.012;
        add(g, seed, ym, Math.cos(a) * rr, h, Math.sin(a) * rr, 0, 0, 0, false);
      }
      const leaf = new THREE.ConeGeometry(0.05, 0.13, 4);
      const green = mat('#3f9b3a');
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(g, leaf, green, Math.cos(a) * 0.06, T + 0.035, Math.sin(a) * 0.06, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
      }
      add(g, new THREE.CylinderGeometry(0.013, 0.018, 0.07, 6), green, 0, T + 0.07, 0);
      break;
    }
    case 'hat_merchant': {
      // a top hat, only as tall as it must be to cover the beanie
      const h = T + 0.012 - BASE;
      add(g, new THREE.CylinderGeometry(R - 0.004, R, h, 32), main, 0, BASE + h / 2);
      add(g, brim(R + 0.08, R - 0.012, -0.025, 0.022), two(main), 0, BASE, 0, 0, 0, 0, false);
      add(g, new THREE.CylinderGeometry(R + 0.004, R + 0.006, 0.05, 32, 1, true), mat('#d9b54a'), 0, BASE + 0.05);
      break;
    }
    case 'hat_navigator': {
      // a captain's cap: white crown with a squarer top, dark band, black visor, gold badge
      add(g, crown(f, 0.004, 0, 3.6), mat('#f4f1ea'));
      add(g, new THREE.CylinderGeometry(R + 0.008, R + 0.006, 0.075, 32, 1, true), main, 0, BASE + 0.045);
      add(g, visor(0.12, R * 0.74), mat('#1f2328'), 0, BASE + 0.012, R - 0.02, -0.04);
      add(g, new THREE.SphereGeometry(0.03, 10, 8), mat('#e2b13c'), 0, BASE + 0.05, R + 0.015);
      break;
    }
    case 'hat_lucky': {
      // a pirate's tricorn
      add(g, crown(f), main);
      const tri = brim(R + 0.09, R - 0.012, -0.06, 0.022);
      tri.scale(1, 1, 0.88);
      add(g, tri, two(dark), 0, BASE + 0.02, 0, 0, 0, 0, false);
      const y = BASE + 0.12;
      add(g, new THREE.SphereGeometry(0.038, 10, 8), mat('#f2f2f2'), 0, y, rAt(f, y) + 0.02);
      break;
    }
    case 'hat_chef': {
      const white = mat('#fbfbf8');
      add(g, new THREE.CylinderGeometry(R, R - 0.004, 0.13, 32), white, 0, BASE + 0.065);
      // the puff covers the rest of the beanie
      const pr = R + 0.03;
      const puff = new THREE.SphereGeometry(pr, 20, 12);
      puff.scale(1, 0.55, 1);
      const cy = Math.max(BASE + 0.2, T - pr * 0.55 + 0.06);
      add(g, puff, white, 0, cy, 0);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(g, new THREE.SphereGeometry(0.1, 12, 8), white, Math.cos(a) * pr * 0.62, cy + 0.02, Math.sin(a) * pr * 0.62, 0, 0, 0, false);
      }
      break;
    }
    default:
      if (!ITEMS[id]) return null;
      add(g, crown(f), main);
  }
  tiltEdge(g, f);
  const out = new THREE.Group();
  out.position.z = f.zc;
  out.add(g);
  return out;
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

/** how a backpack sits on the parts-made player: size, up, forward */
const BACK_FIT = { s: 0.85, y: 0.01, z: 0.06 };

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
  if (rig.kind !== 'biped') return out;
  const [hat, back] = key.split('|');
  // the parts-made player presses its hair flat under a hat (before the hat is fitted to the head)
  rig.chibi?.hatHair(!!hat);
  if (hat) {
    const f = headFit(rig);
    const g = made('hat:' + hat + ':' + f.key, () => hatParts(hat, f));
    if (g) {
      rig.b[3].add(g);
      out.parts.push(g);
    }
  }
  if (back) {
    const g = made('back:' + back, () => backParts(back));
    if (g) {
      // the parts-made player has a smaller, slimmer body
      if (rig.chibi) {
        g.scale.setScalar(BACK_FIT.s);
        g.position.set(0, BACK_FIT.y, BACK_FIT.z);
      }
      rig.b[2].add(g);
      out.parts.push(g);
    }
  }
  return out;
}

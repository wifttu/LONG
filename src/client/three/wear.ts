// What a character wears: hats on the head bone and backpacks on the spine
// bone, built from simple shapes in the same toon style as the characters.
//
// Each hat follows its item picture. It is drawn round a ball of radius 1
// that stands for the head as the hat meets it (the hair pressed flat under
// it, or a store character's hood or beanie), and is then stretched onto the
// character's own head: the ball becomes the ellipsoid that just holds that
// head, so one drawing fits every head. A hat is worn a little tipped back:
// its lower edge is a plane over the forehead in front and lower round the
// back, and the hat comes down outside the hair, so none sticks out of it.
//
// The store characters wear headwear of their own (beanies, hoods, a cap,
// headphones). Under a hat, whatever of it is above the hat's edge is pressed
// in to fit inside the hat, so nothing pokes through and the hat keeps its own
// size and shape.

import * as THREE from 'three';
import { ITEMS } from '../../shared/data/items';
import { HATS } from '../../shared/data/wardrobe';
import {
  CHIBI_FIT, Crown, type Fit, Hat, ROOM, SEG, TAU, V, type V3, anchor, ballR, band, blob, bow, brim, clover, cord, crownOf, daisy, deer, domePts, finish, fish, flap, flapAt, fleece, frame, holding, ink, laurel, mount, plate, poly, rimR, slab, smooth, sticker, visor, wings,
} from './hatkit';
import { faceOf, hatOf, neckOf as scarfOf, packOf } from './dress';
import { toon } from './toon';
import type { Rig } from './rig';

// ---------------------------------------------------------------- fitting

/**
 * The store characters' heads, measured from their models: the middle of the
 * ellipsoid (height from the feet, and front to back), its radii, the hat's
 * edge over the forehead and at the back, and how far below the edge their own
 * headwear is pressed in too (the bucket hat's brim, the cap's peak). The
 * edge goes over the eyes and glasses, and above the beanies' cuffs.
 */
const SKINS: Record<string, [number, number, number, number, number, number, number, number]> = {
  player_orange: [0.721, 0, 0.268, 0.28, 0.262, 0, -0.36, 0],
  player_pink: [0.72, 0, 0.255, 0.255, 0.25, 0.04, -0.2, 0],
  player_green: [0.78, 0, 0.24, 0.22, 0.24, -0.05, -0.41, 0.5],
  player_blue: [0.72, -0.01, 0.25, 0.245, 0.235, 0.33, -0.2, 0],
  player_purple: [0.72, -0.01, 0.26, 0.26, 0.24, 0.15, -0.23, 0],
  player_red: [0.74, -0.01, 0.265, 0.26, 0.27, 0.12, -0.31, 0.15],
  player_yellow: [0.697, -0.01, 0.262, 0.27, 0.25, 0.37, -0.22, 0],
  player_grey: [0.715, 0, 0.285, 0.28, 0.26, 0.36, -0.21, 0],
};

/** the head bone's height in a model (rest pose) */
const neckOf = (rig: Rig) => rig.b[0].position.y + rig.restY + rig.b[2].position.y + rig.b[3].position.y;

const fits = new Map<string, Fit>();

function fitFor(rig: Rig): Fit {
  if (rig.chibi) return CHIBI_FIT;
  const key = rig.model ?? 'unknown';
  let f = fits.get(key);
  if (f) return f;
  const neck = neckOf(rig);
  const s = SKINS[key];
  if (s) {
    f = { key, c: V(0, s[0] - neck, s[1]), r: V(s[2], s[3], s[4]), front: s[5], back: s[6], skirt: s[7] };
  } else {
    // a model not measured by hand: the box round its head
    const pos = rig.body.geometry.attributes.position;
    let lo = Infinity;
    let hi = -Infinity;
    let x = 0;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) - neck;
      if (y < 0.12) continue;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
      x = Math.max(x, Math.abs(pos.getX(i)));
      z0 = Math.min(z0, pos.getZ(i));
      z1 = Math.max(z1, pos.getZ(i));
    }
    const ok = Number.isFinite(lo) && hi - lo > 0.1;
    f = ok
      ? { key, c: V(0, (lo + hi) / 2, (z0 + z1) / 2), r: V(Math.min(0.3, x), (hi - lo) / 2, Math.min(0.3, (z1 - z0) / 2)), front: 0.2, back: -0.25, skirt: 0 }
      : { key, c: V(0, 0.3, 0), r: V(0.26, 0.26, 0.25), front: 0.2, back: -0.25, skirt: 0 };
  }
  fits.set(key, f);
  return f;
}

// ---------------------------------------------------------------- pressing a store character's headwear

const pressed = new Map<string, THREE.BufferGeometry>();
const plainOf = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** The model's shape with its own headwear pressed in under a hat that fits
 * like `f` (shared by every character of that look). Everything above the
 * hat's edge is brought inside the ball; within the skirt below it, nothing
 * stands out further than the hat's rim. */
function pressedShape(plain: THREE.BufferGeometry, f: Fit, neck: number): THREE.BufferGeometry {
  const key = plain.uuid + ':' + f.key;
  const hit = pressed.get(key);
  if (hit) return hit;
  const { tilt, E } = frame(f);
  const src = plain.attributes.position;
  const pos = new THREE.Float32BufferAttribute(new Float32Array(src.count * 3), 3);
  const cs = Math.cos(tilt);
  const sn = Math.sin(tilt);
  const RIM = 1 + ROOM;
  for (let i = 0; i < src.count; i++) {
    let x = src.getX(i);
    let y = src.getY(i);
    let z = src.getZ(i);
    // onto the ball, then upright in the hat's frame
    const ux = x / f.r.x;
    const uy = (y - neck - f.c.y) / f.r.y;
    const uz = (z - f.c.z) / f.r.z;
    const h = uy * cs - uz * sn;
    let qx = ux;
    let qz = uy * sn + uz * cs;
    const rho = Math.hypot(qx, qz);
    let lim = Infinity;
    let k = 1;
    let hh = h;
    if (h >= E) {
      hh = Math.min(h, 0.96);
      lim = Math.sqrt(Math.max(0, 1 - hh * hh)) * 0.97;
    } else if (f.skirt > 0 && h > E - f.skirt) {
      lim = Math.sqrt(Math.max(0, RIM * RIM - h * h)) * 0.98;
      k = smooth(E - f.skirt, E - f.skirt + 0.12, h);
    }
    if (rho > lim || hh !== h) {
      const s = rho > lim ? 1 - (1 - lim / rho) * k : 1;
      qx *= s;
      qz *= s;
      // back to the head
      const vy = hh * cs + qz * sn;
      const vz = -hh * sn + qz * cs;
      x = qx * f.r.x;
      y = vy * f.r.y + f.c.y + neck;
      z = vz * f.r.z + f.c.z;
    }
    pos.setXYZ(i, x, y, z);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(plain.attributes)) if (name !== 'position') g.setAttribute(name, attr);
  g.setAttribute('position', pos);
  if (plain.index) g.setIndex(plain.index);
  for (const gr of plain.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.boundingSphere = plain.boundingSphere?.clone() ?? null;
  g.boundingBox = plain.boundingBox?.clone() ?? null;
  pressed.set(key, g);
  plainOf.set(g, plain);
  return g;
}

/** Press a store character's own headwear in under a hat (or let it out again). */
function pressHeadwear(rig: Rig, f: Fit | null) {
  const cur = rig.body.geometry;
  const plain = plainOf.get(cur) ?? cur;
  const next = f ? pressedShape(plain, f, neckOf(rig)) : plain;
  if (next === cur) return;
  // the body and its outline share the shape (an emote's flat-eyed outline follows the body when it ends)
  for (const m of rig.root.children) {
    const sm = m as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.geometry === cur) sm.geometry = next;
  }
}

// ---------------------------------------------------------------- the hats

/** two colours across the crown: the front panels and the rest */
const twoTone = (front: string, rest: string, wd = 1.0) => (p: V3) => (Math.abs(Math.atan2(p.x, p.z)) < wd ? front : rest);

/** a baseball cap's crown with its seams and button */
function capCrown(h: Hat, front: string, rest: string, seam: string) {
  const cr = crownOf(domePts(rimR(ROOM, h.E), h.E, 1 + ROOM + 0.02, 2.05), ROOM);
  h.add(cr.geo(), twoTone(front, rest));
  for (const th of [1.05, -1.05, 2.1, -2.1, Math.PI]) {
    const pts: V3[] = [];
    for (let s = cr.sAt(h.E + 0.04); s < cr.length - 0.06; s += 0.08) pts.push(cr.point(th, s, 0.006));
    h.add(cord(pts, 0.012), seam, 'bare');
  }
  return cr;
}

function hatParts(id: string, E: number): Hat | null {
  const h = new Hat(E);
  switch (id) {
    case 'hat_fishing': {
      // a yellow bucket hat: straight-ish sides, a soft flat top, a brim sloping down all
      // round, eyelets on the sides and a little fish on the front
      const r0 = rimR(0.07, E);
      const top = Math.max(1.13, E + 1.0);
      const cr = crownOf([[r0, E], [r0 * 0.985, E + 0.25], [0.93, top - 0.17], [0.88, top - 0.05], [0.76, top], [0.4, top + 0.01], [0, top + 0.012]], 0.07);
      h.add(cr.geo(), '#f5c443');
      h.add(band(cr, 0.03, 0.14, 0.012), '#dfa62c');
      h.add(brim(r0 - 0.04, E + 0.03, () => 0.43, 0.24, 0.055), (p) => (Math.hypot(p.x, p.z) > r0 + 0.3 ? '#f7cc52' : '#f2bd3c'));
      // stitching round the brim
      const st: V3[] = [];
      for (let i = 0; i < 64; i++) {
        const th = (i / 64) * TAU;
        const r = r0 + 0.27;
        st.push(V(Math.sin(th) * r, E + 0.03 - 0.24 * (0.31 / 0.43) ** 1.5 + 0.012, Math.cos(th) * r));
      }
      h.add(cord(st, 0.008, true, 96), '#d49a26', 'bare');
      for (const k of [-1, 1]) for (const d of [-0.17, 0.17]) {
        const ring = new THREE.TorusGeometry(0.035, 0.014, 6, 14);
        h.add(mount(ring, cr, k * (Math.PI / 2 + d), cr.sAt(E + 0.6), 0.004), '#8a6a3a', 'bare');
        h.add(mount(blob(0.024, 1, 1, 0.3), cr, k * (Math.PI / 2 + d), cr.sAt(E + 0.6), 0), '#4a3418', 'bare');
      }
      sticker(h, cr, 0, cr.sAt(E + 0.42), fish(), '#5d8fb6', '#2f4f6e', 0.012, 1.13, 1.35);
      h.add(mount(blob(0.02, 1, 1, 0.5), cr, 0.14, cr.sAt(E + 0.45), 0.04), '#1d2a36', 'bare');
      return h;
    }
    case 'hat_farming': {
      // a straw sun hat with a wide wavy brim, a green ribbon, a bow and a daisy
      const r0 = rimR(0.06, E);
      const cr = crownOf(domePts(r0, E, Math.max(1.16, E + 1.0), 2.4), 0.06);
      const straw = (p: V3) => {
        const r = Math.hypot(p.x, p.z);
        const w = Math.sin((p.y + r * 0.35) * 70) > 0.55 ? '#d9b15f' : '#efcd7c';
        return w;
      };
      h.add(cr.geo(), straw);
      h.add(brim(r0 - 0.05, E + 0.03, () => 0.62, 0.17, 0.05, (th) => 0.05 * Math.cos(th) ** 2, 0.04, 15), (p) => (Math.sin(Math.hypot(p.x, p.z) * 52) > 0.5 ? '#dcb463' : '#f2d184'));
      const s0 = cr.sAt(E + 0.05);
      const s1 = cr.sAt(E + 0.24);
      h.add(band(cr, s0, s1, 0.03), '#5e8f35');
      const sb = (s0 + s1) / 2;
      h.add(mount(bow(2.1), cr, 0.62, sb, 0.05), '#5e8f35');
      const [petals, mid] = daisy(1.9);
      h.add(mount(petals, cr, 0.3, sb + 0.05, 0.1), '#fbf7ee', 'bare');
      h.add(mount(mid, cr, 0.3, sb + 0.05, 0.12), '#f0c030', 'bare');
      return h;
    }
    case 'hat_hunting': {
      // an orange cap with brown sides and peak, a deer on the front and ear flaps folded up
      const cr = capCrown(h, '#f08a45', '#6e3a24', '#4a2414');
      h.add(visor(rimR(ROOM, E) - 0.06, E + 0.04, 1.02, 0.62, 0.28, 0.16), '#6e3a24');
      h.add(mount(blob(0.075, 1, 0.55, 1), cr, 0, cr.length - 0.01, 0.01), '#f08a45', 'bare');
      sticker(h, cr, 0, cr.sAt(E + 0.36), deer(), '#5a2a16', null, 0, 1, 1.3);
      for (const k of [-1, 1]) h.add(flap(k * Math.PI * 0.5, 0.32, E + 0.08, E - 0.3, ROOM, 0.035, 0.9), '#6e3a24');
      return h;
    }
    case 'hat_speed': {
      // a white and navy cap, a navy peak with a pale stripe, gold wings on the front
      const cr = capCrown(h, '#f3efe6', '#3b4170', '#2b3056');
      const r0 = rimR(ROOM, E) - 0.06;
      h.add(visor(r0, E + 0.04, 1.02, 0.64, 0.28, 0.16), (p) => {
        const th = Math.atan2(p.x, p.z);
        const k = Math.sqrt(Math.max(0, 1 - (th / 1.02) ** 2)) ** 0.7;
        const v = (Math.hypot(p.x, p.z) - r0) / (0.64 * k + 0.001);
        return v > 0.55 && v < 0.75 ? '#cfe4f2' : '#3b4170';
      });
      h.add(mount(blob(0.075, 1, 0.55, 1), cr, 0, cr.length - 0.01, 0.01), '#3b4170', 'bare');
      sticker(h, cr, 0, cr.sAt(E + 0.42), wings(), '#e6b740', '#a8781e', 0.012, 1.1, 1.4);
      return h;
    }
    case 'hat_lumberjack': {
      // a tartan trapper: fleece folded up over the forehead, ear flaps lined with
      // fleece and leather straps hanging from them
      const cr = crownOf(domePts(rimR(0.09, E), E, 1.12, 2.1), 0.09);
      h.add(cr.geo(), '#ffffff', 'plaid');
      const fl: V3[] = [];
      for (let i = 0; i <= 12; i++) {
        const th = -1.35 + (i / 12) * 2.7;
        fl.push(V(Math.sin(th) * (rimR(0.09, E) + 0.06), E + 0.14 + 0.02 * Math.cos(th * 2), Math.cos(th) * (rimR(0.09, E) + 0.06)));
      }
      h.add(fleece(fl, 0.13), '#f2e2c4');
      for (const k of [-1, 1]) {
        const th = k * Math.PI * 0.5;
        const y0 = E + 0.12;
        const y1 = E - 0.82;
        h.add(flap(th, 0.5, y0, y1, 0.11, 0.06, 0.5), '#ffffff', 'plaid');
        // the fleece lining shows round its edge: down one side, round the bottom, up the other
        const edge: V3[] = [];
        for (let i = 0; i <= 10; i++) edge.push(flapAt(th, 0.5, y0, y1, 0.13, 0.5, 0, 0.25 + 0.75 * (i / 10) ** 0.8));
        for (let i = 9; i >= 0; i--) edge.push(flapAt(th, 0.5, y0, y1, 0.13, 0.5, 1, 0.25 + 0.75 * (i / 10) ** 0.8));
        h.add(fleece(edge, 0.05), '#f2e2c4');
        // a strap with a buckle
        const sy = y1 - 0.02;
        const r = ballR(sy, 0.11) + 0.04;
        const st = [V(Math.sin(th) * r, sy + 0.04, Math.cos(th) * r), V(Math.sin(th + k * 0.05) * (r + 0.01), sy - 0.14, Math.cos(th + k * 0.05) * (r + 0.01)), V(Math.sin(th + k * 0.08) * (r + 0.015), sy - 0.26, Math.cos(th + k * 0.08) * (r + 0.015))];
        h.add(cord(st, 0.03), '#6b3d22');
        h.add(new THREE.TorusGeometry(0.04, 0.012, 6, 12).rotateY(th).translate(st[2].x, st[2].y - 0.02, st[2].z), '#c9c2b2', 'bare');
      }
      return h;
    }
    case 'hat_combat': {
      // an olive patrol cap: upright sides, a flat top, a short peak, eyelets
      const r0 = rimR(0.06, E);
      // the sides lean in a little toward the flat top, so it reads as a cap, not a box
      const top = Math.max(1.08, E + 0.86);
      const cr = crownOf([[r0, E], [r0 - 0.005, E + 0.24], [r0 - 0.05, top - 0.1], [r0 - 0.075, top - 0.025], [r0 - 0.15, top], [0, top]], 0.06);
      h.add(cr.geo(), (p) => (p.y > top - 0.02 ? '#7c8743' : '#717c3c'));
      const s0 = cr.sAt(E + 0.02);
      const s1 = cr.sAt(E + 0.26);
      h.add(band(cr, s0, s1, 0.014), '#606b30');
      const st: V3[] = [];
      for (let i = 0; i < 64; i++) st.push(cr.point((i / 64) * TAU, s1 - 0.03, 0.02));
      h.add(cord(st, 0.007, true, 96), '#4a5222', 'bare');
      h.add(visor(r0 - 0.05, E + 0.05, 0.98, 0.44, 0.32, 0.12), '#5f6a30');
      for (const k of [-1, 1]) for (const d of [-0.16, 0.16]) {
        h.add(mount(new THREE.TorusGeometry(0.032, 0.012, 6, 14), cr, k * (Math.PI / 2 + d), cr.sAt(E + 0.58), 0.004), '#c4be9e', 'bare');
        h.add(mount(blob(0.022, 1, 1, 0.3), cr, k * (Math.PI / 2 + d), cr.sAt(E + 0.58), 0), '#2e3318', 'bare');
      }
      return h;
    }
    case 'hat_mining': {
      // a yellow hard hat with a ridge over the top, a peak, a strap with a buckle and a lamp
      const r0 = rimR(0.1, E);
      const cr = crownOf(domePts(r0, E, 1.2, 2.15), 0.1, 0.06);
      h.add(cr.geo(), (p) => (p.y > 0.75 && Math.abs(p.x) < 0.3 ? '#f8c641' : '#f6ba2c'));
      const ridge: V3[] = [];
      for (let s = cr.sAt(E + 0.2); s <= cr.length; s += 0.08) ridge.push(cr.point(0, s, 0.02));
      for (let s = cr.length - 0.08; s >= cr.sAt(E + 0.2); s -= 0.08) ridge.push(cr.point(Math.PI, s, 0.02));
      h.add(cord(ridge, 0.045, false, 64).scale(1, 1, 1), '#f7c23d');
      h.add(brim(r0 - 0.05, E + 0.03, (th) => 0.12 + 0.17 * Math.max(0, Math.cos(th)) ** 2, 0.05, 0.06), '#eaa922');
      const s0 = cr.sAt(E + 0.16);
      const s1 = cr.sAt(E + 0.31);
      h.add(band(cr, s0, s1, 0.025), '#5c3a22');
      const sm = (s0 + s1) / 2;
      const lamp = new THREE.CylinderGeometry(0.15, 0.17, 0.15, 20).rotateX(Math.PI / 2).translate(0, 0, 0.075);
      h.add(mount(lamp, cr, 0, sm, 0.02), '#5c5854');
      h.add(mount(new THREE.TorusGeometry(0.15, 0.028, 8, 20).translate(0, 0, 0.15), cr, 0, sm, 0.02), '#8d8984');
      h.add(mount(new THREE.CircleGeometry(0.13, 20).translate(0, 0, 0.156), cr, 0, sm, 0.02), '#fff4c4', 'glow');
      const buckle = plate([poly([[-0.07, -0.06], [0.07, -0.06], [0.07, 0.06], [-0.07, 0.06]])], 0.02);
      h.add(mount(buckle, cr, 1.95, sm, 0.03), '#c9c9c2', 'bare');
      h.add(mount(plate([poly([[-0.045, -0.035], [0.045, -0.035], [0.045, 0.035], [-0.045, 0.035]])], 0.02), cr, 1.95, sm, 0.04), '#5c3a22', 'bare');
      return h;
    }
    case 'hat_heavy': {
      // a steel helmet: a crest over the top, a brow band with rivets, round bosses at
      // the sides and cheek guards down past the cheeks
      const r0 = rimR(0.1, E);
      const cr = crownOf(domePts(r0, E, 1.16, 2.1), 0.1, 0.06);
      h.add(cr.geo(), (p) => (p.y > 0.6 && p.z > 0.2 ? '#a4aab1' : '#8f959d'));
      const crest: V3[] = [];
      for (let s = cr.sAt(E + 0.22); s <= cr.length; s += 0.08) crest.push(cr.point(0, s, 0.02));
      for (let s = cr.length - 0.08; s >= cr.sAt(E + 0.22); s -= 0.08) crest.push(cr.point(Math.PI, s, 0.02));
      h.add(cord(crest, 0.05, false, 64), '#b8bdc4');
      const s1 = cr.sAt(E + 0.2);
      h.add(band(cr, 0, s1, 0.045), '#62686f');
      for (let i = 0; i < 12; i++) h.add(mount(blob(0.026), cr, (i / 12) * TAU, s1 * 0.55, 0.045), '#cdd1d6', 'bare');
      for (const k of [-1, 1]) {
        h.add(slab(10, 12, (u, v) => {
          const t = k * (0.8 + u * 1.05);
          const y = E + 0.08 - v * (0.72 - 0.22 * u) ;
          const r = ballR(y, 0.12) + 0.02;
          return V(Math.sin(t) * r, y, Math.cos(t) * r);
        }, 0.05), '#878d95');
        h.add(mount(new THREE.CylinderGeometry(0.16, 0.17, 0.05, 20).rotateX(Math.PI / 2), cr, k * Math.PI * 0.5, s1 * 0.5, 0.06), '#6e747b');
        h.add(mount(blob(0.05, 1, 1, 0.6), cr, k * Math.PI * 0.5, s1 * 0.5, 0.1), '#cdd1d6', 'bare');
      }
      return h;
    }
    case 'hat_strawberry': {
      // a strawberry: a red dome with seeds, a crown of leaves and a stalk on top, a
      // white frill round the edge and a little white flower
      const r0 = rimR(0.08, E);
      const top = Math.max(1.2, E + 1.05);
      const cr = crownOf(domePts(r0, E, top, 2.3), 0.08);
      h.add(cr.geo(), (p) => (p.y > top - 0.25 ? '#e65550' : '#e04a45'));
      const seed = blob(0.04, 0.55, 1, 0.4, 8, 6);
      for (let i = 0; i < 40; i++) {
        const s = cr.sAt(E + 0.15) + ((i * 0.618) % 1) * (cr.sAt(top - 0.28) - cr.sAt(E + 0.15));
        h.add(mount(seed, cr, i * 2.39996, s, 0.004), '#f7d65c', 'bare');
      }
      for (let i = 0; i < 6; i++) {
        const th = (i / 6) * TAU + 0.3;
        h.add(slab(8, 10, (u, v) => {
          const w = 0.26 * Math.sin(Math.PI * Math.min(1, v * 1.1)) ** 0.6 * (1 - v * 0.3);
          const s = cr.length - 0.04 - v * 0.78;
          return cr.point(th + ((u * 2 - 1) * w) / Math.max(0.25, cr.at(s).r), s, 0.03 + 0.09 * v * (1 - v) + 0.04 * (u * 2 - 1) ** 2);
        }, 0.035), (p) => (Math.abs(Math.atan2(p.x, p.z) - Math.atan2(Math.sin(th), Math.cos(th))) < 0.05 ? '#38782b' : '#4f9c3b'));
      }
      h.add(cord([V(0, top - 0.02, 0), V(0.03, top + 0.12, 0.01), V(0.09, top + 0.24, 0.02)], 0.05), '#5a8a2a');
      h.add(brim(r0 - 0.04, E + 0.03, () => 0.24, 0.12, 0.035, () => 0, 0.0, 0), (p) => (Math.hypot(p.x, p.z) > r0 + 0.12 ? '#fbf4e8' : '#efe2cf'));
      // the ruffle: little waves along the frill's edge
      const ruf: V3[] = [];
      for (let i = 0; i < 120; i++) {
        const th = (i / 120) * TAU;
        const r = r0 + 0.2 + 0.03 * Math.sin(th * 22);
        ruf.push(V(Math.sin(th) * r, E + 0.03 - 0.12 * 0.83 ** 1.5 + 0.035 * Math.sin(th * 22 + 1.2), Math.cos(th) * r));
      }
      h.add(cord(ruf, 0.03, true, 240), '#fbf4e8', 'bare');
      const [petals, mid] = daisy(1.1, 5);
      h.add(mount(petals, cr, -0.55, cr.sAt(E + 0.22), 0.04), '#fbf7ee', 'bare');
      h.add(mount(mid, cr, -0.55, cr.sAt(E + 0.22), 0.055), '#f0c030', 'bare');
      return h;
    }
    case 'hat_merchant': {
      // a purple top hat: a crimson band, a bow with a red stone and a gold medal,
      // a white feather, a brim curling up at the sides with a gold edge
      const r0 = rimR(0.06, E);
      const top = Math.max(1.5, E + 1.38);
      const cr = crownOf([[r0, E], [r0 + 0.02, E + 0.4], [r0 + 0.07, top - 0.05], [r0 + 0.05, top], [0, top]], 0.06);
      h.add(cr.geo(), (p) => (p.y > top - 0.01 ? '#6b4980' : '#5c3c6e'));
      const curl = (th: number) => 0.17 * Math.sin(th) ** 2;
      const w = (th: number) => 0.36 - 0.06 * Math.sin(th) ** 2;
      h.add(brim(r0 - 0.04, E + 0.03, w, 0.02, 0.05, curl), '#5c3c6e');
      const gold: V3[] = [];
      for (let i = 0; i < 96; i++) {
        const th = (i / 96) * TAU;
        const r = r0 - 0.04 + w(th);
        gold.push(V(Math.sin(th) * r, E + 0.03 - 0.02 + curl(th), Math.cos(th) * r));
      }
      h.add(cord(gold, 0.022, true, 160), '#dfb145');
      const s0 = cr.sAt(E + 0.06);
      const s1 = cr.sAt(E + 0.33);
      h.add(band(cr, s0, s1, 0.02), '#8e2b4c');
      const sm = (s0 + s1) / 2;
      // the bow sits round to the side, so the medal hangs beside the face, not in front of it
      const tb = 0.95;
      h.add(mount(bow(2.0), cr, tb, sm, 0.05), '#aa2c3c');
      h.add(mount(new THREE.OctahedronGeometry(0.075).scale(0.8, 1.15, 0.55), cr, tb, sm + 0.01, 0.13), '#d8343a', 'bare');
      h.add(mount(new THREE.TorusGeometry(0.075, 0.016, 6, 16), cr, tb, sm + 0.01, 0.11), '#dfb145', 'bare');
      // the medal on a ribbon: from the bow down onto the brim, out along it and over its edge
      const tr = tb + 0.12;
      const out = (r: number, y: number) => V(Math.sin(tr) * r, y, Math.cos(tr) * r);
      const bp = cr.point(tr, sm - 0.06, 0.06);
      const rb = r0 - 0.04 + w(tr);
      const yb = (r: number) => {
        const v = (r - (r0 - 0.04)) / w(tr);
        return E + 0.03 - 0.02 * v ** 1.5 + curl(tr) * v * v + 0.04;
      };
      const rr = Math.hypot(bp.x, bp.z);
      const path = [bp, out(rr + 0.03, yb(rr + 0.03) + 0.03), out((rr + rb) / 2, yb((rr + rb) / 2) + 0.005), out(rb - 0.02, yb(rb - 0.02)), out(rb + 0.035, yb(rb) - 0.08), out(rb + 0.03, yb(rb) - 0.17)];
      h.add(cord(path, 0.018, false, 40), '#aa2c3c', 'bare');
      const mc = out(rb + 0.03, yb(rb) - 0.25);
      const md = new THREE.CylinderGeometry(0.095, 0.095, 0.03, 20).rotateX(Math.PI / 2).rotateY(tr);
      h.add(md.translate(mc.x, mc.y, mc.z), '#dfb145');
      // the feather, tucked into the band behind the bow and curling up and back
      const th0 = 1.3;
      const spine = (t: number) => {
        const th = th0 + t * 0.9;
        const r = r0 + 0.1 + 0.25 * t * t;
        return V(Math.sin(th) * r, E + 0.2 + Math.sin(t * 1.4) * 1.2, Math.cos(th) * r);
      };
      h.add(slab(14, 4, (u, v) => {
        const p = spine(u);
        const d = V().subVectors(spine(Math.min(1, u + 0.02)), spine(Math.max(0, u - 0.02))).normalize();
        const out = V(p.x, 0, p.z).normalize();
        const side = V().crossVectors(d, out).normalize();
        const wd = 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.08)) ** 0.5 * (0.4 + 0.6 * u);
        return p.addScaledVector(side, (v * 2 - 1) * wd).addScaledVector(out, 0.03 * Math.sin(v * Math.PI));
      }, 0.018), (p) => (p.y > E + 0.6 ? '#f4ecdf' : '#e8dcc8'));
      h.add(cord([0, 0.25, 0.5, 0.75, 1].map((t) => spine(t).add(V(0, 0, 0))), 0.012), '#c9bfae', 'bare');
      return h;
    }
    case 'hat_navigator': {
      // a captain's cap: a navy band, a wide white top, a black peak with gold leaves,
      // a gold cord across the front and a gold anchor in a laurel
      const r0 = rimR(0.05, E);
      const bandTop = E + 0.34;
      const bc = crownOf([[r0, E], [r0 + 0.01, bandTop], [r0 - 0.2, bandTop + 0.02], [0, bandTop + 0.03]], 0.05, 0.04);
      h.add(bc.geo(), '#2c3458');
      const top = Math.max(1.12, E + 0.85);
      const tc = new Crown(holding([[r0 - 0.02, bandTop - 0.02], [1.14, bandTop + 0.08], [1.26, bandTop + 0.2], [1.27, bandTop + 0.3], [1.2, top - 0.08], [1.05, top - 0.01], [0.7, top], [0, top + 0.01]], 0.05));
      h.add(tc.geo(), (p) => (p.y > top - 0.05 ? '#fbf9f3' : '#f2eee5'));
      h.add(visor(r0 - 0.06, E + 0.05, 0.98, 0.52, 0.42, 0.1, 0.06), '#1d2027');
      // gold leaves along the peak
      for (const k of [-1, 1]) for (let i = 0; i < 5; i++) {
        const th = k * (0.12 + i * 0.15);
        const r = r0 + 0.22 + 0.06 * Math.cos(i);
        const y = E + 0.05 - (r - r0 + 0.06) * 0.42 + 0.035;
        h.add(blob(0.045, 1, 0.3, 0.45).rotateY(th + k * 0.6).translate(Math.sin(th) * r, y, Math.cos(th) * r), '#e2b13c', 'bare');
      }
      // the gold cord and its two buttons
      const cd: V3[] = [];
      for (let i = 0; i <= 16; i++) {
        const th = -1.1 + (i / 16) * 2.2;
        cd.push(V(Math.sin(th) * (r0 + 0.04), E + 0.14 + 0.02 * Math.cos(th * 1.4), Math.cos(th) * (r0 + 0.04)));
      }
      h.add(cord(cd, 0.032), '#e2b13c');
      h.add(cord(cd.map((p) => p.clone().add(V(0, 0.05, 0))), 0.026), '#c99a2e');
      for (const k of [-1, 1]) h.add(mount(blob(0.045, 1, 1, 0.6), bc, k * 1.12, bc.sAt(E + 0.16), 0.03), '#e2b13c', 'bare');
      const sB = tc.sAt(bandTop + 0.22);
      sticker(h, tc, 0, sB, [...anchor(), ...laurel(0.2, 5, 0.04)], '#e2b13c', '#7a5a18', 0.01, 1.06);
      return h;
    }
    case 'hat_lucky': {
      // a red bandana tied at the back: a pale stripe near its edge, a four-leaf clover
      const cr = crownOf(domePts(rimR(0.035, E), E, 1.05, 2), 0.035, 0.035);
      h.add(cr.geo(), (p) => (p.y > 0.7 ? '#b23d42' : '#a8353a'));
      h.add(band(cr, cr.sAt(E + 0.08), cr.sAt(E + 0.15), 0.008), '#f1dcc0');
      sticker(h, cr, -0.42, cr.sAt(E + 0.5), clover(), '#5ea54b', '#2f5a28', 0.012, 1.1, 2.0);
      // the knot and its two ends
      const th = Math.PI + 0.42;
      const kp = cr.point(th, cr.sAt(E + 0.1), 0.06);
      h.add(blob(0.13, 1, 0.8, 0.8).translate(kp.x, kp.y, kp.z), '#9c3036');
      const out = V(kp.x, 0, kp.z).normalize();
      const side = V().crossVectors(V(0, 1, 0), out);
      for (const [a, len, twist] of [[-0.65, 0.5, 0.5], [0.55, 0.42, -0.4]]) {
        h.add(slab(8, 3, (u, v) => {
          const dir = V(0, -1, 0).addScaledVector(side, a).addScaledVector(out, 0.35).normalize();
          const p = kp.clone().addScaledVector(dir, u * len).addScaledVector(out, u * u * 0.12);
          const wd = 0.11 * (1 - u * 0.45);
          const across = side.clone().applyAxisAngle(dir, twist * u).multiplyScalar((v * 2 - 1) * wd);
          return p.add(across);
        }, 0.03), '#a8353a');
      }
      return h;
    }
    case 'hat_polar': {
      // a white fur hat from polar bear pelts: a soft dome, a thick fur roll round the
      // edge and two round bear ears with grey-pink insides
      const r0 = rimR(0.1, E);
      const top = Math.max(1.12, E + 0.92);
      const cr = crownOf(domePts(r0, E, top, 2.2), 0.1);
      h.add(cr.geo(), (p) => (p.y > top - 0.3 ? '#f7f5ef' : '#efebe1'));
      const roll: V3[] = [];
      for (let i = 0; i < 48; i++) {
        const th = (i / 48) * TAU;
        roll.push(V(Math.sin(th) * (r0 + 0.07), E + 0.07, Math.cos(th) * (r0 + 0.07)));
      }
      h.add(fleece(roll, 0.12, true), '#fbfaf6');
      for (const k of [-1, 1]) {
        const p = cr.point(k * 0.95, cr.sAt(top - 0.2), 0.02);
        h.add(blob(0.17, 1, 0.95, 0.5).translate(p.x, p.y + 0.09, p.z), '#f3f0e8');
        h.add(blob(0.095, 1, 0.9, 0.3).translate(p.x, p.y + 0.08, p.z + 0.075), '#d5c2bc', 'bare');
      }
      return h;
    }
    case 'hat_chef': {
      // a chef's hat: a pleated white band and a big soft puff on top
      const r0 = rimR(0.06, E);
      const bandTop = E + 0.36;
      const pleat = (th: number) => 1 + 0.025 * Math.cos(th * 22);
      h.add(slab(SEG * 2, 4, (u, v) => {
        const th = u * TAU;
        const r = (r0 + v * 0.03) * pleat(th);
        return V(Math.sin(th) * r, E + v * (bandTop - E), Math.cos(th) * r);
      }, 0.03, true), (p) => (Math.cos(Math.atan2(p.x, p.z) * 22) < -0.6 ? '#e7e2d6' : '#fbfaf6'));
      // kept close to the head: a modest puff, not a balloon (it read as too big on store characters)
      const top = Math.max(1.22, bandTop + 0.74);
      const puff = holding([[r0 - 0.02, bandTop - 0.04], [r0 + 0.1, bandTop + 0.05], [1.1, bandTop + 0.17], [1.15, bandTop + 0.33], [1.1, top - 0.24], [0.94, top - 0.07], [0.6, top - 0.01], [0, top]], 0.06);
      const pc = new Crown(puff);
      h.add(slab(SEG * 2, 20, (u, v) => {
        const th = u * TAU;
        const a = pc.at(v * pc.length);
        const k = 1 + 0.07 * Math.cos(th * 7) * Math.sin(Math.PI * Math.min(1, v * 1.25)) ** 0.8;
        return V(Math.sin(th) * a.r * k, a.y + 0.04 * Math.cos(th * 7) * smooth(0.6, 1, v), Math.cos(th) * a.r * k);
      }, 0.04, true), (p) => (Math.cos(Math.atan2(p.x, p.z) * 7) < -0.7 ? '#ebe6da' : '#fbfaf6'));
      return h;
    }
    default:
      if (!ITEMS[id]) return null;
      h.add(crownOf(domePts(rimR(ROOM, E), E, 1 + ROOM, 2), ROOM).geo(), ITEMS[id].tint ?? '#8a8a8a');
      return h;
  }
}

/** A hat made for a head that fits like f. */
function buildHat(id: string, f: Fit): THREE.Group | null {
  const { E, m } = frame(f);
  const h = hatParts(id, E);
  return h ? finish(h, m) : null;
}

// ---------------------------------------------------------------- backpacks

const add = (g: THREE.Group, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, outline = true, extra: THREE.MeshToonMaterialParameters = {}) => {
  const mesh = new THREE.Mesh(geo, toon({ color, ...extra }, 0.2));
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  if (outline) mesh.add(new THREE.Mesh(geo, ink));
  g.add(mesh);
};

function backParts(id: string): THREE.Group | null {
  const g = new THREE.Group();
  if (id === 'backpack_hike') {
    add(g, new THREE.BoxGeometry(0.32, 0.3, 0.14), '#d9772b', 0, 0.05, -0.26);
    add(g, new THREE.BoxGeometry(0.24, 0.1, 0.05), '#a95518', 0, -0.02, -0.345);
    // a rolled mat on top and two straps
    add(g, new THREE.CylinderGeometry(0.06, 0.06, 0.38, 12), '#3d7fb3', 0, 0.24, -0.25, 0, 0, Math.PI / 2);
    const strap = new THREE.BoxGeometry(0.04, 0.26, 0.03);
    add(g, strap, '#6b3d1c', 0.1, 0.05, -0.18, 0, 0, 0, false);
    add(g, strap, '#6b3d1c', -0.1, 0.05, -0.18, 0, 0, 0, false);
    return g;
  }
  if (id === 'deer_pack') {
    // deer hide sewn over a frame of old wood: a spotted pack, a darker flap, two side poles
    add(g, new THREE.BoxGeometry(0.3, 0.32, 0.15), '#9a6a43', 0, 0.05, -0.27);
    add(g, new THREE.BoxGeometry(0.31, 0.11, 0.16), '#7d5233', 0, 0.17, -0.27);
    const spot = new THREE.SphereGeometry(0.022, 8, 6);
    spot.scale(1, 1, 0.3);
    for (const [sx, sy] of [[-0.08, 0.04], [0.06, 0.01], [0.0, -0.05], [0.09, -0.06], [-0.06, -0.05], [-0.1, 0.1], [0.04, 0.1]]) add(g, spot, '#f1e3c8', sx, sy + 0.03, -0.348, 0, 0, 0, false);
    const pole = new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8);
    add(g, pole, '#6b4a30', 0.165, 0.06, -0.27, 0, 0, 0, false);
    add(g, pole, '#6b4a30', -0.165, 0.06, -0.27, 0, 0, 0, false);
    const strap = new THREE.BoxGeometry(0.04, 0.26, 0.03);
    add(g, strap, '#4e3220', 0.1, 0.05, -0.18, 0, 0, 0, false);
    add(g, strap, '#4e3220', -0.1, 0.05, -0.18, 0, 0, 0, false);
    return g;
  }
  if (id === 'ghost_bag') {
    const bag = new THREE.SphereGeometry(0.18, 16, 12);
    bag.scale(1, 1.05, 0.7);
    add(g, bag, '#cbb6ff', 0, 0.06, -0.28, 0, 0, 0, true, { transparent: true, opacity: 0.82 });
    const eye = new THREE.SphereGeometry(0.025, 8, 6);
    add(g, eye, '#1d1830', 0.06, 0.1, -0.395, 0, 0, 0, false);
    add(g, eye, '#1d1830', -0.06, 0.1, -0.395, 0, 0, 0, false);
    return g;
  }
  return null;
}

/** how a backpack sits on the parts-made player: size, up, forward */
const BACK_FIT = { s: 0.85, y: 0.01, z: 0.06 };

// built once per item (and head); characters get light copies that share the shapes
const cache = new Map<string, THREE.Group | null>();
function made(key: string, build: () => THREE.Group | null): THREE.Group | null {
  if (!cache.has(key)) cache.set(key, build());
  const src = cache.get(key);
  return src ? src.clone() : null;
}

export interface Worn {
  key: string;
  parts: THREE.Object3D[];
  /** how high the hat reaches above the feet (model units, standing still): emote effects float above it */
  top?: number;
}

/** the highest point of a hat, in its head bone's space */
const hatTops = new Map<string, number>();
function hatTop(key: string, g: THREE.Object3D): number {
  let top = hatTops.get(key);
  if (top === undefined) {
    top = -Infinity;
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      top = Math.max(top!, m.geometry.boundingBox!.max.y);
    });
    hatTops.set(key, top);
  }
  return top;
}

/**
 * Put on what the snapshot says ('hat|back'), replacing what was worn before.
 * Only bipeds wear things.
 */
export function wear(rig: Rig, key: string, prev?: Worn): Worn {
  for (const o of prev?.parts ?? []) o.removeFromParent();
  const out: Worn = { key, parts: [] };
  if (rig.kind !== 'biped') return out;
  const put = (o: THREE.Object3D | null, bone: number) => {
    if (!o) return;
    rig.b[bone].add(o);
    out.parts.push(o);
  };
  const [hatId, backId] = key.split('|');
  const f = fitFor(rig);
  const hat = hatId ? made('hat:' + hatId + ':' + f.key, () => buildHat(hatId, f)) : null;
  const back = backId ? made('back:' + backId, () => backParts(backId)) : null;
  // the parts-made player presses its hair flat under a hat; a store character its own headwear
  if (rig.chibi) rig.chibi.hatHair(!!hat);
  else pressHeadwear(rig, hat ? f : null);
  if (hat) {
    put(hat, 3);
    const top = neckOf(rig) + hatTop(hatId + ':' + f.key, hat);
    if (Number.isFinite(top)) out.top = top;
  }
  if (back) {
    // the parts-made player has a smaller, slimmer body
    if (rig.chibi) {
      back.scale.setScalar(BACK_FIT.s);
      back.position.set(0, BACK_FIT.y, BACK_FIT.z);
    }
    put(back, 2);
  }
  // what was picked in the wardrobe; a hat or a backpack found in the game goes in place of its own
  const look = rig.chibi?.look;
  if (!look) return out;
  if (!hat && look.hat) {
    const own = hatOf(look.hat, look.hatColor);
    put(own, 3);
    // (a hat that is a model may still be on its way: its height is known)
    if (own) out.top = neckOf(rig) + (HATS[look.hat].model?.top ?? hatTop(`own:${look.hat}`, own));
  }
  if (look.face) put(faceOf(look.face, look.faceColor, look.hairColor), 3);
  if (look.neck) put(scarfOf(look.neck, look.neckColor), 2);
  if (!back && look.pack) put(packOf(look.pack, look.packColor), 2);
  return out;
}

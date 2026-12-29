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
import { wearNote } from './models';
import { ITEMS } from '../../shared/data/items';
import { setOf } from '../../shared/data/sets';
import { FACES, HATS, NECKS, PACKS, wearId } from '../../shared/data/wardrobe';
import {
  CHIBI_FIT, Crown, type Fit, Hat, ROOM, SEG, TAU, V, type V3, anchor, ballR, band, blob, bow, brim, clover, cord, crownOf, curved, daisy, deer, domePts, ellipse, finish, fish, flap, flapAt, fleece, frame, holding, laurel, mount, picture, plate, poly, rimR, shadeWhole, slab, smooth, sticker, stroke, visor, visorAt, wings,
} from './hatkit';
import { SPINE, bagFlap, faceOf, type HatOver, hatOf, masks, neckOf as scarfOf, packOf } from './dress';
import { hatFlattens } from './chibi';
import { lined } from './ink';
import type { Rig } from './rig';
import { surf } from './shapes';
import { beatWings, moveParts } from './moving';
import { setFlow, thingFlow } from './wearfx';
import { rbox, roundRect } from './wearkit';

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
function capCrown(h: Hat, front: string, rest: string, seam: string, button: string) {
  const cr = crownOf(domePts(rimR(ROOM, h.E), h.E, 1 + ROOM + 0.02, 2.05), ROOM);
  h.add(cr.geo(), twoTone(front, rest));
  for (const th of [1.0, -1.0, 2.07, -2.07, Math.PI]) h.add(cr.seam(th, cr.sAt(h.E + 0.03), cr.length - 0.04, 0.013), seam, 'bare');
  h.add(blob(0.08, 1, 0.6, 1, 16, 10).translate(0, 1 + ROOM + 0.03, 0), button);
  return cr;
}

/** a round ridge over the top of a crown from front to back, its ends going into the crown at height y */
function overTop(cr: Crown, y: number, r: number): THREE.BufferGeometry {
  const s0 = cr.sAt(y);
  const N = 22;
  // how far along it (0: an end, 1: the top), and how far its middle is off the crown there (in r)
  const t = (i: number) => 1 - Math.abs(i / N - 1);
  const off = (i: number) => 0.4 - 1.6 * (1 - smooth(0, 0.16, t(i)));
  const at = (i: number, out: number) => cr.point(i < N ? 0 : Math.PI, s0 + (cr.length - s0) * t(i), out);
  const pts: V3[] = [];
  for (let i = 0; i <= 2 * N; i++) pts.push(at(i, r * off(i)));
  // where it comes up out of the crown it has a line along both sides
  const foot = surf(4 * N, 2, (u, v) => at(u * 2 * N, 0.002).add(V((1 - v * 2) * r * Math.sqrt(Math.max(0, 1 - off(u * 2 * N) ** 2)), 0, 0)), false);
  return lined(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 72, r, 10), { border: foot, within: true });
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
      h.add(cr.above(E + 0.03), '#f5c443');
      h.add(band(cr, cr.sAt(E + 0.077), cr.sAt(E + 0.16), 0.022, true), '#dfa62c');
      h.add(brim(r0 - 0.02, E + 0.03, () => 0.41, 0.24, 0.055), (p) => (Math.hypot(p.x, p.z) > r0 + 0.3 ? '#f7cc52' : '#f2bd3c'));
      // stitching round the brim
      const st: V3[] = [];
      for (let i = 0; i < 64; i++) {
        const th = (i / 64) * TAU;
        const r = r0 + 0.27;
        st.push(V(Math.sin(th) * r, E + 0.03 - 0.24 * (0.29 / 0.41) ** 1.5 + 0.008, Math.cos(th) * r));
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
      h.add(cr.above(E + 0.01), straw);
      // (the darker rings of the straw follow its waves)
      const rin = r0 - 0.005;
      h.add(brim(rin, E + 0.01, () => 0.575, 0.15, 0.05, (th) => 0.05 * Math.cos(th) ** 2, 0.04, 15), (p) => {
        const v = (Math.hypot(p.x, p.z) - rin) / (0.575 + 0.04 * Math.sin(Math.atan2(p.x, p.z) * 15));
        return Math.round(v * 6) % 2 ? '#e2bd6d' : '#f2d184';
      });
      const s0 = cr.sAt(E + 0.02);
      const s1 = cr.sAt(E + 0.23);
      h.add(band(cr, cr.sAt(E + 0.058), s1, 0.03, true), '#5e8f35');
      const sb = (s0 + s1) / 2;
      for (const g of bow(1.75)) h.add(mount(g, cr, 0.6, sb + 0.03, 0.055), '#5e8f35');
      const [petals, mid] = daisy(1.9);
      h.add(mount(petals, cr, 0.24, sb + 0.04, 0.05), '#fbf7ee', 'trim');
      h.add(mount(mid, cr, 0.24, sb + 0.04, 0.07), '#f0c030', 'bare');
      return h;
    }
    case 'hat_hunting': {
      // an orange cap with brown sides and peak, a deer on the front and ear flaps folded up
      const cr = capCrown(h, '#f08a45', '#6e3a24', '#54291a', '#f08a45');
      h.add(visor(rimR(ROOM, E) - 0.06, E + 0.04, 1.02, 0.62, 0.28, 0.16), '#6e3a24');
      sticker(h, cr, 0, cr.sAt(E + 0.36), deer(), '#5a2a16', null, 0, 1, 1.3);
      for (const k of [-1, 1]) h.add(flap(k * Math.PI * 0.5, 0.32, E + 0.08, E - 0.3, ROOM, 0.035, 0.9), '#6e3a24');
      return h;
    }
    case 'hat_speed': {
      // a white and navy cap, a navy peak with a pale stripe, gold wings on the front
      const cr = capCrown(h, '#f3efe6', '#3b4170', '#2b3056', '#3b4170');
      const r0 = rimR(ROOM, E) - 0.06;
      h.add(visor(r0, E + 0.04, 1.02, 0.64, 0.28, 0.16), (p) => {
        const th = Math.atan2(p.x, p.z);
        const k = Math.sqrt(Math.max(0, 1 - (th / 1.02) ** 2)) ** 0.7;
        const v = (Math.hypot(p.x, p.z) - r0) / (0.64 * k + 0.001);
        return v > 0.55 && v < 0.75 ? '#cfe4f2' : '#3b4170';
      });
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
        fl.push(V(Math.sin(th) * (rimR(0.09, E) + 0.06), E + 0.1 + 0.02 * Math.cos(th * 2), Math.cos(th) * (rimR(0.09, E) + 0.06)));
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
      h.add(cr.above(E + 0.01), '#f6ba2c');
      h.add(overTop(cr, E + 0.24, 0.05), '#f7c23d');
      h.add(brim(r0 - 0.005, E + 0.01, (th) => 0.085 + 0.17 * Math.max(0, Math.cos(th)) ** 2, 0.04, 0.06), '#eaa922');
      const s0 = cr.sAt(E + 0.16);
      const s1 = cr.sAt(E + 0.31);
      h.add(band(cr, s0, s1, 0.025), '#5c3a22');
      const sm = (s0 + s1) / 2;
      const lamp = new THREE.CylinderGeometry(0.15, 0.17, 0.15, 20).rotateX(Math.PI / 2).translate(0, 0, 0.075);
      h.add(mount(lamp, cr, 0, sm, 0.02), '#5c5854');
      h.add(mount(new THREE.TorusGeometry(0.15, 0.028, 10, 32).translate(0, 0, 0.15), cr, 0, sm, 0.02), '#8d8984', 'trim');
      h.add(mount(new THREE.CircleGeometry(0.135, 32).translate(0, 0, 0.156), cr, 0, sm, 0.02), '#fff4c4', 'glow');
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
      const s1 = cr.sAt(E + 0.2);
      h.add(cr.geo(SEG, s1 - 0.03), '#969ca4');
      h.add(overTop(cr, E + 0.12, 0.055), '#b8bdc4');
      h.add(band(cr, 0, s1, 0.045), '#62686f');
      for (let i = 0; i < 12; i++) h.add(mount(blob(0.026), cr, (i / 12) * TAU, s1 * 0.55, 0.045), '#cdd1d6', 'bare');
      for (const k of [-1, 1]) {
        h.add(slab(10, 12, (u, v) => {
          const t = k * (0.8 + u * 1.05);
          const y = E + 0.08 - v * (0.72 - 0.22 * u) ;
          // (its top is tucked in under the band)
          const r = ballR(y, 0.12) + 0.02 - 0.035 * (1 - smooth(0, 0.25, v));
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
      h.add(cr.above(E + 0.01), '#e04a45');
      // seeds all over it, as far from each other everywhere
      const seed = blob(0.04, 0.55, 1, 0.4, 10, 8);
      const [lo, hi] = [E + 0.17, top - 0.2];
      for (let i = 0; i < 44; i++) h.add(mount(seed, cr, i * 2.39996 + 0.5, cr.sAt(lo + (hi - lo) * ((i + 0.5) / 44)), 0.004), '#f7d65c', 'bare');
      for (let i = 0; i < 6; i++) {
        const th = (i / 6) * TAU + 0.3;
        h.add(slab(6, 14, (u, v) => {
          const w = Math.sin(Math.PI * (0.03 + v * 0.93)) ** 0.7 * (1 - v * 0.35);
          const s = cr.length - 0.04 - v * 0.74;
          return cr.point(th + ((u * 2 - 1) * 0.26 * w) / Math.max(0.25, cr.at(s).r), s, 0.03 + 0.09 * v * (1 - v) + 0.04 * (u * 2 - 1) ** 2 * w);
        }, 0.035), (p) => (Math.abs(Math.atan2(p.x, p.z) - Math.atan2(Math.sin(th), Math.cos(th))) < 0.05 ? '#38782b' : '#4f9c3b'));
      }
      h.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, top - 0.02, 0), V(0.03, top + 0.12, 0.01), V(0.09, top + 0.24, 0.02), V(0.095, top + 0.25, 0.021)]), 16, 0.05, 10), '#5a8a2a');
      h.add(blob(0.054, 1, 0.5, 1, 12, 8).translate(0.095, top + 0.25, 0.021), '#6d9c35');
      // a white frill round its edge, waved like a ruffle
      h.add(brim(r0 - 0.005, E + 0.01, () => 0.2, 0.1, 0.045, (th) => 0.026 * Math.sin(th * 18 + 1.2), 0.014, 18), (p) => (Math.sin(Math.atan2(p.x, p.z) * 18 + 1.2) < -0.3 ? '#eadfd0' : '#fbf4e8'));
      const [petals, mid] = daisy(1.1, 5);
      h.add(mount(petals, cr, -0.55, cr.sAt(E + 0.22), 0.04), '#fbf7ee', 'trim');
      h.add(mount(mid, cr, -0.55, cr.sAt(E + 0.22), 0.055), '#f0c030', 'bare');
      return h;
    }
    case 'hat_merchant': {
      // a purple top hat: a crimson band, a bow with a red stone and a gold medal,
      // a white feather, a brim curling up at the sides with a gold edge
      const r0 = rimR(0.06, E);
      const top = Math.max(1.5, E + 1.38);
      const cr = crownOf([[r0, E], [r0 + 0.02, E + 0.4], [r0 + 0.07, top - 0.05], [r0 + 0.05, top], [0, top]], 0.06);
      h.add(cr.above(E + 0.01), '#5c3c6e');
      const curl = (th: number) => 0.03 + 0.14 * Math.sin(th) ** 2;
      const w = (th: number) => 0.325 - 0.06 * Math.sin(th) ** 2;
      const rin = r0 - 0.005;
      h.add(brim(rin, E + 0.01, w, 0, 0.05, curl, 0, 0, true), '#5c3c6e');
      const gold: V3[] = [];
      for (let i = 0; i < 96; i++) {
        const th = (i / 96) * TAU;
        const r = rin + w(th);
        gold.push(V(Math.sin(th) * r, E + 0.01 - 0.02 + curl(th), Math.cos(th) * r));
      }
      h.add(cord(gold, 0.03, true, 160), '#dfb145');
      const s0 = cr.sAt(E + 0.02);
      const s1 = cr.sAt(E + 0.33);
      h.add(band(cr, cr.sAt(E + 0.06), s1, 0.02, true), '#8e2b4c');
      const sm = (s0 + s1) / 2;
      // the bow sits round to the side, so the medal hangs beside the face, not in front of it
      const tb = 0.95;
      for (const g of bow(1.9)) h.add(mount(g, cr, tb, sm, 0.05), '#aa2c3c');
      h.add(mount(blob(0.062, 1, 1, 0.6, 14, 10), cr, tb, sm + 0.01, 0.135), '#d8343a', 'bare');
      h.add(mount(new THREE.TorusGeometry(0.066, 0.017, 10, 24), cr, tb, sm + 0.01, 0.13), '#dfb145', 'trim');
      // the medal on a ribbon: from the bow down onto the brim, out along it and over its edge
      const tr = tb + 0.12;
      const out = (r: number, y: number) => V(Math.sin(tr) * r, y, Math.cos(tr) * r);
      const bp = cr.point(tr, sm - 0.06, 0.06);
      const rb = rin + w(tr);
      const yb = (r: number) => E + 0.01 + curl(tr) * ((r - rin) / w(tr)) ** 2 + 0.04;
      const rr = Math.hypot(bp.x, bp.z);
      const path = [bp, out(rr + 0.03, yb(rr + 0.03) + 0.03), out((rr + rb) / 2, yb((rr + rb) / 2) + 0.005), out(rb - 0.02, yb(rb - 0.02)), out(rb + 0.035, yb(rb) - 0.08), out(rb + 0.03, yb(rb) - 0.17)];
      h.add(cord(path, 0.018, false, 40), '#aa2c3c', 'bare');
      const mc = out(rb + 0.03, yb(rb) - 0.25);
      const md = new THREE.CylinderGeometry(0.095, 0.095, 0.03, 20).rotateX(Math.PI / 2).rotateY(tr);
      h.add(md.translate(mc.x, mc.y, mc.z), '#dfb145');
      // the feather, tucked into the band behind the bow and curling up and back
      const th0 = 1.3;
      const spine = (t: number) => {
        const th = th0 + t * 0.7;
        const r = r0 + 0.13 + 0.3 * t * t;
        return V(Math.sin(th) * r, E + 0.2 + Math.sin(t * 1.4) * 1.2, Math.cos(th) * r);
      };
      h.add(slab(14, 4, (u, v) => {
        const p = spine(u);
        const d = V().subVectors(spine(Math.min(1, u + 0.02)), spine(Math.max(0, u - 0.02))).normalize();
        // (turned half to the front: seen from there it is a feather too, not a sliver)
        const out = V(Math.sin(th0 * 0.45), 0, Math.cos(th0 * 0.45));
        const side = V().crossVectors(d, out).normalize();
        const wd = 0.2 * Math.sin(Math.PI * (0.04 + u * 0.93)) ** 0.5 * (0.4 + 0.6 * u);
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
      const peak = [r0 - 0.06, E + 0.05, 0.98, 0.52, 0.42, 0.1] as const;
      h.add(visor(...peak, 0.06), '#1d2027');
      // a little gold branch lying on it on either side
      for (const k of [-1, 1]) {
        const g = picture([
          ...stroke([[-0.2 * k, -0.012], [0, 0.012], [0.2 * k, 0]], 0.016),
          ...[-0.13, -0.05, 0.03, 0.11].flatMap((x) => [-1, 1].map((up) => ellipse(k * (x + 0.02), up * 0.034, 0.048, 0.021, k * up * 0.6))),
          ellipse(k * 0.21, 0, 0.045, 0.02),
        ], 0.03);
        const p = g.attributes.position;
        for (let j = 0; j < p.count; j++) {
          const q = visorAt(...peak, 0.5 + k * 0.2 + p.getX(j) / 2.6, 0.66 - p.getY(j) / 0.3);
          p.setXYZ(j, q.x, q.y + 0.068, q.z);
        }
        g.computeVertexNormals();
        h.add(g, '#e2b13c', 'bare');
      }
      // the gold cord and its two buttons
      const cd: V3[] = [];
      for (let i = 0; i <= 16; i++) {
        const th = -1.1 + (i / 16) * 2.2;
        cd.push(V(Math.sin(th) * (r0 + 0.04), E + 0.14 + 0.02 * Math.cos(th * 1.4), Math.cos(th) * (r0 + 0.04)));
      }
      h.add(cord(cd, 0.032), '#e2b13c');
      h.add(cord(cd.map((p) => p.clone().add(V(0, 0.05, 0))), 0.026), '#c99a2e');
      for (const k of [-1, 1]) h.add(mount(blob(0.045, 1, 1, 0.6), bc, k * 1.12, bc.sAt(E + 0.16), 0.03), '#e2b13c');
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
          // (it begins inside the knot)
          const wd = 0.11 * (1 - u * 0.45) * (0.5 + 0.5 * smooth(0, 0.3, u));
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
        roll.push(V(Math.sin(th) * (r0 + 0.09), E + 0.07, Math.cos(th) * (r0 + 0.09)));
      }
      h.add(fleece(roll, 0.12, true), '#fbfaf6');
      for (const k of [-1, 1]) {
        const p = cr.point(k * 0.95, cr.sAt(top - 0.2), 0.02);
        h.add(blob(0.17, 1, 0.95, 0.5, 20, 14).translate(p.x, p.y + 0.09, p.z), '#f3f0e8');
        h.add(blob(0.095, 1, 0.9, 0.3, 16, 10).translate(p.x, p.y + 0.085, p.z + 0.062), '#d5c2bc', 'bare');
      }
      return h;
    }
    case 'hat_chef': {
      // a chef's hat: a pleated white band and a big soft puff on top
      const r0 = rimR(0.06, E);
      const bandTop = E + 0.36;
      const n = SEG * 4;
      h.add(new THREE.CylinderGeometry(r0 + 0.03, r0, bandTop - E, n, 1, true).translate(0, (E + bandTop) / 2, 0), (p) => (Math.cos(Math.atan2(p.x, p.z) * 22) < -0.3 ? '#e4dfd2' : '#fbfaf6'), 'ink', { rims: [{ start: n + 1, count: n, up: -n - 1 }] });
      // kept close to the head: a modest puff, not a balloon (it read as too big on store characters)
      const top = Math.max(1.22, bandTop + 0.74);
      const puff = holding(curved([[r0 - 0.02, bandTop - 0.04], [r0 + 0.1, bandTop + 0.05], [1.1, bandTop + 0.17], [1.15, bandTop + 0.33], [1.1, top - 0.24], [0.94, top - 0.07], [0.6, top - 0.01], [0, top]], 6), 0.06);
      const pc = new Crown(puff);
      const pg = new THREE.LatheGeometry(puff.map(([r, y]) => new THREE.Vector2(r, y)), SEG * 2);
      const pp = pg.attributes.position;
      const q = V();
      for (let i = 0; i < pp.count; i++) {
        const v = pc.s[i % puff.length] / pc.length;
        q.fromBufferAttribute(pp, i);
        const fold = Math.cos(Math.atan2(q.x, q.z) * 7);
        // (the folds run out before its middle)
        const k = 1 + 0.055 * fold * Math.sin(Math.PI * Math.min(1, v * 1.25)) ** 0.8;
        pp.setXYZ(i, q.x * k, q.y + 0.004 * fold * smooth(0.55, 0.75, v) * (1 - smooth(0.75, 0.95, v)), q.z * k);
      }
      h.add(shadeWhole(pg), (p) => {
        if (p.y < bandTop + 0.05) return '#dcd6c8';
        return Math.cos(Math.atan2(p.x, p.z) * 7) < -0.7 && Math.hypot(p.x, p.z) > 0.3 ? '#ebe6da' : '#fbfaf6';
      });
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

/** A backpack's parts on the parts-made player (heights from the feet). None reaches up beside the neck: from the front nothing of it shows. */
function backParts(id: string): Hat | null {
  const h = new Hat(0);
  const z = -0.172;
  if (id === 'backpack_hike') {
    // an orange hiking pack: a lid with two straps, a pocket, a mat rolled up on top
    // (what is sunk into the bag has its line along its rounded edges: round its far end it would be inside the bag)
    h.add(rbox(0.23, 0.205, 0.106, 0.05).translate(0, 0.318, z), '#d9772b');
    const lid = new THREE.Shape();
    lid.moveTo(-0.117, -0.026);
    lid.lineTo(0.117, -0.026);
    lid.absarc(0.087, -0.004, 0.03, 0, Math.PI / 2);
    lid.absarc(-0.087, -0.004, 0.03, Math.PI / 2, Math.PI);
    h.add(new THREE.ExtrudeGeometry([lid], { depth: 0.108, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 5 }).translate(0, 0.402, z - 0.056), '#c9691f');
    h.add(rbox(0.162, 0.082, 0.05, 0.026).translate(0, 0.27, z - 0.066), '#a95518', 'ink', { border: new THREE.ShapeGeometry([roundRect(0.162, 0.082, 0.034)], 6).rotateY(Math.PI).translate(0, 0.27, z - 0.0545) });
    for (const k of [-1, 1]) {
      h.add(rbox(0.022, 0.1, 0.008, 0.006).translate(k * 0.058, 0.374, z - 0.0615), '#6b3d1c', 'bare');
      h.add(rbox(0.032, 0.024, 0.012, 0.007).translate(k * 0.058, 0.338, z - 0.0625), '#e0b04a', 'bare');
    }
    const [r, len] = [0.036, 0.19];
    const roll = (geo: THREE.BufferGeometry, x: number) => geo.rotateZ(Math.PI / 2).translate(x, 0.462, z - 0.008);
    h.add(roll(new THREE.CylinderGeometry(r, r, len, 28), 0), '#3d7fb3');
    for (const k of [-1, 1]) {
      h.add(roll(new THREE.TorusGeometry(r * 0.5, 0.0022, 6, 24).rotateX(Math.PI / 2), k * (len / 2 + 0.0005)), '#2c6290', 'bare');
      h.add(roll(new THREE.CylinderGeometry(r + 0.0025, r + 0.0025, 0.02, 28, 1, true), k * 0.058), '#6b3d1c', 'bare');
    }
    return h;
  }
  if (id === 'deer_pack') {
    // deer hide sewn over a frame of old wood: a spotted pack, a darker flap, two side poles
    h.add(rbox(0.215, 0.202, 0.1, 0.04).translate(0, 0.321, z), '#9a6a43'); // (clear of the flap over it)
    h.add(bagFlap(0.112, 0.4365, z, 0.17), '#7d5233');
    const spot = (x: number, y: number, r: number, out: number) => h.add(blob(r, 1, 0.9, 0.25, 14, 10).translate(x, y, z - out), '#f1e3c8', 'bare');
    for (const [x, y, r] of [[-0.066, 0.318, 0.015], [0.03, 0.326, 0.017], [-0.018, 0.282, 0.016], [0.072, 0.28, 0.014], [-0.072, 0.262, 0.012], [0.026, 0.25, 0.013]]) spot(x, y, r, 0.05);
    for (const [x, y] of [[-0.044, 0.398], [0.058, 0.39]]) spot(x, y, 0.014, 0.0595);
    for (const k of [-1, 1]) h.add(new THREE.CylinderGeometry(0.0125, 0.0135, 0.27, 14).translate(k * 0.119, 0.318, z + 0.012), '#6b4a30');
    return h;
  }
  if (id === 'ghost_bag') {
    // a round ghost of a bag, its two eyes looking back
    const [y, rx, ry, rz] = [0.334, 0.128, 0.126, 0.088];
    h.add(new THREE.SphereGeometry(1, 32, 22).scale(rx, ry, rz).translate(0, y, z - 0.014), '#c3b1f5');
    for (const k of [-1, 1]) {
      const [ex, ey] = [k * 0.044, 0.03];
      h.add(blob(0.0205, 0.9, 1.1, 0.5, 16, 12).translate(ex, y + ey, z - 0.014 - rz * Math.sqrt(1 - (ex / rx) ** 2 - (ey / ry) ** 2)), '#1d1830', 'bare');
    }
    return h;
  }
  return null;
}

/** A backpack for the spine bone; tall: for a store character, whose body is bigger. */
export function buildBack(id: string, tall: boolean): THREE.Group | null {
  const h = backParts(id);
  const m = new THREE.Matrix4().makeTranslation(0, -SPINE, 0);
  if (tall) m.premultiply(new THREE.Matrix4().compose(V(0, 0.048, -0.05), new THREE.Quaternion(), V(1.176, 1.176, 1.176)));
  return h ? finish(h, m) : null;
}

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
  /** how high what is on the back reaches (a flag, balloons): pictures leave room for it */
  over?: number;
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
 * Only bipeds wear things. still: for a picture (nothing flies about it).
 */
export function wear(rig: Rig, key: string, prev?: Worn, still = false): Worn {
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
  const tall = !rig.chibi;
  const back = backId ? made(`back:${backId}:${tall}`, () => buildBack(backId, tall)) : null;
  // the parts-made player presses its hair flat under a hat; a store character its own headwear
  if (rig.chibi) rig.chibi.wearing(!!hat, !!back);
  else pressHeadwear(rig, hat ? f : null);
  if (hat) {
    put(hat, 3);
    const top = neckOf(rig) + hatTop(hatId + ':' + f.key, hat);
    if (Number.isFinite(top)) out.top = top;
  }
  put(back, 2);
  // what was picked in the wardrobe; a hat or a backpack found in the game goes in place of its own
  const look = rig.chibi?.look;
  if (!look) return out;
  const dress = (o: THREE.Object3D | null, bone: number) => {
    if (o && !still) moveParts(o);
    put(o, bone);
  };
  const wardrobeHat = () => hatOf(look.hat, look.hatColor, masks(look.face));
  if (!hat && look.hat) {
    const own = wardrobeHat();
    dress(own, 3);
    // (a hat that is a model may still be on its way: its height is known)
    if (own) out.top = neckOf(rig) + (HATS[look.hat].model?.top ?? wearNote(`hat_${HATS[look.hat].id}`).top ?? hatTop(`own:${look.hat}`, own));
  }
  if (look.face) {
    const d = look.hat ? HATS[look.hat] : undefined;
    const over: HatOver | null = hat ? { id: `own:${hatId}`, hat: () => hat } : d ? { id: d.id, model: d.model && wearId('hat', d.id), hat: wardrobeHat } : null;
    dress(faceOf(look.face, look.faceColor, look.hairColor, hat ? 1 : !hatFlattens(look.hat) ? 0 : d?.model?.gaps ? 2 : 1, over), 3);
  }
  if (look.neck) dress(scarfOf(look.neck, look.neckColor), 2);
  if (!back && look.pack) {
    const own = packOf(look.pack, look.packColor, look.outfit), d = PACKS[look.pack];
    if (own && d.theme === 'wing' && !still) beatWings(own, d.id);
    if (own && !d.model) out.over = SPINE + hatTop(`pack:${look.pack}`, own);
    dress(own, 2);
  }
  if (still) return out;
  // what flies about it: from each legendary thing, and round the whole figure when it wears a whole set
  const from = (slot: 'hat' | 'face' | 'neck' | 'pack', list: typeof HATS) => {
    const d = list[look[slot]], k = look[`${slot}Color`];
    return d && look[slot] ? [[wearId(slot, d.id), k, d.colors[k] ?? d.colors[0]] as const] : [];
  };
  put(thingFlow([...(hat ? [] : from('hat', HATS)), ...from('face', FACES)], neckOf(rig)), 3);
  put(thingFlow([...from('neck', NECKS), ...(back ? [] : from('pack', PACKS))], SPINE), 2);
  const set = setOf(look);
  if (set) {
    const fx = setFlow(set.fx);
    rig.root.add(fx);
    out.parts.push(fx);
  }
  return out;
}

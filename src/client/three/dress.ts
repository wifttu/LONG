// The things picked in the wardrobe (wardrobe.ts), built from simple shapes in
// the character's own toon style: hats, glasses and other things on the face,
// scarves, backpacks. Hats are drawn round the ball that stands for the head,
// like the hats found in the game (wear.ts); the rest is drawn where it sits
// on the parts-made player. A few hats and backpacks are models of their own
// (wearmodel.ts) with their trinkets added here. Nothing on the back has a strap
// round the front of the body: the chest stays clear.

import * as THREE from 'three';
import { OUTFITS } from '../../shared/data/looks';
import { CLOTHES, FACES, HATS, NECKS, PACKS, wearId, type Wearable, type WearSlot } from '../../shared/data/wardrobe';
import { CAPE_MAKERS } from './capes';
import { clothesOver, clothesPieces } from './chibi';
import { lined, type InkOpts } from './ink';
import {
  CHIBI_FIT, Crown, Hat, SEG, TAU, V, ballR, band, blob, bowWing, brim, circle, cord, crownOf, curved, daisy, domePts, ellipse, finish, flap, fleece, frame,
  holding, hug, join, mount, outline, picture, plate, poly, rimR, slab, smooth, stroke, type Paint, type V3,
} from './hatkit';
import { FACE_THINGS } from './facethings';
import { HEAD_HATS, HEAD_THINGS } from './headthings';
import { NECK_THINGS } from './neckthings';
import { PACK_THINGS } from './packthings';
import { loadWear, wearReady } from './models';
import { fan, surf } from './shapes';
import { type Carry, type Lies, strapColor, straps } from './straps';
import { toon } from './toon';
import { roomUnder, tucked, untied, type Room } from './tuck';
import { atEye, behind, candyCane, type Colors, EYE_TH, EYE_Y, flip, GOLD, HC, Horn, HR, jingle, onHead, PI, rbox, roundRect, shade, sheet, star, strapRound, woolBall } from './wearkit';
import { wearModel } from './wearmodel';

// ---------------------------------------------------------------- shapes

/** A strap up over a crown, from arc length s0 at turn th to the same place on the other side: half: half its width, out(s): how far off the crown it lies. It has a line along both sides. */
function strap(cr: Crown, th: number, s0: number, half: number, out: (s: number) => number): THREE.BufferGeometry {
  const n = 48;
  const at = (u: number, x: number, lift: number) => {
    const s = cr.length - (cr.length - s0) * Math.abs(u * 2 - 1);
    const a = cr.at(Math.min(s, cr.length - 0.02));
    // (across it, it bends as the crown does)
    const p = cr.point(u < 0.5 ? th : th + PI, s, lift - (x * x * a.nr) / (2 * a.r));
    return p.add(V(Math.cos(th), 0, -Math.sin(th)).multiplyScalar(x));
  };
  const s = (u: number) => cr.length - (cr.length - s0) * Math.abs(u * 2 - 1);
  const face = surf(n, 4, (u, v) => at(u, (1 - v * 2) * half, out(s(u))), false);
  return lined(surf(n, 6, (u, v) => {
    const row = Math.round(v * 6);
    return at(u, (1 - Math.min(4, Math.max(0, row - 1)) / 2) * half, row === 0 || row === 6 ? -0.02 : out(s(u)));
  }, false), { border: face });
}

/** two round shining animal eyes on a hat */
function hatEyes(h: Hat, cr: Crown, th: number, s: number, size: number, color = '#1f1a1c') {
  for (const k of [-1, 1]) {
    h.add(mount(blob(size, 0.86, 1, 0.42, 16, 12), cr, k * th, s, 0.01), color, 'bare');
    h.add(mount(blob(size * 0.3, 1, 1, 0.5), cr, k * th - 0.045, s + size * 0.36, size * 0.36), '#ffffff', 'bare');
    h.add(mount(blob(size * 0.15, 1, 1, 0.5), cr, k * th + 0.05, s - size * 0.34, size * 0.36), '#ffffff', 'bare');
  }
}

/** how far out the outline of a ribbed thing is, where its ribs stand out to 1: with this many round it one is never far from its side */
const ribbed = (ribs: number) => (1 + Math.cos(PI / ribs)) / 2;

/** a knitted dome: fine ribs that run together at the top (its line goes round it as if it were smooth) */
function knitDome(cr: Crown, ribs: number, deep: number): THREE.BufferGeometry {
  return lined(surf(ribs * 5, 14, (u, v) => {
    const th = u * TAU;
    const a = cr.at(v * cr.length);
    const k = 1 + deep * Math.cos(th * ribs) * smooth(1, 0.8, v);
    return V(Math.sin(th) * a.r * k, a.y, Math.cos(th) * a.r * k);
  }), new Crown(cr.pts.map(([r, y]) => [r * (1 + deep) * ribbed(ribs), y])).geo().userData.ink);
}

/** A thick knitted cuff round a crown from height y0 to y1, standing `out` off it: it has a line along both its edges. */
function knitCuff(cr: Crown, ribs: number, y0: number, y1: number, out: number): THREE.BufferGeometry {
  const TOP = 10;
  // up the outside to its upper edge; its last row goes down inside it, into the crown
  const cuff = (nu: number, rows: number, rib?: (th: number) => number) => surf(nu, rows, (u, v) => {
    const th = u * TAU;
    const row = Math.min(TOP, Math.round(v * rows));
    const inside = v * rows > TOP + 0.5;
    const a = -0.35 * PI + (row / TOP) * 0.85 * PI;
    const y = (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.7 - (inside ? 0.07 : 0);
    // (the ribs run out towards its edges: those are even, and so is the line there)
    const off = inside ? -0.05 : out * (0.38 + 0.62 * Math.max(0, Math.cos(a)) ** 0.6) + 0.022 * (rib?.(th) ?? 1) * Math.max(0, Math.cos(a)) ** 2;
    const r = (cr.at(cr.sAt(Math.max(y, cr.pts[0][1]))).r + off) * (rib ? 1 : ribbed(ribs));
    return V(Math.sin(th) * r, y, Math.cos(th) * r);
  });
  const n = SEG * 2;
  return lined(cuff(ribs * 5, TOP + 1, (th) => Math.cos(th * ribs)), { like: lined(cuff(n, TOP), { rims: [{ start: 0, count: n, up: n }, { start: n * TOP, count: n, up: -n }] }) });
}

// ---------------------------------------------------------------- hats

const HAT_MAKERS: Record<string, (h: Hat, E: number, c: Colors) => void> = {
  beanie(h, E, c) {
    // a chunky knitted beanie, its cuff turned up, with a little leather label
    const cr = crownOf(domePts(rimR(0.07, E), E, 1.24, 2.25), 0.07);
    h.add(knitDome(cr, 22, 0.022), (p) => (p.y > 1.0 ? shade(c[0], 1.05) : c[0]));
    h.add(knitCuff(cr, 28, E - 0.1, E + 0.34, 0.12), c[1]);
    const lc = new Crown([[1.17, E], [1.17, E + 0.4]]);
    h.add(hug(plate([roundRect(0.26, 0.17, 0.03)], 0.03), lc, 0.42, 0.13, 0.015), '#8a5a34', 'bare');
    h.add(hug(plate([star(0.05, 0.022)], 0.012), lc, 0.42, 0.13, 0.047), '#f1dcb0', 'bare');
  },
  pompom(h, E, c) {
    // a bobble hat with a knitted pattern round it, ear flaps and braids
    const cr = crownOf(domePts(rimR(0.08, E), E, 1.2, 2.15), 0.08);
    h.add(knitDome(cr, 26, 0.01), c[0]);
    // the pattern: a zigzag between two lines, and dots above
    const N = 14;
    const s1 = cr.sAt(E + 0.3);
    const zig: V3[] = [];
    for (let i = 0; i < N * 2; i++) zig.push(cr.point((i / (N * 2)) * TAU, s1 + (i % 2 ? 0.09 : -0.09), 0.015));
    h.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zig, true, 'catmullrom', 0.12), N * 12, 0.032, 6, true), c[1], 'trim');
    for (const [y, w] of [[E + 0.1, 0.05], [E + 0.5, 0.05]]) h.add(band(cr, cr.sAt(y), cr.sAt(y) + w, 0.014), c[1], 'trim', { rims: [] });
    for (let i = 0; i < N; i++) {
      h.add(mount(blob(0.042, 1, 1, 0.45), cr, ((i + 0.5) / N) * TAU, cr.sAt(E + 0.62) + 0.06, 0.006), c[1], 'bare');
      h.add(mount(blob(0.036, 1, 1, 0.45), cr, (i / N) * TAU, s1 + 0.02, 0.006), c[2], 'bare');
    }
    for (const k of [-1, 1]) {
      h.add(flap(k * PI * 0.52, 0.44, E + 0.1, E - 0.62, 0.09, 0.055, 0.85), c[0]);
      // a braid from each flap
      const y1 = E - 0.6;
      const r = ballR(y1, 0.1) + 0.02;
      const th = k * PI * 0.52;
      const pts = [0, 0.2, 0.42, 0.62].map((d) => V(Math.sin(th) * (r + d * 0.12), y1 - d, Math.cos(th) * (r + d * 0.12)));
      const br = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.05, 7);
      const bp = br.attributes.position;
      const uv = br.attributes.uv;
      for (let i = 0; i < bp.count; i++) {
        const m = V().lerpVectors(pts[0], pts[3], uv.getX(i));
        const q = 1 + 0.32 * Math.abs(Math.sin(uv.getX(i) * PI * 5));
        bp.setXYZ(i, m.x + (bp.getX(i) - m.x) * q, bp.getY(i), m.z + (bp.getZ(i) - m.z) * q);
      }
      br.computeVertexNormals();
      h.add(br, c[1]);
      const e = pts[3];
      h.add(new THREE.ConeGeometry(0.085, 0.16, 10).translate(e.x, e.y - 0.05, e.z), c[2]);
    }
    h.add(woolBall(0.23).translate(0, 1.36, 0), c[2]);
  },
  beret(h, E, c) {
    // a soft wool beret pulled down to one side, with its little stalk
    const r0 = rimR(0.05, E);
    const lean = (g: THREE.BufferGeometry) => {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = smooth(E + 0.05, E + 0.55, p.getY(i));
        p.setXYZ(i, p.getX(i) + 0.2 * k, p.getY(i) - 0.17 * k * p.getX(i) - 0.02 * k, p.getZ(i) - 0.05 * k);
      }
      g.computeVertexNormals();
      if (g.userData.ink?.like) lean(g.userData.ink.like);
      return g;
    };
    const cr = new Crown(holding(curved([[r0, E], [r0 + 0.02, E + 0.12], [1.16, E + 0.2], [1.33, E + 0.36], [1.36, E + 0.5], [1.26, E + 0.66], [0.95, E + 0.86], [0.5, 1.16], [0, 1.2]], 5), 0.06), [[r0 - 0.06, E + 0.03], [r0 - 0.02, E - 0.005]]);
    // its band: straight up, leaning with it, and high enough to cover where the beret goes in under itself (the line there would end beside the band's); its line is a little in front, or the beret hanging over it would hide half of it
    const high = 0.145;
    h.add(lean(cr.geo(SEG, high)), c[0]);
    h.add(lean(band(new Crown([[r0, E], [r0 + 0.02, E + 0.2]]), 0, high, 0.035)), c[1], 'ink', { edge: -0.03 });
    h.add(lean(new Horn([V(0, 1.17, 0), V(0.01, 1.27, 0), V(0.05, 1.355, 0.02), V(0.06, 1.38, 0.025)], [0.038, 0.035, 0.036, 0]).geo(12, 12)), c[1]);
  },
  paper(h, E, c) {
    // a boat folded from paper, its brim turned up to points at both sides
    const r0 = rimR(0.1, E);
    const side = (u: number) => Math.sin(u * TAU);
    h.add(surf(SEG, 15, (u, row) => {
      // (its last row closes the tip)
      const v = Math.min(1, (row * 15) / 14);
      const shut = row === 1 ? 0 : 1;
      const x = side(u) * shut;
      const z = Math.cos(u * TAU) * shut;
      const w = r0 * (1 - v) + 0.05 * v;
      return V(x * (r0 * 1.02 * (1 - v) ** 0.74 + 0.02 * v), E + v * (1.62 - E), z * w * (1 + 0.24 * Math.sin(PI * v)));
    }), c[0]);
    // the turned-up brim: a second layer, higher and pointed at the sides
    const fold = (u: number, v: number, out: number) => {
      const x = side(u);
      const z = Math.cos(u * TAU);
      const pt = Math.abs(x) ** 5;
      const y = E - 0.05 + v * (0.46 + 0.3 * pt);
      return V(x * (r0 + 0.1 + out + 0.36 * pt * v), y, z * (r0 + 0.07 + out - 0.08 * v));
    };
    h.add(slab(SEG * 2, 6, (u, v) => fold(u, v, 0.03), 0.045, true), (p) => (p.y > E + 0.32 + 0.3 * (Math.abs(p.x) / 1.4) ** 5 ? shade(c[0], 0.93) : c[0]));
    // a line and an anchor drawn on the brim
    const ln: V3[] = [];
    for (let i = 0; i < 96; i++) ln.push(fold(i / 96, 0.16, 0.034));
    h.add(cord(ln, 0.016, true, 180), c[1], 'trim');
    const cr = new Crown([[r0 + 0.085, E], [r0 + 0.02, E + 0.5]]);
    const ring = circle(0, 0.1, 0.045);
    const hole = new THREE.Path();
    hole.absarc(0, 0.1, 0.022, 0, TAU, true);
    ring.holes.push(hole);
    const arm = new THREE.Shape();
    arm.absarc(0, -0.01, 0.13, PI * 1.08, PI * 1.92, false);
    arm.absarc(0, -0.01, 0.095, PI * 1.92, PI * 1.08, true);
    h.add(hug(picture([ring, ...stroke([[0, 0.06], [0, -0.12]], 0.035), ...stroke([[-0.07, 0.03], [0.07, 0.03]], 0.03), arm]), cr, 0, 0.26, 0.01), c[1], 'bare');
  },
  souwester(h, E, c) {
    // a fisherman's rain hat: six sewn panels, a brim short in front and long behind
    const r0 = rimR(0.08, E);
    const cr = crownOf(domePts(r0, E, 1.2, 2.3), 0.08);
    h.add(cr.above(E + 0.03), c[0]);
    for (let i = 0; i < 6; i++) h.add(cr.seam(((i + 0.5) / 6) * TAU, cr.sAt(E + 0.19), cr.length - 0.03, 0.013), shade(c[0], 0.78), 'bare');
    const back = (th: number) => (1 - Math.cos(th)) / 2;
    h.add(brim(r0 - 0.005, E + 0.005, (th) => 0.255 + 0.42 * back(th) ** 1.5, 0, 0.055, (th) => 0.05 * (1 - back(th)) - 0.47 * back(th) ** 1.2), c[0]);
    h.add(band(cr, cr.sAt(E + 0.061), cr.sAt(E + 0.2), 0.022, true), c[1]);
    h.add(mount(blob(0.07, 1, 0.5, 1), cr, 0, cr.length - 0.01, 0.01), c[1], 'trim');
  },
  wreath(h, E, c) {
    // flowers and leaves round the head
    const y = E + 0.24;
    const R = 1.07;
    const at = (th: number, up = 0, out = 0) => V(Math.sin(th) * (R + out), y + up, Math.cos(th) * (R + out));
    const vine: V3[] = [];
    for (let i = 0; i < 40; i++) vine.push(at((i / 40) * TAU, 0.03 * Math.sin(i * 1.9), 0.01));
    h.add(cord(vine, 0.045, true, 120), '#6f8a45');
    // (its two faces meet along its edges)
    const blade = (u: number, v: number, thick = 0) => {
      const x = u * 2 - 1;
      const w = Math.sin(PI * v) ** 0.7;
      return V(x * 0.085 * w, v * 0.26, 0.05 * Math.sin(PI * v) - (0.05 * Math.abs(x) + thick * (1 - x * x)) * w);
    };
    const leaf = slab(6, 8, blade, 0, false, (u, v) => blade(u, v, 0.03));
    const put = (g: THREE.BufferGeometry, th: number, up: number, out: number, tip = 0, spin = 0) => {
      const p = at(th, up, out);
      return g.clone().rotateZ(spin).rotateX(tip).rotateY(th).translate(p.x, p.y, p.z);
    };
    for (let i = 0; i < 22; i++) {
      const th = (i / 22) * TAU + 0.08;
      h.add(put(leaf, th, 0.0, 0.04, 0.35, i % 2 ? 0.95 : -2.0), i % 3 ? '#6fa04f' : '#4f8040', 'ink', { most: 0.035 });
    }
    const [petals, mid] = daisy(2.15, 9);
    const [small, smallMid] = daisy(1.45, 6);
    for (let i = 0; i < 11; i++) {
      const th = (i / 11) * TAU;
      const big = i % 2 === 0;
      if (big) {
        h.add(put(petals, th, 0.03, 0.12, -0.25), c[0], 'ink', { most: 0.035 });
        h.add(put(mid, th, 0.035, 0.15, -0.25), c[1] === '#fbf2d8' ? '#f2c23c' : c[1], 'bare');
      } else {
        h.add(put(small, th, 0.05 * Math.sin(i * 2.2), 0.1, -0.25), c[2], 'ink', { most: 0.035 });
        h.add(put(smallMid, th, 0.05 * Math.sin(i * 2.2) + 0.005, 0.125, -0.25), '#fff3c0', 'bare');
      }
    }
  },
  phones(h, _E, c) {
    // big soft headphones over the hair: a band with padding under it, from its 7th to its 33rd part, that stands out a little past it
    const over = (i: number, v: number, padded: boolean) => {
      const a = -0.1 + (i / 40) * (PI + 0.2);
      const w = 0.11 * (0.75 + 0.25 * Math.sin(a)) + (padded ? 0.01 : 0);
      return V(Math.cos(a) * (padded ? 1.13 : 1.19), Math.sin(a) * (padded ? 1.15 : 1.2), (v * 2 - 1) * -w);
    };
    // (one line round both: seen from the head, it steps up to the padding and down again)
    const both = slab(42, 1, (u, v) => {
      const i = Math.round(u * 42);
      return over(i - (i > 7 ? 1 : 0) - (i > 34 ? 1 : 0), v, i > 7 && i < 35);
    }, 0, false, (u, v) => {
      const i = Math.round(u * 42);
      const p = over(i - (i > 7 ? 1 : 0) - (i > 34 ? 1 : 0), v, false);
      const l = Math.hypot(p.x, p.y);
      return V(p.x * (1 + 0.07 / l), p.y * (1 + 0.07 / l), p.z);
    });
    h.add(slab(40, 6, (u, v) => over(u * 40, v, false), 0.07), c[0], 'ink', { like: both });
    h.add(slab(26, 6, (u, v) => over(7 + u * 26, v, true), 0.07), c[1], 'bare');
    for (const k of [-1, 1]) {
      const cup = (g: THREE.BufferGeometry, x: number) => g.rotateZ(-k * PI / 2).translate(k * x, -0.16, -0.02);
      h.add(cup(new THREE.TorusGeometry(0.25, 0.1, 12, 28).rotateX(PI / 2), 1.1), shade(c[1], 0.85));
      h.add(cup(new THREE.CylinderGeometry(0.31, 0.37, 0.17, 28), 1.24), c[0]);
      h.add(cup(new THREE.CylinderGeometry(0.2, 0.24, 0.05, 24), 1.345), c[1], 'trim');
      h.add(cord([V(k * 1.19, 0.12, -0.02), V(k * 1.24, 0, -0.02), V(k * 1.24, -0.1, -0.02)], 0.05), '#8f959d');
    }
  },
  puffin(h, E, c) {
    // a puffin's head: black over the top, white cheeks, a big striped beak
    const cr = crownOf(domePts(rimR(0.1, E), E, 1.3, 2.35), 0.1);
    h.add(cr.geo(), c[0]);
    const sc = cr.sAt(E + 0.52);
    for (const k of [-1, 1]) {
      h.add(hug(sheet(ellipse(0, 0, 0.36, 0.33, k * 0.2), 8, 32), cr, k * 0.74, sc - 0.06, 0.006), c[1], 'bare');
      // the eye, its red ring and the dark point over it
      h.add(hug(picture(poly([[-0.11, -0.03], [0.11, -0.03], [0.02 * k, 0.17]])), cr, k * 0.6, sc + 0.06, 0.012), shade(c[0], 0.8), 'bare');
      h.add(mount(blob(0.105, 1, 1, 0.3), cr, k * 0.6, sc + 0.02, 0.02), c[2], 'bare');
      h.add(mount(blob(0.072, 1, 1, 0.42), cr, k * 0.6, sc + 0.02, 0.032), '#1c1a1f', 'bare');
      h.add(mount(blob(0.024, 1, 1, 0.5), cr, k * 0.6 - 0.02, sc + 0.05, 0.066), '#ffffff', 'bare');
    }
    const b = cr.point(0, cr.sAt(E + 0.38));
    const beak = new Horn([V(0, b.y, b.z - 0.12), V(0, b.y + 0.02, b.z + 0.1), V(0, b.y - 0.02, b.z + 0.32), V(0, b.y - 0.13, b.z + 0.54), V(0, b.y - 0.22, b.z + 0.62)], [0.3, 0.31, 0.25, 0.12, 0.02], V(0, 1, 0), 0.52, 1);
    h.add(beak.geo(28, 30), (p) => {
      const d = p.z - b.z - (p.y - b.y) * 0.25;
      return d < 0.1 ? '#56677c' : d < 0.17 ? '#f4cf57' : d > 0.31 && d < 0.35 ? '#f7dc8a' : c[2];
    });
    // the line where it opens
    h.add(cord([V(0.16, b.y - 0.02, b.z + 0.12), V(0.125, b.y - 0.05, b.z + 0.32), V(0.03, b.y - 0.15, b.z + 0.55)], 0.011), shade(c[2], 0.55), 'bare');
    h.add(cord([V(-0.16, b.y - 0.02, b.z + 0.12), V(-0.125, b.y - 0.05, b.z + 0.32), V(-0.03, b.y - 0.15, b.z + 0.55)], 0.011), shade(c[2], 0.55), 'bare');
    // little wings hanging at the sides
    for (const k of [-1, 1]) h.add(flap(k * PI * 0.56, 0.36, E + 0.12, E - 0.62, 0.1, 0.06, 0.95), c[0]);
  },
  fox(h, E, c) {
    // a fox: pointed ears, white cheeks, a black nose, and its tail down the back
    const cr = crownOf(domePts(rimR(0.1, E), E, 1.22, 2.3), 0.1);
    h.add(cr.geo(), c[0]);
    const s0 = cr.sAt(E + 0.24);
    for (const k of [-1, 1]) {
      // the cheek: a white patch coming to a point outwards
      const ch = new THREE.Shape();
      ch.moveTo(-0.3, 0.02);
      ch.bezierCurveTo(-0.24, 0.24, 0.02, 0.3, 0.36, 0.2);
      ch.bezierCurveTo(0.2, 0.05, 0.16, -0.16, -0.02, -0.2);
      ch.bezierCurveTo(-0.16, -0.22, -0.28, -0.12, -0.3, 0.02);
      const pts = ch.getPoints(10).slice(0, -1).map((p) => [p.x * k, p.y] as [number, number]);
      const g = fan(k * THREE.ShapeUtils.area(ch.getPoints(10)) > 0 ? pts : pts.reverse(), 8);
      h.add(hug(g, cr, k * 0.44, s0, 0.006), c[1], 'bare');
      // the ear, set well into the hat
      const root = cr.point(k * 0.72, cr.sAt(0.86), -0.05);
      const out = V(k * 0.52, 1, 0.06).normalize();
      const ear = (len: number, w: number, d: number, off: number) => {
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out);
        return surf(20, 13, (u, row) => {
          const a = u * TAU;
          const y = -0.2 + row * (len + 0.2);
          const v = Math.max(0, y / len);
          const r = row === 1 ? 0 : w * (1 - v) ** 0.72 * (1 + 0.12 * Math.sin(PI * v));
          return V(Math.sin(a) * r, y, Math.cos(a) * r * d);
        }).applyQuaternion(q).translate(root.x, root.y, root.z + off);
      };
      const tip = root.clone().addScaledVector(out, 0.42);
      h.add(ear(0.62, 0.3, 0.42, 0), (p) => (p.distanceTo(tip) < 0.27 && p.y > tip.y - 0.1 ? c[2] : c[0]));
      h.add(ear(0.44, 0.19, 0.3, 0.085).translate(0, 0.03, 0), c[1], 'bare');
    }
    // sleepy eyes
    for (const k of [-1, 1]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 8; i++) {
        const x = (i / 8) * 2 - 1;
        pts.push(cr.point(k * 0.44 + x * 0.115, cr.sAt(E + 0.56) - 0.055 * (1 - x * x), 0.028));
      }
      h.add(cord(pts, 0.022, false, 16), c[2] === '#aab4c0' ? '#4a5260' : c[2], 'bare');
    }
    // the snout
    const b = cr.point(0, cr.sAt(E + 0.24));
    h.add(new Horn([V(0, b.y, b.z - 0.14), V(0, b.y, b.z + 0.06), V(0, b.y - 0.02, b.z + 0.24), V(0, b.y - 0.02, b.z + 0.31)], [0.24, 0.2, 0.12, 0.01], V(0, 1, 0), 1.1, 0.8).geo(20, 14), (p) => (p.y > b.y + 0.06 ? c[0] : c[1]));
    h.add(blob(0.075, 1.15, 0.85, 0.8, 14, 10).translate(0, b.y + 0.035, b.z + 0.3), c[2] === '#aab4c0' ? '#4a5260' : shade(c[2], 0.75), 'bare');
    // the tail
    const t0 = cr.point(PI, cr.sAt(E + 0.18), -0.05);
    const tail = new Horn([t0, V(0.04, t0.y - 0.16, t0.z - 0.26), V(0.1, t0.y - 0.52, t0.z - 0.36), V(0.05, t0.y - 0.92, t0.z - 0.26), V(-0.08, t0.y - 1.22, t0.z - 0.22), V(-0.15, t0.y - 1.36, t0.z - 0.24)], [0.1, 0.17, 0.25, 0.25, 0.14, 0.01], V(1, 0, 0));
    h.add(tail.geo(24, 30), (p) => (p.y < t0.y - 0.94 + 0.05 * Math.sin(Math.atan2(p.x, p.z - t0.z) * 5) ? c[1] : c[0]));
  },
  seal(h, E, c) {
    // a seal pup: big dark eyes, a whiskered muzzle, flippers over the ears
    const cr = crownOf(domePts(rimR(0.1, E), E, 1.24, 2.3), 0.1);
    h.add(cr.geo(), c[0]);
    for (const [th, y, r] of [[1.5, 0.75, 0.13], [2.3, 0.9, 0.1], [-1.3, 0.95, 0.12], [-2.2, 0.62, 0.14], [3.0, 0.5, 0.12], [-1.75, 0.5, 0.08], [2.0, 0.45, 0.09], [0.9, 1.08, 0.07], [-2.9, 1.0, 0.09]]) {
      h.add(hug(sheet(ellipse(0, 0, r, r * 0.8, th), 4, 18), cr, th, cr.sAt(y), 0.005), c[2], 'bare');
    }
    hatEyes(h, cr, 0.43, cr.sAt(E + 0.58), 0.13);
    const b = cr.point(0, cr.sAt(E + 0.27));
    for (const k of [-1, 1]) {
      h.add(blob(0.19, 1, 0.82, 0.8, 18, 14).translate(k * 0.125, b.y, b.z + 0.03), c[1]);
      for (let i = 0; i < 3; i++) {
        const a = -0.12 + i * 0.2;
        h.add(cord([V(k * 0.22, b.y + 0.02 * i, b.z + 0.13), V(k * 0.4, b.y + a * 0.35, b.z + 0.13), V(k * 0.54, b.y + a * 0.75 - 0.03, b.z + 0.03)], 0.009, false, 8), '#5a5f68', 'bare');
      }
    }
    h.add(blob(0.075, 1.25, 0.8, 0.8, 14, 10).translate(0, b.y + 0.11, b.z + 0.14), '#2b2b33', 'bare');
    for (const k of [-1, 1]) {
      h.add(flap(k * PI * 0.54, 0.34, E + 0.12, E - 0.6, 0.12, 0.07, 0.95), c[0]);
      for (const d of [-0.12, 0.12]) {
        const pts = [E - 0.24, E - 0.36, E - 0.5].map((y) => V(Math.sin(k * PI * 0.54 + d) * (ballR(y, 0.14) + 0.025), y, Math.cos(k * PI * 0.54 + d) * (ballR(y, 0.14) + 0.025)));
        h.add(cord(pts, 0.012), c[2], 'bare');
      }
    }
  },
  viking(h, E, c) {
    // an iron helmet with gold bands and two big horns
    const r0 = rimR(0.1, E);
    const cr = crownOf(domePts(r0, E, 1.24, 2.05), 0.1, 0.06);
    const s1 = cr.sAt(E + 0.2);
    h.add(cr.geo(SEG, s1 - 0.03), (p) => (p.y > 0.95 ? shade(c[0], 1.12) : c[0]));
    h.add(band(cr, 0, s1, 0.05), c[1]);
    // bands over the top, side to side and front to back (their ends are inside the band round the head; at the top one goes over the other)
    for (const th of [PI / 2, 0]) h.add(strap(cr, th, s1 - 0.05, 0.1, (s) => 0.014 + (th ? 0 : 0.02 * smooth(cr.length - 0.3, cr.length - 0.14, s))), c[1]);
    for (let i = 0; i < 16; i++) h.add(mount(blob(0.032), cr, ((i + 0.5) / 16) * TAU, s1 * 0.5, 0.05), shade(c[1], 1.5), 'bare');
    h.add(mount(blob(0.09, 1, 0.6, 1), cr, 0, cr.length - 0.01, 0.05), shade(c[1], 1.2));
    for (const k of [-1, 1]) {
      const b = cr.point(k * PI / 2, cr.sAt(E + 0.51), -0.06);
      const horn = new Horn([b, V(b.x + k * 0.26, b.y + 0.06, 0.02), V(b.x + k * 0.52, b.y + 0.28, 0.05), V(b.x + k * 0.6, b.y + 0.62, 0.03), V(b.x + k * 0.5, b.y + 0.92, -0.02)], [0.2, 0.185, 0.15, 0.09, 0.012], V(0, 0, 1));
      h.add(horn.geo(20, 26), (p) => (p.y > b.y + 0.68 ? shade(c[2], 0.72) : p.y > b.y + 0.52 ? shade(c[2], 0.87) : c[2]));
      // a gold ring on the helmet round its root
      h.add(mount(new THREE.TorusGeometry(0.215, 0.05, 12, 28), cr, k * PI / 2, cr.sAt(E + 0.51), -0.004), c[1]);
    }
  },
  mushroom(h, E, c) {
    // a fly agaric: a wide round cap with white spots and pale gills under it
    const r0 = rimR(0.03, E);
    const y0 = E + 0.06;
    const roll = Array.from({ length: 7 }, (_, i): [number, number] => [1.59 - 0.055 * Math.cos((i / 6) * 1.2 * PI), y0 + 0.07 - 0.055 * Math.sin((i / 6) * 1.2 * PI)]);
    const cr = new Crown(curved([[1.63, y0 + 0.16], [1.55, y0 + 0.36], [1.36, y0 + 0.62], [1.05, y0 + 0.86], [0.62, y0 + 1.04], [0.25, y0 + 1.1], [0, y0 + 1.11]]), roll);
    h.add(cr.geo(SEG * 2), (p) => (p.y > y0 + 0.9 ? shade(c[0], 1.08) : p.y < y0 + 0.115 ? shade(c[0], 0.9) : c[0]));
    // underneath: gills from the head out to the rolled edge (only shaded, so that the line below them is a plain one)
    h.add(surf(SEG * 3, 8, (u, v) => {
      const th = u * TAU;
      const r = r0 - 0.03 + v * (1.6 - r0 + 0.03);
      return V(Math.sin(th) * r, y0 - 0.02 + 0.08 * v * v - 0.1 * Math.sin(PI * v ** 0.75), Math.cos(th) * r);
    }), (p) => shade(c[1], 0.92 + 0.08 * Math.cos(Math.atan2(p.x, p.z) * 36)), 'ink');
    const rnd = [[0.2, 0.42, 0.2], [1.2, 0.36, 0.16], [2.15, 0.45, 0.21], [3.2, 0.36, 0.17], [4.1, 0.46, 0.2], [5.2, 0.38, 0.17], [0.75, 0.74, 0.15], [1.95, 0.82, 0.13], [2.9, 0.72, 0.16], [4.6, 0.78, 0.15], [5.75, 0.76, 0.14], [3.75, 1.02, 0.13], [0.9, 1.05, 0.12]];
    for (const [th, y, r] of rnd) h.add(hug(sheet(ellipse(0, 0, r, r * 0.9), 5, 14), cr, th, cr.sAt(y0 + y), 0.004), c[1]);
  },
  winter(h, E, c) {
    // a soft pointed hat falling over to one side: fleece round it, a wool ball at its tip
    const r0 = rimR(0.08, E);
    const horn = new Horn([V(0, E, 0), V(0, 0.5, 0), V(0.03, 0.92, -0.02), V(0.24, 1.3, -0.05), V(0.68, 1.4, -0.06), V(1.06, 1.12, -0.04), V(1.22, 0.72, 0)], [r0, 1.0, 0.72, 0.44, 0.29, 0.19, 0.12], V(0, 0, 1), 1, 1, 0.8);
    // (just over the tufts, where it comes up out of the fleece, it has a line of its own: theirs would be in bits there)
    let t = 0;
    for (let k = horn.at(t); k.c.y < E + 0.08 || Math.hypot(k.r - r0 - 0.11, k.c.y - E - 0.08) < 0.158; k = horn.at(t)) t += 0.001;
    h.add(horn.geo(40, 44, t), c[0], 'ink', { rims: [{ start: 40 * Math.round(t * 44), count: 40, up: 40, back: -0.01 }] });
    const roll: V3[] = [];
    for (let i = 0; i < 48; i++) roll.push(V(Math.sin((i / 48) * TAU) * (r0 + 0.11), E + 0.08, Math.cos((i / 48) * TAU) * (r0 + 0.11)));
    h.add(fleece(roll, 0.15, true), c[1]);
    h.add(woolBall(0.22).translate(1.25, 0.56, 0), c[1]);
  },
  pumpkin(h, E, c) {
    // a pumpkin with a carved face over the brow, a stalk, a leaf and a curl of vine
    const top = 1.3;
    const R = (th: number, y: number) => {
      const t = (y - (E - 0.08)) / (top - E + 0.08);
      const round = Math.max(0, 1 - Math.abs(t * 2 - 0.86) ** 2.6 * (t > 0.43 ? 0.62 : 0.32));
      return Math.max(ballR(y, 0.08), 1.27 * round ** 0.5) * (1 - 0.075 * (1 - Math.abs(Math.sin(th * 5)) ** 0.55));
    };
    const at = (th: number, v: number, out = 0) => {
      const a = v * PI * 0.5;
      const y = E - 0.08 + (top - E + 0.08) * Math.sin(a) ** 0.85 - 0.13 * smooth(0.86, 1, v);
      const r = R(th, Math.min(y, top)) * (v < 0.7 ? 1 : Math.max(0, Math.cos(((v - 0.7) / 0.3) * PI * 0.5)) ** 0.7) + out;
      return V(Math.sin(th) * r, y, Math.cos(th) * r);
    };
    // (its first row only turns the edge in: the line there goes round the corner)
    h.add(surf(SEG * 2, 27, (u, v) => (v ? at(u * TAU, (v * 27 - 1) / 26) : at(u * TAU, 0, -0.006).add(V(0, 0.002, 0)))), (p) => shade(c[0], 0.82 + 0.18 * smooth(0.1, 0.34, Math.abs(Math.sin(Math.atan2(p.x, p.z) * 5)))), 'ink', { rims: [{ start: SEG * 2, count: SEG * 2, up: SEG * 2 }] });
    // the face, cut in: dark shapes with a glow in them
    const cr = new Crown(Array.from({ length: 24 }, (_, i) => {
      const y = E + (i / 23) * 0.95;
      return [R(0.31, y) + 0.004, y] as [number, number];
    }));
    const cut = (shapes: THREE.Shape[], th: number, y: number) => {
      h.add(hug(picture(shapes), cr, th, cr.sAt(y), 0.006), c[1], 'bare');
    };
    for (const k of [-1, 1]) cut([poly([[-0.13, -0.09], [0.13, -0.09], [-0.03 * k, 0.13]])], k * 0.33, E + 0.62);
    cut([poly([[-0.42, 0.1], [-0.3, 0.02], [-0.2, 0.03], [-0.19, -0.05], [-0.07, -0.03], [-0.06, 0.03], [0.06, 0.03], [0.07, -0.03], [0.19, -0.05], [0.2, 0.03], [0.3, 0.02], [0.42, 0.1], [0.3, -0.12], [0.12, -0.19], [-0.12, -0.19], [-0.3, -0.12]])], 0, E + 0.3);
    h.add(new Horn([V(0, top - 0.2, 0), V(0.01, top, 0), V(0.07, top + 0.17, 0.02), V(0.16, top + 0.262, 0.028), V(0.185, top + 0.278, 0.03)], [0.15, 0.1, 0.085, 0.085, 0]).geo(12, 20), '#7a6a35');
    h.add(slab(10, 10, (u, v) => {
      const w = 0.24 * Math.sin(PI * Math.min(1, v * 1.06)) ** 0.6 * (1 + 0.14 * Math.cos(v * 16));
      return V(-0.08 - v * 0.52, top + 0.03 + 0.12 * Math.sin(PI * v) - 0.14 * v, (u * 2 - 1) * w + 0.12);
    }, 0.025), c[2]);
    const vine: V3[] = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      vine.push(V(0.1 + t * 0.42, top + 0.06 + 0.09 * Math.sin(t * 17), 0.2 + 0.09 * Math.cos(t * 17)));
    }
    h.add(cord(vine, 0.02, false, 60), c[2], 'bare');
  },
  wizard(h, E, c) {
    // a tall crooked pointed hat with a wide brim, a band with a buckle, and stars
    const r0 = rimR(0.06, E);
    const horn = new Horn([V(0, E + 0.03, 0), V(0, 0.62, 0), V(0.03, 1.12, -0.03), V(0.02, 1.58, -0.12), V(-0.2, 1.9, -0.2), V(-0.52, 1.98, -0.2)], [r0, 0.93, 0.6, 0.35, 0.18, 0.015]);
    h.add(horn.geo(40, 40), c[0]);
    // (its lower edge is inside the brim, with a lining from there to the head)
    h.add(new THREE.RingGeometry(r0 - 0.06, r0, SEG).rotateX(PI / 2).translate(0, E + 0.028, 0), c[0], 'bare');
    h.add(brim(r0 - 0.005, E + 0.005, () => 0.575, 0, 0.055, (th) => 0.1 * Math.cos(th * 2 + 0.5) - 0.05), (p) => (Math.hypot(p.x, p.z) > r0 + 0.5 ? shade(c[0], 1.1) : c[0]));
    // the band: its line goes all the way down to the brim, and lies on it there
    const up = (row: number) => Math.min(1, row / 4);
    const strip = (u: number, row: number) => horn.point(u * TAU, 0.012 + up(row) * 0.1, row === 5 ? -0.01 : 0.022);
    h.add(surf(SEG, 5, (u, v) => strip(u, Math.round(v * 5))), c[1], 'ink', { rims: [{ start: 0, count: SEG, up: SEG, on: true }, { start: SEG * 4, count: SEG, up: -SEG }] });
    const buckle = roundRect(0.36, 0.3, 0.05);
    buckle.holes.push(roundRect(0.2, 0.15, 0.03));
    h.add(horn.wrap(plate([buckle], 0.03), PI / 2, 0.075, 0.024), shade(c[1], 0.72), 'trim');
    // stars, flat on the cloth
    for (const [phi, t, r] of [[1.0, 0.29, 0.1], [2.3, 0.42, 0.085], [1.45, 0.53, 0.07], [3.6, 0.3, 0.1], [4.7, 0.4, 0.09], [5.7, 0.28, 0.085], [0.2, 0.45, 0.075]]) {
      h.add(horn.mount(fan(star(r, r * 0.48).getPoints(1).slice(0, -1).map((p) => [p.x, p.y]), 1), phi, t, 0.01), c[1], 'bare');
    }
  },
  crown(h, _E, c) {
    // a small gold crown sitting on the hair
    const y0 = 0.62;
    const N = 7;
    const r = (y: number) => 0.83 + (y - y0) * 0.24;
    h.add(slab(N * 14, 8, (u, v) => {
      const th = u * TAU;
      const f = Math.abs((((u * N) % 1) + 1) % 1 - 0.5) * 2;
      const y = y0 + v * (0.24 + 0.4 * f ** 1.25);
      return V(Math.sin(th) * r(y), y, Math.cos(th) * r(y));
    }, 0.055, true), (p) => (p.y > y0 + 0.4 ? shade(c[0], 1.18) : c[0]));
    const foot = lined(new THREE.CylinderGeometry(r(y0 + 0.02) + 0.03, r(y0 + 0.02) + 0.03, 0.09, SEG, 1, true).translate(0, y0 + 0.02, 0), { rims: [{ start: 0, count: SEG, up: SEG + 1 }, { start: SEG + 1, count: SEG, up: -SEG - 1 }] });
    h.add(new THREE.TorusGeometry(r(y0 + 0.02) + 0.005, 0.05, 12, SEG).rotateX(PI / 2).translate(0, y0 + 0.02, 0), shade(c[0], 0.9), 'ink', { like: foot });
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU;
      const yt = y0 + 0.68;
      h.add(blob(0.06).translate(Math.sin(th) * r(yt), yt, Math.cos(th) * r(yt)), shade(c[0], 1.25));
      const m = V(Math.sin(th + PI / N) * (r(y0 + 0.13) + 0.02), y0 + 0.14, Math.cos(th + PI / N) * (r(y0 + 0.13) + 0.02));
      h.add(new THREE.OctahedronGeometry(0.075).scale(0.8, 1, 0.5).rotateY(th + PI / N).translate(m.x, m.y, m.z), i % 2 ? c[1] : shade(c[1], 1.3), 'trim');
    }
    const big = V(0, y0 + 0.2, r(y0 + 0.2) + 0.03);
    h.add(new THREE.OctahedronGeometry(0.11).scale(0.8, 1.05, 0.5).translate(big.x, big.y, big.z), c[1]);
  },
};

// ---------------------------------------------------------------- on the face

/** sunk: how a strap goes round the back of the head: 0 over the hair, 1 close to the head (the hair is pressed flat under a hat, and a strap on it would come out through that), 2 under the hair */
const FACE_MAKERS: Record<string, (h: Hat, c: Colors, hair: string, sunk: 0 | 1 | 2) => void> = {
  glasses(h, c) {
    for (const k of [-1, 1]) {
      h.add(atEye(new THREE.TorusGeometry(0.056, 0.0075, 8, 32), k, 0.021), c[0], 'bare');
      h.add(atEye(new THREE.CircleGeometry(0.0145, 16).scale(1.7, 0.34, 1).rotateZ(0.8), k, 0.024, 0.2, -0.012, 0.022), '#ffffff', 'glow');
      const a = onHead(k * EYE_TH, EYE_Y);
      h.add(cord([V(a.x + k * 0.054, a.y + 0.008, a.z + 0.011), V(k * 0.188, a.y + 0.012, a.z - 0.035), V(k * 0.249, a.y + 0.014, 0.05), V(k * 0.254, a.y + 0.012, -0.02)], 0.0065, false, 20), c[0], 'bare');
    }
    const y = HC.y + EYE_Y * HR.y;
    h.add(cord([V(-0.026, y + 0.008, 0.236), V(0, y + 0.018, 0.243), V(0.026, y + 0.008, 0.236)], 0.007, false, 10), c[0], 'bare');
  },
  shades(h, c) {
    const lens = () => {
      const s = new THREE.Shape();
      s.moveTo(-0.058, 0.032);
      s.quadraticCurveTo(0, 0.044, 0.064, 0.036);
      s.quadraticCurveTo(0.07, -0.02, 0.036, -0.042);
      s.quadraticCurveTo(-0.006, -0.056, -0.04, -0.034);
      s.quadraticCurveTo(-0.062, -0.012, -0.058, 0.032);
      return s;
    };
    const y = HC.y + EYE_Y * HR.y;
    for (const k of [-1, 1]) {
      const side = (g: THREE.BufferGeometry) => (k < 0 ? flip(g) : g);
      // (one flat colour: rounded or lit edges would shine as thin lines)
      const frame = side(new THREE.ExtrudeGeometry([lens()], { depth: 0.018, bevelEnabled: false, curveSegments: 10 }).scale(1.17, 1.17, 1));
      frame.attributes.normal.array.fill(0);
      for (let i = 2; i < frame.attributes.normal.array.length; i += 3) frame.attributes.normal.array[i] = 1;
      h.add(atEye(frame, k, 0.012), c[0]);
      h.add(atEye(side(new THREE.ShapeGeometry([lens()], 10)), k, 0.0305), c[1], 'bare');
      // two slanting gleams
      for (const [x, w] of [[-0.018, 0.012], [0.004, 0.006]]) h.add(atEye(plate([poly([[x - 0.014, -0.022], [x - 0.014 + w, -0.022], [x + 0.014 + w, 0.026], [x + 0.014, 0.026]])], 0.001), k, 0.0335), shade(c[1], 1.45), 'bare');
      const a = onHead(k * EYE_TH, EYE_Y);
      h.add(cord([V(a.x + k * 0.062, a.y + 0.03, a.z + 0.006), V(k * 0.194, a.y + 0.028, a.z - 0.04), V(k * 0.25, a.y + 0.024, 0.05), V(k * 0.255, a.y + 0.016, -0.02)], 0.009, false, 20), c[0], 'bare');
    }
    h.add(cord([V(-0.026, y + 0.026, 0.237), V(0, y + 0.031, 0.242), V(0.026, y + 0.026, 0.237)], 0.009, false, 10), c[0], 'bare');
  },
  goggles(h, c, _, sunk) {
    // one wide lens across both eyes, a soft frame and a strap round the hair
    const y0 = -0.46;
    const y1 = 0.12;
    const W = 0.86;
    const edge = (u: number, v: number, grow: number, k: number) => {
      const x = u * 2 - 1;
      const y = v * 2 - 1;
      // a rounded rectangle, notched for the nose
      const rx = (W + grow) * x * Math.sqrt(1 - 0.24 * y * y);
      const half = ((y1 - y0) / 2 + grow) * Math.sqrt(1 - 0.3 * x * x);
      const nose = y < 0 ? 0.13 * Math.max(0, 1 - (x / 0.24) ** 2) * -y : 0;
      return onHead(rx, (y0 + y1) / 2 + y * half + nose, k);
    };
    h.add(slab(28, 8, (u, v) => edge(u, v, 0.075, 1.115), 0.022), c[0]);
    h.add(surf(28, 8, (u, v) => edge(u, v, -0.035, 1.128 + 0.012 * Math.sin(PI * u) * Math.sin(PI * v)), false), (p) => {
      const t = (p.y - (HC.y + y0 * HR.y)) / ((y1 - y0) * HR.y);
      return `#${new THREE.Color(c[1]).lerp(new THREE.Color(c[2]), smooth(0.25, 0.85, t)).getHexString()}`;
    }, 'bare');
    for (const [x, w] of [[-0.5, 0.075], [-0.32, 0.035]]) h.add(surf(2, 8, (u, v) => edge(0.5 + (x + (u * 2 - 1) * w + (v - 0.5) * 0.24) / 2, 0.2 + v * 0.62, -0.035, 1.146), false), '#ffffff', 'glow');
    // (it comes out from under the frame, then lies over the ears and the hair)
    h.add(slab(52, 3, (u, v) => {
      const th = W + 0.02 + u * (TAU - 2 * W - 0.04);
      const y = -0.17 + (v * 2 - 1) * 0.105;
      const turn = Math.min(th, TAU - th);
      return onHead(th, y, 1.085 + 0.05 * smooth(W + 0.1, W + 0.4, turn) - [0, 0.055, 0.12][sunk] * smooth(1.75, 2.15, turn));
    }, 0.012), (p) => (Math.abs(p.y - (HC.y - 0.17 * HR.y)) < 0.008 ? c[0] : c[2]), 'ink', sunk ? { edge: 0.002 } : undefined);
  },
  patch(h, c, _, sunk) {
    // a pirate's patch on one eye: a little dome that follows the face
    const TH = -EYE_TH;
    const edge = (a: number, k: number) => {
      const x = Math.cos(a) * 0.235;
      const y = Math.sin(a) > 0 ? Math.sin(a) ** 0.55 * 0.16 : -((-Math.sin(a)) ** 0.9) * 0.26;
      return [x * k, y * k];
    };
    h.add(surf(36, 7, (u, v) => {
      const k = v < 0.15 ? 1 : Math.sin((1 - (v - 0.15) / 0.85) * PI * 0.5);
      const [x, y] = edge(u * TAU, k);
      return onHead(TH + x, EYE_Y + 0.02 + y, v < 0.15 ? 1.005 + (v / 0.15) * 0.05 : 1.055 + 0.05 * (1 - k * k));
    }), c[0], 'ink', { rims: [{ start: 36, count: 36, up: 36 }] });
    const seam: V3[] = [];
    for (let i = 0; i < 28; i++) {
      const [x, y] = edge((i / 28) * TAU, 0.84);
      seam.push(onHead(TH + x, EYE_Y + 0.02 + y, 1.072));
    }
    h.add(cord(seam, 0.0022, true, 56), shade(c[0], 1.35), 'bare');
    const pts: V3[] = [];
    for (let i = 0; i <= 40; i++) {
      const th = TH + (i / 40) * TAU;
      const turn = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
      // on the skin over the brow, on the hair round the back
      pts.push(onHead(th, 0.01 + 0.2 * Math.sin(th - TH), 1.03 + 0.045 * smooth(1.0, 1.5, turn) + (sunk ? [0, -0.027, -0.075][sunk] * smooth(1.75, 2.15, turn) : 0.03 * smooth(1.9, 2.6, turn))));
    }
    h.add(cord(pts, 0.0075, true, 110), c[0], 'bare');
  },
  beard(h, c, hair) {
    const col = c[0] || hair;
    const dark = shade(col, 0.74);
    const TH = 1.42;
    const LOCKS = 9;
    // the edge under the cheeks and the mouth, and how long it is from there (in head heights)
    const top = (th: number) => -0.63 + 0.5 * smooth(0.42, 1.4, Math.abs(th));
    const len = (th: number) => 0.2 + 0.53 * Math.cos(Math.min(1, Math.abs(th) / TH) * PI * 0.5) ** 1.15;
    // (inner: its side towards the skin, which is smooth; line: for its outline, all but smooth down to where the locks end)
    const P = (u: number, v: number, inner = false, line = false) => {
      const th = (u * 2 - 1) * TH;
      const w = Math.abs(Math.cos(((th / TH) * LOCKS * PI) / 2));
      const down = v * (line && v < 1 ? 0.86 : 0.86 + 0.16 * w ** 0.6);
      const y = top(th) - down * len(th);
      // it stands off the face, then hangs down in front of the chin instead of turning in under it
      const ry = (y - 0.72 + Math.hypot(y + 0.72, 0.06)) / 2;
      const flat = Math.sqrt(1 - ry * ry);
      const full = 1.03 + 0.17 * Math.sin(PI * Math.min(1, down * 0.8 + 0.08)) ** 0.7 * (1 - 0.6 * (Math.abs(th) / TH) ** 2) - (inner ? 0.085 : (line ? 0.006 : 0.025) * (1 - w) ** 2);
      // (its edge lies on the skin)
      const skin = inner ? 0.97 : 1.004;
      const off = skin + (full - skin) * smooth(0, 0.2, v) * (Math.abs(th) === TH ? 0 : 1);
      const tuck = 1 - 0.22 * Math.max(0, -0.72 - y);
      return V(Math.sin(th) * flat * HR.x * off * tuck, HC.y + y * HR.y, Math.cos(th) * flat * HR.z * off * tuck + 0.012);
    };
    const locks = (line: boolean) => slab(LOCKS * 8, 14, (u, v) => P(u, 1 - v, false, line), 0, false, (u, v) => P(u, 1 - v, true, line));
    h.add(locks(false), (p) => {
      const th = Math.atan2(p.x / HR.x, (p.z - 0.012) / HR.z);
      return Math.abs(Math.cos(((th / TH) * LOCKS * PI) / 2)) < 0.3 ? dark : col;
    }, 'ink', { like: locks(true), border: surf(LOCKS * 8, 14, (u, v) => P(u, 1 - v), false) });
    // the moustache: two full waves from under the nose, curling up at their tips
    for (const k of [-1, 1]) {
      const m = new Horn([onHead(k * 0.015, -0.365, 1.07), onHead(k * 0.13, -0.375, 1.105), onHead(k * 0.31, -0.45, 1.1), onHead(k * 0.49, -0.47, 1.075), onHead(k * 0.6, -0.39, 1.05)], [0.016, 0.026, 0.024, 0.013, 0.0015], V(0, 1, 0));
      h.add(m.geo(14, 20), shade(col, 1.05));
    }
    // a short braid with a ring on it
    const b0 = P(0.5, 0.93);
    b0.z -= 0.012; // (it grows out of the middle of the beard)
    const br = new Horn([-0.008, 0, 0.01, 0.022, 0.044, 0.066, 0.084].map((d) => V(b0.x, b0.y - d, b0.z - d * 0.1)), [0.003, 0.011, 0.018, 0.02, 0.022, 0.018, 0.004]);
    h.add(br.geo(20, 16), col);
    h.add(new THREE.TorusGeometry(0.0215, 0.007, 10, 20).rotateX(PI / 2).translate(b0.x, b0.y - 0.024, b0.z - 0.002), c[1], 'ink', { edge: -0.009 });
  },
  santa(h, c) {
    // a big soft beard that ends in round curls, and a moustache
    const col = c[0];
    const dark = shade(col, 0.76);
    const TH = 1.3;
    const CURLS = 5;
    const top = (th: number) => -0.6 + 0.5 * smooth(0.36, 1.2, Math.abs(th));
    const len = (th: number) => top(th) + 0.6 + 0.86 * Math.cos(Math.min(1, Math.abs(th) / TH) * PI * 0.5) ** 0.66;
    /** a place on it: u across, v from its edge on the skin down. inner: its side towards the skin; out: how far off it */
    const P = (u: number, v: number, inner = false, out = 0) => {
      const th = (u * 2 - 1) * TH;
      // (the curls: round below, a notch between two of them; along the jaw its edge is smooth)
      const round = Math.sqrt(Math.max(0, 1 - Math.abs(((u * CURLS) % 1) * 2 - 1) ** 2));
      const down = v * (0.8 + 0.2 * (round + (1 - round) * smooth(0.5, 0.72, Math.abs(th))));
      const y = top(th) - down * len(th);
      // it stands off the face, then hangs down in front of the chin instead of turning in under it
      const ry = (y - 0.7 + Math.hypot(y + 0.7, 0.07)) / 2;
      const flat = Math.sqrt(1 - ry * ry);
      // (its two sides meet in its lower edge, which is round)
      const end = smooth(0.8, 1, v);
      const full = 1.05 + 0.24 * Math.sin(PI * Math.min(1, down * 0.72 + 0.1)) ** 0.8 * (1 - 0.8 * (Math.abs(th) / TH) ** 1.6) - (inner ? 0.12 - 0.05 * end : 0.05 * end) + out;
      const skin = inner ? 0.97 : 1.004;
      const off = skin + (full - skin) * smooth(0, 0.16, v) * (Math.abs(th) === TH ? 0 : 1);
      const low = smooth(-0.75, -1.5, y);
      return V(Math.sin(th) * flat * HR.x * off * (1 - 0.16 * low), HC.y + y * HR.y, Math.cos(th) * flat * HR.z * off * (1 - 0.08 * low) + 0.012);
    };
    const NU = CURLS * 14;
    const NV = 16;
    h.add(slab(NU, NV, (u, v) => P(u, 1 - v), 0, false, (u, v) => P(u, 1 - v, true), true), col);
    // locks of it: a line up from each notch, one more in the middle of a curl (not near its sides, where it turns away)
    const lock = (u: number, v0: number, v1: number, bend: number) => h.add(cord(Array.from({ length: 12 }, (_, j) => {
      const t = j / 11;
      return P(u + bend * Math.sin(t * PI * 1.4), v0 + (v1 - v0) * t, false, 0.001);
    }), 0.0024, false, 30), dark, 'bare');
    for (const k of [-1, 1]) {
      lock(0.5 + k * 0.1, 0.975, 0.55, k * -0.022);
      lock(0.5 + k * 0.3, 0.97, 0.8, k * -0.012);
      lock(0.5 + k * 0.2, 0.88, 0.66, k * -0.016);
    }
    // the moustache: two fat commas from under the nose, their tips up
    for (const k of [-1, 1]) {
      const m = new Horn([onHead(k * -0.03, -0.36, 1.08), onHead(k * 0.12, -0.385, 1.135), onHead(k * 0.32, -0.47, 1.14), onHead(k * 0.52, -0.47, 1.11), onHead(k * 0.64, -0.36, 1.085)], [0.014, 0.034, 0.033, 0.019, 0.003], V(0, 1, 0));
      h.add(m.geo(16, 22), shade(col, 1.12));
    }
  },
  rednose(h, c) {
    // a shining round nose over one's own
    const at = (g: THREE.BufferGeometry) => g.translate(0, 0.198, 0.2365);
    h.add(at(blob(0.0365, 1.04, 0.98, 0.98, 24, 18)), c[0], 'ink', { edge: 0.004 });
    h.add(at(blob(0.0125, 1.25, 0.8, 0.3, 14, 10).rotateX(-0.6).rotateY(-0.42).translate(-0.0125, 0.0185, 0.0285)), '#fffdf8', 'glow');
    h.add(at(blob(0.0048, 1, 1, 0.4, 10, 8).rotateY(0.5).translate(0.014, -0.012, 0.0325)), shade(c[0], 1.45), 'bare');
  },
  carrot(h, c) {
    // a snowman's nose, a little to one side (from the front it would be a dot)
    const nose = new Horn([V(0, 0.197, 0.2), V(0.002, 0.197, 0.243), V(0.017, 0.193, 0.285), V(0.044, 0.189, 0.33)], [0.0285, 0.0275, 0.019, 0.0025], V(0, 1, 0));
    h.add(nose.geo(20, 18), c[0], 'ink', { edge: 0.004 });
    // its rings: short, on one side and the other
    for (const [t, a, w] of [[0.5, 1.0, 0.75], [0.63, 2.3, 0.7], [0.76, 1.1, 0.8]]) {
      const ring = Array.from({ length: 9 }, (_, i) => nose.point(a + ((i / 8) * 2 - 1) * w, t, 0.0003));
      h.add(cord(ring, 0.0016, false, 16), shade(c[0], 0.74), 'bare');
    }
  },
};

// ---------------------------------------------------------------- round the neck (heights from the feet)

const NECK_MAKERS: Record<string, (h: Hat, c: Colors) => void> = {
  scarf(h, c) {
    // a thick striped scarf, one end in front and one behind
    // (row: from its inside down and round, 16 of them)
    const roll = (u: number, row: number) => {
      const th = u * TAU;
      const along = V(Math.cos(th) * 0.122, -0.01 * Math.sin(th), Math.sin(th) * -0.112);
      const out = V(-along.z, 0, along.x).normalize();
      const up = V().crossVectors(out, along).normalize();
      const a = -2.7 + (row / 16) * TAU;
      return V(Math.sin(th) * 0.122, 0.468 + 0.01 * Math.cos(th), Math.cos(th) * 0.112).addScaledVector(out, Math.cos(a) * 0.036).addScaledVector(up, Math.sin(a) * 0.036);
    };
    // (its top is under the chin, and has no line)
    h.add(surf(72, 16, (u, v) => roll(u, v * 16)), (p) => (Math.sin(Math.atan2(p.x, p.z) * 7 + 0.4) > 0.45 ? c[1] : c[0]), 'ink', { like: surf(72, 10, (u, v) => roll(u, v * 10)) });
    const end = (x: number, z: number, len: number, tilt: number, back: boolean) => {
      const dir = back ? -1 : 1;
      const P = (u: number, v: number) => {
        const y = 0.47 - v * len;
        const px = x + tilt * v + (u * 2 - 1) * 0.036 * dir;
        // (it comes out from inside the knot, or from under the roll)
        const free = back ? smooth(0.26, 0.62, v) : smooth(0, 0.3, v);
        const inside = 0.112 * Math.sqrt(1 - (px / 0.122) ** 2) - 0.008;
        const hang = Math.abs(z) + 0.012 * Math.sin(v * PI) + 0.018 * v;
        return V(px, y, dir * (inside + (hang - inside) * free));
      };
      h.add(slab(4, 28, (u, v) => P(u, v), 0.018), (p) => {
        const v = (0.47 - p.y) / len;
        return Math.sin(v * 21) > 0.35 && v < 0.93 ? c[1] : c[0];
      });
      // the fringe: one piece with five rounded ends
      const e = P(0.5, 1);
      const [r, gap] = [0.0068, 0.0142];
      const f = new THREE.Shape();
      f.moveTo(-2 * gap - r, 0.004);
      for (let i = -2; i <= 2; i++) {
        f.lineTo(i * gap - r, -0.017);
        f.absarc(i * gap, -0.017, r, PI, TAU, false);
        f.lineTo(i * gap + r, i < 2 ? -0.002 : 0.004);
        if (i < 2) f.lineTo((i + 1) * gap - r, -0.002);
      }
      h.add(new THREE.ExtrudeGeometry([f], { depth: 0.01, bevelEnabled: false, curveSegments: 5 }).translate(e.x, e.y, e.z - 0.005 + dir * 0.009), (p) => (Math.round((p.x - e.x) / gap) % 2 ? c[0] : c[1]), 'ink', { most: 0.002 });
    };
    end(0.062, 0.133, 0.17, 0.012, false);
    end(-0.05, -0.128, 0.13, -0.01, true);
    h.add(blob(0.038, 1.15, 0.95, 0.82, 20, 14).translate(0.064, 0.462, 0.139), shade(c[0], 0.92));
  },
  kerchief(h, c) {
    // a kerchief tied at the back, its point in front, with dots and a pale edge
    const P = (u: number, v: number, out = 0) => {
      const th = (u * 2 - 1) * PI;
      const x = Math.min(1, Math.abs(th) / 1.25);
      const drop = 0.03 + 0.104 * (1 - x) ** 0.92;
      const y = 0.489 - v * drop - 0.004 * Math.cos(th);
      const fold = 0.0035 * Math.cos(th * 11) * Math.sin(PI * Math.min(1, v * 1.3)) * (1 - x * 0.4);
      const r = 0.098 + 0.047 * Math.min(1, (v * drop) / 0.05) ** 0.6 + 0.013 * smooth(0.05, 0.13, v * drop) + fold + out;
      return V(Math.sin(th) * r, y, Math.cos(th) * r * 0.9 - 0.004);
    };
    h.add(slab(84, 12, (u, v) => P(u, 1 - v), 0.01), c[0]);
    const line: V3[] = [];
    for (let i = 0; i <= 48; i++) line.push(P(0.5 + ((i / 48) * 2 - 1) * 0.2, 0.9, -0.0008));
    h.add(cord(line, 0.0024, false, 96), c[1], 'bare');
    for (const [u, v] of [[0.5, 0.24], [0.5, 0.52], [0.468, 0.38], [0.532, 0.38], [0.437, 0.28], [0.563, 0.28], [0.434, 0.6], [0.566, 0.6], [0.4, 0.45], [0.6, 0.45], [0.36, 0.4], [0.64, 0.4], [0.31, 0.5], [0.69, 0.5]]) {
      const p = P(u, v, 0.0003);
      h.add(blob(0.0072, 1, 1, 0.24).rotateX(-0.3).rotateY((u * 2 - 1) * PI).translate(p.x, p.y, p.z), c[1], 'bare');
    }
    h.add(blob(0.022, 1.15, 0.85, 0.8, 16, 12).translate(0, 0.474, -0.131), shade(c[0], 0.82));
    for (const k of [-1, 1]) {
      h.add(slab(3, 6, (u, v) => V(k * (0.006 + v * 0.05) + (u * 2 - 1) * -0.017 * (0.6 + v * 0.5), 0.468 - v * 0.066, -0.125 - 0.019 * smooth(0, 0.35, v)), 0.01), shade(c[0], 0.92));
    }
  },
  bowtie(h, c) {
    // a big soft bow tie on a band round the neck, with dots
    // (a ribbon that lies on the collar all the way round)
    const N = 56;
    h.add(surf(N, 5, (u, v) => {
      const row = Math.round(v * 5);
      const [r, y] = [[0.108, -0.011], [0.12, -0.011], [0.1225, -0.005], [0.1225, 0.005], [0.12, 0.011], [0.108, 0.011]][row];
      const th = u * TAU;
      return V(Math.sin(th) * r, 0.474 + 0.004 * Math.cos(th) + y, Math.cos(th) * r * 0.9 - 0.011);
    }), shade(c[0], 0.82), 'ink', { rims: [{ start: N, count: N, up: N }, { start: N * 4, count: N, up: -N }] });
    const z = 0.128;
    const y = 0.45;
    for (const k of [-1, 1]) {
      // each wing: a cushion, narrow at the knot and wide at the end, with two soft folds. w: from its lower edge to the upper one
      const P = (t: number, w: number, side: number) => {
        const x = 0.006 + t * 0.074 + 0.004 * t * (1 - w * w);
        const hh = 0.013 + 0.031 * Math.sin(Math.min(1, t * 1.12) * PI * 0.5) - 0.007 * Math.max(0, t - 0.86) / 0.14;
        const puff = 0.004 + 0.019 * Math.sin(PI * Math.min(1, 0.22 + t * 0.72)) ** 0.7;
        const fold = side > 0 ? 0.0035 * Math.cos(w * 7) * (1 - t) * (1 - w * w) : 0;
        return V(k * x, y + w * hh, z - 0.012 * t + side * (puff * Math.sqrt(Math.max(0, 1 - w * w)) + fold));
      };
      const NV = 14;
      h.add(surf(28, NV + 2, (u, v) => {
        // round it, from the knot out; its last rows shut its end
        const row = Math.round(v * (NV + 2));
        const a = -u * TAU * k;
        const p = P(Math.min(1, row / NV), Math.sin(a), Math.cos(a) > 0 ? 1 : -0.7);
        if (row <= NV) return p;
        const mid = P(1, 0, 0).setX(k * 0.086);
        return row === NV + 1 ? p.setX(p.x + k * 0.0012).lerp(V(p.x, mid.y, mid.z), 0.4) : mid;
      }), c[0]);
      for (const [t, w] of [[0.36, 0], [0.62, 0.52], [0.62, -0.48], [0.88, 0.04]]) {
        const p = P(t, w, 1);
        h.add(blob(0.0068, 1, 1, 0.3, 14, 10).rotateX(-w * 0.5).rotateY(k * (t - 0.45) * 0.5).translate(p.x, p.y, p.z), c[1], 'bare');
      }
    }
    h.add(rbox(0.031, 0.038, 0.024, 0.011).translate(0, y, z + 0.021), shade(c[0], 0.9));
  },
  shells(h, c) {
    // beads on a string, a big scallop in front and a smaller one on each side
    const at = (t: number) => {
      const th = t * PI;
      const front = Math.max(0, Math.cos(th));
      return V(Math.sin(th) * (0.106 + 0.022 * front), 0.482 - 0.07 * front ** 1.3, Math.cos(th) * 0.1 + 0.032 * front);
    };
    const line: V3[] = [];
    for (let i = 0; i < 48; i++) line.push(at((i / 48) * 2 - 1));
    h.add(cord(line, 0.0042, true, 96), c[2], 'bare');
    for (const k of [-1, 1]) {
      for (const [t, big] of [[0.085, 0], [0.128, 1], [0.24, 1], [0.285, 0], [0.33, 1], [0.375, 0]]) {
        const p = at(k * t);
        h.add(blob(big ? 0.0125 : 0.0095, 1, 1, 1, 12, 9).translate(p.x, p.y, p.z), big ? c[1] : c[0], 'ink', { most: 0.007 });
      }
      const s = at(k * 0.184);
      scallop(h, 0.026, (g) => g.rotateZ(k * 0.22).rotateY(k * 0.5).translate(s.x, s.y - 0.012, s.z + 0.003), c[0], c[0]);
    }
    const p = at(0);
    const mid = p.y - 0.016;
    const rays = (q: V3) => {
      const y = q.y - (mid + 0.0273);
      const a = Math.atan2(q.x, -y) / 1.18;
      return Math.hypot(q.x, y) > 0.056 || Math.abs(Math.sin(((a + 1) / 2) * 7 * PI)) < 0.3 ? c[1] : c[0];
    };
    scallop(h, 0.044, (g) => g.translate(0, mid, p.z + 0.004), c[0], rays);
  },
  bell(h, c) {
    // a sleigh bell on a ribbon, with a bow
    const N = 56;
    h.add(surf(N, 5, (u, v) => {
      const row = Math.round(v * 5);
      const [r, y] = [[0.108, -0.012], [0.121, -0.012], [0.124, -0.005], [0.124, 0.006], [0.121, 0.012], [0.108, 0.012]][row];
      const th = u * TAU;
      return V(Math.sin(th) * r, 0.472 + 0.004 * Math.cos(th) + y, Math.cos(th) * r * 0.9 - 0.011);
    }), shade(c[0], 0.9), 'ink', { rims: [{ start: N, count: N, up: N }, { start: N * 4, count: N, up: -N }] });
    for (const k of [-1, 1]) {
      const { geo } = bowWing(k, 0.062, 0.011, 0.03, 0.017);
      h.add(geo.rotateX(-0.12).translate(k * 0.006, 0.462, 0.128), c[0]);
      // its ends, down beside the bell
      h.add(slab(3, 8, (u, v) => V(k * (0.01 + v * 0.036) + (u * 2 - 1) * k * 0.0125 * (0.75 + 0.45 * v), 0.456 - v * (0.062 - 0.012 * Math.abs(u * 2 - 1)), 0.122 + 0.02 * Math.sin(v * PI * 0.6)), 0.007), shade(c[0], 0.9));
    }
    jingle(h, 0.031, (g) => g.rotateX(-0.12).translate(0, 0.421, 0.156), { most: 0.008 }, c[1]);
    h.add(rbox(0.024, 0.026, 0.02, 0.009).rotateX(-0.12).translate(0, 0.461, 0.144), shade(c[0], 0.94));
  },
  garland(h, c) {
    // a fir garland round the neck with berries and a bow
    const roll = (th: number, a: number, r: number) => {
      const out = V(Math.sin(th), 0, Math.cos(th));
      return V(Math.sin(th) * 0.126, 0.464 + 0.011 * Math.cos(th), Math.cos(th) * 0.115 + 0.002).addScaledVector(out, Math.cos(a) * r).add(V(0, Math.sin(a) * r, 0));
    };
    h.add(surf(72, 12, (u, v) => roll(u * TAU, -2.6 + v * TAU, 0.0288)), shade(c[0], 0.6), 'ink', { like: surf(72, 12, (u, v) => roll(u * TAU, -2.6 + v * TAU, 0.0335)) });
    // its leaves, like scales: rows of them round it, each folded along its middle
    const leaves: number[][] = [[], []];
    const N = 24;
    for (let row = 0; row < 5; row++) for (let i = 0; i < N; i++) {
      const th = ((i + (row % 2) * 0.5) / N) * TAU;
      const a = -1.2 + row * 0.68;
      const turn = 0.26 * (row % 2 ? 1 : -1);
      const place = (along: number, side: number, up: number) => roll(th + along * 0.4, a + turn * along + side, 0.0288 + up);
      const [from, tip, left, right, ridge] = [place(0, 0, 0.0006), place(1, 0, 0.004), place(0.42, 0.34, 0.0012), place(0.42, -0.34, 0.0012), place(0.45, 0, 0.0048)];
      for (const t of [[from, right, ridge], [right, tip, ridge], [tip, left, ridge], [left, from, ridge]]) for (const p of t) leaves[(i + row) % 2].push(p.x, p.y, p.z);
    }
    leaves.forEach((xyz, i) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
      g.computeVertexNormals();
      h.add(g, shade(c[0], i ? 1.12 : 0.96), 'bare');
    });
    for (const th of [0.62, 1.2, 1.85, 2.6, -0.62, -1.2, -1.85, -2.6]) for (const [d, a] of [[-0.05, 0.12], [0.07, 0.34], [0.02, -0.28]]) {
      const p = roll(th + d, a, 0.0325);
      h.add(blob(0.0092, 1, 1, 1, 12, 9).translate(p.x, p.y, p.z), c[1], 'ink', { most: 0.005 });
    }
    const z = 0.163;
    const y = 0.462;
    for (const k of [-1, 1]) {
      const { geo } = bowWing(k, 0.06, 0.012, 0.032, 0.018);
      h.add(geo.translate(k * 0.006, y, z), c[1]);
      h.add(slab(3, 8, (u, v) => V(k * (0.007 + v * 0.03) + (u * 2 - 1) * k * 0.013 * (0.7 + 0.5 * v), y - 0.006 - v * (0.074 - 0.014 * Math.abs(u * 2 - 1)), z - 0.006 + 0.008 * Math.sin(v * PI)), 0.007), shade(c[1], 0.9));
    }
    h.add(rbox(0.025, 0.028, 0.02, 0.01).translate(0, y, z + 0.012), shade(c[1], 0.94));
  },
};

/** a ribbed fan shell facing +z, its hinge at the top (its line is that of a smooth shell as high as its ribs) */
function scallop(h: Hat, r: number, put: (g: THREE.BufferGeometry) => THREE.BufferGeometry, hinge: string, col: string | ((p: V3) => string)): void {
  const RIBS = 7;
  const shell = (kind: 'ribs' | 'under' | 'line') => {
    const ribs = kind === 'ribs';
    const P = (u: number, v: number, side: number) => {
      const a = (u * 2 - 1) * 1.18;
      const wave = ribs ? Math.abs(Math.sin(((u * RIBS) % 1) * PI)) : 1;
      const d = v * r * 1.6 * (ribs ? 0.95 + 0.06 * wave : 1) * (1 - 0.12 * (a / 1.18) ** 2);
      const dome = r * 0.34 * Math.sin(PI * Math.min(1, 0.16 + v * 0.8)) * Math.cos(a);
      const front = dome + (kind === 'under' ? 0 : r * (0.05 + 0.075 * wave * (ribs ? Math.min(1, v * 1.4) : Math.sin((v * PI) / 2)))) + 0.003;
      // (front and back meet along its edge, half way)
      return V(Math.sin(a) * d, r * 0.62 - Math.cos(a) * d, u === 0 || u === 1 || v === 0 || v === 1 ? dome / 2 : side > 0 ? front : -0.004);
    };
    const [nu, nv] = ribs ? [RIBS * 6, 10] : [21, 10];
    const face = surf(nu, nv, (u, v) => P(u, 1 - v, 1), false);
    return put(ribs ? face : join([face, surf(nu, nv, (u, v) => P(1 - u, 1 - v, -1), false)]));
  };
  h.add(shell('under'), col, 'ink', { like: shell('line'), most: 0.007, edge: 0.002 });
  h.add(shell('ribs'), col, 'bare');
  h.add(put(blob(r * 0.3, 1.25, 0.55, 0.6, 14, 10).translate(0, r * 0.62, r * 0.32)), hinge, 'ink', { most: r > 0.03 ? 0.007 : 0.005 });
}

// ---------------------------------------------------------------- on the back (heights from the feet)

/** a bag's flap, its underside on the bag: from its front edge over the top (0.1 deep, at height top) and down its outside; hw: half its width, len: all of its way, z: the bag's middle */
export const bagFlap = (hw: number, top: number, z: number, len: number) => slab(12, 18, (u, v) => {
  const x = (u * 2 - 1) * hw;
  const round = 1 - 0.16 * Math.abs(u * 2 - 1) ** 4;
  const s = v * len * (v > 0.7 ? 1 - (1 - round) * ((v - 0.7) / 0.3) : 1);
  // over the top, a rounded corner, then down
  if (s < 0.075) return V(x, top, z + 0.05 - s);
  if (s < 0.105) {
    const a = ((s - 0.075) / 0.03) * (PI / 2);
    return V(x, top - 0.019 + 0.019 * Math.cos(a), z - 0.025 - 0.0345 * Math.sin(a));
  }
  return V(x, top - 0.019 - (s - 0.105), z - 0.0595);
}, 0.0095);

const PACK_MAKERS: Record<string, (h: Hat, c: Colors) => void> = {
  satchel(h, c) {
    // a school bag: a stiff box, a flap over its back with two buckles, a tag
    const z = -0.168;
    h.add(rbox(0.215, 0.192, 0.1, 0.035).translate(0, 0.331, z), c[0]); // (clear of the flap over it, or bits of its line come out through that)
    h.add(bagFlap(0.112, 0.4415, z, 0.245), c[1]);
    for (const k of [-1, 1]) {
      h.add(rbox(0.024, 0.125, 0.008, 0.008).translate(k * 0.058, 0.325, z - 0.062), shade(c[0], 0.62), 'bare');
      h.add(rbox(0.034, 0.026, 0.012, 0.008).translate(k * 0.058, 0.288, z - 0.064), c[2], 'bare');
    }
    h.add(new THREE.TorusGeometry(0.026, 0.007, 8, 16, PI).translate(0, 0.446, z), shade(c[0], 0.62), 'bare');
    // a name tag hanging at the side
    h.add(rbox(0.036, 0.05, 0.008, 0.008).rotateY(PI / 2).rotateX(0.12).translate(0.116, 0.35, z), '#fbf4e6', 'bare');
  },
  creel(h, c) {
    // a woven fish basket with a lid, a tail sticking out of it
    const z = -0.185;
    const W = 0.118;
    const D = 0.07;
    const P = (u: number, y: number, out = 0) => {
      const a = u * TAU;
      const belly = 1 + 0.1 * Math.sin(PI * Math.min(1, Math.max(0, (y - 0.24) / 0.17))) ** 2;
      const sx = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.75;
      const sz = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75;
      return V(sx * (W * belly + out), y, z + sz * (D * belly + out));
    };
    // the weave: pale strips crossing over dark ones
    const rows = 7;
    const cols = 22;
    h.add(surf(cols * 2, rows, (u, v) => P(u, 0.24 + v * 0.17)), shade(c[0], 0.74), 'ink', { like: surf(SEG * 2, 12, (u, v) => P(u, 0.24 + v * 0.17)) });
    const bits: THREE.BufferGeometry[] = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if ((i + j) % 2) continue;
      bits.push(surf(4, 2, (u, v) => P((i - 0.13 + u * 1.26) / cols, 0.24 + ((j + 0.09 + v * 0.82) / rows) * 0.17, 0.0006 + 0.0014 * Math.sin(PI * u) ** 0.6 * (v === 0.5 ? 1 : 0.55)), false));
    }
    for (const b of bits) h.add(b, c[0], 'bare');
    h.add(surf(40, 4, (u, v) => {
      const e = P(-u, 0.24);
      return V(e.x * (1 - v), 0.24, z + (e.z - z) * (1 - v));
    }), shade(c[0], 0.7));
    const rim = (y: number, r: number) => h.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, i) => P(i / 28, y, 0.0045)), true), 84, r, 10, true), c[1], 'ink', { most: 0.006 });
    rim(0.245, 0.0085);
    rim(0.41, 0.0085);
    h.add(surf(40, 6, (u, v) => {
      const e = P(u, 0.415);
      return V(e.x * (1 - v), 0.415 + 0.028 * Math.sin((v * PI) / 2), z + (e.z - z) * (1 - v));
    }), (p) => (Math.sin(p.x * 210) * Math.sin((p.z - z) * 260) > 0 ? c[0] : shade(c[0], 0.84)));
    // the catch: a tail and its owner's back end, up out of the lid
    const body = new Horn([V(0.03, 0.4, z), V(0.052, 0.448, z - 0.01), V(0.078, 0.488, z - 0.022)], [0.034, 0.029, 0.012], V(0, 0, 1), 1, 0.6);
    h.add(body.geo(16, 12), c[2]);
    const tail = new THREE.Shape();
    tail.moveTo(0, -0.012);
    tail.quadraticCurveTo(-0.02, 0.03, -0.045, 0.062);
    tail.quadraticCurveTo(-0.01, 0.052, 0, 0.034);
    tail.quadraticCurveTo(0.01, 0.052, 0.045, 0.062);
    tail.quadraticCurveTo(0.02, 0.03, 0, -0.012);
    h.add(new THREE.ExtrudeGeometry([tail], { depth: 0.008, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1, curveSegments: 8 }).translate(0, 0, -0.004).rotateZ(-0.5).translate(0.08, 0.488, z - 0.024), shade(c[2], 0.82));
  },
  puffin(h, c) {
    // a plush puffin hugging the player's back, looking behind them
    const z = -0.195;
    const y = 0.33;
    const egg = (g: THREE.BufferGeometry, k: number) => g.scale(0.098 * k, 0.118 * k, 0.082 * k).translate(0, y, z);
    h.add(egg(new THREE.SphereGeometry(1, 26, 20), 1), (p) => {
      const dx = p.x / 0.098;
      const dy = (p.y - y) / 0.118;
      const back = p.z < z + 0.012;
      if (!back) return c[0];
      // a white belly, a black neck band, white cheeks, a black cap
      if (dy < -0.05 && Math.hypot(dx / 0.76, (dy + 0.5) / 0.62) < 1) return c[1];
      if (dy > 0.06 && dy < 0.66 && Math.hypot((Math.abs(dx) - 0.36) / 0.3, (dy - 0.36) / 0.3) < 1) return c[1];
      return c[0];
    });
    const fz = (x: number, yy: number) => z - 0.082 * Math.sqrt(Math.max(0, 1 - (x / 0.098) ** 2 - ((yy - y) / 0.118) ** 2));
    for (const k of [-1, 1]) {
      const ex = k * 0.036;
      const ey = y + 0.052;
      h.add(blob(0.0125, 1, 1, 0.5, 12, 10).translate(ex, ey, fz(ex, ey) - 0.001), '#1c1a1f', 'bare');
      h.add(blob(0.0042).translate(ex + 0.004, ey + 0.005, fz(ex, ey) - 0.0075), '#ffffff', 'bare');
      // wings held out a little, and orange feet
      h.add(blob(1, 0.022, 0.062, 0.04, 14, 12).rotateZ(k * 0.42).translate(k * 0.104, y - 0.022, z + 0.004), shade(c[0], 1.06));
      h.add(blob(1, 0.028, 0.013, 0.036, 12, 8).rotateY(k * -0.25).translate(k * 0.042, y - 0.114, z - 0.042), c[2]);
    }
    const bz = fz(0, y + 0.032);
    const beak = new Horn([V(0, y + 0.034, bz + 0.014), V(0, y + 0.036, bz - 0.012), V(0, y + 0.028, bz - 0.036), V(0, y + 0.012, bz - 0.052)], [0.032, 0.029, 0.018, 0.002], V(0, 1, 0), 0.6, 1);
    h.add(beak.geo(18, 16), (p) => {
      const d = bz - p.z;
      return d < 0.006 ? '#56677c' : d < 0.0125 ? '#f4cf57' : c[2];
    });
  },
  guitar(h, c) {
    // an acoustic guitar worn aslant, its neck up past one shoulder
    const g = (list: [THREE.BufferGeometry, Paint, ('ink' | 'bare')?, InkOpts?][]) => {
      const m = new THREE.Matrix4().compose(V(-0.025, 0.31, -0.151), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, PI, 0.62)), V(1, 1, 1));
      for (const [geo, paint, kind, line] of list) {
        // painted before it is turned
        const n = geo.index ? geo.toNonIndexed() : geo;
        const cols = typeof paint === 'function' ? paint : null;
        h.add(n.applyMatrix4(m), cols ? (p) => cols(p.clone().applyMatrix4(m.clone().invert())) : paint, kind, line);
      }
    };
    const body = (k: number) => {
      const s = new THREE.Shape();
      const pts: [number, number][] = [];
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * TAU;
        const y = Math.cos(a);
        const w = 0.088 + 0.02 * -y - 0.024 * Math.exp(-(((y - 0.22) / 0.3) ** 2));
        pts.push([Math.sin(a) * w * k, y * 0.108 * k]);
      }
      s.setFromPoints(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      return s;
    };
    const ex = (s: THREE.Shape, d: number, b = 0.004) => new THREE.ExtrudeGeometry([s], { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 6 });
    g([
      [ex(body(1), 0.045).translate(0, 0, -0.024), (p) => (Math.abs(p.z) < 0.017 ? c[1] : c[0])],
      [new THREE.CylinderGeometry(0.028, 0.028, 0.004, 24).rotateX(PI / 2).translate(0, 0.02, 0.0265), '#2a1a14', 'bare'],
      [new THREE.TorusGeometry(0.031, 0.0035, 6, 28).translate(0, 0.02, 0.0265), c[2], 'bare'],
      [rbox(0.07, 0.014, 0.01, 0.005).translate(0, -0.055, 0.029), c[1], 'bare'],
      [rbox(0.027, 0.24, 0.016, 0.006).translate(0, 0.185, 0.026), c[1]],
      [rbox(0.042, 0.062, 0.014, 0.008).translate(0, 0.325, 0.022), c[1]],
      ...[-1, 1].flatMap((k) => [0, 1, 2].map((i): [THREE.BufferGeometry, Paint, 'bare'] => [blob(0.0075).translate(k * 0.027, 0.305 + i * 0.02, 0.022), c[2], 'bare'])),
      ...[-1.5, -0.5, 0.5, 1.5].map((i): [THREE.BufferGeometry, Paint, 'bare'] => [new THREE.CylinderGeometry(0.0011, 0.0011, 0.37, 4).translate(i * 0.0055, 0.13, 0.0365), '#f4efe4', 'bare']),
    ]);
  },
  logs(h, c) {
    // a wooden carrying frame with firewood tied on it
    const z = -0.14;
    for (const k of [-1, 1]) {
      h.add(new THREE.CylinderGeometry(0.0125, 0.014, 0.3, 12).rotateZ(k * -0.06).translate(k * 0.085, 0.355, z), c[2]);
      h.add(new THREE.CylinderGeometry(0.0115, 0.0125, 0.1, 10).rotateX(PI / 2 - 0.12).translate(k * 0.078, 0.243, z - 0.045), c[2]);
    }
    h.add(new THREE.CylinderGeometry(0.0115, 0.0115, 0.2, 10).rotateZ(PI / 2).translate(0, 0.255, z), c[2]);
    h.add(new THREE.CylinderGeometry(0.0115, 0.0115, 0.19, 10).rotateZ(PI / 2).translate(0, 0.45, z), c[2]);
    const log = (x: number, y: number, zz: number, r: number, len: number, turn: number) => {
      const g = new THREE.CylinderGeometry(r, r, len, 14, 1);
      g.rotateZ(PI / 2).rotateX(turn);
      h.add(g.translate(x, y, zz), (p) => (Math.abs(p.x - x) > len / 2 - 0.0005 ? c[1] : c[0]), 'ink', { most: 0.011 });
      for (const k of [-1, 1]) for (const rr of [0.62, 0.3]) h.add(new THREE.TorusGeometry(r * rr, 0.0018, 4, 16).rotateY(PI / 2).translate(x + k * (len / 2 + 0.0005), y, zz), shade(c[1], 0.72), 'bare');
    };
    log(0.004, 0.281, z - 0.034, 0.031, 0.255, 0.2);
    log(-0.008, 0.279, z - 0.092, 0.029, 0.235, 0.9);
    log(-0.004, 0.337, z - 0.032, 0.03, 0.24, 1.7);
    log(0.01, 0.335, z - 0.089, 0.031, 0.26, 2.4);
    log(0.0, 0.392, z - 0.035, 0.031, 0.25, 0.5);
    log(-0.006, 0.389, z - 0.09, 0.027, 0.23, 3.1);
    // the rope round them
    for (const x of [-0.062, 0.062]) {
      const pts = [V(x, 0.256, z + 0.006), V(x, 0.248, z - 0.06), V(x, 0.262, z - 0.122), V(x, 0.335, z - 0.126), V(x, 0.405, z - 0.115), V(x, 0.424, z - 0.06), V(x, 0.425, z)];
      h.add(cord(pts, 0.0062, false, 40), '#e8d9b0', 'bare');
    }
  },
  turtle(h, c) {
    // a turtle's shell: big plates, a pale scalloped rim
    const z = -0.128;
    const D = (x: number, y: number, k = 1) => 0.088 * Math.sqrt(Math.max(0, 1 - x * x - y * y)) ** 0.9 * k;
    const RX = 0.128;
    const RY = 0.15;
    const y0 = 0.345;
    const at = (x: number, y: number, out = 0) => V(x * RX, y0 + y * RY, z - D(x, y) - out);
    h.add(surf(36, 14, (u, v) => {
      const a = u * TAU;
      const r = Math.sin((1 - v) * PI * 0.5);
      return at(Math.sin(a) * r, Math.cos(a) * r);
    }), c[2]);
    // plates: one in the middle, six round it, raised, with soft corners
    const cell = (cx: number, cy: number, r: number, turn: number) => {
      h.add(surf(24, 5, (u, v) => {
        const a = u * TAU;
        const hex = Math.cos(PI / 6) / Math.cos((((a + turn) % (PI / 3)) + PI / 3) % (PI / 3) - PI / 6);
        const k = (1 - v) * r * (0.35 + 0.65 * hex);
        return at(Math.max(-0.99, Math.min(0.99, cx + Math.sin(a) * k)), Math.max(-0.99, Math.min(0.99, cy + Math.cos(a) * k)), 0.011 * Math.min(1, v * 4) - (v === 0 ? 0.004 : 0));
      }), (p) => (Math.hypot((p.x / RX - cx) / r, ((p.y - y0) / RY - cy) / r) < 0.45 ? shade(c[0], 1.14) : c[0]), 'trim');
    };
    cell(0, 0, 0.33, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 3 + PI / 6;
      cell(Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0.29, 0);
    }
    const edge = Array.from({ length: 60 }, (_, i) => {
      const a = (i / 60) * TAU;
      const k = 1.0 + 0.025 * Math.cos(a * 15);
      return V(Math.sin(a) * RX * k, y0 + Math.cos(a) * RY * k, z - 0.006);
    });
    h.add(cord(edge, 0.016, true, 160), c[1]);
  },
};

// ---------------------------------------------------------------- on the things that are models of their own
/** What is added to a model (wearmodel.ts) in code. on: how far back a backpack's outside is at a place on it. */
const EXTRAS: Record<string, (h: Hat, c: Colors, on: (x: number, y: number) => number) => void> = {
  hat_elf(h) {
    // a bell at its tip
    jingle(h, 0.125, (g) => g.rotateX(0.1).rotateZ(-0.2).translate(-1.12, 0.955, 0.315), { most: 0.04 });
  },
  hat_tree(h, c) {
    // dark between its branches, where the head would show
    h.add(crownOf(domePts(rimR(0, h.E + 0.12), h.E + 0.12, 1.02), 0).geo(32), shade(c[0], 0.6), 'bare');
    // the star on its top: five points, each with a ridge
    const tip = V(0, 1.93, -0.01);
    const at = (i: number, z = 0) => {
      const [a, k] = [PI / 2 + (i * PI) / 5, i % 2 ? 0.165 : 0.36];
      return V(Math.cos(a) * k, Math.sin(a) * k * 0.94, z);
    };
    const faces: V3[] = [];
    for (let i = 0; i < 10; i++) faces.push(V(0, 0, 0.115), at(i), at(i + 1), V(0, 0, -0.115), at(i + 1), at(i));
    const gold = new THREE.BufferGeometry().setFromPoints(faces);
    gold.computeVertexNormals();
    h.add(gold.translate(tip.x, tip.y, tip.z), GOLD);
    h.add(new THREE.CylinderGeometry(0.05, 0.27, 0.36, 20).translate(0, 1.59, -0.01), shade(c[0], 0.92), 'bare');
    // glass balls, each with a gleam
    const [b, g, r] = ['#5f9fd8', GOLD, '#dc4138'];
    const balls: [number, number, number, string][] = [
      [0.347, 1.572, -0.014, b], [-0.35, 1.579, -0.002, b], [-0.199, 1.439, 0.444, g], [-0.233, 1.438, -0.422, r], [0.218, 1.413, -0.447, g],
      [0.234, 1.398, 0.424, r], [0.75, 1.004, 0.012, g], [-0.744, 1.012, 0, g], [0.417, 0.982, -0.616, r], [-0.447, 1.008, 0.592, r],
      [-0.465, 1.003, -0.597, g], [0.481, 0.981, 0.562, g], [0.689, 0.546, -0.69, g], [-0.021, 0.553, -0.978, r], [0.014, 0.542, 0.994, r],
      [-0.678, 0.538, 0.707, g], [1.022, 0.521, 0.008, b], [-0.995, 0.506, 0, r], [0.779, 0.494, 0.678, b], [-0.776, 0.416, -0.74, b],
    ];
    for (const [x, y, z, color] of balls) {
      const k = y > 1.2 ? 0.095 : y > 0.8 ? 0.11 : 0.12;
      h.add(blob(k, 1, 1.04, 1, 14, 10).translate(x, y, z), color, 'ink', { most: 0.035 });
      const out = V(x, 0, z).normalize();
      h.add(blob(k * 0.24, 1, 1, 1, 8, 6).translate(x + out.x * k * 0.72 - out.z * k * 0.3, y + k * 0.45, z + out.z * k * 0.72 + out.x * k * 0.3), '#fffdf8', 'bare');
    }
  },
  hat_snowman(h, c) {
    // a snowball with a face, a knitted band round it (the model is its top hat)
    const E = h.E;
    const cr = crownOf(domePts(rimR(0.07, E), E, 1.37, 2.15), 0.07);
    h.add(cr.geo(SEG, cr.sAt(E + 0.2)), '#fbfdff');
    h.add(knitCuff(cr, 40, E - 0.02, E + 0.27, 0.06), c[1]);
    for (const k of [-1, 1]) {
      h.add(mount(blob(0.088, 0.88, 1.12, 0.42, 18, 12), cr, k * 0.29, cr.sAt(0.87), 0.002), '#2b2426', 'bare');
      h.add(mount(blob(0.029, 1, 1, 0.5), cr, k * 0.29 - 0.03, cr.sAt(0.905), 0.034), '#ffffff', 'bare');
      h.add(mount(blob(0.1, 1.15, 0.7, 0.07, 18, 10), cr, k * 0.55, cr.sAt(0.665), 0), '#f7b9bd', 'bare');
    }
    // the carrot, a little to one side
    const z = cr.at(cr.sAt(0.72)).r;
    h.add(new Horn([V(0, 0.72, z - 0.07), V(0.01, 0.72, z + 0.06), V(0.06, 0.715, z + 0.16), V(0.13, 0.725, z + 0.26)], [0.1, 0.094, 0.062, 0.006], V(0, 1, 0)).geo(18, 16), '#f0893a', 'ink', { edge: 0.02 });
    for (let i = -2; i <= 2; i++) h.add(mount(blob(0.038, 1, 1, 0.5, 12, 9), cr, i * 0.14, cr.sAt(0.51 + 0.024 * i * i), 0.002), '#2b2426', 'bare');
  },
  pack_sack(h, c) {
    // what is in it: a present, a sugar cane and a bear
    const other = c[0] === '#3f8f5f' ? '#cf3b36' : '#3f8f5f';
    const box = (g: THREE.BufferGeometry) => g.rotateY(0.35).rotateZ(0.16).translate(0.056, 0.458, -0.199);
    h.add(box(rbox(0.074, 0.072, 0.07, 0.006)), GOLD);
    h.add(box(rbox(0.016, 0.0745, 0.0725, 0.003)), other, 'bare');
    h.add(box(rbox(0.0765, 0.0745, 0.016, 0.003)), other, 'bare');
    for (const k of [-1, 1]) h.add(box(bowWing(k, 0.036, 0.007, 0.019, 0.011).geo.rotateX(-0.9).translate(k * 0.003, 0.046, 0)), other, 'ink', { most: 0.006 });
    h.add(box(blob(0.0085, 1, 1, 1, 12, 9).translate(0, 0.0455, 0)), shade(other, 0.86), 'bare');
    candyCane(h, 0.112, 0.021, 0.0088, new THREE.Matrix4().compose(V(-0.006, 0.408, -0.236), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.5, 0.12)), V(1, 1, 1)), '#d8403b', { most: 0.006 });
    const fur = '#b98252';
    const bear = (g: THREE.BufferGeometry) => g.rotateX(0.12).rotateY(PI - 0.3).rotateZ(-0.1).translate(-0.062, 0.459, -0.205);
    h.add(bear(blob(0.04, 1.06, 0.98, 0.94, 22, 16)), fur);
    for (const k of [-1, 1]) {
      h.add(bear(blob(0.0165, 1, 1, 0.6, 14, 10).translate(k * 0.03, 0.031, -0.002)), fur, 'ink', { most: 0.007 });
      h.add(bear(blob(0.0095, 1, 1, 0.5, 12, 8).translate(k * 0.0295, 0.0305, 0.0065)), '#ecd0a8', 'bare');
      h.add(bear(blob(0.0052, 1, 1.1, 0.6, 12, 8).translate(k * 0.0165, 0.0075, 0.0345)), '#241b1c', 'bare');
    }
    h.add(bear(blob(0.0195, 1.1, 0.86, 0.66, 16, 12).translate(0, -0.0085, 0.031)), '#ecd0a8', 'bare');
    h.add(bear(blob(0.0062, 1.25, 0.85, 0.7, 12, 8).translate(0, -0.002, 0.0432)), '#241b1c', 'bare');
  },
  pack_gingerbread(h, c, on) {
    // its face, and icing round its wrists and ankles (x and y as on the cookie, seen from behind the player)
    const at = (x: number, y: number, out = 0) => {
      const [px, py] = [-0.33 * (x + 0.013), 0.342 + 0.34 * y];
      return V(px, py, on(px, py) - out);
    };
    const line = (pts: [number, number][], r: number, color: string) => h.add(cord(pts.map(([x, y]) => at(x, y, r * 0.35)), r, false, pts.length * 4), color, 'bare');
    const dark = '#3f2417';
    for (const k of [-1, 1]) {
      const e = at(k * 0.092, 0.3);
      h.add(blob(0.0118, 1, 1.12, 0.55, 16, 12).translate(e.x, e.y, e.z), dark, 'bare');
      h.add(blob(0.0036, 1, 1, 0.6).translate(e.x + 0.0036, e.y + 0.0045, e.z - 0.0056), '#fffdf8', 'bare');
      h.add(surf(24, 6, (u, v) => at(k * 0.17 + Math.cos(u * TAU) * 0.043 * (1 - v), 0.215 + Math.sin(u * TAU) * 0.027 * (1 - v), 0.0022)), '#e9907f', 'bare');
      // zigzags of icing: across an arm, across a leg
      for (const [x0, y0, x1, y1] of [[0.337, 0.078, 0.243, -0.098], [0.283, -0.262, 0.05, -0.378]]) {
        const [dx, dy] = [x1 - x0, y1 - y0];
        const l = Math.hypot(dx, dy);
        const n = Math.round(l * 46);
        line(Array.from({ length: n + 1 }, (_, i) => {
          const [t, w] = [i / n, Math.sin((i / n) * PI * Math.round(l * 19)) * 0.019];
          return [k * (x0 + dx * t - (dy / l) * w), y0 + dy * t + (dx / l) * w] as [number, number];
        }), 0.0042, c[1]);
      }
    }
    line(Array.from({ length: 13 }, (_, i) => {
      const a = PI * (1.07 + (i / 12) * 0.86);
      return [Math.cos(a) * 0.098, 0.247 + Math.sin(a) * 0.09] as [number, number];
    }), 0.0036, dark);
  },
  pack_fireplace(h) {
    // stockings hung from the mantel, and a garland along it
    const z = -0.2405;
    const sock = () => {
      const s = new THREE.Shape();
      s.moveTo(-0.0115, 0.03);
      s.lineTo(-0.0125, -0.006);
      s.quadraticCurveTo(-0.0135, -0.03, 0.006, -0.0315);
      s.quadraticCurveTo(0.03, -0.0335, 0.0315, -0.0195);
      s.quadraticCurveTo(0.0315, -0.0085, 0.0165, -0.0065);
      s.quadraticCurveTo(0.0115, -0.004, 0.0115, 0.004);
      s.lineTo(0.0115, 0.03);
      s.closePath();
      return new THREE.ExtrudeGeometry([s], { depth: 0.009, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 6 }).translate(0, 0, -0.0045);
    };
    ([[-0.108, '#cf3b36', 0.05], [0.1, '#3f8f5f', -0.06]] as const).forEach(([x, color, turn]) => {
      const put = (g: THREE.BufferGeometry) => g.rotateY(PI).rotateZ(turn).translate(x, 0.392, z);
      h.add(put(sock()), color, 'ink', { most: 0.008 });
      h.add(put(rbox(0.035, 0.019, 0.022, 0.007).translate(0, 0.0315, 0)), '#fffdf8', 'ink', { most: 0.008 });
    });
    const line = (t: number) => V((t * 2 - 1) * 0.146, 0.444 - 0.016 * Math.abs(Math.sin(t * PI * 2)) ** 0.9, z - 0.004);
    h.add(fleece(Array.from({ length: 25 }, (_, i) => line(i / 24)), 0.0098), '#4a9e5c', 'ink', { most: 0.007 });
    [0.09, 0.25, 0.41, 0.59, 0.75, 0.91].forEach((t, i) => {
      const p = line(t);
      h.add(blob(0.0088, 1, 1, 1, 14, 10).translate(p.x, p.y - 0.005, p.z - 0.009), i % 2 ? GOLD : '#dc4138', 'ink', { most: 0.005 });
    });
    for (const k of [-1, 1]) h.add(bowWing(k, 0.027, 0.006, 0.0145, 0.009).geo.rotateY(PI).translate(k * -0.002, 0.444, z - 0.013), '#dc4138', 'ink', { most: 0.006 });
    h.add(blob(0.0068, 1, 1.1, 0.8, 12, 9).translate(0, 0.444, z - 0.02), '#b8322b', 'bare');
  },
  hat_lobster(h, c) {
    // its tail hangs down the back of the neck: ringed pieces, each smaller, and a fan
    const at = (a: number, out: number) => V(0, 0.02 + Math.sin(a) * (1.1 + out), -Math.cos(a) * (1.1 + out));
    for (let i = 0; i < 4; i++) {
      const a = 0.02 - i * 0.17;
      const w = 0.33 - i * 0.045;
      h.add(blob(1, w, 0.135, 0.115, 18, 12).rotateX(-a * 0.9).translate(0, at(a, 0.06).y, at(a, 0.06).z), i % 2 ? shade(c[0], 0.92) : c[0]);
    }
    const end = at(-0.72, 0.08);
    for (const [k, len, w] of [[-2, 0.2, 0.085], [2, 0.2, 0.085], [-1, 0.24, 0.095], [1, 0.24, 0.095], [0, 0.25, 0.1]]) {
      h.add(blob(1, w, len, 0.045, 14, 10).translate(0, -len * 0.8, 0).rotateZ(k * 0.42).rotateX(-0.35).translate(end.x, end.y, end.z - 0.01 * (2 - Math.abs(k))), shade(c[0], k ? 0.9 : 1.04));
    }
  },
  pack_camping(h, c) {
    const z = -0.211;
    // a rolled mat on top, held by two straps
    const r = 0.043;
    const y = 0.519;
    h.add(new THREE.CapsuleGeometry(r, 0.19, 6, 22).rotateZ(PI / 2).translate(0, y, z), c[2]);
    for (const k of [-1, 1]) {
      // its rolled ends
      h.add(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.022, 22).rotateZ(PI / 2).translate(k * 0.128, y, z), c[2]);
      const coil = Array.from({ length: 40 }, (_, i) => {
        const a = (i / 39) * TAU * 2.2;
        const q = r * (0.12 + 0.72 * (i / 39));
        return V(k * 0.1395, y + Math.sin(a) * q, z + Math.cos(a) * q);
      });
      h.add(cord(coil, 0.0028, false, 90), shade(c[2], 0.66), 'bare');
      h.add(new THREE.CylinderGeometry(r * 1.1, r * 1.1, 0.021, 24, 1, true).rotateZ(PI / 2).translate(k * 0.062, y, z), '#7a4f2e');
      h.add(rbox(0.026, 0.024, 0.01, 0.006).translate(k * 0.062, y + 0.004, z - r * 1.12), '#eebc52', 'bare');
    }
    // a brass lantern at one side
    const lamp = (geo: THREE.BufferGeometry, paint: Paint, kind: 'ink' | 'bare' = 'ink') => h.add(geo.translate(0.152, 0, z + 0.01), paint, kind);
    const brass = '#d9a63f';
    lamp(new THREE.CylinderGeometry(0.023, 0.027, 0.018, 16).translate(0, 0.292, 0), brass);
    lamp(new THREE.SphereGeometry(0.0235, 16, 12).scale(1, 1.22, 1).translate(0, 0.327, 0), '#fff1c0');
    lamp(new THREE.CylinderGeometry(0.012, 0.0235, 0.018, 16).translate(0, 0.36, 0), brass);
    lamp(new THREE.CylinderGeometry(0.009, 0.012, 0.012, 12).translate(0, 0.374, 0), shade(brass, 0.85), 'bare');
    for (const a of [0, PI / 2]) lamp(new THREE.TorusGeometry(0.029, 0.0032, 6, 26).scale(1, 1.25, 1).rotateY(a).translate(0, 0.327, 0), brass, 'bare');
    lamp(new THREE.TorusGeometry(0.018, 0.0032, 6, 18, PI).translate(0, 0.378, 0), shade(brass, 0.8), 'bare');
    h.add(rbox(0.05, 0.012, 0.012, 0.004).translate(0.134, 0.398, z + 0.01), '#7a4f2e', 'bare');
    // an enamel mug at the other
    const mug = (geo: THREE.BufferGeometry, paint: Paint, kind: 'ink' | 'bare' = 'ink') => h.add(geo.rotateX(0.3).rotateZ(-0.25).translate(-0.157, 0.305, z), paint, kind);
    mug(new THREE.CylinderGeometry(0.031, 0.027, 0.05, 22), '#fbf7ee');
    mug(new THREE.TorusGeometry(0.031, 0.0045, 8, 24).rotateX(PI / 2).translate(0, 0.026, 0), '#3f6ea8', 'bare');
    mug(new THREE.CylinderGeometry(0.027, 0.027, 0.003, 20).translate(0, 0.0245, 0), '#e6ddcb', 'bare');
    mug(new THREE.TorusGeometry(0.0195, 0.0052, 8, 18).translate(-0.041, 0, 0), '#e4dac6', 'bare');
    h.add(cord([V(-0.118, 0.402, z), V(-0.145, 0.388, z), V(-0.176, 0.345, z)], 0.0045, false, 12), '#7a4f2e', 'bare');
  },
  pack_chest(h) {
    // the gold and a pearl in the gap under the lid
    const coins: [number, number, number, number][] = [[-0.07, 0.369, -0.236, 0.3], [-0.04, 0.375, -0.243, -0.2], [-0.008, 0.371, -0.24, 0.5], [0.024, 0.377, -0.244, 0.1], [0.056, 0.371, -0.238, -0.4], [0.079, 0.367, -0.23, 0.2], [-0.024, 0.383, -0.226, 0], [0.04, 0.384, -0.226, 0.3], [-0.058, 0.382, -0.224, -0.1]];
    for (const [x, y, z, a] of coins) h.add(new THREE.CylinderGeometry(0.0165, 0.0165, 0.006, 16).rotateX(0.62 + a * 0.3).rotateZ(a).translate(x, y, z), '#f7cf52');
    h.add(blob(0.0105, 1, 1, 1, 12, 10).translate(0.009, 0.388, -0.243), '#fdf6ee');
  },
  pack_cabin(h) {
    // lit windows at both sides
    for (const k of [-1, 1]) {
      h.add(rbox(0.054, 0.05, 0.006, 0.004).rotateY(PI / 2).translate(k * 0.0905, 0.302, -0.1935), '#ffe28c', 'bare');
      h.add(rbox(0.0055, 0.052, 0.008, 0.001).rotateY(PI / 2).translate(k * 0.0912, 0.302, -0.1935), '#fbf6ec', 'bare');
      h.add(rbox(0.056, 0.0055, 0.008, 0.001).rotateY(PI / 2).translate(k * 0.0912, 0.302, -0.1935), '#fbf6ec', 'bare');
    }
  },
};

// ---------------------------------------------------------------- making them

/** the spine bone's height (packs and scarves hang on it) */
export const SPINE = 0.3225;

const cache = new Map<string, THREE.Group | null>();
function made(key: string, build: () => THREE.Group | null): THREE.Group | null {
  if (!cache.has(key)) cache.set(key, build());
  const g = cache.get(key);
  return g ? g.clone() : null;
}
/** the same for a mask made to go under one hat: there are thousands of those, so only the last few are kept (one that is still worn stays with whoever wears it) */
const lately = new Map<string, THREE.Group | null>();
function madeLately(key: string, build: () => THREE.Group | null): THREE.Group | null {
  const g = lately.has(key) ? lately.get(key)! : build();
  lately.delete(key);
  lately.set(key, g);
  if (lately.size > 24) {
    const [old, thing] = lately.entries().next().value!;
    lately.delete(old);
    thing?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
  return g ? g.clone() : null;
}

/** the masks and goggles that are held by one: where it leaves them, how high and how wide it is, its colour */
const STRAPS: Record<string, [th: number, y: number, wide: number, r: number, color: string]> = {
  face_snorkel: [0.86, -0.12, 0.08, 1.12, '#3b3e47'],
  face_steam: [0.74, -0.132, 0.09, 1.08, '#7a4f35'],
  face_visor: [0.86, -0.117, 0.07, 1.07, '#3b3e4c'],
  face_vr: [1.1, -0.118, 0.12, 1.12, '#bfc2cb'],
};

/** the opening of a hat that is closed round the face, seen from the front (head bone): its middle, half its width, half its height; how big a mask is in it (1: as in `MASKS`) and how high the middle of its face then is */
export const WINDOWS: Record<string, readonly [x: number, y: number, a: number, b: number, big: number, mid: number]> = {
  astronaut: [-0.005, 0.21, 0.16, 0.095, 1, 0.21],
  diver: [0.0025, 0.237, 0.132, 0.116, 1, 0.235],
  gumiho: [0, 0.168, 0.216, 0.112, 1.25, 0.2],
  ninja: [0, 0.212, 0.21, 0.036, 1, 0.21],
};
/** what covers the whole face: under such a hat it is seen in its opening, so much smaller and higher than else that eyes, nose and mouth fit in it (null: it stays as it is, the player's own eyes or mouth are seen with it) */
export const MASKS: Record<string, readonly [size: number, up: number] | null> = {
  foxmask: [0.8, 0], dokkaebi: [0.78, -0.012], hahoe: [0.78, 0.005], tigermask: [0.8, 0], spirit: [0.88, -0.004], flowerskull: [0.78, 0.004], plague: [0.7, -0.002], gasmask: [0.68, 0.014],
  opera: null, masque: null, heromask: null, beard: null, santa: null,
};
/** A mask under a hat with an opening: towards the edge of it the mask lies down on the face, and what of it is wider than the opening (ears, horns, the chin) stays under the hat. */
export function inWindow([x, y, a, b, big, mid]: (typeof WINDOWS)[string], fit: (typeof MASKS)[string]) {
  const size = fit ? Math.min(1, fit[0] * big) : 1;
  return (geo: THREE.BufferGeometry) => {
    const g = geo.clone(), from = geo.attributes.position, at = new Float32Array(from.count * 3), p = V();
    for (let i = 0; i < from.count; i++) {
      p.fromBufferAttribute(from, i);
      const off = p.clone().sub(behind(p)), side = p.z < 0.02;
      if (fit) p.set(x + (p.x - x) * size, mid + fit[1] + (p.y - 0.21) * size, 0);
      const out = side ? 2 : Math.hypot(((p.x - x) / a) ** 2, ((p.y - y) / b) ** 2) ** 0.5, gone = smooth(1, 1.15, out);
      behind(p, fit ? 1.03 - 0.07 * gone : 1 - 0.04 * gone).addScaledVector(off, fit ? 1 - 0.92 * smooth(0.4, 1, out) : 1 - gone).toArray(at, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    return g;
  };
}

/** what is worn on top of a hat, not under it (the ninja's hood leaves only a slit for the eyes): how much bigger, how much further out and how much lower it is there, and how far it leans out towards its lower end (less than 0: towards its upper end) */
export const OVER: Record<string, Record<string, readonly [big: number, out: number, down?: number, lean?: number]>> = {
  ninja: {
    foxmask: [1.08, 0.028], dokkaebi: [1.08, 0.028], hahoe: [1.08, 0.028], tigermask: [1.08, 0.038], spirit: [1.08, 0.028], flowerskull: [1.08, 0.028],
    plague: [1.1, 0.055, 0, -0.18], gasmask: [1.08, 0.055], ninjamask: [1.03, 0.004, 0.016, 0.3], pacifier: [1, 0.03], fishbite: [1, 0.035], roseteeth: [1, 0.02],
  },
};
function onTop([big, out, down = 0, lean = 0]: (typeof OVER)[string][string]): THREE.Matrix4 {
  const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
  return at(HC.x, HC.y - down, HC.z + out).multiply(new THREE.Matrix4().makeShear(0, 0, 0, -lean, 0, 0)).scale(V(big, big, big)).multiply(at(-HC.x, -HC.y, -HC.z));
}
/** What lies on the face and has parts that stand up or out into a hat (ears, horns, a forehead, petals): they go in under it. Goggles and the like are worn in front of it. A number: how high the upper edge of its eyes is; they stay in sight under the hat. */
export const TUCKED: Record<string, number | 'mask' | 'ring'> = {
  foxmask: 0.272, dokkaebi: 0.311, hahoe: 0.25, tigermask: 0.26, spirit: 0.255, flowerskull: 0.25, plague: 0.326, gasmask: 0.265,
  opera: 'mask', masque: 'mask', heromask: 'mask', petals: 'ring', mane: 'ring',
};
/** the masks that hang out over the edge of a hat's opening */
export const OUT: Record<string, readonly string[]> = { gumiho: ['plague', 'gasmask'] };
/** whether it is a mask over the whole face */
export const masks = (face: number): boolean => typeof TUCKED[FACES[face]?.id ?? ''] === 'number';
/** the cord that ties a hat under the chin (a turn, a height, how far off the head): it runs behind a mask */
export const CORDS: Record<string, (th: number, e: number, r: number) => boolean> = {
  shogun: (th, e, r) => (r < 1.16 && e < 0.28 && Math.abs(th) < 1.08) || (e < -0.38 && Math.abs(th) < 0.65),
};
/** a hat over what is on the face: its name (its wardrobe name, or that of one found in the game), its model when it is one, and itself as it is worn on the head bone */
export interface HatOver {
  id: string;
  model?: string;
  hat: () => THREE.Object3D | null;
}
/** how much room a hat leaves under it, once it has been felt out (the last few) */
const rooms = new Map<string, Room>();
/** how a thing on the face lies with a hat on: on top of it, in its opening, or tucked in under it */
function withHat(id: string, over?: HatOver | null): { on?: THREE.Matrix4; under?: (geo: THREE.BufferGeometry) => THREE.BufferGeometry; key: string; few?: boolean; late?: string } {
  if (!over) return { key: '' };
  const key = `:${over.id}`, top = OVER[over.id]?.[id], hole = id in MASKS && !OUT[over.id]?.includes(id) ? WINDOWS[over.id] : undefined;
  if (top) return { on: onTop(top), key };
  if (hole) return { under: inWindow(hole, MASKS[id]), key };
  const how = TUCKED[id];
  if (!how) return { key: '' };
  if (over.model && !wearReady(over.model)) return { key: '', late: over.model };
  const under = (geo: THREE.BufferGeometry) => {
    let room = rooms.get(over.id);
    if (!room) {
      if (rooms.size > 15) rooms.delete(rooms.keys().next().value!);
      rooms.set(over.id, (room = roomUnder(over.hat()!)));
    }
    return typeof how === 'number' ? tucked(room, 'mask', how)(geo) : tucked(room, how)(geo);
  };
  return { under, key, few: true };
}

/** how a thing on the back is carried: by two straps, by a belt across it when it is long, by nothing (wings, capes, tails) */
function carryOf(def: Wearable): Carry | null {
  if (def.theme === 'wing' || def.theme === 'cape' || def.theme === 'tail' || NO_STRAPS.has(def.id)) return null;
  return BELTS[def.id] ?? 'two';
}
/** what goes with a belt, and from which shoulder (as seen from behind) */
const BELTS: Record<string, Carry> = { greatsword: 'left', sword: 'left', eguitar: 'left', skateboard: 'left', broom: 'left', quiver: 'left', lollipop: 'left', fan: 'left', snowboard: 'left', goldfish: 'right', guitar: 'right', pixelsword: 'left' };
/** what floats behind the player or is stuck on their back */
const NO_STRAPS = new Set(['balloons', 'paperplanes', 'windupkey', 'magiccircle', 'swordwings']);
/** where on the back a shape lies (what of it is nearest to the body), its heights raised by `up` */
function lies(geos: THREE.BufferGeometry[], up = 0): Lies {
  const at: THREE.Vector3[] = [];
  for (const { attributes: { position: p } } of geos) for (let i = 0; i < p.count; i++) if (p.getZ(i) > -0.15) at.push(V(p.getX(i), p.getY(i) + up, 0));
  const b = new THREE.Box3().setFromPoints(at), from = b.min.y, to = b.max.y;
  // how far to both sides, in the part where a strap comes out from under it
  const half = (y: number) => {
    const near = at.filter((v) => Math.abs(v.y - y) < 0.03), c = near.length > 8 ? new THREE.Box3().setFromPoints(near) : b;
    return Math.max(0.02, Math.min(c.max.x, -c.min.x));
  };
  return { from, to, top: half(Math.min(to - 0.075, 0.39)), low: half(Math.max(from + 0.045, 0.232)) };
}

type Suit = Parameters<typeof clothesOver>[0];
const laid = new Map<string, Lies>();
/** a bag with what it is carried by, both on the clothes they are worn over; outfit null: for a picture of the bag alone */
function carried(def: Wearable, colors: readonly string[], bag: THREE.Group | null, outfit: Suit | null): THREE.Group | null {
  const carry = carryOf(def);
  if (!bag || !carry || (!outfit && carry !== 'two')) return bag;
  let on = laid.get(def.id);
  if (!on) laid.set(def.id, (on = lies(bag.children.flatMap((o) => (o instanceof THREE.Mesh ? [o.geometry as THREE.BufferGeometry] : [])), SPINE)));
  const fit = () => {
    const over = clothesOver(outfit ?? 'parka');
    bag.position.z = -over.back;
    const by = made(`straps:${def.id}:${colors[0]}:${outfit && over.key}`, () => {
      const h = new Hat(0);
      straps(h, carry, strapColor(colors[0]), on, over, !outfit);
      return finish(h, new THREE.Matrix4().makeTranslation(0, -SPINE, 0));
    })!;
    by.name = 'straps';
    return by;
  };
  const by = fit(), late = outfit && CLOTHES[outfit]?.model && !wearReady(`outfit_${outfit}`);
  // (laid on again once the clothes have come)
  if (late) void loadWear(`outfit_${outfit}`).then((ok) => {
    if (!ok) return;
    by.parent?.add(fit());
    by.removeFromParent();
  });
  return new THREE.Group().add(bag, by);
}
/** what of a tall tail would be in the head is laid behind it */
function behindHead(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const q = 1 - (p.getX(i) / 0.257) ** 2 - ((p.getY(i) - 0.68) / 0.222) ** 2;
    if (q > 0 && p.getZ(i) < 0) p.setZ(i, Math.min(p.getZ(i), -0.25 * Math.sqrt(q)));
  }
}

/** A thing that is a model of its own. Until its file has come it is an empty group, which then fills by itself. */
function modelled(slot: Exclude<WearSlot, 'outfit'>, def: Wearable, color: number, sunk: 0 | 1 | 2 = 0, outfit?: Suit | null, hat?: HatOver | null, cord?: (typeof CORDS)[string]): THREE.Group | null {
  const id = wearId(slot, def.id);
  const colors = def.colors[color] ?? def.colors[0];
  const strap = STRAPS[id], { on, under, key, few, late } = cord ? { on: undefined, under: (geo: THREE.BufferGeometry) => untied(geo, cord), key: ':untied', few: false, late: undefined } : withHat(slot === 'face' ? def.id : '', hat);
  const whole = () =>
    (few ? madeLately : made)(`${id}:${color}${strap ? `:${sunk}` : ''}${key}`, () => {
      const g = wearModel(id, def.colors[0], colors, def.model, on ? (geo) => geo.clone().applyMatrix4(on) : under);
      const more = EXTRAS[id];
      if (!g || (!more && !strap)) return g;
      const { E, m } = frame(CHIBI_FIT);
      const h = new Hat(E);
      if (more) {
        const ray = new THREE.Raycaster();
        more(h, colors, (x, y) => ray.intersectObject((ray.set(V(x, y - SPINE, -1), V(0, 0, 1)), g.children[0]), false)[0]?.point.z ?? 0);
      }
      if (strap) strapRound(h, strap[4], strap[0], strap[1], strap[2], strap[3], sunk);
      g.add(...finish(h, slot === 'hat' ? m : slot === 'face' ? new THREE.Matrix4() : new THREE.Matrix4().makeTranslation(0, -SPINE, 0)).children);
      return g;
    });
  const put = () => (outfit === undefined ? whole() : carried(def, colors, whole(), outfit));
  if (wearReady(id) && !late) return put();
  const g = new THREE.Group(), fill = (w: THREE.Group | null) => w && g.clear().add(...w.children);
  if (wearReady(id)) fill(put());
  else void loadWear(id).then((ok) => ok && fill(put()));
  // (the hat over it is still to come: it goes in under that once it is there)
  if (late) void Promise.all([loadWear(id), loadWear(late)]).then((ok) => ok.every(Boolean) && fill(modelled(slot, def, color, sunk, outfit, hat)));
  return g;
}

/** The models a look wears that have not come yet; null when all of it can be drawn. */
export function comingFor(l: { hat: number; face: number; neck: number; pack: number; outfit: number | string }): Promise<unknown> | null {
  const clothes = CLOTHES[typeof l.outfit === 'number' ? OUTFITS[l.outfit] : l.outfit];
  const worn: [WearSlot, { id: string; model?: unknown } | undefined][] = [['hat', HATS[l.hat]], ['face', FACES[l.face]], ['neck', NECKS[l.neck]], ['pack', PACKS[l.pack]], ['outfit', clothes]];
  const ids = worn.flatMap(([slot, d]) => (d?.model && !wearReady(wearId(slot, d.id)) ? [wearId(slot, d.id)] : []));
  return ids.length ? Promise.all(ids.map(loadWear)) : null;
}

/** a wardrobe hat for the head bone; masked: with a mask over the whole face under it */
export function hatOf(i: number, color: number, masked = false): THREE.Group | null {
  const def = HATS[i];
  if (def?.model) return modelled('hat', def, color, 0, undefined, undefined, masked ? CORDS[def.id] : undefined);
  const make = def && HAT_MAKERS[def.id], other = def && (HEAD_THINGS[def.id] ?? HEAD_HATS[def.id]);
  if (!make && !other) return null;
  return made(`hat:${i}:${color}`, () => {
    const { E, m } = frame(CHIBI_FIT);
    const h = new Hat(E), c = def.colors[color] ?? def.colors[0];
    if (make) make(h, E, c);
    else other(h, c, E);
    // these sit straight on the head, not tipped back like a hat
    const straight = def.id === 'phones' || HEAD_THINGS[def.id] || def.id === 'afro' || def.id === 'daenggi';
    return finish(h, straight ? new THREE.Matrix4().compose(CHIBI_FIT.c, new THREE.Quaternion(), CHIBI_FIT.r) : def.id === 'crown' ? m.clone().multiply(new THREE.Matrix4().makeRotationZ(-0.13)) : m);
  });
}

/** something on the face for the head bone; hair: the hair's colour (beards); sunk: how its strap goes round the back (see FACE_MAKERS); hat: what is worn over it */
export function faceOf(i: number, color: number, hair: string, sunk: 0 | 1 | 2 = 0, hat?: HatOver | null): THREE.Group | null {
  const def = FACES[i];
  if (def?.model) return modelled('face', def, color, sunk, undefined, hat);
  const make = def && (FACE_MAKERS[def.id] ?? FACE_THINGS[def.id]);
  if (!make) return null;
  const { on, under, key } = withHat(def.id, hat);
  return made(`face:${i}:${color}:${def.id === 'beard' ? hair : ''}:${sunk}${key}`, () => {
    const h = new Hat(0);
    make(h, def.colors[color] ?? def.colors[0], hair, sunk);
    if (under) for (const part of h.parts) {
      part.geo = under(part.geo);
      for (const k of ['like', 'border'] as const) if (part.line[k]) part.line[k] = under(part.line[k]);
    }
    return finish(h, on ?? new THREE.Matrix4());
  });
}

/** a scarf or kerchief for the spine bone */
export function neckOf(i: number, color: number): THREE.Group | null {
  const def = NECKS[i];
  if (def?.model) return modelled('neck', def, color);
  const make = def && (NECK_MAKERS[def.id] ?? NECK_THINGS[def.id]);
  if (!make) return null;
  return made(`neck:${i}:${color}`, () => {
    const h = new Hat(0);
    make(h, def.colors[color] ?? def.colors[0]);
    return finish(h, new THREE.Matrix4().makeTranslation(0, -SPINE, 0));
  });
}

/** a backpack for the spine bone, over those clothes; without them: for a picture of it alone */
export function packOf(i: number, color: number, outfit: Suit | null = null): THREE.Group | null {
  const def = PACKS[i];
  if (def?.model) return modelled('pack', def, color, 0, outfit);
  const make = def && (PACK_MAKERS[def.id] ?? CAPE_MAKERS[def.id] ?? PACK_THINGS[def.id]);
  if (!make) return null;
  const c = def.colors[color] ?? def.colors[0], bag = made(`pack:${i}:${color}`, () => {
    const h = new Hat(0);
    make(h, c);
    if (def.theme === 'tail') for (const p of [h, ...h.loose.map((l) => l.hat)].flatMap((x) => x.parts)) behindHead(p.geo);
    return finish(h, new THREE.Matrix4().makeTranslation(0, -SPINE, 0));
  });
  return carried(def, c, bag, outfit);
}

/** a look's clothes with nobody in them (for their pictures) */
export function clothesOf(code: string): THREE.Group {
  const h = new Hat(0);
  const models: THREE.Mesh[] = [];
  for (const p of clothesPieces(code)) {
    const how = typeof p.ink === 'object' ? p.ink : undefined;
    if (!p.map) h.add(p.geo, p.color, p.ink ? 'ink' : 'bare', how);
    else {
      const m = new THREE.Mesh(p.geo, toon({ map: p.map }, 0.2));
      m.add(outline(p.geo, how));
      models.push(m);
    }
  }
  const g = finish(h, new THREE.Matrix4());
  if (models.length) g.add(...models);
  return g;
}

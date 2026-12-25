// The things picked in the wardrobe (wardrobe.ts), built from simple shapes in
// the character's own toon style: hats, glasses and other things on the face,
// scarves, backpacks. Hats are drawn round the ball that stands for the head,
// like the hats found in the game (wear.ts); the rest is drawn where it sits
// on the parts-made player. A few hats and backpacks are models of their own
// (wearmodel.ts) with their straps and trinkets added here.

import * as THREE from 'three';
import type { LookParts } from '../../shared/data/looks';
import { FACES, HATS, NECKS, PACKS, wearId, type Wearable } from '../../shared/data/wardrobe';
import { clothesPieces, fan, surf } from './chibi';
import {
  CHIBI_FIT, Crown, Hat, SEG, TAU, V, ballR, band, blob, brim, circle, cord, crownOf, daisy, domePts, ellipse, finish, flap, fleece,
  frame, holding, hug, join, mount, plate, poly, rimR, slab, smooth, stroke, type Paint, type V3,
} from './hatkit';
import { loadWear, wearModel, wearReady } from './wearmodel';

type Colors = readonly string[];
const PI = Math.PI;

/** a colour made darker (k < 1) or lighter (towards white, k > 1) */
const shade = (c: string, k: number) => {
  const col = new THREE.Color(c);
  if (k <= 1) col.multiplyScalar(k);
  else col.lerp(new THREE.Color('#ffffff'), k - 1);
  return `#${col.getHexString()}`;
};

// ---------------------------------------------------------------- shapes

/** A round thing that changes its thickness along a curve (horns, floppy hat
 * tips, tails). `ref`: a direction the curve never points along; at phi = 90°
 * the ring faces it. sx: how thick it is across that. */
class Horn {
  private c: THREE.CatmullRomCurve3;
  private rr: THREE.CatmullRomCurve3;
  constructor(pts: V3[], radii: number[], private ref = V(0, 0, 1), private sx = 1, private sz = 1) {
    this.c = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    this.rr = new THREE.CatmullRomCurve3(radii.map((r) => V(r, 0, 0)), false, 'catmullrom', 0.5);
  }
  at(t: number) {
    const T = this.c.getTangent(t);
    const B = this.ref.clone().addScaledVector(T, -this.ref.dot(T)).normalize();
    return { c: this.c.getPoint(t), r: Math.max(0.0005, this.rr.getPoint(t).x), T, N: V().crossVectors(B, T), B };
  }
  point(phi: number, t: number, out = 0): V3 {
    const { c, r, N, B } = this.at(t);
    return c.addScaledVector(N, Math.cos(phi) * (r * this.sx + out)).addScaledVector(B, Math.sin(phi) * (r * this.sz + out));
  }
  geo(nu = 24, nv = 24): THREE.BufferGeometry {
    // the rings are worked out once each, not once a point
    const rows = Array.from({ length: nv + 1 }, (_, j) => this.at(j / nv));
    return surf(nu, nv, (u, v) => {
      const { c, r, N, B } = rows[Math.round(v * nv)];
      return c.clone().addScaledVector(N, Math.cos(u * TAU) * r * this.sx).addScaledVector(B, Math.sin(u * TAU) * r * this.sz);
    });
  }
  /** a shape made facing +z, stood on it at phi and t */
  mount(geo: THREE.BufferGeometry, phi: number, t: number, lift = 0): THREE.BufferGeometry {
    const p = this.point(phi, t, lift);
    const d = V().subVectors(this.point(phi, Math.min(1, t + 0.01)), this.point(phi, Math.max(0, t - 0.01))).normalize();
    const side = V().subVectors(this.point(phi + 0.02, t), this.point(phi - 0.02, t)).normalize();
    const n = V().crossVectors(side, d).normalize();
    return geo.clone().applyMatrix4(new THREE.Matrix4().makeBasis(V().crossVectors(d, n), d, n).setPosition(p));
  }
}

/** a woolly ball */
function woolBall(r: number, tufts = 9): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 28, 20);
  const p = g.attributes.position;
  const v = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.x, v.z);
    const b = Math.asin(Math.max(-1, Math.min(1, v.y / r)));
    const k = 1 + 0.075 * Math.cos(a * tufts) * Math.cos(b * tufts) * Math.cos(b);
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** a flat picture that follows the crown it is put on: from an outline, or from a shape */
const sheet = (s: THREE.Shape, rings = 6, n = 8) => fan(s.getPoints(n).slice(0, -1).map((p) => [p.x, p.y] as [number, number]), rings);

function star(R: number, r: number, n = 5): THREE.Shape {
  return poly(Array.from({ length: n * 2 }, (_, i) => {
    const a = PI / 2 + (i * PI) / n;
    const k = i % 2 ? r : R;
    return [Math.cos(a) * k, Math.sin(a) * k] as [number, number];
  }));
}

function roundRect(w: number, h: number, r: number, x = 0, y = 0): THREE.Shape {
  const s = new THREE.Shape();
  const x0 = x - w / 2;
  const y0 = y - h / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x0 + w - r, y0);
  s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  s.lineTo(x0 + w, y0 + h - r);
  s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  s.lineTo(x0 + r, y0 + h);
  s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  s.lineTo(x0, y0 + r);
  s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

/** two round shining animal eyes on a hat */
function hatEyes(h: Hat, cr: Crown, th: number, s: number, size: number, color = '#1f1a1c') {
  for (const k of [-1, 1]) {
    h.add(mount(blob(size, 0.86, 1, 0.42, 16, 12), cr, k * th, s, 0.01), color, 'bare');
    h.add(mount(blob(size * 0.3, 1, 1, 0.5), cr, k * th - 0.045, s + size * 0.36, size * 0.36), '#ffffff', 'bare');
    h.add(mount(blob(size * 0.15, 1, 1, 0.5), cr, k * th + 0.05, s - size * 0.34, size * 0.36), '#ffffff', 'bare');
  }
}

/** a knitted dome: fine ribs that run together at the top */
function knitDome(cr: Crown, ribs: number, deep: number): THREE.BufferGeometry {
  return surf(ribs * 5, 14, (u, v) => {
    const th = u * TAU;
    const a = cr.at(v * cr.length);
    const k = 1 + deep * Math.cos(th * ribs) * smooth(1, 0.8, v);
    return V(Math.sin(th) * a.r * k, a.y, Math.cos(th) * a.r * k);
  });
}

/** a thick knitted cuff round the head from height y0 to y1, standing `out` off the ball */
function knitCuff(ribs: number, y0: number, y1: number, out: number): THREE.BufferGeometry {
  return surf(ribs * 5, 12, (u, v) => {
    const th = u * TAU;
    // up the outside, over the top edge and in
    const a = -0.35 * PI + v * 1.25 * PI;
    const bulge = Math.max(0, Math.cos(a)) ** 0.6;
    const y = (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.7;
    const r = ballR(y, 0.03) + out * (0.35 + 0.65 * bulge) + 0.022 * Math.cos(th * ribs) * bulge;
    return V(Math.sin(th) * r, y, Math.cos(th) * r);
  });
}

// ---------------------------------------------------------------- hats

const HAT_MAKERS: Record<string, (h: Hat, E: number, c: Colors) => void> = {
  beanie(h, E, c) {
    // a chunky knitted beanie, its cuff turned up, with a little leather label
    const cr = crownOf(domePts(rimR(0.07, E), E, 1.24, 2.25), 0.07);
    h.add(knitDome(cr, 22, 0.022), (p) => (p.y > 1.0 ? shade(c[0], 1.05) : c[0]));
    h.add(knitCuff(28, E - 0.1, E + 0.34, 0.17), c[1]);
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
    h.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zig, true, 'catmullrom', 0.12), N * 12, 0.032, 6, true), c[1], 'bare');
    for (const [y, w] of [[E + 0.1, 0.05], [E + 0.5, 0.05]]) h.add(band(cr, cr.sAt(y), cr.sAt(y) + w, 0.014), c[1], 'bare');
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
      return g;
    };
    const cr = new Crown(holding([[r0, E], [r0 + 0.02, E + 0.12], [1.16, E + 0.2], [1.33, E + 0.36], [1.36, E + 0.5], [1.26, E + 0.66], [0.95, E + 0.86], [0.5, 1.16], [0, 1.2]], 0.06));
    h.add(lean(cr.geo()), c[0]);
    h.add(band(cr, 0, 0.13, 0.03), c[1]);
    h.add(lean(cord([V(0, 1.17, 0), V(0.01, 1.27, 0), V(0.05, 1.36, 0.02)], 0.035)), c[1]);
  },
  paper(h, E, c) {
    // a boat folded from paper, its brim turned up to points at both sides
    const r0 = rimR(0.1, E);
    const side = (u: number) => Math.sin(u * TAU);
    h.add(surf(SEG, 14, (u, v) => {
      const x = side(u);
      const z = Math.cos(u * TAU);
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
    for (let i = 0; i < 96; i++) ln.push(fold(i / 96, 0.16, 0.045));
    h.add(cord(ln, 0.018, true, 180), c[1], 'bare');
    const cr = new Crown([[r0 + 0.085, E], [r0 + 0.02, E + 0.5]]);
    const ring = circle(0, 0.1, 0.045);
    const hole = new THREE.Path();
    hole.absarc(0, 0.1, 0.022, 0, TAU, true);
    ring.holes.push(hole);
    const arm = new THREE.Shape();
    arm.absarc(0, -0.01, 0.13, PI * 1.08, PI * 1.92, false);
    arm.absarc(0, -0.01, 0.095, PI * 1.92, PI * 1.08, true);
    h.add(hug(plate([ring, ...stroke([[0, 0.06], [0, -0.12]], 0.035), ...stroke([[-0.07, 0.03], [0.07, 0.03]], 0.03), arm], 0.014), cr, 0, 0.26, 0.05), c[1], 'bare');
  },
  souwester(h, E, c) {
    // a fisherman's rain hat: six sewn panels, a brim short in front and long behind
    const r0 = rimR(0.08, E);
    const cr = crownOf(domePts(r0, E, 1.2, 2.3), 0.08);
    h.add(cr.geo(), c[0]);
    for (let i = 0; i < 6; i++) {
      const pts: V3[] = [];
      for (let s = cr.sAt(E + 0.06); s < cr.length - 0.03; s += 0.08) pts.push(cr.point(((i + 0.5) / 6) * TAU, s, 0.008));
      h.add(cord(pts, 0.016), shade(c[0], 0.78), 'bare');
    }
    const back = (th: number) => (1 - Math.cos(th)) / 2;
    const w = (th: number) => 0.3 + 0.42 * back(th) ** 1.5;
    const curl = (th: number) => 0.14 * (1 - back(th)) - 0.34 * back(th) ** 1.5;
    h.add(brim(r0 - 0.05, E + 0.04, w, 0.13, 0.055, curl), c[0]);
    // stitching round the brim and a band
    for (const f of [0.55, 0.86]) {
      const st: V3[] = [];
      for (let i = 0; i < 72; i++) {
        const th = (i / 72) * TAU;
        const r = r0 - 0.05 + w(th) * f;
        st.push(V(Math.sin(th) * r, E + 0.04 - 0.13 * f ** 1.5 + curl(th) * f * f + 0.012, Math.cos(th) * r));
      }
      h.add(cord(st, 0.01, true, 144), shade(c[0], 0.78), 'bare');
    }
    h.add(band(cr, cr.sAt(E + 0.06), cr.sAt(E + 0.2), 0.022), c[1]);
    h.add(mount(blob(0.07, 1, 0.5, 1), cr, 0, cr.length - 0.01, 0.01), c[1], 'bare');
  },
  wreath(h, E, c) {
    // flowers and leaves round the head
    const y = E + 0.24;
    const R = 1.07;
    const at = (th: number, up = 0, out = 0) => V(Math.sin(th) * (R + out), y + up, Math.cos(th) * (R + out));
    const vine: V3[] = [];
    for (let i = 0; i < 40; i++) vine.push(at((i / 40) * TAU, 0.03 * Math.sin(i * 1.9), 0.01));
    h.add(cord(vine, 0.045, true, 120), '#6f8a45');
    const leaf = slab(6, 8, (u, v) => {
      const w = 0.085 * Math.sin(PI * Math.min(1, v * 1.02)) ** 0.7;
      return V((u * 2 - 1) * w, v * 0.26, 0.05 * Math.sin(PI * v) - 0.05 * Math.abs(u * 2 - 1));
    }, 0.02);
    const put = (g: THREE.BufferGeometry, th: number, up: number, out: number, tip = 0, spin = 0) => {
      const p = at(th, up, out);
      return g.clone().rotateZ(spin).rotateX(tip).rotateY(th).translate(p.x, p.y, p.z);
    };
    for (let i = 0; i < 22; i++) {
      const th = (i / 22) * TAU + 0.08;
      h.add(put(leaf, th, 0.0, 0.04, 0.35, i % 2 ? 0.95 : -2.0), i % 3 ? '#6fa04f' : '#4f8040');
    }
    const [petals, mid] = daisy(2.15, 9);
    const [small, smallMid] = daisy(1.45, 6);
    for (let i = 0; i < 11; i++) {
      const th = (i / 11) * TAU;
      const big = i % 2 === 0;
      if (big) {
        h.add(put(petals, th, 0.03, 0.12, -0.25), c[0]);
        h.add(put(mid, th, 0.035, 0.15, -0.25), c[1] === '#fbf2d8' ? '#f2c23c' : c[1], 'bare');
      } else {
        h.add(put(small, th, 0.05 * Math.sin(i * 2.2), 0.1, -0.25), c[2]);
        h.add(put(smallMid, th, 0.05 * Math.sin(i * 2.2) + 0.005, 0.125, -0.25), '#fff3c0', 'bare');
      }
    }
  },
  phones(h, _E, c) {
    // big soft headphones over the hair
    const top = 1.2;
    const arc: V3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = -0.12 + (i / 24) * (PI + 0.24);
      arc.push(V(Math.cos(a) * 1.2, Math.sin(a) * top - 0.02, -0.02));
    }
    h.add(slab(40, 6, (u, v) => {
      const a = -0.1 + u * (PI + 0.2);
      const w = 0.11 * (0.75 + 0.25 * Math.sin(a));
      return V(Math.cos(a) * 1.19, Math.sin(a) * top, (v * 2 - 1) * -w);
    }, 0.07), c[0]);
    h.add(slab(30, 6, (u, v) => {
      const a = 0.5 + u * (PI - 1);
      return V(Math.cos(a) * 1.13, Math.sin(a) * (top - 0.05), (v * 2 - 1) * -0.13);
    }, 0.07), c[1]);
    for (const k of [-1, 1]) {
      const cup = (g: THREE.BufferGeometry, x: number) => g.rotateZ(-k * PI / 2).translate(k * x, -0.16, -0.02);
      h.add(cup(new THREE.TorusGeometry(0.27, 0.105, 12, 28).rotateX(PI / 2), 1.1), shade(c[1], 0.85));
      h.add(cup(new THREE.CylinderGeometry(0.31, 0.37, 0.17, 28), 1.24), c[0]);
      h.add(cup(new THREE.CylinderGeometry(0.2, 0.24, 0.05, 24), 1.345), c[1]);
      h.add(cord([V(k * 1.19, 0.12, -0.02), V(k * 1.24, 0, -0.02), V(k * 1.24, -0.1, -0.02)], 0.05), '#8f959d');
    }
  },
  puffin(h, E, c) {
    // a puffin's head: black over the top, white cheeks, a big striped beak
    const cr = crownOf(domePts(rimR(0.1, E), E, 1.3, 2.35), 0.1);
    h.add(cr.geo(), c[0]);
    const sc = cr.sAt(E + 0.52);
    for (const k of [-1, 1]) {
      h.add(hug(sheet(ellipse(0, 0, 0.36, 0.33, k * 0.2), 8, 32), cr, k * 0.74, sc - 0.06, 0.016), c[1], 'bare');
      // the eye, its red ring and the dark point over it
      h.add(hug(plate([poly([[-0.11, -0.03], [0.11, -0.03], [0.02 * k, 0.17]])], 0.012), cr, k * 0.6, sc + 0.06, 0.025), shade(c[0], 0.8), 'bare');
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
    for (const k of [-1, 1]) h.add(flap(k * PI * 0.56, 0.36, E + 0.12, E - 0.62, 0.1, 0.06, 0.95), (p) => (p.y < E - 0.42 ? shade(c[0], 1.12) : c[0]));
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
      h.add(hug(g, cr, k * 0.44, s0, 0.014), c[1], 'bare');
      // the ear
      const root = cr.point(k * 0.72, cr.sAt(0.86), -0.05);
      const out = V(k * 0.52, 1, 0.06).normalize();
      const ear = (len: number, w: number, d: number, off: number) => {
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out);
        return surf(20, 10, (u, v) => {
          const a = u * TAU;
          const r = w * (1 - v) ** 0.72 * (1 + 0.12 * Math.sin(PI * v));
          return V(Math.sin(a) * r, v * len, Math.cos(a) * r * d);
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
      h.add(hug(sheet(ellipse(0, 0, r, r * 0.8, th), 4, 18), cr, th, cr.sAt(y), 0.01), c[2], 'bare');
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
    h.add(cr.geo(), (p) => (p.y > 0.95 ? shade(c[0], 1.12) : c[0]));
    const s1 = cr.sAt(E + 0.22);
    h.add(band(cr, 0, s1, 0.05), c[1]);
    // bands over the top, front to back and side to side
    for (const th of [0, PI / 2]) {
      const w = 0.1;
      h.add(slab(40, 4, (u, v) => {
        const over = u < 0.5;
        const s = over ? s1 + (cr.length - s1) * u * 2 : cr.length - (cr.length - s1) * (u * 2 - 1);
        const p = cr.point(over ? th : th + PI, s, 0.045);
        return p.add(V(Math.cos(th), 0, -Math.sin(th)).multiplyScalar(-(v * 2 - 1) * w));
      }, 0.04), c[1]);
    }
    for (let i = 0; i < 16; i++) h.add(mount(blob(0.032), cr, ((i + 0.5) / 16) * TAU, s1 * 0.5, 0.05), shade(c[1], 1.5), 'bare');
    h.add(mount(blob(0.09, 1, 0.6, 1), cr, 0, cr.length - 0.01, 0.05), shade(c[1], 1.2));
    for (const k of [-1, 1]) {
      const b = cr.point(k * PI / 2, cr.sAt(E + 0.42), -0.06);
      const horn = new Horn([b, V(b.x + k * 0.26, b.y + 0.06, 0.02), V(b.x + k * 0.52, b.y + 0.28, 0.05), V(b.x + k * 0.6, b.y + 0.62, 0.03), V(b.x + k * 0.5, b.y + 0.92, -0.02)], [0.2, 0.185, 0.15, 0.09, 0.012], V(0, 0, 1));
      h.add(horn.geo(20, 26), (p) => (p.y > b.y + 0.68 ? shade(c[2], 0.72) : p.y > b.y + 0.52 ? shade(c[2], 0.87) : c[2]));
      const { c: rc, T } = horn.at(0.13);
      h.add(new THREE.TorusGeometry(0.2, 0.05, 10, 24).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), T)).translate(rc.x, rc.y, rc.z), c[1]);
    }
  },
  mushroom(h, E, c) {
    // a fly agaric: a wide round cap with white spots and pale gills under it
    const r0 = rimR(0.03, E);
    const y0 = E + 0.06;
    const cr = new Crown([[1.6, y0 + 0.06], [1.62, y0 + 0.16], [1.55, y0 + 0.36], [1.36, y0 + 0.62], [1.05, y0 + 0.86], [0.62, y0 + 1.04], [0.25, y0 + 1.1], [0, y0 + 1.11]]);
    h.add(cr.geo(SEG), (p) => (p.y > y0 + 0.9 ? shade(c[0], 1.08) : c[0]));
    // underneath: gills from the head out to the rolled edge
    h.add(surf(SEG * 3, 6, (u, v) => {
      const th = u * TAU;
      const r = r0 - 0.03 + v * (1.6 - r0 + 0.03);
      const g = 0.02 * Math.cos(th * 36) * Math.sin(PI * v);
      return V(Math.sin(th) * r, y0 - 0.02 + 0.08 * v * v - 0.09 * Math.sin(PI * v) + g, Math.cos(th) * r);
    }), c[1]);
    h.add(new THREE.TorusGeometry(1.59, 0.055, 10, SEG * 2).rotateX(PI / 2).translate(0, y0 + 0.07, 0), shade(c[0], 0.9));
    h.add(new THREE.CylinderGeometry(r0 + 0.015, r0 + 0.05, 0.16, SEG, 1, true).translate(0, E + 0.02, 0), c[1]);
    const rnd = [[0.2, 0.42, 0.2], [1.2, 0.36, 0.16], [2.15, 0.45, 0.21], [3.2, 0.36, 0.17], [4.1, 0.46, 0.2], [5.2, 0.38, 0.17], [0.75, 0.74, 0.15], [1.95, 0.82, 0.13], [2.9, 0.72, 0.16], [4.6, 0.78, 0.15], [5.75, 0.76, 0.14], [3.75, 1.02, 0.13], [0.9, 1.05, 0.12]];
    for (const [th, y, r] of rnd) h.add(mount(blob(r, 1, 0.9, 0.3, 16, 10), cr, th, cr.sAt(y0 + y), 0), c[1]);
  },
  winter(h, E, c) {
    // a soft pointed hat falling over to one side: fleece round it, a wool ball at its tip
    const r0 = rimR(0.08, E);
    const horn = new Horn([V(0, E, 0), V(0, 0.5, 0), V(0.03, 0.92, -0.02), V(0.24, 1.3, -0.05), V(0.68, 1.4, -0.06), V(1.06, 1.12, -0.04), V(1.22, 0.72, 0)], [r0, 1.0, 0.72, 0.44, 0.29, 0.19, 0.12]);
    h.add(horn.geo(40, 44), (p) => (p.x > 0.35 ? shade(c[0], 0.95) : c[0]));
    // soft folds where it bends
    for (const [t, a, b] of [[0.47, 2.7, 5.2], [0.57, 2.9, 5.4]]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 8; i++) pts.push(horn.point(PI + a - PI + ((b - a) * i) / 8 - PI, t, 0.004));
      h.add(cord(pts, 0.012, false, 16), shade(c[0], 0.72), 'bare');
    }
    const roll: V3[] = [];
    for (let i = 0; i < 48; i++) roll.push(V(Math.sin((i / 48) * TAU) * (r0 + 0.07), E + 0.08, Math.cos((i / 48) * TAU) * (r0 + 0.07)));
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
    h.add(surf(SEG * 2, 26, (u, v) => at(u * TAU, v)), (p) => (Math.abs(Math.sin(Math.atan2(p.x, p.z) * 5)) < 0.22 ? shade(c[0], 0.82) : c[0]));
    // the face, cut in: dark shapes with a glow in them
    const cr = new Crown(Array.from({ length: 24 }, (_, i) => {
      const y = E + (i / 23) * 0.95;
      return [R(0.31, y) + 0.004, y] as [number, number];
    }));
    const cut = (shapes: THREE.Shape[], th: number, y: number) => {
      h.add(hug(plate(shapes, 0.014), cr, th, cr.sAt(y), 0.002), c[1], 'bare');
    };
    for (const k of [-1, 1]) cut([poly([[-0.13, -0.09], [0.13, -0.09], [-0.03 * k, 0.13]])], k * 0.33, E + 0.62);
    cut([poly([[-0.42, 0.1], [-0.3, 0.02], [-0.2, 0.03], [-0.19, -0.05], [-0.07, -0.03], [-0.06, 0.03], [0.06, 0.03], [0.07, -0.03], [0.19, -0.05], [0.2, 0.03], [0.3, 0.02], [0.42, 0.1], [0.3, -0.12], [0.12, -0.19], [-0.12, -0.19], [-0.3, -0.12]])], 0, E + 0.3);
    h.add(new Horn([V(0, top - 0.2, 0), V(0.01, top, 0), V(0.07, top + 0.17, 0.02), V(0.17, top + 0.27, 0.03)], [0.15, 0.1, 0.085, 0.09]).geo(12, 12), '#7a6a35');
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
    const horn = new Horn([V(0, E, 0), V(0, 0.62, 0), V(0.03, 1.12, -0.03), V(0.02, 1.58, -0.12), V(-0.2, 1.9, -0.2), V(-0.52, 1.98, -0.2)], [r0, 0.93, 0.6, 0.35, 0.18, 0.015]);
    h.add(horn.geo(40, 40), c[0]);
    h.add(brim(r0 - 0.05, E + 0.03, () => 0.62, 0.08, 0.055, (th) => 0.1 * Math.cos(th * 2 + 0.5)), (p) => (Math.hypot(p.x, p.z) > r0 + 0.5 ? shade(c[0], 1.1) : c[0]));
    // creases in the tip
    for (const t of [0.6, 0.7]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 10; i++) pts.push(horn.point(PI * 0.5 + ((i / 10) * 2 - 1) * 1.3, t + 0.012 * Math.sin(i), 0.004));
      h.add(cord(pts, 0.014, false, 20), shade(c[0], 0.68), 'bare');
    }
    h.add(surf(SEG, 3, (u, v) => horn.point(u * TAU, 0.035 + v * 0.085, 0.03)), c[1]);
    h.add(horn.mount(plate([(() => {
      const o = roundRect(0.36, 0.3, 0.05);
      o.holes.push(roundRect(0.2, 0.15, 0.03));
      return o;
    })()], 0.03), PI / 2, 0.08, 0.035), shade(c[1], 0.72), 'bare');
    for (const [phi, t, r] of [[1.0, 0.29, 0.1], [2.3, 0.42, 0.085], [1.45, 0.53, 0.07], [3.6, 0.3, 0.1], [4.7, 0.4, 0.09], [5.7, 0.28, 0.085], [0.2, 0.45, 0.075]]) {
      h.add(horn.mount(plate([star(r, r * 0.45)], 0.02), phi, t, 0.008), c[1], 'bare');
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
    h.add(new THREE.TorusGeometry(r(y0 + 0.02) + 0.005, 0.05, 10, SEG).rotateX(PI / 2).translate(0, y0 + 0.02, 0), shade(c[0], 0.9));
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU;
      const yt = y0 + 0.68;
      h.add(blob(0.06).translate(Math.sin(th) * r(yt), yt, Math.cos(th) * r(yt)), shade(c[0], 1.25));
      const m = V(Math.sin(th + PI / N) * (r(y0 + 0.13) + 0.02), y0 + 0.14, Math.cos(th + PI / N) * (r(y0 + 0.13) + 0.02));
      h.add(new THREE.OctahedronGeometry(0.075).scale(0.8, 1, 0.5).rotateY(th + PI / N).translate(m.x, m.y, m.z), i % 2 ? c[1] : shade(c[1], 1.3), 'bare');
    }
    const big = V(0, y0 + 0.2, r(y0 + 0.2) + 0.03);
    h.add(new THREE.OctahedronGeometry(0.11).scale(0.8, 1.05, 0.5).translate(big.x, big.y, big.z), c[1]);
  },
};

// ---------------------------------------------------------------- on the face

/** the head (chibi.ts) in its bone's space */
const HC = V(0, 0.23, 0);
const HR = V(0.24, 0.215, 0.225);
/** a point off the head: a turn round it (0: front), a height (-1..1), k: how far out (1: on the skin) */
const onHead = (th: number, y: number, k = 1) => {
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return V(Math.sin(th) * r * HR.x * k, HC.y + y * HR.y * k, Math.cos(th) * r * HR.z * k);
};
/** where the eyes are painted */
const EYE_TH = 0.3375;
const EYE_Y = -0.159;

/** a flat shape (facing +z) put in front of an eye, turned a little with the face */
function atEye(g: THREE.BufferGeometry, k: number, out: number, yaw = 0.2, dx = 0, dy = 0): THREE.BufferGeometry {
  const p = onHead(k * EYE_TH, EYE_Y);
  return g.rotateY(k * yaw).translate(p.x + k * dx, p.y + dy, p.z + out);
}

const FACE_MAKERS: Record<string, (h: Hat, c: Colors, hair: string) => void> = {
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
      const g = (size: number, d: number) => {
        const p = new THREE.ExtrudeGeometry([lens()], { depth: d, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 }).scale(size, size, 1);
        return k < 0 ? flip(p) : p;
      };
      h.add(atEye(g(1.1, 0.008), k, 0.014), c[0]);
      h.add(atEye(g(0.93, 0.008), k, 0.02), c[1], 'bare');
      // two slanting gleams
      for (const [x, w] of [[-0.018, 0.012], [0.004, 0.006]]) h.add(atEye(plate([poly([[x - 0.014, -0.022], [x - 0.014 + w, -0.022], [x + 0.014 + w, 0.026], [x + 0.014, 0.026]])], 0.001), k, 0.0335), shade(c[1], 1.45), 'bare');
      const a = onHead(k * EYE_TH, EYE_Y);
      h.add(cord([V(a.x + k * 0.062, a.y + 0.03, a.z + 0.006), V(k * 0.194, a.y + 0.028, a.z - 0.04), V(k * 0.25, a.y + 0.024, 0.05), V(k * 0.255, a.y + 0.016, -0.02)], 0.009, false, 20), c[0], 'bare');
    }
    h.add(cord([V(-0.026, y + 0.026, 0.237), V(0, y + 0.031, 0.242), V(0.026, y + 0.026, 0.237)], 0.009, false, 10), c[0], 'bare');
  },
  goggles(h, c) {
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
    h.add(slab(52, 3, (u, v) => {
      const th = W + 0.02 + u * (TAU - 2 * W - 0.04);
      const y = -0.17 + (v * 2 - 1) * 0.105;
      return onHead(th, y, 1.135);
    }, 0.012), (p) => (Math.abs(p.y - (HC.y - 0.17 * HR.y)) < 0.012 ? c[0] : c[2]));
  },
  patch(h, c) {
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
    }), c[0]);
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
      pts.push(onHead(th, 0.01 + 0.2 * Math.sin(th - TH), 1.03 + 0.045 * smooth(1.0, 1.5, turn) + 0.03 * smooth(1.9, 2.6, turn)));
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
    const P = (u: number, v: number) => {
      const th = (u * 2 - 1) * TH;
      const w = Math.abs(Math.cos(((th / TH) * LOCKS * PI) / 2));
      const y = top(th) - v * len(th) * (0.86 + 0.16 * w ** 0.6);
      // it stands off the face, then hangs down in front of the chin instead of turning in under it
      const ry = Math.max(-0.72, y);
      const flat = Math.sqrt(1 - ry * ry);
      const off = 1.03 + 0.17 * Math.sin(PI * Math.min(1, v * 0.8 + 0.08)) ** 0.7 * (1 - 0.6 * (Math.abs(th) / TH) ** 2) - 0.035 * (1 - w) ** 2;
      const tuck = 1 - 0.22 * Math.max(0, -0.72 - y);
      return V(Math.sin(th) * flat * HR.x * off * tuck, HC.y + y * HR.y, Math.cos(th) * flat * HR.z * off * tuck + 0.012);
    };
    h.add(slab(LOCKS * 8, 14, (u, v) => P(u, 1 - v), 0.022), (p) => {
      const th = Math.atan2(p.x / HR.x, (p.z - 0.012) / HR.z);
      return Math.abs(Math.cos(((th / TH) * LOCKS * PI) / 2)) < 0.3 ? dark : col;
    });
    // the moustache: two full waves from under the nose, curling up at their tips
    for (const k of [-1, 1]) {
      const m = new Horn([onHead(k * 0.015, -0.365, 1.04), onHead(k * 0.13, -0.375, 1.1), onHead(k * 0.31, -0.45, 1.1), onHead(k * 0.49, -0.47, 1.075), onHead(k * 0.6, -0.39, 1.05)], [0.016, 0.026, 0.024, 0.013, 0.0015], V(0, 1, 0));
      h.add(m.geo(14, 20), shade(col, 1.05));
    }
    // a short braid with a ring on it
    const b0 = P(0.5, 0.93);
    b0.z -= 0.006;
    const br = new Horn([0, 0.022, 0.044, 0.066, 0.084].map((d) => V(b0.x, b0.y - d, b0.z - d * 0.1)), [0.024, 0.02, 0.022, 0.018, 0.004]);
    h.add(br.geo(14, 16), col);
    h.add(new THREE.TorusGeometry(0.0215, 0.007, 10, 20).rotateX(PI / 2).translate(b0.x, b0.y - 0.024, b0.z - 0.002), c[1]);
  },
};

/** a mirrored shape with its faces the right way round */
function flip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.scale(-1, 1, 1);
  for (const at of Object.values(n.attributes) as THREE.BufferAttribute[]) {
    const s = at.itemSize;
    for (let i = 0; i + 2 < at.count; i += 3) for (let k = 0; k < s; k++) {
      const a = at.array[(i + 1) * s + k];
      at.array[(i + 1) * s + k] = at.array[(i + 2) * s + k];
      at.array[(i + 2) * s + k] = a;
    }
  }
  n.deleteAttribute('normal');
  n.computeVertexNormals();
  return n;
}

// ---------------------------------------------------------------- round the neck (heights from the feet)

const NECK_MAKERS: Record<string, (h: Hat, c: Colors) => void> = {
  scarf(h, c) {
    // a thick striped scarf, one end in front and one behind
    const ring = (u: number) => {
      const th = u * TAU;
      return V(Math.sin(th) * 0.122, 0.468 + 0.01 * Math.cos(th), Math.cos(th) * 0.112);
    };
    const pts = Array.from({ length: 24 }, (_, i) => ring(i / 24));
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 60, 0.036, 10, true).toNonIndexed();
    h.add(g, (p) => (Math.sin(Math.atan2(p.x, p.z) * 7 + 0.4) > 0.45 ? c[1] : c[0]));
    const end = (x: number, z: number, len: number, tilt: number, back: boolean) => {
      const dir = back ? -1 : 1;
      const P = (u: number, v: number) => {
        const y = 0.47 - v * len;
        const out = 0.012 * Math.sin(v * PI) + 0.018 * v;
        return V(x + tilt * v + (u * 2 - 1) * 0.036 * dir, y, z + dir * out);
      };
      h.add(slab(4, 14, (u, v) => P(u, v), 0.018), (p) => {
        const v = (0.47 - p.y) / len;
        return Math.sin(v * 21) > 0.35 && v < 0.93 ? c[1] : c[0];
      });
      for (let i = 0; i < 5; i++) {
        const a = P(i / 4, 1);
        h.add(cord([a, V(a.x, a.y - 0.012, a.z), V(a.x, a.y - 0.028, a.z)], 0.0058, false, 6), i % 2 ? c[0] : c[1], 'bare');
      }
    };
    end(0.062, 0.133, 0.17, 0.012, false);
    end(-0.05, -0.128, 0.13, -0.01, true);
    h.add(blob(0.038, 1.15, 0.95, 0.8, 14, 10).translate(0.064, 0.462, 0.128), shade(c[0], 0.92));
  },
  kerchief(h, c) {
    // a kerchief tied at the back, its point in front, with dots and a pale edge
    const P = (u: number, v: number, out = 0) => {
      const th = (u * 2 - 1) * PI;
      const x = Math.min(1, Math.abs(th) / 1.25);
      const drop = 0.03 + 0.104 * (1 - x) ** 0.92;
      const y = 0.489 - v * drop - 0.004 * Math.cos(th);
      const fold = 0.0035 * Math.cos(th * 11) * Math.sin(PI * Math.min(1, v * 1.3)) * (1 - x * 0.4);
      const r = 0.098 + 0.047 * Math.min(1, (v * drop) / 0.05) ** 0.6 + fold + out;
      return V(Math.sin(th) * r, y, Math.cos(th) * r * 0.9 - 0.004);
    };
    h.add(slab(84, 12, (u, v) => P(u, 1 - v), 0.01), c[0]);
    const line: V3[] = [];
    for (let i = 0; i <= 48; i++) line.push(P(0.5 + ((i / 48) * 2 - 1) * 0.2, 0.9, 0.0015));
    h.add(cord(line, 0.0024, false, 96), c[1], 'bare');
    for (const [u, v] of [[0.5, 0.24], [0.5, 0.52], [0.468, 0.38], [0.532, 0.38], [0.437, 0.28], [0.563, 0.28], [0.434, 0.6], [0.566, 0.6], [0.4, 0.45], [0.6, 0.45], [0.36, 0.4], [0.64, 0.4], [0.31, 0.5], [0.69, 0.5], [0.25, 0.5], [0.75, 0.5]]) {
      const p = P(u, v, 0.001);
      h.add(blob(0.0072, 1, 1, 0.4).rotateX(-0.3).rotateY((u * 2 - 1) * PI).translate(p.x, p.y, p.z), c[1], 'bare');
    }
    h.add(blob(0.022, 1.15, 0.85, 0.8).translate(0, 0.474, -0.131), shade(c[0], 0.82), 'bare');
    for (const k of [-1, 1]) {
      h.add(slab(3, 6, (u, v) => V(k * (0.006 + v * 0.05) + (u * 2 - 1) * -0.017 * (0.6 + v * 0.5), 0.468 - v * 0.066, -0.134 - 0.01 * v), 0.01), shade(c[0], 0.92));
    }
  },
  bowtie(h, c) {
    // a big soft bow tie on a band round the neck, with dots
    const band: V3[] = [];
    for (let i = 0; i < 28; i++) {
      const th = (i / 28) * TAU;
      band.push(V(Math.sin(th) * 0.106, 0.474 + 0.004 * Math.cos(th), Math.cos(th) * 0.096));
    }
    h.add(cord(band, 0.0115, true, 60), shade(c[0], 0.82));
    const z = 0.128;
    const y = 0.45;
    for (const k of [-1, 1]) {
      // each wing: a cushion, narrow at the knot and wide at the end, with two soft folds
      const P = (u: number, v: number, top = 1) => {
        const x = 0.008 + u * 0.074;
        const hh = 0.013 + 0.031 * Math.sin(Math.min(1, u * 1.12) * PI * 0.5) - 0.007 * Math.max(0, u - 0.86) / 0.14;
        const w = v * 2 - 1;
        const puff = 0.019 * Math.sqrt(Math.max(0, 1 - w * w)) * Math.sin(PI * Math.min(1, 0.22 + u * 0.72)) ** 0.7;
        const fold = 0.0035 * Math.cos(w * 7) * (1 - u) * (1 - w * w);
        return V(k * x, y + w * hh, z - 0.012 * u + top * (puff + 0.004) + fold * top);
      };
      const front = surf(14, 12, (u, v) => (k > 0 ? P(u, v) : P(1 - u, v)));
      const back = surf(14, 12, (u, v) => (k > 0 ? P(1 - u, v, -0.7) : P(u, v, -0.7)));
      h.add(front, c[0]);
      h.add(back, shade(c[0], 0.86));
      for (const [u, v] of [[0.36, 0.5], [0.62, 0.76], [0.62, 0.26], [0.88, 0.52]]) {
        const p = P(u, v);
        h.add(blob(0.0068, 1, 1, 0.45).rotateY(k * 0.25).translate(p.x, p.y, p.z + 0.0005), c[1], 'bare');
      }
    }
    h.add(rbox(0.03, 0.036, 0.034, 0.012).translate(0, y, z + 0.008), shade(c[0], 0.9));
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
        h.add(blob(big ? 0.0125 : 0.0095, 1, 1, 1, 12, 9).translate(p.x, p.y, p.z), big ? c[1] : c[0], big ? 'ink' : 'bare');
      }
      const s = at(k * 0.184);
      const put = (g: THREE.BufferGeometry) => g.rotateZ(k * 0.22).rotateY(k * 0.5).translate(s.x, s.y - 0.012, s.z + 0.003);
      h.add(put(scallop(0.026, false)), c[0]);
      h.add(put(scallop(0.026, true)), c[0], 'bare');
    }
    const p = at(0);
    const mid = p.y - 0.016;
    const rays = (q: V3) => {
      const y = q.y - (mid + 0.0273);
      const a = Math.atan2(q.x, -y) / 1.18;
      return Math.hypot(q.x, y) > 0.056 || Math.abs(Math.sin(((a + 1) / 2) * 7 * PI)) < 0.3 ? c[1] : c[0];
    };
    h.add(scallop(0.044, false).translate(0, mid, p.z + 0.004), c[0]);
    h.add(scallop(0.044, true).translate(0, mid, p.z + 0.004), rays, 'bare');
  },
};

/** a fan shell facing +z, its hinge at the top. ribs: only the ribbed face (no outline of its own); else the smooth shell under it */
function scallop(r: number, ribs: boolean): THREE.BufferGeometry {
  const RIBS = 7;
  const P = (u: number, v: number, side: number) => {
    const a = (u * 2 - 1) * 1.18;
    const wave = Math.abs(Math.sin(((u * RIBS) % 1) * PI));
    const d = v * r * 1.6 * (ribs ? 0.95 + 0.06 * wave : 1) * (1 - 0.12 * (a / 1.18) ** 2);
    const dome = r * 0.34 * Math.sin(PI * Math.min(1, 0.16 + v * 0.8)) * Math.cos(a);
    const rib = ribs ? r * (0.05 + 0.075 * wave * Math.min(1, v * 1.4)) : 0;
    return V(Math.sin(a) * d, r * 0.62 - Math.cos(a) * d, side > 0 ? dome + rib + 0.003 : -0.004);
  };
  const front = surf(ribs ? RIBS * 6 : 18, ribs ? 10 : 7, (u, v) => P(u, 1 - v, 1));
  if (ribs) return front;
  const hinge = blob(r * 0.3, 1.25, 0.55, 0.6, 12, 8).translate(0, r * 0.62, r * 0.06);
  return join([front, surf(18, 3, (u, v) => P(1 - u, 1 - v, -1)), hinge]);
}

// ---------------------------------------------------------------- on the back (heights from the feet)

/** two straps over the shoulders and round under the arms to the pack at depth z */
function straps(h: Hat, color: Paint, x = 0.075, z = -0.125, y0 = 0.44, y1 = 0.25) {
  for (const k of [-1, 1]) {
    const pts = [V(k * x * 0.9, y0, z), V(k * x, 0.488, -0.065), V(k * (x + 0.004), 0.502, -0.005), V(k * (x + 0.008), 0.47, 0.085), V(k * (x + 0.02), 0.4, 0.121), V(k * (x + 0.042), 0.325, 0.116), V(k * (x + 0.075), 0.272, 0.05), V(k * (x + 0.07), y1, -0.05), V(k * (x + 0.02), y1 - 0.005, z)];
    const c = new THREE.CatmullRomCurve3(pts);
    // a flat strap: its width lies along the body
    const n = 40;
    h.add(slab(n, 2, (u, v) => {
      const p = c.getPoint(u);
      const t = c.getTangent(u);
      const o = V(p.x * 0.7, 0.35 * (p.y - 0.34), p.z);
      const side = V().crossVectors(t, o).normalize();
      return p.addScaledVector(side, (v * 2 - 1) * 0.0155 * k).addScaledVector(o.normalize(), 0.006);
    }, 0.009), color);
  }
}

const rbox = (w: number, hh: number, d: number, r: number, seg = 4) => {
  const g = new THREE.ExtrudeGeometry([roundRect(w - r * 0.6, hh - r * 0.6, r)], { depth: d - r * 0.6, bevelEnabled: true, bevelSize: r * 0.3, bevelThickness: r * 0.3, bevelSegments: 3, curveSegments: seg });
  return g.translate(0, 0, -(d - r * 0.6) / 2);
};

const PACK_MAKERS: Record<string, (h: Hat, c: Colors) => void> = {
  satchel(h, c) {
    // a school bag: a stiff box, a flap over its back, two buckled straps, a tag
    const z = -0.182;
    h.add(rbox(0.215, 0.2, 0.1, 0.035).translate(0, 0.335, z), c[0]);
    // the flap: from the front edge over the top and down the outside
    h.add(slab(12, 18, (u, v) => {
      const x = (u * 2 - 1) * 0.112;
      const round = 1 - 0.16 * Math.abs(u * 2 - 1) ** 4;
      const s = v * 0.245 * (v > 0.7 ? 1 - (1 - round) * ((v - 0.7) / 0.3) : 1);
      // over the top (0.1 deep), a rounded corner, then down
      if (s < 0.075) return V(x, 0.4415, z + 0.05 - s);
      if (s < 0.105) {
        const a = ((s - 0.075) / 0.03) * (PI / 2);
        return V(x, 0.4225 + 0.019 * Math.cos(a), z - 0.025 - 0.0345 * Math.sin(a));
      }
      return V(x, 0.4225 - (s - 0.105), z - 0.0595);
    }, 0.012), c[1]);
    for (const k of [-1, 1]) {
      h.add(rbox(0.024, 0.125, 0.008, 0.008).translate(k * 0.058, 0.325, z - 0.062), shade(c[0], 0.62), 'bare');
      h.add(rbox(0.034, 0.026, 0.012, 0.008).translate(k * 0.058, 0.288, z - 0.064), c[2], 'bare');
    }
    h.add(new THREE.TorusGeometry(0.026, 0.007, 8, 16, PI).translate(0, 0.446, z), shade(c[0], 0.62), 'bare');
    // a name tag hanging at the side
    h.add(rbox(0.036, 0.05, 0.008, 0.008).rotateY(PI / 2).rotateX(0.12).translate(0.116, 0.35, z), '#fbf4e6', 'bare');
    straps(h, shade(c[0], 0.62));
  },
  creel(h, c) {
    // a woven fish basket with a lid, a tail sticking out of it, slung across the body
    const z = -0.185;
    const W = 0.118;
    const D = 0.07;
    const P = (u: number, y: number, out = 0) => {
      const a = u * TAU;
      const belly = 1 + 0.1 * Math.sin(PI * Math.min(1, Math.max(0, (y - 0.24) / 0.17)));
      const sx = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.75;
      const sz = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75;
      return V(sx * (W * belly + out), y, z + sz * (D * belly + out));
    };
    // the weave: pale strips crossing over dark ones
    const rows = 7;
    const cols = 22;
    h.add(surf(cols * 2, rows, (u, v) => P(u, 0.24 + v * 0.17)), shade(c[0], 0.74));
    const bits: THREE.BufferGeometry[] = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if ((i + j) % 2) continue;
      bits.push(surf(3, 2, (u, v) => P((i - 0.13 + u * 1.26) / cols, 0.24 + ((j + 0.09 + v * 0.82) / rows) * 0.17, 0.0005 + 0.0048 * Math.sin(PI * u) ** 0.6 * (v === 0.5 ? 1 : 0.55)), false));
    }
    for (const b of bits) h.add(b, c[0], 'bare');
    h.add(surf(40, 4, (u, v) => {
      const e = P(-u, 0.24);
      return V(e.x * (1 - v), 0.24, z + (e.z - z) * (1 - v));
    }), shade(c[0], 0.7));
    const rim = (y: number, r: number) => h.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, i) => P(i / 28, y, 0.002)), true), 56, r, 8, true), c[1]);
    rim(0.245, 0.0085);
    rim(0.41, 0.0085);
    h.add(surf(40, 6, (u, v) => {
      const e = P(u, 0.415);
      return V(e.x * (1 - v), 0.415 + 0.028 * Math.sin((v * PI) / 2), z + (e.z - z) * (1 - v));
    }), (p) => (Math.sin(p.x * 210) * Math.sin((p.z - z) * 260) > 0 ? c[0] : shade(c[0], 0.84)));
    // the catch: a tail and its owner's back end, up out of the lid
    const body = new Horn([V(0.03, 0.4, z), V(0.052, 0.452, z - 0.004), V(0.078, 0.5, z - 0.006)], [0.034, 0.029, 0.012], V(0, 0, 1), 1, 0.6);
    h.add(body.geo(16, 12), c[2]);
    const tail = new THREE.Shape();
    tail.moveTo(0, -0.012);
    tail.quadraticCurveTo(-0.02, 0.03, -0.045, 0.062);
    tail.quadraticCurveTo(-0.01, 0.052, 0, 0.034);
    tail.quadraticCurveTo(0.01, 0.052, 0.045, 0.062);
    tail.quadraticCurveTo(0.02, 0.03, 0, -0.012);
    h.add(new THREE.ExtrudeGeometry([tail], { depth: 0.008, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1, curveSegments: 8 }).translate(0, 0, -0.004).rotateZ(-0.5).translate(0.08, 0.5, z - 0.006), shade(c[2], 0.82));
    // a leather strap across the chest
    const s = new THREE.CatmullRomCurve3([V(-0.1, 0.4, -0.15), V(-0.105, 0.49, -0.06), V(-0.085, 0.508, 0.005), V(-0.06, 0.455, 0.1), V(0.0, 0.37, 0.127), V(0.075, 0.28, 0.115), V(0.148, 0.232, 0.03), V(0.13, 0.25, -0.1), V(0.11, 0.3, -0.16)]);
    h.add(slab(48, 2, (u, v) => {
      const p = s.getPoint(u);
      const t = s.getTangent(u);
      const o = V(p.x * 0.7, 0.35 * (p.y - 0.34), p.z).normalize();
      return p.addScaledVector(V().crossVectors(t, o).normalize(), (v * 2 - 1) * 0.014).addScaledVector(o, 0.008);
    }, 0.009), c[1]);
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
    const beak = new Horn([V(0, y + 0.034, bz + 0.014), V(0, y + 0.036, bz - 0.012), V(0, y + 0.028, bz - 0.036), V(0, y + 0.012, bz - 0.052)], [0.029, 0.029, 0.018, 0.002], V(0, 1, 0), 0.6, 1);
    h.add(beak.geo(18, 16), (p) => {
      const d = bz - p.z;
      return d < 0.006 ? '#56677c' : d < 0.0125 ? '#f4cf57' : c[2];
    });
    straps(h, c[2], 0.075, -0.13);
  },
  guitar(h, c) {
    // an acoustic guitar slung over one shoulder, its neck up past the other
    const g = (list: [THREE.BufferGeometry, Paint, ('ink' | 'bare')?][]) => {
      const m = new THREE.Matrix4().compose(V(-0.025, 0.31, -0.165), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, PI, 0.62)), V(1, 1, 1));
      for (const [geo, paint, kind] of list) {
        // painted before it is turned
        const n = geo.index ? geo.toNonIndexed() : geo;
        const cols = typeof paint === 'function' ? paint : null;
        h.add(n.applyMatrix4(m), cols ? (p) => cols(p.clone().applyMatrix4(m.clone().invert())) : paint, kind);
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
    const s = new THREE.CatmullRomCurve3([V(0.075, 0.44, -0.15), V(0.098, 0.492, -0.06), V(0.085, 0.508, 0.005), V(0.06, 0.455, 0.1), V(0.0, 0.37, 0.127), V(-0.075, 0.28, 0.115), V(-0.148, 0.24, 0.03), V(-0.13, 0.245, -0.09), V(-0.08, 0.25, -0.16)]);
    h.add(slab(48, 2, (u, v) => {
      const p = s.getPoint(u);
      const t = s.getTangent(u);
      const o = V(p.x * 0.7, 0.35 * (p.y - 0.34), p.z).normalize();
      return p.addScaledVector(V().crossVectors(t, o).normalize(), (v * 2 - 1) * -0.014).addScaledVector(o, 0.008);
    }, 0.009), shade(c[1], 0.85));
  },
  logs(h, c) {
    // a wooden carrying frame with firewood tied on it
    const z = -0.15;
    for (const k of [-1, 1]) {
      h.add(new THREE.CylinderGeometry(0.0125, 0.014, 0.33, 10).rotateZ(k * -0.06).translate(k * 0.085, 0.37, z), c[2]);
      h.add(new THREE.CylinderGeometry(0.0115, 0.0125, 0.1, 10).rotateX(PI / 2 - 0.12).translate(k * 0.078, 0.243, z - 0.045), c[2]);
    }
    h.add(new THREE.CylinderGeometry(0.0115, 0.0115, 0.2, 10).rotateZ(PI / 2).translate(0, 0.255, z), c[2]);
    h.add(new THREE.CylinderGeometry(0.0115, 0.0115, 0.19, 10).rotateZ(PI / 2).translate(0, 0.45, z), c[2]);
    const log = (x: number, y: number, zz: number, r: number, len: number, turn: number) => {
      const g = new THREE.CylinderGeometry(r, r, len, 14, 1);
      g.rotateZ(PI / 2).rotateX(turn);
      h.add(g.translate(x, y, zz), (p) => (Math.abs(p.x - x) > len / 2 - 0.0005 ? c[1] : c[0]));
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
    straps(h, shade(c[2], 0.85), 0.078, -0.14);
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
      }), (p) => (Math.hypot((p.x / RX - cx) / r, ((p.y - y0) / RY - cy) / r) < 0.45 ? shade(c[0], 1.14) : c[0]), 'bare');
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
    straps(h, shade(c[2], 0.75), 0.078, -0.125, 0.45, 0.24);
  },
};

// ---------------------------------------------------------------- on the things that are models of their own
/** What is added to a model (wearmodel.ts) in code: shoulder straps, what hangs on it. */
const EXTRAS: Record<string, (h: Hat, c: Colors) => void> = {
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
    const z = -0.2;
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
    straps(h, '#8a5a34', 0.077, -0.12, 0.445, 0.25);
  },
  pack_whale(h, c) {
    // it sits on a soft pad that holds the straps
    h.add(rbox(0.172, 0.215, 0.026, 0.045).translate(0, 0.342, -0.129), shade(c[0], 0.62));
    straps(h, shade(c[0], 0.62));
  },
  pack_chest(h, c) {
    // the gold and a pearl in the gap under the lid
    const coins: [number, number, number, number][] = [[-0.07, 0.369, -0.236, 0.3], [-0.04, 0.375, -0.243, -0.2], [-0.008, 0.371, -0.24, 0.5], [0.024, 0.377, -0.244, 0.1], [0.056, 0.371, -0.238, -0.4], [0.079, 0.367, -0.23, 0.2], [-0.024, 0.383, -0.226, 0], [0.04, 0.384, -0.226, 0.3], [-0.058, 0.382, -0.224, -0.1]];
    for (const [x, y, z, a] of coins) h.add(new THREE.CylinderGeometry(0.0165, 0.0165, 0.006, 16).rotateX(0.62 + a * 0.3).rotateZ(a).translate(x, y, z), '#f7cf52');
    h.add(blob(0.0105, 1, 1, 1, 12, 10).translate(0.009, 0.388, -0.243), '#fdf6ee');
    straps(h, shade(c[0], 0.6));
  },
  pack_cabin(h) {
    // lit windows at both sides
    for (const k of [-1, 1]) {
      h.add(rbox(0.054, 0.05, 0.006, 0.004).rotateY(PI / 2).translate(k * 0.0905, 0.302, -0.1935), '#ffe28c', 'bare');
      h.add(rbox(0.0055, 0.052, 0.008, 0.001).rotateY(PI / 2).translate(k * 0.0912, 0.302, -0.1935), '#fbf6ec', 'bare');
      h.add(rbox(0.056, 0.0055, 0.008, 0.001).rotateY(PI / 2).translate(k * 0.0912, 0.302, -0.1935), '#fbf6ec', 'bare');
    }
    straps(h, '#7a4f2e');
  },
};

// ---------------------------------------------------------------- making them

/** the spine bone's height (packs and scarves hang on it) */
const SPINE = 0.3225;

const cache = new Map<string, THREE.Group | null>();
function made(key: string, build: () => THREE.Group | null): THREE.Group | null {
  if (!cache.has(key)) cache.set(key, build());
  const g = cache.get(key);
  return g ? g.clone() : null;
}

/** A thing that is a model of its own. Until its file has come it is an empty group, which then fills by itself. */
function modelled(slot: 'hat' | 'pack', def: Wearable, color: number): THREE.Group | null {
  const id = wearId(slot, def.id);
  const colors = def.colors[color] ?? def.colors[0];
  const whole = () =>
    made(`${id}:${color}`, () => {
      const g = wearModel(id, def.colors[0], colors, def.model!.keep);
      const more = EXTRAS[id];
      if (!g || !more) return g;
      const { E, m } = frame(CHIBI_FIT);
      const h = new Hat(E);
      more(h, colors);
      g.add(...finish(h, slot === 'hat' ? m : new THREE.Matrix4().makeTranslation(0, -SPINE, 0)).children);
      return g;
    });
  if (wearReady(id)) return whole();
  const g = new THREE.Group();
  void loadWear(id).then((ok) => {
    const w = ok ? whole() : null;
    if (w) g.add(...w.children);
  });
  return g;
}

/** The models a look wears that have not come yet; null when all of it can be drawn. */
export function comingFor(l: { hat: number; pack: number }): Promise<unknown> | null {
  const ids = [HATS[l.hat]?.model && wearId('hat', HATS[l.hat].id), PACKS[l.pack]?.model && wearId('pack', PACKS[l.pack].id)].filter((id): id is string => !!id && !wearReady(id));
  return ids.length ? Promise.all(ids.map(loadWear)) : null;
}

/** a wardrobe hat for the head bone */
export function hatOf(i: number, color: number): THREE.Group | null {
  const def = HATS[i];
  if (def?.model) return modelled('hat', def, color);
  const make = def && HAT_MAKERS[def.id];
  if (!make) return null;
  return made(`hat:${i}:${color}`, () => {
    const { E, m } = frame(CHIBI_FIT);
    const h = new Hat(E);
    make(h, E, def.colors[color] ?? def.colors[0]);
    // these sit straight on the head, not tipped back like a hat
    const straight = def.id === 'phones' ? new THREE.Matrix4().compose(CHIBI_FIT.c, new THREE.Quaternion(), CHIBI_FIT.r) : def.id === 'crown' ? m.clone().multiply(new THREE.Matrix4().makeRotationZ(-0.13)) : m;
    return finish(h, straight);
  });
}

/** something on the face for the head bone; hair: the hair's colour (beards) */
export function faceOf(i: number, color: number, hair: string): THREE.Group | null {
  const def = FACES[i];
  const make = def && FACE_MAKERS[def.id];
  if (!make) return null;
  return made(`face:${i}:${color}:${def.id === 'beard' ? hair : ''}`, () => {
    const h = new Hat(0);
    make(h, def.colors[color] ?? def.colors[0], hair);
    return finish(h, new THREE.Matrix4());
  });
}

/** a scarf or kerchief for the spine bone */
export function neckOf(i: number, color: number): THREE.Group | null {
  const def = NECKS[i];
  const make = def && NECK_MAKERS[def.id];
  if (!make) return null;
  return made(`neck:${i}:${color}`, () => {
    const h = new Hat(0);
    make(h, def.colors[color] ?? def.colors[0]);
    return finish(h, new THREE.Matrix4().makeTranslation(0, -SPINE, 0));
  });
}

/** a backpack for the spine bone */
export function packOf(i: number, color: number): THREE.Group | null {
  const def = PACKS[i];
  if (def?.model) return modelled('pack', def, color);
  const make = def && PACK_MAKERS[def.id];
  if (!make) return null;
  return made(`pack:${i}:${color}`, () => {
    const h = new Hat(0);
    make(h, def.colors[color] ?? def.colors[0]);
    return finish(h, new THREE.Matrix4().makeTranslation(0, -SPINE, 0));
  });
}

/** a look's clothes with nobody in them (for their pictures) */
export function clothesOf(code: string): THREE.Group {
  const h = new Hat(0);
  for (const p of clothesPieces(code)) h.add(p.geo, p.color, p.ink ? 'ink' : 'bare');
  return finish(h, new THREE.Matrix4());
}

// Shapes that several worn things share, whatever they are worn on: horns and
// tails, bells, balls of wool, stars, boxes, and places on the face. (What hats
// need: hatkit.ts)

import * as THREE from 'three';
import { lined, type InkOpts } from './ink';
import { type Hat, TAU, V, blob, cord, type Paint, poly, smooth, type V3 } from './hatkit';
import { fan, slab, surf } from './shapes';

export type Colors = readonly string[];
export const PI = Math.PI;

/** a colour made darker (k < 1) or lighter (towards white, k > 1) */
export const shade = (c: string, k: number) => {
  const col = new THREE.Color(c);
  if (k <= 1) col.multiplyScalar(k);
  else col.lerp(new THREE.Color('#ffffff'), k - 1);
  return `#${col.getHexString()}`;
};

/** A round thing that changes its thickness along a curve (horns, floppy hat
 * tips, tails). `ref`: a direction the curve never points along; at phi = 90°
 * the ring faces it. sx: how thick it is across that. */
export class Horn {
  private c: THREE.CatmullRomCurve3;
  private rr: THREE.CatmullRomCurve3;
  /** level: where it is thicker than this its rings stay level, and they tilt with the curve only as it gets thinner (a wide thing that bends would fold through itself) */
  constructor(pts: V3[], radii: number[], private ref = V(0, 0, 1), private sx = 1, private sz = 1, private level = 0) {
    this.c = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    this.rr = new THREE.CatmullRomCurve3(radii.map((r) => V(r, 0, 0)), false, 'catmullrom', 0.5);
  }
  at(t: number) {
    const T = this.c.getTangent(t);
    const r = this.rr.getPoint(t).x;
    if (this.level) T.lerp(V(0, 1, 0), smooth(this.level * 0.4, this.level, r)).normalize();
    const B = this.ref.clone().addScaledVector(T, -this.ref.dot(T)).normalize();
    // (a pointed end is shut)
    return { c: this.c.getPoint(t), r: t === 1 && r < 0.02 ? 0 : Math.max(0.0005, r), T, N: V().crossVectors(B, T), B };
  }
  point(phi: number, t: number, out = 0): V3 {
    const { c, r, N, B } = this.at(t);
    return c.addScaledVector(N, Math.cos(phi) * (r * this.sx + out)).addScaledVector(B, Math.sin(phi) * (r * this.sz + out));
  }
  /** keep: one of its rings is exactly there (the one nearest to it) */
  geo(nu = 24, nv = 24, keep = 0): THREE.BufferGeometry {
    // the rings are worked out once each, not once a point
    const rows = Array.from({ length: nv + 1 }, (_, j) => this.at(j === Math.round(keep * nv) ? keep : j / nv));
    const g = surf(nu, nv, (u, v) => {
      const { c, r, N, B } = rows[Math.round(v * nv)];
      return c.clone().addScaledVector(N, Math.cos(u * TAU) * r * this.sx).addScaledVector(B, Math.sin(u * TAU) * r * this.sz);
    });
    return g;
  }
  /** a flat shape (x round it, y along it, z out of it) laid round it at phi and t */
  wrap(geo: THREE.BufferGeometry, phi: number, t: number, lift = 0): THREE.BufferGeometry {
    const g = geo.clone();
    const p = g.attributes.position;
    const long = this.c.getLength();
    for (let i = 0; i < p.count; i++) {
      const v = this.point(phi + p.getX(i) / this.at(t).r, t + p.getY(i) / long, p.getZ(i) + lift);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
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

/** a woolly ball (its line is set back: on its tufts there is none) */
export function woolBall(r: number, tufts = 9): THREE.BufferGeometry {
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
  return lined(g, { edge: 0.03 });
}

export const GOLD = '#f2c14a';
/** A round sleigh bell about the origin, hanging down: a seam round it, a slot under it with a hole at each end, a loop on top. put: to its place. */
export function jingle(h: Hat, r: number, put: (g: THREE.BufferGeometry) => THREE.BufferGeometry, line?: InkOpts, gold = GOLD): void {
  h.add(put(blob(r, 1, 1, 1, 22, 16)), gold, 'ink', line);
  h.add(put(new THREE.TorusGeometry(r * 0.985, r * 0.09, 8, 30).rotateX(PI / 2).translate(0, r * 0.14, 0)), shade(gold, 0.84), 'bare');
  const slot = Array.from({ length: 15 }, (_, i) => {
    const a = -0.4 - (i / 14) * (PI - 0.8);
    return V(0, Math.sin(a) * r * 0.98, Math.cos(a) * r * 0.98);
  });
  h.add(put(cord(slot, r * 0.075, false, 28)), '#5f3b1c', 'bare');
  for (const k of [-1, 1]) h.add(put(blob(r * 0.19, 1, 1, 0.4, 14, 10).rotateX(0.4).translate(0, -0.39 * r * 0.98, 0.92 * r * 0.98).rotateY(k > 0 ? 0 : PI)), '#5f3b1c', 'bare');
  h.add(put(new THREE.TorusGeometry(r * 0.22, r * 0.085, 8, 18).translate(0, r * 1.1, 0)), shade(gold, 0.84), 'bare');
  h.add(put(blob(r * 0.2, 1, 0.62, 0.25, 12, 8).rotateX(-0.62).rotateY(-0.5).translate(-0.4 * r, 0.52 * r, 0.76 * r)), '#fff6d8', 'bare');
}

/** A sugar cane standing at the origin, its hook to the side (+x): long to where it bends, R: how wide it bends. put: to its place (a turn, then a shift). */
export function candyCane(h: Hat, long: number, R: number, r: number, m: THREE.Matrix4, color: string, line?: InkOpts): void {
  const bend = PI * 1.02;
  const all = long + R * bend;
  // how far along it, and how far round it there: for its stripes
  const way = (p: V3) => {
    if (p.y <= long) return [p.y, Math.atan2(p.z, p.x)];
    const a = Math.atan2(p.y - long, R - p.x);
    return [long + R * (a < -1 ? a + TAU : a), Math.atan2(p.z, -(Math.hypot(p.x - R, p.y - long) - R) || 1e-6)];
  };
  const NU = 12;
  const NV = 44;
  const g = surf(NU, NV, (u, v) => {
    const s = v * all;
    const k = r * Math.min(1, Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, (all - s) / r)) ** 2)) + 0.001);
    const a = -u * TAU;
    const [x, z] = [Math.cos(a) * k, Math.sin(a) * k];
    if (s <= long) return V(x, s, z);
    const b = (s - long) / R;
    return V(R - (R - x) * Math.cos(b), long + (R - x) * Math.sin(b), z);
  });
  const back = m.clone().invert();
  h.add(g.applyMatrix4(m), (p) => {
    const [s, a] = way(p.clone().applyMatrix4(back));
    const t = s / (r * 4.4) + a / TAU;
    return t - Math.floor(t) < 0.5 ? color : '#fffdf8';
  }, 'ink', line);
}

/** a flat picture that follows the crown it is put on: from an outline, or from a shape */
export const sheet = (s: THREE.Shape, rings = 6, n = 8) => {
  const pts = s.getPoints(n).slice(0, -1).map((p) => [p.x, p.y] as [number, number]);
  return lined(fan(pts, rings), { rims: [{ start: 1 + (rings - 1) * pts.length, count: pts.length, up: -pts.length }] });
};

export function star(R: number, r: number, n = 5): THREE.Shape {
  return poly(Array.from({ length: n * 2 }, (_, i) => {
    const a = PI / 2 + (i * PI) / n;
    const k = i % 2 ? r : R;
    return [Math.cos(a) * k, Math.sin(a) * k] as [number, number];
  }));
}

export function roundRect(w: number, h: number, r: number, x = 0, y = 0): THREE.Shape {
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

/** the head (chibi.ts) in its bone's space */
export const HC = V(0, 0.23, 0);
export const HR = V(0.24, 0.215, 0.225);
/** a point off the head: a turn round it (0: front), a height (-1..1), k: how far out (1: on the skin) */
export const onHead = (th: number, y: number, k = 1) => {
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return V(Math.sin(th) * r * HR.x * k, HC.y + y * HR.y * k, Math.cos(th) * r * HR.z * k);
};
/** the place on the head straight behind p (beside the head: on its side), k: how far off it (1: on the skin) */
export function behind(p: V3, k = 1): V3 {
  const u = (p.x - HC.x) / HR.x, v = (p.y - HC.y) / HR.y, side = Math.min(1, 0.95 / Math.hypot(u, v));
  return V(u * side, v * side, Math.sqrt(1 - (u * u + v * v) * side * side)).multiplyScalar(k).multiply(HR).add(HC);
}
/** where the eyes are painted */
export const EYE_TH = 0.3375;
export const EYE_Y = -0.159;

/** A strap round the back of the head, from one side of the face (th: how far round, in radians) to the other, at height y; r: how far off the head it starts; sunk: how it goes round the back: 0 over the hair, 1 close to the head (the hair is pressed flat under a hat), 2 under the hair. */
export function strapRound(h: Hat, color: Paint, th0: number, y: number, wide: number, r: number, sunk: 0 | 1 | 2) {
  h.add(slab(48, 3, (u, v) => {
    const th = th0 + u * (TAU - 2 * th0);
    const turn = Math.min(th, TAU - th);
    return onHead(th, y + (v * 2 - 1) * wide, r + (1.135 - r) * smooth(th0, th0 + 0.35, turn) - [0, 0.055, 0.12][sunk] * smooth(1.75, 2.15, turn));
  }, 0.012), color, 'ink', sunk ? { edge: 0.002 } : undefined);
}

/** a flat shape (facing +z) put in front of an eye, turned a little with the face */
export function atEye(g: THREE.BufferGeometry, k: number, out: number, yaw = 0.2, dx = 0, dy = 0): THREE.BufferGeometry {
  const p = onHead(k * EYE_TH, EYE_Y);
  return g.rotateY(k * yaw).translate(p.x + k * dx, p.y + dy, p.z + out);
}

/** a mirrored shape with its faces the right way round */
export function flip(g: THREE.BufferGeometry): THREE.BufferGeometry {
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

export const rbox = (w: number, hh: number, d: number, r: number, seg = 4) => {
  const g = new THREE.ExtrudeGeometry([roundRect(w - r * 0.6, hh - r * 0.6, r)], { depth: d - r * 0.6, bevelEnabled: true, bevelSize: r * 0.3, bevelThickness: r * 0.3, bevelSegments: 3, curveSegments: seg });
  return g.translate(0, 0, -(d - r * 0.6) / 2);
};

// The tools the hats, packs and other worn things are made with: a head to fit
// a hat on, crowns turned from a profile, brims and peaks, cords, fleece, flat
// pictures wrapped round a crown, and the baking of the parts into one mesh.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HAT_HOLD } from './chibi';
import { outlineMat, toon } from './toon';

export type V3 = THREE.Vector3;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
export const SEG = 48;

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- fitting

/** Where a hat sits on a head. */
export interface Fit {
  key: string;
  /** the ellipsoid that holds the head (head-bone space): its middle and radii */
  c: V3;
  r: V3;
  /** the hat's lower edge over the forehead and at the back of the head (heights on the ball) */
  front: number;
  back: number;
  /** how far below the edge a store character's own headwear is pressed in as
   * well (ball units), where it stands out further than the hat */
  skirt: number;
}

/** How far the hat tips back, its lower edge in its own upright frame, and the
 * way from that frame onto the head. */
export function frame(f: Fit) {
  const fr = Math.asin(f.front);
  const bk = Math.asin(f.back);
  const tilt = (fr - bk) / 2;
  const E = Math.sin((fr + bk) / 2);
  const m = new THREE.Matrix4().compose(f.c, new THREE.Quaternion(), f.r).multiply(new THREE.Matrix4().makeRotationX(-tilt));
  return { tilt, E, m };
}

export const CHIBI_FIT: Fit = { key: 'chibi', c: V(0, HAT_HOLD.y, 0), r: V(...HAT_HOLD.r), front: 0.3, back: -0.1, skirt: 0 };

// ---------------------------------------------------------------- building

/** how much bigger than the ball a crown that hugs the head is */
export const ROOM = 0.05;

export type Kind = 'ink' | 'bare' | 'glow' | 'plaid';
export type Paint = THREE.ColorRepresentation | ((p: V3) => THREE.ColorRepresentation);

/** A hat in the making: its parts in the hat's upright frame (the ball's units). */
export class Hat {
  parts: { geo: THREE.BufferGeometry; paint: Paint; kind: Kind }[] = [];
  constructor(readonly E: number) {}
  /** ink: outlined; bare: small things with no outline; glow: unlit; plaid: the tartan cloth */
  add(geo: THREE.BufferGeometry, paint: Paint, kind: Kind = 'ink') {
    this.parts.push({ geo, paint, kind });
  }
}

const hatMat = toon({ vertexColors: true }, 0.2);
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
export const ink = outlineMat(0.008);
let plaidMat: THREE.MeshToonMaterial | null = null;

/** red tartan with dark bands and fine black lines */
function plaid(): THREE.MeshToonMaterial {
  if (plaidMat) return plaidMat;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b8352f';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(70, 14, 16, 0.55)';
  g.fillRect(0, 24, 64, 18);
  g.fillRect(24, 0, 18, 64);
  g.fillStyle = 'rgba(30, 10, 10, 0.75)';
  g.fillRect(0, 31, 64, 3);
  g.fillRect(31, 0, 3, 64);
  g.fillStyle = 'rgba(40, 12, 12, 0.5)';
  g.fillRect(0, 6, 64, 2);
  g.fillRect(6, 0, 2, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  plaidMat = toon({ map: t }, 0.2);
  return plaidMat;
}

/** Bake the parts onto the head and merge them: one mesh (and one outline) per kind. */
export function finish(h: Hat, m: THREE.Matrix4): THREE.Group {
  const groups = new Map<Kind, THREE.BufferGeometry[]>();
  const c = new THREE.Color();
  const p = new THREE.Vector3();
  for (const part of h.parts) {
    // corners stay shared (the turned and round shapes come that way): far fewer of them to work out each frame
    const g = part.geo.attributes.normal ? part.geo.clone() : part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && !(part.kind === 'plaid' && name === 'uv')) g.deleteAttribute(name);
    if (part.kind !== 'plaid') {
      const pos = g.attributes.position;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        c.set(typeof part.paint === 'function' ? part.paint(p.fromBufferAttribute(pos, i)) : part.paint);
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    g.applyMatrix4(m);
    const list = groups.get(part.kind) ?? [];
    list.push(g);
    groups.set(part.kind, list);
  }
  const out = new THREE.Group();
  for (const [kind, list] of groups) {
    const geo = mergeGeometries(list);
    if (!geo) continue;
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, kind === 'glow' ? glowMat : kind === 'plaid' ? plaid() : hatMat);
    mesh.castShadow = kind !== 'glow';
    if (kind === 'ink' || kind === 'plaid') mesh.add(new THREE.Mesh(geo, ink));
    out.add(mesh);
  }
  return out;
}

/** Several shapes as one (each kept as it is). */
export function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g.clone();
    if (!n.attributes.normal) n.computeVertexNormals();
    for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal') n.deleteAttribute(name);
    return n;
  });
  return mergeGeometries(prepared)!;
}

// ---------------------------------------------------------------- crowns

/** a crown's profile: [radius, height] pairs from its lower edge up to the top (radius 0) */
export type Prof = [number, number][];

/** the radius at height y of the ball made `room` bigger */
export const ballR = (y: number, room: number) => Math.sqrt(Math.max(0, (1 + room) ** 2 - y * y));
/** the crown's radius at its lower edge (on the ball made `room` bigger) */
export const rimR = (room: number, E: number) => Math.sqrt(Math.max(0.05, (1 + room) ** 2 - E * E));

/** A profile finely through the given points, kept outside the ball (+ room) so the head never shows through. */
export function holding(pts: Prof, room: number): Prof {
  const out: Prof = [];
  for (let i = 0; i < pts.length; i++) {
    const [r1, y1] = pts[i];
    const [r0, y0] = i ? pts[i - 1] : pts[i];
    const n = i ? Math.max(1, Math.ceil(Math.hypot(r1 - r0, y1 - y0) / 0.025)) : 1;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const y = y0 + (y1 - y0) * t;
      const r = r0 + (r1 - r0) * t;
      out.push([Math.max(r, ballR(y, room)), y]);
    }
  }
  const last = out[out.length - 1];
  out[out.length - 1] = [0, Math.max(last[1], 1 + room)];
  return out;
}

/** a smooth dome from the rim (radius r0 at height y0) to the top, its shape set by p (2: round, bigger: squarer) */
export function domePts(r0: number, y0: number, top: number, p = 2, n = 16): Prof {
  const out: Prof = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    out.push([r0 * Math.cos(a) ** (2 / p), y0 + (top - y0) * Math.sin(a) ** (2 / p)]);
  }
  return out;
}

/** A crown turned from its profile, with points on it found by arc length. */
export class Crown {
  readonly s: number[] = [0];
  readonly n: [number, number][] = [];
  /** lip: points below the profile's start that are only drawn (a rolled edge) */
  constructor(readonly pts: Prof, readonly lip: Prof = []) {
    for (let i = 1; i < pts.length; i++) this.s.push(this.s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    // normals out of the profile, averaged at the points
    const seg = pts.slice(1).map((p, i) => {
      const dr = p[0] - pts[i][0];
      const dy = p[1] - pts[i][1];
      const l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l] as [number, number];
    });
    for (let i = 0; i < pts.length; i++) {
      const a = seg[Math.max(0, i - 1)];
      const b = seg[Math.min(seg.length - 1, i)];
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      this.n.push([(a[0] + b[0]) / l, (a[1] + b[1]) / l]);
    }
  }
  get length() {
    return this.s[this.s.length - 1];
  }
  /** radius, height and normal at arc length s */
  at(s: number): { r: number; y: number; nr: number; ny: number } {
    const S = this.s;
    let i = 1;
    while (i < S.length - 1 && S[i] < s) i++;
    const t = Math.min(1, Math.max(0, (s - S[i - 1]) / (S[i] - S[i - 1] || 1)));
    const [r0, y0] = this.pts[i - 1];
    const [r1, y1] = this.pts[i];
    const [a0, b0] = this.n[i - 1];
    const [a1, b1] = this.n[i];
    const nr = a0 + (a1 - a0) * t;
    const ny = b0 + (b1 - b0) * t;
    const l = Math.hypot(nr, ny) || 1;
    return { r: r0 + (r1 - r0) * t, y: y0 + (y1 - y0) * t, nr: nr / l, ny: ny / l };
  }
  /** arc length where the crown first reaches height y */
  sAt(y: number): number {
    const P = this.pts;
    for (let i = 1; i < P.length; i++) {
      if (P[i][1] >= y) {
        const t = (y - P[i - 1][1]) / (P[i][1] - P[i - 1][1] || 1);
        return this.s[i - 1] + (this.s[i] - this.s[i - 1]) * Math.min(1, Math.max(0, t));
      }
    }
    return this.length;
  }
  /** a point on the crown at turn th (0: front) and arc length s, `out` off it */
  point(th: number, s: number, out = 0, v = V()): V3 {
    const a = this.at(s);
    const r = a.r + a.nr * out;
    return v.set(Math.sin(th) * r, a.y + a.ny * out, Math.cos(th) * r);
  }
  geo(segs = SEG): THREE.LatheGeometry {
    return new THREE.LatheGeometry(
      [...this.lip, ...this.pts].map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)),
      segs,
    );
  }
}

/** A crown hugging the head (or the given shape, kept outside it), with a rounded lip at its edge. */
export function crownOf(pts: Prof, room: number, lip = 0.05): Crown {
  const body = holding(pts, room);
  const [r0, y0] = body[0];
  return new Crown(body, [[r0 - lip, y0 + lip * 0.5], [r0 - lip * 0.3, y0 - lip * 0.2]]);
}

/** A band round a crown between arc lengths s0 and s1, standing `out` off it. */
export function band(cr: Crown, s0: number, s1: number, out: number, segs = SEG): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const n = Math.max(2, Math.ceil((s1 - s0) / 0.03));
  const a = cr.at(s0);
  pts.push(new THREE.Vector2(a.r - a.nr * 0.01, a.y - a.ny * 0.01));
  for (let i = 0; i <= n; i++) {
    const p = cr.at(s0 + ((s1 - s0) * i) / n);
    pts.push(new THREE.Vector2(p.r + p.nr * out, p.y + p.ny * out));
  }
  const b = cr.at(s1);
  pts.push(new THREE.Vector2(b.r - b.nr * 0.01, b.y - b.ny * 0.01));
  return new THREE.LatheGeometry(pts, segs);
}

/** Turn a shape made facing +z (up +y, about the origin) to stand on the crown at
 * turn th and arc length s, facing out from it, `lift` off it. */
export function mount(geo: THREE.BufferGeometry, cr: Crown, th: number, s: number, lift = 0, spin = 0): THREE.BufferGeometry {
  const a = cr.at(s);
  const n = V(a.nr * Math.sin(th), a.ny, a.nr * Math.cos(th));
  const up = V(-a.ny * Math.sin(th), a.nr, -a.ny * Math.cos(th));
  const side = V().crossVectors(up, n);
  const m = new THREE.Matrix4().makeBasis(side, up, n);
  m.setPosition(cr.point(th, s, lift));
  const g = geo.clone();
  if (spin) g.rotateZ(spin);
  return g.applyMatrix4(m);
}

/** Wrap a flat shape (x along the crown, y up it, z out of it) round the crown at turn th, arc length s. */
export function hug(geo: THREE.BufferGeometry, cr: Crown, th: number, s: number, lift = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const p = g.attributes.position;
  const v = V();
  for (let i = 0; i < p.count; i++) {
    const a = cr.at(s + p.getY(i));
    const t = th + p.getX(i) / Math.max(0.15, a.r);
    cr.point(t, s + p.getY(i), p.getZ(i) + lift, v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}

/**
 * A thin sheet with a thickness: P(u, v) gives its top face (u, v in 0..1),
 * its underside is `thick` below that. wrapU: u goes all the way round.
 * Carries uv (u, v) for cloth patterns.
 */
export function slab(nu: number, nv: number, P: (u: number, v: number) => V3, thick: number, wrapU = false): THREE.BufferGeometry {
  const cols = wrapU ? nu : nu + 1;
  const top: V3[] = [];
  const uvs: [number, number][] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
    top.push(P(i / nu, j / nv));
    uvs.push([i / nu, j / nv]);
  }
  const idx = (i: number, j: number) => j * cols + (wrapU ? ((i % nu) + nu) % nu : i);
  // normals of the top face from its neighbours
  const nrm = top.map((_, k) => {
    const i = k % cols;
    const j = Math.floor(k / cols);
    const du = V().subVectors(top[idx(wrapU ? i + 1 : Math.min(nu, i + 1), j)], top[idx(wrapU ? i - 1 : Math.max(0, i - 1), j)]);
    const dv = V().subVectors(top[idx(i, Math.min(nv, j + 1))], top[idx(i, Math.max(0, j - 1))]);
    return V().crossVectors(du, dv).normalize();
  });
  const bot = top.map((p, k) => p.clone().addScaledVector(nrm[k], -thick));
  const down = nrm.map((n) => n.clone().negate());
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  // a quad facing `o`, smooth-shaded with the normals given (or flat)
  const quad = (q: V3[], u4: [number, number][], o: V3, n4?: V3[]) => {
    const f = V().crossVectors(V().subVectors(q[1], q[0]), V().subVectors(q[2], q[0]));
    const order = f.dot(o) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const flat = n4 ? null : f.normalize().multiplyScalar(f.dot(o) >= 0 ? 1 : -1);
    for (const k of order) {
      pos.push(q[k].x, q[k].y, q[k].z);
      const n = n4 ? n4[k] : flat!;
      nor.push(n.x, n.y, n.z);
      uv.push(...u4[k]);
    }
  };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const k4 = [idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)];
    const u4 = k4.map((k) => uvs[k]);
    quad(k4.map((k) => top[k]), u4, nrm[k4[0]], k4.map((k) => nrm[k]));
    quad(k4.map((k) => bot[k]), u4, down[k4[0]], k4.map((k) => down[k]));
  }
  // the edges
  const edge = (ks: number[], out: (k: number, n: number) => V3) => {
    for (let e = 0; e + 1 < ks.length; e++) {
      const a = ks[e];
      const b = ks[e + 1];
      quad([top[a], top[b], bot[b], bot[a]], [uvs[a], uvs[b], uvs[b], uvs[a]], out(a, b));
    }
  };
  const row = (j: number) => Array.from({ length: (wrapU ? nu + 1 : nu + 1) }, (_, i) => idx(i, j));
  const col = (i: number) => Array.from({ length: nv + 1 }, (_, j) => idx(i, j));
  const away = (k: number, toward: number) => V().subVectors(top[k], top[toward]);
  edge(row(0), (a) => away(a, idx(a % cols, 1)));
  edge(row(nv), (a) => away(a, idx(a % cols, nv - 1)));
  if (!wrapU) {
    edge(col(0), (a) => away(a, a + 1));
    edge(col(nu), (a) => away(a, a - 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** A brim all round: from radius rIn at height y0 out by w(th), drooping by droop (more towards the edge), plus curl(th) at the edge. */
export function brim(rIn: number, y0: number, w: (th: number) => number, droop: number, thick: number, curl: (th: number) => number = () => 0, wave = 0, waves = 0): THREE.BufferGeometry {
  return slab(
    SEG * 2,
    6,
    (u, v) => {
      const th = u * TAU;
      const r = rIn + v * w(th) + wave * v * Math.sin(th * waves);
      const y = y0 - droop * v ** 1.5 + curl(th) * v * v;
      return V(Math.sin(th) * r, y, Math.cos(th) * r);
    },
    thick,
    true,
  );
}

/** A peak over the eyes: half-width wd (radians round the head), length len, sloping down and curving down at the sides. */
export function visor(rIn: number, y0: number, wd: number, len: number, slope: number, curve: number, thick = 0.055): THREE.BufferGeometry {
  return slab(
    24,
    6,
    (u, v) => {
      const th = (u * 2 - 1) * wd;
      const k = Math.sqrt(Math.max(0, 1 - (th / wd) ** 2)) ** 0.7;
      const r = rIn + v * len * k;
      const y = y0 - v * len * k * slope - curve * (th / wd) ** 2 * v;
      return V(Math.sin(th) * r, y, Math.cos(th) * r);
    },
    thick,
  );
}

/** A point on a flap hugging the head round turn th (half-width wd radians at its
 * top), from height y0 down to y1, `out` from the ball, rounded at the bottom:
 * u across it, v down it. */
export function flapAt(th: number, wd: number, y0: number, y1: number, out: number, round: number, u: number, v: number): V3 {
  const y = y0 + (y1 - y0) * v;
  const k = Math.sqrt(Math.max(0.02, 1 - Math.max(0, (v - (1 - round)) / round) ** 2));
  const t = th + (u * 2 - 1) * wd * k;
  const r = ballR(y, out) + 0.02;
  return V(Math.sin(t) * r, y, Math.cos(t) * r);
}

export function flap(th: number, wd: number, y0: number, y1: number, out: number, thick: number, round = 0.6): THREE.BufferGeometry {
  return slab(10, 10, (u, v) => flapAt(th, wd, y0, y1, out, round, u, v), thick);
}

/** A tube along points (a cord, a seam, a braid). */
export function cord(pts: V3[], r: number, closed = false, segs = 0): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), segs || Math.max(8, pts.length * 4), r, 6, closed);
}

/** A ball, squashed to a shape (rivets, buttons, seeds). */
export function blob(r: number, sx = 1, sy = 1, sz = 1, w = 10, h = 8): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
}

// ---------------------------------------------------------------- flat pictures

export function poly(p: [number, number][]): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(p[0][0], p[0][1]);
  for (const q of p.slice(1)) s.lineTo(q[0], q[1]);
  s.closePath();
  return s;
}

/** a line of rounded bars through the points */
export function stroke(p: [number, number][], w: number): THREE.Shape[] {
  return p.slice(1).map((q, i) => {
    const [x0, y0] = p[i];
    const [x1, y1] = q;
    const a = Math.atan2(y1 - y0, x1 - x0);
    const s = new THREE.Shape();
    s.absarc(x0, y0, w / 2, a + Math.PI / 2, a + (3 * Math.PI) / 2, false);
    s.absarc(x1, y1, w / 2, a - Math.PI / 2, a + Math.PI / 2, false);
    s.closePath();
    return s;
  });
}

export function circle(x: number, y: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(x, y, r, 0, TAU, false);
  return s;
}

export function ellipse(x: number, y: number, rx: number, ry: number, rot = 0): THREE.Shape {
  const s = new THREE.Shape();
  s.absellipse(x, y, rx, ry, 0, TAU, false, rot);
  return s;
}

/** a thin plate of a picture */
export function plate(shapes: THREE.Shape | THREE.Shape[], depth = 0.02): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 8 });
}

/** A picture stuck on the crown, with a dark rim round it like the item picture's line (if rim is given). */
export function sticker(h: Hat, cr: Crown, th: number, s: number, shapes: THREE.Shape[], color: THREE.ColorRepresentation, rim: THREE.ColorRepresentation | null = '#3a2a22', lift = 0.012, border = 1.13, size = 1) {
  h.add(hug(plate(shapes, 0.016).scale(size, size, 1), cr, th, s, lift + 0.01), color, 'bare');
  if (rim === null) return;
  const back = plate(shapes, 0.012);
  back.scale(border * size, border * size, 1);
  h.add(hug(back, cr, th, s, lift), rim, 'bare');
}

export const fish = () => {
  const s = new THREE.Shape();
  s.moveTo(0.2, 0);
  s.bezierCurveTo(0.17, 0.085, 0.02, 0.105, -0.1, 0.03);
  s.lineTo(-0.2, 0.095);
  s.lineTo(-0.165, 0);
  s.lineTo(-0.2, -0.095);
  s.lineTo(-0.1, -0.03);
  s.bezierCurveTo(0.02, -0.105, 0.17, -0.085, 0.2, 0);
  return [s];
};

export const deer = () => {
  const out = [poly([[0, -0.16], [0.045, -0.1], [0.058, -0.01], [0.13, 0.035], [0.066, 0.058], [0.036, 0.078], [-0.036, 0.078], [-0.066, 0.058], [-0.13, 0.035], [-0.058, -0.01], [-0.045, -0.1]])];
  for (const k of [-1, 1]) {
    const m = (a: [number, number][]) => a.map(([x, y]) => [x * k, y] as [number, number]);
    out.push(...stroke(m([[0.028, 0.07], [0.065, 0.15], [0.115, 0.2], [0.135, 0.28]]), 0.028));
    out.push(...stroke(m([[0.065, 0.15], [0.045, 0.225]]), 0.024));
    out.push(...stroke(m([[0.115, 0.2], [0.18, 0.215]]), 0.024));
    out.push(...stroke(m([[0.095, 0.18], [0.09, 0.26]]), 0.022));
  }
  return out;
};

export const wings = () => {
  const out: THREE.Shape[] = [];
  for (const k of [-1, 1]) {
    for (const [len, ang, w] of [[0.24, 0.62, 0.06], [0.21, 0.36, 0.055], [0.17, 0.1, 0.05]]) {
      const a = k > 0 ? ang : Math.PI - ang;
      out.push(ellipse(k * 0.045 + Math.cos(a) * len * 0.5, -0.02 + Math.sin(ang) * len * 0.5, len / 2, w / 2, a));
    }
  }
  out.push(circle(0, -0.005, 0.05));
  return out;
};

export const anchor = () => {
  const ring = circle(0, 0.13, 0.04);
  const hole = new THREE.Path();
  hole.absarc(0, 0.13, 0.021, 0, TAU, true);
  ring.holes.push(hole);
  const out = [ring, poly([[-0.017, 0.095], [0.017, 0.095], [0.017, -0.13], [-0.017, -0.13]]), poly([[-0.08, 0.075], [0.08, 0.075], [0.08, 0.048], [-0.08, 0.048]])];
  // the arms, curving up to their flukes
  const arm = new THREE.Shape();
  arm.absarc(0, -0.025, 0.125, Math.PI * 1.1, Math.PI * 1.9, false);
  arm.absarc(0, -0.025, 0.098, Math.PI * 1.9, Math.PI * 1.1, true);
  arm.closePath();
  out.push(arm);
  for (const k of [-1, 1]) {
    const a = k > 0 ? Math.PI * 1.9 : Math.PI * 1.1;
    const x = Math.cos(a) * 0.112;
    const y = -0.025 + Math.sin(a) * 0.112;
    out.push(poly([[x - k * 0.035, y - 0.01], [x + k * 0.035, y + 0.02], [x + k * 0.005, y + 0.075]]));
  }
  return out;
};

/** two sprays of little leaves round a badge */
export const laurel = (r: number, n: number, size: number) => {
  const out: THREE.Shape[] = [];
  for (const k of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + k * (0.5 + (i / (n - 1)) * 1.9);
      out.push(ellipse(Math.cos(a) * r, Math.sin(a) * r, size, size * 0.42, a + (k * Math.PI) / 2.4));
    }
  }
  return out;
};

/** a heart (its point at the origin, pointing along angle a + PI) */
export function heart(cx: number, cy: number, size: number, a: number): THREE.Shape {
  const pts: [number, number][] = [];
  const rot = a + Math.PI / 2;
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * TAU;
    const x = (16 * Math.sin(t) ** 3) / 17;
    const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 5) / 17;
    const px = x * size;
    const py = y * size;
    pts.push([cx + px * Math.cos(rot) - py * Math.sin(rot), cy + px * Math.sin(rot) + py * Math.cos(rot)]);
  }
  return poly(pts);
}

export const clover = () => {
  const out: THREE.Shape[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    out.push(heart(Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0.075, a));
  }
  out.push(...stroke([[0, 0], [0.025, -0.08], [0.06, -0.14]], 0.02));
  return out;
};

/** a bow: two loops, two tails and the knot, facing +z */
export function bow(size: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const k of [-1, 1]) {
    const loop = new THREE.TorusGeometry(0.07, 0.03, 8, 18);
    loop.scale(1, 0.72, 0.55);
    loop.rotateZ(k * 0.3);
    loop.translate(k * 0.08, 0.012, 0);
    parts.push(loop);
    const tail = plate(poly([[0, 0], [0.045, 0.005], [0.075, -0.17], [0.045, -0.145], [0.02, -0.18]]), 0.018);
    if (k < 0) tail.scale(-1, 1, 1);
    tail.rotateZ(k * 0.2);
    tail.translate(k * 0.005, -0.01, -0.01);
    parts.push(tail);
  }
  parts.push(blob(0.038, 1, 1, 0.8));
  return join(parts).scale(size, size, size);
}

/** a daisy facing +z: petals and the middle */
export function daisy(size: number, n = 8): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const petals: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const p = blob(0.05, 1, 0.38, 0.22, 8, 6);
    p.translate(0.055, 0, 0);
    p.rotateZ(a);
    petals.push(p);
  }
  return [join(petals).scale(size, size, size), blob(0.032 * size, 1, 1, 0.6)];
}

/** a soft fleece tube along points, bumpy all over */
export function fleece(pts: V3[], r: number, closed = false, taper = true): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts, closed);
  const g = new THREE.TubeGeometry(curve, Math.max(24, pts.length * 10), r, 10, closed);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i);
    const w = uv.getY(i);
    const k = (taper && !closed ? Math.min(1, Math.sin(Math.PI * u) * 3) : 1) * (1 + 0.16 * Math.sin(u * 90 + w * 9) * Math.sin(w * TAU * 3 + u * 40)) - 1;
    p.setXYZ(i, p.getX(i) + n.getX(i) * r * k, p.getY(i) + n.getY(i) * r * k, p.getZ(i) + n.getZ(i) * r * k);
  }
  g.computeVertexNormals();
  return g;
}


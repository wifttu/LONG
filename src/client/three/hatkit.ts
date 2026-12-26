// The tools the hats, packs and other worn things are made with: a head to fit
// a hat on, crowns turned from a profile, brims and peaks, cords, fleece, flat
// pictures wrapped round a crown, and the baking of the parts into one mesh.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HAT_HOLD } from './chibi';
import { inkLine, lined, weldMap, type InkOpts, type Rim } from './ink';
import { lineMat, toon } from './toon';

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

export type Kind = 'ink' | 'trim' | 'bare' | 'glow' | 'plaid';
export type Paint = THREE.ColorRepresentation | ((p: V3) => THREE.ColorRepresentation);

const TRIM: InkOpts = { edge: 0.06 };

/** A hat in the making: its parts in the hat's upright frame (the ball's units). */
export class Hat {
  parts: { geo: THREE.BufferGeometry; paint: Paint; kind: Kind; line: InkOpts }[] = [];
  constructor(readonly E: number) {}
  /** ink: outlined; trim: outlined only where it stands out past what it is on; bare: small things with no outline; glow: unlit; plaid: the tartan cloth. line: how its outline is drawn, where the shape does not say */
  add(geo: THREE.BufferGeometry, paint: Paint, kind: Kind = 'ink', line?: InkOpts) {
    this.parts.push({ geo, paint, kind, line: { ...geo.userData.ink, ...(kind === 'trim' ? TRIM : null), ...line } });
  }
}

const hatMat = toon({ vertexColors: true }, 0.2);
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const ink = lineMat(0x2a2230);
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

const lineShapes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** The outline of a shape that is not baked by finish(); shapes that are used again share it. */
export function outline(geo: THREE.BufferGeometry, how?: InkOpts): THREE.Mesh {
  let l = lineShapes.get(geo);
  if (!l) lineShapes.set(geo, (l = inkLine(geo, how)));
  return new THREE.Mesh(l, ink);
}

/** A shape with its colours. Where a painted one changes to a clearly different colour, its faces are cut along
 * the change: with colours at the corners only, the change would be smeared over the faces in jags. */
function painted(geo: THREE.BufferGeometry, paint: Paint): THREE.BufferGeometry {
  const pos = Array.from(geo.attributes.position.array);
  const nor = Array.from(geo.attributes.normal.array);
  let idx = Array.from(geo.index!.array);
  const hex: number[] = [];
  const c = new THREE.Color();
  const colour = (p: V3) => c.set(typeof paint === 'function' ? paint(p) : paint).getHex();
  const at = (i: number) => V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  for (let i = 0; i < pos.length / 3; i++) hex.push(colour(at(i)));
  if (typeof paint === 'function') {
    const other = (i: number, j: number) => [16, 8, 0].some((k) => Math.abs(((hex[i] >> k) & 255) - ((hex[j] >> k) & 255)) > 40);
    // the place on the way from corner i to corner j where the colour changes: a corner there in each of the two
    const cuts = new Map<string, number>();
    const cut = (i: number, j: number): number => {
      const old = cuts.get(`${i},${j}`);
      if (old !== undefined) return old;
      const [a, b] = [at(i), at(j)];
      let [lo, hi] = [0, 1];
      for (let k = 0; k < 10; k++) {
        const t = (lo + hi) / 2;
        if (colour(V().lerpVectors(a, b, t)) === hex[i]) lo = t;
        else hi = t;
      }
      const p = V().lerpVectors(a, b, lo);
      const n = V(...nor.slice(i * 3, i * 3 + 3)).lerp(V(...nor.slice(j * 3, j * 3 + 3)), lo).normalize();
      const w = pos.length / 3;
      for (const k of [i, j]) {
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        hex.push(hex[k]);
      }
      cuts.set(`${i},${j}`, w);
      cuts.set(`${j},${i}`, w + 1);
      return w;
    };
    const done: number[] = [];
    for (let f = 0; f < idx.length; f += 3) {
      const t = [idx[f], idx[f + 1], idx[f + 2]];
      // the corner that is on its own side of the change
      const odd = [0, 1, 2].find((k) => other(t[k], t[(k + 1) % 3]) && other(t[k], t[(k + 2) % 3]) && !other(t[(k + 1) % 3], t[(k + 2) % 3]));
      if (odd === undefined) {
        done.push(...t);
        continue;
      }
      const [i, j, k] = [t[odd], t[(odd + 1) % 3], t[(odd + 2) % 3]];
      done.push(i, cut(i, j), cut(i, k), cut(j, i), j, k, cut(j, i), k, cut(k, i));
    }
    idx = done;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(hex.flatMap((h) => c.setHex(h).toArray()), 3));
  g.setIndex(idx);
  return g;
}

/** Bake the parts onto the head and merge them: one mesh per material, and one for the outlines. */
export function finish(h: Hat, m: THREE.Matrix4): THREE.Group {
  const groups = new Map<'cloth' | 'glow' | 'plaid', THREE.BufferGeometry[]>();
  const lines: THREE.BufferGeometry[] = [];
  const size = Math.cbrt(Math.abs(m.determinant()));
  for (const part of h.parts) {
    // corners stay shared (the turned and round shapes come that way): far fewer of them to work out each frame
    const g = part.geo.attributes.normal ? part.geo.clone() : part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && !(part.kind === 'plaid' && name === 'uv')) g.deleteAttribute(name);
    const kind = part.kind === 'glow' || part.kind === 'plaid' ? part.kind : 'cloth';
    const list = groups.get(kind) ?? [];
    list.push((part.kind === 'plaid' ? g.clone() : painted(g, part.paint)).applyMatrix4(m));
    groups.set(kind, list);
    g.applyMatrix4(m);
    if (part.kind === 'glow' || part.kind === 'bare') continue;
    const line: InkOpts = { ...part.line, whole: true };
    if (line.most) line.most *= size;
    for (const k of ['like', 'border'] as const) if (line[k]) line[k] = line[k].clone().applyMatrix4(m);
    lines.push(inkLine(g, line));
  }
  const out = new THREE.Group();
  for (const [kind, list] of groups) {
    const geo = mergeGeometries(list);
    if (!geo) continue;
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, kind === 'glow' ? glowMat : kind === 'plaid' ? plaid() : hatMat);
    mesh.castShadow = kind !== 'glow';
    out.add(mesh);
  }
  if (lines.length) {
    const geo = mergeGeometries(lines)!;
    geo.computeBoundingSphere();
    out.add(new THREE.Mesh(geo, ink));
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

/** a profile that bends softly through the given points */
export const curved = (pts: Prof, n = 3): Prof =>
  new THREE.CatmullRomCurve3(pts.map(([r, y]) => V(r, y)), false, 'centripetal').getPoints((pts.length - 1) * n).map((p) => [Math.max(0, p.x), p.y]);

/** A profile finely through the given points, kept outside the ball (+ room) so the head never shows through.
 * It bends evenly from point to point (straight pieces shade in steps), but keeps its corners. */
export function holding(pts: Prof, room: number): Prof {
  const out: Prof = [];
  const P = pts.map(([r, y]) => new THREE.Vector2(r, y));
  const way = P.slice(1).map((p, i) => p.clone().sub(P[i]).normalize());
  // which way it runs through point i, seen from the piece j that ends there
  const through = (i: number, j: number) => (way[i - 1] && way[i] && way[i - 1].dot(way[i]) > 0.9 ? way[i - 1].clone().add(way[i]).normalize() : way[j]);
  for (let i = 0; i < P.length; i++) {
    if (!i) {
      out.push([Math.max(P[0].x, ballR(P[0].y, room)), P[0].y]);
      continue;
    }
    const [a, b] = [P[i - 1], P[i]];
    const l = a.distanceTo(b);
    const [ta, tb] = [through(i - 1, i - 1), through(i, i - 1)];
    const n = Math.max(1, Math.ceil(l / 0.025));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const [t2, t3] = [t * t, t * t * t];
      const p = a.clone().multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(ta, l * (t3 - 2 * t2 + t)).addScaledVector(b, 3 * t2 - 2 * t3).addScaledVector(tb, l * (t3 - t2));
      out.push([Math.max(p.x, ballR(p.y, room)), p.y]);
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
  /** the crown itself. under: how far up it a band covers it (arc length): that part has no line of its own */
  geo(segs = SEG, under = 0): THREE.LatheGeometry {
    const pts = [...this.lip, ...this.pts].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, segs);
    if (under) {
      const { r, y } = this.at(under);
      return lined(g, { like: new THREE.LatheGeometry([new THREE.Vector2(r, y), ...this.pts.filter((_, i) => this.s[i] > under + 1e-4).map((p) => new THREE.Vector2(...p))], segs) });
    }
    // a line along its lower edge, as if its lip were hardly there (a thick roll is round enough to have its own)
    if (this.lip.length > 2) return g;
    const line: InkOpts = { rims: [turnedRim(this.pts.length + 1, segs, 1, 1)] };
    const [r, y] = this.pts[0];
    return lined(g, { like: lined(new THREE.LatheGeometry([new THREE.Vector2(r - 0.004, y + 0.002), ...pts.slice(this.lip.length)], segs), line) });
  }
  /** the crown from height y up: its lower edge is inside a brim, which has the line there (seen from below, there is a lining between the brim and the head) */
  above(y: number, segs = SEG): THREE.LatheGeometry {
    const { r } = this.at(this.sAt(y));
    const pts = [[r - 0.06, y - 0.002], [r, y], ...this.pts.filter((p) => p[1] > y + 1e-4)].map(([a, b]) => new THREE.Vector2(a, b));
    return new THREE.LatheGeometry(pts, segs);
  }
  /** A flat line straight up the crown at turn th, from arc length s0 to s1 (half: half its width). It lies on the crown, and has no line of its own round it. */
  seam(th: number, s0: number, s1: number, half: number): THREE.BufferGeometry {
    const g = new THREE.PlaneGeometry(2 * half, s1 - s0, 2, Math.ceil((s1 - s0) / 0.03));
    const p = g.attributes.position;
    const v = V();
    for (let i = 0; i < p.count; i++) {
      const s = p.getY(i) + (s0 + s1) / 2;
      this.point(th + Math.asin(Math.max(-1, Math.min(1, p.getX(i) / this.at(s).r))), s, 0.004, v);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }
}

/** an edge of a turned shape (LatheGeometry), for its line: the j-th of the n points of its profile; up: which way the shape goes on from there */
export const turnedRim = (n: number, segs: number, j: number, up: 1 | -1): Rim => ({ start: j, step: n, count: segs, up });

/** A crown hugging the head (or the given shape, kept outside it), with a rounded lip at its edge. */
export function crownOf(pts: Prof, room: number, lip = 0.05): Crown {
  const body = holding(pts, room);
  const [r0, y0] = body[0];
  return new Crown(body, [[r0 - lip, y0 + lip * 0.5], [r0 - lip * 0.3, y0 - lip * 0.2]]);
}

/** A band round a crown between arc lengths s0 and s1, standing `out` off it. onBrim: it comes up out of a brim at s0 (its line there lies on it). */
export function band(cr: Crown, s0: number, s1: number, out: number, onBrim = false, segs = SEG): THREE.LatheGeometry {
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
  const g = new THREE.LatheGeometry(pts, segs);
  return lined(g, { rims: [{ ...turnedRim(n + 3, segs, 1, 1), on: onBrim }, turnedRim(n + 3, segs, n + 1, -1)] });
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
  const g = geo.clone();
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
 * its underside is `thick` below that, or where Q(u, v) says (for a rippled
 * sheet, whose underside would fold over itself). wrapU: u goes all the way
 * round. full: each of its fours of corners is cut the way that bulges (its
 * outline is smooth where it turns away). Carries uv (u, v) for cloth patterns.
 */
export function slab(nu: number, nv: number, P: (u: number, v: number) => V3, thick: number, wrapU = false, Q?: (u: number, v: number) => V3, full = false): THREE.BufferGeometry {
  const cols = wrapU ? nu : nu + 1;
  const top: V3[] = [];
  const uvs: [number, number][] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
    top.push(P(i / nu, j / nv));
    uvs.push([i / nu, j / nv]);
  }
  const idx = (i: number, j: number) => j * cols + (wrapU ? ((i % nu) + nu) % nu : i);
  // normals of a face from its neighbours (where a row is all one point, from those in the row next to it)
  const normals = (face: V3[]) => face.map((_, k) => {
    const i = k % cols;
    const j = Math.floor(k / cols);
    const across = (row: number) => V().subVectors(face[idx(wrapU ? i + 1 : Math.min(nu, i + 1), row)], face[idx(wrapU ? i - 1 : Math.max(0, i - 1), row)]);
    let du = across(j);
    if (du.lengthSq() < 1e-12) du = across(j ? j - 1 : 1);
    const dv = V().subVectors(face[idx(i, Math.min(nv, j + 1))], face[idx(i, Math.max(0, j - 1))]);
    return V().crossVectors(du, dv).normalize();
  });
  const nrm = normals(top);
  const bot = Q ? uvs.map(([u, v]) => Q(u, v)) : top.map((p, k) => p.clone().addScaledVector(nrm[k], -thick));
  const down = (Q ? normals(bot) : nrm).map((n) => n.clone().negate());
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const corner = (p: V3, n: V3, at: [number, number]) => {
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    uv.push(...at);
  };
  // two faces between four corners (their places, and their numbers), facing `o`
  const quad = (q: V3[], k: number[], o: V3) => {
    const f = V().crossVectors(V().subVectors(q[1], q[0]), V().subVectors(q[2], q[0]));
    const way = f.dot(o) >= 0;
    index.push(...(way ? [k[0], k[1], k[2], k[0], k[2], k[3]] : [k[0], k[2], k[1], k[0], k[3], k[2]]));
    return f.normalize().multiplyScalar(way ? 1 : -1);
  };
  // the corners of the two faces, then those of its edges (which are shaded by themselves)
  top.forEach((p, k) => corner(p, nrm[k], uvs[k]));
  bot.forEach((p, k) => corner(p, down[k], uvs[k]));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const k4 = [idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)];
    for (const [face, out, from] of [[top, nrm, 0], [bot, down, top.length]] as [V3[], V3[], number][]) {
      const [a, b, c, d] = k4.map((k) => face[k]);
      const over = V().crossVectors(V().subVectors(c, a), V().subVectors(d, b)).dot(V().add(b).add(d).sub(a).sub(c));
      const ks = full && over * (from ? -1 : 1) > 0 ? [k4[1], k4[2], k4[3], k4[0]] : k4;
      quad(ks.map((k) => face[k]), ks.map((k) => k + from), out[k4[0]]);
    }
  }
  const edge = (ks: number[], out: (k: number) => V3) => {
    for (let e = 0; e + 1 < ks.length; e++) {
      const [a, b] = [ks[e], ks[e + 1]];
      const at = pos.length / 3;
      const q = [top[a], top[b], bot[b], bot[a]];
      const n = quad(q, [at, at + 1, at + 2, at + 3], out(a));
      q.forEach((p, k) => corner(p, n, uvs[k % 3 ? b : a]));
    }
  };
  const row = (j: number) => Array.from({ length: nu + 1 }, (_, i) => idx(i, j));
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
  g.setIndex(index);
  g.userData.grid = [nv + 1, cols, wrapU, true];
  return g;
}

/**
 * A brim all round: from radius rIn at height y0 out by w(th), drooping by droop (more towards the edge), plus curl(th) at the edge.
 * corded: a cord is sewn round its edge, which has no line of its own then.
 */
export function brim(rIn: number, y0: number, w: (th: number) => number, droop: number, thick: number, curl: (th: number) => number = () => 0, wave = 0, waves = 0, corded = false): THREE.BufferGeometry {
  // below, it ends close to the forehead (at the back: off the hair), with a line there and a lining over it; its upper side goes on into the head
  const rSkin = Math.min(rIn, ballR(y0, -0.025));
  const at = (u: number, k: number, upper: boolean, thin: number) => {
    const th = u * TAU;
    const v = Math.max(0, k * 7 - 1) / 6;
    const from = v ? rIn : upper && !k ? 0.78 : upper ? rIn : rIn + (rSkin - rIn) * smooth(-0.7, -0.4, Math.cos(th));
    const r = from + v * w(th) + wave * v * Math.sin(th * waves);
    const y = y0 - droop * v ** 1.5 + curl(th) * v * v + (upper ? thick : k ? 0 : thick - 0.01) + (v === 1 ? thin * (upper ? -1 : 1) : 0);
    return V(Math.sin(th) * r, y, Math.cos(th) * r);
  };
  const made = (thin: number) => slab(Math.max(SEG * 2, waves * 10), 7, (u, k) => at(u, k, false, thin), 0, true, (u, k) => at(u, k, true, thin));
  return corded ? lined(made(0), { like: made(thick * 0.49) }) : made(0);
}

/** A point on a peak over the eyes: half-width wd (radians round the head), length len, sloping down and curving down at the sides. u: across it, v: from the head out. */
export function visorAt(rIn: number, y0: number, wd: number, len: number, slope: number, curve: number, u: number, v: number): V3 {
  const th = (u * 2 - 1) * wd;
  const k = Math.sqrt(Math.max(0, 1 - (th / wd) ** 2)) ** 0.7;
  const r = rIn + v * len * k;
  return V(Math.sin(th) * r, y0 - v * len * k * slope - curve * (th / wd) ** 2 * v, Math.cos(th) * r);
}

export function visor(rIn: number, y0: number, wd: number, len: number, slope: number, curve: number, thick = 0.055): THREE.BufferGeometry {
  return slab(24, 6, (u, v) => visorAt(rIn, y0, wd, len, slope, curve, u, v), thick);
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

/** A picture with no thickness, its faces small enough (sides up to `step`) to follow what it is wrapped on. */
export function picture(shapes: THREE.Shape | THREE.Shape[], step = 0.1): THREE.BufferGeometry {
  const flat = new THREE.ShapeGeometry(shapes, 8);
  const pos = Array.from(flat.attributes.position.array);
  let idx = Array.from(flat.index!.array);
  const side = (i: number, j: number) => Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1]);
  // every face is split in four, all of them as often as the biggest needs it
  let long = 0;
  for (let f = 0; f < idx.length; f += 3) for (let k = 0; k < 3; k++) long = Math.max(long, side(idx[f + k], idx[f + ((k + 1) % 3)]));
  for (; long > step; long /= 2) {
    const half = new Map<string, number>();
    const mid = (i: number, j: number) => {
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      let m = half.get(key);
      if (m === undefined) {
        half.set(key, (m = pos.length / 3));
        for (let k = 0; k < 3; k++) pos.push((pos[i * 3 + k] + pos[j * 3 + k]) / 2);
      }
      return m;
    };
    const next: number[] = [];
    for (let f = 0; f < idx.length; f += 3) {
      const [a, b, c] = [idx[f], idx[f + 1], idx[f + 2]];
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    idx = next;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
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

/** Half a bow facing +z: a cushion from the knot out to x = k * len, w0 high (half) at the knot and w1 at its widest, with two soft folds in it.
 * at: a point on its front (t: from the knot out, w: from its lower edge, -1, to the upper one). */
export function bowWing(k: number, len: number, w0: number, w1: number, puff: number): { geo: THREE.BufferGeometry; at: (t: number, w: number) => V3 } {
  const P = (t: number, w: number, side: number) => {
    const half = w0 + (w1 - w0) * Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.5) - w1 * 0.16 * (Math.max(0, t - 0.86) / 0.14);
    const deep = puff * (0.17 + 0.83 * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.72)) ** 0.7);
    const fold = side > 0 ? puff * 0.15 * Math.cos(w * 7) * (1 - t) * (1 - w * w) : 0;
    return V(k * len * (t + 0.05 * t * (1 - w * w)), w * half, side * (deep * Math.sqrt(Math.max(0, 1 - w * w)) + fold) - len * 0.16 * t);
  };
  const NU = 28;
  const NV = 14;
  // round it, from the knot out; its last rows shut its end
  const pos: V3[] = [];
  for (let j = 0; j <= NV + 2; j++) for (let i = 0; i <= NU; i++) {
    const a = (i / NU) * TAU;
    const p = P(Math.min(1, j / NV), Math.sin(a), Math.cos(a) > 0 ? 1 : -0.7);
    if (j > NV) p.lerp(P(1, 0, 0), j === NV + 1 ? 0.4 : 1).setX(k * len * (1 + 0.05 * (j === NV + 1 ? 1 - Math.sin(a) ** 2 : 1)));
    pos.push(p);
  }
  const idx: number[] = [];
  for (let j = 0; j < NV + 2; j++) for (let i = 0; i < NU; i++) {
    const [a, b, c, d] = [j * (NU + 1) + i, j * (NU + 1) + i + 1, (j + 1) * (NU + 1) + i, (j + 1) * (NU + 1) + i + 1];
    idx.push(...(k > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  const g = new THREE.BufferGeometry().setFromPoints(pos);
  g.setIndex(idx);
  return { geo: shadeWhole(g), at: (t, w) => P(t, w, 1) };
}

/** a bow of a ribbon, facing +z: its two loops and the knot */
export function bow(size: number): THREE.BufferGeometry[] {
  return [...[-1, 1].map((k) => bowWing(k, 0.15 * size, 0.028 * size, 0.08 * size, 0.042 * size).geo), blob(0.038 * size, 1, 1.05, 0.75, 14, 10).translate(0, 0, 0.026 * size)];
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

/** Smooth shading over a shape's seams too (a tube's or a ball's first and last corners are the same place twice). */
export function shadeWhole<G extends THREE.BufferGeometry>(g: G): G {
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const { weld, count } = weldMap(g.attributes.position);
  const sum = Array.from({ length: count }, () => V());
  const v = V();
  for (let i = 0; i < n.count; i++) sum[weld[i]].add(v.fromBufferAttribute(n, i));
  for (const k of sum) k.normalize();
  for (let i = 0; i < n.count; i++) n.setXYZ(i, sum[weld[i]].x, sum[weld[i]].y, sum[weld[i]].z);
  return g;
}

/** a soft fleece tube along points, bumpy all over (the bumps meet where it closes): each about three times as long as it is thick */
export function fleece(pts: V3[], r: number, closed = false, taper = true): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts, closed);
  // (fine enough that its line does not jump from one edge to the next)
  const segs = Math.max(24, Math.round(curve.getLength() / (0.36 * r)));
  const g = new THREE.TubeGeometry(curve, segs, r, 16, closed);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  const waves = Math.max(4, Math.round(curve.getLength() / (3.3 * r)));
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i);
    const w = uv.getY(i);
    const k = (taper && !closed ? Math.min(1, Math.sin(Math.PI * u) * 3) : 1) * (1 + 0.07 * Math.sin(TAU * (u * waves + w)) * Math.sin(TAU * (w * 3 + u * Math.round(waves * 0.43)))) - 1;
    p.setXYZ(i, p.getX(i) + n.getX(i) * r * k, p.getY(i) + n.getY(i) * r * k, p.getZ(i) + n.getZ(i) * r * k);
  }
  return shadeWhole(g);
}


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
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ITEMS } from '../../shared/data/items';
import { HAT_HOLD } from './chibi';
import { outlineMat, toon } from './toon';
import type { Rig } from './rig';

type V3 = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const SEG = 48;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- fitting

/** Where a hat sits on a head. */
interface Fit {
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
function frame(f: Fit) {
  const fr = Math.asin(f.front);
  const bk = Math.asin(f.back);
  const tilt = (fr - bk) / 2;
  const E = Math.sin((fr + bk) / 2);
  const m = new THREE.Matrix4().compose(f.c, new THREE.Quaternion(), f.r).multiply(new THREE.Matrix4().makeRotationX(-tilt));
  return { tilt, E, m };
}

const CHIBI_FIT: Fit = { key: 'chibi', c: V(0, HAT_HOLD.y, 0), r: V(...HAT_HOLD.r), front: 0.3, back: -0.1, skirt: 0 };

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

// ---------------------------------------------------------------- building

/** how much bigger than the ball a crown that hugs the head is */
const ROOM = 0.05;

type Kind = 'ink' | 'bare' | 'glow' | 'plaid';
type Paint = THREE.ColorRepresentation | ((p: V3) => THREE.ColorRepresentation);

/** A hat in the making: its parts in the hat's upright frame (the ball's units). */
class Hat {
  parts: { geo: THREE.BufferGeometry; paint: Paint; kind: Kind }[] = [];
  constructor(readonly E: number) {}
  /** ink: outlined; bare: small things with no outline; glow: unlit; plaid: the tartan cloth */
  add(geo: THREE.BufferGeometry, paint: Paint, kind: Kind = 'ink') {
    this.parts.push({ geo, paint, kind });
  }
}

const hatMat = toon({ vertexColors: true }, 0.2);
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const ink = outlineMat(0.008);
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
function finish(h: Hat, m: THREE.Matrix4): THREE.Group {
  const groups = new Map<Kind, THREE.BufferGeometry[]>();
  const c = new THREE.Color();
  const p = new THREE.Vector3();
  for (const part of h.parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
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
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
type Prof = [number, number][];

/** the radius at height y of the ball made `room` bigger */
const ballR = (y: number, room: number) => Math.sqrt(Math.max(0, (1 + room) ** 2 - y * y));
/** the crown's radius at its lower edge (on the ball made `room` bigger) */
const rimR = (room: number, E: number) => Math.sqrt(Math.max(0.05, (1 + room) ** 2 - E * E));

/** A profile finely through the given points, kept outside the ball (+ room) so the head never shows through. */
function holding(pts: Prof, room: number): Prof {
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
function domePts(r0: number, y0: number, top: number, p = 2, n = 16): Prof {
  const out: Prof = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    out.push([r0 * Math.cos(a) ** (2 / p), y0 + (top - y0) * Math.sin(a) ** (2 / p)]);
  }
  return out;
}

/** A crown turned from its profile, with points on it found by arc length. */
class Crown {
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
function crownOf(pts: Prof, room: number, lip = 0.05): Crown {
  const body = holding(pts, room);
  const [r0, y0] = body[0];
  return new Crown(body, [[r0 - lip, y0 + lip * 0.5], [r0 - lip * 0.3, y0 - lip * 0.2]]);
}

/** A band round a crown between arc lengths s0 and s1, standing `out` off it. */
function band(cr: Crown, s0: number, s1: number, out: number, segs = SEG): THREE.LatheGeometry {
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
function mount(geo: THREE.BufferGeometry, cr: Crown, th: number, s: number, lift = 0, spin = 0): THREE.BufferGeometry {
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
function hug(geo: THREE.BufferGeometry, cr: Crown, th: number, s: number, lift = 0): THREE.BufferGeometry {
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
function slab(nu: number, nv: number, P: (u: number, v: number) => V3, thick: number, wrapU = false): THREE.BufferGeometry {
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
function brim(rIn: number, y0: number, w: (th: number) => number, droop: number, thick: number, curl: (th: number) => number = () => 0, wave = 0, waves = 0): THREE.BufferGeometry {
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
function visor(rIn: number, y0: number, wd: number, len: number, slope: number, curve: number, thick = 0.055): THREE.BufferGeometry {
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
function flapAt(th: number, wd: number, y0: number, y1: number, out: number, round: number, u: number, v: number): V3 {
  const y = y0 + (y1 - y0) * v;
  const k = Math.sqrt(Math.max(0.02, 1 - Math.max(0, (v - (1 - round)) / round) ** 2));
  const t = th + (u * 2 - 1) * wd * k;
  const r = ballR(y, out) + 0.02;
  return V(Math.sin(t) * r, y, Math.cos(t) * r);
}

function flap(th: number, wd: number, y0: number, y1: number, out: number, thick: number, round = 0.6): THREE.BufferGeometry {
  return slab(10, 10, (u, v) => flapAt(th, wd, y0, y1, out, round, u, v), thick);
}

/** A tube along points (a cord, a seam, a braid). */
function cord(pts: V3[], r: number, closed = false, segs = 0): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), segs || Math.max(8, pts.length * 4), r, 6, closed);
}

/** A ball, squashed to a shape (rivets, buttons, seeds). */
function blob(r: number, sx = 1, sy = 1, sz = 1, w = 10, h = 8): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
}

// ---------------------------------------------------------------- flat pictures

function poly(p: [number, number][]): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(p[0][0], p[0][1]);
  for (const q of p.slice(1)) s.lineTo(q[0], q[1]);
  s.closePath();
  return s;
}

/** a line of rounded bars through the points */
function stroke(p: [number, number][], w: number): THREE.Shape[] {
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

function circle(x: number, y: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(x, y, r, 0, TAU, false);
  return s;
}

function ellipse(x: number, y: number, rx: number, ry: number, rot = 0): THREE.Shape {
  const s = new THREE.Shape();
  s.absellipse(x, y, rx, ry, 0, TAU, false, rot);
  return s;
}

/** a thin plate of a picture */
function plate(shapes: THREE.Shape | THREE.Shape[], depth = 0.02): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 8 });
}

/** A picture stuck on the crown, with a dark rim round it like the item picture's line (if rim is given). */
function sticker(h: Hat, cr: Crown, th: number, s: number, shapes: THREE.Shape[], color: THREE.ColorRepresentation, rim: THREE.ColorRepresentation | null = '#3a2a22', lift = 0.012, border = 1.13, size = 1) {
  h.add(hug(plate(shapes, 0.016).scale(size, size, 1), cr, th, s, lift + 0.01), color, 'bare');
  if (rim === null) return;
  const back = plate(shapes, 0.012);
  back.scale(border * size, border * size, 1);
  h.add(hug(back, cr, th, s, lift), rim, 'bare');
}

const fish = () => {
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

const deer = () => {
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

const wings = () => {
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

const anchor = () => {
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
const laurel = (r: number, n: number, size: number) => {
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
function heart(cx: number, cy: number, size: number, a: number): THREE.Shape {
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

const clover = () => {
  const out: THREE.Shape[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    out.push(heart(Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0.075, a));
  }
  out.push(...stroke([[0, 0], [0.025, -0.08], [0.06, -0.14]], 0.02));
  return out;
};

/** a bow: two loops, two tails and the knot, facing +z */
function bow(size: number): THREE.BufferGeometry {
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
function daisy(size: number, n = 8): [THREE.BufferGeometry, THREE.BufferGeometry] {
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
function fleece(pts: V3[], r: number, closed = false, taper = true): THREE.BufferGeometry {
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
  const [hat, back] = key.split('|');
  const f = fitFor(rig);
  // the parts-made player presses its hair flat under a hat; a store character its own headwear
  if (rig.chibi) rig.chibi.hatHair(!!hat);
  let g = hat ? made('hat:' + hat + ':' + f.key, () => buildHat(hat, f)) : null;
  if (!rig.chibi) pressHeadwear(rig, g ? f : null);
  if (g) {
    rig.b[3].add(g);
    out.parts.push(g);
    const top = neckOf(rig) + hatTop(hat + ':' + f.key, g);
    if (Number.isFinite(top)) out.top = top;
  }
  if (back) {
    g = made('back:' + back, () => backParts(back));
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

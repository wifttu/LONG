// Capes and tails: what hangs from the back and moves (moving.ts). Heights are
// from the feet of a figure 1 tall that faces +z. A cape stays behind the arms
// and the legs; from the front it is seen beside them.

import * as THREE from 'three';
import { TAU, V, blob, bowWing, ellipse, fleece, type Hat, picture, poly, shadeWhole, slab, stroke, type V3 } from './hatkit';
import { surf } from './shapes';
import { type Colors, Horn, jingle, PI, shade, sheet, star } from './wearkit';

// ---------------------------------------------------------------- capes

const TOP = 0.476;
interface Cut {
  long?: number;
  /** half its width at the shoulders and at the hem */
  wide?: readonly [number, number];
  /** how much of its length is missing at a place across it (0 to 1): the hem's points */
  hem?: (u: number) => number;
  /** corners across it */
  n?: number;
}
/** a repeating wave of n arcs across a cape: 0 at its points (which hang lowest), `deep` in the middle between them */
const arcs = (n: number, deep: number) => (u: number) => deep * Math.sin((((u * n) % 1) + 1) % 1 * PI) ** 0.8;

/** A cape being made. u: across it, from the figure's left (0) to its right; v: up it, from the hem (0) to the shoulders (1). */
class Cape {
  readonly cloth: Hat;
  private long: number;
  private wide: readonly [number, number];
  private hem: (u: number) => number;
  private n: number;
  constructor(readonly h: Hat, { long = 0.366, wide = [0.118, 0.232], hem = () => 0, n = 36 }: Cut = {}) {
    [this.long, this.wide, this.hem, this.n] = [long, wide, hem, n];
    this.cloth = h.moving({ way: 'cape', at: [0, TOP, -0.11], long });
  }
  private half = (s: number) => this.wide[0] + (this.wide[1] - this.wide[0]) * s ** 0.8;
  private at(u: number, v: number): V3 {
    const s = (1 - v) * (1 - this.hem(u)), w = 1 - 2 * u;
    return V(w * this.half(s), TOP - s * this.long - 0.012 * s * w * w, -0.118 + 0.05 * w * w * (1 - 0.35 * s) - 0.026 * Math.min(1, s * 6) - 0.088 * s ** 1.25 + 0.012 * s * Math.cos(w * PI * 2.5));
  }
  /** a place on it, `out` off its outside */
  on(u: number, v: number, out = 0): V3 {
    const p = this.at(u, v);
    if (!out) return p;
    const e = 0.004;
    const du = this.at(Math.min(1, u + e), v).sub(this.at(Math.max(0, u - e), v));
    const dv = this.at(u, Math.min(1, v + e)).sub(this.at(u, v - e));
    return p.addScaledVector(du.cross(dv).normalize(), out);
  }
  /** where a place on it is: [u, v] */
  where(p: V3): [number, number] {
    let s = Math.max(0, (TOP - p.y) / this.long);
    for (let i = 0; i < 5; i++) s = Math.max(0, (TOP - p.y) / (this.long + 0.012 * Math.min(1, p.x / this.half(s)) ** 2));
    const u = Math.min(1, Math.max(0, 0.5 - p.x / this.half(s) / 2));
    return [u, 1 - s / (1 - this.hem(u))];
  }
  /** the cloth itself and its lining */
  sew(outside: string | ((u: number, v: number) => string), lining: string, kind: 'ink' | 'bare' = 'ink') {
    const paint = typeof outside === 'string' ? outside : (p: V3) => outside(...this.where(p));
    const NV = 18;
    this.cloth.add(slab(this.n, NV, (u, v) => this.on(u, v), 0.008), paint, kind);
    this.cloth.add(surf(this.n, NV, (u, v) => this.on(1 - u, v, -0.0092), false), lining, 'bare');
    return this;
  }
  /** a band of cloth along the hem, `high` up it */
  border(high: number, color: string, thick = 0.003) {
    this.cloth.add(slab(this.n, 3, (u, v) => this.on(u, v * high, thick), 0.008 + thick * 2), color, 'bare');
    return this;
  }
  /** a flat picture (seen from behind: x to the right, y up) laid on it at u, v */
  lay(geo: THREE.BufferGeometry, u: number, v: number, turn = 0, out = 0.0016): THREE.BufferGeometry {
    const g = geo.clone();
    if (turn) g.rotateZ(turn);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = v + p.getY(i) / this.long;
      const q = this.on(u + p.getX(i) / (2 * this.half((1 - y) * (1 - this.hem(u)))), y, out + p.getZ(i));
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    return g;
  }
  /** a soft roll of cloth round the back of the neck, from one shoulder to the other, with a clasp at each end */
  cowl(color: string, clasp: string | null, r = 0.023) {
    const arc = (th: number, y = 0) => V(Math.sin(th) * 0.116, 0.464 + y + 0.004 * Math.cos(th), -Math.cos(th) * 0.106 - 0.004);
    const roll = new Horn(Array.from({ length: 13 }, (_, i) => arc((i / 6 - 1) * 2.15)), [0.008, r * 0.8, r, r, r, r * 0.8, 0.008], V(0, 1, 0));
    this.h.add(roll.geo(16, 48), color);
    if (clasp) for (const k of [-1, 1]) this.h.add(blob(0.0165, 1, 1, 0.55, 18, 12).rotateY(k * 0.6).translate(...arc(k * 2.1, -0.001).add(V(k * 0.008, 0, 0.012)).toArray()), clasp, 'ink', { most: 0.006 });
    return this;
  }
}

const mixed = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), Math.min(1, Math.max(0, k))).getHexString()}`;
/** a leaf hanging down: its root at the top, its tip at the bottom, about its root */
const hanging = (long: number, half: number, full: number, tip = 1.4): THREE.Shape => {
  const pts: [number, number][] = [];
  const N = 14;
  const w = (t: number) => half * (t < full ? Math.sin((t / full) * PI * 0.5) ** 0.7 : 1 - ((t - full) / (1 - full)) ** tip);
  for (let i = 0; i <= N; i++) pts.push([-w(i / N), -(i / N) * long]);
  for (let i = N - 1; i > 0; i--) pts.push([w(i / N), -(i / N) * long]);
  return poly(pts);
};
interface Rows {
  /** how many rows, and how many leaves in one */
  n: number;
  each: number;
  /** where the leaves of the lowest row part, and those of the highest */
  from: number;
  to: number;
  /** how far a tip hangs below that, and how far up a row goes above it */
  tip: number;
  up: number;
  /** a tip's shape: how far down it hangs across a leaf (-1 to 1), 0 to 1 */
  shape: (x: number) => number;
  color: (row: number, leaf: number) => string;
  /** a line down the middle of each */
  rib?: string;
}
/** Leaves, feathers or scales over a cape: in rows, each row over the one below it. A row is one piece, so that nothing under it shows through. */
function rows(cape: Cape, { n, each, from, to, tip, up, shape, color, rib }: Rows) {
  for (let k = 0; k < n; k++) {
    // (a row's upper end is sunk in the cloth, that no line of it shows; that of the highest one is under the collar)
    const lift = (v: number) => (k === n - 1 ? 0.0012 + 0.0085 * (1 - v) : -0.006 + 0.0157 * (1 - v));
    const v0 = from + ((to - from) * k) / (n - 1), top = Math.min(0.985, v0 + up), shift = k % 2 ? 0.5 : 0;
    const across = (u: number) => u * each + shift;
    const low = (u: number) => v0 - tip * shape((((across(u) % 1) + 1) % 1) * 2 - 1);
    cape.cloth.add(slab(each * 10, 6, (u, v) => cape.on(u, low(u) + (top - low(u)) * v, lift(v) + 0.0042), 0.0042), (p) => color(k, Math.floor(across(cape.where(p)[0]))), 'ink', { most: 0.0055 });
    if (rib) for (let i = 0; i < each + (k % 2 ? 1 : 0); i++) {
      const u0 = (i + 0.5 - shift) / each;
      if (u0 < 0.03 || u0 > 0.97) continue;
      const end = low(u0);
      cape.cloth.add(surf(2, 10, (u, v) => {
        const at = 0.16 + v * 0.74;
        return cape.on(u0 + (u - 0.5) * (0.011 + 0.006 * v), end + (top - end) * at, lift(at) + 0.0048);
      }, false), rib, 'bare');
    }
  }
}
const LEAF = (x: number) => (1 - Math.abs(x)) ** 0.62 * (1 - 0.25 * Math.abs(x));
const ROUND = (x: number) => Math.sqrt(Math.max(0, 1 - x * x)) ** 0.85;

const snowflake = (r: number) => Array.from({ length: 6 }, (_, i) => {
  const a = (i * PI) / 3 + PI / 6, at = (d: number, b = 0): [number, number] => [Math.cos(a) * d + Math.cos(a + 0.9) * b, Math.sin(a) * d + Math.sin(a + 0.9) * b];
  const other = (d: number, b: number): [number, number] => [Math.cos(a) * d + Math.cos(a - 0.9) * b, Math.sin(a) * d + Math.sin(a - 0.9) * b];
  return [...stroke([at(0), at(r)], r * 0.17), ...stroke([at(r * 0.55), at(r * 0.55, r * 0.36)], r * 0.14), ...stroke([at(r * 0.55), other(r * 0.55, r * 0.36)], r * 0.14)];
}).flat();

/** a roll of white fur round the neck, open in front */
function furCollar(h: Hat, color: string, r: number, dark?: string) {
  const arc = (th: number, a = 0, out = 0) => {
    const o = V(Math.sin(th), 0, -Math.cos(th));
    return V(Math.sin(th) * 0.122, 0.462 + 0.006 * Math.cos(th), -Math.cos(th) * 0.112 - 0.004).addScaledVector(o, Math.cos(a) * out).add(V(0, Math.sin(a) * out, 0));
  };
  h.add(fleece(Array.from({ length: 21 }, (_, i) => arc((i / 10 - 1) * 2.45)), r), color);
  if (dark) for (let i = 0; i < 13; i++) {
    const th = (i / 6 - 1) * 2.2, p = arc(th, i % 2 ? 0.45 : -0.35, r * 1.02);
    h.add(blob(0.0052, 0.9, 1.7, 0.6, 10, 8).rotateY(PI - th).translate(p.x, p.y, p.z), dark, 'bare');
  }
}

const CAPES: Record<string, (h: Hat, c: Colors) => void> = {
  herocape(h, c) {
    // a plain bright cape with a star on it
    const k = new Cape(h).sew(c[0], c[1]).border(0.055, c[2]).cowl(shade(c[0], 0.94), c[2]);
    k.cloth.add(k.lay(picture(star(0.062, 0.028), 0.025, 3), 0.5, 0.6), c[2], 'bare');
  },
  royalcape(h, c) {
    // a king's: velvet, with a deep border of white fur with black tails in it
    const k = new Cape(h, { wide: [0.122, 0.25], long: 0.385 }).sew(c[0], shade(c[0], 0.72)).border(0.19, '#fbf7ee', 0.0065);
    for (const [v, n] of [[0.135, 9], [0.06, 8]] as const) for (let i = 0; i < n; i++) {
      const u = n === 9 ? 0.05 + (i / 8) * 0.9 : 0.05 + ((i + 0.5) / 8) * 0.9;
      k.cloth.add(k.lay(picture(hanging(0.019, 0.0036, 0.75), 0.025, 3), u, v + 0.02, 0, 0.0085), '#2c2833', 'bare');
    }
    k.cloth.add(slab(36, 2, (u, v) => k.on(u, 0.193 + v * 0.022, 0.004), 0.016), c[1], 'bare');
    for (const [u, v] of [[0.3, 0.42], [0.7, 0.42], [0.5, 0.42], [0.4, 0.62], [0.6, 0.62], [0.5, 0.8]]) k.cloth.add(k.lay(picture([...lily(0.021)], 0.025, 3), u, v), c[1], 'bare');
    furCollar(h, '#fbf7ee', 0.034, '#2c2833');
  },
  starcape(h, c) {
    // the night sky: a moon and stars that shine
    const k = new Cape(h, { wide: [0.118, 0.24], long: 0.375 }).sew((_, v) => mixed(c[1], c[0], 0.1 + v * 1.1), shade(c[1], 0.8)).border(0.035, c[2], 0.002).cowl(c[0], c[2]);
    k.cloth.add(k.lay(picture(moon(0.045), 0.025, 3), 0.36, 0.66, 0.35), c[2], 'glow');
    for (const [u, v, r, t] of [[0.66, 0.74, 0.017, 0.2], [0.54, 0.5, 0.021, -0.2], [0.76, 0.52, 0.012, 0.5], [0.24, 0.4, 0.015, 0.1], [0.42, 0.3, 0.012, -0.4], [0.64, 0.3, 0.018, 0.3], [0.85, 0.27, 0.014, 0], [0.13, 0.2, 0.017, -0.2], [0.32, 0.13, 0.013, 0.4], [0.53, 0.14, 0.015, 0.2], [0.74, 0.12, 0.012, -0.3], [0.16, 0.6, 0.011, 0.6], [0.56, 0.86, 0.011, 0.2], [0.92, 0.12, 0.01, 0.1]])
      k.cloth.add(k.lay(picture(star(r, r * 0.42, 4 + (r > 0.0145 ? 1 : 0)), 0.025, 3), u, v, t), r > 0.0125 ? c[2] : '#ffffff', 'glow');
  },
  vampirecape(h, c) {
    // black over red, its hem in points like a bat's wing, a high collar
    new Cape(h, { hem: arcs(5, 0.16), n: 50, wide: [0.118, 0.25], long: 0.385 }).sew(c[0], c[1]);
    const P = (u: number, v: number, k = 0) => {
      const w = u * 2 - 1, th = w * (PI - 1.28 - 0.1 * v), tip = Math.abs(w) ** 5;
      const r = 0.116 + 0.12 * v ** 1.1 + 0.02 * v * tip - k;
      return V(-Math.sin(th) * r, 0.446 + v * (0.112 + 0.024 * tip), -Math.cos(th) * r * 0.94 - 0.004);
    };
    const cloth = () => slab(40, 5, (u, v) => P(u, v), 0, false, (u, v) => P(u, v, 0.0085));
    h.add(cloth(), shade(c[0], 1.03), 'ink', { like: cloth() });
    h.add(surf(40, 5, (u, v) => P(1 - u, v * 0.985, 0.0095), false), c[1], 'bare');
    for (const k of [-1, 1]) h.add(blob(0.0155, 1, 1, 0.6, 18, 12).rotateY(k * 0.5).translate(k * 0.112, 0.452, 0.038), c[2], 'ink', { most: 0.006 });
  },
  leafcape(h, c) {
    // sewn of leaves, row over row
    const k = new Cape(h, { hem: () => 0.1 }).sew(shade(c[1], 0.8), shade(c[1], 0.7), 'bare');
    rows(k, { n: 4, each: 5, from: 0.05, to: 0.74, tip: 0.2, up: 0.3, shape: LEAF, color: (r, i) => [c[0], c[1], shade(c[0], 1.2)][(r * 2 + i) % 3], rib: shade(c[1], 0.76) });
    k.cowl(shade(c[1], 0.86), null, 0.02);
    // two leaves and berries on each shoulder
    for (const s of [-1, 1]) {
      for (const [a, x] of [[0.5, 0.012], [-0.35, -0.012]]) h.add(sheet(hanging(0.052, 0.018, 0.42, 1.7), 4, 6).rotateX(-0.5).rotateZ(s * a).rotateY(s * 0.55).translate(s * (0.108 + x), 0.482, 0.05), c[0], 'ink', { most: 0.005 });
      h.add(blob(0.0125, 1, 1, 1, 14, 10).translate(s * 0.106, 0.472, 0.066), c[2], 'ink', { most: 0.005 });
    }
  },
  feathercape(h, c) {
    // long soft feathers, paler towards the shoulders
    const k = new Cape(h, { hem: () => 0.1 }).sew(c[1], shade(c[1], 0.8), 'bare'), many = c.length > 3;
    rows(k, { n: 4, each: 7, from: 0.08, to: 0.76, tip: 0.15, up: 0.3, shape: ROUND, color: (r, i) => (many ? c[(r + 1) % 5] : mixed(c[1], c[0], r / 3 + (i % 2) * 0.1)), rib: many ? '#fffdf6' : c[2] });
    furCollar(h, c[0], 0.031);
  },
  flamecape(h, c) {
    // its hem burns: tongues of flame, hotter towards their tips
    const tongues = (u: number) => {
      const t = u * 7, i = Math.floor(t), f = t - i;
      return (i % 2 ? 0.1 : 0) + 0.23 * Math.abs(2 * f - 1) ** 0.75 * (0.8 + 0.2 * Math.cos(i * 2.3));
    };
    const at = (u: number, up: number, deep: number) => up + deep * (1 - Math.abs(2 * ((u * 7) % 1) - 1)) ** 1.5;
    const k = new Cape(h, { hem: tongues, n: 84, wide: [0.118, 0.25], long: 0.4 });
    k.sew((u, v) => (v < at(u, 0.1, 0.14) ? c[2] : v < at(u, 0.27, 0.18) ? c[1] : c[0]), shade(c[0], 0.72)).cowl(shade(c[0], 0.92), c[2]);
  },
  snowcape(h, c) {
    // for a snow queen: snowflakes, white fur round the neck and along the hem
    const k = new Cape(h).sew((_, v) => mixed(shade(c[0], 1.35), c[0], v * 1.4), c[1]);
    for (const [u, v, r, t] of [[0.5, 0.66, 0.05, 0], [0.24, 0.42, 0.03, 0.2], [0.75, 0.44, 0.034, -0.1], [0.5, 0.31, 0.027, 0.1], [0.1, 0.2, 0.021, 0], [0.33, 0.18, 0.019, 0.3], [0.69, 0.2, 0.022, 0.2], [0.9, 0.23, 0.018, 0]]) k.cloth.add(k.lay(picture(snowflake(r), 0.025, 3), u, v, t), '#ffffff', 'bare');
    k.cloth.add(fleece(Array.from({ length: 25 }, (_, i) => k.on(i / 24, 0.012, -0.004)), 0.0155), '#ffffff');
    furCollar(h, '#ffffff', 0.033);
  },
  patchcape(h, c) {
    // a wrapping cloth sewn together of scraps, as grandmothers made them
    const k = new Cape(h).sew('#fbf6ea', '#efe6d2').cowl(c[0], c[3]);
    const lines: [number, number, number[]][] = [[0.02, 0.19, [0, 0.22, 0.38, 0.7, 1]], [0.21, 0.4, [0, 0.3, 0.56, 0.74, 1]], [0.42, 0.56, [0, 0.16, 0.46, 0.8, 1]], [0.58, 0.76, [0, 0.34, 0.5, 0.72, 1]], [0.78, 0.94, [0, 0.24, 0.6, 1]]];
    lines.forEach(([v0, v1, cuts], r) => cuts.slice(1).forEach((u1, i) => {
      const u0 = cuts[i];
      const patch = surf(Math.max(3, Math.round((u1 - u0) * 26)), 5, (u, v) => k.on(u0 + 0.012 + u * (u1 - u0 - 0.024), v0 + v * (v1 - v0), 0.0014), false);
      k.cloth.add(patch, c[(r * 3 + i * 2 + (r > 2 ? 1 : 0)) % c.length], 'bare');
    }));
  },
  rainbowcape(h, c) {
    const k = new Cape(h, { wide: [0.118, 0.245] }).sew((u) => c[Math.min(c.length - 1, Math.floor(u * c.length))], '#fffaf0').cowl('#fffdf6', null, 0.026);
    // a little cloud on each shoulder
    for (const s of [-1, 1]) for (const [x, y, z, r] of [[0.1, 0.47, 0.055, 0.021], [0.122, 0.464, 0.034, 0.018], [0.086, 0.459, 0.072, 0.016]]) h.add(blob(r, 1, 0.9, 1, 16, 12).translate(s * x, y, z), '#ffffff', 'ink', { round: 'ball', most: 0.006 });
    k.border(0.03, '#fffdf6', 0.002);
  },
  scalecape(h, c) {
    // a mermaid's: scales that change their colour down to the sea
    const k = new Cape(h, { hem: () => 0.08 }).sew(shade(c[1], 0.8), shade(c[1], 0.66), 'bare');
    rows(k, { n: 7, each: 6, from: 0.03, to: 0.84, tip: 0.1, up: 0.18, shape: ROUND, color: (r, i) => shade(mixed(c[1], c[0], r / 5), (i + r) % 3 ? 1 : 1.22) });
    k.cowl(shade(c[0], 0.95), null, 0.02);
    for (const s of [-1, 1]) for (const [x, y, z, r] of [[0.104, 0.468, 0.062, 0.0165], [0.12, 0.458, 0.043, 0.011], [0.09, 0.455, 0.078, 0.0105]]) h.add(blob(r, 1, 1, 1, 14, 10).translate(s * x, y, z), '#fff6ee', 'ink', { most: 0.005 });
  },
};

/** a lily as on old flags */
const lily = (r: number): THREE.Shape[] => [
  ellipse(0, r * 0.25, r * 0.3, r * 0.78),
  ellipse(-r * 0.5, r * 0.2, r * 0.2, r * 0.52, 0.55), ellipse(r * 0.5, r * 0.2, r * 0.2, r * 0.52, -0.55),
  poly([[-r * 0.55, -r * 0.34], [r * 0.55, -r * 0.34], [r * 0.55, -r * 0.54], [-r * 0.55, -r * 0.54]]),
  poly([[-r * 0.16, -r * 0.5], [r * 0.16, -r * 0.5], [0, -r]]),
];
/** a crescent */
const moon = (r: number): THREE.Shape => {
  const s = new THREE.Shape();
  s.absarc(0, 0, r, PI * 0.32, PI * 1.68, false);
  s.absarc(r * 0.42, 0, r * 0.86, PI * 1.5, PI * 0.5, true);
  return s;
};

// ---------------------------------------------------------------- tails

/** a tail: the way it goes, how thick it is along that; it sways about its root */
const tail = (h: Hat, pts: [number, number, number][], thick: number[], long = 0.42, much = 1) => {
  const t = h.moving({ way: 'tail', at: pts[0], long, much });
  const horn = new Horn(pts.map((p) => V(...p)), thick, V(0, 0, 1));
  /** how far along it a place is (0 to 1) */
  const line = Array.from({ length: 81 }, (_, i) => horn.at(i / 80).c);
  const along = (p: V3) => {
    let best = 0, d = Infinity;
    line.forEach((q, i) => {
      const e = q.distanceToSquared(p);
      if (e < d) [best, d] = [i, e];
    });
    return best / 80;
  };
  return { t, horn, along };
};
/** a bow with a bell, on a tail at t */
function tailBow(t: Hat, horn: Horn, at: number, size: number, color: string) {
  const { c, r, T, N, B } = horn.at(at);
  const m = new THREE.Matrix4().makeBasis(N, T, B.clone().negate()).setPosition(c.clone().addScaledVector(B, -r));
  for (const k of [-1, 1]) t.add(bowWing(k, 0.05 * size, 0.01 * size, 0.026 * size, 0.014 * size).geo.applyMatrix4(m), color);
  jingle(t, 0.0165 * size, (g) => g.translate(0, -0.014 * size, 0.012 * size).applyMatrix4(m), { most: 0.005 });
}

const BUSHY: [number, number, number][] = [[0, 0.262, -0.085], [0.055, 0.2, -0.185], [0.165, 0.2, -0.235], [0.262, 0.31, -0.22], [0.268, 0.455, -0.19], [0.205, 0.575, -0.17]];
const TAILS: Record<string, (h: Hat, c: Colors) => void> = {
  foxtail(h, c) {
    const { t, horn, along } = tail(h, BUSHY, [0.026, 0.046, 0.075, 0.09, 0.07, 0.004]);
    // (the edge of its white tip is jagged like fur)
    t.add(horn.geo(30, 44), (p) => {
      const a = Math.atan2(p.z - horn.at(along(p)).c.z, p.x - horn.at(along(p)).c.x);
      return along(p) > 0.7 + 0.045 * Math.abs(((a / TAU) * 14 + 14) % 2 - 1) ? c[1] : c[0];
    });
  },
  ninetails(h, c) {
    // nine of them, spread like a fan: only a fox a thousand years old has these
    const t = h.moving({ way: 'tail', at: [0, 0.25, -0.1], long: 0.5, much: 0.75 });
    for (const [row, list] of [[0, [-1.4, -1.03, -0.66, 0, 0.66, 1.03, 1.4]], [1, [-0.33, 0.33]]] as const) for (const a of list) {
      const s = Math.sin(a), up = Math.cos(a), far = row ? 0.92 : a ? 1.12 : 1;
      const z = row ? -0.03 : 0;
      const at = (d: number, back: number, bend = 0): V3 => V((s * d + Math.sign(a || 1) * bend * (a ? 1 : 0)) * far, 0.25 + (up * d * 0.98 + 0.03 * d) * far, -0.1 - back + z);
      const horn = new Horn([at(0, 0), at(0.1, 0.075), at(0.24, 0.12, 0.012), at(0.38, 0.125, 0.02), at(0.5, 0.1, 0)], [0.014, 0.034, 0.05, 0.046, 0.003], V(0, 0, 1));
      const line = Array.from({ length: 41 }, (_, i) => horn.at(i / 40).c);
      t.add(horn.geo(20, 26), (p) => {
        let best = 0, d = Infinity;
        line.forEach((q, i) => { const e = q.distanceToSquared(p); if (e < d) [best, d] = [i, e]; });
        const turn = Math.atan2(p.z - line[best].z, (p.x - line[best].x) * up - (p.y - line[best].y) * s);
        return best / 40 > 0.66 + 0.05 * Math.abs(((turn / TAU) * 12 + 12) % 2 - 1) ? c[1] : c[0];
      });
    }
  },
  cattail(h, c) {
    const { t, horn, along } = tail(h, [[0, 0.262, -0.085], [0.045, 0.195, -0.18], [0.155, 0.185, -0.23], [0.25, 0.27, -0.22], [0.245, 0.39, -0.205], [0.275, 0.49, -0.19], [0.335, 0.54, -0.18]], [0.02, 0.0235, 0.024, 0.024, 0.0235, 0.022, 0.006]);
    t.add(horn.geo(18, 48), c[1] === c[0] ? c[0] : (p) => (along(p) > 0.83 || Math.abs(((along(p) * 7.2) % 1) - 0.5) < 0.17 ? c[1] : c[0]));
    tailBow(t, horn, 0.66, 1.15, c[2]);
  },
  squirreltail(h, c) {
    // big and curled over at the top; a stripe up its outside
    // (thin where it turns up and where it curls over: a thick thing that bends that much folds through itself)
    const { t, horn, along } = tail(h, [[0, 0.25, -0.085], [0.028, 0.165, -0.19], [0.09, 0.2, -0.285], [0.145, 0.35, -0.295], [0.165, 0.5, -0.282], [0.21, 0.625, -0.27], [0.302, 0.675, -0.264], [0.392, 0.63, -0.26], [0.424, 0.555, -0.258], [0.428, 0.5, -0.258]], [0.026, 0.034, 0.06, 0.094, 0.097, 0.086, 0.077, 0.069, 0.052, 0.004], 0.45, 0.8);
    t.add(horn.geo(30, 63), (p) => {
      const { c: m, N } = horn.at(along(p));
      return p.clone().sub(m).normalize().dot(N) > 0.62 - 0.04 * Math.cos(along(p) * 60) ? c[1] : c[0];
    });
  },
  raccoontail(h, c) {
    const { t, horn, along } = tail(h, BUSHY, [0.026, 0.045, 0.07, 0.08, 0.064, 0.005]);
    t.add(horn.geo(26, 60), (p) => ((along(p) * 6.4 + 0.25) % 1 > 0.55 || along(p) > 0.9 ? c[1] : c[0]));
  },
  dragontail(h, c) {
    // thick at its root, plates along it, its end like a spade
    const pts: [number, number, number][] = [[0, 0.265, -0.075], [0.015, 0.185, -0.175], [0.07, 0.105, -0.25], [0.18, 0.08, -0.27], [0.28, 0.14, -0.24], [0.335, 0.25, -0.2]];
    const { t, horn } = tail(h, pts, [0.075, 0.066, 0.052, 0.036, 0.024, 0.013], 0.46, 0.7);
    // (its belly: underneath)
    const under = (at: number) => { const { N, B } = horn.at(at), d = V(0, -1, -0.12); return Math.atan2(d.dot(B), d.dot(N)); };
    const skin = (from: number, to: number, nu: number) => surf(nu, 40, (u, v) => horn.point(under(v) + (from + u * (to - from)) * TAU, v), false);
    t.add(horn.geo(26, 40), c[0]);
    t.add(surf(8, 40, (u, v) => horn.point(under(v) + (u - 0.5) * 1.7, v, 0.0012), false), c[1], 'bare');
    void skin;
    for (const at of [0.08, 0.22, 0.36, 0.5, 0.63, 0.75]) {
      const a = under(at) + PI, k = 1 - at * 0.72;
      t.add(horn.mount(plateThorn(0.05 * k, 0.05 * k), a, at, -0.004), c[2], 'ink', { most: 0.006 });
    }
    const { c: end, T } = horn.at(1);
    const spade = poly([[0, 0.085], [0.03, 0.05], [0.05, 0.004], [0.022, 0.012], [0.01, -0.018], [-0.01, -0.018], [-0.022, 0.012], [-0.05, 0.004], [-0.03, 0.05]]);
    t.add(new THREE.ExtrudeGeometry([spade], { depth: 0.01, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -0.005).rotateY(0.35).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), T)).translate(end.x, end.y, end.z), c[2]);
  },
  imptail(h, c) {
    // thin, its end a heart with a point
    const { t, horn } = tail(h, [[0, 0.262, -0.085], [0.035, 0.19, -0.18], [0.135, 0.165, -0.235], [0.225, 0.24, -0.225], [0.205, 0.36, -0.2], [0.265, 0.45, -0.185]], [0.0155, 0.0135, 0.0125, 0.0115, 0.0105, 0.0095], 0.42, 1.15);
    t.add(horn.geo(12, 44), c[0], 'ink', { round: 0.012 });
    const { c: end, T } = horn.at(1);
    const s = new THREE.Shape();
    s.moveTo(0, 0.098);
    s.bezierCurveTo(0.014, 0.06, 0.06, 0.042, 0.05, 0.008);
    s.bezierCurveTo(0.044, -0.014, 0.014, -0.014, 0, 0.004);
    s.bezierCurveTo(-0.014, -0.014, -0.044, -0.014, -0.05, 0.008);
    s.bezierCurveTo(-0.06, 0.042, -0.014, 0.06, 0, 0.098);
    t.add(new THREE.ExtrudeGeometry([s], { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, -0.006).rotateY(0.3).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), T)).translate(end.x, end.y, end.z), c[1]);
  },
  bunnytail(h, c) {
    // a ball of cotton that wiggles: one skin over tufts all round it, so that only its outline has a line
    const t = h.moving({ way: 'swing', at: [0, 0.262, -0.1], axis: [0, 1, 0], far: 0.16, often: 1.4, kick: 1.6 });
    const N = 14, r = 0.034, far = 0.036;
    const tufts = Array.from({ length: N }, (_, i) => {
      const y = 1 - ((i + 0.5) / N) * 2, w = Math.sqrt(1 - y * y);
      return V(w * Math.sin(i * 2.39996), y, w * Math.cos(i * 2.39996));
    });
    const g = new THREE.SphereGeometry(1, 40, 28), p = g.attributes.position, d = V();
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      let out = 0.055;
      for (const q of tufts) {
        const k = d.dot(q) * far, in2 = r * r - far * far + k * k;
        if (k > 0 && in2 > 0) out = Math.max(out, k + Math.sqrt(in2));
      }
      p.setXYZ(i, d.x * out, d.y * out, d.z * out);
    }
    t.add(shadeWhole(g).translate(0, 0.262, -0.184), c[0], 'ink', { edge: 0.038 });
  },
  peacock(h, c) {
    // a peacock's: a great fan with an eye on every feather
    const t = h.moving({ way: 'fan', at: [0, 0.24, -0.12], long: 0.52 });
    const feather = (a: number, long: number, back: number, k: number, color: string) => {
      const put = (g: THREE.BufferGeometry) => g.rotateZ(-a).rotateX(-0.2).translate(0, 0.24, -0.118 - back);
      t.add(put(plume(long, 0.074 * k)), color, 'ink', { most: 0.006 });
      // (it is seen from both sides)
      for (const s of [1, -1]) {
        const eye = (rx: number, ry: number, y: number, up: number, ink: string) => t.add(put(new THREE.ShapeGeometry([ellipse(0, 0, rx * k, ry * k)], 10).rotateY(s > 0 ? 0 : PI).translate(0, long + (y - 0.052) * k, s * (0.0052 + up))), ink, 'bare');
        eye(0.044, 0.05, 0.004, 0, c[1]);
        eye(0.031, 0.036, 0, 0.0007, c[2]);
        eye(0.017, 0.02, -0.005, 0.0014, shade(c[2], 0.5));
      }
    };
    // (long ones, and shorter ones in front of them and behind them)
    for (let i = 0; i < 9; i++) feather(((i - 4) / 4) * 1.4, 0.5, 0.04, 1.12, i % 2 ? c[0] : shade(c[0], 0.86));
    for (let i = 0; i < 6; i++) for (const back of [0.02, 0.06]) feather(((i - 2.5) / 2.5) * 1.16, 0.32, back, 0.86, i % 2 ? shade(c[0], 0.86) : c[0]);
  },
};
/** a feather as a thin plate: its root at the origin, wider and wider up to its round end */
const plume = (long: number, half: number) => {
  const pts: [number, number][] = [];
  const N = 26, full = 1 - half / long;
  const w = (t: number) => (t < full ? 0.006 + (half - 0.006) * (t / full) ** 1.15 : half * Math.sqrt(Math.max(0, 1 - ((t - full) / (1 - full)) ** 2)));
  // (more corners towards its end, where it is round)
  const at = (i: number) => 1 - (1 - i / N) ** 1.8;
  for (let i = 0; i <= N; i++) pts.push([w(at(i)), at(i) * long]);
  for (let i = N - 1; i >= 0; i--) pts.push([-w(at(i)), at(i) * long]);
  return new THREE.ExtrudeGeometry([poly(pts)], { depth: 0.006, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1, curveSegments: 4 }).translate(0, 0, -0.003);
};
/** a plate standing up from a back (y along the back, z up): long, high */
const plateThorn = (long: number, high: number) => surf(12, 5, (u, v) => {
  const r = (1 - v ** 1.6) ** 0.8, a = u * TAU;
  return V(-Math.sin(a) * 0.3 * long * r * 0.5, Math.cos(a) * long * r * 0.5 + 0.25 * long * v * v, high * v);
});

export const CAPE_MAKERS: Record<string, (h: Hat, c: Colors) => void> = { ...CAPES, ...TAILS };

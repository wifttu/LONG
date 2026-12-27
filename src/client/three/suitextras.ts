// What stands out from the painted costumes (suitmodel.ts) and is not in their
// files: a dinosaur's tail and plates, a shark's fin, a bee's wings, a hero's
// cape, a vampire's collar, the bells of a jester. Made in code, where they are
// on the body (unit height, facing +z), in the colours the costume is seen in.

import * as THREE from 'three';
import { lined, type InkOpts } from './ink';
import { slab, surf } from './shapes';
import type { SuitPart } from './suitmodel';

/** One such thing: its shape, its colour, the bone that carries it (as in chibi.ts), and its ink line. */
export interface Extra {
  geo: THREE.BufferGeometry;
  color: THREE.Color;
  bone: number | 'torso' | 'skirt';
  ink: boolean | InkOpts;
}

/** What a costume gives them to go by. */
interface Body {
  /** its four colours as they are seen: top, accent, trousers, shoes */
  colors: readonly [string, string, string, string];
  /** a backpack is worn: what is on the back leaves room for it, or is not there */
  laden: boolean;
  /** a figure seen close up */
  fine: boolean;
  parts: readonly SuitPart[];
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const HIPS = 1;
const SPINE = 2;
/** a colour, darker (below 1) or paler (above 1) */
const tint = (c: string, k = 1) => (k <= 1 ? new THREE.Color(c).multiplyScalar(k) : new THREE.Color(c).lerp(new THREE.Color('#ffffff'), k - 1));
/** a small thing on the clothes: its line shows all round it, just in front of what it is on */
const ON: InkOpts = { back: -0.003, crease: Infinity };

/** how far back the coat goes at a height, in its middle (or `x` from it) */
function backAt({ parts }: Body, y: number, x = 0.0005): number {
  const { geo } = parts[0];
  const { position: p } = geo.attributes;
  const index = geo.index!;
  const ray = new THREE.Ray(V(x, y, -2), V(0, 0, 1));
  const [a, b, c, hit] = [V(), V(), V(), V()];
  let far = Infinity;
  for (let t = 0; t < index.count; t += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, index.getX(t + k)));
    if (ray.intersectTriangle(a, b, c, false, hit)) far = Math.min(far, hit.z);
  }
  return Number.isFinite(far) ? far : -0.12;
}

const curve = (pts: [number, number, number][]) => new THREE.CatmullRomCurve3(pts.map((p) => V(...p)));

/**
 * A round thing along a curve, `rad` wide at each place along it, from v0 to v1, or only the part of the way round it from
 * u0 to u1 (0.25: its underside, 0.75: its top, for one that goes back from the body).
 */
function along(c: THREE.Curve<THREE.Vector3>, rad: (v: number) => number, nu: number, nv: number, [v0, v1] = [0, 1], [u0, u1] = [0, 1]) {
  const whole = u1 - u0 >= 1;
  return surf(nu, nv, (u, v) => {
    const k = v0 + v * (v1 - v0);
    const p = c.getPoint(k);
    const T = c.getTangent(k);
    const X = V(1, 0, 0).addScaledVector(T, -T.x).normalize();
    const N = V().crossVectors(T, X);
    const a = (u0 + u * (u1 - u0)) * TAU;
    // (rounded off at its end)
    const r = rad(k) * (k > 0.94 ? Math.sqrt(Math.max(0, 1 - ((k - 0.94) / 0.06) ** 2)) : 1);
    return p.addScaledVector(X, Math.cos(a) * r).addScaledVector(N, Math.sin(a) * r);
  }, whole);
}

/** A blunt thorn standing on `at` and pointing along `out`: `long` along `way`, `wide` across it, `high` out, its tip `lean` further along `way`. */
function thorn(at: THREE.Vector3, out: THREE.Vector3, way: THREE.Vector3, long: number, wide: number, high: number, lean = 0, nu = 14, nv = 5) {
  const across = V().crossVectors(way, out).normalize();
  return surf(nu, nv, (u, v) => {
    const r = (1 - v ** 1.7) ** 0.75;
    const a = u * TAU;
    return at.clone()
      .addScaledVector(way, (Math.cos(a) * long * r) / 2 + lean * v * v)
      .addScaledVector(across, (-Math.sin(a) * wide * r) / 2)
      .addScaledVector(out, high * v);
  });
}

/** Something flat and rounded, `thick` in its middle: its outline by [along x, along y] from its middle, laid where `X` and `Y` say. */
function lens(outline: [number, number][], thick: number, at: THREE.Vector3, X: THREE.Vector3, Y: THREE.Vector3, rings = 4) {
  const Z = V().crossVectors(X, Y).normalize();
  const n = outline.length;
  return surf(n, rings * 2, (u, v) => {
    const i = Math.round(u * n) % n;
    const f = 1 - Math.abs(v * 2 - 1);
    const h = Math.sqrt(Math.max(0, 1 - f * f)) * (thick / 2) * (v < 0.5 ? -1 : 1);
    return at.clone().addScaledVector(X, outline[i][0] * f).addScaledVector(Y, outline[i][1] * f).addScaledVector(Z, h);
  });
}

/** a leaf from its root at (0, 0) to its tip at (long, 0), about its middle */
const leaf = (long: number, wide: number, n: number, full = 0.72): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU;
    // (its widest place lies `full` of the way out)
    const x = 0.5 + 0.5 * Math.cos(a);
    const w = Math.sin(a) * (0.35 + 0.65 * Math.min(1, x / full) ** 0.8);
    return [(x - 0.5) * long, (w * wide) / 2];
  });

const ball = (r: number, at: THREE.Vector3, fine: boolean) => {
  const g = new THREE.SphereGeometry(r, fine ? 14 : 8, fine ? 10 : 6);
  g.translate(at.x, at.y, at.z);
  return g;
};

/** what a costume has besides its file, by its name; `back`: some of it is where a backpack goes */
const EXTRAS: Record<string, { back?: boolean; make: (b: Body) => Extra[] }> = {
  dinosuit: {
    back: true,
    make(b) {
      const [top, belly, spots] = b.colors;
      const nu = b.fine ? 22 : 12;
      const nv = b.fine ? 20 : 11;
      // the tail: down behind the legs, its tip curled up to one side (lower and thinner under a backpack)
      const c = curve(b.laden
        ? [[0, 0.185, -0.03], [0, 0.125, -0.12], [-0.01, 0.075, -0.2], [-0.05, 0.058, -0.275], [-0.115, 0.072, -0.305], [-0.165, 0.125, -0.295]]
        : [[0, 0.275, -0.045], [0, 0.205, -0.15], [-0.008, 0.125, -0.225], [-0.045, 0.085, -0.285], [-0.115, 0.1, -0.31], [-0.165, 0.155, -0.3]]);
      const rad = (v: number) => (b.laden ? 0.06 : 0.09) * (1 - v) ** 0.85 + (b.laden ? 0.014 : 0.016);
      const under = 0.12;
      const out: Extra[] = [
        { geo: along(c, rad, nu, nv, [0, 1], [0.25 + under, 1.25 - under]), color: tint(top), bone: HIPS, ink: { like: along(c, rad, nu, nv), crease: Infinity } },
        { geo: along(c, rad, 6, nv, [0, 1], [0.25 - under, 0.25 + under]), color: tint(belly), bone: HIPS, ink: false },
      ];
      // plates down the back and on along the tail
      if (!b.laden) {
        for (const [y, k] of [[0.44, 0.8], [0.375, 1], [0.305, 1]]) {
          out.push({ geo: thorn(V(0, y, backAt(b, y) + 0.004), V(0, 0.16, -1).normalize(), V(0, -1, 0), 0.062 * k, 0.03 * k, 0.05 * k, 0.012), color: tint(spots), bone: SPINE, ink: ON });
        }
      }
      for (const [v, k] of [[0.17, 0.95], [0.36, 0.8], [0.55, 0.64], [0.73, 0.5]]) {
        if (b.laden && v < 0.5) continue;
        const T = c.getTangent(v);
        const up = V().crossVectors(V(1, 0, 0).addScaledVector(T, -T.x).normalize(), T);
        out.push({ geo: thorn(c.getPoint(v).addScaledVector(up, rad(v) - 0.004), up, T, 0.06 * k, 0.03 * k, 0.05 * k, 0.012), color: tint(spots), bone: HIPS, ink: ON });
      }
      return out;
    },
  },
  sharksuit: {
    back: true,
    make(b) {
      const [top] = b.colors;
      const out: Extra[] = [];
      if (!b.laden) {
        // the fin on the back, leaning down
        const y = 0.372;
        out.push({ geo: thorn(V(0, y, backAt(b, y) + 0.012), V(0, 0.1, -1).normalize(), V(0, -1, 0), 0.15, 0.036, 0.125, 0.055, 20, 9), color: tint(top), bone: SPINE, ink: { crease: Infinity, back: 0.006 } });
      }
      // a short tail with its two lobes (below a backpack)
      const c = curve(b.laden ? [[0, 0.18, -0.05], [0, 0.125, -0.13], [0, 0.09, -0.21], [0, 0.088, -0.285]] : [[0, 0.265, -0.06], [0, 0.215, -0.15], [0, 0.175, -0.215], [0, 0.17, -0.275]]);
      out.push({ geo: along(c, (v) => (b.laden ? 0.056 : 0.07) * (1 - v) ** 0.9 + 0.014, b.fine ? 18 : 10, 10), color: tint(top), bone: HIPS, ink: { crease: Infinity } });
      const lobe = (up: number, long: number, wide: number) => {
        const X = V(0, up, -0.62).normalize();
        const Y = V(0, 0.62 * up, 1).normalize();
        return lens(leaf(long, wide, 18, 0.45), 0.024, V(0, b.laden ? 0.088 : 0.17, b.laden ? -0.272 : -0.262).addScaledVector(X, long / 2 - 0.022), X, Y.addScaledVector(X, -Y.dot(X)).normalize());
      };
      out.push({ geo: lobe(1, b.laden ? 0.125 : 0.17, 0.074), color: tint(top), bone: HIPS, ink: { crease: Infinity, back: 0.004 } });
      out.push({ geo: lobe(-0.8, b.laden ? 0.1 : 0.125, 0.062), color: tint(top), bone: HIPS, ink: { crease: Infinity, back: 0.004 } });
      return out;
    },
  },
  beesuit: {
    back: true,
    make(b) {
      if (b.laden) return [];
      const out: Extra[] = [];
      for (const s of [-1, 1]) {
        for (const [x, y, z, long, wide, up] of [[0.018, 0.4, 0.006, 0.255, 0.128, 0.42], [0.02, 0.36, 0.004, 0.175, 0.092, -0.24]]) {
          const X = V(s * 0.86, up, -0.42).normalize();
          const Y = V(0, 1, 0).addScaledVector(X, -X.y).normalize();
          const root = V(s * x, y, backAt(b, y) + z);
          const at = (k: number) => root.clone().addScaledVector(X, long * k);
          out.push({ geo: lens(leaf(long, wide, b.fine ? 28 : 16), 0.012, at(0.5), X, Y), color: new THREE.Color('#a9d6ea'), bone: SPINE, ink: { crease: Infinity, back: 0.004 } });
          // (paler within its rim)
          out.push({ geo: lens(leaf(long * 0.78, wide * 0.72, b.fine ? 24 : 14), 0.0165, at(0.53), X, Y, 2), color: new THREE.Color('#e4f4fb'), bone: SPINE, ink: false });
        }
      }
      out.push({ geo: thorn(V(0, 0.236, backAt(b, 0.236) + 0.012), V(0, -0.42, -1).normalize(), V(0, -1, 0), 0.05, 0.05, 0.075), color: new THREE.Color('#38322f'), bone: HIPS, ink: { crease: Infinity, back: 0.006 } });
      return out;
    },
  },
  impsuit: {
    back: true,
    make(b) {
      const red = tint(b.colors[0], 0.86);
      // a thin tail with a point like an arrow's (under a backpack it goes out to one side)
      const c = curve(b.laden
        ? [[0, 0.235, -0.09], [-0.012, 0.16, -0.18], [-0.075, 0.1, -0.225], [-0.16, 0.12, -0.215], [-0.2, 0.2, -0.19]]
        : [[0, 0.255, -0.09], [0, 0.205, -0.175], [-0.02, 0.15, -0.24], [-0.085, 0.14, -0.28], [-0.145, 0.2, -0.285], [-0.15, 0.285, -0.27]]);
      const end = c.getPoint(1);
      const T = c.getTangent(1);
      const side = V(1, 0, 0).addScaledVector(T, -T.x).normalize();
      const point: [number, number][] = [[0.052, 0], [0.026, 0.02], [0.004, 0.034], [-0.022, 0.044], [-0.014, 0.018], [-0.02, 0], [-0.014, -0.018], [-0.022, -0.044], [0.004, -0.034], [0.026, -0.02]];
      return [
        { geo: along(c, (v) => 0.0125 - 0.003 * v, b.fine ? 10 : 6, b.fine ? 24 : 12), color: red, bone: HIPS, ink: { round: 0.011 } },
        { geo: lens(point, 0.02, end.addScaledVector(T, 0.012), T, side, 3), color: red, bone: HIPS, ink: { crease: Infinity, back: 0.004 } },
      ];
    },
  },
  herosuit: {
    back: true,
    make(b) {
      if (b.laden) return [];
      const [, orange] = b.colors;
      // a cape from the shoulders to the calves, standing off the legs, a pale hem along its end
      const from = backAt(b, 0.45) - 0.006;
      const P = (u: number, v: number) => {
        const w = u * 2 - 1;
        const y = 0.478 - v * 0.365 - 0.012 * v * w * w;
        const wave = 0.013 * v * Math.cos(w * Math.PI * 2.5);
        return V(-w * (0.112 + 0.075 * v ** 0.8), y, from + 0.05 * w * w * (1 - 0.35 * v) - 0.02 * Math.min(1, v * 6) - 0.1 * v ** 1.25 + wave);
      };
      const nu = b.fine ? 36 : 18;
      const nv = b.fine ? 16 : 8;
      const part = (v0: number, v1: number, n: number) => slab(nu, n, (u, v) => P(u, v0 + v * (v1 - v0)), 0.009);
      return [
        { geo: part(0, 0.94, nv), color: tint(orange), bone: 'skirt', ink: { like: part(0, 1, nv), crease: 1.2, back: 0.006 } },
        { geo: part(0.94, 1, 2), color: new THREE.Color('#f3e9da'), bone: 'skirt', ink: false },
      ];
    },
  },
  robosuit: {
    back: true,
    make(b) {
      if (b.laden) return [];
      // the key it is wound up with
      const y = 0.342;
      const z = backAt(b, y);
      const metal = tint(b.colors[0], 0.94);
      const n = b.fine ? 18 : 10;
      const plate = new THREE.CylinderGeometry(0.03, 0.034, 0.016, n);
      const shaft = new THREE.CylinderGeometry(0.0125, 0.0125, 0.07, n);
      for (const [g, at] of [[plate, z - 0.004], [shaft, z - 0.038]] as const) {
        g.rotateX(Math.PI / 2);
        g.translate(0, y, at);
      }
      const out: Extra[] = [
        { geo: plate, color: tint(b.colors[1]), bone: SPINE, ink: { back: 0.004 } },
        { geo: shaft, color: metal, bone: SPINE, ink: { back: 0.01 } },
      ];
      const D = V(0.86, 0.5, 0);
      for (const s of [-1, 1]) {
        const ring = new THREE.TorusGeometry(0.036, 0.0145, b.fine ? 12 : 7, b.fine ? 24 : 12);
        ring.applyMatrix4(new THREE.Matrix4().makeBasis(D, V(0, 0, -1), V().crossVectors(D, V(0, 0, -1))));
        ring.translate(D.x * s * 0.044, y + D.y * s * 0.044, z - 0.088);
        out.push({ geo: ring, color: metal, bone: SPINE, ink: { round: 0.0145, back: 0.004 } });
      }
      return out;
    },
  },
  vampiresuit: {
    make(b) {
      const [black, red] = b.colors;
      // a high collar round the back of the head, wide open: its red inside is seen beside the cheeks
      const OPEN = 1.3;
      const P = (u: number, v: number) => {
        const w = u * 2 - 1;
        const th = Math.PI + w * (Math.PI - OPEN - 0.12 * v);
        const tip = Math.abs(w) ** 5;
        const r = 0.116 + 0.13 * v ** 1.1 + 0.02 * v * tip;
        return V(Math.sin(th) * r, 0.448 + v * (0.118 + 0.022 * tip), Math.cos(th) * r * 0.94 - 0.004);
      };
      const nu = b.fine ? 40 : 20;
      const within = (k: number) => (u: number, v: number) => {
        const p = P(u, v);
        const l = 1 - k / Math.hypot(p.x, p.z);
        return V(p.x * l, p.y, p.z * l);
      };
      const cloth = () => slab(nu, 5, P, 0, false, within(0.0085));
      const lining = within(0.0095);
      return [
        { geo: cloth(), color: tint(black, 1.03), bone: SPINE, ink: { whole: true, like: cloth() } },
        { geo: surf(nu, 5, (u, v) => lining(1 - u, v * 0.985), false), color: tint(red), bone: SPINE, ink: false },
      ];
    },
  },
  jestersuit: {
    make(b) {
      const gold = new THREE.Color('#e6b04a');
      const out: Extra[] = [];
      const p = b.parts[0].geo.attributes.position;
      // a bell on every point of the hem, and one on the toe of each shoe
      const at = V();
      for (const turn of [0.49, 1.57, 2.65]) for (const s of [-1, 1]) {
        let low: THREE.Vector3 | null = null;
        for (let i = 0; i < p.count; i++) {
          at.fromBufferAttribute(p, i);
          let off = Math.abs(Math.atan2(at.x, at.z) - s * turn);
          if (off > Math.PI) off = TAU - off;
          if (off < 0.16 && at.y < 0.21 && Math.hypot(at.x, at.z) > 0.09 && (!low || at.y < low.y)) low = at.clone();
        }
        if (low) out.push({ geo: ball(0.0165, low.add(V(0, -0.012, 0)), b.fine), color: gold, bone: 'skirt', ink: { round: 'ball', back: -0.004, most: 0.0042 } });
      }
      for (const { part, side, geo } of b.parts) {
        if (part !== 'foot') continue;
        const q = geo.attributes.position;
        let toe = V(0, 0, -9);
        for (let i = 0; i < q.count; i++) if (q.getZ(i) > toe.z) toe = V(q.getX(i), q.getY(i), q.getZ(i));
        out.push({ geo: lined(ball(0.0185, V(side * 0.066, Math.max(0.05, toe.y + 0.022), toe.z - 0.002), b.fine), { round: 'ball' }), color: gold, bone: side > 0 ? 4 : 5, ink: { back: -0.004, most: 0.0042 } });
      }
      return out;
    },
  },
};

/** whether a costume has something behind it that makes room for a backpack */
export const extraBehind = (outfit: string) => !!EXTRAS[outfit]?.back;
/** what a costume has besides its file */
export const suitExtras = (outfit: string, body: Body): Extra[] => EXTRAS[outfit]?.make(body) ?? [];

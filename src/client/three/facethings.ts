// Things on the face: glasses of many shapes, and what is held in the mouth or
// hangs from the nose. All in the space of the head's bone (wearkit.ts:
// onHead, atEye), facing +z. (What is painted on the skin: facepaint.ts)

import * as THREE from 'three';
import { TAU, V, blob, circle, cord, ellipse, heart, type Hat, picture, plate, poly, roundedStar, slab, smooth, stroke, type Paint } from './hatkit';
import { surf } from './shapes';
import { atEye, type Colors, EYE_TH, EYE_Y, flip, HC, Horn, HR, onHead, PI, roundRect, shade, star, strapRound } from './wearkit';

type Sunk = 0 | 1 | 2;
type Maker = (h: Hat, c: Colors, hair: string, sunk: Sunk) => void;
const mixed = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), Math.min(1, Math.max(0, k))).getHexString()}`;
/** the height of the eyes */
const EY = HC.y + EYE_Y * HR.y;

// ---------------------------------------------------------------- glasses

/** all of a plate's faces lit as if they looked ahead: one flat colour (its edges would shine as thin lines) */
function ahead<G extends THREE.BufferGeometry>(g: G): G {
  const n = g.attributes.normal.array;
  n.fill(0);
  for (let i = 2; i < n.length; i += 3) n[i] = 1;
  return g;
}
const solid = (s: THREE.Shape | THREE.Shape[], depth: number, fine = 10) => ahead(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: fine }));
/** the same outline, bigger or smaller all round */
const grown = (s: THREE.Shape, by: number, n = 10): THREE.Shape => {
  const p = s.getPoints(n);
  if (p[0].distanceTo(p[p.length - 1]) < 1e-6) p.pop();
  const way = THREE.ShapeUtils.area(p) > 0 ? 1 : -1;
  const at = (i: number) => p[(i + p.length) % p.length];
  const out = p.map((q, i) => {
    const [a, b] = [at(i - 1), at(i + 1)];
    const n1 = new THREE.Vector2(q.y - a.y, a.x - q.x).normalize(), n2 = new THREE.Vector2(b.y - q.y, q.x - b.x).normalize();
    const m = n1.add(n2);
    return m.multiplyScalar((way * by * 2) / Math.max(0.6, m.lengthSq())).add(q);
  });
  // (in a notch the new outline would cross itself: what comes too near the old one goes)
  const near = (q: THREE.Vector2) => p.reduce((d, a, i) => {
    const e = at(i + 1).clone().sub(a), k = Math.min(1, Math.max(0, q.clone().sub(a).dot(e) / (e.lengthSq() || 1)));
    return Math.min(d, q.distanceTo(e.multiplyScalar(k).add(a)));
  }, Infinity);
  return poly(out.filter((q) => near(q) > Math.abs(by) * 0.94).map((q) => [q.x, q.y] as [number, number]));
};

interface Specs {
  /** the outline of a lens about the eye (of the character's left one; the other is mirrored, or not) */
  lens: THREE.Shape;
  mirror?: boolean;
  frame: string;
  /** its colour above and below; none: one looks through */
  glass?: readonly [string, string];
  /** how wide the frame is round it, and how thick */
  rim?: number;
  deep?: number;
  /** where the bridge and the arms are, up from the eye; the arms' thickness; how far out they begin */
  bridge?: number | null;
  arm?: number;
  thin?: number;
  out?: number;
  gleam?: readonly (readonly [x: number, wide: number])[];
  line?: boolean;
}
/** glasses: a frame round each lens, a bridge over the nose, arms back to the ears */
function specs(h: Hat, { lens, mirror = true, frame, glass, rim = 0.011, deep = 0.016, bridge = 0.018, arm = 0.018, thin = 0.0075, out = 0.062, gleam = [[-0.018, 0.012], [0.004, 0.006]], line = true }: Specs) {
  for (const k of [-1, 1]) {
    const side = (g: THREE.BufferGeometry) => (k < 0 && mirror ? flip(g) : g);
    const outer = grown(lens, rim);
    if (glass) {
      h.add(atEye(ahead(side(solid(outer, deep))), k, 0.012), frame, line ? 'ink' : 'bare');
      const face = atEye(side(new THREE.ShapeGeometry([lens], 10)), k, 0.0133 + deep);
      face.computeBoundingBox();
      const { min, max } = face.boundingBox!;
      h.add(atEye(side(picture([lens], 0.02)), k, 0.0133 + deep), (p) => mixed(glass[0], glass[1], (max.y - p.y) / (max.y - min.y)), 'bare');
      // slanting gleams
      const high = (max.y - min.y) * 0.3, mid = (max.y + min.y) / 2 - EY;
      for (const [x, w] of gleam) h.add(atEye(plate([poly([[x - 0.013, mid - high], [x - 0.013 + w, mid - high], [x + 0.013 + w, mid + high], [x + 0.013, mid + high]])], 0.001), k, 0.0155 + deep), mixed(glass[0], '#ffffff', 0.55), 'bare');
    } else {
      outer.holes.push(new THREE.Path(lens.getPoints(10).slice(0, -1).reverse()));
      h.add(atEye(ahead(side(solid(outer, deep))), k, 0.012), frame, 'bare');
      h.add(atEye(new THREE.CircleGeometry(0.0145, 16).scale(1.7, 0.34, 1).rotateZ(0.8), k, 0.024, 0.2, -0.012, 0.024), '#ffffff', 'glow');
    }
    const a = onHead(k * EYE_TH, EYE_Y);
    h.add(cord([V(a.x + k * out, a.y + arm + 0.002, a.z + 0.007), V(k * 0.194, a.y + arm, a.z - 0.04), V(k * 0.25, a.y + arm - 0.004, 0.05), V(k * 0.255, a.y + arm - 0.012, -0.02)], thin, false, 20), frame, 'bare');
  }
  if (bridge !== null) h.add(cord([V(-0.028, EY + bridge - 0.004, 0.236), V(0, EY + bridge + 0.002, 0.2425), V(0.028, EY + bridge - 0.004, 0.236)], thin, false, 10), frame, 'bare');
}
/** something cut out of card, with a dark edge round it: strokes of a pen `wide` across */
function cutout(h: Hat, lines: readonly (readonly [number, number][])[], wide: number, put: (g: THREE.BufferGeometry) => THREE.BufferGeometry, color: Paint, deep = 0.012) {
  const all = (w: number) => lines.flatMap((l) => stroke([...l], w));
  h.add(put(solid(all(wide + 0.0125), deep)), '#2f2731', 'bare');
  h.add(put(ahead(new THREE.ShapeGeometry(all(wide), 8)).translate(0, 0, deep + 0.0014)), color, 'bare');
  // (its back, seen past the cheek: the same outline the other way round)
  const back = ahead(new THREE.ShapeGeometry(all(wide), 5)), [ix, n] = [back.index!.array, back.attributes.normal.array];
  for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];
  for (let i = 2; i < n.length; i += 3) n[i] = -1;
  h.add(put(back.translate(0, 0, -0.0014)), color, 'bare');
}
const round = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n = 12) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos(from + ((to - from) * i) / n) * rx, cy + Math.sin(from + ((to - from) * i) / n) * ry] as [number, number]);

const SPECS: Record<string, Maker> = {
  heartspecs: (h, c) => specs(h, { lens: heart(0, -0.0085, 0.0545, -PI / 2), frame: c[0], glass: [c[1], c[2]], bridge: 0.022 }),
  starspecs: (h, c) => specs(h, { lens: roundedStar(0.071, 0.041), frame: c[0], glass: [c[1], c[2]], rim: 0.012, bridge: 0.012, arm: 0.014 }),
  flowerspecs(h, c) {
    // petals round a round lens
    const petals = poly(Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * TAU + PI / 2, r = 0.049 + 0.0215 * Math.abs(Math.cos(a * 3)) ** 0.7;
      return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
    }));
    for (const k of [-1, 1]) h.add(atEye(solid(petals, 0.014), k, 0.012), c[0]);
    specs(h, { lens: circle(0, 0, 0.0365), frame: c[1], glass: [c[2], shade(c[2], 1.3)], rim: 0.006, deep: 0.0165, gleam: [[-0.01, 0.009]], line: false, bridge: 0.016 });
  },
  pixelspecs(h, c) {
    // squares out of an old game
    const u = 0.0166, corners: [number, number][] = [[0, 0], [19, 0], [19, -1], [18, -1], [18, -3], [17, -3], [17, -4], [16, -4], [16, -5], [12, -5], [12, -4], [11, -4], [11, -3], [10, -3], [10, -1], [9, -1], [9, -3], [8, -3], [8, -4], [7, -4], [7, -5], [3, -5], [3, -4], [2, -4], [2, -3], [1, -3], [1, -1], [0, -1]];
    const put = (g: THREE.BufferGeometry, z: number) => g.translate(0, EY + 0.043, z);
    const at = ([x, y]: [number, number]): [number, number] => [(x - 9.5) * u, y * u];
    h.add(put(solid(poly(corners.map(at)), 0.017), 0.234), c[0]);
    for (const x0 of [0, 9]) for (const [x, y] of [[3, 1], [2, 2], [5, 1], [4, 2], [3, 3]]) h.add(put(new THREE.PlaneGeometry(u, u).translate(...at([x0 + x + 0.5, -y - 0.5]), 0), 0.2518), c[1], 'bare');
    for (const k of [-1, 1]) h.add(cord([V(k * 0.15, EY + 0.034, 0.24), V(k * 0.2, EY + 0.033, 0.175), V(k * 0.25, EY + 0.028, 0.05), V(k * 0.255, EY + 0.018, -0.02)], 0.0085, false, 20), c[0], 'bare');
  },
  catspecs(h, c) {
    // corners swept up, a stone on each
    const s = new THREE.Shape();
    s.moveTo(-0.05, 0.018);
    s.quadraticCurveTo(0, 0.034, 0.082, 0.062);
    s.quadraticCurveTo(0.082, 0.004, 0.05, -0.026);
    s.quadraticCurveTo(0.008, -0.052, -0.034, -0.03);
    s.quadraticCurveTo(-0.054, -0.014, -0.05, 0.018);
    specs(h, { lens: s, frame: c[0], glass: [c[1], c[2]], rim: 0.0125, arm: 0.036, bridge: 0.012, out: 0.07 });
    for (const k of [-1, 1]) for (const [x, y, r] of [[0.076, 0.057, 0.0068], [0.062, 0.0535, 0.0048]]) h.add(atEye(new THREE.OctahedronGeometry(r).scale(1, 1, 0.6), k, 0.031, 0.2, x, y), '#fff6d8', 'bare');
  },
  aviators(h, c) {
    // drops of mirrored glass in thin gold
    const s = new THREE.Shape();
    s.moveTo(-0.044, 0.03);
    s.quadraticCurveTo(0.004, 0.042, 0.054, 0.032);
    s.bezierCurveTo(0.072, 0.012, 0.062, -0.034, 0.03, -0.053);
    s.bezierCurveTo(-0.002, -0.066, -0.032, -0.044, -0.046, -0.008);
    s.quadraticCurveTo(-0.053, 0.014, -0.044, 0.03);
    specs(h, { lens: s, frame: c[0], glass: [c[1], c[2]], rim: 0.0065, thin: 0.0052, bridge: 0.01, arm: 0.022 });
    h.add(cord([V(-0.04, EY + 0.034, 0.235), V(0, EY + 0.038, 0.243), V(0.04, EY + 0.034, 0.235)], 0.005, false, 10), c[0], 'bare');
  },
  hornrims: (h, c) => specs(h, { lens: roundRect(0.098, 0.078, 0.022), frame: c[0], rim: 0.0155, deep: 0.02, thin: 0.009, bridge: 0.02 }),
  roundtints: (h, c) => specs(h, { lens: circle(0, -0.002, 0.046), frame: c[0], glass: [c[1], c[2]], rim: 0.0062, thin: 0.005, bridge: 0.012 }),
  threedee(h, c) {
    // the card ones from the cinema: a red eye and a blue one
    const card = new THREE.Shape();
    card.moveTo(-0.155, 0.046);
    card.lineTo(0.155, 0.046);
    card.lineTo(0.15, -0.044);
    card.lineTo(0.034, -0.044);
    card.quadraticCurveTo(0, 0.022, -0.034, -0.044);
    card.lineTo(-0.15, -0.044);
    card.closePath();
    const bend = (g: THREE.BufferGeometry, z: number) => {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + z - 0.95 * p.getX(i) ** 2);
      return g.translate(0, EY, 0);
    };
    h.add(bend(solid(card, 0.012), 0.236), c[0]);
    for (const k of [-1, 1]) {
      const hole = roundRect(0.088, 0.058, 0.008, k * 0.082, 0.001);
      h.add(bend(picture([hole], 0.02), 0.2488), k > 0 ? c[2] : c[1], 'bare');
      for (const [x, w] of [[-0.02, 0.012], [0.002, 0.006]]) h.add(bend(picture([poly([[k * 0.082 + x - 0.01, -0.02], [k * 0.082 + x - 0.01 + w, -0.02], [k * 0.082 + x + 0.01 + w, 0.022], [k * 0.082 + x + 0.01, 0.022]])], 0.02), 0.2496), shade(k > 0 ? c[2] : c[1], 1.45), 'bare');
      h.add(slab(12, 2, (u, v) => {
        const s = 1 - u, y = EY + 0.02 + (v * 2 - 1) * (0.018 - 0.006 * s) - 0.012 * s;
        return k > 0 ? V(0.148 + 0.107 * Math.sin(s * PI * 0.5), y, 0.226 - 0.24 * s) : V(-0.148 - 0.107 * Math.sin(u * PI * 0.5), y - 0.012 * (u - s), 0.226 - 0.24 * u);
      }, 0.006), c[0]);
    }
  },
  shutters(h, c) {
    // slats to look through
    const s = roundRect(0.112, 0.092, 0.03);
    for (const k of [-1, 1]) {
      const ring = grown(s, 0.011);
      ring.holes.push(new THREE.Path(s.getPoints(10).slice(0, -1).reverse()));
      h.add(atEye(solid(ring, 0.016), k, 0.012), c[0], 'ink', { like: atEye(solid(grown(s, 0.011), 0.016), k, 0.012) });
      for (let i = 0; i < 4; i++) h.add(atEye(solid(poly([[-0.056, 0.005], [0.056, 0.005], [0.056, -0.0045], [-0.056, -0.0045]]), 0.012).translate(0, 0.0285 - i * 0.019, 0), k, 0.014), i % 2 ? shade(c[0], 0.93) : c[0], 'bare');
      const a = onHead(k * EYE_TH, EYE_Y);
      h.add(cord([V(a.x + k * 0.06, a.y + 0.026, a.z + 0.007), V(k * 0.194, a.y + 0.024, a.z - 0.04), V(k * 0.25, a.y + 0.02, 0.05), V(k * 0.255, a.y + 0.012, -0.02)], 0.009, false, 20), c[0], 'bare');
    }
    h.add(cord([V(-0.026, EY + 0.02, 0.236), V(0, EY + 0.026, 0.2425), V(0.026, EY + 0.02, 0.236)], 0.0095, false, 10), c[0], 'bare');
  },
  newyear(h, c) {
    // the year in big figures: one looks through it
    const put = (x: number, yaw: number, z: number) => (g: THREE.BufferGeometry) => g.rotateY(yaw).translate(x, EY, z);
    const two = (w: number, t: number): [number, number][][] => [[...round(0, t - w, w, w, PI * 0.95, -PI * 0.2, 12), [-w, -t], [w * 1.05, -t]]];
    const paint = (a: string, b: string): Paint => (p) => mixed(a, b, (EY + 0.075 - p.y) / 0.15);
    cutout(h, two(0.031, 0.056), 0.019, put(-0.186, -0.3, 0.19), paint(c[0], c[1]));
    cutout(h, [round(0, 0, 0.046, 0.058, 0, TAU, 28)], 0.02, put(-0.079, -0.1, 0.224), paint(c[0], c[1]));
    cutout(h, two(0.041, 0.06), 0.02, put(0.079, 0.1, 0.224), paint(c[0], c[1]));
    cutout(h, [[[-0.034, 0.056], [0.034, 0.056], [-0.012, -0.056]]], 0.019, put(0.186, 0.3, 0.19), paint(c[0], c[1]));
    for (const [x, y, z, r] of [[-0.135, 0.064, 0.222, 0.017], [0.138, -0.058, 0.215, 0.014], [0.005, 0.05, 0.246, 0.012]]) h.add(new THREE.ShapeGeometry([star(r, r * 0.42, 4)], 4).translate(x, EY + y, z), '#ffffff', 'glow');
    for (const k of [-1, 1]) h.add(cord([V(k * 0.208, EY + 0.03, 0.176), V(k * 0.238, EY + 0.026, 0.11), V(k * 0.252, EY + 0.02, 0.04), V(k * 0.255, EY + 0.012, -0.02)], 0.007, false, 16), c[1], 'bare');
  },
  monocle(h, c) {
    // one round glass, on a chain that swings
    const a = onHead(-EYE_TH, EYE_Y);
    h.add(atEye(new THREE.TorusGeometry(0.056, 0.0085, 10, 40), -1, 0.022), c[0]);
    h.add(atEye(new THREE.CircleGeometry(0.0145, 16).scale(1.7, 0.34, 1).rotateZ(0.8), -1, 0.024, 0.2, 0.012, 0.022), '#ffffff', 'glow');
    const s = h.moving({ way: 'swing', at: [a.x - 0.052, a.y - 0.018, a.z + 0.012], axis: [0, 0, 1], far: 0.09, often: 0.8, kick: 1.5 });
    for (let i = 0; i < 9; i++) s.add(new THREE.TorusGeometry(0.0068, 0.0026, 6, 14).rotateY(i % 2 ? 1.4 : 0.2).translate(a.x - 0.054 - 0.035 * Math.sin((i / 9) * PI * 0.5), a.y - 0.028 - i * 0.0125, a.z + 0.01 - 0.0045 * i), c[0], 'bare');
    s.add(blob(0.0085, 1, 1, 1, 12, 10).translate(a.x - 0.09, a.y - 0.146, a.z - 0.034), c[1], 'ink', { most: 0.004 });
  },
  sleepmask(h, c, _, sunk) {
    // closed eyes sewn on it
    const W = 0.8, [y0, y1] = [-0.45, 0.13];
    const edge = (u: number, v: number, grow: number, k: number) => {
      const x = u * 2 - 1, y = v * 2 - 1;
      const half = ((y1 - y0) / 2 + grow) * Math.sqrt(1 - 0.42 * x * x);
      const nose = y < 0 ? 0.15 * Math.max(0, 1 - (x / 0.24) ** 2) * -y : 0;
      return onHead((W + grow) * x * Math.sqrt(1 - 0.24 * y * y), (y0 + y1) / 2 + y * half + nose, k);
    };
    h.add(slab(30, 10, (u, v) => edge(u, v, 0.05, 1.095), 0.02), c[1]);
    h.add(slab(30, 10, (u, v) => edge(u, v, -0.012, 1.1 + 0.018 * Math.sin(PI * u) * Math.sin(PI * v)), 0.012), c[0], 'bare');
    for (const k of [-1, 1]) {
      const lid = Array.from({ length: 11 }, (_, i) => {
        const t = i / 10;
        return onHead(k * 0.385 + (t - 0.5) * 0.36, -0.13 - 0.09 * Math.sin(PI * t), 1.127);
      });
      h.add(cord(lid, 0.0046, false, 30), c[2], 'bare');
      for (const i of [1, 4, 7, 9]) h.add(cord([lid[i], onHead(k * 0.385 + (i / 10 - 0.5) * 0.46, -0.155 - 0.09 * Math.sin((PI * i) / 10) - 0.055, 1.127)], 0.0038, false, 6), c[2], 'bare');
    }
    strapRound(h, c[1], W + 0.02, -0.16, 0.055, 1.08, sunk);
  },
  ledmask(h, c, _, sunk) {
    // a dark screen over the face that shows one face after another in points of light
    const W = 0.86, [y0, y1] = [-0.8, 0.16];
    const edge = (u: number, v: number, grow: number, k: number) => {
      const x = u * 2 - 1, y = v * 2 - 1, sq = (a: number, b: number) => a * Math.sqrt(1 - 0.3 * b * b);
      return onHead((W + grow) * sq(x, y), (y0 + y1) / 2 + ((y1 - y0) / 2 + grow) * sq(y, x), k);
    };
    h.add(slab(32, 20, (u, v) => edge(u, v, 0.055, 1.105), 0.024), c[1]);
    h.add(surf(32, 20, (u, v) => edge(u, v, -0.02, 1.112 + 0.012 * Math.sin(PI * u) * Math.sin(PI * v)), false), '#1c1a26', 'bare');
    LED.forEach((rows, nth) => {
      const s = h.moving({ way: 'show', nth, of: LED.length, every: 1.6 });
      rows.forEach((row, j) => [...row].forEach((dot, i) => {
        if (dot === '.') return;
        const at = (u: number, v: number) => onHead((i + u * 0.8 - row.length / 2 + 0.1) * -0.082, 0.045 - (j + 1 - v * 0.8) * 0.078, 1.142);
        s.add(surf(1, 1, (u, v) => at(1 - u, v), false), c[0], 'glow');
      }));
    });
    strapRound(h, c[1], W + 0.02, -0.18, 0.06, 1.09, sunk);
  },
};
/** the faces it shows */
const LED: readonly (readonly string[])[] = [
  ['...#.........#...', '..#.#.......#.#..', '.#...#.....#...#.', '.................', '.................', '....#.......#....', '.....#.....#.....', '......#####......'],
  ['..#.#.......#.#..', '.#####.....#####.', '.#####.....#####.', '..###.......###..', '...#.........#...', '.....#######.....', '.....#.....#.....', '......#####......'],
  ['.#.............#.', '..##.........##..', '....#.......#....', '..##.........##..', '.#.............#.', '.................', '.....##.##.##....', '....#..#..#......'],
  ['...##.......##...', '..#..#.....#..#..', '..#..#.....#..#..', '...##.......##...', '.................', '.......###.......', '......#...#......', '.......###.......'],
  ['.................', '.................', '.#####.....##....', '...........##....', '.................', '....#............', '.....##....##....', '.......####......'],
];

// ---------------------------------------------------------------- in the mouth

/** the mouth, and the way out of it */
const MOUTH = V(0, 0.128, 0.2);
/** a frame at the mouth: z out of it (down a little, to one side by `yaw`), x to the character's left */
const fromMouth = (yaw = 0, down = 0.28, roll = 0, x = 0, y = 0, z = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(down, yaw, roll, 'YXZ')).setPosition(MOUTH.x + x, MOUTH.y + y, MOUTH.z + z);
/** lines on small things are thin */
const FINE = { most: 0.0045 };

const HELD: Record<string, Maker> = {
  lolly(h, c) {
    // a round lollipop with a swirl, its stick between the teeth
    const m = fromMouth(-0.75, 0.3);
    h.add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.1, 10).rotateX(PI / 2).translate(0, 0, 0.04).applyMatrix4(m), '#fffaf0', 'ink', FINE);
    const put = (g: THREE.BufferGeometry) => g.rotateY(0.35).translate(0, 0, 0.125).applyMatrix4(m);
    h.add(put(new THREE.CylinderGeometry(0.052, 0.052, 0.022, 34).rotateX(PI / 2)), c[0]);
    for (const s of [1, -1]) h.add(put(new THREE.ShapeGeometry(stroke(Array.from({ length: 40 }, (_, i) => [Math.cos(i * 0.36) * (0.004 + i * 0.00112), Math.sin(i * 0.36) * (0.004 + i * 0.00112)] as [number, number]), 0.0075), 4).rotateY(s > 0 ? 0 : PI).translate(0, 0, s * 0.0116)), c[1], 'bare');
  },
  bubblegum(h, c) {
    // blown up bigger and bigger, till it bursts
    const at: [number, number, number] = [0, 0.126, 0.203], b = h.moving({ way: 'blow', at, every: 4.2 });
    b.add(blob(0.078, 1, 0.97, 1, 30, 22).translate(0, 0.108, 0.27), c[0]);
    b.add(blob(0.017, 1.5, 0.8, 0.4, 14, 10).rotateZ(0.6).rotateX(-0.5).rotateY(-0.5).translate(-0.034, 0.146, 0.327), '#ffffff', 'bare');
    b.add(blob(0.007, 1, 1, 0.5, 10, 8).translate(-0.05, 0.119, 0.329), '#ffffff', 'bare');
  },
  toast(h, c) {
    // late again: breakfast on the way
    const m = fromMouth(0, 0.62, 0.12);
    const slice = new THREE.Shape();
    slice.moveTo(-0.052, -0.05);
    slice.lineTo(0.052, -0.05);
    slice.quadraticCurveTo(0.058, -0.05, 0.058, -0.044);
    slice.lineTo(0.056, 0.022);
    slice.bezierCurveTo(0.082, 0.04, 0.07, 0.074, 0.036, 0.072);
    // (a bite is gone)
    slice.quadraticCurveTo(0.028, 0.052, 0.012, 0.058);
    slice.quadraticCurveTo(0, 0.046, -0.014, 0.058);
    slice.quadraticCurveTo(-0.03, 0.054, -0.036, 0.072);
    slice.bezierCurveTo(-0.07, 0.074, -0.082, 0.04, -0.056, 0.022);
    slice.lineTo(-0.058, -0.044);
    slice.quadraticCurveTo(-0.058, -0.05, -0.052, -0.05);
    const put = (g: THREE.BufferGeometry) => g.rotateX(PI / 2).rotateZ(PI).translate(0, 0, 0.058).applyMatrix4(m);
    h.add(put(new THREE.ExtrudeGeometry([slice], { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, -0.009)), c[0]);
    const crumb = grown(slice, -0.0075, 8);
    for (const s of [1, -1]) h.add(put(new THREE.ShapeGeometry([crumb], 8).applyMatrix4(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : PI)).translate(0, 0, s * 0.0135)), c[1], 'bare');
    // what is on it (its upper side)
    if (c[2]) for (const s of [1, -1]) h.add(put(new THREE.ShapeGeometry([poly(Array.from({ length: 26 }, (_, i) => {
      const a = (i / 26) * TAU, r = 0.03 + 0.005 * Math.cos(a * 4 + 1);
      return [Math.cos(a) * r * 1.15, -0.004 + Math.sin(a) * r] as [number, number];
    }))], 4).applyMatrix4(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : PI)).translate(0, 0, s * 0.0142)), c[2], 'bare');
  },
  roseteeth(h, c) {
    // a rose between the teeth
    const m = fromMouth(0, 0.1, 0.16, 0, 0.002, 0.014);
    h.add(cord([V(0.085, 0.004, -0.004), V(0.02, -0.002, 0.008), V(-0.04, 0, 0.008), V(-0.095, 0.012, -0.008)], 0.0052, false, 30).applyMatrix4(m), c[1], 'ink', FINE);
    for (const [x, a] of [[0.06, 0.9], [0.045, -0.8]]) h.add(slab(6, 8, (u, v) => V((u * 2 - 1) * 0.012 * Math.sin(PI * Math.min(1, v * 0.96 + 0.03)) ** 0.7, v * 0.036, 0.006 * v), 0.003).rotateZ(a).translate(x, 0, 0.006).applyMatrix4(m), c[1], 'ink', FINE);
    // the flower: petals wrapped round each other
    const f = new THREE.Matrix4().makeRotationZ(1.35).multiply(new THREE.Matrix4().makeRotationX(0.45)).setPosition(-0.118, 0.018, 0);
    for (let i = 0; i < 9; i++) {
      const inner = i > 5, r = inner ? 0.015 : 0.0265, a0 = i * 2.4;
      h.add(slab(10, 8, (u, v) => {
        const a = a0 + (u - 0.5) * (inner ? 3 : 2.3), w = r * (0.55 + 0.5 * v) + (inner ? 0 : 0.008 * v * v);
        return V(Math.sin(a) * w, -0.02 + v * (0.044 - 0.012 * Math.abs(u - 0.5) * 2 * v) + (inner ? 0.007 : 0), Math.cos(a) * w);
      }, 0.0025).applyMatrix4(f).applyMatrix4(m), i % 2 ? c[0] : shade(c[0], 0.86), 'ink', { most: 0.003 });
    }
    h.add(blob(0.0125, 1, 1.2, 1, 14, 10).translate(0, 0.012, 0).applyMatrix4(f).applyMatrix4(m), shade(c[0], 0.7), 'bare');
  },
  fishbite(h, c) {
    // caught with the teeth: its tail still flaps
    const m = fromMouth(0, 0.1, -0.1, 0, -0.004, 0.026);
    const side = (x: number) => 0.034 * Math.sqrt(Math.max(0, 1 - ((x - 0.01) / 0.088) ** 2)) * (1 - 0.25 * smooth(0.02, -0.07, x));
    h.add(surf(24, 22, (u, v) => {
      const x = 0.098 - v * 0.17, r = Math.max(0.0008, side(x) + 0.007 * smooth(0.02, 0.17, v)), a = u * TAU;
      return V(x, Math.cos(a) * r, Math.sin(a) * r * 0.62);
    }).applyMatrix4(m), (p) => (p.clone().applyMatrix4(m.clone().invert()).y > 0.004 ? c[0] : c[1]));
    const t = h.moving({ way: 'swing', at: V(-0.06, 0, 0).applyMatrix4(m).toArray(), axis: V(0, 1, 0).transformDirection(m).toArray(), far: 0.55, often: 2.4, kick: 0.4 });
    t.add(solid(poly([[-0.052, 0.008], [-0.082, 0.014], [-0.118, 0.046], [-0.108, 0], [-0.118, -0.044], [-0.082, -0.013], [-0.052, -0.008]]), 0.008).translate(0, 0, -0.004).applyMatrix4(m), shade(c[0], 0.85), 'ink', FINE);
    h.add(solid(poly([[0.03, 0.03], [-0.01, 0.055], [-0.035, 0.044], [-0.03, 0.022]]), 0.006).translate(0, 0, -0.003).applyMatrix4(m), shade(c[0], 0.85), 'ink', FINE);
    for (const s of [1, -1]) {
      h.add(blob(0.0095, 1, 1, 0.5, 14, 10).translate(0.066, 0.008, s * 0.0165).applyMatrix4(m), '#ffffff', 'bare');
      h.add(blob(0.0055, 1, 1, 0.5, 12, 8).translate(0.067, 0.008, s * 0.0205).applyMatrix4(m), '#2a2320', 'bare');
      h.add(cord([V(0.044, 0.018, s * 0.0172), V(0.037, 0.002, s * 0.0198), V(0.043, -0.013, s * 0.0185)], 0.0018, false, 10).applyMatrix4(m), shade(c[0], 0.7), 'bare');
    }
  },
  icepop(h, c) {
    // an ice on a stick, one corner bitten off
    const m = fromMouth(0.5, 0.5, 0.1);
    const bar = new THREE.Shape();
    bar.moveTo(-0.032, -0.07);
    bar.lineTo(0.032, -0.07);
    bar.lineTo(0.032, 0.026);
    bar.quadraticCurveTo(0.03, 0.04, 0.018, 0.04);
    bar.quadraticCurveTo(0.014, 0.028, 0.002, 0.034);
    bar.quadraticCurveTo(-0.012, 0.03, -0.014, 0.05);
    bar.quadraticCurveTo(-0.032, 0.05, -0.032, 0.026);
    bar.closePath();
    const put = (g: THREE.BufferGeometry) => g.rotateX(-PI / 2).translate(0, 0, 0.034).applyMatrix4(m);
    h.add(put(new THREE.ExtrudeGeometry([bar], { depth: 0.02, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 3, curveSegments: 8 }).translate(0, 0, -0.01)), (p) => {
      const y = p.clone().applyMatrix4(m.clone().invert()).z - 0.034;
      return y > 0.03 ? c[0] : y > -0.005 ? c[1] : c[2] ?? c[0];
    });
    h.add(put(new THREE.CapsuleGeometry(0.0085, 0.04, 4, 12).scale(1, 1, 0.5).translate(0, -0.095, 0)), '#e2b97f', 'ink', FINE);
    for (const x of [-0.013, 0.013]) for (const s of [1, -1]) h.add(put(new THREE.CapsuleGeometry(0.004, 0.058, 4, 8).scale(1, 1, 0.5).translate(x, -0.02, s * 0.0152)), '#ffffff', 'bare');
  },
  sugarcane(h, c) {
    // a striped stick of sugar, its hook outside
    const m = fromMouth(-0.45, 0.32, 0.5);
    const pts = [V(0, 0, -0.01), V(0, 0, 0.05), V(0, 0, 0.1), ...Array.from({ length: 9 }, (_, i) => V(0, 0.032 - Math.cos((i / 8) * PI) * 0.032, 0.118 + Math.sin((i / 8) * PI) * 0.034)), V(0, 0.064, 0.1)];
    const cane = new Horn(pts, pts.map(() => 0.0125), V(1, 0, 0));
    const way = Array.from({ length: 121 }, (_, i) => cane.at(i / 120).c), back = m.clone().invert();
    h.add(cane.geo(14, 60).applyMatrix4(m), (p) => {
      const q = p.clone().applyMatrix4(back);
      let best = 0, d = Infinity;
      way.forEach((w, i) => { const e = w.distanceToSquared(q); if (e < d) [best, d] = [i, e]; });
      const { N, B } = cane.at(best / 120), off = q.sub(way[best]);
      return (((best / 120) * 7.5 + Math.atan2(off.dot(B), off.dot(N)) / TAU + 4) % 1) < 0.5 ? c[0] : c[1];
    }, 'ink', FINE);
    h.add(blob(0.0125, 1, 1, 0.6, 14, 8).translate(0, 0.064, 0.099).applyMatrix4(m), c[0], 'bare');
  },
  partyhorn(h, c) {
    // it rolls out with a toot, and back again
    const m = fromMouth(-0.3, 0.12, 0), at = V(0, 0, 0.045).applyMatrix4(m), out = V(0, 0, 1).transformDirection(m);
    h.add(new THREE.CylinderGeometry(0.0125, 0.0095, 0.05, 18).rotateX(PI / 2).translate(0, 0, 0.018).applyMatrix4(m), c[2]);
    const r = h.moving({ way: 'blow', kind: 'roll', at: at.toArray(), every: 2.6, axis: out.toArray() });
    const long = 0.19, back = m.clone().invert();
    r.add(surf(18, 30, (u, v) => {
      const a = u * TAU, z = 0.045 + v * long, e = v > 0.97 ? 0.25 : 1;
      return V(Math.sin(-a) * 0.0165 * e, Math.cos(a) * 0.0115 * e, z);
    }).applyMatrix4(m), (p) => (Math.floor((p.clone().applyMatrix4(back).z - 0.045) / 0.024) % 2 ? c[0] : c[1]));
    // what is still rolled up, at its end
    const curl = h.moving({ way: 'blow', kind: 'end', at: at.toArray(), every: 2.6, axis: out.toArray(), far: long });
    curl.add(new THREE.CylinderGeometry(0.0255, 0.0255, 0.03, 26).rotateZ(PI / 2).translate(0, 0.016, 0.045 + long).applyMatrix4(m), c[0]);
    for (const k of [-1, 1]) curl.add(new THREE.ShapeGeometry(stroke(Array.from({ length: 26 }, (_, i) => [Math.cos(i * 0.42) * (0.003 + i * 0.0008), Math.sin(i * 0.42) * (0.003 + i * 0.0008)] as [number, number]), 0.0045), 4).rotateY(k * PI / 2).translate(k * 0.0155, 0.016, 0.045 + long).applyMatrix4(m), c[1], 'bare');
  },
  pacifier(h, c) {
    // for the youngest of the crew
    const m = fromMouth(0, 0.3);
    h.add(new THREE.ExtrudeGeometry([ellipse(0, 0, 0.044, 0.032)], { depth: 0.006, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 20 }).translate(0, 0, 0.012).applyMatrix4(m), c[0]);
    h.add(blob(0.0165, 1, 1, 0.6, 20, 14).translate(0, 0, 0.027).applyMatrix4(m), c[1], 'ink', FINE);
    const s = h.moving({ way: 'swing', at: V(0, 0.002, 0.034).applyMatrix4(m).toArray(), axis: [1, 0, 0], far: 0.16, often: 1.1, kick: 1.2 });
    s.add(new THREE.TorusGeometry(0.0285, 0.0062, 10, 32).rotateX(-0.35).translate(0, -0.022, 0.044).applyMatrix4(m), c[1], 'ink', FINE);
    for (const k of [-1, 1]) h.add(blob(0.0052, 1, 1, 0.4, 10, 8).translate(k * 0.03, 0, 0.0225).applyMatrix4(m), shade(c[0], 0.7), 'bare');
  },
  fangs(h, c) {
    // two sharp teeth
    for (const k of [-1, 1]) h.add(new Horn([V(k * 0.0225, 0.131, 0.196), V(k * 0.023, 0.114, 0.2035), V(k * 0.0215, 0.096, 0.201)], [0.0092, 0.0078, 0.0006], V(0, 0, 1), 1, 0.7).geo(14, 10), c[0], 'ink', FINE);
    h.add(cord([V(-0.034, 0.1375, 0.1975), V(-0.018, 0.1315, 0.2025), V(0, 0.13, 0.204), V(0.018, 0.1315, 0.2025), V(0.034, 0.1375, 0.1975)], 0.0032, false, 24), '#5b2d28', 'bare');
  },
  tongue(h, c) {
    // sticking it out
    const T = (u: number, v: number, out = 0) => {
      const x = u * 2 - 1, w = 0.0245 * (v < 0.6 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - 0.6) / 0.42) ** 2)));
      return V(-x * w, 0.13 - v * 0.05, 0.2035 + 0.0165 * Math.sin(v * 2.2) - 0.006 * v * v - 0.004 * x * x + out);
    };
    const t = h.moving({ way: 'swing', at: [0, 0.13, 0.2], axis: [1, 0, 0], far: 0.09, often: 1.3, kick: 1 });
    t.add(slab(12, 14, (u, v) => T(1 - u, 1 - v), 0.009), c[0], 'ink', FINE);
    t.add(cord([T(0.5, 0.12, 0.0012), T(0.5, 0.4, 0.0012), T(0.5, 0.68, 0.0012)], 0.0019, false, 12), shade(c[0], 0.78), 'bare');
    h.add(cord([V(-0.034, 0.1385, 0.1975), V(-0.018, 0.1325, 0.2025), V(0, 0.131, 0.2075), V(0.018, 0.1325, 0.2025), V(0.034, 0.1385, 0.1975)], 0.0032, false, 24), '#5b2d28', 'bare');
  },
  snot(h, c) {
    // asleep on its feet: a bubble at the nose, in and out with every breath
    const at: [number, number, number] = [0.012, 0.188, 0.238], b = h.moving({ way: 'blow', kind: 'breath', at, every: 3.4 });
    b.add(blob(0.05, 1, 1.02, 1, 28, 20).translate(0.03, 0.166, 0.28), c[0]);
    b.add(blob(0.012, 1.4, 0.8, 0.4, 14, 10).rotateZ(0.6).rotateX(-0.5).rotateY(-0.4).translate(0.012, 0.19, 0.318), '#ffffff', 'bare');
    b.add(blob(0.005, 1, 1, 0.5, 10, 8).translate(0.002, 0.172, 0.3215), '#ffffff', 'bare');
  },
  grassblade(h, c) {
    // a stalk of foxtail grass to chew on
    const m = fromMouth(-0.55, 0.05, 0), s = h.moving({ way: 'swing', at: MOUTH.toArray(), axis: [0.3, 0, 1], far: 0.09, often: 0.8, kick: 1, lean: 0.1 });
    s.add(new Horn([V(0, 0, -0.005), V(0, 0.012, 0.08), V(0, 0.016, 0.16), V(0, -0.002, 0.22)], [0.0036, 0.0034, 0.003, 0.0026], V(1, 0, 0)).geo(8, 24).applyMatrix4(m), c[1], 'ink', { most: 0.003 });
    const ear = new Horn([V(0, 0.003, 0.2), V(0, -0.012, 0.236), V(0, -0.045, 0.268), V(0, -0.085, 0.276)], [0.006, 0.0165, 0.0155, 0.003], V(1, 0, 0));
    const g = ear.geo(18, 26), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const j = Math.floor(i / 18), k = i % 18, { c: mid } = ear.at(j / 26), q = V().fromBufferAttribute(p, i).sub(mid).multiplyScalar(1 + 0.2 * ((j + k) % 2)).add(mid);
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    s.add(g.applyMatrix4(m), c[0], 'ink', { most: 0.0035 });
  },
};

export const FACE_THINGS: Record<string, Maker> = { ...SPECS, ...HELD };

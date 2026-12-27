// Packs that do something by themselves: a key that turns, balloons, flags, a
// big wheel with its cabins, swords and letters of light that float behind the
// back. Made in heights from the feet, facing +z; the back of the clothes is at
// about z -0.125, and the head behind reaches to z -0.225 at y 0.68.

import * as THREE from 'three';
import { TAU, V, blob, bowWing, circle, cord, ellipse, fish, type Hat, picture, plate, poly, slab, stroke, type Paint } from './hatkit';
import { surf } from './shapes';
import { type Colors, PI, rbox, shade, star } from './wearkit';

type Maker = (h: Hat, c: Colors) => void;
type Pt = [number, number];
/** lines on small parts are thin */
const FINE = { most: 0.005 };
const WOOD = '#c89a62';

/** a flat ring */
const ring = (r0: number, r1: number) => {
  const s = circle(0, 0, r1);
  s.holes.push(new THREE.Path().absarc(0, 0, r0, 0, TAU, true));
  return s;
};
const solid = (s: THREE.Shape | THREE.Shape[], depth: number, bevel = 0) =>
  new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 14 }).translate(0, 0, -depth / 2);
/** a stick from one place to another */
const stick = (a: THREE.Vector3, b: THREE.Vector3, r: number, r1 = r) => {
  const d = b.clone().sub(a);
  return new THREE.CylinderGeometry(r1, r, d.length(), 14).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
};

/** A picture of squares as a plate, a square a letter ('.': none), rows from the top: each letter in its colour, the line only round the whole of it. put: where the corner in column x, row y is, on the near side (out 1) and the far one (-1). */
function pixels(h: Hat, rows: readonly string[], colors: Record<string, string>, put: (x: number, y: number, out: 1 | -1) => THREE.Vector3): void {
  const all: number[] = [], own: Record<string, number[]> = {};
  const full = (i: number, j: number) => (rows[j]?.[i] ?? '.') !== '.';
  rows.forEach((row, j) => [...row].forEach((k, i) => {
    if (k === '.') return;
    const quad = (...q: readonly THREE.Vector3[]) => [0, 1, 2, 0, 2, 3].forEach((n) => [all, (own[k] ??= [])].forEach((l) => l.push(...q[n].toArray())));
    const [a, b, c, d] = ([[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]] as const).map(([x, y]) => [put(x, y, 1), put(x, y, -1)]);
    quad(a[0], b[0], c[0], d[0]);
    quad(b[1], a[1], d[1], c[1]);
    // (its sides, where nothing lies against them)
    if (!full(i, j + 1)) quad(a[1], b[1], b[0], a[0]);
    if (!full(i + 1, j)) quad(b[1], c[1], c[0], b[0]);
    if (!full(i, j - 1)) quad(c[1], d[1], d[0], c[0]);
    if (!full(i - 1, j)) quad(d[1], a[1], a[0], d[0]);
  }));
  const geo = (l: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(l, 3));
    g.computeVertexNormals();
    return g;
  };
  Object.keys(own).forEach((k, n) => h.add(geo(own[k]), colors[k], n ? 'bare' : 'ink', n ? undefined : { like: geo(all) }));
}

/** A pole on the back, and a flag at its top that flies out to the character's left (it turns behind while they run). lay: pictures on both its sides (made about its middle). */
function flag(h: Hat, pole: string, knob: string, cloth: Paint, end: (v: number) => number, pictures: (lay: (shapes: THREE.Shape | THREE.Shape[], color: Paint, lift?: number) => void) => void) {
  const [foot, top] = [V(0, 0.21, -0.155), V(0, 1.24, -0.405)], [W, H] = [0.37, 0.24];
  h.add(stick(foot, top, 0.0115, 0.0095), pole);
  h.add(blob(0.0225, 1, 1, 1, 18, 14).translate(top.x, top.y + 0.014, top.z - 0.002), knob, 'ink', FINE);
  // the holder: a sleeve with two bands
  h.add(rbox(0.075, 0.12, 0.056, 0.014).rotateX(0.24).translate(0, 0.32, -0.166), shade(pole, 0.72));
  for (const y of [0.285, 0.355]) h.add(rbox(0.081, 0.018, 0.063, 0.006).rotateX(0.24).translate(0, y, -0.166 - (y - 0.32) * 0.243), knob, 'bare');
  const way = top.clone().sub(foot).normalize(), y1 = top.y - 0.03;
  const hoist = (y: number) => top.clone().addScaledVector(way, (y - top.y) / way.y);
  const f = h.moving({ way: 'flag', at: [0, y1 - H / 2, hoist(y1 - H / 2).z], long: W });
  const on = (x: number, y: number, out: number) => {
    const p = hoist(y1 - H / 2 + y);
    return V(p.x + x, p.y - 0.05 * (x / W) ** 2, p.z + 0.016 * Math.sin((x / W) * 5.4) + out);
  };
  f.add(slab(26, 8, (u, v) => on(0.004 + u * (W - end(v)), (v - 0.5) * H, 0.003), 0.006), cloth);
  pictures((shapes, color, lift = 0.0012) => {
    for (const s of [1, -1]) {
      const g = picture(shapes, 0.022, 3); // (fine enough to bend with the cloth)
      if (s < 0) g.applyMatrix4(new THREE.Matrix4().makeRotationY(PI));
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const q = on(W * 0.46 + p.getX(i), p.getY(i), s * (0.0045 + lift));
        p.setXYZ(i, q.x, q.y, q.z);
      }
      g.computeVertexNormals();
      f.add(g, color, 'bare');
    }
  });
}

/** something of light: bright, with a deeper edge, seen from both sides */
function light(h: Hat, shapes: THREE.Shape[], wider: THREE.Shape[], put: (g: THREE.BufferGeometry) => THREE.BufferGeometry, c: Colors, fine = 2) {
  const plate = (s: THREE.Shape[], depth: number) => new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: fine }).translate(0, 0, -depth / 2);
  h.add(put(plate(wider, 0.003)), c[1], 'glow');
  h.add(put(plate(shapes, 0.0065)), c[0], 'glow');
}
/** strokes of light */
const lit = (h: Hat, lines: readonly Pt[][], wide: number, put: (g: THREE.BufferGeometry) => THREE.BufferGeometry, c: Colors) =>
  light(h, lines.flatMap((l) => stroke(l, wide)), lines.flatMap((l) => stroke(l, wide + 0.008)), put, c);

/** a feather, a bone, a wing in squares: from the middle out; a: along its upper edge, b, c: further down */
const PIXEL_WING = [
  '..........aaa.',
  '........aaabba',
  '......aaabbbba',
  '....aaabbbbbba',
  '..aaabbbbbbbba',
  'aaabbbbbbbbba.',
  'abbbbbbbccbba.',
  'abbbbbcccbba..',
  '.abbbccccbba..',
  '.aabbccccba...',
  '..aabbcccba...',
  '...aabbbba....',
  '....aaaaa.....',
];
const PIXEL_SWORD = [
  '............aaa',
  '...........abba',
  '..........abbba',
  '.........abbba.',
  '........abbba..',
  '.......abbba...',
  '......abbba....',
  'dd...abbba.....',
  'dcd.abbba......',
  '.dcdbbba.......',
  '..dcdba........',
  '..edcd.........',
  '.eee.dcd.......',
  'dee...dd.......',
  'dd.............',
];

export const PACK_THINGS: Record<string, Maker> = {
  windupkey(h, c) {
    // somebody has to wind it up
    const y = 0.345;
    h.add(new THREE.CylinderGeometry(0.056, 0.06, 0.034, 40).rotateX(-PI / 2).translate(0, y, -0.138), c[1]);
    for (let i = 0; i < 6; i++) h.add(blob(0.0062, 1, 1, 0.5, 12, 8).translate(Math.cos((i / 6) * TAU) * 0.043, y + Math.sin((i / 6) * TAU) * 0.043, -0.155), shade(c[1], 0.6), 'bare');
    const k = h.moving({ way: 'turn', at: [0, y, 0], axis: [0, 0, 1], rest: 0.2, run: 0.9 });
    k.add(new THREE.CylinderGeometry(0.0175, 0.0175, 0.1, 22).rotateX(PI / 2).translate(0, y, -0.195), shade(c[0], 0.9));
    const grip = poly(Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * TAU, r = 0.034 + 0.134 * Math.abs(Math.cos(a)) ** 1.5;
      return [Math.cos(a) * r, Math.sin(a) * r * 1.12] as Pt;
    }));
    for (const s of [-1, 1]) grip.holes.push(new THREE.Path().absellipse(s * 0.103, 0, 0.033, 0.04, 0, TAU, true));
    k.add(solid([grip], 0.02, 0.006).translate(0, y, -0.256), c[0]);
    k.add(blob(0.02, 1, 1, 0.5, 18, 12).translate(0, y, -0.272), shade(c[0], 1.35), 'bare');
  },
  balloons(h, c) {
    // a bunch that nearly lifts one off the ground
    const root: [number, number, number] = [0, 0.38, -0.15];
    for (const k of [-1, 1]) h.add(bowWing(k, 0.062, 0.011, 0.034, 0.017).geo.rotateY(PI).translate(0, 0.38, -0.146), c[0]);
    h.add(rbox(0.026, 0.032, 0.024, 0.009).translate(0, 0.38, -0.158), shade(c[0], 0.86), 'ink', FINE);
    const all = h.moving({ way: 'swing', at: root, axis: [1, 0, 0], far: 0.02, often: 0.3, lean: -0.42 });
    ([[-0.19, 0.99, -0.2], [0.18, 1.03, -0.2], [-0.005, 1.2, -0.22], [-0.1, 1.0, -0.37], [0.11, 1.02, -0.38], [0.01, 0.93, -0.31]] as const).forEach(([x, y, z], i) => {
      const b = all.moving({ way: 'swing', at: root, axis: [Math.cos(i * 1.9), 0, Math.sin(i * 1.9)], far: 0.035, often: 0.4 + 0.06 * (i % 3), late: i * 0.23, kick: 0.7 });
      const color = c[i % c.length];
      b.add(surf(24, 16, (u, v) => {
        const a = (v - 0.5) * PI, r = 0.09 * Math.cos(a) * (1 - 0.12 * Math.max(0, -Math.sin(a)));
        return V(x + Math.sin(u * TAU) * r, y + Math.sin(a) * 0.105 - 0.008 * Math.max(0, -Math.sin(a)), z + Math.cos(u * TAU) * r);
      }), color);
      b.add(new THREE.ConeGeometry(0.0145, 0.02, 14).translate(x, y - 0.119, z), shade(color, 0.85), 'ink', FINE);
      for (const s of [1, -1]) b.add(blob(0.017, 0.75, 1.5, 0.35, 14, 10).rotateZ(0.5).rotateX(-0.55 * s).rotateY(-0.55 * s).translate(x - 0.042, y + 0.05, z + s * 0.064), shade(color, 1.72), 'bare');
      b.add(cord([V(...root), V(x * 0.45, 0.62, root[2] + (z - root[2]) * 0.75 - 0.075), V(x, y - 0.126, z)], 0.0026, false, 18), '#6a5850', 'bare');
    });
  },
  pinwheel(h, c) {
    // stuck in at the back, its wheel beside the head
    const at: [number, number, number] = [0.262, 0.83, -0.2];
    h.add(stick(V(-0.03, 0.21, -0.15), V(...at), 0.0095, 0.0085), '#f6ecd6');
    h.add(rbox(0.07, 0.11, 0.054, 0.016).rotateZ(-0.44).translate(0.022, 0.32, -0.156), c[2]);
    const w = h.moving({ way: 'turn', at, axis: [0, 0, 1], rest: 0.4, run: 2.4 });
    const R = 0.165, put = (g: THREE.BufferGeometry, i: number, z: number) => g.rotateZ((i * TAU) / 4 + 0.2).translate(at[0], at[1], at[2] + z);
    for (let i = 0; i < 4; i++) {
      const color = i % 2 ? c[1] : c[0];
      // each blade, and its corner folded in to the middle
      const blade = new THREE.Shape();
      blade.moveTo(0, 0);
      blade.lineTo(R * 0.9, -R * 0.02);
      blade.quadraticCurveTo(R * 1.02, R * 0.02, R * 0.98, R * 0.16);
      blade.quadraticCurveTo(R * 0.86, R * 0.56, R * 0.42, R * 0.6);
      blade.quadraticCurveTo(R * 0.32, R * 0.32, 0, 0);
      w.add(put(solid([blade], 0.01).rotateX(-0.16), i, 0), color);
      const fold = new THREE.Shape();
      fold.moveTo(0, 0);
      fold.quadraticCurveTo(R * 0.32, R * 0.32, R * 0.42, R * 0.6);
      fold.quadraticCurveTo(R * 0.6, R * 0.36, R * 0.46, R * 0.16);
      fold.quadraticCurveTo(R * 0.26, R * 0.06, 0, 0);
      for (const s of [1, -1]) w.add(put(new THREE.ShapeGeometry([fold], 10).applyMatrix4(new THREE.Matrix4().makeScale(1, 1, s)).translate(0, 0, s * 0.0062).rotateX(-0.16), i, 0).applyMatrix4(new THREE.Matrix4()), shade(color, 1.45), 'bare');
    }
    for (const s of [1, -1]) w.add(blob(0.019, 1, 1, 0.55, 18, 12).translate(at[0], at[1], at[2] + s * 0.013), c[2], 'ink', FINE);
  },
  flagpack(h, c) {
    // flown by a boat that comes home full: a fish over the waves, its end cut in
    flag(h, WOOD, '#f2c14a', c[0], (v) => 0.075 * (1 - Math.abs(v * 2 - 1)), (lay) => {
      const wave = (y: number, w: number) => poly([...Array.from({ length: 31 }, (_, i) => [-0.168 + i * 0.0108, y + 0.009 * Math.sin(i * 1.05)] as Pt), ...Array.from({ length: 31 }, (_, i) => [0.156 - i * 0.0108, y + w + 0.009 * Math.sin((30 - i) * 1.05)] as Pt)]);
      lay([wave(-0.098, 0.02), wave(-0.063, 0.011)], c[1]);
      lay(poly(fish()[0].getPoints(12).slice(0, -1).map((p) => [p.x * 0.42 - 0.005, p.y * 0.52 + 0.034] as Pt)), c[1]);
      lay(circle(0.046, 0.042, 0.0068), c[0], 0.002);
    });
  },
  pirateflag(h, c) {
    // a grinning skull over crossed bones, its end in rags
    flag(h, '#8a5f3e', '#c4ccd6', c[0], (v) => 0.03 * Math.abs(Math.sin(v * 9.5)) + 0.012 * Math.abs(Math.sin(v * 23)), (lay) => {
      const bones: Pt[][] = [[[-0.068, -0.062], [0.068, 0.004]], [[0.068, -0.062], [-0.068, 0.004]]];
      lay([...bones.flatMap((b) => stroke(b, 0.0145)), ...bones.flat().flatMap(([x, y]) => [circle(x, y + 0.008, 0.0118), circle(x + Math.sign(x) * 0.003, y - 0.008, 0.0118)])], c[1]);
      const head = new THREE.Shape();
      head.moveTo(-0.026, -0.042);
      head.lineTo(-0.028, -0.018);
      head.bezierCurveTo(-0.066, 0, -0.06, 0.076, 0, 0.078);
      head.bezierCurveTo(0.06, 0.076, 0.066, 0, 0.028, -0.018);
      head.lineTo(0.026, -0.042);
      head.closePath();
      lay(poly(head.getPoints(12).map((p) => [p.x * 1.09, p.y * 1.09 - 0.002] as Pt)), c[0], 0.0018);
      lay(head, c[1], 0.0026);
      lay([ellipse(-0.021, 0.022, 0.0135, 0.0155), ellipse(0.021, 0.022, 0.0135, 0.0155), poly([[-0.0065, -0.008], [0.0065, -0.008], [0, 0.005]]), ...[-0.013, 0, 0.013].map((x) => poly([[x - 0.0016, -0.042], [x + 0.0016, -0.042], [x + 0.0016, -0.024], [x - 0.0016, -0.024]]))], c[0], 0.0034);
    });
  },
  ferris(h, c) {
    // a big wheel; the cabins stay upright
    const at: [number, number, number] = [0, 0.365, -0.23], R = 0.128, [z0, z1] = [-0.196, -0.264];
    h.add(rbox(0.22, 0.045, 0.15, 0.018).translate(0, 0.182, -0.2), c[1]);
    h.add(rbox(0.222, 0.012, 0.152, 0.006).translate(0, 0.198, -0.2), c[2], 'bare');
    h.add(rbox(0.13, 0.17, 0.04, 0.016).translate(0, 0.315, -0.13), shade(c[1], 0.86));
    for (const z of [z0 + 0.016, z1 - 0.016]) for (const k of [-1, 1]) h.add(stick(V(k * 0.08, 0.2, z), V(0, at[1], z), 0.0075), c[2], 'ink', FINE);
    h.add(stick(V(0, at[1], z0 + 0.03), V(0, at[1], z1 - 0.026), 0.0125), shade(c[2], 0.85), 'ink', FINE);
    const move = { way: 'turn', at, axis: [0, 0, 1] as const, rest: 0.055, run: 0.2 } as const;
    const w = h.moving(move);
    for (const z of [z0, z1]) {
      w.add(new THREE.TorusGeometry(R, 0.0072, 10, 56).translate(0, at[1], z), c[0], 'ink', FINE);
      w.add(new THREE.TorusGeometry(R * 0.5, 0.004, 8, 40).translate(0, at[1], z), c[0], 'bare');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        w.add(stick(V(0, at[1], z), V(Math.sin(a) * R, at[1] + Math.cos(a) * R, z), 0.0036), c[0], 'bare');
        w.add(blob(0.0092, 1, 1, 1, 12, 9).translate(Math.sin(a + PI / 8) * R, at[1] + Math.cos(a + PI / 8) * R, z), '#fff0b0', 'glow');
      }
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU, [x, y, z] = [Math.sin(a) * R, at[1] + Math.cos(a) * R, (z0 + z1) / 2];
      const cabin = h.moving({ ...move, hang: [x, y, z] }), color = c[3 + (i % (c.length - 3))];
      cabin.add(stick(V(x, y, z0 - 0.004), V(x, y, z1 + 0.004), 0.0042), shade(c[2], 0.85), 'bare');
      cabin.add(rbox(0.043, 0.026, 0.042, 0.008).translate(x, y - 0.037, z), color, 'ink', FINE);
      for (const s of [-1, 1]) cabin.add(stick(V(x + s * 0.017, y - 0.027, z), V(x + s * 0.017, y - 0.006, z), 0.0032), shade(color, 0.75), 'bare');
      cabin.add(new THREE.CylinderGeometry(0.007, 0.028, 0.014, 18).translate(x, y - 0.002, z), shade(color, 1.35), 'ink', FINE);
    }
  },
  magiccircle(h, c) {
    // letters of light turning behind the back
    const at: [number, number, number] = [0, 0.53, -0.275], place = (g: THREE.BufferGeometry) => g.translate(...at);
    const outer = h.moving({ way: 'turn', at, axis: [0, 0, 1], rest: 0.045, run: 0.12 }), inner = h.moving({ way: 'turn', at, axis: [0, 0, 1], rest: -0.07, run: -0.2 });
    for (const [r, w] of [[0.372, 0.013], [0.3, 0.006]]) light(outer, [ring(r - w / 2, r + w / 2)], [ring(r - w / 2 - 0.004, r + w / 2 + 0.004)], place, c, 26);
    // (letters of no real tongue)
    const letters: Pt[][][] = [
      [[[-1, -1], [0, 1], [1, -1]], [[-0.5, -0.1], [0.5, -0.1]]], [[[0, -1], [0, 1]], [[-0.8, 0.3], [0, 1], [0.8, 0.3]]], [[[-0.8, 1], [0.8, 1], [-0.8, -1], [0.8, -1]]], [[[-0.7, -1], [-0.7, 1], [0.7, 0.2], [-0.7, 0]]],
      [[[-0.8, 0.9], [0, -0.1], [0.8, 0.9]], [[0, -0.1], [0, -1]]], [[[-0.8, -1], [-0.8, 0.9], [0.8, 0.9], [0.8, -0.2]]],
    ];
    for (let i = 0; i < 12; i++) lit(outer, letters[(i * 5) % 6].map((l) => l.map(([x, y]) => [x * 0.0145, y * 0.0185] as Pt)), 0.0062, (g) => place(g.translate(0, 0.337, 0).rotateZ((i / 12) * TAU)), c);
    // two squares, one turned on the other, a small moon at each corner
    for (const turn of [0, PI / 4]) lit(inner, [Array.from({ length: 5 }, (_, i) => [Math.cos(turn + (i * PI) / 2) * 0.288, Math.sin(turn + (i * PI) / 2) * 0.288] as Pt)], 0.0062, place, c);
    light(inner, [ring(0.196, 0.203)], [ring(0.192, 0.207)], place, c, 18);
    for (let i = 0; i < 8; i++) light(inner, [circle(0, 0.247, 0.0095)], [circle(0, 0.247, 0.0135)], (g) => place(g.rotateZ(((i + 0.5) / 8) * TAU)), c, 6);
    light(inner, [star(0.15, 0.052, 4)], [star(0.163, 0.058, 4)], place, c);
    light(inner, [star(0.1, 0.036, 4)], [star(0.108, 0.04, 4)], (g) => place(g.rotateZ(PI / 4).translate(0, 0, 0)), c);
  },
  swordwings(h, c) {
    // six blades in the air, spread like wings
    const blade = (g: THREE.BufferGeometry, a: number, far: number, z: number) => g.translate(0, far, 0).rotateZ(-a).translate(0, 0.42, z);
    for (const k of [-1, 1]) ([[0.62, 0.17, -0.265], [1.13, 0.15, -0.235], [1.66, 0.13, -0.205]] as const).forEach(([a, far, z], i) => {
      const s = h.moving({ way: 'float', at: [0, 0.42, 0], up: 0.017, often: 0.4, late: i * 0.17 + (k > 0 ? 0.5 : 0) }), put = (g: THREE.BufferGeometry) => blade(g, k * a, far, z);
      const L = 0.3 - i * 0.022, W = 0.024;
      // the blade: two slanting faces on each side
      const g = new THREE.BufferGeometry(), p: number[] = [], [t, y0, y1] = [0.0075, 0.066, 0.066 + L];
      const tri = (...q: readonly (readonly [number, number, number])[]) => q.forEach((v) => p.push(...v));
      for (const s1 of [1, -1]) for (const m of [1, -1]) {
        const e = [m * W, y0, 0] as const, f = [m * W * 0.86, y1 - 0.055, 0] as const, tip = [0, y1, 0] as const, r0 = [0, y0, s1 * t] as const, r1 = [0, y1 - 0.055, s1 * t] as const;
        const quads = [[r0, e, f], [r0, f, r1], [r1, f, tip]] as const;
        for (const [q0, q1, q2] of quads) if (s1 * m > 0) tri(q0, q1, q2); else tri(q0, q2, q1);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.computeVertexNormals();
      s.add(put(g), (v) => (v.clone().sub(V(0, 0.42, z)).applyAxisAngle(V(0, 0, 1), k * a).x > 0 ? c[0] : shade(c[0], 1.4)));
      s.add(put(rbox(0.092, 0.019, 0.022, 0.008).translate(0, 0.06, 0)), c[1], 'ink', FINE);
      s.add(put(new THREE.CylinderGeometry(0.0095, 0.0095, 0.05, 14).translate(0, 0.03, 0)), c[2], 'ink', FINE);
      s.add(put(blob(0.0135, 1, 1, 1, 14, 10).translate(0, 0.002, 0)), c[1], 'ink', FINE);
      for (const m of [1, -1]) s.add(put(blob(0.0085, 1, 1, 0.5, 12, 8).translate(0, 0.06, m * 0.0115)), c[2], 'bare');
    });
  },
  windmill(h, c) {
    // a mill on the back, its sails in the wind
    const z = -0.2;
    h.add(surf(8, 6, (u, v) => {
      const a = (u + 1 / 16) * TAU, r = 0.098 - 0.034 * v;
      return V(Math.sin(a) * r, 0.2 + v * 0.2, z + Math.cos(a) * r * 0.86);
    }), c[0], 'ink', { crease: 0.6 });
    h.add(new THREE.CylinderGeometry(0.106, 0.11, 0.022, 28).scale(1, 1, 0.86).translate(0, 0.205, z), shade(c[0], 0.7));
    h.add(new THREE.CylinderGeometry(0.074, 0.074, 0.014, 26).scale(1, 1, 0.86).translate(0, 0.4, z), shade(c[1], 0.8), 'ink', FINE);
    h.add(new THREE.ConeGeometry(0.076, 0.075, 26).scale(1, 1, 0.86).translate(0, 0.444, z), c[1]);
    // a door, a window with a light in it
    h.add(plate([(() => {
      const s = new THREE.Shape();
      s.moveTo(-0.018, 0);
      s.lineTo(0.018, 0);
      s.lineTo(0.018, 0.032);
      s.absarc(0, 0.032, 0.018, 0, PI, false);
      s.closePath();
      return s;
    })()], 0.01).rotateX(0.13).rotateY(PI).translate(0, 0.217, z - 0.0735), shade(c[1], 0.7), 'ink', FINE);
    h.add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.01, 20).rotateX(PI / 2).translate(0, 0.325, z - 0.066), '#ffe9a0', 'ink', FINE);
    const at: [number, number, number] = [0, 0.405, z - 0.1];
    h.add(stick(V(0, at[1], z - 0.04), V(...at), 0.0095), shade(WOOD, 0.8), 'ink', FINE);
    const w = h.moving({ way: 'turn', at, axis: [0, 0, 1], rest: -0.13, run: -0.7 });
    for (let i = 0; i < 4; i++) {
      const put = (g: THREE.BufferGeometry) => g.rotateX(-0.1).rotateZ((i * TAU) / 4 + 0.4).translate(...at);
      w.add(put(rbox(0.0115, 0.2, 0.0115, 0.004).translate(0, 0.1, 0)), WOOD, 'ink', FINE);
      w.add(put(rbox(0.056, 0.138, 0.006, 0.003).translate(0.03, 0.124, 0)), c[2], 'ink', FINE);
      for (const s of [1, -1]) {
        for (let j = 0; j < 4; j++) w.add(put(new THREE.BoxGeometry(0.055, 0.0045, 0.0018).translate(0.03, 0.074 + j * 0.034, s * 0.0036)), shade(WOOD, 0.86), 'bare');
        w.add(put(new THREE.BoxGeometry(0.0045, 0.136, 0.0018).translate(0.032, 0.124, s * 0.0036)), shade(WOOD, 0.86), 'bare');
      }
    }
    w.add(blob(0.018, 1, 1, 0.7, 16, 12).translate(at[0], at[1], at[2] - 0.004), c[1], 'ink', FINE);
  },
  neonwings(h, c) {
    // bent tubes of light
    const arc = (a: Pt, b: Pt, deep: number): Pt[] => Array.from({ length: 9 }, (_, i) => {
      const t = i / 8, [dx, dy] = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(dx, dy), k = deep * Math.sin(PI * t);
      return [a[0] + dx * t + (dy / l) * k, a[1] + dy * t - (dx / l) * k];
    });
    const lines: [Pt[], number, string][] = [
      [[...arc([0.03, 0.42], [0.2, 0.655], 0.03), ...arc([0.2, 0.655], [0.44, 0.73], -0.03).slice(1)], 0.0115, c[0]],
      [arc([0.44, 0.73], [0.375, 0.545], 0.035), 0.0115, c[0]],
      [arc([0.375, 0.545], [0.29, 0.415], 0.04), 0.0115, c[0]],
      [arc([0.29, 0.415], [0.185, 0.315], 0.04), 0.0115, c[0]],
      [arc([0.185, 0.315], [0.03, 0.35], 0.05), 0.0115, c[0]],
      [[...arc([0.075, 0.42], [0.205, 0.585], 0.02), ...arc([0.205, 0.585], [0.36, 0.655], -0.02).slice(1)], 0.0085, c[1]],
      [arc([0.33, 0.6], [0.17, 0.455], 0.03), 0.0085, c[1]],
      [arc([0.255, 0.475], [0.12, 0.4], 0.03), 0.0085, c[1]],
    ];
    for (const k of [-1, 1]) for (const [pts, r, color] of lines) {
      const way = pts.map(([x, y]) => V(k * x, y, -0.142 - 0.28 * x));
      h.add(cord(way, r * 0.92, false, pts.length), color, 'ink');
      h.add(cord(way, r, false, Math.round(pts.length * 1.4)), color, 'glow');
      for (const e of [way[0], way[way.length - 1]]) h.add(blob(r * 1.02, 1, 1, 1, 14, 10).translate(e.x, e.y, e.z), color, 'glow');
    }
    h.add(rbox(0.075, 0.13, 0.035, 0.014).translate(0, 0.385, -0.142), '#2b2a38');
    h.add(rbox(0.04, 0.012, 0.006, 0.003).translate(0, 0.41, -0.161), c[1], 'glow');
    h.add(rbox(0.04, 0.012, 0.006, 0.003).translate(0, 0.375, -0.161), c[0], 'glow');
  },
  pixelwings(h, c) {
    // out of an old game
    const u = 0.0315;
    // (out: away from the back; the character's right wing is the left one mirrored, so its near side is the other)
    for (const k of [-1, 1] as const) pixels(h, PIXEL_WING, { a: c[0], b: c[1], c: c[2] }, (x, y, out) => {
      const px = 0.02 + x * u;
      return V(k * px, 0.665 - y * u, -0.145 - 0.22 * px + k * out * 0.012);
    });
  },
  pixelsword(h, c) {
    // the first one every hero finds
    const u = 0.029;
    // (seen from behind it points up to the right)
    pixels(h, PIXEL_SWORD, { a: c[0], b: shade(c[0], 1.55), c: shade(c[1], 1.4), d: c[1], e: c[2] }, (x, y, out) => V((7.5 - x) * u, 0.345 + (7.5 - y) * u, -0.162 - out * 0.015));
  },
  turntable(h, c) {
    // a record that goes round and round
    const [y, z] = [0.335, -0.168];
    h.add(rbox(0.25, 0.205, 0.062, 0.02).translate(0, y, z), c[0]);
    h.add(rbox(0.226, 0.181, 0.008, 0.004).translate(0, y, z - 0.031), shade(c[0], 1.3), 'bare');
    const at: [number, number, number] = [0.028, y, z - 0.04];
    h.add(new THREE.CylinderGeometry(0.0835, 0.0835, 0.008, 44).rotateX(PI / 2).translate(at[0], at[1], at[2] + 0.006), shade(c[2], 0.9), 'ink', FINE);
    const d = h.moving({ way: 'turn', at, axis: [0, 0, 1], rest: 0.5, run: 0.9 });
    d.add(new THREE.CylinderGeometry(0.078, 0.078, 0.006, 44).rotateX(PI / 2).translate(...at), '#26232b', 'bare');
    const face = (g: THREE.BufferGeometry, lift: number) => g.rotateY(PI).translate(at[0], at[1], at[2] - 0.003 - lift);
    for (const r of [0.042, 0.053, 0.064]) d.add(face(new THREE.RingGeometry(r, r + 0.0014, 44), 0.0008), '#4a4654', 'bare');
    for (const a of [0.5, 0.5 + PI]) d.add(face(new THREE.RingGeometry(0.034, 0.075, 10, 1, a, 0.34), 0.0012), '#5d586a', 'bare');
    d.add(face(new THREE.CircleGeometry(0.029, 32), 0.0018), c[1], 'bare');
    d.add(face(new THREE.CircleGeometry(0.029, 16, 0.2, PI * 0.8), 0.0022), shade(c[1], 1.4), 'bare');
    d.add(face(new THREE.CircleGeometry(0.0045, 12), 0.0028), '#ffffff', 'bare');
    // the arm, two knobs
    h.add(blob(0.0165, 1, 1, 0.7, 16, 12).translate(-0.09, y + 0.066, z - 0.04), c[2], 'ink', FINE);
    h.add(cord([V(-0.09, y + 0.066, z - 0.05), V(-0.088, y + 0.01, z - 0.055), V(-0.066, y - 0.034, z - 0.053), V(-0.034, y - 0.05, z - 0.049)], 0.0046, false, 20), c[2], 'ink', FINE);
    h.add(rbox(0.022, 0.015, 0.011, 0.004).rotateZ(-0.5).translate(-0.03, y - 0.051, z - 0.049), c[1], 'ink', FINE);
    for (const dy of [-0.055, -0.078]) h.add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 16).rotateX(PI / 2).translate(-0.096, y + dy, z - 0.038), c[1], 'ink', FINE);
  },
  cuckoo(h, c) {
    // a cuckoo clock: the bird looks out, the pendulum swings
    const [y, z] = [0.36, -0.175], front = z - 0.046;
    const house = poly([[-0.088, -0.09], [0.088, -0.09], [0.088, 0.062], [0, 0.135], [-0.088, 0.062]]);
    h.add(solid([house], 0.092).translate(0, y, z), c[0]);
    for (const k of [-1, 1]) h.add(rbox(0.148, 0.02, 0.118, 0.006).rotateZ(k * -0.69).translate(k * 0.0505, y + 0.106, z - 0.004), c[1]);
    // its dial
    const dial = (g: THREE.BufferGeometry, lift: number) => g.rotateY(PI).translate(0, y - 0.022, front - lift);
    h.add(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 36).rotateX(PI / 2).translate(0, y - 0.022, front - 0.002), shade(c[1], 0.9), 'ink', FINE);
    h.add(dial(new THREE.CircleGeometry(0.0415, 32), 0.0076), '#fff6e2', 'bare');
    for (let i = 0; i < 12; i++) h.add(dial(new THREE.PlaneGeometry(0.0034, i % 3 ? 0.006 : 0.0105).translate(0, 0.034, 0).rotateZ((i / 12) * TAU), 0.0082), '#4a3226', 'bare');
    for (const [a, l, w] of [[-0.95, 0.021, 0.0058], [0.62, 0.031, 0.0044]]) h.add(dial(new THREE.PlaneGeometry(w, l).translate(0, l / 2 - 0.003, 0).rotateZ(a), 0.0088), '#4a3226', 'bare');
    h.add(dial(new THREE.CircleGeometry(0.0052, 14), 0.0094), c[2], 'bare');
    // a leaf at each side, the door, the bird on its perch
    for (const k of [-1, 1]) for (const [dx, dy, a] of [[0.07, 0.036, 0.8], [0.071, -0.078, 2.3]]) h.add(blob(0.018, 0.6, 1.1, 0.35, 14, 10).rotateZ(-k * a).translate(k * dx, y + dy, front - 0.003), '#6a9a4a', 'ink', FINE);
    h.add(new THREE.CylinderGeometry(0.0245, 0.0245, 0.006, 26).rotateX(PI / 2).translate(0, y + 0.0675, front), '#3a2620', 'ink', FINE);
    const bird = h.moving({ way: 'blow', kind: 'end', at: [0, y + 0.066, front], every: 5, axis: [0, 0, -1], far: 0.056 }), bz = front - 0.045;
    bird.add(blob(0.019, 1, 0.98, 1.1, 20, 14).translate(0, y + 0.0665, bz), c[2], 'ink', FINE);
    bird.add(new THREE.ConeGeometry(0.0072, 0.018, 12).rotateX(-PI / 2).translate(0, y + 0.0655, bz - 0.0265), '#ee9a3a', 'ink', { most: 0.003 });
    for (const k of [-1, 1]) {
      bird.add(blob(0.0036, 1, 1, 0.6, 10, 8).translate(k * 0.0088, y + 0.0735, bz - 0.0165), '#241b1c', 'bare');
      bird.add(blob(0.0125, 0.35, 0.8, 1, 12, 8).translate(k * 0.0185, y + 0.063, bz + 0.004), shade(c[2], 0.8), 'bare');
    }
    bird.add(stick(V(0, y + 0.0555, bz + 0.006), V(0, y + 0.0555, front + 0.03), 0.005), shade(c[0], 0.7), 'bare');
    // below: the pendulum and two fir cones on chains
    const s = h.moving({ way: 'swing', at: [0, y - 0.085, z - 0.02], axis: [0, 0, 1], far: 0.36, often: 0.8 });
    s.add(stick(V(0, y - 0.085, z - 0.02), V(0, y - 0.17, z - 0.02), 0.0036), shade(c[0], 0.75), 'bare');
    s.add(new THREE.CylinderGeometry(0.02, 0.02, 0.009, 24).rotateX(PI / 2).translate(0, y - 0.176, z - 0.02), '#f2c14a', 'ink', FINE);
    for (const [k, l] of [[-1, 0.055], [1, 0.082]]) {
      h.add(stick(V(k * 0.05, y - 0.088, z), V(k * 0.05, y - 0.09 - l, z), 0.0026), '#8a7a5a', 'bare');
      h.add(blob(0.0135, 0.85, 1.45, 0.85, 14, 12).translate(k * 0.05, y - 0.106 - l, z), '#8a5a3a', 'ink', FINE);
    }
  },
  paperplanes(h, c) {
    // three of them, round and round
    const thin = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
      const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize().multiplyScalar(0.0016), g = new THREE.BufferGeometry();
      const [p, q] = [[a, b, d].map((v) => v.clone().add(n)), [a, b, d].map((v) => v.clone().sub(n))];
      const list = [p[0], p[1], p[2], q[0], q[2], q[1]];
      for (let i = 0; i < 3; i++) list.push(p[i], q[i], q[(i + 1) % 3], p[i], q[(i + 1) % 3], p[(i + 1) % 3]);
      g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((v) => v.toArray()), 3));
      g.computeVertexNormals();
      return g;
    };
    ([[0.43, 0.62, 0, 0.13], [0.5, 0.44, 2.2, 0.1], [0.46, 0.8, 4.2, 0.115]] as const).forEach(([R, y, th, pace], i) => {
      const round = h.moving({ way: 'turn', at: [0, y, 0], axis: [0, 1, 0], rest: pace, run: pace * 1.5 }), p = round.moving({ way: 'float', at: [0, y, 0], up: 0.035, often: 0.33, late: i * 0.37 });
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.1, th + PI / 2, 0.32, 'YXZ')).setPosition(Math.sin(th) * R, y, Math.cos(th) * R);
      // (in their picture they fly past in a row, seen from behind the figure and from above)
      const [x, up, far, big] = [[0.05, 0.03, 0, 1.25], [-0.13, -0.1, 0.05, 0.95], [-0.08, 0.135, -0.05, 0.8]][i];
      const nose = V(0.8, 0.36, 0.34).normalize(), side = V(-0.25, 0.75, 0.62).cross(nose).normalize();
      round.gather = new THREE.Matrix4().makeRotationY(0.5 - PI).multiply(new THREE.Matrix4().makeBasis(side, nose.clone().cross(side), nose).scale(V(big, big, big)).setPosition(x, 0.6 + up, far)).multiply(m.clone().invert());
      const tip0 = V(0, 0, 0.104), keel = V(0, -0.044, -0.067), color = c[i % c.length];
      for (const k of [-1, 1]) {
        const [mid, tip] = [V(k * 0.008, 0.005, -0.072), V(k * 0.083, 0.022, -0.075)];
        p.add(thin(tip0, k > 0 ? tip : mid, k > 0 ? mid : tip).applyMatrix4(m), k > 0 ? color : shade(color, 0.93), 'ink', { most: 0.0055 });
        p.add(thin(tip0, k > 0 ? mid : keel, k > 0 ? keel : mid).applyMatrix4(m), shade(color, 0.82), 'ink', { most: 0.0055 });
      }
    });
  },
};

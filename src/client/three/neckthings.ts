// Things round the neck that hang, swing and fly. Made in heights from the
// feet, facing +z: the neck is at y 0.45 to 0.49, about 0.1 thick, the front of
// the clothes at about z 0.13.

import * as THREE from 'three';
import { TAU, V, blob, cord, type Hat, join, poly, slab, smooth, type V3 } from './hatkit';
import { surf } from './shapes';
import { type Colors, Horn, PI, rbox, shade, star, woolBall } from './wearkit';

type Maker = (h: Hat, c: Colors) => void;
/** lines on small parts are thin */
const FINE = { most: 0.005 };

/** a ribbon that lies on the collar all the way round */
const collar = (y: number, high: number): THREE.BufferGeometry => {
  const N = 56, rows = [[0.108, -1], [0.121, -1], [0.124, -0.45], [0.124, 0.45], [0.121, 1], [0.108, 1]];
  return surf(N, 5, (u, v) => {
    const [r, k] = rows[Math.round(v * 5)], th = u * TAU;
    return V(Math.sin(th) * r, y + 0.004 * Math.cos(th) + (k * high) / 2, Math.cos(th) * r * 0.9 - 0.011);
  });
};
const RIMS = { rims: [{ start: 56, count: 56, up: 56 }, { start: 56 * 4, count: 56, up: -56 }] };
/** a string from round the neck down to a place in front (t: -1 to 1, from behind round to behind) */
const hung = (t: number, drop: number, out = 0.03): V3 => {
  const th = t * PI, front = Math.max(0, Math.cos(th));
  return V(Math.sin(th) * (0.106 + 0.02 * front) * (1 - 0.35 * front ** 4), 0.484 - drop * front ** 1.6, Math.cos(th) * 0.1 + out * front);
};
const string = (drop: number, out?: number) => Array.from({ length: 48 }, (_, i) => hung((i / 48) * 2 - 1, drop, out));

export const NECK_THINGS: Record<string, Maker> = {
  windscarf(h, c) {
    // the scarf of somebody who is always on the way: both its ends fly
    const roll = (u: number, v: number) => {
      const th = u * TAU, a = -2.7 + v * TAU;
      const along = V(Math.cos(th) * 0.122, -0.01 * Math.sin(th), Math.sin(th) * -0.112), out = V(-along.z, 0, along.x).normalize(), up = V().crossVectors(out, along).normalize();
      return V(Math.sin(th) * 0.122, 0.468 + 0.01 * Math.cos(th), Math.cos(th) * 0.112).addScaledVector(out, Math.cos(a) * 0.036).addScaledVector(up, Math.sin(a) * 0.036);
    };
    h.add(surf(72, 16, roll), c[0], 'ink', { like: surf(72, 10, roll) });
    // two soft folds round it
    for (const v of [0.34, 0.52]) h.add(cord(Array.from({ length: 48 }, (_, i) => roll(i / 48, v + 0.03 * Math.sin((i / 48) * TAU * 3))), 0.0022, true, 96), shade(c[0], 0.8), 'bare');
    h.add(blob(0.041, 1.15, 0.95, 0.85, 22, 16).translate(-0.02, 0.462, -0.134), shade(c[0], 0.92));
    for (const [k, long, x0] of [[-1, 0.6, -0.045], [1, 0.52, 0.02]] as const) {
      const t = h.moving({ way: 'scarf', at: [x0, 0.465, -0.14], long, much: k > 0 ? 1.1 : 0.9 });
      const P = (u: number, v: number, out = 0) => {
        const w = 0.03 + 0.024 * smooth(0, 0.4, v), x = x0 + k * 0.075 * v + (u * 2 - 1) * w;
        return V(x, 0.468 - v * long * 0.66 + 0.012 * Math.sin(v * 7 + k), -0.14 - v * long * 0.74 + 0.012 * Math.sin((u * 2 - 1) * 1.6 + v * 5) - out);
      };
      t.add(slab(6, 34, (u, v) => P(1 - u, 1 - v), 0.014), (p) => {
        const v = (-0.14 - p.z) / (long * 0.74);
        return (v > 0.72 && v < 0.79) || (v > 0.84 && v < 0.91) ? c[1] : c[0];
      });
      // its fringe
      for (let i = 0; i < 5; i++) {
        const a = P(0.1 + i * 0.2, 0.985), b = P(0.1 + i * 0.2, 1.09);
        t.add(new Horn([a.clone().add(V(0, 0, 0.006)), a.clone().lerp(b, 0.5).add(V(0, 0, 0.006)), b.add(V(0, 0, 0.006))], [0.0086, 0.0098, 0.0064], V(1, 0, 0)).geo(10, 6), i % 2 ? c[1] : c[0], 'ink', { most: 0.004 });
      }
    }
  },
  norigae(h, c) {
    // a jewel worn on the front of a hanbok: a knot, jade, a long tassel
    const x = 0.052, top: [number, number, number] = [x, 0.425, 0.128], z = 0.158;
    for (const k of [-1, 1]) h.add(cord([V(x, 0.424, 0.132), V(x + k * 0.017, 0.438, 0.128), V(x + k * 0.0285, 0.428, 0.128), V(x + k * 0.017, 0.416, 0.133)], 0.0046, true, 28), c[0], 'ink', FINE);
    h.add(blob(0.0095, 1, 1, 0.8, 14, 10).translate(x, 0.425, 0.136), shade(c[0], 0.85), 'ink', FINE);
    const s = h.moving({ way: 'swing', at: top, axis: [0, 0, 1], far: 0.075, often: 0.55, kick: 2 });
    s.add(cord([V(x, 0.42, 0.137), V(x, 0.405, 0.15), V(x, 0.388, z)], 0.0036, false, 10), c[0], 'bare');
    // the knot: loops round a middle
    const knot = (g: THREE.BufferGeometry) => g.translate(x, 0.376, z);
    const petals = poly(Array.from({ length: 64 }, (_, i) => {
      const a = (i / 64) * TAU, r = 0.0205 + 0.0068 * Math.cos((a - PI / 4) * 4);
      return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
    }));
    s.add(knot(new THREE.ExtrudeGeometry([petals], { depth: 0.005, bevelEnabled: true, bevelSize: 0.0022, bevelThickness: 0.0022, bevelSegments: 2 }).translate(0, 0, -0.004)), c[0], 'ink', FINE);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + PI / 4;
      s.add(knot(new THREE.CircleGeometry(0.0052, 14).translate(Math.cos(a) * 0.0165, Math.sin(a) * 0.0165, 0.0036)), shade(c[0], 0.68), 'bare');
    }
    s.add(knot(rbox(0.0165, 0.0165, 0.008, 0.003).rotateZ(PI / 4).translate(0, 0, 0.003)), c[2] ?? '#f2c14a', 'bare');
    // the jade: a ring cut like a flower
    const jade = new THREE.Shape(Array.from({ length: 60 }, (_, i) => {
      const a = (i / 60) * TAU, r = 0.029 + 0.0028 * Math.cos(a * 6);
      return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
    }));
    jade.holes.push(new THREE.Path().absarc(0, 0, 0.0095, 0, TAU, true));
    s.add(new THREE.ExtrudeGeometry([jade], { depth: 0.006, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 3, curveSegments: 14 }).translate(x, 0.324, z - 0.004), c[1], 'ink', FINE);
    s.add(blob(0.0055, 1.6, 0.6, 0.3, 12, 8).rotateZ(0.7).translate(x - 0.0135, 0.3385, z + 0.0056), '#ffffff', 'bare');
    s.add(rbox(0.014, 0.014, 0.012, 0.005).translate(x, 0.285, z), c[2] ?? '#f2c14a', 'ink', FINE);
    // the tassel: threads under a tied head
    s.add(surf(20, 12, (u, v) => {
      const t = 1 - v, a = u * TAU, r = (t < 0.12 ? 0.0085 + 0.03 * t : 0.012 + 0.0085 * (t - 0.12)) * (1 + 0.07 * Math.cos(a * 10) * smooth(0.15, 0.4, t));
      return V(x + Math.sin(a) * r, 0.279 - t * 0.105, z + Math.cos(a) * r);
    }), c[0], 'ink', FINE);
    s.add(new THREE.TorusGeometry(0.0118, 0.0028, 8, 24).rotateX(PI / 2).translate(x, 0.265, z), c[2] ?? '#f2c14a', 'bare');
  },
  necktie(h, c) {
    // a striped tie, its blade a little in the wind
    h.add(collar(0.476, 0.022), shade(c[0], 0.86), 'ink', RIMS);
    const front = (y: number) => 0.131 + 0.022 * smooth(0.44, 0.33, y);
    const t = h.moving({ way: 'cape', at: [0, 0.44, 0.13], long: 0.17, much: 0.6 });
    const long = 0.168;
    t.add(slab(6, 24, (u, v) => {
      const s = 1 - v, w = (0.0165 + 0.0185 * smooth(0, 0.8, s)) * (s > 0.875 ? 1 - ((s - 0.875) / 0.125) * 0.97 : 1), y = 0.448 - s * long;
      return V((u * 2 - 1) * w, y, front(y) + 0.008 * (1 - (u * 2 - 1) ** 2));
    }, 0.009), (p) => ((((p.y + p.x * 0.75) * 27) % 1) + 1) % 1 < 0.36 ? c[1] : c[0], 'ink', { crease: 1 });
    const knot = poly([[-0.021, 0.016], [0.021, 0.016], [0.0145, -0.016], [-0.0145, -0.016]]);
    h.add(new THREE.ExtrudeGeometry([knot], { depth: 0.014, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.006, bevelSegments: 3 }).rotateX(-0.12).translate(0, 0.455, 0.1255), shade(c[0], 0.93));
  },
  stethoscope(h, c) {
    // round the neck, ready to listen
    const joint = V(0.004, 0.352, 0.158), side = (k: number) => [V(k * 0.02, 0.487, -0.106), V(k * 0.1, 0.49, -0.055), V(k * 0.121, 0.482, 0.03), V(k * 0.082, 0.442, 0.118), V(k * 0.036, 0.392, 0.148), joint];
    for (const k of [-1, 1]) h.add(cord(k > 0 ? [V(-0.02, 0.487, -0.106), ...side(k)] : side(k).slice(1).reverse().concat([V(-0.02, 0.487, -0.106)]).reverse(), 0.0086, false, 60), c[0], 'ink', FINE);
    h.add(blob(0.0125, 0.9, 1.35, 0.9, 16, 12).translate(joint.x, joint.y - 0.002, joint.z), c[1], 'ink', FINE);
    const s = h.moving({ way: 'swing', at: joint.toArray(), axis: [0, 0, 1], far: 0.08, often: 0.6, kick: 1.8 });
    s.add(cord([joint, V(0.0, 0.325, 0.161), V(0.012, 0.298, 0.163), V(0.024, 0.276, 0.163)], 0.0078, false, 24), c[0], 'ink', FINE);
    const disc = (g: THREE.BufferGeometry) => g.translate(0.03, 0.252, 0.166);
    s.add(disc(new THREE.CylinderGeometry(0.027, 0.0295, 0.013, 32).rotateX(PI / 2)), c[1], 'ink', FINE);
    s.add(disc(new THREE.CircleGeometry(0.02, 30).translate(0, 0, 0.0072)), '#f6f8fa', 'bare');
    s.add(disc(new THREE.RingGeometry(0.02, 0.0225, 30).translate(0, 0, 0.0074)), shade(c[1], 0.72), 'bare');
    s.add(disc(new THREE.CircleGeometry(0.006, 14).scale(1.6, 0.7, 1).rotateZ(0.7).translate(-0.007, 0.008, 0.0078)), '#ffffff', 'bare');
  },
  idcard(h, c) {
    // on the staff: a card with one's own picture on it
    const line = string(0.106, 0.046);
    h.add(cord(line, 0.0058, true, 110), c[0], 'ink', FINE);
    const at = hung(0, 0.106, 0.046), y = at.y, z = at.z + 0.004;
    const s = h.moving({ way: 'swing', at: [0, y, z], axis: [0, 0, 1], far: 0.09, often: 0.62, kick: 1.7 });
    s.add(rbox(0.017, 0.022, 0.009, 0.004).translate(0, y - 0.012, z), '#c4ccd6', 'ink', FINE);
    const card = (g: THREE.BufferGeometry, dx: number, dy: number, lift = 0) => g.translate(dx, y - 0.075 + dy, z + lift);
    s.add(card(rbox(0.079, 0.102, 0.008, 0.0038), 0, 0), '#fffdf8', 'ink', FINE);
    s.add(card(new THREE.BoxGeometry(0.0765, 0.026, 0.002), 0, 0.0365, 0.0042), c[0], 'bare');
    s.add(card(new THREE.BoxGeometry(0.016, 0.004, 0.002), 0, 0.044, 0.0056), '#5a5f6a', 'bare');
    // the picture
    s.add(card(new THREE.BoxGeometry(0.034, 0.038, 0.002), -0.0165, 0.0005, 0.0042), c[1], 'bare');
    s.add(card(new THREE.CircleGeometry(0.0105, 22), -0.0165, 0.0015, 0.0058), '#ffd9b4', 'bare');
    s.add(card(new THREE.CircleGeometry(0.0112, 22, 0.06, PI - 0.12), -0.0165, 0.003, 0.0061), '#6a4230', 'bare');
    for (const k of [-1, 1]) s.add(card(new THREE.CircleGeometry(0.0014, 8), -0.0165 + k * 0.0042, 0.0006, 0.0066), '#2a2320', 'bare');
    s.add(card(new THREE.CircleGeometry(0.0135, 20, 0, PI), -0.0165, -0.0182, 0.0056), shade(c[0], 0.86), 'bare');
    for (const [dy, w] of [[0.011, 0.026], [0.001, 0.021], [-0.009, 0.024]]) s.add(card(new THREE.BoxGeometry(w, 0.004, 0.002), 0.019 - (0.026 - w) / 2, dy, 0.0042), '#9aa3b0', 'bare');
    for (let i = 0; i < 12; i++) s.add(card(new THREE.BoxGeometry(i % 3 ? 0.0022 : 0.0042, 0.012, 0.002), -0.029 + i * 0.0053, -0.0355, 0.0042), '#3a3d46', 'bare');
  },
  neckpillow(h, c) {
    // for long crossings
    const gap = 0.46, at = (t: number) => {
      const th = gap + t * (TAU - gap * 2), back = Math.cos(th);
      return V(Math.sin(th) * 0.126, 0.482 - 0.006 * back, back * 0.112 - 0.004);
    };
    const pts = Array.from({ length: 15 }, (_, i) => at(i / 14));
    const pad = new Horn(pts, pts.map((_, i) => (i === 0 || i === 14 ? 0.024 : i === 1 || i === 13 ? 0.045 : 0.049)), V(0, 1, 0), 1, 0.88);
    h.add(pad.geo(22, 56), c[0]);
    for (const t of [0, 1]) h.add(blob(0.0255, 1, 0.9, 1, 20, 14).applyMatrix4(new THREE.Matrix4().setPosition(at(t))), c[0]);
    // stars all over it
    for (let i = 0; i < 24; i++) {
      const t = 0.05 + ((i * 0.618) % 1) * 0.9, g = new THREE.ShapeGeometry(star(0.0125, 0.006));
      h.add(pad.mount(g, PI + [0, 0.75, -0.6, 1.3][i % 4], t, 0.0012), c[1], 'bare');
    }
    h.add(rbox(0.006, 0.02, 0.0155, 0.002).translate(-0.056, 0.45, 0.142), '#ffffff', 'ink', FINE);
  },
  garlic(h, c) {
    // keeps one sort of guest away
    h.add(cord(string(0.055), 0.005, true, 96), c[1], 'ink', FINE);
    for (let i = -3; i <= 3; i++) {
      const p = hung(i * 0.112, 0.055), big = i % 2 ? 1.12 : 1.32, turn = i * 0.27, drop = i % 2 ? 0.014 : 0.027;
      const put = (g: THREE.BufferGeometry) => g.scale(big, big, big).rotateZ(i * 0.09).rotateY(turn).translate(p.x * 1.06, p.y - drop, p.z + 0.01);
      const bulb = (lift: number, n: number) => surf(n, 16, (u, v) => {
        // fat below, drawn together at its neck
        const a = u * TAU, s = v, r = 0.0275 * Math.sin(PI * Math.min(1, 0.04 + 0.93 * s) ** 0.72) ** 0.9 * (1 - 0.5 * smooth(0.6, 0.95, s)) + 0.004 * smooth(0.8, 1, s);
        const k = 1 + lift * Math.cos(a * 6) * Math.sin(PI * s);
        return V(Math.sin(a) * r * k, -0.021 + s * 0.058, Math.cos(a) * r * k);
      });
      h.add(put(bulb(0.085, 36)), (q) => (q.y > p.y - drop + 0.022 * big ? shade(c[0], 0.9) : c[0]), 'ink', { ...FINE, like: put(bulb(0, 24)) });
      h.add(put(new THREE.CylinderGeometry(0.0042, 0.006, 0.016, 10).translate(0, 0.041, 0)), c[1], 'ink', FINE);
      for (const a of [-0.52, 0.52]) h.add(put(cord(Array.from({ length: 7 }, (_, j) => {
        const s = 0.18 + j * 0.1, r = 0.0275 * Math.sin(PI * (0.04 + 0.93 * s) ** 0.72) ** 0.9 * (1 - 0.5 * smooth(0.6, 0.95, s));
        return V(Math.sin(a) * r * 0.925, -0.021 + s * 0.058, Math.cos(a) * r * 0.925 + 0.0012);
      }), 0.0013, false, 12)), shade(c[2] ?? c[0], 0.78), 'bare');
    }
  },
  popcornpail(h, c) {
    // a pail of popcorn on a strap, some of it already on its way
    h.add(cord(string(0.1, 0.066), 0.0062, true, 110), c[2] ?? c[0], 'ink', FINE);
    const [y, z] = [0.386, 0.186], R = (t: number) => 0.036 + 0.014 * t;
    h.add(surf(48, 6, (u, v) => {
      const a = u * TAU;
      return V(Math.sin(a) * R(v), y - 0.092 + v * 0.092, z + Math.cos(a) * R(v) * 0.86);
    }), (p) => ((Math.floor((Math.atan2(p.x, (p.z - z) / 0.86) / TAU) * 14 + 100.5) % 2) ? c[1] : c[0]), 'ink', { like: new THREE.CylinderGeometry(R(1), R(0), 0.092, 40, 1).scale(1, 1, 0.86).translate(0, y - 0.046, z) });
    h.add(new THREE.CircleGeometry(R(0), 30).rotateX(PI / 2).scale(1, 1, 0.86).translate(0, y - 0.0915, z), shade(c[0], 0.7), 'bare');
    const corn = (r: number) => {
      const bits = [[0, 0.1, 0, 1], [0.75, -0.1, 0.2, 0.72], [-0.7, 0, 0.3, 0.76], [0.1, -0.3, 0.75, 0.7], [0, 0.55, -0.4, 0.68], [0.3, 0.6, 0.35, 0.6]];
      return bits.map(([x, dy, dz, k]) => blob(r * k, 1, 1, 1, 9, 7).translate(x * r, dy * r, dz * r));
    };
    const heap: [number, number, number, number][] = [[0, 0.004, 0, 0.022], [0.027, 0.002, 0.012, 0.0165], [-0.027, 0.001, 0.01, 0.0165], [0.006, 0.001, 0.03, 0.0165], [-0.012, 0.018, 0.012, 0.0165], [0.016, 0.017, 0.01, 0.0155], [0.02, 0.002, -0.022, 0.0165], [-0.022, 0.003, -0.022, 0.016]];
    h.add(woolBall(0.04, 9).scale(1, 0.55, 0.86).translate(0, y + 0.002, z), '#fff4d0');
    heap.forEach(([x, dy, dz, r], i) => corn(r * 0.72).forEach((g) => h.add(g.rotateY(i * 1.3).translate(x, y + dy + 0.012, z + dz), i % 3 ? '#fff8e4' : '#ffe9a8', 'bare')));
    // (some jump out of it, one after the other)
    ([[-0.03, 0.05, 0.012], [0.034, 0.062, 0.02], [0.002, 0.085, 0.006]] as const).forEach(([x, dy, dz], i) => {
      const f = h.moving({ way: 'float', at: [x, y + dy, z + dz], up: 0.02, often: 0.9, turn: 0.5, late: i * 0.33 });
      const g = corn(0.0125);
      f.add(join(g).rotateY(i * 2.1).translate(x, y + dy, z + dz), '#fff8e4', 'ink', { like: blob(0.0178, 1, 1, 1, 18, 14).translate(x, y + dy, z + dz), most: 0.004 });
    });
  },
  dogtags(h, c) {
    // two plates on a chain of beads
    const line = new THREE.CatmullRomCurve3(string(0.115, 0.045), true).getSpacedPoints(74);
    h.add(cord(string(0.115, 0.045), 0.0035, true, 110), shade(c[0], 0.72), 'ink', { most: 0.004 });
    for (const p of line.slice(0, -1)) h.add(blob(0.0056, 1, 1, 1, 7, 5).translate(p.x, p.y, p.z), c[0], 'bare');
    const at = hung(0, 0.115, 0.045), tag = new THREE.Shape();
    tag.absarc(0, 0.021, 0.0205, 0, PI, false);
    tag.absarc(0, -0.021, 0.0205, PI, TAU, false);
    tag.closePath();
    tag.holes.push(new THREE.Path().absarc(0, 0.031, 0.0036, 0, TAU, true));
    for (const [k, turn, z] of [[0, 0.24, -0.002], [1, -0.17, 0.0095]] as const) {
      const s = h.moving({ way: 'swing', at: [0, at.y, at.z], axis: [0, 0, 1], far: 0.1, often: 0.62 + k * 0.13, late: k * 0.4, kick: 2.2 });
      const put = (g: THREE.BufferGeometry) => g.translate(0, -0.038, 0).rotateZ(turn).translate(0, at.y, at.z + z);
      s.add(put(new THREE.ExtrudeGeometry([tag], { depth: 0.004, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0016, bevelSegments: 2, curveSegments: 12 }).translate(0, 0, -0.002)), k ? c[1] : shade(c[1], 0.8), 'ink', FINE);
      if (k) for (const [dy, w] of [[0.013, 0.024], [0.003, 0.018], [-0.007, 0.022], [-0.017, 0.013]]) s.add(put(new THREE.BoxGeometry(w, 0.0042, 0.0015).translate((w - 0.024) / 2, dy, 0.0042)), shade(c[1], 0.62), 'bare');
    }
  },
  lightstring(h, c) {
    // small lamps on a wire; every other one is lit
    const N = 14, wire = (t: number) => {
      // (close under the head, outside of any collar)
      const th = t * PI, front = Math.max(0, Math.cos(th)), dip = 0.007 * Math.abs(Math.sin(t * N * PI * 0.5));
      return V(Math.sin(th) * 0.133 * (1 - 0.18 * front ** 4), 0.472 - 0.054 * front ** 1.6 - dip, Math.cos(th) * 0.128 + 0.018 * front - 0.004);
    };
    h.add(cord(Array.from({ length: 84 }, (_, i) => wire((i / 84) * 2 - 1)), 0.0042, true, 168), c[4] ?? '#3f6a4a', 'ink', { most: 0.0042 });
    const turns = [0, 1].map((nth) => h.moving({ way: 'show', nth, of: 2, every: 0.8 }));
    for (let i = 0; i < N; i++) {
      const t = ((i + 0.5) / N) * 2 - 1, p = wire(t), color = c[i % 4], th = t * PI;
      const put = (g: THREE.BufferGeometry) => g.rotateX(-0.2).rotateY(th).translate(p.x + Math.sin(th) * 0.004, p.y, p.z + Math.cos(th) * 0.004);
      h.add(put(new THREE.CylinderGeometry(0.0062, 0.0072, 0.011, 12).translate(0, -0.004, 0)), '#3c4048', 'ink', { most: 0.004 });
      h.add(put(blob(0.0125, 0.9, 1.35, 0.9, 12, 9).translate(0, -0.0235, 0)), shade(color, 0.74), 'ink', { most: 0.0045 });
      turns[i % 2].add(put(blob(0.0132, 0.9, 1.35, 0.9, 12, 9).translate(0, -0.0235, 0)), color, 'glow');
      turns[i % 2].add(put(blob(0.0062, 0.9, 1.5, 0.6, 12, 8).translate(0, -0.0235, 0.0085)), '#fffbe8', 'glow');
    }
  },
};

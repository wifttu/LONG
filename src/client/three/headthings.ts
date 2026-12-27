// Things on the head that are no hats: ears, horns and feelers on a hairband,
// pins and flowers, wigs, and what floats over it. All of it is drawn round the
// ball that stands for the head (its radius is 1, it faces +z and stands
// straight), over the hair; most of it moves (moving.ts).

import * as THREE from 'three';
import {
  Crown, SEG, TAU, V, band, blob, circle, cord, crownOf, curved, domePts, heart, type Hat, hug, plate, poly, rimR, roundedStar, slab, smooth, type V3, visor,
} from './hatkit';
import { lined } from './ink';
import { surf } from './shapes';
import { type Colors, GOLD, Horn, PI, rbox, shade, star } from './wearkit';

type Maker = (h: Hat, c: Colors, E: number) => void;

// ---------------------------------------------------------------- on a hairband

/** how far off the middle of the head a hairband lies, and how far in front of it */
const BAND = 1.13;
const FRONT = 0.07;
/** a hairband over the hair, from ear to ear */
function hairband(h: Hat, color: string, wide = 0.05) {
  h.add(slab(48, 3, (u, v) => {
    const a = -0.06 + u * (PI + 0.12);
    return V(Math.cos(a) * BAND, Math.sin(a) * (BAND + 0.005), FRONT + (v * 2 - 1) * wide);
  }, 0.045), color, 'ink', { most: 0.03 });
}
/** to a place on the hairband, `a` from the top of the head to one side (k: 1 the character's left), standing straight up from it */
const onBand = (k: number, a: number, up = 0) => new THREE.Matrix4().makeRotationZ(-k * a).premultiply(new THREE.Matrix4().makeTranslation(k * Math.sin(a) * (BAND - 0.03 + up), Math.cos(a) * (BAND - 0.03 + up), FRONT));
/** a part on the hairband that swings a little about its foot */
const twitch = (h: Hat, k: number, a: number, how: { far: number; often?: number; kick?: number; lean?: number }) => h.moving({ way: 'swing', at: V(0, 0, 0).applyMatrix4(onBand(k, a)).toArray(), axis: [k * 0.35, 0, 1], late: k > 0 ? 0.18 : 0, ...how });

/** a pointed or a long ear: the way it goes, how wide it is along that, and how flat; its inside and tip in other colours */
function ear(h: Hat, m: THREE.Matrix4, pts: V3[], wide: number[], flat: number, c: { fur: string; in: string; tip?: string; from?: number; wide?: number; high?: number }) {
  const horn = new Horn(pts, wide, V(0, 0, 1), 1, flat);
  const line = Array.from({ length: 41 }, (_, i) => horn.at(i / 40).c);
  const back = m.clone().invert();
  h.add(horn.geo(26, 22).applyMatrix4(m), c.tip ? (p) => {
    const q = p.clone().applyMatrix4(back);
    let best = 0, d = Infinity;
    line.forEach((o, i) => {
      const e = o.distanceToSquared(q);
      if (e < d) [best, d] = [i / 40, e];
    });
    return best > (c.from ?? 0.7) + 0.05 * Math.cos(q.x * 40) ? c.tip! : c.fur;
  } : c.fur);
  h.add(surf(12, 14, (u, v) => {
    const t = 0.1 + v * (c.high ?? 0.76), k = Math.sin(PI * Math.min(1, 0.32 + v * 0.68)) ** 0.5;
    return horn.point(PI / 2 + (u - 0.5) * (c.wide ?? 2.1) * k, t, 0.014);
  }, false).applyMatrix4(m), c.in, 'bare');
}

/** the shape of a heart or a star with soft edges, about the origin */
const puffed = (s: THREE.Shape, depth: number, soft: number) => new THREE.ExtrudeGeometry([s], { depth: depth - soft * 2, bevelEnabled: true, bevelSize: soft, bevelThickness: soft, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -(depth - soft * 2) / 2);
const heartShape = (size: number) => heart(0, -size * 0.14, size, -PI / 2);

/** two feelers on springs, with something at their ends */
function feelers(h: Hat, c: Colors, top: (k: number) => [THREE.BufferGeometry, string]) {
  hairband(h, c[1], 0.042);
  for (const k of [-1, 1]) {
    const m = onBand(k, 0.44), s = twitch(h, k, 0.44, { far: 0.13, often: 1.25, kick: 1, lean: -0.1 });
    s.add(blob(0.075, 1, 0.8, 1, 14, 10).applyMatrix4(m), c[1], 'ink', { most: 0.03 });
    const coil = Array.from({ length: 61 }, (_, i) => V(Math.cos(i * 0.7) * 0.055, 0.03 + (i / 60) * 0.42, Math.sin(i * 0.7) * 0.055));
    s.add(cord(coil, 0.019, false, 200).applyMatrix4(m), '#6d7480', 'bare');
    const [geo, color] = top(k);
    s.add(geo.translate(0, 0.64, 0).applyMatrix4(m), color);
  }
}

const ON_BANDS: Record<string, Maker> = {
  catears(h, c) {
    hairband(h, c[2]);
    for (const k of [-1, 1]) ear(twitch(h, k, 0.6, { far: 0.06, often: 0.4, kick: 0.8 }), onBand(k, 0.6), [V(0, -0.12, 0), V(0, 0.18, 0), V(k * 0.02, 0.42, 0), V(k * 0.05, 0.66, 0)], [0.36, 0.33, 0.2, 0.012], 0.42, { fur: c[0], in: c[1] });
  },
  bunnyears(h, c) {
    // one of them is bent
    hairband(h, c[2]);
    for (const k of [-1, 1]) {
      const ways = k > 0 ? [V(0, -0.12, 0), V(0, 0.3, 0), V(0.05, 0.62, 0.01), V(0.24, 0.84, 0.04), V(0.52, 0.86, 0.08), V(0.8, 0.7, 0.12)] : [V(0, -0.12, 0), V(0, 0.3, 0), V(-0.01, 0.65, 0), V(-0.04, 0.96, 0), V(-0.08, 1.24, 0)];
      ear(twitch(h, k, 0.36, { far: 0.07, often: 0.5, kick: 1.6, lean: -0.12 }), onBand(k, 0.36), ways, k > 0 ? [0.15, 0.2, 0.225, 0.215, 0.175, 0.02] : [0.15, 0.2, 0.225, 0.19, 0.02], 0.48, { fur: c[0], in: c[1] });
    }
  },
  foxears(h, c) {
    hairband(h, c[3] ?? c[2]);
    for (const k of [-1, 1]) ear(twitch(h, k, 0.62, { far: 0.06, often: 0.45, kick: 0.8 }), onBand(k, 0.62), [V(0, -0.14, 0), V(k * -0.01, 0.2, 0), V(k * 0.01, 0.5, 0), V(k * 0.07, 0.86, 0)], [0.42, 0.4, 0.26, 0.012], 0.4, { fur: c[0], in: c[1], tip: c[2], from: 0.6, wide: 1.6, high: 0.6 });
  },
  bearears(h, c) {
    hairband(h, c[2]);
    for (const k of [-1, 1]) {
      const m = onBand(k, 0.66), s = twitch(h, k, 0.66, { far: 0.05, often: 0.4, kick: 0.8 });
      s.add(blob(0.31, 1, 0.98, 0.52, 28, 20).translate(0, 0.2, 0).applyMatrix4(m), c[0]);
      s.add(blob(0.2, 1, 0.98, 0.3, 24, 16).translate(0, 0.21, 0.12).applyMatrix4(m), c[1], 'bare');
    }
  },
  frogeyes(h, c) {
    // two great eyes, a little crossed
    hairband(h, c[1]);
    for (const k of [-1, 1]) {
      const s = twitch(h, k, 0.46, { far: 0.05, often: 0.7, kick: 1.2 }), m = onBand(k, 0.46);
      const at = V(0, 0.2, 0).applyMatrix4(m), put = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(at.x + x, at.y + y, at.z + z);
      s.add(put(blob(0.34, 1, 0.98, 0.9, 28, 20), 0, 0, 0), c[0]);
      s.add(put(blob(0.25, 1, 1, 0.5, 26, 18), 0, 0.02, 0.2), '#fffdf4', 'bare');
      s.add(put(blob(0.14, 0.95, 1.12, 0.4, 22, 16), k * -0.045, 0.01, 0.285), '#2a2320', 'bare');
      s.add(put(blob(0.05, 1, 1, 0.3, 12, 8), k * -0.045 - 0.045, 0.075, 0.335), '#ffffff', 'bare');
    }
  },
  imphorns(h, c) {
    hairband(h, c[1]);
    for (const k of [-1, 1]) {
      const horn = new Horn([V(0, -0.08, 0), V(k * 0.05, 0.16, 0), V(k * 0.06, 0.36, 0), V(k * -0.03, 0.58, 0)], [0.17, 0.15, 0.09, 0.004], V(0, 0, 1)), m = onBand(k, 0.5);
      h.add(horn.geo(20, 20).applyMatrix4(m), c[0]);
      // two rings round it
      for (const t of [0.24, 0.42]) h.add(cord(Array.from({ length: 20 }, (_, i) => horn.point((i / 20) * TAU, t, 0.002)), 0.017, true, 60).applyMatrix4(m), shade(c[0], 0.72), 'bare');
      h.add(surf(5, 8, (u, v) => horn.point(PI * 0.62 + (u - 0.5) * 0.4, 0.5 + v * 0.3, 0.006), false).applyMatrix4(m), shade(c[0], 1.5), 'bare');
    }
  },
  hearthop: (h, c) => feelers(h, c, () => [puffed(heartShape(0.205), 0.17, 0.05), c[0]]),
  starhop: (h, c) => feelers(h, c, (k) => [puffed(roundedStar(0.23, 0.125), 0.15, 0.045).rotateZ(k * 0.16), c[0]]),
  sprout(h, c) {
    // a sprout that grew on the head: it nods
    const s = h.moving({ way: 'swing', at: [0, 1.02, 0.1], axis: [0.35, 0, 1], far: 0.11, often: 0.7, kick: 1.2, lean: -0.08 });
    s.add(new Horn([V(0, 0.98, 0.1), V(0.03, 1.16, 0.1), V(0, 1.36, 0.1)], [0.045, 0.035, 0.04], V(0, 0, 1)).geo(12, 10), shade(c[1], 0.95), 'ink', { most: 0.03 });
    for (const k of [-1, 1]) {
      const leaf = (u: number, v: number, thick = 0) => {
        const w = Math.sin(PI * Math.min(1, v * 0.96 + 0.02)) ** 0.62 * (1 - 0.2 * v), x = u * 2 - 1;
        // (out to the side in a bow, its two halves folded up a little)
        const l = v * 0.62;
        return V(k * (l - 0.05 * v * v), 1.36 + 0.3 * Math.sin(v * 2.1) - 0.1 * v * v + 0.05 * Math.abs(x) * w - k * x * 0.17 * w - thick * (1 - x * x) * w, 0.1 + k * x * 0.19 * w - thick * 0.6 * (1 - x * x) * w);
      };
      s.add(slab(8, 14, (u, v) => leaf(u, v), 0, false, (u, v) => leaf(u, v, 0.045)), k > 0 ? c[0] : shade(c[0], 0.93), 'ink', { most: 0.03 });
      s.add(cord(Array.from({ length: 9 }, (_, i) => leaf(0.5, 0.05 + i * 0.1).add(V(0, 0.008, 0))), 0.014), shade(c[1], 0.9), 'bare');
    }
    if (c[2]) s.add(blob(0.085, 1, 1, 1, 18, 14).translate(0, 1.42, 0.1), c[2], 'ink', { most: 0.03 });
  },
  earflower(h, c) {
    // a big flower over the ear
    const m = new THREE.Matrix4().makeRotationY(-0.62).multiply(new THREE.Matrix4().makeRotationX(-0.36)).premultiply(new THREE.Matrix4().makeTranslation(-0.84, 0.52, 0.66)), back = m.clone().invert();
    for (const [a, l] of [[2.5, 0.44], [-2.2, 0.4]]) {
      const leaf = (u: number, v: number, thick = 0) => V((u * 2 - 1) * 0.15 * Math.sin(PI * Math.min(1, v * 0.97 + 0.02)) ** 0.7, v * l, -0.06 - 0.1 * v * v - thick);
      h.add(slab(6, 10, (u, v) => leaf(u, v), 0.025).rotateZ(a).applyMatrix4(m), i5(c), 'ink', { most: 0.03 });
    }
    for (let i = 0; i < 5; i++) {
      const petal = (u: number, v: number) => {
        const x = u * 2 - 1, w = (0.06 + 0.165 * smooth(0, 0.75, v)) * (v > 0.8 ? Math.sqrt(Math.max(0, 1 - ((v - 0.8) / 0.22) ** 2)) : 1);
        return V(x * w, 0.02 + v * 0.38, 0.03 + 0.12 * v ** 1.4 - 0.05 * x * x + 0.018 * Math.cos(x * 9) * v);
      };
      h.add(slab(12, 10, petal, 0.03).rotateZ((i / 5) * TAU).applyMatrix4(m), (p) => (p.clone().applyMatrix4(back).setZ(0).length() < 0.135 ? c[1] : i % 2 ? c[0] : shade(c[0], 0.95)), 'ink', { most: 0.022 });
    }
    h.add(new Horn([V(0, 0, 0.02), V(0.02, 0.03, 0.18), V(0.03, 0.09, 0.32)], [0.03, 0.026, 0.03], V(0, 1, 0)).geo(10, 10).applyMatrix4(m), c[2], 'ink', { most: 0.03 });
    for (let i = 0; i < 7; i++) h.add(blob(0.022, 1, 1, 1, 8, 6).translate(0.03 + Math.cos(i * 0.9) * 0.05, 0.08 + Math.sin(i * 0.9) * 0.05, 0.31 - (i % 3) * 0.045).applyMatrix4(m), shade(c[2], 1.35), 'bare');
  },
  hairfly(h, c) {
    // two butterflies resting in the hair: they open and shut their wings
    for (const [x, y, z, turn, lean, size, k] of [[-0.66, 0.84, 0.52, -0.5, -0.6, 1.2, 1], [-0.98, 0.42, 0.44, -0.85, -0.2, 0.75, 0]] as const) {
      const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, turn, 0.4, 'YXZ')), V(size, size, size));
      const [root, up] = [V(0, 0, 0.03).applyMatrix4(m), V(0, 1, 0).transformDirection(m)];
      for (const s of [-1, 1]) {
        const w = h.moving({ way: 'swing', at: root.toArray(), axis: up.toArray(), far: s * 0.42, often: 0.55 + 0.2 * k, kick: 0.4 });
        const put = (g: THREE.BufferGeometry) => g.rotateY(-s * 0.55).translate(0, 0, 0.03).applyMatrix4(m);
        const upper = poly(bezier([[s * 0.02, 0.02], [s * 0.08, 0.3], [s * 0.36, 0.42], [s * 0.42, 0.24], [s * 0.42, 0.06], [s * 0.18, 0], [s * 0.02, 0]], s));
        const lower = poly(bezier([[s * 0.02, 0.01], [s * 0.16, 0.02], [s * 0.34, -0.06], [s * 0.3, -0.2], [s * 0.22, -0.32], [s * 0.06, -0.2], [s * 0.02, -0.04]], s));
        w.add(put(new THREE.ExtrudeGeometry([lower], { depth: 0.012, bevelEnabled: false })), c[1], 'ink', { most: 0.025 });
        w.add(put(new THREE.ExtrudeGeometry([upper], { depth: 0.012, bevelEnabled: false }).translate(0, 0, 0.006)), c[0], 'ink', { most: 0.025 });
        for (const [a, b, r, zz] of [[0.27, 0.22, 0.05, 0.0195], [0.19, 0.1, 0.03, 0.0195], [0.2, -0.13, 0.036, 0.0135]]) w.add(put(new THREE.ShapeGeometry([circle(s * a, b, r)], 8).translate(0, 0, zz)), c[2], 'bare');
      }
      h.add(blob(0.036, 1, 3.4, 1, 12, 12).translate(0, 0, 0.05).applyMatrix4(m), '#3a2f33', 'bare');
      for (const s of [-1, 1]) h.add(cord([V(0, 0.1, 0.06), V(s * 0.04, 0.2, 0.09), V(s * 0.09, 0.26, 0.09)], 0.009).applyMatrix4(m), '#3a2f33', 'bare');
    }
  },
  arrowband(h, c) {
    // an arrow that seems to go right through the head: only a hairband
    hairband(h, c[1], 0.04);
    const m = new THREE.Matrix4().makeRotationZ(0.2).premultiply(new THREE.Matrix4().makeTranslation(0, 0.42, FRONT));
    for (const k of [-1, 1]) h.add(new THREE.CylinderGeometry(0.045, 0.045, 0.75, 14).rotateZ(PI / 2).translate(k * 1.32, 0, 0).applyMatrix4(m), '#c9975a');
    h.add(new THREE.ConeGeometry(0.17, 0.36, 4).scale(1, 1, 0.42).rotateZ(-PI / 2).translate(1.84, 0, 0).applyMatrix4(m), '#c4ccd6');
    for (let i = 0; i < 3; i++) {
      const vane = poly([[-1.3, 0.03], [-1.72, 0.03], [-1.86, 0.19], [-1.42, 0.19]]);
      h.add(new THREE.ExtrudeGeometry([vane], { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015).rotateX(PI / 2 + (i / 3) * TAU).applyMatrix4(m), i ? c[0] : shade(c[0], 1.4), 'ink', { most: 0.03 });
    }
  },
  mirror(h, c) {
    // a doctor's round mirror on its band
    const ring = new Crown([[1.062, 0.2], [1.035, 0.36]]);
    h.add(band(ring, 0, 0.13, 0.02), c[0], 'ink', { most: 0.03 });
    const m = new THREE.Matrix4().makeRotationY(-0.24).multiply(new THREE.Matrix4().makeRotationX(-0.28)).premultiply(new THREE.Matrix4().makeTranslation(-0.3, 0.46, 1.1));
    h.add(new THREE.CylinderGeometry(0.3, 0.27, 0.07, 36).rotateX(PI / 2).applyMatrix4(m), c[1]);
    h.add(new THREE.RingGeometry(0.055, 0.255, 36).translate(0, 0, 0.038).applyMatrix4(m), '#eef5fa', 'bare');
    h.add(new THREE.CircleGeometry(0.06, 20).translate(0, 0, 0.0385).applyMatrix4(m), '#3c4552', 'bare');
    h.add(new THREE.RingGeometry(0.15, 0.2, 14, 1, 1.75, 1.05).translate(0, 0, 0.041).applyMatrix4(m), '#ffffff', 'bare');
    h.add(blob(0.07, 1, 1, 0.7, 14, 10).translate(-0.24, 0.3, 1.07), shade(c[1], 0.8), 'ink', { most: 0.03 });
  },
  fightband(h, c) {
    // a headband tied at the back, its long ends in the wind
    const ring = new Crown([[1.035, 0.22], [1.0, 0.36], [0.95, 0.48]]);
    h.add(band(ring, 0.01, 0.25, 0.02), c[0], 'ink', { most: 0.03 });
    const front = new Crown([[1.062, 0.22], [1.027, 0.36], [0.977, 0.48]]);
    h.add(hug(plate([star(0.115, 0.05)], 0.012), front, 0, 0.13, 0.004), c[1], 'bare');
    for (const k of [-1, 1]) h.add(hug(plate([poly([[-0.17, 0.035], [0.17, 0.035], [0.17, -0.035], [-0.17, -0.035]])], 0.01), front, k * 0.36, 0.13, 0.004), c[1], 'bare');
    h.add(blob(0.115, 1, 0.95, 0.75, 18, 14).translate(0, 0.35, -1.04), shade(c[0], 0.94), 'ink', { most: 0.03 });
    for (const k of [-1, 1]) {
      const tail = h.moving({ way: 'scarf', at: [k * 0.05, 0.33, -1.05], long: 1.25 });
      tail.add(slab(5, 22, (u, v) => {
        const s = 1 - v, w = 0.075 + 0.06 * s;
        return V(k * (0.05 + 0.34 * s) + (0.5 - u) * 2 * w * 0.95, 0.33 - 0.62 * s ** 1.2 + (0.5 - u) * k * 0.1 * s, -1.06 - 0.62 * s ** 0.8 - 0.05 * Math.sin(s * 5));
      }, 0.02), k > 0 ? c[0] : shade(c[0], 0.92), 'ink', { most: 0.03 });
    }
  },
  mohawk(h, c) {
    // a crest of spikes from the forehead to the nape
    const N = 9;
    for (let i = 0; i < N; i++) {
      const a = 0.62 - (i / (N - 1)) * 2.2;
      const long = 0.56 + 0.16 * Math.sin(PI * Math.min(1, (i + 1.4) / N)) - (i > N - 3 ? 0.13 * (i - N + 3) : 0);
      const m = new THREE.Matrix4().makeRotationX(a).multiply(new THREE.Matrix4().makeTranslation(0, 1.0, 0));
      const spike = new Horn([V(0, -0.06, 0), V(0, 0.16, 0), V(0, long * 0.62, -0.03), V(0, long, -0.13)], [0.2, 0.215, 0.13, 0.006], V(0, 0, 1), 0.62, 1);
      const back = m.clone().invert();
      h.add(spike.geo(20, 18).applyMatrix4(m), (p) => (p.clone().applyMatrix4(back).y > long * (0.5 + 0.05 * Math.cos(i * 2)) ? c[1] : c[0]));
    }
  },
};
/** the leaves of a flower (its colours do not say) */
const i5 = (c: Colors) => c[3] ?? '#5f9a4a';
/** points along a closed way of two curves: a start, then twice two handles and an end (s: which way round it goes) */
function bezier(p: [number, number][], s: number): [number, number][] {
  const at = (a: [number, number], b: [number, number], c: [number, number], d: [number, number], t: number): [number, number] => {
    const q = 1 - t, k = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t];
    return [a[0] * k[0] + b[0] * k[1] + c[0] * k[2] + d[0] * k[3], a[1] * k[0] + b[1] * k[1] + c[1] * k[2] + d[1] * k[3]];
  };
  const out: [number, number][] = [];
  for (let i = 0; i < 12; i++) out.push(at(p[0], p[1], p[2], p[3], i / 12));
  for (let i = 0; i <= 12; i++) out.push(at(p[3], p[4], p[5], p[6], i / 12));
  return s > 0 ? out.reverse() : out;
}

// ---------------------------------------------------------------- over the head

/** a cloud of balls, flat underneath, about the origin */
function puffs(h: Hat, list: readonly (readonly [number, number, number, number])[], color: string, low: number) {
  for (const [x, y, z, r] of list) {
    const g = blob(r, 1, 0.94, 0.86, 26, 20).translate(x, y, z), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < low) p.setY(i, low + (p.getY(i) - low) * 0.22);
    g.computeVertexNormals();
    h.add(g, color, 'ink', { round: 'ball' });
  }
}

const OVER: Record<string, Maker> = {
  halo(h, c) {
    const f = h.moving({ way: 'float', at: [0, 1.62, -0.05], up: 0.055, often: 0.32 });
    const ring = (r: number) => new THREE.TorusGeometry(0.62, r, 18, 64).rotateX(PI / 2 - 0.16).translate(0, 1.62, -0.05);
    // (what shines has no line of its own: that of a ring inside it)
    f.add(ring(0.082), c[0]);
    f.add(ring(0.088), c[0], 'glow');
    f.add(new THREE.TorusGeometry(0.62, 0.03, 10, 64).rotateX(PI / 2 - 0.16).translate(0, 1.688, -0.045), c[1], 'glow');
  },
  dizzy(h, c) {
    // hit on the head: stars go round it
    const t = h.moving({ way: 'turn', at: [0, 0, 0], axis: [0.1, 1, 0.06], rest: 0.34, run: 0.6 });
    for (let i = 0; i < 5; i++) {
      const th = (i / 5) * TAU, big = i % 2 === 0;
      t.add(puffed(roundedStar(big ? 0.21 : 0.155, big ? 0.115 : 0.084), big ? 0.2 : 0.15, big ? 0.075 : 0.055).rotateZ(0.3 * Math.cos(i * 2)).rotateY(th).translate(Math.sin(th) * 1.3, 1.02 + 0.09 * Math.cos(i * 2.4), Math.cos(th) * 1.3), big ? c[0] : c[1]);
    }
  },
  aircrown(h, c) {
    // a crown too light for any head, and gems that go round under it
    const f = h.moving({ way: 'float', at: [0, 1.5, 0], up: 0.05, often: 0.28, turn: 0.05 });
    const N = 5, y0 = 1.42, r = (y: number) => 0.5 + (y - y0) * 0.26;
    f.add(slab(N * 16, 8, (u, v) => {
      const th = u * TAU, k = Math.abs(((u * N) % 1) - 0.5) * 2, y = y0 + v * (0.2 + 0.34 * k ** 1.2);
      return V(Math.sin(th) * r(y), y, Math.cos(th) * r(y));
    }, 0.045, true), (p) => (p.y > y0 + 0.36 ? shade(c[0], 1.2) : c[0]));
    const foot = lined(new THREE.CylinderGeometry(r(y0) + 0.045, r(y0) + 0.045, 0.1, SEG, 1, true).translate(0, y0, 0), { rims: [{ start: 0, count: SEG, up: SEG + 1 }, { start: SEG + 1, count: SEG, up: -SEG - 1 }] });
    f.add(new THREE.TorusGeometry(r(y0) + 0.005, 0.052, 12, SEG).rotateX(PI / 2).translate(0, y0, 0), shade(c[0], 0.9), 'ink', { like: foot });
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU, top = y0 + 0.57, half = th + PI / N;
      f.add(blob(0.062, 1, 1, 1, 16, 12).translate(Math.sin(th) * r(top), top, Math.cos(th) * r(top)), shade(c[0], 1.25));
      f.add(new THREE.OctahedronGeometry(0.075).scale(0.8, 1, 0.5).rotateY(half).translate(Math.sin(half) * (r(y0 + 0.13) + 0.02), y0 + 0.13, Math.cos(half) * (r(y0 + 0.13) + 0.02)), c[1], 'trim');
      f.add(blob(0.03, 1, 1, 0.6, 10, 8).rotateY(th).translate(Math.sin(th) * (r(y0) + 0.05), y0 + 0.005, Math.cos(th) * (r(y0) + 0.05)), '#fffdf4', 'bare');
    }
    const t = h.moving({ way: 'turn', at: [0, 1.22, 0], axis: [0, 1, 0], rest: -0.2, run: -0.35 });
    for (let i = 0; i < 3; i++) t.add(new THREE.OctahedronGeometry(0.1).scale(0.8, 1.15, 0.8).translate(Math.sin((i / 3) * TAU) * 0.78, 1.2, Math.cos((i / 3) * TAU) * 0.78), i ? c[1] : shade(c[1], 1.35));
  },
  raincloud(h, c) {
    // a cloud of one's own, half asleep (its rain: wearfx.ts)
    const f = h.moving({ way: 'float', at: [0, 1.75, 0], up: 0.045, often: 0.24 });
    puffs(f, [[-0.42, 1.66, -0.02, 0.26], [0.44, 1.65, -0.02, 0.24], [-0.17, 1.86, -0.04, 0.32], [0.2, 1.8, -0.05, 0.29], [0, 1.68, 0.06, 0.32]], c[0], 1.56);
    const face = (g: THREE.BufferGeometry) => g.translate(0, 1.7, 0.335);
    for (const k of [-1, 1]) {
      f.add(face(cord(Array.from({ length: 7 }, (_, i) => V(k * 0.115 + Math.cos(PI + (i / 6) * PI) * 0.042, 0.03 + Math.sin(PI + (i / 6) * PI) * 0.03, -0.012)), 0.0125, false, 20)), '#4a4650', 'bare');
      f.add(face(blob(0.036, 1, 0.7, 0.3, 12, 8).translate(k * 0.185, -0.03, -0.03)), c[1], 'bare');
    }
    f.add(face(cord([V(-0.025, -0.025, 0), V(0, -0.042, 0.002), V(0.025, -0.025, 0)], 0.011, false, 12)), '#4a4650', 'bare');
  },
  solar(h, c) {
    // a sun with planets going round it, each at its own pace
    const f = h.moving({ way: 'float', at: [0, 1.75, 0], up: 0.04, often: 0.22 });
    f.add(blob(0.28, 1, 1, 1, 30, 22).translate(0, 1.8, 0), c[0]);
    f.add(blob(0.286, 1, 1, 1, 30, 22).translate(0, 1.8, 0), c[0], 'glow');
    f.add(new THREE.RingGeometry(0.17, 0.215, 12, 1, 1.9, 0.9).translate(0, 1.8, 0.287), '#ffffff', 'bare');
    const tilt = V(0.1, 1, 0.44).normalize(), flat = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), tilt);
    ([[0.6, 0.3, 0.11, c[1]], [0.93, 0.19, 0.155, c[2]], [1.28, 0.12, 0.125, c[3]]] as const).forEach(([R, rest, r, color], i) => {
      const put = (g: THREE.BufferGeometry) => g.applyQuaternion(flat).translate(0, 1.8, 0);
      f.add(put(new THREE.TorusGeometry(R, 0.011, 6, 80).rotateX(PI / 2)), '#b9c1d8', 'bare');
      const t = f.moving({ way: 'turn', at: [0, 1.8, 0], axis: tilt.toArray(), rest, run: rest * 1.6 }), th = i * 2.2 + 0.5;
      const at = (g: THREE.BufferGeometry) => put(g.translate(Math.sin(th) * R, 0, Math.cos(th) * R));
      t.add(at(blob(r, 1, 1, 1, 24, 18)), color);
      if (i === 1) t.add(at(new THREE.TorusGeometry(0.235, 0.03, 8, 40).scale(1, 1, 0.35).rotateX(PI / 2 - 0.35)), shade(color, 1.45), 'ink', { most: 0.02 });
      else t.add(at(blob(r * 0.4, 1, 0.5, 0.3, 14, 10).translate(-r * 0.3, r * 0.35, r * 0.86)), shade(color, 1.45), 'bare');
    });
  },
  idea(h, c) {
    // the light goes on
    const f = h.moving({ way: 'float', at: [0, 1.7, 0], up: 0.05, often: 0.35 });
    const turned = (pts: [number, number][], n = 32) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n).translate(0, 1.42, 0);
    const glass: [number, number][] = [[0.1, 0.06], [0.115, 0.12], [0.16, 0.2], [0.225, 0.3], [0.255, 0.4], [0.245, 0.5], [0.2, 0.585], [0.12, 0.64], [0, 0.66]];
    f.add(turned(curved(glass, 3)), c[0]);
    f.add(turned(curved(glass.map(([x, y]) => [x && x + 0.005, y] as [number, number]), 3)), c[0], 'glow');
    f.add(new THREE.RingGeometry(0.15, 0.19, 12, 1, 1.9, 0.9).translate(0, 1.84, 0.262), '#ffffff', 'bare');
    f.add(cord([V(-0.045, 1.6, 0.225), V(-0.06, 1.72, 0.258), V(-0.03, 1.79, 0.268), V(0, 1.735, 0.268), V(0.03, 1.79, 0.268), V(0.06, 1.72, 0.258), V(0.045, 1.6, 0.225)], 0.0135, false, 40), shade(c[0], 0.6), 'bare');
    f.add(turned([[0, -0.1], [0.055, -0.095], [0.075, -0.06], [0.105, -0.03], [0.112, 0.06], [0.1, 0.075]], 28), c[1]);
    for (const y of [-0.005, 0.03]) f.add(new THREE.TorusGeometry(0.112, 0.013, 8, 28).rotateX(PI / 2).translate(0, 1.42 + y, 0), shade(c[1], 0.72), 'bare');
    // its rays come and go
    const rays = f.moving({ way: 'blow', kind: 'breath', at: [0, 1.82, 0], every: 1.7 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 6 - 0.5) * 3.5;
      rays.add(new THREE.CapsuleGeometry(0.026, 0.12, 5, 12).translate(0, 0.43, 0).rotateZ(-a).translate(0, 1.82, 0), c[2] ?? shade(c[0], 1.2), 'ink', { most: 0.02 });
    }
  },
};

// ---------------------------------------------------------------- hats and wigs

const HATS: Record<string, Maker> = {
  propeller(h, c, E) {
    // a cap of coloured panels, and a propeller that turns
    const cr = crownOf(domePts(rimR(0.06, E), E, 1.17, 2.2), 0.06), N = 6;
    h.add(cr.geo(SEG), (p) => c[Math.floor((((Math.atan2(p.x, p.z) / TAU) * N + N + 0.5) % N)) % 3]);
    for (let i = 0; i < N; i++) h.add(cr.seam(((i + 0.5) / N) * TAU, cr.sAt(E + 0.06), cr.length - 0.05, 0.013), '#3a3440', 'bare');
    h.add(band(cr, 0.005, 0.12, 0.016), c[3], 'trim', { rims: [] });
    h.add(visor(rimR(0.05, E), E + 0.05, 0.86, 0.44, 0.2, 0.2), c[3]);
    h.add(new THREE.CylinderGeometry(0.1, 0.13, 0.07, 22).translate(0, 1.19, 0), c[3]);
    h.add(new THREE.CylinderGeometry(0.036, 0.036, 0.26, 14).translate(0, 1.32, 0), '#c4ccd6');
    const t = h.moving({ way: 'turn', at: [0, 1.45, 0], axis: [0, 1, 0], rest: 0.55, run: 3.2 });
    for (const k of [-1, 1]) {
      const blade = (u: number, v: number) => {
        const w = 0.05 + 0.1 * Math.sin(PI * Math.min(1, v * 0.92 + 0.04)) ** 0.8, x = u * 2 - 1;
        return V(k * (0.04 + v * 0.62), 1.45 + x * w * 0.5 * k + 0.012, x * w * k * -1);
      };
      t.add(slab(8, 16, (u, v) => blade(k > 0 ? u : 1 - u, v), 0.032), k > 0 ? c[0] : c[1]);
    }
    t.add(blob(0.075, 1, 0.9, 1, 18, 14).translate(0, 1.46, 0), c[2]);
  },
  ikseon(h, c, E) {
    // a king's cap: low in front, higher behind, with two wings standing up at its back
    const r = rimR(0.045, E);
    const cr = crownOf([[r, E], [r, E + 0.25], [r - 0.03, 0.52], [0.93, 0.72], [0.74, 0.86], [0, 0.93]], 0.045);
    h.add(cr.geo(SEG), c[0]);
    h.add(surf(40, 16, (u, v) => {
      const th = u * TAU, a = v * PI * 0.5, R = Math.cos(a) ** 0.42;
      return V(Math.sin(th) * R * 0.9, 0.4 + 1.02 * Math.sin(a) ** 0.8, -0.3 + Math.cos(th) * R * 0.66);
    }), c[0]);
    h.add(band(cr, 0.005, 0.09, 0.016), c[1], 'trim', { rims: [] });
    for (const k of [-1, 1]) {
      // a wing like a cicada's: broad below, its tip leaning out
      const wing = (grow: number) => poly(Array.from({ length: 40 }, (_, i) => {
        const v = i < 20 ? i / 20 : 2 - i / 20, side = i < 20 ? 1 : -1, w = 0.19 * Math.sin(PI * v ** 0.72) ** 0.75;
        return [(side * w + k * 0.13 * v * v) * grow, (v * 0.86 - 0.36) * grow] as [number, number];
      }));
      const put = (g: THREE.BufferGeometry) => g.rotateX(-0.16).rotateZ(-k * 0.13).translate(k * 0.22, 1.56, -0.92);
      h.add(put(new THREE.ExtrudeGeometry([wing(1)], { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -0.015)), c[0]);
      for (const s of [1, -1]) h.add(put(new THREE.ShapeGeometry([wing(0.74)], 6).applyMatrix4(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : PI)).scale(s, 1, 1).translate(0, 0, s * 0.029)), c[1], 'bare');
    }
  },
  afro(h, c) {
    // a great woolly wig, and the comb left in it
    const R = (th: number, a: number) => {
      const y = Math.sin(a), front = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
      // out of the face and off the neck
      const q = ((front / 1.0) ** 3 + (Math.max(0, y + 0.66) / 0.6) ** 3) ** (1 / 3);
      const m = smooth(0.95, 1.16, q) * smooth(-0.82, -0.5, y);
      return 0.86 + (0.56 + 0.05 * Math.cos(th * 9) * Math.cos(a * 9) * Math.cos(a)) * m;
    };
    const wool = surf(108, 64, (u, v) => {
      const th = u * TAU, a = (v - 0.5) * PI, r = R(th, a);
      return V(Math.sin(th) * Math.cos(a) * r * 1.04, 0.34 + Math.sin(a) * r * 0.96, -0.08 + Math.cos(th) * Math.cos(a) * r);
    });
    h.add(wool, c.length > 2 ? (p) => c[Math.floor((((Math.atan2(p.x, p.y - 0.12) / PI) * 0.5 + 0.5) * c.length)) % c.length] : c[0]);
    const m = new THREE.Matrix4().makeRotationZ(-0.62).premultiply(new THREE.Matrix4().makeTranslation(0.88, 1.25, 0.06));
    h.add(rbox(0.4, 0.34, 0.09, 0.09).translate(0, 0.34, 0).applyMatrix4(m), c.length > 2 ? '#3a3440' : c[1]);
    for (let i = 0; i < 5; i++) h.add(new THREE.CylinderGeometry(0.019, 0.014, 0.34, 8).translate(-0.15 + i * 0.075, 0.05, 0).applyMatrix4(m), c.length > 2 ? '#3a3440' : c[1], 'ink', { most: 0.02 });
  },
  daenggi(h, c) {
    // a long braid with a ribbon at its end, and a flower where the hair parts
    const way = new THREE.CatmullRomCurve3([V(0, -0.3, -1.05), V(0, -0.62, -1.07), V(0, -1.05, -0.96), V(0, -1.6, -0.9), V(0, -2.02, -0.92)]);
    const t = h.moving({ way: 'tail', at: [0, -0.3, -1.05], long: 2.3, much: 0.55 });
    const N = 15;
    for (let i = 0; i < N; i++) {
      const v = i / (N - 1), p = way.getPoint(v), k = i % 2 ? 1 : -1, r = 0.2 - 0.075 * v;
      t.add(blob(r, 1, 0.72, 0.8, 18, 14).rotateZ(k * 0.62).translate(p.x + k * r * 0.42, p.y, p.z), c[0], 'ink', { most: 0.03 });
    }
    // the ribbon: a knot, two wings and two broad ends with gold on them
    const e = way.getPoint(1);
    t.add(blob(0.115, 1, 0.8, 0.95, 16, 12).translate(e.x, e.y - 0.06, e.z), shade(c[1], 0.92), 'ink', { most: 0.03 });
    for (const k of [-1, 1]) {
      const end = (u: number, v: number, out = 0) => {
        const s = 1 - v, w = 0.055 + 0.085 * s;
        return V(e.x + k * (0.03 + 0.1 * s) + (0.5 - u) * 2 * w, e.y - 0.1 - s * 0.66 - (Math.abs(u - 0.5) * 2 - 0.5) * 0.06 * s, e.z - 0.05 - 0.03 * k - 0.04 * Math.sin(s * 3) - out);
      };
      t.add(slab(6, 12, (u, v) => end(u, v), 0.02), k > 0 ? c[1] : shade(c[1], 0.92), 'ink', { most: 0.03 });
      for (const s of [0.42, 0.66]) for (const o of [0, 1]) t.add(surf(6, 5, (u, v) => {
        const a = u * TAU, r = v * 0.052;
        return o ? end(0.5 + Math.cos(a) * r * 3.2, 1 - s + Math.sin(a) * r * 1.5, -0.024) : end(0.5 - Math.cos(a) * r * 3.2, 1 - s + Math.sin(a) * r * 1.5, 0.004);
      }), c[2], 'bare');
    }
    // the flower on its cord
    h.add(slab(40, 2, (u, v) => {
      const a = 0.34 + u * (PI - 0.68);
      return V(Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0.34 + (v * 2 - 1) * 0.018);
    }, 0.02), c[1], 'ink', { most: 0.02 });
    const m = new THREE.Matrix4().makeRotationX(-0.95).premultiply(new THREE.Matrix4().makeTranslation(0, 1.02, 0.5));
    for (let i = 0; i < 6; i++) h.add(blob(0.075, 1, 1, 0.42, 16, 10).translate(Math.cos((i / 6) * TAU) * 0.095, Math.sin((i / 6) * TAU) * 0.095, 0).applyMatrix4(m), i % 2 ? c[1] : c[2], 'ink', { most: 0.025 });
    h.add(blob(0.062, 1, 1, 0.7, 14, 10).translate(0, 0, 0.03).applyMatrix4(m), GOLD, 'trim');
  },
};

/** things drawn over the hair (it stays as it is), and hats and wigs under which it lies flat */
export const HEAD_THINGS: Record<string, Maker> = { ...ON_BANDS, ...OVER };
export const HEAD_HATS: Record<string, Maker> = HATS;

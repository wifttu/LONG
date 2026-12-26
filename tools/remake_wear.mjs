// Makes the wardrobe's special hats and backpacks from their generated originals (one picture each, turned into 3D once).
//
//   node tools/remake_wear.mjs <thing> <original.glb> <out.glb> [picture.png] [--draft]
//
// The result lies in the space of the bone it hangs on: a hat round the head (head bone), a
// backpack on the back (spine bone). What sinks into the head is left out, the rest is thinned
// out and gets a new small picture with the colours of its design. --draft: only laid on the
// player as it is, to see how it sits. The game's files are public/assets/models/wear_<slot>_<id>.glb.

import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { Caster } from './original.mjs';
import { bake, filter, io, lap, shrink, unwrap, weldPlaces, write } from './remake.mjs';

/** the ball that stands for the head under a hat (chibi.ts HAT_HOLD), and how a hat sits on it (hatkit.ts CHIBI_FIT) */
const BALL = { c: [0, 0.23, 0], r: [0.252, 0.2370375, 0.23625] },
  FRONT = 0.3,
  BACK = -0.1;
/** a hat's edge in its own upright space: sin((asin(FRONT) + asin(BACK)) / 2) */
const EDGE = 0.1021;
/** the spine bone's height */
const SPINE = 0.3225;
const mix = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const spin = (a, b, deg) => {
  const t = (deg * Math.PI) / 180;
  return [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
};

const BLACK = ['#0c0806', '#241b1c', 1],
  WHITE = ['#e8e4de', '#fffdf8', 0.9];
/**
 * How each original is laid on the player. `shape`: a spot of the original -> its place: for a hat in its own upright
 * space (the head is a ball of radius 1, the hat's edge at EDGE), for a backpack in the spine bone's space (the wearer's
 * back at z -0.12). `tris` triangles left, `round` how often big round parts are made rounder (above the height `above`),
 * `room` how far outside the head a hat's skin stays at least (`onto`: each spot by itself, not a patch at a time), `lined` up to where a cap's lining is left out, `tip` how
 * much of a hat's tilt it takes, `flat` presses small raised things flat (`press`: those of a colour; `calm`: how often the rest is evened out then, and the colours of what is left alone), `less` leaves small
 * things out that dress.ts makes again (`balls`: where round ones are; how near the nearest is, in its radii; told at the end), `side` the picture's; tones:
 * [colour in the original, colour in its picture, how much of its light and shade stays].
 */
const THINGS = {
  octopus: {
    on: 'head', tris: 3300, round: 2, above: 0.29, room: 1.07, side: 384,
    tones: [['#c22a09', '#ee7462', 0.62], ['#a86a40', '#f6d3bd', 0.7], BLACK, WHITE],
    shape: ([x, y, z]) => {
      z -= 0.02;
      const S = 1.13 / 0.31, r = Math.hypot(x, z), front = (1 + Math.cos(Math.atan2(x, z))) / 2;
      // the arms begin at -0.13: shorter, and lifted off the eyes at the front
      const y0 = -0.125, below = Math.max(0, y0 - y);
      // (the web between the two front arms comes down over the hair)
      const web = 0.09 * smooth(0.36, 0.06, Math.abs(Math.atan2(x, z))) * smooth(0.0, -0.13, y);
      const Y = EDGE + 0.12 + (Math.max(y, y0) - y0) * S * 0.9 - below * S * mix(0.75, 0.36, smooth(0.35, 0.95, front)) - web;
      const R = r < 0.29 ? r : 0.29 + (r - 0.29) * 0.62;
      return [(x / (r || 1)) * R * S, Y, (z / (r || 1)) * R * S];
    },
  },
  lobster: {
    on: 'head', tris: 2800, round: 2, above: 0.12, room: 1.07, lined: 1.1, side: 384,
    tones: [['#c11b05', '#e55742', 0.62], BLACK, WHITE],
    shape: ([x, y, z]) => {
      const S = 1.09 / 0.325, Y = y - 0.17 * z;
      // the cap itself is flat from front to back: rounder; the claws and feelers keep their own
      const deep = mix(1.1 / 0.232, S, Math.max(smooth(0.3, 0.36, Math.abs(x)), smooth(0, 0.1, y)));
      return [x * S, EDGE - 0.06 + (Y + 0.285) * S * 0.94, z * deep];
    },
  },
  salmon: {
    on: 'head', tris: 2600, round: 1, side: 512, tip: 0.6,
    tones: [['#4b6470', '#6fa0a6', 0.75], ['#a3756c', '#f2b3a8', 0.7], ['#b9a694', '#f5e6d2', 0.7], ['#3a0f0d', '#9a4f4b', 0.8], BLACK, WHITE],
    shape: ([x, y, z]) => {
      [z, y] = spin(z, y, -27);
      // the opening is stretched round the head, the jaws and the tail keep their shape
      const o = 0.17, Z = Math.abs(z) < o ? z * 6 : Math.sign(z) * (o * 6 + (Math.abs(z) - o) * 2.5);
      return [(x + 0.02) * 4.9, EDGE + (y + 0.255) * 3.1, Z];
    },
  },
  reindeer: {
    on: 'head', tris: 2800, round: 2, room: 1.07, lined: 1.1, side: 384,
    tones: [['#7c410a', '#b67c4c', 0.62], ['#b3a478', '#f7e8cc', 0.7], ['#9d0201', '#dc4138', 0.7], BLACK, WHITE],
    shape: ([x, y, z]) => {
      const S = 1.1 / 0.358, Y = y - 0.07 * z;
      const deep = mix(1.1 / 0.262, S, Math.max(smooth(0.0, 0.12, y), smooth(0.36, 0.42, Math.abs(x))));
      return [x * S, EDGE - 0.06 + (Y + 0.375) * S * 0.86, z * deep];
    },
  },
  camping: {
    on: 'back', tris: 2400, side: 512,
    tones: [['#5a6420', '#83975a', 0.7], ['#c5832c', '#d29a5e', 0.7], ['#5c2a0e', '#93603a', 0.75], ['#b8932a', '#eebc52', 0.8], BLACK, WHITE],
    shape: ([x, y, z]) => {
      const S = 0.262;
      return [-x * S, 0.352 - SPINE + y * S, -0.202 - z * S * 1.02];
    },
  },
  chest: {
    on: 'back', tris: 2600, side: 512,
    tones: [['#5f2a0a', '#a8714a', 0.8], ['#b08a14', '#f0c24e', 0.8], BLACK, WHITE],
    shape: ([x, y, z]) => {
      const S = 0.49;
      return [-x * S, 0.35 - SPINE + y * S, -0.197 - z * S * 0.84];
    },
  },
  whale: {
    on: 'back', tris: 2000, round: 1, side: 384,
    tones: [['#0244b4', '#5b93cb', 0.65], ['#a39d8c', '#f7f0e2', 0.7], BLACK, WHITE],
    shape: ([x, y, z]) => {
      // the tail curls up over its head
      const z0 = -0.1, yc = 0.03, R = 0.13, s = z0 - z, n = y - yc, most = (118 * Math.PI) / 180;
      if (s > 0) {
        const a = Math.min(s / R, most), rest = Math.max(0, s - most * R);
        y = yc + R - (R - n) * Math.cos(a) + rest * Math.sin(a);
        z = z0 - (R - n) * Math.sin(a) - rest * Math.cos(a);
      }
      return [-x * 0.33, 0.33 - SPINE + y * 0.46, -0.19 - z * 0.26];
    },
  },
  cabin: {
    on: 'back', tris: 3000, side: 512,
    tones: [['#74190a', '#c9523f', 0.75], ['#5f8f08', '#94bd52', 0.75], ['#a5a19a', '#f6f1e8', 0.75], ['#d5c44a', '#ffe28c', 0.8], ['#7a5024', '#b0673f', 0.8], BLACK],
    flat: ([x, y, z]) => {
      // window bars, the door knob, tufts and flowers on the roof
      if (Math.abs(x) > 0.25 && Math.abs(x) < 0.345 && y > -0.31 && y < -0.125 && z > -0.152 && z < 0.137) x = Math.sign(x) * 0.303;
      if (z > 0.28 && Math.hypot(x - 0.012, y + 0.277) < 0.06) z = 0.293;
      const over = y + 0.85 * Math.abs(x) - 0.391;
      if (over > 0 && over < 0.045) y -= over;
      return [x, y, z];
    },
    shape: ([x, y, z]) => {
      const S = 0.29;
      return [-x * S, 0.365 - SPINE + y * S, -0.195 - z * S * 0.66];
    },
  },
  // ---- winter festival (their small additions, like the bell on the elf hat, are in dress.ts)
  elf: {
    on: 'head', tris: 2200, round: 2, room: 1.07, lined: 1.1, side: 384,
    tones: [['#037c02', '#3f8f5f', 0.6], ['#a00303', '#cf3b36', 0.6]],
    shape: ([x, y, z]) => [x * 2.44, EDGE - 0.05 + (y + 0.427) * 1.78, (z - 0.012) * 2.72],
  },
  // (its star too is made in dress.ts)
  tree: {
    on: 'head', tris: 3400, round: 1, room: 1.1, onto: true, lined: 1.1, side: 512,
    // (what is left of a ball's colour round its place turns green)
    tones: [['#0d6404', '#4a9e5c', 0.7], ['#c6b025', '#4a9e5c', 0], ['#7a4a14', '#4a9e5c', 0], ['#a02018', '#4a9e5c', 0], ['#2f66b4', '#4a9e5c', 0]],
    less: ([, y], [, a, b], near) => y > 0.3 || (y > 0.225 && a > -0.07) || near < 0.95 || (near < 1.4 && (a > -0.04 || b < 0.04)),
    balls: [
      [0.127, 0.189, -0.002, 0.033], [-0.132, 0.188, -0.001, 0.032], [-0.076, 0.123, 0.137, 0.038], [-0.09, 0.12, -0.129, 0.042], [0.081, 0.109, -0.135, 0.028],
      [0.088, 0.099, 0.129, 0.03], [0.283, -0.085, 0.003, 0.032], [-0.278, -0.089, 0, 0.045], [0.157, -0.094, -0.186, 0.046], [-0.165, -0.092, 0.172, 0.047],
      [-0.175, -0.095, -0.178, 0.047], [0.183, -0.095, 0.17, 0.04], [0.25, -0.31, -0.202, 0.044], [-0.009, -0.313, -0.285, 0.047], [0.005, -0.313, 0.291, 0.043],
      [-0.245, -0.314, 0.208, 0.045], [0.377, -0.317, 0.004, 0.04], [-0.366, -0.332, -0.001, 0.043], [0.284, -0.33, 0.201, 0.042], [-0.282, -0.367, -0.218, 0.045],
    ],
    shape: ([x, y, z]) => [x * 2.62, EDGE + 0.02 + (y + 0.499) * 2.1, z * 3.25],
  },
  // (only its top hat: the snowman under it is made in dress.ts)
  snowman: {
    on: 'head', tris: 800, round: 1, side: 256,
    tones: [['#232120', '#3f3b3a', 0.7], ['#990a0a', '#cf3b36', 0.7]],
    shape: ([x, y, z]) => {
      const [X, Y] = spin(x * 0.92, (y + 0.215) * 0.98, -9);
      return [X + 0.06, 1.37 + Y, z * 0.92 - 0.02];
    },
  },
  soldier: {
    on: 'head', tris: 3000, round: 1, room: 1.05, side: 512,
    tones: [['#0f0e0e', '#37343c', 0.8], ['#9e7611', '#eebc52', 0.8], ['#a40503', '#cf3b36', 0.7]],
    shape: ([x, y, z]) => {
      const badge = Math.hypot(x, y - 0.018);
      [z, y] = spin(z, y, -14.8);
      // (lower than it is, but the badge stays round and the plume slim)
      const own = z > 0.05 ? Math.max(smooth(0.24, 0.12, badge), smooth(0.14, 0.22, y)) : 0;
      return [x * mix(2.8, 2.0, own), EDGE + 0.33 + (y + 0.38) * 1.9, (z + 0.09) * 2.8];
    },
  },
  sack: {
    on: 'back', tris: 2400, round: 1, side: 512,
    tones: [['#730304', '#cf3b36', 0.65], ['#9e8c7c', '#fbf6ec', 0.7], ['#85551c', '#d9a64a', 0.8]],
    less: ([, y]) => y > 0.24,
    shape: ([x, y, z]) => [-x * 0.34, 0.35 - SPINE + y * 0.34, -0.207 - z * 0.335],
  },
  sled: {
    on: 'back', tris: 1500, round: 1, side: 384,
    tones: [['#981a05', '#d8443a', 0.7], ['#9a6a18', '#e0b070', 0.75], ['#57544d', '#8a8f98', 0.8]],
    shape: ([x, y, z]) => [-x * 0.44, 0.352 - SPINE + y * 0.36, -0.196 - z * 0.36],
  },
  // (its face and its icing are pressed flat and painted over: dress.ts makes them again)
  gingerbread: {
    on: 'back', tris: 1600, round: 1, side: 384,
    tones: [['#b07505', '#c58448', 0.6], ['#8a4401', '#b8763f', 0.6], ['#612301', '#a3663a', 0.6], ['#bcb3a1', '#c58448', 0], ['#1a0c06', '#c58448', 0], ['#a92d1e', '#d8403b', 0.7], ['#459d41', '#55a558', 0.8], ['#c8566a', '#ee86a5', 0.8]],
    press: [['#bcb3a1', 0.09], ['#1a0c06', 0.1]],
    calm: [14, '#a92d1e', '#459d41', '#c8566a'],
    shape: ([x, y, z]) => [-x * 0.33, 0.342 - SPINE + y * 0.34, -0.178 - z * 0.72],
  },
  fireplace: {
    on: 'back', tris: 2200, side: 512,
    tones: [['#742a0a', '#b8583f', 0.8], ['#945b37', '#dcae86', 0.8], ['#d3dbe3', '#f3f8fc', 0.9], ['#cc9c14', '#ffd257', 0.9], ['#be5d08', '#f0893a', 0.9]],
    // (level on the mantel and on the step, straight at its back)
    flat: ([x, y, z]) => [x, y > 0.385 ? 0.395 : y > -0.326 && y < -0.298 ? -0.309 : y, z < -0.15 ? -0.15 + (z + 0.15) * 0.25 : z < -0.12 ? -0.14 : z],
    shape: ([x, y, z]) => [-x * 0.31, 0.337 - SPINE + y * 0.31, -0.174 - z * 0.28],
  },
};

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')),
  draft = process.argv.includes('--draft');
const [name, src, out, png] = args;
const thing = THINGS[name];
if (!thing || !src || !out) {
  console.error(`usage: node tools/remake_wear.mjs <${Object.keys(THINGS).join('|')}> <original.glb> <out.glb> [picture.png] [--draft]`);
  process.exit(1);
}

// ---------------------------------------------------------------- from the original's space to the bone's
const tilt = (Math.asin(FRONT) - Math.asin(BACK)) / 2;
const [ct, st] = [Math.cos(tilt * (thing.tip ?? 1)), Math.sin(tilt * (thing.tip ?? 1))];
/** a hat's own upright space (the head is a ball of radius 1) onto the head, tipped back */
const onHead = ([x, y, z]) => {
  const Y = y * ct + z * st,
    Z = z * ct - y * st;
  return [BALL.c[0] + x * BALL.r[0], BALL.c[1] + Y * BALL.r[1], BALL.c[2] + Z * BALL.r[2]];
};
const inBall = ([x, y, z]) => Math.hypot((x - BALL.c[0]) / BALL.r[0], (y - BALL.c[1]) / BALL.r[1], (z - BALL.c[2]) / BALL.r[2]);
const place = (p) => {
  const q = thing.shape(p);
  return thing.on === 'head' ? onHead(q) : q;
};

const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** [lightness, green-red, blue-yellow], even to the eye */
function lab(c) {
  const [r, g, b] = c.map((v) => lin(v / 255)),
    l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

const root = (await io.readBinary(new Uint8Array(readFileSync(src)))).getRoot(),
  prim = root.listMeshes()[0].listPrimitives()[0],
  P = prim.getAttribute('POSITION').getArray(),
  UV = prim.getAttribute('TEXCOORD_0').getArray(),
  img = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  pos = new Float32Array(P.length);
for (let i = 0; i < P.length; i += 3) pos.set(place([P[i], P[i + 1], P[i + 2]]), i);
let idx = Uint32Array.from(prim.getIndices().getArray());
/** the colour of a corner of the original */
const colourAt = (i) => {
  const { width: w, height: h } = img.info, x = Math.min(w - 1, Math.max(0, Math.floor(UV[i * 2] * w))), y = Math.min(h - 1, Math.max(0, Math.floor(UV[i * 2 + 1] * h)));
  return lab([0, 1, 2].map((k) => img.data[(y * w + x) * 4 + k]));
};
if (thing.onto) {
  const least = thing.room, out = new Uint8Array(pos.length / 3), at = (v) => [0, 1, 2].map((k) => (pos[v * 3 + k] - BALL.c[k]) / BALL.r[k]);
  for (let i = 0; i < out.length; i++) {
    const v = at(i), r = Math.hypot(...v);
    if (r >= least) continue;
    out[i] = 1;
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = BALL.c[k] + (v[k] / (r || 1)) * (least - 0.03 * (1 - r / least)) * BALL.r[k];
  }
  // (and what looks inwards there goes: it would lie right under the outside, and be taken for it)
  const left = [];
  for (let t = 0; t < idx.length; t += 3) {
    const q = [idx[t], idx[t + 1], idx[t + 2]];
    if (q.every((v) => out[v])) {
      const [a, b, c] = q.map(at), u = a.map((v, k) => b[k] - v), w = a.map((v, k) => c[k] - v);
      if ((u[1] * w[2] - u[2] * w[1]) * a[0] + (u[2] * w[0] - u[0] * w[2]) * a[1] + (u[0] * w[1] - u[1] * w[0]) * a[2] <= 0) continue;
    }
    left.push(...q);
  }
  idx = Uint32Array.from(left);
}
else if (thing.room) swell();
if (thing.less) {
  const left = [];
  const gone = (thing.balls ?? []).map(() => [0, 0, 0, 0]);
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]], c = v.map(colourAt), at = [0, 1, 2].map((k) => (P[v[0] * 3 + k] + P[v[1] * 3 + k] + P[v[2] * 3 + k]) / 3);
    const near = (thing.balls ?? []).map((q) => Math.hypot(at[0] - q[0], at[1] - q[1], at[2] - q[2]) / q[3]), d = Math.min(...near, 99), b = near.indexOf(d);
    if (!thing.less(at, [0, 1, 2].map((k) => (c[0][k] + c[1][k] + c[2][k]) / 3), d)) { left.push(...v); continue; }
    if (b >= 0) { for (let k = 0; k < 3; k++) gone[b][k] += (pos[v[0] * 3 + k] + pos[v[1] * 3 + k] + pos[v[2] * 3 + k]) / 3; gone[b][3]++; }
  }
  console.log(`  ${(idx.length - left.length) / 3} triangles left out`);
  // where they were, in a hat's own upright space
  if (thing.balls) console.log('  ' + gone.map(([x, y, z, n]) => {
    const [X, Y, Z] = [x, y, z].map((v, k) => (v / n - BALL.c[k]) / BALL.r[k]);
    return `[${[X, Y * ct - Z * st, Z * ct + Y * st].map((v) => +v.toFixed(3)).join(', ')}]`;
  }).join(', '));
  idx = Uint32Array.from(left);
}
/** Where a hat's outside would sink into the hair it is let out, a whole patch at a time, so its shape stays. */
function swell() {
  const AW = 72, AH = 36, far = new Float64Array(AW * AH), least = thing.room;
  const from = (i) => [0, 1, 2].map((k) => (pos[i + k] - BALL.c[k]) / BALL.r[k]);
  const cell = ([x, y, z], r) => [((Math.atan2(x, z) / Math.PI + 1) / 2) * AW, (Math.acos(y / r) / Math.PI) * AH];
  const put = (v) => { const r = Math.hypot(...v), [a, h] = cell(v, r), i = Math.min(AH - 1, Math.floor(h)) * AW + (Math.floor(a) % AW); if (r < 1.6) far[i] = Math.max(far[i], r); };
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [from(idx[t] * 3), from(idx[t + 1] * 3), from(idx[t + 2] * 3)];
    for (const [u, v] of [[1 / 3, 1 / 3], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8], [0.45, 0.1], [0.1, 0.45], [0.45, 0.45]]) put([0, 1, 2].map((k) => a[k] * (1 - u - v) + b[k] * u + c[k] * v));
  }
  // how much each patch grows, evened out with its neighbours
  let grow = far.map((r) => (r ? Math.max(1, least / r) : 1));
  const most = Math.max(...grow);
  for (let n = 0; n < 3; n++) {
    const g = grow.slice();
    for (let h = 0; h < AH; h++) for (let a = 0; a < AW; a++) {
      let s = 0, w = 0;
      for (let dh = -1; dh <= 1; dh++) for (let da = -1; da <= 1; da++) { const H = h + dh; if (H < 0 || H >= AH) continue; const k = (dh ? 1 : 2) * (da ? 1 : 2); s += g[H * AW + ((a + da + AW) % AW)] * k; w += k; }
      grow[h * AW + a] = Math.max(s / w, far[h * AW + a] ? Math.max(1, (least - 0.03) / far[h * AW + a]) : 1);
    }
  }
  for (let i = 0; i < pos.length; i += 3) {
    const v = from(i), r = Math.hypot(...v);
    if (r > 1.6) continue;
    const [a, h] = cell(v, r), a0 = Math.floor(a - 0.5), h0 = Math.floor(h - 0.5), fa = a - 0.5 - a0, fh = h - 0.5 - h0;
    const at = (x, y) => grow[Math.min(AH - 1, Math.max(0, y)) * AW + ((x + AW) % AW)];
    const f = (at(a0, h0) * (1 - fa) + at(a0 + 1, h0) * fa) * (1 - fh) + (at(a0, h0 + 1) * (1 - fa) + at(a0 + 1, h0 + 1) * fa) * fh;
    for (let k = 0; k < 3; k++) pos[i + k] = BALL.c[k] + v[k] * f * BALL.r[k];
  }
  console.log(`  let out by up to ${((most - 1) * 100).toFixed(0)}%`);
}
if (thing.mirror) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
const o = { pos, uv: Float32Array.from(UV), idx, tex: { data: img.data, w: img.info.width, h: img.info.height } };
const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
lap(`${name}: ${idx.length / 3} triangles, ${lo.map((v) => v.toFixed(3))} to ${hi.map((v) => v.toFixed(3))}`);

// ---------------------------------------------------------------- soft normals of the whole original, by place
const key = (p, i) => `${Math.round(p[i] * 2e4)},${Math.round(p[i + 1] * 2e4)},${Math.round(p[i + 2] * 2e4)}`;
// (small raised things, like a door knob or window bars, are pressed flat: their picture stays)
const smoothed = thing.flat || thing.press ? pos.slice() : pos;
if (thing.flat) for (let i = 0; i < P.length; i += 3) smoothed.set(place(thing.flat([P[i], P[i + 1], P[i + 2]])), i);
if (thing.press) press();
/** What has one of these colours (icing, painted eyes) comes down onto the skin round it, like a sheet held at its edge. */
function press() {
  const { pos: p, idx: I } = weldPlaces(smoothed, idx), N = p.length / 3, of = new Map();
  for (let i = 0; i < N; i++) of.set(key(p, i * 3), i);
  const beside = Array.from({ length: N }, () => new Set());
  for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) { beside[I[f + k]].add(I[f + ((k + 1) % 3)]); beside[I[f + ((k + 1) % 3)]].add(I[f + k]); }
  const wanted = thing.press.map(([c, reach]) => [lab(hex(c)), reach]);
  let on = new Uint8Array(N);
  for (let i = 0; i < P.length / 3; i++) { const q = colourAt(i), w = of.get(key(smoothed, i * 3)); if (w !== undefined && wanted.some(([c, reach]) => Math.hypot((q[0] - c[0]) * 0.6, q[1] - c[1], q[2] - c[2]) < reach)) on[w] = 1; }
  // (and what is right beside it: it comes up there)
  for (let n = 0; n < (thing.beside ?? 2); n++) { const more = on.slice(); for (let i = 0; i < N; i++) if (on[i]) for (const j of beside[i]) more[j] = 1; on = more; }
  const q = Float64Array.from(p), all = [...on.keys()].filter((i) => on[i] && beside[i].size);
  for (let n = 0; n < 400; n++) for (const i of all) for (let k = 0; k < 3; k++) { let sum = 0; for (const j of beside[i]) sum += q[j * 3 + k]; q[i * 3 + k] = sum / beside[i].size; }
  // (then the dents left where it was are evened out, all over but on what has one of the colours to leave)
  const [rounds, ...leave] = thing.calm ?? [0], stay = new Uint8Array(N), still = leave.map((c) => lab(hex(c)));
  for (let i = 0; i < P.length / 3; i++) { const c = colourAt(i), w = of.get(key(smoothed, i * 3)); if (w !== undefined && still.some((s) => Math.hypot((c[0] - s[0]) * 0.6, c[1] - s[1], c[2] - s[2]) < 0.09)) { stay[w] = 1; for (const j of beside[w]) stay[j] = 1; } }
  for (let n = 0; n < rounds * 2; n++) {
    const last = q.slice(), step = n % 2 ? -0.52 : 0.5;
    for (let i = 0; i < N; i++) if (!stay[i] && beside[i].size) for (let k = 0; k < 3; k++) { let sum = 0; for (const j of beside[i]) sum += last[j * 3 + k]; q[i * 3 + k] += step * (sum / beside[i].size - last[i * 3 + k]); }
  }
  for (let i = 0; i < P.length; i += 3) { const w = of.get(key(smoothed, i)); if (w !== undefined && (on[w] || rounds)) for (let k = 0; k < 3; k++) smoothed[i + k] = q[w * 3 + k]; }
  console.log(`  ${all.length} places pressed flat`);
}
const whole = weldPlaces(smoothed, idx), normals = new Map();
{
  const { pos: p, idx: I } = whole, sum = new Float64Array(p.length);
  for (let f = 0; f < I.length; f += 3) {
    const [a, b, c] = [I[f] * 3, I[f + 1] * 3, I[f + 2] * 3], u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) sum[q + k] += n[k];
  }
  for (let i = 0; i < p.length; i += 3) {
    const l = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1;
    normals.set(key(p, i), [sum[i] / l, sum[i + 1] / l, sum[i + 2] / l]);
  }
}
/** what sinks into the head or lies against the back is never seen */
const up = (p) => { const [Y, Z] = [(p[1] - BALL.c[1]) / BALL.r[1], (p[2] - BALL.c[2]) / BALL.r[2]]; return Y * ct - Z * st; };
/** the lining of a cap: it looks at the head, above the cap's edge */
const lining = (c, n) => inBall(c) < (thing.lined ?? 0) && up(c) > EDGE - 0.03 && [0, 1, 2].reduce((s, k) => s + n[k] * (c[k] - BALL.c[k]), 0) < 0;
const seen = (c, n) => (thing.on !== 'head' || (inBall(c) > (thing.sunk ?? 0.96) && !lining(c, n))) && !thing.cut?.(c, n);
const kept = filter(whole, seen);
lap(`  ${kept.idx.length / 3} of ${whole.idx.length / 3} can be seen`);
if (draft) {
  // only laid on the player, to see how it sits
  const n = new Float32Array(pos.length);
  for (let i = 0; i < n.length; i += 3) n.set(normals.get(key(pos, i)) ?? [0, 1, 0], i);
  const { default: S } = await import('sharp'), px = await S(img.data, { raw: { width: img.info.width, height: img.info.height, channels: 4 } }).removeAlpha().raw().toBuffer();
  await write(out, { pos, nor: n, uv: o.uv.map((v, i) => v * (i % 2 ? img.info.height : img.info.width)), idx, W: img.info.width, H: img.info.height }, { rgb: Float32Array.from(px), wt: new Float32Array(img.info.width * img.info.height).fill(1) }, 80, undefined, undefined, { turned: false });
  process.exit(0);
}
let thin = shrink(kept, thing.tris, thing.error ?? 0.02, 0.3),
  nor = new Float32Array(thin.pos.length);
for (let i = 0; i < nor.length; i += 3) nor.set(normals.get(key(thin.pos, i)) ?? [0, 1, 0], i);
for (let n = 0; n < (thing.round ?? 0); n++) round();
/** Big round parts come out with corners: where a long edge would lie well inside the curve it is
 * split, and its middle goes out onto the curve (as its two ends' directions tell). */
function round() {
  const { pos: p, idx: I } = thin, N = p.length / 3, mids = new Map(), P2 = [...p], N2 = [...nor], out = [];
  const at = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mid = (i, j) => {
    const k = i < j ? i * N + j : j * N + i;
    if (mids.has(k)) return mids.get(k);
    const [a, b, na, nb] = [at(p, i), at(p, j), at(nor, i), at(nor, j)], m = a.map((v, k) => (v + b[k]) / 2);
    const da = dot([0, 1, 2].map((k) => m[k] - a[k]), na), db = dot([0, 1, 2].map((k) => m[k] - b[k]), nb);
    const go = [0, 1, 2].map((k) => -0.375 * (da * na[k] + db * nb[k])), far = Math.hypot(...go), turn = dot(na, nb);
    let id = -1;
    // (not across a fold)
    if (far > 0.0016 && turn > 0.55 && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.03 && !(m[1] < thing.above)) {
      const n = [0, 1, 2].map((k) => na[k] + nb[k]), l = Math.hypot(...n);
      id = P2.length / 3;
      P2.push(...m.map((v, k) => v + go[k]));
      N2.push(...n.map((v) => v / l));
    }
    mids.set(k, id);
    return id;
  };
  for (let f = 0; f < I.length; f += 3) {
    let v = [I[f], I[f + 1], I[f + 2]], m = [mid(v[0], v[1]), mid(v[1], v[2]), mid(v[2], v[0])];
    const cut = m.filter((x) => x >= 0).length;
    if (!cut) { out.push(...v); continue; }
    if (cut === 3) { out.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]); continue; }
    // turned so that the first edge is split and (of two) the last is not
    while (!(m[0] >= 0 && m[2] < 0)) { v = [v[1], v[2], v[0]]; m = [m[1], m[2], m[0]]; }
    if (cut === 1) out.push(v[0], m[0], v[2], m[0], v[1], v[2]);
    else out.push(m[0], v[1], m[1], v[0], m[0], m[1], v[0], m[1], v[2]);
  }
  lap(`  rounder: ${I.length / 3} -> ${out.length / 3} triangles`);
  thin = { pos: Float32Array.from(P2), idx: Uint32Array.from(out) };
  nor = Float32Array.from(N2);
}

// ---------------------------------------------------------------- its colours
function rgbOf([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3,
    m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3,
    s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => Math.min(255, Math.max(0, gam(Math.max(0, v)) * 255)));
}
const tones = (thing.tones ?? []).map(([from, to, k]) => [lab(hex(from)), lab(hex(to)), k ?? 0.8]);
/** Each colour moves with the tones it is close to (by hue more than by lightness); light and shade on a part stay. */
function paint(c) {
  if (!tones.length) return c;
  const q = lab(c),
    d = tones.map(([f]) => ((q[1] - f[1]) ** 2 + (q[2] - f[2]) ** 2 + 0.16 * (q[0] - f[0]) ** 2) / (2 * 0.03 ** 2)),
    best = Math.min(...d),
    w = d.map((v) => Math.exp(best - v)),
    all = w.reduce((a, b) => a + b);
  return rgbOf([0, 1, 2].map((k) => tones.reduce((s, [f, to, keep], i) => s + (w[i] / all) * (to[k] + (q[k] - f[k]) * (k ? 0.55 : keep)), 0)));
}

// ---------------------------------------------------------------- a new flat layout that fits the picture
const side = thing.side ?? 384;
let U;
for (let dots = thing.dots ?? 700; ; ) {
  U = unwrap({ pos: thin.pos, nor, idx: thin.idx }, dots, { padding: 4 });
  const big = Math.max(U.W, U.H);
  if (big <= side) break;
  dots *= Math.min(0.97, ((side - 40) / (big - 40)) * 0.99);
}
const caster = new Caster(o);
const baked = bake(U, caster, { paint, ss: 2, reach: [0.002, 0.006, 0.015, 0.04] });
await write(out, U, baked, 86, png, undefined, { turned: false });

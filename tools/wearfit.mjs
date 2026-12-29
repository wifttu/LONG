// What tools/fit_wear.mjs cannot see by itself about the wardrobe's generated originals.
//
// turn: [x, y, z] degrees, first of all.  kind: cap (a hat; the default), hood (round the whole head, open in front),
// ring (sits on the hair), top (only stands on it), set (laid on by hand: s, from, to or ys), pack, wing, face, neck.
// size, w, h, d: bigger, wider, higher, deeper.  x, y, z: moved.  tip: how much of a hat's tilt it takes.
// want: how wide the opening becomes (1: the head).  tall: how high it may be.  less: what is left out (own: only of the
// original).  tones: [a colour of the original, what it becomes], where its picture was read wrong.
// open: sits on the hair as it is (the hair is not pressed flat under it).
// room, lined, sunk: how a hat keeps clear of the head (room 0: not let out; lined 0: the lining seen in its opening stays;
// sunk: how deep in the head its inside may lie and still stay, 1: the skin).
// form: its shape changed a little, in the original's own measures; its colours, and how it sits, are read before.
// level: cut off by a plane ({ at, up }: what is above it stays).  bits: loose pieces shorter than this are left out.
// seen: what can't be seen from outside (a dark inner side) is left out, but for so many rings of triangles round what can
// (or as many as this says for a place on the bone).
// calm: [how often, where (0..1, by its place in the original and its colour)]: small bumps and a ragged end are smoothed.
// kinds for the rest: face (bent round the face), mask (keeps its shape), neck (a ring round the neck), chest (hangs on
// it), bone (given on the bone itself).  bone: the parts from ADD are given on the bone.  flat: made from its picture
// (tools/wearflat.mjs).  mesh: a shape of its own with its own picture.
import { knitted } from './wearnecks.mjs';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** from 0 to 1, softly */
const ease = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

/** A flat ring (a mane, petals) round the player's face: rx, ry: half its hole; wide: how wide the ring becomes; z: where it lies. */
const ringed = ({ rx, ry, y: cy, wide, z: at, d }) => ([x, y, z]) => {
  const [a, b] = [x / rx, (y - cy) / ry], r = Math.hypot(a, b), R = 0.226 + (r - 1) * wide, t = Math.atan2(b, a);
  return [Math.cos(t) * R * 1.03, 0.222 + Math.sin(t) * R * 0.97, at + z * d];
};
/** is it in this slanted hole (picture places, 0 to 1; the turn in radians) */
const hole = (x, y, cx, cy, rx, ry, turn) => { const c = Math.cos(turn), s = Math.sin(turn), [u, v] = [x - cx, y - cy]; return ((u * c + v * s) / rx) ** 2 + ((v * c - u * s) / ry) ** 2 < 1; };
/** what lies further out than z0 bends down round a bow of radius R, by so many degrees */
const fold = ([x, y, z], z0, R, deg) => {
  const s = z - z0, end = (deg * Math.PI) / 180;
  if (s <= 0) return [x, y, z];
  const a = Math.min(end, s / R), rest = Math.max(0, s - end * R);
  return [x, y * Math.cos(a) - R * (1 - Math.cos(a)) - rest * Math.sin(a), z0 + (R + y) * Math.sin(a) + rest * Math.cos(a)];
};
/** The bath towel. OUT: how far out its rim is in the original, by the way round (AROUND, degrees from the front) and the height (HIGH). */
const AROUND = [0, 20, 40, 50, 60, 70, 80, 90, 100, 110, 125, 140, 160, 180], HIGH = [-0.04, -0.1, -0.14, -0.18, -0.22, -0.26, -0.3, -0.34], OUT = [
  [26, 27.5, 33.5, 38, 39, 40, 41, 42, 38, 36, 33, 30, 28, 27],
  [27, 29, 33, 35, 36, 39, 40, 39, 38, 35, 32, 29, 26, 25],
  [25, 27, 31, 33, 35, 38, 39, 39, 37, 34, 31, 27, 24, 23],
  [23, 24, 28, 30, 32, 36, 37, 38, 36, 33, 29, 26, 22, 21],
  [20.5, 21.5, 24, 28, 30, 35, 37, 36, 35, 32, 27, 23, 20, 19],
  [20, 21, 23, 26, 29, 33, 35, 34, 33, 29, 24, 20, 17, 16],
  [20, 21, 23, 25, 28, 31, 33, 31, 29, 25, 20, 16, 14, 13],
  [20, 21, 23, 25, 27, 29, 30, 28, 24, 20, 15, 12, 10.5, 10],
];
const wound = ([sx, sz]) => {
  const at = (l, v) => { let i = 0; while (i < l.length - 2 && (l[1] > l[0] ? v > l[i + 1] : v < l[i + 1])) i++; return [i, clamp((v - l[i]) / (l[i + 1] - l[i]), 0, 1)]; };
  const out = (d, y) => { const [i, s] = at(AROUND, d), [j, t] = at(HIGH, y), row = (n) => OUT[n][i] * (1 - s) + OUT[n][i + 1] * s; return (row(j) * (1 - t) + row(j + 1) * t) / 100; };
  return ([x, y, z]) => {
    const a = Math.abs(Math.atan2(x, z)), d = (a * 180) / Math.PI, r = Math.hypot(x, z), k = Math.hypot(sx * Math.sin(a), sz * Math.cos(a)), bun = ease((Math.abs(x) - 0.345) / 0.05), was = y;
    // its opening closed: the fold above it comes down onto its rim
    const gap = d < 51 ? 0.24 * Math.sqrt(1 - (d / 51) ** 2.3) : 0, high = y - (gap ? -0.037 + 0.05 * ease((d - 38) / 14) + gap : 0.02);
    if (gap ? high > -gap / 2 : high > 0) y -= (gap + (gap ? 0.015 : 0) + Math.min(0.6 * Math.max(0, high), Math.max(0, 0.24 * (1 - (d / 75) ** 2) - gap))) * ease((r - 0.06) / 0.2);
    // its rim as wide as the head all round
    const rim = ease((-0.02 - was) / 0.07) * (1 - bun), end = d < 90 ? -0.21 - 0.08 * ease((d - 50) / 40) : -0.29 - 0.05 * ease((d - 90) / 30);
    let R = r * k;
    R *= 1 + rim * ((1.2 - (0.112 + 0.035 * ease((d - 30) / 20) * ease((115 - d) / 20)) * ease((was - end) / -0.06 + 1)) / (out(d, was) * k) - 1);
    if (R > 1.12) R = 1.12 + (R - 1.12) * (0.6 + 0.4 * bun);
    // its front round, seen from the side: what is over the fold filled out, the fold itself no ledge
    const front = 1 - ease((d - 50) / 30);
    y += 0.07 * front * ease((R - 0.42) / 0.35) * (1 - ease((R - 0.95) / 0.25)) * ease((y - 0.04) / 0.06);
    if (R > 1.16) R -= (R - 1.16) * 0.75 * front;
    // its two buns round, and nearer the head
    const f = R / (r * k || 1), X = Math.abs(x * f), near = X > 0.35 ? 0.35 + (X - 0.35) * 0.8 : X;
    return [Math.sign(x) * near, y + bun * (y - 0.01) * 0.2, z * f + bun * (0.02 - z * f) * 0.4];
  };
};
/** a pendant: how high it is, where its top hangs (from the feet), how far beside its middle */
const hung = (high, y, hang = 0) => ({ kind: 'chest', wide: 0.2, high, y, hang, bone: true, tris: 3600 });

export const FIT = {
  // ---------------------------------------------------------------- hats: turned the wrong way in their originals
  hat_fire: { turn: [0, 180, 0] },
  // (its tail is a piece of its own behind it: the opening is looked for in the cap, and the tail comes up close)
  hat_squirrel: { axis: [0, 0.23], pre: ([x, y, z]) => [x, y, z < 0.003 || y > 0.29 ? z + 0.05 : z] },
  hat_pot: { turn: [0, 200, 0] },
  hat_bonnet: { turn: [0, 180, 0], kind: 'hood', want: 1.1 },
  hat_box: { turn: [0, 90, 0], kind: 'set', s: [3.3, 2.7, 3.3], from: [0, -0.2, 0], to: [0, 0.02, 0] },
  hat_tinpot: { turn: [180, 0, 0], kind: 'set', s: [3.05, 2.5, 3.5], from: [0, -0.24, 0], to: [0, 0.05, 0] },
  hat_coral: { bits: 0.12, turn: [180, 0, 0], kind: 'set', s: [3.1, 2.6, 3.7], from: [0, -0.27, 0], to: [0, 0.12, 0], tones: [['#ae4e08', '#e6aa55'], ['#bb7716', '#f3c565'], ['#b73632', '#ef7b70'], ['#a2365d', '#dd7095'], ['#ab9c93', '#fbf3ea'], ['#cf8f72', '#f9bba4'], ['#c8a02b', '#fbd678']] },
  hat_laurel: { turn: [180, 0, 0], kind: 'set', s: [2.75, 2.5, 3.8], from: [0, -0.32, 0], to: [0, 0.12, 0] },
  hat_jester: { turn: [45, 0, 0] },
  hat_takoyaki: { turn: [64, 0, 0], kind: 'set', s: [2.35, 2.1, 2.4], to: [0, 0, 0], tones: [['#430e01', '#7c3b26'], ['#46630c', '#7fae4c'], ['#c5bb7c', '#fff3cf']] },
  hat_monster: { turn: [25, 0, 0], d: 1.05 },
  hat_rosecrown: { turn: [80, 0, 0], kind: 'ring', open: true, y: -0.26, want: 1, h: 0.72 },
  hat_egg: { turn: [0, 180, 0], kind: 'set', s: [2.45, 2.3, 2.5], from: [0, -0.2, 0], to: [0, 0.1, 0] },

  // ---------------------------------------------------------------- colours the pictures were read wrong for
  hat_tiger: { tones: [['#b76d10', '#f0892f'], ['#934005', '#cd6a2a'], ['#5b381a', '#6b4a34'], ['#ce9518', '#f8a94e'], ['#2b1e14', '#40322c'], ['#926a43', '#a87a54']] },
  hat_hamster: { tones: [['#aa752f', '#dc9f5c'], ['#c59d36', '#efc274'], ['#b99969', '#ecc99c'], ['#cbc0a0', '#fdf0dc']] },
  hat_burger: { tones: [['#592009', '#8c4c30'], ['#b52009', '#e2503e'], ['#8e4209', '#b9683a'], ['#5f8c02', '#7fb33f'], ['#79ae10', '#a6d45a'], ['#c8992a', '#f8c452'], ['#362a05', '#5c4a2c']] },
  hat_watermelon: { tones: [['#308d19', '#5faa4a'], ['#145b0c', '#38783a'], ['#68b732', '#93cc66'], ['#9f2f13', '#e0493f'], ['#7a310b', '#c9503c']] },
  hat_hermit: { tones: [['#b16b4a', '#f3a68e'], ['#ca9770', '#fbdcb8'], ['#dac0a1', '#fdeed6']] },
  hat_chick: { tones: [['#cdb62c', '#ffe16a'], ['#cbc0b6', '#f6ecdc'], ['#b6966b', '#e6caa2']] },
  hat_duck: { tones: [['#d0b411', '#ffd84c'], ['#c62d01', '#e8703a'], ['#c87e17', '#eda83c']] },
  hat_king: { tones: [['#7a0401', '#b3373b'], ['#a50302', '#d8483f'], ['#a67912', '#e2b34d'], ['#c1a820', '#f8d86a'], ['#844504', '#b9793a']] },
  hat_hwagwan: { tones: [['#c50908', '#e2463d'], ['#980503', '#c93a34'], ['#690301', '#a0332f']] },
  hat_hogeon: { tones: [['#0c0a09', '#3a3735'], ['#351c0b', '#4a3630'], ['#854707', '#e08a3c'], ['#b77d12', '#f2a94a']] },
  hat_pizza: { tones: [['#a13807', '#d8573f'], ['#d3c116', '#fbdc62'], ['#ca9f15', '#f6c352'], ['#b8771c', '#dfa058']] },

  // ---------------------------------------------------------------- openings one looks into: dark inside, not the hair (inner)
  hat_robot: { inner: '#3f4a55' },
  hat_witchcat: { inner: '#694b80' },
  hat_angler: { inner: '#5a2f3c' },
  hat_elephant: { inner: '#e3aeb4' },
  hat_gat: { inner: '#56504d' },
  // ---------------------------------------------------------------- helmets and hoods
  // (its rim ends at the chin and is narrower than the shell, so that shoulders, arms and hands show under it: the bar below
  // the opening is pressed together, the opening stays as high as it was; at the back it still goes round the jetpack's tips)
  hat_astronaut: {
    kind: 'set',
    s: [2.7, 1, 2.74],
    to: [0.035, 0, 0.02],
    from: [0, 0, 0],
    ys: [[-0.428, -0.92], [-0.219, -0.5], [0.14, 0.485], [0.426, 1.319]],
    form: ([x, y, z]) => { const t = ease((-0.13 - y) / 0.2); return [x * (1 - 0.12 * t), y, z * (1 - (z < 0 ? 0.05 : 0.12) * t)]; },
    tip: 0.2,
    room: 0,
    lined: 0,
    tris: 3200,
    error: 0.012,
  },
  hat_diver: {
    kind: 'set', s: [3.1, 3, 3.75], from: [0, 0, 0], to: [0, 0, 0], tip: 0.2, room: 0, lined: 0, tris: 3000,
    ys: [[-0.5, -0.96], [-0.3, -0.76], [-0.2, -0.65], [-0.07, -0.5], [0.24, 0.42], [0.38, 1], [0.5, 1.2]],
    // (its collar: narrower, and not so high at the sides)
    form: ([x, y, z]) => {
      const r = Math.hypot(x, z) || 1, rim = ease((-0.205 - y) / 0.015) * ease((r - 0.31) / 0.06), t = Math.max(rim, ease((-0.18 - y) / 0.12));
      return [x * (1 - 0.35 * t), y - 0.08 * rim * (x / r) ** 2, z * (1 - 0.37 * t)];
    },
  },
  hat_ninja: {
    kind: 'set', s: [3.15, 3, 3.25], from: [0, 0, 0.08], to: [0, 0, 0], tip: 0.3, room: 0, lined: 0, sunk: 0.7, tris: 3000,
    ys: [[-0.41, -0.97], [-0.3, -0.82], [-0.06, -0.34], [0.12, 0.2], [0.33, 1.08], [0.41, 1.3]],
    // (its neck: narrower, and wider behind; the edge over the eyes: a little off the forehead)
    form: ([x, y, z]) => {
      const t = ease((-0.22 - y) / 0.1), b = z < 0 ? ease((-0.14 - y) / 0.07) : 0, brow = ease((z - 0.2) / 0.1) * ease((y - 0.02) / 0.03) * ease((0.1 - y) / 0.04);
      return [x * (1 - 0.18 * t), y, z * (1 + 0.22 * b) + 0.012 * brow];
    },
  },
  hat_gumiho: {
    kind: 'set', s: [4.2, 3, 4.75], from: [0, 0, 0], to: [0, 0, 0], tip: 0.6, room: 0, lined: 0, sunk: 0.7, tris: 3000,
    ys: [[-0.363, -0.98], [-0.25, -0.74], [-0.06, 0.06], [0.22, 1.13], [0.366, 1.7]],
  },
  hat_aviator: { form: ([x, y, z]) => [x, y < 0 ? y + 0.628 * y * y : y, z] },
  hat_racer: { kind: 'set', s: [2.95, 3, 2.9], from: [0, 0, 0], to: [0, 0, 0], ys: [[-0.46, -0.95], [0, 0.2], [0.33, 1.1], [0.46, 1.5]], tip: 0.3 },
  hat_giftbox: { kind: 'set', s: [3.05, 3, 3.2], from: [0, 0, 0], to: [0, 0, 0], ys: [[-0.5, -0.95], [-0.07, 0.22], [0.15, 1.12], [0.5, 2.1]], tip: 0.3 },
  hat_shogun: { kind: 'set', s: [3.25, 3.1, 3.6], from: [0, -0.06, -0.02], to: [0, 0.14, 0] },
  hat_darkknight: { kind: 'set', s: [3.35, 2.75, 3.5], from: [0, 0.31, 0], to: [0, 1.1, 0], tip: 0.3 },
  hat_demonking: { kind: 'set', s: [3.9, 3, 5.2], from: [0, 0.22, 0], to: [0, 1.12, 0], tip: 0.3 },
  hat_knight: { kind: 'set', s: [3.75, 3.1, 3.7], from: [0, 0.16, 0], to: [0, 1.12, 0], tip: 0.3 },
  hat_sunflower: { kind: 'set', s: [3.8, 4.6, 5], from: [0, 0.2, -0.15], to: [0, 1.12, -1.08], tip: 0.2, tones: [['#cdb020', '#fcd24a'], ['#bd8015', '#f2b13a'], ['#834412', '#a9683c'], ['#4f2107', '#7e4b2e'], ['#270b01', '#5a3524']] },
  // (made like a helmet round the face: its opening closed, so that it is a towel wound round the head)
  hat_towel: {
    kind: 'set', s: [3.45, 2.3, 4.7], from: [0, -0.34, 0], to: [0, -0.06, 0], tip: 0.5, room: 0, lined: 0, sunk: 0.7, seen: ([x, y, z]) => (Math.hypot(x - 0.2, y - 0.46, z - 0.17) < 0.07 ? 10 : 4), tris: 3000, inner: ['#efe6d2', 1.09, 0.35], tones: [['#0a0907', '#e3d3bd']],
    form: wound([3.45, 4.7]),
    calm: [30, ([x, y, z]) => { const d = (Math.abs(Math.atan2(x, z)) * 180) / Math.PI; return ease((d - 38) / 9) * ease((74 - d) / 10) * ease((y + 0.08) / 0.05); }],
  },
  hat_satgat: { kind: 'set', s: [3.5, 3.1, 3.5], from: [0, -0.08, 0], to: [0, 0.16, 0], less: ([, y]) => y < -0.095 },

  // ---------------------------------------------------------------- solid ones and those that stand on the head
  // (both of these came out as corn: the one with husks is it; the round one becomes a pineapple with leaves of its own)
  hat_corn: { file: '../glb/hat_pineapple', tones: [['#c77101', '#efa83e'], ['#d7a425', '#fbd150'], ['#e4c514', '#ffe06a'], ['#7f6e03', '#c9a63c'], ['#50790f', '#7fb04a'], ['#414c03', '#688a3a'], ['#86b02c', '#a9d162']] },
  hat_pineapple: { file: '../glb/hat_corn.2', kind: 'set', s: [3.05, 2.25, 3.05], from: [0, -0.24, 0], to: [0, 0.1, 0], less: ([, y]) => y > 0.262 || y < -0.3, own: true, tones: [['#c9991d', '#e9ab42'], ['#dbbe07', '#fbcb52'], ['#bc7401', '#cf8a34'], ['#8c7e03', '#c08434'], ['#ddd279', '#fbd983'], ['#5d8c01', '#dda03c'], ['#81ae01', '#f3bd4c']] },
  hat_saturn: { kind: 'set', s: [3.5, 3.5, 3.5], from: [0, 0, 0], to: [0, 0.42, 0], level: { at: [0, -0.095, 0], up: [0, 1, 0] }, tones: [['#c28e40', '#f7cf8c'], ['#c37444', '#f0a678'], ['#7d3a0f', '#cd8a5e'], ['#dcba29', '#fcd856']] },
  hat_snail: { kind: 'set', s: [2.5, 2.3, 2.5], from: [0, -0.3, 0], to: [0, 0.06, 0], tones: [['#904e16', '#b8743a'], ['#6b2a07', '#945330'], ['#b77d32', '#dfa35a'], ['#d0ae5d', '#f4dc9a']] },
  hat_shark: { kind: 'set', s: [3.1, 2.8, 3.3], from: [0, -0.25, 0], to: [0, 0.06, 0] },
  hat_spider: { turn: [16, 0, 0], kind: 'set', s: [3.8, 3.5, 5], from: [0, -0.13, -0.08], to: [0, 0.02, 0], less: ([x, y, z]) => y < -0.088 && z > 0.02 && Math.abs(x) < 0.175 },
  hat_skull: { kind: 'set', s: [2.55, 2.4, 2.35], from: [0, -0.24, 0], to: [0, 0.05, 0], inner: '#3a3440' },
  // (cut straight below, its rice one smooth block; the slice hangs over it a little less on one side)
  hat_sushi: {
    kind: 'set', s: [2.45, 2.45, 2.55], from: [0, -0.205, 0], to: [0, 0.05, 0], level: { at: [0, -0.2, 0], up: [0, 1, 0] },
    form: ([x, y, z]) => [x, y - 0.055 * ease((x - 0.26) / 0.14) * ease((y + 0.01) / 0.03), z],
    calm: [500, ([, y], [r, g, b]) => (r > 0.55 && b > 0.5 * r ? clamp((0.1 - y) / 0.05, 0, 1) : 0)],
  },
  // (a flat leaf: bent round the head like a cap, its stalk at the back)
  hat_maple: {
    kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0], room: 0, lined: 0, tris: 3600,
    form: ([x, y, z]) => {
      const r = Math.hypot(x, z) || 1e-6, a = r * (3.25 - (0.15 * z) / r), out = 1.07 + Math.max(-0.02, y - 0.075 + r * r) * 2.2 + 1.6 * r ** 4;
      return [(Math.sin(a) * x * out) / r, Math.cos(a) * out, (Math.sin(a) * z * out) / r];
    },
  },
  hat_cupcake: { bits: 0.09 },
  hat_boat: { kind: 'set', s: [3.3, 2.3, 2.9], from: [0, -0.1, 0], to: [0, 0.98, 0] },
  hat_nest: { kind: 'set', s: [2.6, 2.5, 3.2], from: [0, -0.2, 0], to: [0, 0.12, 0] },
  hat_popcorn: { tris: 4200, error: 0.008, kind: 'set', s: [2.7, 2.2, 2.65], from: [0, -0.25, 0], to: [0, 0.04, 0], tones: [['#c73d1b', '#ea5b4a'], ['#901d12', '#cc3c37']] },
  hat_ramen: { also: [{ file: '../glb/hat_ramen.2', scale: [0.93, 1.7, 0.93], move: [0, 0.26, 0], turn: [0, 200, 0] }], kind: 'set', s: [2.15, 2.1, 2.15], from: [0, -0.27, 0], to: [0, 0.78, 0], tip: 0.5, open: true },
  // (its two tails in front: shorter, and laid over the hair; the inside of its band is seen in the shop's picture)
  hat_bow: {
    kind: 'set', s: [2.95, 2.95, 2.95], from: [0, 0.08, 0], to: [0, 1.06, 0], tip: 0.2, open: true, lined: 0, sunk: 0.4,
    form: ([x, y, z]) => {
      const t = ease((z - 0.03) / 0.05) * ease((0.03 - y) / 0.08);
      if (!t) return [x, y, z];
      const v = [x * 2.95, 1.06 + (y + t * 0.3 * (0.02 - y) - 0.08) * 2.95, z * 2.95], R = Math.hypot(...v), k = 1 + t * ((1.13 + Math.log(1 + Math.exp((R - 0.95) * 6)) * 0.058) / R - 1);
      return [x * k, (v[1] * k - 1.06) / 2.95 + 0.08, z * k];
    },
  },
  hat_jellyfish: { kind: 'set', s: [2.4, 2.2, 3], from: [0, -0.12, 0], to: [0, 0.12, 0], less: ([, y, z]) => z > 0.12 && y < -0.13, inner: '#c98cbc' },
  hat_dino: { kind: 'set', s: [3.6, 3.2, 3], from: [0, -0.15, -0.02], to: [0, 0.1, 0], less: ([, y, z]) => z > -0.05 && y < -0.19 + (z + 0.05) * 0.1 },
  hat_lighthouse: { h: 0.72 },
  hat_avocado: { want: 0.92 },
  hat_banana: { want: 0.92 },
  hat_squid: { half: 1 },
  hat_ufo: { level: { at: [0, 0.1, 0], up: [0, -1, 0] }, kind: 'set', s: [2.5, 2.3, 2.5], from: [0, -0.3, 0], to: [0, 0.18, 0] },

  // ---------------------------------------------------------------- built with the help of their originals, in head sizes
  hat_moon: { file: null, also: [{ file: 'hat_moon', turn: [90, 0, 118], scale: 1.75, move: [0.12, 1.1, 0.92] }], kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0] },
  hat_antlers: {
    tris: 4600, error: 0.006, side: 448,
    file: null,
    also: [
      { file: 'hat_antlers', turn: [0, 0, -14], scale: 1.45, move: [0.86, 1.42, 0] },
      { file: 'hat_antlers', turn: [0, 0, -14], scale: 1.45, move: [0.86, 1.42, 0], mirror: true },
    ],
    kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0],
  },
  hat_cloud: { file: null, kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0] },
  hat_crystal: { file: null, kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0], tip: 0.3 },
  // a flat sheet of flames, straightened and bent round the head
  hat_flame: {
    file: null,
    also: [-1, 0, 1].map((k) => ({ file: 'hat_flame', scale: [k ? 1.04 : 1.1, 1 + 0.12 * (k === 0), 1], move: [k, 0.02 * (k === 0), 0], mirror: k === 1 })),
    pre: ([x, y, z]) => {
      const n = Math.round(clamp(x, -1.2, 1.2)), t = (x - n) / 0.5, a = (x / 1.5) * Math.PI, up = y + 0.25 + 0.15 * t * t, R = 0.99 + 0.13 * up + z * 5 + (n ? 0.03 : 0);
      return [Math.sin(a) * R, 0.55 + up * 1.7, Math.cos(a) * R];
    },
    kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0], tip: 0.5, open: true,
  },
  // flat reliefs, made round
  hat_ghost: {
    pre: ([x, y, z]) => {
      const R = y > 0.1 ? Math.sqrt(Math.max(0, 0.33 ** 2 - (y - 0.1) ** 2)) : 0.33 + 0.1 * Math.min(1, (0.1 - y) / 0.5) ** 1.5, t = Math.min(1, Math.abs(x) / Math.max(0.02, R));
      return [x, y, z * 1.6 + Math.sign(z || 1) * R * 0.92 * Math.sqrt(1 - t * t)];
    },
    kind: 'set', s: [2.95, 2.5, 2.95], from: [0, -0.33, 0], to: [0, 0.05, 0],
  },
  hat_sheep: {
    pre: ([x, y, z]) => {
      const a = x * 2.5, R = 1.09 + (z + 0.07) * 1.7;
      return [Math.sin(a) * R, 0.1 + (y + 0.3) * 2.15, Math.cos(a) * R];
    },
    kind: 'set', s: [1, 1, 1], from: [0, 0, 0], to: [0, 0, 0],
  },

  // ---------------------------------------------------------------- backpacks: turned, stood up, made bigger, completed
  pack_trashpanda: { tones: [['#2e241f', '#4f4743'], ['#5b4f47', '#8e8583']] },
  pack_gimbap: { tones: [['#0e0f0c', '#33383a'], ['#383831', '#4b504e'], ['#575750', '#6f7471'], ['#b1381d', '#f07a4a']] },
  pack_potion: { tones: [['#833cb3', '#9c5fd8'], ['#a472ca', '#c48cf0'], ['#af93d3', '#dcc8f6'], ['#8d8ca2', '#b9b8d0']] },
  pack_parachute: { tones: [['#a55a11', '#dd8a3e'], ['#642a04', '#a9653c']] },
  pack_planet: { tones: [['#603081', '#9a78c6'], ['#9e559f', '#cb9ad8'], ['#ca84b1', '#f1bfe0'], ['#cba52c', '#fbd05c'], ['#9e610d', '#dba145'], ['#301154', '#6f55a0']] },
  pack_accordion: { turn: [0, 180, 0], tones: [['#a81506', '#dd4a40'], ['#201209', '#4a3a30']] },
  pack_medic: { turn: [0, 180, 0] },
  pack_extinguisher: { turn: [0, 180, 0] },
  pack_veggies: { turn: [0, 180, 0] },
  pack_trophy: { turn: [0, 180, 0] },
  pack_pouch: { turn: [0, 180, 0] },
  pack_goldfish: { turn: [90, 0, 180], tilt: 24, wide: 0.42, high: 0.46, tones: [['#b91f07', '#ea6038'], ['#baa360', '#f6d489'], ['#b5560e', '#f0903a']] },
  pack_horse: { turn: [0, -90, 0], wide: 0.4, high: 0.4 },
  pack_eguitar: { tilt: -24, wide: 0.5, high: 0.54 },
  pack_ladyshell: { turn: [90, 0, 180] },
  pack_snailshell: { turn: [90, 0, 0], tones: [['#94521d', '#b9743e'], ['#672e10', '#8f5430'], ['#b88845', '#eec07e'], ['#d7c48e', '#fff0c8']] },
  pack_scallop: { turn: [90, 0, 0] },
  pack_donutpack: { turn: [90, 0, 180] },
  pack_skateboard: { turn: [90, 0, 0], high: 0.56, tilt: -18 },
  pack_broom: { turn: [90, 0, 0], high: 0.66, wide: 0.5, tilt: -20 },
  pack_stocking: { turn: [0, 90, 0], also: [{ file: 'pack_teddy', scale: 0.42, move: [0.36, 0.56, 0.02] }], high: 0.42 },
  pack_popcornbox: { tris: 3600, error: 0.01, tones: [['#dcbe86', '#fff1d4'], ['#b6371d', '#dc473c'], ['#892314', '#b93a33']] },
  pack_present: { tones: [['#9c64b1', '#b89ade'], ['#bb89c9', '#cdb6ea'], ['#d1669b', '#f391b2'], ['#833e9d', '#a183cf'], ['#922257', '#d2708f']] },
  pack_sunpot: { file: null, also: [{ file: 'pack_sunpot' }, { file: '../glb/pack_sunpot', turn: [90, 0, 0], scale: 0.98, move: [0, 0.72, 0.06] }], high: 0.42 },
  pack_cactuspot: { high: 0.42 },
  pack_cupramen: { high: 0.44 },
  pack_fries: { high: 0.42, tones: [['#cd9d0c', '#f8cc5e'], ['#c47702', '#eaa947'], ['#b45201', '#d08838']] },
  pack_samgak: { tones: [['#a69687', '#e2d8c7'], ['#c8c2b9', '#faf3e6'], ['#2b271d', '#34423a']] },
  pack_meat: { turn: [0, 0, -20], high: 0.42, wide: 0.42 },
  pack_jetpack: { file: null, also: [-1, 1].map((k) => ({ file: 'pack_jetpack', move: [k * 0.27, 0, 0] })), wide: 0.42, high: 0.4, tones: [['#c6c1ba', '#f1ede4'], ['#c30b0c', '#e0473f']] },
  pack_oxygen: { file: null, also: [-1, 1].map((k) => ({ file: 'pack_oxygen', move: [k * 0.225, 0, 0] })), wide: 0.42, high: 0.42 },
  pack_toolbox: { file: '../glb/pack_toolbox', high: 0.4, tones: [['#a30405', '#dc463d'], ['#d8251e', '#e8594c']] },
  pack_cocoa: { high: 0.4, wide: 0.4, tones: [['#8b0202', '#cf3f38'], ['#bf0a07', '#e04a41']] },
  pack_cauldron: { wide: 0.4, high: 0.42 },
  pack_ufopack: { file: null, also: [{ file: 'pack_ufopack', scale: 0.62, move: [0, -0.02, 0.2] }], wide: 0.42, high: 0.42, tones: [['#42a28b', '#79c9b0'], ['#347a68', '#5aa891'], ['#41a05d', '#7bd08c'], ['#6ec35c', '#a5e58a'], ['#32554c', '#57796d'], ['#202927', '#2f3534']] },
  pack_jackbox: { file: null, also: [{ file: '../glb/pack_present' }, { file: 'pack_jackbox', scale: 0.86, move: [0, 0.46, 0.18] }], high: 0.46 },
  pack_pumpkinpail: { high: 0.46 },
  pack_honey: { high: 0.42 },
  pack_saunapail: { high: 0.42 },
  pack_quiver: { high: 0.5, wide: 0.46, tilt: 12 },
  pack_sword: { wide: 0.5, high: 0.5 },
  pack_lamp: { turn: [0, 180, 0], wide: 0.42, high: 0.42 },
  pack_thunder: { high: 0.4 },
  pack_candy: { file: null, high: 0.42 },
  pack_carousel: { tones: [['#d99aa0', '#f3a3b6'], ['#c77f86', '#ec90a6'], ['#dad0c5', '#fbf3ea']] },

  // ---------------------------------------------------------------- made straight from their pictures: wings
  ...Object.fromEntries(['angel', 'devil', 'butterfly', 'fairy', 'dragon', 'phoenix', 'icewing', 'gearwing', 'eagle', 'leafwing', 'petal', 'seraph'].map((k) => [`wing_${k}`, { flat: { half: true, edge: 4.5, thick: 0.05, round: 0.02, side: 480, grid: 190, least: 0.02 }, tris: 1900, wide: 0.95 }])),
  // backpacks
  pack_melonslice: { flat: { picture: 'pack_melonslice_front', holes: 90, edge: 4, thick: 0.24, round: 0.09 }, high: 0.4, wide: 0.4 },
  pack_icebar: { flat: { picture: 'pack_icebar_front', holes: 90, edge: 4, thick: 0.2, round: 0.08 }, high: 0.44 },
  pack_cookie: { flat: { holes: 90, edge: 4, thick: 0.24, round: 0.1 }, high: 0.4, wide: 0.4 },
  pack_lollipop: { flat: { edge: 4, thick: 0.14, round: 0.06 }, high: 0.54, tilt: -14 },
  pack_greatsword: { flat: { edge: 4, thick: 0.08, round: 0.035 }, high: 0.74, wide: 0.5, tilt: -24, y: 0.03 },
  pack_anchor: { flat: { picture: 'pack_anchor_front', holes: 90, edge: 4, thick: 0.26, round: 0.11 }, high: 0.42, wide: 0.42 },
  pack_wheel: { flat: { edge: 4, thick: 0.12, round: 0.035, holes: 90 }, high: 0.44, wide: 0.44 },
  pack_surfboard: { flat: { picture: 'pack_surfboard_front', edge: 4, thick: 0.14, round: 0.07 }, high: 0.6, wide: 0.5 },
  pack_palette: { flat: { edge: 4, thick: 0.08, round: 0.03, holes: 200 }, high: 0.42, wide: 0.42 },
  pack_crescent: { flat: { edge: 3.5, thick: 0.22, round: 0.1 }, high: 0.42, wide: 0.42 },
  pack_starpack: { flat: { edge: 4, thick: 0.32, round: 0.18 }, high: 0.42, wide: 0.42 },
  pack_sun: { flat: { edge: 4, thick: 0.22, round: 0.09 }, high: 0.44, wide: 0.44 },
  pack_rainbow: { flat: { edge: 4, thick: 0.2, round: 0.08 }, high: 0.42, wide: 0.46 },
  pack_snowflake: { flat: { edge: 4, thick: 0.13, round: 0.04, holes: 120 }, high: 0.44, wide: 0.44 },
  pack_kite: { flat: { less: (x, y) => x > 0.688 && y < 0.74, edge: 4, thick: 0.18, round: 0.06 }, high: 0.46, wide: 0.42 },
  pack_fan: { flat: { edge: 4, thick: 0.12, round: 0.05 }, high: 0.52, wide: 0.46, tilt: -10 },
  pack_twinswords: { flat: { edge: 3.5, thick: 0.09, round: 0.035, holes: 150 }, high: 0.56, wide: 0.56 },
  pack_snowboard: { flat: { edge: 4, thick: 0.09, round: 0.04 }, high: 0.64, wide: 0.5, tilt: 14 },
  pack_skis: { flat: { edge: 3, thick: 0.09, round: 0.03, holes: 120 }, high: 0.62, wide: 0.5, tilt: -10 },

  // ---------------------------------------------------------------- on the face
  face_dokkaebi: { wide: 0.42, y: 0.255, d: 0.8 },
  face_hahoe: { kind: 'mask', wide: 0.38, y: 0.215 },
  face_foxmask: { kind: 'mask', wide: 0.42, y: 0.25 },
  face_flowerskull: { kind: 'mask', turn: [48, 0, 0], wide: 0.42, y: 0.23 },
  face_gasmask: { kind: 'mask', wide: 0.46, y: 0.185 },
  face_plague: { kind: 'mask', wide: 0.46, y: 0.2 },
  face_tigermask: { wide: 0.46, y: 0.23, d: 1.2, tones: [['#2d1d11', '#4b342b', 0.5], ['#6f2c08', '#a55a33']] },
  face_spirit: { wide: 0.46, y: 0.255, d: 2 },
  face_groucho: { wide: 0.36, y: 0.185, behind: 0.19, less: ([, , z]) => z < 0.2, bone: true },
  face_steam: { wide: 0.38, y: 0.2, d: 1.8 },
  face_snorkel: { wide: 0.42, y: 0.2, bone: true },
  face_vr: { kind: 'mask', wide: 0.54, y: 0.2 },
  face_pigsnout: { wide: 0.15, y: 0.17, d: 2.4 },
  face_mane: { pre: ringed({ rx: 0.256, ry: 0.29, y: -0.02, wide: 0.118, z: 0.06, d: 0.62 }), kind: 'bone' },
  face_toucan: {
    // (one side of it, lying down: stood up and joined to its mirror image)
    file: null, also: [{ file: 'face_toucan', slice: { at: [0, -0.085, 0], up: [0, 1, 0] }, turn: [0, 0, 90], move: [-0.085, 0, 0], mirror: 'both' }], kind: 'mask', wide: 0.17, h: 0.86, d: 1.02, y: 0.16,
    tones: [['#83b23c', '#a6d765'], ['#424910', '#86b84c'], ['#bdc234', '#f4dc55'], ['#ac7921', '#f5a640'], ['#b09b28', '#f8cd48'], ['#10100f', '#37353a'], ['#2d2f2d', '#4e4c52']],
  },
  face_duckbill: { file: null, kind: 'bone', bone: true, tris: 1800 },
  // (from their pictures)
  face_opera: { flat: { edge: 4, thick: 0.07, round: 0.035, less: (x, y) => hole(x, y, 0.303, 0.503, 0.1, 0.062, 0.06) || hole(x, y, 0.695, 0.502, 0.1, 0.062, -0.06) }, wide: 0.42, y: 0.204 },
  face_masque: { flat: { edge: 4, thick: 0.07, round: 0.035, holes: 200 }, wide: 0.44, y: 0.273 },
  face_heromask: { flat: { edge: 4, thick: 0.08, round: 0.035, holes: 200 }, wide: 0.44, y: 0.223 },
  face_visor: { flat: { edge: 4, thick: 0.16, round: 0.07 }, wide: 0.46, y: 0.2 },
  face_ninjamask: { flat: { edge: 4, thick: 0.1, round: 0.06 }, wide: 0.44, h: 0.84, y: 0.112, hug: 0.97 },
  face_moustache: { flat: { edge: 4, thick: 0.18, round: 0.1 }, wide: 0.215, y: 0.13 },
  face_walrus: { flat: { edge: 4, thick: 0.4, round: 0.2 }, wide: 0.22, y: 0.115 },
  face_petals: { flat: { edge: 4, thick: 0.12, round: 0.06, holes: 400 }, pre: ringed({ rx: 0.205, ry: 0.232, y: 0.015, wide: 0.112, z: 0.065, d: 0.85 }), kind: 'bone' },

  // ---------------------------------------------------------------- round the neck
  neck_lei: { want: 0.128, lean: 20, y: 0.0 },
  neck_snood: { file: null, mesh: knitted, kind: 'bone', bone: true, tris: 3200, error: 0.008 },
  neck_boa: { want: 0.104, w: 0.86, d: 1.35, lean: 14, y: -0.016, pre: ([x, y, z]) => fold([x, y, z], 0.2, 0.12, 62) },
  neck_foxstole: { s: [0.45, 0.4, 0.45], from: [0.06, -0.13, -0.07], to: [0, 0.452, 0], lean: 14, tones: [['#9f3502', '#ee8d43'], ['#c55e02', '#f9a656'], ['#9c8464', '#e6cdab'], ['#601301', '#b4552e'], ['#2b0b01', '#5c3a2e']] },
  neck_ruff: { want: 0.105, lean: 8 },
  neck_donuttube: { turn: [0, 48, 0], want: 0.112, lean: 14, y: -0.012 },
  neck_ducktube: { want: 0.112, lean: 14, y: -0.03 },
  neck_neckphones: { turn: [-90, 0, 0], s: [0.44, 0.4, 0.36], from: [0, 0, 0.02], to: [0, 0.462, 0.0], lean: 24 },
  neck_minicam: { kind: 'chest', wide: 0.15, high: 0.12, y: 0.408, z: 0.138, bone: true },
  neck_binoculars: { keep: ([, , z]) => z > 0.13, turn: [58, 0, 0], kind: 'chest', wide: 0.15, high: 0.15, y: 0.41, z: 0.14, bone: true },
  neck_chestbow: { flat: { edge: 4, thick: 0.2, round: 0.09, holes: 60, less: (x, y) => y < 0.318 || (y < 0.47 && (x < 0.195 || x > 0.79)) }, kind: 'chest', wide: 0.2, high: 0.2, y: 0.505, z: 0.112, lean: 11, bone: true },
  neck_goldmedal: { flat: { edge: 3.5, thick: 0.18, round: 0.07, less: (x, y) => y < 0.538 }, ...hung(0.098, 0.412) },
  neck_clockchain: { flat: { edge: 3.5, thick: 0.2, round: 0.08, less: (x, y) => y < 0.435 || (y < 0.507 && Math.abs(x - 0.5) > 0.06) }, ...hung(0.12, 0.416) },
  neck_heartgem: { flat: { edge: 3.5, thick: 0.24, round: 0.1, less: (x, y) => y < 0.452 || (y < 0.547 && Math.abs(x - 0.503) > 0.032) }, ...hung(0.125, 0.416) },
  neck_sharktooth: { flat: { edge: 3.5, thick: 0.22, round: 0.09, less: (x, y) => y < 0.47 || (y < 0.547 && Math.abs(x - 0.5) > 0.046) }, ...hung(0.13, 0.417) },
  neck_cookietag: { flat: { edge: 3.5, thick: 0.2, round: 0.09, less: (x, y) => y < 0.508 }, ...hung(0.112, 0.41) },
  neck_whistle: { flat: { edge: 3.5, thick: 0.3, round: 0.12, less: (x, y) => y < 0.45 || (y < 0.549 && (x < 0.44 || x > 0.552)) }, ...hung(0.12, 0.424, 0.13) },
  neck_compass: { flat: { edge: 3.5, thick: 0.18, round: 0.07, less: (x, y) => (y < 0.55 && x > 0.548 && !hole(x, y, 0.684, 0.468, 0.165, 0.118, 0.85)) || (x <= 0.548 && (y < 0.425 || (y < 0.505 && x < 0.437))) }, ...hung(0.14, 0.424, -0.127) },
  neck_goldkey: { flat: { edge: 3, thick: 0.16, round: 0.07, less: (x, y) => y < 0.4 || (y < 0.492 && Math.abs(x - 0.5) > 0.031) }, ...hung(0.14, 0.42) },
  neck_fishbone: { flat: { edge: 3, thick: 0.16, round: 0.07, holes: 60, less: (x, y) => y < 0.47 || (y < 0.558 && (x < 0.462 || x > 0.532)) }, ...hung(0.115, 0.424), wide: 0.17 },
  neck_pretzel: { flat: { edge: 3.5, thick: 0.2, round: 0.08, holes: 60, less: (x, y) => y < 0.516 }, ...hung(0.112, 0.414) },
  neck_horn: { flat: { edge: 3.5, thick: 0.24, round: 0.09, holes: 60, less: (x, y) => y < 0.54 || (y < 0.6 && x > 0.3 && x < 0.69) }, ...hung(0.12, 0.418, -0.05), wide: 0.19 },
  neck_goldchain: { flat: { edge: 3.5, thick: 0.18, round: 0.07, less: (x, y) => y < 0.54 || (y < 0.6 && Math.abs(x - 0.5) > 0.045) }, ...hung(0.12, 0.42) },
  neck_pearls: { flat: { edge: 3.5, thick: 0.3, round: 0.12, less: (x, y) => y < 0.516 || (y < 0.625 && Math.abs(x - 0.503) > 0.034) }, ...hung(0.118, 0.418) },
};

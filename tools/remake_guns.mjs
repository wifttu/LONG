// Makes the game's guns from their generated originals (one picture each, turned into 3D once).
//
//   node tools/remake_guns.mjs <gun> <original.glb> <out.glb> [picture.png]
//
// An original is one unit long and lies along z or x. Here it gets its size in the game
// with the grip at the origin (barrel +z, up +y), is thinned out, and its colours are
// brought to those of its design. Where the other hand goes, the muzzle and the port the
// shells leave by go along as notes on the material.

import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { Caster } from './original.mjs';
import { bake, io, lap, shrink, unwrap, weldPlaces, write } from './remake.mjs';

/** Colours shared by the designs. */
const STEEL = [122, 139, 153],
  HONEY = [217, 163, 94];
/**
 * In the original's measures, [height, along the barrel]: `grip` the right hand, `fore` the left one, `port` where shells
 * leave; `long` in tiles; `along` the axis it lies on; `turn` degrees it is off straight and `off` to the side; `fat` wider
 * than the original; tones: [colour in the original, colour in the design].
 */
const GUNS = {
  pistol: { long: 0.37, grip: [-0.07, -0.27], fore: [-0.1, -0.2], port: [0.29, 0], tones: [] },
  auto_pistol: { long: 0.39, turn: -0.54, off: -0.0067, grip: [-0.07, -0.27], fore: [-0.1, -0.2], port: [0.29, 0], tones: [] },
  smg: { long: 0.68, grip: [-0.08, -0.23], fore: [0.05, 0.27], port: [0.15, 0.03], tones: [[[89, 102, 115], STEEL], [[203, 137, 56], HONEY]] },
  shotgun: { long: 0.98, fat: 1.15, grip: [-0.02, -0.2], fore: [0, 0.29], port: [0.125, 0.06], tones: [[[115, 124, 139], [127, 144, 155]], [[197, 156, 82], HONEY], [[184, 91, 77], [207, 96, 88]]] },
  auto_shotgun: { long: 0.98, grip: [0.02, -0.23], fore: [0.02, 0.29], port: [0.135, 0.09], tones: [[[110, 118, 133], STEEL], [[68, 76, 92], [76, 89, 104]], [[85, 136, 168], [92, 152, 190]]] },
  assault: { long: 0.92, along: 'x', grip: [-0.07, -0.155], fore: [0.03, 0.3], port: [0.125, 0.065], tones: [[[109, 119, 131], STEEL], [[190, 140, 75], HONEY]] },
  semi_rifle: { long: 1.04, along: 'x', fat: 1.3, grip: [-0.03, -0.2], fore: [0.02, 0.25], port: [0.11, 0.04], tones: [[[82, 98, 113], STEEL], [[185, 131, 67], HONEY], [[125, 79, 48], [152, 99, 63]]] },
  modern_rifle: { long: 0.96, grip: [-0.11, -0.2], fore: [-0.01, 0.23], port: [0.04, 0.03], tones: [[[85, 88, 112], [94, 107, 122]], [[146, 152, 173], [164, 178, 189]], [[165, 119, 174], [172, 138, 197]]] },
  burst_rifle: { long: 0.88, grip: [-0.1, -0.045], fore: [0, 0.25], port: [0.11, -0.2], tones: [[[73, 75, 106], [90, 104, 121]], [[185, 95, 188], [172, 138, 197]]] },
  machinegun: { long: 1.04, grip: [-0.1, -0.2], fore: [-0.02, 0.24], port: [0.08, 0.1], tones: [[[58, 64, 74], [78, 91, 104]], [[105, 118, 131], STEEL], [[214, 140, 35], [229, 182, 96]]] },
  sniper: { long: 1.2, along: 'x', grip: [-0.09, -0.2], fore: [-0.03, 0.17], port: [0.03, 0], tones: [[[80, 91, 99], [114, 130, 144]], [[116, 77, 54], [172, 108, 78]], [[199, 172, 73], [230, 188, 104]]] },
  crossbow: { long: 0.8, turn: -0.86, off: -0.0114, grip: [-0.09, -0.2], fore: [0.03, 0.12], port: [0.15, 0], tones: [[[84, 95, 101], STEEL], [[175, 110, 27], [212, 152, 88]], [[180, 66, 52], [205, 85, 76]], [[226, 214, 188], [232, 220, 194]]] },
};
const [name, src, out, png] = process.argv.slice(2);
const gun = GUNS[name];
if (!gun || !src || !out) {
  console.error(`usage: node tools/remake_guns.mjs <${Object.keys(GUNS).join('|')}> <original.glb> <out.glb> [picture.png]`);
  process.exit(1);
}
/** triangles, and the picture's side */
const TRIANGLES = 2600,
  SIDE = 512;

// ---------------------------------------------------------------- the original, in the game's measures
const prim = (await io.readBinary(new Uint8Array(readFileSync(src)))).getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(),
  pos = new Float32Array(P.length),
  t = ((gun.turn ?? 0) * Math.PI) / 180,
  [cos, sin] = [Math.cos(t), Math.sin(t)],
  fat = gun.fat ?? 1;
/** a spot of the original [height, along] from the grip, in tiles */
const spot = ([y, z]) => [0, (y - gun.grip[0]) * gun.long, (z - gun.grip[1]) * gun.long];
for (let i = 0; i < P.length; i += 3) {
  const [x, y, z] = gun.along === 'x' ? [-P[i + 2], P[i + 1], P[i]] : [P[i], P[i + 1], P[i + 2]];
  const [, h, l] = spot([y, z * cos - x * sin]);
  pos.set([(x * cos + z * sin - (gun.off ?? 0)) * gun.long * fat, h, l], i);
}
const img = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const o = { pos, uv: Float32Array.from(prim.getAttribute('TEXCOORD_0').getArray()), idx: Uint32Array.from(prim.getIndices().getArray()), tex: { data: img.data, w: img.info.width, h: img.info.height } };
const caster = new Caster(o);
lap(`${name}: ${o.idx.length / 3} triangles`);

// ---------------------------------------------------------------- thinned out, with the original's soft roundness
const whole = weldPlaces(pos, o.idx),
  key = (p, i) => `${Math.round(p[i] * 2e4)},${Math.round(p[i + 1] * 2e4)},${Math.round(p[i + 2] * 2e4)}`,
  normals = new Map();
{
  const { pos: p, idx } = whole,
    sum = new Float64Array(p.length);
  for (let f = 0; f < idx.length; f += 3) {
    const [a, b, c] = [idx[f] * 3, idx[f + 1] * 3, idx[f + 2] * 3],
      u = [0, 1, 2].map((k) => p[b + k] - p[a + k]),
      v = [0, 1, 2].map((k) => p[c + k] - p[a + k]),
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) sum[q + k] += n[k];
  }
  for (let i = 0; i < p.length; i += 3) {
    const l = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1;
    normals.set(key(p, i), [sum[i] / l, sum[i + 1] / l, sum[i + 2] / l]);
  }
}
const thin = shrink(whole, TRIANGLES, 0.02, 0.3),
  nor = new Float32Array(thin.pos.length);
for (let i = 0; i < nor.length; i += 3) nor.set(normals.get(key(thin.pos, i)), i);

// ---------------------------------------------------------------- its colours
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
function rgbOf([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3,
    m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3,
    s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => Math.min(255, Math.max(0, gam(Math.max(0, v)) * 255)));
}
const tones = gun.tones.map(([from, to]) => [lab(from), lab(to)]);
/** Each colour moves with the tones it is close to (by hue more than by lightness); light and shade on a part stay. */
function paint(c) {
  if (!tones.length) return c;
  const q = lab(c),
    d = tones.map(([f]) => ((q[1] - f[1]) ** 2 + (q[2] - f[2]) ** 2 + 0.12 * (q[0] - f[0]) ** 2) / (2 * 0.028 ** 2)),
    best = Math.min(...d),
    w = d.map((v) => Math.exp(best - v)),
    all = w.reduce((a, b) => a + b);
  return rgbOf([0, 1, 2].map((k) => tones.reduce((s, [f, to], i) => s + (w[i] / all) * (to[k] + (q[k] - f[k]) * (k ? 0.6 : 0.9)), 0)));
}

// ---------------------------------------------------------------- a new flat layout that fits the picture
let U;
for (let dots = 900; ; dots *= 0.93) {
  U = unwrap({ pos: thin.pos, nor, idx: thin.idx }, dots, { padding: 4 });
  if (Math.max(U.W, U.H) <= SIDE) break;
}
const baked = bake(U, caster, { paint, ss: 2 });
const end = Math.max(...P.filter((_, i) => i % 3 === (gun.along === 'x' ? 0 : 2))),
  tip = [0, 0, -9e9, 9e9];
for (let i = 0; i < pos.length; i += 3) {
  if (pos[i + 2] < spot([0, end])[2] - 0.012) continue;
  tip[2] = Math.max(tip[2], pos[i + 1]);
  tip[3] = Math.min(tip[3], pos[i + 1]);
}
const short = (a) => a.map((v) => +v.toFixed(3));
const notes = { fore: short(spot(gun.fore)), muzzle: short([0, (tip[2] + tip[3]) / 2, spot([0, end])[2]]), port: short(spot(gun.port)) };
console.log(notes);
await write(out, U, baked, 86, png, undefined, { turned: false, notes });

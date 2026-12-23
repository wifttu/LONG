// Re-makes the game's sauna from its generated original.
//
//   node tools/remake_sauna.mjs <original.glb> <out.glb> [picture.png]
//
// The shape is the original's, thinned out where it is flat (remake.mjs). Its paint
// is mended on the way: the left half of the roof was painted as wood, the inside was
// grey, and the sides and the back were darker than the front.

import { Caster } from './original.mjs';
import { bake, corners, lap, read, shrink, split, unwrap, weldPlaces, withHidden, write } from './remake.mjs';

const [src, out, png] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node tools/remake_sauna.mjs <original.glb> <out.glb> [picture.png]');
  process.exit(1);
}
/** triangles in all, and the picture's dots along one tile */
const TRIANGLES = 11000,
  DOTS = 112;
const o = await read(src, 2.4),
  caster = new Caster(o);
lap('read');
const w0 = weldPlaces(o.pos, o.idx);
// the back of the bench is wavy in the original: one flat face
for (let i = 0; i < w0.pos.length; i += 3) {
  const [x, y, z] = [w0.pos[i], w0.pos[i + 1], w0.pos[i + 2]];
  if (x > -0.862 && x < -0.55 && y > 1.02 && y < 1.6 && z > -0.5 && z < 0.2) w0.pos[i] = -0.716;
}
const m = shrink(w0, 60000);
let [see, hid] = split(m);
see = shrink(see, TRIANGLES);
hid = shrink(hid, 500, 0.05);
/** the roof's slope, and the directions the flat faces look in */
const t = (25.6 * Math.PI) / 180,
  axes = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ],
  R = [Math.sin(t), Math.cos(t), 0],
  L = [-R[0], R[1], 0];
const flats = ([x, y, z]) => {
  if (y > 1.84 && Math.hypot(x - 0.65, z) < 0.19) return []; // chimney
  if (z > 0.78 && x > 0.5 && x < 0.77 && y > 0.98 && y < 1.55) return []; // lantern
  if (x < 0 && z > 0 && z < 0.76 && y < 0.62 && y > 0.14) return []; // bucket
  if (y > 1.62 && y > 2.05 - 0.479 * Math.abs(x)) return [R, L, ...axes.filter((a) => !a[1])];
  return axes;
};
const M = corners(see, 38, flats),
  H = corners(hid, 38);
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2],
  mix = (a, b, k) => a + (b - a) * k,
  step = (a, b, x) => {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
const SLATE = [105, 109, 120],
  WOOD = [205, 128, 64];
const GAIN = { right: [1.4, 1.48, 1.45], left: [1.27, 1.33, 1.29], back: [1.18, 1.22, 1.2] };
const paint = (c, [x, y, z], n) => {
  let r = [...c];
  const top = 2.16 - 0.479 * Math.abs(x);
  if (y > top - 0.075 && y > 1.6 && n[1] > 0.3 && x < 0.03) {
    // the left half's slates were painted as wood
    const k = Math.pow(lum(c) / 187, 1.15),
      g = SLATE.map((v) => v * k),
      w = 1 - step(-0.03, 0.03, x);
    const warm = step(0, 30, c[0] - c[2]);
    return r.map((v, i) => mix(v, g[i], Math.max(w * warm, 0)));
  }
  const grey = 1 - step(6, 34, c[0] - c[2]),
    dull = 1 - step(48, 95, c[0] - c[2]);
  if (z < -0.7 && Math.abs(x) < 0.16 && y > 1.45 && y < top - 0.1 && n[1] < 0.5) {
    const k = lum(c) / 96,
      w = grey;
    r = r.map((v, i) => mix(v, [173, 107, 58][i] * k, w));
  }
  const inside = Math.abs(x) < 0.84 && Math.abs(z) < 0.74 && y > 0.16 && y < top - 0.1;
  if (inside && !(x < 0 && z > 0 && y < 0.62)) {
    const k = Math.max(lum(c), y > 1.05 ? 96 : 60) / 125;
    r = r.map((v, i) => mix(v, WOOD[i] * Math.min(1.25, k), dull));
    r[1] *= 1 - 0.14 * step(150, 230, r[0] - r[2]);
  }
  if (!inside && y > 0.16 && y < top - 0.03) {
    const g = n[0] > 0.7 ? GAIN.right : n[0] < -0.7 ? GAIN.left : n[2] < -0.7 ? GAIN.back : null;
    if (g && r[0] - r[2] > 20) r = r.map((v, i) => Math.min(250, v * g[i]));
  }
  if (r[0] - r[2] > 60 && !(z > 0.8 && x > 0.5 && x < 0.77 && y > 0.98 && y < 1.55)) r[1] = Math.min(r[1], r[0] * (inside ? 0.67 : 0.7)); // lamp glow stays warm, never greenish in the shade
  return r;
};
const U = unwrap(M, DOTS);
await write(out, withHidden(U, H), bake(U, caster, { paint, ss: 2 }), 90, png);

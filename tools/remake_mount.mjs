// Makes tools/art/saddled_reindeer.glb: the reindeer's own body, with the saddle of the model ridden before it.
// (fit_saddles.mjs takes the saddle from it and lays it on every animal that can be ridden.)
//
//   node tools/remake_mount.mjs <old mount.glb> <reindeer.glb> <out.glb>
//
// The saddle is found on the old mount by its leather and cut out. The old body under it is worked
// out from the fur round it, so each spot of the saddle knows how far off the back it lies; it is
// laid as far off the reindeer's back, with a skirt from its edge down into the fur. The two
// pictures lie side by side in the new one.

import { Document } from '@gltf-transform/core';
import { dedup, meshopt, normals, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { Caster } from './original.mjs';
import { io, lap, read } from './remake.mjs';

const [oldSrc, deerSrc, out] = process.argv.slice(2);
if (!oldSrc || !deerSrc || !out) {
  console.error('usage: node tools/remake_mount.mjs <old mount.glb> <reindeer.glb> <out.glb>');
  process.exit(1);
}
/** triangles in all, the side of each half of the picture while it is put together, and of the whole one in the game */
const TRIANGLES = 6000,
  HALF = 1024,
  SIDE = 1024;
/** both models stand this tall here, head to +x; how high the middle of each body lies */
const TALL = 2.4,
  OLD_MID = 1.04,
  DEER_MID = 1.02;
/** the saddle on the reindeer: its size, how far along the back it moves, and off it */
const SIZE = 0.94,
  ALONG = -0.2,
  LIFT = 0.004;

const old = await read(oldSrc, TALL),
  deer = await read(deerSrc, TALL);
lap('read');
const faces = old.idx.length / 3,
  corner = (t, j) => old.idx[t * 3 + j],
  place = (v) => [old.pos[v * 3], old.pos[v * 3 + 1], old.pos[v * 3 + 2]];

// ---------------------------------------------------------------- the saddle: leather, by its colours
const colour = (u, v) => {
  const { w, h, data } = old.tex,
    x = Math.min(w - 1, Math.max(0, Math.floor(u * w))),
    y = Math.min(h - 1, Math.max(0, Math.floor(v * h))),
    i = (y * w + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
};
/** hue in degrees, strength and brightness 0..1 */
const hsv = ([r, g, b]) => {
  const top = Math.max(r, g, b),
    d = top - Math.min(r, g, b);
  const h = !d ? 0 : top === r ? ((g - b) / d) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, top ? d / top : 0, top / 255];
};
const leather = ([h, s, v]) => {
  if (v < 0.17) return true;
  if (s > 0.7 && v > 0.55) return false; // the orange fur
  if (v > 0.74 && s < 0.5) return false; // the white fur
  return h <= 40;
};
/** the spots of a face whose colours are looked at (weights of its corners) */
const SPOTS = [
  [1, 1, 1],
  [4, 1, 1],
  [1, 4, 1],
  [1, 1, 4],
  [2, 2, 1],
  [2, 1, 2],
  [1, 2, 2],
].map((w) => w.map((x) => x / (w[0] + w[1] + w[2])));
let pick = new Uint8Array(faces);
const tone = new Float32Array(faces);
for (let t = 0; t < faces; t++) {
  const v = [0, 1, 2].map((j) => corner(t, j)),
    p = v.map(place),
    [x, y] = [0, 1].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3);
  if (x <= -0.42 || x >= 0.42 || y <= 0.6 || y >= 1.78) continue;
  let n = 0;
  for (const w of SPOTS) {
    const at = (k) => w[0] * old.uv[v[0] * 2 + k] + w[1] * old.uv[v[1] * 2 + k] + w[2] * old.uv[v[2] * 2 + k],
      c = hsv(colour(at(0), at(1)));
    // high up all leather is the saddle; lower down only its strap and the ends of its flaps are
    const strap = x > -0.075 && x < 0.115 && c[2] < 0.6,
      flap = y > 0.84 && c[1] < 0.66 && c[2] < 0.5;
    if (leather(c) && (y > 1.02 || strap || flap)) n++;
  }
  tone[t] = n / SPOTS.length;
  if (tone[t] > 0.5) pick[t] = 1;
}

// neighbours: faces sharing an edge (corners at the same place are one)
const ids = new Map(),
  same = new Int32Array(old.pos.length / 3);
for (let v = 0; v < same.length; v++) {
  const k = place(v).map((x) => Math.round(x * 2e4)).join();
  if (!ids.has(k)) ids.set(k, ids.size);
  same[v] = ids.get(k);
}
const edge = (t, j) => {
  const a = same[corner(t, j)],
    b = same[corner(t, (j + 1) % 3)];
  return a < b ? a + '_' + b : b + '_' + a;
};
const edges = new Map();
for (let t = 0; t < faces; t++)
  for (let j = 0; j < 3; j++) {
    const k = edge(t, j);
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push(t);
  }
const next = Array.from({ length: faces }, () => []);
for (const e of edges.values())
  if (e.length === 2) {
    next[e[0]].push(e[1]);
    next[e[1]].push(e[0]);
  }
// an even edge, then no loose bits and no holes
for (let round = 0; round < 4; round++) {
  const q = Uint8Array.from(pick);
  for (let t = 0; t < faces; t++) {
    const k = next[t].filter((x) => pick[x]).length;
    if (!pick[t] && k >= 2 && tone[t] > 0.25) q[t] = 1;
    if (pick[t] && k <= 1) q[t] = 0;
  }
  pick = q;
}
/** the joined pieces of picked (or unpicked) faces: each face's piece, and the pieces' sizes */
const pieces = (on) => {
  const of = new Int32Array(faces).fill(-1),
    size = [];
  for (let s = 0; s < faces; s++) {
    if (!!pick[s] !== on || of[s] >= 0) continue;
    const todo = [s];
    of[s] = size.length;
    let n = 0;
    while (todo.length) {
      const t = todo.pop();
      n++;
      for (const x of next[t])
        if (!!pick[x] === on && of[x] < 0) {
          of[x] = of[s];
          todo.push(x);
        }
    }
    size.push(n);
  }
  return [of, size];
};
const [part, partSize] = pieces(true),
  main = partSize.indexOf(Math.max(...partSize));
for (let t = 0; t < faces; t++) if (pick[t] && part[t] !== main && partSize[part[t]] < 60) pick[t] = 0;
const [hole, holeSize] = pieces(false);
for (let t = 0; t < faces; t++) if (!pick[t] && holeSize[hole[t]] < 14) pick[t] = 1;
const saddle = [];
for (let t = 0; t < faces; t++) if (pick[t]) saddle.push(t);
lap(`saddle: ${saddle.length} triangles`);

// ---------------------------------------------------------------- the old body under it: a smooth shape through the fur round the saddle
/** where a place lies round a body: the angle (0 straight up) and how far from its middle */
const round = ([, y, z], mid) => [Math.atan2(z, y - mid), Math.hypot(z, y - mid)];
const terms = (x, a) => {
  const o = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) o.push(x ** i * Math.cos(j * a));
  return o;
};
const rows = [],
  dist = [];
for (let t = 0; t < faces; t++) {
  if (pick[t]) continue;
  for (let j = 0; j < 3; j++) {
    const p = place(corner(t, j));
    if (p[0] < -0.62 || p[0] > 0.52) continue;
    const [a, r] = round(p, OLD_MID);
    if (r > 0.52 || p[1] < 0.72) continue;
    rows.push(terms(p[0], a));
    dist.push(r);
  }
}
/** the best weights for the terms (least squares) */
const N = 18,
  M = Array.from({ length: N }, () => new Float64Array(N + 1));
rows.forEach((b, q) => {
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) M[i][j] += b[i] * b[j];
    M[i][N] += b[i] * dist[q];
  }
});
for (let i = 0; i < N; i++) M[i][i] += (1e-3 * rows.length) / N;
for (let i = 0; i < N; i++) {
  let p = i;
  for (let k = i + 1; k < N; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
  [M[i], M[p]] = [M[p], M[i]];
  for (let k = 0; k < N; k++) {
    if (k === i) continue;
    const f = M[k][i] / M[i][i];
    for (let j = i; j <= N; j++) M[k][j] -= f * M[i][j];
  }
}
const weights = M.map((r, i) => r[N] / r[i]);
const oldBody = (x, a) => terms(Math.max(-0.5, Math.min(0.45, x)), a).reduce((s, b, i) => s + b * weights[i], 0);
let off = 0;
rows.forEach((b, q) => (off += Math.abs(b.reduce((s, v, i) => s + v * weights[i], 0) - dist[q])));
lap(`old body: off by ${(off / rows.length).toFixed(4)}`);

// ---------------------------------------------------------------- the reindeer's back, and the saddle laid on it
const caster = new Caster(deer),
  FAR = 0.72;
const skin = (x, a) => {
  const d = [0, Math.cos(a), Math.sin(a)],
    t = caster.cast([x, DEER_MID + d[1] * FAR, d[2] * FAR], [0, -d[1], -d[2]], FAR);
  return t < 0 ? 0.4 : FAR - t;
};
/** the reindeer's body there, evened out over its fur (and never deep in it) */
const deerBody = (x, a) => {
  let sum = 0,
    most = 0;
  for (const dx of [-0.03, 0, 0.03])
    for (const da of [-0.06, 0, 0.06]) {
      const r = skin(x + dx, a + da);
      sum += r;
      most = Math.max(most, r);
    }
  return (sum / 9) * 0.5 + most * 0.5;
};
const lay = (p) => {
  const [a, r] = round(p, OLD_MID),
    x = (p[0] + 0.02) * SIZE + ALONG,
    q = deerBody(x, a) + (r - oldBody(p[0], a)) * SIZE + LIFT;
  return [x, DEER_MID + Math.cos(a) * q, Math.sin(a) * q];
};
const pos = [...deer.pos],
  uv = [],
  idx = [...deer.idx],
  made = new Map();
for (let i = 0; i < deer.uv.length; i += 2) uv.push(deer.uv[i] * 0.5, deer.uv[i + 1]);
/** a corner of the saddle in the new model (or the one `drop` below it, for the skirt) */
const add = (v, drop = 0) => {
  const k = v + '|' + drop;
  if (made.has(k)) return made.get(k);
  let p = lay(place(v));
  if (drop) {
    const [a, r] = round(p, DEER_MID);
    p = [p[0], DEER_MID + Math.cos(a) * (r - drop), Math.sin(a) * (r - drop)];
  }
  const i = pos.length / 3;
  pos.push(...p);
  uv.push(0.5 + old.uv[v * 2] * 0.5, old.uv[v * 2 + 1]);
  made.set(k, i);
  return i;
};
for (const t of saddle) {
  const a = [0, 1, 2].map((j) => add(corner(t, j)));
  idx.push(...a);
  for (let j = 0; j < 3; j++) {
    if (edges.get(edge(t, j)).some((q) => q !== t && pick[q])) continue;
    const b0 = add(corner(t, j), 0.05),
      b1 = add(corner(t, (j + 1) % 3), 0.05);
    idx.push(a[j], b0, b1, a[j], b1, a[(j + 1) % 3]);
  }
}
lap('laid on');

// ---------------------------------------------------------------- the picture (reindeer left, saddle right), and the file
const half = (o) => sharp(Buffer.from(o.tex.data), { raw: { width: o.tex.w, height: o.tex.h, channels: 4 } }).resize(HALF, HALF).removeAlpha().raw().toBuffer();
const [left, right] = [await half(deer), await half(old)],
  img = Buffer.alloc(HALF * 2 * HALF * 3),
  row = HALF * 3;
for (let y = 0; y < HALF; y++) {
  left.copy(img, y * row * 2, y * row, (y + 1) * row);
  right.copy(img, y * row * 2 + row, y * row, (y + 1) * row);
}
const picture = await sharp(img, { raw: { width: HALF * 2, height: HALF, channels: 3 } }).png().toBuffer();
// back to the files' own directions: the head to -z, like the other animals
const back = new Float32Array(pos.length);
for (let i = 0; i < pos.length; i += 3) back.set([pos[i + 2], pos[i + 1], -pos[i]], i);
const doc = new Document(),
  buffer = doc.createBuffer(),
  array = (type, data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buffer);
const mesh = doc.createMesh('mount_elk').addPrimitive(
  doc
    .createPrimitive()
    .setAttribute('POSITION', array('VEC3', back))
    .setAttribute('TEXCOORD_0', array('VEC2', new Float32Array(uv)))
    .setIndices(array('SCALAR', new Uint32Array(idx)))
    .setMaterial(
      doc
        .createMaterial('mount_elk')
        .setMetallicFactor(0)
        .setRoughnessFactor(0.9)
        .setBaseColorTexture(doc.createTexture('mount_elk').setImage(new Uint8Array(picture)).setMimeType('image/png')),
    ),
);
doc.createScene().addChild(doc.createNode('mount_elk').setMesh(mesh));
// thinned out to the other animals' size, with flat faces like theirs
const triangles = () => mesh.listPrimitives()[0].getIndices().getCount() / 3;
await doc.transform(weld());
await doc.transform(
  simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, TRIANGLES / triangles()), error: 0.02 }),
  normals({ overwrite: true }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [SIDE, SIDE], quality: 86 }),
  prune(),
  dedup(),
  weld(),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
await io.write(out, doc);
lap(`${out}: ${triangles()} triangles`);

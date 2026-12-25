// Makes the game's animals from their generated originals (one picture each, turned into 3D once).
//
//   node tools/remake_animals.mjs <boar|lynx|moose|hazel_hen|ptarmigan> <original.glb> <out.glb>
//
// What an original gets on the way (see ANIMALS): lumps and ragged ends go, and its blurred
// painted eyes become shining beads like the other animals'. It is thinned out to their size,
// with flat faces like theirs. The moose, the hazel hen and the ptarmigan came round and cute
// and keep their colours but for a few places. The boar and the lynx came true to life and go
// half of the way there: a bigger head and eyes, shorter and sturdier legs, and a smooth coat
// painted anew in clean colours.

import { readFileSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

/**
 * Each animal in its original's measures: the original is one unit long, head +z, up +y.
 * back: it came with its head to -z and is turned round first.
 * pale: its colours came out darker than its picture's and are lifted back.
 * close: the pieces of its skin lie close together in the picture and are kept apart when it is thinned out.
 * fix: what else it needs, before it is thinned out and its eyes go in.
 * detail: the last painting, on the thinned-out skin.
 * What goes in last, on the reshaped animal:
 * eyes: [the side (or in front) it is looked at from, height, depth (or x), its size, how deep it sits in that].
 * combs: a grouse's red brow over each eye.
 * nostrils: [x, height, half its width, half its height] on the snout's end.
 * mouth: lines, each [the side it is looked at from, its spots: [depth (or x), height]].
 */
const ANIMALS = {
  boar: {
    close: true,
    fix: boar,
    eyes: [['right', 0.115, 0.36, 0.031], ['left', 0.115, 0.36, 0.031]],
    nostrils: [[0.0305, -0.03, 0.0125, 0.017], [-0.0245, -0.03, 0.0125, 0.017]],
    mouth: ['right', 'left'].map((from) => [from, [[0.476, -0.066], [0.455, -0.0695], [0.433, -0.068], [0.413, -0.06], [0.399, -0.047]]]),
  },
  lynx: {
    close: true,
    fix: lynx,
    detail: lynxFace,
    eyes: [['front', 0.1365, -0.0655, 0.0325], ['front', 0.1365, 0.0645, 0.0325]],
    mouth: [
      ['front', [[0, 0.0675], [0, 0.0622], [0, 0.0568]]],
      ...[1, -1].map((side) => ['front', [[0, 0.0578], [side * 0.0105, 0.0506], [side * 0.021, 0.0487], [side * 0.0316, 0.0525], [side * 0.0383, 0.0597]]]),
    ],
  },
  moose: { pale: true, back: true, eyes: [['right', 0.038, 0.207, 0.03], ['left', 0.038, 0.207, 0.03]], fix: () => oldEyes(([x, y, z]) => Math.abs(x) > 0.04 && Math.hypot(y - 0.037, z - 0.207) < 0.045) },
  hazel_hen: { pale: true, eyes: [['front', 0.29, -0.094, 0.042], ['front', 0.29, 0.094, 0.042]], combs: true, fix: hazelHen },
  ptarmigan: { pale: true, eyes: [['front', 0.31, -0.106, 0.042], ['front', 0.31, 0.106, 0.042]], combs: true, fix: ptarmigan },
};
const [name, src, out] = process.argv.slice(2);
const animal = ANIMALS[name];
if (!animal || !src || !out) {
  console.error(`usage: node tools/remake_animals.mjs <${Object.keys(ANIMALS).join('|')}> <original.glb> <out.glb>`);
  process.exit(1);
}
/** triangles in all, the picture's side, and its rows kept free at the bottom for the colours of what goes in last */
const TRIANGLES = 5000,
  SIDE = 1024,
  SPARE = 48;
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

// ---------------------------------------------------------------- the original: head +z, up +y, one unit long
const root = (await io.readBinary(new Uint8Array(readFileSync(src)))).getRoot();
const prim = root.listMeshes()[0].listPrimitives()[0];
const pos = Float32Array.from(prim.getAttribute('POSITION').getArray()),
  uv = Float32Array.from(prim.getAttribute('TEXCOORD_0').getArray()),
  idx = Uint32Array.from(prim.getIndices().getArray());
const n = pos.length / 3,
  F = idx.length / 3;
if (animal.back) for (let v = 0; v < n * 3; v += 3) [pos[v], pos[v + 2]] = [-pos[v], -pos[v + 2]];
const { data: tex, info } = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const [TW, TH] = [info.width, info.height];
if (animal.pale) for (let i = 0; i < tex.length; i++) tex[i] = Math.min(255, 275 * (tex[i] / 255) ** 0.7);
const at = (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
const dot = (u, v) => (Math.min(TH - 1, Math.max(0, Math.floor(v * TH))) * TW + Math.min(TW - 1, Math.max(0, Math.floor(u * TW)))) * 3;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  sub = (a, b) => a.map((x, k) => x - b[k]),
  add = (a, b, s = 1) => a.map((x, k) => x + b[k] * s),
  dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  unit = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((x) => x / l);
  };

// corners at the same place are one place; which places touch
const places = new Map(),
  P = new Int32Array(n);
for (let v = 0; v < n; v++) {
  const k = at(v).map((x) => Math.round(x * 2e4)).join();
  if (!places.has(k)) places.set(k, places.size);
  P[v] = places.get(k);
}
const N = places.size,
  spot = Array.from({ length: N }),
  round = Array.from({ length: N }, () => new Set());
for (let v = 0; v < n; v++) spot[P[v]] = at(v);
for (let t = 0; t < idx.length; t += 3)
  for (let j = 0; j < 3; j++) {
    const [a, b] = [P[idx[t + j]], P[idx[t + ((j + 1) % 3)]]];
    round[a].add(b);
    round[b].add(a);
  }

/** Values at the picked places: a smooth sheet through the ones round them. */
function sheet(pick, value) {
  const list = [...pick],
    w = value[list[0]].length;
  for (let r = 0; r < 600; r++)
    for (const p of list) {
      const s = new Array(w).fill(0);
      for (const q of round[p]) for (let k = 0; k < w; k++) s[k] += value[q][k];
      value[p] = s.map((x) => x / round[p].size);
    }
}
/** The picked places and those within `rings` steps of them. */
function grow(pick, rings) {
  for (let r = 0; r < rings; r++) for (const p of [...pick]) for (const q of round[p]) pick.add(q);
  return pick;
}
/**
 * Every dot of the picture on a face, and up to `reach` dots round it: `f(b, e, which dot)`.
 * out: how far out of its three sides they may be, in parts of the face (left out: `reach` dots, measured).
 */
function raster(corners, reach, out, f) {
  const q = Array.from(corners, (v) => [uv[v * 2] * TW, uv[v * 2 + 1] * TH]),
    D = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
  if (Math.abs(D) < 1e-6) return;
  const m = out ? out(D) : [[1, 2], [2, 0], [0, 1]].map(([i, j]) => (reach * Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1])) / Math.abs(D)),
    [xs, ys] = [0, 1].map((k) => q.map((p) => p[k]));
  for (let y = Math.max(0, Math.floor(Math.min(...ys) - reach)); y <= Math.min(TH - 1, Math.max(...ys) + reach); y++)
    for (let x = Math.max(0, Math.floor(Math.min(...xs) - reach)); x <= Math.min(TW - 1, Math.max(...xs) + reach); x++) {
      const b = ((x + 0.5 - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (y + 0.5 - q[0][1])) / D,
        e = ((q[1][0] - q[0][0]) * (y + 0.5 - q[0][1]) - (x + 0.5 - q[0][0]) * (q[1][1] - q[0][1])) / D;
      if (b >= -m[1] && e >= -m[2] && b + e <= 1 + m[0]) f(b, e, y * TW + x);
    }
}
/** Every dot of the picture on the faces that touch a picked place, and two dots round them: `f(its three corners, b, e, where in the picture)`. */
function dots(pick, f) {
  let faces = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    if (!v.some((x) => pick.has(P[x]))) continue;
    faces++;
    raster(v, 2, (D) => [2, 2, 2].map((x) => x / Math.sqrt(Math.abs(D))), (b, e, i) => f(v, b, e, i * 3));
  }
  return faces;
}
const put = (d, c) => {
  for (let k = 0; k < 3; k++) tex[d + k] = Math.min(255, Math.max(0, c[k]));
};
/**
 * Takes a lump off: its places go down to a smooth skin through the ones round it, and so do its colours.
 * keep: the skin stays, only the colours go; as: places that lend their neighbours this colour, not their own;
 * then: `f(where on the animal, the smooth colour, the colour there)` for a last word on each dot.
 */
function takeOff(pick, what, { keep = false, as = [], then = (_, c) => c } = {}) {
  // a place's colour, from its corners in the picture
  const tone = Array.from({ length: N }, () => [0, 0, 0, 0]);
  for (let v = 0; v < n; v++) {
    const d = dot(uv[v * 2], uv[v * 2 + 1]);
    for (let k = 0; k < 3; k++) tone[P[v]][k] += tex[d + k];
    tone[P[v]][3]++;
  }
  const color = tone.map((c) => [c[0] / c[3], c[1] / c[3], c[2] / c[3]]);
  for (const [places, c] of as) for (const p of places) color[p] = c;
  if (!keep) sheet(pick, spot);
  sheet(pick, color);
  const was = Uint8Array.from(tex),
    between = (list, [i, j, l], b, e) => [0, 1, 2].map((k) => list[i][k] + b * (list[j][k] - list[i][k]) + e * (list[l][k] - list[i][k]));
  const faces = dots(pick, (v, b, e, d) => {
    const at3 = v.map((x) => P[x]);
    put(d, then(between(spot, at3, b, e), between(color, at3, b, e), [was[d], was[d + 1], was[d + 2]]));
  });
  console.log(`${what}: ${pick.size} places, ${faces} faces`);
}
/** Repaints the picked places dot by dot: `f(where on the animal, the colour there)` gives the new colour, or nothing. */
function tint(pick, f) {
  const was = Uint8Array.from(tex);
  dots(pick, (v, b, e, d) => {
    const [i, j, l] = v.map((x) => spot[P[x]]),
      c = f([0, 1, 2].map((k) => i[k] + b * (j[k] - i[k]) + e * (l[k] - i[k])), [was[d], was[d + 1], was[d + 2]]);
    if (c) put(d, c);
  });
}
/**
 * The picture between the pieces of the skin takes the colours at their edges: a thinned-out face may reach over an edge,
 * and from afar the picture blurs.
 */
function spread(faces) {
  const on = new Uint8Array(TW * TH);
  for (let t = 0; t < faces.length; t += 3) raster(faces.subarray(t, t + 3), 0, null, (b, e, i) => (on[i] = 1));
  for (let ring = 0; ring < 24; ring++) {
    const next = [];
    for (let i = 0; i < on.length; i++) {
      if (on[i]) continue;
      const x = i % TW,
        near = [x ? i - 1 : -1, x < TW - 1 ? i + 1 : -1, i - TW, i + TW].filter((j) => j >= 0 && j < on.length && on[j]);
      if (near.length) next.push([i, near]);
    }
    for (const [i, near] of next) put(i * 3, [0, 1, 2].map((k) => near.reduce((c, j) => c + tex[j * 3 + k], 0) / near.length));
    for (const [i] of next) on[i] = 1;
  }
}
/**
 * The skin's pieces lie close together in the picture. Where a thinned-out face cuts a corner and reaches out of its piece
 * or into another, the dots there take the nearest colour of its own.
 */
function apart(faces) {
  const joined = Int32Array.from({ length: n }, (_, v) => v),
    piece = (v) => {
      while (joined[v] !== v) v = joined[v] = joined[joined[v]];
      return v;
    };
  for (let t = 0; t < idx.length; t += 3) for (const k of [1, 2]) joined[piece(idx[t + k])] = piece(idx[t]);
  /** whose dots they are: of the pieces of these faces and `rim` dots round them; its first owner keeps a dot */
  const owners = (list, rim, first) => {
    const own = new Int32Array(TW * TH).fill(-1);
    for (let t = 0; t < list.length; t += 3)
      raster(list.subarray(t, t + 3), rim, null, (b, e, i) => {
        if (!(first && own[i] >= 0 && own[i] === first[i])) own[i] = piece(list[t]);
      });
    return own;
  };
  const first = owners(idx, 0),
    now = owners(faces, 1, first),
    was = Uint8Array.from(tex);
  let count = 0;
  for (let i = 0; i < now.length; i++) {
    if (now[i] < 0 || now[i] === first[i]) continue;
    const [x, y] = [i % TW, Math.floor(i / TW)];
    let best = -1,
      far = 24 * 24;
    for (let v = Math.max(0, y - 23); v <= Math.min(TH - 1, y + 23); v++)
      for (let u = Math.max(0, x - 23); u <= Math.min(TW - 1, x + 23); u++) {
        const d = (u - x) ** 2 + (v - y) ** 2;
        if (d < far && first[v * TW + u] === now[i]) [best, far] = [v * TW + u, d];
      }
    if (best < 0) continue;
    count++;
    put(i * 3, [was[best * 3], was[best * 3 + 1], was[best * 3 + 2]]);
  }
  console.log(`apart: ${count} dots`);
}
/**
 * Fine lines and clean edges, painted on the thinned-out skin so that they run true on it:
 * `f(where on the animal, the colour there, which way the skin looks there)` gives the new colour, or nothing.
 */
function detail(faces, f) {
  const own = new Uint8Array(TW * TH),
    look = looks();
  for (let t = 0; t < faces.length; t += 3) raster(faces.subarray(t, t + 3), 0, null, (b, e, d) => (own[d] = 1));
  for (let t = 0; t < faces.length; t += 3) {
    const v = [0, 1, 2].map((k) => P[faces[t + k]]);
    raster(faces.subarray(t, t + 3), 1.5, null, (b, e, d) => {
      // free dots beside a face count as the nearest place on it
      const part = [1 - b - e, b, e].map((x) => Math.max(0, x)),
        all = part[0] + part[1] + part[2],
        mean = (list) => [0, 1, 2].map((k) => (list[v[0]][k] * part[0] + list[v[1]][k] * part[1] + list[v[2]][k] * part[2]) / all);
      if (own[d] && all > 1.0001) return;
      const c = f(mean(spot), [tex[d * 3], tex[d * 3 + 1], tex[d * 3 + 2]], unit(mean(look)));
      if (c) put(d * 3, c);
    });
  }
}
/** 0 at a, 1 at b, softly in between */
const ease = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** How far a spot on the skin (it looks to `look`) is from a line of points along the skin, and how far along the line that is (0 start .. 1 end). */
function along(line, p, look) {
  let best = [9, 0];
  for (let i = 0; i + 1 < line.length; i++) {
    const way = sub(line[i + 1], line[i]),
      t = Math.min(1, Math.max(0, dot3(sub(p, line[i]), way) / dot3(way, way))),
      off = sub(p, add(line[i], way, t)),
      over = dot3(off, look);
    // the line may lie a little over or under the skin
    if (Math.abs(over) > 0.015) continue;
    const far = Math.hypot(...add(off, look, -over));
    if (far < best[0]) best = [far, (i + t) / (line.length - 1)];
  }
  return best;
}
/** How far inside a shape's edge (less than none: outside), seen from the front and the same on both sides: [x out, y] from its top to its bottom. */
function inside(edge, x, y) {
  const s = Math.abs(x);
  let best = 9,
    over = false;
  for (let i = 0; i + 1 < edge.length; i++) {
    const [[ax, ay], [bx, by]] = [edge[i], edge[i + 1]],
      t = Math.min(1, Math.max(0, ((s - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    best = Math.min(best, Math.hypot(s - ax - t * (bx - ax), y - ay - t * (by - ay)));
    if (y > ay !== y > by && s < ax + ((y - ay) / (by - ay)) * (bx - ax)) over = !over;
  }
  return over ? best : -best;
}
const blend = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t);
/** The places whose colour in the picture is like that. */
const toned = (f) => {
  const pick = new Set();
  for (let v = 0; v < n; v++) {
    const d = dot(uv[v * 2], uv[v * 2 + 1]);
    if (f([tex[d], tex[d + 1], tex[d + 2]], at(v))) pick.add(P[v]);
  }
  return pick;
};

const where = (f) => new Set(spot.flatMap((p, i) => (f(...p) ? [i] : [])));
const everywhere = where(() => true);

/** 1 at the picked places, 0 elsewhere, its edge a little softer than the skin's faces. */
function belongs(pick) {
  let m = spot.map((_, p) => (pick.has(p) ? 1 : 0));
  for (let r = 0; r < 2; r++) m = m.map((x, p) => (x + [...round[p]].reduce((s, q) => s + m[q], 0)) / (round[p].size + 1));
  return m;
}
/** Each value of a picture (`per` a dot) becomes the mean of those in and round it, `rounds` times; only dots that are `on` count. */
function blur(list, per, on, rounds) {
  let now = Float32Array.from(list);
  for (let r = 0; r < rounds; r++) {
    const next = new Float32Array(now.length);
    for (let y = 1; y < TH - 1; y++)
      for (let x = 1; x < TW - 1; x++) {
        const i = y * TW + x;
        if (!on[i]) continue;
        let many = 0;
        for (const j of [i - TW - 1, i - TW, i - TW + 1, i - 1, i, i + 1, i + TW - 1, i + TW, i + TW + 1]) {
          if (!on[j]) continue;
          many++;
          for (let k = 0; k < per; k++) next[i * per + k] += now[j * per + k];
        }
        for (let k = 0; k < per; k++) next[i * per + k] /= many;
      }
    now = next;
  }
  return now;
}
/**
 * A clean coat: broad stains and painted shade go, markings stay. Each dot becomes `want(where, its colour, the colour it has
 * in common with the skin a long way round it, its kind, how much it is a marking)`: a colour, and how much it keeps of its own
 * difference from that common colour.
 * kinds: places of another kind than the rest (hair, tusks); they share no colour with it, and its edge to them is clean.
 * marking: `f(where, its colour, the common one)` says which dots are spots or stripes; they get neat edges, and specks go.
 */
function clean(want, rounds, kinds = [], marking = null) {
  const sum = Array.from({ length: N }, () => [0, 0, 0, 0]);
  for (let v = 0; v < n; v++) {
    const d = dot(uv[v * 2], uv[v * 2 + 1]);
    for (let k = 0; k < 3; k++) sum[P[v]][k] += tex[d + k];
    sum[P[v]][3]++;
  }
  const part = kinds.map(belongs),
    kind = (at3) => part.findIndex((m) => at3(m) > 0.5);
  /** the common colour of each kind, carried on a little beyond its edge */
  const common = [-1, ...kinds.keys()].map((which) => {
    let list = sum.map((c, p) => (kind((m) => m[p]) === which ? [c[0] / c[3], c[1] / c[3], c[2] / c[3], 1] : [0, 0, 0, 0]));
    for (let r = 0; r < rounds; r++)
      list = list.map((c, p) => {
        const near = [c, ...[...round[p]].map((q) => list[q])].filter((x) => x[3]);
        return near.length ? [0, 1, 2, 3].map((k) => near.reduce((s, x) => s + x[k], 0) / near.length) : c;
      });
    return list;
  });
  /** each dot: which, where on the animal, the common colour there, its kind */
  const each = (f) =>
    dots(everywhere, (v, b, e, d) => {
      const [i, j, l] = v.map((x) => P[x]),
        mean = (list) => [0, 1, 2].map((k) => list[i][k] + b * (list[j][k] - list[i][k]) + e * (list[l][k] - list[i][k])),
        which = kind((m) => m[i] + b * (m[j] - m[i]) + e * (m[l] - m[i]));
      f(d, mean(spot), mean(common[which + 1]).map((x) => Math.max(0, x)), which);
    });
  const was = Uint8Array.from(tex);
  let marks = null;
  if (marking) {
    const on = new Uint8Array(TW * TH);
    each((d) => (on[d / 3] = 1));
    const calm = blur(was, 3, on, 2);
    marks = new Float32Array(TW * TH);
    each((d, p, far) => (marks[d / 3] = marking(p, [calm[d], calm[d + 1], calm[d + 2]], far)));
    marks = blur(marks, 1, on, 3);
  }
  each((d, p, far, which) => {
    const own = [was[d], was[d + 1], was[d + 2]],
      [to, keep] = want(p, own, far, which, marks ? ease(0.36, 0.64, marks[d / 3]) : 0);
    put(d, to.map((c, k) => c * Math.min(1.6, (own[k] + 4) / (far[k] + 4)) ** keep));
  });
}
/** Wrinkles and carved fur go: the picked places come to lie between their neighbours, without shrinking. */
function soften(pick, rounds) {
  for (let r = 0; r < rounds; r++)
    for (const by of [0.5, -0.53]) {
      const next = new Map();
      for (const p of pick) {
        const near = [...round[p]];
        next.set(p, spot[p].map((x, k) => x + by * (near.reduce((s, q) => s + spot[q][k], 0) / near.length - x)));
      }
      for (const [p, to] of next) spot[p] = to;
    }
}
/** Grows (or shrinks) round a middle, as far as `far(x, y, z)` (0..1) says. */
function swell(middle, big, far) {
  for (const p of spot) {
    const w = far(...p);
    if (w) for (let k = 0; k < 3; k++) p[k] = middle[k] + (p[k] - middle[k]) * (1 + ((big[k] ?? big) - 1) * w);
  }
}
/** Which way the skin looks at each place. */
function looks() {
  const look = Array.from({ length: N }, () => [0, 0, 0]);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [P[idx[t]], P[idx[t + 1]], P[idx[t + 2]]],
      out = cross(sub(spot[b], spot[a]), sub(spot[c], spot[a]));
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) look[p][k] += out[k];
  }
  return look.map(unit);
}
/**
 * Below the knee all four legs come to stand on one ground, `long` times as far down as the lowest, and `thick` times as
 * thick. What looks down within `sole` of a foot's lowest spot lies on the ground: no gaps under it.
 */
function stand(knee, between, long, thick, sole = 0) {
  const legs = new Map(),
    look = looks();
  spot.forEach((p, i) => {
    if (p[1] >= knee) return;
    const leg = (p[0] > 0 ? 'right' : 'left') + (p[2] > between ? ' front' : ' hind');
    legs.set(leg, [...(legs.get(leg) ?? []), i]);
  });
  for (const [name, leg] of legs) {
    const lowest = Math.min(...leg.map((i) => spot[i][1]));
    for (const i of leg) if (look[i][1] < -0.25 && spot[i][1] < lowest + sole) spot[i][1] = lowest;
    legs.set(name, leg.map((i) => spot[i]));
  }
  const low = (leg) => Math.min(...leg.map((p) => p[1])),
    ground = knee + (Math.min(...[...legs.values()].map(low)) - knee) * long;
  for (const leg of legs.values()) {
    // the leg's middle at each height
    const middles = leg.map(([, y]) => {
      const s = [0, 0, 0];
      for (const p of leg) {
        const w = Math.max(0, 1 - Math.abs(p[1] - y) / 0.05);
        s[0] += p[0] * w;
        s[1] += p[2] * w;
        s[2] += w;
      }
      return [s[0] / s[2], s[1] / s[2]];
    });
    const longer = (ground - knee) / (low(leg) - knee);
    leg.forEach((p, i) => {
      const w = 1 + (thick - 1) * ease(knee, knee - 0.05, p[1]);
      p[0] = middles[i][0] + (p[0] - middles[i][0]) * w;
      p[2] = middles[i][1] + (p[2] - middles[i][1]) * w;
      p[1] = knee + (p[1] - knee) * longer;
    });
  }
}

// ---------------------------------------------------------------- what each one needs
const lum = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b,
  /** 0 grey .. 1 a full colour */
  full = (c) => (Math.max(...c) - Math.min(...c)) / Math.max(1, ...c);

/** what the lynx is painted with twice */
const TAN = [186, 142, 86],
  CREAM = [228, 212, 182],
  BLACK = [44, 36, 34],
  /** its head grows round this, so many times */
  LYNX_HEAD = [0, 0.03, 0.25],
  LYNX_GROWS = 1.15;

function boar() {
  // a lump under the belly, two stray pegs on the snout, the painted eyes with their scowl
  takeOff(where((x, y, z) => Math.abs(x) < 0.05 && y < -0.1 && z > -0.19 && z < -0.088), 'belly');
  const pegs = toned((c, [x, y, z]) => z > 0.435 && z < 0.466 && y > 0.022 && Math.abs(x) > 0.018 && c[0] > 120 && c[0] - c[2] > 14 && c[1] > c[0] * 0.8);
  takeOff(grow(pegs, 2), 'pegs');
  takeOff(where((x, y, z) => Math.abs(x) > 0.035 && Math.hypot(y - 0.1, (z - 0.32) * 0.9) < 0.053), 'eyes');
  // the snout's end: one dark funnel becomes a flat disc
  takeOff(where((x, y, z) => z > 0.46 && Math.hypot(x - 0.003, (y + 0.024) * 1.15) < 0.046), 'nostrils');
  soften(where((x, y, z) => y > -0.24 && z < 0.44 && z > -0.42 && !(Math.abs(x) > 0.085 && y > 0.155 && z > 0.18)), 5);

  const COAT = [130, 88, 58],
    FACE = [146, 101, 68],
    CREAM = [214, 187, 152],
    PINK = [192, 130, 110],
    INNER = [150, 98, 82],
    LEG = [78, 54, 44],
    MANE = [80, 56, 45],
    HOOF = [50, 43, 41],
    IVORY = [240, 228, 198];
  const hair = toned((c, [x, y, z]) => Math.abs(x) < 0.047 && y > 0.14 && z > -0.13 && z < 0.36 && lum(c) < 98 && full(c) < 0.33),
    tusks = toned((c, [x, y, z]) => z > 0.375 && z < 0.425 && Math.abs(x) > 0.06 && y > -0.03 && c[0] > 128 && c[1] > c[0] * 0.8);
  clean(
    ([x, y, z], own, far, kind) => {
      if (kind === 0) return [MANE, 0.6];
      if (kind === 1) return [IVORY, 0.4];
      const side = Math.abs(x);
      let to = blend(COAT, LEG, ease(-0.11, -0.19, y)),
        keep = 0.45;
      if (y < -0.24) to = blend(to, HOOF, ease(0.3, 0.2, full(own)));
      if (z < -0.42) to = blend(to, LEG, ease(0.0, -0.04, y));
      if (z > 0.18 && y > 0.155 && side > 0.085) to = blend(to, INNER, ease(48, 34, lum(far)));
      else if (z > 0.18) {
        to = blend(to, FACE, ease(0.18, 0.3, z));
        to = blend(to, CREAM, ease(0.5, 0.36, full(far)) * ease(80, 100, lum(far)));
        to = blend(to, PINK, ease(0.402, 0.426, z + (y < -0.03 ? 0.004 : 0)));
        // the mouth hung down to its chin: it goes, and a smile takes its place
        if (z > 0.34) keep = 0.15;
      }
      return [to, keep];
    },
    10,
    [hair, tusks],
  );

  stand(-0.125, -0.05, 0.84, 1.16, 0.04);
  // the tail
  swell([0, 0.09, -0.37], [1.15, 0.72, 0.75], (x, y, z) => (y > -0.2 ? ease(-0.37, -0.41, z) : 0));
  // the ears, then the head with its shorter snout
  for (const side of [-1, 1]) swell([side * 0.095, 0.165, 0.25], 0.76, (x, y, z) => (x * side > 0.05 && z > 0.18 ? ease(0.15, 0.19, y) * ease(0.07, 0.1, x * side) : 0));
  for (const q of spot) if (q[2] > 0.36) q[2] = 0.36 + (q[2] - 0.36) * 0.84;
  swell([0, 0.02, 0.16], 1.2, (x, y, z) => ease(0.11, 0.27, z) * ease(-0.16, -0.08, y));
}

function lynx() {
  tufts();
  // a thorn behind each front leg, and the painted eyes in their black rims
  takeOff(grow(where((x, y, z) => Math.abs(x) > 0.125 && y > -0.125 && y < -0.075 && z > 0.09 && z < 0.135), 1), 'thorns');
  takeOff(where((x, y, z) => z > 0.4 && Math.hypot((Math.abs(x) - 0.055) * 0.9, y - 0.125) < 0.034), 'eyes');
  // a hole in its left ear looked like another eye
  takeOff(where((x, y, z) => x > -0.0865 && Math.hypot(x + 0.074, y - 0.227, z - 0.345) < 0.0205), 'ear');
  // its nose is painted anew
  takeOff(where((x, y, z) => z > 0.455 && Math.hypot((x + 0.0025) / 0.042, (y - 0.069) / 0.03) < 1), 'nose', { keep: true });
  soften(where((x, y, z) => y < 0.24 && !(z > 0.46 && y > 0.05)), 4);
  // a fold where the neck comes out of the back
  sheet(where((x, y, z) => y > 0.11 && z > 0.08 && z < 0.21), spot);

  const BACK = [172, 128, 76],
    PAW = [214, 188, 146],
    SPOT = [104, 70, 46];
  // the tips of its ears and tail lend the coat no colour; they turn black at last
  const black = toned((c, [x, y, z]) => (z < -0.4 || y > 0.26) && lum(c) < 62);
  clean(
    ([x, y, z], own, far, kind, mark) => {
      let to = blend(TAN, BACK, ease(0.06, 0.15, y) * ease(0.3, 0.2, z));
      if (kind === 0 || (y > 0.155 + Math.max(0, 0.345 - z) && z > 0.3 && Math.abs(x) > 0.055)) return [to, 0];
      to = blend(to, CREAM, ease(0.5, 0.34, full(far)));
      to = blend(to, PAW, ease(-0.24, -0.29, y));
      // light round the eyes: a little over them, down to the white of its cheeks
      if (z > 0.4) to = blend(to, CREAM, ease(1.15, 0.7, Math.hypot((Math.abs(x) - 0.056) / 0.036, (y - 0.122) / (y > 0.122 ? 0.03 : 0.045))) * ease(0.165, 0.11, y));
      return [blend(to, SPOT, mark), 0];
    },
    10,
    [black],
    ([x, y, z], own, far) => {
      const side = Math.abs(x);
      // its face gets its stripes at last; strokes along its belly, hooks on its chest and a scribble on a front leg go
      if ((z > 0.325 && (y < 0.15 || z > 0.4)) || y > 0.21 || y < -0.2 || (y < -0.165 && z < 0) || (y < -0.03 && z > -0.09 && z < 0.06)) return 0;
      if (y < 0 && z > 0.14 && (side < 0.125 || (y < -0.12 && z < 0.21))) return 0;
      // so do the shades where its tail, its neck and its white begin
      if ((z < -0.285 && z > -0.335) || (z > 0.26 && y > 0.02 && y < 0.14) || full(far) < 0.44) return 0;
      // spots are brown; the stains between its limbs are orange
      return (lum(own) + 4) / (lum(far) + 4) < 0.8 && full(own) < 0.695 ? 1 : 0;
    },
  );

  // its whiskers hung down in two long points
  for (const p of spot) if (p[1] < 0.045 && Math.abs(p[0]) > 0.04) p[1] = 0.045 + (p[1] - 0.045) * (1 - 0.42 * ease(0.3, 0.33, p[2]));
  stand(-0.14, 0.04, 0.87, 1.09, 0.02);
  // the tail
  swell([0, 0.06, -0.3], [1.1, 1, 0.75], (x, y, z) => (y > -0.12 ? ease(-0.3, -0.36, z) : 0));
  swell(LYNX_HEAD, LYNX_GROWS, (x, y, z) => ease(0.16, 0.34, z + 0.35 * y) * ease(-0.16, -0.08, y));
}
/** Its black tips, the insides of its ears, its nose and its stripes. */
function lynxFace(p, c, look) {
  if (p[2] < -0.3) return blend(c, BLACK, ease(-0.384, -0.387, p[2] - 0.2 * p[1]));
  // the head in the measures it had before it grew
  const [x, y, z] = p.map((v, k) => LYNX_HEAD[k] + (v - LYNX_HEAD[k]) / LYNX_GROWS),
    side = Math.abs(x);
  if (z < 0.29) return null;
  if (y > 0.155 && side > 0.055) {
    // seen from the front, [x out, y]
    const cup = x > 0 ? [[0.076, 0.224], [0.1, 0.25], [0.155, 0.288], [0.159, 0.24], [0.151, 0.202], [0.143, 0.178], [0.118, 0.192], [0.092, 0.206], [0.076, 0.224]] : [[0.064, 0.224], [0.1, 0.252], [0.152, 0.287], [0.156, 0.24], [0.146, 0.202], [0.12, 0.168], [0.108, 0.18], [0.09, 0.208], [0.064, 0.224]],
      deep = ease(0.075, 0.015, Math.hypot(side - 0.136, (y - 0.19) * 0.8));
    if (look[2] > -0.4) c = blend(c, blend([190, 150, 122], [124, 84, 68], deep), ease(-0.0008, 0.0008, inside(cup, x, y)));
    // its back is black at the top, the tuft all round
    return blend(c, BLACK, Math.max(ease(0.297, 0.299, y), ease(0.266, 0.269, y + 0.25 * (side - 0.12)) * ease(0, -0.16, look[2])));
  }
  if (z > 0.455) c = blend(c, [196, 118, 110], ease(-0.0008, 0.0008, inside([[0, 0.0885], [0.014, 0.0885], [0.025, 0.085], [0.0295, 0.0795], [0.026, 0.073], [0.015, 0.0665], [0, 0.0635]], x + 0.0025, y)));
  /** a stroke, thick in its middle */
  const stroke = (line, thick, color) => {
    const [far, t] = along(line, [x, y, z], look),
      wide = thick * (0.4 + 0.6 * Math.sin(Math.PI * t));
    c = blend(c, color, ease(wide + 0.0008, wide - 0.0008, far));
  };
  // from the corner of each eye down its cheek
  if (y < 0.16 && look[0] * Math.sign(x) + look[2] > 0.2) stroke(x > 0 ? [[0.088, 0.143, 0.436], [0.101, 0.136, 0.427], [0.116, 0.125, 0.418], [0.133, 0.105, 0.403], [0.141, 0.086, 0.39], [0.1395, 0.066, 0.383], [0.138, 0.046, 0.375], [0.138, 0.03, 0.367]] : [[-0.086, 0.143, 0.422], [-0.096, 0.134, 0.41], [-0.109, 0.121, 0.394], [-0.12, 0.105, 0.38], [-0.123, 0.088, 0.367], [-0.119, 0.07, 0.36], [-0.113, 0.05, 0.355], [-0.109, 0.03, 0.35]], 0.0056, [66, 48, 40]);
  // three on its forehead
  if (y > 0.18 && z > 0.36 && side < 0.05) for (const [low, top, high] of [[0, 0, 0.228], [0.021, 0.028, 0.221], [-0.025, -0.032, 0.221]]) stroke([[low, 0.194, 0.438], [top, high, 0.41]], 0.0036, [126, 86, 54]);
  return c;
}

/** The tufts on its ears were a hook and a stump: both become points. */
function tufts() {
  for (const side of [-1, 1]) {
    const foot = 0.303,
      tuft = [...where((x, y) => x * side > 0.1 && y > foot)].map((p) => spot[p]),
      ring = spot.filter(([x, y]) => x * side > 0.1 && Math.abs(y - foot) < 0.008),
      from = [0, 1, 2].map((k) => ring.reduce((s, p) => s + p[k], 0) / ring.length),
      far = Math.max(...tuft.map((p) => Math.hypot(...sub(p, from)))),
      up = unit([side * 0.28, 1, -0.05]);
    // where along the tuft each spot is (0 foot .. 1 end), and the tuft's middle there
    const along = tuft.map((p) => Math.hypot(...sub(p, from)) / far),
      middle = (f) => {
        const s = [0, 0, 0, 0];
        tuft.forEach((p, i) => {
          const w = Math.max(0, 1 - Math.abs(along[i] - f) / 0.25);
          for (let k = 0; k < 3; k++) s[k] += p[k] * w;
          s[3] += w;
        });
        return [0, 1, 2].map((k) => s[k] / s[3]);
      },
      middles = along.map(middle);
    tuft.forEach((p, i) => {
      const f = along[i],
        o = sub(p, middles[i]),
        thin = Math.min(1, (0.0125 * (1 - f) + 0.0012) / (Math.hypot(...o) || 1)),
        to = add(add(from, up, 0.058 * f), o, thin);
      for (let k = 0; k < 3; k++) p[k] = to[k];
    });
  }
}

const dark = ([r, g, b]) => r + g + b < 230 && r - b < 40,
  red = ([r, g, b]) => r > 105 && g < r * 0.45 && b < r * 0.45;

/** Painted eyes go, and the bumps they were on: beads take their place. */
const oldEyes = (near) => takeOff(grow(toned((c, p) => dark(c) && near(p)), 2), 'eyes');

/**
 * The brows over a grouse's painted eyes looked cross, and go with the eyes: beads and combs take their place.
 * bill: the places of its beak, which stays; head: the head's colour, also for what is still redder than `most` round the eyes.
 */
function plainFace(eye, bill, head, most) {
  const near = ([x, y, z]) => z > 0.24 && Math.hypot(Math.abs(x) - eye[0], y - eye[1]) < 0.095 && Math.abs(x) > 0.045,
    lumps = grow(toned((c, p) => near(p) && (red(c) || (dark(c) && Math.hypot(Math.abs(p[0]) - eye[0], p[1] - eye[1]) < 0.06))), 2);
  takeOff(new Set([...lumps].filter((p) => !bill.has(p))), 'eyes and brows', { as: [[bill, head]] });
  tint(where((x, y, z) => y > 0.22 && y < 0.36 && z > 0.2), (_, c) => (c[0] > c[1] * most ? head.map((k) => (k * (c[1] + c[2])) / (head[1] + head[2])) : null));
}

/** The dark bib in its white rim looked like a mouth wide open: the head's own feathers take its place, a little paler at the throat. Its crest, a finger from the front, tapers. */
function hazelHen() {
  const head = [155, 133, 110],
    beak = [[0, 0.3165], [0.02, 0.3145], [0.035, 0.302], [0.05, 0.286], [0.061, 0.27], [0.057, 0.259], [0.04, 0.25], [0.02, 0.2435], [0, 0.2415]],
    rim = [[0, 0.33], [0.04, 0.3], [0.064, 0.272], [0.088, 0.257], [0.099, 0.236], [0.104, 0.21], [0.109, 0.18], [0.109, 0.152], [0.08, 0.129], [0.052, 0.108], [0.026, 0.096], [0, 0.0905]];
  const bill = where((x, y, z) => z > 0.34 && inside(beak, x, y) > -0.003);
  plainFace([0.094, 0.3], bill, head, 1.32);
  const bib = where((x, y, z) => z > 0.25 && y > 0.08 && y < 0.3 && inside(rim, x, y) > -0.004);
  takeOff(new Set([...bib].filter((p) => !bill.has(p) || inside(beak, ...spot[p]) < 0.002)), 'bib', {
    keep: true,
    as: [[bill, head]],
    then([x, y, z], c, was) {
      if (z > 0.335 && inside(beak, x, y) > 0) return was[0] + was[1] + was[2] < 330 && was[0] - was[2] < 26 ? was : [70, 67, 67];
      return blend(c, [232, 216, 192], 0.55 * ease(1.25, 0.25, Math.hypot(x / 0.092, (y - 0.185) / 0.085)));
    },
  });
  for (const p of where((x, y, z) => y > 0.365 && z > 0.05)) {
    const [x, y, z] = spot[p],
      t = Math.max(0, (y - 0.385) / 0.115);
    spot[p] = [x * (1 + ease(0.365, 0.395, y) * (0.5 - 0.95 * t)), y > 0.39 ? 0.39 + (y - 0.39) * 0.88 : y, z];
  }
}

function ptarmigan() {
  const beak = [[0, 0.324], [0.02, 0.32], [0.04, 0.302], [0.056, 0.276], [0.051, 0.261], [0.03, 0.248], [0, 0.242]];
  plainFace([0.106, 0.32], where((x, y, z) => z > 0.41 && inside(beak, x, y) > -0.003), [238, 236, 234], 1.06);
}

if (animal.fix) {
  animal.fix();
  spread(idx);
}
for (let v = 0; v < n; v++) pos.set(spot[P[v]], v * 3);

// ---------------------------------------------------------------- fewer triangles
/** an eye: rings round, steps from its rim to its middle, and the corners of its glint */
const ROUND = 10,
  UP = 3,
  GLINT = 6,
  EYES = 2 * (ROUND * (2 * UP - 1) + GLINT),
  /** a comb: steps along it and corners round it; it runs out to a point at both ends */
  ALONG = 9,
  CORD = 6,
  COMBS = animal.combs ? 2 * 2 * CORD * (ALONG - 1) : 0,
  NOSTRILS = (animal.nostrils?.length ?? 0) * ROUND,
  MOUTH = (animal.mouth ?? []).reduce((sum, [, line]) => sum + 2 * (line.length - 1), 0);
const [thin, off] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [0.4, 0.4], null, (TRIANGLES - EYES - COMBS - NOSTRILS - MOUTH) * 3, 0.05, []);
console.log(`${F} -> ${thin.length / 3} triangles, off by ${(off * 100).toFixed(2)}%`);
if (animal.close) apart(thin);
if (animal.detail) {
  detail(thin, animal.detail);
  spread(thin);
}
const xyz = [],
  st = [];
const K = (SIDE - SPARE) / SIDE;
for (const v of thin) {
  xyz.push(at(v));
  st.push([uv[v * 2], uv[v * 2 + 1] * K]);
}

// ---------------------------------------------------------------- the eyes: shining beads
const DARK = [28, 22, 21],
  WHITE = [250, 250, 246],
  RED = [214, 58, 44],
  NOSE = [92, 56, 46];
/** the spare rows' colours, side by side */
const INKS = [DARK, WHITE, RED, NOSE].slice(0, animal.mouth ? 4 : 3);
const low = 1 - SPARE / SIDE / 2; // the middle of the spare rows
/**
 * Where a line from outside meets the head, and which way the skin looks round there. The line runs
 * along x (from the right: 1, or the left: -1) at height y and depth `at2`, or along z from the front at x = `at2`.
 */
function skin(from, y, at2, wide) {
  const side = from === 'left' ? -1 : 1,
    [along, over] = from === 'front' ? [2, 0] : [0, 2];
  let best = null;
  const look = [0, 0, 0];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [at(idx[t]), at(idx[t + 1]), at(idx[t + 2])],
      nrm = cross(sub(b, a), sub(c, a)),
      m = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    if (nrm[along] * side > 0 && m[along] * side > 0.03 && Math.hypot(m[1] - y, m[over] - at2) < wide) for (let k = 0; k < 3; k++) look[k] += nrm[k];
    const D = (b[over] - a[over]) * (c[1] - a[1]) - (c[over] - a[over]) * (b[1] - a[1]);
    if (!D) continue;
    const u = ((at2 - a[over]) * (c[1] - a[1]) - (c[over] - a[over]) * (y - a[1])) / D,
      w = ((b[over] - a[over]) * (y - a[1]) - (at2 - a[over]) * (b[1] - a[1])) / D;
    if (u < 0 || w < 0 || u + w > 1) continue;
    const far = a[along] + u * (b[along] - a[along]) + w * (c[along] - a[along]);
    if (best && far * side <= best[along] * side) continue;
    best = [0, y, 0];
    best[along] = far;
    best[over] = at2;
  }
  return { on: best, look: unit(look) };
}
const face = (a, b, c, color) => {
  xyz.push(a, b, c);
  for (let k = 0; k < 3; k++) st.push([(INKS.indexOf(color) + 0.5) / INKS.length, low]);
};
for (const [from, y, at2, SIZE, deep = from === 'front' ? 0.6 : 0.3] of animal.eyes) {
  const flat = from === 'front',
    { on, look: out } = skin(from, y, at2, 0.035),
    // on a face both look more ahead than its skin; the glints lie to its middle, on the sides of a head ahead
    look = flat ? unit([out[0] * 0.6, Math.min(out[1], 0.1), out[2]]) : out,
    way = flat ? [-Math.sign(at2), 0, 0] : [0, 0, 1],
    ahead = unit(sub(way, look.map((x) => x * dot3(way, look)))),
    side = Math.sign(cross(ahead, look)[1]),
    up = unit(cross(ahead, look).map((x) => x * side)),
    middle = add(on, look, -SIZE * deep);
  /** a spot on the bead: `r` from its middle (0) to its rim (1), `a` round it */
  const bead = (r, a, big = 1) => {
    const h = Math.cos(r * 1.75),
      w = Math.sin(r * 1.75);
    return add(add(add(middle, look, SIZE * big * h), ahead, SIZE * big * w * Math.cos(a)), up, SIZE * big * w * Math.sin(a));
  };
  // each face looks out from the bead
  const turn = (a, b, c, color) => (dot3(cross(sub(b, a), sub(c, a)), sub(a, middle)) > 0 ? face(a, b, c, color) : face(a, c, b, color));
  for (let i = 0; i < ROUND; i++) {
    const [a, b] = [i, i + 1].map((k) => (k / ROUND) * Math.PI * 2);
    for (let r = 0; r < UP; r++) {
      const [q, s] = [r / UP, (r + 1) / UP];
      turn(bead(s, a), bead(s, b), bead(q, a), DARK);
      if (r) turn(bead(q, a), bead(s, b), bead(q, b), DARK);
    }
  }
  // the glint: up and a little ahead, on both sides the same
  const g = bead(0.36, 0.95, 1.03),
    gn = unit(sub(g, middle)),
    gx = unit(cross(up, gn)),
    gy = cross(gn, gx);
  const rim = (k) => add(add(g, gx, SIZE * 0.19 * Math.cos((k / GLINT) * Math.PI * 2)), gy, SIZE * 0.19 * Math.sin((k / GLINT) * Math.PI * 2));
  for (let k = 0; k < GLINT; k++) face(g, rim(k), rim(k + 1), WHITE);
  if (animal.combs) comb(on, look, up, ahead.map((x) => -x), SIZE * 1.42);
}

for (const [x, y, w, h] of animal.nostrils ?? []) {
  const { on, look } = skin('front', y, x, 0.03),
    across = unit(cross([0, 1, 0], look)),
    up = cross(look, across),
    middle = add(on, look, 0.0015),
    rim = (k) => add(add(middle, across, w * Math.cos((k / ROUND) * Math.PI * 2)), up, h * Math.sin((k / ROUND) * Math.PI * 2));
  for (let k = 0; k < ROUND; k++) face(middle, rim(k), rim(k + 1), NOSE);
}
for (const [from, spots] of animal.mouth ?? []) {
  const line = spots.map(([along, y]) => skin(from, y, along, 0.02));
  const edge = line.map(({ on, look }, i) => {
    const way = unit(sub(line[Math.min(i + 1, line.length - 1)].on, line[Math.max(i - 1, 0)].on)),
      over = unit(cross(look, way)),
      mid = add(on, look, 0.0022),
      thick = 0.0012 + 0.0016 * Math.sin((Math.PI * i) / (line.length - 1));
    return [add(mid, over, thick), add(mid, over, -thick)];
  });
  const out = (a, b, c, look) => (dot3(cross(sub(b, a), sub(c, a)), look) > 0 ? face(a, b, c, NOSE) : face(a, c, b, NOSE));
  for (let i = 0; i + 1 < edge.length; i++) {
    out(edge[i][0], edge[i][1], edge[i + 1][0], line[i].look);
    out(edge[i][1], edge[i + 1][1], edge[i + 1][0], line[i].look);
  }
}

/** Where a line against `look` comes down on the head near `p`. */
function land(p, look) {
  let best = null;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [at(idx[t]), at(idx[t + 1]), at(idx[t + 2])],
      e = sub(b, a),
      g = sub(c, a),
      h = cross(look, g),
      D = dot3(e, h);
    if (Math.abs(D) < 1e-12) continue;
    const o = sub(p, a),
      u = dot3(o, h) / D,
      q = cross(o, e),
      w = dot3(look, q) / D,
      far = dot3(g, q) / D;
    if (u < 0 || w < 0 || u + w > 1 || Math.abs(far) > 0.06 || (best !== null && far < best)) continue;
    best = far;
  }
  return add(p, look, best ?? 0);
}
/** A grouse's red comb: a cord bowed over the eye, on the skin, its outer end hanging lower (a cross look comes from the inner one). */
function comb(eye, look, up, out2, far) {
  const rings = [];
  for (let i = 0; i <= ALONG; i++) {
    const f = i / ALONG,
      turn = -0.6 + 1.7 * f,
      p = add(add(eye, up, far * Math.cos(turn)), out2, far * Math.sin(turn)),
      thick = 0.0095 * Math.sqrt(Math.max(0, Math.sin(Math.PI * f ** 0.9))),
      on = land(p, look),
      along = unit(add(out2.map((x) => x * Math.cos(turn)), up, -Math.sin(turn))),
      over = unit(cross(along, look));
    const mid = add(on, look, thick * 0.35);
    rings.push(i === 0 || i === ALONG ? [mid] : Array.from({ length: CORD }, (_, k) => add(add(mid, look, thick * Math.cos((k / CORD) * Math.PI * 2)), over, thick * Math.sin((k / CORD) * Math.PI * 2))));
  }
  const middle = (r) => [0, 1, 2].map((k) => r.reduce((s, p) => s + p[k], 0) / r.length);
  for (let i = 0; i < ALONG; i++) {
    const [a, b] = [rings[i], rings[i + 1]],
      m = middle([middle(a), middle(b)]);
    // looking out from the cord's middle
    const push = (x, y, z) => (dot3(cross(sub(y, x), sub(z, x)), sub(middle([x, y, z]), m)) > 0 ? face(x, y, z, RED) : face(x, z, y, RED));
    for (let k = 0; k < CORD; k++) {
      const j = (k + 1) % CORD;
      if (a.length > 1) push(a[k], a[j], b[k % b.length]);
      if (b.length > 1) push(a[j % a.length], b[j], b[k]);
    }
  }
}

// ---------------------------------------------------------------- the picture, and the file: the head to -z like the other animals
const eyes = Buffer.alloc(SIDE * SPARE * 3);
for (let i = 0; i < SIDE * SPARE; i++) eyes.set(INKS[Math.floor(((i % SIDE) * INKS.length) / SIDE)], i * 3);
const picture = await sharp({ create: { width: SIDE, height: SIDE, channels: 3, background: { r: 0, g: 0, b: 0 } } })
  .composite([
    { input: await sharp(tex, { raw: { width: TW, height: TH, channels: 3 } }).resize(SIDE, SIDE - SPARE, { fit: 'fill' }).png().toBuffer(), left: 0, top: 0 },
    { input: eyes, raw: { width: SIDE, height: SPARE, channels: 3 }, left: 0, top: SIDE - SPARE },
  ])
  .webp({ quality: 86 })
  .toBuffer();
const flat = new Float32Array(xyz.length * 3),
  nor = new Float32Array(xyz.length * 3);
for (let i = 0; i < xyz.length; i += 3) {
  const t = [xyz[i], xyz[i + 1], xyz[i + 2]].map(([x, y, z]) => [-x, y, -z]),
    m = unit(cross(sub(t[1], t[0]), sub(t[2], t[0])));
  for (let j = 0; j < 3; j++) {
    flat.set(t[j], (i + j) * 3);
    nor.set(m, (i + j) * 3);
  }
}
const doc = new Document(),
  buffer = doc.createBuffer();
doc.createExtension(EXTTextureWebP).setRequired(true);
const array = (type, data) => doc.createAccessor().setType(type).setArray(data).setBuffer(buffer);
const mesh = doc.createMesh(name).addPrimitive(
  doc
    .createPrimitive()
    .setAttribute('POSITION', array('VEC3', flat))
    .setAttribute('NORMAL', array('VEC3', nor))
    .setAttribute('TEXCOORD_0', array('VEC2', Float32Array.from(st.flat())))
    .setMaterial(doc.createMaterial(name).setBaseColorTexture(doc.createTexture(name).setImage(picture).setMimeType('image/webp')).setMetallicFactor(0).setRoughnessFactor(0.9)),
);
doc.createScene().addChild(doc.createNode(name).setMesh(mesh));
await doc.transform(prune(), dedup(), weld(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
const bytes = await io.writeBinary(doc);
writeFileSync(out, bytes);
console.log(`${out}: ${xyz.length / 3} triangles, ${(bytes.length / 1024).toFixed(0)}KB`);

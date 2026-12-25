// Makes the game's animals from their generated originals (one picture each, turned into 3D once).
//
//   node tools/remake_animals.mjs <boar|lynx|moose|hazel_hen|ptarmigan> <original.glb> <out.glb>
//
// What an original gets on the way (see ANIMALS): lumps and ragged ends go, and its blurred
// painted eyes become shining beads like the other animals'. The colours are its own but for
// the few places named there. It is thinned out to the other animals' size, with flat faces
// like theirs.

import { readFileSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

/**
 * Each animal in its original's measures: the original is one unit long, head +z, up +y.
 * back: it came with its head to -z and is turned round first; pale: its colours came out
 * darker than its picture's and are lifted back; eyes: [the side (or in front) it is looked at
 * from, height, depth (or x), its size, how deep it sits in that]; combs: a grouse's red brow over each eye;
 * fix: what else it needs, before the eyes go in.
 */
const ANIMALS = {
  boar: { eyes: [['right', 0.091, 0.3235, 0.026], ['left', 0.095, 0.3225, 0.026]], fix: boar },
  lynx: { pale: true, eyes: [['front', 0.106, -0.096, 0.04, 0.34], ['front', 0.106, 0.096, 0.04, 0.34]], fix: lynx },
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
/** triangles in all, the picture's side, and its rows kept free at the bottom for the colours of the beads and combs */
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
/** Every dot of the picture on the faces that touch a picked place, and two dots round them: `f(its three corners, b, e, where in the picture)`. */
function dots(pick, f) {
  let faces = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    if (!v.some((x) => pick.has(P[x]))) continue;
    faces++;
    const q = v.map((x) => [uv[x * 2] * TW, uv[x * 2 + 1] * TH]),
      D = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    if (Math.abs(D) < 1e-6) continue;
    const m = 2 / Math.sqrt(Math.abs(D)),
      xs = q.map((p) => p[0]),
      ys = q.map((p) => p[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys) - 2)); y <= Math.min(TH - 1, Math.max(...ys) + 2); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs) - 2)); x <= Math.min(TW - 1, Math.max(...xs) + 2); x++) {
        const b = ((x + 0.5 - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (y + 0.5 - q[0][1])) / D,
          e = ((q[1][0] - q[0][0]) * (y + 0.5 - q[0][1]) - (x + 0.5 - q[0][0]) * (q[1][1] - q[0][1])) / D;
        if (b < -m || e < -m || b + e > 1 + m) continue;
        f(v, b, e, (y * TW + x) * 3);
      }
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
/** The picture between the pieces of the skin takes the colours at their edges: a thinned-out face may reach over an edge, and must not find an old colour there. */
function spread() {
  const on = new Uint8Array(TW * TH);
  for (let t = 0; t < idx.length; t += 3) {
    const q = [0, 1, 2].map((k) => [uv[idx[t + k] * 2] * TW, uv[idx[t + k] * 2 + 1] * TH]),
      D = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    if (Math.abs(D) < 1e-6) continue;
    const [xs, ys] = [0, 1].map((k) => q.map((p) => p[k]));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(TH - 1, Math.max(...ys)); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(TW - 1, Math.max(...xs)); x++) {
        const b = ((x + 0.5 - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (y + 0.5 - q[0][1])) / D,
          e = ((q[1][0] - q[0][0]) * (y + 0.5 - q[0][1]) - (x + 0.5 - q[0][0]) * (q[1][1] - q[0][1])) / D;
        if (b >= 0 && e >= 0 && b + e <= 1) on[y * TW + x] = 1;
      }
  }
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
/** 0 at a, 1 at b, softly in between */
const ease = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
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

// ---------------------------------------------------------------- what each one needs
/** Its front feet stood in the air; a lump under the belly and two stray pegs on the snout. */
function boar() {
  takeOff(where((x, y, z) => Math.abs(x) < 0.05 && y < -0.1 && z > -0.19 && z < -0.088), 'belly');
  /** ivory: the pegs' colour on the pink and brown of the snout */
  const ivory = new Set();
  for (let v = 0; v < n; v++) {
    const d = dot(uv[v * 2], uv[v * 2 + 1]),
      [x, y, z] = at(v);
    if (z > 0.435 && z < 0.466 && y > 0.022 && Math.abs(x) > 0.018 && tex[d] > 120 && tex[d] - tex[d + 2] > 14 && tex[d + 1] > tex[d] * 0.8) ivory.add(P[v]);
  }
  takeOff(grow(ivory, 2), 'pegs');
  const lowest = (f) => Math.min(...spot.filter((p) => f(p[2])).map((p) => p[1]));
  const hind = lowest((z) => z < -0.05),
    front = lowest((z) => z > -0.05),
    knee = -0.125,
    longer = (hind - knee) / (front - knee);
  for (const p of spot) if (p[2] > -0.05 && p[1] < knee) p[1] = knee + (p[1] - knee) * longer;
  console.log(`front legs ${((longer - 1) * 100).toFixed(0)}% longer`);
}

const dark = ([r, g, b]) => r + g + b < 230 && r - b < 40,
  red = ([r, g, b]) => r > 105 && g < r * 0.45 && b < r * 0.45;

/** The fur on its cheeks hung white from the white muzzle like a moustache: it is sandy like the coat, and shorter. Two crooked knobs over its eyes go. */
function lynx() {
  const cheek = where((x, y, z) => Math.abs(x) > 0.15 && y < 0.03 && y > -0.15 && z > 0.16 && z < 0.34);
  tint(cheek, ([x, y], c) => {
    const sum = c[0] + c[1] + c[2],
      far = ease(0.155, 0.2, Math.abs(x)) * ease(0.03, -0.01, y);
    // the dark bar between muzzle and tuft stays
    return blend(c, [226, 187, 128].map((k) => (k * sum) / 600), far * 0.8 * ease(210, 420, sum));
  });
  for (const p of cheek) {
    const [x, y, z] = spot[p],
      far = ease(0.17, 0.24, Math.abs(x));
    // towards its root
    spot[p] = add([x, y, z], sub([Math.sign(x) * 0.17, -0.04, 0.27], [x, y, z]), 0.24 * far);
  }
  oldEyes(([x, y, z]) => z > 0.28 && Math.hypot(Math.abs(x) - 0.095, y - 0.105) < 0.05);
  const over = where((x, y, z) => Math.abs(x) > 0.06 && y > 0.14 && y < 0.2 && z > 0.28);
  takeOff(new Set([...grow(toned((c, [x, y, z]) => c[0] + c[1] + c[2] < 430 && Math.abs(x) > 0.07 && Math.abs(x) < 0.135 && y > 0.14 && y < 0.18 && z > 0.3), 3)].filter((p) => over.has(p))), 'knobs');
}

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
  spread();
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
  COMBS = animal.combs ? 2 * 2 * CORD * (ALONG - 1) : 0;
const [thin, off] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [0.4, 0.4], null, (TRIANGLES - EYES - COMBS) * 3, 0.05, []);
console.log(`${F} -> ${thin.length / 3} triangles, off by ${(off * 100).toFixed(2)}%`);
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
  RED = [214, 58, 44];
/** the spare rows' colours, side by side */
const INKS = [DARK, WHITE, RED];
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

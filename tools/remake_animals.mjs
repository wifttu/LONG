// Makes the game's animals from their generated originals (one picture each, turned into 3D once).
//
//   node tools/remake_animals.mjs <boar|lynx|moose|hazel_hen|ptarmigan> <original.glb> <out.glb>
//
// What an original gets on the way (see ANIMALS): every foot reaches the ground, lumps and
// ragged ends go, and its blurred painted eyes become shining beads like the other animals'.
// The colours are its own. It is thinned out to the other animals' size, with flat faces
// like theirs.

import { readFileSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

/**
 * Each animal in its original's measures: the original is one unit long, head +z, up +y.
 * eyes: [the side (or in front) it is looked at from, height, and depth (or x), its size];
 * legs: [the knee's height, the depth between front and hind legs (none: two legs)]: below the
 * knee each leg grows until its foot stands as low as the lowest; fix: what else it needs, before that.
 */
const ANIMALS = {
  boar: { eyes: [['right', 0.091, 0.3235, 0.026], ['left', 0.095, 0.3225, 0.026]], fix: boar },
  lynx: { eyes: [['front', 0.124, -0.0575, 0.024], ['front', 0.124, 0.0545, 0.024]], legs: [-0.17, 0], fix: lynx },
  moose: { eyes: [['right', 0.122, 0.334, 0.0145], ['left', 0.121, 0.329, 0.0145]], legs: [-0.2, -0.1] },
  hazel_hen: { eyes: [['right', 0.263, 0.363, 0.0225], ['left', 0.264, 0.363, 0.0225]], legs: [-0.33], fix: hazelHen },
  ptarmigan: { eyes: [['right', 0.319, 0.36, 0.0185], ['left', 0.319, 0.365, 0.0185]], legs: [-0.33] },
};
const [name, src, out] = process.argv.slice(2);
const animal = ANIMALS[name];
if (!animal || !src || !out) {
  console.error(`usage: node tools/remake_animals.mjs <${Object.keys(ANIMALS).join('|')}> <original.glb> <out.glb>`);
  process.exit(1);
}
/** triangles in all, the picture's side, and its rows kept free at the bottom for the eyes' two colours */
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
const { data: tex, info } = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const [TW, TH] = [info.width, info.height];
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
/** Takes a lump off: its places go down to a smooth skin through the ones round it, and so do its colours. */
function takeOff(pick, what) {
  // a place's colour, from its corners in the picture
  const tone = Array.from({ length: N }, () => [0, 0, 0, 0]);
  for (let v = 0; v < n; v++) {
    const d = dot(uv[v * 2], uv[v * 2 + 1]);
    for (let k = 0; k < 3; k++) tone[P[v]][k] += tex[d + k];
    tone[P[v]][3]++;
  }
  const color = tone.map((c) => [c[0] / c[3], c[1] / c[3], c[2] / c[3]]);
  sheet(pick, spot);
  sheet(pick, color);
  let faces = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    if (!v.some((x) => pick.has(P[x]))) continue;
    faces++;
    // its spot in the picture, two dots wider all round
    const q = v.map((x) => [uv[x * 2] * TW, uv[x * 2 + 1] * TH]),
      c = v.map((x) => color[P[x]]),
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
        for (let k = 0; k < 3; k++) tex[(y * TW + x) * 3 + k] = Math.min(255, Math.max(0, c[0][k] + b * (c[1][k] - c[0][k]) + e * (c[2][k] - c[0][k])));
      }
  }
  console.log(`${what}: ${pick.size} places, ${faces} faces`);
}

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

/** The tufts on its ears were a hook and a stump: both become points. Two thorns behind the front legs go. */
function lynx() {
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
        thin = Math.min(1, (0.0125 * (1 - f) + 0.0012) / (Math.hypot(...o) || 1));
      const to = add(add(from, up, 0.058 * f), o, thin);
      for (let k = 0; k < 3; k++) p[k] = to[k];
    });
  }
  for (const side of [-1, 1]) {
    const thorn = grow(where((x, y, z) => x * side > 0.125 && y > -0.125 && y < -0.075 && z > 0.09 && z < 0.135), 1);
    sheet(thorn, spot);
    console.log(`thorn: ${thorn.size} places`);
  }
}

/** Its toes pointed up: they lie flat. */
function hazelHen() {
  for (const p of spot) if (p[1] < -0.33) p[1] -= 0.115 * (p[2] - 0.04) * Math.min(1, (-0.33 - p[1]) / 0.03);
}

/** Below the knee every leg grows until its foot stands as low as the lowest one. */
function level(knee, between) {
  const legs = new Map();
  for (const p of spot) {
    if (p[1] >= knee) continue;
    const leg = (p[0] > 0 ? 'right' : 'left') + (between === undefined ? '' : p[2] > between ? ' front' : ' hind');
    legs.set(leg, [...(legs.get(leg) ?? []), p]);
  }
  const low = (leg) => Math.min(...leg.map((p) => p[1])),
    ground = Math.min(...[...legs.values()].map(low));
  for (const [which, leg] of legs) {
    const longer = (ground - knee) / (low(leg) - knee);
    for (const p of leg) p[1] = knee + (p[1] - knee) * longer;
    console.log(`${which} leg ${((longer - 1) * 100).toFixed(1)}% longer`);
  }
}

animal.fix?.();
if (animal.legs) level(...animal.legs);
for (let v = 0; v < n; v++) pos.set(spot[P[v]], v * 3);

// ---------------------------------------------------------------- fewer triangles
/** an eye: rings round, steps from its rim to its middle, and the corners of its glint */
const ROUND = 10,
  UP = 3,
  GLINT = 6,
  EYES = 2 * (ROUND * (2 * UP - 1) + GLINT);
const [thin, off] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [0.4, 0.4], null, (TRIANGLES - EYES) * 3, 0.05, []);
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
  WHITE = [250, 250, 246];
const low = 1 - SPARE / SIDE / 2; // the middle of the spare rows: dark on the left, white on the right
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
  for (let k = 0; k < 3; k++) st.push([color === DARK ? 0.25 : 0.75, low]);
};
for (const [from, y, at2, SIZE] of animal.eyes) {
  const flat = from === 'front',
    { on, look: out } = skin(from, y, at2, 0.035),
    // on a flat face both look ahead, set deeper, their glints to the same side; on the sides of a head the glints lie ahead
    look = flat ? unit([out[0], Math.min(out[1], 0.1), out[2]]) : out,
    way = flat ? [1, 0, 0] : [0, 0, 1],
    ahead = unit(sub(way, look.map((x) => x * dot3(way, look)))),
    side = Math.sign(cross(ahead, look)[1]),
    up = unit(cross(ahead, look).map((x) => x * side)),
    middle = add(on, look, -SIZE * (flat ? 0.6 : 0.3));
  /** a spot on the bead: `r` from its middle (0) to its rim (1), `a` round it */
  const bead = (r, a, big = 1) => {
    const h = Math.cos(r * 1.75),
      w = Math.sin(r * 1.75);
    return add(add(add(middle, look, SIZE * big * h), ahead, SIZE * big * w * Math.cos(a)), up, SIZE * big * w * Math.sin(a));
  };
  const turn = (a, b, c, color) => (side > 0 ? face(a, b, c, color) : face(a, c, b, color));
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
}

// ---------------------------------------------------------------- the picture, and the file: the head to -z like the other animals
const eyes = Buffer.alloc(SIDE * SPARE * 3);
for (let i = 0; i < SIDE * SPARE; i++) eyes.set(i % SIDE < SIDE / 2 ? DARK : WHITE, i * 3);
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

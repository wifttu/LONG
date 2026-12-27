// Seats the wardrobe's bags on the back: the last step after tools/fit_wear.mjs (or by itself, on the game's own models).
// A bag is as big as the back (from the shoulders to the hips) and never reaches into the head; the side towards the
// wearer is pressed flat and follows the round of the back, so that a tail or spines there don't hold it off; it hangs
// straight, or clearly across the back when it is long (swords, skis).
//
//   node tools/seat_packs.mjs <models' folder> <results' folder> [<id>…]      (files: wear_pack_<id>.glb)

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { SEAT } from './packseat.mjs';
import { SPINE } from './wearspace.mjs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

// ---------------------------------------------------------------- the player (chibi.ts; heights from the feet, 1 tall)
/** the body's radius up its height, and how flat it is from front to back */
const TORSO = [[0.146, 0.215], [0.149, 0.27], [0.141, 0.35], [0.129, 0.42], [0.122, 0.47]],
  FLAT = 0.84;
/** how far behind the spine the back is, `x` beside it at height `y` (at the sides it does not follow the body all the way round) */
function back(x, y) {
  const Y = clamp(y, TORSO[0][1], TORSO.at(-1)[1]);
  let i = 0;
  while (i < TORSO.length - 2 && Y > TORSO[i + 1][1]) i++;
  const [[r0, y0], [r1, y1]] = [TORSO[i], TORSO[i + 1]], r = mix(r0, r1, (Y - y0) / (y1 - y0)), a = Math.min(Math.abs(x), 0.098);
  return FLAT * Math.sqrt(r * r - a * a);
}
/** the head with its hair, from below: the lowest place of it over (x, `out` behind the spine), and nothing beside it */
const HEAD = { y: 0.68, r: [0.257, 0.222, 0.242] };
function headOver(x, out) {
  const q = 1 - (x / HEAD.r[0]) ** 2 - (out / HEAD.r[2]) ** 2;
  return q > 0 ? HEAD.y - HEAD.r[1] * Math.sqrt(q) : Infinity;
}

// ---------------------------------------------------------------- one bag
/** the side towards the wearer: for each small square of its outline how near it comes (`near`), and how far out it goes (`far`) */
function depths(X, Y, D, idx, cell = 0.006) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < X.length; i++) {
    lo[0] = Math.min(lo[0], X[i]), hi[0] = Math.max(hi[0], X[i]), lo[1] = Math.min(lo[1], Y[i]), hi[1] = Math.max(hi[1], Y[i]);
  }
  const W = Math.ceil((hi[0] - lo[0]) / cell) + 1, H = Math.ceil((hi[1] - lo[1]) / cell) + 1, near = new Float64Array(W * H).fill(Infinity), far = new Float64Array(W * H).fill(-Infinity);
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]], x = v.map((i) => (X[i] - lo[0]) / cell), y = v.map((i) => (Y[i] - lo[1]) / cell), det = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    if (Math.abs(det) < 1e-9) continue;
    for (let j = Math.ceil(Math.min(...y)); j <= Math.max(...y); j++) for (let i = Math.ceil(Math.min(...x)); i <= Math.max(...x); i++) {
      const b = ((i - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (j - y[0])) / det, c = ((x[1] - x[0]) * (j - y[0]) - (i - x[0]) * (y[1] - y[0])) / det;
      if (b < -1e-6 || c < -1e-6 || b + c > 1 + 1e-6) continue;
      const d = D[v[0]] * (1 - b - c) + D[v[1]] * b + D[v[2]] * c, k = j * W + i;
      near[k] = Math.min(near[k], d), far[k] = Math.max(far[k], d);
    }
  }
  return { near: [...near].filter(Number.isFinite).sort((a, b) => a - b), far: [...far].filter(Number.isFinite).sort((a, b) => a - b) };
}

/**
 * Where each corner of a bag goes. How it is told (packseat.mjs, all as shares of the player's height):
 * wide, high, thick: at most so big · y: its middle · x · turn: degrees, clockwise as seen from behind · lean: pitch, its top towards the wearer
 * full: made at least so thick (up to 1.6 times) · rest: how much of its outline touches the back or lies in it · sink: so deep · stiff: a board, it does not bend round the back
 * low: its bottom does not hang lower · grow: bigger all round than the rule makes it
 */
export function seat(pos, idx, set = {}) {
  const n = pos.length / 3, X = new Float64Array(n), Y = new Float64Array(n), D = new Float64Array(n);
  const t = (-(set.turn ?? 0) * Math.PI) / 180, l = ((set.lean ?? 0) * Math.PI) / 180, cut = (a, q) => a[Math.floor((a.length - 1) * q)];
  // straight first, as seen from behind (x to the right there), then measured
  for (let i = 0; i < n; i++) {
    let [x, y, d] = [-pos[i * 3], pos[i * 3 + 1] + SPINE, -pos[i * 3 + 2]];
    [y, d] = [y * Math.cos(l) - d * Math.sin(l), d * Math.cos(l) + y * Math.sin(l)];
    X[i] = x * Math.cos(t) - y * Math.sin(t);
    Y[i] = x * Math.sin(t) + y * Math.cos(t);
    D[i] = d;
  }
  const used = new Set(idx), of = (A) => { let [a, b] = [Infinity, -Infinity]; for (const i of used) a = Math.min(a, A[i]), b = Math.max(b, A[i]); return [a, b]; };
  const [x0, x1] = of(X), [y0, y1] = of(Y), map = depths(X, Y, D, idx), d0 = cut(map.near, set.rest ?? 0.34), deep = of(D)[1] - d0;
  let s = Math.min((set.wide ?? 0.32) / (x1 - x0), (set.high ?? 0.33) / (y1 - y0)) * (set.grow ?? 1), at = set.y ?? 0.318;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sink = set.sink ?? 0.014, stiff = set.stiff ?? 0;
  let place, sd;
  const lay = () => {
    // (one that a tail or spines made thin before gets its own thickness back)
    sd = clamp((set.thick ?? 0.15) / deep, s * (set.least ?? 0.55), Math.max(s, Math.min(s * 1.6, (set.full ?? ((d0 - map.near[0]) / deep > 0.3 ? 0.125 : 0)) / deep)));
    const bend = (x, y) => (stiff ? mix(back(x, y), back(0, at), stiff) : back(x, y));
    place = (x, y, d) => {
      let px = (x - cx) * s + (set.x ?? 0), py = (y - cy) * s + at;
      // what stands out towards the wearer is pressed into the back
      const e = d < d0 ? Math.max(-0.02, (d - d0) * sd * 0.2) : (d - d0) * sd, far = smooth(0.012, 0.03, (d0 - d) * sd);
      // (and a tail's end does not look out beside the body or under the jacket)
      if (far && !set.loose) px = mix(px, clamp(px, -0.09, 0.09), far), py = mix(py, clamp(py, 0.215, 0.45), far);
      const w = 1 - 0.6 * smooth(0, 0.12, e);
      return [px, py, mix(back(0, at), bend(px, py), w) - sink + e];
    };
  };
  // clear of the head: lower first, down to where it still hangs well, then smaller
  let over = 0, tries = 0;
  for (; tries < 60; tries++) {
    lay();
    over = 0;
    for (const i of used) {
      const [px, py, out] = place(X[i], Y[i], D[i]);
      over = Math.max(over, py - (headOver(px, out) - (set.free ?? 0.009)));
    }
    if (over <= 0) break;
    const low = at - ((y1 - y0) / 2) * s;
    if (low - over > (set.low ?? 0.155)) at -= over;
    else if (low > (set.low ?? 0.155) + 1e-6) at -= low - (set.low ?? 0.155);
    else {
      const k = 0.985;
      at -= ((y1 - y0) / 2) * s * (1 - k);
      s *= k;
    }
  }
  lay();
  return {
    note: `${((x1 - x0) * s).toFixed(3)} wide, ${((y1 - y0) * s).toFixed(3)} high, ${(deep * sd).toFixed(3)} deep, from ${(at - ((y1 - y0) / 2) * s).toFixed(3)} to ${(at + ((y1 - y0) / 2) * s).toFixed(3)}, pressed flat ${((d0 - map.near[0]) * sd).toFixed(3)}${tries === 60 ? '  STILL IN THE HEAD ' + over.toFixed(3) : ''}`,
    // from the spine bone's space to the same; with how far it is from the plane that lies on the back
    place: (p) => {
      let [x, y, d] = [-p[0], p[1] + SPINE, -p[2]];
      [y, d] = [y * Math.cos(l) - d * Math.sin(l), d * Math.cos(l) + y * Math.sin(l)];
      const [qx, qy, out] = place(x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), d);
      return [-qx, qy - SPINE, -out];
    },
  };
}

/** the ways out of a skin that was laid somewhere else */
function turned(place, p, n) {
  const e = 1e-4, J = [0, 1, 2].map((k) => { const a = [...p], b = [...p]; a[k] -= e, b[k] += e; const [q, r] = [place(a), place(b)]; return r.map((v, i) => (v - q[i]) / (2 * e)); });
  // (of three ways along the axes: the cross products are the rows of the turned-over matrix)
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], c = [cross(J[1], J[2]), cross(J[2], J[0]), cross(J[0], J[1])], o = [0, 1, 2].map((i) => c[0][i] * n[0] + c[1][i] * n[1] + c[2][i] * n[2]), len = Math.hypot(...o) || 1;
  const way = J[0][0] * c[0][0] + J[0][1] * c[0][1] + J[0][2] * c[0][2] < 0 ? -1 : 1;
  return o.map((v) => (v / len) * way);
}

/** what lies inside the body is left out (from the side it could look through) */
function clear(at, idx) {
  const inside = at.map(([x, y, z]) => {
    const Y = y + SPINE;
    if (Y < 0.205 || Y > 0.46) return false;
    let i = 0;
    while (i < TORSO.length - 2 && Y > TORSO[i + 1][1]) i++;
    const [[r0, y0], [r1, y1]] = [TORSO[i], TORSO[i + 1]], r = mix(r0, r1, clamp((Y - y0) / (y1 - y0), 0, 1)) - 0.007;
    return Math.hypot(x, z / FLAT) < r;
  });
  const out = [];
  for (let t = 0; t < idx.length; t += 3) if (![0, 1, 2].every((k) => inside[idx[t + k]])) out.push(idx[t], idx[t + 1], idx[t + 2]);
  return Uint32Array.from(out);
}

// ---------------------------------------------------------------- the files
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [from, to, ...only] = process.argv.slice(2);
  if (!to) {
    console.error("usage: node tools/seat_packs.mjs <models' folder> <results' folder> [<id>…]");
    process.exit(1);
  }
  for (const f of readdirSync(from).filter((f) => /^wear_pack_\w+\.glb$/.test(f)).sort()) {
    const id = f.slice(10, -4), set = SEAT[id];
    if ((only.length && !only.includes(id)) || set === null) continue;
    const src = await io.read(join(from, f)), node = src.getRoot().listNodes().find((n) => n.getMesh()), prim = node.getMesh().listPrimitives()[0], M = node.getWorldMatrix(), mat = prim.getMaterial(), tex = mat.getBaseColorTexture();
    const get = (name) => { const a = prim.getAttribute(name), e = []; return Array.from({ length: a.getCount() }, (_, i) => [...a.getElement(i, e)]); };
    const P = get('POSITION').map(([x, y, z]) => [0, 1, 2].map((k) => M[k] * x + M[4 + k] * y + M[8 + k] * z + M[12 + k])),
      N = get('NORMAL').map((v) => { const o = [0, 1, 2].map((k) => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2]), l = Math.hypot(...o) || 1; return o.map((x) => x / l); }),
      idx = Uint32Array.from(prim.getIndices().getArray());
    const { note, place } = seat(P.flat(), idx, set), at = P.map(place), kept = clear(at, idx), pos = Float32Array.from(at.flat()), nor = Float32Array.from(P.flatMap((p, i) => turned(place, p, N[i])));
    const doc = new Document().setLogger(new Logger(Logger.Verbosity.ERROR)), buf = doc.createBuffer(), acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf);
    const m = doc.createMaterial('prop').setMetallicFactor(0).setRoughnessFactor(0.9).setExtras(mat.getExtras()).setBaseColorTexture(doc.createTexture('prop').setImage(tex.getImage()).setMimeType(tex.getMimeType()));
    const pr = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nor)).setAttribute('TEXCOORD_0', acc('VEC2', Float32Array.from(get('TEXCOORD_0').flat()))).setIndices(acc('SCALAR', kept)).setMaterial(m);
    doc.createScene().addChild(doc.createNode('prop').setMesh(doc.createMesh('prop').addPrimitive(pr)));
    doc.createExtension(EXTTextureWebP).setRequired(true);
    await doc.transform(weld(), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeTexcoord: 14 }));
    await io.write(join(to, f), doc);
    console.log(`${id}: ${note}`);
  }
}

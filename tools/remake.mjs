// Makes a small game model again from a generated original (1.5 million triangles):
// shared by remake_sauna.mjs and remake_greenhouse.mjs (remake_mount.mjs only reads with it).
//
// Merging triangles alone crushes these models: every plank and bar has its own few
// triangles, so straight edges bend and the picture smears over them. Here the shape
// is thinned out only where it is flat, gets a new flat layout, and the colour of
// every spot of its new picture is looked up on the original by rays. What nobody
// can see stays in, plainly, so that the sun does not shine through it.

import { readFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import * as WAT from 'watlas';
import { Caster, fillIn } from './original.mjs';

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
await WAT.Initialize();
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const T0 = performance.now();
export const lap = (s) => console.log(((performance.now() - T0) / 1000).toFixed(1) + 's', s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** The original in the game's space: front +z, base y = 0, middle x = z = 0, `height` tall. */
export async function read(file, height) {
  const root = (await io.readBinary(new Uint8Array(readFileSync(file)))).getRoot();
  const node = root.listNodes().find((n) => n.getMesh()),
    prim = node.getMesh().listPrimitives()[0],
    m = node.getWorldMatrix();
  const P = prim.getAttribute('POSITION').getArray(),
    n = P.length / 3,
    pos = new Float32Array(P.length),
    lo = [9e9, 9e9, 9e9],
    hi = [-9e9, -9e9, -9e9];
  for (let i = 0; i < n; i++) {
    const w = [0, 1, 2].map((r) => m[r] * P[i * 3] + m[4 + r] * P[i * 3 + 1] + m[8 + r] * P[i * 3 + 2] + m[12 + r]),
      g = [-w[2], w[1], w[0]];
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = g[k];
      lo[k] = Math.min(lo[k], g[k]);
      hi[k] = Math.max(hi[k], g[k]);
    }
  }
  const s = height / (hi[1] - lo[1]),
    mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  for (let i = 0; i < n * 3; i++) pos[i] = (pos[i] - mid[i % 3]) * s;
  const img = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    pos,
    uv: Float32Array.from(prim.getAttribute('TEXCOORD_0').getArray()),
    idx: Uint32Array.from(prim.getIndices().getArray()),
    tex: { data: img.data, w: img.info.width, h: img.info.height },
    size: hi.map((h, k) => (h - lo[k]) * s),
  };
}

const cross = (p, a, b, c) => {
  const ux = p[b] - p[a],
    uy = p[b + 1] - p[a + 1],
    uz = p[b + 2] - p[a + 2],
    vx = p[c] - p[a],
    vy = p[c + 1] - p[a + 1],
    vz = p[c + 2] - p[a + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

/** Corners at the same place are one corner. */
export function weldPlaces(pos, idx) {
  const map = new Map(),
    rem = new Int32Array(pos.length / 3).fill(-1),
    W = [];
  const at = (i) => {
    if (rem[i] >= 0) return rem[i];
    const k = Math.round(pos[i * 3] * 2e4) + ',' + Math.round(pos[i * 3 + 1] * 2e4) + ',' + Math.round(pos[i * 3 + 2] * 2e4);
    let v = map.get(k);
    if (v === undefined) {
      v = W.length / 3;
      map.set(k, v);
      W.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    }
    return (rem[i] = v);
  };
  const out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = at(idx[t]),
      b = at(idx[t + 1]),
      c = at(idx[t + 2]);
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  return { pos: new Float32Array(W), idx: new Uint32Array(out) };
}

export function filter({ pos, idx }, keep) {
  const o = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3,
      n = cross(pos, a, b, c),
      l = Math.hypot(...n) || 1;
    if (
      keep(
        [(pos[a] + pos[b] + pos[c]) / 3, (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3],
        [n[0] / l, n[1] / l, n[2] / l],
        l / 2,
      )
    )
      o.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  return { pos, idx: new Uint32Array(o) };
}

/** Fewer triangles: flat areas merge, edges stay where they are. */
export function shrink({ pos, idx }, tris, error = 0.02, weight = 0.15, small = ['Prune']) {
  const nor = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const q = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3],
      n = cross(pos, ...q);
    for (const v of q) for (let k = 0; k < 3; k++) nor[v + k] += n[k];
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1;
    for (let k = 0; k < 3; k++) nor[i + k] /= l;
  }
  const [out, err] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nor, 3, [weight, weight, weight], null, tris * 3, error, small);
  lap(`  ${idx.length / 3} -> ${out.length / 3} triangles, off by ${(err * 100).toFixed(2)}%`);
  return weldPlaces(pos, out);
}

/** Splits what can be seen from round about (a little below level to right above; through a door too) from what can't. */
export function split({ pos, idx }, { views = 90, px = 420, lowest = -0.2, rings = 2 } = {}) {
  const n = pos.length / 3,
    F = idx.length / 3,
    seen = new Uint8Array(F),
    lo = [9e9, 9e9, 9e9],
    hi = [-9e9, -9e9, -9e9];
  for (let i = 0; i < n * 3; i++) {
    lo[i % 3] = Math.min(lo[i % 3], pos[i]);
    hi[i % 3] = Math.max(hi[i % 3], pos[i]);
  }
  const mid = lo.map((v, k) => (v + hi[k]) / 2),
    R = Math.hypot(...hi.map((v, k) => v - lo[k])) / 2,
    S = (px / 2 - 2) / R,
    eps = 0.006;
  const X = new Float32Array(n),
    Y = new Float32Array(n),
    Z = new Float32Array(n),
    depth = new Float32Array(px * px),
    id = new Int32Array(px * px);
  for (let q = 0; q < views; q++) {
    const y = 1 - ((1 - lowest) * (q + 0.5)) / views,
      r = Math.sqrt(1 - y * y),
      a = q * 2.399963,
      d = [Math.cos(a) * r, y, Math.sin(a) * r];
    const l = Math.hypot(d[2], d[0]) || 1,
      u = [d[2] / l, 0, -d[0] / l],
      w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < n; i++) {
      const x0 = pos[i * 3] - mid[0],
        x1 = pos[i * 3 + 1] - mid[1],
        x2 = pos[i * 3 + 2] - mid[2];
      X[i] = (x0 * u[0] + x1 * u[1] + x2 * u[2]) * S + px / 2;
      Y[i] = (x0 * w[0] + x1 * w[1] + x2 * w[2]) * S + px / 2;
      Z[i] = x0 * d[0] + x1 * d[1] + x2 * d[2];
    }
    depth.fill(-9e9);
    id.fill(-1);
    const area = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
    for (let t = 0; t < F; t++) {
      const [a, b, c] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]],
        det = area(a, b, c);
      if (Math.abs(det) < 1e-9) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c]) - 0.5)),
        x1 = Math.min(px - 1, Math.floor(Math.max(X[a], X[b], X[c]) - 0.5)),
        y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - 0.5)),
        y1 = Math.min(px - 1, Math.floor(Math.max(Y[a], Y[b], Y[c]) - 0.5));
      for (let yy = y0; yy <= y1; yy++)
        for (let xx = x0; xx <= x1; xx++) {
          const pxx = xx + 0.5 - X[a],
            pyy = yy + 0.5 - Y[a],
            v = (pxx * (Y[c] - Y[a]) - (X[c] - X[a]) * pyy) / det,
            k = ((X[b] - X[a]) * pyy - pxx * (Y[b] - Y[a])) / det;
          if (v < -1e-6 || k < -1e-6 || v + k > 1 + 1e-6) continue;
          const z = Z[a] + (Z[b] - Z[a]) * v + (Z[c] - Z[a]) * k,
            o = yy * px + xx;
          if (z > depth[o]) {
            depth[o] = z;
            id[o] = det > 0 ? t : -1;
          }
        }
    }
    for (let o = 0; o < id.length; o++) if (id[o] >= 0) seen[id[o]] = 1;
    for (let t = 0; t < F; t++) {
      // the ones smaller than a dot
      if (seen[t]) continue;
      const [a, b, c] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      if (area(a, b, c) <= 0) continue;
      const o = Math.floor((Y[a] + Y[b] + Y[c]) / 3) * px + Math.floor((X[a] + X[b] + X[c]) / 3);
      if ((Z[a] + Z[b] + Z[c]) / 3 > depth[o] - eps) seen[t] = 1;
    }
  }
  // and what touches it (rings: so many rings of it; or as many as this says for a place)
  const many = (t) => (typeof rings === 'number' ? rings : rings([0, 1, 2].map((k) => (pos[idx[t * 3] * 3 + k] + pos[idx[t * 3 + 1] * 3 + k] + pos[idx[t * 3 + 2] * 3 + k]) / 3)));
  for (let g = 0, more = true; more; g++) {
    more = false;
    const on = new Uint8Array(n);
    for (let t = 0; t < F; t++) if (seen[t]) for (let j = 0; j < 3; j++) on[idx[t * 3 + j]] = 1;
    for (let t = 0; t < F; t++) if (!seen[t] && (on[idx[t * 3]] || on[idx[t * 3 + 1]] || on[idx[t * 3 + 2]]) && g < many(t)) seen[t] = 1, more = true;
  }
  const see = [],
    hid = [];
  for (let t = 0; t < F; t++) (seen[t] ? see : hid).push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
  lap(`  seen ${see.length / 3}, unseen ${hid.length / 3}`);
  return [
    { pos, idx: new Uint32Array(see) },
    { pos, idx: new Uint32Array(hid) },
  ];
}

/** Corners split where faces meet at an angle; normals near one of `flats` become exactly that (even light over a flat wall). */
export function corners({ pos, idx }, crease = 38, flatsAt = () => [], near = 24) {
  const cosC = Math.cos((crease * Math.PI) / 180),
    cosF = Math.cos((near * Math.PI) / 180),
    F = idx.length / 3,
    fn = [],
    at = new Map();
  for (let t = 0; t < F; t++) {
    const n = cross(pos, idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3),
      l = Math.hypot(...n) || 1;
    fn.push([n[0] / l, n[1] / l, n[2] / l, l]);
    for (let j = 0; j < 3; j++) {
      const v = idx[t * 3 + j];
      if (!at.has(v)) at.set(v, []);
      at.get(v).push(t);
    }
  }
  const vp = [],
    vn = [],
    vi = new Uint32Array(idx.length),
    key = new Map();
  for (let t = 0; t < F; t++) {
    const mid = [0, 1, 2].map((k) => (pos[idx[t * 3] * 3 + k] + pos[idx[t * 3 + 1] * 3 + k] + pos[idx[t * 3 + 2] * 3 + k]) / 3);
    let flat,
      best = cosF;
    for (const f of flatsAt(mid)) {
      const d = f[0] * fn[t][0] + f[1] * fn[t][1] + f[2] * fn[t][2];
      if (d > best) {
        best = d;
        flat = f;
      }
    }
    for (let j = 0; j < 3; j++) {
      const v = idx[t * 3 + j];
      let N = flat;
      if (!N) {
        let x = 0,
          y = 0,
          z = 0;
        for (const q of at.get(v)) {
          const g = fn[q];
          if (g[0] * fn[t][0] + g[1] * fn[t][1] + g[2] * fn[t][2] < cosC) continue;
          x += g[0] * g[3];
          y += g[1] * g[3];
          z += g[2] * g[3];
        }
        const l = Math.hypot(x, y, z) || 1;
        N = [x / l, y / l, z / l];
      }
      const k = v + '|' + N.map((x) => x.toFixed(3)).join();
      let i = key.get(k);
      if (i === undefined) {
        i = vp.length / 3;
        key.set(k, i);
        vp.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
        vn.push(...N);
      }
      vi[t * 3 + j] = i;
    }
  }
  return { pos: new Float32Array(vp), nor: new Float32Array(vn), idx: vi };
}

/** A new flat layout for the picture. */
export function unwrap({ pos, nor, idx }, ppu, { padding = 4, cost = 2 } = {}) {
  const atlas = new WAT.Atlas();
  atlas.addMesh({
    vertexPositionData: pos,
    vertexCount: pos.length / 3,
    vertexPositionStride: 12,
    vertexNormalData: nor,
    vertexNormalStride: 12,
    indexData: idx,
    indexCount: idx.length,
  });
  atlas.computeCharts({ maxCost: cost, normalDeviationWeight: 2, roundnessWeight: 0.01, straightnessWeight: 6, normalSeamWeight: 4, maxIterations: 4 });
  atlas.packCharts({ padding, texelsPerUnit: ppu, bilinear: true, rotateCharts: true, rotateChartsToAxis: true, bruteForce: false });
  const m = atlas.getMesh(0),
    oi = new Uint32Array(m.indexCount);
  m.getIndexArray(oi);
  const p = [],
    n = [],
    uv = [];
  for (let j = 0; j < m.vertexCount; j++) {
    const v = m.getVertex(j),
      x = v.xref * 3;
    p.push(pos[x], pos[x + 1], pos[x + 2]);
    n.push(nor[x], nor[x + 1], nor[x + 2]);
    uv.push(v.uv[0], v.uv[1]);
  }
  const W = atlas.width,
    H = atlas.height;
  lap(`  ${atlas.chartCount} patches, picture ${W}x${H}, ${atlas.texelsPerUnit.toFixed(0)} px a tile, ${m.vertexCount} corners, sheets ${atlas.atlasCount}`);
  atlas.delete();
  return { pos: new Float32Array(p), nor: new Float32Array(n), uv: new Float32Array(uv), idx: oi, W, H };
}

/** Colours for every spot of the picture, looked up on the original straight below (or above) it. */
export function bake({ pos, idx, uv, W, H }, caster, { paint, from, own, ss = 2, reach = [0.008, 0.02, 0.05] } = {}) {
  const rgb = new Float32Array(W * H * 3),
    wt = new Float32Array(W * H);
  let miss = 0,
    all = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]],
      n = cross(pos, a * 3, b * 3, c * 3),
      l = Math.hypot(...n);
    if (l < 1e-12) continue;
    const N = n.map((x) => x / l);
    const ax = uv[a * 2],
      ay = uv[a * 2 + 1],
      bx = uv[b * 2],
      by = uv[b * 2 + 1],
      cx = uv[c * 2],
      cy = uv[c * 2 + 1],
      det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1)),
      x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx) + 1)),
      y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1)),
      y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy) + 1));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        for (let j = 0; j < ss * ss; j++) {
          const px = x + ((j % ss) + 0.5) / ss,
            py = y + (Math.floor(j / ss) + 0.5) / ss;
          const v = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / det,
            w = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / det,
            u = 1 - v - w;
          if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
          let P = [0, 1, 2].map((k) => u * pos[a * 3 + k] + v * pos[b * 3 + k] + w * pos[c * 3 + k]),
            Q = N;
          const P0 = P;
          const mine = own?.(P, N);
          if (mine) {
            const i = y * W + x;
            for (let k = 0; k < 3; k++) rgb[i * 3 + k] += mine[k];
            wt[i]++;
            continue;
          }
          const f = from?.(P, N);
          if (f) {
            P = f.p;
            Q = f.n;
          }
          all++;
          let hit = -1;
          for (const r of reach) {
            hit = caster.cast([P[0] + Q[0] * r, P[1] + Q[1] * r, P[2] + Q[2] * r], [-Q[0], -Q[1], -Q[2]], r * 2);
            if (hit >= 0) break;
          }
          if (hit < 0) {
            miss++;
            continue;
          }
          const col = paint ? paint(caster.rgb, P0, N) : caster.rgb,
            i = y * W + x;
          for (let k = 0; k < 3; k++) rgb[i * 3 + k] += col[k];
          wt[i]++;
        }
  }
  for (let i = 0; i < wt.length; i++)
    if (wt[i]) {
      for (let k = 0; k < 3; k++) rgb[i * 3 + k] /= wt[i];
      wt[i] = 1;
    }
  lap(`  colours looked up, ${((miss / all) * 100).toFixed(2)}% missed`);
  return { rgb, wt };
}

/** What can't be seen stays in, plainly, so the sun doesn't shine through it. */
export function withHidden(U, hid) {
  const n = U.pos.length / 3,
    k = hid.pos.length / 3,
    join = (a, b) => {
      const o = new Float32Array(a.length + b.length);
      o.set(a);
      o.set(b, a.length);
      return o;
    };
  const idx = new Uint32Array(U.idx.length + hid.idx.length);
  idx.set(U.idx);
  hid.idx.forEach((v, i) => (idx[U.idx.length + i] = v + n));
  return { ...U, pos: join(U.pos, hid.pos), nor: join(U.nor, hid.nor), uv: join(U.uv, new Float32Array(k * 2).fill(0.5)), idx };
}

/**
 * `turned`: the front is +z and goes to the file as +x, as the originals lie; `notes`: read by the game from the material;
 * `marks`: a number for each dot of the picture that goes along as its fourth value (kept exactly).
 */
export async function write(out, { pos, nor, uv, idx, W, H }, { rgb, wt }, quality = 90, png, glass, { turned = true, notes, marks } = {}) {
  fillIn(rgb, wt, W, H);
  const C = marks ? 4 : 3,
    img = Buffer.alloc(W * H * C);
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) img[i * C + c] = clamp(Math.round(rgb[i * 3 + c]), 0, 255);
    if (marks) img[i * C + 3] = marks[i];
  }
  const raw = { raw: { width: W, height: H, channels: C } };
  if (png) await sharp(img, raw).removeAlpha().png().toFile(png);
  const webp = await sharp(img, raw).webp({ quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toBuffer();
  const doc = new Document(),
    buf = doc.createBuffer(),
    acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf);
  const turn = (a) => {
    if (!turned) return a;
    const o = new Float32Array(a.length);
    for (let i = 0; i < a.length; i += 3) o.set([a[i + 2], a[i + 1], -a[i]], i);
    return o;
  };
  const UV = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    UV[i] = uv[i] / W;
    UV[i + 1] = uv[i + 1] / H;
  }
  const mat = doc
    .createMaterial('prop')
    .setMetallicFactor(0)
    .setRoughnessFactor(0.9)
    .setBaseColorTexture(doc.createTexture('prop').setImage(new Uint8Array(webp)).setMimeType('image/webp'));
  if (notes) mat.setExtras(notes);
  const pr = doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', turn(pos)))
    .setAttribute('NORMAL', acc('VEC3', turn(nor)))
    .setAttribute('TEXCOORD_0', acc('VEC2', UV))
    .setIndices(acc('SCALAR', idx))
    .setMaterial(mat);
  const mesh = doc.createMesh('prop').addPrimitive(pr);
  if (glass)
    mesh.addPrimitive(
      doc
        .createPrimitive()
        .setAttribute('POSITION', acc('VEC3', turn(glass.pos)))
        .setAttribute('NORMAL', acc('VEC3', turn(glass.nor)))
        .setAttribute('COLOR_0', acc('VEC4', glass.rgba).setNormalized(true))
        .setIndices(acc('SCALAR', glass.idx))
        .setMaterial(doc.createMaterial('glass').setAlphaMode('BLEND').setMetallicFactor(0).setRoughnessFactor(0.4)),
    );
  doc.createScene().addChild(doc.createNode('prop').setMesh(mesh));
  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(weld(), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeTexcoord: 14 }));
  await io.write(out, doc);
  lap(`written ${out}: ${idx.length / 3} triangles, picture ${(webp.length / 1024).toFixed(0)}KB, file ${(readFileSync(out).length / 1024).toFixed(0)}KB`);
}
